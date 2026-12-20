import { PDFDocument, PDFName, PDFString, rgb, type PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import QRCode from 'qrcode';
import type { CourseV2, CourseAssignment } from '../types';
import { apiPath } from './basePath';
export type Printable = {
  scope: string;
  name: string;
  src: string;
  link: string;
  image: boolean;
  inline: boolean;
  qr: boolean;
  shared?: boolean;
  download?: boolean;
};

async function illustration(src: string) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.referrerPolicy = 'no-referrer';
  img.src = src;
  await img.decode();
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1700 / Math.max(img.naturalWidth, img.naturalHeight));
  canvas.width = Math.max(1, img.naturalWidth * scale);
  canvas.height = Math.max(1, img.naturalHeight * scale);
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.9);
}
export async function fullCoursePdf(
  c: CourseV2,
  rows: Printable[],
  notes: boolean,
  progress: (v: string) => void,
) {
  const doc = await PDFDocument.create();
  doc.setTitle(c.title);
  doc.setCreator('Fusion Lab Studio');
  doc.registerFontkit(fontkit);
  const response = await fetch(apiPath('/api/course-pdf-font'));
  if (!response.ok) throw Error('Не вдалося отримати шрифт PDF.');
  const font = await doc.embedFont(await response.arrayBuffer(), { subset: true });
  const ink = rgb(0.08, 0.15, 0.24),
    teal = rgb(0.01, 0.39, 0.35);
  let page: PDFPage,
    y = 0;
  function add() {
    page = doc.addPage([595, 842]);
    y = 776;
    page.drawText('FUSION LAB   /   СТУДІЯ КУРСІВ', { x: 44, y: 803, size: 10, font, color: teal });
    page.drawLine({ start: { x: 44, y: 790 }, end: { x: 551, y: 790 }, color: teal });
    page.drawText(String(doc.getPageCount()), { x: 529, y: 25, font, size: 10, color: ink });
  }
  const room = (h: number) => {
    if (y - h < 48) add();
  };
  function link(x: number, b: number, w: number, h: number, url: string) {
    if (!/^https?:\/\//i.test(url)) return;
    const action = doc.context.obj({ S: 'URI', URI: PDFString.of(new URL(url).href) });
    const a = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [x, b, x + w, b + h],
      Border: [0, 0, 0],
      A: action,
    });
    page.node.addAnnot(doc.context.register(a));
  }
  function text(input?: string, size = 11, color = ink, width = 507, url = '') {
    if (!input) return;
    const step = size * 1.42;
    const emit = (s: string) => {
      room(step);
      y -= step;
      page.drawText(s, { x: 44, y, font, size, color });
      if (url) link(44, y - 3, width, step, url);
    };
    for (const line of input
      .replace(/\[\/?STYLE(?:[:=][^\]]*)?\]/gi, '')
      .replace(/\r/g, '')
      .split('\n')) {
      let buf = '';
      for (const word of line.split(/\s+/)) {
        const full = buf ? buf + ' ' + word : word;
        if (font.widthOfTextAtSize(full, size) <= width) {
          buf = full;
          continue;
        }
        if (buf) emit(buf);
        buf = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(buf + ch, size) > width) {
            emit(buf);
            buf = '';
          }
          buf += ch;
        }
      }
      emit(buf);
    }
    y -= 6;
  }
  function list(label: string, items?: string[]) {
    if (!items?.length) return;
    room(52);
    text(label, 13, teal);
    items.forEach((v) => text('•  ' + v));
  }
  function assignment(a?: CourseAssignment) {
    if (!a) return;
    room(90);
    text(a.title || 'Практична робота', 15, teal);
    text(a.brief);
    list('Кроки', a.steps);
    list('Самоперевірка', a.acceptanceCriteria);
    if (a.deliverable) text('Що здати • ' + a.deliverable, 11, teal);
    if (a.estimateMin) text(a.estimateMin + ' хв');
  }
  async function extras(scope: string, n?: string, video?: string) {
    if (notes && n) {
      room(58);
      text('Нотатки', 13, teal);
      text(n);
    }
    if (video && /^https?:\/\//i.test(video)) text('Відкрити відео • ' + video, 10, teal, 507, video);
    for (const r of rows.filter((r) => r.scope === scope)) {
      if (r.inline && r.image) {
        try {
          const im = await doc.embedJpg(await illustration(r.src));
          const { width, height } = im.scaleToFit(506, 310);
          room(height + 10);
          y -= height;
          page.drawImage(im, { x: 44 + (507 - width) / 2, y, width, height });
          y -= 10;
        } catch {
          throw Error(
            'Не вдалося додати фото «' + r.name + '». Завантажте його до Студії або вимкніть «Ілюстрація».',
          );
        }
      }
      if (!r.qr || !r.link) continue;
      const url = new URL(r.link);
      if (!/^https?:$/.test(url.protocol)) throw Error('Перевірте адресу ' + r.name);
      const qr = await doc.embedPng(
        await QRCode.toDataURL(url.href, { errorCorrectionLevel: 'M', margin: 4, scale: 7 }),
      );
      room(160);
      text(r.name, 12, ink);
      room(115);
      const top = y;
      page.drawImage(qr, { x: 443, y: top - 106, width: 106, height: 106 });
      link(443, top - 106, 106, 106, url.href);
      text('Відкрити матеріал ↗', 13, teal, 390, url.href);
      if (r.download) {
        url.searchParams.set('download', '1');
        text('Завантажити файл ↗', 12, teal, 390, url.href);
        text(r.shared ? 'Доступ за посиланням' : 'Увійдіть до Студії з доступом до курсу.', 10, ink, 390);
      }
      y = top - 116;
    }
  }
  add();
  text(c.title, 26, teal);
  text(c.subtitle, 16);
  text(c.summary);
  text(c.description);
  await extras('course', c.notes);
  list('Для кого', c.audience);
  list('Результати навчання', c.outcomes);
  list('Особливості', c.highlights);
  for (const s of c.skills || []) {
    room(60);
    text(s.name, 14, teal);
    text(s.whyItMatters);
    list('Як розвивати', s.howToDevelop);
    list('Вправи', s.practiceIdeas);
  }
  add();
  text('Зміст', 22, teal);
  const targets: { page: PDFPage; y: number; key: string }[] = [];
  function toc(label: string, key: string) {
    text(label, 11, ink, 455);
    targets.push({ page, y: y + 6, key });
  }
  for (const [i, m] of c.modules.entries()) {
    toc(i + 1 + '. ' + m.title, JSON.stringify([m.id]));
    m.lessons.forEach((l, j) => toc(i + 1 + '.' + (j + 1) + '  ' + l.title, JSON.stringify([m.id, l.id])));
  }
  function chapter(key: string) {
    add();
    const entry = targets.find((t) => t.key === key);
    if (entry) {
      entry.page.drawText(String(doc.getPageCount()), { x: 520, y: entry.y, font, size: 10, color: teal });
      entry.page.node.addAnnot(
        doc.context.register(
          doc.context.obj({
            Type: 'Annot',
            Subtype: 'Link',
            Border: [0, 0, 0],
            Rect: [44, entry.y - 3, 551, entry.y + 13],
            Dest: [page.ref, PDFName.of('Fit')],
          }),
        ),
      );
    }
  }
  for (const [i, m] of c.modules.entries()) {
    progress('Модуль ' + (i + 1) + ' з ' + c.modules.length);
    const key = JSON.stringify([m.id]);
    chapter(key);
    text('Модуль ' + (i + 1), 12, teal);
    text(m.title, 22);
    text(m.summary);
    await extras(key, m.notes, m.introVideoUrl);
    list(
      'Уроки',
      m.lessons.map((l) => l.title),
    );
    for (const [j, l] of m.lessons.entries()) {
      const lk = JSON.stringify([m.id, l.id]);
      chapter(lk);
      text('Урок ' + (i + 1) + '.' + (j + 1) + (l.durationMin ? '  /  ' + l.durationMin + ' хв' : ''), 12, teal);
      text(l.title, 20);
      text(l.goal, 13, teal);
      text(l.description);
      list('Зміст уроку', l.topics);
      await extras(lk, l.notes, l.videoUrl);
      assignment(l.assignment);
    }
    if (m.finalAssignment) {
      room(145);
      text('Підсумок модуля ' + (i + 1), 16, teal);
      assignment(m.finalAssignment);
    }
  }
  progress('Зберігаю документ…');
  return doc.save();
}
