'use strict';
let leaveAudio = () => {};
let activeDictation = null;
function dictationButton(field,limit=0,options={}) {
  return h('button',{type:'button',class:'small',text:options.label || (grabLanguage==='en'?'New transcription':'Нова транскрибація'),
    onmousedown:e=>e.preventDefault(),onclick:()=>openDictation(field,limit,options)});
}
function openDictation(field,limit,options={}) {
  const parent=activeDictation;
  if ((parent && !options.nestedEditor) || field.disabled || field.readOnly) return;
  const t=(uk,en)=>grabLanguage==='en'?en:uk;
  const original=field.value;
  const at=field.selectionStart ?? original.length;
  const modal=h('dialog',{class:'book-idea-dialog','aria-label':t('Нова транскрибація','New transcription'),
    style:'border:0;border-radius:18px;padding:12px;max-width:96vw;max-height:90dvh;overflow:auto;box-sizing:border-box'});
  const warning=h('p',{role:'alert'});
  const close=h('button',{type:'button',text:t('Закрити','Close')});
  const session={...options};
  const finish=()=>{
    session.cleanup();
    modal.close();modal.remove();activeDictation=parent;
    if (field.isConnected) field.focus();
    options.refresh?.();
  };
  session.insert=async text=>{
    if (!text.trim()) return;
    if (options.save) {
      if (session.saving) return;
      session.saving=true;
      try { await options.save(text); finish(); options.afterSave?.(); }
      catch(e) { warning.textContent=e.message; }
      finally {session.saving=false;}
      return;
    }
    if (!field.isConnected || field.value!==original) {
      warning.textContent=t('Початкове поле змінилося. Збережіть результат у TXT.','Source changed. Save this transcript as TXT.');return;
    }
    if(options.separator && at && !/\s$/.test(original.slice(0,at))) text='\n\n'+text;
    const result=original.slice(0,at)+text+original.slice(at);
    if ((limit && [...result].length>limit) || (field.maxLength>=0 && result.length>field.maxLength)) {
      warning.textContent=t('Текст завеликий. Скоротіть його або збережіть TXT.','Shorten the transcript or save it as TXT.');return;
    }
    field.setRangeText(text,at,at,'end');
    finish();
    field.dispatchEvent(new Event('input',{bubbles:true}));
  };
  close.onclick=()=>{
    if(session.locked()) {warning.textContent=t('Зупиніть запис або дочекайтеся завершення обробки.','Stop recording or wait for processing.');return;}
    if(!session.hasResult() || confirm(t('Закрити без вставлення нового тексту?','Close without inserting the new text?'))) finish();
  };
  modal.oncancel=e=>{e.preventDefault();close.click();};
  activeDictation={dismiss:finish};
  const panel=viewAudio(session);
  modal.append(close);
  if(options.preview) modal.append(h('p',{class:'muted',text:options.preview}));
  modal.append(panel,warning);
  document.body.append(modal);modal.showModal();
  if(options.action==='file') session.file.click();
  if(options.action==='mic') session.mic.click();
}

