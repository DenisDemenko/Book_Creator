import { requestKeys } from '../src/utils/authorMcpKeys';
import { runMcpCheck, sampleKeys, samples } from '../src/utils/authorMcpCheck';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import { markerStringToTiptapDoc } from '../src/utils/manuscriptDoc';

const dir = mkdtempSync(join(tmpdir(), 'studio-author-mcp-'));
process.env.DATA_DIR = dir;
process.env.DATABASE_PATH = join(dir, 'studio.db');
const db = await import('../server/db');
const store = await import('../server/store');
const { getBook, listBooks } = await import('../server/bookStore');
const { getCourse, listCoursesForOwner } = await import('../server/courseStore');
const { attachPrincipal } = await import('../server/auth');
const { registerAuthorMcp } = await import('../server/external/authorMcp');
const { registerExternalApiRoutes } = await import('../server/external/externalApiRoutes');
const { createToken } = await import('../server/external/externalApiStore');
assert.ok(await db.initDb(), db.unavailableMessage());
const app = express();
app.use(['/api/external/v1/mcp', '/studio/api/external/v1/mcp'], express.json({ limit: '512kb' }));
app.use(express.json({ limit: '2mb' }), attachPrincipal);
const synced: string[] = [];
registerAuthorMcp(app, { book: (s) => synced.push(s.id), course: (id) => synced.push(id) });
registerExternalApiRoutes(app, {
  recognize: async () => {
    throw Error('Unexpected AI call');
  },
});
app.use((e: { status?: number }, _req: express.Request, res: express.Response, _next: express.NextFunction) =>
  res.status(e.status || 500).end(),
);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const addr = server.address();
assert.ok(addr && typeof addr === 'object');
const root = 'http://127.0.0.1:' + addr.port;
const url = root + '/api/external/v1/mcp';
const keys = root + '/api/author-mcp/keys';
const session = (u: string) => ({ 'X-Studio-MCP': '1', cookie: 'nova_session=s-' + u });
const bearer = (token: string) => ({ Authorization: 'Bearer ' + token });
const rpc = (token: string, method: string, params = {}, headers = {}, id: number | undefined = 1) =>
  fetch(url, {
    method: 'POST',
    headers: { ...bearer(token), 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ jsonrpc: '2.0', method, params, id: id === 0 ? undefined : id }),
  });
const call = async (token: string, name: string, args: object) =>
  (await rpc(token, 'tools/call', { name, arguments: args })).json();
