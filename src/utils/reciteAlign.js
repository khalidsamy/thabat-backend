/**
 * Word-level alignment between a recitation transcript and the reference ayah.
 *
 * The job is not to grade a reciter, it is to point at the word that is wrong
 * and to stay silent when we are not sure. Everything here is pure text work:
 * no audio, no model, no network.
 *
 * Two forms of every word are kept:
 *   normal  - diacritics and Quranic marks removed, letter variants unified.
 *             This is the form a speech recogniser hands back.
 *   skeleton - the normal form with the long-vowel letters removed. A reciter
 *             stretching a madd, or a recogniser dropping the elongation,
 *             changes the normal form but not the skeleton, so the skeleton is
 *             only ever used to forgive a difference, never to create one.
 */

const DIACRITICS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E8\u06EA-\u06ED]/g;
const TATWEEL = /\u0640/g;
// Quranic annotation signs that are not letters and never spoken.
const QURAN_MARKS = /[\u06DD\u06DE\u06E9\u08E5-\u08FF\u200C-\u200F\uFEFF]/g;

const ACCEPT_SIMILARITY = 0.8;
const SKELETON_ACCEPT_SIMILARITY = 0.9;
const REJECT_SIMILARITY = 0.55;
const MERGE_SIMILARITY = 0.9;

function normalize(value) {
  if (!value) return '';
  return String(value)
    .replace(DIACRITICS, '')
    .replace(TATWEEL, '')
    .replace(QURAN_MARKS, '')
    .replace(/[\u0623\u0625\u0622\u0671]/g, '\u0627') // alef with hamza -> alef
    .replace(/\u0649/g, '\u064A') // alef maqsura -> ya
    .replace(/\u0629/g, '\u0647') // ta marbuta -> ha
    .replace(/[\u0621]/g, '') // bare hamza is not a spoken letter
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function skeleton(normal) {
  return normal
    .replace(/[\u0627\u0648\u064A]/g, '')
    .replace(/(.)\1+/g, '$1');
}

function tokenize(text) {
  return normalize(text)
    .split(' ')
    .filter(Boolean)
    .map((word) => ({ word, skeleton: skeleton(word) }));
}

/**
 * The basmala opens the recitation of nearly every surah, and the reference
 * text for a first ayah carries it. A reciter may say it or leave it out and
 * the recogniser may drop it, so it is stripped from both sides before
 * alignment: it is never a reason to accuse anyone. The isti'adha gets the same
 * treatment. If stripping would empty the reference, the reference wins.
 */
const BASMALA = ['\u0628\u0633\u0645', '\u0627\u0644\u0644\u0647', '\u0627\u0644\u0631\u062d\u0645\u0646', '\u0627\u0644\u0631\u062d\u064a\u0645'];
const ISTIADHA = ['\u0627\u0639\u0648\u0630', '\u0628\u0627\u0644\u0644\u0647', '\u0645\u0646', '\u0627\u0644\u0634\u064a\u0637\u0627\u0646', '\u0627\u0644\u0631\u062c\u064a\u0645'];

function stripOpening(tokens) {
  let out = tokens;
  if (out.length >= ISTIADHA.length && ISTIADHA.every((word, i) => out[i].word === word)) {
    const rest = out.slice(ISTIADHA.length);
    if (rest.length) out = rest;
  }
  if (out.length >= BASMALA.length && BASMALA.every((word, i) => out[i].word === word)) {
    const rest = out.slice(BASMALA.length);
    if (rest.length) out = rest;
  }
  return out;
}

/** A two letter ayah like \u064a\u0633 comes back from the recogniser spelled out longer; letters in order is enough. */
/** How many leading tokens are the basmala (0 when it is not there). */
function leadingBasmalaCount(tokens) {
  if (tokens.length >= BASMALA.length && BASMALA.every((word, i) => tokens[i].word === word)) {
    return BASMALA.length;
  }
  return 0;
}

/** Strip the isti'adha only, leaving the basmala in place. */
function stripIstiadha(tokens) {
  if (tokens.length >= ISTIADHA.length && ISTIADHA.every((word, i) => tokens[i].word === word)) {
    const rest = tokens.slice(ISTIADHA.length);
    if (rest.length) return rest;
  }
  return tokens;
}

function lettersInOrder(needle, haystack) {
  if (!needle.length || !haystack.length) return false;
  let i = 0;
  for (const ch of haystack) {
    if (ch === needle[i]) i += 1;
    if (i === needle.length) return true;
  }
  return false;
}

function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let previous = new Array(a.length + 1);
  for (let i = 0; i <= a.length; i += 1) previous[i] = i;
  for (let j = 1; j <= b.length; j += 1) {
    const current = [j];
    for (let i = 1; i <= a.length; i += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[i] = Math.min(previous[i] + 1, current[i - 1] + 1, previous[i - 1] + cost);
    }
    previous = current;
  }
  return previous[a.length];
}

