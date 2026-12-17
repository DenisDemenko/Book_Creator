import assert from 'node:assert/strict';
import type { Book } from '../src/types.ts';
import { appendSceneTexts, readSceneTextFile, readSceneTexts, setSceneText } from '../src/utils/sceneImport.ts';

const target = {
  id: 'target', title: 'Draft', chapters: [{ id: 'c0', bookId: 'target', order: 3,
    sections: [{ id: 's0', chapterId: 'c0', title: 'Original', content: '<p>Original</p>', wordCount: 1 }] }],
  characters: [{ id: 'p0', name: 'Лада', surname: 'Ліс', biography: 'Existing profile' }],
} as unknown as Book;
const original = JSON.stringify(target);
const excerpt = '  Їжак [тут] — "рядок".\n\nКінець обірва-\n';
const source = {
  id: 'source', chapters: [{ id: 'c0', sections: [
    { id: 's0', content: 'not the summary', scene: { title: 'One', summary: excerpt,
      characters: [{ characterId: 'p1' }, { characterId: 'p0' }] } },
    { scene: { title: 'Two', summary: 'Далі', characters: [{ characterId: 'p0' }] } },
    { content: 'Do not infer a scene' },
    { scene: { title: 'Blank', summary: '  ', characters: [] } },
  ] }], characters: [{ id: 'p1', name: 'Лада Ліс' }, { id: 'p0', name: 'Міра', biography: 'Private' }],
} as unknown as Book;

const input = readSceneTexts(source);
assert.equal(input.length, 2);
assert.equal(input[0].summary, excerpt);
const out = appendSceneTexts(target, input);
assert.equal(out.chapters.length, 2);
assert.equal(out.characters.length, 1);
assert.equal(out.characters[0].name, 'Міра');
assert.equal(out.characters[0].biography, '');
assert.equal(out.characters[0].bookId, target.id);
assert.notEqual(out.characters[0].id, 'p0');
assert.equal(out.book.chapters[0], target.chapters[0]);
assert.equal(out.book.characters[0], target.characters[0]);
assert.deepEqual(out.chapters[0].cast, ['p0', out.characters[0].id]);
assert.deepEqual(out.chapters[1].cast, [out.characters[0].id]);
for (const [idx, c] of out.chapters.entries()) {
  const section = c.sections[0];
  assert.equal(c.bookId, target.id);
  assert.equal(c.order, idx + 4);
  assert.equal(section.chapterId, c.id);
  assert.equal(section.content, '');
  assert.equal(section.scene?.summary, input[idx].summary);
  assert.equal(section.scene?.sectionId, section.id);
  assert.equal(section.scene?.timelineOrder, idx + 1);
  assert.deepEqual(section.scene?.characters.map(p => p.characterId), c.cast);
}
assert.equal(appendSceneTexts(out.book, input).book, out.book);
assert.equal(appendSceneTexts(target, input.concat(input)).chapters.length, 2);
assert.equal(appendSceneTexts(out.book, [{ ...input[0], summary: 'Revision' }]).chapters.length, 1);
assert.throws(() => readSceneTexts({ ...source, characters: [] }));
assert.throws(() => readSceneTexts({ ...source, chapters: [] }));
assert.throws(() => readSceneTexts({ ...source, characters: [...source.characters, source.characters[0]] }));
assert.throws(() => appendSceneTexts({ ...target, characters: [...target.characters,
  { ...target.characters[0], id: 'different' }] }, input));
const bytes = new TextEncoder().encode(excerpt);
assert.equal(readSceneTextFile(bytes.buffer as ArrayBuffer), excerpt);
assert.throws(() => readSceneTextFile(new Uint8Array([0xff]).buffer));
assert.throws(() => readSceneTextFile(new Uint8Array([32]).buffer));
assert.throws(() => readSceneTextFile(new Uint8Array([65, 0, 66]).buffer));
const text = setSceneText(target, 'c0', 's0', excerpt).chapters[0].sections[0];
assert.equal(text.content, '<p>Original</p>');
assert.equal(text.scene?.summary, excerpt);
const one = out.chapters[0].sections[0];
const revised = setSceneText(out.book, one.chapterId, one.id, 'Edited');
assert.equal(revised.chapters[1].sections[0].scene?.characters, one.scene?.characters);
assert.equal(one.scene?.summary, excerpt);
assert.throws(() => setSceneText(target, 'c0', 'other', excerpt));
assert.equal(JSON.stringify(target), original);
console.log('Scene import passed');
