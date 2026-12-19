import express, { type Express, type Request, type RequestHandler, type Response } from 'express';
import { requireAuth, SESSION_COOKIE } from '../auth';
import { findUserById } from '../store';
import { requireExternalToken } from './externalApiRoutes';
import {
  client,
  callback,
  resource,
  origin,
  issuer,
  scope,
  random,
  hash,
  initOAuth,
  issueCode,
  exchange,
  accessOwner,
  disconnect,
  revoke,
} from './authorOAuthStore';

const base = '/api/author-mcp/oauth';
const url = origin + '/studio' + base;
const metadata = '/.well-known/oauth-protected-resource';
const challenge = 'Bearer resource_metadata="' + origin + '/studio' + metadata + '", scope="' + scope + '"';
export const securitySchemes = [{ type: 'oauth2', scopes: [scope] }];
const legacy = requireExternalToken();

// Only this MCP endpoint understands OAuth access tokens. Never grant an API
// session or extend OAuth authority to media, publishing or key administration.
export const authenticateMcp: RequestHandler = async (req, res, next) => {
  const header = req.get('authorization') || '';
  const token = /^Bearer\s+(fla_[A-Za-z0-9_-]{43})$/i.exec(header)?.[1];
  res.set('WWW-Authenticate', challenge);
  if (!token)
    return legacy(req, res, () => {
      res.removeHeader('WWW-Authenticate');
      next();
    });
  try {
    const grant = accessOwner(token);
    const user = grant && (await findUserById(grant.owner));
    if (!grant || !user || user.disabled) {
      res
        .set('WWW-Authenticate', challenge + ', error="invalid_token"')
        .status(401)
        .json({ error: 'invalid_token' });
      return;
    }
    req.principal = { ...user, isGuest: false };
    req.externalTokenId = grant.id;
    req.externalTokenScope = 'author-mcp';
    res.removeHeader('WWW-Authenticate');
    next();
  } catch {
    res.status(503).json({ error: 'temporarily_unavailable' });
  }
};

// A single pinned CIMD URL and callback. Never fetch a URL supplied by a caller.
let cacheUntil = 0,
  inflight: Promise<boolean> | undefined;
