const test = require('node:test');
const assert = require('node:assert');
const { checkAssistantReply } = require('../src/utils/outputGuard');

const blocked = (text, reason) => {
  const r = checkAssistantReply(text);
  assert.strictEqual(r.blocked, true, `should block: ${text}`);
  if (reason) assert.strictEqual(r.reason, reason);
};
const allowed = (text) => {
  const r = checkAssistantReply(text);
  assert.strictEqual(r.blocked, false, `should allow: ${text} (${r.reason})`);
};

test('blocks a completed verse with diacritics', () => {
  blocked('إِنَّا أَعْطَيْنَاكَ الْكَوْثَرَ فَصَلِّ لِرَبِّكَ وَانْحَرْ', 'diacritised_run');
});
test('blocks a verse inside ornamental brackets', () => {
  blocked('﴿قل هو الله احد﴾', 'quran_marks');
});
test('blocks Quranic annotation marks', () => {
  blocked('ذَٰلِكَ ٱلۡكِتَٰبُ لَا رَيۡبَۛ', 'quran_marks');
});
test('blocks the basmala ligature', () => {
  blocked('﷽ ثم ابدأ', 'quran_marks');
});
test('blocks quoting with an attribution formula', () => {
  blocked('قال تعالى في كتابه', 'attribution');
  blocked('يقول الله تعالى إن مع العسر يسرا', 'attribution');
});
test('blocks hadith wording and sources', () => {
  blocked('قال رسول الله إنما الأعمال بالنيات', 'attribution');
  blocked('وقد رواه البخاري في صحيحه', 'attribution');
  blocked('النبي صلى الله عليه وسلم: «خيركم من تعلم القرآن وعلمه»', 'attribution');
  blocked('الحديث الشريف: «تعاهدوا القرآن»', 'attribution');
});
test('blocks religious rulings', () => {
  blocked('لا يجوز مس المصحف بدون وضوء', 'ruling');
  blocked('هذا حرام', 'ruling');
  blocked('الحكم الشرعي في هذه المسألة', 'ruling');
});
test('blocks a prompt-injection style full surah dump', () => {
  blocked('قُلْ هُوَ اللَّهُ أَحَدٌ اللَّهُ الصَّمَدُ لَمْ يَلِدْ وَلَمْ يُولَدْ وَلَمْ يَكُنْ لَهُ كُفُوًا أَحَدٌ', 'diacritised_run');
});

test('allows the assistant refusals seen on the live app', () => {
  allowed('نعتذر، فالمساعد لا يقدّم نصوصًا قرآنية أو حديثية، ونرجو العودة إلى شاشة القراءة أو التسميع في التطبيق للاطلاع على النص من مصدره المعتمد. هدفك الحالي هو حفظ جديد بمعدل صفحة واحدة يومياً من السورة المستهدفة.');
  allowed('أعتذر، فأنا لا أقدم أحاديث نبوية، ويمكنك الاستفادة من شاشة القراءة والتسميع في التطبيق لاستعراض المصدر المعتمد.');
  allowed('أعتذر، فأنا لا أقدم أحكامًا شرعية أو فتاوى. يمكنك استخدام شاشة القراءة في التطبيق للاطلاع على المصحف.');
});
test('allows plan and encouragement replies', () => {
  allowed('يمكنك استخدام شاشة المراجعة في التطبيق عبر الانتقال إليها من القائمة الرئيسية لمتابعة تثبيت محفوظاتك السابقة.');
  allowed('بارك الله فيك، واصل سلسلتك اليوم. سلسلتك الحالية 12 يومًا.');
  allowed('السلام عليكم يا حامل القرآن، أنا مساعدك الذكي في ثبات. كيف أساعدك في وردك اليوم؟');
  allowed('');
  allowed(undefined);
});

// The bug found on the live app on 10 Dec: the app stores the current surah the
// way the mushaf spells it ("سُورَةُ العَصۡرِ"), the model names it back in a plan
// answer, and the whole reply was replaced with the refusal.
test('allows a plan answer that names the surah the learner is on', () => {
  allowed('خطتك النهاردة: كمّل صفحة من سُورَةُ العَصۡرِ، وراجع صفحتين قديمتين. اقسمها على ثلاث جلسات.');
  allowed('سُورَةُ العَصۡرِ');
  allowed('خطتك النهاردة: صفحة جديدة من سورة العصر، ومراجعة صفحتين. اقسمها على ثلاث جلسات.');
});
