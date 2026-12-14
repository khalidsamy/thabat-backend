/**
 * Announcements: one draft at a time, one live at a time, nothing deleted.
 *
 * Every write goes through here, and every write leaves a line in the change
 * log. Publishing retires whatever was live before, so the app can never show
 * two announcements at once, and removing archives rather than deletes, so the
 * record of what was shown survives.
 */
const Announcement = require('../../models/Announcement.model');
const { record } = require('./changes');

const LIMITS = { title: 80, body: 400 };

/** Trim, check the length, and answer with either the clean values or a reason. */
const validate = ({ title, body }) => {
  const cleanTitle = String(title == null ? '' : title).trim();
  const cleanBody = String(body == null ? '' : body).trim();

  if (!cleanTitle) return { ok: false, reason: 'title-missing', title: cleanTitle, body: cleanBody };
  if (cleanTitle.length > LIMITS.title) return { ok: false, reason: 'title-long', title: cleanTitle, body: cleanBody };
  if (!cleanBody) return { ok: false, reason: 'body-missing', title: cleanTitle, body: cleanBody };
  if (cleanBody.length > LIMITS.body) return { ok: false, reason: 'body-long', title: cleanTitle, body: cleanBody };

  return { ok: true, title: cleanTitle, body: cleanBody };
};

const project = { _id: 1, title: 1, body: 1, state: 1, actor: 1, updatedAt: 1, publishedAt: 1, archivedAt: 1 };

/** What the page needs: the draft being worked on, the live one, and the last few retired. */
const board = async () => {
  const [draft, live, archived] = await Promise.all([
    Announcement.findOne({ state: 'draft' }).select(project).sort({ updatedAt: -1 }).lean(),
    Announcement.findOne({ state: 'live' }).select(project).sort({ publishedAt: -1 }).lean(),
    Announcement.find({ state: 'archived' }).select(project).sort({ archivedAt: -1 }).limit(3).lean(),
  ]);

  return { draft, live, archived };
};

/** Save the single draft: update the one in hand, or start a new one. */
const saveDraft = async ({ title, body, actor }) => {
  const checked = validate({ title, body });
  if (!checked.ok) return checked;

  const now = new Date();
  const existing = await Announcement.findOne({ state: 'draft' }).sort({ updatedAt: -1 });

  const doc = existing || new Announcement({ state: 'draft', actor });
  doc.title = checked.title;
  doc.body = checked.body;
  doc.actor = actor;
  doc.updatedAt = now;
  await doc.save();

  await record({
    actor,
    action: 'announcement.draft',
    targetId: String(doc._id),
    summary: checked.title,
  });

  return { ok: true, announcement: doc.toObject() };
};

/**
 * Publish the draft, or a named draft.
 *
 * One operation, one log line: replacing whatever was live is part of this, so
 * it is written as the detail of the publish line rather than as a separate
 * line that could survive on its own. The state changes come first and the log
 * line last; if the log write fails, everything goes back to how it was, so the
 * app and the record never disagree about what is published.
 */
const publish = async ({ id, actor }) => {
  const target = id
    ? await Announcement.findOne({ _id: id, state: 'draft' })
    : await Announcement.findOne({ state: 'draft' }).sort({ updatedAt: -1 });

  if (!target) return { ok: false, reason: 'no-draft' };

  const now = new Date();
  const previous = await Announcement.findOne({ state: 'live' });
  const replaces = previous && String(previous._id) !== String(target._id) ? previous : null;

  const targetBefore = { state: target.state, publishedAt: target.publishedAt, updatedAt: target.updatedAt, actor: target.actor };
  const previousBefore = replaces
    ? { state: replaces.state, archivedAt: replaces.archivedAt, updatedAt: replaces.updatedAt }
    : null;

  const restore = async () => {
    target.state = targetBefore.state;
    target.publishedAt = targetBefore.publishedAt;
    target.updatedAt = targetBefore.updatedAt;
    target.actor = targetBefore.actor;
    await target.save();

    if (replaces && previousBefore) {
      replaces.state = previousBefore.state;
      replaces.archivedAt = previousBefore.archivedAt;
      replaces.updatedAt = previousBefore.updatedAt;
      await replaces.save();
    }
  };

  try {
    if (replaces) {
      replaces.state = 'archived';
      replaces.archivedAt = now;
      replaces.updatedAt = now;
      await replaces.save();
    }

    target.state = 'live';
    target.publishedAt = now;
    target.updatedAt = now;
    target.actor = actor;
    await target.save();

    await record({
      actor,
      action: 'announcement.publish',
      targetId: String(target._id),
      summary: target.title,
      detail: replaces ? replaces.title : '',
    });
  } catch (error) {
    // Put the board back. If even this fails, the caller gets the error and the
    // screen shows nothing published, which is the safe side of a partial write.
    try {
      await restore();
    } catch (restoreError) {
      error.restoreError = restoreError.message;
    }
    throw error;
  }

  return { ok: true, announcement: target.toObject(), replaced: replaces ? replaces.title : null };
};

/** Take the live announcement down. Archived, never deleted, and logged in the same step. */
const remove = async ({ id, actor }) => {
  const target = id
    ? await Announcement.findOne({ _id: id, state: 'live' })
    : await Announcement.findOne({ state: 'live' }).sort({ publishedAt: -1 });

  if (!target) return { ok: false, reason: 'no-live' };

  const now = new Date();
  const before = { state: target.state, archivedAt: target.archivedAt, updatedAt: target.updatedAt, actor: target.actor };

  try {
    target.state = 'archived';
    target.archivedAt = now;
    target.updatedAt = now;
    target.actor = actor;
    await target.save();

    await record({
      actor,
      action: 'announcement.remove',
      targetId: String(target._id),
      summary: target.title,
    });
  } catch (error) {
    try {
      target.state = before.state;
      target.archivedAt = before.archivedAt;
      target.updatedAt = before.updatedAt;
      target.actor = before.actor;
      await target.save();
    } catch (restoreError) {
      error.restoreError = restoreError.message;
    }
    throw error;
  }

  return { ok: true, announcement: target.toObject() };
};

module.exports = { board, saveDraft, publish, remove, validate, LIMITS };
