/**
 * Announcements: one draft at a time, one live at a time, nothing deleted.
 *
 * Every write goes through here, and every write leaves one line in the change
 * log. Two things make the guarantees structural rather than hopeful:
 *
 * - the database holds a unique index on the live state, so two publishes racing
 *   each other cannot both leave a live announcement, whatever order they land
 *   in or how many processes are serving the door;
 * - where the database supports transactions, the state changes and the log
 *   line commit together, so an interrupted write leaves nothing half done. On a
 *   standalone database, which has no transactions, the same call runs in an
 *   order that can be undone, and undoes itself.
 */
const crypto = require('crypto');
const mongoose = require('mongoose');

const Announcement = require('../../models/Announcement.model');
const { record } = require('./changes');
const { dayIn, isDay } = require('./clock');

const LIMITS = { title: 80, body: 400 };

let transactionSupport = null;

/** Whether this database can commit several documents together. Asked once. */
const supportsTransactions = async () => {
  if (transactionSupport !== null) return transactionSupport;
  try {
    const info = await mongoose.connection.db.admin().command({ hello: 1 });
    transactionSupport = Boolean(info.setName || info.msg === 'isdbgrid');
  } catch (error) {
    transactionSupport = false;
  }
  return transactionSupport;
};

const runAtomic = async (work) => {
  if (!(await supportsTransactions())) return work(null);

  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    }, { readPreference: 'primary', writeConcern: { w: 'majority' } });
    return result;
  } finally {
    await session.endSession();
  }
};

/** A fingerprint of the exact text the owner was shown, so a confirmation cannot drift. */
const versionOf = (doc) => crypto
  .createHash('sha256')
  .update([
    doc.title,
    doc.body,
    doc.expiresOn || '',
    new Date(doc.updatedAt).toISOString(),
  ].join('\u0000'))
  .digest('hex')
  .slice(0, 32);

/** Trim, check the length, and answer with either the clean values or a reason. */
const validate = ({ title, body, expiresOn }) => {
  const cleanTitle = String(title == null ? '' : title).trim();
  const cleanBody = String(body == null ? '' : body).trim();

  if (!cleanTitle) return { ok: false, reason: 'title-missing', title: cleanTitle, body: cleanBody };
  if (cleanTitle.length > LIMITS.title) return { ok: false, reason: 'title-long', title: cleanTitle, body: cleanBody };
  if (!cleanBody) return { ok: false, reason: 'body-missing', title: cleanTitle, body: cleanBody };
  if (cleanBody.length > LIMITS.body) return { ok: false, reason: 'body-long', title: cleanTitle, body: cleanBody };

  const rawExpiry = String(expiresOn == null ? '' : expiresOn).trim();
  if (rawExpiry && !isDay(rawExpiry)) {
    return { ok: false, reason: 'expiry-invalid', title: cleanTitle, body: cleanBody, expiresOn: rawExpiry };
  }
  if (rawExpiry && rawExpiry < dayIn()) {
    return { ok: false, reason: 'expiry-past', title: cleanTitle, body: cleanBody, expiresOn: rawExpiry };
  }

  return {
    ok: true, title: cleanTitle, body: cleanBody, expiresOn: rawExpiry || null,
  };
};

/**
 * Whether an announcement is past its last day. The published view must ask this
 * before showing anything: an announcement that is over is shown as over, never
 * quietly kept forever.
 */
const isOver = (announcement, now = new Date()) => Boolean(
  announcement && announcement.expiresOn && dayIn(now) > announcement.expiresOn,
);

/** The one rule a public renderer needs: live, and not past its last day. */
const isShowing = (announcement, now = new Date()) => Boolean(
  announcement && announcement.state === 'live' && !isOver(announcement, now),
);

const project = {
  _id: 1, title: 1, body: 1, state: 1, actor: 1, updatedAt: 1, publishedAt: 1, archivedAt: 1, expiresOn: 1,
};

/** What the page needs: the draft being worked on, the live one, and the last few retired. */
const board = async () => {
  const [draft, live, archived] = await Promise.all([
    Announcement.findOne({ state: 'draft' }).select(project).sort({ updatedAt: -1 }).lean(),
    Announcement.findOne({ state: 'live' }).select(project).sort({ publishedAt: -1 }).lean(),
    Announcement.find({ state: 'archived' }).select(project).sort({ archivedAt: -1 }).limit(3).lean(),
  ]);

  return {
    draft, live, archived, over: isOver(live),
  };
};

