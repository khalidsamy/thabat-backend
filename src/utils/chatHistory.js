/**
 * Pure helpers for assistant chat history.
 *
 * Kept free of Mongoose so the rules can be tested without a database: how a
 * conversation gets its title, how many messages one conversation may hold, and
 * what the list screen is allowed to return.
 */

const MAX_MESSAGES = 200;
const MAX_TITLE = 60;
const MAX_MESSAGE = 4000;

/** A short, human title from the first thing the user asked. */
const deriveTitle = (text) => {
  const clean = String(text || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'محادثة';
  if (clean.length <= MAX_TITLE) return clean;
  return `${clean.slice(0, MAX_TITLE - 1).trimEnd()}…`;
};

/** Clip one message to what the schema stores. */
const clipMessage = (text) => String(text || '').slice(0, MAX_MESSAGE);

/**
 * Append a turn and keep the conversation bounded. The oldest turns fall off
 * first, so a long-running conversation cannot grow without limit.
 */
const appendTurns = (existing, turns) => {
  const next = [...(Array.isArray(existing) ? existing : []), ...turns].map((m) => ({
    role: m.role === 'model' ? 'model' : 'user',
    text: clipMessage(m.text),
    at: m.at || new Date(),
  }));
  return next.length > MAX_MESSAGES ? next.slice(next.length - MAX_MESSAGES) : next;
};

/** The list screen: id, title, when, how many turns. Never the messages. */
const summarise = (doc) => ({
  id: String(doc._id || doc.id || ''),
  title: doc.title || deriveTitle(doc.messages?.[0]?.text),
  lastMessageAt: doc.lastMessageAt || doc.updatedAt || null,
  messageCount: Array.isArray(doc.messages) ? doc.messages.length : 0,
  preview: (() => {
    const last = Array.isArray(doc.messages) ? doc.messages[doc.messages.length - 1] : null;
    return last ? clipMessage(last.text).slice(0, 120) : '';
  })(),
});

/** What the panel needs to redraw an old conversation. */
const toMessages = (doc) =>
  (Array.isArray(doc?.messages) ? doc.messages : []).map((m) => ({
    role: m.role,
    text: m.text,
    at: m.at,
  }));

module.exports = { MAX_MESSAGES, MAX_TITLE, deriveTitle, clipMessage, appendTurns, summarise, toMessages };
