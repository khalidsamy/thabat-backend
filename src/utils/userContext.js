/**
 * The facts the assistant is allowed to reason from, built from the user's own
 * plan and progress.
 *
 * Two things went wrong before this file existed: the direction the user picked
 * in setup was never stored (so the assistant had no plan to read), and the
 * target surah was always sent even when it was only the schema default, which
 * is how an end-first user was told to start at Al-Baqarah page 1.
 */

// The schema default, which means "the user never chose one".
const DEFAULT_TARGET_SURAH = 'Al-Baqarah';

// Where a path starts, spelled out. The assistant must not have to recall the
// order of the mushaf to answer "which surah do I start with", and it is not
// allowed to guess.
const DIRECTION_TEXT = {
  START_FROM_END: {
    path: 'من النهاية، بداية من جزء عم، والصفحات تنزل من 604 إلى 1',
    first: 'أول سورة في مساره: سورة الناس، ثم الفلق، ثم الإخلاص، ثم ما قبلها صعودًا في ترتيب المصحف حتى النبأ',
  },
  START_FROM_BEGINNING: {
    path: 'من البداية، والصفحات تصعد من 1 إلى 604',
    first: 'أول سورة في مساره بعد الفاتحة: سورة البقرة، ثم ما بعدها نزولًا في ترتيب المصحف',
  },
};

const formatUserContext = ({ user, progress }) => {
  if (!user && !progress) return 'لا توجد بيانات محفوظة لهذا المستخدم بعد.';
  const lines = [];
  const u = user || {};
  const p = progress || {};

  if (u.name) lines.push(`الاسم: ${u.name}`);
  if (u.currentGoal) lines.push(`الهدف الحالي: ${u.currentGoal}`);
  if (u.dailyCapacity?.pages) lines.push(`القدر اليومي: ${u.dailyCapacity.pages} صفحة`);
  if (u.revisionIntensity) lines.push(`شدة المراجعة: ${u.revisionIntensity}`);
  if (u.reviewPace) lines.push(`إيقاع المراجعة: ${u.reviewPace}`);

  // The plan: direction, starting point, and where that puts the next page.
  const direction = u.hifzDirection;
  const plan = DIRECTION_TEXT[direction];
  if (plan) {
    lines.push(`مسار الحفظ: ${plan.path}`);
    lines.push(plan.first);
  } else {
    lines.push('مسار الحفظ: لم يُسجَّل بعد، فلا تفترض اتجاهًا ولا سورة بداية ولا صفحة بداية.');
  }

  if (u.hifzStatus?.juzCount) lines.push(`المحفوظ قبل التطبيق: ${u.hifzStatus.juzCount} جزء`);

  // Only a surah the user actually chose is worth saying; the default is noise
  // that the assistant used to read as "you are in Al-Baqarah".
  if (u.currentTargetSurah && u.currentTargetSurah !== DEFAULT_TARGET_SURAH) {
    lines.push(`السورة المستهدفة: ${u.currentTargetSurah}`);
  }

  const total = Number(p.totalMemorized) || 0;
  const currentPage = Number(p.currentPage) || 0;
  const totalPages = Number(p.totalMushafPages) || 604;

  lines.push(`الصفحات المحفوظة: ${total} صفحة`);
  if (direction === 'START_FROM_END') {
    const next = Math.max(1, totalPages - total);
    lines.push(`الصفحة التالية في مساره: صفحة ${next} من ${totalPages} (المسار نازل)`);
  } else if (direction === 'START_FROM_BEGINNING') {
    if (currentPage) lines.push(`الصفحة الحالية: ${currentPage} من ${totalPages}`);
  } else if (currentPage) {
    lines.push(`الصفحة المسجلة في التطبيق: ${currentPage} من ${totalPages} (بدون اتجاه مسار محدد)`);
  }

  if (p.dailyTarget) lines.push(`الهدف اليومي المسجل: ${p.dailyTarget} صفحة`);
  if (p.doneToday !== undefined) lines.push(`أنجز اليوم: ${p.doneToday} صفحة`);
  if (p.streak !== undefined) lines.push(`السلسلة الحالية: ${p.streak} يوم، وأطول سلسلة: ${p.longestStreak || 0} يوم`);
  if (p.revisionCompletedToday !== undefined) {
    lines.push(`مراجعة اليوم: ${p.revisionCompletedToday ? 'تمت' : 'لم تتم بعد'} (الهدف: ${p.revisionGoal || 'غير محدد'})`);
  }
  if (p.khatmasCompleted !== undefined) lines.push(`عدد الختمات: ${p.khatmasCompleted}`);
  if (Array.isArray(p.weakSurahs) && p.weakSurahs.length) {
    const weak = p.weakSurahs.slice(0, 8).map((s) => `${s.surahName || s.surahNumber} (${s.errorCount} خطأ)`);
    lines.push(`سور تحتاج مراجعة: ${weak.join('، ')}`);
  }
  if (p.lastUpdate) lines.push(`آخر تحديث: ${new Date(p.lastUpdate).toISOString().slice(0, 10)}`);

  return lines.join('\n');
};

module.exports = { formatUserContext, DEFAULT_TARGET_SURAH };
