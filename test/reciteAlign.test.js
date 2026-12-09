const test = require('node:test');
const assert = require('node:assert');
const { checkRecitation, normalize } = require('../src/utils/reciteAlign');

// Al-Fatiha 1:2, Uthmani with diacritics, as the app fetches it.
const AYAH = 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ';
const AYAH2 = 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ';

const statuses = (result) => result.words.map((w) => w.status);

test('exact recitation is all correct', () => {
  const result = checkRecitation(AYAH, 'الحمد لله رب العالمين');
  assert.strictEqual(result.verdict, 'checked');
  assert.deepStrictEqual(statuses(result), ['correct', 'correct', 'correct', 'correct']);
  assert.strictEqual(result.score, 100);
});

test('diacritics in the transcript do not matter', () => {
  const result = checkRecitation(AYAH, 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ');
  assert.strictEqual(result.score, 100);
});

test('a skipped word is the only word marked wrong', () => {
  const result = checkRecitation(AYAH, 'الحمد لله العالمين');
  assert.deepStrictEqual(statuses(result), ['correct', 'correct', 'wrong', 'correct']);
});

test('a replaced word is marked wrong at its own place only', () => {
  const result = checkRecitation(AYAH, 'الحمد لله رب المخلوقين');
  assert.deepStrictEqual(statuses(result), ['correct', 'correct', 'correct', 'wrong']);
  assert.strictEqual(result.words[3].status, 'wrong');
});

test('madd elongation is forgiven, not flagged', () => {
  const result = checkRecitation(AYAH2, 'بسم الله الرحمان الرحيم');
  assert.deepStrictEqual(statuses(result), ['correct', 'correct', 'correct', 'correct']);
});

test('ta marbuta and alef variants are forgiven', () => {
  const result = checkRecitation('رَحْمَةً مِنْ رَبِّكَ', 'رحمه من ربك');
  assert.strictEqual(result.score, 100);
});

test('two words run together by the recogniser are still matched', () => {
  const result = checkRecitation('بِسْمِ اللَّهِ', 'بسمالله');
  assert.deepStrictEqual(statuses(result), ['correct', 'correct']);
});

test('one extra spoken word does not fail any target word', () => {
  const result = checkRecitation(AYAH, 'الحمد لله يا رب العالمين');
  assert.ok(!statuses(result).includes('wrong'));
});

test('one letter different in a long word is unsure, never wrong and never a pass', () => {
  const result = checkRecitation(AYAH2, 'بسم الله الرحمن الرحين');
  assert.strictEqual(result.words[3].status, 'unsure');
  assert.ok(result.score < 100);
});

test('one letter different in a short word is wrong', () => {
  const result = checkRecitation('قُلْ هُوَ اللَّهُ أَحَدٌ', 'كل هو الله أحد');
  assert.strictEqual(result.words[0].status, 'wrong');
});

test('silence is not a mistake and produces no score', () => {
  const result = checkRecitation(AYAH, '');
  assert.strictEqual(result.verdict, 'not_heard');
  assert.strictEqual(result.score, null);
});

test('half the ayah heard is not_heard rather than a pile of errors', () => {
  const result = checkRecitation('الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ الرَّحْمَٰنِ الرَّحِيمِ مَالِكِ يَوْمِ الدِّينِ', 'الحمد لله');
  assert.strictEqual(result.verdict, 'not_heard');
  assert.strictEqual(result.score, null);
});

test('normalize strips marks and unifies letters', () => {
  assert.strictEqual(normalize('الرَّحْمَٰنِ'), 'الرحمن');
});

// Al-Fatiha counts the basmala as its first ayah; every other surah does not.
const FATIHA = "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ ٱلْحَمْدُ لِلَّهِ رَبِّ ٱلْعَٰلَمِينَ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ مَٰلِكِ يَوْمِ ٱلدِّينِ إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ ٱهْدِنَا ٱلصِّرَٰطَ ٱلْمُسْتَقِيمَ صِرَٰطَ ٱلَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ ٱلْمَغْضُوبِ عَلَيْهِمْ وَلَا ٱلضَّآلِّينَ";

test('Al-Fatiha: the basmala counts when it is recited', () => {
  const result = checkRecitation(FATIHA, FATIHA, { keepBasmala: true });
  assert.equal(result.words.length, 29);
  assert.equal(result.counts.correct, 29);
  assert.equal(result.counts.wrong, 0);
  assert.equal(result.score, 100);
});

test('Al-Fatiha: leaving the basmala out is not a mistake', () => {
  const withoutBasmala = FATIHA.split(' ').slice(4).join(' ');
  const result = checkRecitation(FATIHA, withoutBasmala, { keepBasmala: true });
  assert.equal(result.words.length, 29);
  assert.equal(result.counts.wrong, 0);
  assert.equal(result.words[0].status, 'unsure');
  assert.equal(result.words.slice(0, 4).every((w) => w.status === 'unsure'), true);
  assert.equal(result.words[4].status, 'correct');
  assert.equal(result.score, 100);
});

test('Other surahs still ignore the basmala', () => {
  const ref103 = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ وَٱلْعَصْرِ إِنَّ ٱلْإِنسَٰنَ لَفِى خُسْرٍ';
  const result = checkRecitation(ref103, 'والعصر ان الانسان لفي خسر');
  assert.equal(result.words.length, 5);
  assert.equal(result.counts.correct, 5);
  assert.equal(result.score, 100);
});
