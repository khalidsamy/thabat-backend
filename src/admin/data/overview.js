/**
 * The only code that reads anything for the dashboard.
 *
 * This preview reads the service's own health and nothing about the people using
 * the app: no counts, no distributions, no subset totals. That is a decision, not
 * an omission. Suppressing small cells is not enough on its own: a hidden cell
 * next to a published total can be recovered by subtraction, a pair of hidden
 * cells publishes its sum, and a dashboard that refreshes can be compared with
 * its own earlier snapshots. So the user collections are not queried here at all,
 * and the payload cannot carry them by accident.
 *
 * The rules for the day counts do come back live in `core/aggregate.js`, which no
 * panel uses yet.
 */
const mongoose = require('mongoose');

const { assertNoIdentifiers } = require('../core/aggregate');

const CACHE_MS = 60 * 1000;

let cache = null;
let cacheAt = 0;

/**
 * Whether the process is up, whether the database answers, how fast, and what
 * the database is using. No ceiling: the plan limit belongs to the hosting
 * account and this code has not verified it, so it does not print one.
 */
const health = async () => {
  const startedAt = Date.now();
  let dbOk = false;
  let latencyMs = null;
  let storageBytes = null;

  try {
    const t0 = process.hrtime.bigint();
    await mongoose.connection.db.admin().command({ ping: 1 });
    latencyMs = Math.round((Number(process.hrtime.bigint() - t0) / 1e6) * 10) / 10;

    const stats = await mongoose.connection.db.stats();
    storageBytes = Number(stats.storageSize || stats.dataSize || 0);
    dbOk = true;
  } catch (error) {
    dbOk = false;
  }

  return {
    apiOk: true,
    dbOk,
    dbLatencyMs: latencyMs,
    storageBytes,
    uptimeSeconds: Math.round(process.uptime()),
    memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    nodeVersion: String(process.version || ''),
    tookMs: Date.now() - startedAt,
  };
};

const build = async ({ now = Date.now() } = {}) => assertNoIdentifiers({
  checkedAt: new Date(now).toISOString(),
  health: await health(),
});

const overview = async ({ now = Date.now(), fresh = false } = {}) => {
  if (!fresh && cache && now - cacheAt < CACHE_MS) return cache;

  cache = await build({ now });
  cacheAt = now;
  return cache;
};

const resetCache = () => {
  cache = null;
  cacheAt = 0;
};

module.exports = { overview, health, resetCache };
