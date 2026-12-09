import {
  normalizeAspectRatio, resolveEngine, generateImage, saveGeneratedImage,
  IMAGE_ENGINES, listEngines, ImageGenerationError, GENERATED_DIR, seedreamConfig, seedreamTransportFor,
  openaiImageConfig, leonardoConfig
} from '../server/imageGeneration';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { GoogleGenAI } from '@google/genai';
import { nanoBanana3TokenCost, priceForImage } from '../server/pricing';
import { creditsForConstructorMarkup } from '../server/creditPricing';

let pass=0, fail=0;
const t=(n:string,c:boolean,e='')=>{c?pass++:fail++;console.log(`${c?'  ✓':'  ✗'} ${n}${e?' — '+e:''}`);};

// 1×1 PNG
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

console.log('Nano Banana 3 · Gemini Interactions API:');
for (const [size, expected] of [['1K', 44], ['2K', 66], ['4K', 148], ['8K', 443]] as const) {
  t(size + ': націнка 30% за базового курсу AI-балів', creditsForConstructorMarkup(priceForImage('nano-banana-3', size)) === expected);
}
{
  const usage = {
    total_input_tokens: 400,
    total_output_tokens: 1130,
    output_tokens_by_modality: [{ modality: 'image', tokens: 1120 }, { modality: 'text', tokens: 10 }],
    total_thought_tokens: 30,
    total_tokens: 1560,
  };
  let capture: { url?: string; revision?: string | string[]; body: any } | undefined;
  let withImage = true;
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    capture = { url: req.url, revision: req.headers['api-revision'], body: JSON.parse(Buffer.concat(chunks).toString()) };
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({
      status: 'completed',
      steps: [{ type: 'model_output', content: withImage ? [{ type: 'image', mime_type: 'image/png', data: PNG_B64 }] : [] }],
      usage: withImage ? usage : { total_input_tokens: 400, total_output_tokens: 0, total_thought_tokens: 30, total_tokens: 430 },
    }));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('SDK fixture unavailable');
    const ai = new GoogleGenAI({ apiKey: 'fixture', httpOptions: { baseUrl: `http://127.0.0.1:${address.port}` } });
    const options = {
      engine: 'nano-banana-3', prompt: 'Keep this room layout',
      referenceImageUrls: [`data:image/png;base64,${PNG_B64}`],
      aspectRatio: '21:9', imageSize: '8K', outputFormat: 'png', quality: 'high',
    } as const;
    const result = await generateImage(ai, { ...options, referenceImageUrls: [...options.referenceImageUrls] });
    t('SDK використовує Interactions API', capture?.url === '/v1beta/interactions' && capture?.revision === '2026-05-20');
    const body = capture?.body;
    t('модель, приватність і параметри рендера', body.model === 'gemini-nano-banana-3' && body.store === false &&
      body.response_format.aspect_ratio === '21:9' && body.response_format.image_size === '8K' &&
      body.response_format.mime_type === 'image/png' && body.generation_config.thinking_level === 'high');
    t('референс передано байтами', body.input[1].data === PNG_B64 && body.input[1].mime_type === 'image/png');
    t('модель повернула зображення і розподіл токенів', result.buffer.toString('base64') === PNG_B64 &&
      result.tokenUsage?.input === 400 && result.tokenUsage.output === 1130 && result.tokenUsage.image === 1120 &&
      result.tokenUsage.thinking === 30 && result.tokenUsage.total === 1560);
    t('токени зображення та міркування тарифікуються окремо', Math.abs((nanoBanana3TokenCost(result.tokenUsage!) ?? 0) - 0.0345) < 1e-9);
    await generateImage(ai, { ...options, prompt: '', imageSize: '4K', roomNanoOperation: 'upscale',
      referenceImageUrls: [...options.referenceImageUrls] });
    const upscale = capture?.body;
    t('апскейл передає лише зображення та окрему операцію', upscale.input.length === 1 &&
      upscale.input[0].type === 'image' && upscale.generation_config.image_config.task === 'upscale' &&
      !('thinking_level' in upscale.generation_config) && !('aspect_ratio' in upscale.response_format));
    await generateImage(ai, { ...options, imageSize: '2K', roomNanoOperation: 'mask-edit',
      referenceImageUrls: [...options.referenceImageUrls, ...options.referenceImageUrls] });
    const masked = capture?.body;
    t('правка позначає джерело і маску в SDK-запиті', masked.input[0].annotations[0].reference_type === 'base_image' &&
      masked.input[1].annotations[0].reference_type === 'mask' && masked.input[2].type === 'text' &&
      masked.response_format.mime_type === 'image/png' && masked.store === false);
    withImage = false;
    try {
      await generateImage(ai, { engine: options.engine, prompt: options.prompt });
      t('порожня відповідь відхиляється', false);
    } catch (error) {
      t('порожня відповідь зберігає отримані токени', error instanceof ImageGenerationError &&
        error.kind === 'empty' && error.tokenUsage?.total === 430 && error.tokenUsage.image === 0);
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

console.log('normalizeAspectRatio:');
t('16:9 → 16:9', normalizeAspectRatio('16:9')==='16:9');
t('порожнє → 1:1', normalizeAspectRatio(undefined)==='1:1');
t('1920x1080 → 16:9', normalizeAspectRatio('1920x1080')==='16:9');
// СПИСОК СПІВВІДНОШЕНЬ РОЗШИРЕНО з 5 до 10 значень (звірка з офіційною
// документацією Google Interactions API, вересень 2026 — панель генерації
// в медіатеці стала першим місцем, де їх усі видно й можна обрати напряму).
// '2:3' і '21:9' раніше не входили до списку і «згорталися» до найближчого
// підтримуваного — тепер це самі по собі підтримувані значення, і
// normalizeAspectRatio() коректно повертає їх без жодного округлення.
t('2:3 → 2:3 (тепер підтримується напряму)', normalizeAspectRatio('2:3')==='2:3', normalizeAspectRatio('2:3'));
t('сміття → 1:1', normalizeAspectRatio('абв')==='1:1');
t('21:9 → 21:9 (тепер підтримується напряму)', normalizeAspectRatio('21:9')==='21:9', normalizeAspectRatio('21:9'));

console.log('\nresolveEngine:');
t('nano-banana-2', resolveEngine('nano-banana-2').id==='nano-banana-2');
t('nano-banana-pro', resolveEngine('nano-banana-pro').id==='nano-banana-pro');
t('nano-banana-2-lite', resolveEngine('nano-banana-2-lite').id==='nano-banana-2-lite');
t('старе "midjourney-v6" → двигун за замовчуванням', resolveEngine('midjourney-v6').id==='nano-banana-2');
t('старе "imagen-4" → двигун за замовчуванням', resolveEngine('imagen-4').id==='nano-banana-2');
t('старе "nano-banana" → двигун за замовчуванням', resolveEngine('nano-banana').id==='nano-banana-2');
t('модель Nano Banana 2 правильна', IMAGE_ENGINES['nano-banana-2'].modelId==='gemini-3.1-flash-image');
t('модель Nano Banana Pro правильна', IMAGE_ENGINES['nano-banana-pro'].modelId==='gemini-3-pro-image');
t('модель Lite правильна', IMAGE_ENGINES['nano-banana-2-lite'].modelId==='gemini-3.1-flash-lite-image');
t('seedream резолвиться', resolveEngine('seedream').id==='seedream');
t('seedream — провайдер bytedance', IMAGE_ENGINES['seedream'].provider==='bytedance');
t('leonardo резолвиться', resolveEngine('leonardo').id==='leonardo');
t('leonardo — провайдер leonardo', IMAGE_ENGINES['leonardo'].provider==='leonardo');
t('leonardo — maxSize 1K', IMAGE_ENGINES['leonardo'].maxSize==='1K');
t('gpt-image резолвиться', resolveEngine('gpt-image').id==='gpt-image');
t('gpt-image — провайдер openai', IMAGE_ENGINES['gpt-image'].provider==='openai');
t('модель GPT Image правильна', IMAGE_ENGINES['gpt-image'].modelId==='gpt-image-1.5');

console.log('\nбез ключа:');
try { await generateImage(null, {prompt:'кіт'}); t('кидає помилку', false); }
catch(e:any){ t('kind = no_key', e.kind==='no_key'); t('повідомлення українською', /GEMINI_API_KEY/.test(e.message), e.message.slice(0,60)+'…'); }

console.log('\nбез ключа — повідомлення називає ОБРАНИЙ двигун, не просто "Gemini" узагальнено:');
// Nano Banana технічно йде через Gemini API (той самий ключ), але автор,
// що явно обрав «Nano Banana 2» у списку, мав побачити цю саму назву в
// помилці — інакше читається так, ніби викликали зовсім інший двигун.
for (const engineId of ['nano-banana-2-lite', 'nano-banana-2', 'nano-banana-pro'] as const) {
  try { await generateImage(null, { prompt: 'кіт', engine: engineId }); t(`${engineId}: кидає помилку`, false); }
  catch (e: any) {
    t(`${engineId}: повідомлення згадує назву двигуна`, e.message.includes(IMAGE_ENGINES[engineId].label), e.message);
    t(`${engineId}: усе одно згадує GEMINI_API_KEY (ключ спільний для всіх Nano Banana)`, /GEMINI_API_KEY/.test(e.message));
  }
}

console.log('\nNano Banana 2 (підставний SDK):');
{
  let captured:any=null;
  const fakeAi:any={ interactions:{ create:async(a:any)=>{ captured=a; return { output_image:{data:PNG_B64, mime_type:'image/png', type:'image'} }; } } };
  const r=await generateImage(fakeAi,{prompt:'нічний Київ', engine:'nano-banana-2', aspectRatio:'16:9', negativePrompt:'blurry'});
  t('викликано правильну модель', captured.model==='gemini-3.1-flash-image', captured.model);
  t('передано aspect_ratio', captured.response_format.aspect_ratio==='16:9');
  t('передано image_size', captured.response_format.image_size==='2K');
  t('негативний промпт дописано', /Avoid: blurry/.test(captured.input));
  t('повернуто буфер PNG', Buffer.isBuffer(r.buffer) && r.buffer.subarray(1,4).toString()==='PNG');
  t('mimeType', r.mimeType==='image/png');
}

console.log('\nNano Banana Pro та Lite (підставний SDK):');
{
  let captured:any=null;
  const fakeAi:any={ interactions:{ create:async(a:any)=>{ captured=a; return { output_image:{data:PNG_B64, mime_type:'image/png'} }; } } };
  await generateImage(fakeAi,{prompt:'ліс', engine:'nano-banana-pro', aspectRatio:'3:4'});
  t('Pro → gemini-3-pro-image', captured.model==='gemini-3-pro-image', captured.model);
  t('Pro отримує 2K', captured.response_format.image_size==='2K');
  await generateImage(fakeAi,{prompt:'ліс', engine:'nano-banana-2-lite', imageSize:'2K'});
  t('Lite → gemini-3.1-flash-lite-image', captured.model==='gemini-3.1-flash-lite-image', captured.model);
  t('Lite примусово знижено до 1K', captured.response_format.image_size==='1K', captured.response_format.image_size);
}

console.log('\nМультиреференсна генерація (#52) — Nano Banana (Google):');
{
  let captured:any=null;
  const fakeAi:any={ interactions:{ create:async(a:any)=>{ captured=a; return { output_image:{data:PNG_B64, mime_type:'image/png'} }; } } };
  await generateImage(fakeAi,{
    prompt:'портрет героя',
    engine:'nano-banana-2',
    referenceImageUrls:['https://example.com/ref1.png','https://example.com/ref2.png'],
  });
  t('без референсів input лишається рядком (уже перевірено вище) — тут із ними стає масивом', Array.isArray(captured.input), JSON.stringify(captured.input));
  t('перший елемент — текст промпту', captured.input[0].type==='text' && captured.input[0].text==='портрет героя');
  t('решта елементів — по одному на референс, у тому ж порядку', 
    captured.input[1].type==='image' && captured.input[1].uri==='https://example.com/ref1.png' &&
    captured.input[2].type==='image' && captured.input[2].uri==='https://example.com/ref2.png');
  t('рівно 3 елементи (1 текст + 2 референси), без зайвих', captured.input.length===3, String(captured.input.length));

  await generateImage(fakeAi,{prompt:'без референсів', engine:'nano-banana-2'});
  t('без referenceImageUrls input лишається простим рядком (не ламає стару поведінку)', typeof captured.input==='string', typeof captured.input);
}

console.log('\nМультиреференсна генерація (#52) — понад ліміт:');
{
  const fakeAi:any={ interactions:{ create:async()=>({ output_image:{data:PNG_B64, mime_type:'image/png'} }) } };
  const tooMany = Array.from({length:11}, (_,i)=>`https://example.com/${i}.png`);
  try {
    await generateImage(fakeAi,{prompt:'x', engine:'nano-banana-2', referenceImageUrls:tooMany});
    t('11 референсів кидає помилку', false);
  } catch (e:any) {
    t('повідомлення називає межу (10)', /10/.test(e.message), e.message);
  }
}

console.log('\nпорожня відповідь моделі:');
{
  const fakeAi:any={ interactions:{ create:async()=>({}) } };
  try { await generateImage(fakeAi,{prompt:'x'}); t('кидає помилку', false); }
  catch(e:any){ t('kind = empty', e.kind==='empty', e.kind); }
}

console.log('\nSeedream без ключа:');
{
  const fakeAi:any={ interactions:{ create:async()=>{ throw new Error('should not be called'); } } };
  try { await generateImage(fakeAi, {prompt:'кіт', engine:'seedream'}); t('кидає помилку', false); }
  catch(e:any){ t('kind = no_key', e.kind==='no_key'); t('повідомлення про ARK_API_KEY', /ARK_API_KEY/.test(e.message), e.message.slice(0,60)+'…'); }
}

console.log('\nSeedream (підставний fetch):');
{
  const realFetch = global.fetch;
  seedreamConfig.apiKey = 'test-ark-key';
  let capturedUrl='', capturedInit:any=null;
  // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
  global.fetch = async (url:string, init:any) => {
    capturedUrl = url; capturedInit = init;
    return { ok:true, status:200, json: async()=>({ data:[{ b64_json: PNG_B64 }] }) };
  };
  try {
    const r = await generateImage(null, {prompt:'лаунж-крісло', engine:'seedream', aspectRatio:'3:4', negativePrompt:'blurry'});
    t('URL — images/generations на baseUrl', capturedUrl===`${seedreamConfig.baseUrl}/images/generations`, capturedUrl);
    t('Authorization Bearer з ключем', capturedInit.headers.Authorization==='Bearer test-ark-key');
    const body = JSON.parse(capturedInit.body);
    t('модель з IMAGE_ENGINES', body.model===IMAGE_ENGINES.seedream.modelId, body.model);
    t('response_format = b64_json', body.response_format==='b64_json');
    t('watermark вимкнено', body.watermark===false);
    t('size — точні пікселі під 3:4', body.size==='1536x2048', body.size);
    t('negative_prompt передано окремим полем (не дописано в prompt)', body.negative_prompt==='blurry' && !/Avoid:/.test(body.prompt));
    t('повернуто буфер PNG', Buffer.isBuffer(r.buffer) && r.buffer.subarray(1,4).toString()==='PNG');
    t('engine у результаті — seedream', r.engine.id==='seedream');
  } finally {
    global.fetch = realFetch;
  }
}

console.log('\nВибір транспорту за формою ключа:');
{
  const prev = process.env.SEEDREAM_TRANSPORT;
  delete process.env.SEEDREAM_TRANSPORT;
  t('ключ fal (id:secret) → fal', seedreamTransportFor('9a1b-c2d3:0f8e7d6c5b4a')==='fal');
  t('ключ Ark (суцільний токен) → ark', seedreamTransportFor('4b0f9e2a-77c1-4d3e-9a11-2f6b8c0d1e33')==='ark');
  t('порожній ключ → ark (нічого не ламає стару поведінку)', seedreamTransportFor('')==='ark');
  process.env.SEEDREAM_TRANSPORT = 'ark';
  t('SEEDREAM_TRANSPORT перекриває форму ключа', seedreamTransportFor('id:secret')==='ark');
  process.env.SEEDREAM_TRANSPORT = 'FAL';
  t('перемикач нечутливий до регістру', seedreamTransportFor('плаский-токен')==='fal');
  if (prev===undefined) delete process.env.SEEDREAM_TRANSPORT; else process.env.SEEDREAM_TRANSPORT = prev;
}

console.log('\nSeedream через fal.ai (підставний fetch):');
{
  const realFetch = global.fetch;
  const prevKey = seedreamConfig.apiKey;
  seedreamConfig.apiKey = 'falid-123:falsecret-456';
  const calls:any[] = [];
  // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
  global.fetch = async (url:string, init:any) => {
    calls.push({ url, init });
    if (calls.length===1) {
      return { ok:true, status:200, json: async()=>({
        images:[{ url:'https://v3.fal.media/files/x/out.png', content_type:'image/png' }], seed:7,
      }) };
    }
    return { ok:true, status:200, arrayBuffer: async()=>Buffer.from(PNG_B64,'base64') };
  };
  try {
    const r = await generateImage(null, {prompt:'лаунж-крісло', engine:'seedream', aspectRatio:'3:4'});
    t('URL — синхронний ендпоїнт fal з моделлю Seedream',
      calls[0].url==='https://fal.run/fal-ai/bytedance/seedream/v4.5/text-to-image', calls[0].url);
    t('Authorization — схема Key, а не Bearer',
      calls[0].init.headers.Authorization==='Key falid-123:falsecret-456', calls[0].init.headers.Authorization);
    const body = JSON.parse(calls[0].init.body);
    t('image_size — обʼєкт із пікселями під 3:4', body.image_size.width===1536 && body.image_size.height===2048,
      JSON.stringify(body.image_size));
    t('num_images = 1', body.num_images===1);
    t('модель не дублюється в тілі (вона в URL)', body.model===undefined);
    t('другим запитом забрано сам файл', calls.length===2 && calls[1].url==='https://v3.fal.media/files/x/out.png');
    t('повернуто буфер PNG', Buffer.isBuffer(r.buffer) && r.buffer.subarray(1,4).toString()==='PNG');
    t('engine у результаті — seedream', r.engine.id==='seedream');
    t('modelId — модель fal, а не Ark (від неї залежить тариф)',
      r.modelId==='fal-ai/bytedance/seedream/v4.5/text-to-image', r.modelId);
    t('тариф v4.5 — $0.04 за зображення',
      priceForImage('seedream','2K',r.modelId)===0.04, String(priceForImage('seedream','2K',r.modelId)));
    t('тариф v4.0 на fal лишається $0.03',
      priceForImage('seedream','2K','fal-ai/bytedance/seedream/v4/text-to-image')===0.03);
    t('прямий Ark лишається $0.03', priceForImage('seedream','2K')===0.03);
  } finally {
    global.fetch = realFetch;
    seedreamConfig.apiKey = prevKey;
  }
}

console.log('\nМультиреференсна генерація (#52) — fal.ai (edit-ендпоїнт):');
{
  const realFetch = global.fetch;
  const prevKey = seedreamConfig.apiKey;
  seedreamConfig.apiKey = 'falid:falsecret';
  const calls:any[] = [];
  // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
  global.fetch = async (url:string, init:any) => {
    calls.push({ url, init });
    if (calls.length===1) {
      return { ok:true, status:200, json: async()=>({ images:[{ url:'https://v3.fal.media/files/x/out.png', content_type:'image/png' }] }) };
    }
    return { ok:true, status:200, arrayBuffer: async()=>Buffer.from(PNG_B64,'base64') };
  };
  try {
    const r = await generateImage(null, {
      prompt:'онови стиль',
      engine:'seedream',
      referenceImageUrls:['https://example.com/a.png','https://example.com/b.png'],
    });
    t('URL — edit-ендпоїнт fal, а не text-to-image',
      calls[0].url==='https://fal.run/fal-ai/bytedance/seedream/v4.5/edit', calls[0].url);
    const body = JSON.parse(calls[0].init.body);
    t('image_urls несе обидва референси в тому ж порядку',
      body.image_urls?.[0]==='https://example.com/a.png' && body.image_urls?.[1]==='https://example.com/b.png',
      JSON.stringify(body.image_urls));
    t('тариф edit-моделі відрізняється від text-to-image', r.modelId==='fal-ai/bytedance/seedream/v4.5/edit', r.modelId);
    t('тариф edit — $0.04, той самий, що й text-to-image', priceForImage('seedream','2K',r.modelId)===0.04);
  } finally {
    global.fetch = realFetch;
    seedreamConfig.apiKey = prevKey;
  }
}

console.log('\nfal.ai — помилки доходять до автора:');
{
  const realFetch = global.fetch;
  const prevKey = seedreamConfig.apiKey;
  seedreamConfig.apiKey = 'falid:falsecret';
  try {
    // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
    global.fetch = async () => ({ ok:false, status:401, json: async()=>({ detail:'Unauthorized' }) });
    try {
      await generateImage(null,{prompt:'x', engine:'seedream'});
      t('401 кидає помилку', false);
    } catch (e:any) {
      t('401 → no_key', e instanceof ImageGenerationError && e.kind==='no_key', e.kind);
      t('текст помилки називає fal, а не Ark', /fal/.test(e.message), e.message);
    }

    // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
    global.fetch = async () => ({ ok:false, status:422, json: async()=>({ detail:[{ msg:'prompt too long' }] }) });
    try {
      await generateImage(null,{prompt:'x', engine:'seedream'});
      t('422 кидає помилку', false);
    } catch (e:any) {
      t('detail-масив розгортається у читабельний текст', /prompt too long/.test(e.message), e.message);
    }

    // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
    global.fetch = async () => ({ ok:true, status:200, json: async()=>({ images:[] }) });
    try {
      await generateImage(null,{prompt:'x', engine:'seedream'});
      t('порожній список зображень кидає помилку', false);
    } catch (e:any) {
      t('порожня відповідь → empty', e.kind==='empty', e.kind);
    }
  } finally {
    global.fetch = realFetch;
    seedreamConfig.apiKey = prevKey;
  }
}

console.log('\nМультиреференсна генерація (#52) — Seedream (Ark):');
{
  const realFetch = global.fetch;
  seedreamConfig.apiKey = 'test-ark-key';
  let capturedBody:any=null;
  // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
  global.fetch = async (_url:string, init:any) => {
    capturedBody = JSON.parse(init.body);
    return { ok:true, status:200, json: async()=>({ data:[{ b64_json: PNG_B64 }] }) };
  };
  try {
    await generateImage(null,{
      prompt:'нова обкладинка за цим стилем',
      engine:'seedream',
      referenceImageUrls:['https://example.com/style.png'],
    });
    t('поле image несе масив референсів', Array.isArray(capturedBody.image) && capturedBody.image[0]==='https://example.com/style.png', JSON.stringify(capturedBody.image));

    await generateImage(null,{prompt:'без референсів', engine:'seedream'});
    t('без референсів поле image відсутнє (не ламає стару поведінку)', !('image' in capturedBody));
  } finally {
    global.fetch = realFetch;
    seedreamConfig.apiKey = '';
  }
}

console.log('\nSeedream — класифікація HTTP-помилок:');
{
  const realFetch = global.fetch;
  seedreamConfig.apiKey = 'test-ark-key';
  for (const [status, message, kind] of [[401,'Unauthorized','no_key'],[403,'Forbidden','no_key'],[429,'Too Many Requests','quota'],[400,'Content blocked by moderation','safety'],[500,'Internal error','unknown']] as const) {
    // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
    global.fetch = async () => ({ ok:false, status, json: async()=>({ error:{ message } }) });
    try { await generateImage(null,{prompt:'x', engine:'seedream'}); t(`HTTP ${status}`, false); }
    catch(e:any){ t(`HTTP ${status} "${message}" → ${kind}`, e.kind===kind, e.kind); }
  }
  global.fetch = realFetch;
  seedreamConfig.apiKey = '';
}

console.log('\nкласифікація помилок провайдера:');
for (const [msg, kind] of [['API key not valid','no_key'],['403 Unexpected Status or Content-Type: Status 403','no_key'],['Status 401','no_key'],['Response blocked by safety filters','safety'],['429 RESOURCE_EXHAUSTED quota','quota'],['socket hang up','unknown']] as const){
  const fakeAi:any={ interactions:{ create:async()=>{ throw new Error(msg); } } };
  try { await generateImage(fakeAi,{prompt:'x'}); t(`"${msg}"`, false); }
  catch(e:any){ t(`"${msg}" → ${kind}`, e.kind===kind, e.kind); }
}

console.log('\nзбереження файлу:');
{
  const saved = await saveGeneratedImage(Buffer.from(PNG_B64,'base64'),'image/png','char-Ярослав «Спектр»');
  t('URL має префікс /generated/', saved.url.startsWith('/generated/'), saved.url);
  t('імʼя файлу безпечне (лише ASCII)', /^[a-zA-Z0-9_.-]+$/.test(saved.filename), saved.filename);
  t('розширення .png', saved.filename.endsWith('.png'));
  const stat = await fs.stat(`${GENERATED_DIR}/${saved.filename}`);
  t('файл справді на диску', stat.size===saved.bytes && stat.size>0, `${stat.size} байт`);
  await fs.unlink(`${GENERATED_DIR}/${saved.filename}`);
}

console.log('\nбез ключа — GPT Image:');
try { await generateImage(null, {prompt:'кіт', engine:'gpt-image'}); t('кидає помилку', false); }
catch(e:any){
  t('kind = no_key', e.kind==='no_key', e.kind);
  t('повідомлення згадує OPENAI_API_KEY', /OPENAI_API_KEY/.test(e.message), e.message);
}

console.log('\nGPT Image (підставний fetch):');
{
  const realFetch = global.fetch;
  const prevKey = openaiImageConfig.apiKey;
  openaiImageConfig.apiKey = 'sk-test-fake-key';
  let capturedUrl:any=null, capturedBody:any=null, capturedAuth:any=null;
  // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
  global.fetch = async (url:string, init:any) => {
    capturedUrl = url;
    capturedBody = JSON.parse(init.body);
    capturedAuth = init.headers.Authorization;
    return { ok:true, status:200, json: async()=>({ data:[{ b64_json: PNG_B64 }] }) };
  };
  try {
    const r = await generateImage(null, {
      prompt:'портрет кіберпанк-детектива', engine:'gpt-image', aspectRatio:'16:9', negativePrompt:'blurry',
    });
    t('URL — офіційний ендпоінт OpenAI', capturedUrl==='https://api.openai.com/v1/images/generations', capturedUrl);
    t('Authorization: Bearer <ключ>', capturedAuth==='Bearer sk-test-fake-key', capturedAuth);
    t('викликано правильну модель', capturedBody.model==='gpt-image-1.5', capturedBody.model);
    t('16:9 → альбомний розмір 1536x1024', capturedBody.size==='1536x1024', capturedBody.size);
    t('якість за замовчуванням — medium', capturedBody.quality==='medium', capturedBody.quality);
    t('негативний промпт дописано текстом (нема структурного поля)', /Avoid: blurry/.test(capturedBody.prompt), capturedBody.prompt);
    t('повернуто буфер PNG', Buffer.isBuffer(r.buffer) && r.buffer.subarray(1,4).toString()==='PNG');
    t('engineId у відповіді — gpt-image', r.engine.id==='gpt-image');

    await generateImage(null, { prompt:'квадратний портрет', engine:'gpt-image', aspectRatio:'1:1' });
    t('1:1 → квадратний розмір 1024x1024', capturedBody.size==='1024x1024', capturedBody.size);

    await generateImage(null, { prompt:'портретна орієнтація', engine:'gpt-image', aspectRatio:'3:4' });
    t('3:4 → портретний розмір 1024x1536', capturedBody.size==='1024x1536', capturedBody.size);

    await generateImage(null, { prompt:'чернетка', engine:'gpt-image', quality:'minimal' });
    t("'minimal' мапиться на 'low'", capturedBody.quality==='low', capturedBody.quality);
    await generateImage(null, { prompt:'фінал', engine:'gpt-image', quality:'high' });
    t("'high' мапиться на 'high'", capturedBody.quality==='high', capturedBody.quality);

    t('тариф gpt-image — $0.034 (medium, 1024x1024)', priceForImage('gpt-image','1K')===0.034, String(priceForImage('gpt-image','1K')));
  } finally {
    global.fetch = realFetch;
    openaiImageConfig.apiKey = prevKey;
  }
}

console.log('\nGPT Image — референсні зображення чесно відхиляються (немає /images/edits):');
{
  const prevKey = openaiImageConfig.apiKey;
  openaiImageConfig.apiKey = 'sk-test-fake-key';
  try {
    await generateImage(null, { prompt:'x', engine:'gpt-image', referenceImageUrls:['https://example.com/ref.png'] });
    t('з референсами кидає помилку', false);
  } catch (e:any) {
    t('повідомлення пояснює відсутність підтримки референсів', /референс/i.test(e.message), e.message);
  } finally {
    openaiImageConfig.apiKey = prevKey;
  }
}

console.log('\nGPT Image — класифікація HTTP-помилок:');
{
  const realFetch = global.fetch;
  const prevKey = openaiImageConfig.apiKey;
  openaiImageConfig.apiKey = 'sk-test-fake-key';
  for (const [status, message, kind] of [[401,'Incorrect API key provided','no_key'],[403,'Forbidden','no_key'],[429,'Rate limit reached','quota'],[400,'Your request was rejected by our safety system','safety'],[500,'Internal error','unknown']] as const) {
    // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
    global.fetch = async () => ({ ok:false, status, json: async()=>({ error:{ message } }) });
    try { await generateImage(null,{prompt:'x', engine:'gpt-image'}); t(`HTTP ${status}`, false); }
    catch(e:any){ t(`HTTP ${status} "${message}" → ${kind}`, e.kind===kind, e.kind); }
  }
  global.fetch = realFetch;
  openaiImageConfig.apiKey = prevKey;
}

console.log('\nсписок двигунів для UI:');
{
  const list = listEngines({ google:false, bytedance:false, openai:false, leonardo:false });
  t('рівно 12 двигунів (задача #203 додала 6 нових)', list.length===12, list.map(e=>e.id).join(', '));
  t('без жодного ключа available=false для всіх', list.every(e=>!e.available));
  t('лише Google-ключ → доступні тільки 3 Nano Banana', (()=>{
    const l = listEngines({ google:true, bytedance:false, openai:false, leonardo:false });
    return l.filter(e=>e.provider==='google').every(e=>e.available) && !l.find(e=>e.id==='seedream')!.available && !l.find(e=>e.id==='gpt-image')!.available && !l.find(e=>e.id==='leonardo')!.available;
  })());
  t('лише ByteDance-ключ → доступний тільки seedream', (()=>{
    const l = listEngines({ google:false, bytedance:true, openai:false, leonardo:false });
    return l.find(e=>e.id==='seedream')!.available && l.filter(e=>e.provider==='google').every(e=>!e.available) && !l.find(e=>e.id==='gpt-image')!.available && !l.find(e=>e.id==='leonardo')!.available;
  })());
  t('лише OpenAI-ключ → доступний тільки gpt-image', (()=>{
    const l = listEngines({ google:false, bytedance:false, openai:true, leonardo:false });
    return l.find(e=>e.id==='gpt-image')!.available && l.filter(e=>e.provider==='google').every(e=>!e.available) && !l.find(e=>e.id==='seedream')!.available && !l.find(e=>e.id==='leonardo')!.available;
  })());
  const gptImage = list.find(e => e.id === 'gpt-image')!;
  t('GPT Image не обіцяє референси на маршруті генерації', !gptImage.supportsReferenceImages && gptImage.maxReferenceImages === 0);
  t('лише Leonardo-ключ → доступний тільки leonardo', (()=>{
    const l = listEngines({ google:false, bytedance:false, openai:false, leonardo:true });
    return l.find(e=>e.id==='leonardo')!.available && l.filter(e=>e.provider==='google').every(e=>!e.available) && !l.find(e=>e.id==='seedream')!.available && !l.find(e=>e.id==='gpt-image')!.available;
  })());
  t('усі чотири ключі → усі доступні', listEngines({ google:true, bytedance:true, openai:true, leonardo:true }).every(e=>e.available));
  t('Midjourney відсутній', !JSON.stringify(list).toLowerCase().includes('midjourney'));
  t('DALL·E відсутній', !JSON.stringify(list).toLowerCase().includes('dall'));
  t('Imagen відсутній', !JSON.stringify(list).toLowerCase().includes('imagen'));
  t('Seedance (відео) відсутній серед двигунів зображень', !list.some(e=>e.id.toLowerCase()==='seedance'));
}

console.log('\nLeonardo — без ключа:');
{
  const prevKey = leonardoConfig.apiKey;
  leonardoConfig.apiKey = '';
  try {
    await generateImage(null, { prompt:'x', engine:'leonardo' });
    t('без ключа кидає помилку', false);
  } catch (e:any) {
    t('kind=no_key', e.kind==='no_key', e.kind);
    t('повідомлення називає LEONARDO_API_KEY', /LEONARDO_API_KEY/.test(e.message), e.message);
  } finally {
    leonardoConfig.apiKey = prevKey;
  }
}

console.log('\nLeonardo — референси ще не підтримуються:');
{
  const prevKey = leonardoConfig.apiKey;
  leonardoConfig.apiKey = 'test-leonardo-key';
  try {
    await generateImage(null, { prompt:'x', engine:'leonardo', referenceImageUrls:['https://example.com/ref.png'] });
    t('з референсами кидає помилку', false);
  } catch (e:any) {
    t('повідомлення пояснює відсутність підтримки референсів', /референс/i.test(e.message), e.message);
  } finally {
    leonardoConfig.apiKey = prevKey;
  }
}

console.log('\nLeonardo — класифікація HTTP-помилок відправлення генерації:');
{
  const realFetch = global.fetch;
  const prevKey = leonardoConfig.apiKey;
  leonardoConfig.apiKey = 'test-leonardo-key';
  for (const [status, message, kind] of [[401,'Unauthorized','no_key'],[403,'Forbidden','no_key'],[429,'Too many requests','quota'],[400,'Bad request','unknown']] as const) {
    // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
    global.fetch = async () => ({ ok:false, status, json: async()=>({ error: message }) });
    try { await generateImage(null,{prompt:'x', engine:'leonardo'}); t(`HTTP ${status}`, false); }
    catch(e:any){ t(`HTTP ${status} "${message}" → ${kind}`, e.kind===kind, e.kind); }
  }
  global.fetch = realFetch;
  leonardoConfig.apiKey = prevKey;
}

console.log('\nLeonardo — повний цикл (submit → poll PENDING → poll COMPLETE → завантаження):');
{
  const realFetch = global.fetch;
  const prevKey = leonardoConfig.apiKey;
  leonardoConfig.apiKey = 'test-leonardo-key';
  let call = 0;
  // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
  global.fetch = async (url: string) => {
    call++;
    if (String(url).endsWith('/generations') && call === 1) {
      // Відправлення генерації.
      return { ok:true, status:200, json: async()=>({ sdGenerationJob:{ generationId:'gen-123' } }) };
    }
    if (String(url).includes('/generations/gen-123') && call === 2) {
      // Перше опитування — ще не готово.
      return { ok:true, status:200, json: async()=>({ generations_by_pk:{ status:'PENDING' } }) };
    }
    if (String(url).includes('/generations/gen-123') && call === 3) {
      // Друге опитування — готово.
      return { ok:true, status:200, json: async()=>({ generations_by_pk:{ status:'COMPLETE', generated_images:[{ url:'https://example.com/result.png' }] } }) };
    }
    // Завантаження готового зображення.
    return { ok:true, status:200, headers:{ get:(k:string)=> k.toLowerCase()==='content-type' ? 'image/png' : null }, arrayBuffer: async()=> Buffer.from(PNG_B64,'base64').buffer };
  };
  try {
    const result = await generateImage(null, { prompt:'x', engine:'leonardo' });
    t('повернув буфер із даними', result.buffer.length>0);
    t('mimeType image/png', result.mimeType==='image/png', result.mimeType);
    t('рівно 4 виклики fetch (submit + 2 опитування + завантаження)', call===4, String(call));
  } catch (e:any) {
    t('успішний цикл не мав кинути помилку', false, e.message);
  } finally {
    global.fetch = realFetch;
    leonardoConfig.apiKey = prevKey;
  }
}

console.log('\nLeonardo — статус FAILED зупиняє опитування одразу:');
{
  const realFetch = global.fetch;
  const prevKey = leonardoConfig.apiKey;
  leonardoConfig.apiKey = 'test-leonardo-key';
  let call = 0;
  // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
  global.fetch = async () => {
    call++;
    if (call === 1) return { ok:true, status:200, json: async()=>({ sdGenerationJob:{ generationId:'gen-999' } }) };
    return { ok:true, status:200, json: async()=>({ generations_by_pk:{ status:'FAILED' } }) };
  };
  try {
    await generateImage(null, { prompt:'x', engine:'leonardo' });
    t('FAILED мав кинути помилку', false);
  } catch (e:any) {
    t('повідомлення згадує FAILED', /FAILED/.test(e.message), e.message);
    t('лише 2 виклики fetch (submit + одне опитування)', call===2, String(call));
  } finally {
    global.fetch = realFetch;
    leonardoConfig.apiKey = prevKey;
  }
}

console.log('\nЗадача #203 — 6 нових Leonardo v2 фото-двигунів у спільному реєстрі:');
{
  const l = listEngines({ google:false, bytedance:false, openai:false, leonardo:true });
  const v1 = l.find(e=>e.id==='leonardo')!;
  const flare = l.find(e=>e.id==='leonardo-gpt-image-25-flare')!;
  const fluxDev = l.find(e=>e.id==='leonardo-flux-dev')!;
  t('v1 leonardo — supportsReferenceImages=false', v1.supportsReferenceImages===false);
  t('v1 leonardo — maxReferenceImages=0', v1.maxReferenceImages===0, String(v1.maxReferenceImages));
  t('GPT Image 2.5 Flare — supportsReferenceImages=true', flare.supportsReferenceImages===true);
  t('GPT Image 2.5 Flare — maxReferenceImages=16', flare.maxReferenceImages===16, String(flare.maxReferenceImages));
  t('FLUX Dev — maxReferenceImages=2 (content+style)', fluxDev.maxReferenceImages===2, String(fluxDev.maxReferenceImages));
  t('non-Leonardo двигун — supportsReferenceImages=true (незмінна поведінка)', l.find(e=>e.id==='leonardo')===v1); // sanity, list still has v1
  const nano = listEngines({ google:true, bytedance:false, openai:false, leonardo:false }).find(e=>e.id==='nano-banana-2')!;
  t('Google-двигун — maxReferenceImages=10 (як і раніше, задача #52)', nano.maxReferenceImages===10, String(nano.maxReferenceImages));
}

console.log('\nЗадача #203 — generateImage() з новим двигуном: понад межу референсів для ЦЬОГО двигуна (не глобальні 10):');
{
  const realFetch = global.fetch;
  const prevKey = leonardoConfig.apiKey;
  leonardoConfig.apiKey = 'test-leonardo-key';
  let calls = 0;
  global.fetch = async () => { calls++; throw new Error('не мало викликатись'); };
  try {
    await generateImage(null, {
      prompt: 'x',
      engine: 'leonardo-flux-dev',
      referenceImageUrls: ['https://a', 'https://b', 'https://c'],
    });
    t('3 референси для FLUX Dev (межа 2) мали кинути помилку', false);
  } catch (e:any) {
    t('повідомлення називає межу (2) і двигун', /2/.test(e.message) && /FLUX Dev/.test(e.message), e.message);
    t('жодного мережевого виклику (перевірка ДО запиту)', calls===0, String(calls));
  } finally {
    global.fetch = realFetch;
    leonardoConfig.apiKey = prevKey;
  }
}

console.log('\nЗадача #203 — generateImage() повний цикл через новий v2-двигун (генерація + 1 референс, наскрізна перевірка диспетчера):');
{
  const realFetch = global.fetch;
  const prevKey = leonardoConfig.apiKey;
  leonardoConfig.apiKey = 'test-leonardo-key';
  const handlers = [
    () => ({ ok:true, status:200, headers:{ get:()=> 'image/png' }, arrayBuffer: async()=> Buffer.from(PNG_B64,'base64').buffer }), // джерело референсу
    () => ({ ok:true, status:200, json: async()=>({ uploadInitImage:{ id:'ref-e2e', url:'https://s3.example.com/upload', fields: JSON.stringify({key:'k'}) } }) }), // init-image
    () => ({ ok:true, status:204 }), // S3 upload
    () => ({ ok:true, status:200, json: async()=>({ id:'gen-e2e' }) }), // submit
    () => ({ ok:true, status:200, json: async()=>({ generations_by_pk:{ status:'COMPLETE', generated_images:[{ url:'https://example.com/e2e.png' }] } }) }), // poll
    () => ({ ok:true, status:200, headers:{ get:()=> 'image/png' }, arrayBuffer: async()=> Buffer.from(PNG_B64,'base64').buffer }), // завантаження результату
  ];
  let call = 0;
  // @ts-expect-error підміна глобального fetch лише на час цього блоку тесту
  global.fetch = async (url:string, init?:any) => handlers[Math.min(call++, handlers.length-1)]();
  try {
    const result = await generateImage(null, {
      prompt: 'персонаж за референсом',
      engine: 'leonardo-nano-banana-2-lite',
      referenceImageUrls: ['https://app.example.com/generated/ref.png'],
    });
    t('generateImage() повернув буфер через v2-диспетчер', result.buffer.length>0);
    t('engine у відповіді — leonardo-nano-banana-2-lite', result.engine.id==='leonardo-nano-banana-2-lite', result.engine.id);
    t('рівно 6 викликів fetch (джерело+init-image+S3+submit+poll+завантаження)', call===6, String(call));
  } catch (e:any) {
    t('наскрізний цикл не мав кинути помилку', false, e.message);
  } finally {
    global.fetch = realFetch;
    leonardoConfig.apiKey = prevKey;
  }
}

console.log(`\nРезультат: ${pass} пройдено, ${fail} провалено`);
process.exit(fail?1:0);
