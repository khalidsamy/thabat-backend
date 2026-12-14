/**
 * The ladder, read as rules.
 */
const test = require('node:test');
const assert = require('node:assert');

const { afterFailure, afterSuccess, isLocked, MAX_ATTEMPTS, LADDER_MS, WINDOW_MS } = require('../src/admin/core/lockout');

const start = () => ({ failedAttempts: 0, firstFailedAt: null, lockedUntil: null, lockLevel: 0 });

test('four wrong attempts leave the door open and count up', () => {
  let state = start();
  const now = 1_800_000_000_000;

  for (let attempt = 1; attempt < MAX_ATTEMPTS; attempt += 1) {
    state = { ...state, ...afterFailure(state, now + attempt) };
    assert.equal(state.failedAttempts, attempt);
    assert.equal(isLocked(state, now + attempt), false);
  }
});

test('the fifth wrong attempt shuts the door for fifteen minutes', () => {
  let state = start();
  const now = 1_800_000_000_000;

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    state = { ...state, ...afterFailure(state, now) };
  }

  assert.equal(isLocked(state, now), true);
  assert.equal(new Date(state.lockedUntil).getTime(), now + LADDER_MS[0]);
  assert.equal(state.failedAttempts, 0);
});

test('the next five shut it for an hour, then a day, and it stops there', () => {
  let state = start();
  const now = 1_800_000_000_000;

  const lockOnce = (at) => {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      state = { ...state, ...afterFailure(state, at) };
    }
  };

  lockOnce(now);
  assert.equal(new Date(state.lockedUntil).getTime(), now + LADDER_MS[0]);

  lockOnce(now + LADDER_MS[0]);
  assert.equal(new Date(state.lockedUntil).getTime(), now + LADDER_MS[0] + LADDER_MS[1]);

  lockOnce(now + LADDER_MS[0] + LADDER_MS[1]);
  assert.equal(new Date(state.lockedUntil).getTime(), now + LADDER_MS[0] + LADDER_MS[1] + LADDER_MS[2]);

  lockOnce(now + LADDER_MS[0] + LADDER_MS[1] + LADDER_MS[2]);
  assert.equal(state.lockLevel, LADDER_MS.length - 1, 'the ladder does not grow past a day');
});

test('attempts older than the window start the count again', () => {
  const now = 1_800_000_000_000;
  const stale = { failedAttempts: 4, firstFailedAt: new Date(now - WINDOW_MS - 1000), lockedUntil: null, lockLevel: 0 };

  const state = afterFailure(stale, now);

  assert.equal(state.failedAttempts, 1);
  assert.equal(isLocked(state, now), false);
});

test('a success clears the ladder and any lock', () => {
  const state = afterSuccess();

  assert.equal(state.failedAttempts, 0);
  assert.equal(state.lockedUntil, null);
  assert.equal(state.lockLevel, 0);
  assert.equal(isLocked(state, Date.now()), false);
});

test('a door that is locked now opens on its own when the time is up', () => {
  const now = 1_800_000_000_000;
  let state = start();

  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    state = { ...state, ...afterFailure(state, now) };
  }

  assert.equal(isLocked(state, now + LADDER_MS[0] - 1), true);
  assert.equal(isLocked(state, now + LADDER_MS[0] + 1), false);
});

test('an empty state is not a lock', () => {
  assert.equal(isLocked(null), false);
  assert.equal(isLocked({}), false);
});