function viewAudio(session=null) {
  if (!session) leaveAudio();
  const t = (uk,en) => grabLanguage === 'en' ? en : uk;
  const rate = 16000, chunk = 90*rate;
  let pcm, quota, url, recorder, busy=false, gone=false, offset=0, recording, end=0, timer;
  const call = body => api('POST','/audio',body);
  const message = h('p',{role:'status','aria-live':'polite'});
  const wave=h('canvas',{width:640,height:96,hidden:true,'aria-label':t('Сигнал мікрофона','Microphone signal'),
    style:'width:100%;height:64px;border-radius:12px;background:#f7eee2'});
  const signal=h('p',{class:'muted',hidden:true});
  let context,frame,elapsed;
  function stopMeter(){
    if(frame) cancelAnimationFrame(frame);
    frame=null;wave.hidden=signal.hidden=true;
    if(context) context.close().catch(()=>{});
    context=null;
  }
  function meter(stream){
    try {
      const pen=wave.getContext('2d'),source=context.createMediaStreamSource(stream),analyser=context.createAnalyser();
      analyser.fftSize=1024;source.connect(analyser);
      const samples=new Uint8Array(analyser.fftSize),bars=new Float32Array(80);
      let last=0,loud=performance.now();
      wave.hidden=signal.hidden=false;
      function draw(now){
        frame=requestAnimationFrame(draw);
        if(now-last<45)return;
        last=now;analyser.getByteTimeDomainData(samples);
        let sum=0;
        for(const v of samples)sum+=((v-128)/128)**2;
        const rms=Math.sqrt(sum/samples.length);
        if(rms>0.008)loud=now;
        const label=context.state==='suspended'?t('Візуалізацію призупинено','Meter paused'):
          now-loud>2400?t('Дуже тихо. Перевірте мікрофон.','Very quiet. Check your microphone.'):
          t('Рівень сигналу','Input level');
        if(signal.textContent!==label)signal.textContent=label;
        bars.copyWithin(0,1);bars[79]=Math.min(44,rms*240);
        pen.clearRect(0,0,640,96);pen.fillStyle='#994d25';
        bars.forEach((v,i)=>pen.fillRect(i*8,47-v,5,2+2*v));
      }
      frame=requestAnimationFrame(draw);
    } catch {stopMeter();signal.hidden=false;signal.textContent=t('Індикатор звуку недоступний','Sound meter unavailable');}
  }
  const bar=h('progress',{style:'width:100%;height:16px;accent-color:#92491f','aria-label':t('Обробка аудіо','Audio processing')});
  const detail=h('div',{class:'muted'});
  const pending=h('progress',{'aria-label':t('Очікування відповіді','Waiting for response'),style:'width:100%;height:7px'});
  const progress=h('div',{hidden:true},bar,pending,detail);
  function processing(){
    const started=Date.now();
    progress.hidden=false;
    bar.max=Math.max(1,end);bar.value=offset;pending.hidden=false;
    function tick(){
      detail.textContent=t('Фрагмент ','Segment ')+(Math.floor(offset/chunk)+1)+' / '+Math.ceil(end/chunk)+
        t(' · оброблено ',' · processed ')+clock(offset)+' / '+clock(end)+t(' · очікування ',' · waiting ')+clock((Date.now()-started)*16);
    }
    tick();elapsed=setInterval(tick,1000);
  }
  function settle(){
    clearInterval(elapsed);pending.hidden=true;bar.max=Math.max(1,end);bar.value=offset;
    detail.textContent=t('Оброблено ','Processed ')+clock(offset)+' / '+clock(end);
  }
  const info = h('p',{class:'muted'});
  const file = h('input',{type:'file',accept:'audio/*,video/*,.m4a',style:'max-width:100%'});
  const player = h('audio',{controls:true,style:'width:100%;margin:12px 0'});
  const mic = h('button',{text:t('Записати голос','Record voice')});
  const mode = h('select',{'aria-label':t('Режим','Mode')},
    h('option',{value:'verbatim',text:t('Дослівно · час і спікери','Verbatim · time and speakers')}),
    h('option',{value:'smart',text:t('Редагування ШІ · без таймкодів','Smart · no timestamps')}));
  const language = h('select',{'aria-label':t('Мова запису','Recording language')},
    ...[['',t('Автовизначення','Auto')],['uk-UA','Українська'],['en-US','English'],['ru-RU','Русский']].map(([value,text])=>h('option',{value,text})));
  const gemini=h('option',{value:'gemini',text:'Gemini Transcribe'});
  const deepseek=h('option',{value:'deepseek',text:'DeepSeek ASR'});
  const engine=h('select',{},gemini,deepseek);
  engine.value='gemini';
  const note=h('p',{class:'muted','aria-live':'polite'});
  const supported=()=>['ru-RU','en-US'].includes(language.value);
  const chooseFile=h('button',{type:'button',text:t('Вибрати файл','Choose file'),onclick:()=>offset ? openDictation(transcript,0,{...prefs(),action:'file'}) : file.click()});
  const dialog=h('dialog',{class:'book-idea-dialog','aria-labelledby':'audio-question',
    style:'border:0;border-radius:18px;padding:20px;max-width:calc(100vw - 28px);box-sizing:border-box'});
  const explain=(heading,body,actions)=>{
    dialog.replaceChildren(h('h3',{id:'audio-question',text:heading}),h('p',{text:body}),
      ...actions.map(([label,action],i)=>h('button',{type:'button',class:i?'':'primary',text:label,
        onclick:()=>{dialog.close();action();}})),
      h('button',{type:'button',text:t('Скасувати','Cancel'),onclick:()=>dialog.close()}));
    dialog.showModal();
  };
  let selected=false;
  language.onchange=()=>{
    if (!supported()) {engine.value='gemini'; selected=false;}
    else if (!selected && quota?.enabled.deepseek) engine.value='deepseek';
    update();
  };
  engine.onchange=()=>{
    if (engine.value==='deepseek' && !supported()) {
      // Keep the last valid configuration until the user confirms a language.
      engine.value='gemini';
      const pick=value=>{language.value=value;engine.value='deepseek';selected=true;update();};
      explain(t('Мова для DeepSeek','DeepSeek language'),
        t('Якою мовою запис? Для української залиште Gemini.','Which language is the recording in? Keep Gemini for Ukrainian.'),
        [['Русский',()=>pick('ru-RU')],['English',()=>pick('en-US')]]);
    } else {selected=true;update();}
  };
  const run = h('button',{class:'primary',disabled:true});
  const transcript = h('textarea',{rows:10,style:'width:100%',placeholder:t('Текст для редагування','Editable transcript')});
  const links = h('div',{style:'max-height:190px;overflow:auto;line-height:1.8'});
  const title = h('input',{placeholder:t('Назва книги','Book title'),maxlength:120});
  const book = h('button',{text:t('Створити книгу','Create book')});
  const download = h('button',{text:t('Зберегти TXT','Save TXT')});
  const prefs=()=>({language:language.value,engine:engine.value,mode:mode.value,
    refresh:()=>{if(!gone) call({action:'status'}).then(q=>{quota=q;update();}).catch(e=>{info.textContent=e.message;});}});
  const next=session ? h('button',{class:'primary',type:'button',text:session.confirmLabel || t('Вставити в місці курсора','Insert at cursor'),
    onclick:()=>session.insert(transcript.value)}) :
    h('button',{type:'button',text:t('Нова транскрибація','New transcription'),onclick:()=>openDictation(transcript,0,prefs())});
  const destinations=destinationPicker(t,transcript,session,()=>busy||gone||recorder?.state==='recording',locked=>{
    busy=locked;transcript.readOnly=locked;update();
  });
  const output = h('section',{class:'card',hidden:true},links,transcript,next,destinations,download,...(session?[]:[title,book]));
  if(session) {
    session.file=file;session.mic=mic;
    session.locked=()=>session.saving||busy||recorder?.state==='recording';
    session.hasResult=()=>!!transcript.value;
    if(session.language!==undefined) {
      selected=true;language.value=session.language;engine.value=session.engine;mode.value=session.mode;
    }
  }
  const upgrade = h('button',{hidden:true,text:t('Вибрати підписку','Choose plan'),onclick:async()=>{
    if (await ensureStudioOrigin()) window.open(state.studioOrigin+'/subscription','_blank','noopener');
  }});
  const clock = n=>Math.floor(n/rate/60)+':'+String(Math.floor(n/rate)%60).padStart(2,'0');
  const price = n=>Math.ceil((engine.value==='deepseek'?Math.ceil(n/rate):n/rate)*quota.rates[engine.value]/(3600*quota.micro));
  function update() {
    const active = recorder?.state==='recording';
    chooseFile.disabled=file.disabled=busy||active;
    mic.disabled=busy; mode.disabled=language.disabled=engine.disabled=busy||!!offset||active;
    next.disabled=busy||active;
    if(session && offset) mic.disabled=chooseFile.disabled=file.disabled=true;
    deepseek.disabled=!quota?.enabled.deepseek;
    gemini.disabled=!quota?.enabled.gemini;
    const ds=engine.value==='deepseek';
    mode.hidden=ds; mode.style.display=ds?"none":"";
    note.textContent=ds ? t('DeepSeek · Звичайний текст. Мову визначає сервіс. Без розмітки спікерів і слів.',
      'DeepSeek · Plain text with automatic detection. No speaker or word labels.') :
      t('Gemini · Дослівний або відредагований текст.','Gemini · Verbatim or smart text.');
    if (!supported()) note.textContent+=t(' Для DeepSeek виберіть English або Русский.',' Select English or Русский to use DeepSeek.');
    else if (quota && !quota.enabled.deepseek) note.textContent+=t(' DeepSeek не налаштовано.',' DeepSeek is not configured.');
    run.disabled=true; book.disabled=busy;
    run.textContent=offset ? t('Продовжити','Continue') : t('Транскрибувати','Transcribe');
    if (!quota) return;
    for (const [option,id,label] of [[gemini,'gemini','Gemini Transcribe'],[deepseek,'deepseek','DeepSeek ASR']]) {
      const hourly=credits(Math.ceil(quota.rates[id]/quota.micro))+t('/год','/hr');
      option.textContent=label+' · '+(quota.enabled[id]?hourly:t('недоступний','unavailable'));
    }
    if (!quota.enabled[engine.value]) {info.textContent=t('Цей рушій недоступний.','Engine unavailable.');return;}
    end=pcm ? (quota.paid ? pcm.length : Math.min(pcm.length,offset+quota.remaining)) : 0;
    const cost=quota.paid ? price(end)-price(offset) : 0;
    info.textContent=(ds?'DeepSeek':'Gemini')+' · '+(quota.paid ? t('Баланс · ','Balance · ')+credits(quota.balance)
      : t('Пробний час · ','Trial · ')+clock(quota.remaining)+' / 20:00')+
      (pcm ? ' · '+clock(end-offset)+' / '+clock(pcm.length)+' · '+credits(cost) : '');
    upgrade.hidden=quota.paid || quota.remaining>0;
    if (pcm && end<pcm.length && !quota.paid && end>offset) run.textContent=t('Обробити лише ','Transcribe only ')+clock(end-offset);
    run.disabled=busy||active||end<=offset||cost>quota.balance;
    if (pcm && offset===pcm.length) run.textContent=t('Готово','Done');
    if (cost>quota.balance) run.textContent=t('Недостатньо балів','Insufficient credits');
  }
  function cleanup() {
    gone=true; stopMeter();clearInterval(elapsed); if(dialog.open) dialog.close(); clearInterval(timer);
    if (recorder?.state==='recording') recorder.stop();
    recorder?.stream.getTracks().forEach(track=>track.stop());
    player.pause(); if(url) URL.revokeObjectURL(url);
    if(!session) document.getElementById('btn-language').disabled=false;
  }
  if(session) session.cleanup=cleanup;
  else {leaveAudio=cleanup;document.getElementById('btn-language').disabled=true;}
  async function load(blob) {
    busy=true; update();
    progress.hidden=true;
    message.textContent=t('Читаю аудіо…','Reading audio…');
    try {
      if (blob.size>150*1024*1024) throw Error();
      const ctx=new OfflineAudioContext(1,1,rate);
      const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());
      if (gone) return;
      const samples=new Int16Array(decoded.length);
      const channels=Array.from({length:decoded.numberOfChannels},(_,i)=>decoded.getChannelData(i));
      for (let i=0;i<samples.length;i++) {
        let v=0;
        for (const ch of channels) v+=ch[i];
        samples[i]=Math.max(-32768,Math.min(32767,Math.round(v*32767/channels.length)));
      }
      if(url) URL.revokeObjectURL(url);
      url=URL.createObjectURL(blob); player.src=url;
      pcm=samples; recording=crypto.randomUUID(); offset=0;
      destinations.resetSelection();
      links.replaceChildren(); output.hidden=true;
      title.value=blob.name?.replace(/\.[^.]+$/,'') || t('Голосовий запис','Voice recording');
      message.textContent='';
    } catch { message.textContent=t('Виберіть файл до 150 МБ із підтримуваним аудіо.','Choose a supported file up to 150 MB.'); }
    finally { busy=false; update(); }
  }

  file.onchange=()=>{if (file.files[0] && !offset) load(file.files[0]);file.value='';};
  function micProblem(error) {
    const reason={
      NotAllowedError:t('Браузер не дозволив запис. Перевірте дозвіл на мікрофон для цього сайту в налаштуваннях браузера й системи.',
        'Recording blocked. Check microphone access for this site in your browser and system settings.'),
      NotFoundError:t('Браузер не знайшов мікрофон.','No microphone was found.'),
      NotReadableError:t('Закрийте інші програми, які використовують мікрофон.','Close other apps using the microphone.'),
      NotSupportedError:t('Цей браузер не підтримує запис голосу.','This browser cannot record audio.'),
      SecurityError:t('Запис заблоковано налаштуваннями браузера.','Browser settings block recording.')
    }[error?.name] || t('Не вдалося почати запис.','Could not start recording.');
    message.textContent=reason;
    explain(t('Мікрофон недоступний','Microphone unavailable'),reason+' '+
      t('Віддалений браузер може не бачити мікрофон телефона. Відкрийте GrabFusion прямо у Safari або Chrome на пристрої. Можна також вибрати файл із диктофона.',
        'Remote browsers may not see your phone microphone. Open GrabFusion directly in Safari or Chrome on your device, or choose a voice memo.'),
      [[t('Вибрати файл','Choose file'),()=>file.click()],[t('Повторити','Retry'),startRecording]]);
  }
  mic.onclick=()=>{
    if (recorder?.state==='recording') {busy=true; recorder.stop(); update(); return;}
    if (busy) return;
    if(offset) {openDictation(transcript,0,{...prefs(),action:'mic'});return;}
    explain(t('Доступ до мікрофона','Microphone access'),
      t('Натисніть «Почати запис» і виберіть «Дозволити», якщо браузер запитає. Запис залишається на пристрої до натискання «Транскрибувати».',
        'Press Start recording and choose Allow if prompted. Audio stays in this browser until you press Transcribe.'),
      [[t('Почати запис','Start recording'),startRecording],[t('Вибрати файл','Choose file'),()=>file.click()]]);
  };
  async function startRecording() {
    if (gone || busy) return;
    let stream;
    busy=true; update();
    message.textContent=t('Очікую доступу до мікрофона…','Waiting for microphone access…');
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder==='undefined')
        throw new DOMException('Recording unavailable','NotSupportedError');
      try {
        context=new (window.AudioContext||window.webkitAudioContext)();
        context.resume().catch(()=>{});
      } catch {context=null;}
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if (gone) {stream.getTracks().forEach(track=>track.stop());return;}
      const chunks=[];
      const current=new MediaRecorder(stream);
      recorder=current;
      let failed=false;
      current.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
      current.onerror=e=>{
        failed=true;
        stopMeter();clearInterval(timer);stream.getTracks().forEach(track=>track.stop());
        mic.textContent=t('Записати голос','Record voice');
        if (!gone) {busy=false;update();micProblem(e.error);}
      };
      current.onstop=()=>{
        if (failed) return;
        stopMeter();clearInterval(timer);stream.getTracks().forEach(track=>track.stop());
        mic.textContent=t('Записати голос','Record voice');
        if (!gone) load(new Blob(chunks,{type:current.mimeType}));
      };
      current.start(1000);meter(stream);
      const start=Date.now();
      mic.textContent=t('Зупинити','Stop');
      message.textContent='● 0:00';
      timer=setInterval(()=>{ message.textContent='● '+clock((Date.now()-start)*16); },500);
    } catch(error) {
      stopMeter();stream?.getTracks().forEach(track=>track.stop());
      if (!gone) micProblem(error);
    } finally {busy=false; update();}
  }
  function seek(label,seconds) {
    links.append(h('button',{class:'link',style:'padding:2px 3px;min-height:0',text:label,
      onclick:()=>{ player.currentTime=seconds; player.play().catch(()=>{}); }}),' ');
  }
  run.onclick=async()=>{
    busy=true; update();
    try {
      while (!gone && offset<end) {
        message.textContent=t('Розпізнаю · ','Transcribing · ')+clock(offset)+' / '+clock(end);
        const count=Math.min(chunk,end-offset);
        const bytes=new Uint8Array(pcm.buffer,offset*2,count*2);
        let str='';
        for(let i=0;i<bytes.length;i+=16384) str+=String.fromCharCode(...bytes.subarray(i,i+16384));
        processing();
        const result=await call({pcm:btoa(str),offset,recording,paid:quota.paid,micro:quota.micro,
          engine:engine.value,hourly:quota.rates[engine.value],mode:engine.value==='deepseek'?'verbatim':mode.value,language:language.value});
        if (gone) return;
        output.hidden=false;
        links.append(h('br')); seek(clock(offset),offset/rate);
        let speaker=null;
        for(const w of result.words) {
          if(w.speaker!=='' && w.speaker!==speaker) {
            speaker=w.speaker; links.append(h('strong',{text:' · '+t('Спікер ','Speaker ')+speaker+' · '}));
          }
          seek(w.text,offset/rate+w.time);
        }
        transcript.value+=(transcript.value?'\n\n':'')+result.text;
        transcript.setSelectionRange(transcript.value.length,transcript.value.length);
        offset+=count;settle();
        if (quota.paid) quota.balance-=result.cost; else quota.remaining-=count;
        update();
      }
      message.textContent=t('Готово · ','Done · ')+clock(offset);
    } catch(e) {
      settle();message.textContent=e.message;
      if(!offset && engine.value==='deepseek' && quota.enabled.gemini && e.status===422) {
        message.append(h('button',{type:'button',text:t('Вибрати Gemini для цього запису','Select Gemini for this recording'),
          onclick:()=>{engine.value='gemini';selected=true;message.textContent=t('Перевірте вартість і натисніть «Транскрибувати».','Review cost and press Transcribe.');update();}}));
      }
    }
    finally { busy=false; update(); }
  };
  download.onclick=()=>{
    const href=URL.createObjectURL(new Blob([transcript.value],{type:'text/plain;charset=utf-8'}));
    h('a',{href,download:'GrabFusion.txt'}).click(); setTimeout(()=>URL.revokeObjectURL(href),10000);
  };
  book.onclick=async()=>{
    busy=true; update();
    try {
      if (!await ensureStudioOrigin()) return;
      const saved=await call({action:'book',title:title.value,text:transcript.value});
      if (!gone) message.replaceChildren(h('a',{href:state.studioOrigin+saved.studioUrl,text:t('Відкрити книгу','Open book')}));
    } catch(e) { message.textContent=e.message; }
    finally { busy=false; update(); }
  };
  call({action:'status'}).then(q=>{quota=q;language.onchange();}).catch(e=>{info.textContent=e.message;});
  update();
  return h('div',{},h('section',{class:'card'},h('h2',{text:t('Аудіо → Текст','Audio → Text')}),info,
    file,dialog,h('div',{class:'row',style:'flex-wrap:wrap'},mic,chooseFile),wave,signal,message,progress,player,h('div',{class:'row',style:'flex-wrap:wrap'},h('label',{},t('Мова ','Language '),language),
      h('label',{},t('Рушій ','Engine '),engine),mode),note,
    h('p',{class:'muted',text:t('Після підтвердження звук надсилається в обраний сервіс. Оплата за успішні фрагменти до 90 с. Нумерація спікерів у кожному окрема. Збережіть текст до виходу.',
      'Audio goes to the selected provider on confirmation. Only successful segments up to 90s count. Speaker labels restart per segment. Save before leaving.')}),
    run,upgrade),output);
}

