/**
 * Announcements, confirmations and the change log, on a standalone database.
 *
 * What these tests hold: a draft is a draft; publishing and removing are writes
 * behind a server-side confirmation that is bound to the exact text shown, fresh
 * and single-use; every write needs a session and a form token; the log is
 * append-only and one line per operation; two publishes racing each other leave
 * exactly one live announcement; and a failed write puts everything back.
 */
const test = require('node:test');
const assert = require('node:assert');
const { once } = require('node:events');

process.env.ADMIN_SECRET = 'test-admin-secret-that-is-long-enough-32';
// This file makes many small requests from one address; the ceiling is not what
// it is testing.
process.env.ADMIN_RATE_MAX = '5000';

let MongoMemoryServer;
let mongoose;
try {
  ({ MongoMemoryServer } = require('mongodb-memory-server'));
  mongoose = require('mongoose');
} catch (error) {
  MongoMemoryServer = null;
}

const skip = MongoMemoryServer ? false : 'mongodb-memory-server is not installed';

const Announcement = require('../src/models/Announcement.model');
const AdminChange = require('../src/models/AdminChange.model');
const AdminConfirm = require('../src/models/AdminConfirm.model');
const AdminIdentity = require('../src/models/AdminIdentity.model');
const announcements = require('../src/admin/data/announcements');
const changes = require('../src/admin/data/changes');
const confirms = require('../src/admin/data/confirms');
const { buildAdminApp } = require('../src/admin/app');
const { startSession, revokeSession, COOKIE_NAME } = require('../src/admin/session');

let mongo;
let server;
let base;
let cookie;
let identity;

const reset = async () => {
  await Announcement.deleteMany({});
  await AdminChange.deleteMany({});
  await AdminConfirm.deleteMany({});
};

const csrf = async () => {
  const html = await (await fetch(`${base}/announcements`, { headers: { cookie } })).text();
  return (html.match(/name="_csrf" value="([^"]+)"/) || [])[1] || '';
};

const form = async (body) => ({
  method: 'POST',
  headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ ...body, _csrf: await csrf() }).toString(),
});

const ticketFrom = (html) => (html.match(/name="ticket" value="([^"]+)"/) || [])[1];

const versionOfPage = async () => {
  const html = await (await fetch(`${base}/announcements`, { headers: { cookie } })).text();
  return (html.match(/name="version" value="([^"]*)"/) || [])[1] || '';
};

