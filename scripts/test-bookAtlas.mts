import assert from 'node:assert/strict';
import { indexAtlas, searchAtlas } from '../src/utils/bookAtlas.ts';
import type { AtlasBook } from '../src/utils/bookAtlas.ts';

const book = {
  storyWorld: { name:'Test' },
  storyLocations: [{ id:'b', name:'02 · Давня вежа' }, { id:'a', name:'01 · Річка' }],
  chapters: [{ id:'chapter', sections:[
    { id:'skip' },
    ...Array.from({length:1325}, (_,i) => ({
      id:'section'+i, scene:{title:'Scene '+(i+1)},
      setting: i === 660 ? {name:'Промінь',notes:'Локации · 01, 02',locationId:'a'} :
        i === 1324 ? {name:'Поза містом',locationId:'deleted'} : undefined,
    })),
  ]}],
} as unknown as AtlasBook;
const snapshot = JSON.stringify(book);
const index = indexAtlas(book);
assert.equal(index.scenes.length,2);
assert.deepEqual(index.scenes[0].places.map(p=>p.id),['a','b']);
assert.equal(index.links.get('a')?.length,1);
assert.equal(searchAtlas(index, '№0661').places.length,2);
assert.equal(searchAtlas(index,'  ПРОмІнь ').scenes[0].sectionId,'section660');
assert.equal(searchAtlas(index,'вежа').scenes[0].number,661);
assert.equal(searchAtlas(index,'1325').scenes[0].places.length,0);
assert.equal(searchAtlas(index,'missing').scenes.length,0);
assert.equal(indexAtlas({chapters:[]}).world, undefined);
assert.equal(indexAtlas({...book,accessRestricted:true}).places.length,0);
assert.equal(JSON.stringify(book),snapshot);
console.log('Book atlas tests passed');