function destinationPicker(t,transcript,session,locked,setBusy) {
  const option=(value,text)=>h('option',{value,text});
  const select=label=>h('select',{'aria-label':label,style:'width:100%;min-width:0;max-width:100%;margin:4px 0'});
  const heading=t('Куди додати текст?','Where should the text go?');
  const kind=select(heading),work=select(t('Мій матеріал','My work')),field=select(t('Місце вставлення','Destination'));
  kind.append(option('',t('Виберіть тип матеріалу','Choose a type')),
    option('book',t('Студія книг · мої книги','Book Studio · my books')),
    option('course',t('Мої курси · модулі й уроки','My courses · modules and lessons')),
    option('instruction',t('Інструкції · майстер Студії','Instructions · Studio wizard')),
    option('wizard',t('Інші чернетки майстра','Other wizard drafts')),
    option('draft',t('GrabFusion · книги, курси, інструкції й рукописи','GrabFusion · books, courses, instructions and manuscripts')),
    option('inbox',t('Студія · вхідні матеріали GrabFusion','Studio · GrabFusion inbox')),
    option('drawing',t('Креслення · аркуші й блоки','Drawings · sheets and blocks')));
  const hint=h('p',{role:'status',class:'muted'});
  const refresh=h('button',{type:'button',class:'small',text:t('Оновити перелік','Refresh list')});
  const add=h('button',{type:'button',class:'primary',text:t('Додати в кінець','Append text')});
  let items=[],request=0,current;
  const path=id=>'/drawing-materials/books/'+encodeURIComponent(id);
  function reset() {
    current=null;field.hidden=true;add.disabled=true;hint.textContent='';
    field.replaceChildren(option('',t('Виберіть місце вставлення','Choose a destination')));
  }
  work.hidden=refresh.hidden=true;reset();
  kind.onchange=refresh.onclick=async()=>{
    const n=++request;
    reset();work.hidden=true;items=[];refresh.hidden=!kind.value;
    work.replaceChildren(option('',t('Виберіть матеріал','Choose a work')));
    if(!kind.value) return;
    hint.textContent=t('Завантаження…','Loading…');
    try {
      const list=kind.value==='drawing'?(await api('GET','/drawing-materials/books')).books:
        (await api('POST','/audio',{action:'destinations',kind:kind.value})).items;
      if(n!==request) return;
      items=list.filter(item=>!(session && kind.value==='draft' && typeof state!=='undefined' && state.view==='draft' && state.draft?.draftId===item.id));
      for(const item of items) work.append(option(item.id,item.title));
      work.hidden=!items.length;
      hint.textContent=items.length?'':t('Немає інших доступних матеріалів для редагування.','No other editable items.');
    } catch(e) {if(n===request) hint.textContent=e.message;}
  };
  work.onchange=async()=>{
    const n=++request;
    reset();
    const item=items.find(i=>i.id===work.value);
    if(!item) return;
    try {
      if(kind.value==='drawing') {
        const d=await api('GET',path(item.id));
        if(n!==request) return;
        item.revision=d.digest;item.fields=[];
        for(const sheet of d.sheets) {
          const name=t('Аркуш ','Sheet ')+sheet.number;
          item.fields.push({id:String(sheet.number),title:name+t(' · окрема сторінка',' · new page')});
          for(const slot of sheet.slots||[]) {
            const occupied=(sheet.occupied||[]).includes(slot.number);
            item.fields.push({id:sheet.number+':'+slot.number,occupied,
              title:name+t(' · блок ',' · block ')+slot.number+(occupied?t(' · доповнити',' · append'):'')});
          }
        }
      }
      current=item;
      for(const f of item.fields) field.append(option(f.id,f.title));
      field.hidden=false;
    } catch(e) {if(n===request) hint.textContent=e.message;}
  };
  field.onchange=()=>{
    add.disabled=!field.value;
    hint.textContent=field.value?t('Наявний текст збережеться.','Existing text will be kept.'):'';
  };
  add.onclick=async()=>{
    if(locked() || session?.saving || !current || !field.value || add.disabled) return;
    const text=transcript.value.trim();
    if(!text){hint.textContent=t('Додайте текст.','Enter text.');return;}
    const {id,revision,title}=current;
    const destination=current.fields.find(f=>f.id===field.value);
    if(!destination) return;
    kind.disabled=work.disabled=field.disabled=refresh.disabled=add.disabled=true;
    setBusy(true);
    try {
      let savedDrawing;
      if(kind.value==='drawing') {
        const [sheet,slot]=field.value.split(':'),form=new FormData();
        const max=slot?260:1200;
        if([...text].length>max) throw new Error(t('Ліміт символів — ','Character limit — ')+max);
        form.set('sheet',sheet);form.set('digest',revision);form.set('text',text);
        if(slot) form.set('slot',slot);
        const saved=destination.occupied
          ? await appendDrawingText(id,revision,sheet,slot,text)
          : await api('POST',path(id)+'/materials',form,true);
        savedDrawing={bookId:id,digest:revision,title,sheet,id:saved.id,afterSave:true};
      } else await api('POST','/audio',{action:'place',kind:kind.value,id,revision,field:field.value,text});
      reset();items=[];work.hidden=true;kind.value='';refresh.hidden=true;
      hint.textContent=t('Додано до ','Added to ')+title+' · '+destination.title;
      if(savedDrawing) drawingTextDialog(savedDrawing);
    } catch(e) {hint.textContent=e.message;add.disabled=false;}
    finally {kind.disabled=work.disabled=field.disabled=refresh.disabled=false;setBusy(false);}
  };
  const picker=h('div',{style:'margin:16px 0'},h('strong',{text:heading}),kind,work,field,h('div',{class:'row'},add,refresh),hint);
  picker.resetSelection=()=>{kind.value='';kind.onchange();};
  return picker;
}

