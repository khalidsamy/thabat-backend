const mongoose = require('mongoose');

/**
 * One line in the change log: what the owner did, and when.
 *
 * Append-only by construction: there is no code path that updates or deletes an
 * entry, and no route that would. It records admin actions and the title of an
 * announcement, never a person using the app.
 */
const adminChangeSchema = new mongoose.Schema(
  {
    at: { type: Date, default: Date.now, index: true },
    actor: { type: String, required: true },
    action: {
      type: String,
      required: true,
      enum: [
        'announcement.draft',
        'announcement.publish',
        'announcement.retire',
        'announcement.remove',
      ],
    },
    targetType: { type: String, required: true },
    targetId: { type: String, default: '' },
    summary: { type: String, default: '', maxlength: 120 },
  },
  { versionKey: false },
);

module.exports = mongoose.models.AdminChange || mongoose.model('AdminChange', adminChangeSchema);
