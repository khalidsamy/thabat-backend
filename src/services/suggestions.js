/**
 * Taking a suggestion: the one write the public box performs.
 *
 * The order here is the point. The text is tidied and checked for length first,
 * then read by the filter, then stored with what the filter said about it. The
 * filter's answer changes the label on the message and where the inbox puts it;
 * it never decides whether the message is kept.
 *
 * Nothing about the visitor travels with it except the account, when there is
 * one: no address, no user agent, no identifier of any kind. Flooding is the
 * rate limiter's job, and a stored address would be a second copy of something
 * the inbox does not need.
 */
const Suggestion = require('../models/Suggestion.model');
const suggestionFilter = require('../utils/suggestionFilter');

const LIMITS = {
  body: 600,
  min: 4,
  // A signed-in account gets its own ceiling on top of the per-address one, so
  // one person cannot flood the box by moving between networks.
  perHour: 6,
};

/** Keep the shape of what was written, drop the control characters nobody typed. */
const tidy = (value) => String(value == null ? '' : value)
  .replace(/\r\n?/g, '\n')
  // eslint-disable-next-line no-control-regex
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const validate = (value) => {
  const text = tidy(value);

  if (!text) return { ok: false, reason: 'empty', text };
  if (text.length < LIMITS.min) return { ok: false, reason: 'short', text };
  if (text.length > LIMITS.body) return { ok: false, reason: 'long', text };

  return { ok: true, text };
};

/**
 * Store one suggestion. `account` is `{ id, name }` when the sender was signed
 * in, and null when they were not.
 */
const submit = async ({ body, account = null, now = new Date() }) => {
  const checked = validate(body);
  if (!checked.ok) return checked;

  if (account) {
    const recent = await Suggestion.countDocuments({
      user: account.id,
      createdAt: { $gte: new Date(now.getTime() - 60 * 60 * 1000) },
    });
    if (recent >= LIMITS.perHour) return { ok: false, reason: 'throttled' };
  }

  const scan = suggestionFilter.scan(checked.text);

  const doc = await Suggestion.create({
    body: checked.text,
    user: account ? account.id : null,
    userName: account ? String(account.name || '').slice(0, 50) || null : null,
    verdict: scan.verdict,
    severity: scan.severity,
    matches: scan.matches,
    state: 'new',
    createdAt: now,
  });

  return { ok: true, suggestion: doc.toObject() };
};

module.exports = { submit, validate, tidy, LIMITS };
