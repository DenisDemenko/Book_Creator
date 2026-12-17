import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {Express,Request,RequestHandler,Response} from 'express';
import {requireAuth} from './auth';
import {getBook,listEngineeringBooks,withBookSnapshot,type StoredBook} from './bookStore';
import {drawingMaterialRoot} from './drawingMaterialPath';
import {decodeScanImage,requireExternalToken} from './external/externalApiRoutes';
import {checkSlots,declaredDrawingSlots,type SheetSlots} from '../src/utils/drawingSlots';
import {getAsset,listAssets,readAsset} from './media/mediaLibraryStore';
import {drawingPreview,inspectEngineeringAppendix,nativeWardrobeAppendix} from '../src/utils/engineeringAppendices';

const REV=/^[a-f0-9]{64}$/;
const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const MAX_PHOTO=1536*1024,MAX_COUNT=32,MAX_BOOK_BYTES=24*1024*1024;
const PHOTO_PREFIX='data:image/jpeg;base64,';
type Material={id:string;sheet:number;slot?:number;text:string;image?:string;createdAt:string};
class Rejected extends Error {
  constructor(readonly status:number,message:string){super(message);}
}
const owner=(req:Request)=>String(req.principal?.id??'');
const base64=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(v);
async function sheetSet(book:StoredBook|null,user:string){
  if(!user||!book||book.ownerId!==user||book.book.privateStore)throw new Rejected(404,'Книгу не знайдено або це локальна приватна книга.');
  const bundle=book.book.engineeringDocument as {pdfBase64?:unknown;project?:unknown}|undefined;
  const raw=bundle?.pdfBase64,nativeWardrobe=nativeWardrobeAppendix(bundle?.project);
  if(typeof raw!=='string'||raw.length>Math.ceil(20*1024*1024/3)*4||!base64(raw))throw new Rejected(404,'Збережіть книгу з імпортованим комплектом креслень.');
  const bytes=Buffer.from(raw,'base64');
  const digest=createHash('sha256').update(bytes).digest('hex');
  let info:Awaited<ReturnType<typeof inspectEngineeringAppendix>>;
  try{info=await inspectEngineeringAppendix({name:'Drawing.pdf',bytes,nativeWardrobe});}
  catch{throw new Rejected(422,'Комплект креслень не вдалося перевірити.');}
  return {bookId:book.id,title:book.title,digest,bytes,nativeWardrobe,sheets:info.formats.map((format,i)=>({number:i+1,format}))};
}
const dir=(bookId:string,digest:string)=>path.join(drawingMaterialRoot(bookId),digest);
const materialFilename=(f:string)=>f.endsWith('.json')&&ID.test(f.slice(0,-5));
const missingDir=(e:NodeJS.ErrnoException)=>{if(e.code==='ENOENT')return [];throw e;};
async function records(bookId:string,digest:string):Promise<Material[]> {
  const root=dir(bookId,digest);
  const files=(await fs.readdir(root).catch(missingDir)).filter(materialFilename);
  if(files.length>MAX_COUNT)throw new Rejected(507,'Сховище матеріалів перевищує ліміт.');
  const rows=await Promise.all(files.map(async f=>JSON.parse(await fs.readFile(path.join(root,f),'utf8')) as Material));
  return rows.sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id));
}
async function storedSlots(bookId:string,digest:string):Promise<SheetSlots[]> {
  const file=path.join(dir(bookId,digest),'slots.json');
  try{return JSON.parse(await fs.readFile(file,'utf8')) as SheetSlots[];}
  catch(e){if((e as NodeJS.ErrnoException).code==='ENOENT')return [];throw e;}
}
async function safePlan(raw:unknown,bytes:Uint8Array){
  const specs=await declaredDrawingSlots(bytes);
  if(!Array.isArray(raw)||raw.length>specs.length)throw new Rejected(400,'Некоректний перелік блоків.');
  const plan:SheetSlots[]=[];
  try{
    for(const row of raw){
      if(!row||!Number.isInteger(row.sheet)||row.sheet<1||row.sheet>specs.length||plan.some(p=>p.sheet===row.sheet))throw Error();
      const slots=checkSlots(row.slots,specs[row.sheet-1].page);
      if(slots.length)plan.push({sheet:row.sheet,slots});
    }
  }catch{throw new Rejected(400,'Некоректні координати блока аркуша.');}
  return plan.sort((a,b)=>a.sheet-b.sheet);
}
const acceptableAsset=(a:{mimeType:string;sizeBytes:number})=>['image/jpeg','image/png'].includes(a.mimeType)&&a.sizeBytes>0&&a.sizeBytes<=MAX_PHOTO;
async function fromMedia(assetId:unknown,user:string){
  if(typeof assetId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/.test(assetId))throw new Rejected(400,'Некоректний номер фото.');
  const item=await getAsset(assetId);
  if(!item||item.ownerId!==user||!acceptableAsset(item))throw new Rejected(404,'Доступного фото в медіатеці не знайдено.');
  const f=await readAsset(assetId);
  if(!f||f.record.ownerId!==user||!acceptableAsset({mimeType:f.record.mimeType,sizeBytes:f.bytes.length}))throw new Rejected(404,'Доступного фото в медіатеці не знайдено.');
  const data='data:'+f.record.mimeType+';base64,'+Buffer.from(f.bytes).toString('base64');
  if(!decodeScanImage(data,null))throw new Rejected(400,'Фото в медіатеці пошкоджено.');
  return data;
}
function parsePhoto(value:unknown){
  if(value===undefined||value===null||value==='')return undefined;
  if(typeof value!=='string'||!value.startsWith(PHOTO_PREFIX)||value.length>PHOTO_PREFIX.length+Math.ceil(MAX_PHOTO/3)*4||!base64(value.slice(PHOTO_PREFIX.length)))throw new Rejected(400,'Оберіть фото JPEG до 1,5 МіБ.');
  const v=decodeScanImage(value,null);
  if(!v||v.mimeType!=='image/jpeg'||v.bytes.length>MAX_PHOTO)throw new Rejected(400,'Некоректне фото JPEG.');
  return PHOTO_PREFIX+v.bytes.toString('base64');
}
function exactRevision(requested:unknown,actual:string){
  if(typeof requested!=='string'||!REV.test(requested)||requested!==actual)throw new Rejected(409,'PDF креслень змінився. Оновіть перелік аркушів і виберіть аркуш повторно.');
}
function wrap(fn:(req:Request,res:Response)=>Promise<unknown>):RequestHandler{
  return(req,res)=>{
    res.set('Cache-Control','private, no-store');
    void fn(req,res).catch(e=>{
      if(e instanceof Rejected){res.status(e.status).json({kind:'drawing_material',error:e.message});return;}
      res.status(500).json({kind:'server_error',error:'Не вдалося прочитати або зберегти матеріал аркуша.'});
    });
  };
}
function registerSheetRoutes(app:Express,base:string,auth:RequestHandler){
  app.get(base+'/:bookId',auth,wrap(async(req,res)=>{
    const t=await sheetSet(await getBook(String(req.params.bookId)),owner(req));
    const plan=await storedSlots(t.bookId,t.digest);
    const materials=await records(t.bookId,t.digest);
    return res.json({bookId:t.bookId,title:t.title,digest:t.digest,sheets:t.sheets.map(p=>{
      const slots=plan.find(n=>n.sheet===p.number)?.slots??[];
      return {...p,slots,occupied:materials.filter(m=>m.sheet===p.number&&m.slot!==undefined).map(m=>m.slot)};
    })});
  }));
  app.get(base+'/:bookId/materials',auth,wrap(async(req,res)=>{
    const t=await sheetSet(await getBook(String(req.params.bookId)),owner(req));
    exactRevision(req.query.digest,t.digest);
    const materials=await records(t.bookId,t.digest);
    if(req.query.textOnly==='1') return res.json({materials:materials.map(({id,sheet,slot,text})=>({id,sheet,slot,text}))});
    return res.json({materials});
  }));
  const writeMaterial=wrap(async(req,res)=>{
    const result=await withBookSnapshot(String(req.params.bookId),async(book)=>{
      const t=await sheetSet(book,owner(req));
      exactRevision(req.body?.digest,t.digest);
      const sheet=req.body?.sheet;
      if(!Number.isInteger(sheet)||sheet<1||sheet>t.sheets.length)throw new Rejected(400,'Виберіть дійсний номер аркуша.');
      const input=req.body?.text;
      if(input!==undefined&&(typeof input!=='string'||[...input].length>1200))throw new Rejected(400,'Текст має містити не більше 1200 символів.');
      const text=(typeof input==='string'?input:'').trim();
      const existing=await records(t.bookId,t.digest);
      const editId=req.params.id;
      const previous=editId?existing.find(m=>m.id===editId):undefined;
      if(editId&&!previous)throw new Rejected(404,'Матеріал не знайдено.');
      if(req.body?.expectedText!==undefined && (!previous || previous.text!==req.body.expectedText ||
          previous.sheet!==sheet || previous.slot!==req.body.slot))
        throw new Rejected(409,'Матеріал змінився. Скопіюйте правки й відкрийте аркуш повторно.');
      const assetId=req.body?.assetId;
      if(assetId!==undefined&&req.body?.image)throw new Rejected(400,'Виберіть одне джерело фото.');
      const image=assetId!==undefined?await fromMedia(assetId,owner(req)):req.body?.image?parsePhoto(req.body.image):req.body?.clearImage===true?undefined:previous?.image;
      const slot=req.body?.slot;
      if(slot!==undefined){
        if(Array.from(text).length>260)throw new Rejected(400,"Скоротіть підпис для синього блока до 260 символів.");
        const slots=(await storedSlots(t.bookId,t.digest)).find(row=>row.sheet===sheet)?.slots??[];
        if(!Number.isInteger(slot)||!slots.some(r=>r.number===slot))throw new Rejected(409,'Цей блок недоступний. Оновіть перелік.');
      }
      if(!text&&!image)throw new Rejected(400,'Додайте фото або текст.');
      const root=dir(t.bookId,t.digest);
      if(slot!==undefined&&existing.some(m=>m.id!==editId&&m.sheet===sheet&&m.slot===slot))throw new Rejected(409,'Блок уже зайнятий.');
      if(!previous&&existing.length>=MAX_COUNT)throw new Rejected(413,'Досягнуто ліміт: 32 матеріали на комплект.');
      const item:Material={id:previous?.id??randomUUID(),sheet,text,...(slot!==undefined?{slot}:{}),...(image?{image}:{}),createdAt:previous?.createdAt??new Date().toISOString()};
      const encoded=JSON.stringify(item);
      let bytes=Buffer.byteLength(encoded,'utf8');
      const editions=(await fs.readdir(drawingMaterialRoot(t.bookId)).catch(missingDir)).filter(e=>REV.test(e));
      for(const edition of editions){
        const folder=dir(t.bookId,edition);
        for(const f of (await fs.readdir(folder)).filter(materialFilename)){
          if(edition===t.digest&&previous&&f===previous.id+'.json')continue;
          bytes+=(await fs.stat(path.join(folder,f))).size;
          if(bytes>MAX_BOOK_BYTES)throw new Rejected(413,'Досягнуто ліміт: 24 МіБ матеріалів на книгу.');
        }
      }
      await fs.mkdir(root,{recursive:true,mode:0o700});
      const file=path.join(root,item.id+'.json'),temp=file+'.tmp';
      try{await fs.writeFile(temp,encoded,{mode:0o600,flag:'wx'});await fs.rename(temp,file);}
      finally{await fs.rm(temp,{force:true}).catch(()=>undefined);}
      return {id:item.id,sheet:item.sheet};
    });
    return res.status(req.params.id?200:201).json(result);
  });
  app.post(base+'/:bookId/materials',auth,writeMaterial);
  app.put(base+'/:bookId/materials/:id',auth,writeMaterial);
  app.delete(base+'/:bookId/materials/:id',auth,wrap(async(req,res)=>{
    await withBookSnapshot(String(req.params.bookId),async(book)=>{
      const t=await sheetSet(book,owner(req));
      exactRevision(req.query.digest,t.digest);
      const id=String(req.params.id);
      if(!ID.test(id))throw new Rejected(404,'Матеріал не знайдено.');
      await fs.rm(path.join(dir(t.bookId,t.digest),id+'.json')).catch((e:NodeJS.ErrnoException)=>{if(e.code==='ENOENT')throw new Rejected(404,'Матеріал не знайдено.');throw e;});
    });
    return res.json({ok:true});
  }));
}
export function registerDrawingMaterialBookRoutes(app:Express){
  const base='/api/drawing-materials/books';
  registerSheetRoutes(app,base,requireAuth);
  app.get(base+'/:bookId/library',requireAuth,wrap(async(req,res)=>{
    await sheetSet(await getBook(String(req.params.bookId)),owner(req));
    const photos=(await listAssets(owner(req),{})).filter(acceptableAsset).slice(0,100).map(a=>({id:a.id,title:a.title||a.filename}));
    return res.json({photos});
  }));
  app.put(base+'/:bookId/slots',requireAuth,wrap(async(req,res)=>{
    const plan=await withBookSnapshot(String(req.params.bookId),async book=>{
      const t=await sheetSet(book,owner(req));
      exactRevision(req.body?.digest,t.digest);
      const next=await safePlan(req.body?.plan,t.bytes), old=await storedSlots(t.bookId,t.digest);
      if(old.length&&JSON.stringify(old)!==JSON.stringify(next)){
        if((req.body?.resize!==true&&req.body?.move!==true)||JSON.stringify(req.body?.previousPlan)!==JSON.stringify(old))throw new Rejected(409,'Блоки змінилися. Оновіть аркуш перед редагуванням.');
        const declared=await declaredDrawingSlots(t.bytes);
        const contained=(a:{x:number;y:number;width:number;height:number},b:{x:number;y:number;width:number;height:number})=>a.x>=b.x-.001&&a.y>=b.y-.001&&a.x+a.width<=b.x+b.width+.001&&a.y+a.height<=b.y+b.height+.001;
        if(next.length!==old.length||old.some(p=>{const n=next.find(v=>v.sheet===p.sheet);return !n||n.slots.length!==p.slots.length||p.slots.some(s=>{const v=n.slots.find(k=>k.number===s.number);const envelope=declared[p.sheet-1]?.slots.find(d=>d.number===s.number&&contained(s,d))??s;return !v||(req.body?.move===true?(Math.abs(v.width-s.width)>.001||Math.abs(v.height-s.height)>.001):!contained(v,envelope));});}))throw new Rejected(400,'Збережіть кількість блоків та допустимі розміри. Переміщення не змінює ширину й висоту.');
      }
      const root=dir(t.bookId,t.digest);
      await fs.mkdir(root,{recursive:true,mode:0o700});
      const target=path.join(root,'slots.json'),tmp=target+'.'+randomUUID()+'.tmp';
      try{await fs.writeFile(tmp,JSON.stringify(next),{mode:0o600,flag:'wx'});await fs.rename(tmp,target);}
      finally{await fs.rm(tmp,{force:true}).catch(()=>undefined);}
      return next;
    });
    return res.json({plan});
  }));
}
export function registerDrawingMaterialPhoneRoutes(app:Express,now?:()=>Date){
  const auth=requireExternalToken(now), base='/api/external/v1/photo-drafts/drawing-materials/books';
  app.get(base,auth,wrap(async(req,res)=>res.json({books:await listEngineeringBooks(owner(req))})));
  registerSheetRoutes(app,base,auth);
  app.get(base+'/:bookId/pdf',auth,wrap(async(req,res)=>{
    const drawing=await sheetSet(await getBook(String(req.params.bookId)),owner(req));
    const sendPdf=(bytes:Buffer)=>res.set({
      'Content-Type':'application/pdf',
      'Content-Disposition':'inline; filename="FusionLab-DSTU.pdf"',
      'X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; object-src 'none'",
    }).send(bytes);
    if(req.query.digest!==undefined){
      exactRevision(req.query.digest,drawing.digest);
      const materials=await records(drawing.bookId,drawing.digest);
      if(materials.length){
        const photoSlots=await storedSlots(drawing.bookId,drawing.digest);
        const font=await fs.readFile(process.env.DRAWING_PREVIEW_FONT||'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf');
        const preview=await drawingPreview({name:'Drawing.pdf',bytes:drawing.bytes,materials,photoSlots,nativeWardrobe:drawing.nativeWardrobe},font)
          .catch(()=>{throw new Rejected(422,'Не вдалося розмістити матеріали. Перевірте розміри блоків і довжину підписів.');});
        return sendPdf(Buffer.from(preview));
      }
    }
    return sendPdf(drawing.bytes);
  }));
}
