/**
 * Книга на сервері: джерело окремо, зверстані файли окремо.
 *
 * ЧОМУ ЦЕ ЗʼЯВИЛОСЬ. Досі рукопис жив ЛИШЕ в IndexedDB одного браузера.
 * Очищене сховище, інший компʼютер, приватне вікно — і книги немає ніде.
 * Публікація теж ішла з браузера: клієнт надсилав увесь обʼєкт книги в тілі
 * запиту, тобто сервер ніколи не мав власної копії того, що продає, і
 * повторна публікація без того самого браузера була неможлива.
 *
 * ДВА СХОВИЩА, І ЦЕ НАВМИСНО.
 *   • ДЖЕРЕЛО (`books`) — JSON або перелік блоків цього JSON, без жодного
 *     рендера. Це те, з чого все відновлюється, і воно має бути в базі:
 *     маленьке, транзакційне, з ревізією.
 *   • ЗВЕРСТАНІ ФАЙЛИ (`DATA_DIR/books/<id>/`) — PDF, KDP, уривок,
 *     обкладинка. У базі їм робити нічого: вони великі, двійкові й
 *     перезбираються з джерела будь-коли. У базі лишається лише ОПИС:
 *     чим зібрано, скільки сторінок, з якої ревізії книги.
 *
 * Той самий контракт, що й у решті сховищ проєкту: SQLite основний, JSON у
 * DATA_DIR — запасний, назовні лише camelCase-обʼєкти, SQL не витікає.
 */

import fs from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { SECTION_CONTENT_FIELDS } from './core/collaboration/accessView';
import { getDb, isAvailable, DATA_DIR } from './db';
import { engineeringPrefix, packBook, unpackBook } from './bookPayload';
import { drawingMaterialRoot } from './drawingMaterialPath';

export const BOOK_FILES_ROOT = path.join(DATA_DIR, 'books');

/** Що саме зберігаємо поруч із книгою. */
/**
 * `epub` і `html` — супутні формати з того самого макета DesignCraft
 * (`PdfRenderResult.companions`). Міграції не потребують: `kind` у
 * `book_artifacts` — звичайний TEXT без CHECK, а id артефакту вже має вигляд
 * `<book_id>:<kind>:<format>`.
 */
/**
 * `designcraft` — чернетка верстки для графічного редактора DesignCraft (той самий конвеєр,
 * що й точний PDF); `designcraft-pdf` — PDF, який автор зробив у вікні DesignCraft і повернув
 * у Студію. Окремий вид, щоб НЕ перезаписати офіційний `pdf`, з якого йде публікація.
 */
export type ArtifactKind = 'pdf' | 'sample' | 'cover' | 'epub' | 'html' | 'designcraft' | 'designcraft-pdf' | 'steam-passport';
export type ArtifactFormat = 'digital' | 'print';

