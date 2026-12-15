import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import type { StoredRole } from '../server/store';

const directory = mkdtempSync(join(tmpdir(), 'nova-role-survey-'));
process.env.DATA_DIR = directory;
process.env.DATABASE_PATH = join(directory, 'studio.db');

const db = await import('../server/db');
await db.initDb();
const { normalizeParticipationRoles } = await import('../server/roleChoice');
const store = await import('../server/store');
const { attachPrincipal, registerAuthRoutes, SESSION_COOKIE } = await import('../server/auth');
const { PARTICIPATION_ROLES } = await import('../src/utils/participationRoles');
const { ALL_ROLES } = await import('../src/utils/rbac');

assert.deepEqual(new Set(PARTICIPATION_ROLES), new Set(ALL_ROLES.map((r) => r.id).filter((id) => id !== 'admin')));
assert.deepEqual(normalizeParticipationRoles(['reader', 'writer', 'reader']), ['writer', 'reader']);
for (const invalid of [[], 'writer', ['admin'], ['writer', 'unknown'], [1]]) {
  assert.equal(normalizeParticipationRoles(invalid), null);
}

const now = new Date();
const createUser = async (id: string, role: StoredRole, passwordLogin?: boolean, rolesChosen = false) => {
  const createdAt = '2024-01-01T00:00:00.000Z';
  const user = await store.saveUser({
    id, role, createdAt, email: `${id}@example.test`, name: id,
    ...(rolesChosen ? { roles: ['reader'], rolesChosenAt: createdAt } : {}),
  });
  await store.createSession({
    token: id, userId: id, createdAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + 60_000).toISOString(), passwordLogin,
  });
  return user;
};
const staleUser = await createUser('author', 'writer', true);
await createUser('market', 'reader', true);
await createUser('google', 'writer', false);
await createUser('legacy', 'writer');
await createUser('admin', 'admin', true);
await createUser('completed', 'writer', true, true);

const app = express();
app.use(express.json(), attachPrincipal);
registerAuthRoutes(app);
const server = app.listen(0, '127.0.0.1');
await new Promise<void>((resolve) => server.once('listening', resolve));
const address = server.address();
assert.ok(address && typeof address !== 'string');
const base = `http://127.0.0.1:${address.port}/api/auth`;
async function request(path: string, user?: string, roles?: unknown) {
  const res = await fetch(base+path, {
    method: roles ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json', ...(user ? { Cookie: `${SESSION_COOKIE}=${user}` } : {}) },
    ...(roles ? { body: JSON.stringify({ roles }) } : {}),
  });
  return { status: res.status, data: await res.json() };
}

try {
  assert.equal((await request('/me', 'author')).data.user.roleSurveyRequired, true);
  assert.equal((await request('/me', 'market')).data.user.roleSurveyRequired, true);
  for (const id of ['google', 'legacy', 'admin', 'completed']) {
    assert.equal((await request('/me', id)).data.user.roleSurveyRequired, false, id);
  }
  assert.equal((await request('/roles', undefined, ['writer'])).status, 401);
  for (const id of ['google', 'legacy', 'admin']) {
    assert.equal((await request('/roles', id, ['reader'])).status, 403, id);
  }
  for (const invalid of [[], ['admin'], ['writer', 'unknown']]) {
    assert.equal((await request('/roles', 'author', invalid)).status, 400);
  }

  const results = await Promise.all([
    request('/roles', 'author', ['writer', 'designer']),
    request('/roles', 'author', ['publisher', 'site_manager', 'expert']),
  ]);
  for (const { status, data } of results) {
    assert.equal(status, 200);
    assert.equal(data.user.role, 'writer');
    assert.equal(data.user.rolesChosen, true);
    assert.deepEqual(data.user.roles, results[0].data.user.roles);
  }

  await store.saveUser({ ...staleUser, name: 'Stale profile save' });
  const profile = (await request('/me', 'author')).data.user;
  assert.equal(profile.roleSurveyRequired, false);
  assert.deepEqual(profile.roles, results[0].data.user.roles);
  assert.deepEqual((await request('/roles', 'author', ['reader'])).data.user.roles, profile.roles);
  assert.deepEqual((await request('/roles', 'completed', ['seller'])).data.user.roles, ['reader']);

  const market = await request('/roles', 'market', ['publisher', 'site_manager', 'furniture_designer']);
  assert.equal(market.status, 200);
  assert.equal(market.data.user.role, 'reader');
  assert.equal(market.data.permissions.canEditContent, false);
  console.log('Role survey passed: session detection, all options, one-time save, and unchanged access.');
} finally {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  db.closeDb();
  rmSync(directory, { recursive: true, force: true });
}
