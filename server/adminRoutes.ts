import { providerPricingReview, ProviderImagePricingError, saveProviderImagePricing } from './providerImagePricing';
import { constructorRenderReport } from './constructorRenderReport';
import { refreshFurnitureRoster, setSharedFurnitureRole } from './furnitureAccess';
/**
 * API панелі адміністратора: користувачі, матриця прав і облік витрат.
 * Усі маршрути закриті requireAdmin.
 */

import { registerAgentHandoffRoutes } from './agentHandoffRoutes';
import type { Express } from 'express';
import net from 'node:net';
import { promises as dnsPromises } from 'node:dns';
import {
  StoredRole,
  listUsers,
  findUserById,
  findUserByEmail,
  saveUser,
  deleteUser,
  deleteSessionsForUser,
  listUsage,
  listUsageSince,
  totalSpendUsd,
  spendByUser,
  clearUsage,
  getRoleOverrides,
  setRoleOverride,
  resetRoleOverrides,
  listPaymentsSince,
  listActiveSubscriptions,
  listAllChatSessions,
  listAllChatMessages,
  createChatSession,
  deleteChatSession,
  listAllSupportThreads,
  UsageRecord,
  StoredPayment,
} from './store';
import { listBooks } from './bookStore';
import { withPublicationJournal, listPublications } from './storefrontPublications';
import { createBridgePromoCode, listBridgePromoCodes } from './marketplaceBridge';
import { listAllCourses, getCourse, updateCourse } from './courseStore';
import { courseSubmitProblems } from '../src/utils/coursePublishRules';
import { buildCoursePublishInput } from './courseMarketplacePayload';
import { syncCourseMedia } from './courseMediaSync';
import { CHAT_USAGE_CONTEXT } from './chatRoutes';
import { CHAT_MODELS, ENGINE_LABELS, engineConfigured, normalizeModelId } from './chatProviders';
import {
  requireAdmin,
  requireSupportAgent,
  publicUser,
  ADMIN_EMAIL,
  BASE_SERVER_PERMISSIONS,
  effectivePermissions,
} from './auth';
import { NANO_BANANA_3_ENGINE, nanoBanana3TokenCost, pricingSnapshot, priceRateForModel, type TextEngine } from './pricing';
import { IMAGE_ENGINES, seedreamConfig } from './imageGeneration';
import { SEEDREAM_FAL_MODEL } from './pricing';
import { geminiClient } from './aiCore';
import { mailConfig } from './mail';
import { issueSubscriptionGift, SubscriptionGiftError } from './subscriptionGifts';
import { PLANS, PLAN_ORDER, priceFor, resolveSubscription, getActiveTaxRegime, setTaxRegime, updatePricingConfig, activateSubscription, type PlanId } from './subscriptions';
import { upsertSubscription } from './store';
import { getDb, isAvailable } from './db';
import { CreditWallet, WalletError } from './creditWallet';
import fs from 'node:fs';
import { createGzip } from 'node:zlib';
import { pipeline } from 'node:stream';
import { backupConfig, backupStatus, createBackup, createDownloadSnapshot } from './dbBackup';
import { jevCreditsPerMillionTokens, syncCredits } from './creditGate';
import { imageCostTable, videoCostTable } from './creditCatalog';
import { DEFAULT_PRICING_CONFIG } from './taxPricing';
import { TAX_REGIMES, TAX_REGIME_IDS, getPricingConfig, isTaxRegimeId, priceBreakdown, monthlyPriceUah } from './taxPricing';
import { isPaidPlan, planLabel, sellerGateRefusal } from './sellerGate';
import { platformKeyFor } from './platformKeys';
import { paypalConfig } from './payments/paypal';
import {
  readBridgeSettingsView,
  saveBridgeSettings,
  readBridgeSettings,
  testBridgeConnection,
  listBridgeBooks,
  listBridgeListings,
  openBridgeListingFile,
  archiveBridgeListing,
  listBridgeCategories,
  assertFreePriceConfirmed,
  cleanCategorySlug,
  cleanHighlights,
  listBridgePayouts,
  listBridgeSellerApplications,
  decideBridgeSellerApplication,
  listBridgeTeams,
  getBridgeTeam,
  decideBridgeTeam,
  unpublishByExternalId,
  bridgeTestBook,
  bridgeTestBookContent,
  attachBookFileToMarketplace,
  unpublishBookFromMarketplace,
  publishBookToMarketplace,
  publishCourseToMarketplace,
  bridgeSupportsCourseContent,
  bridgeSupportsCourseMedia,
  assertStorefrontCover,
  MarketplaceBridgeError,
} from './marketplaceBridge';

const ALL_ROLES: StoredRole[] = [
  'furniture_designer',
  'admin',
  'site_manager',
  'writer',
  'designer',
  'translator',
  'publisher',
  'seller',
  'expert',
  'teacher',
  'reader',
  'guest',
];

/**
 * Тариф заявника з боку Студії.
 *
 * Підписки живуть тут, а не в маркетплейсі: у нього моделі підписки немає
 * взагалі (Фаза E була пропущена). Тож чергу заявок Студія збагачує сама —
 * шукає обліковий запис за поштою і читає його тариф. `null` означає «акаунта
 * немає», і це не помилка, а відповідь: без облікового запису немає й підписки.
 */
async function applicantPlan(email: string | null | undefined): Promise<string | null> {
  if (!email) return null;
  const user = await findUserByEmail(email);
  if (!user) return null;
  const subscription = await resolveSubscription(user.id);
  return subscription.plan;
}

/** Групує записи витрат за довільним ключем і рахує суми. */
function summarize(records: UsageRecord[], keyOf: (r: UsageRecord) => string) {
  const map = new Map<string, { key: string; count: number; failed: number; costUsd: number }>();
  for (const r of records) {
    const key = keyOf(r);
    const row = map.get(key) || { key, count: 0, failed: 0, costUsd: 0 };
    row.count += 1;
    if (!r.success) row.failed += 1;
    row.costUsd += r.costUsd;
    map.set(key, row);
  }
  return [...map.values()].sort((a, b) => b.costUsd - a.costUsd);
}

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * Дохід платежу в гривні. Джерело — канонічна ціна плану (server/subscriptions.ts),
 * а не поле payments.amount: для LiqPay воно й так у грн, але для PayPal там
 * записана вже конвертована сума в доларах, а нам для порівняння з іншими
 * планами й днями потрібна одна валюта. Якщо план з якоїсь причини невідомий
 * (наприклад, тариф видалили з каталогу після оплати) — беремо amount як є,
 * з конвертацією USD→UAH за тим самим орієнтовним курсом, що й у PayPal.
 */
function revenueUahForPayment(p: StoredPayment): number {
  const def = PLANS[p.plan as PlanId];
  // Платіж у грн — рахуємо за фактично сплаченою сумою: ціни тарифів тепер
  // залежать від податкового режиму й змінюються, а вже отримані гроші — ні.
  if (p.currency === 'UAH') return p.amount;
  if (def) return priceFor(p.plan as PlanId, p.billingCycle);
  return p.amount / paypalConfig.uahToUsdRate;
}

/** Місячний еквівалент ціни плану — для MRR (річна підписка ділиться на 12). */
function monthlyEquivalentUah(plan: PlanId, cycle: 'monthly' | 'annual'): number {
  const def = PLANS[plan];
  if (!def) return 0;
  return cycle === 'annual' ? def.priceAnnualUah / 12 : def.priceMonthlyUah;
}

/**
 * Проста TCP-проба з цього контейнера: резолвить хост в IPv4 і пробує
 * з'єднатися. Показує, чи пускає платформа вихідний трафік на порт.
 */
function tcpProbe(host: string, port: number, timeoutMs = 5_000): Promise<{ ok: boolean; error?: string }> {
  return (async () => {
    let address = host;
    try {
      const addrs = await dnsPromises.resolve4(host);
      if (addrs.length > 0) address = addrs[0];
    } catch {
      // резолвінг не вдався — пробуємо за hostname напряму
    }
    return new Promise<{ ok: boolean; error?: string }>((resolve) => {
      const socket = net.connect({ host: address, port, timeout: timeoutMs });
      let settled = false;
      const done = (ok: boolean, error?: string) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        resolve({ ok, error });
      };
      socket.once('connect', () => done(true));
      socket.once('timeout', () => done(false, 'timeout'));
      socket.once('error', (err) => done(false, (err as Error).message || String(err)));
    });
  })();
}

/**
 * Публічна адреса вітрини для посилань, які даємо людям.
 *
 * Це НЕ адреса мосту: міст веде на `api.fusionlab.in.ua` (службовий API), а
 * покупець має потрапити на сторінку товару. Перевірено 14.11.2026:
 * `www.fusionlab.in.ua/catalog/<slug>` → 200, а варіанти з префіксом мови
 * (`/uk/catalog/...`) і домен `app.` віддають 307 — тобто редирект, який
 * у листі чи месенджері виглядає як зайвий крок.
 */
function storefrontOrigin(): string {
  const raw = String(process.env.MARKETPLACE_PUBLIC_URL || '').trim().replace(/\/+$/, '');
  return raw || 'https://www.fusionlab.in.ua';
}

