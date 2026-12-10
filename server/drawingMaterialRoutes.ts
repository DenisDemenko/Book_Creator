import {createHash,randomUUID} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type {Express,Request,RequestHandler,Response} from 'express';
import {requireAuth} from './auth';
import {getBook,listEngineeringBooks,withBookSnapshot,type StoredBook} from './bookStore';
import {drawingMaterialRoot} from './drawingMaterialPath';
import {decodeScanImage,requireExternalToken} from './external/externalApiRoutes';
import {inspectEngineeringAppendix} from '../src/utils/engineeringAppendices';

const REV=/^[a-f0-9]{64}$/;
const ID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const MAX_PHOTO=1536*1024,MAX_COUNT=32,MAX_BOOK_BYTES=24*1024*1024;
const PHOTO_PREFIX='data:image/jpeg;base64,';
type Material={id:string;sheet:number;text:string;image?:string;createdAt:string};
class Rejected extends Error {
  constructor(readonly status:number,message:string){super(message);}
}
const owner=(req:Request)=>String(req.principal?.id??'');
const base64=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length%4===0&&/^[A-Za-z0-9+/]+={0,2}$/.test(v);
async function sheetSet(book:StoredBook|null,user:string){
  if(!user||!book||book.ownerId!==user||book.book.privateStore)throw new Rejected(404,'Книгу не знайдено або це локальна приватна книга.');
  const raw=(book.book.engineeringDocument as {pdfBase64?:unknown}|undefined)?.pdfBase64;
  if(typeof raw!=='string'||raw.length>Math.ceil(20*1024*1024/3)*4||!base64(raw))throw new Rejected(404,'Збережіть книгу з імпортованим комплектом креслень.');
  const bytes=Buffer.from(raw,'base64');
  const digest=createHash('sha256').update(bytes).digest('hex');
  let info:Awaited<ReturnType<typeof inspectEngineeringAppendix>>;
  try{info=await inspectEngineeringAppendix({name:'Drawing.pdf',bytes});}
  catch{throw new Rejected(422,'Комплект креслень не вдалося перевірити.');}
  return {bookId:book.id,title:book.title,digest,sheets:info.formats.map((format,i)=>({number:i+1,format}))};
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
  app.get(base+'/:bookId',auth,wrap(async(req,res)=>res.json(await sheetSet(await getBook(String(req.params.bookId)),owner(req)))));
  app.get(base+'/:bookId/materials',auth,wrap(async(req,res)=>{
    const t=await sheetSet(await getBook(String(req.params.bookId)),owner(req));
    exactRevision(req.query.digest,t.digest);
    return res.json({materials:await records(t.bookId,t.digest)});
  }));
  app.post(base+'/:bookId/materials',auth,wrap(async(req,res)=>{
    const result=await withBookSnapshot(String(req.params.bookId),async(book)=>{
      const t=await sheetSet(book,owner(req));
      exactRevision(req.body?.digest,t.digest);
      const sheet=req.body?.sheet;
      if(!Number.isInteger(sheet)||sheet<1||sheet>t.sheets.length)throw new Rejected(400,'Виберіть дійсний номер аркуша.');
      const input=req.body?.text;
      if(input!==undefined&&(typeof input!=='string'||[...input].length>1200))throw new Rejected(400,'Текст має містити не більше 1200 символів.');
      const text=(typeof input==='string'?input:'').trim();
      const image=parsePhoto(req.body?.image);
      if(!text&&!image)throw new Rejected(400,'Додайте фото або текст.');
      const root=dir(t.bookId,t.digest);
      if((await records(t.bookId,t.digest)).length>=MAX_COUNT)throw new Rejected(413,'Досягнуто ліміт: 32 матеріали на комплект.');
      const item:Material={id:randomUUID(),sheet,text,...(image?{image}:{}),createdAt:new Date().toISOString()};
      const encoded=JSON.stringify(item);
      let bytes=Buffer.byteLength(encoded,'utf8');
      const editions=(await fs.readdir(drawingMaterialRoot(t.bookId)).catch(missingDir)).filter(e=>REV.test(e));
      for(const edition of editions){
        const folder=dir(t.bookId,edition);
        for(const f of (await fs.readdir(folder)).filter(materialFilename)){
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
    return res.status(201).json(result);
  }));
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
export function registerDrawingMaterialBookRoutes(app:Express){registerSheetRoutes(app,'/api/drawing-materials/books',requireAuth);}
export function registerDrawingMaterialPhoneRoutes(app:Express,now?:()=>Date){
  const auth=requireExternalToken(now), base='/api/external/v1/photo-drafts/drawing-materials/books';
  app.get(base,auth,wrap(async(req,res)=>res.json({books:await listEngineeringBooks(owner(req))})));
  registerSheetRoutes(app,base,auth);
}
