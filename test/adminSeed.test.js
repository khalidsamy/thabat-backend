/**
 * The seeding script's guards. Nothing here reaches a database: every test that
 * matters is a refusal that happens before the first write.
 */
const test = require('node:test');
const assert = require('node:assert');

process.env.ADMIN_SECRET = 'test-admin-secret-that-is-long-enough-32';

const { seedAdmin, validatePassphrase, validateUsername, MIN_PASSPHRASE } = require('../src/admin/seed');
const AdminIdentity = require('../src/models/AdminIdentity.model');

test('a passphrase has to be long, varied and free of edge spaces', () => {
  assert.equal(validatePassphrase('short').ok, false);
  assert.equal(validatePassphrase('a'.repeat(MIN_PASSPHRASE + 5)).ok, false, 'one repeated character');
  assert.equal(validatePassphrase(` ${'correct horse battery staple'.repeat(2)}`).ok, false, 'leading space');
  assert.equal(validatePassphrase('correct horse battery staple').ok, true);
});

test('a username is lower case, short and boring', () => {
  assert.equal(validateUsername('Owner').ok, true);
  assert.equal(validateUsername('Owner').username, 'owner');
  assert.equal(validateUsername('ab').ok, false);
  assert.equal(validateUsername('has space').ok, false);
  assert.equal(validateUsername('owner@example.com').ok, false);
});

test('nothing is created without the typed confirmation', async () => {
  await assert.rejects(
    () => seedAdmin({ username: 'owner', passphrase: 'correct horse battery staple', confirmation: 'create' }),
    /Type CREATE to confirm/,
  );

  await assert.rejects(
    () => seedAdmin({ username: 'owner', passphrase: 'correct horse battery staple' }),
    /Type CREATE to confirm/,
  );
});

test('a weak passphrase is refused before anything is written', async () => {
  await assert.rejects(
    () => seedAdmin({ username: 'owner', passphrase: 'short', confirmation: 'CREATE' }),
    /too-short/,
  );
});

test('an existing identity is never overwritten', async () => {
  const original = AdminIdentity.estimatedDocumentCount;
  AdminIdentity.estimatedDocumentCount = async () => 1;

  try {
    await assert.rejects(
      () => seedAdmin({ username: 'owner', passphrase: 'correct horse battery staple', confirmation: 'CREATE' }),
      /already exists/,
    );
  } finally {
    AdminIdentity.estimatedDocumentCount = original;
  }
});
