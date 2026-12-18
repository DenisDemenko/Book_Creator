import assert from 'node:assert/strict';
import { googleLogin } from '../src/utils/googleLogin';

const uid = 'test-user';
const success = { user: { id: uid } };
let calls = 0, exchanges = 0;
const options = {
  popup: async () => {
    calls++;
    if (calls === 1) throw { code: 'auth/network-request-failed' };
    return uid;
  },
  currentUid: () => uid,
  exchange: async () => {
    exchanges++;
    if (exchanges === 1) throw new TypeError('network');
    return success;
  },
  describe: () => 'provider error',
};

const pending = googleLogin(options);
assert.equal(calls, 1); // no await before the popup, so Safari sees a user gesture
const first = await pending;
assert.ok('error' in first && first.googleRetry?.step === 'popup');
assert.equal(exchanges, 0);
const second = await googleLogin({ ...options, retry: first.googleRetry });
assert.ok('error' in second && second.googleRetry?.step === 'session');
assert.equal(calls, 2);
assert.equal(exchanges, 1);
for (const currentUid of [() => undefined, () => 'another-user']) {
  const changed = await googleLogin({ ...options, currentUid, retry: second.googleRetry });
  assert.ok('error' in changed && !changed.googleRetry);
}
assert.equal(exchanges, 1);
assert.deepEqual(await googleLogin({ ...options, retry: second.googleRetry }), success);
assert.equal(calls, 2);
assert.equal(exchanges, 2);
for (const code of ['auth/popup-closed-by-user', 'auth/unauthorized-domain', 'auth/user-disabled']) {
  const failed = await googleLogin({ ...options, popup: async () => { throw { code }; } });
  assert.deepEqual(failed, { error: 'provider error' });
}
assert.equal(exchanges, 2);
const rejected = { error: 'explicit refusal' };
assert.deepEqual(await googleLogin({ ...options, exchange: async () => rejected }), rejected);
console.log('PASS Google retry on click, session recovery, identity change, cancellation and explicit refusal');

// A failed Google script load and an explicit Firebase refusal are different.
const scriptFailure = await googleLogin({
  ...options,
  popup: async () => { throw { code: 'auth/internal-error' }; },
});
assert.ok('error' in scriptFailure && scriptFailure.googleRetry?.step === 'popup');
const beforeExpired = calls;
const expired = await googleLogin({
  ...options,
  retry: second.googleRetry,
  exchange: async () => { throw { code: 'auth/user-token-expired' }; },
});
assert.deepEqual(expired, { error: 'provider error' });
assert.equal(calls, beforeExpired);
console.log('PASS Google script failure allows retry, expired credential requires fresh sign-in');
