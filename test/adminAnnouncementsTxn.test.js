/**
 * The same writes on a database that supports transactions.
 *
 * Here the point is the interrupted write: if anything fails after the state has
 * changed, the whole thing must be gone, not compensated for afterwards. The
 * suite runs against a single-node replica set so `withTransaction` is real.
 */
const test = require('node:test');
const assert = require('node:assert');

process.env.ADMIN_SECRET = 'test-admin-secret-that-is-long-enough-32';

let MongoMemoryReplSet;
let mongoose;
try {
  ({ MongoMemoryReplSet } = require('mongodb-memory-server'));
  mongoose = require('mongoose');
} catch (error) {
  MongoMemoryReplSet = null;
}

const skip = MongoMemoryReplSet ? false : 'mongodb-memory-server is not installed';

const Announcement = require('../src/models/Announcement.model');
const AdminChange = require('../src/models/AdminChange.model');
const announcements = require('../src/admin/data/announcements');
const changes = require('../src/admin/data/changes');

let mongo;

const reset = async () => {
  await Announcement.deleteMany({});
  await AdminChange.deleteMany({});
};

test.before(async () => {
  if (skip) return;
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Announcement.init();
  await reset();
});

test.after(async () => {
  if (skip) return;
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
});

test('this database can commit several documents at once', { skip }, async () => {
  assert.equal(await announcements.supportsTransactions(), true);
});

test('a publish whose log line fails leaves no trace at all', { skip }, async () => {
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
  assert.equal(board.live.title, 'القديم', 'the retirement was rolled back with it');
  assert.equal(board.draft.title, 'الجديد');
  assert.equal((await changes.history()).rows.length, lines);

  // The same call, with the log writable, commits both halves together.
  const out = await announcements.publish({ actor: 'owner' });
  assert.equal(out.ok, true);
  assert.equal((await announcements.board()).live.title, 'الجديد');
  assert.equal(
    (await changes.history()).rows.filter((row) => row.action === 'announcement.publish').length,
    2,
  );
});

test('a removal whose log line fails keeps the announcement live', { skip }, async () => {
  await reset();
  await announcements.saveDraft({ title: 'منشور', body: 'نص.', actor: 'owner' });
  await announcements.publish({ actor: 'owner' });

  const original = AdminChange.create;
  AdminChange.create = () => { throw new Error('the log is unwritable'); };

  try {
    await assert.rejects(() => announcements.remove({ actor: 'owner' }), /unwritable/);
  } finally {
    AdminChange.create = original;
  }

  assert.equal((await announcements.board()).live.title, 'منشور', 'still live, still in the log');
});

test('two publishes at once leave one live announcement and one line per publish', { skip }, async () => {
  await reset();
  const first = await Announcement.create({ title: 'أ', body: 'نص.', state: 'draft', actor: 'owner' });
  const second = await Announcement.create({ title: 'ب', body: 'نص.', state: 'draft', actor: 'owner' });

  const results = await Promise.all([
    announcements.publish({ id: String(first._id), actor: 'owner' }).catch((error) => ({ ok: false, error })),
    announcements.publish({ id: String(second._id), actor: 'owner' }).catch((error) => ({ ok: false, error })),
  ]);

  assert.equal(await Announcement.countDocuments({ state: 'live' }), 1);
  const ok = results.filter((result) => result.ok).length;
  assert.ok(ok >= 1);
  assert.equal(
    (await changes.history()).rows.filter((row) => row.action === 'announcement.publish').length,
    ok,
  );
});
