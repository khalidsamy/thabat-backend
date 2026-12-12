const test = require('node:test');
const assert = require('node:assert');
const { LADDER_DAYS, applyResult, dueOnForRung } = require('../src/utils/consolidationLadder');

const memorised = new Date(2026, 11, 10); // 10 Dec 2026, local midnight

test('the ladder runs on days 1, 2, 4, 7 and 14', () => {
  assert.deepStrictEqual(LADDER_DAYS, [1, 2, 4, 7, 14]);
  const dates = LADDER_DAYS.map((_, rung) => dueOnForRung(rung, memorised).getDate());
  assert.deepStrictEqual(dates, [11, 12, 14, 17, 24]);
});

test('a passing recitation moves up one rung', () => {
  const out = applyResult({ rung: 0, memorizedOn: memorised, score: 88 });
  assert.strictEqual(out.passed, true);
  assert.strictEqual(out.rung, 1);
  assert.strictEqual(out.graduated, false);
  assert.strictEqual(out.dueOn.getDate(), 12);
});

test('a weak recitation steps back one rung, not to the start', () => {
  const out = applyResult({ rung: 3, memorizedOn: memorised, score: 62 });
  assert.strictEqual(out.passed, false);
  assert.strictEqual(out.rung, 2);
  assert.strictEqual(out.dueOn.getDate(), 14);
});

test('two weak recitations in a row go back to the first rung', () => {
  const out = applyResult({ rung: 2, memorizedOn: memorised, score: 40, previousFailed: true });
  assert.strictEqual(out.rung, 0);
  assert.strictEqual(out.dueOn.getDate(), 11);
});

test('the floor is 70 percent', () => {
  assert.strictEqual(applyResult({ rung: 1, memorizedOn: memorised, score: 70 }).passed, true);
  assert.strictEqual(applyResult({ rung: 1, memorizedOn: memorised, score: 69 }).passed, false);
});

test('passing the day-14 rung graduates the page off the ladder', () => {
  const out = applyResult({ rung: 4, memorizedOn: memorised, score: 91 });
  assert.strictEqual(out.graduated, true);
  assert.strictEqual(out.dueOn, null);
});

// The JWT carries userId, not _id. Reading _id left the ladder query unscoped.
test('the ladder reads the owner from the token as userId', () => {
  const { ownerId } = require('../src/controllers/consolidations.controller');
  assert.strictEqual(ownerId({ user: { userId: 'abc' } }), 'abc');
  assert.strictEqual(ownerId({ user: { _id: 'def' } }), 'def');
  assert.strictEqual(ownerId({}), null);
});
