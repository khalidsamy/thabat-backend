const mongoose = require('mongoose');

const pageConsolidationSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required'],
      index: true,
    },
    page: {
      type: Number,
      required: [true, 'Page number is required'],
      min: [1, 'Page must be between 1 and 604'],
      max: [604, 'Page must be between 1 and 604'],
    },
    memorizedOn: {
      type: Date,
      required: true,
    },
    // Rungs passed so far. 0 means the day-1 check is still ahead.
    rung: {
      type: Number,
      default: 0,
      min: 0,
    },
    dueOn: {
      type: Date,
      default: null,
      index: true,
    },
    graduated: {
      type: Boolean,
      default: false,
    },
    lastScore: {
      type: Number,
      default: null,
    },
    lastFailed: {
      type: Boolean,
      default: false,
    },
    // Kept so the weekly teacher summary can use the results later.
    results: [
      {
        at: { type: Date, default: Date.now },
        rung: Number,
        score: Number,
        passed: Boolean,
      },
    ],
  },
  { timestamps: true }
);

pageConsolidationSchema.index({ user: 1, page: 1 }, { unique: true });
pageConsolidationSchema.index({ user: 1, dueOn: 1, graduated: 1 });

module.exports = mongoose.model('PageConsolidation', pageConsolidationSchema);
