/**
 * Announcements and the change log.
 *
 * What these tests hold: a draft is a draft and never shows as live; publishing
 * and removing are explicit writes that land in the log with the admin who did
 * them; only one announcement is live at a time; nothing is deleted; the log is
 * append-only; and none of it answers or writes without a session.
 */
const test = require('node:test');
const assert = require('node:assert');
const { once } = require('node:events');

process.env.ADMIN_SECRET = 'test-admin-secret-that-is-long-enough-32';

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
const AdminIdentity = require('../src/models/AdminIdentity.model');
const announcements = require('../src/admin/data/announcements');
const changes = require('../src/admin/data/changes');
const { buildAdminApp } = require('../src/admin/app');
const { startSession, COOKIE_NAME } = require('../src/admin/session');

let mongo;
let server;
let base;
let cookie;

const reset = async () => {
  await Announcement.deleteMany({});
  await AdminChange.deleteMany({});
};

const form = (body) => ({
  method: 'POST',
  headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(body).toString(),
});

test.before(async () => {
  if (skip) return;
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await reset();

  const identity = await AdminIdentity.create({
    username: 'owner',
    passwordHash: '$2b$12$notarealhashnotarealhashnotarealhashnotarealhashnotareal',
    totpSecretSealed: 'sealed-for-test',
    recoveryCodes: [],
  });
  const { token } = await startSession(identity._id);
  cookie = `${COOKIE_NAME}=${token}`;

  const app = buildAdminApp();
  server = app.listen(0, '127.0.0.1');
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

  const out = await announcements.saveDraft({
    title: 'تحديث التطبيق',
    body: 'أضفنا وضع الحفظ بدون إنترنت.',
    actor: 'owner',
  });
  assert.equal(out.ok, true);

  const board = await announcements.board();
  assert.equal(board.draft.title, 'تحديث التطبيق');
  assert.equal(board.live, null, 'a draft is never live');
  assert.equal(board.archived.length, 0);

  const log = await changes.history();
  assert.equal(log.rows.length, 1);
  assert.equal(log.rows[0].action, 'announcement.draft');
  assert.equal(log.rows[0].actor, 'owner');
  assert.equal(log.rows[0].summary, 'تحديث التطبيق');
  assert.ok(log.rows[0].at instanceof Date);
});

test('an empty or oversized draft is refused and writes nothing', { skip }, async () => {
  await reset();

  for (const bad of [
    { title: '', body: 'نص' },
    { title: 'عنوان', body: '' },
    { title: 'ا'.repeat(81), body: 'نص' },
    { title: 'عنوان', body: 'ا'.repeat(401) },
  ]) {
    const out = await announcements.saveDraft({ ...bad, actor: 'owner' });
    assert.equal(out.ok, false, `${JSON.stringify(bad).slice(0, 30)} must be refused`);
  }

  assert.equal(await Announcement.countDocuments({}), 0, 'nothing was saved');
  assert.equal(await AdminChange.countDocuments({}), 0, 'nothing was logged');
});

test('publishing is explicit, and it retires what was live', { skip }, async () => {
  await reset();

  await announcements.saveDraft({ title: 'الإعلان الأول', body: 'نص أول.', actor: 'owner' });
  const first = await announcements.publish({ actor: 'owner' });
  assert.equal(first.ok, true);

  let board = await announcements.board();
  assert.equal(board.live.title, 'الإعلان الأول');
  assert.equal(board.draft, null, 'the draft became the live one');

  await announcements.saveDraft({ title: 'الإعلان الثاني', body: 'نص ثانٍ.', actor: 'owner' });
  const second = await announcements.publish({ actor: 'owner' });
  assert.equal(second.ok, true);
  assert.equal(second.retired, 'الإعلان الأول');

  board = await announcements.board();
  assert.equal(board.live.title, 'الإعلان الثاني', 'only one announcement is ever live');
  assert.equal(board.archived[0].title, 'الإعلان الأول', 'the older one is archived, not deleted');
  assert.equal(await Announcement.countDocuments({}), 2, 'nothing was erased');

  const actions = (await changes.history()).rows.map((row) => row.action);
  assert.deepEqual(actions, [
    'announcement.publish',
    'announcement.retire',
    'announcement.draft',
    'announcement.publish',
    'announcement.draft',
  ], 'every move is in the log, newest first');
});

