/**
 * The accounts page: the one place the door reads a person's record.
 *
 * What these tests hold: the projection is exactly name, email and registration
 * date; the search cannot be turned into a pattern; nothing else is read; there
 * is no route that changes an account; and none of it answers without a session.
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

const User = require('../src/models/User.model');
const Progress = require('../src/models/Progress.model');
const AdminIdentity = require('../src/models/AdminIdentity.model');
const { listAccounts } = require('../src/admin/data/accounts');
const { buildAdminApp } = require('../src/admin/app');
const { startSession, COOKIE_NAME } = require('../src/admin/session');

let mongo;
let server;
let base;
let cookie;
let csrf = '';

/** The form token, read from the page the same way a browser would carry it. */
const token = async () => {
  if (csrf) return csrf;
  const html = await (await fetch(`${base}/accounts`, { headers: { cookie } })).text();
  csrf = (html.match(/name="_csrf" value="([^"]+)"/) || [])[1] || '';
  return csrf;
};

const postForm = async (body) => fetch(`${base}/accounts`, {
  method: 'POST',
  headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ ...body, _csrf: await token() }).toString(),
});

const seedUsers = async () => {
  await User.deleteMany({});
  const rows = Array.from({ length: 55 }, (_, i) => ({
    name: `حساب تجريبي ${i + 1}`,
    email: `user${String(i + 1).padStart(2, '0')}@example.test`,
    passwordHash: '$2b$12$notarealhashnotarealhashnotarealhashnotarealhashnotareal',
    createdAt: new Date(Date.UTC(2026, 11, 14) - i * 86400000),
  }));
  await User.insertMany(rows);
};

