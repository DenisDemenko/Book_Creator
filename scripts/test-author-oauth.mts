import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
const dir = mkdtempSync(join(tmpdir(), 'mcp-oauth-'));
process.env.DATA_DIR = dir;
process.env.DATABASE_PATH = join(dir, 'studio.db');
const db = await import('../server/db');
const { registerAuthorMcp } = await import('../server/external/authorMcp');
const { client, callback, origin, resource, scope, issuer, hash, random } =
  await import('../server/external/authorOAuthStore');
const { attachPrincipal } = await import('../server/auth');
const { saveUser, createSession } = await import('../server/store');
const { getBook } = await import('../server/bookStore');
const { samples } = await import('../src/utils/authorMcpCheck');
assert.ok(await db.initDb());
const app = express();
app.use(express.json(), attachPrincipal);
registerAuthorMcp(app);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const addr = server.address();
assert.ok(addr && typeof addr === 'object');
const root = 'http://127.0.0.1:' + addr.port;
const base = root + '/api/author-mcp/oauth';
const mcp = root + '/api/external/v1/mcp';
const realFetch = globalThis.fetch;
let valid = false;
globalThis.fetch = async (input, init) => {
  if (String(input) === client) {
    assert.equal(init?.redirect, 'error');
    return Response.json({
      client_id: client,
      redirect_uris: [valid ? callback : 'https://example.invalid'],
      token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
    });
  }
  assert.ok(String(input).startsWith(root + '/'));
  return realFetch(input, init);
};
const cookie = (id = 'admin') => ({ cookie: 'nova_session=test-' + id });
const managed = (id = 'admin') => ({ ...cookie(id), 'X-Studio-MCP': '1' });
const verifier = random();
const request = {
  client_id: client,
  redirect_uri: callback,
  resource,
  scope,
  state: 'test & abc',
  code_challenge: hash(verifier),
  code_challenge_method: 'S256',
  response_type: 'code',
};
const auth = (params = {}, id = 'admin') =>
  fetch(base + '/authorize?' + new URLSearchParams({ ...request, ...params }), {
    headers: id ? cookie(id) : {},
    redirect: 'manual',
  });
const dest = (r: Response) => {
  assert.equal(r.status, 303);
  return new URL(r.headers.get('location')!);
};
const ticket = async (r: Response) => {
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  const html = await r.text();
  assert.match(html, /ChatGPT/);
  assert.match(html, /admin@example.test/);
  return html.match(/name="ticket" value="([\w-]+)"/)![1];
};
const decision = (ticket: string, choice = 'allow', id = 'admin', site = origin) =>
  fetch(base + '/decision', {
    method: 'POST',
    redirect: 'manual',
    headers: { ...cookie(id), origin: site },
    body: new URLSearchParams({ ticket, decision: choice }),
  });
async function authorize() {
  const t = await ticket(await auth());
  const url = dest(await decision(t));
  assert.equal(url.origin + url.pathname, callback);
  assert.equal(url.searchParams.get('iss'), issuer);
  assert.equal(url.searchParams.get('state'), request.state);
  assert.equal((await decision(t)).status, 400);
  const code = url.searchParams.get('code');
  assert.ok(code);
  return code;
}
const token = (args: Record<string, string>, path = '/token') =>
  fetch(base + path, { method: 'POST', body: new URLSearchParams({ client_id: client, resource, ...args }) });
const swap = (code: string, params = {}) =>
  token({
    grant_type: 'authorization_code',
    redirect_uri: callback,
    code,
    code_verifier: verifier,
    ...params,
  });
