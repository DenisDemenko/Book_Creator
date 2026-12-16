import assert from 'node:assert/strict';
import {PDFArray,PDFDocument,PDFName,PDFNumber} from 'pdf-lib';
import {readFileSync} from 'node:fs';
import {findPhotoSlots,declaredDrawingSlots,checkSlots} from '../src/utils/drawingSlots';
import {mergeEngineeringAppendices} from '../src/utils/engineeringAppendices';
const page={width:842,height:595,rotation:0};
const pix=new Uint8ClampedArray(842*595*4).fill(255);
for(let y=0;y<595;y++)for(let x=0;x<455;x++)pix[(y*842+x)*4]=0;
const slots=findPhotoSlots(pix,842,595,page);
assert.equal(slots.length,2);
assert(slots.every(r=>r.x>463));
assert.throws(()=>checkSlots([slots[0],{...slots[0],number:2}],page));
const p=slots[0];
for(let y=0;y<595;y++)for(let x=455;x<842;x++)pix[(y*842+x)*4]=0;
assert.deepEqual(findPhotoSlots(pix,842,595,page,[],[p]),[]);
const drawing=await PDFDocument.create(),source=drawing.addPage([841.89,595.276]);
const marker=PDFArray.withContext(drawing.context);
for(const n of [480,345,155,128])marker.push(PDFNumber.of(n));
source.node.set(PDFName.of('FusionLabPhotoSlots'),marker);
source.drawRectangle({x:34,y:101,width:320,height:270,borderWidth:1});
const bytes=await drawing.save();
const d=await declaredDrawingSlots(bytes);assert.equal(d[0].slots.length,1);
const mk=await PDFDocument.create();mk.addPage([595.276,841.89]);const base=await mk.save();
const font=readFileSync(process.env.DRAWING_TEST_FONT||'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf');
const material={id:'sample',sheet:1,slot:1,text:'Опис деталі',createdAt:'2026-12-10T10:00:00Z'};
const withSlots=await mergeEngineeringAppendices(base,[{name:'fixture',bytes,materials:[material],photoSlots:[{sheet:1,slots:d[0].slots}]}],font);
assert.equal(withSlots.totalPages,2);
const without=await mergeEngineeringAppendices(base,[{name:'fixture',bytes,materials:[material]}],font);
assert.equal(without.totalPages,3);
await assert.rejects(()=>mergeEngineeringAppendices(base,[{name:'fixture',bytes,materials:[material,material],photoSlots:[{sheet:1,slots:d[0].slots}]}],font),/один матеріал/i);
console.log('Unoccupied slots, metadata, duplicate guard, inline and clean exports verified.');

const clean=new Uint8ClampedArray(842*595*4).fill(255);
const envelope={number:1,x:480,y:345,width:155,height:128};
// A blue line already printed on the original boundary must not block
// verification of a smaller editor overlay inside the same reserved area.
for(let y=0;y<595;y++)for(let x=0;x<842;x++){
 const py=595-y;
 if((x===480||x===635)&&py>=345&&py<=473||(py===345||py===473)&&x>=480&&x<=635)clean[(y*842+x)*4]=0;
}
const resized={...envelope,width:135,height:110,y:363};
assert.deepEqual(findPhotoSlots(clean,842,595,page,[envelope],[resized]),[resized]);
assert.throws(()=>checkSlots([{...resized,width:100}],page));
const blocked=clean.slice();blocked[((595-400)*842+520)*4]=0;
assert.deepEqual(findPhotoSlots(blocked,842,595,page,[envelope],[resized]),[]);
const resizedExport=await mergeEngineeringAppendices(base,[{name:'fixture',bytes,materials:[material],photoSlots:[{sheet:1,slots:[resized]}]}],font);
assert.equal(resizedExport.totalPages,2);
assert.deepEqual((await PDFDocument.load(resizedExport.bytes)).getPage(1).getSize(),source.getSize());
console.log('Resized drawing field: blank-area verification, collision rejection and original scale preservation verified.');

const moved={...envelope,x:650,y:150};
assert.deepEqual(checkSlots([moved],page),[moved]);
assert.deepEqual(findPhotoSlots(clean,842,595,page,[envelope],[moved]),[moved]);
const obstructed=clean.slice();obstructed[((595-200)*842+700)*4]=0;
assert.deepEqual(findPhotoSlots(obstructed,842,595,page,[envelope],[moved]),[]);
assert.throws(()=>checkSlots([{...moved,x:800}],page));
assert.throws(()=>checkSlots([moved,{...moved,number:2}],page));
const movedExport=await mergeEngineeringAppendices(base,[{name:'fixture',bytes,materials:[material],photoSlots:[{sheet:1,slots:[moved]}]}],font);
assert.equal(movedExport.totalPages,2);
assert.deepEqual((await PDFDocument.load(movedExport.bytes)).getPage(1).getSize(),source.getSize());
console.log('Moved slot: blank area, overlap, page bounds and vector sheet size regression.');

// GrabFusion's preview renders both filled slots without changing page numbering or the source.
const {drawingPreview}=await import('../src/utils/engineeringAppendices');
const fixture=await PDFDocument.create();
for(let i=0;i<2;i++)fixture.addPage([1190.55,841.89]);
const original=await fixture.save(),before=original.slice();
const plan=[1,2].map(sheet=>({sheet,slots:[{number:1,x:925,y:500,width:196,height:151},{number:2,x:925,y:335,width:196,height:151}]}));
const previewInput={name:'Plate.pdf',bytes:original,photoSlots:plan,materials:[
  {...material,text:'Текст'},
  {...material,id:'two',slot:2,text:'Перевірка українського підпису до креслення пластини. Розміри в мм.'}
]};
const preview=await drawingPreview(previewInput,font);
assert.deepEqual(original,before);
const rendered=await PDFDocument.load(preview);
assert.equal(rendered.getPageCount(),2);
assert.equal(rendered.getPage(0).getWidth(),1190.55);
assert.ok(rendered.getPage(0).node.Contents());
assert.ok(!rendered.getPage(1).node.Contents());
await assert.rejects(()=>drawingPreview({...previewInput,materials:[material,material]},font));
console.log('GrabFusion preview: two occupied blocks, source intact, page 2 unchanged.');
