import { randomUUID } from 'node:crypto';
import { CreditWallet, type WalletDb } from '../creditWallet';

const RATE = 16000;
const TRIAL = RATE * 1200;
export type Engine = 'gemini' | 'deepseek';
// USD millionths per hour, including 30% markup. Switch to list price when the promotion ends.
export function rates() {
  return {gemini:249600, deepseek:process.env.DEEPSEEK_ASR_PRICE === 'list' ? 150800 : 75400};
}
export const price = (samples:number, micro:number, engine:Engine='gemini', hourly=rates()[engine]) =>
  Math.ceil((engine==='deepseek' ? Math.ceil(samples/RATE) : samples/RATE) * hourly / (3600 * micro));
export function paidPlan(s: {plan: string; status: string; currentPeriodEnd: string}) {
  return ['start','pro','ultra','team'].includes(s.plan) && s.status === 'active' && Date.parse(s.currentPeriodEnd) > Date.now();
}
class AudioError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
function wav(pcm: Buffer) {
  const h = Buffer.alloc(44);
  h.write('RIFF'); h.writeUInt32LE(36 + pcm.length,4); h.write('WAVEfmt ',8);
  h.writeUInt32LE(16,16); h.writeUInt16LE(1,20); h.writeUInt16LE(1,22);
  h.writeUInt32LE(RATE,24); h.writeUInt32LE(2*RATE,28);
  h.writeUInt16LE(2,32); h.writeUInt16LE(16,34); h.write('data',36); h.writeUInt32LE(pcm.length,40);
  return Buffer.concat([h,pcm]);
}
export async function deepSeekASR(pcm:Buffer, key:string, language:string) {
  const form=new FormData();
  form.append('file', new Blob([new Uint8Array(wav(pcm))],{type:'audio/wav'}),'grab.wav');
  const response=await fetch('https://api.deepseek.com/v1/tools/asr',{
    method:'POST', headers:{Authorization:'Bearer '+key}, body:form,
    redirect:'error', signal:AbortSignal.timeout(75000)
  });
  if (!response.ok) throw new AudioError(502, response.status===429 ?
    'DeepSeek перевантажено. Повторіть пізніше.' : 'Помилка DeepSeek ASR. Спробуйте ще раз.');
  const data:any=await response.json();
  if (typeof data?.text!=='string' || !data.text.trim()) throw new AudioError(422,'Мовлення не розпізнано.');
  // ASR auto-detects language. Reject obvious script mismatches before settlement.
  const text=data.text.trim();
  const letters=text.match(/\p{L}/gu) || [];
  const expected=text.match(language==='ru-RU' ? /\p{Script=Cyrillic}/gu : /\p{Script=Latin}/gu) || [];
  if (letters.length && expected.length*2<letters.length)
    throw new AudioError(422,'DeepSeek повернув текст іншою абеткою. Фрагмент не списано. Перевірте мову або спробуйте Gemini.');
  return {text,words:[]};
}

export async function recognize(pcm: Buffer, mode: string, language: string, key=process.env.GEMINI_API_KEY!) {
  const config = { language_codes: language ? [language] : [], mode: mode === 'smart' ? 'smart' :
    {type:'verbatim', diarization_mode:'speaker', timestamp_granularities:['word']} };
  const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method:'POST', headers:{'x-goog-api-key':key, 'Content-Type':'application/json'},
    signal: AbortSignal.timeout(75000),
    body: JSON.stringify({model:'gemini-transcribe-1', store:false,
      input:[{type:'audio',mime_type:'audio/wav',data:wav(pcm).toString('base64')}], generation_config:{transcription_config:config}})
  });
  if (!response.ok) throw new AudioError(502,'Gemini не обробив фрагмент. Спробуйте ще раз.');
  const data: any = await response.json();
  if (data.status && data.status !== 'completed') throw new AudioError(502,'Неповна відповідь Gemini.');
  const parts = (data.steps || []).filter((s:any) => !s.type || s.type==='model_output').flatMap((s:any)=>s.content || []);
  const text = (data.output_text || parts.map((p:any)=>p.text).filter(Boolean).join(' ')).trim();
  const words = parts.flatMap((p:any)=>[...(p.annotations || []), ...(p.word_info || [])])
    .map((a:any)=>a.word_info || a).filter((a:any)=>a.text && a.start_offset != null)
    .map((a:any)=>({text:String(a.text), time:parseFloat(a.start_offset)||0, speaker:a.speaker ?? ''}));
  if (!text) throw new AudioError(422,'Мовлення не розпізнано.');
  return {text, words};
}

