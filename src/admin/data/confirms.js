/**
 * Confirmations: issued when the owner is shown what a write would do, spent
 * once when the write is actually requested.
 *
 * Nothing is trusted from the form except the value itself: the action, the
 * target and the version of the target are compared against what was issued, so
 * a confirmation for one draft cannot publish another or a changed one. The
 * spend is atomic, so a replay loses even if it arrives at the same instant.
 */
const crypto = require('crypto');

const AdminConfirm = require('../../models/AdminConfirm.model');

const TTL_MS = 10 * 60 * 1000;

const hash = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

const issue = async ({ action, targetId, version, actor, context = '', ttlMs = TTL_MS }) => {
  const nonce = crypto.randomBytes(32).toString('base64url');
  const now = new Date();

  await AdminConfirm.create({
    nonceHash: hash(nonce),
    action,
    targetId: String(targetId),
    version: String(version),
    context: String(context || ''),
    actor: String(actor || ''),
    issuedAt: now,
    expiresAt: new Date(now.getTime() + ttlMs),
    usedAt: null,
  });

  return { nonce, expiresAt: new Date(now.getTime() + ttlMs) };
};

/** Spend it, or answer null. Only one caller ever gets a document back. */
const consume = async ({ nonce, action, targetId, version, context = '' }) => {
  if (!nonce) return null;

  return AdminConfirm.findOneAndUpdate(
    {
      nonceHash: hash(nonce),
      action,
      targetId: String(targetId),
      version: String(version),
      context: String(context || ''),
      usedAt: null,
      expiresAt: { $gt: new Date() },
    },
    { $set: { usedAt: new Date() } },
    { new: true },
  ).lean();
};

module.exports = { issue, consume, TTL_MS };