// The editor reloads the stored material, including for a previous visit to this sheet.
async function appendDrawingText(bookId,digest,sheet,slot,addition) {
  const url='/drawing-materials/books/'+encodeURIComponent(bookId)+'/materials';
  const {materials}=await api('GET',url+'?digest='+encodeURIComponent(digest));
  const row=materials.find(m=>m.sheet===Number(sheet)&&m.slot===Number(slot));
  const en=grabLanguage==='en';
  if(!row)throw Error(en?'Refresh the sheet list.':'Оновіть перелік аркушів.');
  const text=[row.text,addition.trim()].filter(Boolean).join('\n\n');
  if([...text].length>260)throw Error(en?'Maximum 260 characters including existing text.':'У блоці можна зберегти до 260 символів разом із попереднім текстом.');
  return api('PUT',url+'/'+encodeURIComponent(row.id),{digest,sheet:row.sheet,slot:row.slot,expectedText:row.text,text});
}
function drawingPreviewUrl(bookId,digest,sheet) {
  return 'api/drawing-materials/books/'+encodeURIComponent(bookId)+'/pdf?digest='+encodeURIComponent(digest)+'#page='+Number(sheet);
}
function drawingTextDialog({bookId,digest,title,sheet,id,selectedSlot,afterSave=false}) {
  const t=(uk,en)=>grabLanguage==='en'?en:uk;
  const url='/drawing-materials/books/'+encodeURIComponent(bookId);
  const heading=title+' · '+t('Аркуш ','Sheet ')+sheet;
  const box=h('dialog',{class:'book-idea-dialog','aria-label':heading,
    style:'border:0;border-radius:18px;padding:18px;width:560px;max-width:95vw;max-height:90dvh;overflow:auto;box-sizing:border-box'});
  const body=h('div'),status=h('p',{role:'status'});
  let dirty=false,saving=false;
  function close(){
    if(saving || (dirty && !confirm(t('Закрити без збереження правок?','Discard unsaved edits?'))))return;
    box.close();box.remove();
  }
  const button=(text,onclick)=>h('button',{type:'button',text,onclick,style:'margin:4px 0;width:100%'});
  const finish=button(t('Закрити','Close'),close);
  box.oncancel=e=>{e.preventDefault();close();};
  box.append(h('h3',{text:heading}),body,status,finish);
  document.body.append(box);box.showModal();
  async function open(dictate=false) {
    body.replaceChildren();status.textContent=t('Завантаження…','Loading…');
    try {
      const result=await api('GET',url+'/materials?digest='+encodeURIComponent(digest));
      if(!box.open)return;
      const rows=result.materials.filter(m=>m.sheet===Number(sheet));
      const selected=id?rows.find(m=>m.id===id):selectedSlot?rows.find(m=>m.slot===Number(selectedSlot)):rows.at(-1);
      if(!selected) throw Error(t('На аркуші немає доступного матеріалу.','No saved material on this sheet.'));
      status.textContent='';
      const list=h('select',{'aria-label':t('Матеріал аркуша','Sheet material'),style:'width:100%'});
      for(const [index,m] of rows.entries()) list.append(h('option',{value:m.id,text:(m.slot?t('Блок ','Block ')+m.slot:t('Сторінка після аркуша','Page after sheet'))+' · '+(index+1)+' · '+m.text.slice(0,36)}));
      const area=h('textarea',{rows:8,style:'width:100%;box-sizing:border-box','aria-label':t('Збережений текст','Saved text')});
      const count=h('p',{class:'muted'});
      let current;
      const voice=button(t('Додиктувати','Dictate more'),()=>{
        area.setSelectionRange(area.value.length,area.value.length);
        openDictation(area,area.maxLength,{nestedEditor:true,separator:true,label:t('Додиктувати','Dictate more')});
      });
      const save=button(t('Зберегти зміни','Save changes'),async()=>{
        if(saving||!dirty)return;
        const text=area.value.trim();
        if(!text || [...text].length>area.maxLength){status.textContent=t('Перевірте довжину тексту.','Check text length.');return;}
        saving=list.disabled=voice.disabled=save.disabled=area.readOnly=true;
        try{
          await api('PUT',url+'/materials/'+encodeURIComponent(current.id),{digest,sheet:current.sheet,slot:current.slot,expectedText:current.text,text});
          current.text=text;area.value=text;
          const opt=Array.from(list.children).find(o=>o.value===current.id);
          if(opt)opt.textContent=opt.textContent.split(' · ').slice(0,2).join(' · ')+' · '+text.slice(0,36);
          update();status.textContent=t('Зміни збережено','Changes saved');
        }catch(e){status.textContent=e.message;}
        finally{saving=list.disabled=voice.disabled=area.readOnly=false;save.disabled=!dirty;}
      });
      save.className='primary';
      function update(){
        dirty=area.value!==current.text;save.disabled=!dirty;status.textContent='';
        count.textContent=[...area.value].length+' / '+area.maxLength;
      }
      function display(m){
        current=m;list.value=m.id;area.maxLength=m.slot?260:1200;area.value=m.text;update();
      }
      area.oninput=update;
      list.onchange=()=>{
        if(dirty && !confirm(t('Перейти без збереження правок?','Discard unsaved edits?'))){list.value=current.id;return;}
        display(rows.find(m=>m.id===list.value));
      };
      display(selected);
      body.append(h('a',{href:drawingPreviewUrl(bookId,digest,sheet),target:'_blank',rel:'noopener',text:t('PDF із підписами та фото','PDF with captions and photos')}),list,area,count,voice,save);
      if(dictate) voice.click(); else area.focus();
    }catch(e){status.textContent=e.message;body.replaceChildren(button(t('Повторити','Retry'),()=>open(dictate)));}
  }
  if(afterSave) body.append(h('p',{text:t('Текст додано. Що далі?','Text saved. What next?')}),
    button(t('Продовжити транскрибацію','Continue transcription'),()=>open(true)),
    button(t('Відкрити доданий текст у GrabFusion','Open saved text in GrabFusion'),()=>open()));
  else open();
}
