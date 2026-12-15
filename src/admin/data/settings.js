/**
 * The signups switch.
 *
 * Pausing is a write with a reason and a line in the log; resuming is a write
 * with a line in the log. Reading it never writes, so a public page can ask
 * whether registration is open without side effects.
 */
const AdminSetting = require('../../models/AdminSetting.model');
const { record } = require('./changes');
const { runAtomic } = require('./atomic');

const KEY = 'door';
const LIMITS = { reason: 200 };

const read = async () => {
  const row = await AdminSetting.findOne({ key: KEY }).lean();
  return {
    signupsPaused: Boolean(row && row.signupsPaused),
    signupsPausedReason: (row && row.signupsPausedReason) || '',
    signupsPausedAt: (row && row.signupsPausedAt) || null,
    signupsPausedBy: (row && row.signupsPausedBy) || '',
  };
};

const isPaused = async () => (await read()).signupsPaused;

const pause = async ({ reason, actor }) => {
  const clean = String(reason == null ? '' : reason).trim();
  if (!clean) return { ok: false, reason: 'reason-missing' };
  if (clean.length > LIMITS.reason) return { ok: false, reason: 'reason-long' };

  return runAtomic(async (session) => {
    const now = new Date();
    const existing = await AdminSetting.findOne({ key: KEY }).session(session);

    if (existing && existing.signupsPaused) return { ok: false, reason: 'already-paused' };

    if (!existing) {
      // First time the switch is used: the document is created paused, so the
      // state exists from the same write that sets it.
      try {
        await AdminSetting.create([{
          key: KEY,
          signupsPaused: true,
          signupsPausedReason: clean,
          signupsPausedAt: now,
          signupsPausedBy: actor,
        }], { session });
      } catch (error) {
        if (error && error.code === 11000) return { ok: false, reason: 'already-paused' };
        throw error;
      }
    } else {
      const updated = await AdminSetting.findOneAndUpdate(
        { key: KEY, signupsPaused: { $ne: true } },
        {
          $set: {
            signupsPaused: true, signupsPausedReason: clean, signupsPausedAt: now, signupsPausedBy: actor,
          },
        },
        { returnDocument: 'after', session },
      );

      if (!updated) return { ok: false, reason: 'already-paused' };
    }

    await record({
      actor, action: 'signups.pause', targetType: 'signups', targetId: KEY, summary: 'التسجيل متوقف', detail: clean,
    }, { session });

    return {
      ok: true,
      state: {
        signupsPaused: true, signupsPausedReason: clean, signupsPausedAt: now, signupsPausedBy: actor,
      },
    };
  });
};

const resume = async ({ actor }) => runAtomic(async (session) => {
  const updated = await AdminSetting.findOneAndUpdate(
    { key: KEY, signupsPaused: true },
    {
      $set: {
        signupsPaused: false, signupsPausedReason: '', signupsPausedAt: null, signupsPausedBy: '',
      },
    },
    { returnDocument: 'after', session },
  );

  if (!updated) return { ok: false, reason: 'not-paused' };

  await record({
    actor, action: 'signups.resume', targetType: 'signups', targetId: KEY, summary: 'التسجيل مفتوح',
  }, { session });

  return { ok: true, state: await read() };
});

module.exports = { read, isPaused, pause, resume, LIMITS, KEY };
