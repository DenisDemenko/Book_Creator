const fs=require('fs'), vm=require('vm'),assert=require('assert/strict');
const folder='services/grabfusion/grabfusion/static/';
class El{
 constructor(tag){this.isConnected=true;this.style={};this.tag=tag;this.children=[];this.value='';this.nodeType=1;}
 setAttribute(k,v){this[k]=v}
 addEventListener(k,v){this['on'+k]=v}
 append(...a){this.children.push(...a)}
 replaceChildren(...a){this.children=a}
 setSelectionRange(a,b){this.selectionStart=a;this.selectionEnd=b}
 setRangeText(text,a,b){this.value=this.value.slice(0,a)+text+this.value.slice(b);this.setSelectionRange(a+text.length,a+text.length)}
 focus(){}
 dispatchEvent(ev){this.event=ev.type}
 remove(){this.isConnected=false}
 showModal(){this.open=true}
 close(){this.open=false}
 click(){this.clicked=true;this.onclick?.()}
 play(){return Promise.resolve()}
 pause(){}
}
const document={body:new El("body"),createElement:t=>new El(t),createTextNode:t=>t,getElementById:()=>({})}
const app=fs.readFileSync(folder+'app.js','utf8'),audio=fs.readFileSync(folder+'audio.js','utf8');
let calls=[];
const ctx={Event,confirm:()=>true,DOMException,navigator:{mediaDevices:{}},MediaRecorder:class{},setInterval,document,crypto,URL,Blob,btoa,setTimeout,clearInterval,console,grabLanguage:'uk',credits:n=>n+' балів',
 OfflineAudioContext:class{async decodeAudioData(){return {length:92*16000,numberOfChannels:1,getChannelData:()=>new Float32Array(92*16000)}}},
 api:async(m,p,b)=>{if(b.action==='status')return {rates:{gemini:249600,deepseek:75400},enabled:{gemini:true,deepseek:true},paid:false,micro:1000,remaining:19200000,balance:0};
 assert.equal(b.engine,'deepseek');assert.equal(b.hourly,75400);assert.equal(b.language,'ru-RU');
 calls.push([b.offset,atob(b.pcm).length]);return {text:'Тест',words:[{text:'слово',time:0.5,speaker:1}],cost:0}}};
