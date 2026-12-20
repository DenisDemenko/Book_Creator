import { aiOriginOpen, parseAiOriginOpen, AI_ORIGIN_CLOSE } from '../../shared/aiTextOrigin';
/**
 * Двосторонній перетворювач між текстом розділу книги (простий рядок з
 * bracket-маркерами: `**жирний**`, `*курсив*`, `[FONT="Назва"]…[/FONT]`,
 * `> цитата`, `[IMG: id "підпис" wrap=режим]`) і документом TipTap.
 *
 * Причина існування: `section.content`/`contentEn` лишаються звичайним
 * рядком (те саме, що вже читають переклад, AI-грамотність, лічильник слів
 * і HTML/PDF-експорт у utils/helpers.ts) — редактор лише малює цей рядок
 * "наживо" через TipTap, а перед збереженням завжди серіалізує назад у
 * той самий формат.
 */
import type { Node as PMNode } from '@tiptap/pm/model';
import { parseTableMarkerBlock, tableMarkerString, type TableMarkerBlock, type TableCellAlign } from './tableMarkers';

export interface JSONContent {
  type: string;
  attrs?: Record<string, any>;
  content?: JSONContent[];
  marks?: { type: string; attrs?: Record<string, any> }[];
  text?: string;
}

type ActiveMarks = {
  bold: boolean;
  italic: boolean;
  fontStack: string[];
  sizeStack: string[];
  colorStack: string[];
  hlStack: string[];
  linkStack: string[];
};

const INLINE_TOKEN =
  /(\*\*|\*|\[FONT="[^"]*"\]|\[\/FONT\]|\[SIZE=[\d.]+\]|\[\/SIZE\]|\[COLOR="[^"]*"\]|\[\/COLOR\]|\[HL="[^"]*"\]|\[\/HL\]|\[LINK="[^"]*"\]|\[\/LINK\]|\n)/;

/** Розбирає рядок одного абзацу на інлайн-вузли TipTap (текст + жирність/курсив/шрифт/переніс рядка). */
function parseInline(text: string): JSONContent[] {
  const tokens = text.split(INLINE_TOKEN);
  const nodes: JSONContent[] = [];
  const state: ActiveMarks = { bold: false, italic: false, fontStack: [], sizeStack: [], colorStack: [], hlStack: [], linkStack: [] };
  let buffer = '';

  const flush = () => {
    if (!buffer) return;
    const marks: { type: string; attrs?: Record<string, any> }[] = [];
    if (state.bold) marks.push({ type: 'bold' });
    if (state.italic) marks.push({ type: 'italic' });
    if (state.fontStack.length) {
      marks.push({ type: 'fontSpan', attrs: { family: state.fontStack[state.fontStack.length - 1] } });
    }
    if (state.sizeStack.length) {
      marks.push({ type: 'fontSize', attrs: { size: Number(state.sizeStack[state.sizeStack.length - 1]) } });
    }
    if (state.colorStack.length) {
      marks.push({ type: 'textColor', attrs: { color: state.colorStack[state.colorStack.length - 1] } });
    }
    if (state.hlStack.length) {
      marks.push({ type: 'highlight', attrs: { color: state.hlStack[state.hlStack.length - 1] } });
    }
    if (state.linkStack.length) {
      marks.push({ type: 'nlink', attrs: { href: state.linkStack[state.linkStack.length - 1] } });
    }
    nodes.push(marks.length ? { type: 'text', text: buffer, marks } : { type: 'text', text: buffer });
    buffer = '';
  };

  for (const token of tokens) {
    if (token === '') continue;
    if (token === '**') {
      flush();
      state.bold = !state.bold;
    } else if (token === '*') {
      flush();
      state.italic = !state.italic;
    } else if (token === '\n') {
      flush();
      nodes.push({ type: 'hardBreak' });
    } else {
      const openFont = token.match(/^\[FONT="([^"]*)"\]$/);
      const openSize = token.match(/^\[SIZE=([\d.]+)\]$/);
      const openColor = token.match(/^\[COLOR="([^"]*)"\]$/);
      const openHl = token.match(/^\[HL="([^"]*)"\]$/);
      const openLink = token.match(/^\[LINK="([^"]*)"\]$/);
      if (openFont) {
        flush();
        state.fontStack.push(openFont[1]);
      } else if (token === '[/FONT]') {
        flush();
        state.fontStack.pop();
      } else if (openSize) {
        flush();
        state.sizeStack.push(openSize[1]);
      } else if (token === '[/SIZE]') {
        flush();
        state.sizeStack.pop();
      } else if (openColor) {
        flush();
        state.colorStack.push(openColor[1]);
      } else if (token === '[/COLOR]') {
        flush();
        state.colorStack.pop();
      } else if (openHl) {
        flush();
        state.hlStack.push(openHl[1]);
      } else if (token === '[/HL]') {
        flush();
        state.hlStack.pop();
      } else if (openLink) {
        flush();
        state.linkStack.push(openLink[1]);
      } else if (token === '[/LINK]') {
        flush();
        state.linkStack.pop();
      } else {
        buffer += token;
      }
    }
  }
  flush();
  return nodes.length ? nodes : [];
}

