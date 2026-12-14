/**
 * The core of the door, checked against the standard rather than against itself.
 *
 * The six TOTP values below are the published RFC 6238 test vectors with the
 * SHA-1 key "12345678901234567890". If our implementation agrees with those, an
 * ordinary authenticator app will agree with it too.
 */
const test = require('node:test');
const assert = require('node:assert');

const { totp, verifyTotp, base32Encode, base32Decode, generateSecret, otpauthUrl } = require('../src/admin/core/totp');

const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890', 'ascii'));

test('the RFC 6238 vectors produce the published codes', () => {
  const vectors = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ];

  for (const [seconds, expected] of vectors) {
    assert.equal(totp(RFC_SECRET, seconds * 1000, { digits: 8 }), expected, `at ${seconds}s`);
  }
});

test('base32 survives a round trip and ignores spaces and lower case', () => {
  const bytes = Buffer.from('thabat admin door', 'utf8');
  const encoded = base32Encode(bytes);

  assert.deepEqual(base32Decode(encoded), bytes);
  assert.deepEqual(base32Decode(encoded.toLowerCase().replace(/(.{4})/g, '$1 ')), bytes);
});

test('a generated secret is 32 base32 characters and never repeats', () => {
  const first = generateSecret();
  const second = generateSecret();

  assert.match(first, /^[A-Z2-7]{32}$/);
  assert.notEqual(first, second);
});

test('a correct code is accepted and reports its time step', () => {
  const secret = generateSecret();
  const now = 1_800_000_000_000;
  const code = totp(secret, now);

  const result = verifyTotp(secret, code, { time: now });
  assert.equal(result.valid, true);
  assert.equal(result.step, Math.floor(now / 1000 / 30));
});

test('one step either side is accepted, two steps away is not', () => {
  const secret = generateSecret();
  const now = 1_800_000_000_000;

  assert.equal(verifyTotp(secret, totp(secret, now - 30_000), { time: now }).valid, true);
  assert.equal(verifyTotp(secret, totp(secret, now + 30_000), { time: now }).valid, true);
  assert.equal(verifyTotp(secret, totp(secret, now - 90_000), { time: now }).valid, false);
  assert.equal(verifyTotp(secret, totp(secret, now + 90_000), { time: now }).valid, false);
});

test('a code from another secret is refused', () => {
  const now = 1_800_000_000_000;
  const mine = generateSecret();
  const theirs = generateSecret();

  assert.equal(verifyTotp(mine, totp(theirs, now), { time: now }).valid, false);
});

test('anything that is not six digits is refused without throwing', () => {
  const secret = generateSecret();

  for (const input of ['', '12345', '1234567', 'abcdef', null, undefined]) {
    assert.equal(verifyTotp(secret, input).valid, false, `input ${String(input)}`);
  }
});

test('spaces inside a typed code are ignored, so a copied code still works', () => {
  const secret = generateSecret();
  const now = 1_800_000_000_000;
  const code = totp(secret, now);
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`;

  assert.equal(verifyTotp(secret, spaced, { time: now }).valid, true);
});

test('the otpauth link names the issuer, the account and the algorithm', () => {
  const secret = generateSecret();
  const url = new URL(otpauthUrl({ secret, account: 'owner', issuer: 'Thabat' }));

  assert.equal(url.protocol, 'otpauth:');
  assert.equal(url.searchParams.get('secret'), secret);
  assert.equal(url.searchParams.get('issuer'), 'Thabat');
  assert.equal(url.searchParams.get('digits'), '6');
  assert.equal(url.searchParams.get('period'), '30');
  assert.match(decodeURIComponent(url.pathname), /Thabat:owner/);
});
