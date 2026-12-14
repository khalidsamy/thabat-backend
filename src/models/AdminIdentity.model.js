const mongoose = require('mongoose');

/**
 * The one identity that may open the admin door.
 *
 * This is deliberately not a user with a flag. There is no signup, no invite and
 * no endpoint that creates one: the only way a document appears here is the
 * seeding script, run by the owner, with database access. Everything on this
 * schema is either a hash or a sealed value, so a copy of the database is not a
 * copy of the way in.
 */
const adminIdentitySchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    passwordHash: {
      type: String,
      required: true,
      select: false,
    },

    // The authenticator secret, sealed with a key from the environment. Selected
    // only where it is actually needed.
    totpSecretSealed: {
      type: String,
      required: true,
      select: false,
    },

    // The last time step accepted, so a code cannot be replayed inside its own
    // thirty seconds.
    lastTotpStep: {
      type: Number,
      default: 0,
    },

    // Eight single-use ways back in, stored as bcrypt hashes.
    recoveryCodes: [
      {
        hash: { type: String, required: true },
        usedAt: { type: Date, default: null },
      },
    ],

    // Lockout state. It lives here rather than in memory because the free server
    // sleeps, and a sleeping server must not forget that someone was guessing.
    failedAttempts: { type: Number, default: 0 },
    firstFailedAt: { type: Date, default: null },
    lockLevel: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null },

    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true },
);

module.exports = mongoose.model('AdminIdentity', adminIdentitySchema);