test.before(async () => {
  if (skip) return;
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Announcement.init();
  await reset();

  identity = await AdminIdentity.create({
    username: 'owner',
    passwordHash: '$2b$12$notarealhashnotarealhashnotarealhashnotarealhashnotareal',
    totpSecretSealed: 'sealed-for-test',
    recoveryCodes: [],
  });
  const { token } = await startSession(identity._id);
  cookie = `${COOKIE_NAME}=${token}`;

  server = buildAdminApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (skip) return;
  if (server) server.close();
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test('a draft is a draft: saved, logged, and not shown', { skip }, async () => {
  await reset();

  const out = await announcements.saveDraft({ title: 'تحديث التطبيق', body: 'أضفنا وضع الحفظ بدون إنترنت.', actor: 'owner' });
  assert.equal(out.ok, true);

  const board = await announcements.board();
  assert.equal(board.draft.title, 'تحديث التطبيق');
  assert.equal(board.live, null, 'a draft is never live');

  const log = await changes.history();
  assert.equal(log.rows.length, 1);
  assert.equal(log.rows[0].action, 'announcement.draft');
  assert.equal(log.rows[0].actor, 'owner');
});

test('an empty or oversized draft is refused and writes nothing', { skip }, async () => {
  await reset();

  for (const bad of [
    { title: '', body: 'نص' },
    { title: 'عنوان', body: '' },
    { title: 'ا'.repeat(81), body: 'نص' },
    { title: 'عنوان', body: 'ا'.repeat(401) },
  ]) {
    assert.equal((await announcements.saveDraft({ ...bad, actor: 'owner' })).ok, false);
  }

  assert.equal(await Announcement.countDocuments({}), 0);
  assert.equal(await AdminChange.countDocuments({}), 0);
});

test('publishing replaces what was live, in one log line', { skip }, async () => {
  await reset();

  await announcements.saveDraft({ title: 'الإعلان الأول', body: 'نص أول.', actor: 'owner' });
  assert.equal((await announcements.publish({ actor: 'owner' })).ok, true);

  await announcements.saveDraft({ title: 'الإعلان الثاني', body: 'نص ثانٍ.', actor: 'owner' });
  const second = await announcements.publish({ actor: 'owner' });
  assert.equal(second.ok, true);
  assert.equal(second.replaced, 'الإعلان الأول');

  const board = await announcements.board();
  assert.equal(board.live.title, 'الإعلان الثاني');
  assert.equal(board.archived[0].title, 'الإعلان الأول');
  assert.equal(await Announcement.countDocuments({}), 2, 'nothing was erased');

  const rows = (await changes.history()).rows;
  assert.deepEqual(rows.map((row) => row.action), [
    'announcement.publish',
    'announcement.draft',
    'announcement.publish',
    'announcement.draft',
  ], 'one line per operation');
  assert.equal(rows[0].detail, 'الإعلان الأول', 'the replaced announcement is named on that line');
});

test('removing takes it down and keeps the record', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'صيانة', body: 'نص.', actor: 'owner' });
  await announcements.publish({ actor: 'owner' });

  assert.equal((await announcements.remove({ actor: 'owner' })).ok, true);

  const board = await announcements.board();
  assert.equal(board.live, null);
  assert.equal(board.archived[0].title, 'صيانة');
  assert.equal((await changes.history()).rows[0].action, 'announcement.remove');
});

test('publishing or removing with nothing there says so', { skip }, async () => {
  await reset();
  assert.equal((await announcements.publish({ actor: 'owner' })).ok, false);
  assert.equal((await announcements.remove({ actor: 'owner' })).ok, false);
  assert.equal(await AdminChange.countDocuments({}), 0);
});

test('the screens and the writes both need a session', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'غير منشور', body: 'نص.', actor: 'owner' });
  const before = await Announcement.countDocuments({});

  for (const path of ['/announcements', '/changes']) {
    assert.match(await (await fetch(base + path)).text(), /العبارة السرية/);
  }

  for (const path of ['/announcements/draft', '/announcements/publish', '/announcements/remove']) {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'title=من%20غير%20إذن&body=نص&ticket=x',
    });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /العبارة السرية/);
  }

  assert.equal(await Announcement.countDocuments({}), before);
  assert.equal(await AdminChange.countDocuments({}), 1, 'only the draft line exists');
});

test('a revoked session cannot write', { skip }, async () => {
  await reset();
  const { token } = await startSession(identity._id);
  const stale = `${COOKIE_NAME}=${token}`;
  await revokeSession(token);

  const res = await fetch(`${base}/announcements/draft`, {
    method: 'POST',
    headers: { cookie: stale, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'title=بلا%20جلسة&body=نص&_csrf=whatever',
  });
  assert.equal(res.status, 200);
  assert.match(await res.text(), /العبارة السرية/);
  assert.equal(await Announcement.countDocuments({}), 0);
});

test('a form without its token is refused before anything runs', { skip }, async () => {
  await reset();

  const noToken = await fetch(`${base}/announcements/draft`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: 'title=بلا%20رمز&body=نص',
  });
  assert.equal(noToken.status, 403);
  assert.match(await noToken.text(), /انتهت صلاحية الصفحة/);

  // A token from another session is not this session's token.
  const other = await startSession(identity._id);
  const otherHtml = await (await fetch(`${base}/announcements`, {
    headers: { cookie: `${COOKIE_NAME}=${other.token}` },
  })).text();
  const otherToken = (otherHtml.match(/name="_csrf" value="([^"]+)"/) || [])[1];

  const crossed = await fetch(`${base}/announcements/draft`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ title: 'رمز آخر', body: 'نص', _csrf: otherToken }).toString(),
  });
  assert.equal(crossed.status, 403);

  assert.equal(await Announcement.countDocuments({}), 0, 'nothing was written');
});

