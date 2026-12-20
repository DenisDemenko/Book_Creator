import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { registerCourseFiles } from '../server/courseFiles.ts';
import { chunkSize } from '../shared/courseFiles.ts';
const db = new DatabaseSync(':memory:');
db.exec(
  "PRAGMA foreign_keys=ON; CREATE TABLE courses(id TEXT PRIMARY KEY);INSERT INTO courses VALUES('demo'),('other')",
);
const app = express();
app.use(express.json());
registerCourseFiles(
  app,
  () => db as any,
  (req, res, next) => {
    if (req.headers.role) next();
    else res.sendStatus(401);
  },
  async (req) => req.headers.role as any,
);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
if (!address || typeof address === 'string') throw Error();
const base = 'http://127.0.0.1:' + address.port,
  root = '/api/courses/demo/materials';
async function call(path: string, status: number, method = 'GET', body?: any, role = 'manage') {
  const res = await fetch(base + path, {
    method,
    headers: { role, 'content-type': Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json' },
    body: Buffer.isBuffer(body) ? new Uint8Array(body) : JSON.stringify(body),
  });
  assert.equal(res.status, status, method + ' ' + path);
  return res;
}
try {
  await call(root, 401, 'GET', undefined, '');
  await call(root, 404, 'GET', undefined, 'none');
  await call(root, 403, 'POST', {}, 'view');
  await call(root, 400, 'POST', { name: 'test.html', scope: 'course', size: 12 });
  for (const [name, prefix] of [
    ['нотний стан.pdf', '%PDF-1.7'],
    ['test.mid', 'MThd\x00\x00\x00\x06'],
    ['song.mp3', 'ID3'],
    ['music.wav', 'RIFF0000WAVE'],
    ['demo.dxf', '0\nSECTION'],
    ['bad.pdf', 'wrong'],
  ]) {
    const data = Buffer.alloc(name.endsWith('.wav') ? chunkSize + 375 : 96);
    data.write(prefix);
    const { id } = await (await call(root, 200, 'POST', { name, scope: 'course', size: data.length })).json();
    const path = root + '/' + id;
    await call(path, 404);
    await call(path + '/3', 409, 'PUT', data.subarray(0, chunkSize));
    if (name === 'bad.pdf') {
      await call(path + '/0', 415, 'PUT', data);
      await call(path, 204, 'DELETE');
      continue;
    }
    for (let i = 0; i < data.length; i += chunkSize)
      await call(path + '/' + i, 200, 'PUT', data.subarray(i, i + chunkSize));
    await call(path.replace('demo', 'other'), 404);
    await call(path + '/share', 403, 'POST', { enabled: true }, 'edit');
    await call(path + '/share', 204, 'POST', { enabled: true });
    const list = await (await call(root, 200)).json(),
      publicPath = '/api/course-materials/shared/' + list[0].token;
    assert.ok(list[0].token);
    const res = await call(publicPath + '?download=1', 200, 'GET', undefined, '');
    assert.match(res.headers.get('content-disposition') || '', /^attachment/);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), data);
    if (name.endsWith('.wav')) {
      const range = await fetch(base + publicPath, { headers: { Range: 'bytes=1048574-1048582' } });
      assert.equal(range.status, 206);
      assert.deepEqual(Buffer.from(await range.arrayBuffer()), data.subarray(1048574, 1048583));
      assert.equal((await fetch(base + publicPath, { headers: { Range: 'bytes=2000000-' } })).status, 416);
    }
    await call(path + '/share', 204, 'POST', { enabled: false });
    await call(publicPath, 404, 'GET', undefined, '');
    await call(path, 204, 'DELETE');
    assert.equal((db.prepare('SELECT COUNT(*) n FROM course_chunks').get() as any).n, 0);
  }
  console.log('Course file permissions, upload chunks, integrity, link revocation and cleanup OK');
} finally {
  server.close();
  db.close();
}
