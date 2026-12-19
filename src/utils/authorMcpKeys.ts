import { apiPath } from './basePath';

export type Key = { id: string; prefix: string; createdAt: string };
export type Connection = { id: string; created: number; expires: number };
type Listing = {
  connections?: Connection[];
  keys: Key[];
  tools: string[];
  activeCount: number;
  limit: number;
};
type Issued = { token: string; record: Key };

const errors: Record<number, string> = {
  401: 'Сеанс завершився. Увійдіть у Studio знову.',
  403: 'Запит відхилено. Відкрийте Studio безпосередньо в браузері та перевірте права доступу.',
  404: 'Запис не знайдено. Оновіть список ключів.',
  409: 'Досягнуто ліміту ключів застосунків.',
  429: 'Забагато запитів. Зачекайте перед повторною спробою.',
};
function isKey(k: Key) {
  return typeof k?.id === 'string' && typeof k.prefix === 'string' && typeof k.createdAt === 'string';
}
export function requestKeys(method: 'GET'): Promise<Listing>;
export function requestKeys(method: 'POST'): Promise<Issued>;
export function requestKeys(method: 'DELETE', id: string): Promise<void>;
export async function requestKeys(
  method: 'GET' | 'POST' | 'DELETE',
  id?: string,
): Promise<Listing | Issued | void> {
  const url = apiPath('/api/author-mcp/keys' + (id ? '/' + encodeURIComponent(id) : ''));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'same-origin',
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'X-Studio-MCP': '1',
        Accept: 'application/json',
        ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      body: method === 'POST' ? '{}' : undefined,
    });
    if (method === 'DELETE' && response.status === 204) return;
    const data = await response.json().catch(() => null);
    const code = response.status;
    if (
      method === 'GET' &&
      code === 200 &&
      Array.isArray(data?.keys) &&
      data.keys.every(isKey) &&
      Array.isArray(data.tools)
    )
      return data as Listing;
    if (
      method === 'POST' &&
      code === 201 &&
      isKey(data?.record) &&
      typeof data.token === 'string' &&
      /^nst_[A-Za-z0-9_-]{43}$/.test(data.token) &&
      data.token.startsWith(data.record.prefix)
    )
      return data as Issued;
    const detail =
      code !== 401 && !response.ok && typeof data?.error === 'string' && data.error.trim()
        ? data.error
        : errors[code] ||
          (code >= 500
            ? 'Studio тимчасово недоступна. Спробуйте пізніше.'
            : 'Studio повернула неповну відповідь.');
    throw new Error(detail + ' (HTTP ' + code + ')');
  } catch (e) {
    if (controller.signal.aborted) throw new Error('Studio не відповіла за 15 секунд.');
    if (e instanceof TypeError) throw new Error('Немає зв’язку зі Studio. Перевірте інтернет.');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