// Only metadata remains after completion. One active chunk per account, including across devices.
export function audioLedger(db: WalletDb, user: string, paid: boolean, micro: number) {
  if (!Number.isSafeInteger(micro) || micro < 1) throw new AudioError(503,'Перевірте ціну бала.');
  db.exec(`CREATE TABLE IF NOT EXISTS grab_audio (
    uid TEXT NOT NULL, id TEXT NOT NULL, samples INTEGER NOT NULL, trial INTEGER NOT NULL,
    cost INTEGER NOT NULL, pending TEXT, created INTEGER NOT NULL, PRIMARY KEY(uid,id))`);
  const wallet = new CreditWallet(db);
  function atomic<T>(fn:(w:CreditWallet)=>T) {
    db.exec('BEGIN IMMEDIATE');
    try {
      // Wallet operations run inside the same transaction as quota changes.
      const w = new CreditWallet({prepare:sql=>db.prepare(sql), exec(sql) {
        if (sql === 'BEGIN IMMEDIATE') db.exec('SAVEPOINT audio_wallet');
        else if (sql === 'COMMIT') db.exec('RELEASE audio_wallet');
        else if (sql === 'ROLLBACK') db.exec('ROLLBACK TO audio_wallet');
        else throw new Error('Unexpected wallet command');
      }});
      const value = fn(w);
      db.exec('COMMIT');
      return value;
    } catch(e) { db.exec('ROLLBACK'); throw e; }
  }
  function status() {
    const used = db.prepare('SELECT coalesce(sum(samples),0) n FROM grab_audio WHERE uid=? AND trial=1').get(user) as any;
    return {paid,micro,remaining:Math.max(0,TRIAL-used.n),balance:paid ? wallet.getBalance(user).available : 0};
  }
  function recover(w:CreditWallet) {
    const old = db.prepare('SELECT * FROM grab_audio WHERE uid=? AND pending IS NOT NULL').get(user) as any;
    if (old && old.created < Date.now()-120000) {
      if (old.cost) w.release(old.pending,'Перерваний запис');
      db.prepare('DELETE FROM grab_audio WHERE pending=?').run(old.pending);
    }
  }
  async function run(body:any, keys:Partial<Record<Engine,string>>, testProvider?:typeof recognize) {
    const engine:Engine=body?.engine;
    if (engine!=='gemini' && engine!=='deepseek') throw new AudioError(400,'Виберіть рушій.');
    const hourly=rates()[engine];
    if (body.hourly!==hourly) throw new AudioError(409,'Тариф змінився. Оновіть розрахунок.');
    const apiKey=keys[engine];
    if (!apiKey) throw new AudioError(503,'Рушій не налаштовано.');
    const {pcm, mode, language, recording, offset} = body || {};
    if (typeof pcm!=='string' || pcm.length>3840000 || typeof recording!=='string' ||
        !/^[a-f0-9-]{36}$/.test(recording) || !Number.isSafeInteger(offset) || offset<0 ||
        !['smart','verbatim'].includes(mode) || !['','uk-UA','en-US','ru-RU'].includes(language))
      throw new AudioError(400,'Некоректний запит.');
    if (engine==='deepseek' && (!['en-US','ru-RU'].includes(language) || mode!=='verbatim'))
      throw new AudioError(400,'DeepSeek доступний для English та Русский у режимі звичайного тексту.');
    if (offset%(90*RATE)!==0) throw new AudioError(400,'Невірна межа фрагмента.');
    const bytes=Buffer.from(pcm,'base64'), n=bytes.length/2;
    if (!Number.isInteger(n) || n<1 || n>90*RATE || bytes.toString('base64')!==pcm)
      throw new AudioError(400,'Некоректний звук.');
    const prefix=[recording,engine,hourly,micro,language,mode,''].join(':');
    const id=prefix+offset;
    const key='audio:'+randomUUID();
    const cost=atomic(w=>{
      recover(w);
      if (db.prepare('SELECT 1 FROM grab_audio WHERE uid=? AND (pending IS NOT NULL OR id=?)').get(user,id))
        throw new AudioError(409,'Фрагмент уже прийнято. Повторне списання заблоковано.');
      const previous = db.prepare('SELECT coalesce(sum(samples),0) n FROM grab_audio WHERE uid=? AND id LIKE ? AND trial=?').get(user,prefix+'%',+!paid) as any;
      if (previous.n!==offset || body.paid!==paid || body.micro!==micro) throw new AudioError(409,'Оновіть розрахунок.');
      if (!paid && n>status().remaining) throw new AudioError(402,'Недостатньо пробного часу. Виберіть підписку.');
      const amount=paid ? price(offset+n,micro,engine,hourly)-price(offset,micro,engine,hourly) : 0;
      if (amount) w.reserve(user,key,amount);
      db.prepare('INSERT INTO grab_audio VALUES(?,?,?,?,?,?,?)').run(user,id,n,+!paid,amount,key,Date.now());
      return amount;
    });
    try {
      const result=testProvider ? await testProvider(bytes,mode,language,apiKey) :
        engine==='deepseek' ? await deepSeekASR(bytes,apiKey,language) : await recognize(bytes,mode,language,apiKey);
      atomic(w=>{
        if (!db.prepare('SELECT 1 FROM grab_audio WHERE pending=?').get(key)) throw new AudioError(409,'Час очікування вичерпано.');
        if (cost) w.settle(key,cost);
        db.prepare('UPDATE grab_audio SET pending=NULL WHERE pending=?').run(key);
      });
      return {...result,cost};
    } catch(e) {
      atomic(w=>{
        if (cost) w.release(key,'Помилка транскрибації');
        db.prepare('DELETE FROM grab_audio WHERE pending=?').run(key);
      });
      throw e;
    }
  }
  return {status:()=>atomic(w=>{recover(w);return status();}),run};
}
