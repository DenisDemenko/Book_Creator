import express, { type Express, type RequestHandler } from 'express';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { chunkSize, maxSize, mediaType, type CourseFile } from '../shared/courseFiles';
import type { getDb } from './db';

type DB = NonNullable<ReturnType<typeof getDb>>;
type Mode = 'view' | 'edit' | 'manage' | 'none';
type Row = CourseFile & { received: number; course: string };
function matches(name: string, b: Buffer) {
  const h = b.subarray(0, 256).toString('latin1'),
    ext = name.split('.').pop()!.toLowerCase();
  switch (ext) {
    case 'pdf':
      return h.startsWith('%PDF-');
    case 'midi':
    case 'mid':
      return h.startsWith('MThd') && b.length >= 14 && b.readUInt32BE(4) === 6;
    case 'mp3':
      return h.startsWith('ID3') || (b[0] === 255 && (b[1] & 224) === 224);
    case 'wav':
      return /^(RIFF|RF64)/.test(h) && h.slice(8, 12) === 'WAVE';
    case 'jpg':
    case 'jpeg':
      return b[0] === 255 && b[1] === 216 && b[2] === 255;
    case 'png':
      return b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
    case 'webp':
      return h.startsWith('RIFF') && h.slice(8, 12) === 'WEBP';
    case 'dwg':
      return /^AC10\d\d/.test(h);
    case 'dxf':
      return /AutoCAD Binary DXF|\bSECTION\b/i.test(h);
    case 'stp':
    case 'step':
      return h.includes('ISO-10303-21');
    case 'stl':
      return /^\s*solid/i.test(h) || b.length >= 84;
    case 'musicxml':
      return /<score-(partwise|timewise)\b/i.test(b.subarray(0, 4096).toString());
    default:
      return false;
  }
}
function init(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS course_files(
 id TEXT PRIMARY KEY, course TEXT NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
 scope TEXT NOT NULL,name TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,
 received INTEGER DEFAULT 0,token TEXT UNIQUE, touched INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS course_file_parent ON course_files(course);
 CREATE TABLE IF NOT EXISTS course_chunks(file TEXT REFERENCES course_files(id) ON DELETE CASCADE,
 pos INTEGER, bytes BLOB NOT NULL, PRIMARY KEY(file,pos));`);
  return db;
}
export function registerCourseFiles(
  app: Express,
  dbFor: () => DB | null,
  auth: RequestHandler,
  permission: (req: express.Request, id: string) => Promise<Mode>,
) {
  let ready: DB | undefined;
  function database() {
    const d = dbFor();
    if (!d) throw Error('Database offline');
    if (d !== ready) ready = init(d);
    return d;
  }
  const root = '/api/courses/:id/materials';
  const wrap =
    (
      fn: (req: express.Request, res: express.Response, d: DB, mode: Mode) => unknown,
      publicRead = false,
    ): RequestHandler =>
    async (req, res) => {
      try {
        res.set('Cache-Control', 'private, no-store');
        const mode = publicRead ? 'none' : await permission(req, String(req.params.id));
        if (!publicRead && mode === 'none') {
          res.sendStatus(404);
          return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD' && mode === 'view') {
          res.sendStatus(403);
          return;
        }
        await fn(req, res, database(), mode);
      } catch (e) {
        if (!res.headersSent) res.status(503).json({ error: 'Сховище матеріалів недоступне.' });
        else res.destroy();
      }
    };
  app.get('/api/course-pdf-font', auth, (_req, res) => {
    const path = [
      process.env.COURSE_PDF_FONT,
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
      'C:/Windows/Fonts/arial.ttf',
      '/System/Library/Fonts/Supplemental/Arial.ttf',
    ].find((p) => p && existsSync(p));
    if (!path) {
      res.sendStatus(503);
      return;
    }
    res.sendFile(resolve(path));
  });
  app.get(
    root,
    auth,
    wrap((req, res, d, mode) => {
      const files = d
        .prepare(
          'SELECT id,name,mime,size,scope,token FROM course_files WHERE course=? AND received=size ORDER BY rowid',
        )
        .all(req.params.id) as Row[];
      res.json(files.map((f) => (mode === 'manage' ? f : { ...f, token: undefined })));
    }),
  );
  app.post(
    root,
    auth,
    wrap((req, res, d) => {
      const { name, size, scope } = req.body || {};
      if (
        typeof name !== 'string' ||
        !name.trim() ||
        name.length > 180 ||
        /[\\/\x00-\x1f]/.test(name) ||
        !mediaType(name) ||
        !Number.isSafeInteger(size) ||
        size < 1 ||
        size > maxSize ||
        typeof scope !== 'string' ||
        !scope.length ||
        scope.length > 300
      )
        return res.sendStatus(400);
      d.prepare('DELETE FROM course_files WHERE received<size AND touched<?').run(Date.now() - 86400000);
      const total = d
        .prepare('SELECT coalesce(sum(size),0) n FROM course_files WHERE course=?')
        .get(req.params.id) as { n: number };
      if (total.n + size > Number(process.env.COURSE_FILE_QUOTA_BYTES || 512 * chunkSize))
        return res.status(413).json({ error: 'Вичерпано обсяг матеріалів курсу.' });
      const id = randomUUID();
      d.prepare('INSERT INTO course_files(id,course,scope,name,mime,size,touched) VALUES(?,?,?,?,?,?,?)').run(
        id,
        req.params.id,
        scope,
        name,
        mediaType(name),
        size,
        Date.now(),
      );
      res.json({ id });
    }),
  );
  app.put(
    root + '/:file/:offset',
    auth,
    express.raw({ type: 'application/octet-stream', limit: chunkSize }),
    wrap((req, res, d) => {
      const f = d
        .prepare('SELECT * FROM course_files WHERE course=? AND id=?')
        .get(req.params.id, req.params.file) as Row | undefined;
      if (!f) return res.sendStatus(404);
      const b = req.body;
      if (
        f.received === f.size ||
        Number(req.params.offset) !== f.received ||
        !Buffer.isBuffer(b) ||
        b.length !== Math.min(chunkSize, f.size - f.received)
      )
        return res.sendStatus(409);
      if (!f.received && !matches(f.name, b))
        return res.status(415).json({ error: 'Вміст не відповідає формату файлу.' });
      d.exec('BEGIN IMMEDIATE');
      try {
        d.prepare('INSERT INTO course_chunks VALUES(?,?,?)').run(f.id, f.received, b);
        d.prepare('UPDATE course_files SET received=received+?, touched=? WHERE id=?').run(
          b.length,
          Date.now(),
          f.id,
        );
        d.exec('COMMIT');
      } catch (e) {
        d.exec('ROLLBACK');
        throw e;
      }
      res.json({ received: f.received + b.length });
    }),
  );
  app.post(
    root + '/:file/share',
    auth,
    wrap((req, res, d, mode) => {
      if (mode !== 'manage') return res.sendStatus(403);
      if (typeof req.body?.enabled !== 'boolean') return res.sendStatus(400);
      const change = d
        .prepare('UPDATE course_files SET token=? WHERE course=? AND id=? AND size=received')
        .run(req.body.enabled ? randomUUID() : null, req.params.id, req.params.file);
      res.sendStatus(change.changes ? 204 : 404);
    }),
  );
  app.delete(
    root + '/:file',
    auth,
    wrap((req, res, d, mode) => {
      const r = d
        .prepare('DELETE FROM course_files WHERE course=? AND id=? AND (received<size OR ?=1)')
        .run(req.params.id, req.params.file, mode === 'manage' ? 1 : 0);
      res.sendStatus(r.changes ? 204 : 404);
    }),
  );
  function download(publicRead: boolean) {
    return wrap(async (req, res, d) => {
      const f = d
        .prepare(
          'SELECT * FROM course_files WHERE received=size AND ' + (publicRead ? 'token=?' : 'course=? AND id=?'),
        )
        .get(...(publicRead ? [req.params.token] : [req.params.id, req.params.file])) as Row | undefined;
      if (!f) return res.sendStatus(404);
      // A browser can request just the bytes it needs to seek inside a recording.
      const ranges = req.range(f.size);
      res.set('Accept-Ranges', 'bytes');
      if (ranges === -1) {
        res.set('Content-Range', 'bytes */' + f.size);
        return res.sendStatus(416);
      }
      const partial = Array.isArray(ranges) && ranges.type === 'bytes' && ranges.length === 1;
      const { start, end } = partial ? ranges[0] : { start: 0, end: f.size - 1 };
      if (partial) res.status(206).set('Content-Range', `bytes ${start}-${end}/${f.size}`);
      const inline = !req.query.download && /^(image\/|audio\/|application\/pdf)/.test(f.mime);
      res.set({
        'Content-Type': f.mime,
        'Content-Length': String(end - start + 1),
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Disposition':
          (inline ? 'inline' : 'attachment') +
          "; filename*=UTF-8''" +
          encodeURIComponent(f.name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16)),
      });
      if (req.method === 'HEAD') return res.end();
      const select = d.prepare('SELECT bytes FROM course_chunks WHERE file=? AND pos=?');
      for (let pos = Math.floor(start / chunkSize) * chunkSize; pos <= end && !res.destroyed; pos += chunkSize) {
        const row = select.get(f.id, pos) as { bytes: Uint8Array };
        if (!res.write(row.bytes.subarray(Math.max(0, start - pos), end - pos + 1)))
          await new Promise<void>((done) => {
            const end = () => {
              res.off('drain', end);
              res.off('close', end);
              done();
            };
            res.once('drain', end);
            res.once('close', end);
          });
      }
      res.end();
    }, publicRead);
  }
  app.get(root + '/:file', auth, download(false));
  app.get('/api/course-materials/shared/:token', download(true));
}
