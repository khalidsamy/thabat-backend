/**
 * The admin door, mounted at a path only the server knows.
 *
 * Nothing here is registered on the public API surface. The whole app is only
 * mounted when ADMIN_PATH and ADMIN_SECRET are both set, so with no environment
 * configured there is no admin surface at all, not even a 404 that admits one
 * exists. Every route answers 404 to anything it does not recognise, including a
 * request from another origin, so probing the path teaches nothing.
 *
 * There is no route that creates an admin identity. The only way one appears is
 * scripts/seed-admin.mjs, run by the owner with database access.
 */
const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const rateLimit = require('express-rate-limit');

const AdminIdentity = require('../models/AdminIdentity.model');
const { checkPassphrase, checkCode } = require('./auth');
const {
  startSession,
  readSession,
  revokeSession,
  revokeAllSessions,
  cookieFor,
  clearCookie,
  readCookie,
} = require('./session');
const {
  loginPage,
  dashboardPage,
  accountsPage,
  announcementsPage,
  suggestionsPage,
  changesPage,
  confirmPage,
  confirmWritePage,
  accountPage,
  staleFormPage,
  escapeHtml,
  day,
  ADMIN_CSS,
} = require('./pages');
const { overview } = require('./data/overview');
const accounts = require('./data/accounts');
const settings = require('./data/settings');
const { listAccounts } = accounts;
const announcements = require('./data/announcements');
const changes = require('./data/changes');
const confirms = require('./data/confirms');
const suggestions = require('./data/suggestions');

const GENERIC = 'تعذّر الدخول بهذه البيانات.';
const EXPIRED = 'انتهت المدة. ابدأ من جديد.';
const lockedMessage = (minutes) => `الباب مقفول مؤقتًا. أعد المحاولة بعد ${minutes} دقيقة.`;

/*
 * The token every form carries. It is derived from the session, so it cannot be
 * guessed without it, and it is compared before a route runs. The JSON endpoints
 * keep their own defences instead: a SameSite=Strict cookie and a same-origin
 * check, because they answer to fetch rather than to a form.
 */
const csrfFor = (sessionToken) => crypto
  .createHmac('sha256', process.env.ADMIN_SECRET || 'admin-door')
  .update(`csrf:${sessionToken}`)
  .digest('base64url')
  .slice(0, 32);

