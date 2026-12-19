import { createHash, randomBytes } from 'node:crypto';
import { getDb } from '../db';

export const origin = 'https://www.fusionlab.in.ua';
export const resource = origin + '/studio/api/external/v1/mcp';
export const issuer = 'https://bookcreator-production-7304.up.railway.app';
export const client = 'https://chatgpt.com/oauth/client.json';
export const callback = 'https://chatgpt.com/connector_platform_oauth_redirect';
export const scope = 'drafts:create';
export const random = () => randomBytes(32).toString('base64url');
export const hash = (s: string) => createHash('sha256').update(s).digest('base64url');
const lifetime = 900;
const absoluteLifetime = 30 * 86400_000;
type Db = NonNullable<ReturnType<typeof getDb>>;
function db() {
  const d = getDb();
  if (!d) throw new Error('Storage unavailable');
  return d;
}

// Authorization codes are short lived and never stored in the clear.
// The single registered public client, audience and permission are pinned.
export function initOAuth() {
  getDb()?.exec(`
 CREATE TABLE IF NOT EXISTS author_oauth (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL, client TEXT NOT NULL, audience TEXT NOT NULL,
 issuer TEXT NOT NULL, scope TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL,
 code_hash TEXT UNIQUE, challenge TEXT, access_hash TEXT UNIQUE, access_until INTEGER, refresh_hash TEXT UNIQUE);
 CREATE INDEX IF NOT EXISTS author_oauth_owner ON author_oauth(owner,expires);
 CREATE INDEX IF NOT EXISTS author_oauth_expiry ON author_oauth(expires);
 CREATE TABLE IF NOT EXISTS author_oauth_spent (
 digest TEXT PRIMARY KEY, grant_id TEXT NOT NULL REFERENCES author_oauth(id) ON DELETE CASCADE);
 CREATE INDEX IF NOT EXISTS author_oauth_family ON author_oauth_spent(grant_id);`);
}
const binding = 'client=? AND audience=? AND issuer=? AND scope=?';
const values = [client, resource, issuer, scope];

function atomic<T>(fn: (d: Db) => T) {
  const d = db();
  d.exec('BEGIN IMMEDIATE');
  try {
    const outcome = fn(d);
    d.exec('COMMIT');
    return outcome;
  } catch (e) {
    try {
      d.exec('ROLLBACK');
    } catch {}
    throw e;
  }
}
export function issueCode(owner: string, challenge: string) {
  return atomic((d) => {
    const now = Date.now();
    d.prepare('DELETE FROM author_oauth WHERE expires<=?').run(now);
    const count = d.prepare('SELECT COUNT(*) n FROM author_oauth WHERE owner=?').get(owner) as { n: number };
    if (Number(count?.n) >= 10) return null;
    const code = random();
    d.prepare(
      'INSERT INTO author_oauth(id,owner,client,audience,issuer,scope,created,expires,code_hash,challenge) VALUES(?,?,?,?,?,?,?,?,?,?)',
    ).run(random(), owner, ...values, now, now + 90_000, hash(code), challenge);
    return code;
  });
}
export function exchange(secret: string, verifier?: string) {
  return atomic((d) => {
    const now = Date.now();
    const digest = hash(secret);
    const usingCode = verifier !== undefined;
    const column = usingCode ? 'code_hash' : 'refresh_hash';
    const row = d
      .prepare(
        'SELECT id,created,challenge FROM author_oauth WHERE ' + column + '=? AND expires>? AND ' + binding,
      )
      .get(digest, now, ...values) as { id: string; created: number; challenge: string | null } | undefined;
    if (!row) {
      // Rotation replay invalidates the whole connection. Unrelated grants are untouched.
      if (!usingCode)
        d.prepare(
          'DELETE FROM author_oauth WHERE id=(SELECT grant_id FROM author_oauth_spent WHERE digest=?)',
        ).run(digest);
      return null;
    }
    if (usingCode && hash(verifier!) !== row.challenge) return null;
    if (!usingCode)
      d.prepare('INSERT INTO author_oauth_spent(digest,grant_id) VALUES(?,?)').run(digest, row.id);
    const access = 'fla_' + random(),
      refresh = 'flr_' + random();
    const expires = Number(row.created) + absoluteLifetime;
    const seconds = Math.min(lifetime, Math.floor((expires - now) / 1000));
    if (seconds <= 0) return null;
    d.prepare(
      'UPDATE author_oauth SET code_hash=NULL,challenge=NULL,access_hash=?,access_until=?,refresh_hash=?,expires=? WHERE id=?',
    ).run(hash(access), now + seconds * 1000, hash(refresh), expires, row.id);
    return {
      access_token: access,
      token_type: 'Bearer',
      expires_in: seconds,
      refresh_token: refresh,
      scope,
      resource,
    };
  });
}
export function accessOwner(token: string) {
  const now = Date.now();
  return db()
    .prepare(
      'SELECT owner,id FROM author_oauth WHERE access_hash=? AND access_until>? AND expires>? AND ' + binding,
    )
    .get(hash(token), now, now, ...values) as { owner: string; id: string } | undefined;
}
export function authorConnections(owner: string) {
  return (
    getDb()
      ?.prepare(
        'SELECT id,created,expires FROM author_oauth WHERE owner=? AND expires>? AND access_hash IS NOT NULL AND ' +
          binding +
          ' ORDER BY created DESC',
      )
      .all(owner, Date.now(), ...values) ?? []
  );
}
export function disconnect(owner: string, id: string) {
  db().prepare('DELETE FROM author_oauth WHERE id=? AND owner=?').run(id, owner);
}
export function revoke(secret: string) {
  const digest = hash(secret);
  db().prepare('DELETE FROM author_oauth WHERE access_hash=? OR refresh_hash=?').run(digest, digest);
}
