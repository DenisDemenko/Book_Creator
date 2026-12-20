import React, { useEffect, useState, useRef } from 'react';
import type { CourseV2 } from '../types';
import { assetUrl } from '../utils/assetUrl';
import { apiPath } from '../utils/basePath';
import {
  type CourseFile,
  type CourseExtras,
  chunkSize,
  mediaType,
  maxSize,
  fileTypes,
} from '../../shared/courseFiles';
import type { Printable } from '../utils/fullCoursePdf';
const root = (c: CourseV2) => apiPath('/api/courses/' + encodeURIComponent(c.id) + '/materials');
const btn = 'rounded-xl border px-3 py-2 text-xs font-bold disabled:opacity-50';
export function sections(c: CourseV2) {
  return [
    { scope: 'course', item: c, photos: [c.coverUrl] },
    ...c.modules.flatMap((m) => [
      { scope: JSON.stringify([m.id]), item: m, photos: [m.coverPhotoUrl] },
      ...m.lessons.map((l) => ({ scope: JSON.stringify([m.id, l.id]), item: l, photos: l.photoUrls || [] })),
    ]),
  ];
}
async function request(url: string, method = 'GET', body?: object) {
  const binary = body instanceof Blob;
  const r = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' } : undefined,
    body: binary ? body : body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw Error((await r.json().catch(() => null))?.error || 'Помилка матеріалів • ' + r.status);
  return r.status === 204 ? null : r.json();
}
export async function listMaterials(c: CourseV2): Promise<CourseFile[]> {
  return c.privateStore ? sections(c).flatMap((s) => s.item.localFiles || []) : request(root(c));
}
function address(c: CourseV2, f: CourseFile) {
  return f.local?.startsWith('data:') && c.privateStore ? f.local : root(c) + '/' + encodeURIComponent(f.id);
}
async function upload(
  c: CourseV2,
  scope: string,
  file: File,
  progress: (v: string) => void,
): Promise<CourseFile | undefined> {
  const { name, size } = file,
    mime = mediaType(name);
  if (!mime || !size || size > maxSize) throw Error('Перевірте формат і розмір файлу (до 128 МБ).');
  if (c.privateStore) {
    const local = await new Promise<string>((ok, fail) => {
      const r = new FileReader();
      r.onload = () => ok(String(r.result));
      r.onerror = () => fail(r.error);
      r.readAsDataURL(file);
    });
    return { id: crypto.randomUUID(), scope, name, size, mime, local };
  }
  const { id } = await request(root(c), 'POST', { name, size, scope });
  const url = root(c) + '/' + id;
  try {
    for (let i = 0; i < size; i += chunkSize) {
      progress(name + ' · ' + Math.round((i / size) * 100) + '%');
      await request(url + '/' + i, 'PUT', file.slice(i, i + chunkSize));
    }
  } catch (e) {
    await request(url, 'DELETE').catch(() => {});
    throw e;
  }
}
type Props = {
  course: CourseV2;
  item: CourseExtras;
  scope: string;
  access: string;
  onChange: (v: CourseExtras) => void;
};
export function MaterialPanel({ course: c, item, scope, access, onChange }: Props) {
  const [files, set] = useState<CourseFile[]>([]),
    [busy, status] = useState(''),
    [error, err] = useState('');
  const reload = async () => set(await listMaterials(c));
  useEffect(() => {
    let live = true;
    if (!c.privateStore)
      listMaterials(c)
        .then((a) => {
          if (live) set(a);
        })
        .catch((e) => err(e.message));
    return () => {
      live = false;
    };
  }, [c.id]);
  const act = async (fn: () => Promise<void>) => {
    err('');
    status('Обробка…');
    try {
      await fn();
    } catch (e) {
      err((e as Error).message);
    } finally {
      if (!c.privateStore) await reload().catch((e) => err(e.message));
      status('');
    }
  };
  const scopes = sections(c).map((s) => s.scope);
  return (
    <section className="border rounded-xl p-3 space-y-2 text-xs">
      <label className="block font-bold">
        Нотатки до PDF
        <textarea
          className="block w-full mt-1 rounded-lg border p-2 bg-transparent font-normal"
          rows={2}
          disabled={access === 'view'}
          value={item.notes || ''}
          onChange={(e) => onChange({ notes: e.target.value })}
        />
      </label>
      <strong className="block">Додаткові матеріали</strong>
      {access !== 'view' && (
        <>
          <label className="block">
            Приєднати файли · PDF, MIDI, MP3, WAV, фото, креслення
            <input
              type="file"
              multiple
              disabled={!!busy}
              className="block w-full my-2"
              accept={Object.keys(fileTypes)
                .map((k) => '.' + k)
                .join(',')}
              onChange={(e) => {
                const batch = Array.from(e.target.files || []);
                e.target.value = '';
                void act(async () => {
                  const local = [...(item.localFiles || [])];
                  for (const f of batch) {
                    const result = await upload(c, scope, f, status);
                    if (result) local.push(result);
                  }
                  if (c.privateStore) onChange({ localFiles: local });
                });
              }}
            />
          </label>
          <p>
            {c.privateStore
              ? 'Файли зберігаються з курсом локально. Для QR потрібна мережева адреса.'
              : 'До 128 МБ на файл. Вкладення зберігаються одразу. За замовчуванням доступ лише учасникам курсу. Нотатки збережіть разом із курсом.'}
          </p>
        </>
      )}
      <div role="status">{busy || error}</div>
      {(c.privateStore ? item.localFiles || [] : files)
        .filter((f) => f.scope === scope || (scope === 'course' && !scopes.includes(f.scope)))
        .map((f) => {
          const url = address(c, f);
          return (
            <div key={f.id} className="border-t pt-2 flex flex-wrap items-center gap-2">
              <strong className="break-all">
                {f.scope !== scope ? 'Без розділу · ' : ''}
                {f.name}
              </strong>{' '}
              {Math.ceil(f.size / 1024)} КБ
              {!c.privateStore && (
                <a className="underline" target="_blank" rel="noreferrer" href={url}>
                  Відкрити
                </a>
              )}
              <a className="underline" href={url + (c.privateStore ? '' : '?download=1')} download={f.name}>
                Завантажити
              </a>
              {access === 'manage' && !c.privateStore && (
                <button
                  className={btn}
                  disabled={!!busy}
                  onClick={() => {
                    if (
                      confirm(
                        f.token
                          ? 'Відкликати доступ? Раніше видані QR-коди перестануть діяти.'
                          : 'Кожен, хто має посилання або QR-код, зможе отримати цей файл без входу. Дозволити?',
                      )
                    )
                      void act(() => request(url + '/share', 'POST', { enabled: !f.token }));
                  }}
                >
                  {f.token ? 'Відкликати посилання' : 'Дозволити доступ за посиланням'}
                </button>
              )}
              {access === 'manage' && (
                <button
                  className={btn}
                  disabled={!!busy}
                  onClick={() => {
                    if (confirm('Видалити ' + f.name + '? Посилання в попередніх PDF перестануть працювати.'))
                      void act(async () => {
                        if (c.privateStore)
                          onChange({ localFiles: item.localFiles?.filter((x) => x.id !== f.id) });
                        else await request(url, 'DELETE');
                      });
                  }}
                >
                  Видалити файл
                </button>
              )}
            </div>
          );
        })}
    </section>
  );
}
function makeItems(c: CourseV2, files: CourseFile[]) {
  const rows: Printable[] = [];
  for (const { scope, item, photos } of sections(c)) {
    for (const [i, p] of photos.entries()) {
      if (!p) continue;
      const src = assetUrl(p),
        url = new URL(src, location.href);
      rows.push({
        scope,
        name: item.title + ' · фото ' + (i + 1),
        src,
        link: /^https?:$/.test(url.protocol) ? url.href : '',
        image: true,
        inline: true,
        qr: false,
      });
    }
    for (const f of files.filter((f) => f.scope === scope)) {
      const src = address(c, f),
        image = f.mime.startsWith('image/');
      const link = c.privateStore
        ? ''
        : new URL(f.token ? apiPath('/api/course-materials/shared/' + f.token) : src, location.href).href;
      rows.push({
        scope,
        name: f.name,
        src,
        link,
        image,
        inline: image,
        qr: false,
        shared: !!f.token,
        download: true,
      });
    }
  }
  return rows;
}
export function FullCoursePDF({ course: c }: { course: CourseV2 }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [rows, set] = useState<Printable[]>([]),
    [busy, status] = useState(''),
    [error, err] = useState(''),
    [notes, toggle] = useState(true),
    [pdf, result] = useState(''),
    [ready, enable] = useState(false);
  useEffect(
    () => () => {
      if (pdf) URL.revokeObjectURL(pdf);
    },
    [pdf],
  );
  async function start() {
    ref.current?.showModal();
    result('');
    status('Читаю матеріали…');
    err('');
    enable(false);
    set([]);
    try {
      set(makeItems(c, await listMaterials(c)));
      enable(true);
    } catch (e) {
      err((e as Error).message);
    } finally {
      status('');
    }
  }
  async function build() {
    status('Формую PDF…');
    err('');
    result('');
    try {
      const { fullCoursePdf } = await import('../utils/fullCoursePdf');
      const data = await fullCoursePdf(c, rows, notes, status);
      const url = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: 'application/pdf' }));
      result(url);
      const a = document.createElement('a');
      a.href = url;
      a.download = c.title + '.pdf';
      document.body.append(a);
      a.click();
      a.remove();
    } catch (e) {
      err((e as Error).message);
    } finally {
      status('');
    }
  }
  return (
    <>
      <button className={btn + ' bg-emerald-700 text-white'} onClick={start} disabled={!!busy}>
        Сформувати PDF курсу
      </button>
      <dialog
        ref={ref}
        className="m-auto max-w-xl w-[94vw] max-h-[88vh] overflow-y-auto rounded-2xl p-5 backdrop:bg-black/55 bg-white text-slate-900"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2 className="text-lg font-bold">Повний PDF · {c.title}</h2>
        <p className="my-2 text-sm">
          Усі модулі, уроки й завдання. QR-код і клікабельне посилання отримають тільки позначені матеріали. Для
          закритих файлів потрібен вхід до Студії з доступом до курсу.
        </p>
        <fieldset disabled={!!busy} onChange={() => result('')} className="space-y-3 text-sm">
          <label>
            <input type="checkbox" checked={notes} onChange={(e) => toggle(e.target.checked)} /> Додати нотатки
          </label>
          {rows.length > 0 && (
            <label className="block">
              <input
                type="checkbox"
                disabled={!rows.some((r) => r.link)}
                checked={rows.some((r) => r.link) && rows.every((r) => !r.link || r.qr)}
                onChange={(e) => set(rows.map((r) => ({ ...r, qr: !!r.link && e.target.checked })))}
              />{' '}
              QR для всіх доступних матеріалів
            </label>
          )}
          {rows.map((r, i) => (
            <div key={i} className="border-t pt-2">
              <strong className="block break-all">
                {sections(c).find((s) => s.scope === r.scope)?.item.title} · {r.name}
              </strong>
              {r.image && (
                <label className="mr-3">
                  <input
                    type="checkbox"
                    checked={r.inline}
                    onChange={(e) => set(rows.map((x) => (x === r ? { ...x, inline: e.target.checked } : x)))}
                  />{' '}
                  Ілюстрація
                </label>
              )}
              {r.link ? (
                <label>
                  <input
                    type="checkbox"
                    checked={r.qr}
                    onChange={(e) => set(rows.map((x) => (x === r ? { ...x, qr: e.target.checked } : x)))}
                  />{' '}
                  QR + посилання ·{' '}
                  {r.shared ? 'доступ усім за посиланням' : r.download ? 'для учасників' : 'вихідне посилання'}
                </label>
              ) : (
                'Без мережевої адреси'
              )}
            </div>
          ))}
        </fieldset>
        <p role="status" className="my-3">
          {busy || error}
        </p>
        {pdf && (
          <div className="flex gap-4 my-3 underline">
            <a href={pdf} target="_blank" rel="noreferrer">
              Відкрити PDF
            </a>
            <a href={pdf} download={c.title + '.pdf'}>
              Завантажити PDF
            </a>
          </div>
        )}
        <button className={btn + ' bg-emerald-700 text-white'} disabled={!ready || !!busy} onClick={build}>
          Сформувати й завантажити
        </button>
        <button className={btn + ' ml-2'} disabled={!!busy} onClick={() => ref.current?.close()}>
          Закрити
        </button>
      </dialog>
    </>
  );
}

// Copy the bytes before the existing move workflow drops the source document.
export async function copyCourseMaterials(from: CourseV2, to: CourseV2) {
  const files = await listMaterials(from);
  if (!files.length) return;
  if (
    !from.privateStore &&
    !confirm(
      'Також перенести вкладення? У новому сховищі зміняться адреси матеріалів. Попередні QR-коди перестануть діяти після видалення оригіналу.',
    )
  )
    throw Error('Перенесення скасовано.');
  const dest = sections(to);
  for (const f of files) {
    const response = await fetch(address(from, f));
    if (!response.ok) throw Error('Не вдалося прочитати ' + f.name);
    const blob = await response.blob();
    if (blob.size !== f.size) throw Error('Неповний файл ' + f.name);
    const section = dest.find((s) => s.scope === f.scope) || dest[0];
    const result = await upload(to, section.scope, new File([blob], f.name, { type: f.mime }), () => {});
    if (result) section.item.localFiles = [...(section.item.localFiles || []), result];
  }
  const copied = await listMaterials(to);
  if (
    copied.length !== files.length ||
    copied.reduce((n, x) => n + x.size, 0) !== files.reduce((n, x) => n + x.size, 0)
  )
    throw Error('Перевірка перенесених матеріалів не пройшла.');
}
