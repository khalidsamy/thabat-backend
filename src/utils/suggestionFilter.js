/**
 * The suggestion box's one filter.
 *
 * It is a denylist, not a judge, and it is deliberately one-sided: a miss costs
 * nothing, because a flagged suggestion is still delivered and marked for the
 * owner to read. So the tuning runs towards keeping innocent text out of the
 * held pile, and the list of words stays short.
 *
 * What it undoes before it looks: the spelling games. Diacritics, tatweel,
 * zero-width characters, the alef/ya/ta-marbuta variants, Arabic-Indic digits,
 * the Latin letters that look like Arabic ones, repeated letters, and the
 * leetspeak digits inside a word. It also joins a run of single letters, which
 * is how "ك ل ب" and "f u c k" are written when someone expects a filter to be
 * looking for whole words.
 *
 * What it does not do is guess: it has no model, no Arabic morphology and no
 * idea of tone. Anything phrased as an insult without one of these words, any
 * word not on the list, and any spelling game it was not taught all get through.
 * That is the trade this file makes, and the report says so out loud.
 */
const { ARABIC, LATIN } = require('./suggestionLexicon');

const MAX_MATCHES = 5;

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const TATWEEL = /\u0640/g;
const ZERO_WIDTH = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;

/** Latin letters that render as Arabic ones, and vice versa, are folded to Latin. */
const HOMOGLYPHS = [
  [/\u0430/g, 'a'], [/\u0435/g, 'e'], [/\u043E/g, 'o'], [/\u0440/g, 'p'],
  [/\u0441/g, 'c'], [/\u0445/g, 'x'], [/\u0443/g, 'y'], [/\u043A/g, 'k'],
  [/\u043C/g, 'm'], [/\u0442/g, 't'], [/\u043D/g, 'h'], [/\u0432/g, 'b'],
  [/\u0456/g, 'i'], [/\u0458/g, 'j'], [/\u0455/g, 's'],
];

/** The digits people type instead of letters, for the compacted stream. */
const LEET = { 0: 'o', 1: 'i', 2: 'z', 3: 'e', 4: 'a', 5: 's', 6: 'g', 7: 't', 8: 'b', 9: 'g' };

/** And the same substitution kept inside a word, where it can be checked in place. */
const SYMBOLS = {
  a: 'a4@', e: 'e3', i: 'i1!|', o: 'o0', s: 's5$', t: 't7+', g: 'g96', b: 'b8', l: 'l1|', u: 'u4v', z: 'z2',
};

/** Letters that may hang off a matched stem: "bitches", "شرموطين". */
const ARABIC_LETTER = '\\u0621-\\u064A';
const LATIN_LETTER = 'a-z';

const escapeRe = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const fold = (value) => String(value == null ? '' : value)
  .normalize('NFKC')
  .replace(ZERO_WIDTH, '')
  .replace(DIACRITICS, '')
  .replace(TATWEEL, '')
  .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
  .replace(/[\u06F0-\u06F9]/g, (digit) => String(digit.charCodeAt(0) - 0x06F0))
  .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627')
  .replace(/\u0649/g, '\u064A')
  .replace(/\u0624/g, '\u0648')
  .replace(/\u0626/g, '\u064A')
  .replace(/\u0629/g, '\u0647')
  .toLowerCase();

/** Every homoglyph folded, in one pass after the Arabic folding above. */
const foldLatin = (value) => HOMOGLYPHS.reduce(
  (text, [pattern, letter]) => text.replace(pattern, letter),
  value,
);

/**
 * A word as a pattern that forgives repetition of every letter, so "fuuuck" and
 * "كــلــب" land on the same thing as the plain spelling.
 */
const arabicPattern = (word, { suffix = 0 } = {}) => {
  const body = [...word].map((letter) => `${escapeRe(letter)}+`).join('');
  const tail = suffix ? `[${ARABIC_LETTER}]{0,${suffix}}` : '';
  return new RegExp(`^${body}${tail}$`);
};

const latinPattern = (word, { suffix = 0 } = {}) => {
  const body = [...word].map((letter) => {
    const set = SYMBOLS[letter];
    const unit = set ? `[${set}]` : escapeRe(letter);
    // A star stands in for the letter it hides: "f*ck", "sh*t".
    return `(?:${unit}|\\*)+`;
  }).join('');
  const tail = suffix ? `[${LATIN_LETTER}]{0,${suffix}}` : '';
  return new RegExp(`^${body}${tail}$`);
};

