/**
 * Creating the one admin identity. This module is the only code in the project
 * that writes an AdminIdentity, and nothing at runtime calls it: it is reached
 * through scripts/seed-admin.mjs, by hand, with the database in reach.
 *
 * It refuses rather than overwrites. If a document already exists it stops, so a
 * second run can never replace the way in or quietly reset the second factor.
 */
const bcrypt = require('bcrypt');

const AdminIdentity = require('../models/AdminIdentity.model');
const { generateSecret, otpauthUrl } = require('./core/totp');
const { generateRecoveryCodes, hashRecoveryCodes } = require('./core/recoveryCodes');
const { seal } = require('./core/crypto');

const MIN_PASSPHRASE = 20;
const CONFIRMATION = 'CREATE';
const BCRYPT_ROUNDS = 12;

/** What a passphrase has to be, in words the script can print. */
const validatePassphrase = (value) => {
  const text = String(value || '');

  if (text.length < MIN_PASSPHRASE) {
    return { ok: false, reason: `too-short: needs at least ${MIN_PASSPHRASE} characters` };
  }
  if (new Set(text).size < 6) {
    return { ok: false, reason: 'too-simple: use more different characters' };
  }
  if (/^\s|\s$/.test(text)) {
    return { ok: false, reason: 'has-space-at-edge: trailing or leading spaces get lost when typing' };
  }

  return { ok: true };
};

const validateUsername = (value) => {
  const text = String(value || '').trim().toLowerCase();

  if (!/^[a-z0-9._-]{3,32}$/.test(text)) {
    return { ok: false, reason: 'username: 3 to 32 characters, letters, digits, dot, dash or underscore' };
  }

  return { ok: true, username: text };
};

/**
 * Write the identity. Returns only what may be shown once: the otpauth link and
 * the recovery codes. The passphrase and the sealed secret never come back.
 */
const seedAdmin = async ({ username, passphrase, confirmation, issuer = 'Thabat' }) => {
  if (String(confirmation || '') !== CONFIRMATION) {
    throw new Error(`Type ${CONFIRMATION} to confirm. Nothing was created.`);
  }

  const name = validateUsername(username);
  if (!name.ok) throw new Error(name.reason);

  const phrase = validatePassphrase(passphrase);
  if (!phrase.ok) throw new Error(phrase.reason);

  const existing = await AdminIdentity.estimatedDocumentCount();
  if (existing > 0) {
    throw new Error('An admin identity already exists. Nothing was overwritten.');
  }

  const secret = generateSecret();
  const recoveryCodes = generateRecoveryCodes();

  await AdminIdentity.create({
    username: name.username,
    passwordHash: await bcrypt.hash(passphrase, BCRYPT_ROUNDS),
    totpSecretSealed: seal(secret),
    recoveryCodes: await hashRecoveryCodes(recoveryCodes),
  });

  return {
    username: name.username,
    otpauth: otpauthUrl({ secret, account: name.username, issuer }),
    secret,
    recoveryCodes,
  };
};

module.exports = {
  seedAdmin,
  validatePassphrase,
  validateUsername,
  MIN_PASSPHRASE,
  CONFIRMATION,
};