const screen=vm.runInNewContext(app.slice(app.indexOf('function h('),app.indexOf('const chars'))+audio+'\nviewAudio()',ctx);
function flat(e){return [e,...(e.children||[]).flatMap(flat)]}
function find(k,v){return flat(screen).find(e=>e[k]===v)}
(async()=>{
const file=find('type','file');file.files=[new Blob(['test'])];file.onchange();
await new Promise(r=>setTimeout(r,30));
const [lang,engine,mode]=flat(screen).filter(e=>e.tag==='select');
assert.equal(engine.value,'gemini');assert.equal(engine.children[1].disabled,false);
const dialog=find('tag','dialog');
const button=label=>flat(dialog).find(e=>e.textContent===label);
const mic=find('textContent','Записати голос');
let attempts=0;
for (const err of ['NotAllowedError','NotFoundError','NotReadableError']){
 ctx.navigator.mediaDevices.getUserMedia=async()=>{attempts++;throw new DOMException('mic',err)};
 mic.click();assert.ok(dialog.open);button('Почати запис').click();
 await new Promise(r=>setTimeout(r,0));
 assert.ok(dialog.open);assert.equal(dialog.children[0].textContent,'Мікрофон недоступний');
 button('Вибрати файл').click();assert.ok(file.clicked);assert.ok(!mic.disabled);
}
assert.equal(attempts,3);
let stopped=false;
ctx.navigator.mediaDevices.getUserMedia=async()=>({getTracks:()=>[{stop:()=>{stopped=true}}]});
ctx.MediaRecorder=class {
 constructor(stream){this.stream=stream}
 start(){this.state='recording'}
 stop(){this.state='inactive';this.ondataavailable({data:new Blob(['audio'])});this.onstop()}
};
mic.click();button('Почати запис').click();await new Promise(r=>setTimeout(r,0));
assert.equal(mic.textContent,'Зупинити');mic.click();await new Promise(r=>setTimeout(r,0));assert.ok(stopped);
engine.value='deepseek';engine.onchange();assert.ok(dialog.open);button('Скасувати').click();assert.equal(engine.value,'gemini');
engine.value='deepseek';engine.onchange();button('English').click();assert.equal(lang.value,'en-US');
assert.equal(engine.value,'deepseek');assert.equal(mode.hidden,true);
engine.value='gemini';engine.onchange();assert.equal(mode.hidden,false);
lang.value='uk-UA';lang.onchange();assert.equal(engine.children[1].disabled,false);
engine.value='deepseek';engine.onchange();button('Русский').click();assert.equal(engine.value,'deepseek');
const btn=find('textContent','Транскрибувати');assert.equal(btn.disabled,false);
await btn.onclick();assert.deepEqual(calls,[[0,2880000],[1440000,64000]]);
assert.equal(find('tag','progress').value,92*16000);
assert.equal(find('tag','textarea').value,'Тест\n\nТест');
flat(screen).filter(e=>e.textContent==='слово').at(-1).onclick();
assert.equal(find('tag','audio').currentTime,90.5);
const source=find('tag','textarea');
source.value='до після';source.setSelectionRange(3,6);
find('textContent','Нова транскрибація').click();
const modal=document.body.children.at(-1);
assert.ok(modal.open);
const local=(key,value)=>flat(modal).find(e=>e[key]===value);
const second=local('type','file');
second.files=[new Blob(['second'])];second.onchange();
await new Promise(r=>setTimeout(r,30));
await local('textContent','Транскрибувати').onclick();
assert.equal(source.value,'до після');
assert.equal(local('tag','textarea').value,'Тест\n\nТест');
local('tag','textarea').value='слово ';
local('textContent','Вставити в місці курсора').click();
assert.equal(source.value,'до слово після');
assert.equal(source.event,'input');assert.ok(!modal.open);
find('textContent','Нова транскрибація').click();
const third=document.body.children.at(-1);
flat(third).find(e=>e.textContent==='Закрити').click();
assert.equal(source.value,'до слово після');
const [kind,work,field]=flat(screen).filter(e=>e.tag==='select').slice(3);
const placed=[],originalApi=ctx.api;
ctx.api=async(m,p,b)=>{
 if(b.action==='destinations')return {items:[{id:'b',title:'Книга',revision:4,fields:[{id:'chapter:c',title:'Глава'}]}]};
 if(b.action==='place'){placed.push({...b});return {saved:true};}
 return originalApi(m,p,b);
};
kind.value='book';await kind.onchange();
assert.equal(work.children[1].textContent,'Книга');
work.value='b';await work.onchange();
field.value='chapter:c';field.onchange();
const add=find('textContent','Додати в кінець');
await Promise.all([add.onclick(),add.onclick()]);
assert.deepEqual(placed,[{action:'place',kind:'book',id:'b',field:'chapter:c',revision:4,text:source.value}]);
assert.equal(source.value,'до слово після');
ctx.state={draft:{draftId:'d',revision:3,photos:[{photoId:'p',description:'ШІ'}]}};
vm.runInNewContext(`
const saveChain=Promise.resolve(),reloadDraft=async()=>{},render=()=>{},toast=()=>{},chars=s=>s.length,
  textPages=()=>false,photoBook=()=>true,tr=s=>s;
`+app.slice(app.indexOf('const maxNote ='),app.indexOf('function saveNote(')),ctx);
const box=ctx.noteBox('Автор',()=>{},undefined,ctx.state.draft.photos[0]);
for(const [label,action] of [['Доповнити опис ШІ','Доповнити опис ШІ'],['Надиктувати власний опис','Вставити у власний опис']]){
 flat(box).find(e=>e.textContent===label).click();
 const d=document.body.children.at(-1);
 flat(d).find(e=>e.tag==='textarea').value='голос';
 flat(d).find(e=>e.textContent===action).click();
 await new Promise(r=>setTimeout(r,5));assert.equal(d.open,false);
}
assert.equal(placed.length,2);
assert.equal(placed[1].field,'extra:p');
assert.equal(flat(box).find(e=>e.tag==='textarea').value,'Авторголос');
const tick=()=>new Promise(r=>setTimeout(r,10));
let write;
ctx.api=async(method,path,data)=>{
 if(path==='/audio')return originalApi(method,path,data);
 if(method==='GET')return {materials:[{id:'saved',sheet:1,text:'Початок'},{id:'another',sheet:1,text:'Не це'}]};
 assert.equal(method,'PUT');assert.equal(path,'/drawing-materials/books/b/materials/saved');
 write={...data};return {id:'saved'};
};
const savedMeta={title:'Креслення',bookId:'b',sheet:1,digest:'d',id:'saved',afterSave:true};
const getButton=(box,label)=>flat(box).find(e=>e.textContent===label);
ctx.drawingTextDialog(savedMeta);
const editor=document.body.children.at(-1);
getButton(editor,'Відкрити доданий текст у GrabFusion').click();await tick();
const savedText=flat(editor).find(e=>e.tag==='textarea');
assert.equal(savedText.value,'Початок');
savedText.value+=' запису';savedText.oninput();
await getButton(editor,'Зберегти зміни').onclick();
assert.equal(write.expectedText,'Початок');assert.equal(write.text,'Початок запису');
getButton(editor,'Закрити').click();
ctx.drawingTextDialog(savedMeta);
const more=document.body.children.at(-1);
getButton(more,'Продовжити транскрибацію').click();await tick();
const voice=document.body.children.at(-1);
assert.notEqual(voice,more);
flat(voice).find(e=>e.tag==='textarea').value='Далі';
getButton(voice,'Вставити в місці курсора').click();
assert.equal(flat(more).find(e=>e.tag==='textarea').value,'Початок\n\nДалі');
let draw,closed=false,heights=[];
ctx.performance=performance;
ctx.requestAnimationFrame=fn=>{draw=fn;return 1};
ctx.cancelAnimationFrame=()=>{draw=null};
ctx.window={AudioContext:class{
 resume(){return Promise.resolve()}
 close(){closed=true;return Promise.resolve()}
 createMediaStreamSource(){return {connect(){}}}
 createAnalyser(){return {getByteTimeDomainData(a){a.fill(160)}}}
}};
ctx.MediaRecorder=class{
 constructor(stream){this.stream=stream}
 start(){this.state='recording'}
 stop(){this.state='inactive';this.onstop()}
};
ctx.navigator.mediaDevices.getUserMedia=async()=>({getTracks:()=>[{stop(){}}]});
const fresh=ctx.viewAudio(),canvas=flat(fresh).find(e=>e.tag==='canvas');
canvas.getContext=()=>({clearRect(){},fillRect(x,y,w,h){heights.push(h)}});
getButton(fresh,'Записати голос').click();
getButton(fresh,'Почати запис').click();await tick();
draw(1000);assert.ok(heights.at(-1)>2);
getButton(fresh,'Зупинити').click();assert.ok(closed && canvas.hidden && !draw);
await tick();
let updates=0;
ctx.api=async(method,path,data)=>{
 if(method==='GET')return {materials:[{id:'a',sheet:2,slot:1,text:'other'},{id:'b',sheet:1,slot:1,text:'Було'}]};
 assert.equal(method,'PUT');assert.equal(path,'/drawing-materials/books/test/materials/b');
 assert.equal(data.expectedText,'Було');assert.equal(data.text,'Було\n\nДалі');
 assert.equal(data.slot,1);assert.equal(data.sheet,1);updates++;return {id:'b'};
};
await ctx.appendDrawingText('test','digest','1','1','Далі');
await assert.rejects(ctx.appendDrawingText('test','digest','1','1','x'.repeat(260)),/260/);
await assert.rejects(ctx.appendDrawingText('test','digest','1','2','Далі'),/Оновіть/);
assert.equal(updates,1);
assert.equal(ctx.drawingPreviewUrl('test','digest','1'),'api/drawing-materials/books/test/pdf?digest=digest#page=1');
console.log('Simulated UI passed');
})()
