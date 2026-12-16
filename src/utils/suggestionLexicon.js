/**
 * The words the suggestion box will not pass quietly.
 *
 * This is a denylist, and a short one on purpose. It holds the words that are
 * never a suggestion, grouped by the rule they belong to: a rule name is what
 * the inbox shows and what the database stores, so the word itself is not copied
 * out of the visitor's text a second time.
 *
 * Two tiers:
 * - `severe` is sexual abuse and the slurs that go with it, in Arabic, in
 *   Egyptian dialect spellings, and in the Latin transliteration people use to
 *   get round a filter.
 * - `mild` is the plain insults: strong enough to be abuse, common enough that
 *   the list is kept short so ordinary feedback is not held.
 *
 * Words that belong to the Quran and to ordinary writing are left out even
 * where an insult uses them: خنزير, كلاب (the plural of dogs) and حيوان are not
 * here, because a suggestion about a verse or a translation can contain them.
 */
const ARABIC = [
  {
    rule: 'ar.sexual',
    tier: 'severe',
    words: [
      'كس', 'كسمك', 'كسك', 'كسي', 'كسها', 'كسهم', 'كسامك',
      'نيك', 'نياك', 'نيكو', 'منيك', 'متناك', 'متناكة', 'بيتناك', 'نايك', 'نايكة',
      'شرموط', 'شرموطة', 'شراميط', 'شرمطة',
      'عرص', 'عرصة', 'معرص', 'عرصات',
      'خول', 'خولات',
      'زب', 'زبي', 'زبك', 'زبه', 'زبر',
      'طيز', 'طيزك', 'طيزه', 'طياز',
      'قحبة', 'قحب', 'قحاب',
      'سكس', 'بورن',
    ],
  },
  {
    rule: 'ar.insult',
    tier: 'mild',
    words: [
      'كلب', 'كلبة', 'كلبك',
      'حمار', 'حمارة',
      'حقير', 'حقيرة',
      'وسخ', 'وسخة',
      'قذر', 'قذرة',
      'غبي', 'غبية',
      'عبيط', 'عبيطة',
      'أهبل', 'هبلة',
      'خرا', 'خرة',
    ],
  },
];

const LATIN = [
  {
    rule: 'en.sexual',
    tier: 'severe',
    words: [
      'fuck', 'fucking', 'fucked', 'fucker', 'fuckers', 'motherfucker',
      'shit', 'shitty', 'shits', 'shitting', 'bullshit',
      'bitch', 'bitches', 'sonofabitch',
      'cunt', 'asshole', 'assholes',
      'dick', 'dicks', 'pussy', 'whore', 'slut',
      'porn',
      'retard', 'retarded',
      'faggot', 'fag',
      'nigger', 'nigga',
    ],
  },
  {
    rule: 'en.insult',
    tier: 'mild',
    words: ['ass', 'bastard', 'bastards'],
  },
  {
    rule: 'translit.sexual',
    tier: 'severe',
    words: [
      'kosomak', 'kosomk', 'kosomha', 'kosomakom',
      'sharmota', 'sharmouta', 'sharmoota', 'sharmout', 'sharmot',
      'metnak', 'metnaka', 'manyouk', 'manyoka',
      'khawal', 'khawala',
      'zebi', 'zoby', 'zobry',
      'teez', 'teezak', 'tiz',
      'qahba', 'kahba',
      'ars', 'nayek', 'nayka', 'menayek',
    ],
  },
];

module.exports = { ARABIC, LATIN };
