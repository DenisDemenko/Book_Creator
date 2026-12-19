import { createHash } from 'node:crypto';
import type { Express, Request, Response, RequestHandler } from 'express';
import { z } from 'zod';
import { can, requireAuth } from '../auth';
import { getDb } from '../db';
import { saveBook, type StoredBook } from '../bookStore';
import { createCourse } from '../courseStore';
import { authenticateMcp, registerOAuth, securitySchemes } from './authorOAuth';
import { authorConnections } from './authorOAuthStore';
import { EXTERNAL_LIMITS } from './externalApiRoutes';
import { createToken, listTokens, publicToken, revokeToken } from './externalApiStore';
import { definitions, InputError, prepare, type Tool } from './authorContent';

const endpoint = '/api/external/v1/mcp';
const manage = '/api/author-mcp/keys';
const versions = ['2025-11-25', '2025-06-18', '2025-03-26'];
const SCOPE = 'author-mcp';
type Hooks = { book?: (stored: StoredBook) => unknown; course?: (id: string) => unknown };
type Receipt = { hash: string; draft_id: string };
type Plan = Awaited<ReturnType<typeof prepare>>;
const tools = (Object.keys(definitions) as Tool[]).map((name) => {
  const d = definitions[name];
  const inputSchema = z.toJSONSchema(d.schema, { io: 'input', target: 'draft-7' });
  return {
    name,
    description: d.description + ' save=false для перегляду, save=true для запису.',
    inputSchema,
    securitySchemes,
    _meta: { securitySchemes },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  };
});
async function allowed(req: Request) {
  const user = req.principal;
  if (!user?.id || user.isGuest || ('disabled' in user && user.disabled)) return [];
  const [books, courses] = await Promise.all([
    can(user.role, 'canEditContent'),
    can(user.role, 'canAuthorCourses'),
  ]);
  return tools.filter((t) => (t.name === 'create_course' ? courses : books));
}
function syncAfterCommit(fn: () => unknown) {
  void Promise.resolve()
    .then(fn)
    .catch(() => console.warn('[author-mcp] core sync failed'));
}
async function persist(userId: string, tool: Tool, plan: Plan, hooks: Hooks) {
  const db = getDb();
  if (!db) throw new Error('sqlite required');
  const hash = createHash('sha256')
    .update(tool + '\n' + plan.canonical)
    .digest('hex');
  const receipt = () =>
    db
      .prepare('SELECT hash,draft_id FROM author_mcp_receipts WHERE owner_id=? AND request_id=?')
      .get(userId, plan.requestId) as Receipt | undefined;
  const replay = (row: Receipt) => {
    if (row.hash !== hash)
      throw new InputError('Цей requestId уже використано для іншого вмісту. Вкажіть новий.');
    return { id: row.draft_id, replayed: true };
  };
  const previous = receipt();
  if (previous) return replay(previous);
  // The receipt and the draft commit together, including concurrent retries.
  function record(key: string) {
    const count = db!
      .prepare('SELECT count(*) AS n FROM author_mcp_receipts WHERE owner_id=? AND created_at>?')
      .get(userId, Date.now() - 3600000) as { n: number };
    if (count.n >= 60) throw new InputError('Досягнуто ліміту у 60 нових чернеток за годину.');
    db!
      .prepare(
        'INSERT INTO author_mcp_receipts(owner_id,request_id,hash,draft_id,created_at) VALUES(?,?,?,?,?)',
      )
      .run(userId, plan.requestId, hash, key, Date.now());
  }
  try {
    if ('course' in plan) {
      db.exec('BEGIN IMMEDIATE');
      let course;
      try {
        course = createCourse(userId, plan.course);
        record(course.id);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
      const key = course.id;
      syncAfterCommit(() => hooks.course?.(key));
      return { id: key, replayed: false };
    }
    const stored = await saveBook({
      book: { ...plan.book },
      ownerId: userId,
      onSqlCommit: (s) => record(s.id),
    });
    syncAfterCommit(() => hooks.book?.(stored));
    return { id: stored.id, replayed: false };
  } catch (e) {
    const raced = receipt();
    if (raced) return replay(raced);
    throw e;
  }
}
const guarded =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res) => {
    res.set('Cache-Control', 'no-store');
    void fn(req, res).catch(() => {
      if (!res.headersSent) res.status(503).json({ error: 'Studio тимчасово недоступна.' });
    });
  };

