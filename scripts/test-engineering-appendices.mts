import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib';
import { inspectEngineeringAppendix, mergeEngineeringAppendices, nativeWardrobeAppendix, MAX_WARDROBE_DRAWING_PAGES } from '../src/utils/engineeringAppendices';
const pt=(v:number)=>v*72/25.4;
async function drawing(width:number,height:number,mark:string){
  const doc=await PDFDocument.create();const page=doc.addPage([pt(width),pt(height)]);
  const font=await doc.embedFont(StandardFonts.Helvetica);
  page.drawLine({start:{x:10,y:10},end:{x:200,y:200}});
  page.drawText(mark,{x:20,y:40,font,size:12});
  return doc.save();
}
async function main(){
  const book=await PDFDocument.create();book.addPage([595.28,841.89]);book.addPage([595.28,841.89]);
  const bookBytes=await book.save();
  const a={name:'A3.pdf',bytes:await drawing(420,297,'A3')}, b={name:'A4.pdf',bytes:await drawing(210,297,'A4')};
  assert.deepEqual(await inspectEngineeringAppendix(a),{name:a.name,pages:1,formats:['A3']});
  const merged=await mergeEngineeringAppendices(bookBytes,[a,b]);
  assert.deepEqual(merged.ranges.map(({first,last})=>[first,last]),[[3,3],[4,4]]);
  const parsed=await PDFDocument.load(merged.bytes);
  assert.equal(parsed.getPageCount(),4);
  for(const [index,input] of [a,b].entries()){
    const original=await PDFDocument.load(input.bytes),copy=parsed.getPage(index+2);
    assert.deepEqual(copy.getMediaBox(),original.getPage(0).getMediaBox());
    assert.deepEqual(copy.getCropBox(),original.getPage(0).getCropBox());
    assert.equal(copy.getRotation().angle,original.getPage(0).getRotation().angle);
  }
  const large=await PDFDocument.create();
  for(let i=0;i<64;i++)large.addPage([pt(420),pt(297)]);
  const largeBytes=await large.save();
  const wardrobeProject={schema:'fusionlab.constructor.drawing',version:1,title:'Шафа',constructor:'wardrobe',source:{design:{}},fields:{},requirements:{}};
  assert.equal(nativeWardrobeAppendix(JSON.stringify(wardrobeProject)),true);
  assert.equal(nativeWardrobeAppendix({...wardrobeProject,constructor:'bed'}),false);
  assert.equal(nativeWardrobeAppendix({constructor:'wardrobe'}),false);
  await assert.rejects(inspectEngineeringAppendix({name:'ordinary.pdf',bytes:largeBytes}),/30 аркушів/);
  const wardrobe={name:'wardrobe.pdf',bytes:largeBytes,nativeWardrobe:nativeWardrobeAppendix(wardrobeProject)};
  assert.equal((await inspectEngineeringAppendix(wardrobe)).pages,64);
  const wardrobeMerged=await mergeEngineeringAppendices(bookBytes,[wardrobe]);
  assert.equal(wardrobeMerged.totalPages,66);
  assert.deepEqual([wardrobeMerged.ranges[0].first,wardrobeMerged.ranges[0].last],[3,66]);
  assert.equal((await PDFDocument.load(wardrobeMerged.bytes)).getPageCount(),66);
  for(let i=64;i<=MAX_WARDROBE_DRAWING_PAGES;i++)large.addPage([pt(420),pt(297)]);
  await assert.rejects(inspectEngineeringAppendix({...wardrobe,bytes:await large.save()}),/300 аркушів/);
  const reversed=await mergeEngineeringAppendices(bookBytes,[b,a]);assert.equal(reversed.ranges[0].name,b.name);
  await assert.rejects(inspectEngineeringAppendix({name:'broken.pdf',bytes:new Uint8Array([1,2,3])}));
  await assert.rejects(inspectEngineeringAppendix({name:'wrong.pdf',bytes:await drawing(100,100,'wrong')}));
  const malicious=await PDFDocument.load(a.bytes);malicious.catalog.set(PDFName.of('OpenAction'),malicious.context.obj({S:PDFName.of('JavaScript'),JS:'bad'}));
  await assert.rejects(inspectEngineeringAppendix({name:'action.pdf',bytes:await malicious.save()}));
  await assert.rejects(inspectEngineeringAppendix({name:'action.pdf',bytes:await malicious.save(),nativeWardrobe:true}));
  const annotated=await PDFDocument.load(a.bytes);annotated.getPage(0).node.set(PDFName.of('Annots'),annotated.context.obj([{Subtype:PDFName.of("Text"),Rect:[10,10,20,20]}]));
  await assert.rejects(inspectEngineeringAppendix({name:'annotated.pdf',bytes:await annotated.save()}));
  assert.equal((await PDFDocument.load(bookBytes)).getPageCount(),2);
  console.log('PASS mixed A3/A4 media boxes, order/ranges, original book untouched, malformed/non-ISO/active content rejected');
  if(process.argv[2]&&process.argv[3]){
    const original=new Uint8Array(readFileSync(process.argv[2]));
    const input=process.argv.slice(4).map(path=>({name:path.split(/[\\/]/).pop()!,bytes:new Uint8Array(readFileSync(path))}));
    const result=await mergeEngineeringAppendices(original,input);
    writeFileSync(process.argv[3],result.bytes);
    console.log('PASS actual engineering documentation:',result.bookPages,result.totalPages,result.ranges);
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
