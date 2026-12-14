/**
 * The two steps that open the door.
 *
 * Step one is the username and the passphrase; it answers with a short signed
 * ticket that says only "the passphrase was right, five minutes ago". Step two is
 * the six digits from the authenticator app, or one of the recovery codes, and
 * only that step creates a session.
 *
 * Every failure answers the same way, and the same amount of work happens whether
 * or not an admin document exists, so the door cannot be used to learn whether it
 * has been set up.
 */
const bcrypt = require('bcrypt');

const AdminIdentity = require('../models/AdminIdentity.model');
const { unseal, signTicket, readTicket, safeEqual } = require('./core/crypto');
const { verifyTotp } = require('./core/totp');
const { matchRecoveryCode, looksLikeRecoveryCode } = require('./core/recoveryCodes');
const lockout = require('./core/lockout');

// A real bcrypt hash of a value nobody knows, used to spend the same time when
// there is no admin document yet.
const DUMMY_HASH = '$2b$12$hIwXdpAc8KjRCuvij9yx1eE3XnK4yJgt.bhmjXSGzwhYJnprJFSee';

const loadIdentity = () => AdminIdentity.findOne({}).select('+passwordHash +totpSecretSealed');

/** Step one. */
const checkPassphrase = async ({ username, password, now = Date.now() }) => {
  const identity = await loadIdentity();

  if (!identity) {
    await bcrypt.compare(String(password || ''), DUMMY_HASH);
    return { ok: false, reason: 'invalid' };
  }

  if (lockout.isLocked(identity, now)) {
    return { ok: false, reason: 'locked', minutes: lockout.lockRemainingMinutes(identity, now) };
  }

  const nameMatches = safeEqual(identity.username, String(username || '').trim().toLowerCase());
  const passMatches = await bcrypt.compare(String(password || ''), identity.passwordHash);

  if (!nameMatches || !passMatches) {
    Object.assign(identity, lockout.afterFailure(identity, now));
    await identity.save();
    return { ok: false, reason: 'invalid' };
  }

  return { ok: true, ticket: signTicket({ sub: String(identity._id), purpose: 'admin-login' }) };
};

/** Step two. */
const checkCode = async ({ ticket, code, now = Date.now() }) => {
  const payload = readTicket(ticket);
  if (!payload || payload.purpose !== 'admin-login') {
    return { ok: false, reason: 'expired' };
  }

  const identity = await AdminIdentity.findById(payload.sub).select('+totpSecretSealed');
  if (!identity) return { ok: false, reason: 'invalid' };

  if (lockout.isLocked(identity, now)) {
    return { ok: false, reason: 'locked', minutes: lockout.lockRemainingMinutes(identity, now) };
  }

  const typed = String(code || '').trim();
  let accepted = null;

  if (looksLikeRecoveryCode(typed)) {
    const index = await matchRecoveryCode(typed, identity.recoveryCodes);
    if (index >= 0) {
      identity.recoveryCodes[index].usedAt = new Date(now);
      const remaining = identity.recoveryCodes.filter((entry) => !entry.usedAt).length;
      accepted = { via: 'recovery', recoveryCodesLeft: remaining };
    }
  } else {
    const secret = unseal(identity.totpSecretSealed);
    const result = verifyTotp(secret, typed, { time: now });
    // A code is accepted once. Inside its own thirty seconds a second use would
    // otherwise work, which is exactly what someone reading over a shoulder
    // would try.
    if (result.valid && result.step > (identity.lastTotpStep || 0)) {
      identity.lastTotpStep = result.step;
      accepted = { via: 'totp' };
    }
  }

  if (!accepted) {
    Object.assign(identity, lockout.afterFailure(identity, now));
    await identity.save();
    return { ok: false, reason: 'invalid' };
  }

  Object.assign(identity, lockout.afterSuccess());
  identity.lastLoginAt = new Date(now);
  await identity.save();

  return { ok: true, identity, ...accepted };
};

module.exports = { checkPassphrase, checkCode, loadIdentity };