test('the confirmation page writes nothing and says what is local', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'تحديث الحفظ', body: 'نص الإعلان.', actor: 'owner' });

  const asked = await fetch(`${base}/announcements/publish`, await form({}));
  const html = await asked.text();

  assert.equal(asked.status, 200);
  assert.match(html, /انشر هذا الإعلان/);
  assert.match(html, /نعم، انشر/);
  assert.match(html, /لا يقرأ الإعلانات بعد/, 'it says the app does not read announcements yet');
  assert.match(html, /لن يراه أحد هناك/, 'it does not promise the public will see it');
  assert.equal(html.includes('لكل من يفتح التطبيق'), false);
  assert.equal(html.includes('لكل من يفتح'), false);
  assert.equal((await announcements.board()).live, null, 'nothing was published');

  assert.ok(ticketFrom(html), 'the confirmation carries a ticket');
});

test('the confirmation is bound to the exact text that was shown', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'النص الأول', body: 'نص.', actor: 'owner' });

  const page = await (await fetch(`${base}/announcements/publish`, await form({}))).text();
  const ticket = ticketFrom(page);
  assert.ok(ticket);

  // The draft changes after the owner was shown the confirmation.
  await announcements.saveDraft({ title: 'النص الثاني', body: 'نص مختلف.', actor: 'owner' });

  const res = await fetch(`${base}/announcements/publish`, await form({ ticket }));
  assert.match(await res.text(), /انتهت صلاحية التأكيد أو تغيّر نص الإعلان/);
  assert.equal((await announcements.board()).live, null, 'the changed text was not published');
});

test('a confirmation is single-use, and expires', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'لمرة واحدة', body: 'نص.', actor: 'owner' });
  const board = await announcements.board();
  const version = announcements.versionOf(board.draft);

  const first = await confirms.issue({
    action: 'announcement.publish',
    targetId: String(board.draft._id),
    version,
    actor: 'owner',
  });

  const spent = await confirms.consume({
    nonce: first.nonce, action: 'announcement.publish', targetId: String(board.draft._id), version,
  });
  assert.ok(spent, 'the first spend wins');

  const replay = await confirms.consume({
    nonce: first.nonce, action: 'announcement.publish', targetId: String(board.draft._id), version,
  });
  assert.equal(replay, null, 'the second spend loses');

  const expired = await confirms.issue({
    action: 'announcement.publish',
    targetId: String(board.draft._id),
    version,
    actor: 'owner',
    ttlMs: -1000,
  });
  assert.equal(await confirms.consume({
    nonce: expired.nonce, action: 'announcement.publish', targetId: String(board.draft._id), version,
  }), null, 'an expired confirmation is worthless');

  // And it is bound to its action and its target.
  const bound = await confirms.issue({
    action: 'announcement.remove', targetId: String(board.draft._id), version, actor: 'owner',
  });
  assert.equal(await confirms.consume({
    nonce: bound.nonce, action: 'announcement.publish', targetId: String(board.draft._id), version,
  }), null, 'another action cannot spend it');
  assert.equal(await confirms.consume({
    nonce: bound.nonce, action: 'announcement.remove', targetId: 'someone-else', version,
  }), null, 'another target cannot spend it');
});

test('the whole flow through forms, with a replay refused', { skip }, async () => {
  await reset();

  assert.match(await (await fetch(`${base}/announcements/draft`, await form({
    title: 'إعلان من النموذج', body: 'نص من النموذج.',
  }))).text(), /حُفظت المسودة/);

  const page = await (await fetch(`${base}/announcements/publish`, await form({}))).text();
  const ticket = ticketFrom(page);

  const published = await fetch(`${base}/announcements/publish`, await form({ ticket }));
  assert.match(await published.text(), /سُجِّل الإعلان كمنشور/);
  assert.equal((await announcements.board()).live.title, 'إعلان من النموذج');

  // The same ticket, again.
  const replay = await fetch(`${base}/announcements/publish`, await form({ ticket }));
  assert.match(await replay.text(), /انتهت صلاحية التأكيد|لا توجد مسودة لنشرها/);
  assert.equal(
    (await changes.history()).rows.filter((row) => row.action === 'announcement.publish').length,
    1,
    'the replay published nothing',
  );

  // Removal is one explicit step, not two.
  const liveId = String((await announcements.board()).live._id);
  const removed = await fetch(`${base}/announcements/remove`, await form({ id: liveId }));
  assert.match(await removed.text(), /أُزيل الإعلان من اللوحة/);
  assert.equal((await announcements.board()).live, null);
});

