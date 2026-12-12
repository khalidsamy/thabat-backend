const PageConsolidation = require('../models/PageConsolidation.model');
const { LADDER_DAYS, applyResult, dueOnForRung, startOfDay } = require('../utils/consolidationLadder');

/**
 * The JWT carries `userId`, not `_id`. Reading the token's _id here left the
 * ladder query unscoped and matched nothing, which is why the block never
 * appeared. Keep one accessor so the two agree.
 */
const ownerId = (req) => (req.user && (req.user.userId || req.user._id)) || null;

const todayEnd = () => {
  const d = startOfDay(new Date());
  d.setHours(23, 59, 59, 999);
  return d;
};

/**
 * Create ladder entries for pages newly memorised today. Called from the
 * progress update, so the ladder starts from now on and never backfills.
 */
const registerNewPages = async (userId, pages, memorizedOn = new Date()) => {
  if (!Array.isArray(pages) || !pages.length) return [];
  const day = startOfDay(memorizedOn);
  const created = [];
  for (const page of pages) {
    const number = Number(page);
    if (!Number.isInteger(number) || number < 1 || number > 604) continue;
    try {
      const doc = await PageConsolidation.findOneAndUpdate(
        { user: userId, page: number },
        {
          $setOnInsert: {
            user: userId,
            page: number,
            memorizedOn: day,
            rung: 0,
            dueOn: dueOnForRung(0, day),
            graduated: false,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      created.push(doc);
    } catch (err) {
      if (err.code !== 11000) throw err;
    }
  }
  return created;
};

exports.getDue = async (req, res, next) => {
  try {
    const due = await PageConsolidation.find({
      user: ownerId(req),
      graduated: false,
      dueOn: { $lte: todayEnd() },
    })
      .sort({ dueOn: 1, page: 1 })
      .lean();

    res.json({
      success: true,
      ladder: LADDER_DAYS,
      count: due.length,
      items: due.map((d) => ({
        id: d._id,
        page: d.page,
        rung: d.rung,
        rungNumber: d.rung + 1,
        dueOn: d.dueOn,
        lastScore: d.lastScore,
      })),
    });
  } catch (err) {
    next(err);
  }
};

exports.recordResult = async (req, res, next) => {
  try {
    const { score } = req.body;
    if (score === undefined || Number.isNaN(Number(score))) {
      return res.status(400).json({ success: false, message: 'A recitation score is required' });
    }

    const doc = await PageConsolidation.findOne({ _id: req.params.id, user: ownerId(req) });
    if (!doc) return res.status(404).json({ success: false, message: 'Page not found on the ladder' });

    const outcome = applyResult({
      rung: doc.rung,
      memorizedOn: doc.memorizedOn,
      score: Number(score),
      previousFailed: doc.lastFailed,
    });

    doc.rung = outcome.rung;
    doc.graduated = outcome.graduated;
    doc.dueOn = outcome.dueOn;
    doc.lastScore = Number(score);
    doc.lastFailed = !outcome.passed;
    doc.results.push({ rung: doc.rung, score: Number(score), passed: outcome.passed });
    await doc.save();

    res.json({
      success: true,
      passed: outcome.passed,
      graduated: outcome.graduated,
      rung: doc.rung,
      nextDueOn: doc.dueOn,
    });
  } catch (err) {
    next(err);
  }
};

exports.registerNewPages = registerNewPages;
exports.ownerId = ownerId;
