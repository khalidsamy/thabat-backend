const bcrypt = require('bcrypt');

const adminSettings = require('../admin/data/settings');
const crypto = require('crypto');
const User = require('../models/User.model');
const PasswordReset = require('../models/PasswordReset.model');
const mailer = require('../utils/mailer');
const { signUserToken } = require('../utils/tokens');

// A code lives ten minutes, the link's token thirty, a code may be tried five
// times, and a second message for the same account waits a minute. Same numbers
// as Greenify, so the two shops behave the same way.
const RESET_CODE_TTL_MINUTES = 10;
const RESET_TOKEN_TTL_MINUTES = 30;
const RESET_MAX_ATTEMPTS = 5;
const RESET_RESEND_SECONDS = 60;

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const frontendUrl = () =>
  (process.env.FRONTEND_URL || 'https://thabat-app-eight.vercel.app').replace(/\/$/, '');

/**
 * @desc    Register a new user
 * @route   POST /api/auth/register
 * @access  Public
 */
exports.register = async (req, res, next) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password) {
    return res.status(400).json({
      success: false,
      message: 'Please provide name, email, and password',
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const trimmedName = name.trim();

  const emailRegex = /^\S+@\S+\.\S+$/;
  if (!emailRegex.test(normalizedEmail)) {
    return res.status(400).json({
      success: false,
      message: 'Please provide a valid email address',
    });
  }

  if (password.length < 6) {
    return res.status(400).json({
      success: false,
      message: 'Password must be at least 6 characters long',
    });
  }

  // New signups can be paused from the door. The check sits before anything is
  // looked up, so a paused door says the same thing whatever email is offered.
  if (await adminSettings.isPaused()) {
    return res.status(503).json({
      success: false,
      message: 'التسجيل متوقف مؤقتًا الآن. أعد المحاولة لاحقًا.',
    });
  }

  const existingUser = await User.findOne({ email: normalizedEmail });
  if (existingUser) {
    return res.status(409).json({
      success: false,
      message: 'An account with this email already exists',
    });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const user = await User.create({
    name: trimmedName,
    email: normalizedEmail,
    passwordHash,
  });

  res.status(201).json({
    success: true,
    message: 'User registered successfully',
    user: {
      id: user._id,
      name: user.name,
      email: user.email,
    },
  });
};

/**
 * @desc    Login user
 * @route   POST /api/auth/login
 * @access  Public
 */
exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password',
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    
    // Explicitly select passwordHash to verify credentials
    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);

    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials',
      });
    }

    // Suspension is checked after the password, so it tells the account holder
    // and nobody else. The reason stays inside the door.
    if (user.suspendedAt) {
      return res.status(403).json({
        success: false,
        message: 'هذا الحساب موقوف مؤقتًا.',
      });
    }

    const token = signUserToken({ _id: user._id, tokenVersion: user.tokenVersion });

    res.status(200).json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Ask for a reset link and code
 * @route   POST /api/auth/forgot-password
 * @access  Public
 *
 * The answer says which of three things happened, because they need different
 * next steps: a message went out, there is no account with that address, or the
 * backend has no mailbox connected and cannot send anything. A row is written
 * only after a message actually left, so nothing pretends to be delivered.
 */
exports.forgotPassword = async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email) {
      return res.status(400).json({ success: false, message: 'Please provide an email address' });
    }

    if (!mailer.canSend()) {
      return res.status(200).json({ success: true, status: 'cannot_send', delivery: false });
    }

    const user = await User.findOne({ email });
    if (!user) {
      return res.status(200).json({ success: true, status: 'no_account', delivery: false });
    }

    const cutoff = new Date(Date.now() - RESET_RESEND_SECONDS * 1000);
    const recent = await PasswordReset.findOne({ user: user._id, createdAt: { $gt: cutoff } });

    if (!recent) {
      const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
      const token = crypto.randomBytes(32).toString('hex');
      const link = `${frontendUrl()}/reset-password?token=${token}`;

      // Send first, store second: a failed send must not leave a row behind that
      // makes the next request answer "sent" for a message nobody received.
      try {
        await mailer.sendPasswordReset({ to: user.email, link, code });
      } catch (error) {
        return res.status(200).json({ success: true, status: 'cannot_send', delivery: false });
      }

      await PasswordReset.create({
        user: user._id,
        codeHash: await bcrypt.hash(code, 10),
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + RESET_TOKEN_TTL_MINUTES * 60 * 1000),
        codeExpiresAt: new Date(Date.now() + RESET_CODE_TTL_MINUTES * 60 * 1000),
      });
    }

    return res.status(200).json({
      success: true,
      status: 'sent',
      delivery: true,
      expires_minutes: RESET_CODE_TTL_MINUTES,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Set a new password from a link token or a typed code
 * @route   POST /api/auth/reset-password
 * @access  Public
 */
exports.resetPassword = async (req, res, next) => {
  try {
    const newPassword = String(req.body?.newPassword || '');
    const token = String(req.body?.token || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();

    if (newPassword.length < 6) {
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters long' });
    }
    if (!token && !(email && code)) {
      return res.status(400).json({ success: false, message: 'A reset link or a code is required' });
    }

    // One answer for every failure, so the endpoint cannot be used to probe.
    const invalid = () =>
      res.status(400).json({ success: false, message: 'That link or code is not valid' });

    const now = new Date();
    let row = null;

    if (token) {
      row = await PasswordReset.findOne({ tokenHash: hashToken(token), usedAt: null, expiresAt: { $gt: now } });
    } else {
      const user = await User.findOne({ email });
      if (user) {
        row = await PasswordReset.findOne({
          user: user._id,
          usedAt: null,
          codeExpiresAt: { $gt: now },
        }).sort({ createdAt: -1 });
      }
      if (!row) return invalid();
      if (row.attempts >= RESET_MAX_ATTEMPTS) {
        return res.status(429).json({ success: false, message: 'Too many tries. Ask for a new code.' });
      }
      row.attempts += 1;
      await row.save();
      const matches = await bcrypt.compare(code, row.codeHash);
      if (!matches) return invalid();
    }

    if (!row) return invalid();

    const user = await User.findById(row.user).select('+passwordHash');
    if (!user) return invalid();

    user.passwordHash = await bcrypt.hash(newPassword, 12);
    // Every session that was open before this reset stops working now. Someone
    // resetting a password is often doing it because another person had access.
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    row.usedAt = new Date();
    await row.save();
    // Any other link or code already sent to this account stops working.
    await PasswordReset.updateMany(
      { user: user._id, usedAt: null },
      { $set: { usedAt: new Date() } },
    );

    return res.status(200).json({ success: true, status: 'changed' });
  } catch (error) {
    next(error);
  }
};
