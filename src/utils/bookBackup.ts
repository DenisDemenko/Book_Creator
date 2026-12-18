import JSZip from 'jszip';
import type { Book } from '../types';

/**
 * Резервна копія книги («Резервна копія книги (ZIP)») — на відміну від
 * DOCX/EPUB/друкованого PDF чи course.zip (усі вони — представлення для
 * читання, з втратою структури), тут пакується повний, дослівний Book JSON:
 * глави, розділи, персонажі, ілюстрації, курс, верстка PDF, налаштування
 * видання — усе, що потрібно, щоб відкрити файл і продовжити редагування
 * так, ніби роботу й не переривали.
 *
 * Зображення й файли матеріалів курсу вже зберігаються в самому Book як
 * data:URL (той самий підхід, що й у src/utils/storage.ts), тому їх не
 * потрібно розпаковувати в окремі файли — book.json самодостатній.
 */

export const BOOK_BACKUP_SCHEMA_VERSION = 1;

export interface BookBackupManifest {
  schemaVersion: number;
  appVersion: string;
  exportedAt: string;
  bookId: string;
  title: string;
  author: string;
  chapterCount: number;
  wordCount: number;
  inventory?: ReturnType<typeof bookInventory>;
}

export type BookBackupErrorKind =
  | 'not_a_zip'
  | 'course_export'
  | 'missing_book_json'
  | 'invalid_json'
  | 'invalid_schema';

export class BookBackupError extends Error {
  kind: BookBackupErrorKind;
  constructor(kind: BookBackupErrorKind, message: string) {
    super(message);
    this.name = 'BookBackupError';
    this.kind = kind;
  }
}

function countWords(book: Book): number {
  return (book.chapters || []).reduce(
    (sum, c) => sum + (c.sections || []).reduce((s, sec) => s + (sec.wordCount || 0), 0),
    0
  );
}

/**
 * Пакує повну книгу в ZIP: book.json (дослівні дані), manifest.json
 * (короткі метадані для швидкого прев'ю без розбору всього JSON) та
 * README.txt з поясненням для людини, яка відкриє архів поза застосунком.
 */
export function bookInventory(book: Book) {
  const sections = book.chapters.flatMap(c => c.sections);
  return {
    chapters: book.chapters.length, sections: sections.length,
    textSections: sections.filter(s => s.content?.trim() || s.contentEn?.trim()).length,
    characters: book.characters.length, scenes: sections.filter(s => s.scene).length,
    world: Boolean(book.storyWorld), locations: book.storyLocations?.length ?? 0,
    settings: sections.filter(s => s.setting).length,
    versions: book.versionHistory?.length ?? 0,
    snapshots: book.versionHistory?.filter(v => v.snapshotData).length ?? 0,
  };
}

export async function makeBookArchive(book: Book) {
  if (book.accessRestricted || !isPlausibleBook(book))
    throw new BookBackupError('invalid_schema', 'Потрібна повна книга без обмежень доступу.');
  const zip = new JSZip();

  const manifest: BookBackupManifest = {
    schemaVersion: BOOK_BACKUP_SCHEMA_VERSION,
    appVersion: 'Fusion Lab Studio',
    exportedAt: new Date().toISOString(),
    bookId: book.id,
    title: book.title,
    author: book.author,
    chapterCount: (book.chapters || []).length,
    wordCount: countWords(book),
    inventory: bookInventory(book),
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));
  // The complete Book is authoritative. The folders are independent reading copies.
  zip.file('book.json', JSON.stringify(book));
  const { chapters, characters, storyWorld, storyLocations, knowledgeFiles, illustrations,
    versionHistory, ...project } = book;
  const sections = chapters.flatMap(c => c.sections.map(s => ({
    chapterId: c.id, sectionId: s.id, title: s.title, scene: s.scene, setting: s.setting,
  })));
  zip.file('manuscript/text.txt', chapters.map(c =>
    [c.title, ...c.sections.map(s => [s.title, s.content, s.contentEn].filter(Boolean).join('\n'))]
      .join('\n\n')).join('\n\n'));
  zip.file('scenes/descriptions.txt', sections.filter(s => s.scene).map(s =>
    [s.scene?.title || s.title, s.scene?.summary].join('\n')).join('\n\n'));
  zip.file('characters/cards.json', JSON.stringify(characters));
  zip.file('scenes/cards.json', JSON.stringify(sections));
  zip.file('atlas/world.json', JSON.stringify(storyWorld ?? null));
  zip.file('atlas/locations.json', JSON.stringify(storyLocations ?? []));
  zip.file('atlas/settings.json', JSON.stringify(sections.filter(s => s.setting)
    .map(({chapterId, sectionId, setting}) => ({chapterId, sectionId, setting}))));
  zip.file('project/settings.json', JSON.stringify(project));
  zip.file('project/files.json', JSON.stringify(knowledgeFiles ?? []));
  zip.file('project/illustrations.json', JSON.stringify(illustrations ?? []));
  zip.file('project/versions.json', JSON.stringify((versionHistory ?? []).map(({snapshotData, ...v}) =>
    ({ ...v, included: !!snapshotData }))));
  zip.file('README.txt', [
    'Fusion Lab Studio · Повна копія книги',
    'Виберіть «Відкрити з ZIP» у «Книга та текст» або на дашборді. Розпаковувати архів не потрібно.',
    'Для відновлення використовується book.json. Решта файлів призначена для перегляду.',
    'manuscript — текст, scenes — описи сцен, characters — герої, atlas — світ, локації й обстановки.',
    'project — налаштування, ілюстрації, база знань та перелік версій.',
    'Вбудовані матеріали збережено. Зовнішні файли залишаються посиланнями.',
    'До копії входять лише доступні на цьому пристрої знімки попередніх версій.',
  ].join('\n'));
  return zip;
}

