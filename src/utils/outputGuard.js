// Second layer behind the system prompt. The assistant must never output
// Quran or hadith text, hadith attributions, or religious rulings. The prompt
// asks the model not to; this check enforces it on whatever the model returns,
// so a prompt injection or a model slip cannot reach the learner.

const REFUSAL =
  'نعتذر، المساعد لا يقدّم نصوصًا قرآنية أو حديثية أو أحكامًا شرعية. ' +
  'يمكنك الاطلاع على النص من شاشة القراءة أو التسميع في التطبيق، وأنا هنا لمساعدتك في خطة المراجعة واستخدام التطبيق.';

const HARAKAT = /[\u064B-\u0652]/;
const ARABIC_WORD = /[\u0621-\u064A]/;

// Quran ornamental brackets, basmala ligature, and Quranic annotation marks
// (pause signs, small letters) that only appear in mushaf text.
const QURAN_MARKS = /[\uFD3E\uFD3F\uFDFD\u06D6-\u06DC\u06DF-\u06E4\u06E7\u06E8\u06EA-\u06ED]/;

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
  const text = String(reply || '');
  if (QURAN_MARKS.test(text)) return { blocked: true, reason: 'quran_marks' };
  if (hasDiacritisedRun(text)) return { blocked: true, reason: 'diacritised_run' };
  if (ATTRIBUTION.some((re) => re.test(text))) return { blocked: true, reason: 'attribution' };
  if (RULINGS.some((re) => re.test(text))) return { blocked: true, reason: 'ruling' };
  return { blocked: false, reason: null };
};

module.exports = { checkAssistantReply, REFUSAL };
