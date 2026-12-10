// PDF-креслення столу: специфікація із замовником, скрипт DesignCraft з аркушів, справжній запуск (якщо є бінарник).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { PDFDocument, PDFName, PDFDict, PDFString } from 'pdf-lib';
import {
  PAGE,
  brandTableDrawingsPdf,
  buildDrawingsScript,
  customerOf,
  drawingsFileName,
  loadProduction,
  renderDrawingsPdf,
  slabStudioDir,
  specLines,
  DrawingsError,
  DEFAULT_DRAWINGS_TEMPLATE,
  listDrawingsTemplates,
  resolveDrawingsTemplate,
  type DrawingsOrder,
} from '../server/tableDrawingsPdf';

const dir = slabStudioDir();
const context: Record<string, any> = vm.createContext({ TextEncoder });
context.window = context;
for (const f of ['geometry.js', 'table-legs.js', 'table-edges.js', 'table-production.js'])
  vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), context as any, { filename: f });
const TL = context.TableLegs;

// Замовлення так, як його віддає адмін-API: композиція, слеби, котирування ніжок і покупець.
const slabs = [
  { id: 'a', number: 'SL-001', species: 'Горіх', w: 160, h: 40, t: 4, points: [[0, 0.1], [0.5, 0], [1, 0.15], [1, 0.9], [0.45, 1], [0, 0.85]] },
  { id: 'b', number: 'SL-002', species: 'Дуб', w: 150, h: 36, t: 4, points: [[0, 0], [1, 0.1], [1, 1], [0, 0.9]] },
];
const plateSpec = { id: 'p', name: 'Пластина 150', widthCm: 15, depthCm: 15, holeDiameterMm: 6, holeInsetMm: 15, countersink: true };
function order(extra: Record<string, unknown> = {}): DrawingsOrder {
  const set = { columnDims: { top: 30, foot: 60 }, slats: { thick: 2, radius: 0.8 } };
  const o: any = {
    id: 'o1', number: 'T-100', shape: 'rect', l: 200, w: 100, t: 4, color: '#24474b', cornerMm: 100,
    edgeTopMm: 8, edgeBottomMm: 4, edgeTopStyle: 'round', edgeBottomStyle: 'chamfer', resinAngle: 30, resinTransparency: 50,
    pieces: [{ id: 'a', uid: '1', x: 0, y: -20, angle: 0 }, { id: 'b', uid: '2', x: 5, y: 22, angle: 4 }],
    slabs, quote: { litres: 12.5, kg: 14, resin: 0.5 },
    legSet: { scheme: 'pedestal', height: 75, thickness: 9, material: 'oak', ...set },
    buyer: { displayName: 'Іван Тест', email: 'ivan@example.com' },
    ...extra,
  };
  const input = { shape: o.shape, l: o.l, w: o.w, t: o.t, corner: o.cornerMm / 10, scheme: 'pedestal', height: 75, thickness: 9, plateT: 2, inset: 5, plateCm: 15, ...set };
  const base = TL.layout(input);
  const plates = TL.plates(base.mounts, plateSpec, 2, base.legLength, { l: o.l, w: o.w });
  o.quote.legs = {
    scheme: 'pedestal', schemeName: 'Центральна колона', height: 75, thickness: 9, inset: 5, plateThicknessCm: 2, legLength: base.legLength,
    columnDims: set.columnDims, slats: set.slats, slatCount: TL.slatCount(base), material: { name: 'Дуб' },
    plate: { ...plateSpec, holeInsetMm: plates[0].holeInsetMm },
    mounts: plates.map((p: any) => ({ x: p.x, y: p.y, w: p.w, d: p.d })),
  };
  return o;
}

// ---- замовник: з профілю, а коли є знімок customer — з нього
const o = order();
assert.deepEqual(customerOf(o), { name: 'Іван Тест', email: 'ivan@example.com', phone: '', address: '' });
const withCustomer = order({ customer: { name: 'Марія Петренко', email: 'm@example.com', shipping: { recipientName: 'Марія Петренко', phone: '+380501112233', city: 'Київ', branch: 'Відділення 5' } } });
assert.deepEqual(customerOf(withCustomer), { name: 'Марія Петренко', email: 'm@example.com', phone: '+380501112233', address: 'Київ, Відділення 5' });

