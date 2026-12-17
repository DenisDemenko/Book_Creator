import React, { useMemo, useState } from 'react';
import type { Book, Section } from '../types';
import { matchingScenes, sceneChoices, type SceneChoice } from '../utils/sceneChoices';

interface Props {
  chapters: Book['chapters'];
  section?: Section;
  en: boolean;
  onSelectSection: (chapterId: string, sectionId: string) => void;
}

const pageSize = 6;
const control = 'min-h-11 min-w-11 rounded-lg border border-slate-600 px-2 font-semibold hover:bg-slate-800 disabled:opacity-40';

export function ScenePicker({ chapters, section, en, onSelectSection }: Props) {
  const choices = useMemo(() => sceneChoices(chapters), [chapters]);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const matches = useMemo(() => matchingScenes(choices, query), [choices, query]);
  const resultsId = React.useId();
  const current = choices.find(item => item.chapterId === section?.chapterId && item.sectionId === section.id);
  if (!choices.length) return null;
  const offset = Math.min(page, Math.max(0, Math.ceil(matches.length / pageSize) - 1)) * pageSize;
  const label = en ? 'Scene number or title' : 'Номер або назва сцени';
  function title(item: SceneChoice) {
    // Imported titles can already contain the ordinal. Keep the original title in the book.
    const prefix = item.title.match(/^(\d+)\s*·\s*(?=\S)/);
    if (prefix && Number(prefix[1]) === item.number) return item.title.slice(prefix[0].length);
    return item.title || (en ? 'Untitled' : 'Без назви');
  }

  function close() {
    setOpen(false);
    setQuery('');
    setPage(0);
  }

  function select(item: SceneChoice) {
    close();
    if (item !== current) onSelectSection(item.chapterId, item.sectionId);
  }

  return (
    <div className="min-w-0 space-y-2 border-b border-slate-700 pb-3">
      <div className="flex items-center gap-2">
        <button type="button" className={control + ' text-xl'} aria-label={en ? 'Previous scene' : 'Попередня сцена'}
          disabled={!current || current.number === 1} onClick={() => current && select(choices[current.number - 2])}>←</button>
        <div className="min-w-0 flex-1 text-center" aria-live="polite">
          <div className="font-bold">{current
            ? (en ? 'Scene ' : 'Сцена ') + current.number + (en ? ' of ' : ' з ') + choices.length
            : (en ? 'Choose a scene' : 'Виберіть сцену')}</div>
          {current && <div className="mt-1 text-sm [overflow-wrap:anywhere]">{title(current)}</div>}
        </div>
        <button type="button" className={control + ' text-xl'} aria-label={en ? 'Next scene' : 'Наступна сцена'}
          disabled={current?.number === choices.length} onClick={() => select(choices[current?.number ?? 0])}>→</button>
      </div>
      <input type="search" aria-label={label} placeholder={label} autoComplete="off"
        className="block min-h-11 w-full min-w-0 rounded-xl border border-slate-600 bg-slate-950 px-3 text-base text-slate-100"
        value={query} aria-controls={open ? resultsId : undefined}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={e => { setQuery(e.currentTarget.value); setPage(0); setOpen(true); }}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
          if (e.key === 'Enter') {
            e.preventDefault();
            const first = matches[0];
            if (first && (matches.length === 1 || Number(query.replace(/^[№#]/, '')) === first.number)) {
              e.currentTarget.blur();
              select(first);
            } else setOpen(true);
          }
        }} />
      {open && <div id={resultsId} className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span role="status">{!matches.length ? (en ? 'No scenes found' : 'Сцен не знайдено')
            : matches.length <= pageSize ? (en ? 'Found ' : 'Знайдено ') + matches.length
            : (offset + 1) + '–' + Math.min(offset + pageSize, matches.length) + ' / ' + matches.length}</span>
          <button type="button" className={control} onClick={close}>{en ? 'Close' : 'Закрити'}</button>
        </div>
        {matches.slice(offset, offset + pageSize).map(item => (
          <button type="button" key={item.number} aria-current={item === current || undefined}
            className={control + ' block w-full py-2 text-left text-sm [overflow-wrap:anywhere] ' +
              (item === current ? 'bg-slate-800' : '')} onClick={() => select(item)}>
            <span className="font-bold">№{item.number}</span> · {title(item)}
          </button>
        ))}
        {matches.length > pageSize && <div className="flex flex-wrap justify-between gap-1">
          <button type="button" className={control} disabled={!offset}
            onClick={() => setPage(offset / pageSize - 1)}>{en ? '← Previous' : '← Попередні'}</button>
          <button type="button" className={control} disabled={offset + pageSize >= matches.length}
            onClick={() => setPage(offset / pageSize + 1)}>{en ? 'Next →' : 'Наступні →'}</button>
        </div>}
      </div>}
    </div>
  );
}