const book = {
  requestId: 'book-1234',
  title: 'Стежки Боржави',
  world: { name: 'Карпати', description: 'Гори' },
  characters: [{ name: 'Лада', biography: 'Мандрівниця' }],
  locations: [{ name: 'Стій', description: 'Вершина' }],
  chapters: [
    {
      title: 'Підйом',
      sections: [
        {
          title: 'Ранок',
          scene: { location: 'Стій', cast: ['Лада'], summary: 'Сходить сонце.' },
          blocks: [
            { type: 'heading', text: 'На горі' },
            { type: 'paragraph', text: 'Лада пішла вгору.' },
            {
              type: 'table',
              rows: [
                ['Місце', 'Час'],
                ['Стій', '08:00'],
              ],
            },
            { type: 'list', items: ['Вода', 'Рюкзак'] },
            { type: 'divider' },
            { type: 'quote', text: 'Гори кличуть.' },
            { type: 'footnote', term: 'Стій', text: 'Назва вершини.' },
            { type: 'qr', title: 'Studio', url: 'https://www.fusionlab.in.ua/studio/' },
          ],
        },
      ],
    },
    {
      title: 'Шлях додому',
      sections: [{ title: 'Вечір', blocks: [{ type: 'paragraph', text: 'Над селом сяяли зорі.' }] }],
    },
  ],
};
const instruction = {
  requestId: 'instruct-1',
  save: true,
  title: 'Стіл',
  docType: 'assembly',
  description: 'Монтаж',
  materials: [{ name: 'Стільниця', qty: '1', code: 'S1' }],
  tools: ['Ключ'],
  warnings: ['Перевірте опори.'],
  steps: [{ title: 'Огляд', description: 'Огляньте деталі.', successCriterion: 'Повний набір' }],
  finalChecks: ['Стійкість'],
  troubleshooting: [{ issue: 'Хитається', cause: 'Нерівна підлога', action: 'Вирівняти' }],
  warranty: { period: 'Згідно з договором' },
  knowledgeBase: [{ title: 'Каталог', link: 'https://www.fusionlab.in.ua/' }],
};
const course = {
  requestId: 'course-01',
  save: true,
  title: 'Моделювання',
  skills: [{ name: 'Ескіз', level: 'base', whyItMatters: 'Визначає геометрію' }],
  modules: [
    {
      title: 'Основи',
      skillNames: ['Ескіз'],
      lessons: [
        {
          title: 'Розмір',
          goal: 'Задати розмір',
          description: 'Коло',
          videoUrl: 'https://vimeo.com/12345678',
          assignment: {
            title: 'Створити коло',
            brief: 'Діаметр 10 мм',
            deliverable: 'Файл',
            acceptanceCriteria: ['Ø10'],
          },
        },
      ],
    },
  ],
};
try {
  const createdAt = new Date().toISOString();
  for (const role of ['admin', 'writer', 'teacher', 'reader'] as const) {
    await store.saveUser({ id: role, email: role + '@example.test', name: role, role, createdAt });
    await store.createSession({
      token: 's-' + role,
      userId: role,
      createdAt,
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    });
  }
  const issue = (role: string) => fetch(keys, { method: 'POST', headers: session(role) });
  assert.equal((await fetch(keys, { method: 'POST' })).status, 401);
  assert.equal((await issue('reader')).status, 403);
  assert.equal(
    (await fetch(keys, { method: 'POST', headers: { cookie: 'nova_session=s-admin' } })).status,
    403,
  );
  async function mint(role: string) {
    const r = await issue(role);
    assert.equal(r.status, 201);
    return r.json();
  }
  const { token, record } = await mint('admin');
  const writer = (await mint('writer')).token,
    teacher = (await mint('teacher')).token;
  assert.ok(!(await (await fetch(keys, { headers: session('admin') })).text()).includes(token));
  assert.equal((await rpc('bad', 'ping', {}, session('admin'))).status, 401);
  assert.equal((await rpc(token, 'ping', {}, { Origin: 'https://foreign.example' })).status, 403);
  assert.equal((await rpc(token, 'ping', {}, { 'MCP-Protocol-Version': 'bad' })).status, 400);
  assert.equal((await fetch(url)).status, 405);
  assert.equal((await rpc(token, 'tools/call', { arguments: { title: 'z'.repeat(524289) } })).status, 413);
  for (const path of ['books', 'me', 'photo-drafts']) {
    const res = await fetch(root + '/api/external/v1/' + path, { headers: bearer(token) });
    assert.ok(res.status === 403 || res.status === 404);
  }
  for (const scope of [null, 'photo-drafts'] as const) {
    const other = await createToken({ userId: 'admin', name: 'old', scope });
    assert.equal((await rpc(other.token, 'tools/list')).status, 403);
  }
  const init = await (await rpc(token, 'initialize', { protocolVersion: '2025-11-25' })).json();
  assert.equal(init.result.protocolVersion, '2025-11-25');
  assert.equal((await rpc(token, 'notifications/initialized', {}, {}, 0)).status, 202);
  const available = async (t: string) =>
    (await (await rpc(t, 'tools/list')).json()).result.tools.map((x: { name: string }) => x.name);
  assert.deepEqual(await available(writer), ['create_book', 'create_instruction']);
  assert.deepEqual(await available(teacher), ['create_course']);
  assert.equal((await available(token)).length, 3);
  assert.equal((await call(writer, 'create_course', course)).error.code, -32602);
  assert.equal((await call(teacher, 'create_book', book)).error.code, -32602);
  console.log('PASS authorization, restricted tokens, MCP negotiation and role-specific tools');
  for (const bad of [
    { ownerId: 'writer' },
    { status: 'published' },
    { title: '[AI-DRAFT]' },
    { chapters: [] },
    { characters: [] },
  ]) {
    assert.equal((await call(token, 'create_book', { ...book, ...bad, save: true })).result.isError, true);
  }
  assert.equal((await call(token, 'create_book', book)).result.structuredContent.status, 'preview');
  assert.equal((await listBooks('admin')).length, 0);
  const { saveAsset } = await import('../server/media/mediaLibraryStore');
  const file = await saveAsset({
    ownerId: 'admin',
    kind: 'upload',
    filename: 'test.png',
    mimeType: 'image/png',
    bytes: Buffer.from('PNG'),
  });
  const clip = await saveAsset({
    ownerId: 'admin',
    kind: 'video',
    filename: 'test.mp4',
    mimeType: 'video/mp4',
    bytes: Buffer.from('MP4'),
  });
  const media = {
    ...book,
    requestId: 'media-001',
    save: true,
    chapters: [
      {
        title: 'Медіа',
        sections: [
          {
            title: 'Кадр',
            blocks: [
              { type: 'image', assetId: file.id, caption: 'Стій' },
              { type: 'videoQr', assetId: clip.id, title: 'Відео' },
            ],
          },
        ],
      },
    ],
  };
  assert.equal((await call(writer, 'create_book', media)).result.isError, true);
  const preview = await call(token, 'create_book', media);
  const mediaBook = (await getBook(preview.result.structuredContent.id))!
    .book as unknown as import('../src/types').Book;
  assert.equal(mediaBook.illustrations![0].url, file.url);
  assert.equal(mediaBook.qrTags![0].payload, clip.url);
  assert.ok(
    JSON.stringify(markerStringToTiptapDoc(mediaBook.chapters[0].sections[0].content)).includes(
      'wrappedImage',
    ),
  );
  assert.equal(
    (
      await call(token, 'create_book', {
        ...media,
        save: false,
        chapters: [
          {
            title: 'X',
            sections: [{ title: 'Y', blocks: [{ type: 'image', assetId: clip.id, caption: 'Z' }] }],
          },
        ],
      })
    ).result.isError,
    true,
  );
  console.log('PASS owned media, wrong type and another owner');
  const create = () => call(token, 'create_book', { ...book, save: true });
  const results = await Promise.all([create(), create(), create()]);
  const ids = results.map((x) => x.result.structuredContent.id);
  assert.equal(new Set(ids).size, 1);
  assert.equal(results.filter((x) => !x.result.structuredContent.replayed).length, 1);
  assert.equal((await listBooks('admin')).length, 2);
  assert.equal(
    (await call(token, 'create_book', { ...book, title: 'Інша назва', save: true })).result.isError,
    true,
  );
  const saved = await getBook(ids[0]);
  assert.equal(saved?.ownerId, 'admin');
  const b = saved!.book as unknown as import('../src/types').Book;
  assert.equal(b.status, 'draft');
  assert.equal(b.chapters.length, 2);
  const section = b.chapters[0].sections[0];
  assert.equal(section.scene?.characters[0].characterId, b.characters[0].id);
  assert.equal(b.footnotes?.[0].sectionId, section.id);
  assert.equal(b.qrTags?.length, 1);
  const parsed = JSON.stringify(markerStringToTiptapDoc(section.content));
  for (const kind of ['aiDraft', 'heading', 'table', 'sceneDivider', 'blockquote', 'Лада'])
    assert.ok(parsed.includes(kind), kind);
  const second = await call(writer, 'create_book', { ...book, save: true });
  assert.notEqual(second.result.structuredContent.id, ids[0]);
  assert.equal((await listBooks('writer')).length, 1);
  console.log('PASS preview, malformed input, concurrent retries, isolation, native editor blocks');
  const ins = (await call(writer, 'create_instruction', instruction)).result.structuredContent;
  assert.equal(ins.outline[0].sections.length, 9);
  const manual = (await getBook(ins.id))!.book;
  assert.equal((manual.instructionOrigin as { docType: string }).docType, 'assembly');
  assert.ok(JSON.stringify(manual).includes('S1'));
  const c = (await call(teacher, 'create_course', course)).result.structuredContent;
  assert.equal((await call(teacher, 'create_course', course)).result.structuredContent.id, c.id);
  const stored = getCourse(c.id)!;
  assert.equal(stored.ownerId, 'teacher');
  assert.equal(stored.status, 'draft');
  assert.equal(stored.modules[0].skillIds[0], stored.skills[0].id);
  assert.deepEqual(stored.modules[0].lessons[0].assignment?.acceptanceCriteria, ['Ø10']);
  assert.equal(listCoursesForOwner('teacher').length, 1);
  assert.equal(synced.length, 5);
  console.log('PASS nine instruction sections, lessons, skills, assignments and sync callbacks');
  // The test panel exercises the actual JSON-RPC protocol with a matching login.
  const browserHeaders = { ...session('admin'), Origin: 'https://www.fusionlab.in.ua' };
  assert.equal((await rpc(token, 'ping', {}, { 'X-Studio-MCP': '1' })).status, 401);
  assert.equal(
    (
      await rpc(
        writer,
        'tools/call',
        { name: 'create_book', arguments: { ...book, requestId: 'wrong-owner', save: true } },
        browserHeaders,
      )
    ).status,
    403,
  );
  assert.equal((await listBooks('writer')).length, 2);
  const realFetch = globalThis.fetch;
  const calls: string[] = [];
  let cookie = 's-admin';
  globalThis.fetch = async (target, init) => {
    assert.equal(target, '/api/external/v1/mcp');
    assert.equal(init?.credentials, 'same-origin');
    assert.equal(init?.redirect, 'error');
    const h = new Headers(init?.headers);
    assert.equal(h.get('X-Studio-MCP'), '1');
    h.set('cookie', 'nova_session=' + cookie);
    h.set('Origin', 'https://www.fusionlab.in.ua');
    calls.push(JSON.parse(String(init?.body)).method);
    return realFetch(url, { ...init, headers: h });
  };
  try {
    const signal = new AbortController().signal;
    await assert.rejects(runMcpCheck('bad', 'check', '', signal), /повний ключ/);
    assert.equal(calls.length, 0);
    const before = (await listBooks('admin')).length;
    const beforeCourses = listCoursesForOwner('admin').length;
    const checked = await runMcpCheck('Bearer ' + token, 'check', '', signal);
    assert.deepEqual(checked.tools, sampleKeys);
    assert.deepEqual(calls, ['initialize', 'notifications/initialized', 'tools/list']);
    assert.equal((await listBooks('admin')).length, before);
    assert.equal(listCoursesForOwner('admin').length, beforeCourses);
    await assert.rejects(runMcpCheck(writer, 'check', '', signal), /поточного/);
    cookie = 's-writer';
    await assert.rejects(runMcpCheck(writer, 'create_course', 'mcp-role-test', signal), /ролі/);
    cookie = 's-admin';
    for (const key of sampleKeys) {
      const args = [token, key, 'dashboard-test-' + key, signal] as const;
      const draft = (await runMcpCheck(...args)).draft!;
      assert.equal(draft.replayed, false);
      const retry = (await runMcpCheck(...args)).draft!;
      assert.equal(retry.id, draft.id);
      assert.equal(retry.replayed, true);
      if (key === 'create_course') {
        const c = getCourse(draft.id)!;
        assert.equal(c.ownerId, 'admin');
        assert.equal(c.title, samples[key].title);
        assert.equal(c.modules[0].lessons.length, 2);
        assert.ok(c.modules[0].lessons[1].assignment);
      } else {
        const b = (await getBook(draft.id))!.book as unknown as import('../src/types').Book;
        assert.equal(b.title, samples[key].title);
        if (key === 'create_book') assert.equal(b.chapters.length, 2);
        else {
          assert.equal(b.instructionOrigin?.docType, 'assembly');
          assert.ok(JSON.stringify(b).includes('Установіть опори'));
        }
      }
    }
    assert.equal((await listBooks('admin')).length, before + 2);
    assert.equal(listCoursesForOwner('admin').length, beforeCourses + 1);
    console.log(
      'PASS dashboard MCP handshake, account binding, three verified drafts, retry and role checks',
    );
  } finally {
    globalThis.fetch = realFetch;
  }
  const blocked = await fetch(keys, { method: 'POST', headers: { cookie: 'nova_session=s-admin' } });
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).kind, 'mcp_request_rejected');
  const snapshot = async () => (await fetch(keys, { headers: session('admin') })).json();
  const initial = await snapshot();
  assert.equal(initial.keys.length, 1);
  assert.ok(initial.activeCount > initial.keys.length);
  try {
    globalThis.fetch = (input, init) =>
      !String(input).startsWith('/')
        ? realFetch(input, init)
        : realFetch(root + input, { ...init, headers: { ...init?.headers, cookie: 'nova_session=s-admin' } });
    const second = await requestKeys('POST');
    assert.ok(second.token !== token);
    assert.equal((await rpc(second.token, 'ping')).status, 200);
    assert.equal((await rpc(token, 'ping')).status, 200);
    const current = await requestKeys('GET');
    assert.equal(current.keys.length, 2);
    assert.equal(current.activeCount, initial.activeCount + 1);
    assert.ok(!JSON.stringify(current).includes(second.token));
    for (let i = current.activeCount; i < current.limit; ++i) await mint('admin');
    await assert.rejects(requestKeys('POST'), /ліміту.*HTTP 409/);
    assert.equal((await requestKeys('GET')).activeCount, current.limit);
    await requestKeys('DELETE', second.record.id);
    assert.equal((await rpc(second.token, 'ping')).status, 401);
    await requestKeys('POST');
    assert.equal((await rpc(token, 'ping')).status, 200);
    for (const status of [200, 201, 204, 401, 403, 429, 502, 503]) {
      globalThis.fetch = async () => new Response(status === 200 ? '<html>proxy</html>' : null, { status });
      await assert.rejects(requestKeys('POST'), new RegExp('HTTP ' + status));
    }
    console.log('PASS repeated issuance, original key, shared quota, recovery, empty responses');
  } finally {
    globalThis.fetch = realFetch;
  }
  const revoke = (role: string) =>
    fetch(keys + '/' + record.id, { method: 'DELETE', headers: session(role) });
  assert.equal((await revoke('writer')).status, 404);
  assert.equal((await revoke('admin')).status, 204);
  assert.equal((await rpc(token, 'tools/list')).status, 401);
  console.log('PASS owner-only revocation');
} finally {
  server.close();
  server.closeAllConnections();
  db.closeDb();
  rmSync(dir, { recursive: true, force: true });
}