/** Маркер зображення `[IMG: id "підпис" wrap=режим width=Nmm height=Nmm shape="…"]`, якщо абзац складається лише з нього. */
const IMG_MARKER_RE =
  /^\[IMG:\s*([^\s\]"]+)\s*(?:"([^"]*)")?(?:\s+wrap=(\w+))?(?:\s+width=([\d.]+)mm)?(?:\s+height=([\d.]+)mm)?(?:\s+shape="([^"]*)")?(?:\s+gap=(\d+(?:\.\d+)?)mm)?\]$/;

const VALID_WRAP = new Set(['left', 'right', 'none', 'contour']);

/**
 * Контейнер «AI-чернетка» — абзаци, згенеровані AI за фото (правий клік на
 * зображенні в редакторі), візуально позначені до того, як письменник явно
 * позначить їх переглянутими (AiDraftBlockNode.tsx). Маркери-обгортки самі
 * по собі завжди стоять окремим "абзацом" (після split на /\n{2,}/), тож
 * парсяться так само, як [IMG]/цитата — не потребують окремого regex.
 */
const AI_DRAFT_OPEN = '[AI-DRAFT]';
const AI_DRAFT_CLOSE = '[/AI-DRAFT]';

/** Маркер розділювача сцени — окремий абзац, що складається лише з цього літерала (аналог [IMG:…]). */
const DIVIDER_MARKER = '[DIVIDER]';

/**
 * Заголовок `# Текст` / `## Текст` / `### Текст` — markdown-стиль, лише
 * рівні 1-3 (H4+ не потрібні для книги). Як і [IMG:…]/[DIVIDER], абзац
 * складається з цього маркера цілком — але, на відміну від них, зберігає
 * інлайн-вміст (можна виділити жирним/курсивом/кольором текст заголовка).
 */
const HEADING_RE = /^(#{1,3})\s+([\s\S]*)$/;

/** Будує канонічний рядок-маркер `[IMG: id "підпис" wrap=режим width=Nmm height=Nmm shape="…"]` з атрибутів вузла wrappedImage. */
function imgMarkerString(attrs: Record<string, any>): string {
  const { imageId, caption, wrap, widthMm, heightMm, shape } = attrs;
  // `wrap=` пишемо ЗАВЖДИ, зокрема й для 'none'. Раніше 'none' був
  // дефолтом і його можна було не писати; тепер дефолт — 'left', тож
  // пропущений `wrap=none` перечитався б як «обтікання зліва» і мовчки
  // переверстав би картинки, які автор свідомо поставив по центру.
  const wrapPart = wrap ? ` wrap=${wrap}` : '';
  const widthPart = widthMm != null ? ` width=${widthMm}mm` : '';
  const heightPart = heightMm != null ? ` height=${heightMm}mm` : '';
  const shapePart = shape ? ` shape="${shape}"` : '';
  return `[IMG: ${imageId} "${caption || ''}"${wrapPart}${widthPart}${heightPart}${shapePart}${attrs.gapMm ? ` gap=${attrs.gapMm}mm` : ''}]`;
}

/**
 * `[TABLE]…[/TABLE]` (tableMarkers.ts) → вузол TipTap `table`. Кожна
 * клітинка — рівно один абзац (наша схема: insertTable без заголовка,
 * UI не дає розбити клітинку на кілька абзаців), тож досить
 * parseInline на її тексті.
 */
function tableMarkerBlockToNode(table: TableMarkerBlock): JSONContent {
  return {
    type: 'table',
    content: table.rows.map((row) => ({
      type: 'tableRow',
      content: row.cells.map((cell) => ({
        type: 'tableCell',
        attrs: { align: cell.align },
        content: [{ type: 'paragraph', content: parseInline(cell.text) }],
      })),
    })),
  };
}

/** Зворотний бік tableMarkerBlockToNode — вузол `table` → структура для tableMarkerString. tableHeader (якщо колись зʼявиться в документі) трактується так само, як tableCell. */
function tableNodeToMarkerBlock(node: JSONContent): TableMarkerBlock {
  return {
    rows: (node.content || []).map((row) => ({
      cells: (row.content || []).map((cell) => ({
        align: (cell.attrs?.align as TableCellAlign) || null,
        text: serializeInline((cell.content && cell.content[0]?.content) || []),
      })),
    })),
  };
}

/** Перетворює текст розділу (рядок з маркерами) у документ TipTap (JSON). */
export function markerStringToTiptapDoc(text: string): JSONContent {
  const paragraphs = (text || '').replace(/\r\n/g, '\n').replace(/\[(?:\/?AI-DRAFT|AI-GENERATED:[^\]\r\n]*|\/AI-GENERATED)\]/g, '\n\n$&\n\n').split(/\n{2,}/);
  const content: JSONContent[] = [];
  // Не null, поки читання перебуває всередині [AI-DRAFT]…[/AI-DRAFT] —
  // тоді наступні абзаци збираються сюди замість content напряму.
  const frames: Array<{content:JSONContent[];origin:ReturnType<typeof parseAiOriginOpen>}> = [];
  const pushBlock = (node:JSONContent) => {
    const parent=frames.at(-1); (parent?parent.content:content).push(node);
  };

  paragraphs.forEach((raw) => {
    const para = raw; // не тримаємо .trim() тут — trim ламав би навмисні відступи всередині абзацу
    if (!para) return;
    const trimmed = para.trim();

    if (trimmed === AI_DRAFT_OPEN || parseAiOriginOpen(trimmed)) {
      frames.push({content:[],origin:parseAiOriginOpen(trimmed)});return;
    }
    if (trimmed === AI_DRAFT_CLOSE || trimmed === AI_ORIGIN_CLOSE) {
      const frame=frames.pop();
      if(frame?.content.length)pushBlock({type:'aiDraft',attrs:{provenance:frame.origin},content:frame.content});
      return;
    }

    if (trimmed === DIVIDER_MARKER) {
      pushBlock({ type: 'sceneDivider' });
      return;
    }

    const headingMatch = trimmed.match(HEADING_RE);
    if (headingMatch) {
      const level = headingMatch[1].length;
      pushBlock({ type: 'heading', attrs: { level }, content: parseInline(headingMatch[2]) });
      return;
    }

    const imgMatch = trimmed.match(IMG_MARKER_RE);
    if (imgMatch) {
      // Маркер без `wrap=` — це книга, написана до появи режимів обтікання.
      // Такі фото відкриваються обтічними ЗЛІВА (узгоджено з автором), той
      // самий дефолт, що й у WrappedImageNode.addAttributes.
      const wrap = VALID_WRAP.has(imgMatch[3] || '') ? imgMatch[3] : 'left';
      pushBlock({
        type: 'wrappedImage',
        attrs: {
          imageId: imgMatch[1],
          caption: imgMatch[2] || '',
          wrap,
          widthMm: imgMatch[4] ? Number(imgMatch[4]) : null,
          heightMm: imgMatch[5] ? Number(imgMatch[5]) : null,
          shape: imgMatch[6] || null,
          ...(imgMatch[7] ? { gapMm: Number(imgMatch[7]) } : {}),
        },
      });
      return;
    }

    if (trimmed.startsWith('[TABLE]')) {
      const table = parseTableMarkerBlock(trimmed);
      if (table) {
        pushBlock(tableMarkerBlockToNode(table));
        return;
      }
    }

    const isCallout = /^>\s?/.test(para);
    if (isCallout) {
      const stripped = para.replace(/^>\s?/gm, '');
      pushBlock({ type: 'blockquote', content: [{ type: 'paragraph', content: parseInline(stripped) }] });
      return;
    }

    pushBlock({ type: 'paragraph', content: parseInline(para) });
  });

  // Незакритий [AI-DRAFT] (пошкоджені/обрізані дані) — не губимо текст,
  // просто не групуємо його в контейнер.
  while (frames.length) { const frame=frames.pop()!; for(const child of frame.content)pushBlock(child); }

  if (content.length === 0) content.push({ type: 'paragraph', content: [] });
  return { type: 'doc', content };
}

/** Серіалізує масив інлайн-вузлів (текст+marks/hardBreak) назад у рядок з маркерами. */
function serializeInline(nodes: JSONContent[]): string {
  let out = '';
  let prev: ActiveMarks = { bold: false, italic: false, fontStack: [], sizeStack: [], colorStack: [], hlStack: [], linkStack: [] };

  const familyOf = (n: JSONContent) => n.marks?.find((m) => m.type === 'fontSpan')?.attrs?.family as string | undefined;
  const sizeOf = (n: JSONContent) => n.marks?.find((m) => m.type === 'fontSize')?.attrs?.size as number | undefined;
  const colorOf = (n: JSONContent) => n.marks?.find((m) => m.type === 'textColor')?.attrs?.color as string | undefined;
  const hlOf = (n: JSONContent) => n.marks?.find((m) => m.type === 'highlight')?.attrs?.color as string | undefined;
  const linkOf = (n: JSONContent) => n.marks?.find((m) => m.type === 'nlink')?.attrs?.href as string | undefined;

  nodes.forEach((n) => {
    if (n.type === 'hardBreak') {
      out += '\n';
      return;
    }
    if (n.type !== 'text') return;

    const bold = !!n.marks?.some((m) => m.type === 'bold');
    const italic = !!n.marks?.some((m) => m.type === 'italic');
    const family = familyOf(n);
    const size = sizeOf(n);
    const sizeStr = size != null ? String(size) : undefined;
    const color = colorOf(n);
    const hl = hlOf(n);
    const link = linkOf(n);

    // Закриваємо маркери, яких більше немає (у зворотному до відкриття порядку).
    if (prev.linkStack.length && prev.linkStack[prev.linkStack.length - 1] !== link) {
      out += '[/LINK]';
      prev.linkStack = [];
    }
    if (prev.hlStack.length && prev.hlStack[prev.hlStack.length - 1] !== hl) {
      out += '[/HL]';
      prev.hlStack = [];
    }
    if (prev.colorStack.length && prev.colorStack[prev.colorStack.length - 1] !== color) {
      out += '[/COLOR]';
      prev.colorStack = [];
    }
    if (prev.sizeStack.length && prev.sizeStack[prev.sizeStack.length - 1] !== sizeStr) {
      out += '[/SIZE]';
      prev.sizeStack = [];
    }
    if (prev.fontStack.length && prev.fontStack[prev.fontStack.length - 1] !== family) {
      out += '[/FONT]';
      prev.fontStack = [];
    }
    if (prev.italic && !italic) out += '*';
    if (prev.bold && !bold) out += '**';

    // Відкриваємо нові.
    if (bold && !prev.bold) out += '**';
    if (italic && !prev.italic) out += '*';
    if (family && prev.fontStack[prev.fontStack.length - 1] !== family) out += `[FONT="${family}"]`;
    if (sizeStr && prev.sizeStack[prev.sizeStack.length - 1] !== sizeStr) out += `[SIZE=${sizeStr}]`;
    if (color && prev.colorStack[prev.colorStack.length - 1] !== color) out += `[COLOR="${color}"]`;
    if (hl && prev.hlStack[prev.hlStack.length - 1] !== hl) out += `[HL="${hl}"]`;
    if (link && prev.linkStack[prev.linkStack.length - 1] !== link) out += `[LINK="${link}"]`;

    out += n.text || '';
    prev = {
      bold,
      italic,
      fontStack: family ? [family] : [],
      sizeStack: sizeStr ? [sizeStr] : [],
      colorStack: color ? [color] : [],
      hlStack: hl ? [hl] : [],
      linkStack: link ? [link] : [],
    };
  });

  // Закриваємо все, що лишилось відкритим у кінці абзацу.
  if (prev.linkStack.length) out += '[/LINK]';
  if (prev.hlStack.length) out += '[/HL]';
  if (prev.colorStack.length) out += '[/COLOR]';
  if (prev.sizeStack.length) out += '[/SIZE]';
  if (prev.fontStack.length) out += '[/FONT]';
  if (prev.italic) out += '*';
  if (prev.bold) out += '**';

  return out;
}

/**
 * Текст кожного блока верхнього рівня окремо — у тому самому вигляді, що й у
 * рядку розділу (`tiptapDocToMarkerString` — це ці блоки через порожній рядок).
 * Потрібно для постійних номерів абзаців (`utils/paragraphIds.ts`, Т0.5).
 */
export function tiptapDocToMarkerBlocks(doc: JSONContent): string[] {
  return (doc.content || []).map((node) => {
    if (node.type === 'wrappedImage') {
      return imgMarkerString(node.attrs || {});
    }
    if (node.type === 'sceneDivider') {
      return DIVIDER_MARKER;
    }
    if (node.type === 'table') {
      return tableMarkerString(tableNodeToMarkerBlock(node));
    }
    if (node.type === 'heading') {
      const level = Math.min(3, Math.max(1, Number(node.attrs?.level) || 1));
      return '#'.repeat(level) + ' ' + serializeInline(node.content || []);
    }
    if (node.type === 'blockquote') {
      const inner = (node.content || [])
        .map((p) => serializeInline(p.content || []))
        .join('\n');
      return inner
        .split('\n')
        .map((line) => (line ? `> ${line}` : '>'))
        .join('\n');
    }
    if (node.type === 'aiDraft') {
      const inner = tiptapDocToMarkerBlocks({ type: 'doc', content: node.content || [] }).join('\n\n');
      if (!inner.trim()) return '';
      const origin = node.attrs?.provenance;
      return [origin ? aiOriginOpen(origin) : AI_DRAFT_OPEN, inner, origin ? AI_ORIGIN_CLOSE : AI_DRAFT_CLOSE].join('\n\n');
    }
    if (node.type === 'paragraph') {
      return serializeInline(node.content || []);
    }
    return '';
  });
}

/** Серіалізує документ TipTap (JSON) назад у текст розділу з маркерами. */
export function tiptapDocToMarkerString(doc: JSONContent): string {
  return tiptapDocToMarkerBlocks(doc).join('\n\n');
}

/**
 * Маленький фрагмент-маркер (напр. `[^5]`, `\n\n[QR: ... "..."]\n\n`,
 * `\n— текст, — Ім'я.\n`) → вузли TipTap для вставки в позицію курсора.
 * Ділиться тим самим інлайн-парсером, що й повний документ, тож будь-який
 * маркер, вставлений через toolbar, читається так само, як і при
 * завантаженні збереженого розділу.
 */
export function markerSnippetToNodes(snippet: string): JSONContent[] {
  const doc = markerStringToTiptapDoc(snippet);
  return doc.content || [];
}

/**
 * Знаходить у готовому документі ВЕРХНЬОБЛОКОВИЙ діапазон, у якому є `needle`.
 *
 * Навіщо це, якщо є `markerOffsetToDocPos` вище. Той рахує довжини маркерів і
 * зіставляє їх зі зміщенням у СИРОМУ рядку книги; якщо збережений текст
 * відрізняється від того, у що його перетворює редактор (нормалізація
 * маркерів, абзаци, що злились), арифметика розходиться — і підсвічування
 * МОВЧКИ не зʼявляється. Саме це знайшов живий прогін #224: у реальному
 * розділі книги відображення зміщення повертало null, автор бачив текст без
 * жодного виділення й без прокрутки.
 *
 * Тут навпаки: питаємо САМ документ, у якому блоці лежить щойно вставлений
 * текст. Для наших потреб цього досить: і передача з медіатеки, і міст
 * «чат → книга» дописують текст у КІНЕЦЬ секції окремими абзацами, тож
 * потрібний блок — перший, у якому є пошуковий рядок.
 *
 * `null` — не знайдено (напр. редактор ще не завантажив контент): виклик сам
 * вирішує, чи пробувати ще раз, чи відкотитись на відображення зміщень.
 */
export function findBlockRangeWithText(doc: PMNode, needle: string): { from: number; to: number } | null {
  const trimmed = (needle || '').trim();
  if (!trimmed) return null;
  let found: { from: number; to: number } | null = null;
  doc.forEach((node, offset) => {
    if (found) return;
    const text = node.textContent;
    if (!text || !text.includes(trimmed)) return;
    // +1 / −1 — всередину блоку (позиції ProseMirror на один крок ширші за
    // текст: відкриття й закриття вузла), тобто виділяємо сам вміст блоку.
    found = { from: offset + 1, to: offset + node.nodeSize - 1 };
  });
  return found;
}

/**
 * Мапить зміщення символу в СТАРОМУ рядку-маркерах (напр. позиція, яку
 * AI-чат передав через pendingHighlight) у позицію ProseMirror у вже
 * побудованому документі редактора. Повторює ту саму логіку переходів
 * маркерів, що й serializeInline, — паралельно рахуючи довжину рядка й
 * позицію в документі. Повертає null, якщо offset виходить за межі.
 */
export function markerOffsetToDocPos(doc: PMNode, targetOffset: number): number | null {
  let acc = 0;
  let found: number | null = null;
  let prev: ActiveMarks = { bold: false, italic: false, fontStack: [], sizeStack: [], colorStack: [], hlStack: [], linkStack: [] };

  /** Проходить інлайн-вміст одного абзаца (текст/hardBreak), рахуючи acc/found у лок-кроці з doc-позицією. */
  const walkInline = (para: PMNode, paraStart: number): boolean => {
    let stop = false;
    para.forEach((node, offsetInPara) => {
      if (stop) return;
      const pos = paraStart + offsetInPara;

      if (node.type.name === 'hardBreak') {
        acc += 1;
        return;
      }
      if (!node.isText) return;

      const text = node.text || '';
      const bold = !!node.marks.some((m) => m.type.name === 'bold');
      const italic = !!node.marks.some((m) => m.type.name === 'italic');
      const fontMark = node.marks.find((m) => m.type.name === 'fontSpan');
      const family = fontMark?.attrs?.family as string | undefined;
      const sizeMark = node.marks.find((m) => m.type.name === 'fontSize');
      const sizeStr = sizeMark?.attrs?.size != null ? String(sizeMark.attrs.size) : undefined;
      const colorMark = node.marks.find((m) => m.type.name === 'textColor');
      const color = colorMark?.attrs?.color as string | undefined;
      const hlMark = node.marks.find((m) => m.type.name === 'highlight');
      const hl = hlMark?.attrs?.color as string | undefined;
      const linkMark = node.marks.find((m) => m.type.name === 'nlink');
      const link = linkMark?.attrs?.href as string | undefined;

      let prefix = '';
      if (prev.linkStack.length && prev.linkStack[prev.linkStack.length - 1] !== link) prefix += '[/LINK]';
      if (prev.hlStack.length && prev.hlStack[prev.hlStack.length - 1] !== hl) prefix += '[/HL]';
      if (prev.colorStack.length && prev.colorStack[prev.colorStack.length - 1] !== color) prefix += '[/COLOR]';
      if (prev.sizeStack.length && prev.sizeStack[prev.sizeStack.length - 1] !== sizeStr) prefix += '[/SIZE]';
      if (prev.fontStack.length && prev.fontStack[prev.fontStack.length - 1] !== family) prefix += '[/FONT]';
      if (prev.italic && !italic) prefix += '*';
      if (prev.bold && !bold) prefix += '**';
      if (bold && !prev.bold) prefix += '**';
      if (italic && !prev.italic) prefix += '*';
      if (family && prev.fontStack[prev.fontStack.length - 1] !== family) prefix += `[FONT="${family}"]`;
      if (sizeStr && prev.sizeStack[prev.sizeStack.length - 1] !== sizeStr) prefix += `[SIZE=${sizeStr}]`;
      if (color && prev.colorStack[prev.colorStack.length - 1] !== color) prefix += `[COLOR="${color}"]`;
      if (hl && prev.hlStack[prev.hlStack.length - 1] !== hl) prefix += `[HL="${hl}"]`;
      if (link && prev.linkStack[prev.linkStack.length - 1] !== link) prefix += `[LINK="${link}"]`;
      prev = {
        bold,
        italic,
        fontStack: family ? [family] : [],
        sizeStack: sizeStr ? [sizeStr] : [],
        colorStack: color ? [color] : [],
        hlStack: hl ? [hl] : [],
        linkStack: link ? [link] : [],
      };

      acc += prefix.length;
      if (targetOffset <= acc + text.length) {
        const within = Math.max(0, targetOffset - acc);
        found = pos + within;
        stop = true;
        return;
      }
      acc += text.length;
    });
    return stop;
  };

  const walkBlock = (block:PMNode, blockOffset:number) => {
    if (found !== null) return;
    prev = { bold: false, italic: false, fontStack: [], sizeStack: [], colorStack: [], hlStack: [], linkStack: [] };

    if (block.type.name === 'wrappedImage') {
      acc += imgMarkerString(block.attrs || {}).length;
      return;
    }

    if (block.type.name === 'sceneDivider') {
      acc += DIVIDER_MARKER.length;
      return;
    }

    if (block.type.name === 'table') {
      // Атомарний блок для офсетів — так само, як wrappedImage/sceneDivider
      // вище: підсвітка вставленого ШІ-тексту НІКОЛИ не націлюється на текст
      // усередині клітинки таблиці (ШІ-чат вставляє звичайний текст, не
      // таблиці), тож заглиблюватись усередину немає потреби — важлива лише
      // довжина, яку блок додає до рядка-маркерів.
      acc += tableMarkerString(tableNodeToMarkerBlock(block.toJSON() as JSONContent)).length;
      return;
    }

    if (block.type.name === 'heading') {
      const level = Math.min(3, Math.max(1, block.attrs?.level || 1));
      acc += level + 1; // "#".repeat(level) + " "
      walkInline(block, blockOffset + 1);
      return;
    }

    if (block.type.name === 'blockquote') {
      const inner = block.child(0);
      acc += 2; // "> "
      walkInline(inner, blockOffset + 2);
      return;
    }

    if (block.type.name === 'aiDraft') {
      acc += (block.attrs.provenance ? aiOriginOpen(block.attrs.provenance) : AI_DRAFT_OPEN).length + 2; // "[AI-DRAFT]" + "\n\n"
      let isFirstInner = true;
      block.forEach((child, childOffset) => {
        if (found !== null) return;
        if (!isFirstInner) acc += 2; // "\n\n" між абзацами всередині блоку
        isFirstInner = false;
        prev = { bold: false, italic: false, fontStack: [], sizeStack: [], colorStack: [], hlStack: [], linkStack: [] };
        walkBlock(child, blockOffset + 1 + childOffset);
      });
      acc += 2 + (block.attrs.provenance ? AI_ORIGIN_CLOSE : AI_DRAFT_CLOSE).length; // "\n\n" + "[/AI-DRAFT]"
      return;
    }

    if (block.type.name === 'paragraph') {
      walkInline(block, blockOffset + 1);
    }
  };
  let isFirstBlock=true;
  doc.forEach((block,offset)=>{
    if(!isFirstBlock)acc+=2;isFirstBlock=false;walkBlock(block,offset);
  });

  return found;
}
