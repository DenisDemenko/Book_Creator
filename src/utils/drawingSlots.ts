import {PDFArray,PDFDocument,PDFName,PDFNumber} from 'pdf-lib';
/** Points in the original PDF coordinate system, bottom left; number is page-local. */
export type PhotoSlot={number:number;x:number;y:number;width:number;height:number};
export type SheetSlots={sheet:number;slots:PhotoSlot[]};
export type SlotPage={width:number;height:number;rotation:number};
const mm=72/25.4;
const overlaps=(a:PhotoSlot,b:PhotoSlot,gap=0)=>a.x<b.x+b.width+gap&&b.x<a.x+a.width+gap&&a.y<b.y+b.height+gap&&b.y<a.y+a.height+gap;
export function checkSlots(raw:unknown,page:SlotPage):PhotoSlot[]{
 if(!Array.isArray(raw)||raw.length>2||(raw.length&&page.rotation!==0))throw Error('Некоректний формат місць для фото.');
 const safe:PhotoSlot[]=[];
 for(const [i,c] of raw.entries()){
  if(!c||c.number!==i+1||!['x','y','width','height'].every(k=>typeof c[k]==='number'&&Number.isFinite(c[k])))throw Error('Некоректні координати блока.');
  const {x,y,width,height}=c as PhotoSlot;
  if(x<18||y<80||width<42*mm||height<35*mm||x+width>page.width-18||y+height>page.height-18)throw Error('Блок виходить за робочу область аркуша.');
  const r={number:i+1,x,y,width,height};
  if(safe.some(prev=>overlaps(prev,r,5)))throw Error('Блоки перекриваються.');
  safe.push(r);
 }
 return safe;
}
export async function declaredDrawingSlots(bytes:Uint8Array){
 const doc=await PDFDocument.load(bytes,{updateMetadata:false,throwOnInvalidObject:true});
 return doc.getPages().map(p=>{
  const page={...p.getSize(),rotation:p.getRotation().angle};
  const a=p.node.lookup(PDFName.of('FusionLabPhotoSlots'));
  if(!(a instanceof PDFArray)||!a.size()||a.size()%4||a.size()>8)return {page,slots:[] as PhotoSlot[]};
  const flat=Array.from({length:a.size()},(_,i)=>{const o=a.lookup(i);return o instanceof PDFNumber?o.asNumber():NaN;});
  const values=Array.from({length:a.size()/4},(_,i)=>({number:i+1,x:flat[i*4],y:flat[i*4+1],width:flat[i*4+2],height:flat[i*4+3]}));
  try{return {page,slots:checkSlots(values,page)};}catch{return {page,slots:[] as PhotoSlot[]};}
 });
}

/** Conservative raster check: reject a candidate if even one non-white pixel is inside its safety margin. */
export function findPhotoSlots(pixels:Uint8ClampedArray,pw:number,ph:number,page:SlotPage,declared:readonly PhotoSlot[]=[], verifying?:readonly PhotoSlot[]):PhotoSlot[]{
 if(page.rotation!==0||pw<1||ph<1||pw*ph>5_000_000||pixels.length!==pw*ph*4)return [];
 const stride=pw+1, integral=new Uint32Array(stride*(ph+1));
 for(let y=0;y<ph;y++){
  let row=0;
  for(let x=0;x<pw;x++){
   const i=(y*pw+x)*4;
   if(pixels[i+3]>8&&Math.min(pixels[i],pixels[i+1],pixels[i+2])<252)row++;
   integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+row;
  }
 }
 const blank=(r:PhotoSlot,margin:number)=>{
  const sx=pw/page.width, sy=ph/page.height;
  const l=Math.max(0,Math.floor((r.x-margin)*sx)), z=Math.max(0,Math.floor((page.height-r.y-r.height-margin)*sy));
  const b=Math.min(pw,Math.ceil((r.x+r.width+margin)*sx)), t=Math.min(ph,Math.ceil((page.height-r.y+margin)*sy));
  return b>l&&t>z&&integral[t*stride+b]-integral[z*stride+b]-integral[t*stride+l]+integral[z*stride+l]===0;
 };
 if(verifying){
  const contained=(a:PhotoSlot,b:PhotoSlot)=>a.x>=b.x-.001&&a.y>=b.y-.001&&a.x+a.width<=b.x+b.width+.001&&a.y+a.height<=b.y+b.height+.001;
  return verifying.filter(r=>{const envelope=declared.find(d=>contained(r,d));return envelope?blank(envelope,-3)&&blank(r,-3):blank(r,8);});
 }
 // Existing blue outlines can be ignored only at the edge of the declared box.
 if(declared.length){
  const verified=declared.filter(r=>blank(r,-3));
  return verified.length===declared.length?[...verified]:[];
 }
 const result:PhotoSlot[]=[];
 const sizes=[[58*mm,46*mm],[48*mm,40*mm],[42*mm,35*mm]];
 for(const [width,height] of sizes){
  for(let y=page.height-29-height;y>=89;y-=18){
   for(let x=page.width-29-width;x>=29;x-=18){
    const r={number:result.length+1,x,y,width,height};
    if(!result.some(t=>overlaps(t,r,10))&&blank(r,8)){result.push(r);if(result.length===2)return result;}
   }
  }
 }
 return result;
}

export async function detectBookDrawingSlots(bytes:Uint8Array,onPage?:(current:number,total:number)=>void, verifyPlan?:readonly SheetSlots[]):Promise<SheetSlots[]>{
 const declared=await declaredDrawingSlots(bytes);
 const lib=await import('pdfjs-dist');
 if(!lib.GlobalWorkerOptions.workerSrc)lib.GlobalWorkerOptions.workerSrc=(await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
 const task=lib.getDocument({data:new Uint8Array(bytes)});
 try{
  const doc=await task.promise;
  const plan:SheetSlots[]=[];
  for(let sheet=1;sheet<=doc.numPages;sheet++){
   const known=declared[sheet-1];
   const wanted=verifyPlan?.find(p=>p.sheet===sheet)?.slots;
   if(!known||known.page.rotation!==0||(verifyPlan&&!wanted?.length))continue;
   const page=await doc.getPage(sheet);
   const scale=Math.min(2.8,2100/Math.max(known.page.width,known.page.height));
   const view=page.getViewport({scale});
   const cv=document.createElement('canvas');
   cv.width=Math.ceil(view.width);cv.height=Math.ceil(view.height);
   const ctx=cv.getContext('2d');if(!ctx)throw Error('Не вдалося перевірити місце на кресленні.');
   await page.render({canvas:cv,canvasContext:ctx,viewport:view,background:'rgb(255,255,255)'}).promise;
   const slots=findPhotoSlots(ctx.getImageData(0,0,cv.width,cv.height).data,cv.width,cv.height,known.page,known.slots,wanted?checkSlots(wanted,known.page):undefined);
   if(wanted&&slots.length!==wanted.length)throw Error("Блок на аркуші "+sheet+" більше не підтверджено вільним. Експортуйте без блоків.");
   if(slots.length)plan.push({sheet,slots});
   cv.width=cv.height=1;
   page.cleanup();
   onPage?.(sheet,doc.numPages);
  }
  return plan;
 }finally{await task.destroy();}
}
