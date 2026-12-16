const { rateLimit, ipKeyGenerator } = require('express-rate-limit');

/**
 * The real client address. Traffic reaches us through Cloudflare, which writes
 * the caller as the first X-Forwarded-For entry, so req.ip alone would put every
 * visitor behind one edge into a single bucket.
 */
const clientAddress = (req) => {
  const forwarded = req.headers['x-forwarded-for'];
  const client = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '';
  if (client) return client;
  return typeof ipKeyGenerator === 'function' ? ipKeyGenerator(req.ip) : String(req.ip || 'unknown');
};

/**
 * Brute-force guard for the credential endpoints.
 *
 * Ten failed attempts per fifteen minutes for one address and one email. The
 * pair is the key so that a single account cannot be hammered from one place,
 * and a shared office or carrier address does not lock everyone out because one
 * person mistyped their password. Successful sign-ins do not spend the budget,
 * so a legitimate user is never pushed out by their own working logins.
 *
 * The failure response for bad credentials is unchanged; only an attempt past
 * the limit gets a 429.
 */
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    return `${clientAddress(req)}|${email}`;
  },
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      message: 'عدد كبير من المحاولات. حاول مرة أخرى بعد ربع ساعة.',
    });
  },
});

/**
 * The distributed backstop.
 *
 * The pair key above stops one place grinding one account. It cannot see the
 * same account tried from many addresses at once, because each address brings
 * its own budget. This second limiter keys on the email alone, so the account
 * as a whole has a ceiling: thirty attempts in fifteen minutes, which is two a
 * minute, slow enough that a botnet gains nothing and high enough that a
 * person mistyping, or a family sharing a tablet, never meets it.
 */
const authEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    return email ? `email:${email}` : `address:${clientAddress(req)}`;
  },
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      message: 'عدد كبير من المحاولات. حاول مرة أخرى بعد ربع ساعة.',
    });
  },
});

module.exports = authLimiter;
module.exports.authEmailLimiter = authEmailLimiter;
module.exports.clientAddress = clientAddress;

/**
 * The subject a request should be counted against.
 *
 * An address is a claim, not an identity: the first X-Forwarded-For entry is
 * written by the caller, so any limit keyed on it can be reset by sending a
 * different one on the next request. That is tolerable for the credential routes,
 * which also carry an email-keyed ceiling, and not tolerable for the routes that
 * spend a model quota. Those all sit behind `protect`, so the account is already
 * known here and it is the one thing the caller cannot swap.
 */
const authSubject = (req) => {
  const userId = req.user?.userId;
  if (userId) return `user:${userId}`;
  return `address:${clientAddress(req)}`;
};

module.exports.authSubject = authSubject;