export async function exportBookToBackupZip(book: Book): Promise<void> {
  const zip = await makeBookArchive(book);
  const blob = await zip.generateAsync({
    type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 4 },
  });
  const safeTitle = (book.title || 'book').replace(/[^\p{L}\p{N}_-]+/gu, '_');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeTitle}_backup_${new Date().toISOString().replace(/[:.]/g, "-")}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/**
 * Мінімальна структурна перевірка. Не повна валідація типів (це зробив би
 * лише повноцінний JSON Schema), а швидкий, зрозумілий людині захист від
 * відверто чужого чи пошкодженого файлу — перевіряємо саме ті поля Book,
 * які в types.ts позначені обов'язковими.
 */
function isPlausibleBook(value: unknown): value is Book {
  if (!value || typeof value !== 'object') return false;
  const b = value as Record<string, unknown>;
  return (
    typeof b.id === 'string' && b.id.trim().length > 0 &&
    typeof b.title === 'string' &&
    typeof b.author === 'string' &&
    Array.isArray(b.chapters) && b.chapters.every(c =>
      c && typeof c.id === 'string' && Array.isArray(c.sections) &&
      c.sections.every((s: any) => s && typeof s.id === 'string' && typeof s.content === 'string' &&
        (s.contentEn == null || typeof s.contentEn === 'string'))) &&
    (b.storyLocations == null || Array.isArray(b.storyLocations)) &&
    (b.versionHistory == null || (Array.isArray(b.versionHistory) &&
      b.versionHistory.every(v => v && typeof v.id === 'string' &&
        (v.snapshotData == null || typeof v.snapshotData === 'object')))) &&
    Array.isArray(b.characters) &&
    typeof b.layoutConfig === 'object' && b.layoutConfig !== null &&
    typeof b.coverConfig === 'object' && b.coverConfig !== null &&
    typeof b.visualBible === 'object' && b.visualBible !== null
  );
}

export interface ReadBookBackupResult {
  book: Book;
  manifest: BookBackupManifest | null;
}

/**
 * Читає ZIP, обраний користувачем через <input type="file">, і повертає
 * розібрану книгу. Розрізняє три випадки помилки, щоб повідомлення було
 * по суті, а не загальним «не вдалося»:
 *   1. файл узагалі не ZIP / пошкоджений архів;
 *   2. це наш власний course.zip (є course-info.json, немає book.json) —
 *      коректний архів, але не той формат: у ньому немає повного тексту
 *      книги, потрібного для продовження редагування;
 *   3. book.json відсутній, або є, але це не JSON книги Fusion Lab Studio.
 */
export async function readBookBackupZip(file: File): Promise<ReadBookBackupResult> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new BookBackupError(
      'not_a_zip',
      'Обраний файл не є коректним ZIP-архівом (пошкоджений або невірний формат).'
    );
  }

  const bookEntry = zip.file('book.json');
  if (!bookEntry) {
    if (zip.file('course-info.json')) {
      throw new BookBackupError(
        'course_export',
        'Це архів курсу (course.zip) — він містить лише матеріали курсу та готовий HTML для перегляду, ' +
          'без повного тексту рукопису, потрібного для продовження редагування. ' +
          'Щоб відновити повну книгу, використайте архів «Резервна копія книги», ' +
          'створений кнопкою «Зберегти резервну копію (ZIP)» на стартовій сторінці.'
      );
    }
    throw new BookBackupError(
      'missing_book_json',
      'У цьому ZIP-архіві не знайдено файл book.json — це не резервна копія книги Fusion Lab Studio.'
    );
  }

  let bookRaw: string;
  let manifest: BookBackupManifest | null = null;
  try {
    bookRaw = await bookEntry.async('string');
    const manifestEntry = zip.file('manifest.json');
    if (manifestEntry) {
      manifest = JSON.parse(await manifestEntry.async('string')) as BookBackupManifest;
    }
  } catch {
    throw new BookBackupError('invalid_json', 'Не вдалося прочитати вміст архіву — файли пошкоджені.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(bookRaw);
  } catch {
    throw new BookBackupError(
      'invalid_json',
      'Файл book.json містить некоректний JSON і не може бути розібраний.'
    );
  }

  if (!isPlausibleBook(parsed) || parsed.accessRestricted || (manifest?.bookId && manifest.bookId !== parsed.id)) {
    throw new BookBackupError(
      'invalid_schema',
      'Вміст book.json не відповідає структурі книги Fusion Lab Studio (відсутні обов’язкові поля).'
    );
  }

  return { book: parsed, manifest };
}
