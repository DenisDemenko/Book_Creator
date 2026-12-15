/**
 * Автентифікація та авторизація NOVA STUDIO.
 *
 * Два способи потрапити всередину (Фаза G1, docs/migration-plan.md
 * маркетплейсу — Nova втратила власні паролі й Google OAuth на користь
 * Firebase Auth, того самого проєкту, що в маркетплейсі):
 *   1. Гість — без облікового запису. Працює одразу, але без генерації
 *      зображень: замість неї показуються заглушки.
 *   2. Firebase (пошта+пароль або Google) — клієнт входить через Firebase
 *      SDK і обмінює виданий токен на сесію цього сервера через
 *      POST /api/auth/firebase-session. Сесія після обміну — той самий
 *      cookie-механізм, що й раніше: жоден інший маршрут не дізнається,
 *      що особу тепер підтверджує Firebase, а не власний scrypt-хеш.
 *
 * Адміністратор визначається поштою у ADMIN_EMAIL: цей обліковий запис
 * отримує роль admin автоматично, як тільки з'явиться в системі.
 */

import { needsRoleSurvey, normalizeParticipationRoles } from './roleChoice';
import crypto from 'node:crypto';
import type { Request, Response, NextFunction, Express } from 'express';
import {
  StoredUser,
  StoredRole,
  findUserByEmail,
  findUserById,
  findUserByFirebaseUid,
  saveUser,
  saveRoleSurvey,
  createSession,
  findSession,
  deleteSession,
  listUsers,
  getRoleOverrides,
} from './store';
import { firebaseAuthConfigured, verifyFirebaseIdToken, type VerifiedFirebaseToken } from './firebaseAdmin';
import { refreshFurnitureRole } from './furnitureAccess';

export const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'tropazemli@gmail.com').toLowerCase();
export const SESSION_COOKIE = 'nova_session';
const SESSION_TTL_DAYS = 30;

/** Роль, яку отримує щойно зареєстрований користувач. */
const DEFAULT_ROLE: StoredRole = 'writer';

