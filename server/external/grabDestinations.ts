import { randomUUID } from 'node:crypto';
import type { Book } from '../../src/types';
import type { StoredDraft } from './photoDraftStore';

type Storage = {
  inbox: Pick<typeof import('./externalApiStore'), 'listScans'|'appendGrabScan'>;
  books: Pick<typeof import('../bookStore'), 'listBooks'|'getBook'|'saveBook'>;
  courses: Pick<typeof import('../courseStore'), 'listCoursesForOwner'|'updateCourse'>;
  express: Pick<typeof import('../expressStore'), 'listUserDrafts'|'updateDraft'>;
  drafts: Pick<typeof import('./photoDraftStore'), 'listDrafts'|'mutateDraft'>;
  insert: typeof import('../../src/utils/describeCharacterTransfer').insertDescriptionIntoBook;
  pages: typeof import('../../shared/photoDraftContract').hasPageText;
};
type Field = {id:string; title:string};
type Item = Field & {revision:string|number; fields:Field[]};
function conflict():never {
  throw Object.assign(new Error('Оновіть перелік і знову виберіть місце вставлення.'),{status:409});
}
function append(old:string|null|undefined,text:string,max=200000) {
  const value=old ? old+'\n\n'+text : text;
  if ([...value].length>max) throw Object.assign(new Error('Ліміт поля разом із наявним текстом — '+max+' символів.'),{status:400});
  return value;
}
function draftFields(d:StoredDraft,pages:boolean) {
  const fields:Field[]=[];
  if (d.submitted || ['submitted','discarded'].includes(d.status) || d.job?.status==='running') return fields;
  if (d.status!=='collecting') for(const m of d.structure?.modules||[]) {
    for(const l of m.lessons) fields.push({id:'lesson:'+l.lessonId,title:m.title+' · '+l.title});
  }
  for(const p of d.photos) {
    if(p.status==='processing') continue;
    fields.push({id:(pages?'page:':'note:')+p.photoId,title:(pages?'Сторінка ':'Власний опис фото ')+p.order});
    if(!pages && p.description) fields.push({id:'extra:'+p.photoId,title:'Доповнити опис ШІ · '+p.order});
  }
  return fields;
}

