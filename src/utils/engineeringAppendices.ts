import { PDFDocument, PDFDict, PDFName, PDFStream, PDFArray, type PDFObject } from 'pdf-lib';

export const MAX_APPENDIX_BYTES = 20 * 1024 * 1024;
export const MAX_APPENDIX_TOTAL = 60 * 1024 * 1024;
export const MAX_APPENDICES = 10;
const MAX_DRAWING_PAGES = 30;
const MAX_BOOK_PAGES = 1000;
const ISO_MM = [[841,1189],[594,841],[420,594],[297,420],[210,297]] as const;
const PT_PER_MM = 72 / 25.4;
export type DrawingAppendix = { name: string; bytes: Uint8Array };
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
  if (pages < 1 || pages > MAX_DRAWING_PAGES) throw new Error('Один комплект має містити від 1 до 30 аркушів.');
  const formats = doc.getPages().map(pageFormat);
  return { doc, info: { name: input.name, pages, formats } };
}
export async function inspectEngineeringAppendix(input: DrawingAppendix): Promise<AppendixInfo> {
  return (await loadAppendix(input)).info;
}
/** Append only. No rasterization, rescaling, reflow, crop, page labels or
 * rewriting of the source drawing title block. Existing book page positions
 * stay stable. The physical range is calculated from the actual PDF bytes. */
export async function mergeEngineeringAppendices(bookBytes: Uint8Array, appendices: readonly DrawingAppendix[]) {
  if (!pdfHeader(bookBytes) || !appendices.length || appendices.length > MAX_APPENDICES ||
      appendices.reduce((sum,a)=>sum+a.bytes.length,0)>MAX_APPENDIX_TOTAL) throw new Error('Перевірте PDF книги та ліміт додатків (10 файлів, 60 МіБ).');
  const book = await PDFDocument.load(bookBytes,{ updateMetadata: false, throwOnInvalidObject: true });
  const bookPages = book.getPageCount();
  if (bookPages < 1 || bookPages > MAX_BOOK_PAGES) throw new Error('Некоректний обсяг PDF книги.');
  const ranges: AppendixRange[] = [];
  let next = bookPages + 1;
  for (const input of appendices) {
    const { doc, info } = await loadAppendix(input);
    if (next+info.pages-1 > MAX_BOOK_PAGES) throw new Error('Загальний комплект перевищує 1000 сторінок.');
    const copies = await book.copyPages(doc,doc.getPageIndices());
    for (const [i,copy] of copies.entries()) {
      if (JSON.stringify(geometry(copy)) !== JSON.stringify(geometry(doc.getPage(i)))) {
        throw new Error('Змінено фізичні межі або орієнтацію аркуша. Експорт зупинено.');
      }
      book.addPage(copy);
    }
    ranges.push({...info,first:next,last:next+info.pages-1});
    next += info.pages;
  }
  const bytes = await book.save({updateFieldAppearances:false,addDefaultPage:false});
  return {bytes,bookPages,totalPages:next-1,ranges};
}
