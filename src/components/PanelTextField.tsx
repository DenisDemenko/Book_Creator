import React, { useId, useRef, useState } from 'react';
import { BookOpen, X } from 'lucide-react';

type Props = React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label: string;
  en: boolean;
  value: string;
  compact?: boolean;
};

/** A plain reading surface lets touch users scroll without focusing an editor. */
export function PanelTextField({ label, en, value, compact, ...props }: Props) {
  const id = useId();
  const reader = useRef<HTMLDialogElement>(null);
  const [reading, setReading] = useState(false);
  const close = en ? 'Close' : 'Закрити';
  return (
    <div className="nova-panel-field">
      <div className="flex items-center justify-between gap-2 min-h-11">
        <label htmlFor={id} className="text-sm font-semibold text-slate-200">{label}</label>
        {value.trim() && (
          <button type="button" aria-haspopup="dialog" aria-label={(en ? 'Read ' : 'Читати ') + label}
            className="flex shrink-0 items-center gap-1.5 min-h-11 px-2 text-sm font-semibold rounded-lg text-emerald-400 hover:underline"
            onClick={() => {
              setReading(true);
              reader.current?.showModal();
            }}>
            <BookOpen size={17} aria-hidden />{en ? 'Read' : 'Читати'}
          </button>
        )}
      </div>
      <textarea {...props} id={id} value={value} rows={compact ? 2 : 8} wrap="soft"
        className="block w-full rounded-xl border border-slate-700 bg-slate-950 text-slate-100" />
      <dialog ref={reader} className="nova-panel-reader text-slate-100" aria-label={label}
        onClose={() => setReading(false)}
        onKeyDown={e => { if (e.key === 'Escape') e.stopPropagation(); }}>
        <div className="flex items-center justify-between border-b border-slate-700 gap-2">
          <h3 className="text-lg">{label}</h3>
          <button type="button" onClick={() => reader.current?.close()}
            className="flex items-center gap-1 px-2 min-h-11 rounded-lg text-base font-semibold">
            <X size={19} aria-hidden />{close}
          </button>
        </div>
        {reading && <article tabIndex={0} aria-label={label}>{value}</article>}
      </dialog>
    </div>
  );
}