// Only labels and version tokens leave Studio. Resolve the destination again on every write.
export async function grabDestinations(uid:string,b:Record<string,unknown>,s:Storage) {
  const write=b.action==='place';
  const text=typeof b.text==='string'?b.text.trim():'';
  if(!uid || (write && (!text || text.length>200000 || typeof b.id!=='string' || typeof b.field!=='string'))) conflict();
  const items:Item[]=[];
  function choose(item:Item) {
    if (!write) {if(item.fields.length) items.push(item);return false;}
    if (b.id!==item.id) return false;
    if (item.revision!==b.revision || !item.fields.some(f=>f.id===b.field)) conflict();
    return true;
  }
  if (b.kind==='book') {
    for(const meta of await s.books.listBooks(uid)) {
      if(meta.ownerId!==uid || (write && meta.id!==b.id)) continue;
      const row=await s.books.getBook(meta.id);
      if(!row || row.ownerId!==uid || row.book.privateStore || row.book.id!==meta.id) continue;
      const book=row.book as unknown as Book;
      if(!Array.isArray(book.chapters)) continue;
      const fields=book.chapters.map(c=>({id:'chapter:'+c.id,title:c.order+'. '+c.title}));
      fields.push({id:'new',title:'Нова глава · Транскрибація'});
      if(!choose({id:meta.id,title:row.title,revision:row.revision,fields})) continue;
      const chapterId=b.field==='new'?'chap-'+randomUUID():String(b.field).slice(8);
      const chapters=[...book.chapters];
      if(b.field==='new') chapters.push({id:chapterId,bookId:book.id,title:'Транскрибація',
        order:1+Math.max(0,...chapters.map(c=>c.order)),sections:[]});
      if(!chapterId || chapterId.trim()!==chapterId || !chapters.some(c=>c.id===chapterId)) conflict();
      const result=s.insert({...book,chapters},{origin:'author',text,title:'Транскрибація',chapterId},{chapterId,withPhoto:false});
      if(!result || result.chapterId!==chapterId) conflict();
      await s.books.saveBook({ownerId:uid,expectedRevision:row.revision,book:result.book as unknown as Record<string,unknown>,
        beforeWrite:async()=>{
          const current=await s.books.getBook(meta.id);
          if(!current || current.ownerId!==uid || current.revision!==row.revision || current.book.privateStore) conflict();
        }});
      return {saved:true,studioUrl:'/projects/'+encodeURIComponent(meta.id)+'/editor?from=grabfusion'};
    }
  } else if (b.kind==='course') {
    for(const c of s.courses.listCoursesForOwner(uid)) {
      if(c.ownerId!==uid || c.status==='published') continue;
      const fields=[{id:'description',title:'Опис курсу'}];
      for(const m of c.modules) {
        fields.push({id:'module:'+m.id,title:m.title+' · Опис'});
        for(const l of m.lessons) fields.push({id:'lesson:'+m.id+':'+l.id,title:m.title+' · '+l.title});
      }
      if(!choose({id:c.id,title:c.title,revision:c.updatedAt,fields})) continue;
      const patch=b.field==='description'?{description:append(c.description,text)}:{modules:c.modules.map(m=>{
        if(b.field==='module:'+m.id) return {...m,summary:append(m.summary,text)};
        return {...m,lessons:m.lessons.map(l=>b.field==='lesson:'+m.id+':'+l.id?{...l,description:append(l.description,text)}:l)};
      })};
      if(!s.courses.updateCourse(c.id,patch)) conflict();
      return {saved:true};
    }
  } else if (b.kind==='wizard' || b.kind==='instruction') {
    for(const d of s.express.listUserDrafts(uid)) {
      const p=d.payload, tech=p.technical;
      const instruction=['instruction','technical_instruction'].includes(p.track||'');
      if(d.userId!==uid || instruction!==(b.kind==='instruction')) continue;
      const proposal=tech?.proposal as {title?:string;description?:string;privateStore?:unknown;steps?:{title:string;description:string}[]}|undefined;
      if(tech?.privateStore || proposal?.privateStore) continue;
      const fields=[{id:'synopsis',title:'Синопсис'}];
      if(instruction && proposal && typeof proposal==='object') {
        fields.splice(0,1,{id:'description',title:'Опис інструкції'});
        if(Array.isArray(proposal.steps)) proposal.steps.forEach((step,i)=>fields.push({id:'step:'+i,title:(i+1)+'. '+step.title}));
      }
      if(!choose({id:d.id,title:String(proposal?.title||tech?.title||p.seed||p.track||d.id).slice(0,140),revision:d.revision,fields})) continue;
      if(b.field==='synopsis') {
        if(!s.express.updateDraft(d.id,{synopsis:append(p.synopsis,text,100000)},d.revision)) conflict();
      } else {
        if(!proposal) conflict();
        const updated=b.field==='description'?{...proposal,description:append(proposal.description,text)}:
          {...proposal,steps:proposal.steps!.map((step,i)=>b.field==='step:'+i?{...step,description:append(step.description,text)}:step)};
        if(!s.express.updateDraft(d.id,{technical:{...tech,proposal:updated}},d.revision)) conflict();
      }
      return {saved:true};
    }
  } else if(b.kind==='inbox') {
    for(const scan of await s.inbox.listScans(uid,{statuses:['submitted']})) {
      if(scan.ownerId!==uid || scan.status!=='submitted' || scan.modelId!=='grabfusion') continue;
      if(scan.bookId) {
        const row=await s.books.getBook(scan.bookId);
        if(!row || row.ownerId!==uid || row.book.privateStore) continue;
      }
      const title=[scan.batchBookTitle,scan.chapterTitle,scan.sectionTitle,scan.batchOrder].filter(Boolean).join(' · ');
      if(!choose({id:scan.id,title:title||scan.id,revision:scan.updatedAt,fields:[{id:'text',title:'Текст у вхідних'}]})) continue;
      if(!await s.inbox.appendGrabScan(scan,append(scan.text,text))) conflict();
      return {saved:true};
    }
  } else if(b.kind==='draft') {
    const item=(d:StoredDraft)=>({id:d.id,title:({book:'Книга',instruction:'Інструкція',course:'Курс',manuscript:'Рукопис'})[d.kind]+' · '+(d.title||d.newBookTitle||d.id),revision:d.revision,fields:draftFields(d,s.pages(d))});
    if(!write) {
      for(const d of await s.drafts.listDrafts(uid)) if(d.ownerId===uid) choose(item(d));
    } else {
      const saved=await s.drafts.mutateDraft(String(b.id),uid,d=>{
        if(d.ownerId!==uid || !choose(item(d))) conflict();
        const now=new Date().toISOString();
        for(const m of d.structure?.modules||[]) for(const l of m.lessons) if(b.field==='lesson:'+l.lessonId) {
          l.body=append(l.body,text,20000);
          l.aiFields=l.aiFields.filter(f=>f!=='body');
          l.suggestion=null;
          return;
        }
        const [mode,id]=String(b.field).split(':');
        const photo=d.photos.find(p=>p.photoId===id);
        if(!photo) conflict();
        photo.updatedAt=now;
        if(mode==='page') {
          photo.text=append(photo.text,text,20000);
          photo.textEdited=true;photo.status='described';photo.error=null;
        } else if(mode==='extra') {
          photo.description=append(photo.description,'Доповнення автора — '+text,20000);
        } else {
          const note=d.notes.find(n=>n.photoIds.length===1 && n.photoIds[0]===id);
          if(note) {note.text=append(note.text,text,500);note.updatedAt=now;}
          else d.notes.push({noteId:'n-'+randomUUID(),photoIds:[id],text:append('',text,500),updatedAt:now});
        }
        if(d.kind==='book' && d.newBookTitle) d.status='collecting';
      },{byTeacher:true});
      if(!saved) conflict();
      return {saved:true};
    }
  } else conflict();
  if(write) conflict();
  return {items};
}