test('announcement text is plain text everywhere it appears', { skip }, async () => {
  await reset();
  const hostile = '<script>alert(1)</script>';

  await fetch(`${base}/announcements/draft`, await form({ title: hostile, body: hostile }));

  const page = await (await fetch(`${base}/announcements`, { headers: { cookie } })).text();
  assert.equal(page.includes('<script>alert(1)</script>'), false);
  assert.match(page, /&lt;script&gt;/);

  const confirmHtml = await (await fetch(`${base}/announcements/publish`, await form({}))).text();
  assert.equal(confirmHtml.includes('<script>alert(1)</script>'), false);

  await fetch(`${base}/announcements/publish`, await form({ ticket: ticketFrom(confirmHtml) }));
  const log = await (await fetch(`${base}/changes`, { headers: { cookie } })).text();
  assert.equal(log.includes('<script>alert(1)</script>'), false);
});

test('the change log is append-only', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'سطر واحد', body: 'نص.', actor: 'owner' });
  const before = await AdminChange.find({}).lean();

  for (const path of ['/changes', '/announcements']) {
    for (const method of ['PUT', 'PATCH', 'DELETE']) {
      const res = await fetch(base + path, { method, headers: { cookie } });
      assert.equal(res.status, 404, `${method} ${path} must not exist`);
    }
  }

  const after = await AdminChange.find({}).lean();
  assert.deepEqual(after.map((row) => row.action), before.map((row) => row.action));
});

test('the log page shows what happened, newest first, with no personal data', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'أول إعلان', body: 'نص.', actor: 'owner' });
  await announcements.publish({ actor: 'owner' });
  await announcements.remove({ actor: 'owner' });

  const html = await (await fetch(`${base}/changes`, { headers: { cookie } })).text();
  assert.match(html, /نشر إعلان/);
  assert.match(html, /إزالة إعلان/);
  assert.ok(html.indexOf('إزالة إعلان') < html.indexOf('نشر إعلان'), 'newest first');

  for (const forbidden of ['example.test', '@', 'user0', 'passwordHash', 'الحفظ']) {
    assert.equal(html.includes(forbidden), false, `${forbidden} must not appear`);
  }
});

test('a write whose log line fails leaves nothing published', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'القديم', body: 'نص.', actor: 'owner' });
  await announcements.publish({ actor: 'owner' });
  await announcements.saveDraft({ title: 'الجديد', body: 'نص.', actor: 'owner' });

  const lines = (await changes.history()).rows.length;
  const original = AdminChange.create;
  AdminChange.create = () => { throw new Error('the log is unwritable'); };

  try {
    await assert.rejects(() => announcements.publish({ actor: 'owner' }), /unwritable/);
  } finally {
    AdminChange.create = original;
  }

  const board = await announcements.board();
  assert.equal(board.live.title, 'القديم', 'the old announcement is live again');
  assert.equal(board.draft.title, 'الجديد', 'the new one is still a draft');
  assert.equal((await changes.history()).rows.length, lines, 'no line was written');

  assert.equal((await announcements.publish({ actor: 'owner' })).ok, true);
});

