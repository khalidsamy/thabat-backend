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

module.exports = router;
