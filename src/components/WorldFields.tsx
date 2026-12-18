import { WorldInsert } from './PanelInsert';
import React from 'react';
import { PanelTextField } from './PanelTextField';
import { useLanguage } from '../i18n/LanguageContext';
import { WORLD_FIELDS } from '../../shared/storyWorld';

interface Props {
  value: any;
  fields?: ReadonlyArray<readonly [string, string, string]>;
  onChange: (patch: any) => void;
  disabled?: boolean;
  readingLayout?: boolean;
}

export function WorldFields({ value, fields = WORLD_FIELDS, onChange, disabled = false, readingLayout = false }: Props) {
  const en = useLanguage().lang === 'en';
  return (
    <fieldset disabled={disabled} className="space-y-2 min-w-0" data-world-fields>
      {readingLayout && value && <WorldInsert key={value.id} data={value} fields={fields} />}
      {fields.map(([key, uk, english]) => {
        const label = en ? english : uk;
        const control = {
          name: 'world-' + key,
          value: value?.[key] || '',
          maxLength: key === 'name' ? 300 : ['description', 'notes'].includes(key) ? 16000 : 8000,
          onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
            onChange({ [key]: e.target.value, approved: false }),
        };
        if (readingLayout) {
          return <PanelTextField key={key} label={label} en={en} compact={key === 'name'} {...control} />;
        }
        const compact = ['name', 'era', 'time', 'season', 'weather', 'light'].includes(key);
        const style = 'w-full p-2 rounded-xl bg-slate-950 border border-slate-700 text-sm';
        return (
          <label key={key} className="block text-xs text-slate-300">
            {label}
            {compact ? <input {...control} className={style} /> :
              <textarea {...control} rows={key === 'description' ? 3 : 2} className={style} />}
          </label>
        );
      })}
      <button type="button" data-world-confirm onClick={() => onChange({ approved: true })}
        disabled={!value?.name?.trim()} className="btn-glass px-3 py-2 text-xs rounded-xl">
        {value?.approved ? (en ? '✓ Canon confirmed' : '✓ Канон підтверджено') : (en ? 'Confirm canon' : 'Підтвердити канон')}
      </button>
    </fieldset>
  );
}