export interface StoredBook {
  id: string;
  ownerId: string | null;
  title: string;
  /** Зростає на кожен прийнятий запис. Клієнт має надіслати ту, яку бачив. */
  revision: number;
  book: Record<string, unknown>;
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface StoredArtifact {
  id: string;
  bookId: string;
  kind: ArtifactKind;
  format: ArtifactFormat;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number | null;
  variant: string | null;
  /** З якої ревізії книги зібрано. Дає відповісти «файл застарів». */
  bookRevision: number;
  builtAt: string;
}

/**
 * Конфлікт ревізій — окремий тип, бо його треба показати автору інакше, ніж
 * будь-яку іншу помилку: це не збій, а «твоя копія застаріла».
 */
export class BookRevisionConflict extends Error {
  constructor(readonly current: number, readonly sent: number) {
    super(
      `Книгу вже змінили в іншому місці: на сервері ревізія ${current}, ` +
        `а надіслано ${sent}. Перезавантажте книгу, щоб не затерти чужі правки.`
    );
  }
}

// ---------------------------------------------------------------------------
// JSON-бекенд (коли SQLite недоступний)
// ---------------------------------------------------------------------------

const JSON_FILE = 'books.json';

interface JsonShape {
  books: StoredBook[];
  artifacts: StoredArtifact[];
  revisions: Array<{ bookId: string; revision: number; book: Record<string, unknown>; savedAt: string }>;
  merges: Array<{ bookId: string; key: string; revision: number }>;
}

const EMPTY: JsonShape = { books: [], artifacts: [], revisions: [], merges: [] };

let jsonCache: JsonShape | null = null;
let writeChain: Promise<unknown> = Promise.resolve();
// Serialize read/check/write, including initial JSON loading. Checking a revision
// outside this queue lets two requests both accept the same stale revision.
let bookWriteChain: Promise<unknown> = Promise.resolve();

async function loadJson(): Promise<JsonShape> {
  if (jsonCache) return jsonCache;
  try {
    const raw = await fs.readFile(path.join(DATA_DIR, JSON_FILE), 'utf8');
    jsonCache = { ...EMPTY, ...(JSON.parse(raw) as Partial<JsonShape>) };
  } catch {
    jsonCache = structuredClone(EMPTY);
  }
  return jsonCache;
}

function persistJson(): Promise<void> {
  const pending = writeChain
    .then(async () => {
      await fs.mkdir(DATA_DIR, { recursive: true });
      const target = path.join(DATA_DIR, JSON_FILE);
      const temp = `${target}.${process.pid}.tmp`;
      await fs.writeFile(temp, JSON.stringify(jsonCache, null, 2), 'utf8');
      await fs.rename(temp, target);
    });
  writeChain = pending.catch((err) => console.error('[bookStore] Не вдалося зберегти books.json:', err));
  return pending;
}

function useJson(): boolean {
  return !isAvailable();
}

/** Лише для тестів: скидає кеш JSON-бекенду. */
export function __resetBookCacheForTests(): void {
  jsonCache = null;
}

// ---------------------------------------------------------------------------
// Джерело книги
// ---------------------------------------------------------------------------

function rowToBook(row: any): StoredBook {
  const payload = unpackBook(getDb()!, row.id, String(row.payload));
  let book: Record<string, unknown> = {};
  try {
    book = JSON.parse(payload) as Record<string, unknown>;
  } catch {
    // Пошкоджений JSON — віддаємо порожню книгу, але НЕ кидаємо: інакше
    // один зіпсований рядок робив би недоступним увесь перелік.
    book = {};
  }
  return { ...bookMetadata(row), book };
}

function bookMetadata(row: any) {
  return {
    id: String(row.id),
    ownerId: row.owner_id ? String(row.owner_id) : null,
    title: String(row.title || ''),
    revision: Number(row.revision) || 1,
    sizeBytes: Number(row.size_bytes) || 0,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export async function getBook(id: string): Promise<StoredBook | null> {
  const bookId = String(id || '').trim();
  if (!bookId) return null;
  if (useJson()) {
    const found = (await loadJson()).books.find((b) => b.id === bookId);
    return found ? structuredClone(found) : null;
  }
  const row = getDb()!.prepare('SELECT * FROM books WHERE id = ?').get(bookId);
  return row ? rowToBook(row) : null;
}

/** Owner-only selector for GrabFusion, without book content or photos. */
export async function listEngineeringBooks(ownerId:string):Promise<Array<{id:string;title:string}>> {
  if(!ownerId)return [];
  if(useJson())return (await loadJson()).books
    .filter(b=>b.ownerId===ownerId&&b.book.engineeringDocument&&!b.book.privateStore)
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,100).map(({id,title})=>({id,title}));
  return getDb()!.prepare(`SELECT id,title FROM books WHERE owner_id = ?
    AND CASE WHEN json_valid(payload) THEN
      json_type(payload,'$.engineeringDocument.pdfBase64') = 'text'
      AND coalesce(json_extract(payload,'$.privateStore'),0) = 0
    ELSE substr(payload,1,?) = ? END
    ORDER BY updated_at DESC LIMIT 100`).all(ownerId,engineeringPrefix.length,engineeringPrefix) as Array<{id:string;title:string}>;
}

export async function listBooks(ownerId?: string | null): Promise<
  Array<Omit<StoredBook, 'book'>>
> {
  const strip = (b: StoredBook) => {
    const { book: _ignored, ...rest } = b;
    return rest;
  };
  if (useJson()) {
    const all = (await loadJson()).books
      .filter((b) => (ownerId ? b.ownerId === ownerId : true))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return all.map(strip);
  }
  const metadata = 'SELECT id,owner_id,title,revision,size_bytes,created_at,updated_at FROM books';
  const rows = ownerId
    ? getDb()!
        .prepare(metadata + ' WHERE owner_id = ? ORDER BY updated_at DESC')
        .all(ownerId)
    : getDb()!.prepare(metadata + ' ORDER BY updated_at DESC').all();
  return rows.map(bookMetadata);
}

/**
 * Зберегти книгу.
 *
 * `expectedRevision` — ревізія, яку клієнт бачив. `undefined` дозволено лише
 * для першого запису: інакше «я не знаю, що там було» ставало б способом
 * затерти чужу роботу, а саме від цього ревізія й захищає.
 */
export async function saveBook(params: {
  book: Record<string, unknown>;
  ownerId?: string | null;
  expectedRevision?: number;
  now?: () => Date;
  /** Server-generated key: accepted branch fragment is written at most once. */
  mergeKey?: string;
  /** Server-only permission recheck inside the serialized write queue (T9.8). */
  beforeWrite?: () => Promise<void>;
  /** Synchronous server-only audit; SQLite commit is atomic with the book. */
  onSqlCommit?: (stored: StoredBook) => void;
}): Promise<StoredBook> {
  // Take a snapshot before yielding: callers must not mutate pending writes.
  const snapshot = { ...params, book: JSON.parse(JSON.stringify(params.book || {})) };
  const result = bookWriteChain.then(() => saveBookSerial(snapshot));
  bookWriteChain = result.catch(() => undefined);
  return result;
}

export interface BookDeletion {
  deleted: boolean;
  /** Скільки зверстаних файлів (PDF, обкладинка, уривок…) прибрано разом із книгою. */
  artifacts: number;
  revisions: number;
}

/**
 * Повне видалення книги з Studio (журнал #552).
 *
 * Прибирає саме книгу, її ревізії, квитанції злиття, описи зверстаних файлів і теку з цими файлами,
 * а також доступи співавторів — без них запрошення вело б у порожнечу.
 *
 * НЕ чіпає того, що живе своїм життям і потрібне після книги: медіатеку (ті самі зображення бувають
 * у кількох книгах), журнал витрат (це облік грошей) і лістинги у вітрині маркетплейсу — вітрину знімають
 * окремою дією, і мовчки прибирати звідти товар не можна (вказівка власника 03.09.2026).
 *
 * Іде тією ж чергою записів, що й saveBook: інакше видалення могло б розминутися зі збереженням,
 * яке вже в дорозі, і книга «воскресла» б наступним записом.
 */
export async function deleteBookEverywhere(id: string): Promise<BookDeletion> {
  const bookId = String(id || '').trim();
  if (!bookId) return { deleted: false, artifacts: 0, revisions: 0 };
  const run = bookWriteChain.then(() => deleteBookSerial(bookId));
  bookWriteChain = run.catch(() => undefined);
  return run;
}

async function deleteBookSerial(bookId: string): Promise<BookDeletion> {
  let out: BookDeletion;
  if (useJson()) {
    const data = await loadJson();
    const before = data.books.length;
    data.books = data.books.filter((b) => b.id !== bookId);
    const artifacts = data.artifacts.filter((a) => a.bookId === bookId).length;
    const revisions = data.revisions.filter((r) => r.bookId === bookId).length;
    data.artifacts = data.artifacts.filter((a) => a.bookId !== bookId);
    data.revisions = data.revisions.filter((r) => r.bookId !== bookId);
    data.merges = data.merges.filter((m) => m.bookId !== bookId);
    out = { deleted: data.books.length < before, artifacts, revisions };
    await persistJson();
  } else {
    const db = getDb()!;
    const artifacts = Number((db.prepare('SELECT COUNT(*) AS n FROM book_artifacts WHERE book_id = ?').get(bookId) as any)?.n || 0);
    const revisions = Number((db.prepare('SELECT COUNT(*) AS n FROM book_revisions WHERE book_id = ?').get(bookId) as any)?.n || 0);
    db.exec('BEGIN');
    try {
      const res = db.prepare('DELETE FROM books WHERE id = ?').run(bookId) as { changes?: number };
      db.prepare('DELETE FROM book_revisions WHERE book_id = ?').run(bookId);
      db.prepare('DELETE FROM book_merge_receipts WHERE book_id = ?').run(bookId);
      db.prepare('DELETE FROM book_artifacts WHERE book_id = ?').run(bookId);
      db.prepare('DELETE FROM book_collab_invites WHERE book_id = ?').run(bookId);
      db.prepare('DELETE FROM book_collab_owners WHERE book_id = ?').run(bookId);
      db.exec('COMMIT');
      out = { deleted: Number(res.changes) > 0, artifacts, revisions };
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  // Файли прибираємо після бази: якщо не вийде, у базі вже немає записів, що на них посилаються.
  await fs.rm(bookDir(bookId), { recursive: true, force: true }).catch((err) => {
    console.error('[bookStore] Не вдалося прибрати теку книги', bookId, err);
  });
  await fs.rm(drawingMaterialRoot(bookId),{recursive:true,force:true}).catch((err)=>{console.error('[bookStore] drawing materials cleanup',bookId,err);});
  return out;
}

/** Hold the existing book write queue while a version-bound agreement is committed.
 * The callback reads snapshots directly; it must never enqueue another book write. */
export async function withBookSnapshot<T>(bookId: string, fn: (book: StoredBook | null) => Promise<T>): Promise<T> {
  const result = bookWriteChain.then(async () => fn(await getBook(bookId)));
  bookWriteChain = result.catch(() => undefined);
  return result;
}

async function saveBookSerial(params: {
  book: Record<string, unknown>;
  ownerId?: string | null;
  expectedRevision?: number;
  now?: () => Date;
  mergeKey?: string;
  beforeWrite?: () => Promise<void>;
  /** Synchronous server-only audit; SQLite commit is atomic with the book. */
  onSqlCommit?: (stored: StoredBook) => void;
}): Promise<StoredBook> {
  const book = params.book;
  const id = String((book as any).id || '').trim();
  if (!id) throw new Error('Книга без id — зберігати нікуди.');

  const title = String((book as any).title || '').slice(0, 300);
  const payload = JSON.stringify(book);
  const sizeBytes = Buffer.byteLength(payload, 'utf8');
  const at = (params.now?.() ?? new Date()).toISOString();

  const existing = await getBook(id);
  await params.beforeWrite?.();
  if (existing && params.mergeKey && await hasBookMergeReceipt(id, params.mergeKey)) return existing;
  if (existing) {
    if (params.expectedRevision === undefined) {
      throw new BookRevisionConflict(existing.revision, 0);
    }
    if (Number(params.expectedRevision) !== existing.revision) {
      throw new BookRevisionConflict(existing.revision, Number(params.expectedRevision));
    }
  }

  const next: StoredBook = {
    id,
    // Власника не перезаписуємо чужим значенням: книга належить тому, хто її
    // створив, і «зберіг останнім» не робить нікого власником.
    ownerId: existing?.ownerId ?? (params.ownerId ? String(params.ownerId) : null),
    title,
    revision: existing ? existing.revision + 1 : 1,
    book,
    sizeBytes,
    createdAt: existing?.createdAt ?? at,
    updatedAt: at,
  };

  if (useJson()) {
    const data = await loadJson();
    const at_i = data.books.findIndex((b) => b.id === id);
    if (at_i >= 0) data.books[at_i] = next;
    else data.books.push(next);
    const historyLength = data.revisions.length;
    const receiptLength = data.merges.length;
    // Older books have no history: preserve their first known source too.
    if (existing && !data.revisions.some(r => r.bookId === id && r.revision === existing.revision)) {
      data.revisions.push({ bookId: id, revision: existing.revision, book: existing.book, savedAt: existing.updatedAt });
    }
    data.revisions.push({ bookId: id, revision: next.revision, book: structuredClone(book), savedAt: at });
    if (params.mergeKey) data.merges.push({ bookId: id, key: params.mergeKey, revision: next.revision });
    try {
      await persistJson();
    } catch (err) {
      if (at_i >= 0) data.books[at_i] = existing!;
      else data.books.splice(data.books.indexOf(next), 1);
      data.revisions.splice(historyLength);
      data.merges.splice(receiptLength);
      throw err;
    }
    return structuredClone(next);
  }

  // SQL also checks the revision atomically, protecting against another process.
  const db = getDb()!;
  db.exec('BEGIN IMMEDIATE');
  try {
    const packed = packBook(db, id, payload);
    const written = existing
      ? db.prepare(`UPDATE books SET title = ?, revision = ?, payload = ?, size_bytes = ?, updated_at = ?
          WHERE id = ? AND revision = ?`).run(next.title, next.revision, packed, next.sizeBytes, at, id, existing.revision)
      : db.prepare(`INSERT INTO books (id, owner_id, title, revision, payload, size_bytes, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`)
        .run(id, next.ownerId, title, next.revision, packed, sizeBytes, at, at);
    if (Number((written as { changes: number | bigint }).changes) !== 1) {
      const current = db.prepare('SELECT revision FROM books WHERE id = ?').get(id) as { revision: number } | undefined;
      throw new BookRevisionConflict(current?.revision ?? 0, params.expectedRevision ?? 0);
    }
    const history = db.prepare('INSERT OR IGNORE INTO book_revisions (book_id, revision, payload, saved_at) VALUES (?, ?, ?, ?)');
    if (existing && !db.prepare('SELECT 1 FROM book_revisions WHERE book_id=? AND revision=?').get(id,existing.revision)) {
      history.run(id, existing.revision, packBook(db,id,JSON.stringify(existing.book)), existing.updatedAt);
    }
    history.run(id, next.revision, packed, at);
    if (params.mergeKey) db.prepare('INSERT INTO book_merge_receipts (book_id, merge_key, revision) VALUES (?, ?, ?)').run(id, params.mergeKey, next.revision);
    params.onSqlCommit?.(next);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return next;
}

export async function hasBookMergeReceipt(bookId: string, mergeKey: string): Promise<boolean> {
  if (useJson()) return (await loadJson()).merges.some(r => r.bookId === bookId && r.key === mergeKey);
  return !!getDb()!.prepare('SELECT 1 FROM book_merge_receipts WHERE book_id=? AND merge_key=?').get(bookId, mergeKey);
}

export async function listBookRevisions(bookId: string): Promise<Array<{ revision: number; savedAt: string }>> {
  if (useJson()) return (await loadJson()).revisions.filter(r => r.bookId === bookId)
    .map(({ revision, savedAt }) => ({ revision, savedAt })).sort((a, b) => b.revision - a.revision);
  return getDb()!.prepare('SELECT revision, saved_at AS savedAt FROM book_revisions WHERE book_id = ? ORDER BY revision DESC')
    .all(bookId) as Array<{ revision: number; savedAt: string }>;
}

export async function getBookRevision(bookId: string, revision: number): Promise<Record<string, unknown> | null> {
  if (useJson()) {
    const found = (await loadJson()).revisions.find(r => r.bookId === bookId && r.revision === revision);
    return found ? structuredClone(found.book) : null;
  }
  const row = getDb()!.prepare('SELECT payload FROM book_revisions WHERE book_id = ? AND revision = ?').get(bookId, revision) as { payload: string } | undefined;
  return row ? JSON.parse(unpackBook(getDb()!,bookId,row.payload)) : null;
}

/** Scope authorization belongs to the API/WS caller. This never accepts structure changes. */
export async function patchBookSection(params: {
  bookId: string; chapterId: string; sectionId: string;
  expectedRevision: number; patch: Record<string, unknown>;
  onSqlCommit?: (stored: StoredBook) => void;
}): Promise<StoredBook> {
  const patch = structuredClone(params.patch);
  if (!patch || Array.isArray(patch) || Object.keys(patch).some(k => !SECTION_CONTENT_FIELDS.includes(k))) {
    throw new Error('Правка може містити лише поля змісту сцени.');
  }
  for (const key of ['content', 'contentEn', 'lastModified']) {
    if (patch[key] !== undefined && typeof patch[key] !== 'string') throw new Error(`Некоректне поле ${key}.`);
  }
  for (const key of ['wordCount', 'characterCount']) {
    if (patch[key] !== undefined && (!Number.isFinite(patch[key]) || Number(patch[key]) < 0)) throw new Error(`Некоректне поле ${key}.`);
  }
  for (const key of ['paragraphIds', 'paragraphHashes', 'footnotes']) {
    if (patch[key] !== undefined && !Array.isArray(patch[key])) throw new Error(`Некоректне поле ${key}.`);
  }
  const result = bookWriteChain.then(async () => {
    const current = await getBook(params.bookId);
    if (!current) throw new Error('Книгу не знайдено.');
    if (current.revision !== params.expectedRevision) throw new BookRevisionConflict(current.revision, params.expectedRevision);
    const book = structuredClone(current.book) as Record<string, any>;
    const chapter = book.chapters?.find((c: any) => c.id === params.chapterId);
    const section = chapter?.sections?.find((s: any) => s.id === params.sectionId);
    if (!section) throw new Error('Сцену не знайдено в цьому розділі.');
    Object.assign(section, patch);
    book.updatedAt = new Date().toISOString();
    return saveBookSerial({ book, expectedRevision: current.revision, onSqlCommit: params.onSqlCommit });
  });
  bookWriteChain = result.catch(() => undefined);
  return result;
}

// ---------------------------------------------------------------------------
// Зверстані файли
// ---------------------------------------------------------------------------

/** Імʼя без сюрпризів: у ключ артефакту йде id книги, а не введений текст. */
function artifactKey(bookId: string, kind: ArtifactKind, format: ArtifactFormat): string {
  return `${bookId}:${kind}:${format}`;
}

function bookDir(bookId: string): string {
  // Ім'я теки — тільки безпечні символи id: він приходить із клієнта, і
  // «../» у ньому не має вивести запис за межі DATA_DIR.
  return path.join(BOOK_FILES_ROOT, bookId.replace(/[^A-Za-z0-9._-]/g, '_'));
}

function rowToArtifact(row: any): StoredArtifact {
  return {
    id: String(row.id),
    bookId: String(row.book_id),
    kind: String(row.kind) as ArtifactKind,
    format: String(row.format) as ArtifactFormat,
    filename: String(row.filename),
    mimeType: String(row.mime_type),
    sizeBytes: Number(row.size_bytes) || 0,
    pageCount: row.page_count === null || row.page_count === undefined ? null : Number(row.page_count),
    variant: row.variant ? String(row.variant) : null,
    bookRevision: Number(row.book_revision) || 0,
    builtAt: String(row.built_at),
  };
}

/**
 * Покласти зверстаний файл поруч із книгою.
 *
 * Файл на диску перезаписується: артефакт одного виду й формату існує в
 * одному екземплярі — це завжди «поточний зібраний». Історія версій — це
 * інша задача, і робити її мовчазним побічним ефектом рендера не можна.
 */
export async function saveArtifact(params: {
  bookId: string;
  kind: ArtifactKind;
  format?: ArtifactFormat;
  filename: string;
  mimeType: string;
  bytes: Uint8Array;
  pageCount?: number | null;
  variant?: string | null;
  bookRevision?: number;
  now?: () => Date;
}): Promise<StoredArtifact> {
  const bookId = String(params.bookId || '').trim();
  if (!bookId) throw new Error('Артефакт без id книги.');
  const format: ArtifactFormat = params.format === 'print' ? 'print' : 'digital';
  const at = (params.now?.() ?? new Date()).toISOString();

  const dir = bookDir(bookId);
  await fs.mkdir(dir, { recursive: true });
  const safeName = `${params.kind}-${format}${path.extname(params.filename) || ''}`;
  // Never truncate a published PDF on ENOSPC. An identical render only updates metadata.
  const destination = path.join(dir, safeName);
  const previous = await fs.stat(destination).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
    return null;
  });
  if (previous?.size !== params.bytes.length || !(await fs.readFile(destination)).equals(params.bytes)) {
    const temp = destination + '.' + randomUUID() + '.tmp';
    try {
      await fs.writeFile(temp, params.bytes, { flag: 'wx' });
      await fs.rename(temp, destination);
    } finally {
      await fs.unlink(temp).catch(() => {});
    }
  }

  const record: StoredArtifact = {
    id: artifactKey(bookId, params.kind, format),
    bookId,
    kind: params.kind,
    format,
    filename: params.filename,
    mimeType: params.mimeType,
    sizeBytes: params.bytes.length,
    pageCount: params.pageCount ?? null,
    variant: params.variant ?? null,
    bookRevision: Number(params.bookRevision) || 0,
    builtAt: at,
  };

  if (useJson()) {
    const data = await loadJson();
    const i = data.artifacts.findIndex((a) => a.id === record.id);
    if (i >= 0) data.artifacts[i] = record;
    else data.artifacts.push(record);
    await persistJson();
    return record;
  }

  getDb()!
    .prepare(
      `INSERT INTO book_artifacts
         (id, book_id, kind, format, filename, mime_type, size_bytes, page_count, variant, book_revision, built_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         filename = excluded.filename,
         mime_type = excluded.mime_type,
         size_bytes = excluded.size_bytes,
         page_count = excluded.page_count,
         variant = excluded.variant,
         book_revision = excluded.book_revision,
         built_at = excluded.built_at`
    )
    .run(
      record.id,
      record.bookId,
      record.kind,
      record.format,
      record.filename,
      record.mimeType,
      record.sizeBytes,
      record.pageCount,
      record.variant,
      record.bookRevision,
      record.builtAt
    );
  return record;
}

/** Опис усіх зверстаних файлів книги. Самих байтів тут немає — див. readArtifact. */
export async function listArtifacts(bookId: string): Promise<StoredArtifact[]> {
  const id = String(bookId || '').trim();
  if (!id) return [];
  if (useJson()) {
    return (await loadJson()).artifacts.filter((a) => a.bookId === id);
  }
  const rows = getDb()!.prepare('SELECT * FROM book_artifacts WHERE book_id = ?').all(id);
  return (rows as any[]).map(rowToArtifact);
}

/** Байти зверстаного файла. `null` — опису немає або файл зник із диска. */
export async function readArtifact(
  bookId: string,
  kind: ArtifactKind,
  format: ArtifactFormat = 'digital'
): Promise<{ record: StoredArtifact; bytes: Uint8Array } | null> {
  const all = await listArtifacts(bookId);
  const record = all.find((a) => a.kind === kind && a.format === format);
  if (!record) return null;
  const safeName = `${kind}-${format}${path.extname(record.filename) || ''}`;
  try {
    const bytes = await fs.readFile(path.join(bookDir(bookId), safeName));
    return { record, bytes: new Uint8Array(bytes) };
  } catch {
    // Опис є, файла немає — це стан «треба перезібрати», а не помилка коду.
    return null;
  }
}

