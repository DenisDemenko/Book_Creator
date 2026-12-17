import React, {useEffect,useState,useRef,useMemo} from 'react';
import type {Book} from '../types';
import {applyBookDesignTheme} from '../data/bookDesignThemeCatalog';
import {base64ToBytes,stageEngineering,isNativeDrawingProject} from '../utils/engineeringHandoff';
import {inspectEngineeringAppendix,nativeWardrobeAppendix} from '../utils/engineeringAppendices';
import {DrawingSheetPreview} from './pdf/EngineeringAppendixPanel';
import {DrawingMaterialsPanel} from './pdf/DrawingMaterialsPanel';
import {declaredDrawingSlots,detectBookDrawingSlots,type SheetSlots,type SlotPage,type PhotoSlot} from '../utils/drawingSlots';
import {drawingDigest,drawingMaterialsApi,type SheetMaterial} from '../utils/drawingMaterials';
function download(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);}
export function EngineeringDocumentPanel({book,onUpdate,canEditLayout,onOpenPdfEditor,beforeOpenDrawing}:{book:Book;onUpdate:(b:Book)=>void;canEditLayout:boolean;onOpenPdfEditor?:()=>void;beforeOpenDrawing?:()=>Promise<boolean>}){
 const data=book.engineeringDocument;
 const native=useMemo(()=>{try{const p=JSON.parse(data?.project??'null');return isNativeDrawingProject(p)?p:null;}catch{return null;}},[data?.project]);
 const [preview,setPreview]=useState<{source:string;bytes:Uint8Array;pages:number;pageSizes:SlotPage[];declared:SheetSlots[]}|null>(null);
 const [previewError,setPreviewError]=useState('');
 const [materials,setMaterials]=useState<SheetMaterial[]>([]),[slotPlan,setSlotPlan]=useState<SheetSlots[]>([]),[materialsReady,setMaterialsReady]=useState(false),[withBlocks,setWithBlocks]=useState(true);
 const [selection,setSelection]=useState<{sheet:number;slot?:number}>({sheet:1});
 const materialEditor=useRef<HTMLDivElement>(null);
 const [movePending,setMovePending]=useState(false),[moveError,setMoveError]=useState(''),[planRevision,setPlanRevision]=useState(0);
 const moveLock=useRef(false);
 useEffect(()=>{setMaterials([]);setSlotPlan([]);setMaterialsReady(false);setSelection({sheet:1});setWithBlocks(true);},[book.id,data?.pdfBase64]);
 const [opening,setOpening]=useState(false),[openError,setOpenError]=useState('');
 useEffect(()=>{
  let active=true;setPreview(null);setPreviewError('');
  const source=data?.pdfBase64;if(!source)return;
  void (async()=>{const bytes=base64ToBytes(source);const info=await inspectEngineeringAppendix({name:'FusionLab-drawing.pdf',bytes,nativeWardrobe:nativeWardrobeAppendix(data?.project)});const specs=await declaredDrawingSlots(bytes);if(active)setPreview({source,bytes,pages:info.pages,pageSizes:specs.map(s=>s.page),declared:specs.flatMap((s,i)=>s.slots.length?[{sheet:i+1,slots:s.slots}]:[])});})().catch(()=>{if(active)setPreviewError('Не вдалося показати креслення. Спробуйте завантажити оригінальний PDF.');});
  return ()=>{active=false;};
 },[data?.pdfBase64,data?.project]);
 if(!data)return null;
 async function moveSlot(sheet:number,slot:PhotoSlot){
  if(!preview||!materialsReady||moveLock.current||!canEditLayout||book.accessRestricted)return;
  moveLock.current=true;setMovePending(true);setMoveError('');
  const previousPlan=slotPlan;
  try{
   const plan=previousPlan.map(p=>p.sheet!==sheet?p:{...p,slots:p.slots.map(s=>s.number===slot.number?slot:s)});
   setSlotPlan(plan);
   await detectBookDrawingSlots(preview.bytes,undefined,plan);
   const digest=await drawingDigest(preview.bytes);
   const saved=await drawingMaterialsApi<{plan:SheetSlots[]}>(book.id,'/slots',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({digest,plan,previousPlan,move:true})});
   setSlotPlan(saved.plan);setPlanRevision(n=>n+1);
  }catch(e){setSlotPlan(previousPlan);setMoveError('Позицію не збережено: '+(e instanceof Error?e.message:String(e)));}
  finally{moveLock.current=false;setMovePending(false);}
 }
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
 <button type="button" className="rounded border px-3 py-2" onClick={()=>download(new Blob([data.project],{type:'application/json'}),native?'FusionLab-constructor-source.json':'FusionLab-drawing.fldrawing')}>{native?'Завантажити вихідну конфігурацію JSON':'Завантажити редагований .fldrawing'}</button>
 {!native&&<button type="button" className="rounded border border-cyan-400 px-3 py-2 font-semibold disabled:opacity-50" disabled={opening||!!book.accessRestricted} onClick={()=>void openDrawing()}>{opening?"Передаємо проєкт…":"Редагувати це креслення в Drawing Studio"}</button>}
 {native&&<p className="w-full text-xs text-slate-300">Нативний комплект конструктора: геометрію редагуйте у вихідному конструкторі. Пояснювальний текст і верстку — тут.</p>}
 {onOpenPdfEditor&&<button type="button" className="rounded border px-3 py-2" onClick={onOpenPdfEditor}>Редагувати верстку документа / Nova</button>}
 {openError&&<p role="alert" className="w-full">{openError}</p>}
 <button type="button" className="rounded border px-3 py-2" onClick={()=>download(new Blob([new Uint8Array(base64ToBytes(data.pdfBase64))],{type:'application/pdf'}),'FusionLab-drawing.pdf')}>PDF креслень</button>
 {canEditLayout&&(['dstu-technical','eu-technical'] as const).map(id=><button type="button" key={id} className="rounded border px-3 py-2" onClick={()=>onUpdate({...book,layoutConfig:applyBookDesignTheme(book.layoutConfig,id)})}>{id==='dstu-technical'?'Застосувати ДСТУ до документа':'Застосувати профіль ЄС до документа'}</button>)}
 </div>
 <div className="mt-3"><h4 className="mb-2 font-semibold">Аркуші креслень у Книга і текст</h4>{preview?.source===data.pdfBase64?<DrawingSheetPreview key={book.id} entry={preview} pageSizes={preview.pageSizes} slotPlan={slotPlan.length?slotPlan:preview.declared} materials={materials} movePending={movePending} onMoveSlot={materialsReady&&canEditLayout&&!book.accessRestricted?moveSlot:undefined} activeSlot={selection.slot===undefined?undefined:{sheet:selection.sheet,slot:selection.slot}} onSheetChange={sheet=>setSelection({sheet})} onSelectSlot={!book.accessRestricted&&canEditLayout?(sheet,slot)=>{setWithBlocks(true);setSelection({sheet,slot});materialEditor.current?.scrollIntoView({behavior:'smooth',block:'start'});}:undefined}/>:previewError?<p role="alert">{previewError}</p>:<p role="status">Готуємо креслення…</p>}</div>
 {materialsReady&&canEditLayout&&<p className="text-xs">Перетягніть блакитну рамку мишею або пальцем. Нове місце має бути вільним від креслення. {movePending?'Перевіряємо і зберігаємо…':''}</p>}
 {moveError&&<p role="alert" className="text-amber-200">{moveError}</p>}
 {preview?.source===data.pdfBase64&&!book.accessRestricted&&canEditLayout&&<div ref={materialEditor} className="mt-3 scroll-mt-24"><DrawingMaterialsPanel key={book.id} bookId={book.id} bytes={preview.bytes} locked={opening||movePending} planRevision={planRevision} onMaterials={setMaterials} onReady={setMaterialsReady} withBlocks={withBlocks} onBlocks={setWithBlocks} onSlotPlan={setSlotPlan} selection={selection} interactive/></div>}
 <p className="mt-2 text-xs text-slate-400">У PDF DesignCraft замість Times New Roman доступний DejaVu Serif. Не видаємо його за точну нормативну гарнітуру. У кресленнях масштаб і написи не переформатовуються.</p>
 </aside>;
}