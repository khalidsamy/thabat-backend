const test = require('node:test');
const assert = require('node:assert');
const { formatUserContext } = require('../src/utils/userContext');

const progress = { currentPage: 12, totalMemorized: 11, totalMushafPages: 604, dailyTarget: 1 };

test('a plan set to من الآخر starts at the end of the mushaf, not at Al-Baqarah', () => {
  const ctx = formatUserContext({
    user: { name: 'Khalid', currentGoal: 'MEMORIZING_NEW', hifzDirection: 'START_FROM_END', dailyCapacity: { pages: 1 }, currentTargetSurah: 'Al-Baqarah' },
    progress,
  });
  assert.match(ctx, /الناس/);
  assert.match(ctx, /جزء عم/);
  assert.ok(!ctx.includes('أول سورة في مساره بعد الفاتحة'), 'must not describe a forward path');
  // The default target surah is not a fact about the user.
  assert.ok(!ctx.includes('السورة المستهدفة: Al-Baqarah'));
  // 604 - 11 pages memorised
  assert.match(ctx, /صفحة 593 من 604/);
});

test('a plan set to من البداية still starts at Al-Baqarah', () => {
  const ctx = formatUserContext({
    user: { currentGoal: 'MEMORIZING_NEW', hifzDirection: 'START_FROM_BEGINNING', dailyCapacity: { pages: 1 } },
    progress,
  });
  assert.match(ctx, /سورة البقرة/);
  assert.ok(!ctx.includes('الناس'), 'must not describe an end-first path');
  assert.match(ctx, /الصفحة الحالية: 12 من 604/);
});

test('an unrecorded plan is stated as unrecorded, never guessed', () => {
  const ctx = formatUserContext({ user: { currentGoal: 'MEMORIZING_NEW' }, progress });
  assert.match(ctx, /لم يُسجَّل بعد/);
  assert.ok(!ctx.includes('الناس'));
  assert.ok(!ctx.includes('سورة البقرة'));
});

test('a target surah the user chose is kept', () => {
  const ctx = formatUserContext({ user: { hifzDirection: 'START_FROM_END', currentTargetSurah: 'An-Nas' }, progress });
  assert.match(ctx, /السورة المستهدفة: An-Nas/);
});