test.before(async () => {
  if (skip) return;
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await seedUsers();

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

test('the read returns three fields and nothing else', { skip }, async () => {
  const listed = await listAccounts({ page: 1 });

  assert.equal(listed.total, 55);
  assert.equal(listed.rows.length, 50);
  for (const row of listed.rows) {
    // The id is what a row acts on, and the suspension state is what the owner
    // set there himself; nothing else about a person is fetched.
    assert.deepEqual(Object.keys(row).sort(), ['_id', 'createdAt', 'email', 'name', 'suspendedAt']);
  }
  assert.equal(JSON.stringify(listed).includes('passwordHash'), false);
  assert.equal(JSON.stringify(listed).includes('$2b$'), false);
});

test('the list is newest first and pages without repeating', { skip }, async () => {
  const first = await listAccounts({ page: 1 });
  const second = await listAccounts({ page: 2 });

  assert.equal(second.rows.length, 5);
  assert.equal(second.pages, 2);
  assert.equal(first.rows[0].email, 'user01@example.test');
  assert.equal(new Date(first.rows[0].createdAt) > new Date(first.rows[1].createdAt), true);
  const overlap = second.rows.filter((row) => first.rows.some((other) => other.email === row.email));
  assert.equal(overlap.length, 0, 'pages do not repeat a row');
});

test('search matches a name or an email, and only those', { skip }, async () => {
  const byEmail = await listAccounts({ q: 'user07@example.test' });
  assert.equal(byEmail.total, 1);
  assert.equal(byEmail.rows[0].name, 'حساب تجريبي 7');

  const byName = await listAccounts({ q: 'حساب تجريبي 12' });
  assert.equal(byName.total, 1);
  assert.equal(byName.rows[0].email, 'user12@example.test');

  const none = await listAccounts({ q: 'لا يوجد أحد بهذا الاسم' });
  assert.equal(none.total, 0);
  assert.equal(none.rows.length, 0);
});

test('a search term cannot become a pattern', { skip }, async () => {
  const everything = await listAccounts({ q: '.*' });
  assert.equal(everything.total, 0, 'a dot-star is a literal search, not a wildcard');

  const anchored = await listAccounts({ q: '^user' });
  assert.equal(anchored.total, 0, 'an anchor is literal too');
});

test('the progress collection is never touched', { skip }, async () => {
  const originals = { count: Progress.countDocuments, aggregate: Progress.aggregate };
  const refuse = () => { throw new Error('the accounts page read progress'); };
  Progress.countDocuments = refuse;
  Progress.aggregate = refuse;

  try {
    const listed = await listAccounts({ page: 1 });
    assert.equal(listed.rows.length, 50);
  } finally {
    Progress.countDocuments = originals.count;
    Progress.aggregate = originals.aggregate;
  }
});

test('without a session the page shows the login form and no account', { skip }, async () => {
  const res = await fetch(`${base}/accounts`);
  const html = await res.text();

  assert.equal(res.status, 200);
  assert.match(html, /العبارة السرية/);
  assert.equal(html.includes('user01@example.test'), false);
  assert.equal(html.includes('حساب تجريبي'), false);
});

test('with a session the approved fields render, escaped', { skip }, async () => {
  await User.create({
    name: '<script>alert(1)</script>',
    email: 'angle@example.test',
    passwordHash: '$2b$12$notarealhashnotarealhashnotarealhashnotarealhashnotareal',
    createdAt: new Date(),
  });

  const res = await fetch(`${base}/accounts`, { headers: { cookie } });
  const html = await res.text();

  assert.equal(res.status, 200);
  assert.match(html, /user01@example\.test/);
  assert.match(html, /حساب تجريبي/);
  assert.equal(html.includes('<script>alert(1)</script>'), false, 'the name is escaped');
  assert.match(html, /&lt;script&gt;/);
  assert.equal(html.includes('$2b$'), false, 'no hash reaches the page');
  assert.equal(html.includes('٥٦'), false, 'the page carries no count of accounts');
  assert.equal(html.includes('في المجموع'), false);

  await User.deleteOne({ email: 'angle@example.test' });
});

test('no route here changes an account', { skip }, async () => {
  // A POST exists only because the search term must not travel in a URL. It
  // reads; it never writes.
  const before = await User.countDocuments({});
  const namesBefore = (await User.find({}).select('name -_id').lean()).map((row) => row.name).sort();

  const search = await postForm({ q: 'user07@example.test', page: '1' });
  assert.equal(search.status, 200);
  const searched = await search.text();
  assert.match(searched, /user07@example\.test/);

  for (const method of ['PUT', 'PATCH', 'DELETE']) {
    const res = await fetch(`${base}/accounts`, { method, headers: { cookie } });
    assert.equal(res.status, 404, `${method} must not exist`);
  }

  assert.equal(await User.countDocuments({}), before, 'the number of accounts is unchanged');
  const namesAfter = (await User.find({}).select('name -_id').lean()).map((row) => row.name).sort();
  assert.deepEqual(namesAfter, namesBefore, 'no record was touched');
});

test('a nonsense page number lands on a real page', { skip }, async () => {
  const listed = await listAccounts({ page: 999 });
  assert.equal(listed.page, 2);
  assert.equal(listed.rows.length, 5);
});

test('a search term never enters a URL, a log or a cache', { skip }, async () => {
  const res = await postForm({ q: 'user07@example.test', page: '1' });
  const html = await res.text();

  assert.equal(res.status, 200);
  assert.equal(res.headers.get('location'), null, 'the answer is the page, not a redirect carrying the term');
  assert.match(res.headers.get('cache-control') || '', /no-store/, 'the answer is never cached');
  assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(/q=/.test(html), false, 'no link or form action carries the term in a query string');
  assert.equal(html.includes('href="' + base + '/accounts?'), false);

  // A term handed to the page through the query string is ignored entirely, so
  // a URL copied out of history or a log teaches nothing.
  const viaUrl = await fetch(`${base}/accounts?q=zzz-nobody%40example.test`, { headers: { cookie } });
  const urlHtml = await viaUrl.text();
  assert.equal(viaUrl.status, 200);
  assert.equal(urlHtml.includes('zzz-nobody@example.test'), false, 'a term in the URL is not read or echoed');
  assert.match(urlHtml, /user01@example\.test/, 'the plain GET is the first page');
});

test('paging keeps the term in the body, not in a link', { skip }, async () => {
  const res = await postForm({ q: 'example.test', page: '1' });
  const html = await res.text();

  assert.match(html, /صفحة ١ من ٢/);
  assert.equal(/<a [^>]*href="[^"]*q=/.test(html), false, 'no anchor carries the term');
  assert.match(html, /name="q" value="example.test"/, 'the term rides along in the form body');
  assert.match(html, /name="page" value="2"/);

  const second = await postForm({ q: 'example.test', page: '2' });
  assert.match(await second.text(), /صفحة ٢ من ٢/);
});

test('the preview badge marks sample data on both internal screens', { skip }, async () => {
  const previous = process.env.ADMIN_PREVIEW;
  process.env.ADMIN_PREVIEW = '1';
  const app = buildAdminApp();
  const previewServer = app.listen(0, '127.0.0.1');
  await once(previewServer, 'listening');
  const previewBase = `http://127.0.0.1:${previewServer.address().port}`;

  try {
    for (const path of ['/', '/accounts']) {
      const html = await (await fetch(previewBase + path, { headers: { cookie } })).text();
      assert.match(html, /معاينة/, `${path} carries the preview badge`);
      assert.match(html, /بيانات وهمية/, `${path} says the data is sample data`);
    }

    const overviewHtml = await (await fetch(previewBase + '/', { headers: { cookie } })).text();
    assert.match(overviewHtml, /أرقام تجريبية/, 'the health card says its numbers are sample numbers');

    // Without the flag the badge is gone: production data is not sample data.
    const plainHtml = await (await fetch(`${base}/`, { headers: { cookie } })).text();
    assert.equal(plainHtml.includes('بيانات وهمية'), false);
  } finally {
    previewServer.close();
    if (previous === undefined) delete process.env.ADMIN_PREVIEW;
    else process.env.ADMIN_PREVIEW = previous;
  }
});

test('the stylesheet is same-origin and keeps its licence notice', { skip }, async () => {
  const res = await fetch(`${base}/assets/admin.css`);
  const css = await res.text();

  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') || '', /text\/css/);
  assert.match(css, /\/\*! tailwindcss v[\d.]+ \| MIT License/, 'the licence notice travels with the asset');

  const page = await (await fetch(`${base}/accounts`, { headers: { cookie } })).text();
  assert.match(page, /<link rel="stylesheet" href="\/assets\/admin\.css">/);
  assert.equal(/https?:\/\//.test(page), false, 'the page still names no other origin');
});
