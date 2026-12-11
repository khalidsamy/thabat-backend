const mongoose = require('mongoose');

/**
 * One password reset request: a six-digit code someone can type and a longer
 * token a link can carry. Both are stored hashed, so a copy of this collection
 * cannot be used to reset anything.
 *
 * A row only exists after a message actually left the building, so an empty
 * collection is the honest state of a backend that cannot send mail yet.
 */
const passwordResetSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    codeHash: { type: String, required: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    expiresAt: { type: Date, required: true },
    codeExpiresAt: { type: Date, required: true },
    attempts: { type: Number, default: 0 },
    usedAt: { type: Date, default: null },
    createdAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false },
);

// Mongo removes a row once it can no longer be used, so nothing lingers.
passwordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('PasswordReset', passwordResetSchema);
