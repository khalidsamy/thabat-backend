/**
 * The suppression rules, on their own. These are the numbers that decide whether
 * a dashboard can point at a person, so they are tested without a database and
 * without a page.
 */
const test = require('node:test');
const assert = require('node:assert');

const {
  DEFAULT_K,
  summarise,
  visibleTotal,
  visiblePart,
  enoughPeople,
  assertNoIdentifiers,
} = require('../src/admin/core/aggregate');

test('a bucket below the threshold takes a second bucket with it', () => {
  const out = summarise([
    { label: 'a', count: 40 },
    { label: 'b', count: 25 },
    { label: 'c', count: 3 },
  ]);

  assert.equal(out.threshold, DEFAULT_K);
  assert.equal(out.total, 68);
  assert.equal(out.totalVisible, true);
  // 3 is below the threshold. If it were the only hidden cell, 68 - 65 = 3.
  // So the smallest visible cell goes with it: 40 and 25 stay, and the pair
  // underneath the total could be 25+3 or 20+8 or 18+10.
  assert.deepEqual(out.buckets, [
    { label: 'a', count: 40 },
    { label: 'b', count: null },
    { label: 'c', count: null },
  ]);
  assert.equal(out.hiddenBuckets, 2);
});

test('two hidden cells are enough, so a third bucket stays visible', () => {
  const out = summarise([
    { label: 'big', count: 30 },
    { label: 'small', count: 2 },
    { label: 'tiny', count: 1 },
  ]);

  // 2 and 1 are both below the threshold, which already hides the sum 3 without
  // naming either value, so 30 is not taken with them.
  assert.deepEqual(out.buckets.map((bucket) => bucket.count), [30, null, null]);
  assert.equal(out.total, 33);
});

test('the fixture that gave a hidden count away by subtraction', () => {
  // 20 + 14 + 12 + 10 out of 64 published the 8-person band exactly. This is the
  // regression: the smallest visible band must go with it.
  const out = summarise([
    { label: '0', count: 20 },
    { label: '1-5', count: 14 },
    { label: '6-15', count: 12 },
    { label: '16-29', count: 10 },
    { label: '30', count: 8 },
  ]);

  assert.equal(out.total, 64);
  assert.deepEqual(out.buckets.map((bucket) => bucket.count), [20, 14, 12, null, null]);
  assert.equal(out.hiddenBuckets, 2);

  // Whatever the hidden pair is, the page cannot say which is which.
  const visible = out.buckets.filter((bucket) => bucket.count !== null)
    .reduce((sum, bucket) => sum + bucket.count, 0);
  assert.equal(out.total - visible, 18, 'only the sum of the hidden pair is knowable');
});

test('with the total unknown, one visible bucket is still not enough', () => {
  const out = summarise([
    { label: 'big', count: 30 },
    { label: 'small', count: 2 },
  ], { totalIsKnown: false });

  // Without a total the 2 is already safe, so 30 is not taken with it.
  assert.deepEqual(out.buckets.map((bucket) => bucket.count), [30, null]);
});

test('a total below the threshold is not shown either', () => {
  const out = summarise([{ label: 'only', count: 4 }]);

  assert.equal(out.total, 4);
  assert.equal(out.totalVisible, false);
  assert.deepEqual(out.buckets, [{ label: 'only', count: null }]);
});

test('zero and missing counts are zero, not errors', () => {
  const out = summarise([
    { label: 'a', count: 12 },
    { label: 'b', count: 14 },
    { label: 'c', count: 0 },
    { label: 'd', count: -5 },
    { label: 'e', count: 'x' },
    { label: 'f' },
  ]);

  assert.equal(out.total, 26);
  assert.equal(out.buckets.length, 6);
  // An empty bucket is a real zero: nobody there, which names nobody.
  assert.deepEqual(out.buckets.slice(2).map((bucket) => bucket.count), [0, 0, 0, 0]);
  assert.equal(out.hiddenBuckets, 0);
});

test('a zero survives even when everything else is hidden', () => {
  const out = summarise([{ label: 'one', count: 40 }, { label: 'two', count: 1 }, { label: 'none', count: 0 }]);

  assert.deepEqual(out.buckets.map((bucket) => bucket.count), [null, null, 0]);
});

test('an empty distribution is empty, not a crash', () => {
  const out = summarise([]);
  assert.equal(out.total, 0);
  assert.equal(out.totalVisible, false);
  assert.deepEqual(out.buckets, []);
});

test('a single number follows the same threshold', () => {
  assert.equal(visibleTotal(9), null);
  assert.equal(visibleTotal(10), 10);
  assert.equal(visibleTotal(1234), 1234);
  assert.equal(visibleTotal(null), null);
  assert.equal(visibleTotal(0), null);
  assert.equal(visibleTotal(9, { k: 5 }), 9, 'a lower threshold is honoured');
});

test('a part is only shown when the rest of the population is also at least K', () => {
  assert.equal(visiblePart(41, 64), 41);
  assert.equal(visiblePart(62, 64), null, '62 of 64 says the other two did not');
  assert.equal(visiblePart(9, 64), null);
  assert.equal(visiblePart(41, 9), null, 'a population under K has no parts to show');
  assert.equal(visiblePart(64, 64), null);
});

test('a population smaller than the threshold is not described', () => {
  assert.equal(enoughPeople(9), false);
  assert.equal(enoughPeople(10), true);
  assert.equal(enoughPeople(0), false);
});

test('an identifying field in the output throws instead of rendering', () => {
  assert.throws(() => assertNoIdentifiers({ email: 'a@b.co' }), /identifying field/);
  assert.throws(() => assertNoIdentifiers({ rows: [{ userId: 'x' }] }), /identifying field/);
  assert.throws(() => assertNoIdentifiers({ label: '507f1f77bcf86cd799439011' }), /record id/);
  assert.throws(() => assertNoIdentifiers({ label: 'someone@example.com' }), /address/);

  // What a real payload looks like passes untouched.
  const payload = {
    threshold: 10,
    health: { dbOk: true, dbLatencyMs: 3.2 },
    totals: { accounts: 64 },
    distributions: { juz: { buckets: [{ label: '١–٥ أجزاء', count: 22 }] } },
  };
  assert.deepEqual(assertNoIdentifiers(payload), payload);
});
