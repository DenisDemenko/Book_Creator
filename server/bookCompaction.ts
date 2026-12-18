import { statfsSync } from 'node:fs';
import { dirname } from 'node:path';
import { getDb, DB_PATH } from './db';
import { backupStatus } from './dbBackup';
import { packBook, unpackBook } from './bookPayload';

type Db = NonNullable<ReturnType<typeof getDb>>;
const minimum = 64 * 1024;
const maximum = 40 * 1024 * 1024;

// One version per transaction. Read-only eligibility checks run before
// taking the writer lock; the UPDATE compares the original payload again.
export function compactRevision(db: Db, after: number, backupAt: string) {
  const row = db
    .prepare(
      `SELECT rowid,book_id,revision,payload FROM book_revisions
    WHERE rowid>? AND saved_at<=? AND length(CAST(payload AS BLOB)) BETWEEN ? AND ?
    AND substr(payload,1,5)<>'FLB1:' AND EXISTS(SELECT 1 FROM books WHERE id=book_id)
    ORDER BY rowid LIMIT 1`,
    )
    .get(after, backupAt, minimum, maximum) as
    { rowid: number; book_id: string; revision: number; payload: string } | undefined;
  if (!row) return null;
  db.exec('BEGIN IMMEDIATE');
  try {
    const packed = packBook(db, row.book_id, row.payload);
    if (unpackBook(db, row.book_id, packed) !== row.payload) throw new Error('Revision round-trip failed');
    const result = db
      .prepare(
        `UPDATE book_revisions SET payload=?
      WHERE book_id=? AND revision=? AND payload=?`,
      )
      .run(packed, row.book_id, row.revision, row.payload);
    if (Number(result.changes) !== 1) throw new Error('Revision changed during compaction');
    db.exec('COMMIT');
    return { cursor: row.rowid, bytes: Buffer.byteLength(row.payload) };
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* SQLite can roll back a full disk automatically. */
    }
    throw error;
  }
}

function reusableBytes(db: Db) {
  const pages = db.prepare('PRAGMA freelist_count').get() as { freelist_count: number };
  const pageSize = db.prepare('PRAGMA page_size').get() as { page_size: number };
  return pages.freelist_count * pageSize.page_size;
}

// Free pages stay in SQLite for reuse. No VACUUM, revision deletion, or
// rewriting the active book behind the editor. Only aggregate sizes are logged.
export function startBookCompaction() {
  let initial: number | undefined;
  let cursor = 0,
    count = 0,
    bytes = 0;
  function tick() {
    try {
      const db = getDb();
      if (!db) return;
      const backup = backupStatus().files[0];
      if (!backup?.bytes) return;
      const age = Date.now() - Date.parse(backup.createdAt);
      if (!Number.isFinite(age) || age < 0 || age > 24 * 3600_000) return;
      const stat = statfsSync(dirname(DB_PATH));
      if (stat.bavail * stat.bsize < 512 * 1024 * 1024) return;
      initial ??= reusableBytes(db);
      const next = compactRevision(db, cursor, backup.createdAt);
      if (next) {
        count++;
        bytes += next.bytes;
        cursor = next.cursor;
        setTimeout(tick, 350).unref();
        return;
      }
      console.log(
        '[bookStorage] verified revisions=%d inputBytes=%d reusableBeforeBytes=%d reusableBytes=%d',
        count,
        bytes,
        initial,
        reusableBytes(db),
      );
    } catch {
      console.warn('[bookStorage] compaction stopped; retry on next boot');
    }
  }
  // The scheduled backup gets its first opportunity at five minutes.
  setTimeout(tick, 5 * 60_000 + 5000).unref();
}
