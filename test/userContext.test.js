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

test('the ladder says what is due today, and says so when nothing is', () => {
  const withDue = formatUserContext({
    user: { hifzDirection: 'START_FROM_END' }, progress,
    ladder: [{ page: 11, rung: 0 }, { page: 12, rung: 1 }],
  });
  assert.match(withDue, /تثبيت مستحق اليوم: صفحة 11 \(التثبيت 1\)، صفحة 12 \(التثبيت 2\)/);
  const none = formatUserContext({ user: { hifzDirection: 'START_FROM_END' }, progress, ladder: [] });
  assert.match(none, /تثبيت مستحق اليوم: لا شيء/);
});

test('the last recitation is named with its score and date', () => {
  const ctx = formatUserContext({
    user: {
      hifzDirection: 'START_FROM_END',
      masteryHistory: [
        { score: 40, surah: 'An-Nas', date: new Date('2026-12-01') },
        { score: 80, surah: 'Al-Falaq', date: new Date('2026-12-10') },
      ],
    },
    progress,
  });
  assert.match(ctx, /آخر تسميع: سورة Al-Falaq بدرجة 80% يوم 2026-12-10/);
  assert.match(ctx, /متوسط آخر 2 تسميعات: 60%/);
});

test('the last two weeks count the days he actually logged', () => {
  const now = new Date('2026-12-12T10:00:00');
  const ctx = formatUserContext({
    user: { hifzDirection: 'START_FROM_END' },
    progress: {
      ...progress,
      history: [
        { date: new Date('2026-12-09'), pages: 2 },
        { date: new Date('2026-12-08'), pages: 0 },
        { date: new Date('2026-12-05'), pages: 1, listenedSurahs: [{ surahName: 'Al-Mulk' }] },
        { date: new Date('2026-11-01'), pages: 9 },
      ],
    },
    now,
  });
  assert.match(ctx, /آخر 14 يومًا: سجّل في 2 من 14 يومًا، بمجموع 3 صفحة، و12 يومًا بلا تسجيل/);
  assert.match(ctx, /آخر تسجيل له كان منذ 3 أيام/);
  assert.match(ctx, /سور استمع لها مؤخرًا: Al-Mulk/);
  assert.ok(!ctx.includes('9 صفحة'), 'history outside the window must not be counted');
});
