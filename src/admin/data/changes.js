/**
 * The change log.
 *
 * `record` is the only writer and `history` is the only reader: there is no
 * function here that edits or deletes an entry, so the log cannot be made to
 * disagree with what happened. Every line names an admin action and, at most,
 * the title of an announcement.
 */
const AdminChange = require('../../models/AdminChange.model');

const PER_PAGE = 25;
const MAX_PER_PAGE = 50;

const record = (
  {
    actor, action, targetType = 'announcement', targetId = '', summary = '', detail = '', body = '', expiresOn = '',
  },
  { session = null } = {},
) => AdminChange.create([{
  actor: String(actor || '').slice(0, 64),
  action,
  targetType,
  targetId: String(targetId || '').slice(0, 64),
  summary: String(summary || '').slice(0, 120),
  detail: String(detail || '').slice(0, 120),
  body: String(body || '').slice(0, 400),
  expiresOn: String(expiresOn || '').slice(0, 10),
}], { session }).then((rows) => rows[0]);

const history = async ({ page = 1, perPage = PER_PAGE } = {}) => {
  const size = Math.min(Math.max(Number(perPage) || PER_PAGE, 1), MAX_PER_PAGE);
  const total = await AdminChange.countDocuments({});
  const pages = Math.max(1, Math.ceil(total / size));
  const wanted = Math.min(Math.max(Number(page) || 1, 1), pages);

  const rows = await AdminChange.find({})
    .select({
      _id: 0, at: 1, actor: 1, action: 1, targetType: 1, targetId: 1, summary: 1, detail: 1, body: 1, expiresOn: 1,
    })
    .sort({ at: -1 })
    .skip((wanted - 1) * size)
    .limit(size)
    .lean();

  return { rows, total, page: wanted, pages, perPage: size };
};

module.exports = { record, history, PER_PAGE };
