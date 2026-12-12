/**
 * The one place a user's access token is minted and checked.
 *
 * Before this file the API signed a bare payload and verified whatever
 * algorithm the token claimed, so any token signed with the same secret for
 * another purpose would have been accepted here. Now the algorithm is pinned,
 * every token names this API as its issuer and this app as its audience, and a
 * token minted anywhere else fails even if the secret leaks between services.
 *
 * The payload carries tokenVersion. The account's own version is checked on
 * every request, which is what lets a password reset or a deleted account end
 * a session that would otherwise stay valid for its full seven days.
 */
const jwt = require('jsonwebtoken');

const ISSUER = 'thabat-api';
const AUDIENCE = 'thabat-app';
const ALGORITHM = 'HS256';
const LIFETIME = '7d';

const secret = () => {
  const value = process.env.JWT_SECRET;
  if (!value) throw new Error('JWT_SECRET is not set');
  return value;
};

/** A token for one account, carrying the version it was minted against. */
const signUserToken = (user) =>
  jwt.sign(
    { userId: String(user._id), tokenVersion: user.tokenVersion || 0 },
    secret(),
    {
      algorithm: ALGORITHM,
      expiresIn: LIFETIME,
      issuer: ISSUER,
      audience: AUDIENCE,
    },
  );

/** Throws when the signature, algorithm, issuer, audience or expiry is wrong. */
const verifyUserToken = (token) =>
  jwt.verify(token, secret(), {
    algorithms: [ALGORITHM],
    issuer: ISSUER,
    audience: AUDIENCE,
  });

module.exports = { signUserToken, verifyUserToken, ISSUER, AUDIENCE, ALGORITHM };
