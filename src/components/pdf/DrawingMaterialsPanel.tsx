import React,{useEffect,useState} from 'react';
import {detectBookDrawingSlots,type SheetSlots} from '../../utils/drawingSlots';
import {compactJpeg,drawingDigest,drawingMaterialsApi,DrawingMaterialsHttpError,type SheetMaterial,type SheetTargets} from '../../utils/drawingMaterials';

export function DrawingMaterialsPanel({bookId,bytes,locked,onMaterials,onReady,withBlocks,onBlocks,onSlotPlan}:{bookId:string;bytes:Uint8Array;locked:boolean;onMaterials:(rows:SheetMaterial[])=>void;onReady:(ready:boolean)=>void;withBlocks:boolean;onBlocks:(enabled:boolean)=>void;onSlotPlan:(plan:SheetSlots[])=>void}){
  const [target,setTarget]=useState<SheetTargets|null>(null),[items,setItems]=useState<SheetMaterial[]>([]);
  const [sheet,setSheet]=useState(1),[text,setText]=useState(''),[image,setImage]=useState<string>(),[busy,setBusy]=useState(false);
  const [slot,setSlot]=useState<number|undefined>(),[assetId,setAssetId]=useState(""),[library,setLibrary]=useState<Array<{id:string;title:string}>>([]);
  const [error,setError]=useState(''),[status,setStatus]=useState(''),[refresh,setRefresh]=useState(0);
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
      const r=await drawingMaterialsApi<{materials:SheetMaterial[]}>(bookId,'/materials?digest='+digest,{signal:controller.signal});
      if(active){setTarget(next);setSheet(n=>Math.min(n,next.sheets.length));setItems(r.materials);onMaterials(r.materials);onSlotPlan(next.sheets.flatMap(p=>p.slots?.length?[{sheet:p.number,slots:p.slots}]:[]));onReady(true);}
    })().catch(e=>{if(active)setError(e instanceof Error?e.message:String(e));});
    return ()=>{active=false;controller.abort();};
  },[bookId,bytes,onMaterials,onReady,onSlotPlan,refresh]);
  useEffect(()=>{
    const check=()=>{if(document.visibilityState==='visible')setRefresh(n=>n+1);};
    document.addEventListener('visibilitychange',check);
    return ()=>document.removeEventListener('visibilitychange',check);
  },[]);
  async function save(){
    if(!target||busy||locked||(!text.trim()&&!image&&!assetId))return;
    setBusy(true);setError('');setStatus('');
    try{
      await drawingMaterialsApi(bookId,'/materials',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({digest:target.digest,sheet,slot:withBlocks?slot:undefined,text,image,assetId:assetId||undefined})});
      setText('');setImage(undefined);setAssetId('');setSlot(undefined);setStatus('Матеріал додано до аркуша '+sheet+'.');setRefresh(v=>v+1);
    }catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  }
  async function remove(id:string){
    if(!target||busy||locked)return;
    if(!window.confirm('Видалити цей матеріал аркуша з книги?'))return;
    setBusy(true);setError('');setStatus('');
    try{await drawingMaterialsApi(bookId,'/materials/'+encodeURIComponent(id)+'?digest='+target.digest,{method:'DELETE'});setStatus('Матеріал видалено.');setRefresh(v=>v+1);}
    catch(e){setError(e instanceof Error?e.message:String(e));}
    finally{setBusy(false);}
  }
  async function configureBlocks(enabled:boolean){
    if(!enabled){onBlocks(false);setSlot(undefined);return;}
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
    setError('');
    try{const a=await drawingMaterialsApi<{photos:Array<{id:string;title:string}>}>(bookId,'/library');setLibrary(a.photos);if(!a.photos.length)setStatus('У медіатеці немає доступних JPEG або PNG до 1,5 МіБ.');}
    catch(e){setError(e instanceof Error?e.message:String(e));}
  }
  const slots=target?.sheets.find(p=>p.number===sheet)?.slots??[];
  return <fieldset disabled={busy||locked} className="space-y-2 rounded-lg border border-slate-700 p-3">
    <legend className="px-1 font-medium">Фото й текст до аркуша креслення</legend>
    <p className="text-xs text-slate-300">Матеріал можна розмістити у вільному синьому блоці або окремою сторінкою. У Grab Fusion виберіть цю саму збережену книгу, аркуш і блок.</p>
    <button type="button" className="rounded border px-2 py-1" onClick={()=>setRefresh(v=>v+1)}>Оновити матеріали з Grab Fusion</button>
    {target&&<>
      <label className="flex gap-2 text-sm"><input type="checkbox" checked={withBlocks} onChange={e=>void configureBlocks(e.target.checked)}/>Експорт із синіми блоками на вільному місці</label>
      <p className="text-xs text-slate-400">Без галочки матеріали підуть після аркушів. Позначки, уже намальовані у вихідному PDF, не стираються.</p>
      <label className="block text-sm">Аркуш оригінального PDF
        <select className="ml-2 rounded bg-slate-800 p-1" value={sheet} onChange={e=>{setSheet(Number(e.target.value));setSlot(undefined);}}>
          {target.sheets.map(x=><option key={x.number} value={x.number}>Аркуш {x.number} · {x.format}</option>)}
        </select>
      </label>
      {withBlocks&&slots.length>0&&<label className="block text-sm">Місце матеріалу <select className="rounded bg-slate-800 p-1" value={slot??''} onChange={e=>setSlot(e.target.value?Number(e.target.value):undefined)}>
        <option value="">Окрема сторінка після аркуша</option>{slots.map(s=><option key={s.number} value={s.number} disabled={items.some(m=>m.sheet===sheet&&m.slot===s.number)}>Синій блок {s.number}</option>)}
      </select></label>}
      <label className="block text-sm">Текст або підпис<textarea className="block w-full rounded bg-slate-800 p-2" rows={3} maxLength={withBlocks&&slot?260:1200} value={text} onChange={e=>setText(e.target.value)}/></label>
      <label className="block text-sm">Фотографія<input className="block max-w-full" type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);setError('');setAssetId("");void compactJpeg(f).then(setImage).catch(err=>setError(String(err))).finally(()=>setBusy(false));}}/></label>
      <button type="button" className="rounded border px-2 py-1" onClick={()=>void loadLibrary()}>Вибрати з медіатеки</button>
      {library.length>0&&<select aria-label="Фото з медіатеки" className="ml-2 max-w-full rounded bg-slate-800 p-1" value={assetId} onChange={e=>{setAssetId(e.target.value);setImage(undefined);}}>
        <option value="">Вибрати фото</option>{library.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
      </select>}
      {image&&<div className="flex items-center gap-2"><img src={image} className="h-20 w-auto object-contain" alt="Фото для додавання"/><button type="button" className="rounded border px-2 py-1" onClick={()=>setImage(undefined)}>Прибрати вибране фото</button></div>}
      <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={!text.trim()&&!image&&!assetId} onClick={()=>void save()}>Додати матеріал</button>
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
