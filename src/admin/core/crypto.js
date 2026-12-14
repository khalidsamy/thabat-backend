/**
 * The few cryptographic pieces the admin door needs, in one place, using only
 * Node's own crypto. No third-party library sits between the owner's passphrase
 * and the door.
 *
 * Everything here is derived from one environment value, ADMIN_SECRET, with a
 * label in front of each derivation so the keys cannot be swapped for one
 * another: the key that seals the authenticator secret is not the key that
 * signs a pre-login ticket. If ADMIN_SECRET is missing the admin surface is not
 * mounted at all, so nothing here ever runs with an empty key.
 */
const crypto = require('crypto');

const secret = () => {
  const value = String(process.env.ADMIN_SECRET || '');
  if (value.length < 32) {
    throw new Error('ADMIN_SECRET must be set to at least 32 characters');
  }
  return value;
};

/** A key for one purpose, derived from the one secret. */
const deriveKey = (label) => crypto.createHash('sha256').update(`${label}:${secret()}`).digest();

const sha256Hex = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

/** A URL-safe random token. Used for session cookies and one-off tickets. */
const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** Comparison that does not leak how far two strings matched. */
const safeEqual = (a, b) => {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
};

/**
 * Seal a value (the authenticator secret) so a copy of the database is not
 * enough to generate codes. AES-256-GCM, with the iv and tag stored beside the
 * ciphertext in one string.
 */
const seal = (plaintext) => {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey('admin-seal'), iv);
  const sealed = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  return `v1.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${sealed.toString('base64url')}`;
};

const unseal = (value) => {
  const [version, ivPart, tagPart, dataPart] = String(value || '').split('.');
  if (version !== 'v1' || !ivPart || !tagPart || !dataPart) {
    throw new Error('Sealed value is not in the expected format');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey('admin-seal'), Buffer.from(ivPart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(dataPart, 'base64url')), decipher.final()]).toString('utf8');
};

/**
 * A ticket that says "this person passed the password step" and nothing else.
 * It is signed rather than stored, so a sleeping server cannot lose it, and it
 * carries its own expiry. It grants no access on its own: the code from the
 * authenticator app is still required, and the lockout counters live in the
 * database.
 */
const signTicket = (payload, ttlSeconds = 300) => {
  const body = Buffer.from(JSON.stringify({
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  })).toString('base64url');
  const mac = crypto.createHmac('sha256', deriveKey('admin-ticket')).update(body).digest('base64url');
  return `${body}.${mac}`;
};

const readTicket = (ticket) => {
  const [body, mac] = String(ticket || '').split('.');
  if (!body || !mac) return null;
  const expected = crypto.createHmac('sha256', deriveKey('admin-ticket')).update(body).digest('base64url');
  if (!safeEqual(mac, expected)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch (error) {
    return null;
  }
  if (!payload || typeof payload.exp !== 'number') return null;
  if (payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
};

module.exports = { sha256Hex, randomToken, safeEqual, seal, unseal, signTicket, readTicket };
