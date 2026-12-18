import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'studio-storage-'));
process.env.DATA_DIR = dir;
process.env.DATABASE_PATH = join(dir, 'test.db');
const db = await import('../server/db');
const store = await import('../server/bookStore');
const media = await import('../server/media/mediaLibraryStore');
const { compactRevision } = await import('../server/bookCompaction');
const { unpackBook } = await import('../server/bookPayload');
const { createBackup, backupConfig } = await import('../server/dbBackup');
const { DatabaseSync } = await import('node:sqlite');
try {
  assert.ok(await db.initDb(), db.unavailableMessage());
  let sql = db.getDb()!;
  const id = 'drawing',
    ownerId = 'writer';
  const pdf = randomBytes(2_700_000).toString('base64');
  const photo = 'data:image/jpeg;base64,' + randomBytes(700_000).toString('base64');
  const make = (i: number) => ({
    id,
    title: 'Стіл ' + i,
    engineeringDocument: { pdfBase64: pdf },
    photos: [photo],
    notes: 'На схилі 🌳 '.repeat(100),
    caption: 'FLB1:E:[]',
  });
  const count = () =>
    Number((sql.prepare('SELECT count(*) AS n FROM book_payload_parts WHERE book_id=?').get(id) as any).n);
  const volume = () => {
    sql.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    return statSync(db.DB_PATH).size;
  };
  const start = volume();
  let raw = 0;
  for (let i = 1; i <= 27; i++) {
    const book = make(i);
    raw += Buffer.byteLength(JSON.stringify(book));
    const saved = await store.saveBook({ book, ownerId, expectedRevision: i - 1 });
    assert.equal(saved.revision, i);
    assert.equal(saved.sizeBytes, Buffer.byteLength(JSON.stringify(book)));
  }
  const delta = volume() - start;
  assert.ok(delta < raw / 20);
  console.log(
    'PASS 27 edits with unchanged PDF and photo',
    JSON.stringify({ rawRevisionBytes: raw, sqliteGrowthBytes: delta }),
  );
  const before = count();
  await assert.rejects(
    store.saveBook({ book: make(28), ownerId, expectedRevision: 4 }),
    store.BookRevisionConflict,
  );
  await assert.rejects(
    store.saveBook({
      book: make(28),
      ownerId,
      expectedRevision: 27,
      onSqlCommit: () => {
        throw Error('rollback');
      },
    }),
    /rollback/,
  );
  assert.equal(count(), before);
  assert.deepEqual(
    (await store.listEngineeringBooks(ownerId)).map((row) => ({ ...row })),
    [{ id, title: 'Стіл 27' }],
  );
  assert.deepEqual(await store.listEngineeringBooks('other'), []);
  assert.equal((await store.listBooks(ownerId))[0].sizeBytes, Buffer.byteLength(JSON.stringify(make(27))));
  db.closeDb();
  assert.ok(await db.initDb());
  sql = db.getDb()!;
  assert.deepEqual((await store.getBook(id))!.book, make(27));
  for (let n = 1; n <= 27; n++) assert.deepEqual(await store.getBookRevision(id, n), make(n));
  const changed = {
    ...make(28),
    privateStore: { storeId: 'private' },
    photos: ['data:image/png;base64,' + randomBytes(130000).toString('base64')],
  };
  await store.saveBook({ book: changed, ownerId, expectedRevision: 27 });
  assert.deepEqual(await store.listEngineeringBooks(ownerId), []);
  assert.deepEqual((await store.getBook(id))!.book, changed);
  const restored = await store.saveBook({
    book: (await store.getBookRevision(id, 1))!,
    ownerId,
    expectedRevision: 28,
  });
  assert.equal(restored.revision, 29);
  assert.deepEqual(await store.getBookRevision(id, 28), changed);
  assert.deepEqual((await store.getBook(id))!.book, make(1));
  console.log('PASS restart, restore, revision checks, callback rollback, engineering selector');

  const now = '2026-12-01T00:00:00.000Z';
  const legacy = JSON.stringify({ ...make(1), id: 'legacy', body: 'я🙂'.repeat(30000) });
  sql
    .prepare('INSERT INTO books (id,owner_id,revision,payload,created_at,updated_at) VALUES(?,?,1,?,?,?)')
    .run('legacy', ownerId, legacy, now, now);
  sql.prepare('INSERT INTO book_revisions VALUES(?,?,?,?)').run('legacy', 1, legacy, now);
  assert.equal(JSON.stringify((await store.getBook('legacy'))!.book), legacy);
  assert.equal(compactRevision(sql, 0, '2025-01-01'), null);
  assert.ok(compactRevision(sql, 0, now));
  assert.equal(compactRevision(sql, 0, now), null);
  assert.equal(JSON.stringify(await store.getBookRevision('legacy', 1)), legacy);
  const backup = createBackup(backupConfig());
  assert.ok(backup.ok);
  const copy = new DatabaseSync(join(backupConfig().dir, backup.file!.name), { readOnly: true });
  const row = copy.prepare('SELECT payload FROM book_revisions WHERE book_id=?').get('legacy')!;
  assert.equal(unpackBook(copy as unknown as typeof sql, 'legacy', String(row.payload)), legacy);
  copy.close();
  await store.deleteBookEverywhere(id);
  assert.equal(count(), 0);
  assert.equal(JSON.stringify(await store.getBookRevision('legacy', 1)), legacy);
  sql.exec("UPDATE book_payload_parts SET data=x'FF' WHERE book_id='legacy' AND codec='base64'");
  await assert.rejects(store.getBookRevision('legacy', 1), /цілісності/);
  console.log('PASS legacy history, snapshot, independent deletion and corruption detection');

  const render = {
    bookId: 'legacy',
    kind: 'pdf' as const,
    filename: 'sheet.pdf',
    mimeType: 'application/pdf',
    bytes: Buffer.from('%PDF-1.7 test'),
  };
  await store.saveArtifact(render);
  const file = join(store.BOOK_FILES_ROOT, 'legacy', 'pdf-digital.pdf');
  const original = statSync(file);
  await store.saveArtifact({ ...render, bookRevision: 3 });
  assert.equal(statSync(file).ino, original.ino);
  assert.equal((await store.readArtifact('legacy', 'pdf'))!.record.bookRevision, 3);
  const replacement = Buffer.from('%PDF-1.7 next');
  await store.saveArtifact({ ...render, bytes: replacement });
  assert.ok(replacement.equals((await store.readArtifact('legacy', 'pdf'))!.bytes));
  console.log('PASS PDF reuse and replacement');
  const asset = {
    ownerId,
    kind: 'upload' as const,
    mimeType: 'image/jpeg',
    filename: 'image.jpg',
    bytes: randomBytes(16384),
  };
  const first = await media.saveAsset(asset);
  const second = await media.saveAsset({ ...asset, filename: 'copy.jpg' });
  const other = await media.saveAsset({ ...asset, ownerId: 'other' });
  const distinct = await media.saveAsset({ ...asset, bytes: randomBytes(asset.bytes.length) });
  const inode = (a: typeof first) => statSync(media.assetPath(a)).ino;
  assert.notEqual(first.id, second.id);
  if (process.platform === 'linux') assert.equal(inode(first), inode(second));
  assert.notEqual(inode(first), inode(other));
  assert.notEqual(inode(first), inode(distinct));
  assert.ok(await media.deleteAsset(first.id, ownerId));
  assert.ok(asset.bytes.equals((await media.readAsset(second.id))!.bytes));
  console.log('PASS photo deduplication, separate owners, unlink isolation');
} finally {
  db.closeDb();
  rmSync(dir, { recursive: true, force: true });
}
