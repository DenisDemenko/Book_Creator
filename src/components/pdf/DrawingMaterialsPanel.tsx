import React,{useEffect,useState} from 'react';
import {compactJpeg,drawingDigest,drawingMaterialsApi,type SheetMaterial,type SheetTargets} from '../../utils/drawingMaterials';

export function DrawingMaterialsPanel({bookId,bytes,locked,onMaterials,onReady}:{bookId:string;bytes:Uint8Array;locked:boolean;onMaterials:(rows:SheetMaterial[])=>void;onReady:(ready:boolean)=>void}){
  const [target,setTarget]=useState<SheetTargets|null>(null),[items,setItems]=useState<SheetMaterial[]>([]);
  const [sheet,setSheet]=useState(1),[text,setText]=useState(''),[image,setImage]=useState<string>(),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[status,setStatus]=useState(''),[refresh,setRefresh]=useState(0);
  useEffect(()=>{
    let active=true;
    setTarget(null);onReady(false);setError('');
    void (async()=>{
      const [digest,next]=await Promise.all([drawingDigest(bytes),drawingMaterialsApi<SheetTargets>(bookId)]);
      if(digest!==next.digest)throw Error('Збережіть поточну книгу з цим PDF, щоб телефон бачив саме ці аркуші.');
      const r=await drawingMaterialsApi<{materials:SheetMaterial[]}>(bookId,'/materials?digest='+digest);
      if(active){setTarget(next);setSheet(n=>Math.min(n,next.sheets.length));setItems(r.materials);onMaterials(r.materials);onReady(true);}
    })().catch(e=>{if(active)setError(e instanceof Error?e.message:String(e));});
    return ()=>{active=false;};
  },[bookId,bytes,onMaterials,onReady,refresh]);
  useEffect(()=>{
    const check=()=>{if(document.visibilityState==='visible')setRefresh(n=>n+1);};
    document.addEventListener('visibilitychange',check);
    return ()=>document.removeEventListener('visibilitychange',check);
  },[]);
  async function save(){
    if(!target||busy||locked||(!text.trim()&&!image))return;
    setBusy(true);setError('');setStatus('');
    try{
      await drawingMaterialsApi(bookId,'/materials',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({digest:target.digest,sheet,text,image})});
      setText('');setImage(undefined);setStatus('Матеріал додано до аркуша '+sheet+'.');setRefresh(v=>v+1);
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
  return <fieldset disabled={busy||locked} className="space-y-2 rounded-lg border border-slate-700 p-3">
    <legend className="px-1 font-medium">Фото й текст до аркуша креслення</legend>
    <p className="text-xs text-slate-300">Матеріал додається після конкретного аркуша, не змінюючи креслення. У Grab Fusion виберіть цю саму збережену книгу й номер аркуша.</p>
    <button type="button" className="rounded border px-2 py-1" onClick={()=>setRefresh(v=>v+1)}>Оновити матеріали з Grab Fusion</button>
    {target&&<>
      <label className="block text-sm">Аркуш оригінального PDF
        <select className="ml-2 rounded bg-slate-800 p-1" value={sheet} onChange={e=>setSheet(Number(e.target.value))}>
          {target.sheets.map(x=><option key={x.number} value={x.number}>Аркуш {x.number} · {x.format}</option>)}
        </select>
      </label>
      <label className="block text-sm">Текст або підпис<textarea className="block w-full rounded bg-slate-800 p-2" rows={3} maxLength={1200} value={text} onChange={e=>setText(e.target.value)}/></label>
      <label className="block text-sm">Фотографія<input className="block max-w-full" type="file" accept="image/*" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setBusy(true);setError('');void compactJpeg(f).then(setImage).catch(err=>setError(String(err))).finally(()=>setBusy(false));}}/></label>
      {image&&<div className="flex items-center gap-2"><img src={image} className="h-20 w-auto object-contain" alt="Фото для додавання"/><button type="button" className="rounded border px-2 py-1" onClick={()=>setImage(undefined)}>Прибрати вибране фото</button></div>}
      <button type="button" className="rounded border px-2 py-1 disabled:opacity-50" disabled={!text.trim()&&!image} onClick={()=>void save()}>Додати матеріал</button>
      {items.filter(row=>row.sheet===sheet).map(row=><div key={row.id} className="flex items-start gap-2 rounded border p-2">
        {row.image&&<img className="h-20 w-24 object-contain" src={row.image} alt={'Фотографія до аркуша '+sheet}/>}
        <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm">{row.text||'Фото'}</p><button type="button" className="rounded border px-2 py-1" onClick={()=>void remove(row.id)}>Видалити</button>
      </div>)}
      <p className="text-xs text-slate-400">Усього в комплекті: {items.length} матеріалів.</p>
    </>}
    {error&&<p role="alert" className="text-sm text-rose-300">{error}</p>}
    {status&&<p role="status" className="text-sm text-emerald-300">{status}</p>}
  </fieldset>;
}
