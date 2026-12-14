/**
 * Time-based one-time codes (RFC 6238), written against Node's crypto so the
 * door carries no dependency that could change under it.
 *
 * The owner scans the secret into an authenticator app once, and every login
 * asks for the six digits that app is showing. The secret never leaves the
 * server in the clear after seeding: it is sealed with a key from the
 * environment, so a copy of the database is not enough to log in.
 */
const crypto = require('crypto');

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_SECONDS = 30;
const DIGITS = 6;

/** RFC 4648 base32, the encoding every authenticator app expects. */
const base32Encode = (buffer) => {
  let bits = 0;
  let value = 0;
  let output = '';

  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) output += ALPHABET[(value << (5 - bits)) & 31];
  return output;
};

const base32Decode = (input) => {
  const clean = String(input || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes = [];

  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) throw new Error('Not a base32 string');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
};

/** A fresh secret: 20 bytes, which is what authenticator apps expect by default. */
const generateSecret = (bytes = 20) => base32Encode(crypto.randomBytes(bytes));

/** The raw counter-based code, which the time-based one wraps. */
const hotp = (key, counter, digits = DIGITS, algorithm = 'sha1') => {
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(BigInt(counter));

  const digest = crypto.createHmac(algorithm, key).update(buffer).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = ((digest[offset] & 0x7f) << 24)
    | ((digest[offset + 1] & 0xff) << 16)
    | ((digest[offset + 2] & 0xff) << 8)
    | (digest[offset + 3] & 0xff);

  return String(binary % (10 ** digits)).padStart(digits, '0');
};

/** The code for one moment. Time is milliseconds, as Date.now() gives it. */
const totp = (secret, time = Date.now(), { step = STEP_SECONDS, digits = DIGITS, algorithm = 'sha1' } = {}) => {
  const counter = Math.floor(time / 1000 / step);
  return hotp(base32Decode(secret), counter, digits, algorithm);
};

/**
 * Check a code the owner typed. A window of one step either side absorbs a
 * clock that is a few seconds out, and the step number comes back so the caller
 * can refuse to accept the same code twice.
 */
const verifyTotp = (secret, code, { time = Date.now(), step = STEP_SECONDS, digits = DIGITS, window = 1, algorithm = 'sha1' } = {}) => {
  const typed = String(code || '').replace(/\s/g, '');
  if (!/^\d+$/.test(typed) || typed.length !== digits) return { valid: false, step: null };

  const key = base32Decode(secret);
  const current = Math.floor(time / 1000 / step);

  for (let offset = -window; offset <= window; offset += 1) {
    const candidateStep = current + offset;
    const candidate = hotp(key, candidateStep, digits, algorithm);
    if (candidate.length === typed.length && crypto.timingSafeEqual(Buffer.from(candidate), Buffer.from(typed))) {
      return { valid: true, step: candidateStep };
    }
  }

  return { valid: false, step: null };
};

/** The otpauth:// link an authenticator app understands. */
const otpauthUrl = ({ secret, account, issuer = 'Thabat' }) => {
  const label = encodeURIComponent(`${issuer}:${account}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(STEP_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
};

module.exports = {
  base32Encode,
  base32Decode,
  generateSecret,
  hotp,
  totp,
  verifyTotp,
  otpauthUrl,
  STEP_SECONDS,
  DIGITS,
};
