const rateLimit = require('express-rate-limit');

const { clientAddress } = require('./authRateLimit');
const { suggestionPage, MESSAGE } = require('../public/suggestionPage');

/**
 * How often one place may use the box.
 *
 * Four an hour per client address, which is more than a person with a handful of
 * ideas needs and far less than a script filling the inbox. The same limiter
 * answers both faces of the box: the JSON endpoint the site calls, and the page a
 * person filled in, so changing face does not buy another budget.
 *
 * The real client is the first X-Forwarded-For entry, set by Cloudflare, for the
 * same reason as the login limiter: keying on req.ip would put every visitor
 * behind one edge into one bucket.
 */
const suggestionLimiter = rateLimit({
  windowMs: Number(process.env.SUGGEST_RATE_WINDOW_MS) || 60 * 60 * 1000,
  max: Number(process.env.SUGGEST_RATE_MAX) || 4,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientAddress,
  handler: (req, res) => {
    if (req.path.startsWith('/api') || req.is('application/json')) {
      return res.status(429).json({ success: false, message: MESSAGE.throttled });
    }

    const { status, html } = suggestionPage({ nonce: res.locals.nonce, state: 'throttled' });
    return res.status(status).type('html').send(html);
  },
});

module.exports = { suggestionLimiter };
