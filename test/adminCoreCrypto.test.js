/**
 * Sealing, tickets and the small primitives around them.
 */
const test = require('node:test');
const assert = require('node:assert');

process.env.ADMIN_SECRET = 'test-admin-secret-that-is-long-enough-32';

const { seal, unseal, signTicket, readTicket, safeEqual, sha256Hex, randomToken } = require('../src/admin/core/crypto');

test('a sealed value comes back exactly, and never in the clear', () => {
  const secret = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';
  const sealed = seal(secret);

  assert.notEqual(sealed, secret);
  assert.ok(!sealed.includes(secret));
  assert.equal(unseal(sealed), secret);
});

test('two seals of the same value differ, so equal secrets are not visible', () => {
  const first = seal('same-value');
  const second = seal('same-value');

  assert.notEqual(first, second);
  assert.equal(unseal(first), unseal(second));
});

test('a tampered sealed value is refused rather than half-read', () => {
  const sealed = seal('JBSWY3DPEHPK3PXP');
  const parts = sealed.split('.');
  const flipped = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3].slice(0, -2)}AA`;

  assert.throws(() => unseal(flipped));
  assert.throws(() => unseal('nonsense'));
  assert.throws(() => unseal(''));
});

test('a ticket reads back with its payload, and dies when it expires', () => {
  const ticket = signTicket({ sub: 'abc', purpose: 'admin-login' }, 60);
  const payload = readTicket(ticket);

  assert.equal(payload.sub, 'abc');
  assert.equal(payload.purpose, 'admin-login');

  const expired = signTicket({ sub: 'abc', purpose: 'admin-login' }, -1);
  assert.equal(readTicket(expired), null);
});

test('an edited ticket is refused', () => {
  const ticket = signTicket({ sub: 'abc', purpose: 'admin-login' });
  const [body, mac] = ticket.split('.');
  const otherBody = Buffer.from(JSON.stringify({ sub: 'someone-else', exp: 9999999999 })).toString('base64url');

  assert.equal(readTicket(`${otherBody}.${mac}`), null);
  assert.equal(readTicket(body), null);
  assert.equal(readTicket(''), null);
});

test('a ticket signed with a different secret is refused', () => {
  const ticket = signTicket({ sub: 'abc' });
  process.env.ADMIN_SECRET = 'another-admin-secret-that-is-also-32-chars';

  assert.equal(readTicket(ticket), null);

  process.env.ADMIN_SECRET = 'test-admin-secret-that-is-long-enough-32';
});

test('a short ADMIN_SECRET is refused instead of quietly used', () => {
  const previous = process.env.ADMIN_SECRET;
  process.env.ADMIN_SECRET = 'too-short';

  assert.throws(() => seal('x'));

  process.env.ADMIN_SECRET = previous;
});

test('comparison is length-safe and value-exact', () => {
  assert.equal(safeEqual('abc', 'abc'), true);
  assert.equal(safeEqual('abc', 'abd'), false);
  assert.equal(safeEqual('abc', 'abcd'), false);
});

test('tokens and hashes are the shape the door expects', () => {
  const token = randomToken();

  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(sha256Hex('x').length, 64);
  assert.notEqual(randomToken(), randomToken());
});
