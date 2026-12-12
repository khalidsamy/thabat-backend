const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const { protect } = require('../middleware/auth.middleware');
const {
  getUserProfile,
  updateProfile,
  changePassword,
  deleteAccount,
} = require('../controllers/user.controller');

// Deleting an account cannot be undone, and a stolen token should not be able
// to guess its way past the password step at speed. Five tries per quarter hour
// is generous for the one person doing it and useless to anyone else.
const deleteAccountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many attempts. Try again later.',
  },
});

router.get('/profile', protect, getUserProfile);
router.patch('/profile', protect, updateProfile);
router.put('/profile', protect, updateProfile);
router.put('/password', protect, changePassword);
router.delete('/account', protect, deleteAccountLimiter, deleteAccount);

module.exports = router;
