const express = require('express');

const { submitApi } = require('../controllers/suggestions.controller');
const { suggestionLimiter } = require('../middleware/suggestionRateLimit');
const { optionalUser } = require('../middleware/auth.middleware');

const router = express.Router();

// One write, and no read at all. There is no public route that lists
// suggestions: what one person writes is for the owner's inbox and nobody else,
// not even the person who wrote it.
router.post('/', suggestionLimiter, optionalUser, submitApi);

module.exports = router;
