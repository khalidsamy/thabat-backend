/**
 * The day the owner is living in.
 *
 * An announcement that ends "on the twentieth" ends at the end of the twentieth
 * where the owner is, not in UTC. The timezone is one setting, read from the
 * environment, so the whole door agrees on what day it is.
 */
const TIMEZONE = process.env.ADMIN_TIMEZONE || 'Africa/Cairo';

/** YYYY-MM-DD in the door's timezone. */
const dayIn = (date = new Date(), timeZone = TIMEZONE) => new Intl.DateTimeFormat('en-CA', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(date);

const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))
  && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === String(value);

/** How far the wall clock in the door's timezone is from UTC at that instant. */
const offsetMs = (date, timeZone = TIMEZONE) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date).map((part) => [part.type, part.value]));

  const asUtc = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour) % 24, Number(parts.minute), Number(parts.second),
  );

  return asUtc - date.getTime();
};

const addDay = (ymd) => new Date(Date.parse(`${ymd}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);

/** The first instant of that day where the owner is. */
const startOfDay = (ymd, timeZone = TIMEZONE) => {
  const guess = Date.parse(`${ymd}T00:00:00Z`);
  return new Date(guess - offsetMs(new Date(guess), timeZone));
};

/** The last instant of that day, so a range that ends on a day includes it. */
const endOfDay = (ymd, timeZone = TIMEZONE) =>
  new Date(startOfDay(addDay(ymd), timeZone).getTime() - 1);

module.exports = {
  dayIn, isDay, startOfDay, endOfDay, TIMEZONE,
};
