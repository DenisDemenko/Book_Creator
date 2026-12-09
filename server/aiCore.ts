/**
 * Ядро АІ — єдиний технічний шар, через який проходять усі AI-виклики
 * продукту: чат, редагування тексту, персонажі (портрети, патерни
 * поведінки), ілюстрації, обкладинки, тренування/тести, KDP-форматування.
 *
 * До цього модуля існувало ДВІ окремі реалізації виклику Gemini —
 * SDK-based (`server.ts` → generateWithGemini, з підтримкою JSON-режиму,
 * використовувалась 24 нечат-текстовими інструментами) і REST-based
 * (`server/chatProviders.ts` → generateGemini, без JSON-режиму,
 * використовувалась лише чатом поряд з GPT/Claude/DeepSeek/Groq/Mistral).
 * Тому досі не існувало єдиного ядра: чат і решта фіч історично йшли
 * різними шляхами, і логування витрати токенів було розкидане по коду
 * server.ts як окрема, опційна дія (`logCtx?`) — звідси й баги на кшталт
 * "модель не тарифікується за свою конкретну версію" чи "фіча забула
 * передати logCtx".
 *
 * Дві відповідальності цього модуля:
 *
 *  1. dispatch() — єдина точка виклику будь-якого з 6 текстових провайдерів
 *     (це саме та функція, яку викликає і чат, і generateText() нижче).
 *     JSON-режим Gemini (dispatchGeminiSdk) лишається окремим шляхом
 *     всередині, бо REST-провайдер у chatProviders.ts responseMimeType
 *     не підтримує — так 24 структуровані виклики не ризикують регресією.
 *
 *  2. generateText()/generateImage() — dispatch() + ОБОВ'ЯЗКОВЕ логування
 *     в usage_log. Це канонічна точка входу для всіх НЕчат AI-інструментів.
 *     Чат (`server/chatRoutes.ts`) використовує dispatch() напряму й лишає
 *     своє власне надійне логування (перевірене 71 тестом,
 *     `npm run test:chat`) — так усунено ризик подвійного запису в
 *     usage_log без ризику для наявних тестів.
 */

import { withWorkflowInstruction } from '../src/utils/aiWorkflows';
import { GoogleGenAI } from '@google/genai';
import {
  ChatProviderError,
  PROVIDERS,
  resolveEngine as resolveChatEngine,
  normalizeModelId,
  type EngineId as ChatEngineId,
  type GenerationOptions,
  type ImageAttachment,
} from './chatProviders';
import {
  generateImage as generateImageRaw,
  saveGeneratedImage,
  resolveEngine as resolveImageEngine,
  resolveImageSize,
  ImageGenerationError,
  type GeneratedImageResult,
} from './imageGeneration';
import {
  generateVideo as generateVideoRaw,
  resolveVideoEngine,
  engineModelId as videoEngineModelId,
} from './videoGeneration';
import {
  MEDIA_MIME_EXTENSIONS,
  saveAsset,
  type MediaKind,
} from './media/mediaLibraryStore';
import { recordUsage } from './store';
import { platformKeyFor } from './platformKeys';
import { createRoomGeminiImageAccess } from './roomGeminiImageAccess';
import { beginImage, beginVideo, type ImageCreditJob } from './creditGate';
import { checkChatQuota } from './subscriptions';
import { nanoBanana3TokenCost, priceForImage, priceForTextEngine, priceForVideo, type ImageTokenUsage } from './pricing';

export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.7-flash';

const geminiApiKey = process.env.GEMINI_API_KEY;
/** Єдиний клієнт Gemini SDK продукту — раніше жив у замиканні startServer(). */
export const geminiClient: GoogleGenAI | null = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

/**
 * Клієнти SDK за ключем, що прийшов у виклик (платформний ключ з «Ключів API» чи власний).
 * Єдиний `geminiClient` вище бачить лише GEMINI_API_KEY із середовища, тож JSON-режим
 * мовчки ігнорував ключ, який виклик уже розв'язав через resolveEngineKey (журнал #530).
 */
const geminiClientsByKey = new Map<string, GoogleGenAI>();
const GEMINI_KEYED_CLIENTS_MAX = 8;

function geminiSdkFor(apiKey?: string): GoogleGenAI | null {
  const key = apiKey?.trim();
  if (!key || key === geminiApiKey) return geminiClient;
  let client = geminiClientsByKey.get(key);
  if (!client) {
    if (geminiClientsByKey.size >= GEMINI_KEYED_CLIENTS_MAX) {
      const oldest = geminiClientsByKey.keys().next().value;
      if (oldest !== undefined) geminiClientsByKey.delete(oldest);
    }
    client = new GoogleGenAI({ apiKey: key, httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });
    geminiClientsByKey.set(key, client);
  }
  return client;
}

