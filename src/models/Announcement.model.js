const mongoose = require('mongoose');

/**
 * One announcement shown inside the app.
 *
 * Three states and no deletion: a draft becomes live when the owner publishes
 * it, and a live one becomes archived when it is removed or replaced. Nothing
 * here is ever erased, so the change log and the record always agree about what
 * was said and when.
 */
const announcementSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 80 },
    body: { type: String, required: true, trim: true, maxlength: 400 },

    state: {
      type: String,
      enum: ['draft', 'live', 'archived'],
      default: 'draft',
      index: true,
    },

    // The admin who last acted on it. An admin username, never a person using
    // the app.
    actor: { type: String, required: true },

    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now },
    publishedAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
  },
  { versionKey: false },
);

module.exports = mongoose.models.Announcement || mongoose.model('Announcement', announcementSchema);
