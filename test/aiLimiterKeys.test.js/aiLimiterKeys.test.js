const test = require('node:test');
const assert = require('node:assert');

// The limiter module needs express-rate-limit at load; skip in a checkout that
// has not installed the dependencies, the same way the other limiter test does.
let keys = null;
try {
  keys = require('../src/middleware/authRateLimit');
} catch {
  keys = null;
}

const skip = keys ? false : 'express-rate-limit is not installed in this checkout';

const request = (userId, forwarded) => ({
  ...(userId ? { user: { userId } } : {}),
  headers: forwarded ? { 'x-forwarded-for': forwarded } : {},
  ip: forwarded || '127.0.0.1',
});

test('an AI request is counted against the account, not the address it claims', { skip }, () => {
  const first = keys.authSubject(request('user-1', '203.0.113.1'));
  const second = keys.authSubject(request('user-1', '198.51.100.77'));
  assert.strictEqual(first, 'user:user-1');
  assert.strictEqual(
    second,
    first,
    'a new X-Forwarded-For on the next request must not hand out a fresh AI budget'
  );
});

test('two accounts do not share one budget', { skip }, () => {
  assert.notStrictEqual(
    keys.authSubject(request('user-1', '203.0.113.1')),
    keys.authSubject(request('user-2', '203.0.113.1'))
  );
});

test('an anonymous request still falls back to its address', { skip }, () => {
  assert.match(keys.authSubject(request(null, '203.0.113.5')), /203\.0\.113\.5/);
});
