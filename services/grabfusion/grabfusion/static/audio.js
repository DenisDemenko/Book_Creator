'use strict';
let leaveAudio = () => {};
let activeDictation = null;
function dictationButton(field,limit=0,options={}) {
  return h('button',{type:'button',class:'small',text:grabLanguage==='en'?'New transcription':'Нова транскрибація',
    onmousedown:e=>e.preventDefault(),onclick:()=>openDictation(field,limit,options)});
}
function openDictation(field,limit,options={}) {
  if (activeDictation || field.disabled || field.readOnly) return;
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
    modal.close();modal.remove();activeDictation=null;
    if (field.isConnected) field.focus();
    options.refresh?.();
  };
  session.insert=text=>{
    if (!text.trim()) return;
    if (!field.isConnected || field.value!==original) {
      warning.textContent=t('Початкове поле змінилося. Збережіть результат у TXT.','Source changed. Save this transcript as TXT.');return;
    }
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
  modal.append(close,panel,warning);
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
  const next=session ? h('button',{class:'primary',type:'button',text:t('Вставити в місці курсора','Insert at cursor'),
    onclick:()=>session.insert(transcript.value)}) :
    h('button',{type:'button',text:t('Нова транскрибація','New transcription'),onclick:()=>openDictation(transcript,0,prefs())});
  const output = h('section',{class:'card',hidden:true},links,transcript,next,download,...(session?[]:[title,book]));
  if(session) {
    session.file=file;session.mic=mic;
    session.locked=()=>busy||recorder?.state==='recording';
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
    gone=true; if(dialog.open) dialog.close(); clearInterval(timer);
    if (recorder?.state==='recording') recorder.stop();
    recorder?.stream.getTracks().forEach(track=>track.stop());
    player.pause(); if(url) URL.revokeObjectURL(url);
    if(!session) document.getElementById('btn-language').disabled=false;
  }
  if(session) session.cleanup=cleanup;
  else {leaveAudio=cleanup;document.getElementById('btn-language').disabled=true;}
  async function load(blob) {
    busy=true; update();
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
      stream=await navigator.mediaDevices.getUserMedia({audio:true});
      if (gone) {stream.getTracks().forEach(track=>track.stop());return;}
      const chunks=[];
      const current=new MediaRecorder(stream);
      recorder=current;
      let failed=false;
      current.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
      current.onerror=e=>{
        failed=true;
        clearInterval(timer);stream.getTracks().forEach(track=>track.stop());
        mic.textContent=t('Записати голос','Record voice');
        if (!gone) {busy=false;update();micProblem(e.error);}
      };
      current.onstop=()=>{
        if (failed) return;
        clearInterval(timer);stream.getTracks().forEach(track=>track.stop());
        mic.textContent=t('Записати голос','Record voice');
        if (!gone) load(new Blob(chunks,{type:current.mimeType}));
      };
      current.start(1000);
      const start=Date.now();
      mic.textContent=t('Зупинити','Stop');
      message.textContent='● 0:00';
      timer=setInterval(()=>{ message.textContent='● '+clock((Date.now()-start)*16); },500);
    } catch(error) {
      stream?.getTracks().forEach(track=>track.stop());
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
        offset+=count;
        if (quota.paid) quota.balance-=result.cost; else quota.remaining-=count;
        update();
      }
      message.textContent=t('Готово · ','Done · ')+clock(offset);
    } catch(e) {
      message.textContent=e.message;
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
    file,dialog,h('div',{class:'row',style:'flex-wrap:wrap'},mic,chooseFile),message,player,h('div',{class:'row',style:'flex-wrap:wrap'},h('label',{},t('Мова ','Language '),language),
      h('label',{},t('Рушій ','Engine '),engine),mode),note,
    h('p',{class:'muted',text:t('Після підтвердження звук надсилається в обраний сервіс. Оплата за успішні фрагменти до 90 с. Нумерація спікерів у кожному окрема. Збережіть текст до виходу.',
      'Audio goes to the selected provider on confirmation. Only successful segments up to 90s count. Speaker labels restart per segment. Save before leaving.')}),
    run,upgrade),output);
}
