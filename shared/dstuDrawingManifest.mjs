export function validateDrawingManifest(d){
 const fail=()=>{throw Error("Invalid drawing manifest");};
 if(!d||d.schema!=="fusionlab.dstu.drawing"||d.version!==1||d.status!=="draft"||d.units!=="mm")fail();
 if(typeof d.sourceRevision!=="string"||!d.sourceRevision||d.sourceRevision.length>128)fail();
 if(!["A0","A1","A2","A3","A4"].includes(d.format)||typeof d.landscape!=="boolean"||![50,20,10,5,2,1,.5,.2,.1,.05,.02,.01].includes(d.scale))fail();
 if(!Array.isArray(d.views)||d.views.length>32||!Array.isArray(d.notes)||d.notes.length>1000)fail();
 const point=p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<=1e7);
 let count=0;
 for(const v of d.views){
  if(!v||!point(v.origin)||!Array.isArray(v.paths))fail();
  for(const p of v.paths){
   if(!p||!["visible","hidden","axis"].includes(p.kind)||!Array.isArray(p.points)||p.points.length<2)fail();
   count+=p.points.length;if(count>200000||!p.points.every(point))fail();
  }
 }
 for(const n of d.notes)if(!n||!point(n.at)||typeof n.text!=="string"||n.text.length>2000)fail();
 return d;
}