const refresh = (refresh_token: string) => token({ grant_type: 'refresh_token', refresh_token });
const rpc = (access: string, method = 'tools/list', params = {}) =>
  fetch(mcp, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(access ? { authorization: 'Bearer ' + access } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
const keys = async (id = 'admin') =>
  (await fetch(root + '/api/author-mcp/keys', { headers: managed(id) })).json();
try {
  for (const role of ['admin', 'writer', 'reader'] as const) {
    const createdAt = new Date().toISOString();
    await saveUser({ id: role, email: role + '@example.test', name: role, role, createdAt });
    await createSession({
      token: 'test-' + role,
      userId: role,
      createdAt,
      expiresAt: new Date(Date.now() + 600000).toISOString(),
    });
  }
  const unauthorized = await rpc('');
  assert.equal(unauthorized.status, 401);
  assert.ok(unauthorized.headers.get('www-authenticate')?.includes('resource_metadata='));
  const prm = await (await fetch(root + '/.well-known/oauth-protected-resource')).json();
  assert.equal(prm.resource, resource);
  assert.deepEqual(prm.authorization_servers, [issuer]);
  const meta = await (await fetch(root + '/.well-known/oauth-authorization-server')).json();
  assert.equal(meta.issuer, issuer);
  assert.equal(meta.client_id_metadata_document_supported, true);
  assert.deepEqual(meta.code_challenge_methods_supported, ['S256']);
  assert.equal(dest(await auth()).searchParams.get('error'), 'temporarily_unavailable');
  valid = true;
  for (const p of [
    { client_id: 'https://example.invalid/client.json' },
    { redirect_uri: callback + 'x' },
    { state: '' },
  ])
    assert.equal((await auth(p)).status, 400);
  for (const p of [
    { resource: origin },
    { scope: 'publish' },
    { code_challenge_method: 'plain' },
    { response_type: 'token' },
  ])
    assert.ok(dest(await auth(p)).searchParams.has('error'));
  assert.equal(dest(await auth({}, 'reader')).searchParams.get('error'), 'access_denied');
  const guest = dest(await auth({}, '')).hash.split('=')[1];
  const resume = () => fetch(base + '/continue?ticket=' + guest, { headers: cookie() });
  const pending = await ticket(await resume());
  assert.equal((await resume()).status, 400);
  assert.equal((await decision(pending, 'allow', 'writer')).status, 400);
  assert.equal((await decision(pending, 'allow', 'admin', 'https://example.invalid')).status, 400);
  const denied = dest(await decision(pending, 'deny'));
  assert.equal(denied.searchParams.get('error'), 'access_denied');
  assert.equal(denied.searchParams.get('iss'), issuer);
  assert.equal((await keys()).connections.length, 0);
  console.log('PASS discovery, client pin, audience, login continuity, CSRF, denial, account and role');
  const code = await authorize();
  for (const p of [
    { code_verifier: random() },
    { redirect_uri: callback + 'x' },
    { resource: 'wrong' },
    { scope: 'publish' },
    { client_id: 'wrong' },
  ])
    assert.equal((await swap(code, p)).status, 400);
  const pair = await Promise.all([swap(code), swap(code)]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 400]);
  const result = await pair.find((r) => r.ok)!.json();
  assert.equal(result.scope, scope);
  assert.equal(result.expires_in, 900);
  const list = await (await rpc(result.access_token)).json();
  assert.equal(list.result.tools.length, 3);
  assert.equal(list.result.tools[0].securitySchemes[0].scopes[0], scope);
  assert.equal((await rpc(result.refresh_token)).status, 401);
  const call = (save: boolean) =>
    rpc(result.access_token, 'tools/call', {
      name: 'create_book',
      arguments: { ...samples.create_book, requestId: 'oauth-fixture', save },
    });
  assert.equal((await (await call(false)).json()).result.structuredContent.status, 'preview');
  const work = (await (await call(true)).json()).result.structuredContent;
  assert.equal((await getBook(work.id))!.ownerId, 'admin');
  assert.equal((await (await call(true)).json()).result.structuredContent.id, work.id);
  console.log('PASS single-use PKCE exchange, tool scope, private draft and replay');
  const row = (await keys()).connections[0];
  assert.ok(row);
  assert.equal((await keys('writer')).connections.length, 0);
  const sql = db.getDb()!;
  const stored = JSON.stringify(sql.prepare('SELECT * FROM author_oauth').all());
  for (const secret of [code, result.access_token, result.refresh_token]) assert.ok(!stored.includes(secret));
  sql.prepare('UPDATE author_oauth SET access_until=0').run();
  assert.equal((await rpc(result.access_token)).status, 401);
  const next = await (await refresh(result.refresh_token)).json();
  assert.equal((await rpc(next.access_token)).status, 200);
  assert.equal((await refresh(result.refresh_token)).status, 400);
  assert.equal((await rpc(next.access_token)).status, 401);
  const grant = await (await swap(await authorize())).json();
  const id = (await keys()).connections[0].id;
  for (const user of ['writer', 'admin']) {
    assert.equal(
      (await fetch(base + '/connections/' + id, { method: 'DELETE', headers: managed(user) })).status,
      204,
    );
    assert.equal((await rpc(grant.access_token)).status, user === 'writer' ? 200 : 401);
  }
  assert.equal((await refresh(grant.refresh_token)).status, 400);
  assert.ok(await getBook(work.id));
  const last = await (await swap(await authorize())).json();
  assert.ok((await token({ token: last.refresh_token }, '/revoke')).ok);
  assert.equal((await rpc(last.access_token)).status, 401);
  console.log(
    'PASS no plaintext secrets, expiry, rotation, reuse revocation, owner disconnect and retained draft',
  );
} finally {
  globalThis.fetch = realFetch;
  server.close();
  server.closeAllConnections();
  db.closeDb();
  rmSync(dir, { recursive: true, force: true });
}
