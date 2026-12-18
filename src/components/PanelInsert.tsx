import React, { createContext, useContext, useState } from 'react';
import { TextCursorInput } from 'lucide-react';
import type { Character, CharacterInScene } from '../types';
import type { WorldBase } from '../../shared/storyWorld';
import { aiOriginOpen, AI_ORIGIN_CLOSE, normalizeAiOrigin } from '../../shared/aiTextOrigin';

export type InsertChoice = { id?: string; label: string; text?: string; marked?: boolean };
type Target = { en: boolean; insert: (text: string, marked?: boolean) => boolean };
export const PanelInsertContext = createContext<Target | null>(null);

/** Only the manuscript sidebar provides a target. Shared views stay read-only. */
export function PanelInsert({ choices }: { choices: InsertChoice[] }) {
  const target = useContext(PanelInsertContext);
  const [selected, setSelected] = useState('');
  const [needsCursor, setNeedsCursor] = useState(false);
  const available = choices.filter(c => typeof c.text === 'string' && c.text.trim());
  const current = available.find(c => (c.id ?? c.label) === selected) || available[0];
  if (!target || !current) return null;
  const { en, insert } = target;
  const action = en ? 'Insert content into text' : 'Добавити зміст до тексту';
  return (
    <div data-panel-insert="" className="min-w-0 w-full space-y-1.5 mt-2">
      {available.length > 1 && (
        <select className="block min-h-11 w-full min-w-0 rounded-xl border border-slate-600 bg-slate-950 px-2 text-sm text-slate-100"
          aria-label={en ? 'Content to insert' : 'Що вставити'} value={current.id ?? current.label}
          onChange={e => { setSelected(e.target.value); setNeedsCursor(false); }}>
          {available.map(item => <option value={item.id ?? item.label} key={item.id ?? item.label}>{item.label}</option>)}
        </select>
      )}
      <button type="button" data-insert-at-caret="" title={current.label}
        aria-label={action + ' · ' + current.label}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border px-2 py-2 text-sm font-semibold [border-color:var(--sun-acc-40)] [background-color:var(--sun-acc-15)] [color:var(--sun-soft)] hover:[background-color:var(--sun-acc-25)]"
        onMouseDown={e => e.preventDefault()}
        onClick={() => setNeedsCursor(!insert(current.text!, current.marked))}>
        <TextCursorInput size={17} className="shrink-0" aria-hidden />{action}
      </button>
      {needsCursor && <p role="status" className="text-sm font-medium text-slate-200">
        {en ? 'Place the cursor on the current page first.' : 'Спочатку встановіть курсор на поточній сторінці.'}
      </p>}
    </div>
  );
}

export function HeroInsert({ hero, part }: { hero: Character; part: CharacterInScene }) {
  const target = useContext(PanelInsertContext);
  if (!target) return null;
  const { en } = target;
  const choices = [
    { label: en ? 'Biography' : 'Біографія', text: hero.biography },
    { label: en ? 'Full name' : 'Ім’я та прізвище', text: [hero.name, hero.surname].filter(Boolean).join(' ') },
    { label: en ? 'Appearance' : 'Зовнішність', text: Object.values(hero.appearance || {}).filter(Boolean).join(', ') },
    { label: en ? 'Motivation' : 'Мотивація', text: hero.personality?.motivation },
    { label: en ? 'Goal' : 'Мета', text: part.goal },
    { label: en ? 'Emotional state' : 'Емоційний стан', text: part.emotionalState },
    { label: en ? 'Action' : 'Дія', text: part.action },
    { label: en ? 'Conflict' : 'Конфлікт', text: part.conflict },
  ];
  const body = choices.map(item => item.text).filter(text => text?.trim());
  if (body.length > 1) choices.push({ label: en ? 'Full profile' : 'Вся картка героя', text: body.join('\n\n') });
  return <PanelInsert choices={choices} />;
}

export function WorldInsert<T extends WorldBase>({ data, fields }: {
  data: T; fields: readonly (readonly [keyof T, string, string])[];
}) {
  const target = useContext(PanelInsertContext);
  if (!target) return null;
  const choices: InsertChoice[] = [];
  for (const [key, uk, en] of fields) {
    const value = data[key];
    if (typeof value !== 'string' || !value.trim() || key === 'notes') continue;
    const origin = key === 'description' && normalizeAiOrigin(data.descriptionOrigin);
    const text = origin ? [aiOriginOpen(origin), value, AI_ORIGIN_CLOSE].join('\n\n') : value;
    const item = { id: String(key), label: target.en ? en : uk, text, marked: !!origin };
    if (key === 'description') choices.unshift(item);
    else choices.push(item);
  }
  if (choices.length > 1) {
    const all = [data.name, ...choices.filter(item => item.id !== 'name').map(item => item.text)].filter(Boolean);
    choices.push({ label: target.en ? 'All fields except notes' : 'Уся картка без нотаток',
      text: all.join('\n\n'), marked: choices.some(item => item.marked) });
  }
  return <PanelInsert choices={choices} />;
}
