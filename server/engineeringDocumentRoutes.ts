import type {Express} from 'express';
import {createHash} from 'node:crypto';
import {resolveSubscription} from './subscriptions';
import {requireAuth,can} from './auth';
import {getBook,saveBook,BookRevisionConflict} from './bookStore';
import {importEngineeringDocument} from '../src/utils/importEngineeringDocument';
import {parseEngineering,ENGINEERING_LIMIT} from '../src/utils/engineeringHandoff';
import {hasPermission,canAccessTab} from '../src/utils/rbac';
import type {UserRole} from '../src/types';
export function activeEngineeringSubscription(sub:{plan:string;status:string;currentPeriodEnd:string},now=Date.now()){
 return ['start','pro','ultra','team'].includes(sub.plan)&&sub.status==='active'&&Number.isFinite(Date.parse(sub.currentPeriodEnd))&&Date.parse(sub.currentPeriodEnd)>now;
}
export function registerEngineeringDocumentRoutes(app:Express){
 app.post('/api/engineering/documents',requireAuth,async(req,res)=>{
  res.setHeader('Cache-Control','private, no-store');
  const user=req.principal!;
  const uid='firebaseUid' in user?user.firebaseUid:undefined;
  if(!uid||req.get('X-Engineering-Client')!=='marketplace-v1'||req.get('X-Engineering-Uid')!==uid)return res.status(403).json({error:'Оновіть вхід у Fusion Lab.'});
  const role=user.role as UserRole;
  // Private import is not a storefront or global editor permission.
  const existingEditor=hasPermission(role,'canImportBook')&&canAccessTab(role,'editor')&&await can(user.role,'canEditContent');
  if(role!=='admin'&&role!=='furniture_designer'&&!existingEditor){
   let eligible=false;try{eligible=activeEngineeringSubscription(await resolveSubscription(user.id));}catch{return res.status(503).json({error:'Не вдалося перевірити підписку.'});}
   if(!eligible)return res.status(403).json({error:'Для приватного імпорту потрібна активна платна підписка Fusion Lab.'});
  }
  const {bundle}=req.body??{};
  if(typeof bundle!=='string'||Buffer.byteLength(bundle,'utf8')>ENGINEERING_LIMIT)return res.status(400).json({error:'Некоректний інженерний комплект.'});
  let id='';
  try{
   const parsed=parseEngineering(bundle);
   // Idempotent per owner and original complete package. Never overwrite the existing book.
   const hash=createHash('sha256').update(user.id).update('\0').update(JSON.stringify(parsed)).digest('hex');
   id='BK-ENG-'+[hash.slice(0,8),hash.slice(8,12),hash.slice(12,16),hash.slice(16,20),hash.slice(20,32)].join('-');
   const old=await getBook(id);
   if(old){
    if(old.ownerId!==user.id||!old.book.engineeringDocument)return res.status(409).json({error:'Конфлікт ідентифікатора книги.'});
    return res.json({id,revision:old.revision,existing:true});
   }
   const book=await importEngineeringDocument(new Blob([bundle]),role);
   book.id=id;
   book.visualBible={...book.visualBible,bookId:id};
   book.chapters=book.chapters.map(c=>({...c,bookId:id}));
   book.versionHistory=(book.versionHistory??[]).map(v=>({...v,bookId:id}));
   const saved=await saveBook({book:book as unknown as Record<string,unknown>,ownerId:user.id,beforeWrite:async()=>{
    if(await getBook(id))throw Error('Імпорт вже збережено.');
   }});
   return res.json({id:saved.id,revision:saved.revision,existing:false});
  }catch(e){
   if(id){const old=await getBook(id).catch(()=>null);if(old?.ownerId===user.id&&old.book.engineeringDocument)return res.json({id,revision:old.revision,existing:true});}
   return res.status(e instanceof BookRevisionConflict?409:400).json({error:e instanceof Error?e.message:'Не вдалося імпортувати комплект.'});
  }
 });
}
