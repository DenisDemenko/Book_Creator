import assert from 'node:assert/strict';
import {grabDestinations} from '../server/external/grabDestinations';
import {insertDescriptionIntoBook} from '../src/utils/describeCharacterTransfer';

const ownerId='user';
const book:any={id:'b',title:'B',chapters:[{id:'c',order:1,title:'C',sections:[{order:1,id:'s',content:'before'}]},
  {id:'other',order:2,title:'D',sections:[]}]};
const row={ownerId,book,id:'b',title:'Title',revision:2};
const course:any={ownerId,id:'k',updatedAt:'v',modules:[{id:'m',lessons:[{id:'l',description:'before'}]}]};
const instruction:any={userId:ownerId,id:'i',revision:3,payload:{track:'technical_instruction',
  technical:{title:'Assembly',proposal:{steps:[{title:'start',description:'before',images:['img']}]}}}};
const draft:any={ownerId,id:'d',revision:8,photos:[{photoId:'p',description:'AI',order:1}],notes:[],status:'written',
  structure:{modules:[{lessons:[{lessonId:'l',body:'before',aiFields:['body','goal']}]}]}};
const scan={id:'scan',ownerId,modelId:'grabfusion',status:'submitted',text:'old',updatedAt:'day'};
const stores:any={
  inbox:{listScans:()=>[scan],appendGrabScan:(_:unknown,value:string)=>{scan.text=value;return true;}},
  insert:insertDescriptionIntoBook,
  books:{listBooks:async()=>[row,{...row,id:'private'},{...row,id:'other',ownerId:'other'}],
    getBook:async(id:string)=>id==='private'?{...row,book:{id,privateStore:{}}}:row,
    saveBook:async(p:any)=>{await p.beforeWrite();assert.equal(p.expectedRevision,row.revision);row.book=p.book;row.revision++;}},
  courses:{listCoursesForOwner:()=>[course],updateCourse:(_:string,p:any)=>Object.assign(course,p)},
  express:{listUserDrafts:()=>[instruction],updateDraft:(_:string,p:any)=>Object.assign(instruction.payload,p)},
  pages:(d:any)=>d.kind==='manuscript',
  drafts:{listDrafts:async()=>[draft],mutateDraft:async(_:string,uid:string,fn:any)=>{fn(draft);draft.revision++;return {draft};}}
};
const place=(kind:string,id:string,revision:number|string,field:string,text='voice',uid=ownerId)=>
  grabDestinations(uid,{action:'place',kind,id,revision,field,text},stores);
await place('inbox','scan','day','text');
assert.equal(scan.text,'old\n\nvoice');
const list=await grabDestinations(ownerId,{action:'destinations',kind:'book'},stores);
assert.deepEqual(list.items?.map(i=>i.id),['b']);
assert.ok(!JSON.stringify(list).includes('before'));
await assert.rejects(place('book','b',2,'chapter:c','x','other'),{status:409});
await assert.rejects(place('book','b',2,'chapter:deleted'),{status:409});
await place('book','b',2,'chapter:c');
assert.equal(row.book.chapters[0].sections[0].content,'before\n\nvoice');
assert.equal(row.book.chapters[1].sections.length,0);
await assert.rejects(place('book','b',2,'chapter:c'),{status:409});
await place('book','b',3,'new');
assert.equal(row.book.chapters[2].sections[0].content,'voice');
await place('course','k','v','lesson:m:l');
assert.equal(course.modules[0].lessons[0].description,'before\n\nvoice');
course.status='published';
await assert.rejects(place('course','k','v','lesson:m:l'),{status:409});
await place('instruction','i',3,'step:0');
assert.deepEqual(instruction.payload.technical.proposal.steps[0],{title:'start',description:'before\n\nvoice',images:['img']});
await place('draft','d',8,'lesson:l');
assert.equal(draft.structure.modules[0].lessons[0].body,'before\n\nvoice');
await place('draft','d',9,'extra:p');
assert.equal(draft.photos[0].description,'AI\n\nДоповнення автора — voice');
await place('draft','d',10,'note:p');
assert.equal(draft.notes[0].text,'voice');
await assert.rejects(place('draft','d',11,'note:p','x'.repeat(500)),{status:400});
draft.kind='manuscript';
await place('draft','d',11,'page:p');
assert.equal(draft.photos[0].text,'voice');
draft.status='submitted';
await assert.rejects(place('draft','d',12,'page:p'),{status:409});
console.log('GrabFusion destinations passed');