const compile = (groups, builder) => groups.flatMap((group) => group.words.map((word) => {
  const plain = foldLatin(word);
  return {
    rule: group.rule,
    tier: group.tier,
    word: plain,
    // A stem of five letters or more may carry an ending: "bitches", "شرموطين".
    pattern: builder(plain, { suffix: plain.length >= 5 ? (builder === latinPattern ? 4 : 3) : 0 }),
    // A longer word may be matched inside the text with its spaces taken out.
    compact: plain.length >= 6 ? plain : null,
  };
}));

const ARABIC_RULES = compile(ARABIC, arabicPattern);
const LATIN_RULES = compile(LATIN, latinPattern);
const ALL_RULES = [...ARABIC_RULES, ...LATIN_RULES];

/** The proclitics Arabic glues to a word: و، ال، ب، ل، ك، ف and their pairs. */
const PREFIXES = ['وال', 'بال', 'كال', 'فال', 'ال', 'لل', 'و', 'ف', 'ب', 'ل', 'ك'];

const isArabicLetter = (character) => /[\u0621-\u064A]/.test(character);

const stripEdges = (token) => token.replace(/^[^\p{L}\p{N}]+/u, '').replace(/[^\p{L}\p{N}]+$/u, '');

/**
 * The token, and the token with each Arabic proclitic taken off the front.
 *
 * A one-letter proclitic is only taken off a word that is still a word without
 * it: "بكس" is not "كس" with a ب on it, and a filter that thinks it is turns an
 * innocent word into a flagged suggestion. The article and its pairs are longer,
 * so they can come off a two-letter stem: "الكس" is still the word.
 */
const candidates = (token) => {
  const out = [token];
  for (const prefix of PREFIXES) {
    const shortestStem = prefix.length > 1 ? 2 : 3;
    if (token.length >= prefix.length + shortestStem && token.startsWith(prefix)) {
      out.push(token.slice(prefix.length));
    }
  }
  return out;
};

const tokensOf = (text) => text
  .split(/\s+/)
  .map(stripEdges)
  .filter(Boolean);

/** Runs of single letters, joined: "ك ل ب" is one word written defensively. */
const joinedRuns = (tokens) => {
  const out = [];
  let run = [];

  const flush = () => {
    if (run.length >= 3) out.push(run.join(''));
    run = [];
  };

  for (const token of tokens) {
    if ([...token].length === 1 && (isArabicLetter(token) || /[a-z]/.test(token))) {
      run.push(token);
    } else {
      flush();
    }
  }
  flush();

  return out;
};

/** The whole text with everything but letters taken out, for the long words. */
const compactOf = (text) => [...text]
  .map((character) => (/[a-z]/.test(character) ? character : (LEET[character] || character)))
  .join('')
  .replace(/[^a-z\u0621-\u064A]/g, '');

const severityRank = { none: 0, mild: 1, severe: 2 };

/**
 * Read the text and answer what should happen to it.
 *
 * `clean` means nothing fired. `held` means something did, and the suggestion is
 * still delivered: the inbox puts it at the top with the rule that caught it, and
 * the owner decides. Nothing is ever dropped for what this returns.
 */
const scan = (value) => {
  const text = foldLatin(fold(value));
  const tokens = tokensOf(text);
  const compact = compactOf(text);

  const fired = new Map();

  const consider = (rule, tier) => {
    const known = fired.get(rule);
    if (!known || severityRank[tier] > severityRank[known]) fired.set(rule, tier);
  };

  for (const token of [...tokens, ...joinedRuns(tokens)]) {
    for (const candidate of candidates(token)) {
      for (const rule of ALL_RULES) {
        if (rule.pattern.test(candidate)) consider(rule.rule, rule.tier);
      }
    }
  }

  for (const rule of ALL_RULES) {
    if (rule.compact && compact.includes(rule.compact)) consider(rule.rule, rule.tier);
  }

  const matches = [...fired.keys()].slice(0, MAX_MATCHES);
  let severity = 'none';
  for (const rule of matches) {
    if (severityRank[fired.get(rule)] > severityRank[severity]) severity = fired.get(rule);
  }

  return {
    verdict: matches.length ? 'held' : 'clean',
    severity,
    matches,
  };
};

module.exports = {
  scan,
  fold: (value) => foldLatin(fold(value)),
  MAX_MATCHES,
};
