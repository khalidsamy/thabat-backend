/**
 * The recovery codes: eight, single use, unreadable in the database.
 */
const test = require('node:test');
const assert = require('node:assert');

const {
  generateRecoveryCodes,
  hashRecoveryCodes,
  matchRecoveryCode,
  normalizeRecoveryCode,
  looksLikeRecoveryCode,
  COUNT,
} = require('../src/admin/core/recoveryCodes');

test('eight codes come out, each in two groups of four, all different', () => {
  const codes = generateRecoveryCodes();

  assert.equal(codes.length, COUNT);
  assert.equal(new Set(codes).size, COUNT);

  for (const code of codes) {
    assert.match(code, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  }
});

test('every code is the same shape over many draws', () => {
  // One code in 32 used to come out as "...undefined" because the alphabet has
  // 31 characters and the index was taken modulo 32. Eight codes at seeding
  // would have hit it about once every four times the door was set up.
  for (const code of generateRecoveryCodes(400)) {
    assert.match(code, /^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
  }
});

test('codes avoid the characters people misread', () => {
  const joined = generateRecoveryCodes(40).join('');

  for (const bad of ['0', 'O', '1', 'I', 'L']) {
    assert.equal(joined.includes(bad), false, `found ${bad}`);
  }
});

test('stored codes are hashes, never the code itself', async () => {
  const codes = generateRecoveryCodes(2);
  const entries = await hashRecoveryCodes(codes);

  assert.equal(entries.length, 2);

  for (let index = 0; index < entries.length; index += 1) {
    assert.ok(entries[index].hash.startsWith('$2'));
    assert.equal(entries[index].hash.includes(normalizeRecoveryCode(codes[index])), false);
    assert.equal(entries[index].usedAt, null);
  }
});

test('a typed code matches whether or not the dash and case are right', async () => {
  const codes = generateRecoveryCodes(3);
  const entries = await hashRecoveryCodes(codes);

  const messy = codes[1].toLowerCase().replace('-', ' ');
  assert.equal(await matchRecoveryCode(messy, entries), 1);
});

test('a code that has been used no longer matches', async () => {
  const codes = generateRecoveryCodes(2);
  const entries = await hashRecoveryCodes(codes);

  entries[0].usedAt = new Date();

  assert.equal(await matchRecoveryCode(codes[0], entries), -1);
  assert.equal(await matchRecoveryCode(codes[1], entries), 1);
});

test('a wrong code matches nothing, and a short one is not even tried', async () => {
  const codes = generateRecoveryCodes(2);
  const entries = await hashRecoveryCodes(codes);

  assert.equal(await matchRecoveryCode('ZZZZ-ZZZZ', entries), -1);
  assert.equal(await matchRecoveryCode('123', entries), -1);
  assert.equal(await matchRecoveryCode('', entries), -1);
});

test('the door can tell a recovery code from six digits', () => {
  assert.equal(looksLikeRecoveryCode('ABCD-EFGH'), true);
  assert.equal(looksLikeRecoveryCode('abcdefgh'), true);
  assert.equal(looksLikeRecoveryCode('123456'), false);
  assert.equal(looksLikeRecoveryCode('12345678'), true, 'eight digits is the same length as a code');
  assert.equal(looksLikeRecoveryCode(''), false);
});
