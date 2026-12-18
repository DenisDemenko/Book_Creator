import { CircleAlert, CircleCheck } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { runMcpCheck, sampleKeys, samples, type Sample } from '../utils/authorMcpCheck';
import { apiPath } from '../utils/basePath';

export type CheckProps = {
  userId: string;
  onOpenBook: (id: string) => void;
  onOpenCourse?: (id: string) => void;
  onCreated: (course: boolean) => void;
};

const labels: Record<Sample, string> = {
  create_book: 'Тестова книга',
  create_instruction: 'Тестова інструкція',
  create_course: 'Тестовий курс',
};
const details: Record<Sample, string> = {
  create_book: '2 глави про Боржаву',
  create_instruction: 'Складання столу за 3 кроки',
  create_course: '2 уроки Fusion і завдання',
};
type Props = CheckProps & {
  secret: string;
  tools: string[];
  locked: boolean;
  onBusy: (busy: boolean) => void;
};
type Saved = { id: string; title: string };
export function AuthorMcpChecks({
  userId,
  secret,
  tools,
  locked,
  onOpenBook,
  onOpenCourse,
  onCreated,
  onBusy,
}: Props) {
  const [input, setInput] = useState('');
  const [pending, setPending] = useState<Sample | 'check' | null>(null);
  const [notice, setNotice] = useState<{ error: boolean; message: string } | null>(null);
  const [saved, setSaved] = useState<Partial<Record<Sample, Saved>>>({});
  const active = useRef<AbortController | null>(null);
  const ids = useRef<Partial<Record<Sample, string>>>({});
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    setInput('');
    setNotice(null);
  }, [secret]);
  const busy = locked || !!pending;
  async function run(tool: 'check' | Sample) {
    if (active.current || busy) return;
    if (!(secret || input.trim())) {
      field.current?.focus();
      setNotice({
        error: true,
        message: 'Вставте свій ключ у поле перевірки або натисніть «Створити ключ MCP» вище.',
      });
      return;
    }
    const ctrl = new AbortController();
    active.current = ctrl;
    const timer = window.setTimeout(() => ctrl.abort(), 25000);
    setPending(tool);
    onBusy(true);
    setNotice(null);
    try {
      // A retry in this tab must not duplicate a draft, even after a lost reply.
      // Only the request ID is stored. The Bearer secret stays in memory.
      let requestId = '';
      const storageKey = 'studio-mcp-sample-v1:' + userId + ':' + tool;
      if (tool !== 'check') {
        let previous = ids.current[tool];
        try {
          previous ||= sessionStorage.getItem(storageKey) || undefined;
        } catch {}
        requestId = previous || crypto.randomUUID();
        ids.current[tool] = requestId;
        try {
          sessionStorage.setItem(storageKey, requestId);
        } catch {}
      }
      const result = await runMcpCheck(secret || input, tool, requestId, ctrl.signal);
      if (!result.draft) {
        const available = result.tools.map((t) => labels[t]).join(' · ');
        setNotice({
          error: false,
          message: available
            ? 'MCP працює. Ключ підтверджено. Доступні тести — ' + available + '.'
            : 'MCP працює. Для вашої ролі немає інструментів створення.',
        });
        return;
      }
      const { id, tool: kind, replayed } = result.draft;
      const course = kind === 'create_course';
      // Verify visibility with the ordinary Studio session, never the MCP key.
      const res = await fetch(apiPath((course ? '/api/courses/' : '/api/books/') + encodeURIComponent(id)), {
        cache: 'no-store',
        credentials: 'same-origin',
        signal: ctrl.signal,
        redirect: 'error',
      });
      if (res.status === 404 && replayed) {
        delete ids.current[kind];
        try {
          sessionStorage.removeItem(storageKey);
        } catch {}
        setSaved((prev) => ({ ...prev, [kind]: undefined }));
        throw new Error('Попередня чернетка недоступна. Натисніть тест ще раз для створення нової.');
      }
      const data = res.ok ? await res.json() : null;
      const doc = course ? data?.course : data?.book;
      if (doc?.id !== id || (course ? doc.ownerId : data?.ownerId) !== userId)
        throw new Error(
          'MCP підтвердив запис, але Studio не відкрила документ. Повторіть тест у цій вкладці.',
        );
      setSaved((prev) => ({ ...prev, [kind]: { id, title: doc.title || samples[kind].title } }));
      onCreated(course);
      setNotice({
        error: false,
        message:
          (replayed ? 'Знайдено раніше створений документ' : 'Чернетку створено й перевірено') +
          ' «' +
          doc.title +
          '».',
      });
    } catch (err) {
      const message = ctrl.signal.aborted
        ? 'Час очікування минув. Повторіть тест у цій вкладці.'
        : err instanceof Error && err.constructor === Error
          ? err.message
          : 'Немає відповіді Studio. Перевірте з’єднання та повторіть тест.';
      setNotice({ error: true, message });
    } finally {
      window.clearTimeout(timer);
      active.current = null;
      setPending(null);
      onBusy(false);
    }
  }
  return (
    <div
      data-mcp-checks
      data-testid="author-mcp-checks"
      className="space-y-3 rounded-xl border border-cyan-700/70 bg-slate-950/60 p-3 sm:p-4"
    >
      <h3 className="text-base font-semibold text-white">Перевірка у Studio</h3>
      {secret ? (
        <p>Для перевірки використовується щойно створений ключ.</p>
      ) : (
        <label className="block">
          Ключ MCP для перевірки
          <input
            ref={field}
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Вставте скопійований ключ nst_…"
            value={input}
            disabled={busy}
            onChange={(e) => {
              setInput(e.target.value);
              setNotice(null);
            }}
            className="mt-1 w-full min-w-0 rounded-lg bg-white px-3 py-2.5 text-base text-slate-950 placeholder:text-slate-500"
          />
          <span className="mt-1 block text-xs text-slate-300">Після закриття панелі поле очиститься.</span>
        </label>
      )}
      <button
        type="button"
        disabled={busy}
        data-mcp-verify
        onClick={() => void run('check')}
        className="w-full min-h-11 rounded-lg bg-cyan-300 px-3 py-2.5 font-bold text-slate-950 disabled:opacity-60"
      >
        {pending === 'check' ? 'Перевіряємо…' : 'Перевірити MCP'}
      </button>
      <div role="status" aria-live="polite" aria-atomic="true" className="empty:hidden">
        {notice && (
          <div className={`flex items-start gap-2 ${notice.error ? 'text-amber-200' : 'text-emerald-200'}`}>
            {notice.error ? (
              <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            ) : (
              <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            )}
            <span>{notice.message}</span>
          </div>
        )}
      </div>
      <p className="text-sm text-slate-300">
        Перевірка з’єднання нічого не записує. Кожен тест нижче додає приватну чернетку. Повтор у цій вкладці
        відкриває доступ до того самого прикладу.
      </p>
      <div className="grid gap-2 lg:grid-cols-3">
        {sampleKeys.map((tool) => {
          const allowed = tools.includes(tool);
          const doc = saved[tool];
          const open = tool === 'create_course' ? onOpenCourse : onOpenBook;
          return (
            <div key={tool} className="min-w-0 rounded-lg border border-slate-600 bg-slate-900">
              <button
                type="button"
                disabled={busy || !allowed}
                onClick={() => void run(tool)}
                aria-label={labels[tool]}
                className="w-full rounded-lg px-3 py-3 text-left hover:bg-cyan-950 disabled:opacity-60"
              >
                <span className="block font-bold text-cyan-200">
                  {pending === tool ? 'Перевіряємо…' : labels[tool]}
                </span>
                <span className="mt-1 block text-xs text-slate-300">
                  {allowed ? details[tool] : 'Недоступно для вашої ролі'}
                </span>
              </button>
              {doc && open && (
                <div className="border-t border-slate-600 px-3 py-2">
                  <span className="block break-words text-xs">{doc.title}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => open(doc.id)}
                    className="min-h-11 text-left font-semibold text-cyan-200 underline"
                  >
                    Відкрити створений документ
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
