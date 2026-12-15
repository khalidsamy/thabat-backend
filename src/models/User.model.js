const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [50, 'Name cannot exceed 50 characters'],
    },

    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [
        /^\S+@\S+\.\S+$/,
        'Please provide a valid email address',
      ],
    },

    passwordHash: {
      type: String,
      required: [true, 'Password hash is required'],
      select: false,
    },

    // Bumped whenever every session for this account has to stop: a password
    // reset, a password change, or the account being deleted. The token carries
    // the version it was minted against, and the middleware refuses a token
    // whose version no longer matches the account.
    tokenVersion: {
      type: Number,
      default: 0,
    },

    // Suspension, set by the owner from the door. Nothing is deleted, and the
    // account can be given back exactly as it was.
    suspendedAt: { type: Date, default: null },
    suspensionReason: { type: String, default: null },
    suspendedBy: { type: String, default: null },

    setupCompleted: {
      type: Boolean,
      default: false,
    },
    hifzStatus: {
      juzCount: { type: Number, default: 0 },
      surahs: [{ type: Number }],
    },
    // Which way the user is memorising. Setup has always asked this; the API
    // used to drop it, which left the assistant with no plan to read.
    hifzDirection: {
      type: String,
      enum: ['START_FROM_BEGINNING', 'START_FROM_END'],
      default: null,
    },
    currentGoal: {
      type: String,
      enum: ['MEMORIZING_NEW', 'REVIEWING_OLD'],
      default: 'MEMORIZING_NEW',
    },
    dailyCapacity: {
      pages: { type: Number, default: 1 },
      lines: { type: Number, default: 0 },
    },
    revisionIntensity: {
      type: String,
      enum: ['1_JUZ', '2_JUZ', 'HIZB', 'RUB_EL_HIZB', 'NONE'],
      default: 'NONE',
    },
    lastActive: {
      type: Date,
      default: Date.now,
    },
    /**
     * User's preferred review pace in days (7, 10, or 14)
     */
    reviewPace: {
      type: Number,
      enum: [7, 10, 14],
      default: 10,
    },
    currentTargetSurah: {
      type: String,
      default: 'Al-Baqarah',
    },
    masteryHistory: [
      {
        score: Number,
        surah: String,
        date: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    examStats: {
      passed: { type: Number, default: 0 },
      failed: { type: Number, default: 0 },
    },
    examHistory: [
      {
        juz: Number,
        surah: String,
        status: { type: String, enum: ['PASSED', 'FAILED'] },
        date: {
          type: Date,
          default: Date.now,
        },
      },
    ],
  },
  {
    timestamps: true,
  }
);

const User = mongoose.model('User', userSchema);

module.exports = User;