/** Код із назви посилання: «Блогери» → «BLOHERY-7F3A». Латиниця, цифри, дефіс. */
function referralCode(label: string): string {
  const base = label
    .toUpperCase()
    .replace(/[ІЇ]/g, 'I')
    .replace(/[ЄE]/g, 'E')
    .replace(/[А-ЯЁҐ]/g, (ch) => TRANSLIT[ch] ?? '')
    .replace(/[^A-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 20);
  const tail = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${base || 'REF'}-${tail}`;
}

const TRANSLIT: Record<string, string> = {
  А: 'A', Б: 'B', В: 'V', Г: 'H', Ґ: 'G', Д: 'D', Е: 'E', Ж: 'ZH', З: 'Z', И: 'Y',
  Й: 'I', К: 'K', Л: 'L', М: 'M', Н: 'N', О: 'O', П: 'P', Р: 'R', С: 'S', Т: 'T',
  У: 'U', Ф: 'F', Х: 'KH', Ц: 'TS', Ч: 'CH', Ш: 'SH', Щ: 'SHCH', Ь: '', Ю: 'IU', Я: 'IA',
};

export function registerAdminRoutes(app: Express): void {
  registerAgentHandoffRoutes(app);
  // ---------------------------------------------------------------------
  // Користувачі
  // ---------------------------------------------------------------------

  /** Стан поштового сервісу — діагностика без доступу до логів. */
  app.get('/api/admin/mail/status', requireAdmin, (_req, res) => {
    res.json({
      enabled: mailConfig.enabled,
      brevoApi: !!mailConfig.brevoKey, // лише факт наявності; значення ключа не віддаємо
      smtpEnabled: mailConfig.smtpEnabled,
      host: mailConfig.host || null,
      port: mailConfig.port,
      secure: mailConfig.secure,
      from: mailConfig.from || null,
    });
  });

  /**
   * Жива перевірка вихідних з'єднань прямо з цього контейнера: чи може
   * сервер достукатися до SMTP-портів. Показує істину про те, що блокує
   * Railway (якщо блокує), без доступу до логів платформи.
   */
  app.get('/api/admin/mail/test', requireAdmin, async (_req, res) => {
    const host = mailConfig.host || 'smtp.gmail.com';
    const targets = [
      { label: `${host}:465`, host, port: 465 },
      { label: `${host}:587`, host, port: 587 },
      { label: `${host}:2525`, host, port: 2525 },
      { label: 'smtp-relay.brevo.com:2525', host: 'smtp-relay.brevo.com', port: 2525 },
      { label: 'api.brevo.com:443 (HTTPS-API пошти)', host: 'api.brevo.com', port: 443 },
      { label: 'www.google.com:443 (еталон egress)', host: 'www.google.com', port: 443 },
    ];
    const results = [];
    for (const t of targets) {
      const started = Date.now();
      results.push({ label: t.label, ...(await tcpProbe(t.host, t.port)), ms: Date.now() - started });
    }
    res.json({ results });
  });

  app.get('/api/admin/users', requireAdmin, async (_req, res) => {
    let users = await listUsers();
    let furnitureSyncError: string | null = null;
    try { users = await refreshFurnitureRoster(users); }
    catch { furnitureSyncError = 'Не вдалося синхронізувати ролі дизайнерів меблів із маркетплейсом. Показано останні збережені ролі.'; }
    // Витрати рахує база агрегатом — не тягнемо весь журнал у памʼять.
    const spend = await spendByUser();

    res.json({
      users: users
        .map((u) => ({
          ...publicUser(u),
          isProtectedAdmin: u.email.toLowerCase() === ADMIN_EMAIL,
          generations: spend.get(u.id)?.count || 0,
          spentUsd: Number((spend.get(u.id)?.costUsd || 0).toFixed(4)),
        }))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      roles: ALL_ROLES,
      furnitureSyncError,
    });
  });

  app.patch('/api/admin/users/:id', requireAdmin, async (req, res) => {
    try {
      const user = await findUserById(req.params.id);
      if (!user) return res.status(404).json({ error: 'Користувача не знайдено.' });

      const isProtectedAdmin = user.email.toLowerCase() === ADMIN_EMAIL;
      const { role, disabled, name } = req.body || {};
      const patch = { ...user };

      if (typeof role === 'string') {
        if (!ALL_ROLES.includes(role as StoredRole)) {
          return res.status(400).json({ error: `Невідома роль «${role}».` });
        }
        // Головного адміністратора не можна понизити — інакше можна
        // випадково залишити систему без жодного адміна.
        if (isProtectedAdmin && role !== 'admin') {
          return res.status(400).json({
            error: 'Не можна змінити роль головного адміністратора. Спершу задайте іншу пошту в ADMIN_EMAIL.',
          });
        }
        patch.role = role as StoredRole;
      }

      if (typeof disabled === 'boolean') {
        if (isProtectedAdmin && disabled) {
          return res.status(400).json({ error: 'Не можна заблокувати головного адміністратора.' });
        }
        patch.disabled = disabled;
      }

      if (typeof name === 'string' && name.trim()) patch.name = name.trim();

      if (patch.role !== user.role && (patch.role === 'furniture_designer' || user.role === 'furniture_designer')) {
        // Canonical grant/revocation must succeed before persisting the local role.
        await setSharedFurnitureRole(user, patch.role === 'furniture_designer');
      }
      await saveUser(patch);
      // Зміна ролі чи блокування має діяти негайно, а не після
      // закінчення сесії — тож виганяємо користувача з усіх пристроїв.
      if (patch.role !== user.role || patch.disabled !== user.disabled) {
        await deleteSessionsForUser(user.id);
      }

      res.json({ user: publicUser(patch) });
    } catch (err) {
      console.error('[admin] patch user:', err);
      res.status(500).json({ error: 'Не вдалося оновити користувача.' });
    }
  });

  app.delete('/api/admin/users/:id', requireAdmin, async (req, res) => {
    const user = await findUserById(req.params.id);
    if (!user) return res.status(404).json({ error: 'Користувача не знайдено.' });
    if (user.email.toLowerCase() === ADMIN_EMAIL) {
      return res.status(400).json({ error: 'Не можна видалити головного адміністратора.' });
    }
    await deleteUser(user.id);
    res.json({ ok: true });
  });

  /** Створення користувача руками адміністратора (без запрошень поштою). */
  app.post('/api/admin/users', requireAdmin, async (req, res) => {
    try {
      const { email, name, role } = req.body || {};
      if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
        return res.status(400).json({ error: 'Вкажіть коректну пошту.' });
      }
      const normalized = email.trim().toLowerCase();
      if (await findUserByEmail(normalized)) {
        return res.status(409).json({ error: 'Такий користувач уже існує.' });
      }
      if (role && !ALL_ROLES.includes(role)) {
        return res.status(400).json({ error: `Невідома роль «${role}».` });
      }

      const user = {
        id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        email: normalized,
        name: (typeof name === 'string' && name.trim()) || normalized.split('@')[0],
        role: (normalized === ADMIN_EMAIL ? 'admin' : role || 'reader') as StoredRole,
        createdAt: new Date().toISOString(),
      };
      await saveUser(user);
      res.json({
        user: publicUser(user),
        note: 'Користувач створений без пароля — увійти зможе через Google або після скидання пароля.',
      });
    } catch (err) {
      console.error('[admin] create user:', err);
      res.status(500).json({ error: 'Не вдалося створити користувача.' });
    }
  });

  // ---------------------------------------------------------------------
  // CRM: сегменти користувачів + чат підтримки
  // ---------------------------------------------------------------------

  /**
   * Один рядок на користувача з обчисленими сегментами для CRM-таблиці
   * адмінки: створив книгу/курс, почав і не опублікував, опублікував,
   * лише зареєструвався, писав у чат підтримки — плюс контакти й стан
   * власного треду підтримки (щоб відкрити переписку прямо з рядка).
   *
   * Важливе обмеження моделі даних (свідоме рішення, не недогляд): у книг
   * НЕМАЄ локального поля статусу — публікація книги йде напряму через
   * адмінський міст до вітрини (marketplaceBridge.ts), минаючи чергу
   * модерації, тож «книгу опубліковано» тут відстежити неможливо. Сегмент
   * «опубліковано» тому враховує лише курси (у яких status дійсно є —
   * server/courseStore.ts, CourseStatus). Наявність книги без відомого
   * статусу зараховується в «почав і не опублікував» — це найчастіший
   * реальний стан автора книги в Студії.
   */
  // CRM бачить і менеджер сайту (requireSupportAgent) — щоб відповідати в чаті
  // підтримки треба знати, з ким розмовляєш; фінансові/рольові маршрути нижче
  // лишаються requireAdmin.
  app.get('/api/admin/crm/users', requireSupportAgent, async (_req, res) => {
    try {
      const [users, books, courses, threads] = await Promise.all([
        listUsers(),
        listBooks(),
        Promise.resolve(listAllCourses()),
        listAllSupportThreads(),
      ]);

      const booksByOwner = new Map<string, number>();
      for (const b of books) {
        if (!b.ownerId) continue;
        booksByOwner.set(b.ownerId, (booksByOwner.get(b.ownerId) || 0) + 1);
      }

      const coursesByOwner = new Map<string, { total: number; published: number }>();
      for (const c of courses) {
        const row = coursesByOwner.get(c.ownerId) || { total: 0, published: 0 };
        row.total += 1;
        if (c.status === 'published') row.published += 1;
        coursesByOwner.set(c.ownerId, row);
      }

      const threadByUser = new Map(threads.map((t) => [t.userId, t]));

      const rows = users.map((u) => {
        const booksCount = booksByOwner.get(u.id) || 0;
        const courseStats = coursesByOwner.get(u.id) || { total: 0, published: 0 };
        const thread = threadByUser.get(u.id);
        const usedSupportChat = !!thread && thread.messageCount > 0;

        const createdBook = booksCount > 0;
        const createdCourse = courseStats.total > 0;
        const published = courseStats.published > 0;
        // «Почав, не опублікував» — будь-яка книга (статус невідомий, див.
        // коментар вище) або курс, що ще не дійшов до published.
        const inProgressNotPublished =
          createdBook || (createdCourse && courseStats.total > courseStats.published);
        const registeredOnly = !createdBook && !createdCourse && !usedSupportChat;

        return {
          ...publicUser(u),
          isProtectedAdmin: u.email.toLowerCase() === ADMIN_EMAIL,
          segments: {
            createdBook,
            createdCourse,
            inProgressNotPublished,
            published,
            registeredOnly,
            usedSupportChat,
          },
          stats: {
            booksCount,
            coursesCount: courseStats.total,
            coursesPublished: courseStats.published,
          },
          support: thread
            ? {
                threadId: thread.id,
                status: thread.status,
                messageCount: thread.messageCount,
                unreadByAdmin: thread.unreadByAdmin,
                lastMessageAt: thread.lastMessageAt,
                lastMessagePreview: thread.lastMessagePreview,
              }
            : null,
        };
      });

      res.json({ users: rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt)) });
    } catch (err) {
      console.error('[admin] crm users:', err);
      res.status(500).json({ error: 'Не вдалося завантажити CRM.' });
    }
  });

  // ---------------------------------------------------------------------
  // Податковий режим і ціни підписок
  // ---------------------------------------------------------------------

  function taxPricingPayload() {
    const active = getActiveTaxRegime();
    return {
      active: active.id,
      targetMarginPercent: getPricingConfig().targetMarginPercent,
      fxUahPerUsd: getPricingConfig().fxUahPerUsd,
      regimes: TAX_REGIME_IDS.map((id) => {
        const regime = TAX_REGIMES[id];
        return {
          ...regime,
          prices: PLAN_ORDER.filter((p) => p !== 'free').map((planId) => {
            const gross = monthlyPriceUah(regime, planId);
            return { plan: planId, nameUk: PLANS[planId].nameUk, credits: PLANS[planId].aiCredits, ...priceBreakdown(regime, planId, gross) };
          }),
        };
      }),
    };
  }

  function creditsOverview() {
    const images = imageCostTable();
    const videos = videoCostTable();
    const photo = images.find((r) => r.key.includes('nano-banana-2') && r.size === '1K') || images[0];
    const video = videos.find((r) => r.engineId === 'leonardo-kling2-5') || videos[0];
    return {
      config: getPricingConfig(),
      defaults: DEFAULT_PRICING_CONFIG,
      /** Тариф Jev, що діє зараз (балів за 1 млн токенів): фіксований або за собівартістю. */
      jevEffective: jevCreditsPerMillionTokens(),
      taxPricing: taxPricingPayload(),
      plans: PLAN_ORDER.map((id) => ({
        id,
        nameUk: PLANS[id].nameUk,
        credits: PLANS[id].aiCredits,
        priceMonthlyUah: PLANS[id].priceMonthlyUah,
        priceAnnualUah: PLANS[id].priceAnnualUah,
        textBudgetUah: id === 'free' ? null : getPricingConfig().textBudgetUah,
      })),
      images,
      videos,
      providerPriceReview: providerPricingReview(),
      examples: { photo: photo || null, video: video || null },
      walletAvailable: isAvailable(),
    };
  }

  // ── Публікації у вітрину (журнал #554) ───────────────────────────────────────────────────────────
  // Читання журналу: що, якою версією і коли поїхало у вітрину, і що відповів міст.
  // Невдалі спроби тут теж видно — саме вони відповідають на «публікували, а нічого не з'явилось».

  app.get('/api/admin/storefront-publications', requireAdmin, (req, res) => {
    const kind = String(req.query.kind ?? '');
    const status = String(req.query.status ?? '');
    const publications = listPublications({
      kind: kind === 'book' || kind === 'course' || kind === 'product' || kind === 'instruction' ? kind : undefined,
      sourceId: req.query.sourceId ? String(req.query.sourceId) : undefined,
      status: status === 'ok' || status === 'failed' ? status : undefined,
      limit: Number(req.query.limit) || 200,
    });
    res.json({ publications });
  });

  // ── Реферальні посилання зі знижкою (запит власника 14.11.2026) ───────────────────────────────────
  //
  // Знижку рахує й гасить ВІТРИНА, за промокодом у кошику. Студія лише створює код через міст і
  // складає посилання з ним. Власного обліку знижок тут немає свідомо: гроші рахують в одному місці,
  // інакше два лічильники погашень розійдуться першого ж дня.
  //
  // Нуль відсотків — не знижка, а просто мітка джерела: тоді код не створюється взагалі, і
  // посилання йде з `?ref=`, який вітрина вже вміє (запрошення). Створювати промокод «−0%» означало б
  // засмічувати перелік кодами, що нічого не роблять.

  app.get('/api/admin/referral-links', requireAdmin, async (_req, res) => {
    try {
      const [codes, publications] = await Promise.all([
        listBridgePromoCodes(),
        Promise.resolve(listPublications({ status: 'ok', limit: 200 })),
      ]);
      // Куди вести посилання: лише те, що справді лежить у вітрині (журнал публікацій #554).
      const listings = publications
        .filter((p) => p.slug)
        .map((p) => ({ slug: p.slug as string, title: p.title, kind: p.kind, at: p.at }))
        .filter((item, i, all) => all.findIndex((x) => x.slug === item.slug) === i);
      res.json({ codes, listings, storefrontUrl: storefrontOrigin() });
    } catch (err) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 503;
      res.status(status).json({ error: String((err as Error).message) });
    }
  });

  app.post('/api/admin/referral-links', requireAdmin, async (req, res) => {
    try {
      // Саме `typeof`, а не `Number(...)`: `null` (так JSON везе NaN) і порожній рядок
      // перетворюються на 0, і «зіпсоване поле» тихо ставало б посиланням без знижки.
      const rawPercent = req.body?.percent;
      const percent = typeof rawPercent === 'number' ? rawPercent : typeof rawPercent === 'string' && rawPercent.trim() ? Number(rawPercent) : Number.NaN;
      if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
        return res.status(400).json({ error: 'Знижка — ціле число від 0 до 100 відсотків.' });
      }
      const slug = String(req.body?.slug ?? '').trim();
      if (!slug) return res.status(400).json({ error: 'Оберіть товар вітрини, на який веде посилання.' });
      const label = String(req.body?.label ?? '').trim().slice(0, 40);
      const code = String(req.body?.code ?? '').trim().toUpperCase() || referralCode(label);
      if (!/^[A-Z0-9-]{3,32}$/.test(code)) {
        return res.status(400).json({ error: 'Код — 3–32 символи: великі латинські літери, цифри або дефіс.' });
      }
      const maxRedemptions = Number(req.body?.maxRedemptions) || null;
      const expiresAt = String(req.body?.expiresAt ?? '').trim() || null;

      const base = `${storefrontOrigin()}/catalog/${encodeURIComponent(slug)}`;
      if (percent === 0) {
        return res.json({
          percent,
          code: null,
          url: `${base}?ref=${encodeURIComponent(code)}`,
          note: 'Знижки немає: посилання лише позначає джерело переходу.',
        });
      }

      const created = await createBridgePromoCode({
        code,
        percent,
        maxRedemptions: maxRedemptions && maxRedemptions > 0 ? maxRedemptions : null,
        expiresAt,
      });
      res.json({
        percent,
        code: created.code,
        promoCode: created,
        url: `${base}?promo=${encodeURIComponent(created.code)}&ref=${encodeURIComponent(created.code)}`,
      });
    } catch (err) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 503;
      res.status(status).json({ error: String((err as Error).message) });
    }
  });

  // ── Копії бази (журнал #538) ───────────────────────────────────────────────────────────────────────
  // Знімок на томі захищає від пошкодження бази; від втрати тому — лише завантаження поза нього.

  app.get('/api/admin/db-backups', requireAdmin, (_req, res) => {
    res.json(backupStatus());
  });

  app.post('/api/admin/db-backups', requireAdmin, (req, res) => {
    const r = createBackup(backupConfig());
    if (!r.ok) {
      console.warn(`[dbBackup] ручна копія не вдалась (${r.reason}) — ${String((req.principal as any)?.email ?? '')}`);
      return res.status(r.reason === 'no_space' ? 507 : r.reason === 'no_db' ? 503 : 500).json({ error: r.message, reason: r.reason });
    }
    console.log(`[dbBackup] ручна копія ${r.file!.name} — ${String((req.principal as any)?.email ?? '')}`);
    res.status(201).json({ file: r.file, pruned: r.pruned, status: backupStatus() });
  });

  /** Свіжий знімок бази, стиснутий gzip. Містить усі дані Studio (облікові записи, токени) — лише для адміна. */
  app.get('/api/admin/db-backup/download', requireAdmin, (req, res) => {
    const snap = createDownloadSnapshot();
    if (!snap.ok) return res.status(503).json({ error: snap.message });
    console.log(`[dbBackup] завантаження знімка ${snap.name} — ${String((req.principal as any)?.email ?? '')}`);
    res.setHeader('Content-Type', 'application/gzip');
    res.setHeader('Content-Disposition', `attachment; filename="${snap.name}.gz"`);
    res.setHeader('Cache-Control', 'no-store');
    pipeline(fs.createReadStream(snap.path!), createGzip(), res, (err) => {
      snap.cleanup!();
      if (err) console.warn('[dbBackup] завантаження перервано:', String(err.message ?? err).slice(0, 200));
    });
  });

  const adminWallet = () => (isAvailable() ? new CreditWallet(getDb() as any) : null);

  app.get('/api/admin/credits/overview', requireAdmin, (_req, res) => {
    res.json(creditsOverview());
  });

  app.get('/api/admin/credits/constructor-renders', requireAdmin, async (_req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json(await constructorRenderReport());
    } catch {
      res.status(503).json({ error: 'Не вдалося завантажити ціни фоторендерів.' });
    }
  });

  app.put('/api/admin/credits/constructor-renders/pricing', requireAdmin, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json(await saveProviderImagePricing(req.body, req.principal!.id));
    } catch (error) {
      if (error instanceof ProviderImagePricingError)
        return res.status(error.status).json({ error: error.message });
      res.status(503).json({ error: 'Не вдалося зберегти тариф провайдера.' });
    }
  });

  /** Зміна параметрів: ціни підписок, пакети балів, ліміт тексту й формула списання оновлюються разом. */
  app.put('/api/admin/credits/config', requireAdmin, async (req, res) => {
    try {
      await updatePricingConfig(req.body || {});
      res.json(creditsOverview());
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Некоректні параметри.' });
    }
  });

  app.get('/api/admin/credits/users', requireAdmin, async (_req, res) => {
    const wallet = adminWallet();
    const balances = new Map((wallet?.listAccounts() || []).map((b) => [b.userId, b]));
    const users = await listUsers();
    const rows = await Promise.all(
      users.map(async (u) => {
        const sub = await resolveSubscription(u.id);
        const b = balances.get(u.id);
        return {
          id: u.id,
          email: u.email,
          name: u.name,
          role: u.role,
          plan: sub.plan,
          cycle: sub.billingCycle,
          periodEnd: sub.currentPeriodEnd,
          available: b?.available ?? null,
          reserved: b?.reserved ?? null,
        };
      })
    );
    res.json({ users: rows, walletAvailable: !!wallet });
  });

  app.get('/api/admin/credits/users/:id/ledger', requireAdmin, (req, res) => {
    const wallet = adminWallet();
    if (!wallet) return res.status(503).json({ error: 'Гаманець недоступний (потрібне SQLite-сховище).' });
    res.json({ ledger: wallet.listLedger(String(req.params.id), 200) });
  });

  app.post('/api/admin/credits/users/:id/adjust', requireAdmin, async (req, res) => {
    const wallet = adminWallet();
    if (!wallet) return res.status(503).json({ error: 'Гаманець недоступний (потрібне SQLite-сховище).' });
    const userId = String(req.params.id);
    try {
      await syncCredits(userId); // щоб коригування лягло поверх нарахованого пакета
      const balance = wallet.adjust(userId, Number(req.body?.delta), String(req.body?.reason || ''), String(req.principal?.email || 'admin'));
      res.json({ balance });
    } catch (err: any) {
      res.status(err instanceof WalletError ? 400 : 500).json({ error: err?.message || 'Не вдалося змінити баланс.', code: err?.code });
    }
  });

  /** Призначення тарифу вручну; бали нараховуються за тією ж логікою, що й після оплати. */
  app.post('/api/admin/credits/users/:id/plan', requireAdmin, async (req, res) => {
    const userId = String(req.params.id);
    const { plan, cycle } = req.body || {};
    if (!(PLAN_ORDER as string[]).includes(plan)) return res.status(400).json({ error: 'Невідомий тариф.' });
    const billing = cycle === 'annual' ? 'annual' : 'monthly';
    try {
      if (plan === 'free') {
        const now = new Date().toISOString();
        await upsertSubscription({
          userId, plan: 'free', billingCycle: 'monthly', status: 'active',
          currentPeriodStart: now, currentPeriodEnd: now, createdAt: now, updatedAt: now,
        });
      } else {
        await activateSubscription(userId, plan as PlanId, billing, 'admin', `admin:${req.principal?.email || 'admin'}`);
      }
      const balance = isAvailable() ? await syncCredits(userId) : null;
      res.json({ ok: true, balance });
    } catch (err: any) {
      res.status(500).json({ error: err?.message || 'Не вдалося призначити тариф.' });
    }
  });

  app.post('/api/admin/credits/users/:id/gift', requireAdmin, async (req, res) => {
    const { plan, cycle } = req.body || {};
    if (!(PLAN_ORDER as string[]).includes(plan) || plan === 'free') {
      return res.status(400).json({ error: 'Оберіть платний тариф для подарунка.' });
    }
    if (cycle !== 'monthly' && cycle !== 'annual') {
      return res.status(400).json({ error: 'Оберіть місяць або рік.' });
    }
    try {
      const user = await findUserById(String(req.params.id));
      if (!user || user.disabled || !user.email) {
        return res.status(404).json({ error: 'Чинний акаунт отримувача не знайдено.' });
      }
      const gift = await issueSubscriptionGift({
        userId: user.id, email: user.email, adminId: req.principal!.id,
        plan: plan as Exclude<PlanId, 'free'>, cycle,
      });
      res.set('Cache-Control', 'no-store').status(201).json(gift);
    } catch (error) {
      if (error instanceof SubscriptionGiftError) {
        return res.status(error.status).json({ error: error.message });
      }
      res.status(500).json({ error: 'Не вдалося створити сертифікат.' });
    }
  });

  app.get('/api/admin/tax-regime', requireAdmin, (_req, res) => {
    res.json(taxPricingPayload());
  });

  app.put('/api/admin/tax-regime', requireAdmin, async (req, res) => {
    const { regime } = req.body || {};
    if (!isTaxRegimeId(regime)) {
      return res.status(400).json({ error: 'Невідомий податковий режим.' });
    }
    await setTaxRegime(regime);
    res.json(taxPricingPayload());
  });

  // ---------------------------------------------------------------------
  // Матриця прав
  // ---------------------------------------------------------------------

  app.get('/api/admin/roles', requireAdmin, async (_req, res) => {
    const overrides = await getRoleOverrides();
    const roles = await Promise.all(
      ALL_ROLES.map(async (role) => ({
        role,
        defaults: BASE_SERVER_PERMISSIONS[role],
        overrides: overrides[role] || {},
        effective: await effectivePermissions(role),
      }))
    );
    res.json({ roles, permissionKeys: Object.keys(BASE_SERVER_PERMISSIONS.admin) });
  });

  app.patch('/api/admin/roles/:role', requireAdmin, async (req, res) => {
    const role = req.params.role as StoredRole;
    if (!ALL_ROLES.includes(role)) {
      return res.status(400).json({ error: `Невідома роль «${role}».` });
    }
    if (role === 'admin') {
      return res.status(400).json({
        error: 'Права адміністратора незмінні — інакше можна забрати доступ у самого себе.',
      });
    }

    const permissions = req.body?.permissions;
    if (!permissions || typeof permissions !== 'object') {
      return res.status(400).json({ error: 'Очікується обʼєкт permissions.' });
    }

    const known = new Set(Object.keys(BASE_SERVER_PERMISSIONS.admin));
    const clean: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(permissions)) {
      if (known.has(key) && typeof value === 'boolean') clean[key] = value;
    }
    if (Object.keys(clean).length === 0) {
      return res.status(400).json({ error: 'Жодного відомого дозволу не передано.' });
    }

    await setRoleOverride(role, clean);
    res.json({ role, effective: await effectivePermissions(role) });
  });

  app.post('/api/admin/roles/:role/reset', requireAdmin, async (req, res) => {
    const role = req.params.role as StoredRole;
    if (!ALL_ROLES.includes(role)) {
      return res.status(400).json({ error: `Невідома роль «${role}».` });
    }
    await resetRoleOverrides(role);
    res.json({ role, effective: await effectivePermissions(role) });
  });

  // ---------------------------------------------------------------------
  // Витрати
  // ---------------------------------------------------------------------

  app.get('/api/admin/usage', requireAdmin, async (req, res) => {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const sinceIso = new Date(Date.now() - days * 86400_000).toISOString();
    const records = await listUsageSince(sinceIso);
    const allTimeUsd = await totalSpendUsd();

    const successful = records.filter((r) => r.success);
    const totalUsd = records.reduce((a, r) => a + r.costUsd, 0);
    const tokenFields = ['input', 'output', 'image', 'thinking', 'total'] as const;
    const nanoBanana3 = {
      requests: 0, withTokenCost: 0, costUsd: 0,
      tokens: {} as NonNullable<UsageRecord['imageTokenUsage']>,
    };
    for (const record of records) {
      if (record.engineId !== NANO_BANANA_3_ENGINE) continue;
      nanoBanana3.requests++;
      nanoBanana3.costUsd += record.costUsd;
      const tokens = record.imageTokenUsage;
      if (!tokens) continue;
      if (nanoBanana3TokenCost(tokens) !== undefined) nanoBanana3.withTokenCost++;
      for (const field of tokenFields) {
        const count = tokens[field];
        if (count !== undefined) nanoBanana3.tokens[field] = (nanoBanana3.tokens[field] ?? 0) + count;
      }
    }

    const today = new Date().toISOString().slice(0, 10);
    const todayUsd = records
      .filter((r) => r.timestamp.slice(0, 10) === today)
      .reduce((a, r) => a + r.costUsd, 0);

    res.json({
      periodDays: days,
      pricing: pricingSnapshot(),
      totals: {
        generations: records.length,
        successful: successful.length,
        failed: records.length - successful.length,
        totalUsd: Number(totalUsd.toFixed(4)),
        todayUsd: Number(todayUsd.toFixed(4)),
        averageUsd: successful.length ? Number((successful.reduce((sum, r) => sum + r.costUsd, 0) / successful.length).toFixed(4)) : 0,
        allTimeUsd: Number(allTimeUsd.toFixed(4)),
      },
      nanoBanana3,
      byEngine: summarize(records, (r) => r.engineId),
      byUser: summarize(records, (r) => r.userEmail),
      byRole: summarize(records, (r) => r.role),
      byDay: summarize(records, (r) => dayKey(r.timestamp)).sort((a, b) =>
        a.key.localeCompare(b.key)
      ),
      recent: records.slice(-50).reverse().map((record) => ({
        ...record,
        tokenBasedCost: !!record.imageTokenUsage && nanoBanana3TokenCost(record.imageTokenUsage) !== undefined,
      })),
    });
  });

  app.post('/api/admin/usage/clear', requireAdmin, async (_req, res) => {
    await clearUsage();
    res.json({ ok: true });
  });

  /** Прайс окремо — щоб калькулятор міг рахувати прогнози без журналу. */
  app.get('/api/admin/pricing', requireAdmin, (_req, res) => {
    res.json(pricingSnapshot());
  });

  // ---------------------------------------------------------------------
  // Тарифи та аналітика ШІ (вкладка адмінки, інтеграція Modul_token)
  // ---------------------------------------------------------------------

  /**
   * Прайс текстових двигунів у форматі, зручному для вкладки «Тарифи та
   * аналітика ШІ» (та сама форма, що й у Modul_token ModelPricing): ціни
   * за 1k токенів, прапорець is_active = чи налаштований відповідний ключ.
   *
   * Один рядок — ОДНА модель із CHAT_MODELS (server/chatProviders.ts), а
   * не один рядок на провайдера. Раніше тут було рівно 6 рядків (по
   * одному на gemini/gpt/claude/deepseek/groq/mistral), і різні моделі
   * ОДНОГО провайдера з різними цінами (напр. 7 моделей OpenAI — GPT-5.4
   * Mini у 40+ разів дешевший за GPT-6 Astra, або 3 моделі Claude) мовчки
   * усереднювались в один рядок під ціною типової/дефолтної моделі —
   * адміністратор не міг побачити справжню вартість конкретної моделі,
   * яку автор реально обрав для книги. `priceRateForModel()` (те саме
   * джерело, що вже живить підказку ціни в самому селекторі моделі,
   * `/api/chat/models`) тут лише перевикористано, щоб два екрани не
   * розходились у відповіді на «скільки коштує ця модель».
   */
  app.get('/api/admin/ai/pricing', requireAdmin, async (_req, res) => {
    const snapshot = pricingSnapshot();
    const pricings = CHAT_MODELS.map((m) => {
      const rate = priceRateForModel(m.engine as TextEngine, m.id);
      const contextNote = m.contextWindow ? `Контекстне вікно: ${m.contextWindow}.` : '';
      // `null` — тариф цієї моделі ще не звірено (напр. Llama 4 Scout у Groq).
      // Це саме «невідомо», а не «безкоштовно»: показуємо «—» в інтерфейсі,
      // а калькулятор таку модель пропускає, бо вигадане число гірше за його
      // відсутність — адміністратор спирався б на нього в рішеннях.
      const per1k = (v: number | null) => (v === null ? null : v / 1000);
      const note = [rate.note, contextNote].filter(Boolean).join(' ') || undefined;
      return {
        id: `pricing-model-${m.id}`,
        provider: m.provider,
        model: m.id,
        display_name: `${m.id} (${m.label})`,
        input_price_per_1k: per1k(rate.inputPerMillionUsd),
        output_price_per_1k: per1k(rate.outputPerMillionUsd),
        is_active: engineConfigured(m.engine),
        vision: m.vision,
        updated_at: snapshot.updatedAt,
        note,
      };
    });
    // Двигуни ЗОБРАЖЕНЬ у тій самій таблиці тарифів.
    //
    // Досі сюди потрапляли лише текстові. Витрати на картинки чесно
    // писались у usage_log і вже показувались у графіках нижче — але
    // тарифу, за яким їх пораховано, адмін ніде не бачив: міг звірити
    // суму, але не ціну за одиницю.
    //
    // Провайдер і доступність беруться з IMAGE_ENGINES та seedreamConfig —
    // тих самих джерел, що й /api/ai/image-engines, щоб два екрани не
    // розійшлися у відповіді на питання «чи цей двигун працює».
    const imageProviderLabel: Record<string, string> = {
      google: 'Google',
      bytedance: 'ByteDance',
    };
    const imagePricings = snapshot.images.map((img) => {
      const engine = IMAGE_ENGINES[img.engineId as keyof typeof IMAGE_ENGINES];
      // Тарифи fal стоять у прайсі під ключем МОДЕЛІ, а не двигуна:
      // одна й та сама «seedream» коштує по-різному на 4.0 і 4.5, тож
      // у IMAGE_ENGINES такого запису немає й бути не може.
      const falModel = img.engineId.startsWith('fal-ai/');
      const falActive = falModel && img.engineId === SEEDREAM_FAL_MODEL && seedreamConfig.enabled;
      const sizes = Object.entries(img.perImageUsd) as [string, number][];
      const flat = sizes.length === 1;
      return {
        id: `pricing-image-${img.engineId}`,
        provider: falModel ? 'ByteDance' : imageProviderLabel[engine?.provider ?? ''] || 'Зображення',
        model: img.modelId,
        display_name: `${img.modelId} (${img.label})`,
        // Ціна за зображення кладеться у «ціну виходу», бо саме її показує
        // таблиця; вхідної ціни в картинок немає, тож там нуль. Щоб це не
        // читалось як «за 1000 штук», одиницю пояснює note нижче.
        input_price_per_1k: 0,
        output_price_per_1k: Math.max(...sizes.map(([, v]) => v)),
        // Активний рівно той тариф, за яким платформа справді працює:
        // з двох версій fal одночасно діє лише налаштована.
        is_active: falModel
          ? falActive
          : engine?.provider === 'bytedance'
            ? seedreamConfig.enabled
            : !!geminiClient,
        updated_at: snapshot.updatedAt,
        note: flat
          ? `Ціна за ОДНЕ зображення: ${sizes[0][1]} (будь-яка роздільність)`
          : `Ціна за ОДНЕ зображення: ${sizes.map(([k, v]) => `${k} — ${v}`).join(', ')}`,
      };
    });

    // Озвучення (ElevenLabs) — платформний ключ, як і Seedream: перевіряємо
    // async platformKeyFor(), бо на відміну від зображень тут НЕМАЄ
    // серверної змінної оточення як типового шляху — лише ключ адміна.
    const elevenlabsKey = await platformKeyFor('elevenlabs');
    const narrationPricing = {
      id: 'pricing-audio-elevenlabs',
      provider: 'ElevenLabs',
      model: snapshot.narration.modelId,
      display_name: `${snapshot.narration.modelId} (${snapshot.narration.label})`,
      input_price_per_1k: 0,
      output_price_per_1k: snapshot.narration.perThousandCharsUsd,
      is_active: !!elevenlabsKey || !!process.env.ELEVENLABS_API_KEY,
      updated_at: snapshot.updatedAt,
      note: `Ціна за 1000 СИМВОЛІВ тексту (не зображень і не токенів): ${snapshot.narration.perThousandCharsUsd}. Доступно тарифам Pro/Ultra.`,
    };

    res.json({
      updatedAt: snapshot.updatedAt,
      currency: 'USD',
      pricings: [...pricings, ...imagePricings, narrationPricing],
    });
  });

  /**
   * Аналітика для вкладки «Тарифи та аналітика ШІ»: токени й витрати по
   * днях (7 днів), розподіл витрат за моделями, список сесій для
   * CSV-експорту. Джерела — chat_sessions / chat_messages (для точних
   * токенів чату) і usage_log (для ПОВНОЇ картини витрат — редагування
   * тексту, персонажі, ілюстрації, обкладинки, KDP-форматування,
   * тренування тощо, не лише чат).
   *
   * До виправлення (grill-me сесія, 2026-08-23) velocity_7d і
   * cost_distribution рахувались ВИКЛЮЧНО з chat_sessions/chat_messages —
   * будь-яка нечат AI-витрата була тут невидимою, хоча коректно писалась
   * у usage_log і показувалась іншою адмінською вкладкою (/api/admin/usage).
   * Токени Nano Banana 3 надходять із метаданих провайдера в usage_log.
   * Відомі витрати враховуються незалежно від наявності лічильників.
   */
  app.get('/api/admin/ai/analytics', requireAdmin, async (_req, res) => {
    const [sessions, messages, usage] = await Promise.all([
      listAllChatSessions(),
      listAllChatMessages(),
      listUsageSince(new Date(Date.now() - 30 * 86400_000).toISOString()),
    ]);

    const modelOf = new Map(sessions.map((s) => [s.id, s.modelId]));
    const dayKey = (iso: string) => iso.slice(0, 10);
    const recordedUsage = usage.filter((r) => r.success || r.imageTokenUsage);
    // Нечат-витрати — усе, що НЕ пішло через чат-сесії (щоб не рахувати
    // чат двічі: він уже точно врахований через chat_messages нижче).
    const nonChatUsage = recordedUsage.filter((r) => r.context !== CHAT_USAGE_CONTEXT);

    // Останні 7 днів — токени й вартість по репліках асистента (чат) +
    // вартість решти AI-викликів продукту з usage_log за той самий день.
    const velocity: { day: string; tokens: number; cost: number; isPeak?: boolean }[] = [];
    for (let i = 6; i >= 0; i--) {
      const key = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
      const dayMsgs = messages.filter((m) => m.role === 'assistant' && dayKey(m.createdAt) === key);
      const dayUsage = nonChatUsage.filter((r) => dayKey(r.timestamp) === key);
      const tokens = dayMsgs.reduce((s, m) => s + m.inputTokens + m.outputTokens, 0)
        + dayUsage.reduce((s, r) => s + (r.imageTokenUsage?.total ?? 0), 0);
      const chatCost = dayMsgs.reduce((s, m) => s + (m.costUsd || 0), 0);
      const otherCost = dayUsage.reduce((s, r) => s + r.costUsd, 0);
      velocity.push({ day: key, tokens, cost: chatCost + otherCost });
    }
    const maxTokens = Math.max(...velocity.map((v) => v.tokens), 1);
    velocity.forEach((v) => {
      v.isPeak = v.tokens > 0 && v.tokens === maxTokens;
    });

    // Розподіл витрат за моделями: спершу чат (модель береться з сесії
    // репліки, токени точні), потім усі решта AI-інструментів продукту з
    // usage_log за model_id і токенами, які повернув провайдер.
    const byModel = new Map<string, { cost: number; tokens: number }>();
    let totalTokens = 0;
    let totalCost = 0;
    for (const m of messages) {
      if (m.role !== 'assistant') continue;
      const model = modelOf.get(m.sessionId) || 'невідомо';
      const row = byModel.get(model) || { cost: 0, tokens: 0 };
      row.cost += m.costUsd || 0;
      row.tokens += m.inputTokens + m.outputTokens;
      byModel.set(model, row);
      totalTokens += m.inputTokens + m.outputTokens;
      totalCost += m.costUsd || 0;
    }
    for (const r of nonChatUsage) {
      const model = r.modelId || r.engineId || 'невідомо';
      const row = byModel.get(model) || { cost: 0, tokens: 0 };
      row.cost += r.costUsd;
      const tokens = r.imageTokenUsage?.total ?? 0;
      row.tokens += tokens;
      byModel.set(model, row);
      totalTokens += tokens;
      totalCost += r.costUsd;
    }
    const costDistribution = [...byModel.entries()]
      .map(([model, v]) => ({
        model,
        cost: v.cost,
        tokens: v.tokens,
        percentage: totalCost > 0 ? (v.cost / totalCost) * 100 : 0,
      }))
      .sort((a, b) => b.cost - a.cost);

    // Рівень помилок — частка невдалих звернень чату в журналі за 30 днів.
    const chatUsage = usage.filter((r) => r.kind === 'text' && r.context === CHAT_USAGE_CONTEXT);
    const failed = chatUsage.filter((r) => !r.success).length;
    const errorRate = chatUsage.length > 0 ? (failed / chatUsage.length) * 100 : 0;

    const activeSessions = sessions.length;
    const sessionList = sessions.map((s) => ({
      id: s.id,
      title: s.title,
      status: s.messageCount > 0 ? 'active' : 'idle',
      model: s.modelId,
      created_at: s.createdAt,
      updated_at: s.updatedAt,
      total_input_tokens: s.totalInputTokens,
      total_output_tokens: s.totalOutputTokens,
      total_tokens: s.totalInputTokens + s.totalOutputTokens,
      total_cost: s.totalCostUsd,
    }));

    res.json({
      analytics: {
        total_cost: totalCost,
        total_tokens: totalTokens,
        active_sessions_count: activeSessions,
        avg_cost_per_session: activeSessions ? totalCost / activeSessions : 0,
        cache_hit_rate: 0,
        avg_latency_ms: 0,
        error_rate: errorRate,
        velocity_7d: velocity,
        cost_distribution: costDistribution,
      },
      sessions: sessionList,
      models: CHAT_MODELS,
    });
  });

  /**
   * Створює тестову чат-сесію під обліковим записом самого адміна — щоб
   * перевірити модель/тарифи прямо з вкладки «Тарифи та аналітика ШІ», без
   * переходу у звичайний чат письменника. Той самий конструктор сесії, що в
   * POST /api/chat/sessions (server/chatRoutes.ts).
   */
  app.post('/api/admin/chat/sessions', requireAdmin, async (req, res) => {
    try {
      const principal = req.principal!;
      const now = new Date().toISOString();
      const requestedModel = typeof req.body?.modelId === 'string' ? req.body.modelId.trim() : '';
      // `normalizeModelId` — те саме перекладання старого імені, що в
      // POST /api/chat/sessions: `deepseek-chat` більше не приймається
      // провайдером, тож у сесії має лягти ЖИВЕ ім'я (LEGACY_MODEL_ALIASES),
      // а невідома модель — як і раніше — падає на першу зі списку.
      const wanted = normalizeModelId(requestedModel);
      const modelId = CHAT_MODELS.some((m) => m.id === wanted) ? wanted : CHAT_MODELS[0].id;
      const session = {
        id: `chat-admin-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        userId: principal.id as string,
        title: 'Тестова сесія (адмін)',
        modelId,
        totalInputTokens: 0,
        totalOutputTokens: 0,
        totalCostUsd: 0,
        messageCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      await createChatSession(session);
      res.status(201).json({ session });
    } catch (err) {
      console.error('[admin] create chat session:', err);
      res.status(500).json({ error: 'Не вдалося створити тестову сесію.' });
    }
  });

  /** Видаляє будь-яку чат-сесію (модерація) — доступно лише адміну. */
  app.delete('/api/admin/chat/sessions/:id', requireAdmin, async (req, res) => {
    try {
      const deleted = await deleteChatSession(req.params.id);
      if (!deleted) return res.status(404).json({ error: 'Сесію не знайдено.' });
      res.json({ ok: true });
    } catch (err) {
      console.error('[admin] delete chat session:', err);
      res.status(500).json({ error: 'Не вдалося видалити сесію.' });
    }
  });

  // ---------------------------------------------------------------------
  // Бізнес-аналітика: дохід від підписок проти витрат на ШІ-генерацію
  // ---------------------------------------------------------------------

  /**
   * Порівняння надходжень (LiqPay + PayPal) і собівартості генерацій
   * (зображення + текст, усі двигуни) для бізнес-плану просування сайту.
   *
   * Дохід рахується в гривні (канонічна ціна плану — revenueUahForPayment),
   * витрати — у доларах (server/pricing.ts, як і раніше в /api/admin/usage).
   * Щоб звести їх в один валовий маржинал, дохід додатково конвертується
   * в долари за PAYPAL_UAH_TO_USD_RATE — це те саме орієнтовне наближення,
   * що й для самих платежів PayPal, а не курс НБУ в реальному часі.
   */
  app.get('/api/admin/revenue', requireAdmin, async (req, res) => {
    const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
    const sinceIso = new Date(Date.now() - days * 86400_000).toISOString();

    const [payments, usageRecords, activeSubs] = await Promise.all([
      listPaymentsSince(sinceIso),
      listUsageSince(sinceIso),
      listActiveSubscriptions(),
    ]);

    const paidPayments = payments.filter((p) => p.status === 'paid');
    const successfulUsage = usageRecords.filter((r) => r.success || r.costUsd > 0);
    const imageUsage = successfulUsage.filter((r) => r.kind === 'image');
    const textUsage = successfulUsage.filter((r) => r.kind === 'text');

    const rate = paypalConfig.uahToUsdRate;

    const totalRevenueUah = paidPayments.reduce((sum, p) => sum + revenueUahForPayment(p), 0);
    const totalImageCostUsd = imageUsage.reduce((sum, r) => sum + r.costUsd, 0);
    const totalTextCostUsd = textUsage.reduce((sum, r) => sum + r.costUsd, 0);
    const totalCostUsd = totalImageCostUsd + totalTextCostUsd;
    const totalRevenueUsd = totalRevenueUah * rate;
    const grossMarginUsd = totalRevenueUsd - totalCostUsd;
    const grossMarginPct = totalRevenueUsd > 0 ? Number(((grossMarginUsd / totalRevenueUsd) * 100).toFixed(1)) : null;

    // MRR — на основі активних підписок просто зараз, незалежно від periodDays.
    const mrrUah = activeSubs.reduce(
      (sum, s) => sum + monthlyEquivalentUah(s.plan as PlanId, s.billingCycle),
      0
    );

    // Дохід і витрати за днями — два ряди, зручні для одного лінійного графіка.
    const revenueByDayMap = new Map<string, number>();
    for (const p of paidPayments) {
      const key = dayKey(p.updatedAt || p.createdAt);
      revenueByDayMap.set(key, (revenueByDayMap.get(key) || 0) + revenueUahForPayment(p));
    }
    const costByDayMap = new Map<string, { imageUsd: number; textUsd: number }>();
    for (const r of successfulUsage) {
      const key = dayKey(r.timestamp);
      const row = costByDayMap.get(key) || { imageUsd: 0, textUsd: 0 };
      if (r.kind === 'image') row.imageUsd += r.costUsd;
      else row.textUsd += r.costUsd;
      costByDayMap.set(key, row);
    }
    const allDays = new Set<string>([...revenueByDayMap.keys(), ...costByDayMap.keys()]);
    const byDay = [...allDays]
      .sort()
      .map((key) => {
        const cost = costByDayMap.get(key) || { imageUsd: 0, textUsd: 0 };
        const revenueUah = revenueByDayMap.get(key) || 0;
        return {
          day: key,
          revenueUah: Number(revenueUah.toFixed(2)),
          revenueUsd: Number((revenueUah * rate).toFixed(4)),
          imageCostUsd: Number(cost.imageUsd.toFixed(4)),
          textCostUsd: Number(cost.textUsd.toFixed(4)),
          totalCostUsd: Number((cost.imageUsd + cost.textUsd).toFixed(4)),
        };
      });

    // Дохід за планами — скільки саме приносить кожен тариф.
    const revenueByPlanMap = new Map<string, { plan: string; nameUk: string; revenueUah: number; count: number }>();
    for (const p of paidPayments) {
      const def = PLANS[p.plan as PlanId];
      const row = revenueByPlanMap.get(p.plan) || { plan: p.plan, nameUk: def?.nameUk || p.plan, revenueUah: 0, count: 0 };
      row.revenueUah += revenueUahForPayment(p);
      row.count += 1;
      revenueByPlanMap.set(p.plan, row);
    }
    const revenueByPlan = [...revenueByPlanMap.values()]
      .map((r) => ({ ...r, revenueUah: Number(r.revenueUah.toFixed(2)) }))
      .sort((a, b) => b.revenueUah - a.revenueUah);

    // Активні підписники за планами (включно з тими, хто на free — рахуємо
    // окремо, бо для free записів у subscriptions зазвичай нема).
    const subscribersByPlanMap = new Map<string, number>();
    for (const s of activeSubs) {
      subscribersByPlanMap.set(s.plan, (subscribersByPlanMap.get(s.plan) || 0) + 1);
    }
    const activeSubscribersByPlan = PLAN_ORDER.filter((p) => p !== 'free').map((plan) => ({
      plan,
      nameUk: PLANS[plan].nameUk,
      count: subscribersByPlanMap.get(plan) || 0,
    }));

    // Собівартість ШІ за двигуном (усередині image/text) — щоб бачити, чи
    // GPT дорожчий за Gemini для того самого обсягу тексту.
    const costByEngine = summarize(successfulUsage, (r) => `${r.kind}:${r.engineId}`).map((row) => {
      const [kind, engineId] = row.key.split(':');
      return { kind, engineId, costUsd: Number(row.costUsd.toFixed(4)), count: row.count };
    });

    res.json({
      periodDays: days,
      exchangeRate: { uahToUsd: rate, note: 'Орієнтовний курс PAYPAL_UAH_TO_USD_RATE — не курс НБУ в реальному часі.' },
      totals: {
        revenueUah: Number(totalRevenueUah.toFixed(2)),
        revenueUsd: Number(totalRevenueUsd.toFixed(2)),
        imageCostUsd: Number(totalImageCostUsd.toFixed(4)),
        textCostUsd: Number(totalTextCostUsd.toFixed(4)),
        totalCostUsd: Number(totalCostUsd.toFixed(4)),
        grossMarginUsd: Number(grossMarginUsd.toFixed(2)),
        grossMarginPct,
        paidPaymentsCount: paidPayments.length,
        mrrUah: Number(mrrUah.toFixed(2)),
        activeSubscribersCount: activeSubs.length,
      },
      byDay,
      revenueByPlan,
      activeSubscribersByPlan,
      costByEngine,
    });
  });

  // ---------------------------------------------------------------------
  // Міст до вітрини Fusion Lab
  // ---------------------------------------------------------------------

  /**
   * Адреса API маркетплейсу і спільний ключ мосту. Живуть у БД, а не в
   * змінних оточення, щоб власник міняв їх з адмінпанелі без передеплою.
   * Назовні ключ ніколи не віддається — лише факт наявності й відбиток.
   */
  app.get('/api/admin/marketplace-bridge', requireAdmin, async (_req, res) => {
    res.json(await readBridgeSettingsView());
  });

  app.put('/api/admin/marketplace-bridge', requireAdmin, async (req, res) => {
    const { url, key } = req.body || {};
    try {
      res.json(await saveBridgeSettings({ url, key }));
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 500;
      res.status(status).json({ error: err?.message || 'Не вдалося зберегти налаштування мосту.', kind: err?.kind });
    }
  });

  /**
   * Перевірка зв'язку. Перевіряє САМЕ КЛЮЧ, а не лише доступність адреси:
   * після /health робиться проба DELETE неіснуючого лістинга, де 404 —
   * доказ прийнятого ключа, а 401 — доказ розбіжності. Деталі й обґрунтування
   * вибору методу — у коментарі до testBridgeConnection.
   */
  app.post('/api/admin/marketplace-bridge/test', requireAdmin, async (_req, res) => {
    try {
      const result = await testBridgeConnection();
      res.json({
        ok: result.tone === 'ok',
        tone: result.tone,
        message: result.messageUk,
        keyAccepted: result.keyAccepted,
        status: result.probeStatus ?? result.healthStatus,
        body: result.healthBody,
      });
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 502;
      res.status(status).json({ error: err?.message || 'Маркетплейс не відповідає.', kind: err?.kind || 'unreachable' });
    }
  });

  /**
   * Публікація книги у вітрину. Два формати — два лістинги: у маркетплейсі
   * одна ціна на лістинг, тож друкована й електронна версії живуть як
   * сусідні товари, повʼязані спільним bookId у externalId.
   */
  /**
   * Прогін усього конвеєра однією кнопкою: Студія → міст → каталог.
   * Тіло формує сервер, а не інтерфейс, щоб публікація і зняття говорили про
   * один і той самий externalId. Ціна символічна (1 грн): лістинг має бути
   * справжнім товаром, інакше перевірка не пройшла б валідацію маркетплейсу,
   * але й спокуси купити його ні в кого не викличе.
   */
  app.post('/api/admin/marketplace-bridge/test-publish', requireAdmin, async (req, res) => {
    try {
      const settings = await readBridgeSettings();
      const sellerSlug = typeof req.body?.sellerSlug === 'string' && req.body.sellerSlug.trim()
        ? req.body.sellerSlug.trim()
        : undefined;
      // Журнал публікацій (#557). Тестова книга — теж лістинг у публічній
      // вітрині, і доти вона була єдиним шляхом публікації повз журнал:
      // кнопку натискали, у магазині зʼявлявся товар, а в обліку — нічого.
      const result = await withPublicationJournal(
        { kind: 'book', sourceId: bridgeTestBook().bookId, format: 'digital', title: bridgeTestBook().title, actorId: req.principal?.id ?? null },
        () => publishBookToMarketplace(
          { ...bridgeTestBook(), format: 'digital', priceMinor: 100, sellerSlug },
          { settings }
        )
      );

      // Публікація без файла лишає покупця з написом «продавець ще не додав
      // файлів» — тобто перевірка доходила до вітрини, але не до читача.
      // Тому тестова книга тепер верстається й прикріплюється одразу.
      const { renderBookPdf } = await import('./pdf/pdfRenderer');
      const pdf = await renderBookPdf(bridgeTestBookContent());
      const attached = await attachBookFileToMarketplace(
        {
          bookId: bridgeTestBook().bookId,
          format: 'digital',
          filename: 'Testova_knyha_mostu_NOVA.pdf',
          mimeType: 'application/pdf',
          bytes: pdf.bytes,
        },
        { settings }
      );

      res.json({
        published: result,
        attached,
        pdf: { pageCount: pdf.pageCount, sizeBytes: pdf.bytes.length },
      });
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 500;
      res.status(status).json({
        error: err?.message || 'Не вдалося опублікувати тестову книгу.',
        kind: err?.kind,
        details: err?.details,
      });
    }
  });

  /**
   * Що зараз у вітрині від Студії. Потрібне саме для ручного зняття: без
   * переліку адмін знімав би те, що памʼятає, а не те, що там стоїть.
   */
  app.get('/api/admin/marketplace-bridge/books', requireAdmin, async (_req, res) => {
    try {
      res.json({ books: await listBridgeBooks() });
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 502;
      res.status(status).json({ error: err?.message || 'Не вдалося прочитати перелік.', kind: err?.kind });
    }
  });

  /**
   * УВЕСЬ ПЕРЕЛІК ВІТРИНИ — книги, курси, вироби й те, що завели в самому
   * маркетплейсі. `/books` вище лишається вузьким навмисно: ним користується
   * форма публікації, і їй потрібні саме книги Студії.
   */
  app.get('/api/admin/marketplace-bridge/listings', requireAdmin, async (_req, res) => {
    try {
      res.json({ listings: await listBridgeListings() });
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 502;
      res.status(status).json({ error: err?.message || 'Не вдалося прочитати перелік вітрини.', kind: err?.kind });
    }
  });

  /**
   * Файл лістинга для перегляду адміністратором.
   *
   * Переливаємо потік, а не віддаємо посилання на сховище: ключ сховища не
   * має залишати маркетплейс, а ключ мосту — Студію. Браузер відкриває PDF
   * у переглядачі, бо `Content-Disposition: inline` приходить із вітрини.
   */
  app.get('/api/admin/marketplace-bridge/listings/:id/file', requireAdmin, async (req, res) => {
    try {
      const upstream = await openBridgeListingFile(String(req.params.id));
      for (const header of ['content-type', 'content-length', 'content-disposition']) {
        const value = upstream.headers.get(header);
        if (value) res.setHeader(header, value);
      }
      const body = Buffer.from(await upstream.arrayBuffer());
      res.end(body);
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 502;
      res.status(status).json({ error: err?.message || 'Не вдалося відкрити файл.', kind: err?.kind });
    }
  });

  /** Зняти з вітрини будь-який лістинг за його id. Архів, не видалення. */
  app.post('/api/admin/marketplace-bridge/listings/archive', requireAdmin, async (req, res) => {
    const id = String(req.body?.id || '').trim();
    if (!id) return res.status(400).json({ error: 'Не вказано id лістинга.', kind: 'bad_input' });
    try {
      res.json(await archiveBridgeListing(id));
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 500;
      res.status(status).json({ error: err?.message || 'Не вдалося зняти лістинг.', kind: err?.kind });
    }
  });

  /** Категорії вітрини для списку вибору при публікації. */
  app.get('/api/admin/marketplace-bridge/categories', requireAdmin, async (_req, res) => {
    try {
      res.json({ categories: await listBridgeCategories() });
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 502;
      res.status(status).json({ error: err?.message || 'Не вдалося прочитати категорії.', kind: err?.kind });
    }
  });

  /**
   * Леджер виплат із маркетплейсу — читання в тому напрямі, якого міст досі
   * не мав: Студія вміла лише відправляти (книги, курси, вироби). Показуємо
   * суми, отримувачів і авторів; призначення платежу маркетплейс не зберігає,
   * тож його тут немає й бути не може (ADR 0011/0012 маркетплейсу).
   */
  app.get('/api/admin/marketplace-bridge/payouts', requireAdmin, async (_req, res) => {
    try {
      res.json(await listBridgePayouts());
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 502;
      res.status(status).json({ error: err?.message || 'Не вдалося прочитати виплати.', kind: err?.kind });
    }
  });

  /**
   * Черга заявок продавця — те, що досі можна було погодити лише в панелі
   * маркетплейсу. Заявки живуть у його базі, але рішення власник ухвалює тут;
   * логіка схвалення лишається на боці маркетплейсу (профіль і роль однією
   * транзакцією), бо дублювати її означало б дати їм розійтись.
   *
   * Кожен рядок збагачується тарифом заявника — і маркетплейс про це нічого
   * не знає: підписки живуть у Студії.
   */
  app.get('/api/admin/marketplace-bridge/sellers', requireAdmin, async (_req, res) => {
    try {
      const queue = await listBridgeSellerApplications();
      const applications = await Promise.all(
        queue.applications.map(async (application) => {
          const plan = await applicantPlan(application.email);
          return {
            ...application,
            plan,
            planName: planLabel(plan),
            maySell: isPaidPlan(plan),
            gate: sellerGateRefusal(plan, application.email),
          };
        })
      );
      res.json({ count: applications.length, applications });
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 502;
      res.status(status).json({ error: err?.message || 'Не вдалося прочитати заявки.', kind: err?.kind });
    }
  });

  app.post('/api/admin/marketplace-bridge/sellers/:id/:decision', requireAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    const decision = String(req.params.decision || '').trim();
    if (!id) {
      return res.status(400).json({ error: 'Не вказано заявку.', kind: 'bad_input' });
    }
    if (decision !== 'approve' && decision !== 'reject') {
      return res.status(400).json({ error: 'Рішення буває лише approve або reject.', kind: 'bad_input' });
    }

    // Вимога власника 28.09.2026: продавцем стає лише той, хто придбав платну
    // підписку. Перевірка тут, а не в інтерфейсі: кнопку можна намацати
    // запитом, а маркетплейс про підписки не знає нічого.
    if (decision === 'approve') {
      const queue = await listBridgeSellerApplications().catch(() => null);
      const application = queue?.applications.find((row) => row.id === id) ?? null;
      const email = application?.email ?? null;
      const plan = email ? await applicantPlan(email) : null;
      const refusal = sellerGateRefusal(plan, email);
      if (refusal) {
        return res.status(400).json({ error: refusal, kind: 'plan_required', currentPlan: plan });
      }
    }

    const reason = String(req.body?.reason || '').trim();
    try {
      res.json(await decideBridgeSellerApplication(id, decision, reason || undefined));
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 502;
      res.status(status).json({ error: err?.message || 'Маркетплейс не прийняв рішення.', kind: err?.kind });
    }
  });

  /**
   * Модерація STEAM-проєктів: команди з паспортами. Черга й рішення живуть у
   * маркетплейсі (там статус і сповіщення заявнику), панель Студії — єдине
   * місце, де власник їх розбирає. Повна картка віддається окремим запитом,
   * щоб черга не тягла десятки кілобайтів описів і паспортів.
   */
  const teamError = (res: any, err: any, fallback: string) => {
    const status = err instanceof MarketplaceBridgeError ? err.status : 502;
    res.status(status).json({ error: err?.message || fallback, kind: err?.kind });
  };

  app.get('/api/admin/marketplace-bridge/teams', requireAdmin, async (req, res) => {
    try {
      const status = String(req.query.status || '') as any;
      const queue = await listBridgeTeams(status);
      const base = (await readBridgeSettingsView()).url;
      res.json({
        ...queue,
        teams: queue.teams.map((team) => ({
          ...team,
          photoUrl: team.photoPath && base ? `${base}${team.photoPath}` : null,
        })),
      });
    } catch (err: any) {
      teamError(res, err, 'Не вдалося прочитати команди.');
    }
  });

  app.get('/api/admin/marketplace-bridge/teams/:id', requireAdmin, async (req, res) => {
    try {
      const team = await getBridgeTeam(String(req.params.id || '').trim());
      const base = (await readBridgeSettingsView()).url;
      res.json({
        ...team,
        photoUrl: team.photoPath && base ? `${base}${team.photoPath}` : null,
        media: (team.media || []).map((asset) => ({ ...asset, url: base ? `${base}${asset.path}` : null })),
      });
    } catch (err: any) {
      teamError(res, err, 'Не вдалося прочитати команду.');
    }
  });

  app.post('/api/admin/marketplace-bridge/teams/:id/:decision', requireAdmin, async (req, res) => {
    const id = String(req.params.id || '').trim();
    const decision = String(req.params.decision || '').trim();
    if (!id) return res.status(400).json({ error: 'Не вказано команду.', kind: 'bad_input' });
    if (decision !== 'approve' && decision !== 'reject' && decision !== 'request-changes') {
      return res
        .status(400)
        .json({ error: 'Рішення буває approve, reject або request-changes.', kind: 'bad_input' });
    }
    try {
      const text = String(decision === 'request-changes' ? req.body?.note : req.body?.reason || '').trim();
      res.json(await decideBridgeTeam(id, decision, text));
    } catch (err: any) {
      teamError(res, err, 'Маркетплейс не прийняв рішення.');
    }
  });

  /** Ручне зняття конкретного лістинга — за id з переліку, не за памʼяттю. */
  app.post('/api/admin/marketplace-bridge/unpublish', requireAdmin, async (req, res) => {
    const externalId = String(req.body?.externalId || '').trim();
    if (!externalId) {
      return res.status(400).json({ error: 'Не вказано externalId лістинга.', kind: 'bad_input' });
    }
    try {
      res.json(await unpublishByExternalId(externalId));
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 500;
      res.status(status).json({ error: err?.message || 'Не вдалося зняти лістинг.', kind: err?.kind });
    }
  });

  /**
   * Обкладинка лістинга.
   *
   * Картинку малює КЛІЄНТ: маркетплейс приймає лише растр, а растеризувати
   * PDF на сервері нічим — це вимагало б або нативного модуля, або wasm-
   * рендерера в образі. У браузері ж canvas є завжди, і pdfjs-dist уже
   * стоїть у залежностях, тож перша сторінка PDF перетворюється на PNG
   * там, де її й так показують. Сюди приходить готове зображення.
   */
  app.post('/api/admin/marketplace-bridge/cover', requireAdmin, async (req, res) => {
    try {
      const bookId = String(req.body?.bookId || '').trim();
      const format = req.body?.format === 'print' ? 'print' : 'digital';
      const dataUrl = String(req.body?.imageBase64 || '');
      if (!bookId) {
        return res.status(400).json({ error: 'Не вказано bookId.', kind: 'bad_input' });
      }

      // Приймаємо і чистий base64, і повний data:-URL, який віддає canvas.
      const match = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(dataUrl);
      const mimeType = match ? match[1] : 'image/png';
      const base64 = match ? match[2] : dataUrl;
      if (!base64) {
        return res.status(400).json({ error: 'Порожнє зображення обкладинки.', kind: 'bad_input' });
      }

      const bytes = Buffer.from(base64, 'base64');
      if (bytes.length < 100) {
        return res.status(400).json({ error: 'Зображення обкладинки надто мале — схоже, воно не намалювалось.', kind: 'bad_input' });
      }

      const result = await attachBookFileToMarketplace(
        {
          bookId,
          format,
          filename: `${bookId}-cover.${mimeType.includes('jpeg') ? 'jpg' : 'png'}`,
          mimeType,
          bytes: new Uint8Array(bytes),
          kind: 'cover',
        },
        { settings: await readBridgeSettings() }
      );
      res.json(result);
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 500;
      res.status(status).json({ error: err?.message || 'Не вдалося надіслати обкладинку.', kind: err?.kind });
    }
  });

  /** Зняти тестову книгу з вітрини. 404 з маркетплейсу — не помилка. */
  app.post('/api/admin/marketplace-bridge/test-unpublish', requireAdmin, async (_req, res) => {
    try {
      const settings = await readBridgeSettings();
      const result = await unpublishBookFromMarketplace(
        { bookId: bridgeTestBook().bookId, format: 'digital' },
        { settings }
      );
      res.json(result);
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 500;
      res.status(status).json({ error: err?.message || 'Не вдалося зняти лістинг.', kind: err?.kind });
    }
  });

  app.post('/api/admin/marketplace-bridge/publish', requireAdmin, async (req, res) => {
    const { bookId, title, subtitle, summary, description, coverUrl, sellerSlug, formats } = req.body || {};
    const highlights = cleanHighlights(req.body?.highlights);
    const categorySlug = cleanCategorySlug(req.body?.categorySlug);
    if (!bookId || !title) {
      return res.status(400).json({ error: 'Потрібні bookId і title.', kind: 'bad_input' });
    }
    const list = Array.isArray(formats) ? formats : [];
    if (list.length === 0) {
      return res.status(400).json({ error: 'Не вказано жодного формату з ціною.', kind: 'bad_input' });
    }

    try {
      const settings = await readBridgeSettings();
      /*
        Без обкладинки картка у каталозі — порожній прямокутник (запис #168).
        Перевіряємо ДО першого виклику мосту, щоб не створити лістинг, який
        потім доведеться знімати вручну.
      */
      assertStorefrontCover(coverUrl, `Видання «${title}»`);
      const results = [];
      for (const entry of list) {
        const format = entry?.format === 'print' ? 'print' : 'digital';
        const priceMinor = Number(entry?.priceMinor);
        if (!Number.isFinite(priceMinor) || priceMinor < 0) {
          return res.status(400).json({ error: `Некоректна ціна для формату «${format}».`, kind: 'bad_input' });
        }
        assertFreePriceConfirmed(Math.round(priceMinor), entry?.free, `Формат «${format}»`);
        results.push(
          // Журнал публікацій (#557): тут одна книга їде у вітрину кількома
          // форматами за раз, і кожен формат — окремий лістинг, тож і запис
          // у журналі окремий, зі своєю нумерацією.
          await withPublicationJournal(
            { kind: 'book', sourceId: bookId, format, title, actorId: req.principal?.id ?? null },
            () => publishBookToMarketplace(
              { bookId, format, title, subtitle, summary, description, priceMinor, coverUrl, highlights, sellerSlug, categorySlug },
              { settings }
            )
          )
        );
      }
      res.json({ published: results });
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 500;
      res.status(status).json({
        error: err?.message || 'Не вдалося опублікувати книгу у вітрині.',
        kind: err?.kind,
        details: err?.details,
      });
    }
  });

  /**
   * Адмінська публікація КУРСУ у вітрину без черги модерації.
   *
   * Раніше тут були сирі `skills`/`modules` з тіла запиту, що йшли у вітрину
   * без перетворень: це був другий, непомітний вихід платного змісту (відео,
   * завдань) повз правила погодження. Тепер маршрут бере курс ЗІ СХОВИЩА за
   * `courseId` і проходить рівно ті самі перевірки та збирач, що й погодження
   * модерації: `courseSubmitProblems`, обкладинка, підтверджена безкоштовність,
   * `buildCoursePublishInput`. Тіло запиту не може підмінити ні ціну, ні
   * програму, ні перелік навичок.
   */
  app.post('/api/admin/marketplace-bridge/publish-course', requireAdmin, async (req, res) => {
    const courseId = String(req.body?.courseId ?? req.body?.bookId ?? '').trim();
    if (!courseId) {
      return res.status(400).json({ error: 'Потрібен courseId — id курсу в Студії.', kind: 'bad_input' });
    }
    const course = getCourse(courseId);
    if (!course) {
      return res.status(404).json({ error: 'Курс не знайдено.', kind: 'not_found' });
    }

    try {
      const problems = courseSubmitProblems(course);
      if (problems.length > 0) {
        return res.status(400).json({
          error: `Курс не можна опублікувати: ${problems.join(' ')}`,
          problems,
          kind: 'not_ready',
        });
      }
      const priceMinor = course.free === true ? 0 : Math.round(Number(course.priceMinor));
      assertFreePriceConfirmed(priceMinor, course.free === true, `Курс «${course.title}»`);
      assertStorefrontCover(course.coverUrl, `Курс «${course.title}»`);
      const settings = await readBridgeSettings();
      const richContent = await bridgeSupportsCourseContent({ settings });
      const photoUpload = richContent && (await bridgeSupportsCourseMedia({ settings }));
      // Журнал публікацій (#554). Версії в курсу немає, тож у вітрині він рахується номером публікації.
      const result = await withPublicationJournal(
        { kind: 'course', sourceId: course.id, title: course.title, actorId: req.principal?.id ?? null },
        async () => publishCourseToMarketplace(
          buildCoursePublishInput(course, process.env.BRIDGE_SELLER_SLUG || 'fusion-lab', {
            richContent,
            photoUpload,
            instructorName: (await findUserById(course.ownerId))?.name,
          }),
          { settings }
        )
      );
      const media = await syncCourseMedia(course, { photoUpload, settings });
      updateCourse(course.id, { status: 'published' });
      res.json({ published: result, contentMode: richContent ? 'full' : 'programme', media });
    } catch (err: any) {
      const status = err instanceof MarketplaceBridgeError ? err.status : 500;
      res.status(status).json({
        error: err?.message || 'Не вдалося опублікувати курс у вітрині.',
        kind: err?.kind,
        details: err?.details,
      });
    }
  });
}
