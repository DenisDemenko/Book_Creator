import { useState, useEffect, useCallback } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  updateProfile,
} from 'firebase/auth';
import { auth, googleProvider } from '../utils/firebase';
import { googleLogin, type GoogleRetry } from '../utils/googleLogin';
import type { AuthUser, UserRole } from '../types';
import type { ParticipationRole } from '../utils/participationRoles';

/**
 * Поточний користувач сесії.
 *
 * Гість — не помилка й не «немає користувача»: сервер завжди повертає
 * когось, просто з роллю guest і без права на платні генерації. Тому
 * стан завантаження закінчується завжди, а застосунок працює одразу.
 *
 * Фаза G1 (docs/migration-plan.md маркетплейсу): вхід тепер завжди йде
 * через Firebase — пошта/пароль чи Google.
 * Після успіху у Firebase клієнт обмінює виданий ID-токен на сесію цього
 * сервера через POST /api/auth/firebase-session; сесія далі — той самий
 * cookie, що й раніше, тож усі інші запити застосунку лишаються
 * незмінними.
 */

export interface AuthState {
  user: AuthUser | null;
  /** Дозволи, обчислені сервером з урахуванням перевизначень адміністратора. */
  permissions: Record<string, boolean>;
  loading: boolean;
  error: string | null;
  googleRetry?: GoogleRetry;
  /** Чи налаштований Firebase-вхід на сервері — якщо ні, форма ховається. */
  firebaseEnabled: boolean;
  /** Чи не залишився гість гостем через свідомий вибір «продовжити без входу». */
  dismissedLogin: boolean;
}

type StudioSession = { user: AuthUser; permissions: Record<string, boolean> };
const DISMISS_KEY = 'nova_guest_dismissed_login';

/** Спільна частина login/register/Google: обмінює Firebase-користувача на сесію сервера. */
async function exchangeForSession(google = false): Promise<StudioSession | { error: string }> {
  const current = auth.currentUser;
  if (!current) return { error: 'Не вдалося визначити користувача Firebase.' };

  const idToken = await current.getIdToken();
  const res = await fetch('/api/auth/firebase-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ idToken }),
  });
  if (google && res.status >= 500) throw new Error('Studio session unavailable');
  const data = await res.json();
  if (!res.ok) return { error: data?.error || 'Не вдалося увійти.' };
  if (!data?.user?.id || data.user.isGuest) throw new Error('Invalid Studio session response');
  return { user: { ...data.user, isGuest: false }, permissions: data.permissions || {} };
}

/** Повідомлення Firebase — англійські коди помилок, людям такого не показують. */
function firebaseErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'Ця пошта вже зареєстрована. Спробуйте увійти.';
    case 'auth/invalid-email':
      return 'Некоректна електронна пошта.';
    case 'auth/weak-password':
      return 'Пароль занадто простий (мінімум 8 символів).';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Невірна пошта або пароль.';
    case 'auth/popup-closed-by-user':
      return 'Вікно входу закрито до завершення.';
    case 'auth/popup-blocked':
      return 'Браузер заблокував вікно Google. Натисніть «Продовжити з Google» ще раз. Якщо вікно не відкриється, перевірте блокування спливних вікон у браузері.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Google-вхід не підтримується в цьому вбудованому браузері. Відкрийте сайт безпосередньо у Safari або Chrome.';
    case 'auth/unauthorized-domain':
      return `Цей домен не дозволено у Firebase Authentication. Адміністратору потрібно додати ${window.location.hostname} до Authorized domains.`;
    case 'auth/operation-not-allowed':
      return 'Цей спосіб входу вимкнено у Firebase Authentication. Адміністратору потрібно увімкнути відповідний Sign-in provider.';
    case 'auth/configuration-not-found':
      return 'Для Firebase-проєкту не налаштовано Authentication. Перевірте налаштування Firebase Console.';
    case 'auth/invalid-api-key':
      return 'Помилка Firebase API key у конфігурації збірки. Перевірте VITE_FIREBASE_API_KEY у Railway.';
    case 'auth/network-request-failed':
      return 'Немає звʼязку з сервером автентифікації. Перевірте інтернет.';
    case 'auth/too-many-requests':
      return 'Забагато спроб входу. Зачекайте та повторіть пізніше.';
    case 'auth/user-disabled':
      return 'Цей обліковий запис вимкнено у Firebase.';
    case 'auth/account-exists-with-different-credential':
      return 'Ця пошта вже використовується з іншим способом входу. Увійдіть попереднім способом.';
    default:
      // Show only a bounded SDK code; the former generic message hid
      // all production configuration failures. Never reveal credentials.
      return code.startsWith('auth/') && /^[a-z0-9-]{1,60}$/.test(code.slice(5))
        ? `Помилка входу Firebase (${code}). Повідомте цей код адміністратору.`
        : 'Не вдалося увійти. Спробуйте ще раз.';
  }
}

