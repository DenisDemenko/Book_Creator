import React from 'react';
import type {Book} from '../types';
import {applyBookDesignTheme} from '../data/bookDesignThemeCatalog';
import {base64ToBytes} from '../utils/engineeringHandoff';
function download(blob:Blob,name:string){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);}
export function EngineeringDocumentPanel({book,onUpdate,canEditLayout}:{book:Book;onUpdate:(b:Book)=>void;canEditLayout:boolean}){
 const data=book.engineeringDocument;if(!data)return null;
 return <aside className="m-3 rounded-xl border border-cyan-700 bg-slate-900 p-3 text-sm text-slate-100">
 <h3 className="font-semibold">Fusion Lab · Конструкторська документація</h3>
 <p>Текст редагується у книзі; первинний векторний PDF і вихідний проєкт збережені окремо. Зміни тексту не переписують позначення креслень.</p>
 <div className="mt-2 flex flex-wrap gap-2">
 <button type="button" className="rounded border px-3 py-2" onClick={()=>download(new Blob([data.project],{type:'application/json'}),'FusionLab-drawing.fldrawing')}>Завантажити редагований .fldrawing</button>
 <a className="rounded border px-3 py-2" href="/constructors/dstu-drawing" target="_blank" rel="noopener noreferrer">Відкрити Drawing Studio</a>
 <button type="button" className="rounded border px-3 py-2" onClick={()=>download(new Blob([new Uint8Array(base64ToBytes(data.pdfBase64))],{type:'application/pdf'}),'FusionLab-drawing.pdf')}>PDF креслень</button>
 {canEditLayout&&(['dstu-technical','eu-technical'] as const).map(id=><button type="button" key={id} className="rounded border px-3 py-2" onClick={()=>onUpdate({...book,layoutConfig:applyBookDesignTheme(book.layoutConfig,id)})}>{id==='dstu-technical'?'Застосувати ДСТУ до документа':'Застосувати профіль ЄС до документа'}</button>)}
 </div><p className="mt-2 text-xs text-slate-400">У PDF DesignCraft замість Times New Roman доступний DejaVu Serif. Не видаємо його за точну нормативну гарнітуру. У кресленнях масштаб і написи не переформатовуються.</p>
 </aside>;
}