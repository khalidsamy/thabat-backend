/**
 * The accounts list, and the two things the owner can do to one.
 *
 * What the list reads is exactly what it has always read: a name, an email and a
 * registration date. The filters narrow that list; they never widen what is
 * fetched, and nothing about practice, progress or activity is reachable here.
 *
 * Suspension is the first write this file has ever made, so it is built the same
 * way as everything else the door writes: one atomic update that only succeeds
 * from the expected state, one line in the log, and a refusal that changes
 * nothing. Nothing is ever deleted.
 */
const crypto = require('crypto');

const User = require('../../models/User.model');
const AdminIdentity = require('../../models/AdminIdentity.model');
const { record } = require('./changes');
const { runAtomic } = require('./atomic');
const { isDay, startOfDay, endOfDay } = require('./clock');

const PER_PAGE = 50;
const MAX_TERM = 80;
const REASON_MAX = 200;

const FIELDS = ['name', 'email', 'createdAt'];

/** A literal search term, never a pattern. */
const literal = (term) => new RegExp(String(term).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');

const buildFilter = ({ q = '', from = '', to = '' } = {}) => {
  const term = String(q || '').trim().slice(0, MAX_TERM);
  const parts = [];

  if (term) parts.push({ $or: [{ name: literal(term) }, { email: literal(term) }] });

  const range = {};
  if (isDay(from)) range.$gte = startOfDay(from);
  if (isDay(to)) range.$lte = endOfDay(to);
  if (Object.keys(range).length) parts.push({ createdAt: range });

  return parts.length ? { $and: parts } : {};
};

const listAccounts = async ({
  q = '', from = '', to = '', page = 1, perPage = PER_PAGE,
} = {}) => {
  const size = Math.min(Math.max(Number(perPage) || PER_PAGE, 1), PER_PAGE);
  const filter = buildFilter({ q, from, to });

  const total = await User.countDocuments(filter);
  const pages = Math.max(1, Math.ceil(total / size));
  const wanted = Math.min(Math.max(Number(page) || 1, 1), pages);

  const rows = await User.find(filter)
    .select({ _id: 1, name: 1, email: 1, createdAt: 1, suspendedAt: 1 })
    .sort({ createdAt: -1 })
    .skip((wanted - 1) * size)
    .limit(size)
    .lean();

  return {
    rows,
    total,
    page: wanted,
    pages,
    perPage: size,
    q: String(q || '').trim().slice(0, MAX_TERM),
    from: isDay(from) ? from : '',
    to: isDay(to) ? to : '',
  };
};

/** One account, for the page that acts on it. Still the same approved fields, plus its state. */
const findAccount = async (id) => User.findById(id)
  .select({
    _id: 1, name: 1, email: 1, createdAt: 1, suspendedAt: 1, suspensionReason: 1, suspendedBy: 1,
  })
  .lean();

/**
 * Accounts the door refuses to suspend.
 *
 * Two layers, and the refusal needs only one of them:
 *   1. every admin identity in the database, read at the moment of the attempt,
 *      so anything that can sign into the door is refused whatever the
 *      environment says;
 *   2. whatever the owner names in ADMIN_PROTECTED_EMAILS, which is where his own
 *      addresses belong.
 *
 * No personal address is written into this file: the repository is public, and
 * a name in the source would publish it. This is the one list the suspension
 * path consults, so a mistake in the page cannot get around it.
 */
const protectedEmails = async () => {
  const named = String(process.env.ADMIN_PROTECTED_EMAILS || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);

  const identities = await AdminIdentity.find({}).select('username').lean();
  const usernames = identities
    .map((row) => String(row.username || '').trim().toLowerCase())
    .filter(Boolean);

  return new Set([...usernames, ...named]);
};

const isProtected = async (account) => {
  if (!account) return false;
  const emails = await protectedEmails();
  return emails.has(String(account.email || '').toLowerCase());
};

/**
 * The account as the page shows it: the same fields, plus whether the door must
 * refuse to suspend it. The page uses that to say so up front instead of
 * offering a form that would only be turned down.
 */
const findAccountForPage = async (id) => {
  const account = await findAccount(id);
  if (!account) return null;
  return { ...account, protected: await isProtected(account) };
};

/** A fingerprint of the account as it was shown, so a confirmation cannot drift. */
const versionOf = (account) => crypto
  .createHash('sha256')
  .update([
    String(account._id),
    account.name || '',
    account.email,
    account.suspendedAt ? new Date(account.suspendedAt).toISOString() : '',
  ].join('\u0000'))
  .digest('hex')
  .slice(0, 32);

/**
 * Suspend: reversible, reasoned, logged, and refused for a protected account.
 * Bumping tokenVersion ends the sessions that account is already holding, so the
 * suspension takes effect now rather than at the next login.
 */
const suspend = async ({ id, reason, actor }) => {
  const clean = String(reason == null ? '' : reason).trim();
  if (!clean) return { ok: false, reason: 'reason-missing' };
  if (clean.length > REASON_MAX) return { ok: false, reason: 'reason-long' };

  const account = await findAccount(id);
  if (!account) return { ok: false, reason: 'missing' };
  if (await isProtected(account)) return { ok: false, reason: 'protected' };
  if (account.suspendedAt) return { ok: false, reason: 'already' };

  return runAtomic(async (session) => {
    const now = new Date();
    const updated = await User.findOneAndUpdate(
      { _id: account._id, suspendedAt: null },
      {
        $set: { suspendedAt: now, suspensionReason: clean, suspendedBy: actor },
        $inc: { tokenVersion: 1 },
      },
      { returnDocument: 'after', session },
    ).select({ _id: 1, email: 1 }).lean();

    if (!updated) return { ok: false, reason: 'already' };

    await record({
      actor,
      action: 'account.suspend',
      targetType: 'user',
      targetId: String(account._id),
      summary: account.email,
      detail: clean,
    }, { session });

    return { ok: true, account: { ...account, suspendedAt: now, suspensionReason: clean, suspendedBy: actor } };
  });
};

/** Give the account back. One write, one line, nothing restored but access. */
const reactivate = async ({ id, actor }) => {
  const account = await findAccount(id);
  if (!account) return { ok: false, reason: 'missing' };
  if (!account.suspendedAt) return { ok: false, reason: 'not-suspended' };

  return runAtomic(async (session) => {
    const updated = await User.findOneAndUpdate(
      { _id: account._id, suspendedAt: { $ne: null } },
      { $set: { suspendedAt: null, suspensionReason: null, suspendedBy: null } },
      { returnDocument: 'after', session },
    ).select({ _id: 1, email: 1 }).lean();

    if (!updated) return { ok: false, reason: 'not-suspended' };

    await record({
      actor,
      action: 'account.reactivate',
      targetType: 'user',
      targetId: String(account._id),
      summary: account.email,
    }, { session });

    return { ok: true };
  });
};

module.exports = {
  listAccounts,
  findAccount,
  findAccountForPage,
  suspend,
  reactivate,
  isProtected,
  protectedEmails,
  versionOf,
  buildFilter,
  PER_PAGE,
  MAX_TERM,
  REASON_MAX,
  FIELDS,
};