const sameValue = (a, b) => {
  const left = Buffer.from(String(a == null ? '' : a));
  const right = Buffer.from(String(b == null ? '' : b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
};

const DRAFT_ERRORS = {
  conflict: 'تغيّر النص في نافذة أخرى بعد فتح هذه الصفحة. أعد تحميل الصفحة لترى أحدث نسخة.',
  'title-missing': 'العنوان مطلوب.',
  'title-long': 'العنوان أطول من ٨٠ حرفًا.',
  'body-missing': 'النص مطلوب.',
  'body-long': 'النص أطول من ٤٠٠ حرف.',
  'expiry-invalid': 'تاريخ الانتهاء غير صحيح.',
  'expiry-past': 'تاريخ الانتهاء مضى. اختر يومًا قادمًا أو اتركه فارغًا.',
};

const buildAdminApp = () => {
  const app = express();
  // Preview mode is a property of this instance, read once: it marks every
  // internal screen as sample data when the instance is built for a preview.
  const preview = process.env.ADMIN_PREVIEW === '1';

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Every response: nothing cached, nothing framed, no referrer, and exactly one
  // inline script allowed by a nonce that changes on every request.
  app.use((req, res, next) => {
    const nonce = crypto.randomBytes(16).toString('base64');
    res.locals.nonce = nonce;
    res.setHeader('Content-Security-Policy', [
      "default-src 'none'",
      `script-src 'nonce-${nonce}'`,
      "style-src 'self'",
      "connect-src 'self'",
      "img-src 'self' data:",
      "form-action 'self'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ].join('; '));
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });

  // Same origin only. A request that carries another site's Origin gets the same
  // 404 as a wrong path, so the door does not confirm that it is a door.
  app.use((req, res, next) => {
    const origin = req.get('origin');
    if (!origin) return next();

    let host = '';
    try {
      host = new URL(origin).host;
    } catch (error) {
      host = '';
    }

    if (host !== req.get('host')) return res.status(404).end();
    return next();
  });

  // A ceiling for the whole surface, and a much tighter one for the two steps
  // that check a secret. The lockout in the database is the real limit; this is
  // what stops someone hammering the endpoints before the lockout even applies.
  app.use(rateLimit({
    windowMs: 60 * 1000,
    max: Number(process.env.ADMIN_RATE_MAX) || 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, message: 'محاولات كثيرة في وقت قصير. أعد المحاولة بعد قليل.' },
  }));

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, message: 'محاولات كثيرة. أعد المحاولة بعد قليل.' },
  });

  app.use(express.json({ limit: '4kb' }));
  app.use(express.urlencoded({ extended: false, limit: '4kb' }));

  app.use(async (req, res, next) => {
    if (req.method !== 'POST' || req.path.startsWith('/api/')) return next();

    try {
      const token = readCookie(req.get('cookie'));

      // No session at all: the route below answers with the door, which is a
      // better answer than a form error and protects nothing less.
      if (!token) return next();
      if (sameValue(req.body && req.body._csrf, csrfFor(token))) return next();

      // An expired or revoked session is the same as none.
      const live = await readSession(token).catch(() => null);
      if (!live) return next();

      return res.status(403).type('html').send(staleFormPage({
        base: base(req),
        nonce: res.locals.nonce,
        preview,
      }));
    } catch (error) {
      return next(error);
    }
  });

  const base = (req) => req.baseUrl || '';
  const cookiePath = (req) => (req.baseUrl && req.baseUrl.length ? req.baseUrl : '/');
  const secureCookie = () => process.env.NODE_ENV === 'production';

  const currentSession = async (req) => {
    const session = await readSession(readCookie(req.get('cookie')));
    if (!session) return null;
    const identity = await AdminIdentity.findById(session.identity);
    if (!identity) return null;
    return { session, identity };
  };

  const renderDashboard = async (req, res, current, extra = {}) => {
    // Health is a convenience, never a way in: if it cannot be read, the door
    // still opens and the page says it is not ready.
    let data = null;
    let dataError = false;
    try {
      data = await overview();
    } catch (error) {
      dataError = true;
      console.error('[ADMIN] overview failed:', error.message);
    }

    // The newest signups are read through the same three-field projection the
    // accounts page uses, so nothing else about a person reaches this page.
    let recent = { rows: [] };
    try {
      const listed = await listAccounts({ page: 1, perPage: 5 });
      recent = { rows: listed.rows };
    } catch (error) {
      recent = { rows: [] };
    }

    let signups = null;
    try {
      signups = await settings.read();
    } catch (error) {
      signups = null;
    }

    // How many suggestions are waiting unread, for the nav. A number about
    // messages, not about people, and one worth seeing from the door.
    let unread = 0;
    try {
      unread = (await suggestions.counts()).unread;
    } catch (error) {
      unread = 0;
    }

    res.type('html').send(dashboardPage({
      base: base(req),
      nonce: res.locals.nonce,
      username: current.identity.username,
      sessionEndsAt: current.session.expiresAt,
      lastLoginAt: current.identity.lastLoginAt,
      recoveryCodesLeft: (current.identity.recoveryCodes || []).filter((entry) => !entry.usedAt).length,
      data,
      dataError,
      preview,
      csrf: csrfFor(readCookie(req.get('cookie')) || ''),
      signups,
      recent,
      unread,
      ...extra,
    }));
  };

  app.get('/', async (req, res, next) => {
    try {
      await withSession(req, res, (current) => renderDashboard(req, res, current, {}));
    } catch (error) {
      next(error);
    }
  });

  // The approved read: name, email and registration date, searchable, read-only.
  // There is no route here that changes an account, and none that reads anything
  // else about a person.
  const showAccounts = async (req, res, next, { q = '', page = 1 } = {}) => {
    try {
      const current = await currentSession(req);
      if (!current) {
        res.type('html').send(loginPage({ base: base(req), nonce: res.locals.nonce }));
        return;
      }

      const listed = await listAccounts({ q: String(q).slice(0, 80), page });
      res.type('html').send(accountsPage({
        base: base(req),
        nonce: res.locals.nonce,
        preview,
        csrf: csrfFor(readCookie(req.get('cookie')) || ''),
        ...listed,
      }));
    } catch (error) {
      next(error);
    }
  };

  /*
   * A plain GET is the empty list, and it reads no query string. A search term
   * is somebody's name or email: if it arrived in a URL it would sit in browser
   * history, in any proxy or server log, in a Referer, and in whatever sits in
   * front of this app. So the term only ever travels in a POST body, and the
   * answer is the rendered page itself, never a redirect that carries it.
   */
  app.get('/accounts', (req, res, next) => showAccounts(req, res, next, {}));

  app.post('/accounts', (req, res, next) => showAccounts(req, res, next, {
    q: (req.body && req.body.q) || '',
    from: (req.body && req.body.from) || '',
    to: (req.body && req.body.to) || '',
    page: Number((req.body && req.body.page) || 1) || 1,
  }));

  const loadAccount = async (req) => {
    const id = mongoose.isValidObjectId(req.params.id) ? req.params.id : null;
    return id ? accounts.findAccountForPage(id) : null;
  };

  const showAccount = (req, res, account, extra = {}) => {
    if (!account) {
      res.status(404).type('html').send(staleFormPage({
        base: base(req), nonce: res.locals.nonce, preview,
      }));
      return;
    }

    res.type('html').send(accountPage({
      base: base(req),
      nonce: res.locals.nonce,
      preview,
      csrf: csrfFor(readCookie(req.get('cookie')) || ''),
      account,
      ...extra,
    }));
  };

  app.get('/accounts/:id', async (req, res, next) => {
    try {
      await withSession(req, res, async () => showAccount(req, res, await loadAccount(req)));
    } catch (error) {
      next(error);
    }
  });

  const SUSPEND_ERRORS = {
    protected: 'هذا حساب محمي: لا يمكن إيقافه من هنا.',
    already: 'هذا الحساب موقوف بالفعل.',
    'reason-missing': 'سبب الإيقاف مطلوب.',
    'reason-long': 'السبب أطول من ٢٠٠ حرف.',
    missing: 'هذا الحساب لم يعد موجودًا.',
    'not-suspended': 'هذا الحساب ليس موقوفًا.',
  };

  /*
   * Suspending is a write against a person, so it is two steps: the page shows
   * exactly which account and which reason, and only the confirm button carries
   * the ticket. A protected account is refused before the page is even offered.
   */
  app.post('/accounts/:id/suspend', async (req, res, next) => {
    try {
      await withSession(req, res, async (current) => {
        const account = await loadAccount(req);
        if (!account) return showAccount(req, res, null);

        if (await accounts.isProtected(account)) {
          return showAccount(req, res, account, { error: SUSPEND_ERRORS.protected });
        }

        const version = accounts.versionOf(account);
        const ticket = (req.body && req.body.ticket) || '';
        const reason = String((req.body && req.body.reason) || '').trim();

        if (!ticket) {
          if (!reason) return showAccount(req, res, account, { error: SUSPEND_ERRORS['reason-missing'], reason });
          if (reason.length > accounts.REASON_MAX) {
            return showAccount(req, res, account, { error: SUSPEND_ERRORS['reason-long'], reason });
          }

          const issued = await confirms.issue({
            action: 'account.suspend',
            targetId: String(account._id),
            version,
            actor: current.identity.username,
          });

          return res.type('html').send(confirmWritePage({
            base: base(req),
            nonce: res.locals.nonce,
            preview,
            csrf: csrfFor(readCookie(req.get('cookie')) || ''),
            ticket: issued.nonce,
            actionPath: `/accounts/${account._id}/suspend`,
            fields: { id: String(account._id), reason },
            active: 'accounts',
            title: 'تأكيد الإيقاف',
            question: 'أوقف هذا الحساب؟',
            lead: 'سيمنع الدخول فورًا، وتنتهي جلساته المفتوحة، ويبقى الحساب وبياناته كما هي.',
            subjectHtml: `<div class="rounded-2xl border border-line bg-ink p-4">
              <p class="text-xs text-muted">الحساب</p>
              <p class="mt-2 text-base font-semibold">${escapeHtml(account.name)}</p>
              <p class="mt-1 text-sm text-muted" dir="ltr">${escapeHtml(account.email)}</p>
              <p class="mt-1 text-xs text-muted">سُجّل ${day(account.createdAt)}</p>
              <p class="mt-3 text-xs text-muted">السبب</p>
              <p class="mt-1 text-sm leading-6 text-soft">${escapeHtml(reason)}</p>
            </div>`,
            note: 'يمكن إعادة الحساب في أي وقت، ويُسجَّل الإجراءان في السجل.',
            confirmLabel: 'نعم، أوقفه',
            backHref: `/accounts/${account._id}`,
          }));
        }

        const spent = await confirms.consume({
          nonce: ticket,
          action: 'account.suspend',
          targetId: String(account._id),
          version,
        });

        if (!spent) {
          return showAccount(req, res, account, {
            error: 'انتهت صلاحية التأكيد أو تغيّر الحساب. راجعه وأعد المحاولة.',
          });
        }

        const out = await accounts.suspend({ id: String(account._id), reason, actor: current.identity.username });
        if (!out.ok) {
          return showAccount(req, res, account, { error: SUSPEND_ERRORS[out.reason] || 'تعذّر الإيقاف.' });
        }

        return showAccount(req, res, await loadAccount(req), {
          notice: 'أُوقف الحساب. لا يستطيع الدخول الآن، وبياناته كما هي.',
        });
      });
    } catch (error) {
      next(error);
    }
  });

  /* Giving the account back is restorative, so it is one explicit step. */
  app.post('/accounts/:id/reactivate', async (req, res, next) => {
    try {
      await withSession(req, res, async (current) => {
        const account = await loadAccount(req);
        if (!account) return showAccount(req, res, null);

        const out = await accounts.reactivate({ id: String(account._id), actor: current.identity.username });
        if (!out.ok) {
          return showAccount(req, res, account, { error: SUSPEND_ERRORS[out.reason] || 'تعذّرت الإعادة.' });
        }

        return showAccount(req, res, await loadAccount(req), { notice: 'أُعيد الحساب. يستطيع الدخول من جديد.' });
      });
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- new signups: pause and resume ---------------- */

  const signupsVersion = (state) => (state.signupsPaused
    ? `paused:${new Date(state.signupsPausedAt || 0).toISOString()}`
    : 'open');

  app.post('/signups/pause', async (req, res, next) => {
    try {
      await withSession(req, res, async (current) => {
        const state = await settings.read();
        const version = signupsVersion(state);
        const ticket = (req.body && req.body.ticket) || '';
        const reason = String((req.body && req.body.reason) || '').trim();

        if (!ticket) {
          if (!reason) return renderDashboard(req, res, current, { error: 'سبب إيقاف التسجيل مطلوب.' });
          if (reason.length > settings.LIMITS.reason) {
            return renderDashboard(req, res, current, { error: 'السبب أطول من ٢٠٠ حرف.' });
          }
          if (state.signupsPaused) return renderDashboard(req, res, current, { error: 'التسجيل متوقف بالفعل.' });

          const issued = await confirms.issue({
            action: 'signups.pause',
            targetId: settings.KEY,
            version,
            actor: current.identity.username,
          });

          return res.type('html').send(confirmWritePage({
            base: base(req),
            nonce: res.locals.nonce,
            preview,
            csrf: csrfFor(readCookie(req.get('cookie')) || ''),
            ticket: issued.nonce,
            actionPath: '/signups/pause',
            fields: { reason },
            active: 'overview',
            title: 'تأكيد إيقاف التسجيل',
            question: 'أوقف التسجيل الجديد؟',
            lead: 'لن يُنشأ حساب جديد حتى تفتحه. من له حساب يستطيع الدخول كما هو.',
            subjectHtml: `<div class="rounded-2xl border border-line bg-ink p-4">
              <p class="text-xs text-muted">السبب</p>
              <p class="mt-1 text-sm leading-6 text-soft">${escapeHtml(reason)}</p>
            </div>`,
            note: 'من يحاول التسجيل الآن يرى رسالة أن التسجيل متوقف، ويُسجَّل الإجراءان في السجل.',
            confirmLabel: 'نعم، أوقفه',
            backHref: '/',
          }));
        }

        const spent = await confirms.consume({
          nonce: ticket,
          action: 'signups.pause',
          targetId: settings.KEY,
          version,
        });

        if (!spent) {
          return renderDashboard(req, res, current, {
            error: 'انتهت صلاحية التأكيد أو تغيّرت الحالة. أعد المحاولة.',
          });
        }

        const out = await settings.pause({ reason, actor: current.identity.username });
        if (!out.ok) return renderDashboard(req, res, current, { error: 'تعذّر إيقاف التسجيل.' });

        return renderDashboard(req, res, current, { notice: 'أُوقف التسجيل. لا يُنشأ حساب جديد الآن.' });
      });
    } catch (error) {
      next(error);
    }
  });

  app.post('/signups/resume', async (req, res, next) => {
    try {
      await withSession(req, res, async (current) => {
        const out = await settings.resume({ actor: current.identity.username });
        if (!out.ok) return renderDashboard(req, res, current, { error: 'التسجيل مفتوح بالفعل.' });
        return renderDashboard(req, res, current, { notice: 'فُتح التسجيل من جديد.' });
      });
    } catch (error) {
      next(error);
    }
  });

  // The compiled stylesheet, with its licence notice, as its own response.
  app.get('/assets/admin.css', (req, res) => {
    res.type('text/css').send(ADMIN_CSS);
  });


  /* ---------------- announcements: draft, publish, remove ---------------- */

  const withSession = async (req, res, work) => {
    const current = await currentSession(req);
    if (!current) {
      res.type('html').send(loginPage({ base: base(req), nonce: res.locals.nonce }));
      return null;
    }
    return work(current);
  };

  const showAnnouncements = async (req, res, extra = {}) => {
    const board = await announcements.board();
    res.type('html').send(announcementsPage({
      base: base(req),
      nonce: res.locals.nonce,
      preview,
      csrf: csrfFor(readCookie(req.get('cookie')) || ''),
      version: board.draft ? announcements.versionOf(board.draft) : '',
      ...board,
      ...extra,
    }));
  };

  /* What the world looked like when the confirmation was shown. */
  const liveContext = (board) => (board.live
    ? `${board.live._id}:${announcements.versionOf(board.live)}`
    : 'none');

  app.get('/announcements', async (req, res, next) => {
    try {
      await withSession(req, res, () => showAnnouncements(req, res, {}));
    } catch (error) {
      next(error);
    }
  });

  // Saving a draft is a write, and it is the only one this screen allows before
  // publishing. Nothing here reaches a person using the app.
  app.post('/announcements/draft', async (req, res, next) => {
    try {
      await withSession(req, res, async (current) => {
        const out = await announcements.saveDraft({
          title: req.body && req.body.title,
          body: req.body && req.body.body,
          expiresOn: req.body && req.body.expiresOn,
          actor: current.identity.username,
          // Absent on a form that predates the check; then it is not enforced.
          expectedVersion: typeof (req.body && req.body.version) === 'string'
            ? req.body.version
            : null,
        });

        if (!out.ok) {
          return showAnnouncements(req, res, {
            error: DRAFT_ERRORS[out.reason] || 'تعذّر حفظ المسودة.',
            values: out.reason === 'conflict' ? null : {
              title: out.title, body: out.body, expiresOn: out.expiresOn,
            },
          });
        }

        return showAnnouncements(req, res, { notice: 'حُفظت المسودة. لم يُنشر شيء بعد.' });
      });
    } catch (error) {
      next(error);
    }
  });

  /*
   * Two steps, always. The first post renders the confirmation screen and writes
   * nothing; only the post that carries `confirm=1` writes. A click alone is not
   * consent to change what every person using the app sees, and a page works
   * whether or not scripts are on.
   */
  app.post('/announcements/publish', async (req, res, next) => {
    try {
      await withSession(req, res, async (current) => {
        const raw = req.body && req.body.id;
        const id = mongoose.isValidObjectId(raw) ? raw : null;
        const ticket = (req.body && req.body.ticket) || '';

        const board = await announcements.board();
        const target = id
          ? (board.draft && String(board.draft._id) === String(id) ? board.draft : null)
          : board.draft;

        if (!target) return showAnnouncements(req, res, { error: 'لا توجد مسودة لنشرها.' });

        // A confirmation is bound to this exact draft as it stands now: its id
        // and a fingerprint of the text that was on screen. Change the text and
        // the old confirmation stops matching.
        const version = announcements.versionOf(target);

        if (!ticket) {
          const issued = await confirms.issue({
            action: 'announcement.publish',
            targetId: String(target._id),
            version,
            context: liveContext(board),
            actor: current.identity.username,
          });

          return res.type('html').send(confirmPage({
            base: base(req),
            nonce: res.locals.nonce,
            preview,
            id: target._id,
            announcement: target,
            replaces: board.live ? board.live.title : null,
            csrf: csrfFor(readCookie(req.get('cookie')) || ''),
            ticket: issued.nonce,
            version,
          }));
        }

        const spent = await confirms.consume({
          nonce: ticket,
          action: 'announcement.publish',
          targetId: String(target._id),
          version,
          // If another tab published in the meantime, the announcement this one
          // would replace is not the one the owner was shown, so it fails closed.
          context: liveContext(board),
        });

        if (!spent) {
          return showAnnouncements(req, res, {
            error: 'انتهت صلاحية التأكيد أو تغيّر نص الإعلان. راجع النص وأعد التأكيد.',
          });
        }

        const out = await announcements.publish({ id: target._id, actor: current.identity.username });
        if (!out.ok) {
          return showAnnouncements(req, res, {
            error: out.reason === 'conflict'
              ? 'نُشر إعلان آخر في اللحظة نفسها. أعد تحميل الصفحة وراجع المنشور.'
              : 'تعذّر النشر. أعد تحميل الصفحة وحاول مرة أخرى.',
          });
        }

        return showAnnouncements(req, res, {
          notice: out.replaced
            ? `سُجِّل الإعلان كمنشور في اللوحة، واستُبدل بالإعلان السابق «${out.replaced}». لا يراه أحد داخل التطبيق بعد.`
            : 'سُجِّل الإعلان كمنشور في اللوحة. لا يراه أحد داخل التطبيق بعد.',
        });
      });
    } catch (error) {
      next(error);
    }
  });

  /*
   * Removal is one explicit step. It is not destructive, because the text stays
   * in the log and in the archive, so putting the same two-step gate in front of
   * it would only slow down the owner fixing his own mistake.
   */
  app.post('/announcements/remove', async (req, res, next) => {
    try {
      await withSession(req, res, async (current) => {
        const raw = req.body && req.body.id;
        const id = mongoose.isValidObjectId(raw) ? raw : null;

        const out = await announcements.remove({ id, actor: current.identity.username });
        if (!out.ok) {
          return showAnnouncements(req, res, {
            error: 'هذا الإعلان لم يعد منشورًا. أعد تحميل الصفحة لترى الحالة الحالية.',
          });
        }

        return showAnnouncements(req, res, { notice: 'أُزيل الإعلان من اللوحة، وبقي نصه في السجل.' });
      });
    } catch (error) {
      next(error);
    }
  });

  /* ---------------- suggestions: read, archive, put back ---------------- */

  /*
   * The view travels in the query string, which is fine here: "held" or
   * "archived" says nothing about a person, and the text of a suggestion never
   * does. The accounts page keeps its search term in a body for exactly the
   * opposite reason.
   */
  const showSuggestions = async (req, res, extra = {}, wanted = {}) => {
    const view = String(wanted.view != null ? wanted.view : (req.query && req.query.view) || 'all');
    const page = Number(wanted.page != null ? wanted.page : (req.query && req.query.page) || 1) || 1;

    const listed = await suggestions.inbox({ view, page });
    res.type('html').send(suggestionsPage({
      base: base(req),
      nonce: res.locals.nonce,
      preview,
      csrf: csrfFor(readCookie(req.get('cookie')) || ''),
      ...listed,
      ...extra,
    }));
  };

  app.get('/suggestions', async (req, res, next) => {
    try {
      await withSession(req, res, () => showSuggestions(req, res, {}));
    } catch (error) {
      next(error);
    }
  });

  /*
   * Three actions on one suggestion, and none of them touches its text. Reading
   * is a flag; archiving is a shelf with a way back. All three are one click,
   * because all three are reversible and the message itself is never lost, so a
   * confirmation step in front of them would only be ceremony.
   */
  const act = (work, notice, failure) => async (req, res, next) => {
    try {
      await withSession(req, res, async (current) => {
        const out = await work({
          id: req.body && req.body.id,
          actor: current.identity.username,
        });

        return showSuggestions(
          req,
          res,
          out.ok ? { notice } : { error: failure },
          { view: (req.body && req.body.view) || 'all', page: (req.body && req.body.page) || 1 },
        );
      });
    } catch (error) {
      next(error);
    }
  };

  app.post('/suggestions/read', act(
    ({ id }) => suggestions.markRead({ id }),
    'تم الاطلاع.',
    'هذا الاقتراح لم يعد جديدًا. أعد تحميل الصفحة لترى الحالة الحالية.',
  ));

  app.post('/suggestions/archive', act(
    ({ id, actor }) => suggestions.archive({ id, actor }),
    'أُرشف الاقتراح. النص باقٍ في المؤرشفة، وتقدر ترجعه في أي وقت.',
    'هذا الاقتراح مؤرشف بالفعل. أعد تحميل الصفحة.',
  ));

  app.post('/suggestions/restore', act(
    ({ id, actor }) => suggestions.restore({ id, actor }),
    'رجع الاقتراح إلى الوارد.',
    'هذا الاقتراح ليس في المؤرشفة. أعد تحميل الصفحة.',
  ));

  /* ---------------- the change log ---------------- */

  app.get('/changes', async (req, res, next) => {
    try {
      await withSession(req, res, async () => {
        const listed = await changes.history({ page: Number((req.query && req.query.page) || 1) || 1 });
        res.type('html').send(changesPage({
          base: base(req),
          nonce: res.locals.nonce,
          preview,
          ...listed,
        }));
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/session', async (req, res, next) => {
    try {
      const current = await currentSession(req);
      if (!current) return res.status(401).json({ ok: false, signedIn: false });

      return res.json({
        ok: true,
        signedIn: true,
        username: current.identity.username,
        sessionEndsAt: current.session.expiresAt,
        idleEndsAt: current.session.idleExpiresAt,
      });
    } catch (error) {
      next(error);
    }
  });

  // The same health the page shows, as JSON, for checking it without reading
  // the page. It carries nothing about the people using the app.
  app.get('/api/health', async (req, res, next) => {
    try {
      const current = await currentSession(req);
      if (!current) return res.status(401).json({ ok: false, signedIn: false });

      const fresh = req.query && req.query.fresh === '1';
      const data = await overview({ fresh });
      return res.json({ ok: true, ...data });
    } catch (error) {
      return next(error);
    }
  });

  app.post('/api/login', loginLimiter, async (req, res, next) => {
    try {
      const out = await checkPassphrase({
        username: req.body && req.body.username,
        password: req.body && req.body.password,
      });

      if (out.ok) return res.json({ ok: true, ticket: out.ticket });
      if (out.reason === 'locked') return res.status(429).json({ ok: false, message: lockedMessage(out.minutes) });
      return res.status(401).json({ ok: false, message: GENERIC });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/verify', loginLimiter, async (req, res, next) => {
    try {
      const out = await checkCode({
        ticket: req.body && req.body.ticket,
        code: req.body && req.body.code,
      });

      if (!out.ok) {
        if (out.reason === 'locked') return res.status(429).json({ ok: false, message: lockedMessage(out.minutes) });
        if (out.reason === 'expired') return res.status(401).json({ ok: false, message: EXPIRED });
        return res.status(401).json({ ok: false, message: GENERIC });
      }

      const { token } = await startSession(out.identity._id);
      res.setHeader('Set-Cookie', cookieFor(token, { path: cookiePath(req), secure: secureCookie() }));

      const payload = { ok: true, via: out.via };
      if (out.via === 'recovery') payload.recoveryCodesLeft = out.recoveryCodesLeft;
      return res.json(payload);
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/logout', async (req, res, next) => {
    try {
      await revokeSession(readCookie(req.get('cookie')));
      res.setHeader('Set-Cookie', clearCookie({ path: cookiePath(req), secure: secureCookie() }));
      return res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/logout-all', async (req, res, next) => {
    try {
      const current = await currentSession(req);
      if (!current) return res.status(401).json({ ok: false });

      const revoked = await revokeAllSessions(current.identity._id);
      res.setHeader('Set-Cookie', clearCookie({ path: cookiePath(req), secure: secureCookie() }));
      return res.json({ ok: true, revoked });
    } catch (error) {
      next(error);
    }
  });

  // Anything else is nothing.
  app.use((req, res) => res.status(404).end());

  // Errors are logged on the server and answered without detail.
  app.use((error, req, res, _next) => {
    console.error('[ADMIN]', req.method, req.path, '→', error.message);
    if (res.headersSent) return;
    res.status(500).json({ ok: false, message: 'حصل خطأ. أعد المحاولة.' });
  });

  return app;
};

module.exports = { buildAdminApp };
