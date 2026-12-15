/**
 * The box, from both sides of it: the page a person fills in, and the endpoint
 * the site calls if it would rather keep its own form.
 *
 * Neither face carries a CSRF token, and neither needs one: the form grants
 * nothing and speaks for nobody. The worst a forged post can do is leave a
 * suggestion in a private inbox, and the rate limiter bounds how many.
 *
 * Both answers are the same for a clean suggestion and a held one. The visitor
 * is told that it arrived, which is true, and is not told what the filter
 * thought of it, because a filter that answers differently is a filter someone
 * can search: send a word, read the answer, adjust the spelling, repeat. The
 * suggestion is stored either way, so nothing is lost by keeping quiet.
 */
const crypto = require('crypto');

const { submit } = require('../services/suggestions');
const { suggestionPage, MESSAGE } = require('../public/suggestionPage');

const STATUS = { empty: 400, short: 400, long: 400, throttled: 429, failed: 500 };

/**
 * A per-request nonce and the rules that go with it, for the public page only.
 * The page carries its own style and one small script, and nothing else is
 * allowed to run or to load.
 */
const publicPageHeaders = (req, res, next) => {
  const nonce = crypto.randomBytes(16).toString('base64');
  res.locals.nonce = nonce;

  res.setHeader('Content-Security-Policy', [
    "default-src 'none'",
    `style-src 'nonce-${nonce}'`,
    `script-src 'nonce-${nonce}'`,
    "img-src 'self' data:",
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; '));
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store, max-age=0');

  next();
};

const showPage = (req, res) => {
  const { status, html } = suggestionPage({ nonce: res.locals.nonce });
  res.status(status).type('html').send(html);
};

/** The page's own form. It posts here, and the answer is the page again. */
const submitForm = async (req, res, next) => {
  try {
    const out = await submit({ body: req.body && req.body.body, account: req.account || null });

    if (!out.ok) {
      const { status, html } = suggestionPage({
        nonce: res.locals.nonce,
        state: out.reason,
        text: out.text || '',
        status: STATUS[out.reason] || 400,
      });
      return res.status(status).type('html').send(html);
    }

    const { html } = suggestionPage({ nonce: res.locals.nonce, state: 'sent' });
    return res.type('html').send(html);
  } catch (error) {
    return next(error);
  }
};

/** The same submission as JSON, for the site's own form. */
const submitApi = async (req, res, next) => {
  try {
    const out = await submit({ body: req.body && req.body.body, account: req.account || null });

    if (!out.ok) {
      return res.status(STATUS[out.reason] || 400).json({
        success: false,
        message: MESSAGE[out.reason] || MESSAGE.failed,
      });
    }

    return res.status(201).json({ success: true, message: MESSAGE.sent });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  publicPageHeaders, showPage, submitForm, submitApi,
};
