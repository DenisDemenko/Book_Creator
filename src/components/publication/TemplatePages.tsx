import React, { useState } from 'react';
import { BLOCK_BACKGROUND_TARGETS, type BlockBackgroundStyleId as Id, type BlockBackgrounds, type CustomBookDesignTheme, type DesignerThemeEntity } from '../../data/customBookDesignTheme';
import { getBookDesignThemeCard, type BookDesignThemeId } from '../../data/bookDesignThemeCatalog';
import './templatePages.css';

const examples: Record<Id, [DesignerThemeEntity, string, string]> = {
  Quote: ['quote', '«Коли заблукаєш, шукай річку. Вона завжди знає дорогу додому».', 'Слова іншої людини або уривок із джерела.'],
  Epigraph: ['epigraph', 'У кожної стежки є свій перший крок.', 'Короткий вислів перед початком розділу.'],
  InnerThought: ['inner-thought', 'Може, саме тут батько й залишив свій знак?', 'Думка героя, яку він не вимовляє вголос.'],
  LocationTime: ['location-time', 'Боржава   •   6 вересня, 06:40', 'Місце й час подій на початку сцени.'],
  Letter: ['letter', 'Доню, я поклав у конверт карту. Синім олівцем позначив наш старий міст. Тато', 'Уривок листа в тексті розділу.'],
  ChatMessage: ['chat-message', 'Марко, 08:12   •   Я біля мосту. Бачу тебе!', 'Окрема репліка в листуванні.'],
  Lore: ['lore', 'За переказами, цей міст збудували за одну ніч. Відтоді його називають Місячним.', 'Довідка про історію місця або світу книги.'],
  SystemMessage: ['system-message', 'Готово. Контур замкнено, площа кімнати 12 м².', 'Відповідь програми після виконаної дії.'],
  KeyIdea: ['key-idea', 'Перед збереженням перевірте, чи остання точка збігається з першою.', 'Основне правило, яке читач має запам’ятати.'],
  CaseStudy: ['case-study', 'Приклад. Для кімнати 4 × 3 м периметр дорівнює 14 м. Звірте його із сумою замірів.', 'Практичний приклад застосування правила.'],
  Evidence: ['evidence', 'Журнал замірів   /   № 07\nAB = 4 м, BC = 3 м, CD = 4 м, DA = 3 м.', 'Першоджерело або зафіксовані дані.'],
  Caption: ['caption', 'Рисунок 1 — Монтажна пластина з двома отворами', 'Підпис під рисунком. Розмірні лінії й геометрія залишаються без змін.'],
  Footnote: ['footnote', '¹ Усі розміри наведено в міліметрах. Отвори наскрізні.', 'Пояснення до позначки в тексті або на рисунку.'],
};
const pages: { title:string; ids:Id[]; number:string }[] = [
  {title:'Книга', ids:['Quote','Epigraph','InnerThought','LocationTime'],number:'17'},
  {title:'Листування', ids:['Letter','ChatMessage','Lore'],number:'18'},
  {title:'Інструкція', ids:['KeyIdea','CaseStudy','SystemMessage','Evidence'],number:'04'},
  {title:'Креслення', ids:['Caption','Footnote'],number:'01'},
];

function Plate() {
  return <svg viewBox="0 0 340 213" role="img" aria-label="Пластина 120 на 60 мм, два отвори діаметром 12 мм, між центрами 80 мм">
    <g fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="42" y="50" width="240" height="120"/>
      <circle cx="82" cy="110" r="12"/><circle cx="242" cy="110" r="12"/>
      <g strokeWidth=".85">
        <path strokeDasharray="10 3 2 3" d="M32 110H292M82 88V132M242 88V132"/>
        <path d="M42 48V17M282 48V17M42 24H282M286 50H319M286 170H319M312 50V170M82 133V200M242 133V200M82 193H242M90 101L127 71H188"/>
      </g>
    </g>
    <path fill="currentColor" d="M42 24l9 -2v4zM282 24l-9 -2v4zM312 50l-2 9h4zM312 170l-2 -9h4zM82 193l9 -2v4zM242 193l-9 -2v4zM90 101l6 -8 3 4z"/>
    <g fill="currentColor" textAnchor="middle" fontSize="14" fontFamily="Arial">
      <text x="162" y="19">120</text><text x="162" y="188">80</text><text transform="translate(307 110) rotate(-90)">60</text><text x="157" y="66">2 × Ø12</text>
    </g>
  </svg>;
}

type Props = {
  backgrounds:BlockBackgrounds;
  custom:CustomBookDesignTheme | null;
  baseId:BookDesignThemeId;
  controls:(id:Id,label:string)=>React.ReactNode;
  reset:()=>void;
};

