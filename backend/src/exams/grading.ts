/*
 * Automatic grading, with no external service. Multiple choice is exact. Written answers are graded by their
 * key ideas: each idea is a list of accepted wordings, and an idea counts when all the words of one wording
 * appear close together (any order, simple word endings and one-letter typos allowed, negations rejected;
 * a trailing * on a word of a wording matches any word starting with it).
 * This is keyword matching, not understanding: an admin can override any written mark.
 */
export interface Rubric {
  /** Each key idea with its accepted wordings / synonyms */
  ideas: string[][];
  /** Ideas needed for full marks (default: all of them) */
  full?: number;
  /** Ideas needed for half marks (default: half of `full`, rounded up; none when `full` is 1) */
  half?: number;
}

const STOP = new Set('a an the is are was were be been being am of to in on at for and or it its this that these those with by as from so then their they them he she we you your can will would which what who into if do does did has have had'.split(' '));
const NEGATORS = new Set(['not', 'no', 'never', 'without', 'cannot', 'cant', 'dont', 'doesnt', 'didnt', 'isnt', 'arent', 'wasnt', 'wont', 'لا', 'ليس', 'ليست', 'مش', 'غير', 'بدون', 'لن', 'لم']);
const NO_ANSWER = /^(i (really )?(do ?not|dont) know|i have no idea|no idea|idk|not sure|dont know|لا اعرف|مش عارف|لا ادري)\b/;

function clean(text: string) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[’']/g, '');
}

/** Cuts common English endings so "stores", "stored" and "storing" meet. Applied to both sides alike. */
function stem(w: string) {
  if (!/^[a-z]+$/.test(w) || w.length <= 3) return w;
  let s = w;
  if (s.length > 4 && s.endsWith('ies')) s = s.slice(0, -3) + 'y';
  else if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3);
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2);
  else if (s.length > 4 && /(ss|x|ch|sh)es$/.test(s)) s = s.slice(0, -2);
  else if (s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1);
  if (s.length > 3 && s.endsWith('e')) s = s.slice(0, -1);
  if (s.length > 3 && s[s.length - 1] === s[s.length - 2] && !'lsz'.includes(s[s.length - 1])) s = s.slice(0, -1);
  return s;
}

const words = (s: string) => s.split(/[^\p{L}\p{N}+#]+/u).filter(Boolean);
const tokens = (s: string) => words(s).filter((w) => !STOP.has(w)).map((w) => (NEGATORS.has(w) ? w : stem(w)));
/** A wording's words. One written with a trailing * ("communicat*") also matches any word that starts that way. */
const wanted = (phrase: string) =>
  clean(phrase).split(/\s+/).flatMap((part) => tokens(part).map((w) => (part.endsWith('*') ? `${w}*` : w)));
const fits = (said: string, want: string) => (want.endsWith('*') ? said.startsWith(want.slice(0, -1)) : same(said, want));
/** Sentences and clauses: a negation or a key phrase never reaches across one of these. */
const clauses = (text: string) => clean(text).split(/[.,;:!?\n،؛؟()]+|\bbut\b|\bwhereas\b/).map(tokens).filter((c) => c.length);

/** Same word, or one typo apart in a long word. */
function same(a: string, b: string) {
  if (a === b) return true;
  if (a.length < 6 || b.length < 6 || a[0] !== b[0] || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
  const [long, short] = a.length > b.length ? [a, b] : [b, a];
  return long.slice(i + 1) === short.slice(i);
}

function saysPhrase(answer: string[][], phrase: string) {
  const want = wanted(phrase);
  if (!want.length) return false;
  const negative = want.some((w) => NEGATORS.has(w.replace('*', '')));
  const span = want.length + 3;
  return answer.some((clause) => {
    for (let start = 0; start < clause.length; start++) {
      const window = clause.slice(start, start + span);
      const used = new Set<number>();
      const all = want.every((w) => {
        const i = window.findIndex((t, n) => !used.has(n) && fits(t, w));
        if (i >= 0) used.add(i);
        return i >= 0;
      });
      if (!all) continue;
      if (negative) return true;
      const first = start + Math.min(...used), last = start + Math.max(...used);
      if (!clause.slice(Math.max(0, first - 3), last).some((t) => NEGATORS.has(t))) return true;
    }
    return false;
  });
}

/** True when the answer says nothing the question did not already say. */
function echoes(answer: string, question: string) {
  const asked = tokens(clean(question)), said = [...new Set(tokens(clean(answer)))];
  return said.length > 3 && said.filter((w) => asked.some((q) => same(w, q))).length >= said.length * 0.9;
}

export function gradeWritten(answer: string, rubric: Rubric, question = ''): { fraction: 0 | 0.5 | 1; found: number; needed: number } {
  const full = Math.min(Math.max(rubric.full ?? rubric.ideas.length, 1), rubric.ideas.length);
  const half = rubric.half ?? (full > 1 ? Math.ceil(full / 2) : 0);
  const text = clean(answer).replace(/\s+/g, ' ').trim();
  if (!text || NO_ANSWER.test(text) || (question && echoes(answer, question))) return { fraction: 0, found: 0, needed: full };
  const parts = clauses(answer);
  const found = rubric.ideas.filter((wordings) => wordings.some((w) => saysPhrase(parts, w))).length;
  return { fraction: found >= full ? 1 : half > 0 && found >= half ? 0.5 : 0, found, needed: full };
}

export interface GradedQuestion {
  id: string;
  kind: 'MCQ' | 'WRITTEN';
  text: string;
  marks: number;
  correctIndex: number | null;
  rubric: unknown;
}
export type Result = { score: number; note: string; manual?: boolean };

export function gradeExam(questions: GradedQuestion[], answers: Record<string, number | string>) {
  const results: Record<string, Result> = {};
  for (const q of questions) {
    const a = answers[q.id];
    if (q.kind === 'MCQ') {
      const right = typeof a === 'number' && a === q.correctIndex;
      results[q.id] = { score: right ? q.marks : 0, note: a === undefined ? 'Not answered' : right ? 'Correct' : 'Wrong' };
    } else {
      const g = gradeWritten(typeof a === 'string' ? a : '', q.rubric as Rubric, q.text);
      results[q.id] = { score: g.fraction * q.marks, note: typeof a !== 'string' || !a.trim() ? 'Not answered' : `${g.found} of ${g.needed} key ideas found` };
    }
  }
  return { results, ...totals(questions, results) };
}

export function totals(questions: GradedQuestion[], results: Record<string, Result>) {
  const sum = (kind: 'MCQ' | 'WRITTEN') => questions.filter((q) => q.kind === kind).reduce((n, q) => n + (results[q.id]?.score ?? 0), 0);
  const mcqScore = sum('MCQ'), writtenScore = sum('WRITTEN');
  return { mcqScore, writtenScore, totalScore: mcqScore + writtenScore, maxScore: questions.reduce((n, q) => n + q.marks, 0) };
}
