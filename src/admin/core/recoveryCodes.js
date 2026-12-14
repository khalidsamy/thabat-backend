/**
 * The way back in when the phone with the authenticator app is gone.
 *
 * Eight codes, generated once at seeding, shown once, and stored only as
 * bcrypt hashes. Each one works once. They are the only recovery path on
 * purpose: no email, no reset link, no support route. If all eight are lost the
 * owner re-seeds the door, which needs database access and therefore him.
 */
const bcrypt = require('bcrypt');

// No 0/O, 1/I/L: a code that has to be typed off a piece of paper should not
// have characters that can be misread. That leaves 31 characters, not 32, which
// is why the arithmetic below is derived from the length instead of assuming a
// power of two. Assuming 32 produced one broken code in every 32: the alphabet
// ran out at the last index and the code read "MGMundefined".
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const ALPHABET_LIMIT = 256 - (256 % ALPHABET.length);
const CODE_LENGTH = 8;
const COUNT = 8;
const BCRYPT_ROUNDS = 10;

const crypto = require('crypto');

const generateRecoveryCodes = (count = COUNT) => {
  const codes = [];

  for (let index = 0; index < count; index += 1) {
    let code = '';
    while (code.length < CODE_LENGTH) {
      const byte = crypto.randomBytes(1)[0];
      // Only whole multiples of the alphabet length are accepted, so the last
      // characters are not favoured and no index can fall outside the alphabet.
      if (byte < ALPHABET_LIMIT) code += ALPHABET[byte % ALPHABET.length];
    }
    codes.push(`${code.slice(0, 4)}-${code.slice(4)}`);
  }

  return codes;
};

/** Whatever he types, compared in one shape: upper case, letters and digits only. */
const normalizeRecoveryCode = (input) =>
  String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Hashes for storage. bcrypt, because these are short enough to guess offline. */
const hashRecoveryCodes = async (codes) =>
  Promise.all(codes.map(async (code) => ({
    hash: await bcrypt.hash(normalizeRecoveryCode(code), BCRYPT_ROUNDS),
    usedAt: null,
  })));

/**
 * Find the entry a typed code belongs to, if any. Returns the index so the
 * caller can mark exactly that one used.
 */
const matchRecoveryCode = async (typed, entries = []) => {
  const normalized = normalizeRecoveryCode(typed);
  if (normalized.length !== CODE_LENGTH) return -1;

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (!entry || entry.usedAt) continue;
    if (await bcrypt.compare(normalized, entry.hash)) return index;
  }

  return -1;
};

/** True when the input looks like a recovery code rather than six digits. */
const looksLikeRecoveryCode = (input) => normalizeRecoveryCode(input).length === CODE_LENGTH;

module.exports = {
  generateRecoveryCodes,
  normalizeRecoveryCode,
  hashRecoveryCodes,
  matchRecoveryCode,
  looksLikeRecoveryCode,
  COUNT,
};
