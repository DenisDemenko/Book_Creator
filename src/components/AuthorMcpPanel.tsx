import React, { useState } from 'react';
import { AuthorMcpChecks, type CheckProps } from './AuthorMcpChecks';
import { API_BASE, apiPath } from '../utils/basePath';
import { requestKeys, type Key } from '../utils/authorMcpKeys';

const names: Record<string, string> = {
  create_book: 'Книги',
  create_instruction: 'Інструкції',
  create_course: 'Курси',
};
export function AuthorMcpPanel(props: CheckProps) {
  const [checking, setChecking] = useState(false);
  const [keys, setKeys] = useState<Key[]>([]);
  const [tools, setTools] = useState<string[]>([]);
  const [usage, setUsage] = useState<{ count: number; limit: number }>();
  const [secret, setSecret] = useState('');
  const [ready, setReady] = useState(false);
  const full = usage && usage.count >= usage.limit;
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const endpoint = window.location.origin + apiPath('/api/external/v1/mcp');
  async function refresh() {
    const data = await requestKeys('GET');
    setKeys(data.keys);
    setTools(data.tools);
    setUsage(data.limit ? { count: data.activeCount, limit: data.limit } : undefined);
    setReady(true);
    return data.keys;
  }
  async function act(method: 'GET' | 'POST' | 'DELETE', key?: Key) {
    if (busy || checking) return;
    setBusy(true);
    setMessage('');
    try {
      if (method === 'GET') {
        await refresh();
      } else if (method === 'POST') {
        const data = await requestKeys('POST');
        setKeys((prev) => [data.record, ...prev]);
        setSecret(data.token);
        setUsage((u) => u && { ...u, count: u.count + 1 });
      } else if (key) {
        await requestKeys('DELETE', key.id);
        setKeys((prev) => prev.filter((k) => k.id !== key.id));
        setUsage((u) => u && { ...u, count: u.count - 1 });
        setMessage('Ключ відкликано.');
      }
    } catch (e) {
      let detail = (e as Error).message;
      // A proxy may lose the one-time response after the insert. Never retry POST automatically.
      if (method === 'POST') {
        try {
          const current = await refresh();
          const added = current.filter((k) => !keys.some((old) => old.id === k.id));
          if (added.length) {
            detail +=
              ' У списку з’явилися нові ключі (' +
              added.map((k) => k.prefix + '…').join(', ') +
              '). Повний ключ повторно не показується. Відкликайте лише ті ключі, які точно не використовуєте.';
          } else {
            detail += ' Нових ключів у списку поки немає.';
          }
        } catch {
          setReady(false);
          detail += ' Не вдалося перевірити результат. Оновіть список перед наступною спробою.';
        }
      } else if (method === 'GET') {
        setReady(false);
        setTools([]);
      }
      setMessage(detail);
    } finally {
      setBusy(false);
    }
  }
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage('Скопійовано.');
    } catch {
      setMessage('Виділіть значення та скопіюйте вручну.');
    }
  }
  const btn =
    'rounded-lg border border-cyan-400/60 px-3 py-2 text-sm font-semibold text-cyan-100 disabled:opacity-50';
  return (
    <section data-author-mcp className="rounded-2xl border border-slate-600 bg-slate-900 p-4 text-sm text-slate-100">
      <button
        type="button"
        className="w-full text-left font-semibold"
        aria-expanded={open}
        disabled={busy || checking}
        onClick={() => {
          setOpen(!open);
          setSecret('');
          setMessage('');
          if (!open) {
            setReady(false);
            setKeys([]);
            setTools([]);
            setUsage(undefined);
            void act('GET');
          }
        }}
      >
        {open ? '−' : '+'} Підключити ШІ через MCP
      </button>
      {open && (
        <div className="mt-4 space-y-3">
          <p>
            Створюйте чернетки з вашого ШІ-помічника. Ключ дає змогу додавати нові роботи. Читання збережених
            книг і публікація недоступні.
          </p>
          <p>
            {tools.length
              ? tools.map((t) => names[t]).join(' · ')
              : busy
                ? 'Перевіряємо права…'
                : !ready
                  ? 'Права доступу поки не перевірено.'
                  : 'Для створення потрібні права автора або викладача.'}
          </p>
          <label className="block">
            1. У клієнті виберіть Streamable HTTP і вставте цю адресу.
            <input
              readOnly
              className="mt-1 w-full rounded bg-white p-2 text-slate-950"
              value={endpoint}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <button className={btn} type="button" onClick={() => void copy(endpoint)}>
            Копіювати адресу
          </button>
          <p>
            2. Виберіть Bearer Token. Створіть окремий ключ для кожного клієнта й вставте його в захищене
            поле. Не надсилайте ключ у чат.
          </p>
          <button
            className={btn}
            type="button"
            disabled={busy || checking || !ready || full || !tools.length || !!secret}
            onClick={() => void act('POST')}
          >
            Створити ключ MCP
          </button>{' '}
          <button
            type="button"
            className={btn}
            disabled={busy || checking || !!secret}
            onClick={() => void act('GET')}
          >
            Оновити список ключів
          </button>
          {usage && (
            <p>
              Активні ключі всіх застосунків — {usage.count} із {usage.limit}. З них MCP — {keys.length}.
            </p>
          )}
          {full && (
            <p>
              Ліміт вичерпано. Щоб звільнити місце, відкличте лише невикористаний ключ у списку нижче або в
              налаштуваннях відповідного застосунку.
            </p>
          )}
          {secret && (
            <div className="space-y-2">
              <label className="block">
                Ключ показується один раз
                <input
                  type="password"
                  autoComplete="off"
                  readOnly
                  value={secret}
                  onFocus={(e) => e.target.select()}
                  className="mt-1 w-full rounded bg-white p-2 text-slate-950"
                />
              </label>
              <button type="button" className={btn} onClick={() => void copy(secret)}>
                Копіювати ключ
              </button>{' '}
              <button type="button" className={btn} disabled={checking} onClick={() => setSecret('')}>
                Приховати
              </button>
            </div>
          )}
          <p role="status">{message}</p>
          <AuthorMcpChecks
            {...props}
            key={keys.map((k) => k.id).join(',')}
            secret={secret}
            tools={tools}
            locked={busy}
            onBusy={setChecking}
          />
          <p>
            3. Попросіть помічника показати план. Після збереження оновіть кабінет і відкрийте чернетку для
            перевірки.
          </p>
          <a
            className="inline-block text-cyan-200 underline"
            href={API_BASE + '/fusion-author-mcp.mjs'}
            download
          >
            Завантажити адаптер для stdio (Node.js 22+)
          </a>
          {!!keys.length && <h3 className="font-semibold">Активні ключі</h3>}
          {keys.map((k) => (
            <div key={k.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {k.prefix}… · {new Date(k.createdAt).toLocaleString('uk-UA')}
              </span>
              <button
                type="button"
                disabled={busy || checking || !!secret || !ready}
                className={btn}
                onClick={() => void act('DELETE', k)}
              >
                Відкликати
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