/** Save the single draft: update the one in hand, or start a new one. */
const saveDraft = async ({
  title, body, expiresOn = null, actor, expectedVersion = null,
}) => {
  const checked = validate({ title, body, expiresOn });
  if (!checked.ok) return checked;

  return runAtomic(async (session) => {
    const now = new Date();
    const existing = await Announcement.findOne({ state: 'draft' }).sort({ updatedAt: -1 }).session(session);

    // The form carries the version of the draft it was rendered from. If the
    // draft moved on since, this edit would silently overwrite it, so it is
    // refused and the owner is shown the current text instead.
    if (expectedVersion !== null) {
      const current = existing ? versionOf(existing) : '';
      if (current !== String(expectedVersion)) {
        return { ok: false, reason: 'conflict', title: checked.title, body: checked.body };
      }
    }

    const doc = existing || new Announcement({ state: 'draft', actor });
    doc.title = checked.title;
    doc.body = checked.body;
    doc.expiresOn = checked.expiresOn;
    doc.actor = actor;
    doc.updatedAt = now;
    await doc.save({ session });

    await record({
      actor,
      action: 'announcement.draft',
      targetId: String(doc._id),
      summary: checked.title,
    }, { session });

    return { ok: true, announcement: doc.toObject() };
  });
};

/**
 * Publish one draft. Replacing whatever was live is part of this operation, so
 * it is one log line with the replaced title as its detail: a separate line for
 * the retirement could survive on its own and leave the log describing half an
 * operation.
 */
const publish = async ({ id, actor }) => {
  const target = id
    ? await Announcement.findOne({ _id: id, state: 'draft' }).lean()
    : await Announcement.findOne({ state: 'draft' }).sort({ updatedAt: -1 }).lean();

  if (!target) return { ok: false, reason: 'no-draft' };

  return runAtomic(async (session) => {
    const now = new Date();

    const previous = await Announcement.findOne({ state: 'live' }).session(session);
    const replaces = previous && String(previous._id) !== String(target._id) ? previous : null;

    if (replaces) {
      // Only a document that is still live is retired, so a concurrent publish
      // cannot retire an announcement the other request already handled.
      await Announcement.updateOne(
        { _id: replaces._id, state: 'live' },
        { $set: { state: 'archived', archivedAt: now, updatedAt: now } },
        { session },
      );
    }

    let claimed;
    try {
      claimed = await Announcement.findOneAndUpdate(
        { _id: target._id, state: 'draft' },
        { $set: { state: 'live', publishedAt: now, updatedAt: now, actor } },
        { new: true, session },
      );
    } catch (error) {
      // The unique index refused a second live announcement. On a standalone
      // database there is no transaction to undo the retirement above, so put it
      // back: the announcement that was live before this call is live again.
      if (error && error.code === 11000) {
        const stillLive = await Announcement.countDocuments({ state: 'live' });
        if (replaces && stillLive === 0) {
          await Announcement.updateOne(
            { _id: replaces._id, state: 'archived' },
            { $set: { state: 'live', archivedAt: null } },
          );
        }
        return { ok: false, reason: 'conflict' };
      }
      throw error;
    }

    if (!claimed) return { ok: false, reason: 'stale' };

    try {
      await record({
        actor,
        action: 'announcement.publish',
        targetId: String(claimed._id),
        summary: claimed.title,
        detail: replaces ? replaces.title : '',
        body: claimed.body,
        expiresOn: claimed.expiresOn || '',
      }, { session });
    } catch (error) {
      // Inside a transaction the abort does this. Without one, put the board
      // back by hand: an announcement must never be live with no line saying
      // who published it and when.
      if (!session) {
        await Announcement.updateOne(
          { _id: claimed._id, state: 'live' },
          { $set: { state: 'draft', publishedAt: null, updatedAt: target.updatedAt } },
        );
        if (replaces && (await Announcement.countDocuments({ state: 'live' })) === 0) {
          await Announcement.updateOne(
            { _id: replaces._id, state: 'archived' },
            { $set: { state: 'live', archivedAt: null } },
          );
        }
      }
      throw error;
    }

    return { ok: true, announcement: claimed.toObject(), replaced: replaces ? replaces.title : null };
  });
};

/** Take the live announcement down. Archived, never deleted, logged in the same step. */
const remove = async ({ id, actor }) => {
  const target = id
    ? await Announcement.findOne({ _id: id, state: 'live' }).lean()
    : await Announcement.findOne({ state: 'live' }).sort({ publishedAt: -1 }).lean();

  if (!target) return { ok: false, reason: 'no-live' };

  return runAtomic(async (session) => {
    const now = new Date();
    const archived = await Announcement.findOneAndUpdate(
      { _id: target._id, state: 'live' },
      { $set: { state: 'archived', archivedAt: now, updatedAt: now, actor } },
      { new: true, session },
    );

    if (!archived) return { ok: false, reason: 'stale' };

    try {
      await record({
        actor,
        action: 'announcement.remove',
        targetId: String(archived._id),
        summary: archived.title,
      }, { session });
    } catch (error) {
      if (!session) {
        await Announcement.updateOne(
          { _id: archived._id, state: 'archived' },
          { $set: { state: 'live', archivedAt: null, updatedAt: target.updatedAt } },
        );
      }
      throw error;
    }

    return { ok: true, announcement: archived.toObject() };
  });
};

module.exports = {
  board, saveDraft, publish, remove, validate, versionOf, isOver, isShowing, LIMITS, supportsTransactions,
};
