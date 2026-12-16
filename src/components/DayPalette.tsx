import { useId, useRef, useState } from 'react';
import { Check, Palette } from 'lucide-react';

const choices = [
  ['studio','Studio','Studio','#006248','#ddf3ea'],
  ['tech','Техно','Tech','#1645b7','#e4edff'],
  ['paper','Папір','Paper','#893919','#fae9d7'],
  ['lavender','Лаванда','Lavender','#6330aa','#eee6ff'],
  ['graphite','Графіт','Graphite','#22303e','#e3e9ef'],
] as const;

export function DayPalette({uk, light}: {uk:boolean; light:boolean}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState(() => choices.find(c => c[0] === document.documentElement.dataset.dayPalette) ?? choices[0]);
  const title = uk ? 'Денна палітра' : 'Day palette';
  const name = uk ? 1 : 2;
  return <>
    <button type="button" ref={trigger} popoverTarget={id} className="fl-palette-trigger"
      title={title + ' · ' + active[name]} aria-label={title + ' · ' + active[name]}
      onClick={e => {
        const r = e.currentTarget.getBoundingClientRect();
        if (panel.current) panel.current.style.right = Math.max(8, Math.min(innerWidth - 248, innerWidth - r.right)) + 'px';
        if (panel.current) panel.current.style.top = Math.min(innerHeight - 100, r.bottom + 8) + 'px';
      }}>
      <Palette size={18} aria-hidden="true"/><span style={{background:active[3]}} />
    </button>
    <div popover="auto" ref={panel} id={id} className="fl-palette-menu" role="group" aria-label={title}>
      <strong>{title}</strong>
      {choices.map(c => <button type="button" key={c[0]} aria-pressed={active===c}
        onClick={() => {
          document.documentElement.dataset.dayPalette=c[0];
          try { localStorage.setItem('nova_day_palette',c[0]); } catch { /* session only */ }
          setActive(c);
          panel.current?.hidePopover();
          trigger.current?.focus({preventScroll:true});
        }}>
        <span style={{background:'linear-gradient(115deg,'+c[3]+' 54%,'+c[4]+' 55%)'}}/>
        {c[name]}{active===c && <Check size={17} aria-hidden="true"/>}
      </button>)}
      {!light && <small>{uk ? 'Застосується в денному режимі' : 'Applies in day mode'}</small>}
    </div>
  </>;
}