// ---------------------------------------------------------------------------
// Сесії та cookie — не залежить від того, чим підтверджена особа
// ---------------------------------------------------------------------------

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function setSessionCookie(res: Response, token: string): void {
  const maxAge = SESSION_TTL_DAYS * 24 * 60 * 60;
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}`
  );
}

function clearSessionCookie(res: Response): void {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

async function issueSession(res: Response, user: StoredUser, passwordLogin: boolean): Promise<void> {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 86400_000).toISOString();
  await createSession({ token, userId: user.id, createdAt: new Date().toISOString(), expiresAt, passwordLogin });
  setSessionCookie(res, token);
}

// ---------------------------------------------------------------------------
// Поточний користувач
// ---------------------------------------------------------------------------

/** Гість — не запис у базі, а відсутність сесії. */
export const GUEST_PRINCIPAL = {
  id: null as string | null,
  email: 'guest@local',
  name: 'Гість',
  role: 'guest' as StoredRole,
  isGuest: true as const,
};

export type Principal =
  | typeof GUEST_PRINCIPAL
  | (StoredUser & { isGuest: false });

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      principal?: Principal;
      passwordLogin?: boolean;
    }
  }
}

/** Підставляє req.principal: або користувача сесії, або гостя. */
export async function attachPrincipal(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) {
      const session = await findSession(token);
      if (session) {
        const user = await findUserById(session.userId);
        if (user && !user.disabled) {
          req.principal = { ...user, isGuest: false };
          req.passwordLogin = session.passwordLogin === true;
          return next();
        }
      }
    }
  } catch (err) {
    console.warn('[auth] Не вдалося визначити користувача:', err);
  }
  req.principal = GUEST_PRINCIPAL;
  next();
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.principal || req.principal.isGuest) {
    res.status(401).json({ error: 'Потрібен вхід у систему.', kind: 'unauthenticated' });
    return;
  }
  next();
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.principal || req.principal.isGuest || req.principal.role !== 'admin') {
    res.status(403).json({ error: 'Доступно лише адміністратору.', kind: 'forbidden' });
    return;
  }
  next();
}

/**
 * Т5.2 (ТЗ Graph Studio §37 `PUBLISH_SCHEMA`): публікувати й відкочувати
 * онтології та процеси ШІ — лише з правом ролі `canPublishSchema` (в адміна —
 * завжди; іншій ролі його вмикає адмін у матриці прав).
 */
export async function requireSchemaPublisher(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.principal || req.principal.isGuest) {
    res.status(401).json({ error: 'Потрібен вхід у систему.', kind: 'unauthenticated' });
    return;
  }
  if (await can(req.principal.role, 'canPublishSchema')) return next();
  res.status(403).json({ error: 'Публікувати схеми й процеси може лише той, кому надано право «Публікація схем» (PUBLISH_SCHEMA).', kind: 'forbidden', permission: 'canPublishSchema' });
}

/** Т5.2: Graph Studio відкривають адмін і ролі з правом публікації схем. */
export async function requireGraphStudio(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.principal || req.principal.isGuest) {
    res.status(401).json({ error: 'Потрібен вхід у систему.', kind: 'unauthenticated' });
    return;
  }
  if (req.principal.role === 'admin' || (await can(req.principal.role, 'canPublishSchema'))) return next();
  res.status(403).json({ error: 'Graph Studio доступна адміністратору й тим, хто публікує схеми.', kind: 'forbidden' });
}

/**
 * Хто має право відповідати в чаті підтримки: адміністратор і менеджер
 * сайту. Перелік один, і саме він перевіряється тестом — інакше наступна
 * правка зачепить три маршрути з чотирьох, а четвертий тихо лишиться
 * адмінським.
 *
 * Межа навмисно вузька: менеджер сайту НЕ отримує нічого, крім підтримки.
 * Гроші, тарифи, ключі, матриця ролей, міст і git лишаються за
 * `requireAdmin` — додавання ролі не розширює жодного наявного доступу.
 */
export const SUPPORT_AGENT_ROLES: StoredRole[] = ['admin', 'site_manager'];

export function isSupportAgent(principal?: Principal): boolean {
  if (!principal || principal.isGuest) return false;
  return SUPPORT_AGENT_ROLES.includes(principal.role as StoredRole);
}

export function requireSupportAgent(req: Request, res: Response, next: NextFunction): void {
  if (!isSupportAgent(req.principal)) {
    res.status(403).json({
      error: 'Доступно адміністратору та менеджеру сайту.',
      kind: 'forbidden',
    });
    return;
  }
  next();
}

// ---------------------------------------------------------------------------
// Дозволи з урахуванням перевизначень адміністратора
// ---------------------------------------------------------------------------

type ServerPermissions = {
  canManageSlabs: boolean;
  canGenerateImages: boolean;
  canUseAi: boolean;
  canEditContent: boolean;
  canPublish: boolean;
  canPublishExternal: boolean;
  canManageApiKeys: boolean;
  canMarketIntel: boolean;
  canAuthorCourses: boolean;
  /** Т5.2 (ТЗ Graph Studio §37 `PUBLISH_SCHEMA`): публікація й відкат онтологій і процесів ШІ. */
  canPublishSchema: boolean;
};

/**
 * Базові дозволи, важливі для сервера. Повний опис ролей живе на клієнті
 * (utils/rbac.ts); тут лише те, що впливає на витрату грошей і запис даних.
 *
 * Ці три поля дублюють однойменні в `utils/rbac.ts` — свідомо, бо сервер не
 * має покладатись на клієнтську таблицю. Ціна дублювання: додаючи право,
 * треба правити обидва місця, інакше ґейт мовчки віддає 403 на роль, якій
 * клієнт право показує. Саме так і сталось при впровадженні публікації.
 *
 * canPublish / canPublishExternal / canManageApiKeys — Фаза H
 * (docs/migration-plan.md маркетплейсу, H4-H6). До них маршрути публікації
 * стояли за самим `requireAuth`, тобто публікувати міг будь-хто
 * автентифікований.
 *
 * canMarketIntel — King Market Intelligence (аналітика ринку Etsy). Право
 * окреме від canPublishExternal свідомо: скринінг ринку — це платні виклики
 * моделі за КОЖНУ тему, тож коло тих, хто їх запускає, має звужуватись
 * незалежно від того, кому дозволено публікувати. Понад те, модуль стоїть
 * ще й за requirePlanAtLeast(['pro','ultra']) у маршрутах.
 */
export const BASE_SERVER_PERMISSIONS: Record<StoredRole, ServerPermissions> = {
  admin:      { canManageSlabs: true,  canGenerateImages: true,  canUseAi: true,  canEditContent: true,  canPublish: true,  canPublishExternal: true,  canManageApiKeys: true,  canMarketIntel: true,  canAuthorCourses: true, canPublishSchema: true },
  // Лише чат підтримки (requireSupportAgent нижче) — жодних платних чи контентних прав.
  site_manager: { canManageSlabs: false,  canGenerateImages: false, canUseAi: false, canEditContent: false, canPublish: false, canPublishExternal: false, canManageApiKeys: false, canMarketIntel: false, canAuthorCourses: false, canPublishSchema: false },
  writer:     { canManageSlabs: false,  canGenerateImages: true,  canUseAi: true,  canEditContent: true,  canPublish: true,  canPublishExternal: true,  canManageApiKeys: false, canMarketIntel: true,  canAuthorCourses: false, canPublishSchema: false },
  designer:   { canManageSlabs: false,  canGenerateImages: true,  canUseAi: true,  canEditContent: false, canPublish: false, canPublishExternal: false, canManageApiKeys: false, canMarketIntel: false, canAuthorCourses: false, canPublishSchema: false },
  translator: { canManageSlabs: false,  canGenerateImages: true,  canUseAi: true,  canEditContent: false, canPublish: false, canPublishExternal: false, canManageApiKeys: false, canMarketIntel: false, canAuthorCourses: false, canPublishSchema: false },
  publisher:  { canManageSlabs: false,  canGenerateImages: true,  canUseAi: true,  canEditContent: false, canPublish: true,  canPublishExternal: true,  canManageApiKeys: false, canMarketIntel: true,  canAuthorCourses: false, canPublishSchema: false },
  // Продавець: рівно те, що власник просив для цієї ролі — зображення
  // в медіатеці та тексти ШІ. Рукопис, публікація, гроші й ключі — закриті.
  seller:     { canManageSlabs: false,  canGenerateImages: true,  canUseAi: true,  canEditContent: false, canPublish: false, canPublishExternal: false, canManageApiKeys: false, canMarketIntel: false, canAuthorCourses: false, canPublishSchema: false },
  // Експерт і викладач: автори самостійних курсів (docs/tech-spec-course-wizard-2026.md §6.1).
  // Генерації зображень і ШІ дозволені (медіа курсу), решта письменницько-видавничого — ні.
  expert:     { canManageSlabs: false,  canGenerateImages: true,  canUseAi: true,  canEditContent: false, canPublish: false, canPublishExternal: false, canManageApiKeys: false, canMarketIntel: false, canAuthorCourses: true, canPublishSchema: false },
  teacher:    { canManageSlabs: false,  canGenerateImages: true,  canUseAi: true,  canEditContent: false, canPublish: false, canPublishExternal: false, canManageApiKeys: false, canMarketIntel: false, canAuthorCourses: true, canPublishSchema: false },
  reader:     { canManageSlabs: false,  canGenerateImages: false, canUseAi: false, canEditContent: false, canPublish: false, canPublishExternal: false, canManageApiKeys: false, canMarketIntel: false, canAuthorCourses: false, canPublishSchema: false },
  guest:      { canManageSlabs: false,  canGenerateImages: false, canUseAi: false, canEditContent: false, canPublish: false, canPublishExternal: false, canManageApiKeys: false, canMarketIntel: false, canAuthorCourses: false, canPublishSchema: false },
  furniture_designer: { canManageSlabs: true, canGenerateImages: false, canUseAi: false, canEditContent: false, canPublish: false, canPublishExternal: false, canManageApiKeys: false, canMarketIntel: false, canAuthorCourses: false, canPublishSchema: false },
};

export async function effectivePermissions(role: StoredRole) {
  const overrides = await getRoleOverrides();
  return { ...BASE_SERVER_PERMISSIONS[role], ...(overrides[role] || {}) } as Record<string, boolean>;
}

export async function can(role: StoredRole, permission: string): Promise<boolean> {
  const perms = await effectivePermissions(role);
  return perms[permission] === true;
}

/** Middleware-фабрика для перевірки конкретного дозволу. */
export function requirePermission(permission: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const role = req.principal?.role || 'guest';
    if (await can(role, permission)) return next();

    const isGuest = !req.principal || req.principal.isGuest;
    res.status(403).json({
      error: isGuest
        ? permission === 'canGenerateImages'
          ? 'Генерація зображень доступна зареєстрованим користувачам. Створіть обліковий запис або увійдіть.'
          : 'Функції ШІ доступні зареєстрованим користувачам. Створіть обліковий запис або увійдіть.'
        : 'Ваша роль не має дозволу на цю дію. Зверніться до адміністратора.',
      kind: isGuest ? 'guest_restricted' : 'forbidden',
      permission,
    });
  };
}

// ---------------------------------------------------------------------------
// Публічне представлення користувача
// ---------------------------------------------------------------------------

export function publicUser(user: StoredUser) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    avatarUrl: user.avatarUrl,
    disabled: !!user.disabled,
    createdAt: user.createdAt,
    lastLoginAt: user.lastLoginAt,
    // Напрями участі, зазначені користувачем.
    roles: user.roles ?? [],
    rolesChosen: !!user.rolesChosenAt,
  };
}

/**
 * Відповідність ролей маркетплейсу ролям Nova (docs/migration-plan.md
 * маркетплейсу, H5.1).
 *
 * Без неї `roleForEmail` робила письменником **кожного** — тобто покупець
 * або студент, увійшовши в Nova тим самим Firebase-акаунтом, отримував
 * повні права на редагування, AI та публікацію, і матриця H обходилась на
 * самому вході.
 *
 * `instruction_engineer` і `student` свідомо ведуть на `writer`: їм потрібен
 * той самий набір дій із текстом. Розбіжність одна — за H4 їм не належить
 * право на власні ключі провайдерів, а `writer` його має. Жодна наявна роль
 * Nova не дає «писати, але без ключів», а нова роль зачепила б 12+ файлів
 * інтерфейсу зі switch по ролях, тож це винесено окремим пунктом плану.
 * Ризик обмежений: власний ключ користувач оплачує сам, тож це відхилення
 * від специфікації, а не діра в безпеці.
 */
export const MARKETPLACE_ROLE_TO_NOVA: Record<string, StoredRole> = {
  furniture_designer: 'furniture_designer',
  admin: 'admin',
  writer: 'writer',
  instruction_engineer: 'writer',
  student: 'writer',
  // Менеджер продажів = видавець: верстка, аудит KDP, експорт, публікація.
  sales_manager: 'publisher',
  // Ролі без стосунку до створення книг бачать Nova лише на перегляд.
  buyer: 'reader',
  seller: 'reader',
  expert: 'reader',
};

/**
 * Роль Nova за роллю маркетплейсу. Невідома роль веде на `reader`, а не на
 * `writer`: якщо маркетплейс колись заведе роль, про яку Nova не знає,
 * безпечніше дати найменше, ніж найбільше.
 */
export function novaRoleForMarketplaceRole(role: string | null | undefined): StoredRole {
  if (!role) return DEFAULT_ROLE;
  return MARKETPLACE_ROLE_TO_NOVA[role] ?? 'reader';
}

function roleForEmail(email: string, marketplaceRole?: string | null): StoredRole {
  if (email.trim().toLowerCase() === ADMIN_EMAIL) return 'admin';
  return novaRoleForMarketplaceRole(marketplaceRole);
}

/** Створює адміністратора при першому запуску, якщо його ще немає. */
export async function ensureAdminExists(): Promise<void> {
  const existing = await findUserByEmail(ADMIN_EMAIL);
  if (existing) {
    if (existing.role !== 'admin' || existing.disabled) {
      await saveUser({ ...existing, role: 'admin', disabled: false });
      console.log(`[auth] Роль admin відновлено для ${ADMIN_EMAIL}`);
    }
    return;
  }
  console.log(
    `[auth] Обліковий запис адміністратора (${ADMIN_EMAIL}) ще не створено. ` +
      'Увійдіть цією поштою через Firebase — роль admin призначиться автоматично.'
  );
}

// ---------------------------------------------------------------------------
// Firebase → локальний користувач
// ---------------------------------------------------------------------------

export const firebaseAuthStatus = {
  get enabled() {
    return firebaseAuthConfigured();
  },
};

/**
 * Знаходить або створює StoredUser для верифікованого Firebase-токена.
 *
 * Порядок навмисний і саме в цьому — питання безпеки, не стилю:
 *  1. Спочатку за firebaseUid. Це єдиний надійний ключ повторного входу:
 *     раз привʼязаний, більше нікому не належить.
 *  2. Лише якщо firebaseUid ще нема — шукаємо за поштою. Прив'язуємо
 *     Firebase-акаунт до наявного рядка (успадковуючи роль, контент,
 *     передплату) ТІЛЬКИ якщо Firebase підтверджує emailVerified. Firebase
 *     дозволяє зареєструватися на будь-яку пошту паролем без миттєвої
 *     перевірки — без цієї умови хтось міг би вписати чужу пошту й
 *     успадкувати чужий обліковий запис Nova. Google-вхід завжди дає
 *     emailVerified=true, тож для реальних власників це прозоро.
 *  3. Якщо пошта вже привʼязана до ІНШОГО firebaseUid, або не верифікована
 *     при знайденому старому акаунті — відмова, а не тихе злиття.
 *  4. Інакше — новий користувач, роль за ADMIN_EMAIL.
 */
export async function findOrCreateFromFirebase(
  token: VerifiedFirebaseToken
): Promise<{ user: StoredUser; error?: never } | { user?: never; error: string }> {
  const email = token.email.trim().toLowerCase();

  const byUid = await findUserByFirebaseUid(token.uid);
  if (byUid) {
    if (byUid.disabled) return { error: 'Обліковий запис заблоковано адміністратором.' };
    const role = email === ADMIN_EMAIL ? 'admin' : byUid.role;
    const updated: StoredUser = {
      ...byUid,
      email,
      name: byUid.name || token.name || email.split('@')[0],
      role,
      lastLoginAt: new Date().toISOString(),
    };
    await saveUser(updated);
    return { user: updated };
  }

  const byEmail = await findUserByEmail(email);
  if (byEmail) {
    if (byEmail.firebaseUid && byEmail.firebaseUid !== token.uid) {
      return { error: 'Ця пошта вже привʼязана до іншого облікового запису.' };
    }
    if (!token.emailVerified) {
      return {
        error: 'Підтвердьте цю пошту у Firebase (перейдіть за листом підтвердження), щоб увійти в наявний обліковий запис.',
      };
    }
    if (byEmail.disabled) return { error: 'Обліковий запис заблоковано адміністратором.' };

    const role = email === ADMIN_EMAIL ? 'admin' : byEmail.role;
    const updated: StoredUser = {
      ...byEmail,
      firebaseUid: token.uid,
      name: byEmail.name || token.name || email.split('@')[0],
      role,
      lastLoginAt: new Date().toISOString(),
    };
    await saveUser(updated);
    return { user: updated };
  }

  const created: StoredUser = {
    id: `usr-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
    email,
    name: token.name || email.split('@')[0],
    role: roleForEmail(email),
    firebaseUid: token.uid,
    createdAt: new Date().toISOString(),
    lastLoginAt: new Date().toISOString(),
  };
  await saveUser(created);
  return { user: created };
}