export function useAuth() {
  const [state, setState] = useState<AuthState>({
    user: null,
    permissions: {},
    loading: true,
    error: null,
    firebaseEnabled: false,
    dismissedLogin: (() => {
      try {
        return localStorage.getItem(DISMISS_KEY) === '1';
      } catch {
        return false;
      }
    })(),
  });

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
      const data = await res.json();
      setState((prev) => ({
        ...prev,
        user: data.user,
        permissions: data.permissions || {},
        firebaseEnabled: !!data.firebaseEnabled,
        loading: false,
        error: null,
      }));
    } catch (err) {
      // Сервер недоступний — працюємо як гість, а не показуємо білий екран.
      console.warn('[auth] Не вдалося отримати профіль', err);
      setState((prev) => ({
        ...prev,
        user: { id: null, email: null, name: 'Гість', role: 'guest', isGuest: true },
        permissions: {},
        loading: false,
        error: null,
      }));
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  function applySessionResult(result: StudioSession | { error: string }): boolean {
    if ('error' in result) {
      setState((p) => ({ ...p, error: result.error }));
      return false;
    }
    try {
      localStorage.removeItem(DISMISS_KEY);
    } catch {
      /* не критично */
    }
    setState((p) => ({
      ...p,
      user: result.user,
      permissions: result.permissions,
      error: null,
      dismissedLogin: false,
    }));
    return true;
  }

  const login = useCallback(async (email: string, password: string): Promise<boolean> => {
    setState((p) => ({ ...p, error: null, googleRetry: undefined }));
    try {
      await signInWithEmailAndPassword(auth, email, password);
      return applySessionResult(await exchangeForSession());
    } catch (err) {
      setState((p) => ({ ...p, error: firebaseErrorMessage(err) }));
      return false;
    }
  }, []);

  const register = useCallback(
    async (email: string, password: string, name: string): Promise<boolean> => {
      setState((p) => ({ ...p, error: null, googleRetry: undefined }));
      try {
        const credential = await createUserWithEmailAndPassword(auth, email, password);
        if (name.trim()) {
          await updateProfile(credential.user, { displayName: name.trim() });
        }
        return applySessionResult(await exchangeForSession());
      } catch (err) {
        setState((p) => ({ ...p, error: firebaseErrorMessage(err) }));
        return false;
      }
    },
    []
  );

  const runGoogle = useCallback(async (retry?: GoogleRetry): Promise<boolean> => {
    setState((p) => ({ ...p, error: null, googleRetry: undefined }));
    const result = await googleLogin<StudioSession>({
      popup: async () => (await signInWithPopup(auth, googleProvider)).user.uid,
      currentUid: () => auth.currentUser?.uid,
      exchange: () => exchangeForSession(true),
      describe: firebaseErrorMessage,
      retry,
    });
    if ('error' in result) {
      setState((p) => ({ ...p, error: result.error, googleRetry: result.googleRetry }));
      return false;
    }
    return applySessionResult(result);
  }, []);
  const loginWithGoogle = useCallback(() => runGoogle(), [runGoogle]);
  const retryGoogle = state.error && state.googleRetry ? () => runGoogle(state.googleRetry) : undefined;

  const submitRoleSurvey = useCallback(async (roles: readonly ParticipationRole[]) => {
    const res = await fetch('/api/auth/roles', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ roles }),
    });
    if (!res.ok) throw new Error('Role survey could not be saved');
    const data = await res.json();
    if (!data.user?.rolesChosen) throw new Error('Role survey confirmation is missing');
    setState((previous) => previous.user?.id === data.user.id ? {
      ...previous,
      user: { ...data.user, isGuest: false, roleSurveyRequired: false },
      permissions: data.permissions || {},
    } : previous);
  }, []);

  const logout = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      /* навіть якщо не вийшло — локально скидаємо */
    }
    try {
      await firebaseSignOut(auth);
    } catch {
      /* не критично для локального виходу */
    }
    try {
      localStorage.removeItem(DISMISS_KEY);
    } catch {
      /* не критично */
    }
    setState((p) => ({
      ...p,
      user: { id: null, email: null, name: 'Гість', role: 'guest', isGuest: true },
      permissions: {},
      dismissedLogin: false,
    }));
  }, []);

  /** Свідомий вибір «оглянути без реєстрації» — щоб не показувати екран входу щоразу. */
  const continueAsGuest = useCallback(() => {
    try {
      localStorage.setItem(DISMISS_KEY, '1');
    } catch {
      /* не критично */
    }
    setState((p) => ({ ...p, dismissedLogin: true }));
  }, []);

  const clearError = useCallback(() => setState((p) => ({ ...p, error: null, googleRetry: undefined })), []);

  const isGuest = !state.user || state.user.isGuest;
  const isAdmin = state.user?.role === 'admin';
  const canGenerateImages = state.permissions.canGenerateImages === true;
  const role: UserRole = (state.user?.role as UserRole) || 'guest';

  return {
    ...state,
    isGuest,
    isAdmin,
    canGenerateImages,
    role,
    refresh,
    login,
    register,
    submitRoleSurvey,
    loginWithGoogle,
    retryGoogle,
    logout,
    continueAsGuest,
    clearError,
  };
}
