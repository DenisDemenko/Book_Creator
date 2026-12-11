import { createRequire } from 'node:module';
import { validateRoomNanoReferences, preserveUnmaskedPixels } from '../server/roomNanoImageEdit.ts';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {createHash,timingSafeEqual,randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {resolve,basename} from 'node:path';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';
const { PNG } = createRequire(import.meta.url)('pngjs');
const loadBridgeModule=name=>readFileSync(new URL('../server/'+name+'.ts',import.meta.url),'utf8').replace(/^import[\s\S]*?;\n/gm,'').replace(/export /g,'');
const source=['roomPlanRecognition', 'roomGeminiImageAccess', 'constructorImageEngines', 'roomStudioBridge'].map(loadBridgeModule).join('\n');
class ImageGenerationError extends Error {
  constructor(kind, message) { super(message); this.kind = kind; }
}
function fixture({plan='pro',status='active',end='2099-01-01',available=true,disabled=false,role='writer',getGeminiClients,onVision}={}){
 const db=new DatabaseSync(':memory:');let handler,calls=0,visionCalls=0,price=.01,failure,missingMedia=false;
 const imageClients = [];
 const imageOptions = [];
 const engines=Object.fromEntries(['nano-banana-2','nano-banana-pro','nano-banana-2-lite','nano-banana-3','gpt-image','reference-free'].map(id=>[id,{id,label:id,modelId:'test-model',maxSize:id==='gpt-image'?'1K':id==='nano-banana-3'?'8K':'4K'}]));
 if (getGeminiClients) {
  for (const engine of Object.values(engines)) {
   if (engine.id.startsWith('nano-banana')) Object.assign(engine, {provider:'google', modelId:'gemini-'+engine.id});
  }
  engines.leonardo = {id:'leonardo', label:'Leonardo', provider:'leonardo', modelId:'leonardo-model', maxSize:'2K'};
 }
 const openAiEdits = [];
 const context={Buffer,Date,console,Number,ImageGenerationError,NANO_BANANA_3_MODEL: 'gemini-nano-banana-3', NANO_BANANA_3_ENGINE: 'nano-banana-3',platformKeyFor:async()=> 'fixture-provider-key',
  validateRoomNanoReferences, preserveUnmaskedPixels,
  nanoBanana3TokenCost: ({input, output, image, thinking}) => (input * 1.5 + (output - image + thinking) * 7.5 + image * 30) / 1_000_000,
  TableImageError: class extends Error {},
  seedreamConfig: {}, leonardoConfig: {}, normalizeAspectRatio: value => value,
  seedreamTransportFor: () => 'ark',
  resolveImageSize: (engine, size) => engine.maxSize === '1K' || size === '1K' ? '1K'
    : size === '8K' && engine.maxSize === '8K' ? '8K' : size === '4K' ? '4K' : '2K',
  creditsForConstructorMarkup: usd => Math.ceil(usd * 1300),
  hasPaidConstructorPlan: async () => plan !== 'free' && status === 'active' && Date.parse(end) > Date.now(),
  editOpenAiImage: async (options) => { openAiEdits.push(options); return 'iVBORw0KGgo='; },
  generateRawImage: async (key, options) => { imageClients.push(key ?? undefined); imageOptions.push(options); if (failure) throw failure; },
 ChatProviderError: class extends Error {},generateText:async options=>{
  visionCalls++;assert.equal(options.engine,'gpt');assert.equal(options.images[0].mimeType,'image/jpeg');assert.equal(options.req.principal.id,'studio-owner');assert.equal(options.json,true);
  onVision?.(options);
  return {text:JSON.stringify({outline:[[100,100],[900,100],[900,900],[100,900]],partitions:[],openings:[]})};
 },createHash,timingSafeEqual,resolve,basename,GENERATED_DIR:'/unused',IMAGE_ENGINES:engines,listEngines:()=>Object.values(engines).map(e=>({...e,available:true, supportsReferenceImages:!['gpt-image','reference-free'].includes(e.id),maxReferenceImages:['gpt-image','reference-free'].includes(e.id)?0:10})),readFile:async()=>{throw Error('Must use media library');},readBridgeSettings:async()=>({key:'fixture-key'}),findUserByFirebaseUid:async uid=>uid==='fixture-uid'?{id:'studio-owner',email:'owner@fixture.invalid',role,disabled}:null,resolveSubscription:async()=>({plan,status,currentPeriodEnd:end}),getDb:()=>db,isAvailable:()=>available,creditsEnabled:()=>true,syncCredits:async()=>({available:200}),imagePriceFor:(id,size)=>({key:id+'@'+size,costUsd:price}),creditsForCostUsd:usd=>Math.ceil(usd*1000),generateImage:async p=>{calls++;assert.equal(p.req.principal.id,'studio-owner');assert.ok(p.referenceImageUrls.length >= 1);await p.constructorRender.generate();return {url:'/api/media/generated-asset',engineId:p.engine,modelId:'test-model'};},assetIdFromUrl:url=>url.split('/').pop(),readAsset:async()=>missingMedia?null:({record:{ownerId:'studio-owner'},bytes:Buffer.from([137,80,78,71])})};
 vm.createContext(context);
 const { registerRoomStudioBridge, createRoomGeminiImageAccess } = vm.runInContext(
  stripTypeScriptTypes(source,{mode:'transform'})+'\n({registerRoomStudioBridge, createRoomGeminiImageAccess})',context,
 );
 context.roomGeminiImageAccess = createRoomGeminiImageAccess(getGeminiClients ?? (async () => []));
 registerRoomStudioBridge({post:(_path,fn)=>{handler=fn;}});
 const request=async(action,body={},key='fixture-key')=>{let code=200,data;const res={status:v=>{code=v;return res;},json:v=>{data=v;return res;}};await handler({get:()=>key,params:{action},body:{firebaseUid:'fixture-uid',...body}},res);return {code,data};};
 return {db,request,imageClients,imageOptions,openAiEdits,calls:()=>calls,visionCalls:()=>visionCalls,setPrice:v=>{price=v;},setFail:(error=Error('provider uncertain'))=>{failure=error;},setMissingMedia:v=>{missingMedia=v;}};
}
test('bridge rejects untrusted requests, unknown and disabled accounts',async()=>{const f=fixture();assert.equal((await f.request('access',{},'wrong')).code,403);assert.equal((await f.request('access',{firebaseUid:'other'})).code,403);assert.equal(f.calls(),0);f.db.close();const d=fixture({disabled:true});assert.equal((await d.request('quote')).code,403);d.db.close();});
for(const state of [{plan:'pro',end:'2000-01-01'},{plan:'ultra',status:'canceled'},{plan:'free'}])test('constructor entitlement refuses inactive subscription '+JSON.stringify(state),async()=>{const f=fixture(state);assert.equal((await f.request('access')).data.active,false);f.db.close();});
test('active Pro and Ultra use existing subscription and quotes do not call a paid provider',async()=>{for(const plan of ['pro','ultra']){const f=fixture({plan});assert.equal((await f.request('access')).data.active,true);const quote=await f.request('quote');assert.equal(quote.code,200);assert.equal(quote.data.engines[0].qualifiedStrict,false);assert.equal(quote.data.engines[0].credits,10);assert.equal(f.calls(),0);f.db.close();}});
async function payload(f,engineId){const {engines}=(await f.request('quote',{aspectRatio:'16:9',externalBilling:engineId==='gpt-image'})).data;const q=engineId?engines.find(engine=>engine.id===engineId):engines[0];return {jobKey:'room:'+randomUUID(),prompt:'Keep exact room and product count',engine:q.id,imageSize:q.imageSize,quoteHash:q.quoteHash,maxCredits:q.credits,aspectRatio:'16:9',references:['data:image/png;base64,iVBORw0KGgo=']};}
test('a repeated or concurrent request has one paid provider call and returns stored media',async()=>{const f=fixture(),p=await payload(f);const results=await Promise.all([f.request('generate',p),f.request('generate',p)]);assert(results.some(r=>r.code===200));assert.equal(f.calls(),1);const replay=await f.request('generate',p);assert.equal(replay.code,200);assert(replay.data.image);assert.equal(f.calls(),1);assert.equal((await f.request('result',{jobKey:p.jobKey})).code,200);assert.equal(f.calls(),1);assert.equal((await f.request('generate',{...p,prompt:'different'})).code,409);f.db.close();});
test('a price change, budget cap and external references cannot trigger generation',async()=>{const f=fixture(),p=await payload(f);assert.equal((await f.request('generate',{...p,maxCredits:0})).code,409);assert.equal((await f.request('generate',{...p,references:['https://private.invalid/']})).code,400);f.setPrice(.02);assert.equal((await f.request('generate',p)).code,409);assert.equal(f.calls(),0);f.db.close();});
test('an uncertain provider failure is never retried automatically',async()=>{const f=fixture(),p=await payload(f);f.setFail();assert.equal((await f.request('generate',p)).code,503);assert.equal((await f.request('generate',p)).code,409);assert.equal(f.calls(),1);f.db.close();});
test('the room quote excludes engines without reference inputs', async () => {
  const f = fixture();
  try {
    const quote = await f.request('quote');
    assert(quote.data.engines.some((engine) => engine.id === 'nano-banana-2'));
    assert(!quote.data.engines.some((engine) => engine.id === 'gpt-image'));
    assert(!quote.data.engines.some((engine) => engine.id === 'reference-free'));
    const rejected = await f.request('generate', { ...await payload(f), engine: 'reference-free' });
    assert.equal(rejected.code, 409);
    assert.equal(f.calls(), 0);
  } finally {
    f.db.close();
  }
});

test('room quotes share metadata checks and render with the Gemini key that passed', async () => {
  const deniedChecks = [];
  const acceptedChecks = [];
  const denied = { models: { get: async ({ model }) => {
    deniedChecks.push(model);
    throw Error('Permission denied');
  } } };
  const accepted = { models: { get: async ({ model }) => {
    acceptedChecks.push(model);
    return { supportedActions: [model === 'gemini-nano-banana-3' ? 'interactions' : 'generateContent'] };
  } } };
  const f = fixture({ getGeminiClients: async () => [denied, accepted] });
  try {
    const [first, second] = await Promise.all([f.request('quote'), f.request('quote')]);
    for (const quote of [first, second]) {
      assert.equal(quote.code, 200);
      assert.equal(quote.data.engines[0].id, 'nano-banana-2');
    }
    assert.equal(deniedChecks.length, 4);
    assert.deepEqual(acceptedChecks, deniedChecks);
    assert.equal(f.calls(), 0);
    const p = await payload(f, 'nano-banana-2');
    const renders = await Promise.all([f.request('generate', p), f.request('generate', p)]);
    assert(renders.some((render) => render.code === 200));
    assert.deepEqual(f.imageClients, [accepted]);
    assert.equal(acceptedChecks.length, 4);
  } finally {
    f.db.close();
  }
});

test('Nano Banana 3 binds the 8K options and requires the marked-up reservation', async () => {
  const f = fixture();
  try {
    f.db.exec('CREATE TABLE credit_reservations (job_key TEXT, user_id TEXT, amount INTEGER, status TEXT)');
    const options = { externalBilling: true, imageSize: '8K', aspectRatio: '21:9', outputFormat: 'png', thinkingLevel: 'high' };
    const engine = (await f.request('quote', options)).data.engines.find((e) => e.id === 'nano-banana-3');
    assert.equal(engine.credits, 13);
    assert.equal(engine.billingMode, 'credits');
    assert.equal(engine.imageSize, '8K');
    const jobKey = 'room:' + randomUUID();
    const billingJobKey = jobKey.replace('room:', 'table:');
    const p = { ...options, engine: engine.id, quoteHash: engine.quoteHash, maxCredits: engine.credits,
      jobKey, billingJobKey, billingMode: 'credits', prompt: 'Interior', references: ['data:image/png;base64,iVBORw0KGgo='] };
    assert.equal((await f.request('generate', p)).code, 402);
    assert.equal(f.calls(), 0);
    f.db.prepare('INSERT INTO credit_reservations VALUES (?,?,?,?)').run(billingJobKey, 'studio-owner', 13, 'reserved');
    assert.equal((await f.request('generate', { ...p, outputFormat: 'jpeg' })).code, 409);
    assert.equal((await f.request('generate', p)).code, 200);
    assert.equal(f.imageOptions[0].imageSize, '8K');
    assert.equal(f.imageOptions[0].outputFormat, 'png');
    assert.equal(f.imageOptions[0].quality, 'high');
  } finally {
    f.db.close();
  }
});

test('Nano Banana 3 denies free accounts and lets verified admins render without a reservation', async () => {
  for (const role of ['writer', 'admin']) {
    const f = fixture({ plan: 'free', role });
    try {
      const options = { externalBilling: true, imageSize: '1K', aspectRatio: '1:1' };
      const engine = (await f.request('quote', options)).data.engines.find((e) => e.id === 'nano-banana-3');
      const billingMode = role === 'admin' ? 'admin' : 'subscription';
      assert.equal(engine.billingMode, billingMode);
      const result = await f.request('generate', { ...options, engine: engine.id, quoteHash: engine.quoteHash,
        maxCredits: engine.credits, billingMode, jobKey: 'room:' + randomUUID(),
        prompt: 'Interior', references: ['data:image/png;base64,iVBORw0KGgo='] });
      assert.equal(result.code, role === 'admin' ? 200 : 403);
      if (role === 'admin') assert.equal(result.data.credits, 0);
    } finally {
      f.db.close();
    }
  }
});

test('Nano Banana 3 is visible in room quotes when its Google model is unavailable', async () => {
  const client = { models: { get: async ({ model }) => {
    if (model === 'gemini-nano-banana-3') throw Error('Model unavailable');
    return { supportedActions: ['generateContent'] };
  } } };
  const f = fixture({ getGeminiClients: async () => [client], role: 'admin' });
  try {
    const options = { externalBilling: true, imageSize: '1K', aspectRatio: '1:1' };
    const { data } = await f.request('quote', options);
    const engine = data.engines.find(({ id }) => id === 'nano-banana-3');
    assert.equal(engine.available, false);
    const blocked = await f.request('generate', { ...options, engine: engine.id, quoteHash: engine.quoteHash,
      maxCredits: 0, billingMode: 'admin', jobKey: 'room:' + randomUUID(),
      prompt: 'Interior', references: ['data:image/png;base64,iVBORw0KGgo='] });
    assert.equal(blocked.code, 409);
    assert.equal(f.calls(), 0);
  } finally {
    f.db.close();
  }
});

test('a revoked Gemini key blocks a previously quoted render and leaves other engines available', async () => {
  let currentClient = { models: { get: async () => ({}) } };
  const f = fixture({ getGeminiClients: async () => [currentClient] });
  try {
    const p = await payload(f);
    currentClient = { models: { get: async () => { throw Error('Invalid key'); } } };
    const rejected = await f.request('generate', p);
    assert.equal(rejected.code, 409);
    assert.match(rejected.data.error, /Оновіть оцінку/);
    assert.equal((await f.request('result', { jobKey: p.jobKey })).code, 404);
    assert.equal(f.calls(), 0);
    const updated = await f.request('quote');
    assert.deepEqual([...updated.data.engines.map(engine => engine.id)], ['leonardo']);
    assert.equal(f.calls(), 0);
  } finally {
    f.db.close();
  }
});

test('Gemini generation permission errors invalidate the quote without retrying the job', async () => {
  const client = { models: { get: async ({ model }) => ({
    supportedActions: [model === 'gemini-nano-banana-pro' ? 'countTokens' : 'generateContent'],
  }) } };
  const f = fixture({ getGeminiClients: async () => [client] });
  try {
    const p = await payload(f);
    f.setFail(new ImageGenerationError('no_key', 'provider permission details'));
    assert.equal((await f.request('generate', p)).code, 503);
    const sameJob = await f.request('generate', p);
    assert.equal(sameJob.code, 409);
    assert.equal(f.calls(), 1);
    const updated = await f.request('quote');
    assert(!updated.data.engines.some(engine => engine.id === p.engine));
    assert(!updated.data.engines.some(engine => engine.id === 'nano-banana-pro'));
    assert(updated.data.engines.some(engine => engine.id === 'leonardo'));
    f.setFail(null);
    assert.equal((await f.request('generate', await payload(f, 'leonardo'))).code, 200);
    assert.deepEqual(f.imageClients, [client, undefined]);
  } finally {
    f.db.close();
  }
});

test('Room Studio sends the sketch, depth and mask to the same OpenAI edits adapter without a second internal charge', async () => {
  const f = fixture({ plan: 'free' });
  try {
    const p = await payload(f, 'gpt-image');
    p.references = [p.references[0], p.references[0], p.references[0]];
    let result = await f.request('generate', { ...p, externalBilling: true, billingMode: 'free', maxCredits: 0 });
    assert.equal(result.code, 409);
    assert.equal(f.calls(), 0);
    result = await f.request('generate', {
      ...p, externalBilling: true, billingMode: 'free', maxCredits: 0,
      billingJobKey: p.jobKey.replace('room:', 'table:'),
    });
    assert.equal(result.code, 200);
    assert.equal(result.data.credits, 0);
    assert.equal(f.openAiEdits.length, 1);
    assert.equal(f.openAiEdits[0].references.length, 3);
  } finally {
    f.db.close();
  }
});

test('a paid Room Studio account requires a matching wallet reservation', async () => {
  const f = fixture();
  try {
    f.db.exec('CREATE TABLE credit_reservations (job_key TEXT, user_id TEXT, amount INTEGER, status TEXT)');
    const p = await payload(f, 'gpt-image');
    const billingJobKey = p.jobKey.replace('room:', 'table:');
    const request = { ...p, externalBilling: true, billingMode: 'credits', billingJobKey };
    assert.equal((await f.request('generate', request)).code, 402);
    assert.equal(f.calls(), 0);
    f.db.prepare('INSERT INTO credit_reservations VALUES (?,?,?,?)').run(billingJobKey, 'studio-owner', p.maxCredits, 'reserved');
    assert.equal((await f.request('generate', request)).code, 200);
    assert.equal((await f.request('generate', request)).code, 200);
    assert.equal(f.calls(), 1);
  } finally {
    f.db.close();
  }
});

test('provider quota failures are reported without propagating raw provider data', async () => {
  const f = fixture();
  try {
    const p = await payload(f);
    f.setFail(new ImageGenerationError('quota', 'fixture provider diagnostics'));
    const failed = await f.request('generate', p);
    assert.equal(failed.code, 503);
    assert.match(failed.data.error, /квоту/);
    assert.doesNotMatch(failed.data.error, /fixture provider diagnostics/);
    const status = await f.request('result', { jobKey: p.jobKey });
    assert.equal(status.data.status, 'needs_review');
    assert.equal(status.data.error, failed.data.error);
    assert.equal(f.calls(), 1);
  } finally {
    f.db.close();
  }
});

test('a completed render can be recovered after storage becomes reachable again', async () => {
  const f = fixture();
  try {
    const p = await payload(f);
    f.setMissingMedia(true);
    assert.equal((await f.request('generate', p)).code, 503);
    const unavailable = await f.request('result', { jobKey: p.jobKey });
    assert.equal(unavailable.code, 503);
    assert.match(unavailable.data.error, /тимчасово недоступний/);
    f.setMissingMedia(false);
    const recovered = await f.request('result', { jobKey: p.jobKey });
    assert.equal(recovered.data.status, 'completed');
    assert(recovered.data.image);
    assert.equal(f.calls(), 1);
  } finally {
    f.db.close();
  }
});
test('database outage fails closed before paid work',async()=>{const f=fixture({available:false});assert.equal((await f.request('access')).code,503);assert.equal(f.calls(),0);f.db.close();});

test('plan recognition accepts only a bounded JPEG from the trusted marketplace',async()=>{
 const f=fixture(),image='/9j/fixtureJpeg';
 assert.equal((await f.request('recognize-plan',{image},'wrong')).code,403);
 assert.equal((await f.request('recognize-plan',{image:'https://example.invalid/plan.jpg'})).code,400);
 assert.equal(f.visionCalls(),0);
 const plan=await f.request('recognize-plan',{image});
 assert.equal(plan.code,200);
 assert.equal(plan.data.outline.length,4);
 assert.equal(f.visionCalls(),1);
 assert.equal(f.calls(),0);
 f.db.close();
});

test('plan recognition sends high-detail imagery and only bounded numerical wall anchors', async () => {
  const prompts = [];
  const f = fixture({ onVision: (options) => {
    assert.equal(options.images[0].detail, 'high');
    assert.match(options.systemInstruction, /sheet border, title block, legend/);
    prompts.push(options.prompt);
  } });
  try {
    const hints = { outline: [48, 64, 931, 941], horizontal: [[64, 48, 220]], vertical: [[48, 64, 941]] };
    const image = '/9j/fixtureJpeg';
    assert.equal((await f.request('recognize-plan', { image, wallHints: hints })).code, 200);
    assert.match(prompts[0], /\[48,64,931,941\]/);
    assert.match(prompts[0], /\[\[64,48,220\]\]/);
    assert.equal((await f.request('recognize-plan', { image, wallHints: { ...hints, vertical: [[48, 64, 1001]] } })).code, 200);
    assert.doesNotMatch(prompts[1], /Image-derived anchors/);
  } finally {
    f.db.close();
  }
});

test('room plan recognition allows active Pro and Ultra plus verified administrators', async () => {
  const image = '/9j/fixtureJpeg';
  for (const [account, bridgeBody] of [
    [{ plan: 'pro' }, {}],
    [{ plan: 'ultra' }, {}],
    [{ plan: 'free', role: 'admin' }, {}],
    [{ plan: 'free' }, { marketplaceAdmin: true }],
  ]) {
    const f = fixture(account);
    try {
      assert.equal((await f.request('recognize-plan', { image, ...bridgeBody })).code, 200);
      assert.equal(f.visionCalls(), 1);
    } finally {
      f.db.close();
    }
  }
});

test('room plan recognition denies expired, inactive, free and disabled accounts before vision', async () => {
  const image = '/9j/fixtureJpeg';
  for (const [account, bridgeBody] of [
    [{ plan: 'free' }, {}],
    [{ plan: 'pro', end: '2000-01-01' }, {}],
    [{ plan: 'ultra', status: 'canceled' }, {}],
    [{ plan: 'free' }, { marketplaceAdmin: 'true', role: 'admin' }],
    [{ plan: 'free', role: 'admin', disabled: true }, { marketplaceAdmin: true }],
  ]) {
    const f = fixture(account);
    try {
      assert.equal((await f.request('recognize-plan', { image, ...bridgeBody })).code, 403);
      assert.equal(f.visionCalls(), 0);
    } finally {
      f.db.close();
    }
  }
  const f = fixture({ plan: 'free' });
  try {
    assert.equal((await f.request('recognize-plan', { image, marketplaceAdmin: true }, 'wrong')).code, 403);
    assert.equal(f.visionCalls(), 0);
  } finally {
    f.db.close();
  }
});

function solidPng(shade, width = 16, height = 16) {
  const data = Buffer.alloc(width * height * 4, shade);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return 'data:image/png;base64,' + PNG.sync.write({ width, height, data }).toString('base64');
}
function pngBytes(url) {
  return Buffer.from(url.split(',')[1], 'base64');
}

test('Nano Banana 3 editing operations quote separately and bind the source before paid work', async () => {
  const f = fixture({ getGeminiClients: async () => [{models: {get: async () => ({})}}] });
  try {
    const base = solidPng(37);
    const request = { externalBilling: true, operation: 'upscale', imageSize: '4K', references: [base], outputFormat: 'png' };
    const response = await f.request('quote', request);
    assert.equal(response.code, 200);
    assert.equal(response.data.engines.length, 1);
    const [quote] = response.data.engines;
    assert.equal(quote.id, 'nano-banana-3');
    assert.equal(quote.credits, 16);
    assert.equal((await f.request('quote', {...request, imageSize: '8K'})).code, 400);
    const id = randomUUID();
    const render = { ...request, engine: quote.id, billingMode: 'credits', jobKey: 'room:' + id,
      billingJobKey: 'table:' + id, quoteHash: quote.quoteHash, maxCredits: quote.credits, prompt: '' };
    f.db.exec('CREATE TABLE credit_reservations (job_key TEXT PRIMARY KEY,user_id TEXT,amount INTEGER,status TEXT)');
    assert.equal((await f.request('generate', render)).code, 402);
    assert.equal((await f.request('generate', {...render, references: [solidPng(60)]})).code, 409);
    f.db.prepare('INSERT INTO credit_reservations VALUES (?,?,?,?)').run(render.billingJobKey,'studio-owner',quote.credits,'reserved');
    assert.equal((await f.request('generate', render)).code, 200);
    assert.equal((await f.request('generate', render)).code, 200);
    assert.equal(f.calls(), 1);
    assert.equal(f.imageOptions[0].roomNanoOperation, 'upscale');
  } finally {
    f.db.close();
  }
});

test('mask validation rejects gray and mismatched images and preserves original RGBA outside the mask', () => {
  const base = solidPng(53);
  const maskPixels = PNG.sync.read(pngBytes(solidPng(0)));
  maskPixels.data.fill(255, 0, 4);
  const mask = 'data:image/png;base64,' + PNG.sync.write(maskPixels).toString('base64');
  validateRoomNanoReferences('mask-edit', [base, mask], '1K');
  assert.throws(() => validateRoomNanoReferences('mask-edit', [base, solidPng(128)], '1K'));
  assert.throws(() => validateRoomNanoReferences('mask-edit', [base, solidPng(255, 32, 16)], '1K'));
  assert.throws(() => validateRoomNanoReferences('mask-edit', [base, solidPng(0)], '1K'));
  const generated = preserveUnmaskedPixels(base, mask, pngBytes(solidPng(90)));
  const result = PNG.sync.read(generated);
  assert.deepEqual([...result.data.subarray(0, 4)], [90, 90, 90, 255]);
  assert.deepEqual(result.data.subarray(4), PNG.sync.read(pngBytes(base)).data.subarray(4));
});
