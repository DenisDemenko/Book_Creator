import React, {useEffect,useState} from 'react';
import type {Book} from '../types';
import {applyBookDesignTheme} from '../data/bookDesignThemeCatalog';
import {base64ToBytes,stageEngineering} from '../utils/engineeringHandoff';
import {inspectEngineeringAppendix} from '../utils/engineeringAppendices';
import {DrawingSheetPreview} from './pdf/EngineeringAppendixPanel';
function download(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);}
export function EngineeringDocumentPanel({book,onUpdate,canEditLayout,onOpenPdfEditor,beforeOpenDrawing}:{book:Book;onUpdate:(b:Book)=>void;canEditLayout:boolean;onOpenPdfEditor?:()=>void;beforeOpenDrawing?:()=>Promise<boolean>}){
 const data=book.engineeringDocument;
 const [preview,setPreview]=useState<{source:string;bytes:Uint8Array;pages:number}|null>(null);
 const [previewError,setPreviewError]=useState('');
 const [opening,setOpening]=useState(false),[openError,setOpenError]=useState('');
 useEffect(()=>{
  let active=true;setPreview(null);setPreviewError('');
  const source=data?.pdfBase64;if(!source)return;
  void (async()=>{const bytes=base64ToBytes(source);const info=await inspectEngineeringAppendix({name:'FusionLab-drawing.pdf',bytes});if(active)setPreview({source,bytes,pages:info.pages});})().catch(()=>{if(active)setPreviewError('Не вдалося показати креслення. Спробуйте завантажити оригінальний PDF.');});
  return ()=>{active=false;};
 },[data?.pdfBase64]);
 if(!data)return null;
 async function openDrawing(){
  if(!data||opening)return;
  setOpening(true);setOpenError('');
  try{if(beforeOpenDrawing&&!(await beforeOpenDrawing()))throw Error('Спочатку збережіть книгу. Незбережені зміни не буде втрачено.');const id=await stageEngineering(JSON.stringify(data));window.location.assign('/constructors/dstu-drawing?drawingProject='+encodeURIComponent(id));}
  catch(e){setOpenError(e instanceof Error?e.message:String(e));setOpening(false);}
 }
 return <aside className="m-3 rounded-xl border border-cyan-700 bg-slate-900 p-3 text-sm text-slate-100">
 <h3 className="font-semibold">Fusion Lab · Конструкторська документація</h3>
 <p>Текст редагується у книзі; первинний векторний PDF і вихідний проєкт збережені окремо. Зміни тексту не переписують позначення креслень.</p>
 <div className="mt-2 flex flex-wrap gap-2">
 <button type="button" className="rounded border px-3 py-2" onClick={()=>download(new Blob([data.project],{type:'application/json'}),'FusionLab-drawing.fldrawing')}>Завантажити редагований .fldrawing</button>
 <button type="button" className="rounded border border-cyan-400 px-3 py-2 font-semibold disabled:opacity-50" disabled={opening||!!book.accessRestricted} onClick={()=>void openDrawing()}>{opening?"Передаємо проєкт…":"Редагувати це креслення в Drawing Studio"}</button>
 {onOpenPdfEditor&&<button type="button" className="rounded border px-3 py-2" onClick={onOpenPdfEditor}>Редагувати верстку документа / Nova</button>}
 {openError&&<p role="alert" className="w-full">{openError}</p>}
 <button type="button" className="rounded border px-3 py-2" onClick={()=>download(new Blob([new Uint8Array(base64ToBytes(data.pdfBase64))],{type:'application/pdf'}),'FusionLab-drawing.pdf')}>PDF креслень</button>
 {canEditLayout&&(['dstu-technical','eu-technical'] as const).map(id=><button type="button" key={id} className="rounded border px-3 py-2" onClick={()=>onUpdate({...book,layoutConfig:applyBookDesignTheme(book.layoutConfig,id)})}>{id==='dstu-technical'?'Застосувати ДСТУ до документа':'Застосувати профіль ЄС до документа'}</button>)}
 </div>
 <div className="mt-3"><h4 className="mb-2 font-semibold">Аркуші креслень у Книга і текст</h4>{preview?.source===data.pdfBase64?<DrawingSheetPreview key={book.id} entry={preview}/>:previewError?<p role="alert">{previewError}</p>:<p role="status">Готуємо креслення…</p>}</div>
 <p className="mt-2 text-xs text-slate-400">У PDF DesignCraft замість Times New Roman доступний DejaVu Serif. Не видаємо його за точну нормативну гарнітуру. У кресленнях масштаб і написи не переформатовуються.</p>
 </aside>;
}