/**
 * Managing people from the door: filtering the list, suspending an account,
 * giving it back, and pausing new signups.
 *
 * What these tests hold: the list still reads only the approved fields; the
 * filters narrow it and never widen what is fetched; suspension is two steps,
 * reasoned, logged, reversible, and refuses a protected account; reactivation is
 * one step and logged; a paused door creates no account and says so; and a
 * suspended account can neither log in nor keep using the session it had.
 */
const test = require('node:test');
const assert = require('node:assert');
const { once } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const bcrypt = require('bcrypt');

process.env.ADMIN_SECRET = 'test-admin-secret-that-is-long-enough-32';
process.env.ADMIN_RATE_MAX = '5000';
process.env.ADMIN_PROTECTED_EMAILS = 'owner@thabat.test';
process.env.JWT_SECRET = 'test-user-jwt-secret-that-is-long-enough-32';

let MongoMemoryServer;
let mongoose;
try {
  ({ MongoMemoryServer } = require('mongodb-memory-server'));
  mongoose = require('mongoose');
} catch (error) {
  MongoMemoryServer = null;
}

const skip = MongoMemoryServer ? false : 'mongodb-memory-server is not installed';

const User = require('../src/models/User.model');
const AdminChange = require('../src/models/AdminChange.model');
const AdminConfirm = require('../src/models/AdminConfirm.model');
const AdminSetting = require('../src/models/AdminSetting.model');
const AdminIdentity = require('../src/models/AdminIdentity.model');
const accounts = require('../src/admin/data/accounts');
const settings = require('../src/admin/data/settings');
const changes = require('../src/admin/data/changes');
const { buildAdminApp } = require('../src/admin/app');
const { startSession, COOKIE_NAME } = require('../src/admin/session');
const { signUserToken } = require('../src/utils/tokens');
const authController = require('../src/controllers/auth.controller');
const { protect } = require('../src/middleware/auth.middleware');

let mongo;
let server;
let base;
let cookie;
let identity;

const PASSWORD = 'correct horse battery staple';

const seed = async () => {
  await User.deleteMany({});
  await AdminChange.deleteMany({});
  await AdminConfirm.deleteMany({});
  await AdminSetting.deleteMany({});

  await User.create([
    {
      name: 'مريم عبد الرحمن',
      email: 'maryam@example.test',
      passwordHash: await bcrypt.hash(PASSWORD, 4),
      createdAt: new Date('2026-12-01T10:00:00Z'),
    },
    {
      name: 'يوسف الشريف',
      email: 'yusuf@example.test',
      passwordHash: await bcrypt.hash(PASSWORD, 4),
      createdAt: new Date('2026-12-10T10:00:00Z'),
    },
    {
      name: 'Owner Account',
      email: 'owner@thabat.test',
      passwordHash: await bcrypt.hash(PASSWORD, 4),
      createdAt: new Date('2026-11-01T10:00:00Z'),
    },
  ]);
};

const csrfOf = async (path) => {
  const html = await (await fetch(base + path, { headers: { cookie } })).text();
  return (html.match(/name="_csrf" value="([^"]+)"/) || [])[1] || '';
};

const post = async (path, body) => fetch(base + path, {
  method: 'POST',
  headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ ...body, _csrf: await csrfOf('/accounts') }).toString(),
});

const ticketFrom = (html) => (html.match(/name="ticket" value="([^"]+)"/) || [])[1];
const accountId = async (email) => String((await User.findOne({ email }).lean())._id);

const res = () => {
  const out = { statusCode: 200, body: null };
  out.status = (code) => { out.statusCode = code; return out; };
  out.json = (body) => { out.body = body; return out; };
  return out;
};

