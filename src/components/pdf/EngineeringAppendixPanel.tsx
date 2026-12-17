import React, { useEffect, useRef, useState } from 'react';
import { detectBookDrawingSlots, type SheetSlots, type SlotPage, type PhotoSlot, declaredDrawingSlots } from '../../utils/drawingSlots';
import { DrawingMaterialsPanel } from './DrawingMaterialsPanel';
import { drawingDigest, drawingMaterialsApi, type SheetMaterial } from '../../utils/drawingMaterials';
import { inspectEngineeringAppendix, mergeEngineeringAppendices, MAX_APPENDICES, MAX_APPENDIX_BYTES, MAX_APPENDIX_TOTAL, MAX_WARDROBE_DRAWING_PAGES, type DrawingAppendix, type AppendixInfo, type AppendixRange } from '../../utils/engineeringAppendices';

type Entry = DrawingAppendix & AppendixInfo & { id: number };
type Props = { basePdf: Blob | null; basePages: number | null; ready: boolean; initialAppendix?: DrawingAppendix; bookId?:string };
const button='rounded-lg border border-slate-600 px-3 py-2 font-medium disabled:opacity-40';

/** PDF.js canvas avoids the limited embedded PDF viewer on iPhone. */
export function DrawingSheetPreview({entry,slotPlan,pageSizes,materials,onSelectSlot,onSheetChange,activeSlot,onMoveSlot,movePending=false}:{entry:Pick<Entry,'bytes'|'pages'>;slotPlan?:readonly SheetSlots[];pageSizes?:readonly SlotPage[];materials?:readonly SheetMaterial[];onSelectSlot?:(sheet:number,slot:number)=>void;onSheetChange?:(sheet:number)=>void;activeSlot?:{sheet:number;slot:number};onMoveSlot?:(sheet:number,slot:PhotoSlot)=>void;movePending?:boolean}) {
  const [sheet,setSheet]=useState(1),[pending,setPending]=useState(true),[failed,setFailed]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null);
  const drag=useRef<{id:number;startX:number;startY:number;slot:PhotoSlot;dx:number;dy:number;sheet:number}|null>(null);
  const [moving,setMoving]=useState<{number:number;dx:number;dy:number}|null>(null);
  const documentTask=useRef<Promise<import('pdfjs-dist').PDFDocumentProxy>|null>(null);
  useEffect(()=>{
    let active=true, destroy:(()=>Promise<void>)|undefined;
    documentTask.current=(async()=>{
      const pdf=await import('pdfjs-dist');
      if(!pdf.GlobalWorkerOptions.workerSrc)pdf.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      if(!active)throw Error('Preview closed');
      const task=pdf.getDocument({data:new Uint8Array(entry.bytes)});
      destroy=()=>task.destroy();
      return task.promise;
    })();
    void documentTask.current.catch(()=>{});
    return ()=>{active=false;void destroy?.().catch(()=>{});};
  },[entry.bytes]);
  useEffect(()=>{
    let active=true, cancel:(()=>void)|undefined;
    const target=canvas.current;
    const source=documentTask.current;
    if(!target||!source)return;
    setPending(true);setFailed(false);
    void (async()=>{
      const doc=await source,page=await doc.getPage(sheet);
      if(!active)return;
      const natural=page.getViewport({scale:1});
      const view=page.getViewport({scale:Math.min(2.5,1700/Math.max(natural.width,natural.height))});
      // Render on a fresh canvas so rapid page changes cannot race the previous task.
      const buffer=window.document.createElement('canvas');
      buffer.width=Math.ceil(view.width);buffer.height=Math.ceil(view.height);
      const task=page.render({canvas:buffer,viewport:view,background:'rgb(255,255,255)'});
      cancel=()=>task.cancel();
      await task.promise;
      if(!active)return;
      target.width=buffer.width;target.height=buffer.height;
      const ctx=target.getContext('2d');if(!ctx)throw Error('Canvas unavailable');
      ctx.drawImage(buffer,0,0);
      if(onSelectSlot){
       // Erase only the original blue outline pixels, not underlying drawing ink.
       const known=(await declaredDrawingSlots(entry.bytes))[sheet-1];
       if(!active)return;
       if(known&&known.page.rotation===0&&known.slots.length){
        const sx=target.width/known.page.width,sy=target.height/known.page.height;
        for(const s of known.slots){
         const x=Math.max(0,Math.floor(s.x*sx-3)),y=Math.max(0,Math.floor((known.page.height-s.y-s.height)*sy-3));
         const w=Math.min(target.width-x,Math.ceil(s.width*sx+6)),h=Math.min(target.height-y,Math.ceil(s.height*sy+6));
         if(w<=0||h<=0)continue;
         const pixels=ctx.getImageData(x,y,w,h),d=pixels.data;
         for(let j=0;j<h;j++)for(let i=0;i<w;i++){
          if(i>6&&j>6&&i<w-7&&j<h-7)continue;
          const k=(j*w+i)*4;if(d[k+2]>d[k]+15&&d[k+2]>d[k+1]+8){d[k]=255;d[k+1]=255;d[k+2]=255;}
         }
         ctx.putImageData(pixels,x,y);
        }
       }
      }
      setPending(false);
    })().catch(()=>{if(active){setFailed(true);setPending(false);}});
    return ()=>{active=false;cancel?.();};
  },[entry.bytes,sheet]);
  const sheetSize=pageSizes?.[sheet-1];
  const slots=slotPlan?.find(p=>p.sheet===sheet)?.slots??[];
  return <div className="w-full space-y-2 rounded-lg border border-slate-600 bg-slate-950 p-2" aria-label="Перегляд оригінальних аркушів">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <button type="button" className={button+' min-h-11'} disabled={sheet<=1} onClick={()=>{const n=Math.max(1,sheet-1);setSheet(n);onSheetChange?.(n);}}>Попередній</button>
      <span className="text-sm" aria-live="polite">Аркуш {sheet} з {entry.pages}</span>
      <button type="button" className={button+' min-h-11'} disabled={sheet>=entry.pages} onClick={()=>{const n=Math.min(entry.pages,sheet+1);setSheet(n);onSheetChange?.(n);}}>Наступний</button>
    </div>
    {pending&&<p role="status" className="text-sm">Завантажуємо аркуш…</p>}
    {failed&&<p role="alert" className="text-sm text-amber-200">Перегляд недоступний у цьому браузері. Натисніть «Зберегти оригінал PDF».</p>}
    <div className="relative mx-auto w-fit max-w-full" hidden={pending||failed}>
     <canvas ref={canvas} role="img" aria-label={'Креслення, аркуш '+sheet} className="block h-auto max-w-full bg-white"/>
     {sheetSize&&sheetSize.rotation===0&&onSelectSlot&&slots.map(s=>{
      const m=materials?.find(v=>v.sheet===sheet&&v.slot===s.number);
      const active=activeSlot?.sheet===sheet&&activeSlot.slot===s.number;
      return <button key={s.number} type="button" aria-label={'Редагувати синій блок '+s.number+' аркуша '+sheet} aria-pressed={active} onClick={e=>{if(e.detail===0||!onMoveSlot)onSelectSlot(sheet,s.number);}} onPointerDown={e=>{
       if(!onMoveSlot||movePending||e.button!==0)return;
       e.preventDefault();
       drag.current={id:e.pointerId,startX:e.clientX,startY:e.clientY,slot:s,dx:0,dy:0,sheet};e.currentTarget.setPointerCapture(e.pointerId);
      }} onPointerMove={e=>{
       const d=drag.current,rect=canvas.current?.getBoundingClientRect();if(!d||d.id!==e.pointerId||!rect?.width||!rect.height)return;
       d.dx=e.clientX-d.startX;d.dy=e.clientY-d.startY;
       if(Math.hypot(d.dx,d.dy)>4)setMoving({number:s.number,dx:d.dx,dy:d.dy});
      }} onPointerUp={e=>{
       const d=drag.current;if(!d||d.id!==e.pointerId)return;drag.current=null;
       d.dx=e.clientX-d.startX;d.dy=e.clientY-d.startY;
       const rect=canvas.current?.getBoundingClientRect();
       if(Math.hypot(d.dx,d.dy)<=4){setMoving(null);onSelectSlot(sheet,s.number);return;}
       if(rect?.width&&rect.height&&onMoveSlot)onMoveSlot(d.sheet,{...d.slot,x:Math.max(18,Math.min(sheetSize.width-18-d.slot.width,d.slot.x+d.dx/rect.width*sheetSize.width)),y:Math.max(80,Math.min(sheetSize.height-18-d.slot.height,d.slot.y-d.dy/rect.height*sheetSize.height))});
       setMoving(null);
      }} onPointerCancel={()=>{drag.current=null;setMoving(null);}} onLostPointerCapture={()=>{drag.current=null;setMoving(null);}} onDragStart={e=>e.preventDefault()} className={'absolute flex flex-col items-center justify-center overflow-hidden border-2 text-xs text-slate-900 '+(onMoveSlot?'cursor-move touch-none select-none ':'')+(active?'border-blue-700 bg-blue-100/90':'border-blue-500 bg-blue-50/60 hover:bg-blue-100')} style={{left:(s.x/sheetSize.width*100)+'%',top:((sheetSize.height-s.y-s.height)/sheetSize.height*100)+'%',width:(s.width/sheetSize.width*100)+'%',height:(s.height/sheetSize.height*100)+'%',transform:moving?.number===s.number?'translate('+moving.dx+'px,'+moving.dy+'px)':undefined,zIndex:moving?.number===s.number?3:undefined}}>
       {m?.image&&<img draggable={false} src={m.image} alt="" className="pointer-events-none select-none min-h-0 max-h-[70%] max-w-full object-contain"/>}
       <span className="pointer-events-none select-none max-w-full overflow-hidden whitespace-pre-wrap break-words px-1">{m?.text||(!m?.image?'＋ Фото / текст':'')}</span>
      </button>;
     })}
    </div>
  </div>;
}

