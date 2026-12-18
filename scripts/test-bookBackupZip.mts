import assert from 'node:assert/strict';
import JSZip from 'jszip';
import type { Book } from '../src/types.ts';
import { bookInventory, makeBookArchive, readBookBackupZip } from '../src/utils/bookBackup.ts';

const book = {
  id: 'bk1', title: 'Книга', author: 'Автор',
  chapters: [{ id: 'c1', title: 'Глава', sections: [{
    id: 's1', title: 'Розділ', content: 'Перший рядок\nДругий', contentEn: 'Line one',
    scene: { title: 'Ранок', summary: 'Опис\nсцени' }, setting: { locationId: 'l1' },
  }] }],
  characters: [{ id: 'person1', name: 'А' }], storyLocations: [{ id: 'l1' }],
  storyWorld: { title: 'Світ' }, layoutConfig: { margin: 17 }, coverConfig: {}, visualBible: {},
  knowledgeFiles: [{ id: 'f1', data: 'data:text/plain;base64,QQ==' }],
  versionHistory: [{ id: 'v1', snapshotData: { title: 'Вчора' } }, { id: 'v2' }],
} as unknown as Book;

async function read(zip: JSZip) {
  const data = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  await JSZip.loadAsync(data, { checkCRC32: true });
  return readBookBackupZip(data as unknown as File);
}
const zip = await makeBookArchive(book);
const restored = await read(zip);
assert.deepEqual(restored.book, book);
assert.deepEqual(restored.manifest?.inventory, bookInventory(book));
assert.equal(bookInventory(book).snapshots, 1);
assert.match(await zip.file('manuscript/text.txt')!.async('string'), /Перший рядок\nДругий\nLine one/);
assert.match(await zip.file('scenes/descriptions.txt')!.async('string'), /Опис\nсцени/);
for (const file of ['atlas/world', 'atlas/locations', 'atlas/settings', 'characters/cards', 'scenes/cards',
  'project/settings', 'project/files', 'project/versions', 'project/illustrations']) {
  assert.ok(zip.file(file + '.json'), file);
}
const legacy = new JSZip().file('book.json', JSON.stringify(book));
assert.deepEqual((await read(legacy)).book, book);
await assert.rejects(read(legacy.file('manifest.json', '{"bookId":"another"}')), {kind:'invalid_schema'});
await assert.rejects(makeBookArchive({...book, accessRestricted:true} as Book), {kind:'invalid_schema'});
await assert.rejects(read(new JSZip().file('course-info.json','{}')), {kind:'course_export'});
await assert.rejects(read(new JSZip().file('book.json','{}')), {kind:'invalid_schema'});
console.log('Book ZIP round-trip, folders, CRC, legacy and validation OK');