test('two publishes at once leave exactly one live announcement', { skip }, async () => {
  await reset();

  const first = await Announcement.create({ title: 'أ', body: 'نص.', state: 'draft', actor: 'owner' });
  const second = await Announcement.create({ title: 'ب', body: 'نص.', state: 'draft', actor: 'owner' });

  const results = await Promise.all([
    announcements.publish({ id: String(first._id), actor: 'owner' }),
    announcements.publish({ id: String(second._id), actor: 'owner' }),
  ]);

  const ok = results.filter((result) => result.ok);
  assert.ok(ok.length >= 1, 'at least one publish went through');
  assert.equal(await Announcement.countDocuments({ state: 'live' }), 1, 'exactly one announcement is live');

  const publishLines = (await changes.history()).rows
    .filter((row) => row.action === 'announcement.publish');
  assert.equal(publishLines.length, ok.length, 'every publish that happened is in the log, and no other');
});

test('the database itself refuses a second live announcement', { skip }, async () => {
  await reset();
  await Announcement.create({ title: 'حي', body: 'نص.', state: 'live', actor: 'owner' });

  await assert.rejects(
    () => Announcement.create({ title: 'حي آخر', body: 'نص.', state: 'live', actor: 'owner' }),
    (error) => error.code === 11000,
    'the unique index is the guarantee, not the code that happens to run',
  );
});

test('an edit cannot overwrite a newer edit from another tab', { skip }, async () => {
  await reset();
  await fetch(`${base}/announcements/draft`, await form({ title: 'النسخة الأولى', body: 'نص.' }));

  const stale = await versionOfPage();
  assert.ok(stale, 'the form carries the version it was rendered from');

  // Another tab saves first.
  await fetch(`${base}/announcements/draft`, await form({ title: 'النسخة الثانية', body: 'نص.' }));

  const res = await fetch(`${base}/announcements/draft`, await form({
    title: 'النسخة الثالثة', body: 'نص.', version: stale,
  }));
  assert.match(await res.text(), /تغيّر النص في نافذة أخرى/);
  assert.equal((await announcements.board()).draft.title, 'النسخة الثانية', 'the newer edit stands');
});

test('a confirmation fails closed when another tab publishes first', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'الأول', body: 'نص.', actor: 'owner' });
  await announcements.publish({ actor: 'owner' });
  await announcements.saveDraft({ title: 'الثاني', body: 'نص.', actor: 'owner' });

  const page = await (await fetch(`${base}/announcements/publish`, await form({}))).text();
  const ticket = ticketFrom(page);
  assert.ok(ticket);

  // A second tab publishes something else while this confirmation sits open.
  const other = await Announcement.create({ title: 'الثالث', body: 'نص.', state: 'draft', actor: 'owner' });
  await announcements.publish({ id: String(other._id), actor: 'owner' });
  assert.equal((await announcements.board()).live.title, 'الثالث');

  const res = await fetch(`${base}/announcements/publish`, await form({ ticket }));
  assert.match(await res.text(), /انتهت صلاحية التأكيد/);
  assert.equal((await announcements.board()).live.title, 'الثالث', 'the other tab stands');
  assert.equal((await announcements.board()).draft.title, 'الثاني', 'nothing was published from the stale tab');
});

test('an announcement has a last day, and it is enforced', { skip }, async () => {
  await reset();

  const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const saved = await announcements.saveDraft({
    title: 'صيانة قصيرة', body: 'نص.', expiresOn: future, actor: 'owner',
  });
  assert.equal(saved.ok, true);
  assert.equal((await announcements.board()).draft.expiresOn, future);

  const page = await (await fetch(`${base}/announcements`, { headers: { cookie } })).text();
  assert.match(page, /ينتهي في/);
  assert.match(page, /name="expiresOn"/, 'the composer carries the date field');

  // A day that has already passed, and a day that is not a day.
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  assert.equal((await announcements.saveDraft({
    title: 'قديم', body: 'نص.', expiresOn: yesterday, actor: 'owner',
  })).reason, 'expiry-past');
  assert.equal((await announcements.saveDraft({
    title: 'خطأ', body: 'نص.', expiresOn: '2026-02-31', actor: 'owner',
  })).reason, 'expiry-invalid');
});