// ---- специфікація містить замовника й усе, що вибрано
const text = specLines(o).join('\n');
for (const piece of [
  'Креслення столу №T-100', 'Ім’я: Іван Тест', 'Email: ivan@example.com',
  'прямокутник, 2000 × 1000 × 40 мм', 'Радіус кутів: 100 мм', 'верх — скруглення 8 мм', 'низ — фаска 45° 4 мм',
  'ЕПОКСИДНА СМОЛА', 'Колір: #24474b', 'Прозорість: 50 %', 'Поворот текстури: 30°', 'Обсяг: 12,5 л',
  'SL-001 · Горіх · 400 × 1600 × 40 мм', 'SL-002 · Дуб',
  'Схема: Центральна колона', 'Колона: верхнє коло Ø300 → нижнє Ø600 мм', 'Рейки: товщина 20 мм, скруглення 8 мм', 'Пластини: 1 ×', '4 отвори Ø6 мм',
])
  assert.ok(text.includes(piece), 'специфікація має «' + piece + '»');
assert.ok(specLines(withCustomer).join('\n').includes('Телефон: +380501112233') && specLines(withCustomer).join('\n').includes('Доставка: Київ, Відділення 5'));
const bare = order();
delete (bare.quote as any).legs;
assert.ok(!specLines(bare).join('\n').includes('НІЖКИ'), 'без ніжок немає й розділу');

