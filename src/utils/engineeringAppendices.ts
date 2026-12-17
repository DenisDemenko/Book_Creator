import { PDFDocument, PDFDict, PDFName, PDFStream, PDFArray, rgb, type PDFObject, type PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { SheetMaterial } from './drawingMaterials';
import {checkSlots,type PhotoSlot,type SheetSlots} from './drawingSlots';
import {isNativeDrawingProject} from './engineeringHandoff';

export const MAX_APPENDIX_BYTES = 20 * 1024 * 1024;
export const MAX_APPENDIX_TOTAL = 60 * 1024 * 1024;
export const MAX_APPENDICES = 10;
const MAX_DRAWING_PAGES = 30;
// A wardrobe may have one or more manufacturing pages per panel, plus
// hardware and cutting sheets. Keep the ordinary upload limit and all
// byte/complexity/active-content checks; only native wardrobe packages
// get a larger, bounded page allowance.
export const MAX_WARDROBE_DRAWING_PAGES = 300;
export function nativeWardrobeAppendix(project:unknown):boolean {
  try { const p=typeof project==='string'?JSON.parse(project):project;return isNativeDrawingProject(p)&&p.constructor==='wardrobe'; }
  catch {return false;}
}
const MAX_BOOK_PAGES = 1000;
const ISO_MM = [[841,1189],[594,841],[420,594],[297,420],[210,297]] as const;
const PT_PER_MM = 72 / 25.4;
export type DrawingAppendix = { name: string; bytes: Uint8Array; materials?: readonly SheetMaterial[]; photoSlots?: readonly SheetSlots[]; nativeWardrobe?: boolean };
export type AppendixInfo = { name: string; pages: number; formats: string[] };
export type AppendixRange = AppendixInfo & { first: number; last: number };

function pdfHeader(bytes: Uint8Array) {
  return bytes.length >= 5 && bytes[0] === 37 && bytes[1] === 80 && bytes[2] === 68 &&
    bytes[3] === 70 && bytes[4] === 45;
}
function noActiveContent(pdf: PDFDocument) {
  const banned = ['OpenAction','AA','AcroForm','EmbeddedFiles','JavaScript','JS','RichMedia','AF','XFA'];
  const unsafeActions = new Set(['/JavaScript','/Launch','/SubmitForm','/ImportData','/GoToR','/URI','/Rendition','/RichMediaExecute']);
  const pending:PDFObject[] = [pdf.catalog,...pdf.context.enumerateIndirectObjects().map(([,o])=>o)];
  const seen = new Set<PDFObject>();
  while(pending.length){
    const o=pending.pop()!;
    if(seen.has(o))continue;
    seen.add(o);
    if(seen.size>500000)throw new Error('PDF надто складний для локального імпорту.');
    if(o instanceof PDFStream){pending.push(o.dict);continue;}
    if(o instanceof PDFArray){for(let i=0;i<o.size();i++)pending.push(o.get(i));continue;}
    if(!(o instanceof PDFDict))continue;
    const annots=o.lookup(PDFName.of('Annots'));
    if(banned.some(key=>o.has(PDFName.of(key))) || (annots!==undefined&&(!(annots instanceof PDFArray)||annots.size()>0)) ||
      unsafeActions.has(String(o.lookup(PDFName.of('S')))) || String(o.lookup(PDFName.of('Type')))==='/EmbeddedFile'){
      throw new Error('Інженерний PDF містить активні елементи або вкладені файли. Експортуйте чистий PDF з Drawing Studio.');
    }
    for(const [,value] of o.entries())pending.push(value);
  }
}
type Page = ReturnType<PDFDocument['getPage']>;
function geometry(page: Page) {
  return [page.getMediaBox(), page.getCropBox(), page.getBleedBox(), page.getTrimBox(), page.getArtBox(), page.getRotation().angle];
}
function pageFormat(page: Page) {
  const { width, height, x, y } = page.getMediaBox();
  const crop = page.getCropBox();
  if (![width,height,x,y,crop.width,crop.height,crop.x,crop.y].every(Number.isFinite) ||
      Math.abs(x) > .01 || Math.abs(y) > .01 || Math.abs(crop.x-x) > .01 || Math.abs(crop.y-y) > .01 ||
      Math.abs(crop.width-width) > .01 || Math.abs(crop.height-height) > .01 ||
      ![0,90,180,270].includes(page.getRotation().angle)) throw new Error('Непідтримувана область або орієнтація аркуша.');
  if (page.node.has(PDFName.of('UserUnit'))) throw new Error('Нестандартна одиниця виміру PDF.');
  const [short,long] = [width,height].sort((a,b)=>a-b);
  const index = ISO_MM.findIndex(([a,b])=>Math.abs(short-a*PT_PER_MM)<=2 && Math.abs(long-b*PT_PER_MM)<=2);
  if (index < 0) throw new Error('Інженерні аркуші повинні бути формату A0–A4.');
  return 'A'+index;
}
async function loadAppendix(input: DrawingAppendix) {
  if (!input.name || input.name.length > 255 || !input.bytes.length || input.bytes.length > MAX_APPENDIX_BYTES || !pdfHeader(input.bytes)) {
    throw new Error('Оберіть непорожній PDF-додаток до 20 МіБ.');
  }
  const doc = await PDFDocument.load(input.bytes, { updateMetadata: false, throwOnInvalidObject: true });
  noActiveContent(doc);
  const pages = doc.getPageCount();
  const maxPages=input.nativeWardrobe===true?MAX_WARDROBE_DRAWING_PAGES:MAX_DRAWING_PAGES;
  if (pages < 1 || pages > maxPages) throw new Error('Один комплект має містити від 1 до '+maxPages+' аркушів.');
  const formats = doc.getPages().map(pageFormat);
  return { doc, info: { name: input.name, pages, formats } };
}
export async function inspectEngineeringAppendix(input: DrawingAppendix): Promise<AppendixInfo> {
  return (await loadAppendix(input)).info;
}
function wrapNote(text:string,font:PDFFont,width:number,size:number){
  const rows:string[]=[];
  for(const line of text.split(/\r?\n/)){
    let row='';
    for(const letter of Array.from(line)){
      if(row&&font.widthOfTextAtSize(row+letter,size)>width){rows.push(row.trimEnd());row=letter.trimStart();}
      else row+=letter;
    }
    rows.push(row.trimEnd());
  }
  return rows;
}
async function addMaterialPage(book:PDFDocument,font:PDFFont,m:SheetMaterial,index:number){
  if(!m.text.trim()&&!m.image)throw Error('Матеріал аркуша порожній.');
  if(Array.from(m.text).length>1200)throw Error('Матеріал аркуша надто довгий.');
  const page=book.addPage([210*PT_PER_MM,297*PT_PER_MM]);
  const ink=rgb(.08,.13,.20), label=rgb(.17,.35,.43), top=page.getHeight()-70;
  const left=48,right=page.getWidth()-48,w=right-left;
  page.drawText('Матеріал до креслення · аркуш '+m.sheet,{x:left,y:top,font,size:17,color:ink});
  page.drawText('Додаток '+index+' · оригінальний аркуш не змінено',{x:left,y:top-24,font,size:10,color:label});
  page.drawLine({start:{x:left,y:top-34},end:{x:right,y:top-34},thickness:.6,color:label});
  let y=top-48;
  if(m.image){
    const img=await embedMaterialImage(book,m.image);
    const size=img.scaleToFit(w,330);
    page.drawImage(img,{x:left+(w-size.width)/2,y:y-size.height,width:size.width,height:size.height});
    y-=size.height+22;
  }
  const content=m.text.replace(/[\t\u0000-\u0008\u000b-\u001f\u007f]/g,' ');
  const rows=wrapNote(content,font,w,11);
  if(y-(rows.length-1)*15<46)throw Error('Скоротіть текст матеріалу або розділіть його на кілька записів.');
  for(const row of rows){if(row)page.drawText(row,{x:left,y,font,size:11,color:ink});y-=15;}
}
async function embedMaterialImage(book:PDFDocument,source:string){
 if(source.length>2097175)throw Error('Фото матеріалу завелике.');
 if(source.startsWith('data:image/jpeg;base64,'))return book.embedJpg(source);
 if(source.startsWith('data:image/png;base64,'))return book.embedPng(source);
 throw Error('Некоректне фото матеріалу.');
}
async function drawPhotoSlot(book:PDFDocument,page:Page,slot:PhotoSlot,font:PDFFont|undefined,m?:SheetMaterial){
 const blue=rgb(.08,.32,.78), pad=6;
 page.drawRectangle({x:slot.x,y:slot.y,width:slot.width,height:slot.height,borderColor:blue,borderWidth:1.1});
 if(!m)return; // Empty editable target, no text crosses its verified blank area.
 if(!font)throw Error('Шрифт матеріалів недоступний.');
 const clean=m.text.replace(/[\t\u0000-\u0008\u000b-\u001f\u007f]/g,' ');
 let size=8, leading=10;
 let rows=clean.trim()?wrapNote(clean,font,slot.width-pad*2,size):[];
 while(size>5 && rows.length*leading+pad*2+(m.image?30+pad:0)>slot.height){
  size-=.5;leading=size*1.25;
  rows=wrapNote(clean,font,slot.width-pad*2,size);
 }
 const textHeight=rows.length*leading;
 const contentHeight=slot.height-pad*2-(rows.length?textHeight+(m.image?pad:0):0);
 if(contentHeight<(m.image?30:0))throw Error('Підпис не вміщується в синій блок. Скоротіть текст або додайте матеріал після креслення.');
 if(m.image){
  const img=await embedMaterialImage(book,m.image);
  const fit=img.scaleToFit(slot.width-pad*2,contentHeight);
  page.drawImage(img,{x:slot.x+(slot.width-fit.width)/2,y:slot.y+slot.height-pad-(contentHeight+fit.height)/2,width:fit.width,height:fit.height});
 }
 rows.forEach((row,i)=>{
  if(!row)return;
  const y=m.image?slot.y+pad+(rows.length-i-1)*leading:slot.y+slot.height-pad-size-i*leading;
  page.drawText(row,{x:slot.x+pad,y,font,size,color:rgb(.08,.13,.20)});
 });
}
/** Append only. No rasterization, rescaling, reflow, crop, page labels or
 * rewriting of the source drawing title block. Existing book page positions
 * stay stable. The physical range is calculated from the actual PDF bytes. */
export async function mergeEngineeringAppendices(bookBytes: Uint8Array, appendices: readonly DrawingAppendix[], materialFontBytes?:Uint8Array) {
  if (!pdfHeader(bookBytes) || !appendices.length || appendices.length > MAX_APPENDICES ||
      appendices.reduce((sum,a)=>sum+a.bytes.length,0)>MAX_APPENDIX_TOTAL) throw new Error('Перевірте PDF книги та ліміт додатків (10 файлів, 60 МіБ).');
  const book = await PDFDocument.load(bookBytes,{ updateMetadata: false, throwOnInvalidObject: true });
  const bookPages = book.getPageCount();
  if (bookPages < 1 || bookPages > MAX_BOOK_PAGES) throw new Error('Некоректний обсяг PDF книги.');
  const ranges: AppendixRange[] = [];
  let font:PDFFont|undefined;
  if(appendices.some(a=>a.materials?.length)){
    if(!materialFontBytes?.length)throw Error('Не вдалося завантажити український шрифт для матеріалів.');
    book.registerFontkit(fontkit);
    font=await book.embedFont(materialFontBytes);
  }
  let next = bookPages + 1;
  for (const input of appendices) {
    const { doc, info } = await loadAppendix(input);
    const materials=input.materials??[];
    if(materials.length>32||materials.some(m=>!Number.isInteger(m.sheet)||m.sheet<1||m.sheet>info.pages))throw Error('Є матеріал без відповідного аркуша.');
    const slotsBySheet=new Map<number,PhotoSlot[]>();
    for(const row of input.photoSlots??[]){
      if(!Number.isInteger(row.sheet)||row.sheet<1||row.sheet>info.pages||slotsBySheet.has(row.sheet))throw Error('Некоректний аркуш блока.');
      const p=doc.getPage(row.sheet-1);
      slotsBySheet.set(row.sheet,checkSlots(row.slots,{...p.getSize(),rotation:p.getRotation().angle}));
    }
    const inline=(m:SheetMaterial)=>m.slot!==undefined&&slotsBySheet.get(m.sheet)?.some(s=>s.number===m.slot);
    for(const m of materials){
      if(m.slot!==undefined&&slotsBySheet.size&&!inline(m))throw Error('Синій блок матеріалу відсутній на цьому аркуші.');
      if(inline(m)&&materials.filter(a=>a.sheet===m.sheet&&a.slot===m.slot).length!==1)throw Error('Один синій блок може містити лише один матеріал.');
    }
    const total=info.pages+materials.filter(m=>!inline(m)).length;
    if (next+total-1 > MAX_BOOK_PAGES) throw new Error('Загальний комплект перевищує 1000 сторінок.');
    const copies = await book.copyPages(doc,doc.getPageIndices());
    for (const [i,copy] of copies.entries()) {
      if (JSON.stringify(geometry(copy)) !== JSON.stringify(geometry(doc.getPage(i)))) {
        throw new Error('Змінено фізичні межі або орієнтацію аркуша. Експорт зупинено.');
      }
      book.addPage(copy);
      for(const slot of slotsBySheet.get(i+1)??[])await drawPhotoSlot(book,copy,slot,font,materials.find(m=>m.sheet===i+1&&m.slot===slot.number));
      for(const material of materials.filter(m=>m.sheet===i+1&&!inline(m)))await addMaterialPage(book,font!,material,ranges.length+1);
    }
    ranges.push({...info,first:next,last:next+total-1});
    next += total;
  }
  const bytes = await book.save({updateFieldAppearances:false,addDefaultPage:false});
  return {bytes,bookPages,totalPages:next-1,ranges};
}


/** GrabFusion preview keeps all original page numbers. Attachments follow the numbered sheets. */
export async function drawingPreview(input:DrawingAppendix, fontBytes:Uint8Array){
  const {doc,info}=await loadAppendix(input);
  doc.registerFontkit(fontkit);
  const font=await doc.embedFont(fontBytes);
  const occupied=new Set<string>();
  let index=0;
  for(const material of input.materials??[]){
    const {sheet,slot}=material;
    if(!Number.isInteger(sheet)||sheet<1||sheet>info.pages)throw Error('Аркуш не знайдено.');
    if(slot===undefined){await addMaterialPage(doc,font,material,++index);continue;}
    const page=doc.getPage(sheet-1);
    const plan=input.photoSlots?.find(row=>row.sheet===sheet);
    const box=checkSlots(plan?.slots??[],{...page.getSize(),rotation:page.getRotation().angle}).find(b=>b.number===slot);
    const key=sheet+':'+slot;
    if(!box||occupied.has(key))throw Error('Перевірте розміщення матеріалу в синьому блоці.');
    occupied.add(key);
    await drawPhotoSlot(doc,page,box,font,material);
  }
  return doc.save({updateFieldAppearances:false,addDefaultPage:false});
}
