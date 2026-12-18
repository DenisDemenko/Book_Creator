import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import type { getDb } from './db';

type Db = NonNullable<ReturnType<typeof getDb>>;
const BLOCK = 64 * 1024;
export const MIN_PACK_BYTES = 4096;
// The prefix is outside JSON. Even a book containing a literal manifest or a
// guessed digest is plain content. Only the store constructs references.
const prefix = 'FLB1:';
export const engineeringPrefix = prefix + 'E:';
export function isPacked(payload: string) {
  return payload.startsWith(prefix);
}

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

function encode(bytes: Buffer, base64: boolean) {
  if (base64 && bytes.length % 4 === 0) {
    const text = bytes.toString('ascii');
    const binary = Buffer.from(text, 'base64');
    if (binary.toString('base64') === text) return { codec: 'base64', data: binary };
  }
  const compressed = deflateRawSync(bytes, { level: 1 });
  return compressed.length < bytes.length
    ? { codec: 'deflate', data: compressed }
    : { codec: 'raw', data: bytes };
}

// Called inside the same SQLite transaction as the revision. Split large
// embedded files separately so editing a title cannot shift their boundaries.
export function packBook(db: Db, bookId: string, json: string): string {
  if (Buffer.byteLength(json) < MIN_PACK_BYTES) return json;
  const source = JSON.parse(json);
  const engineering = typeof source.engineeringDocument?.pdfBase64 === 'string' && !source.privateStore;
  const has = db.prepare('SELECT 1 FROM book_payload_parts WHERE book_id=? AND digest=?');
  const insert = db.prepare('INSERT INTO book_payload_parts(book_id,digest,codec,data) VALUES(?,?,?,?)');
  const hashes: string[] = [];
  const segment = (text: string, base64: boolean) => {
    const bytes = Buffer.from(text);
    for (let offset = 0; offset < bytes.length; offset += BLOCK) {
      const part = bytes.subarray(offset, offset + BLOCK);
      const hash = digest(part);
      hashes.push(hash);
      if (has.get(bookId, hash)) continue;
      const encoded = encode(part, base64);
      insert.run(bookId, hash, encoded.codec, encoded.data);
    }
  };
  let cursor = 0;
  for (const match of json.matchAll(/[A-Za-z0-9+/_-]+={0,2}/g)) {
    if (match[0].length < MIN_PACK_BYTES) continue;
    segment(json.slice(cursor, match.index), false);
    segment(match[0], true);
    cursor = match.index! + match[0].length;
  }
  segment(json.slice(cursor), false);
  return (
    (engineering ? engineeringPrefix : prefix + 'B:') + JSON.stringify([digest(Buffer.from(json)), hashes])
  );
}

export function unpackBook(db: Db, bookId: string, payload: string): string {
  if (!isPacked(payload)) return payload;
  const [checksum, hashes] = JSON.parse(payload.slice(engineeringPrefix.length)) as [string, string[]];
  const find = db.prepare('SELECT codec,data FROM book_payload_parts WHERE book_id=? AND digest=?');
  const chunks = hashes.map((hash) => {
    const row = find.get(bookId, hash) as { codec: string; data: Uint8Array } | undefined;
    if (!row) throw new Error('Частина документа недоступна. Збереження зупинено.');
    const data = Buffer.from(row.data);
    if (row.codec === 'base64') return Buffer.from(data.toString('base64'));
    if (row.codec === 'deflate') return inflateRawSync(data, { maxOutputLength: BLOCK });
    if (row.codec === 'raw') return data;
    throw new Error('Невідомий формат частини документа.');
  });
  const bytes = Buffer.concat(chunks);
  if (digest(bytes) !== checksum) throw new Error('Перевірка цілісності документа не пройшла.');
  return bytes.toString('utf8');
}
