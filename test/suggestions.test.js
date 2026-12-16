/**
 * The suggestion box as a running server: the page, the endpoint, the filter in
 * the middle, and the inbox on the other side.
 *
 * What these hold: a clean suggestion is stored and reaches the inbox; a flagged
 * one is stored too, marked, and answers the visitor exactly like a clean one, so
 * the filter cannot be searched from outside; the text is never rewritten; the
 * public side never lists anything; the inbox shows a name or says there is none,
 * and never an email; and the rate limiter and the length cap stop one person
 * filling the box.
 */
const test = require('node:test');
const assert = require('node:assert');
const { once } = require('node:events');

process.env.JWT_SECRET = 'test-jwt-secret-for-the-suggestion-box';
process.env.ADMIN_SECRET = 'test-admin-secret-that-is-long-enough-32';
process.env.ADMIN_PATH = '/x-ops-test';
// Three an hour per address, so the limiter can be reached inside one test.
process.env.SUGGEST_RATE_MAX = '3';

let MongoMemoryServer;
let mongoose;
try {
  ({ MongoMemoryServer } = require('mongodb-memory-server'));
  mongoose = require('mongoose');
} catch (error) {
  MongoMemoryServer = null;
}

const skip = MongoMemoryServer ? false : 'mongodb-memory-server is not installed';

const app = require('../src/app');
const Suggestion = require('../src/models/Suggestion.model');
const AdminIdentity = require('../src/models/AdminIdentity.model');
const AdminChange = require('../src/models/AdminChange.model');
const User = require('../src/models/User.model');
const { startSession, COOKIE_NAME } = require('../src/admin/session');
const { signUserToken } = require('../src/utils/tokens');

const ADMIN = process.env.ADMIN_PATH;

let mongo;
let server;
let base;
let cookie;
let account;
let token;

const reset = async () => {
  await Suggestion.deleteMany({});
  await AdminChange.deleteMany({});
};

/** A different client address per call, so one test's budget is its own. */
let counter = 0;
const nextIp = () => {
  counter += 1;
  return `203.0.113.${counter % 250}`;
};

const post = async (path, { body, headers = {}, form = false } = {}) => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'x-forwarded-for': nextIp(),
      ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : { 'content-type': 'application/json' }),
      ...headers,
    },
    body: form ? new URLSearchParams(body).toString() : JSON.stringify(body || {}),
  });

  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch (error) {
    json = null;
  }

  return { status: response.status, text, json };
};

const submitAs = (body, { token: bearer, ip } = {}) => fetch(`${base}/api/suggestions`, {
  method: 'POST',
  headers: {
    'content-type': 'application/json',
    'x-forwarded-for': ip || nextIp(),
    ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
  },
  body: JSON.stringify(body),
});

const adminGet = async (path) => {
  const response = await fetch(`${base}${ADMIN}${path}`, { headers: { cookie } });
  return { status: response.status, text: await response.text() };
};

const csrfOf = (html) => (html.match(/name="_csrf" value="([^"]+)"/) || [])[1] || '';

/*
 * The form token comes off the page the owner would be looking at, which is the
 * page that carries the button. A page with no rows has no form and no token,
 * so the caller names the view it is posting from.
 */
const adminPost = async (path, fields, from = '/suggestions') => {
  const page = await adminGet(from);
  assert.equal(page.status, 200, `${from} rendered`);
  const response = await fetch(`${base}${ADMIN}${path}`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...fields, _csrf: csrfOf(page.text) }).toString(),
  });
  return { status: response.status, text: await response.text() };
};

