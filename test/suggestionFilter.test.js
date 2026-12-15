/**
 * The filter on its own, with no database and no server.
 *
 * Two kinds of case, and both matter as much as the other. The first is what it
 * must catch: the plain words in Arabic, in Egyptian spellings and in English,
 * and the games people play to get past a filter. The second is what it must
 * leave alone, because a filter that holds "زبدة" or "class" is a filter the owner
 * has to clean up after. The last test states the known gaps rather than
 * pretending they are not there.
 */
const test = require('node:test');
const assert = require('node:assert');

const { scan } = require('../src/utils/suggestionFilter');

const held = (text) => scan(text).verdict === 'held';

test('a real suggestion passes untouched', () => {
  for (const text of [
    'ياريت يبقى فيه وضع ليلي في التطبيق',
    'أقترح إضافة تنبيه يومي لورد المراجعة',
    'فيه خطأ في الآية ٥ من سورة البقرة',
    'بسم الله الرحمن الرحيم',
    'please add a dark mode and a faster search',
    'the reset link is broken on my phone',
    'الموقع سريع بس محتاج خط أكبر',
  ]) {
    assert.equal(held(text), false, text);
  }
});

test('Arabic and Egyptian profanity is held, with the rule that caught it', () => {
  const cases = [
    ['كس امك', 'ar.sexual'],
    ['انت شرموطة', 'ar.sexual'],
    ['انت متناك', 'ar.sexual'],
    ['خول', 'ar.sexual'],
    ['طيزك', 'ar.sexual'],
    ['يا كلب', 'ar.insult'],
    ['الكلب ده', 'ar.insult'],
  ];

  for (const [text, rule] of cases) {
    const out = scan(text);
    assert.equal(out.verdict, 'held', text);
    assert.ok(out.matches.includes(rule), `${text} → ${out.matches.join(',')}`);
  }
});

test('the spelling games do not get past it', () => {
  for (const text of [
    'ش ر م و ط', // spaced out
    'شَـرْمُوطـة', // diacritics and tatweel
    'الشرموطة', // with the article
    'وكسمك', // with a proclitic
    'ك ل ب', // a short word, letter by letter
    'fuck this',
    'fuuuck', // repeated letters
    'sh1t', // leetspeak
    'sh!t', // a symbol in place of a letter
    'f*ck', // a star in place of a letter
    'f u c k', // spaced out
    'b1tch please',
    'kos omak', // Latin transliteration, two words
    'kosomak', // the same, run together
    'sharmota',
    'You are an ASSHOLE',
  ]) {
    assert.equal(held(text), true, text);
  }
});

test('ordinary words that contain the letters are left alone', () => {
  for (const text of [
    'زبدة الكلام إن الواجهة محتاجة تبسيط',
    'حصل كسوف للشاشة',
    'زبون جديد مش عارف يبدأ',
    'نيكول سألت عن الورد',
    'كسول في المراجعة',
    'class list is broken, please pass the fix',
    'the assess step fails',
    'as soon as possible',
    'حيوان',
    'خنزير',
    'الكلاب بتنبح',
    'بكس',
  ]) {
    assert.equal(held(text), false, text);
  }
});

test('a clean answer names no rule, and severity follows the strongest hit', () => {
  const clean = scan('أقترح إضافة تنبيه يومي');
  assert.deepEqual(clean, { verdict: 'clean', severity: 'none', matches: [] });

  const mild = scan('يا كلب');
  assert.equal(mild.severity, 'mild');

  const both = scan('يا كلب، انت متناك');
  assert.equal(both.severity, 'severe', 'a severe word outranks an insult');
  assert.equal(both.matches.length >= 2, true);
});

test('what it cannot catch, written down so nobody assumes otherwise', () => {
  // Not a wish list: these are the misses this build accepts, and each one costs
  // nothing but a message the owner reads without a label on it.
  for (const text of [
    'انت فاشل', // an insult that is not on the list
    'الله ياخدك', // a curse with no profanity in it
    'هذا الموقع فاشل', // plain rudeness
    'screw you', // mild English that is not a slur
    'f.u.c.k', // a short English word split by punctuation
    'fck you', // the same word with the vowel dropped
    'shrmota', // a transliteration the list does not spell that way
    's h r m o t a', // spaced, and misspelled at the same time
  ]) {
    assert.equal(held(text), false, text);
  }
});
