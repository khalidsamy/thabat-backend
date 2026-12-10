// Second layer behind the system prompt. The assistant must never output
// Quran or hadith text, hadith attributions, or religious rulings. The prompt
// asks the model not to; this check enforces it on whatever the model returns,
// so a prompt injection or a model slip cannot reach the learner.

const REFUSAL =
  'نعتذر، المساعد لا يقدّم نصوصًا قرآنية أو حديثية أو أحكامًا شرعية. ' +
  'يمكنك الاطلاع على النص من شاشة القراءة أو التسميع في التطبيق، وأنا هنا لمساعدتك في خطة المراجعة واستخدام التطبيق.';

const HARAKAT = /[\u064B-\u0652]/;
const ARABIC_WORD = /[\u0621-\u064A]/;

// Ornamental brackets and the basmala ligature appear only in mushaf text, so
// one of those is proof on its own.
const STRONG_MARKS = /[\uFD3E\uFD3F\uFDFD]/;

// Pause signs and small letters also mark mushaf text, but a single one proves
// nothing: surah names are stored with them ("سُورَةُ العَصۡرِ"), and a plan
// answer that names the surah the learner is on would otherwise be refused.
// Two different marks in one reply, outside a surah name, is a quotation.
const ANNOTATION_MARKS = /[\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/g;

// A surah name is a proper noun. Drop its diacritics before judging the reply,
// so "سورة العصر" neither carries a mark nor builds a diacritised run.
const stripSurahNames = (text) =>
  text.replace(
    /(سُ?ورَ?ةُ?\s+)([^\s،.:؛()«»،]+(?:\s+[^\s،.:؛()«»،]+)?)/g,
    (_, lead, name) => lead + name.replace(/[\u064B-\u0652\u0670\u06D6-\u06ED]/g, '')
  );

const ATTRIBUTION = [
  /قال\s+(الله|ربنا)\s+(تعالى|سبحانه)/,
  /قال\s+تعالى/,
  /يقول\s+(الله|ربنا)\s+(تعالى|سبحانه)/,
  /قال\s+(رسول\s+الله|النبي)/,
  /صلى\s+الله\s+عليه\s+و?سلم\s*[:«"]/,
  /رواه\s+(البخاري|مسلم|الترمذي|أبو\s+داود|ابن\s+ماجه|أحمد|النسائي|مالك)/,
  /متفق\s+عليه/,
  /الحديث\s+(الشريف|النبوي)\s*[:«"]/,
];

const RULINGS = [
  /(^|\s)لا\s+يجوز(\s|$)/,
  /(^|\s)يجوز\s+(لك|للمسلم|أن|مس)/,
  /(^|\s)حرام(\s|$|[.،:])/,
  /(^|\s)حلال(\s|$|[.،:])/,
  /فتوى\s+(بأن|هي|الشيخ)/,
  /الحكم\s+الشرعي/,
];

// Five or more consecutive Arabic words that all carry diacritics read as
// quoted scripture, not as the assistant's own plain sentences.
const hasDiacritisedRun = (text, minRun = 5) => {
  let run = 0;
  for (const token of text.split(/\s+/)) {
    if (ARABIC_WORD.test(token) && HARAKAT.test(token)) {
      run += 1;
      if (run >= minRun) return true;
    } else if (ARABIC_WORD.test(token)) {
      run = 0;
    }
  }
  return false;
};

const checkAssistantReply = (reply) => {
  const raw = String(reply || '');
  if (STRONG_MARKS.test(raw)) return { blocked: true, reason: 'quran_marks' };
  const text = stripSurahNames(raw);
  const marks = new Set(text.match(ANNOTATION_MARKS) || []);
  if (marks.size >= 2) return { blocked: true, reason: 'quran_marks' };
  if (hasDiacritisedRun(text)) return { blocked: true, reason: 'diacritised_run' };
  if (ATTRIBUTION.some((re) => re.test(text))) return { blocked: true, reason: 'attribution' };
  if (RULINGS.some((re) => re.test(text))) return { blocked: true, reason: 'ruling' };
  return { blocked: false, reason: null };
};

module.exports = { checkAssistantReply, REFUSAL };
