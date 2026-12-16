const { verifyUserToken } = require('../utils/tokens');
const User = require('../models/User.model');

/**
 * @desc    Middleware to protect routes by verifying the user's token
 * @returns 401 if the token is missing, invalid, or no longer matches the account
 *
 * The signature check is not enough on its own. A token stays valid for seven
 * days, so two things have to be able to end it early: the person resetting
 * their password, and the account being deleted. Both are answered by asking
 * the account for its current tokenVersion on each request. That is one
 * indexed lookup, and it is the difference between "the token is well formed"
 * and "this account still says the token is good".
 */
exports.protect = async (req, res, next) => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized, no token',
    });
  }

  const token = authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized, no token',
    });
  }

  let decoded;
  try {
    decoded = verifyUserToken(token);
  } catch (error) {
    console.error('[AUTH ERROR] Token verification failed:', error.message);
    return res.status(401).json({
      success: false,
      message: 'Not authorized, token failed',
    });
  }

  try {
    const account = await User.findById(decoded.userId).select('tokenVersion suspendedAt').lean();

    if (!account) {
      return res.status(401).json({
        success: false,
        message: 'Not authorized, this account no longer exists',
      });
    }

    if ((account.tokenVersion || 0) !== (decoded.tokenVersion || 0)) {
      return res.status(401).json({
        success: false,
        message: 'Your session has ended. Please log in again.',
      });
    }

    // Suspension also bumps tokenVersion, so this is the second lock on the same
    // door: a session that survived the bump still does not get through.
    if (account.suspendedAt) {
      return res.status(403).json({
        success: false,
        message: 'هذا الحساب موقوف مؤقتًا.',
      });
    }

    // The handlers only ever read the id off the token, so that is all this
    // carries forward. Nothing else from the token becomes request state.
    req.user = { userId: decoded.userId };
    return next();
  } catch (error) {
    return next(error);
  }
};

/**
 * @desc    The account behind a token, when there is one, and silence when there
 *          is not.
 *
 * The suggestion box takes text from anyone, signed in or not, so a missing or
 * stale token is not an error here: it means the suggestion arrives with no
 * account attached, which is a normal way to use the box. Only the name comes
 * forward, because the name is the only thing the owner's inbox shows.
 */
exports.optionalUser = async (req, _res, next) => {
  req.account = null;

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return next();

  const token = authHeader.split(' ')[1];
  if (!token) return next();

  try {
    const decoded = verifyUserToken(token);
    const account = await User.findById(decoded.userId).select('name tokenVersion').lean();

    if (account && (account.tokenVersion || 0) === (decoded.tokenVersion || 0)) {
      req.account = { id: account._id, name: account.name };
    }
  } catch (error) {
    // A token that does not verify makes the suggestion anonymous, not failed.
    req.account = null;
  }

  return next();
};
