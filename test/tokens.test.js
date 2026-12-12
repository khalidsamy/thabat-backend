/**
 * The token contract, checked without a database.
 *
 * These are the properties the rest of the API now leans on: a token names
 * this API as its issuer and this app as its audience, its algorithm is pinned,
 * and it carries the account's token version so a reset can end it early.
 */
const test = require('node:test');
const assert = require('node:assert');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-secret-not-a-real-one';

const { signUserToken, verifyUserToken, ISSUER, AUDIENCE } = require('../src/utils/tokens');

const SECRET = process.env.JWT_SECRET;

test('a token this API minted carries the account, its version, and both claims', () => {
  const token = signUserToken({ _id: '507f1f77bcf86cd799439011', tokenVersion: 3 });
  const decoded = verifyUserToken(token);

  assert.equal(decoded.userId, '507f1f77bcf86cd799439011');
  assert.equal(decoded.tokenVersion, 3);
  assert.equal(decoded.iss, ISSUER);
  assert.equal(decoded.aud, AUDIENCE);
});

test('an account that has never bumped its version signs as version zero', () => {
  const token = signUserToken({ _id: '507f1f77bcf86cd799439011' });
  assert.equal(verifyUserToken(token).tokenVersion, 0);
});

test('a token signed with the same secret for another service is refused', () => {
  const foreign = jwt.sign({ userId: 'x' }, SECRET, {
    algorithm: 'HS256',
    issuer: 'some-other-api',
    audience: AUDIENCE,
  });

  assert.throws(() => verifyUserToken(foreign));
});

test('a token meant for another audience is refused', () => {
  const otherApp = jwt.sign({ userId: 'x' }, SECRET, {
    algorithm: 'HS256',
    issuer: ISSUER,
    audience: 'some-other-app',
  });

  assert.throws(() => verifyUserToken(otherApp));
});

test('a bare token with no issuer and no audience is refused', () => {
  const bare = jwt.sign({ userId: 'x' }, SECRET, { algorithm: 'HS256' });
  assert.throws(() => verifyUserToken(bare));
});

test('an unsigned token is refused even with the right claims', () => {
  const unsigned = jwt.sign({ userId: 'x', iss: ISSUER, aud: AUDIENCE }, null, { algorithm: 'none' });
  assert.throws(() => verifyUserToken(unsigned));
});

test('an expired token is refused', () => {
  const expired = jwt.sign({ userId: 'x', tokenVersion: 0 }, SECRET, {
    algorithm: 'HS256',
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: -10,
  });

  assert.throws(() => verifyUserToken(expired));
});