// ---------------------------------------------------------------------------
// Маршрути
// ---------------------------------------------------------------------------

export function registerAuthRoutes(app: Express): void {
  /** Хто я зараз. Гість теж отримує відповідь — просто з роллю guest. */
  app.get('/api/auth/me', async (req, res) => {
    let principal = req.principal || GUEST_PRINCIPAL;
    if (!principal.isGuest) {
      try {
        principal = { ...await refreshFurnitureRole(principal as StoredUser), isGuest: false };
        req.principal = principal;
      } catch {
        // Keep the book session usable during marketplace downtime.
        // Slab requests independently verify the canonical access and fail closed.
      }
    }
    const permissions = await effectivePermissions(principal.role);
    res.json({
      user: principal.isGuest
        ? { id: null, email: null, name: 'Гість', role: 'guest', isGuest: true }
        : {
            ...publicUser(principal as StoredUser),
            isGuest: false,
            roleSurveyRequired: needsRoleSurvey(principal as StoredUser, req.passwordLogin === true),
          },
      permissions,
      firebaseEnabled: firebaseAuthStatus.enabled,
      adminEmail: ADMIN_EMAIL,
    });
  });

  /**
   * Обмін Firebase ID-токена (клієнт уже увійшов через Firebase SDK — поштою
   * чи Google, сервер не розрізняє) на сесію цього застосунку.
   */
  app.post('/api/auth/firebase-session', async (req, res) => {
    try {
      const { idToken } = req.body || {};
      if (typeof idToken !== 'string' || !idToken) {
        return res.status(400).json({ error: 'Не передано idToken.' });
      }

      let verified: VerifiedFirebaseToken;
      try {
        verified = await verifyFirebaseIdToken(idToken);
      } catch (err: any) {
        const message = firebaseAuthStatus.enabled
          ? 'Не вдалося перевірити токен Firebase. Спробуйте увійти ще раз.'
          : err?.message || 'Вхід не налаштований на сервері.';
        return res.status(firebaseAuthStatus.enabled ? 401 : 503).json({ error: message });
      }

      const result = await findOrCreateFromFirebase(verified);
      if (result.error) {
        return res.status(409).json({ error: result.error });
      }

      let user = result.user;
      try { user = await refreshFurnitureRole(user); } catch { /* Slab guard fails closed. */ }
      const passwordLogin = verified.passwordLogin === true;
      await issueSession(res, user, passwordLogin);
      res.json({
        user: { ...publicUser(user), roleSurveyRequired: needsRoleSurvey(user, passwordLogin) },
        permissions: await effectivePermissions(user.role),
      });
    } catch (err) {
      console.error('[auth] firebase-session:', err);
      res.status(500).json({ error: 'Не вдалося увійти.' });
    }
  });

  /** Одноразовий вибір напрямів участі в сесії, створеній входом із паролем. */
  app.post('/api/auth/roles', requireAuth, async (req, res) => {
    try {
      const roles = normalizeParticipationRoles(req.body?.roles);
      if (!roles) return res.status(400).json({ error: 'Оберіть хоча б один напрям зі списку.' });
      const stored = await findUserById(String(req.principal!.id));
      if (!stored || stored.disabled) return res.status(403).json({ error: 'Обліковий запис недоступний.' });
      if (stored.role === 'admin' || stored.role === 'guest' || !req.passwordLogin) {
        return res.status(403).json({ error: 'Опитувальник недоступний у цій сесії.' });
      }
      if (!stored.rolesChosenAt) await saveRoleSurvey(stored.id, roles, new Date().toISOString());
      const updated = await findUserById(stored.id);
      if (!updated || updated.disabled || !updated.rolesChosenAt) {
        return res.status(409).json({ error: 'Не вдалося зберегти напрями участі.' });
      }
      res.json({ user: publicUser(updated), permissions: await effectivePermissions(updated.role) });
    } catch (err) {
      console.error('[auth] roles:', err);
      res.status(500).json({ error: 'Не вдалося зберегти напрями участі.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (token) await deleteSession(token);
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  /** Скільки взагалі є користувачів — щоб показати підказку на першому запуску. */
  app.get('/api/auth/status', async (_req, res) => {
    const users = await listUsers();
    res.json({
      userCount: users.length,
      hasAdmin: users.some((u) => u.role === 'admin'),
      firebaseEnabled: firebaseAuthStatus.enabled,
      adminEmail: ADMIN_EMAIL,
    });
  });
}