test('removing takes it down and keeps the record', { skip }, async () => {
  await reset();

  await announcements.saveDraft({ title: 'صيانة', body: 'الموقع سيتوقف قليلًا الليلة.', actor: 'owner' });
  await announcements.publish({ actor: 'owner' });

  const out = await announcements.remove({ actor: 'owner' });
  assert.equal(out.ok, true);

  const board = await announcements.board();
  assert.equal(board.live, null, 'the app shows nothing again');
  assert.equal(board.archived[0].title, 'صيانة');
  assert.ok(board.archived[0].archivedAt instanceof Date);

  const log = (await changes.history()).rows;
  assert.equal(log[0].action, 'announcement.remove');
  assert.equal(await Announcement.countDocuments({}), 1, 'the announcement still exists');
});

test('publishing or removing with nothing there says so', { skip }, async () => {
  await reset();

  assert.equal((await announcements.publish({ actor: 'owner' })).ok, false);
  assert.equal((await announcements.remove({ actor: 'owner' })).ok, false);
  assert.equal(await AdminChange.countDocuments({}), 0);
});

test('the screens need a session, and the writes do not happen without one', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'غير منشور', body: 'نص.', actor: 'owner' });
  const before = await Announcement.countDocuments({});
  const logBefore = await AdminChange.countDocuments({});

  for (const path of ['/announcements', '/changes']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /العبارة السرية/);
  }

  for (const path of ['/announcements/draft', '/announcements/publish', '/announcements/remove']) {
    const res = await fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'title=من%20غير%20إذن&body=نص',
    });
    assert.equal(res.status, 200);
    assert.match(await res.text(), /العبارة السرية/);
  }

  assert.equal(await Announcement.countDocuments({}), before, 'no announcement was written');
  assert.equal(await AdminChange.countDocuments({}), logBefore, 'no log line was written');
});

test('the log is append-only: nothing edits or deletes a line', { skip }, async () => {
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
  assert.equal(after.length, before.length);
  assert.deepEqual(after.map((row) => row.action), before.map((row) => row.action));
});

test('the announcements screen shows the draft as a preview and the live state', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'عنوان المسودة', body: 'نص المسودة.', actor: 'owner' });

  let html = await (await fetch(base + '/announcements', { headers: { cookie } })).text();
  assert.match(html, /عنوان المسودة/);
  assert.match(html, /كما يظهر داخل التطبيق/, 'the preview panel is there');
  assert.match(html, /نشر الآن/, 'publishing is an explicit button');
  assert.match(html, /حفظ المسودة/, 'the composer is there');
  assert.match(html, />مسودة</, 'the draft is labelled a draft');
  assert.match(html, /لا يوجد إعلان منشور الآن/);

  await announcements.publish({ actor: 'owner' });
  html = await (await fetch(base + '/announcements', { headers: { cookie } })).text();
  assert.match(html, /المنشور الآن/);
  assert.match(html, /إزالة/);
  assert.equal(html.includes('لا يوجد إعلان منشور الآن'), false);
});

test('the change log page lists what happened, newest first, with no personal data', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'أول إعلان', body: 'نص.', actor: 'owner' });
  await announcements.publish({ actor: 'owner' });
  await announcements.remove({ actor: 'owner' });

  const html = await (await fetch(base + '/changes', { headers: { cookie } })).text();

  assert.match(html, /نشر إعلان/);
  assert.match(html, /إزالة إعلان/);
  assert.match(html, /أول إعلان/);
  assert.match(html, /صفحة|سجل/);

  const published = html.indexOf('نشر إعلان');
  const removed = html.indexOf('إزالة إعلان');
  assert.ok(removed < published, 'the newest line comes first');

  for (const forbidden of ['example.test', '@', 'user0', 'passwordHash', 'الحفظ']) {
    assert.equal(html.includes(forbidden), false, `${forbidden} must not appear in the log`);
  }
});

test('a form post drives the whole flow through the door', { skip }, async () => {
  await reset();

  const saved = await fetch(base + '/announcements/draft', form({
    title: 'إعلان من النموذج',
    body: 'نص من النموذج.',
  }));
  assert.equal(saved.status, 200);
  assert.match(await saved.text(), /حُفظت المسودة/);

  const published = await fetch(base + '/announcements/publish', form({}));
  assert.equal(published.status, 200);
  assert.match(await published.text(), /نُشر الإعلان/);

  const board = await announcements.board();
  assert.equal(board.live.title, 'إعلان من النموذج');

  const removed = await fetch(base + '/announcements/remove', form({}));
  assert.match(await removed.text(), /أُزيل الإعلان/);
  assert.equal((await announcements.board()).live, null);

  const log = (await changes.history()).rows.map((row) => row.action);
  assert.deepEqual(log, ['announcement.remove', 'announcement.publish', 'announcement.draft']);
});