test.before(async () => {
  if (skip) return;

  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Suggestion.init();

  account = await User.create({
    name: 'خالد سامي',
    email: 'khalid@example.com',
    passwordHash: 'not-a-real-hash',
  });
  token = signUserToken(account);

  const identity = await AdminIdentity.create({
    username: 'owner',
    passwordHash: '$2b$12$notarealhashnotarealhashnotarealhashnotarealhashnotareal',
    totpSecretSealed: 'sealed-for-test',
    recoveryCodes: [],
  });
  const session = await startSession(identity._id);
  cookie = `${COOKIE_NAME}=${session.token}`;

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

test('the page is a box on its own: Arabic, right to left, and no script from anywhere else', { skip }, async () => {
  const response = await fetch(`${base}/suggestions`);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /text\/html/);
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /action="\/suggestions"/);
  assert.match(html, /maxlength="600"/);

  const csp = response.headers.get('content-security-policy');
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'nonce-/);
  assert.equal(/https?:\/\//.test(html.replace(/https?:\/\/www\.w3\.org[^"]*/g, '')), false, 'nothing loads from another origin');
  assert.equal(html.includes('اقتراح'), true);
});

test('a clean suggestion is stored and arrives in the inbox', { skip }, async () => {
  await reset();

  const response = await submitAs({ body: '  ياريت يبقى فيه تنبيه يومي لورد المراجعة  ' });
  const body = await response.json();

  assert.equal(response.status, 201);
  assert.deepEqual(Object.keys(body).sort(), ['message', 'success'], 'the answer carries nothing else');
  assert.equal(body.success, true);

  const [row] = await Suggestion.find({}).lean();
  assert.equal(row.body, 'ياريت يبقى فيه تنبيه يومي لورد المراجعة', 'trimmed, and otherwise untouched');
  assert.equal(row.verdict, 'clean');
  assert.equal(row.state, 'new');
  assert.equal(row.user, null, 'no account was sent, so none is recorded');
  assert.equal(row.userName, null);
});

test('a signed-in sender is named on the suggestion, and nobody else is', { skip }, async () => {
  await reset();

  const response = await submitAs({ body: 'أقترح صفحة للمتشابهات' }, { token });
  assert.equal(response.status, 201);

  const [row] = await Suggestion.find({}).lean();
  assert.equal(String(row.user), String(account._id));
  assert.equal(row.userName, 'خالد سامي');
});

test('a token that does not verify makes the suggestion anonymous, not failed', { skip }, async () => {
  await reset();

  const response = await submitAs({ body: 'اقتراح بلا حساب' }, { token: 'made-up-token' });
  assert.equal(response.status, 201);

  const [row] = await Suggestion.find({}).lean();
  assert.equal(row.user, null);
});

test('flagged text is kept, marked, and answered exactly like clean text', { skip }, async () => {
  await reset();

  const clean = await submitAs({ body: 'أقترح وضع ليلي' });
  const dirty = await submitAs({ body: 'انت شرموطة والموقع زفت' });
  const cleanBody = await clean.json();
  const dirtyBody = await dirty.json();

  assert.equal(dirty.status, clean.status, 'a different status would be a filter someone can search');
  assert.deepEqual(dirtyBody, cleanBody, 'the words back are the same, word for word');

  const rows = await Suggestion.find({}).sort({ createdAt: 1 }).lean();
  assert.equal(rows.length, 2, 'nothing was dropped');

  const held = rows.find((row) => row.verdict === 'held');
  assert.ok(held, 'the flagged one is stored as held');
  assert.equal(held.body, 'انت شرموطة والموقع زفت', 'the text is what was written');
  assert.deepEqual(held.matches, ['ar.sexual']);
  assert.equal(held.severity, 'severe');
});

test('the length cap and the empty check refuse, and write nothing', { skip }, async () => {
  await reset();

  const cases = [
    [{ body: '' }, 400],
    [{ body: '   ' }, 400],
    [{ body: 'اب' }, 400],
    [{ body: 'ا'.repeat(601) }, 400],
    [{}, 400],
  ];

  for (const [payload, status] of cases) {
    const response = await submitAs(payload);
    assert.equal(response.status, status, JSON.stringify(payload).slice(0, 40));
    const body = await response.json();
    assert.equal(body.success, false);
    assert.ok(body.message);
  }

  assert.equal(await Suggestion.countDocuments({}), 0);
});

test('one address cannot fill the box', { skip }, async () => {
  await reset();

  const ip = '198.51.100.7';
  const statuses = [];
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const response = await submitAs({ body: `اقتراح رقم ${attempt}` }, { ip });
    statuses.push(response.status);
  }

  assert.deepEqual(statuses, [201, 201, 201, 429, 429]);
  assert.equal(await Suggestion.countDocuments({}), 3, 'the refusals wrote nothing');

  const blocked = await submitAs({ body: 'اقتراح كمان' }, { ip });
  const body = await blocked.json();
  assert.equal(body.success, false);
  assert.match(body.message, /اقتراحات كتير/);
});

test('the page form sends, and its refusal does not throw the words away', { skip }, async () => {
  await reset();

  const sent = await post('/suggestions', { body: { body: 'فكرة: خريطة للسور' }, form: true });
  assert.equal(sent.status, 200);
  assert.match(sent.text, /وصل اقتراحك/);

  const refused = await post('/suggestions', { body: { body: 'اب' }, form: true });
  assert.equal(refused.status, 400);
  assert.match(refused.text, /قصير/);
  assert.equal(refused.text.includes('>اب</textarea>'), true, 'the words are still in the box');

  assert.equal(await Suggestion.countDocuments({}), 1);
});

test('nothing on the public side lists a suggestion', { skip }, async () => {
  await reset();
  await submitAs({ body: 'اقتراح سري لا يجب أن يظهر' });

  const page = await fetch(`${base}/suggestions`).then((response) => response.text());
  assert.equal(page.includes('اقتراح سري'), false);

  // And there is no read route at all, signed in or not.
  for (const path of ['/api/suggestions', '/api/suggestions/all']) {
    const response = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(response.status, 404, path);
  }
});

