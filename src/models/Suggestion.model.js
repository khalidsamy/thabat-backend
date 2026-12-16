const mongoose = require('mongoose');

/**
 * One suggestion from the box on the public site.
 *
 * Two separate things are recorded, and they never overwrite each other:
 *
 * - `verdict` is what the filter said about the text when it arrived. It is
 *   evidence about the message, and it stays as it was even after the owner has
 *   read the message or archived it.
 * - `state` is where the message sits in the owner's inbox: new, read, archived.
 *
 * Nothing here is deleted, and nothing here is edited. The text a visitor sent is
 * the text the owner reads, so archiving is a shelf rather than a bin, and there
 * is no route anywhere that rewrites `body`.
 */
const suggestionSchema = new mongoose.Schema(
  {
    body: {
      type: String,
      required: true,
      trim: true,
      maxlength: 600,
    },

    // The account that sent it, when it was sent signed in. Null means it came
    // through the public page, which has no account behind it. The field is
    // `user` because every other collection here names it the same way, and
    // src/services/accountDeletion.js clears them by that name.
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },

    // The account's name as it was at the moment of sending. Snapshotted so the
    // inbox can say who it came from without reading the user collection again,
    // and so the record does not change when a person renames or deletes their
    // account. It is a name and nothing else: no email, no id on the screen.
    userName: { type: String, default: null, maxlength: 50 },

    // What the filter decided. `held` does not mean refused: a held suggestion is
    // delivered and sits at the top of the inbox with the rule that caught it.
    verdict: { type: String, enum: ['clean', 'held'], default: 'clean', index: true },
    severity: { type: String, enum: ['none', 'mild', 'severe'], default: 'none' },

    // The rule names that fired, never the words themselves: the visitor's text is
    // stored once, in `body`.
    matches: { type: [String], default: [] },

    state: { type: String, enum: ['new', 'read', 'archived'], default: 'new', index: true },

    createdAt: { type: Date, default: Date.now },
    readAt: { type: Date, default: null },
    archivedAt: { type: Date, default: null },
  },
  { versionKey: false },
);

suggestionSchema.index({ createdAt: -1 });
suggestionSchema.index({ state: 1, createdAt: -1 });

module.exports = mongoose.models.Suggestion || mongoose.model('Suggestion', suggestionSchema);
