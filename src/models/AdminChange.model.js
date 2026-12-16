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
      // One line per operation the owner performed. Replacing an announcement
      // is part of publishing a new one, so it is a detail on that line rather
      // than a second line that could be lost on its own.
      //
      // Suggestions are logged when they move on or off the shelf, and not when
      // they are read: reading changes nothing about the message, and a line per
      // read would bury the lines that do.
      enum: [
        'announcement.draft',
        'announcement.publish',
        'announcement.remove',
        'account.suspend',
        'account.reactivate',
        'signups.pause',
        'signups.resume',
        'suggestion.archive',
        'suggestion.restore',
      ],
    },
    targetType: { type: String, required: true },
    targetId: { type: String, default: '' },
    summary: { type: String, default: '', maxlength: 120 },
    // What people actually saw: the body as published, kept on the line itself.
    // A log of titles cannot answer "what did it say last week", and this cannot
    // be backfilled later.
    body: { type: String, default: '', maxlength: 400 },
    expiresOn: { type: String, default: '' },
    // What the operation displaced, when it displaced something.
    detail: { type: String, default: '', maxlength: 120 },
  },
  { versionKey: false },
);

module.exports = mongoose.models.AdminChange || mongoose.model('AdminChange', adminChangeSchema);
