import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import express from 'express';
import {PDFDocument} from 'pdf-lib';
import {encodeEngineering,NATIVE_CONSTRUCTORS} from '../src/utils/engineeringHandoff';
const temp=await mkdtemp(path.join(tmpdir(),'engineering-books-'));
process.env.DATA_DIR=temp;process.env.DATABASE_PATH=path.join(temp,'studio.db');
const db=await import('../server/db');await db.initDb();
const {registerEngineeringDocumentRoutes,activeEngineeringSubscription}=await import('../server/engineeringDocumentRoutes');
const {activateSubscription}=await import('../server/subscriptions');
const {getBook,saveBook}=await import('../server/bookStore');
const {registerBookRoutes}=await import('../server/bookRoutes');
const app=express();app.use(express.json({limit:'24mb'}));app.use((req,_res,next)=>{const id=req.get('X-Fixture-User')||'owner';req.principal=(id==='guest'?{id:null,role:'guest',isGuest:true}:{id,role:id==='reader'||id==='subscriber'?'reader':id==='designer'?'furniture_designer':'writer',name:id,firebaseUid:'uid-'+id,isGuest:false}) as any;next();});
registerEngineeringDocumentRoutes(app);registerBookRoutes(app,{buildArtifacts:async()=>({}),publishStored:async()=>({})});
const server=app.listen(0,'127.0.0.1');await new Promise<void>(r=>server.once('listening',r));
const base='http://127.0.0.1:'+(server.address() as any).port;
const send=(bundle:string,user='owner',uid='uid-'+user)=>fetch(base+'/api/engineering/documents',{method:'POST',headers:{'Content-Type':'application/json','X-Fixture-User':user,'X-Engineering-Client':'marketplace-v1','X-Engineering-Uid':uid},body:JSON.stringify({bundle})});
try{
 const now=Date.now(),active={plan:'pro',status:'active',currentPeriodEnd:new Date(now+86400000).toISOString()};
 assert(activeEngineeringSubscription(active,now));assert(!activeEngineeringSubscription({...active,plan:'free'},now));assert(!activeEngineeringSubscription({...active,currentPeriodEnd:new Date(now-1).toISOString()},now));assert(!activeEngineeringSubscription({...active,status:'cancelled'},now));
 await activateSubscription('subscriber','pro','monthly','admin');
 const pdf=await PDFDocument.create();pdf.addPage([841.89,595.28]).drawRectangle({x:40,y:40,width:100,height:50});const bytes=await pdf.save();
 for(const constructor of NATIVE_CONSTRUCTORS){
  const project={schema:'fusionlab.constructor.drawing',version:1,title:'Fixture '+constructor,constructor,source:{dimensions:{width:800,height:900},fixture:true},fields:{},requirements:{}};
  const bundle=encodeEngineering(JSON.stringify(project),bytes,'Editable measurement notes');
  assert.equal((await send(bundle,'guest')).status,401);
  assert.equal((await send(bundle,'owner','wrong')).status,403);
  assert.equal((await send(bundle,'reader')).status,403);
  const subscriber=await send(bundle,'subscriber');assert.equal(subscriber.status,200);const privateBook=await subscriber.json();assert.equal((await getBook(privateBook.id))?.ownerId,'subscriber');
  assert.equal((await fetch(base+'/api/books/'+privateBook.id,{headers:{'X-Fixture-User':'reader'}})).status,404);
  assert.equal((await fetch(base+'/api/books/'+privateBook.id,{headers:{'X-Fixture-User':'subscriber'}})).status,200);
  const designer=await send(bundle,'designer');assert.equal(designer.status,200);assert.equal((await getBook((await designer.json()).id))?.ownerId,'designer');
  const responses=await Promise.all([send(bundle),send(bundle)]);assert(responses.every(r=>r.ok));const [first,second]=await Promise.all(responses.map(r=>r.json()));assert.equal(first.id,second.id);
  const book=(await getBook(first.id))!;assert.equal(book.ownerId,'owner');assert.equal(book.revision,1);assert.equal(book.book.title,project.title);assert.deepEqual(JSON.parse((book.book.engineeringDocument as any).project),project);assert.equal((book.book.engineeringDocument as any).pdfBase64,Buffer.from(bytes).toString('base64'));assert.equal((book.book.chapters as any)[0].sections[0].content,'Editable measurement notes');
  await saveBook({book:{...book.book,title:'Edited '+constructor},ownerId:'owner',expectedRevision:1});assert.equal((await (await send(bundle)).json()).id,first.id);assert.equal((await getBook(first.id))!.book.title,'Edited '+constructor);
  const other=await (await send(bundle,'other')).json();assert.notEqual(other.id,first.id);
  assert.equal((await fetch(base+'/api/books/'+first.id,{headers:{'X-Fixture-User':'other'}})).status,404);
 }
 assert.equal((await send('{}')).status,400);
 console.log('Engineering book import: five native sources, ownership, role checks, exact PDF, editable notes, concurrent deduplication and edit preservation PASS');
}finally{await new Promise<void>(r=>server.close(()=>r()));await rm(temp,{recursive:true,force:true});}
