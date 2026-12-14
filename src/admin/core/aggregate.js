/**
 * Turning counts into something that cannot point at a person.
 *
 * Every number the dashboard shows comes through this file. A count of "12
 * people memorising 6-15 juz" is not a person. A count of "1 person memorising
 * 16-29 juz" is that person, to anyone who knows them. So a bucket below the
 * threshold is never shown as a number: the page says "fewer than K" and the
 * real value never leaves the server.
 *
 * Two rules make the suppression hold, and the second one is the one people get
 * wrong:
 *   1. A bucket below K is hidden.
 *   2. At least two buckets are hidden at a time. If only one bucket falls below
 *      K, the smallest visible bucket is hidden with it. Otherwise the total,
 *      which the page shows anyway, hands the hidden value over by subtraction:
 *      20 + 14 + 12 + 10 out of 64 says the missing bucket is 8.
 *
 * No rounding, no noise, no fake numbers: a value is either the real count or it
 * is absent. The module knows nothing about the product, so the next project's
 * dashboard can reuse it unchanged.
 */

const DEFAULT_K = 10;

const toCount = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.trunc(number);
};

/**
 * A distribution: labels in the order they should be read, with the counts the
 * database returned. Each bucket comes back as a real number or null.
 *
 * `totalIsKnown` says whether the population total appears anywhere the reader
 * can see it, which on a dashboard it always does; pass false only when the total
 * is genuinely not published anywhere. With a known total, a single
 * hidden bucket is a published bucket, so the smallest visible one is hidden
 * too: two hidden cells leave their sum known and their values ambiguous.
 */
const summarise = (counts, { k = DEFAULT_K, totalIsKnown = true } = {}) => {
  const threshold = Math.max(1, toCount(k) || DEFAULT_K);
  const rows = (counts || []).map((row) => ({
    label: String(row && row.label != null ? row.label : ''),
    count: toCount(row && row.count),
  }));

  const total = rows.reduce((sum, row) => sum + row.count, 0);

  // Primary suppression: a non-zero count below the threshold.
  const hidden = new Set();
  rows.forEach((row, index) => {
    if (row.count > 0 && row.count < threshold) hidden.add(index);
  });

  // Complementary suppression: never leave exactly one hidden cell next to a
  // total the reader can do arithmetic with.
  if (hidden.size > 0) {
    const visible = rows
      .map((row, index) => ({ row, index }))
      .filter((entry) => !hidden.has(entry.index) && entry.row.count > 0)
      .sort((a, b) => a.row.count - b.row.count);

    if (totalIsKnown && hidden.size < 2 && visible.length > 0) hidden.add(visible[0].index);
  }

  // A zero is shown as a zero. "Nobody is in this band" says nothing about any
  // person; a small non-zero count does, so that one is absent.
  const buckets = rows.map((row, index) => ({
    label: row.label,
    count: row.count === 0 ? 0 : (hidden.has(index) ? null : row.count),
  }));

  return {
    total,
    threshold,
    totalVisible: total >= threshold,
    buckets,
    hiddenBuckets: buckets.filter((bucket) => bucket.count === null).length,
  };
};

/** A single number: shown when it is at least K people, otherwise null. */
const visibleTotal = (total, { k = DEFAULT_K } = {}) => {
  const threshold = Math.max(1, toCount(k) || DEFAULT_K);
  const value = toCount(total);
  return value >= threshold ? value : null;
};

/**
 * A count of a subset is only shown when the rest of the population is also at
 * least K: 62 of 64 people finished setup says the other two did not, and two is
 * a person.
 */
const visiblePart = (part, whole, { k = DEFAULT_K } = {}) => {
  const threshold = Math.max(1, toCount(k) || DEFAULT_K);
  const shown = toCount(part);
  const population = toCount(whole);

  if (shown < threshold || population < threshold) return null;
  return population - shown >= threshold ? shown : null;
};

/** Below K people there is no population worth describing. */
const enoughPeople = (total, { k = DEFAULT_K } = {}) => toCount(total) >= Math.max(1, toCount(k) || DEFAULT_K);

/**
 * The last line of defence: nothing that looks like a person may leave the data
 * layer, whatever a query was asked for. Callers run their result through this
 * before returning it, so a mistake upstream throws instead of rendering.
 */
const FORBIDDEN_KEYS = new Set([
  'id', '_id', 'user', 'users', 'userId', 'userid', 'email', 'emailaddress',
  'name', 'username', 'passwordhash', 'tokenhash', 'phone', 'handle', 'ip',
  'useridlist', 'identities', 'accounts_list', 'members',
]);

const OBJECT_ID = /^[0-9a-f]{24}$/i;
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;

const assertNoIdentifiers = (value, path = 'result') => {
  if (value == null) return value;

  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertNoIdentifiers(entry, `${path}[${index}]`));
    return value;
  }

  if (typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(key.toLowerCase())) {
        throw new Error(`the dashboard data layer returned an identifying field: ${path}.${key}`);
      }
      assertNoIdentifiers(entry, `${path}.${key}`);
    }
    return value;
  }

  if (typeof value === 'string') {
    if (OBJECT_ID.test(value)) throw new Error(`the dashboard data layer returned a record id at ${path}`);
    if (EMAIL.test(value)) throw new Error(`the dashboard data layer returned an address at ${path}`);
  }

  return value;
};

module.exports = {
  DEFAULT_K,
  toCount,
  summarise,
  visibleTotal,
  visiblePart,
  enoughPeople,
  assertNoIdentifiers,
};
