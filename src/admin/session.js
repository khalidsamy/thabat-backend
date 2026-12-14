/**
 * Starting, reading and ending an admin session.
 *
 * The browser holds a random token in an HttpOnly cookie. The database holds its
 * hash and two deadlines: one that moves while he is using the door and one that
 * does not. Nothing in the cookie says what it is allowed to do, so ending a
 * session is one write, and it takes effect on the next request rather than when
 * a token happens to expire.
 */
const AdminSession = require('../models/AdminSession.model');
const { randomToken, sha256Hex } = require('./core/crypto');

const IDLE_MS = 30 * 60 * 1000;
const ABSOLUTE_MS = 8 * 60 * 60 * 1000;
const COOKIE_NAME = 'thabat_ops';

const startSession = async (identityId, now = Date.now()) => {
  const token = randomToken(32);
  const idleExpiresAt = new Date(now + IDLE_MS);
  const expiresAt = new Date(now + ABSOLUTE_MS);

  await AdminSession.create({
    tokenHash: sha256Hex(token),
    identity: identityId,
    createdAt: new Date(now),
    lastSeenAt: new Date(now),
    idleExpiresAt,
    expiresAt,
  });

  return { token, idleExpiresAt, expiresAt };
};

/**
 * The session behind a token, or null. A live session has its idle window moved
 * forward, but never past the absolute limit.
 */
const readSession = async (token, now = Date.now()) => {
  if (!token) return null;

  const session = await AdminSession.findOne({ tokenHash: sha256Hex(token) });
  if (!session) return null;
  if (session.revokedAt) return null;
  if (new Date(session.expiresAt).getTime() <= now) return null;
  if (new Date(session.idleExpiresAt).getTime() <= now) return null;

  session.lastSeenAt = new Date(now);
  session.idleExpiresAt = new Date(Math.min(now + IDLE_MS, new Date(session.expiresAt).getTime()));
  await session.save();

  return session;
};

const revokeSession = async (token) => {
  if (!token) return;
  await AdminSession.updateOne(
    { tokenHash: sha256Hex(token), revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
};

const revokeAllSessions = async (identityId) => {
  const result = await AdminSession.updateMany(
    { identity: identityId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
  );
  return result.modifiedCount || 0;
};

/** The cookie is scoped to the secret path and cannot be read by any script. */
const cookieFor = (token, { path, secure }) => {
  const parts = [
    `${COOKIE_NAME}=${token}`,
    `Path=${path}`,
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${Math.floor(ABSOLUTE_MS / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
};

const clearCookie = ({ path, secure }) => {
  const parts = [`${COOKIE_NAME}=`, `Path=${path}`, 'HttpOnly', 'SameSite=Strict', 'Max-Age=0'];
  if (secure) parts.push('Secure');
  return parts.join('; ');
};

const readCookie = (header) => {
  const raw = String(header || '');
  for (const part of raw.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE_NAME) return rest.join('=');
  }
  return null;
};

module.exports = {
  IDLE_MS,
  ABSOLUTE_MS,
  COOKIE_NAME,
  startSession,
  readSession,
  revokeSession,
  revokeAllSessions,
  cookieFor,
  clearCookie,
  readCookie,
};
