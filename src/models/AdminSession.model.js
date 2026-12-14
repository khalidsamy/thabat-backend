const mongoose = require('mongoose');

/**
 * One signed-in admin browser.
 *
 * The cookie carries a random token; this row holds only its hash. A session
 * ends three ways: the idle window closes, the absolute limit is reached, or the
 * row is marked revoked. Signing out everywhere is deleting the rows, which is
 * the whole reason the admin side uses a session record instead of a token that
 * carries its own authority.
 */
const adminSessionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true, index: true },

  identity: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'AdminIdentity',
    required: true,
    index: true,
  },

  createdAt: { type: Date, default: Date.now },
  lastSeenAt: { type: Date, default: Date.now },

  // When the session goes idle.
  idleExpiresAt: { type: Date, required: true },

  // When it ends no matter how busy it has been.
  expiresAt: { type: Date, required: true },

  revokedAt: { type: Date, default: null },
});

// A day after a session can no longer be used, the row removes itself. The extra
// day is there so a suspicious session can still be seen for a moment after it
// stops working.
adminSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

module.exports = mongoose.model('AdminSession', adminSessionSchema);