export function registerAuthorMcp(app: Express, hooks: Hooks = {}) {
  getDb()?.exec(`CREATE TABLE IF NOT EXISTS author_mcp_receipts (
    owner_id TEXT NOT NULL, request_id TEXT NOT NULL, hash TEXT NOT NULL, draft_id TEXT NOT NULL,
    created_at INTEGER NOT NULL, PRIMARY KEY(owner_id,request_id));
    CREATE INDEX IF NOT EXISTS author_mcp_time ON author_mcp_receipts(owner_id,created_at);`);
  // Session only. A connector cannot create another key, read a book, or publish.
  const session: RequestHandler = (req, res, next) => {
    if (req.get('X-Studio-MCP') !== '1' || req.get('sec-fetch-site') === 'cross-site') {
      res.set('Cache-Control', 'no-store').status(403).json({
        kind: 'mcp_request_rejected',
        error: 'Відкрийте Studio безпосередньо в браузері й повторіть вхід.',
      });
      return;
    }
    next();
  };
  registerOAuth(app, allowed, session);
  app.get(
    manage,
    requireAuth,
    session,
    guarded(async (req, res) => {
      const active = (await listTokens(req.principal!.id!)).filter((k) => !k.revokedAt);
      const keys = active.filter((k) => k.scope === SCOPE).map(publicToken);
      res.json({
        keys,
        connections: authorConnections(req.principal!.id!),
        tools: (await allowed(req)).map((t) => t.name),
        activeCount: active.length,
        limit: EXTERNAL_LIMITS.maxActiveTokens,
      });
    }),
  );
  app.post(
    manage,
    requireAuth,
    session,
    guarded(async (req, res) => {
      if (!(await allowed(req)).length)
        return res.status(403).json({ error: 'Потрібні права автора або викладача.' });
      if (!getDb())
        return res.status(503).json({
          kind: 'storage_unavailable',
          error: 'Сховище ключів тимчасово недоступне. Спробуйте пізніше.',
        });
      const userId = req.principal!.id!;
      if ((await listTokens(userId)).filter((k) => !k.revokedAt).length >= EXTERNAL_LIMITS.maxActiveTokens)
        return res.status(409).json({ kind: 'key_limit', error: 'Досягнуто ліміту ключів застосунків.' });
      const { token, record } = await createToken({ userId, name: 'Fusion Lab · MCP', scope: SCOPE });
      res.status(201).json({ token, record: publicToken(record) });
    }),
  );
  app.delete(
    manage + '/:id',
    requireAuth,
    session,
    guarded(async (req, res) => {
      const userId = req.principal!.id!,
        key = String(req.params.id);
      const owned = (await listTokens(userId)).some((t) => t.id === key && t.scope === SCOPE && !t.revokedAt);
      res.status(owned && (await revokeToken(key, userId)) ? 204 : 404).end();
    }),
  );

  // Stateless Streamable HTTP, JSON replies only. No browser session as token fallback.
  app.all(
    endpoint,
    (req, res, next) => {
      res.set('Cache-Control', 'no-store');
      // A dashboard check must write only to the browser user's own account.
      // Preserve the session identity before Bearer authentication replaces req.principal.
      if (req.get('X-Studio-MCP') === '1') {
        if (!req.principal?.id || req.principal.isGuest) return void res.status(401).end();
        res.locals.mcpSessionOwner = req.principal.id;
      }
      const origin = req.get('origin');
      if (
        origin &&
        !['https://www.fusionlab.in.ua', 'https://fusionlab.in.ua', 'https://app.fusionlab.in.ua'].includes(
          origin,
        )
      )
        return void res.status(403).end();
      if (req.method !== 'POST') return void res.set('Allow', 'POST').status(405).end();
      if (!req.is('application/json')) return void res.status(415).end();
      if (!req.accepts('application/json')) return void res.status(406).end();
      if (req.get('MCP-Protocol-Version') && !versions.includes(req.get('MCP-Protocol-Version')!))
        return void res.status(400).end();
      if (Number(req.get('content-length')) > 524288) return void res.status(413).end();
      next();
    },
    authenticateMcp,
    guarded(async (req, res) => {
      if (res.locals.mcpSessionOwner && res.locals.mcpSessionOwner !== req.principal?.id)
        return res.status(403).json({ error: 'Ключ не належить поточному автору.' });
      if (req.externalTokenScope !== SCOPE)
        return res.status(403).json({ error: 'Використайте окремий ключ MCP.' });
      const message = req.body;
      const validId = typeof message?.id === 'string' || Number.isSafeInteger(message?.id);
      const reply = (fields: object) =>
        res.json({ jsonrpc: '2.0', id: validId ? message.id : null, ...fields });
      const fail = (code: number, message: string) => reply({ error: { code, message } });
      if (
        !message ||
        message.jsonrpc !== '2.0' ||
        Array.isArray(message) ||
        typeof message.method !== 'string' ||
        ('id' in message && !validId)
      )
        return fail(-32600, 'Invalid Request');
      if (!validId) return res.status(202).end();
      try {
        if (Buffer.byteLength(JSON.stringify(message)) > 524288) return res.status(413).end();
      } catch {
        return fail(-32600, 'Invalid Request');
      }
      const p = message.params;
      switch (message.method) {
        case 'initialize':
          if (typeof p?.protocolVersion !== 'string') return fail(-32602, 'Missing protocolVersion');
          return reply({
            result: {
              protocolVersion: versions.includes(p.protocolVersion) ? p.protocolVersion : versions[0],
              capabilities: { tools: { listChanged: false } },
              serverInfo: { name: 'fusion-lab-book-studio', version: '1.0.0' },
              instructions:
                'Create new private drafts only. Preview unless the user requested saving. Use a unique requestId per draft. Never ask for tokens in chat.',
            },
          });
        case 'ping':
          return reply({ result: {} });
        case 'tools/list':
          return reply({ result: { tools: await allowed(req) } });
        case 'tools/call': {
          const tool = (await allowed(req)).find((t) => t.name === p?.name);
          if (!tool) return fail(-32602, 'Unknown or unavailable tool');
          const user = req.principal!;
          try {
            const plan = await prepare(
              tool.name,
              p.arguments,
              { role: user.role, name: user.name },
              user.id!,
            );
            const result = plan.save
              ? { status: 'draft', ...(await persist(user.id!, tool.name, plan, hooks)) }
              : { status: 'preview' };
            const info = {
              ...result,
              tool: tool.name,
              title: plan.title,
              requestId: plan.requestId,
              outline: plan.outline,
            };
            return reply({
              result: { content: [{ type: 'text', text: JSON.stringify(info) }], structuredContent: info },
            });
          } catch (e) {
            if (e instanceof InputError)
              return reply({ result: { isError: true, content: [{ type: 'text', text: e.message }] } });
            return fail(-32603, 'Studio could not complete this operation. Retry with the same requestId.');
          }
        }
        default:
          return fail(-32601, 'Method not found');
      }
    }),
  );
}
