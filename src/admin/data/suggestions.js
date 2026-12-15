/**
 * The owner's inbox for the suggestion box.
 *
 * Two things this module will not do. It will not change `body`: there is no
 * function here that writes the text, so what a visitor sent is what the owner
 * reads. And it will not remove anything: archiving moves a suggestion to a
 * shelf, and the shelf has a way back.
 *
 * Reading is a flag on the row and is not written to the change log. The log is a
 * record of what the owner did to the product; opening a message is not one of
 * those, and a line per read would bury the lines that matter. Archiving is, so it
 * is logged, with the reference of the suggestion and never a copy of its text.
 */
const mongoose = require('mongoose');

const Suggestion = require('../../models/Suggestion.model');
const { record } = require('./changes');

const PER_PAGE = 20;
const VIEWS = ['all', 'held', 'new', 'archived'];

const filterFor = (view) => {
  switch (view) {
    case 'held': return { verdict: 'held', state: { $ne: 'archived' } };
    case 'new': return { state: 'new' };
    case 'archived': return { state: 'archived' };
    default: return { state: { $ne: 'archived' } };
  }
};

/*
 * The fields the screen needs, named one by one. `user` is not among them: the
 * screen says the name that was snapshotted onto the suggestion, and never the id
 * of the account behind it.
 */
const FIELDS = {
  _id: 1,
  body: 1,
  userName: 1,
  verdict: 1,
  severity: 1,
  matches: 1,
  state: 1,
  createdAt: 1,
  readAt: 1,
  archivedAt: 1,
};

const counts = async () => {
  const [held, unread, archived, waiting] = await Promise.all([
    Suggestion.countDocuments({ verdict: 'held', state: { $ne: 'archived' } }),
    Suggestion.countDocuments({ state: 'new' }),
    Suggestion.countDocuments({ state: 'archived' }),
    Suggestion.countDocuments({ state: { $ne: 'archived' } }),
  ]);

  return {
    held, unread, archived, waiting,
  };
};

const inbox = async ({ view = 'all', page = 1 } = {}) => {
  const wanted = VIEWS.includes(view) ? view : 'all';
  const filter = filterFor(wanted);

  const size = PER_PAGE;
  const total = await Suggestion.countDocuments(filter);
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Number(page) || 1), pages);

  const rows = await Suggestion.find(filter, FIELDS)
    // A suggestion the filter held is the one that needs a look, so it comes
    // before the rest; within each, the newest first.
    .sort({ verdict: -1, createdAt: -1, _id: -1 })
    .skip((current - 1) * size)
    .limit(size)
    .lean();

  return {
    rows, total, page: current, pages, perPage: size, view: wanted, counts: await counts(),
  };
};

/** What the log calls a suggestion: a reference, not its text. */
const reference = (row) => `#${String(row._id).slice(-6)}`;

/** Mark one suggestion read. Newest state wins; an already-read row is left alone. */
const markRead = async ({ id }) => {
  if (!mongoose.isValidObjectId(id)) return { ok: false, reason: 'missing' };

  const row = await Suggestion.findOneAndUpdate(
    { _id: id, state: 'new' },
    { $set: { state: 'read', readAt: new Date() } },
    { returnDocument: 'after' },
  ).lean();

  if (!row) return { ok: false, reason: 'stale' };
  return { ok: true };
};

/**
 * Move a suggestion to the shelf, and log it in the same step. If the log write
 * fails the row goes back where it was, so the log and the inbox cannot end up
 * disagreeing about what happened.
 */
const archive = async ({ id, actor }) => {
  if (!mongoose.isValidObjectId(id)) return { ok: false, reason: 'missing' };

  const now = new Date();
  const row = await Suggestion.findOneAndUpdate(
    { _id: id, state: { $ne: 'archived' } },
    { $set: { state: 'archived', archivedAt: now } },
    { returnDocument: 'after' },
  ).lean();

  if (!row) return { ok: false, reason: 'stale' };

  try {
    await record({
      actor,
      action: 'suggestion.archive',
      targetType: 'suggestion',
      targetId: String(row._id),
      summary: reference(row),
    });
  } catch (error) {
    await Suggestion.updateOne(
      { _id: row._id, state: 'archived' },
      { $set: { state: row.readAt ? 'read' : 'new', archivedAt: null } },
    );
    throw error;
  }

  return { ok: true };
};

/** Back off the shelf. Archived is a shelf, not a bin. */
const restore = async ({ id, actor }) => {
  if (!mongoose.isValidObjectId(id)) return { ok: false, reason: 'missing' };

  const onShelf = await Suggestion.findOne({ _id: id, state: 'archived' }).select('readAt').lean();
  if (!onShelf) return { ok: false, reason: 'stale' };

  // Back to read, not to new: it has been looked at by definition, and a restore
  // should not add to the count of messages nobody has opened.
  const row = await Suggestion.findOneAndUpdate(
    { _id: id, state: 'archived' },
    { $set: { state: 'read', readAt: onShelf.readAt || new Date(), archivedAt: null } },
    { returnDocument: 'after' },
  ).lean();

  if (!row) return { ok: false, reason: 'stale' };

  try {
    await record({
      actor,
      action: 'suggestion.restore',
      targetType: 'suggestion',
      targetId: String(row._id),
      summary: reference(row),
    });
  } catch (error) {
    await Suggestion.updateOne(
      { _id: row._id, state: 'read' },
      { $set: { state: 'archived', archivedAt: row.archivedAt } },
    );
    throw error;
  }

  return { ok: true };
};

module.exports = {
  inbox, counts, markRead, archive, restore, PER_PAGE, VIEWS,
};