test.before(async () => {
  if (skip) return;
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seed();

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

/* ------------------------------------------------------------------ */
/* The list                                                            */
/* ------------------------------------------------------------------ */

test('the list filters by name, email and signup date without fetching more', { skip }, async () => {
  await seed();

  const byName = await accounts.listAccounts({ q: 'مريم' });
  assert.equal(byName.total, 1);
  assert.equal(byName.rows[0].email, 'maryam@example.test');

  const byEmail = await accounts.listAccounts({ q: 'yusuf@' });
  assert.equal(byEmail.total, 1);

  const byDay = await accounts.listAccounts({ from: '2026-12-10', to: '2026-12-10' });
  assert.equal(byDay.total, 1, 'a single day includes everything registered that day');
  assert.equal(byDay.rows[0].email, 'yusuf@example.test');

  const range = await accounts.listAccounts({ from: '2026-12-01', to: '2026-12-10' });
  assert.equal(range.total, 2);

  const both = await accounts.listAccounts({ q: 'example.test', from: '2026-12-02' });
  assert.equal(both.total, 1);

  const none = await accounts.listAccounts({ q: 'لا أحد بهذا الاسم' });
  assert.equal(none.total, 0);

  for (const row of range.rows) {
    assert.deepEqual(Object.keys(row).sort(), ['_id', 'createdAt', 'email', 'name', 'suspendedAt']);
  }
});

test('a nonsense date is ignored rather than trusted', { skip }, async () => {
  await seed();
  const listed = await accounts.listAccounts({ from: '2026-02-31', to: 'nonsense' });
  assert.equal(listed.total, 3);
  assert.equal(listed.from, '');
  assert.equal(listed.to, '');
});

test('the accounts screen carries the filters and a way into one account', { skip }, async () => {
  await seed();
  const id = await accountId('maryam@example.test');

  const html = await (await fetch(`${base}/accounts`, { headers: { cookie } })).text();
  assert.match(html, /name="from" type="date"/);
  assert.match(html, /name="to" type="date"/);
  assert.ok(html.includes(`/accounts/${id}`), 'the row links to the account');

  const filtered = await post('/accounts', { q: 'مريم' });
  assert.match(await filtered.text(), /نتائج التصفية/);

  const one = await (await fetch(`${base}/accounts/${id}`, { headers: { cookie } })).text();
  assert.match(one, /مريم عبد الرحمن/);
  assert.match(one, /نشط/);
  assert.match(one, /سبب الإيقاف/);

  const missing = await fetch(`${base}/accounts/${'0'.repeat(24)}`, { headers: { cookie } });
  assert.equal(missing.status, 404);
});

/* ------------------------------------------------------------------ */
/* Suspension                                                          */
/* ------------------------------------------------------------------ */

test('suspension is two steps, reasoned, logged and reversible', { skip }, async () => {
  await seed();
  const id = await accountId('maryam@example.test');

  // A reason is required before the confirmation is even offered.
  const noReason = await post(`/accounts/${id}/suspend`, { id });
  assert.match(await noReason.text(), /سبب الإيقاف مطلوب/);
  assert.equal((await User.findById(id).lean()).suspendedAt, null);

  const asked = await post(`/accounts/${id}/suspend`, { id, reason: 'إساءة استخدام في المجتمع' });
  const askedHtml = await asked.text();
  assert.match(askedHtml, /أوقف هذا الحساب/);
  assert.match(askedHtml, /إساءة استخدام في المجتمع/, 'the reason is on the confirmation');
  assert.equal((await User.findById(id).lean()).suspendedAt, null, 'the question writes nothing');
  assert.equal((await changes.history()).rows.length, 0, 'and logs nothing');

  const ticket = ticketFrom(askedHtml);
  const confirmed = await post(`/accounts/${id}/suspend`, {
    id, reason: 'إساءة استخدام في المجتمع', ticket,
  });
  assert.match(await confirmed.text(), /أُوقف الحساب/);

  const after = await User.findById(id).lean();
  assert.ok(after.suspendedAt instanceof Date);
  assert.equal(after.suspensionReason, 'إساءة استخدام في المجتمع');
  assert.equal(after.suspendedBy, 'owner');
  assert.equal(after.tokenVersion, 1, 'the sessions it was holding are ended');

  const line = (await changes.history()).rows[0];
  assert.equal(line.action, 'account.suspend');
  assert.equal(line.summary, 'maryam@example.test');
  assert.equal(line.detail, 'إساءة استخدام في المجتمع');

  // Giving it back is one step.
  const back = await post(`/accounts/${id}/reactivate`, { id });
  assert.match(await back.text(), /أُعيد الحساب/);
  const restored = await User.findById(id).lean();
  assert.equal(restored.suspendedAt, null);
  assert.equal(restored.suspensionReason, null);
  assert.equal((await changes.history()).rows[0].action, 'account.reactivate');
  assert.equal(await User.countDocuments({}), 3, 'nothing was ever deleted');
});

test('the owner account and the admin identity cannot be suspended', { skip }, async () => {
  await seed();

  const ownerAccount = await accountId('owner@thabat.test');
  const refused = await post(`/accounts/${ownerAccount}/suspend`, { id: ownerAccount, reason: 'تجربة' });
  const refusedHtml = await refused.text();
  assert.match(refusedHtml, /حساب محمي/);
  assert.equal(refusedHtml.includes('name="ticket"'), false, 'the confirmation is never offered');
  assert.equal((await User.findById(ownerAccount).lean()).suspendedAt, null);

  // An admin identity whose username is an email is protected the same way.
  await AdminIdentity.create({
    username: 'second@thabat.test',
    passwordHash: '$2b$12$notarealhashnotarealhashnotarealhashnotarealhashnotareal',
    totpSecretSealed: 'sealed',
    recoveryCodes: [],
  });
  const other = await User.create({
    name: 'Second Admin',
    email: 'second@thabat.test',
    passwordHash: '$2b$12$notarealhashnotarealhashnotarealhashnotarealhashnotareal',
  });
  const second = await post(`/accounts/${other._id}/suspend`, { id: String(other._id), reason: 'تجربة' });
  assert.match(await second.text(), /حساب محمي/);
  assert.equal((await User.findById(other._id).lean()).suspendedAt, null);

  assert.equal(await AdminChange.countDocuments({}), 0, 'a refusal is not an action');
});

test('a suspended account cannot log in or use its old session', { skip }, async () => {
  await seed();
  const id = await accountId('yusuf@example.test');
  const before = await User.findById(id).lean();

  await accounts.suspend({ id, reason: 'اختبار', actor: 'owner' });

  // Logging in.
  const loginRes = res();
  await authController.login({ body: { email: 'yusuf@example.test', password: PASSWORD } }, loginRes);
  assert.equal(loginRes.statusCode, 403);
  assert.match(loginRes.body.message, /موقوف/);

  // A session that was already open.
  const token = signUserToken({ _id: id, tokenVersion: before.tokenVersion });
  const protectedRes = res();
  let passed = false;
  await protect({ headers: { authorization: `Bearer ${token}` } }, protectedRes, () => { passed = true; });
  assert.equal(passed, false, 'the middleware refuses');
  assert.equal(protectedRes.statusCode, 401, 'the token version no longer matches');
});

/* ------------------------------------------------------------------ */
/* Signups                                                             */
/* ------------------------------------------------------------------ */

test('pausing signups is two steps, and the public door says so', { skip }, async () => {
  await seed();

  const asked = await post('/signups/pause', { reason: 'مراجعة الجودة' });
  const askedHtml = await asked.text();
  assert.match(askedHtml, /أوقف التسجيل الجديد/);
  assert.match(askedHtml, /مراجعة الجودة/);
  assert.equal(await AdminSetting.countDocuments({}), 0, 'the question writes nothing');

  const ticket = ticketFrom(askedHtml);
  const confirmed = await post('/signups/pause', { reason: 'مراجعة الجودة', ticket });
  assert.match(await confirmed.text(), /أُوقف التسجيل/);

  const state = await settings.read();
  assert.equal(state.signupsPaused, true);
  assert.equal(state.signupsPausedReason, 'مراجعة الجودة');
  assert.equal((await changes.history()).rows[0].action, 'signups.pause');

  // A visitor trying to register gets a plain message, and no account is made.
  const registerRes = res();
  await authController.register({
    body: { name: 'زائر', email: 'visitor@example.test', password: 'a-long-enough-password' },
  }, registerRes);
  assert.equal(registerRes.statusCode, 503);
  assert.match(registerRes.body.message, /التسجيل متوقف مؤقتًا/);
  assert.equal(await User.countDocuments({ email: 'visitor@example.test' }), 0);

  // The dashboard says it too.
  const dashboard = await (await fetch(`${base}/`, { headers: { cookie } })).text();
  assert.match(dashboard, /متوقف/);
  assert.match(dashboard, /مراجعة الجودة/);

  // And opening it again is one step.
  const reopened = await post('/signups/resume', {});
  assert.match(await reopened.text(), /فُتح التسجيل/);
  assert.equal((await settings.read()).signupsPaused, false);
  assert.equal((await changes.history()).rows[0].action, 'signups.resume');

  const registerAgain = res();
  await authController.register({
    body: { name: 'زائر', email: 'visitor2@example.test', password: 'a-long-enough-password' },
  }, registerAgain);
  assert.equal(registerAgain.statusCode, 201);
});

test('every new write needs a session and a form token', { skip }, async () => {
  await seed();
  const id = await accountId('maryam@example.test');

  for (const path of [
    `/accounts/${id}/suspend`, `/accounts/${id}/reactivate`, '/signups/pause', '/signups/resume',
  ]) {
    const noSession = await fetch(base + path, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'reason=x&ticket=y',
    });
    assert.equal(noSession.status, 200);
    assert.match(await noSession.text(), /العبارة السرية/);

    const noToken = await fetch(base + path, {
      method: 'POST',
      headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: 'reason=x&ticket=y',
    });
    assert.equal(noToken.status, 403, `${path} without its token`);
  }

  assert.equal((await User.findById(id).lean()).suspendedAt, null);
  assert.equal(await AdminSetting.countDocuments({}), 0);
  assert.equal(await AdminChange.countDocuments({}), 0);
});

test('a stale confirmation cannot suspend a different account', { skip }, async () => {
  await seed();
  const maryam = await accountId('maryam@example.test');
  const yusuf = await accountId('yusuf@example.test');

  const asked = await (await post(`/accounts/${maryam}/suspend`, { id: maryam, reason: 'سبب' })).text();
  const ticket = ticketFrom(asked);

  // The account changes after the page was shown.
  await User.updateOne({ _id: maryam }, { $set: { name: 'اسم آخر' } });

  const res2 = await post(`/accounts/${maryam}/suspend`, { id: maryam, reason: 'سبب', ticket });
  assert.match(await res2.text(), /انتهت صلاحية التأكيد/);
  assert.equal((await User.findById(maryam).lean()).suspendedAt, null);

  // And the ticket is not usable on another account at all.
  const crossed = await post(`/accounts/${yusuf}/suspend`, { id: yusuf, reason: 'سبب', ticket });
  assert.match(await crossed.text(), /انتهت صلاحية التأكيد/);
  assert.equal((await User.findById(yusuf).lean()).suspendedAt, null);
  assert.equal(await AdminChange.countDocuments({}), 0);
});

test('the log records the new actions and stays append-only', { skip }, async () => {
  await seed();
  const id = await accountId('maryam@example.test');

  await accounts.suspend({ id, reason: 'سبب', actor: 'owner' });
  await accounts.reactivate({ id, actor: 'owner' });
  await settings.pause({ reason: 'سبب', actor: 'owner' });
  await settings.resume({ actor: 'owner' });

  const page = await (await fetch(`${base}/changes`, { headers: { cookie } })).text();
  for (const label of ['إيقاف حساب', 'إعادة حساب', 'إيقاف التسجيل', 'فتح التسجيل']) {
    assert.ok(page.includes(label), `${label} appears in the log`);
  }

  const before = (await changes.history()).rows.length;
  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    assert.equal((await fetch(`${base}/accounts/${id}`, { method, headers: { cookie } })).status, 404);
    assert.equal((await fetch(`${base}/signups/pause`, { method, headers: { cookie } })).status, 404);
  }
  assert.equal((await changes.history()).rows.length, before);
});
test('the structural guard alone protects an account that can open the door', { skip }, async () => {
  await seed();

  // A door identity, and the application account it belongs to.
  await AdminIdentity.create({
    username: 'keeper@thabat.test',
    passwordHash: '$2b$12$notarealhashnotarealhashnotarealhashnotarealhashnotareal',
    totpSecretSealed: 'sealed',
    recoveryCodes: [],
  });
  const keeper = await User.create({
    name: 'حساب المدير',
    email: 'keeper@thabat.test',
    passwordHash: await bcrypt.hash(PASSWORD, 4),
  });
  const id = String(keeper._id);

  // The environment names nothing at all.
  const saved = process.env.ADMIN_PROTECTED_EMAILS;
  process.env.ADMIN_PROTECTED_EMAILS = '';
  try {
    assert.equal((await accounts.protectedEmails()).has('keeper@thabat.test'), true,
      'read from the database, not from the environment');

    const refused = await post(`/accounts/${id}/suspend`, { id, reason: 'تجربة' });
    const html = await refused.text();
    assert.match(html, /حساب محمي/);
    assert.equal(html.includes('name="ticket"'), false, 'the confirmation is never offered');
    assert.equal(html.includes('name="reason"'), false, 'no reason is even asked for');

    // And underneath, so no page can get around it.
    const direct = await accounts.suspend({ id, reason: 'تجربة', actor: 'owner' });
    assert.equal(direct.ok, false);
    assert.equal(direct.reason, 'protected');

    assert.equal((await User.findById(id).lean()).suspendedAt, null);
    assert.equal(await AdminConfirm.countDocuments({}), 0, 'no ticket was ever issued');
    assert.equal(await AdminChange.countDocuments({}), 0, 'a refusal is not an action');
  } finally {
    if (saved === undefined) delete process.env.ADMIN_PROTECTED_EMAILS;
    else process.env.ADMIN_PROTECTED_EMAILS = saved;
  }
});

test('no personal address is written into the tracked tree', { skip }, async () => {
  const { execFileSync } = require('node:child_process');
  const root = path.join(__dirname, '..');
  const files = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter(Boolean);

  const offenders = [];
  for (const file of files) {
    const text = fs.readFileSync(path.join(root, file), 'utf8');
    // Any free-mail address at all: the fixtures use example.test and thabat.test.
    const found = text.match(/[a-z0-9._%+-]+@(gmail|googlemail|yahoo|hotmail|outlook|icloud|proton)\.[a-z.]+/gi) || [];
    for (const address of new Set(found.map((value) => value.toLowerCase()))) {
      offenders.push(`${file}: ${address}`);
    }
  }

  assert.deepEqual(offenders, [], 'a public repository must not carry a personal address');
});