export const roomGeminiImageAccess = createRoomGeminiImageAccess(async () => {
  const platformKey = await platformKeyFor('gemini');
  return [platformKey ? geminiSdkFor(platformKey) : null, geminiClient];
});

/** Відмова саме ключа (а не моделі чи мережі): 401/403 або текст провайдера про недійсний ключ. */
function isKeyRejection(err: unknown): boolean {
  const e = err as { status?: unknown; message?: unknown };
  const status = Number(e?.status ?? 0);
  if (status === 401 || status === 403) return true;
  return /API_KEY_INVALID|api key not valid|invalid api key|api key expired/i.test(String(e?.message ?? ''));
}

export type AiTextEngine = ChatEngineId;
export { resolveChatEngine as resolveTextEngine };

interface UsageLogCtx {
  req: any;
  label: string;
  bookId?: string;
}

/** Т5.4: модель не відповіла за тайм-аут вузла LLM (§30 `on_timeout`). */
export class AiTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`Модель не відповіла за ${Math.round(timeoutMs / 1000)} с`);
    this.name = 'AiTimeoutError';
  }
}

/** Виклик із тайм-аутом: скасовує запит до провайдера й кидає AiTimeoutError. */
async function withTimeout<T>(timeoutMs: number | undefined, run: (signal?: AbortSignal) => Promise<T>): Promise<T> {
  if (!timeoutMs) return run(undefined);
  const ctrl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run(ctrl.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          ctrl.abort();
          reject(new AiTimeoutError(timeoutMs));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function logTextUsage(
  ctx: UsageLogCtx,
  modelId: string,
  engine: AiTextEngine,
  inputTokens: number,
  outputTokens: number,
  success: boolean
): Promise<void> {
  const principal = ctx.req?.principal;
  try {
    await recordUsage({
      id: `use-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      userId: principal?.isGuest ? null : principal?.id || null,
      userEmail: principal?.email || 'guest@local',
      role: principal?.role || 'guest',
      kind: 'text',
      engineId: engine,
      modelId,
      // На відміну за старого logTextUsage() у server.ts, тут ЗАВЖДИ
      // передається modelId — раніше Claude Opus/Haiku тарифікувались
      // як Sonnet за замовчуванням (priceForTextEngine приймає modelId
      // четвертим аргументом, але старий виклик його не давав).
      costUsd: success ? priceForTextEngine(engine, inputTokens, outputTokens, modelId) : 0,
      context: ctx.label,
      bookId: ctx.bookId,
      success,
    });
  } catch (err) {
    console.warn('[aiCore] Не вдалося записати витрату тексту:', err);
  }
}

export async function logImageUsage(
  ctx: UsageLogCtx,
  engineId: string,
  modelId: string,
  imageSize: string,
  success: boolean,
  imageTokenUsage?: ImageTokenUsage,
): Promise<void> {
  const principal = ctx.req?.principal;
  try {
    await recordUsage({
      id: `use-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      userId: principal?.isGuest ? null : principal?.id || null,
      userEmail: principal?.email || 'guest@local',
      role: principal?.role || 'guest',
      kind: 'image',
      engineId,
      modelId,
      imageSize,
      imageTokenUsage,
      costUsd: (imageTokenUsage && nanoBanana3TokenCost(imageTokenUsage))
        ?? (success ? priceForImage(engineId, imageSize, modelId) : 0),
      context: ctx.label,
      bookId: ctx.bookId,
      success,
    });
  } catch (err) {
    console.warn('[aiCore] Не вдалося записати витрату:', err);
  }
}

/**
 * Той самий usage_log, що й для фото, — окремий kind='video' (задача #201).
 * `imageSize` тут навмисно несе роздільність відео ('480'|'720'|'1080'):
 * той самий стовпець бази, той самий сенс «розмір виходу», нова колонка
 * не заводилась заради одного нового kind.
 *
 * Ціна (задача #214): ПРИБЛИЗНА, бо Leonardo.Ai не публікує офіційну
 * доларову ціну за генерацію (лише токенна система без розкритої
 * прив'язки $ → 1 токен для кожної моделі) — priceForVideo() (server/
 * pricing.ts) рахує її з офіційної/ринкової ціни ТІЄЇ Ж моделі в її
 * першоджерела (Google, Kling, ByteDance, Alibaba, Black Forest Labs).
 * Це орієнтир для звірки з реальним рахунком Leonardo, не точна цифра.
 */
export async function logVideoUsage(
  ctx: UsageLogCtx,
  engineId: string,
  modelId: string,
  resolution: string,
  durationSec: number | null,
  success: boolean
): Promise<void> {
  const principal = ctx.req?.principal;
  try {
    await recordUsage({
      id: `use-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      userId: principal?.isGuest ? null : principal?.id || null,
      userEmail: principal?.email || 'guest@local',
      role: principal?.role || 'guest',
      kind: 'video',
      engineId,
      modelId,
      imageSize: resolution,
      costUsd: success ? priceForVideo(engineId, modelId, resolution, durationSec) : 0,
      context: ctx.label,
      bookId: ctx.bookId,
      success,
    });
  } catch (err) {
    console.warn('[aiCore] Не вдалося записати витрату відео:', err);
  }
}

/**
 * Логує вже отриманий результат текстової генерації, коли сам виклик
 * провайдера стався поза dispatch()/generateText() (server/textFromImage.ts,
 * server/claudeManuscript.ts — вони мають власну спеціалізовану логіку
 * формування запиту, зокрема vision-вхід і KDP-промпти). Рушій визначається
 * за modelId — та сама логіка, що раніше жила в server.ts як
 * `resolveChatEngine(modelId)` усередині логування чату.
 */
export async function recordTextUsageByModel(
  req: any,
  label: string,
  modelId: string,
  inputTokens: number,
  outputTokens: number,
  success: boolean,
  bookId?: string
): Promise<void> {
  const engine = resolveChatEngine(modelId);
  await logTextUsage({ req, label, bookId }, modelId, engine, inputTokens, outputTokens, success);
}

/**
 * Єдиний виклик текстового провайдера — БЕЗ логування. Викликається чатом
 * (через generateChatReply у server.ts) і генеруванням тексту нижче.
 */
export async function dispatch(
  engine: AiTextEngine,
  modelId: string,
  prompt: string,
  systemInstruction: string,
  apiKeyOverride?: string,
  images?: ImageAttachment[],
  json?: boolean,
  opts?: GenerationOptions
): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  return PROVIDERS[engine](prompt, systemInstruction, modelId, apiKeyOverride, images, json, opts);
}

/**
 * Виклик Gemini SDK у режимі структурованого JSON (`responseMimeType`) —
 * REST-шлях chatProviders.ts цього не підтримує, тож для інструментів
 * продукту, які просять AI повернути JSON, лишається саме SDK-клієнт.
 */
async function dispatchGeminiSdk(
  prompt: string,
  systemInstruction: string | undefined,
  json: boolean,
  opts?: GenerationOptions,
  target?: { apiKey?: string; modelId?: string; countThinking?: boolean }
): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const model = target?.modelId?.trim() ? normalizeModelId(target.modelId) : GEMINI_MODEL;
  const client = geminiSdkFor(target?.apiKey);
  if (!client) {
    throw new Error('GEMINI_API_KEY is not configured on server.');
  }
  const call = (sdk: GoogleGenAI) =>
    sdk.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          systemInstruction || 'Ти — професійний український літературний редактор, сценарист та видавничий експерт.',
        responseMimeType: json ? 'application/json' : undefined,
        temperature: opts?.temperature ?? 0.7,
        ...(opts?.maxTokens ? { maxOutputTokens: opts.maxTokens } : {}),
        ...(opts?.signal ? { abortSignal: opts.signal } : {}),
      },
    });
  let response;
  try {
    response = await call(client);
  } catch (err) {
    // Ключ із запиту відхилено, а серверний ключ у середовищі є: до цієї правки саме він і
    // працював, тож не відбираємо в викликів, які трималися на ньому. Причину лишаємо в логу.
    if (client !== geminiClient && geminiClient && isKeyRejection(err)) {
      console.warn(`[aiCore] ключ Gemini з запиту відхилено (${String((err as Error)?.message ?? err).slice(0, 120)}) — пробую серверний`);
      response = await call(geminiClient);
    } else {
      throw err;
    }
  }
  const usage = response.usageMetadata;
  return {
    text: response.text || '',
    inputTokens: usage?.promptTokenCount || 0,
    // Токени міркування Gemini 3.x тарифікуються як вихід, але в candidatesTokenCount їх немає:
    // для викликів, оплачених балами (target.countThinking), без них собівартість занижувалась би в рази.
    // Решта викликів лишається як була — їхній облік цією правкою не змінюється.
    outputTokens: (usage?.candidatesTokenCount || 0) + (target?.countThinking ? usage?.thoughtsTokenCount || 0 : 0),
  };
}

interface GenerateTextParams {
  engine: AiTextEngine;
  /** За замовчуванням — GEMINI_MODEL для engine==='gemini'. Для решти рушіїв обов'язковий. */
  modelId?: string;
  prompt: string;
  privateContent?:boolean;
  systemInstruction?: string;
  /** Тільки engine==='gemini' підтримує структурований JSON-режим. */
  json?: boolean;
  apiKeyOverride?: string;
  images?: ImageAttachment[];
  /**
   * true — грошовий ліміт тексту (checkChatQuota) не перевіряти: виклик уже оплачено балами за
   * тарифом (проходи 2–3 чернеток за фото, журнал #530). Запис у журнал витрат лишається.
   */
  skipBudgetCheck?: boolean;
  /** true — у `outputTokens` Gemini (JSON-режим) входять токени міркування: вони тарифікуються як вихід. */
  countThinkingTokens?: boolean;
  req: any;
  label: string;
  bookId?: string;
  /** Т5.4: параметри вузла LLM — температура, ліміт токенів, тайм-аут (мс). Без них — як раніше. */
  generation?: {
    temperature?: number;
    maxTokens?: number;
    timeoutMs?: number;
    thinkingLevel?: 'low';
    /**
     * Скільки разів повторювати тимчасову відмову (за замовчуванням TRANSIENT_RETRIES). Виклик, у якого є
     * запасна модель, ставить 0: перевантажену модель краще залишити одразу, а не стукати в неї ще тричі.
     */
    transientRetries?: number;
  };
}

/** Скільки РАЗІВ ПОВТОРИТИ виклик після тимчасової відмови (усього спроб — на одну більше). */
const TRANSIENT_RETRIES = 2;

/** Затримки перед повторами, мс. Ростуть, щоб не добивати вже перевантажений бік. */
const RETRY_DELAYS_MS = [900, 2700];

/**
 * Чи має сенс повторювати цей запит.
 *
 * Gemini регулярно віддає `503 UNAVAILABLE — "This model is currently
 * experiencing high demand"`. Це не помилка налаштування: той самий запит
 * через кілька секунд проходить. Без повтору кожен такий сплеск на боці
 * Google зупиняє експрес-майстер посеред кроку й виглядає для автора як
 * поламаний застосунок.
 *
 * Помилки ключа й промпту (400/401/403, API_KEY_INVALID) навмисно НЕ
 * повторюються: вони не самополагодяться, а повтор лише втричі подовжив
 * би очікування перед тим самим повідомленням.
 */
function isTransientAiError(err: unknown): boolean {
  const msg = String((err as { message?: unknown })?.message ?? err);
  if (/\b(429|500|502|503|504)\b/.test(msg)) return true;
  return /UNAVAILABLE|RESOURCE_EXHAUSTED|overloaded|high demand|ECONNRESET|ETIMEDOUT|fetch failed/i.test(
    msg
  );
}

/**
 * Перетворює сиру помилку провайдера на зрозумілий український текст.
 *
 * SDK Gemini (@google/genai) кидає ApiError, у якого `message` — це СИРИЙ
 * JSON тіла відповіді (напр. `{"error":{"code":429,"message":"You exceeded
 * your current quota...","status":"RESOURCE_EXHAUSTED"}}`). Показувати його
 * автору в модалці не можна, тож тут він стає людським повідомленням.
 *
 * Повертає ChatProviderError, щоб наявні маршрути server.ts, які вже
 * роблять `err instanceof ChatProviderError ? err.status : 500`, автоматично
 * віддавали і правильний статус, і людський текст без правок на місцях.
 */
export function humanizeAiError(err: unknown, engine?: AiTextEngine): ChatProviderError {
  if (err instanceof ChatProviderError) return err;

  const anyErr = err as { message?: unknown; status?: unknown };
  const raw = String(anyErr?.message ?? err ?? '').trim();
  const status = Number(anyErr?.status ?? 0);

  // Вичерпано квоту/ліміт запитів (429) або ресурс провайдера вичерпано.
  if (status === 429 || /\b429\b/.test(raw) || /RESOURCE_EXHAUSTED|quota/i.test(raw)) {
    return new ChatProviderError(
      429,
      'Вичерпано ліміт запитів до моделі ШІ. Зачекайте кілька хвилин і спробуйте ще раз або оберіть іншу модель у панелі інструментів.'
    );
  }

  // Недійсний, відсутній або прострочений ключ.
  if (
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|invalid api key|api key not valid|api key expired|not configured/i.test(raw)
  ) {
    return new ChatProviderError(
      401,
      'Ключ доступу до моделі ШІ недійсний або не налаштований. Перевірте ключ у налаштуваннях і спробуйте знову.'
    );
  }

  // Якщо в message прийшов JSON із вкладеним повідомленням — дістанемо його.
  try {
    const parsed = JSON.parse(raw);
    const inner = parsed?.error?.message || parsed?.message;
    if (typeof inner === 'string' && inner.trim()) {
      return new ChatProviderError(status || 500, `Помилка моделі ШІ: ${inner.trim().slice(0, 240)}`);
    }
  } catch {
    /* не JSON — обробляємо нижче */
  }

  // Якщо повідомлення вже людське (короткий не-JSON текст) — показуємо як є.
  if (raw && raw.length <= 240 && !raw.startsWith('{')) {
    return new ChatProviderError(status || 500, raw);
  }

  return new ChatProviderError(
    500,
    `Модель ШІ${engine ? ` (${engine})` : ''} не відповіла. Спробуйте ще раз.`
  );
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Текстова генерація з ОБОВ'ЯЗКОВИМ логуванням — канонічна точка входу для
 * всіх нечат-текстових інструментів продукту (редагування, переклад,
 * генерація персонажа, патерни поведінки, тренування тощо).
 *
 * Тимчасові відмови провайдера повторюються тут, а не в кожному виклику:
 * місць виклику десятки, і додавати повтор у кожне означало б і забути
 * його в половині, і розмножити той самий код.
 */
export async function generateText(
  p: GenerateTextParams
): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const modelId = p.modelId || (p.engine === 'gemini' ? GEMINI_MODEL : '');
  const ctx: UsageLogCtx = { req: p.req, label: p.label, bookId: p.bookId };
  // Грошовий ліміт тексту/JEV на платну підписку (рішення власника 20.10.2026):
  // вичерпано — відмова ДО виклику провайдера. Без користувача (внутрішні
  // виклики) і для адміна перевірка пропускається всередині checkChatQuota.
  const budgetPrincipal = p.req?.principal;
  if (budgetPrincipal?.id && !budgetPrincipal.isGuest && !p.skipBudgetCheck) {
    const budget = await checkChatQuota(String(budgetPrincipal.id), budgetPrincipal.role || 'writer');
    if (!budget.allowed) throw new ChatProviderError(402, budget.reasonUk || 'Вичерпано ліміт текстових AI-витрат.');
  }
  // Т6.4: процес ШІ за роллю (маршрутизатор §21, server/core/collaboration/aiRoute.ts)
  // — інструкція процесу дописується до системного промту модуля. Права не змінює.
  const systemInstruction = withWorkflowInstruction(p.systemInstruction, p.req?.aiRoute);

  for (let attempt = 0; ; attempt++) {
    try {
      const g = p.generation;
      const result = await withTimeout(g?.timeoutMs, (signal) => {
        const opts: GenerationOptions | undefined =
          g || signal ? { temperature: g?.temperature, maxTokens: g?.maxTokens, thinkingLevel: g?.thinkingLevel, signal } : undefined;
        return p.engine === 'gemini' && p.json
          ? dispatchGeminiSdk(p.prompt, systemInstruction, true, opts, { apiKey: p.apiKeyOverride, modelId: p.modelId, countThinking: p.countThinkingTokens })
          : dispatch(p.engine, modelId, p.prompt, systemInstruction || '', p.apiKeyOverride, p.images, p.json, opts);
      });
      await logTextUsage(ctx, modelId, p.engine, result.inputTokens, result.outputTokens, true);
      return result;
    } catch (err) {
      if (err instanceof AiTimeoutError) {
        await logTextUsage(ctx, modelId, p.engine, 0, 0, false);
        throw err;
      }
      const canRetry = attempt < (p.generation?.transientRetries ?? TRANSIENT_RETRIES) && isTransientAiError(err);
      if (!canRetry) {
        // Лог невдачі пишеться один раз — за підсумком, а не на кожну
        // спробу: інакше один клік автора давав би три записи «провал»
        // у бізнес-аналітиці й спотворював би статистику надійності.
        await logTextUsage(ctx, modelId, p.engine, 0, 0, false);
        if(p.privateContent)throw new Error('Приватний AI-виклик не завершено.');
        // Людське повідомлення нижче ховає, ЩО саме сказав провайдер; для відмови ключа це
        // єдиний слід у логах (журнал #530: «ключ недійсний» без жодного слова про причину).
        if (isKeyRejection(err) || /not configured/i.test(String((err as Error)?.message ?? ''))) {
          console.warn(`[aiCore] ${p.label}: ${p.engine}/${modelId} — ${String((err as Error)?.message ?? err).slice(0, 200)}`);
        }
        throw humanizeAiError(err, p.engine);
      }
      console.warn(
        `[aiCore] ${p.label}: тимчасова відмова ${p.engine} (спроба ${attempt + 1}/${(p.generation?.transientRetries ?? TRANSIENT_RETRIES) + 1}), ` +
          `повтор через ${RETRY_DELAYS_MS[attempt]} мс — ${p.privateContent?'private provider failure':String((err as Error)?.message ?? err).slice(0, 160)}`
      );
      await sleep(RETRY_DELAYS_MS[attempt]);
    }
  }
}

/**
 * Сумісна обгортка зі старою сигнатурою generateWithGemini() з server.ts —
 * так усі 24 наявні виклики мігрують на ядро без правок аргументів на
 * кожному місці виклику. Поведінка ідентична, окрім того, що логування й
 * ціноутворення тепер завжди йдуть через generateText().
 */
export async function generateWithGemini(
  prompt: string,
  systemInstruction?: string,
  isJson = false,
  logCtx?: { req: any; label: string; bookId?: string }
): Promise<string> {
  if (!logCtx) {
    // Без контексту логування виклик лишається "тихим" — так само, як і
    // раніше в server.ts. У продукті сьогодні всі 24 місця передають logCtx.
    const result = await dispatchGeminiSdk(prompt, systemInstruction, isJson);
    return result.text;
  }
  const result = await generateText({
    engine: 'gemini',
    modelId: GEMINI_MODEL,
    prompt,
    systemInstruction,
    json: isJson,
    req: logCtx.req,
    label: logCtx.label,
    bookId: logCtx.bookId,
  });
  return result.text;
}

interface GenerateImageParams {
  prompt: string;
  constructorRender?: { generate: () => Promise<GeneratedImageResult>; externallyBilled: boolean };
  engine?: string;
  aspectRatio?: string;
  imageSize?: string;
  negativePrompt?: string;
  /** Прокидається у provider-виклик лише для двигунів, які це підтримують. */
  quality?: 'minimal' | 'high';
  outputFormat?: 'png' | 'jpeg';
  /**
   * Референсні зображення для мультиреференсної генерації (задача #52) —
   * уже публічні URL (маршрут перетворює завантажені файли на URL ДО
   * виклику цієї функції). Прокидається лише в `imageGeneration.ts`, тут
   * не інтерпретується.
   */
  referenceImageUrls?: string[];
  /** Короткий хінт для імені файлу (напр. "cover", "scene", "char-Юля"). */
  filenameHint: string;
  req: any;
  /** Людський контекст для usage_log при успіху (напр. "Обкладинка: Назва книги"). */
  label: string;
  bookId?: string;
}


/**
 * Куди лягає щойно згенероване зображення.
 *
 * Зареєстрованому авторові — у ЙОГО медіатеку на сервері (задача #100): з
 * власником, промптом і моделлю, у DATA_DIR, тобто там, де воно переживе
 * деплой. Гостеві власника немає, тож для нього лишається старий шлях —
 * файл у `assets/generated`, який віддається статикою.
 *
 * Старі книги з URL `/generated/...` продовжують працювати: та статика
 * нікуди не поділась, ми лише перестали класти туди НОВЕ.
 */
async function saveImageForOwner(
  p: GenerateImageParams,
  buffer: Buffer,
  mimeType: string,
  modelId: string
): Promise<{ url: string; filename: string; bytes: number }> {
  const ownerId = p.req?.principal?.id ? String(p.req.principal.id) : '';
  if (!ownerId) {
    return saveGeneratedImage(buffer, mimeType, p.filenameHint);
  }

  // Вид — з НАШОГО ж хінта імені файлу (їх задає код, не автор), тому це
  // не вгадування по чужих даних.
  const hint = String(p.filenameHint || '');
  const kind: MediaKind = hint.startsWith('cover')
    ? 'cover_art'
    : hint.startsWith('char')
      ? 'character_art'
      : 'illustration';

  try {
    const asset = await saveAsset({
      ownerId,
      bookId: p.bookId ?? null,
      kind,
      filename: `${hint || 'art'}.${MEDIA_MIME_EXTENSIONS[mimeType] || 'png'}`,
      mimeType,
      bytes: new Uint8Array(buffer),
      prompt: p.prompt,
      model: modelId,
      actor: `ai:${modelId}`,
      ai: { used: true, provider: resolveImageEngine(p.engine).provider, model: modelId, generationId: null, promptReference: null,
        settings: { imageSize: resolveImageSize(resolveImageEngine(p.engine), p.imageSize), ...(p.aspectRatio ? { aspectRatio: p.aspectRatio } : {}), ...(p.quality ? { quality: p.quality } : {}) } },
    });
    return { url: asset.url, filename: asset.filename, bytes: asset.sizeBytes };
  } catch (err) {
    // Збій сховища не має губити вже ОПЛАЧЕНУ генерацію: віддаємо її
    // старим шляхом і пишемо в лог, щоб причина не зникла.
    console.error('[aiCore] Не вдалося покласти зображення в медіатеку, лишаємо у /generated:', err);
    return saveGeneratedImage(buffer, mimeType, p.filenameHint);
  }
}

/**
 * Генерація зображення + збереження файлу + ОБОВ'ЯЗКОВЕ логування — одним
 * викликом замість трьох ручних кроків, які раніше дублювались у трьох
 * місцях server.ts (портрет персонажа, ілюстрація, обкладинка).
 */
export async function generateImage(p: GenerateImageParams): Promise<{
  url: string;
  filename: string;
  bytes: number;
  engineId: string;
  engineLabel: string;
  modelId: string;
  maxSize: GeneratedImageResult['engine']['maxSize'];
  aspectRatio: string;
}> {
  const ctx: UsageLogCtx = { req: p.req, label: p.label, bookId: p.bookId };
  // Гаманець AI-балів: резерв ДО виклику провайдера. Немає балів чи ціни —
  // ImageCreditsError (402) одразу, без очікування генерації й без списання.
  const planned = resolveImageEngine(p.engine);
  const plannedSize = resolveImageSize(planned, p.imageSize);
  const creditJob: ImageCreditJob | null = p.constructorRender?.externallyBilled
    ? null : await beginImage(p.req, planned.id, planned.modelId, plannedSize);
  let tokenUsage: ImageTokenUsage | undefined;
  try {
    // Ключ платформи, а не того, хто викликає: коди провайдерів вводить
    // лише адміністратор, і Nova обслуговує ним усіх авторів. Помилка
    // читання не має валити генерацію — тоді просто працює серверний
    // env-ключ (imageGeneration.ts сам на нього відкотиться).
    //
    // Який саме platformKeyFor(...) читати, залежить від ОБРАНОГО
    // двигуна: Seedream і GPT Image — різні провайдери з різними рядками
    // ключа в розділі «Ключі API». GPT Image навмисно ділить ключ із
    // рушієм 'gpt' (той самий OPENAI_API_KEY, що обслуговує GPT-4o в
    // чаті/тексті) — окремого запису для зображень адміністратор не
    // заводить.
    const targetEngine = planned;
    const apiKeyOverride =
      p.constructorRender ? undefined : targetEngine.provider === 'bytedance'
        ? await platformKeyFor('seedream')
        : targetEngine.provider === 'openai'
          ? await platformKeyFor('gpt')
          : targetEngine.provider === 'leonardo'
            ? await platformKeyFor('leonardo')
            : undefined;

    const imageSdk = !p.constructorRender && targetEngine.provider === 'google'
      ? geminiClient ?? geminiSdkFor(await platformKeyFor('gemini'))
      : geminiClient;
    const generated = p.constructorRender ? await p.constructorRender.generate() : await generateImageRaw(imageSdk, {
      prompt: p.prompt,
      engine: p.engine,
      aspectRatio: p.aspectRatio,
      referenceImageUrls: p.referenceImageUrls,
      imageSize: p.imageSize,
      negativePrompt: p.negativePrompt,
      quality: p.quality,
      outputFormat: p.outputFormat,
      apiKeyOverride,
    });
    tokenUsage = generated.tokenUsage;
    const saved = await saveImageForOwner(p, generated.buffer, generated.mimeType, generated.modelId);
    // Той самий діапазон, що й у imageGeneration.ts: 4K не згортаємо до 2K,
    // інакше тариф і usage_log брехали б про фактичний розмір генерації.
    const sizeLabel =
      resolveImageSize(generated.engine, p.imageSize);
    await logImageUsage(ctx, generated.engine.id, generated.modelId, sizeLabel, true, tokenUsage);
    creditJob?.settle(generated.engine.id, generated.modelId, sizeLabel);
    return {
      url: saved.url,
      filename: saved.filename,
      bytes: saved.bytes,
      engineId: generated.engine.id,
      engineLabel: generated.engine.label,
      modelId: generated.modelId,
      maxSize: generated.engine.maxSize,
      aspectRatio: generated.aspectRatio,
    };
  } catch (err: any) {
    // Той самий формат мітки, який раніше писався вручну на кожному з 3
    // місць виклику: "Невдала спроба (<kind>)".
    creditJob?.release(`збій генерації: ${err?.kind || 'unknown'}`);
    const failedEngine = resolveImageEngine(p.engine);
    const sizeLabel =
      resolveImageSize(failedEngine, p.imageSize);
    await logImageUsage(
      { req: p.req, label: `${p.label} · невдала спроба (${err?.kind || 'unknown'})`, bookId: p.bookId },
      failedEngine.id,
      failedEngine.modelId,
      sizeLabel,
      false,
      tokenUsage ?? (err instanceof ImageGenerationError ? err.tokenUsage : undefined),
    );
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Відео (задача #201)
// ---------------------------------------------------------------------------

interface GenerateVideoParams {
  prompt: string;
  engine?: string;
  resolution?: string;
  aspectRatio?: string;
  durationSec?: number;
  /** Задача #206 — референс першого/останнього кадру, уже перетворений на URL. */
  startFrameImageUrl?: string;
  endFrameImageUrl?: string;
  /** Короткий хінт для імені файлу (напр. "product-Комод", "char-Юля"). */
  filenameHint: string;
  req: any;
  /** Людський контекст для usage_log при успіху. */
  label: string;
  bookId?: string;
}

/**
 * Кладе згенероване відео в медіатеку автора. На відміну від
 * `saveImageForOwner()` — БЕЗ гостьового запасного шляху: відео завжди
 * потребує ключа Leonardo.Ai в «Ключах API» (доступно лише зареєстрованим
 * ролям), і статика `assets/generated` заточена під зображення (три
 * MIME-типи, жодного відео) — вигадувати для гостя друге сховище заради
 * фічі, якою гість і так не може скористатись, нема сенсу.
 */
async function saveVideoForOwner(
  p: GenerateVideoParams,
  buffer: Buffer,
  mimeType: string,
  generated: { modelId: string; resolution: string; aspectRatio: string; durationSec: number | null }
): Promise<{ url: string; filename: string; bytes: number }> {
  const ownerId = p.req?.principal?.id ? String(p.req.principal.id) : '';
  if (!ownerId) {
    throw new Error('Генерація відео доступна лише зареєстрованим авторам.');
  }
  const asset = await saveAsset({
    ownerId,
    bookId: p.bookId ?? null,
    kind: 'video',
    filename: `${p.filenameHint || 'video'}.${MEDIA_MIME_EXTENSIONS[mimeType] || 'mp4'}`,
    mimeType,
    bytes: new Uint8Array(buffer),
    prompt: p.prompt,
    model: generated.modelId,
    actor: `ai:${generated.modelId}`,
    ai: { used: true, provider: 'leonardo', model: generated.modelId, generationId: null, promptReference: null,
      settings: { resolution: generated.resolution, aspectRatio: generated.aspectRatio, ...(generated.durationSec !== null ? { duration: generated.durationSec } : {}) } },
  });
  return { url: asset.url, filename: asset.filename, bytes: asset.sizeBytes };
}

/**
 * Генерація відео + збереження файлу + ОБОВ'ЯЗКОВЕ логування — той самий
 * контракт, що й generateImage() вище, свій, а не спільний з фото: відео
 * має інший набір параметрів (тривалість, роздільність замість розміру) і
 * лише одного провайдера (Leonardo.Ai) — див. server/videoGeneration.ts.
 */
export async function generateVideo(p: GenerateVideoParams): Promise<{
  url: string;
  filename: string;
  bytes: number;
  engineId: string;
  engineLabel: string;
  modelId: string;
  resolution: string;
  aspectRatio: string;
  durationSec: number | null;
}> {
  const ctx: UsageLogCtx = { req: p.req, label: p.label, bookId: p.bookId };
  // Гаманець балів: резерв ДО виклику Leonardo (відео дорожче за фото в десятки разів).
  const creditJob = await beginVideo(p.req, p.engine, p.resolution, p.durationSec);
  try {
    const apiKeyOverride = await platformKeyFor('leonardo');

    const generated = await generateVideoRaw({
      prompt: p.prompt,
      engine: p.engine,
      resolution: p.resolution,
      aspectRatio: p.aspectRatio,
      durationSec: p.durationSec,
      startFrameImageUrl: p.startFrameImageUrl,
      endFrameImageUrl: p.endFrameImageUrl,
      apiKeyOverride,
    });
    const saved = await saveVideoForOwner(p, generated.buffer, generated.mimeType, generated);
    await logVideoUsage(ctx, generated.engine.id, generated.modelId, generated.resolution, generated.durationSec, true);
    creditJob?.settleVideo(generated.engine.id, generated.modelId, generated.resolution, generated.durationSec);
    return {
      url: saved.url,
      filename: saved.filename,
      bytes: saved.bytes,
      engineId: generated.engine.id,
      engineLabel: generated.engine.label,
      modelId: generated.modelId,
      resolution: generated.resolution,
      aspectRatio: generated.aspectRatio,
      durationSec: generated.durationSec,
    };
  } catch (err: any) {
    creditJob?.release(`збій генерації відео: ${err?.kind || 'unknown'}`);
    const failedEngine = resolveVideoEngine(p.engine);
    await logVideoUsage(
      { req: p.req, label: `Невдала спроба (${err?.kind || 'unknown'})`, bookId: p.bookId },
      failedEngine.id,
      videoEngineModelId(failedEngine),
      p.resolution || failedEngine.defaultResolution,
      p.durationSec,
      false
    );
    throw err;
  }
}
