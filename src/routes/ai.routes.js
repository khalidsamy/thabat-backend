const express = require('express');
const multer = require('multer');
const {
  chatWithCoach,
  listConversations,
  getConversation,
  deleteConversation,
} = require('../controllers/ai.controller');
const { transcribeRecitation } = require('../controllers/transcription.controller');
const { checkRecitationAudio } = require('../controllers/recite.controller');
const { protect } = require('../middleware/auth.middleware');
const rateLimit = require('express-rate-limit');

const { ipKeyGenerator } = rateLimit;
const { authSubject } = require('../middleware/authRateLimit');

const router = express.Router();

// Memory storage for small audio chunks (recitations)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit per recitation
});

// Behind Cloudflare the socket address is the proxy, so fall back to the real
// client from X-Forwarded-For, the same way the app-wide limiter does. That
// header is written by the caller, so it is only the fallback: every route below
// runs `protect` first and the account is what the budget is keyed on.
const clientKey = (req) => {
  const forwarded = req.headers['x-forwarded-for'];
  const client = typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : '';
  if (client) return client;
  return typeof ipKeyGenerator === 'function' ? ipKeyGenerator(req.ip) : String(req.ip || 'unknown');
};

// Strict rate limit for AI usage
const aiLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  keyGenerator: authSubject,
  message: {
    success: false,
    message: "The Coach is resting. Please try again in a few minutes."
  }
});

// Transcription specific limiter
const transcriptionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  keyGenerator: authSubject,
  message: { success: false, message: "Too many recitations. Take a small break!" }
});

// Recitation checking is one request per ayah, so it needs more headroom than
// the assistant, but still a ceiling: 60 ayahs in 10 minutes per user.
const reciteLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 60,
  keyGenerator: authSubject,
  message: { success: false, code: 'rate_limited', message: "Too many recitations. Take a small break!" }
});

router.post('/chat', protect, aiLimiter, chatWithCoach);

// The user's own past conversations with the assistant. Protected and scoped to
// the signed-in user; the list never carries message bodies.
router.get('/chat/conversations', protect, listConversations);
router.get('/chat/conversations/:id', protect, getConversation);
router.delete('/chat/conversations/:id', protect, deleteConversation);
router.post('/transcribe', protect, transcriptionLimiter, upload.single('audio'), transcribeRecitation);
router.post('/recite', protect, reciteLimiter, upload.single('audio'), checkRecitationAudio);

module.exports = router;
