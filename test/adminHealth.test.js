/**
 * What the dashboard's data layer is allowed to return.
 *
 * The first preview carries service health and the owner's own session, and
 * nothing about the people using the app. These tests hold that line: the
 * payload has no counts in it, and the layer does not touch the user collections
 * at all, so an omitted number cannot come back by accident.
 */
const test = require('node:test');
const assert = require('node:assert');
const { once } = require('node:events');

process.env.ADMIN_SECRET = 'test-admin-secret-that-is-long-enough-32';

const User = require('../src/models/User.model');
const Progress = require('../src/models/Progress.model');
const { overview, resetCache } = require('../src/admin/data/overview');
const { buildAdminApp } = require('../src/admin/app');
const { dashboardPage } = require('../src/admin/pages');

const forbidUserCollections = () => {
  const originals = {
    userCount: User.countDocuments,
    userAggregate: User.aggregate,
    progressCount: Progress.countDocuments,
    progressAggregate: Progress.aggregate,
  };

  const refuse = () => {
    throw new Error('the dashboard touched a user collection');
  };

  User.countDocuments = refuse;
  User.aggregate = refuse;
  Progress.countDocuments = refuse;
  Progress.aggregate = refuse;

  return () => {
    User.countDocuments = originals.userCount;
    User.aggregate = originals.userAggregate;
    Progress.countDocuments = originals.progressCount;
    Progress.aggregate = originals.progressAggregate;
    resetCache();
  };
};

test('the payload is health and a timestamp, nothing about people', async () => {
  resetCache();
  const data = await overview({ fresh: true });

  assert.deepEqual(Object.keys(data).sort(), ['checkedAt', 'health']);

  for (const forbidden of ['totals', 'distributions', 'accounts', 'threshold', 'smallPopulation', 'windowDays']) {
    assert.equal(forbidden in data, false, `${forbidden} must not be in the payload`);
  }

  const serialized = JSON.stringify(data);
  for (const word of ['accounts', 'users', 'khatma', 'weakSurah', 'juz']) {
    assert.equal(serialized.includes(word), false, `${word} must not appear in the payload`);
  }
});

test('the user collections are never read', async () => {
  const restore = forbidUserCollections();
  resetCache();

  try {
    const data = await overview({ fresh: true });
    assert.equal(typeof data.health.dbOk, 'boolean');
  } finally {
    restore();
  }
});

test('with no database connection the health check says so instead of throwing', async () => {
  resetCache();
  const data = await overview({ fresh: true });

  assert.equal(data.health.dbOk, false);
  assert.equal(data.health.dbLatencyMs, null);
  assert.equal(data.health.storageBytes, null);
  assert.equal(data.health.apiOk, true);
});

test('no configured ceiling is presented as a storage quota', async () => {
  resetCache();
  const data = await overview({ fresh: true });

  assert.equal(data.health.storageLimitMb, undefined);
  assert.equal(/limit|quota|percent/i.test(JSON.stringify(data.health)), false);
});

test('the page shows the service, the newest signups and the session, and nothing about practice', () => {
  const html = dashboardPage({
    base: '/x-ops',
    nonce: 'n0nce',
    username: 'owner',
    sessionEndsAt: new Date('2026-12-13T18:00:00Z'),
    lastLoginAt: new Date('2026-12-13T10:00:00Z'),
    recoveryCodesLeft: 8,
    data: { checkedAt: new Date('2026-12-13T11:00:00Z').toISOString(), health: { apiOk: true, dbOk: true, dbLatencyMs: 1.2, storageBytes: 45056, uptimeSeconds: 120, memoryMb: 130, nodeVersion: 'v22.14.0' } },
    dataError: false,
    recent: { rows: [{ name: 'حساب تجريبي', email: 'user01@example.test', createdAt: new Date('2026-12-12T09:00:00Z') }] },
  });

  assert.match(html, /الخدمة/);
  assert.match(html, /جلستك/);
  assert.match(html, /أحدث التسجيلات/);
  assert.match(html, /user01@example\.test/, 'the approved three fields reach the page');
  assert.equal(html.includes('في المجموع'), false, 'the overview carries no count of accounts');
  assert.equal(html.includes('٤١'), false, 'a total never reaches the overview');

  for (const forbidden of ['التوزيع', 'الحفظ', 'المراجعة', 'السلسلة', 'آخر ظهور', 'stats']) {
    assert.equal(html.includes(forbidden), false, `${forbidden} must not appear on the dashboard`);
  }

  assert.equal(/https?:\/\//.test(html), false, 'the page references no other origin');
});

test('health needs a session', async () => {
  const app = buildAdminApp();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();

  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(response.status, 401);
    const body = await response.json();
    assert.equal(body.ok, false);
    assert.equal(JSON.stringify(body).includes('nodeVersion'), false, 'nothing from the data layer leaks in the refusal');
  } finally {
    server.close();
  }
});
