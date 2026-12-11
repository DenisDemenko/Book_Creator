import React,{useEffect,useRef,useState} from 'react';
import {apiPath} from '../../utils/basePath';
import {detectBookDrawingSlots,declaredDrawingSlots,type SheetSlots} from '../../utils/drawingSlots';
import {compactJpeg,drawingDigest,drawingMaterialsApi,DrawingMaterialsHttpError,type SheetMaterial,type SheetTargets} from '../../utils/drawingMaterials';

export function DrawingMaterialsPanel({bookId,bytes,locked,onMaterials,onReady,withBlocks,onBlocks,onSlotPlan,selection,interactive=false,planRevision=0}:{bookId:string;bytes:Uint8Array;locked:boolean;onMaterials:(rows:SheetMaterial[])=>void;onReady:(ready:boolean)=>void;withBlocks:boolean;onBlocks:(enabled:boolean)=>void;onSlotPlan:(plan:SheetSlots[])=>void;selection?:{sheet:number;slot?:number};interactive?:boolean;planRevision?:number}){
  const [target,setTarget]=useState<SheetTargets|null>(null),[items,setItems]=useState<SheetMaterial[]>([]);
  const [sheet,setSheet]=useState(1),[text,setText]=useState(''),[image,setImage]=useState<string>(),[busy,setBusy]=useState(false);
  const [slot,setSlot]=useState<number|undefined>(),[assetId,setAssetId]=useState(""),[library,setLibrary]=useState<Array<{id:string;title:string}>>([]);
  const [galleryOpen,setGalleryOpen]=useState(false),[gallerySearch,setGallerySearch]=useState(''),[galleryPage,setGalleryPage]=useState(0),[galleryLoading,setGalleryLoading]=useState(false);
  const [editId,setEditId]=useState<string>(),[clearImage,setClearImage]=useState(false);
  const [resizeWidth,setResizeWidth]=useState(''),[resizeHeight,setResizeHeight]=useState('');
  const [error,setError]=useState(''),[status,setStatus]=useState(''),[refresh,setRefresh]=useState(0);
  const initialLoad=useRef(true),selectedKey=useRef<{sheet:number;slot?:number}|null>(null);
  useEffect(()=>{initialLoad.current=true;selectedKey.current=null;},[bookId,bytes]);
  useEffect(()=>{
    let active=true;
    const controller=new AbortController();
    setTarget(null);onReady(false);setError('');
    const readTarget=async()=>{
      for(let attempt=0;;attempt++){
        try{return await drawingMaterialsApi<SheetTargets>(bookId,'',{signal:controller.signal});}
        catch(e){
          // The new book is opened locally while its cloud mirror is still saving.
          if(!active||!(e instanceof DrawingMaterialsHttpError)||e.status!==404||attempt>=3)throw e;
          await new Promise<void>(resolve=>window.setTimeout(resolve,[500,1500,3000][attempt]));
          if(!active)throw e;
        }
      }
    };
    void (async()=>{
      const [digest,next]=await Promise.all([drawingDigest(bytes),readTarget()]);
      if(digest!==next.digest)throw Error('Збережіть поточну книгу з цим PDF, щоб телефон бачив саме ці аркуші.');
      if(interactive&&!next.sheets.some(p=>p.slots?.length)){
        const declared=await declaredDrawingSlots(bytes);
        if(declared.some(p=>p.slots.length)){
          const plan=await detectBookDrawingSlots(bytes);
          if(plan.length){
            const saved=await drawingMaterialsApi<{plan:SheetSlots[]}>(bookId,'/slots',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({digest,plan}),signal:controller.signal});
            for(const s of next.sheets)s.slots=saved.plan.find(p=>p.sheet===s.number)?.slots??[];
          }
        }
      }
      const r=await drawingMaterialsApi<{materials:SheetMaterial[]}>(bookId,'/materials?digest='+digest,{signal:controller.signal});
      if(active){setTarget(next);setSheet(n=>Math.min(n,next.sheets.length));setItems(r.materials);onMaterials(r.materials);onSlotPlan(next.sheets.flatMap(p=>p.slots?.length?[{sheet:p.number,slots:p.slots}]:[]));onReady(true);if(initialLoad.current){initialLoad.current=false;if(next.sheets.some(p=>p.slots?.length)&&(interactive||r.materials.some(m=>m.slot!==undefined)))onBlocks(true);}}
    })().catch(e=>{if(active)setError(e instanceof Error?e.message:String(e));});
    return ()=>{active=false;controller.abort();};
  },[bookId,bytes,onMaterials,onReady,onSlotPlan,refresh,interactive,onBlocks,planRevision]);
  useEffect(()=>{
    const check=()=>{if(document.visibilityState==='visible')setRefresh(n=>n+1);};
    document.addEventListener('visibilitychange',check);
    return ()=>document.removeEventListener('visibilitychange',check);
  },[]);
  useEffect(()=>{
    if(!selection||!target)return;
    if(selectedKey.current===selection)return;
    selectedKey.current=selection;
    setSheet(selection.sheet);setSlot(selection.slot);
    const m=items.find(v=>v.sheet===selection.sheet&&v.slot===selection.slot&&selection.slot!==undefined);
    setEditId(m?.id);setText(m?.text??'');setImage(undefined);setAssetId('');setClearImage(false);
    const s=target?.sheets.find(p=>p.number===selection.sheet)?.slots?.find(p=>p.number===selection.slot);
    if(s){setResizeWidth((s.width*25.4/72).toFixed(6));setResizeHeight((s.height*25.4/72).toFixed(6));}
  },[bookId,selection,target,items]);
  async function resize(){
    if(!target||!slot||busy||locked)return;
    setBusy(true);setError('');
    try{
      const width=Number(resizeWidth)*72/25.4,height=Number(resizeHeight)*72/25.4;
      if(!Number.isFinite(width)||!Number.isFinite(height)||width<=0||height<=0)throw Error('Введіть коректні розміри у мм.');
      const previousPlan=target.sheets.flatMap(p=>p.slots?.length?[{sheet:p.number,slots:p.slots}]:[]);
      const plan=previousPlan.map(p=>p.sheet!==sheet?p:{...p,slots:p.slots.map(s=>s.number!==slot?s:{...s,width,height,y:s.y+s.height-height})});
      await detectBookDrawingSlots(bytes,undefined,plan);
      await drawingMaterialsApi(bookId,'/slots',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({digest:target.digest,plan,previousPlan,resize:true})});
      setStatus('Розмір блока збережено.');setRefresh(v=>v+1);
    }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
  }
  async function save(){
    if(!target||busy||locked||(!text.trim()&&!image&&!assetId&&!(editId&&!clearImage&&items.find(v=>v.id===editId)?.image)))return;
    setBusy(true);setError('');setStatus('');
    try{
      const saved=await drawingMaterialsApi<{id:string}>(bookId,'/materials'+(editId?'/'+encodeURIComponent(editId):''),{method:editId?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({digest:target.digest,sheet,slot:withBlocks?slot:undefined,text,image,assetId:assetId||undefined,clearImage})});
      if(selection?.slot!==undefined&&selection.sheet===sheet&&selection.slot===slot){setEditId(saved.id);}else{setText('');setEditId(undefined);}
      setImage(undefined);setAssetId('');setClearImage(false);setStatus('Матеріал збережено до аркуша '+sheet+'.');setRefresh(v=>v+1);
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  }
  async function remove(id:string){
    if(!target||busy||locked)return;
    if(!window.confirm('Видалити цей матеріал аркуша з книги?'))return;
    setBusy(true);setError('');setStatus('');
    try{await drawingMaterialsApi(bookId,'/materials/'+encodeURIComponent(id)+'?digest='+target.digest,{method:'DELETE'});if(editId===id){setEditId(undefined);setText('');setImage(undefined);setAssetId('');setClearImage(false);}
      setStatus('Матеріал видалено.');setRefresh(v=>v+1);}
    catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  }
  async function configureBlocks(enabled:boolean){
    if(!enabled){onBlocks(false);setSlot(undefined);setEditId(undefined);setText('');setImage(undefined);setAssetId('');setClearImage(false);selectedKey.current=null;return;}
    if(!target||busy||locked)return;
    if(target.sheets.some(row=>row.slots?.length)){onBlocks(true);return;}
    setBusy(true);setError('');
    try{
      const found=await detectBookDrawingSlots(bytes,(i,n)=>setStatus('Перевірка вільного місця: '+i+' / '+n));
      if(!found.length){setStatus('Безпечних вільних місць не знайдено. Матеріали можна додати після аркуша.');return;}
      const result=await drawingMaterialsApi<{plan:SheetSlots[]}>(bookId,'/slots',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({digest:target.digest,plan:found})});
      onSlotPlan(result.plan);onBlocks(true);setStatus('Знайдено місце на '+found.length+' аркушах. Під час експорту креслення не буде перекрите.');setRefresh(n=>n+1);
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  }
  async function loadLibrary(){
    setError('');setGalleryOpen(true);setGalleryLoading(true);setGalleryPage(0);setGallerySearch('');
    try{const a=await drawingMaterialsApi<{photos:Array<{id:string;title:string}>}>(bookId,'/library');setLibrary(a.photos);if(!a.photos.length)setStatus('У медіатеці немає доступних JPEG або PNG до 1,5 МіБ.');}
    catch(e){setError(e instanceof Error?e.message:String(e));}finally{setGalleryLoading(false);}
  }
  const filteredPhotos=library.filter(p=>p.title.toLocaleLowerCase().includes(gallerySearch.toLocaleLowerCase()));
  const slots=target?.sheets.find(p=>p.number===sheet)?.slots??[];
  return <fieldset disabled={busy||locked} className="space-y-2 rounded-lg border border-slate-700 p-3">
    <legend className="px-1 font-medium">Фото й текст до аркуша креслення</legend>
    <p className="text-xs text-slate-300">Матеріал можна розмістити у вільному синьому блоці або окремою сторінкою. У Grab Fusion виберіть цю саму збережену книгу, аркуш і блок.</p>
    <button type="button" className="rounded border px-2 py-1" onClick={()=>{selectedKey.current=null;setRefresh(v=>v+1);}}>Оновити матеріали з Grab Fusion</button>
    {target&&<>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={withBlocks} onChange={e=>void configureBlocks(e.target.checked)}/>Експорт із синіми блоками на вільному місці</label>
      <p className="text-xs text-slate-400">Без галочки матеріали підуть після аркушів. Позначки, уже намальовані у вихідному PDF, не стираються.</p>
      <label className="block text-sm">Аркуш оригінального PDF
        <select className="ml-2 rounded bg-slate-800 p-1" value={sheet} onChange={e=>{setSheet(Number(e.target.value));setSlot(undefined);setEditId(undefined);setText('');setImage(undefined);setAssetId('');setClearImage(false);}}>
          {target.sheets.map(x=><option key={x.number} value={x.number}>Аркуш {x.number} · {x.format}</option>)}
        </select>
      </label>
      {withBlocks&&slots.length>0&&<label className="block text-sm">Місце матеріалу <select className="rounded bg-slate-800 p-1" value={slot??''} onChange={e=>{const id=e.target.value?Number(e.target.value):undefined;setSlot(id);const m=items.find(v=>v.sheet===sheet&&id!==undefined&&v.slot===id);setEditId(m?.id);setText(m?.text??'');setImage(undefined);setAssetId('');setClearImage(false);const s=slots.find(v=>v.number===id);if(s){setResizeWidth((s.width*25.4/72).toFixed(6));setResizeHeight((s.height*25.4/72).toFixed(6));}}}>
        <option value="">Окрема сторінка після аркуша</option>{slots.map(s=><option key={s.number} value={s.number}>Синій блок {s.number}</option>)}
      </select></label>}
      {interactive&&withBlocks&&slot&&<div className="flex flex-wrap items-end gap-2 rounded border p-2">
        <label>Ширина, мм<input className="block w-28 rounded bg-slate-800 p-1" type="number" step="0.1" value={resizeWidth} onChange={e=>setResizeWidth(e.target.value)}/></label>
        <label>Висота, мм<input className="block w-28 rounded bg-slate-800 p-1" type="number" step="0.1" value={resizeHeight} onChange={e=>setResizeHeight(e.target.value)}/></label>
        <button type="button" className="rounded border px-2 py-1" onClick={()=>void resize()}>Застосувати розмір</button>
        <p className="w-full text-xs">Лише в межах перевіреного початкового місця. Мінімум 42 × 35 мм. Первинний PDF не переписується.</p>
      </div>}
      {editId&&items.find(v=>v.id===editId)?.image&&!clearImage&&<button type="button" className="rounded border px-2 py-1" onClick={()=>setClearImage(true)}>Прибрати збережене фото</button>}
      <label className="block text-sm">Текст або підпис<textarea className="block w-full rounded bg-slate-800 p-2" rows={3} maxLength={withBlocks&&slot?260:1200} value={text} onChange={e=>setText(e.target.value)}/></label>
      <label className="block text-sm">Фотографія<input className="block max-w-full" type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);setError('');setAssetId("");void compactJpeg(f).then(setImage).catch(err=>setError(String(err))).finally(()=>setBusy(false));}}/></label>
      <button type="button" className="rounded border px-2 py-1" onClick={()=>void loadLibrary()}>Вибрати з медіатеки</button>
      {galleryOpen&&<div className="space-y-2 rounded-lg border border-slate-600 bg-slate-900 p-3" aria-label="Галерея медіатеки">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong>Виберіть фотографію</strong><button type="button" className="rounded border px-2 py-1" onClick={()=>setGalleryOpen(false)}>Закрити</button></div>
        <input aria-label="Пошук фотографій" placeholder="Пошук за назвою" className="w-full rounded bg-slate-800 p-2" value={gallerySearch} onChange={e=>{setGallerySearch(e.target.value);setGalleryPage(0);}}/>
        {galleryLoading?<p role="status">Завантаження медіатеки…</p>:<><div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {filteredPhotos.slice(galleryPage*12,galleryPage*12+12).map(p=><button type="button" key={p.id} title={p.title} aria-pressed={assetId===p.id} className={'min-w-0 overflow-hidden rounded border p-1 text-left '+(assetId===p.id?'border-cyan-400 bg-cyan-950':'border-slate-600')} onClick={()=>{setAssetId(p.id);setImage(undefined);setClearImage(false);setGalleryOpen(false);}}>
            <img loading="lazy" decoding="async" src={apiPath('/api/media/file/'+encodeURIComponent(p.id))} alt={p.title} className="aspect-square w-full rounded bg-slate-950 object-contain"/>
            <span className="block truncate text-xs">{p.title}</span></button>)}
        </div>{!filteredPhotos.length&&<p>Фотографій не знайдено.</p>}
        <div className="flex items-center justify-between gap-2"><button type="button" className="rounded border px-2 py-1" disabled={galleryPage===0} onClick={()=>setGalleryPage(n=>n-1)}>Назад</button><span>{galleryPage+1} / {Math.max(1,Math.ceil(filteredPhotos.length/12))}</span><button type="button" className="rounded border px-2 py-1" disabled={(galleryPage+1)*12>=filteredPhotos.length} onClick={()=>setGalleryPage(n=>n+1)}>Далі</button></div></>}
      </div>}
      {assetId&&<div className="flex items-center gap-2"><img src={apiPath('/api/media/file/'+encodeURIComponent(assetId))} alt="Вибране фото" className="h-24 w-24 rounded object-contain"/><button type="button" className="rounded border px-2 py-1" onClick={()=>setAssetId('')}>Прибрати вибране фото</button></div>}
      {image&&<div className="flex items-center gap-2"><img src={image} className="h-20 w-auto object-contain" alt="Фото для додавання"/><button type="button" className="rounded border px-2 py-1" onClick={()=>setImage(undefined)}>Прибрати вибране фото</button></div>}
      <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={!text.trim()&&!image&&!assetId&&!(editId&&!clearImage&&items.find(v=>v.id===editId)?.image)} onClick={()=>void save()}>{editId?'Зберегти зміни':'Додати матеріал'}</button>
      {items.filter(row=>row.sheet===sheet).map(row=><div key={row.id} className="flex items-start gap-2 rounded border p-2">
        {row.image&&<img className="h-20 w-24 object-contain" src={row.image} alt={'Фотографія до аркуша '+sheet}/>}
        <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm">{row.slot?'Блок '+row.slot+' · ':''}{row.text||'Фото'}</p><button type="button" className="rounded border px-2 py-1" onClick={()=>void remove(row.id)}>Видалити</button>
      </div>)}
      <p className="text-xs text-slate-400">Усього в комплекті: {items.length} матеріалів.</p>
    </>}
    {error&&<p role="alert" className="text-sm text-amber-200">Матеріали GrabFusion поки недоступні: {error} Це не заважає переглянути або зберегти PDF креслення.</p>}
    {status&&<p role="status" className="text-sm text-emerald-300">{status}</p>}
  </fieldset>;
}