// ---- скрипт: сторінка на аркуш + специфікація, SVG вміщується, масштаб написаний
const { steps, pages, scales } = buildDrawingsScript(o);
const production = loadProduction();
const sheets = production.sheets(o);
assert.equal(pages, sheets.length + 1);
assert.equal(steps[0].command, 'file.new');
assert.equal(steps[0].params.pages, pages);
assert.equal(steps[steps.length - 1].command, 'file.exportPdf');
const pastes = steps.filter((s) => s.command === 'edit.pasteSvg');
assert.equal(pastes.length, sheets.length + 1, 'аркуші й зразок кольору');
const areaW = PAGE.w - 2 * PAGE.margin, areaH = PAGE.h - 2 * PAGE.margin - PAGE.footer;
sheets.forEach((s, i) => {
  const svg = String(pastes[i + 1].params.svg);
  const m = /width="([0-9.]+)mm" height="([0-9.]+)mm" viewBox="0 0 ([0-9.]+) ([0-9.]+)"/.exec(svg)!;
  assert.ok(m, s.id);
  const wPt = (Number(m[1]) * 72) / 25.4, hPt = (Number(m[2]) * 72) / 25.4;
  assert.ok(wPt <= areaW + 1e-6 && hPt <= areaH + 1e-6, `${s.id}: вміщується на A4 (${wPt.toFixed(0)}×${hPt.toFixed(0)} пт)`);
  assert.ok(Math.abs(Number(m[3]) * scales[i] - s.w) < 0.01 && Math.abs(Number(m[1]) * scales[i] - s.w) < 0.01, `${s.id}: аркуш зменшений рівно в ${scales[i]} разів`);
  assert.equal(pastes[i + 1].params.spread, i + 1);
});
assert.ok(scales.every((n) => n >= 1), 'масштаб не більший за 1:1');
const footers = steps.filter((s) => s.command === 'frame.create' && String(s.params.text).startsWith('Fusion Lab'));
assert.equal(footers.length, pages, 'підпис на кожній сторінці');
assert.ok(footers.every((f) => String(f.params.text).includes('замовник: Іван Тест') && String(f.params.text).includes('№T-100')), 'підпис із замовником');
assert.ok(String(footers[2].params.text).includes(`масштаб 1:${scales[1]}`) && String(footers[2].params.text).includes(`лист 3 з ${pages}`));
// скрипт серіалізується в один рядок на команду
for (const s of steps) assert.ok(!JSON.stringify(s.params).includes('\n'));
// лінія на папері не тонша за 0,2 мм: у зменшеному аркуші ширини підвищено
const reduced = production.svg(sheets[0], o, { scale: 0.1 });
assert.ok(!/stroke-width="0\.[01]/.test(reduced) && /stroke-width="0\.2"/.test(reduced), 'тонкі лінії підвищено до 0,2 мм на папері');
assert.ok(!reduced.includes('transform="scale('), 'аркуш намальовано малим, а не розтягнуто');
assert.ok(/масштаб 1:10/.test(reduced));
assert.ok(production.svg(sheets[0], o).includes('масштаб 1:1.'));
assert.equal(drawingsFileName(o), 'stil-T-100-kreslennya.pdf');

// A saved quote is authoritative: the drawing must retain both plate clearances,
// rather than reverting to the old single inset or a subsequently edited draft.
function axisOrder(insetLength?: number, insetWidth?: number, inset = 5): DrawingsOrder {
  const saved = order({ cornerMm: 0 }) as any;
  saved.legSet = { scheme: 'straight', height: 75, thickness: 6, material: 'oak', inset: 30 };
  saved.quote.legs = {
    ...saved.quote.legs, scheme: 'straight', schemeName: 'Прямі квадратні',
    thickness: 6, inset, insetLength, insetWidth, columnDims: null, slats: null,
  };
  const x = 100 - (insetLength ?? inset) - 7.5, y = 50 - (insetWidth ?? inset) - 7.5;
  saved.quote.legs.mounts = [[-x, -y], [x, -y], [x, y], [-x, y]].map(([x, y]) => ({ x, y, w: 15, d: 15 }));
  return JSON.parse(JSON.stringify(saved));
}
const centers = (saved: DrawingsOrder) => JSON.parse(JSON.stringify(context.TableProduction.legsOf(saved).plates.map((p: any) => [p.x, p.y])));
const axes = axisOrder(6, 2);
assert.deepEqual(centers(axes), [[-86.5, -40.5], [86.5, -40.5], [86.5, 40.5], [-86.5, 40.5]], '2000×1000 mm top, 150 mm plates, 60/20 mm edge clearances');
assert.deepEqual(centers(axisOrder(12, 2)), [[-80.5, -40.5], [80.5, -40.5], [80.5, 40.5], [-80.5, 40.5]], 'length clearance changes only X');
assert.deepEqual(centers(axisOrder(6, 10)), [[-86.5, -32.5], [86.5, -32.5], [86.5, 32.5], [-86.5, 32.5]], 'width clearance changes only Y');
assert.deepEqual(centers(axisOrder(undefined, undefined, 7)), [[-85.5, -35.5], [85.5, -35.5], [85.5, 35.5], [-85.5, 35.5]], 'legacy saved orders keep their single inset');
assert.deepEqual(centers(axisOrder(0, undefined, 7)), [[-92.5, -35.5], [92.5, -35.5], [92.5, 35.5], [-92.5, 35.5]], 'zero is a real clearance; the missing axis falls back to the saved inset');
const axisSpec = specLines(axes).join('\n');
assert(axisSpec.includes('Відступ від краю стільниці: вздовж 60 мм, впоперек 20 мм'));
assert(specLines(axisOrder(0, undefined, 7)).join('\n').includes('вздовж 0 мм, впоперек 70 мм'));
assert(specLines(axisOrder(undefined, undefined, 7)).includes('Відступ від краю стільниці: 70 мм'));
const axisScript = buildDrawingsScript(axes);
assert(axisScript.steps.some(s => s.command === 'frame.create' && String(s.params.text).includes('вздовж 60 мм, впоперек 20 мм')), 'the PDF specification receives both saved axes');
const plan = production.sheets(axes).find(s => s.id === '03-legs-plan')!;
assert(plan, 'mounting plan is present');
assert.notEqual(production.svg(plan, axes), production.svg(production.sheets(axisOrder(12, 2)).find(s => s.id === plan.id)!, axisOrder(12, 2)), 'the actual PDF mounting sheet moves with the length clearance');
assert.notEqual(production.svg(plan, axes), production.svg(production.sheets(axisOrder(6, 10)).find(s => s.id === plan.id)!, axisOrder(6, 10)), 'the actual PDF mounting sheet moves with the width clearance');
for (const scheme of TL.SCHEMES) {
  const saved = axisOrder(6, 2) as any;
  saved.legSet.scheme = saved.quote.legs.scheme = scheme.id;
  const before = context.TableProduction.legsOf(saved);
  saved.quote.legs.insetLength = 12;
  saved.quote.legs.insetWidth = 10;
  const after = context.TableProduction.legsOf(saved);
  assert.equal(before.base.legLength, after.base.legLength, scheme.id + ': clearances do not change the table height');
  if (scheme.id === 'pedestal') assert.deepEqual(JSON.stringify(before.plates), JSON.stringify(after.plates), 'the central column stays centered');
  else assert.notEqual(JSON.stringify(before.plates), JSON.stringify(after.plates), scheme.id + ': the saved axis clearances reach the production geometry');
}
console.log('✓ saved table quotes: independent axes, zero and legacy fallback, all ten leg schemes, PDF specification and mounting sheets');

// ---- шаблони дизайну: ті самі теми, що й у книг Студії
const templates = listDrawingsTemplates();
assert.deepEqual(templates.map(t => t.id).sort(), [
  'academic-research', 'business-premium', 'children', 'classic', 'dark-fantasy',
  'dstu-technical', 'eu-technical', 'experimental-art', 'fantasy', 'graphic-story',
  'modern-fiction', 'noir-detective', 'non-fiction', 'poetry-literary', 'romance',
  'sci-fi', 'skyfy', 'studio-classic', 'studio-editorial', 'thriller',
].sort(), 'каталог креслень зберігає всі ідентифікатори тем книг, включно з ДСТУ та ЄС');
assert.equal(resolveDrawingsTemplate('skyfy'), 'skyfy', 'каталог зберігає тему для креслень');
assert.ok(templates.every((t) => t.id && t.label && t.description), 'кожен шаблон має назву й опис');
assert.equal(templates.filter((t) => t.default).length, 1);
assert.equal(templates.find((t) => t.default)!.id, DEFAULT_DRAWINGS_TEMPLATE);
assert.equal(resolveDrawingsTemplate('sci-fi'), 'sci-fi');
assert.equal(resolveDrawingsTemplate('nonsense'), DEFAULT_DRAWINGS_TEMPLATE, 'невідомий шаблон — типовий, а не помилка');
assert.equal(resolveDrawingsTemplate(undefined), DEFAULT_DRAWINGS_TEMPLATE);
assert.equal(resolveDrawingsTemplate(['sci-fi']), DEFAULT_DRAWINGS_TEMPLATE, 'масив із запиту не пропускається');
const styled = (template?: string) => buildDrawingsScript(o, undefined, { template });
for (const id of ['academic-research', 'modern-fiction', 'sci-fi', 'children', 'dstu-technical', 'eu-technical']) {
  const { steps: ss, template } = styled(id);
  assert.equal(template, id);
  const created = ss.filter((x) => x.command === 'style.paragraph.create');
  assert.deepEqual(created.map((x) => x.params.name).slice(0, 3), ['Body', 'Heading 1', 'Heading 2'], id + ': стилі абзаців теми');
  // шрифти беруться з теми, тож різні теми дають різні стилі
  assert.ok(created.every((x) => (x.params.chars as any).fontFamily), id + ': у стилях є шрифт');
}
const a1 = JSON.stringify(styled('academic-research').steps.filter((x) => x.command === 'style.paragraph.create'));
const a2 = JSON.stringify(styled('modern-fiction').steps.filter((x) => x.command === 'style.paragraph.create'));
assert.notEqual(a1, a2, 'різні теми — різний вигляд');
{
  const { steps: ss } = styled('sci-fi');
  const at = ss.findIndex((x) => x.command === 'frame.create' && String(x.params.text).startsWith('Креслення столу'));
  assert.ok(at > 0);
  const after = ss.slice(at + 1, at + 40);
  const selects = after.filter((x) => x.command === 'text.select');
  assert.ok(selects.every((x) => x.params.story === '$' + at + '.story'), 'абзаци адресуються до рамки специфікації');
  const applies = after.filter((x) => x.command === 'style.paragraph.apply').map((x) => x.params.name);
  assert.equal(applies[0], 'Body');
  assert.equal(applies[1], 'Heading 1', 'перший рядок — заголовок');
  assert.equal(applies.filter((n) => n === 'Heading 2').length, 5, 'п’ять розділів: замовник, стільниця, смола, слеби, ніжки');
  // межі абзаців у байтах UTF-8: рядок «Креслення столу №T-100» — перший
  const first = specLines(o)[0];
  assert.deepEqual([selects[1].params.anchor, selects[1].params.focus], [0, Buffer.byteLength(first, 'utf8')]);
}

// ---- без бінарника — зрозуміла помилка, а не падіння
const keep = process.env.DESIGNCRAFT_DRAWINGS_PATH;
delete process.env.DESIGNCRAFT_DRAWINGS_PATH;
await assert.rejects(renderDrawingsPdf(o), (e: unknown) => e instanceof DrawingsError && (e as DrawingsError).status === 503);
if (keep) process.env.DESIGNCRAFT_DRAWINGS_PATH = keep;

// ---- справжній DesignCraft (локально: DESIGNCRAFT_DRAWINGS_PATH=…/designcraft-cli), у CI пропускається
const cli = keep;
if (cli) {
  const pdf = await renderDrawingsPdf(o, { cli });
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  const doc = await PDFDocument.load(pdf);
  assert.equal(doc.getPageCount(), pages, 'у PDF стільки сторінок, скільки аркушів + специфікація');
  const { width, height } = doc.getPage(0).getSize();
  assert.ok(Math.abs(width - 595.28) < 1 && Math.abs(height - 841.89) < 1 && width < height, 'A4 книжна: вужча, ніж висока');
  if (process.env.KEEP_DRAWINGS_PDF) fs.writeFileSync(process.env.KEEP_DRAWINGS_PDF, pdf);
  const axesPdf = await renderDrawingsPdf(axes, { cli });
  assert.equal((await PDFDocument.load(axesPdf)).getPageCount(), axisScript.pages, 'the real engine renders all saved two-axis mounting sheets');
  if (process.env.KEEP_AXIS_DRAWINGS_PDF) fs.writeFileSync(process.env.KEEP_AXIS_DRAWINGS_PDF, axesPdf);
  for (const id of ['sci-fi', 'children']) {
    const other = await renderDrawingsPdf(o, { cli, template: id });
    assert.equal((await PDFDocument.load(other)).getPageCount(), pages, id + ': шаблон не змінює кількість сторінок');
    assert.notDeepEqual(new Uint8Array(other), new Uint8Array(pdf), id + ': інший шаблон — інший файл');
  }
  console.log(`✓ креслення: PDF ${pdf.length} Б, ${pages} сторінок, зібрано справжнім DesignCraft`);
} else {
  console.log('✓ креслення: специфікація, замовник, скрипт DesignCraft (справжній запуск пропущено: немає DESIGNCRAFT_DRAWINGS_PATH)');
}

const apronOrder = order() as any;
apronOrder.legSet = {scheme:'straight',height:75,thickness:6,material:'oak',apron:{height:6,thickness:2.4}};
apronOrder.quote.legs = {...apronOrder.quote.legs,scheme:'straight',schemeName:'Прямі квадратні',columnDims:null,slats:null,apron:{height:6,thickness:2.4},legLength:63};
assert(specLines(apronOrder).some(line=>line.includes('ЦАРГИ')&&line.includes('60 мм')&&line.includes('24 мм')));
const apronBase = context.TableProduction.legsOf(apronOrder).base;
assert.equal(apronBase.parts.filter((p:any)=>p.id.startsWith('apron.')).length,4);
assert.equal(apronBase.legLength,63);
console.log('✓ PDF apron specification and shared four-board geometry agree with the order');

// The real final PDF postprocessor, independent of a locally installed CAD engine.
const rawPdf=await PDFDocument.create();rawPdf.addPage([PAGE.w,PAGE.h]);rawPdf.addPage([PAGE.w,PAGE.h]);
const branded=await PDFDocument.load(await brandTableDrawingsPdf(await rawPdf.save()));
for(const page of branded.getPages()){
  const annots=page.node.Annots()!;assert.equal(annots.size(),1);
  assert.equal(annots.lookup(0,PDFDict).lookup(PDFName.of('A'),PDFDict).lookup(PDFName.of('URI'),PDFString).decodeText(),'https://fusion.in.ua');
  assert(page.node.Resources().lookup(PDFName.of('Font'),PDFDict).keys().length>0,'embedded Cyrillic branding font on every page');
}
console.log('✓ table PDF: final protected credit and active fusion.in.ua link on every page');