test('the inbox needs the door, and shows a name or says there is none', { skip }, async () => {
  await reset();
  await submitAs({ body: 'اقتراح من صاحب حساب' }, { token });
  await submitAs({ body: 'اقتراح بدون حساب' });

  const anonymous = await fetch(`${base}${ADMIN}/suggestions`);
  const anonymousHtml = await anonymous.text();
  assert.equal(anonymousHtml.includes('اقتراح من صاحب حساب'), false, 'a signed-out visitor reads nothing');

  const page = await adminGet('/suggestions');
  assert.equal(page.status, 200);
  assert.match(page.text, /اقتراح من صاحب حساب/);
  assert.match(page.text, /اقتراح بدون حساب/);
  assert.match(page.text, /من: خالد سامي/);
  assert.match(page.text, /بدون اسم/);

  assert.equal(page.text.includes('khalid@example.com'), false, 'no email reaches this screen');
  assert.equal(page.text.includes(String(account._id)), false, 'and no account id either');
});

test('a held suggestion is put in front of the rest', { skip }, async () => {
  await reset();
  await submitAs({ body: 'اقتراح عادي جديد' });
  await submitAs({ body: 'انت كلب' });

  const listed = await adminGet('/suggestions');
  assert.match(listed.text, /تحتاج مراجعة/);
  assert.match(listed.text, /الفلتر لقى/);

  const rows = await Suggestion.find({}).sort({ verdict: -1, createdAt: -1 }).lean();
  assert.equal(rows[0].verdict, 'held');
});

test('read and archive move the row and never the text', { skip }, async () => {
  await reset();
  await submitAs({ body: 'اقتراح للقراءة والأرشفة' });
  const before = await Suggestion.findOne({}).lean();

  const read = await adminPost('/suggestions/read', { id: String(before._id), view: 'all', page: '1' });
  assert.equal(read.status, 200);
  assert.match(read.text, /تم الاطلاع/);

  const afterRead = await Suggestion.findById(before._id).lean();
  assert.equal(afterRead.state, 'read');
  assert.ok(afterRead.readAt);
  assert.equal(afterRead.body, before.body);
  assert.equal(await AdminChange.countDocuments({}), 0, 'reading is not a change to the product');

  const archived = await adminPost('/suggestions/archive', { id: String(before._id), view: 'all', page: '1' });
  assert.equal(archived.status, 200);
  assert.match(archived.text, /أُرشف الاقتراح/);

  const afterArchive = await Suggestion.findById(before._id).lean();
  assert.equal(afterArchive.state, 'archived');
  assert.equal(afterArchive.body, before.body);

  const log = await AdminChange.find({}).lean();
  assert.equal(log.length, 1);
  assert.equal(log[0].action, 'suggestion.archive');
  assert.equal(log[0].targetType, 'suggestion');
  assert.match(log[0].summary, /^#[0-9a-f]{6}$/);
  assert.equal(log[0].body, '', 'the visitor text is not copied into the log');

  // Out of the inbox, on the shelf, and back again.
  const inbox = await adminGet('/suggestions');
  assert.equal(inbox.text.includes('اقتراح للقراءة والأرشفة'), false);
  const shelf = await adminGet('/suggestions?view=archived');
  assert.equal(shelf.text.includes('اقتراح للقراءة والأرشفة'), true);

  const restored = await adminPost(
    '/suggestions/restore',
    { id: String(before._id), view: 'archived', page: '1' },
    '/suggestions?view=archived',
  );
  assert.equal(restored.status, 200);
  const afterRestore = await Suggestion.findById(before._id).lean();
  assert.equal(afterRestore.state, 'read');
  assert.equal(afterRestore.archivedAt, null);
  assert.equal((await AdminChange.countDocuments({})), 2);
});

test('there is no route that edits a suggestion', { skip }, async () => {
  await reset();
  await submitAs({ body: 'نص لا يتغير' });
  const row = await Suggestion.findOne({}).lean();

  for (const path of ['/suggestions/edit', '/suggestions/update', '/suggestions/delete']) {
    const response = await adminPost(path, { id: String(row._id), body: 'نص آخر' });
    assert.equal(response.status, 404, path);
  }

  const after = await Suggestion.findById(row._id).lean();
  assert.equal(after.body, 'نص لا يتغير');
  assert.equal(await Suggestion.countDocuments({}), 1);
});

test('the box accepts its own page and refuses a stranger', { skip }, async () => {
  await reset();

  const own = new URL(base).host;
  const good = await fetch(base + '/suggestions', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: 'https://' + own,
      'x-forwarded-for': nextIp(),
    },
    body: 'body=' + encodeURIComponent('اقتراح من الصفحة نفسها'),
  });
  assert.equal(good.status, 200, 'the page the API serves may post back to it');
  assert.equal(await Suggestion.countDocuments({}), 1);

  const bad = await fetch(base + '/suggestions', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: 'https://elsewhere.test',
      'x-forwarded-for': nextIp(),
    },
    body: 'body=' + encodeURIComponent('من موقع آخر'),
  });
  assert.equal(bad.status, 403, 'a stranger is still refused');
  assert.equal(await Suggestion.countDocuments({}), 1, 'and nothing is stored');
});
