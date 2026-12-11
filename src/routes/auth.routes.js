const express = require('express');
const router = express.Router();
const authController = require('../controllers/auth.controller');
const authLimiter = require('../middleware/authRateLimit');
const { authEmailLimiter } = authLimiter;

// @route   POST /api/auth/register
// @desc    Register a new user
// @access  Public
// Ten failed attempts per fifteen minutes per address and email. A wrong
// password still gets the same 401 body; only the attempt past the limit is 429.
router.post('/register', authLimiter, authEmailLimiter, authController.register);
router.post('/login', authLimiter, authEmailLimiter, authController.login);

// @route   POST /api/auth/forgot-password
// @desc    Ask for a reset link and code
// @access  Public
router.post('/forgot-password', authLimiter, authEmailLimiter, authController.forgotPassword);

// @route   POST /api/auth/reset-password
// @desc    Set a new password from the link's token or the typed code
// @access  Public
router.post('/reset-password', authLimiter, authEmailLimiter, authController.resetPassword);

module.exports = router;
