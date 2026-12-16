/**
 * Deleting an account means deleting every row that belongs to it, in one
 * place, so no collection can quietly keep a copy of a person who asked to
 * leave. Before this file there was no way to remove an account at all.
 *
 * Two lists, because there are two kinds of row:
 *
 * OWNED is a document that exists only because this person exists: their
 * progress, their mistakes, their conversations, their reset requests. It is
 * deleted.
 *
 * REFERENCES is a row that belongs to someone else but names this person: a
 * dua they offered on another person's reflection, a cheer on another person's
 * milestone. It is not deleted; their id is pulled out of it and the counter
 * beside it goes down, so the other person's wall stays intact without keeping
 * a trace of who left.
 *
 * The user document itself goes last. If any step above fails, the account is
 * still there and the deletion can be run again, which is far better than an
 * account that is gone while its rows are not.
 *
 * test/accountDeletion.test.js reads the models and fails when a schema that
 * points at User is missing from these lists, so a new collection cannot
 * outlive a deleted account by being forgotten here.
 */
const User = require('../models/User.model');
const Progress = require('../models/Progress.model');
const ChatConversation = require('../models/ChatConversation.model');
const PasswordReset = require('../models/PasswordReset.model');
const HifzError = require('../models/HifzError.model');
const Mutashabih = require('../models/Mutashabih.model');
const PageConsolidation = require('../models/PageConsolidation.model');
const Reflection = require('../models/Reflection');
const Activity = require('../models/Activity.model');
const Suggestion = require('../models/Suggestion.model');

const OWNED = [
  { model: Progress, label: 'Progress' },
  { model: ChatConversation, label: 'ChatConversation' },
  { model: PasswordReset, label: 'PasswordReset' },
  { model: HifzError, label: 'HifzError' },
  { model: Mutashabih, label: 'Mutashabih' },
  { model: PageConsolidation, label: 'PageConsolidation' },
  { model: Reflection, label: 'Reflection' },
  { model: Activity, label: 'Activity' },
  // A suggestion sent while signed in belongs to the person who sent it. When
  // they leave, it goes with them; the ones sent with no account are nobody's
  // and stay.
  { model: Suggestion, label: 'Suggestion' },
];

const REFERENCES = [
  { model: Reflection, path: 'duas', counter: 'duaCount', label: 'Reflection.duas' },
  { model: Activity, path: 'cheeredBy', counter: 'cheersCount', label: 'Activity.cheeredBy' },
];

/**
 * Remove one account and everything that belongs to it.
 * Returns a count per collection so the caller can report what actually went.
 */
const deleteAccount = async (userId) => {
  const removed = {};

  for (const entry of OWNED) {
    const result = await entry.model.deleteMany({ user: userId });
    removed[entry.label] = result.deletedCount || 0;
  }

  for (const entry of REFERENCES) {
    const result = await entry.model.updateMany(
      { [entry.path]: userId },
      { $pull: { [entry.path]: userId }, $inc: { [entry.counter]: -1 } },
    );
    removed[entry.label] = result.modifiedCount || 0;
  }

  const user = await User.findByIdAndDelete(userId);
  removed.User = user ? 1 : 0;

  return removed;
};

module.exports = { deleteAccount, OWNED, REFERENCES };