test('an announcement past its last day is shown as over, not kept quietly', { skip }, async () => {
  await reset();

  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  await Announcement.create({
    title: 'انتهى إعلانه', body: 'نص.', state: 'live', actor: 'owner', expiresOn: yesterday, publishedAt: new Date(),
  });

  const board = await announcements.board();
  assert.equal(board.live.title, 'انتهى إعلانه');
  assert.equal(board.over, true, 'the board knows it is over');
  assert.equal(announcements.isShowing(board.live), false, 'a renderer must not show it');

  const page = await (await fetch(`${base}/announcements`, { headers: { cookie } })).text();
  assert.match(page, /انتهى/, 'the screen says it ended');
  assert.match(page, /لم يعد يُعرض/);
  assert.match(page, /إزالة الآن/);
});

test('the log keeps the text people saw, not just the title', { skip }, async () => {
  await reset();
  const body = 'سيتوقف التطبيق نصف ساعة مساء الخميس لإصلاح تحميل المصحف، ثم يعود كما هو.';

  await announcements.saveDraft({ title: 'توقف قصير', body, expiresOn: null, actor: 'owner' });
  await announcements.publish({ actor: 'owner' });

  const published = (await changes.history()).rows.find((row) => row.action === 'announcement.publish');
  assert.equal(published.body, body, 'the published line carries the body');
  assert.equal(published.summary, 'توقف قصير');

  const page = await (await fetch(`${base}/changes`, { headers: { cookie } })).text();
  assert.match(page, /النص كما نُشر/);
  assert.ok(page.includes(body), 'the log page can show what was published');
});

test('removal is one step, logged, and fails closed on a stale id', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'إعلان', body: 'نص.', actor: 'owner' });
  await announcements.publish({ actor: 'owner' });
  const liveId = String((await announcements.board()).live._id);

  const removed = await fetch(`${base}/announcements/remove`, await form({ id: liveId }));
  assert.match(await removed.text(), /أُزيل الإعلان من اللوحة/);
  assert.equal((await announcements.board()).live, null);
  assert.equal((await changes.history()).rows[0].action, 'announcement.remove');

  // The same id again: nothing is live under it any more.
  const again = await fetch(`${base}/announcements/remove`, await form({ id: liveId }));
  assert.match(await again.text(), /لم يعد منشورًا/);
  assert.equal(
    (await changes.history()).rows.filter((row) => row.action === 'announcement.remove').length,
    1,
    'no second removal line',
  );
});

test('changing the end date after the confirmation also invalidates it', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'نص ثابت', body: 'نص.', expiresOn: null, actor: 'owner' });

  const page = await (await fetch(`${base}/announcements/publish`, await form({}))).text();
  const ticket = ticketFrom(page);
  assert.ok(ticket);

  const future = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
  await announcements.saveDraft({
    title: 'نص ثابت', body: 'نص.', expiresOn: future, actor: 'owner',
  });

  const res = await fetch(`${base}/announcements/publish`, await form({ ticket }));
  assert.match(await res.text(), /انتهت صلاحية التأكيد/);
  assert.equal((await announcements.board()).live, null);
});

test('a chosen end date is legible in words, not only in the picker', { skip }, async () => {
  await reset();
  await announcements.saveDraft({
    title: 'إعلان بموعد', body: 'نص.', expiresOn: '2026-12-18', actor: 'owner',
  });

  const page = await (await fetch(`${base}/announcements`, { headers: { cookie } })).text();
  assert.match(page, /id="expiryWords"/);
  assert.match(page, /ينتهي في <bdi>١٨ ديسمبر ٢٠٢٦<\/bdi>/, 'the day is written out beside the field');

  // The published card uses the same words.
  await announcements.publish({ actor: 'owner' });
  const live = await (await fetch(`${base}/announcements`, { headers: { cookie } })).text();
  assert.match(live, /ينتهي في <bdi>١٨ ديسمبر ٢٠٢٦<\/bdi>/);

  // And the confirmation screen shows the day the owner is agreeing to.
  await announcements.saveDraft({
    title: 'إعلان آخر', body: 'نص.', expiresOn: '2026-12-25', actor: 'owner',
  });
  const confirmHtml = await (await fetch(`${base}/announcements/publish`, await form({}))).text();
  assert.match(confirmHtml, /ينتهي في <bdi>٢٥ ديسمبر ٢٠٢٦<\/bdi>/);
});