function downloadOriginal(entry:Entry) {
  const url=URL.createObjectURL(new Blob([new Uint8Array(entry.bytes)],{type:'application/pdf'}));
  const link=document.createElement('a');
  link.href=url;link.download=entry.name;
  document.body.appendChild(link);
  link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60_000);
}

/** Local-only PDF assembly. The explanatory text/specification remains in the
 * book editor; exact engineering pages are appended to its authoritative PDF. */
export function EngineeringAppendixPanel({basePdf,basePages,ready,initialAppendix,bookId}:Props) {
  const [entries,setEntries]=useState<Entry[]>([]),[busy,setBusy]=useState(false);
  const [sheetMaterials,setSheetMaterials]=useState<SheetMaterial[]>([]),[materialsReady,setMaterialsReady]=useState(false);
  const [withBlocks,setWithBlocks]=useState(false),[slotPlan,setSlotPlan]=useState<SheetSlots[]>([]);
  const [error,setError]=useState(''),[ranges,setRanges]=useState<AppendixRange[]>([]),[status,setStatus]=useState('');
  const [previewId,setPreviewId]=useState<number|null>(null);
  const sequence=useRef(0),operation=useRef(false),source=useRef({basePdf,ready}),mounted=useRef(true);
  useEffect(()=>{source.current={basePdf,ready};setRanges([]);setStatus('');},[basePdf,ready]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{if(!initialAppendix)return;let cancelled=false;setEntries([]);setPreviewId(null);void inspectEngineeringAppendix(initialAppendix).then(info=>{if(!cancelled){const id=++sequence.current;setEntries([{...initialAppendix,...info,id}]);setPreviewId(id);}}).catch(e=>{if(!cancelled)setError(String(e));});return()=>{cancelled=true;};},[initialAppendix]);
  const total=entries.reduce((n,e)=>n+e.bytes.length,0);
  async function selectFiles(files:File[]) {
    if(!files.length||operation.current)return;
    operation.current=true;setBusy(true);setError('');setStatus('');
    try{
      if(entries.length+files.length>MAX_APPENDICES||total+files.reduce((n,f)=>n+f.size,0)>MAX_APPENDIX_TOTAL)throw Error('Не більше 10 файлів, разом до 60 МіБ.');
      const next:Entry[]=[];
      for(const file of files){
        if(!/\.pdf$/i.test(file.name)||file.size>MAX_APPENDIX_BYTES||!file.size)throw Error('Оберіть PDF до 20 МіБ.');
        const value={name:file.name,bytes:new Uint8Array(await file.arrayBuffer())};
        const info=await inspectEngineeringAppendix(value);
        next.push({...value,...info,id:++sequence.current});
      }
      if(mounted.current){setEntries(v=>[...v,...next]);setRanges([]);}
    }catch(e){if(mounted.current)setError(e instanceof Error?e.message:String(e));}
    finally{operation.current=false;if(mounted.current)setBusy(false);}
  }
  function move(index:number,offset:number) {
    const dest=index+offset;if(dest<0||dest>=entries.length)return;
    setEntries(v=>{const next=v.slice();[next[index],next[dest]]=[next[dest],next[index]];return next;});
    setRanges([]);setStatus('');
  }
  async function exportPdf(){
    if(!basePdf||!ready||!entries.length||operation.current)return;
    operation.current=true;setBusy(true);setError('');setStatus('');
    try{
      let rows=sheetMaterials;
      if(initialAppendix&&bookId&&(materialsReady||rows.length)){
        const digest=await drawingDigest(initialAppendix.bytes);
        rows=(await drawingMaterialsApi<{materials:SheetMaterial[]}>(bookId,'/materials?digest='+digest)).materials;
      }
      let font:Uint8Array|undefined;
      if(rows.length){
        const f=await fetch('/wardrobe-studio/fonts/DejaVuSans-document.ttf',{credentials:'same-origin'});
        if(!f.ok)throw Error('Український шрифт матеріалів недоступний.');
        font=new Uint8Array(await f.arrayBuffer());
      }
      let plan:SheetSlots[]|undefined;
      if(withBlocks&&initialAppendix&&slotPlan.length)plan=await detectBookDrawingSlots(initialAppendix.bytes,undefined,slotPlan);
      const inputs=entries.map(e=>e.bytes===initialAppendix?.bytes?{...e,materials:rows,photoSlots:plan}:e);
      const result=await mergeEngineeringAppendices(new Uint8Array(await basePdf.arrayBuffer()),inputs,font);
      if(!mounted.current)return;
      if(source.current.basePdf!==basePdf||!source.current.ready)throw Error('PDF книги змінився під час експорту. Оновіть і повторіть.');
      const url=URL.createObjectURL(new Blob([new Uint8Array(result.bytes)],{type:'application/pdf'}));
      const a=document.createElement('a');a.href=url;a.download='FusionLab-engineering-documentation.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
      setRanges(result.ranges);setStatus('Підготовлено '+result.totalPages+' сторінок: '+result.bookPages+' текстових та '+(result.totalPages-result.bookPages)+' інженерних.');
    }catch(e){if(mounted.current)setError(e instanceof Error?e.message:String(e));}
    finally{operation.current=false;if(mounted.current)setBusy(false);}
  }
  let upcoming=(basePages??0)+1;
  return <section className="mt-4 space-y-3 rounded-xl border border-slate-700 bg-slate-900/80 p-3" aria-label="Інженерні додатки Fusion Lab">
    <h2 className="font-semibold text-emerald-300">Конструкторська документація · креслення Fusion Lab</h2>
    <p className="text-xs text-slate-300">Пояснювальну записку й специфікацію редагуйте як розділи книги. Додайте PDF з Drawing Studio після текстової частини: кожен аркуш залишається у власному фізичному форматі A0–A4, з оригінальним масштабом, штрихуванням і основним написом. Аркуші можна переглядати й зберігати окремо, не створюючи PDF усієї книги.</p>
    <label className={button+' relative inline-flex cursor-pointer overflow-hidden'}>
      Додати PDF креслень
      <input type="file" multiple aria-label="Додати PDF креслень" disabled={busy||entries.length>=MAX_APPENDICES} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void selectFiles(files);}}/>
    </label>
    <p className="text-xs text-slate-400">До 10 комплектів по 30 аркушів{initialAppendix?.nativeWardrobe?` (нативний комплект шафи — до ${MAX_WARDROBE_DRAWING_PAGES} аркушів)`:null}, 20 МіБ на файл, разом 60 МіБ. PDF із креслярського комплекту зберігається разом із проєктом. Файли, додані кнопкою вище, доступні лише в цій сесії.</p>
    {entries.map((entry,i)=>{
      const first=upcoming,last=first+entry.pages-1;upcoming=last+1;
      return <div key={entry.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-700 p-2">
        <div className="min-w-0 flex-1"><p className="break-all text-sm">{i+1}. {entry.name}</p><p className="text-xs text-slate-400">{entry.pages} арк. · {[...new Set(entry.formats)].join(', ')}{ready&&basePages!=null?' · фізичні сторінки '+first+'–'+last:''}</p></div>
        <div className="flex w-full flex-wrap gap-2">
          <button type="button" className={button+' min-h-11'} aria-expanded={previewId===entry.id} onClick={()=>setPreviewId(id=>id===entry.id?null:entry.id)}>{previewId===entry.id?'Згорнути аркуші':'Переглянути креслення'}</button>
          <button type="button" className={button+' min-h-11'} onClick={()=>downloadOriginal(entry)}>Зберегти оригінал PDF</button>
        </div>
        <button type="button" className={button} disabled={busy||i===0} aria-label={'Підняти додаток '+(i+1)} onClick={()=>move(i,-1)}>↑</button>
        <button type="button" className={button} disabled={busy||i===entries.length-1} aria-label={'Опустити додаток '+(i+1)} onClick={()=>move(i,1)}>↓</button>
        <button type="button" className={button} disabled={busy} onClick={()=>{setEntries(v=>v.filter(e=>e.id!==entry.id));if(entry.bytes===initialAppendix?.bytes){setSheetMaterials([]);setMaterialsReady(false);setSlotPlan([]);setWithBlocks(false);}setRanges([]);setStatus('');}}>Видалити</button>
        {previewId===entry.id&&<DrawingSheetPreview key={entry.id} entry={entry}/>}
      </div>;
    })}
    {bookId&&initialAppendix&&entries.some(e=>e.bytes===initialAppendix.bytes)&&<DrawingMaterialsPanel bookId={bookId} bytes={initialAppendix.bytes} locked={busy} onMaterials={setSheetMaterials} onReady={setMaterialsReady} withBlocks={withBlocks} onBlocks={setWithBlocks} onSlotPlan={setSlotPlan}/>}
    {!ready&&<p className="text-xs text-amber-300">Створіть або оновіть точний PDF у режимі Digital. Змішаний формат аркушів не підходить для єдиного формату KDP.</p>}
    <button type="button" className="rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-40" disabled={busy||!ready||!basePdf||!entries.length} onClick={()=>void exportPdf()}>{busy?'Обробка…':'Завантажити книгу з кресленнями (PDF)'}</button>
    {error&&<p role="alert" className="text-sm text-rose-300">{error}</p>}
    {status&&<p role="status" className="text-sm text-emerald-300">{status}</p>}
    {ranges.length>0&&<ul className="text-xs text-slate-300">{ranges.map((r,i)=><li key={i}>{r.name}: фіз. стор. {r.first}–{r.last}</li>)}</ul>}
    <p className="text-xs text-slate-400">Нумерація аркушів креслення не переписується. Друкуйте інженерні сторінки в масштабі 100%, без «вписати в сторінку». Чернетки Drawing Studio не є дозволом на виробництво.</p>
  </section>;
}

