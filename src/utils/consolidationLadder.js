/**
 * The consolidation ladder: a page a person memorises is checked again on
 * day 1, 2, 4, 7 and 14 after the day they memorised it, then it graduates
 * into the rolling revision they already have.
 *
 * A weak recitation steps the page back one rung rather than starting over;
 * two weak recitations in a row send it back to the first rung.
 */
const LADDER_DAYS = [1, 2, 4, 7, 14];
const PASS_SCORE = 70;

const startOfDay = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

const addDays = (date, days) => {
  const d = startOfDay(date);
  d.setDate(d.getDate() + days);
  return d;
};

/**
 * @param {number} rung  rungs passed so far, 0 before the first check
 * @param {Date} memorizedOn
 */
const dueOnForRung = (rung, memorizedOn) => addDays(memorizedOn, LADDER_DAYS[rung]);

const isGraduated = (rung) => rung >= LADDER_DAYS.length;

/**
 * Apply one recitation result.
 * @returns {{rung:number, graduated:boolean, dueOn:Date|null, passed:boolean}}
 */
const applyResult = ({ rung, memorizedOn, score, previousFailed = false }) => {
  const passed = Number(score) >= PASS_SCORE;

  if (passed) {
    const next = rung + 1;
    if (isGraduated(next)) {
      return { rung: next, graduated: true, dueOn: null, passed: true };
    }
    return { rung: next, graduated: false, dueOn: dueOnForRung(next, memorizedOn), passed: true };
  }

  // A weak recitation steps back one rung; two in a row go back to the start.
  const stepped = previousFailed ? 0 : Math.max(0, rung - 1);
  return { rung: stepped, graduated: false, dueOn: dueOnForRung(stepped, memorizedOn), passed: false };
};

module.exports = { LADDER_DAYS, PASS_SCORE, applyResult, dueOnForRung, isGraduated, startOfDay, addDays };
