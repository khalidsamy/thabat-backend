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

module.exports = { dayIn, isDay, TIMEZONE };
