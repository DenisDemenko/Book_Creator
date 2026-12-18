import { WorldInsert } from './PanelInsert';
import React, { useMemo, useState } from 'react';
import { AtlasArchiveFile, atlasMemberName } from './AtlasArchiveFile';
import type { Book } from '../types';
import { MapPin, ArrowRight, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { LOCATION_FIELDS, SETTING_FIELDS, WORLD_FIELDS, type WorldBase } from '../../shared/storyWorld';
import { indexAtlas, searchAtlas, type AtlasBook, type AtlasScene } from '../utils/bookAtlas';

type Props = {
  book: AtlasBook & Pick<Book, 'knowledgeFiles'>;
  en: boolean;
  current?: string;
  onOpen: (chapter: string, section: string) => void;
};
const control = 'min-h-11 rounded-xl px-3 border border-slate-600/50 text-sm font-semibold disabled:opacity-40';
const pageSize = 8;

function Fields<T extends WorldBase>({ data, fields, en }: {
  data: T; fields: readonly (readonly [keyof T, string, string])[]; en: boolean;
}) {
  return <div className="space-y-3 text-[15px] leading-relaxed">
    <WorldInsert key={data.id} data={data} fields={fields} />
    {fields.map(([key, uk, english]) => {
      const value = data[key];
      if (key === 'name' || typeof value !== 'string' || !value.trim()) return null;
      const content = <p className="whitespace-pre-wrap select-text">{value}</p>;
      const label = en ? english : uk;
      return key === 'notes' || value.length > 1300
        ? <details key={String(key)}><summary className="cursor-pointer py-2 font-semibold">{label}</summary>{content}</details>
        : <div key={String(key)}><h5 className="text-xs font-semibold mb-1 opacity-80">{label}</h5>{content}</div>;
    })}
  </div>;
}

export function BookAtlas({book, en, current, onOpen}: Props) {
  const t = (uk: string, english: string) => en ? english : uk;
  const index = useMemo(() => indexAtlas(book),
    [book.storyWorld, book.storyLocations, book.chapters, book.accessRestricted]);
  const {world, links} = index;
  const files = book.accessRestricted ? [] : book.knowledgeFiles?.filter(atlasMemberName) ?? [];
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<'places' | 'scenes' | 'world'>(index.places.length ? 'places' : index.scenes.length ? 'scenes' : 'world');
  const [page, setPage] = useState(0);
  const {places, scenes} = useMemo(() => searchAtlas(index, query), [index, query]);
  if (!files.length && !world && !index.places.length && !index.scenes.length) return (
    <p className="glass-panel rounded-2xl p-4 text-sm leading-relaxed">
      {book.accessRestricted ? t('У доступних сценах ще немає обстановки.', 'No settings in available scenes.')
        : t('Додайте світ, локацію або обстановку у вкладці «Персонажі і сцена». Картки цієї книги з’являться тут.', 'Add a world, location or setting in Characters and scene to see it here.')}
    </p>
  );
  const count = mode === 'places' ? places.length : scenes.length;
  const pages = Math.ceil(count / pageSize);
  const active = Math.max(0, Math.min(page, pages - 1));
  const start = active * pageSize;
  const exactNumber = /^[№#]?\s*\d+$/.test(query.trim());
  const searchLabel = t('Ім’я, місце, епоха або № сцени', 'Name, place, era or scene no.');
  const open = (s: AtlasScene) => <button type="button" key={s.sectionId}
    aria-current={s.sectionId === current ? 'true' : undefined}
    className="min-h-11 w-full flex gap-2 items-center text-left text-sm py-2 border-t border-slate-500/30"
    onClick={() => onOpen(s.chapterId, s.sectionId)}>
    <span className="min-w-0 flex-1"><b>№{s.number}</b> · {s.title.replace(/^0*\d+\s*·\s*/, '') || s.setting.name}</span>
    <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
  </button>;
  const nav = pages > 1 && <div className="flex items-center justify-between gap-1">
    <button type="button" className={control} aria-label={t('Попередня сторінка','Previous page')} disabled={!active}
      onClick={() => setPage(active-1)}><ChevronLeft size={16}/></button>
    <span aria-live="polite">{active+1} / {pages}</span>
    <button type="button" className={control} aria-label={t('Наступна сторінка','Next page')} disabled={active+1>=pages}
      onClick={() => setPage(active+1)}><ChevronRight size={16}/></button>
  </div>;
  return <section data-book-atlas="" className="min-w-0 space-y-3 [overflow-wrap:anywhere]">
    <header>
      <h3 className="text-lg font-bold leading-snug">{world?.name || t('Атлас книги','Book atlas')}</h3>
      <p className="mt-1 text-sm">{t('Локації','Locations')} · {index.places.length}　{t('Сцени з обстановкою','Scene settings')} · {index.scenes.length}</p>
    </header>
    {!!files.length && <details className="glass-panel rounded-xl px-3">
      <summary className="cursor-pointer py-3 text-sm font-semibold">
        {t('Файли архіву','Archive files')} · {files.length}
      </summary>
      <p className="text-sm">{t('Копії з Бази знань на дату експорту. Поточні зміни відображаються в картках.', 'Knowledge base snapshots from the export date. Cards show current changes.')}</p>
      {files.map(file => <AtlasArchiveFile key={file.id} file={file} en={en} />)}
    </details>}
    <div className="flex flex-wrap gap-1">
      {(['places','scenes','world'] as const).map((key,i) => (key !== 'world' || world) &&
        <button key={key} type="button" aria-pressed={mode===key}
          className={control+(mode===key?' [background-color:var(--sun-acc-20)] border-current':'')}
          onClick={() => {setMode(key);setPage(0);}}>
          {[t('Локації','Locations'),t('Сцени','Scenes'),t('Світ','World')][i]}
        </button>)}
    </div>
    {mode === 'world' && world ? <Fields data={world} fields={WORLD_FIELDS} en={en}/> : <>
      <label className="flex items-center gap-2 rounded-xl border border-slate-500/60 px-2">
        <Search size={16} className="shrink-0" aria-hidden="true"/>
        <input type="search" aria-label={searchLabel} placeholder={searchLabel} value={query}
          className="min-w-0 w-full min-h-11 text-base bg-transparent"
          onKeyDown={e=>{if (e.key !== 'Escape') e.stopPropagation();}} onChange={e=>{setQuery(e.target.value);setPage(0);}}/>
      </label>
      <p role="status">{t('Знайдено','Results')} · {count}</p>
      {nav}
      {!count && <p className="text-sm">{t('Збігів немає. Перевірте запит або відкрийте іншу вкладку.', 'No matches. Try another search or view.')}</p>}
      {mode === 'places' ? places.slice(start,start+pageSize).map(p =>
        <details key={p.id} className="glass-panel rounded-2xl px-3">
          <summary className="cursor-pointer py-3 text-[15px] font-semibold leading-snug">
            {p.name || t('Без назви','Untitled')} <small className="opacity-75">({links.get(p.id)?.length || 0})</small>
          </summary>
          <div className="pb-3 space-y-3">
            <Fields data={p} fields={LOCATION_FIELDS} en={en}/>
            {!!links.get(p.id)?.length && <div><h5 className="font-semibold py-2">{t('Відкрити сцену','Open scene')}</h5>{links.get(p.id)?.filter(s => !exactNumber || scenes.includes(s)).map(open)}</div>}
          </div>
        </details>) : scenes.slice(start,start+pageSize).map(s =>
        <details key={s.sectionId} className="glass-panel rounded-2xl px-3">
          <summary className="cursor-pointer py-3 text-[15px] font-semibold leading-snug">
            №{s.number} · {(s.setting.name || s.title).replace(/^0*\d+\s*·\s*/, '')}
          </summary>
          <div className="pb-3 space-y-3">
            {s.places.map(p=><p key={p.id} className="flex items-start gap-1 text-sm"><MapPin size={15} className="shrink-0"/>{p.name}</p>)}
            <Fields data={s.setting} fields={SETTING_FIELDS} en={en}/>
            <h5 className="font-semibold">{t('Відкрити сцену','Open scene')}</h5>{open(s)}
          </div>
        </details>)}
    </>}
  </section>;
}