export function TemplatePages({backgrounds,custom,baseId,controls,reset}:Props) {
  const [id,select]=useState<Id>('Quote');
  const [compare,setCompare]=useState(false);
  const page=pages.findIndex(p=>p.ids.includes(id));
  const card=getBookDesignThemeCard(baseId);
  const label=(key:Id)=>BLOCK_BACKGROUND_TARGETS.find(b=>b.id===key)!.labelUk;
  const choose=(key:Id)=>{select(key);setCompare(false)};
  const hasChanges=Object.keys(backgrounds).length>0;
  const style=(key:DesignerThemeEntity):React.CSSProperties=>{
    const s=custom?.entities?.[key];
    if(!s?.enabled) return {};
    const border=s.border;
    const result:React.CSSProperties={
      fontFamily:custom?.fonts?.find(f=>f.slot===s.fontSlot)?.family,
      fontSize:s.fontSizePt ? Math.min(32,Math.max(11,s.fontSizePt*1.2)):undefined,
      fontStyle:s.italic===undefined?undefined:s.italic?'italic':'normal',
      fontWeight:s.fontWeight, lineHeight:s.lineHeight, color:s.textColor,
      textAlign:s.align, textTransform:s.uppercase?'uppercase':undefined,
      textIndent:s.firstLineIndentPt!==undefined?s.firstLineIndentPt+'pt':undefined,
      marginTop:s.spaceBeforePt!==undefined?s.spaceBeforePt+'pt':undefined,
      marginBottom:s.spaceAfterPt!==undefined?s.spaceAfterPt+'pt':undefined,
    };
    if(border && border.style!=='none'){
      result.borderStyle=border.style;
      result.borderColor=border.color;
      result.borderWidth=(['top','right','bottom','left'] as const).map(side=>!border.sides?.length||border.sides.includes(side)?(border.widthPt??1)+'pt':'0').join(' ');
    }
    return result;
  };
  const block=(key:Id,excerpt=false)=>{
    const [entity,copy]=examples[key];
    const s=custom?.entities?.[entity];
    const bg=s?.enabled && s.background?.kind==='color'?s.background:undefined;
    const value=compare?bg:backgrounds[key]??bg;
    const fill=value?.color ? 'color-mix(in srgb, '+value.color+' '+Math.round(100*(value.opacity??1))+'%, transparent)' : 'transparent';
    if(excerpt) return <div className="tw-excerpt" style={{...style(entity),backgroundColor:fill}}>{copy}</div>;
    return <button type="button" key={key} data-sample={key} aria-pressed={!compare && id===key}
      aria-label={label(key)+' — '+copy} title={label(key)} onClick={()=>choose(key)}
      style={{...style(entity),backgroundColor:fill}}>{copy}</button>
  };
  const paper=custom?.page?.pageBackground;
  return <section className="tw-pages" data-block-backgrounds aria-label="Приклади оформлення">
    <div className="tw-bar"><strong>Перегляд сторінки</strong>
      {hasChanges && <button type="button" aria-pressed={compare} onClick={()=>setCompare(!compare)}>{compare?'Показати зміни':'Порівняти з шаблоном'}</button>}
    </div>
    <p>Виберіть сторінку, торкніться тексту в пунктирній рамці й змініть його фон. Рамки вибору та приклади до книги не потраплять.</p>
    <div className="tw-tabs">{pages.map((p,i)=><button key={p.title} type="button" aria-pressed={i===page} onClick={()=>choose(p.ids[0])}>{p.title}</button>)}</div>
    <div className="tw-grid">
      <div className="tw-desk">
        <article className="tw-sheet" data-kind={page} style={{fontFamily:page>1?'Arial, sans-serif':card.preview.accent==='sans'?'Arial, sans-serif':card.preview.accent==='mono'?'monospace':'Georgia, serif',backgroundColor:paper?.kind==='color'?paper.color:'#fff',color:custom?.page?.textColor||'#202d35'}}>
          <div className="tw-running"><span>{['Стежка на Боржаву','Стежка на Боржаву','Room Studio','FL  •  01.02'][page]}</span><span>{pages[page].number}</span></div>
          <h4 style={{textAlign:page<2?card.preview.align:'left',...style('heading-1')}}>{['Розділ 3. Перевал','Лист від батька','Як побудувати план кімнати','Монтажна пластина¹'][page]}</h4>
          {page===0 && <>{block('Epigraph')}{block('LocationTime')}<p style={style('body')}>Туман розступився, і за поворотом Олена побачила збляклу стрілку. Згадалися слова батька.</p>{block('Quote')}{block('InnerThought')}</>}
          {page===1 && <><p style={style('body')}>Між сторінками записника лежав конверт. Олена розгорнула складений удвоє аркуш.</p>{block('Letter')}<p>У кишені завібрував телефон.</p>{block('ChatMessage')}{block('Lore')}</>}
          {page===2 && <><p><b>1.</b> Позначте чотири кути кімнати по черзі.<br/><b>2.</b> Натисніть на першу точку, щоб замкнути контур.</p>{block('KeyIdea')}{block('Evidence')}{block('SystemMessage')}{block('CaseStudy')}</>}
          {page===3 && <><Plate/>{block('Caption')}<div className="tw-stamp">FL 01.02　 /　 Сталь　 /　 Вид спереду</div>{block('Footnote')}</>}
        </article>
      </div>
      <div className="tw-tools">
        {compare && <p role="status">Показано початкові фони шаблону. Ваші зміни збережено. <button type="button" onClick={()=>setCompare(false)}>До змін</button></p>}
        <label>Налаштувати блок
          <select aria-label="Тип блоку" value={id} onChange={e=>choose(e.target.value as Id)}>
            {pages.map(p=><optgroup key={p.title} label={p.title}>{p.ids.map(k=><option key={k} value={k}>{label(k)}{backgrounds[k]?' •':''}</option>)}</optgroup>)}
          </select>
        </label>
        <p>{examples[id][2]}</p>
        <div className="tw-near" style={{color:custom?.page?.textColor||'#202d35',backgroundColor:paper?.kind==='color'?paper.color:'#fff'}}>{block(id,true)}</div>
        {!compare && controls(id,label(id))}
        <p>«За шаблоном» повертає початковий фон. «Без фону» прибирає заливку. Відсоток визначає насиченість вибраного кольору.</p>
        {hasChanges && <button type="button" data-block-bg-reset onClick={()=>{reset();setCompare(false)}}>Скинути всі фони ({Object.keys(backgrounds).length})</button>}
      </div>
    </div>
    <p>Шаблон «{custom?.name||card.label}». Зміни поширюються на всі блоки цього типу в книзі. Це орієнтовний вигляд. Точну верстку з фонами перевіряйте в DesignCraft. Браузерний експорт їх не відтворює.</p>
  </section>;
}