function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

/** How well a spoken token matches a target token, using both forms. */
function pairScore(target, spoken) {
  const normal = similarity(target.word, spoken.word);
  const skel = similarity(target.skeleton, spoken.skeleton);
  return { normal, skel, best: Math.max(normal, skel) };
}

/**
 * Repair the two artefacts a recogniser produces constantly: one word split in
 * two, and two words run together. Runs before alignment so the aligner sees
 * one token per target word where it can.
 */
function repairTokens(targetTokens, spokenTokens) {
  const spoken = spokenTokens.slice();
  const target = targetTokens.slice();

  // Split: the recogniser ran two words together, so the spoken token equals
  // the concatenation of two neighbouring target words.
  const split = [];
  for (const token of spoken) {
    let didSplit = false;
    for (let i = 0; i < target.length - 1; i += 1) {
      const joined = { word: `${target[i].word}${target[i + 1].word}` };
      if (similarity(joined.word, token.word) >= MERGE_SIMILARITY) {
        split.push(target[i], target[i + 1]);
        didSplit = true;
        break;
      }
    }
    if (!didSplit) split.push(token);
  }

  // Merge: the recogniser split one word in two.
  const merged = [];
  for (let i = 0; i < split.length; i += 1) {
    const next = split[i + 1];
    if (next) {
      const joinedWord = `${split[i].word}${next.word}`;
      const joined = { word: joinedWord, skeleton: skeleton(joinedWord) };
      const fitsTarget = target.some((t) => pairScore(t, joined).best >= MERGE_SIMILARITY);
      const singleFits = target.some((t) => pairScore(t, split[i]).best >= ACCEPT_SIMILARITY);
      if (fitsTarget && !singleFits) {
        merged.push(joined);
        i += 1;
        continue;
      }
    }
    merged.push(split[i]);
  }
  return { target, spoken: merged };
}

/**
 * Word-level Needleman-Wunsch. Costs: a good match is free, a substitution
 * costs its dissimilarity, and an insertion or deletion costs one word, so a
 * dropped word no longer drags every word after it into "wrong".
 */
function align(targetTokens, spokenTokens) {
  const n = targetTokens.length;
  const m = spokenTokens.length;
  const cost = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));

  for (let i = 1; i <= n; i += 1) cost[i][0] = i;
  for (let j = 1; j <= m; j += 1) cost[0][j] = j;

  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      const score = pairScore(targetTokens[i - 1], spokenTokens[j - 1]);
      const substitution = score.best >= REJECT_SIMILARITY ? 1 - score.best : 1.2;
      cost[i][j] = Math.min(
        cost[i - 1][j - 1] + substitution,
        cost[i - 1][j] + 1,
        cost[i][j - 1] + 1,
      );
    }
  }

  const pairs = [];
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    const score = pairScore(targetTokens[i - 1], spokenTokens[j - 1]);
    const substitution = score.best >= REJECT_SIMILARITY ? 1 - score.best : 1.2;
    if (Math.abs(cost[i][j] - (cost[i - 1][j - 1] + substitution)) < 1e-9) {
      pairs.push({ targetIndex: i - 1, spokenIndex: j - 1, score });
      i -= 1;
      j -= 1;
    } else if (Math.abs(cost[i][j] - (cost[i - 1][j] + 1)) < 1e-9) {
      pairs.push({ targetIndex: i - 1, spokenIndex: null, score: { normal: 0, skel: 0, best: 0 } });
      i -= 1;
    } else {
      j -= 1; // extra spoken word, carries no target word
    }
  }
  while (i > 0) {
    pairs.push({ targetIndex: i - 1, spokenIndex: null, score: { normal: 0, skel: 0, best: 0 } });
    i -= 1;
  }
  return pairs.reverse();
}

