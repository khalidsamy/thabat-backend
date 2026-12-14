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
    assert.deepEqual(Object.keys(row).sort(), ['createdAt', 'email', 'name']);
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
  assert.match(html, /٥٦ حساب/, 'the count includes the new row');

  await User.deleteOne({ email: 'angle@example.test' });
});

test('there is no route that changes an account', { skip }, async () => {
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const res = await fetch(`${base}/accounts`, { method, headers: { cookie } });
    assert.equal(res.status, 404, `${method} must not exist`);
  }
});

test('a nonsense page number lands on a real page', { skip }, async () => {
  const listed = await listAccounts({ page: 999 });
  assert.equal(listed.page, 2);
  assert.equal(listed.rows.length, 5);
});