async function validateChatGPT() {
  if (cacheUntil > Date.now()) return true;
  if (!inflight)
    inflight = (async () => {
      const response = await fetch(client, { redirect: 'error', signal: AbortSignal.timeout(6000) });
      if (!response.ok) return false;
      const doc = await response.json();
      if (
        doc.client_id !== client ||
        !Array.isArray(doc.redirect_uris) ||
        !doc.redirect_uris.includes(callback) ||
        !Array.isArray(doc.token_endpoint_auth_methods_supported) ||
        !doc.token_endpoint_auth_methods_supported.includes('none')
      )
        return false;
      cacheUntil = Date.now() + 3600_000;
      return true;
    })()
      .catch(() => false)
      .finally(() => {
        inflight = undefined;
      });
  return inflight;
}
type Pending = { state: string; challenge: string; until: number; owner?: string; session?: string };
const pending = new Map<string, Pending>();
function remember(item: Pending) {
  const now = Date.now();
  for (const [key, p] of pending) if (p.until <= now) pending.delete(key);
  if (pending.size >= 1500) return null;
  const nonce = random();
  pending.set(nonce, item);
  return nonce;
}
function sessionHash(req: Request) {
  const cookie = req.headers.cookie
    ?.split(';')
    .map((c) => c.trim())
    .filter((c) => c.startsWith(SESSION_COOKIE + '='))
    .at(-1);
  return cookie ? hash(cookie) : '';
}
function reply(res: Response, state: string, result: { error: string } | { code: string }) {
  const dest = new URL(callback);
  dest.search = new URLSearchParams({ ...result, state, iss: issuer }).toString();
  res.redirect(303, dest.href);
}
function escapeText(v: string) {
  return v.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
function consent(res: Response, nonce: string, account: string, labels: string[]) {
  res.type('html')
    .send(`<!doctype html><html lang="uk"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <title>Підключити ChatGPT · Книга Studio</title>
 <style>body{margin:0;background:#ecf1f0;color:#162b27;font:16px/1.5 system-ui;display:grid;place-items:center;min-height:100svh}main{max-width:27rem;margin:16px;padding:clamp(18px,5vw,36px);background:white;border:1px solid #cfd9da;border-radius:20px;overflow-wrap:anywhere}strong,h1{color:#006248}h1{font-size:1.5rem;line-height:1.2}button{font:inherit;font-weight:600;width:100%;background:#006248;color:white;border:1px solid #006248;border-radius:12px;padding:12px;margin-top:10px}button+button{background:white;color:#006248}small{display:block;color:#36534b}</style>
 <main><strong>Fusion Lab · Книга Studio</strong><h1>Дозволити ChatGPT створювати чернетки?</h1>
 <p>Обліковий запис Studio<br><b>${escapeText(account)}</b></p>
 <p>ChatGPT зможе показувати план та зберігати нові приватні чернетки у вашому кабінеті.</p><ul>${labels.map((l) => '<li>' + l + '</li>').join('')}</ul>
 <p>Читання збережених документів, редагування, видалення та публікація недоступні.</p>
 <small>Доступ діє до 30 днів. Від’єднати ChatGPT можна в панелі MCP у Studio.</small>
 <form method="post" action="${url}/decision"><input type="hidden" name="ticket" value="${nonce}">
 <button name="decision" value="allow">Дозволити створення чернеток</button><button name="decision" value="deny">Відмовити</button></form></main></html>`);
}
type Tools = (req: Request) => Promise<{ name: string }[]>;
export function registerOAuth(app: Express, allowed: Tools, session: RequestHandler) {
  initOAuth();
  app.get([metadata, metadata + '/studio/api/external/v1/mcp'], (_req, res) => {
    res.json({
      resource,
      authorization_servers: [issuer],
      scopes_supported: [scope],
      bearer_methods_supported: ['header'],
      resource_name: 'Fusion Lab Book Studio',
    });
  });
  app.get('/.well-known/oauth-authorization-server', (_req, res) => {
    res.json({
      issuer,
      authorization_endpoint: url + '/authorize',
      token_endpoint: url + '/token',
      revocation_endpoint: url + '/revoke',
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
      scopes_supported: [scope],
    });
  });
  app.use(base, (_req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy':
        "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; style-src 'unsafe-inline'; form-action 'self' https://chatgpt.com",
    });
    next();
  });
  const failure = (res: Response) =>
    res.status(400).send('Запит недійсний або застарів. Почніть підключення ще раз із ChatGPT.');
  const show = async (req: Request, res: Response, item: Pending) => {
    const user = req.principal;
    if (!user?.id || user.isGuest || !sessionHash(req)) return failure(res);
    const names = await allowed(req);
    if (!names.length) return reply(res, item.state, { error: 'access_denied' });
    const ticket = remember({ ...item, owner: user.id, session: sessionHash(req) });
    if (!ticket) return reply(res, item.state, { error: 'temporarily_unavailable' });
    consent(
      res,
      ticket,
      user.email || user.name,
      names.map((t) =>
        t.name === 'create_book' ? 'Книги' : t.name === 'create_instruction' ? 'Інструкції' : 'Курси',
      ),
    );
  };
  app.get(base + '/authorize', async (req, res) => {
    const q = req.query;
    if (
      q.client_id !== client ||
      q.redirect_uri !== callback ||
      typeof q.state !== 'string' ||
      !q.state ||
      q.state.length > 2048
    )
      return void failure(res);
    if (
      q.response_type !== 'code' ||
      q.resource !== resource ||
      q.code_challenge_method !== 'S256' ||
      typeof q.code_challenge !== 'string' ||
      !/^[\w-]{43}$/.test(q.code_challenge)
    )
      return reply(res, q.state, { error: 'invalid_request' });
    if (q.scope !== undefined && q.scope !== scope) return reply(res, q.state, { error: 'invalid_scope' });
    if (!(await validateChatGPT())) return reply(res, q.state, { error: 'temporarily_unavailable' });
    const item = { state: q.state, challenge: q.code_challenge, until: Date.now() + 600_000 };
    if (!req.principal?.id || req.principal.isGuest) {
      const ticket = remember(item);
      if (!ticket) return reply(res, item.state, { error: 'temporarily_unavailable' });
      return res.redirect(303, origin + '/studio/#connect-chatgpt=' + ticket);
    }
    await show(req, res, item).catch(() => reply(res, item.state, { error: 'temporarily_unavailable' }));
  });
  app.get(base + '/cancel', (req, res) => {
    const ticket = String(req.query.ticket || '');
    const item = pending.get(ticket);
    if (!item || item.owner || item.until <= Date.now()) return void failure(res);
    pending.delete(ticket);
    reply(res, item.state, { error: 'access_denied' });
  });
  app.get(base + '/continue', requireAuth, async (req, res) => {
    const ticket = String(req.query.ticket || '');
    const item = pending.get(ticket);
    if (!item || item.owner || item.until <= Date.now()) return void failure(res);
    pending.delete(ticket);
    await show(req, res, item).catch(() => reply(res, item.state, { error: 'temporarily_unavailable' }));
  });
  const form = express.urlencoded({ extended: false, limit: '12kb', parameterLimit: 16 });
  app.post(base + '/decision', requireAuth, form, async (req, res) => {
    const { ticket, decision } = req.body || {};
    const item = pending.get(ticket);
    if (
      !req.is('application/x-www-form-urlencoded') ||
      req.get('origin') !== origin ||
      !item?.owner ||
      item.owner !== req.principal?.id ||
      item.until <= Date.now() ||
      item.session !== sessionHash(req) ||
      !['allow', 'deny'].includes(decision)
    )
      return void failure(res);
    pending.delete(ticket);
    if (decision === 'deny' || !(await allowed(req).catch(() => [])).length)
      return reply(res, item.state, { error: 'access_denied' });
    try {
      const code = issueCode(item.owner, item.challenge);
      return reply(res, item.state, code ? { code } : { error: 'temporarily_unavailable' });
    } catch {
      return reply(res, item.state, { error: 'temporarily_unavailable' });
    }
  });
  app.post([base + '/token', base + '/revoke'], form, (req, res) => {
    const body = req.body || {};
    const fail = (error: string) => res.status(400).json({ error });
    if (
      !req.is('application/x-www-form-urlencoded') ||
      Object.values(body).some((v) => typeof v !== 'string')
    )
      return void fail('invalid_request');
    if (body.client_id !== client || req.get('authorization') || body.client_secret || body.client_assertion)
      return void fail('invalid_client');
    try {
      if (req.path.endsWith('/revoke')) {
        if (!body.token) return void fail('invalid_request');
        revoke(body.token);
        return void res.status(200).end();
      }
      const code = body.grant_type === 'authorization_code';
      if (!code && body.grant_type !== 'refresh_token') return void fail('unsupported_grant_type');
      if ((code || body.resource !== undefined) && body.resource !== resource)
        return void fail('invalid_target');
      if (body.scope !== undefined && body.scope !== scope) return void fail('invalid_scope');
      if (
        code &&
        (body.redirect_uri !== callback ||
          !body.code ||
          !/^[-A-Za-z0-9._~]{43,128}$/.test(body.code_verifier || ''))
      )
        return void fail('invalid_grant');
      if (!code && !/^flr_[\w-]{43}$/.test(body.refresh_token || '')) return void fail('invalid_grant');
      const result = code ? exchange(body.code, body.code_verifier) : exchange(body.refresh_token);
      if (!result) return void fail('invalid_grant');
      res.json(result);
    } catch {
      res.status(503).json({ error: 'temporarily_unavailable' });
    }
  });
  app.delete(base + '/connections/:id', requireAuth, session, (req, res) => {
    try {
      disconnect(req.principal!.id!, String(req.params.id));
      res.status(204).end();
    } catch {
      res.status(503).json({ error: 'temporarily_unavailable' });
    }
  });
}
