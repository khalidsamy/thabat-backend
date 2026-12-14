/**
 * The one read behind the accounts page, and the only place the door touches a
 * person's record.
 *
 * The approved scope is three fields: name, email and the registration date.
 * The projection below names them explicitly and drops `_id`, so a later schema
 * change cannot widen what the page receives: a field that is not listed here
 * is never read, whatever else the collection holds.
 */
const User = require('../../models/User.model');

const PER_PAGE = 50;
const MAX_TERM = 80;

const FIELDS = { _id: 0, name: 1, email: 1, createdAt: 1 };

/** A literal search: the term is escaped, so a query cannot become a pattern. */
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const cleanTerm = (value) => String(value == null ? '' : value).trim().slice(0, MAX_TERM);

const listAccounts = async ({ q = '', page = 1, perPage = PER_PAGE } = {}) => {
  const term = cleanTerm(q);
  const filter = term
    ? {
      $or: [
        { name: new RegExp(escapeRegex(term), 'i') },
        { email: new RegExp(escapeRegex(term), 'i') },
      ],
    }
    : {};

  const size = Math.max(1, Math.min(PER_PAGE, Number(perPage) || PER_PAGE));
  const total = await User.countDocuments(filter);
  const pages = Math.max(1, Math.ceil(total / size));
  const current = Math.min(Math.max(1, Number(page) || 1), pages);

  const rows = await User.find(filter, FIELDS)
    .sort({ createdAt: -1, _id: -1 })
    .skip((current - 1) * size)
    .limit(size)
    .lean();

  return {
    rows: rows.map((row) => ({
      name: String(row.name || ''),
      email: String(row.email || ''),
      createdAt: row.createdAt || null,
    })),
    total,
    page: current,
    pages,
    perPage: size,
    q: term,
  };
};

module.exports = { listAccounts, PER_PAGE, MAX_TERM, FIELDS };
