import React, { useEffect, useRef, useState } from 'react';
import { detectBookDrawingSlots, type SheetSlots } from '../../utils/drawingSlots';
import { DrawingMaterialsPanel } from './DrawingMaterialsPanel';
import { drawingDigest, drawingMaterialsApi, type SheetMaterial } from '../../utils/drawingMaterials';
import { inspectEngineeringAppendix, mergeEngineeringAppendices, MAX_APPENDICES, MAX_APPENDIX_BYTES, MAX_APPENDIX_TOTAL, type DrawingAppendix, type AppendixInfo, type AppendixRange } from '../../utils/engineeringAppendices';

type Entry = DrawingAppendix & AppendixInfo & { id: number };
type Props = { basePdf: Blob | null; basePages: number | null; ready: boolean; initialAppendix?: DrawingAppendix; bookId?:string };
const button='rounded-lg border border-slate-600 px-3 py-2 font-medium disabled:opacity-40';

/** Local-only PDF assembly. The explanatory text/specification remains in the
 * book editor; exact engineering pages are appended to its authoritative PDF. */
export function EngineeringAppendixPanel({basePdf,basePages,ready,initialAppendix,bookId}:Props) {
  const [entries,setEntries]=useState<Entry[]>([]),[busy,setBusy]=useState(false);
  const [sheetMaterials,setSheetMaterials]=useState<SheetMaterial[]>([]),[materialsReady,setMaterialsReady]=useState(false);
  const [withBlocks,setWithBlocks]=useState(false),[slotPlan,setSlotPlan]=useState<SheetSlots[]>([]);
  const [error,setError]=useState(''),[ranges,setRanges]=useState<AppendixRange[]>([]),[status,setStatus]=useState('');
  const sequence=useRef(0),operation=useRef(false),source=useRef({basePdf,ready}),mounted=useRef(true);
  useEffect(()=>{source.current={basePdf,ready};setRanges([]);setStatus('');},[basePdf,ready]);
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
  useEffect(()=>{if(!initialAppendix)return;let cancelled=false;setEntries([]);void inspectEngineeringAppendix(initialAppendix).then(info=>{if(!cancelled)setEntries([{...initialAppendix,...info,id:++sequence.current}]);}).catch(e=>{if(!cancelled)setError(String(e));});return()=>{cancelled=true;};},[initialAppendix]);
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
    <p className="text-xs text-slate-300">Пояснювальну записку й специфікацію редагуйте як розділи книги. Додайте PDF з Drawing Studio після текстової частини: кожен аркуш залишається у власному фізичному форматі A0–A4, з оригінальним масштабом, штрихуванням і основним написом. Дані не завантажуються на сервер.</p>
    <label className={button+' relative inline-flex cursor-pointer overflow-hidden'}>
      Додати PDF креслень
      <input type="file" multiple aria-label="Додати PDF креслень" disabled={busy||entries.length>=MAX_APPENDICES} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';void selectFiles(files);}}/>
    </label>
    <p className="text-xs text-slate-400">До 10 комплектів по 30 аркушів, 20 МіБ на файл, разом 60 МіБ. Додатки зберігаються лише в цій відкритій сесії; вихідні PDF залиште на пристрої.</p>
    {entries.map((entry,i)=>{
      const first=upcoming,last=first+entry.pages-1;upcoming=last+1;
      return <div key={entry.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-700 p-2">
        <div className="min-w-0 flex-1"><p className="break-all text-sm">{i+1}. {entry.name}</p><p className="text-xs text-slate-400">{entry.pages} арк. · {[...new Set(entry.formats)].join(', ')}{ready&&basePages!=null?' · фізичні сторінки '+first+'–'+last:''}</p></div>
        <button type="button" className={button} disabled={busy||i===0} aria-label={'Підняти додаток '+(i+1)} onClick={()=>move(i,-1)}>↑</button>
        <button type="button" className={button} disabled={busy||i===entries.length-1} aria-label={'Опустити додаток '+(i+1)} onClick={()=>move(i,1)}>↓</button>
        <button type="button" className={button} disabled={busy} onClick={()=>{setEntries(v=>v.filter(e=>e.id!==entry.id));if(entry.bytes===initialAppendix?.bytes){setSheetMaterials([]);setMaterialsReady(false);setSlotPlan([]);setWithBlocks(false);}setRanges([]);setStatus('');}}>Видалити</button>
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