/**
 * The whole judgement of a single word lives here.
 *
 * 'correct' means we are sure: either the letters match exactly after
 * normalisation, or only the long vowels differ, which is a madd the reciter
 * stretched or the recogniser flattened.
 * 'wrong' means the word was not recited, or what was recited is a different
 * word.
 * 'unsure' is a single letter of difference in a word long enough for that to
 * be the recogniser rather than the reciter. It is never reported as a mistake
 * and never counted as a pass.
 */
function statusFor(pair, targetToken, spokenTokens) {
  if (!pair || pair.spokenIndex === null) return 'wrong';
  const spokenToken = spokenTokens[pair.spokenIndex];
  if (!spokenToken) return 'wrong';

  const distance = levenshtein(targetToken.word, spokenToken.word);
  if (distance === 0) return 'correct';

  if (targetToken.word.length <= 2 && lettersInOrder(targetToken.word, spokenToken.word)) return 'correct';

  const skelDistance = levenshtein(targetToken.skeleton, spokenToken.skeleton);
  if (skelDistance === 0 && distance <= 2) return 'correct';

  if (distance === 1 && targetToken.word.length >= 4) return 'unsure';
  return 'wrong';
}

/**
 * @param {string} referenceText the ayah (or ayah range) being recited
 * @param {string} transcript what the recogniser heard
 * @returns {{words: Array, score: number|null, verdict: string, counts: object}}
 *   verdict is 'checked' only when there was enough speech to judge. When the
 *   transcript is empty or far too short we return 'not_heard' and no score:
 *   silence is not a mistake.
 */
function checkRecitation(referenceText, transcript, options = {}) {
  // Al-Fatiha opens with the basmala as its first ayah, so there it is part of
  // the text being checked; in every other surah it is an opening courtesy and
  // never a reason to accuse anyone. When it is counted but was not said (or
  // the recogniser dropped it) the words are reported as unsure, never wrong,
  // and they stay out of the score.
  const keepBasmala = Boolean(options && options.keepBasmala);
  const spokenTokens = tokenize(transcript);
  const spokenBasmala = leadingBasmalaCount(spokenTokens);
  const targetTokens = keepBasmala
    ? stripIstiadha(tokenize(referenceText))
    : stripOpening(tokenize(referenceText));
  let basmalaUnheard = 0;
  let rawSpoken = stripOpening(spokenTokens);
  if (keepBasmala) {
    if (spokenBasmala) {
      rawSpoken = [...spokenTokens.slice(0, spokenBasmala), ...stripIstiadha(spokenTokens.slice(spokenBasmala))];
    } else {
      basmalaUnheard = Math.min(BASMALA.length, targetTokens.length);
    }
  }
  const { target, spoken } = repairTokens(targetTokens, rawSpoken);

  const counts = { correct: 0, wrong: 0, unsure: 0 };
  if (!target.length) {
    return { words: [], score: null, verdict: 'empty_reference', counts };
  }

  const coverage = spoken.length / target.length;
  const pairs = align(target, spoken);
  const words = target.map((token, index) => {
    const pair = pairs.find((p) => p.targetIndex === index);
    const status = index < basmalaUnheard || coverage < 0.34 ? 'unsure' : statusFor(pair, token, spoken);
    counts[status] += 1;
    return {
      text: token.word,
      spoken: pair && pair.spokenIndex !== null ? spoken[pair.spokenIndex].word : null,
      similarity: pair ? Number(pair.score.best.toFixed(3)) : 0,
      status,
    };
  });

  if (coverage < 0.34) {
    return { words, score: null, verdict: 'not_heard', counts };
  }

  const judged = counts.correct + counts.wrong;
  const denominator = Math.max(1, target.length - basmalaUnheard);
  return {
    words,
    // A word we could not verify is not a pass, so it stays in the denominator:
    // 100% means every word of the ayah was actually heard and matched. The
    // basmala of Al-Fatiha is the exception: not saying it is not a mistake.
    score: judged ? Math.round((counts.correct / denominator) * 100) : null,
    verdict: 'checked',
    counts,
  };
}

module.exports = {
  normalize,
  skeleton,
  tokenize,
  similarity,
  align,
  checkRecitation,
  thresholds: {
    ACCEPT_SIMILARITY,
    SKELETON_ACCEPT_SIMILARITY,
    REJECT_SIMILARITY,
    MERGE_SIMILARITY,
  },
};
