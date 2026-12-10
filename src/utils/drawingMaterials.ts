import type {PhotoSlot} from "./drawingSlots";
export type SheetMaterial = {id:string;sheet:number;slot?:number;text:string;image?:string;createdAt:string};
export type SheetTargets = {bookId:string;title:string;digest:string;sheets:Array<{number:number;format:string;slots?:PhotoSlot[]}>};

export class DrawingMaterialsHttpError extends Error {
  constructor(public readonly status:number,message:string){
    super(message);this.name='DrawingMaterialsHttpError';
  }
}

export async function drawingMaterialsApi<T>(bookId:string,suffix='',init?:RequestInit):Promise<T>{
  const r=await fetch('/api/drawing-materials/books/'+encodeURIComponent(bookId)+suffix,{credentials:'include',cache:'no-store',...init});
  const data=await r.json().catch(()=>null);
  if(!r.ok||!data)throw new DrawingMaterialsHttpError(r.status,data?.error||'Не вдалося отримати матеріали аркуша.');
  return data as T;
}
export async function drawingDigest(bytes:Uint8Array):Promise<string>{
  const hash=await crypto.subtle.digest('SHA-256',new Uint8Array(bytes));
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
export async function compactJpeg(file:File):Promise<string>{
  if(file.size>15*1024*1024||!file.type.startsWith('image/'))throw Error('Виберіть зображення до 15 МіБ.');
  const url=URL.createObjectURL(file);
  try{
    const pic=new Image();
    await new Promise<void>((resolve,reject)=>{pic.onload=()=>resolve();pic.onerror=()=>reject(Error('Не вдалося відкрити фото.'));pic.src=url;});
    const {naturalWidth:w,naturalHeight:h}=pic;
    if(!w||!h)throw Error('Порожнє фото.');
    const scale=Math.min(1,1600/Math.max(w,h));
    const cv=document.createElement('canvas');cv.width=Math.max(1,Math.round(w*scale));cv.height=Math.max(1,Math.round(h*scale));
    const ctx=cv.getContext('2d');if(!ctx)throw Error('Браузер не може підготувати фото.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(pic,0,0,cv.width,cv.height);
    for(const q of [.86,.72,.57]){const jpeg=cv.toDataURL('image/jpeg',q);if(jpeg.startsWith('data:image/jpeg;base64,')&&jpeg.length<=2097175)return jpeg;}
    throw Error('Фото завелике після стиснення.');
  }finally{URL.revokeObjectURL(url);}
}
