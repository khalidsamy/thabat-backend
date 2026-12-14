/**
 * The lock on the door, kept as plain functions so the rules can be read and
 * tested without a database.
 *
 * Five wrong passphrases inside fifteen minutes shut the door for fifteen
 * minutes. Another five shut it for an hour, then a day. The counters live on
 * the admin document, not in memory, because the free server sleeps and an
 * attacker would only have to wait it out.
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const LADDER_MS = [15 * 60 * 1000, 60 * 60 * 1000, 24 * 60 * 60 * 1000];

const isLocked = (identity, now = Date.now()) =>
  Boolean(identity && identity.lockedUntil && new Date(identity.lockedUntil).getTime() > now);

/** How long the door stays shut, in words, for the page. */
const lockRemainingMinutes = (identity, now = Date.now()) => {
  if (!isLocked(identity, now)) return 0;
  return Math.max(1, Math.ceil((new Date(identity.lockedUntil).getTime() - now) / 60000));
};

/**
 * The state after one wrong passphrase. Returns the fields to save; the caller
 * decides when to save them.
 */
const afterFailure = (identity, now = Date.now()) => {
  const windowStart = identity.firstFailedAt ? new Date(identity.firstFailedAt).getTime() : null;
  const insideWindow = windowStart !== null && now - windowStart < WINDOW_MS;
  const attempts = (insideWindow ? identity.failedAttempts || 0 : 0) + 1;

  if (attempts < MAX_ATTEMPTS) {
    return {
      failedAttempts: attempts,
      firstFailedAt: insideWindow ? identity.firstFailedAt : new Date(now),
      lockedUntil: identity.lockedUntil || null,
      lockLevel: identity.lockLevel || 0,
    };
  }

  const level = Math.min((identity.lockLevel || 0), LADDER_MS.length - 1);
  return {
    failedAttempts: 0,
    firstFailedAt: null,
    lockedUntil: new Date(now + LADDER_MS[level]),
    lockLevel: Math.min(level + 1, LADDER_MS.length - 1),
  };
};

/** The state after a correct passphrase and code: the ladder starts over. */
const afterSuccess = () => ({
  failedAttempts: 0,
  firstFailedAt: null,
  lockedUntil: null,
  lockLevel: 0,
});

module.exports = {
  WINDOW_MS,
  MAX_ATTEMPTS,
  LADDER_MS,
  isLocked,
  lockRemainingMinutes,
  afterFailure,
  afterSuccess,
};
