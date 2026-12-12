/*
 * Tests the Google Apps Script exam (../apps-script-exam) by running it against small imitations of Google's services.
 *   npm run test:apps-script             writes nothing
 *   npm run test:apps-script -- --write  regenerates the demo Questions.gs from exams/sample-exam.txt
 */
import { readFileSync, writeFileSync } from 'fs';
import { createContext, runInContext, Script } from 'vm';
import { questionsGs } from '../src/exams/apps-script';
import { parseExamFile } from '../src/exams/exam-file';
import { parseExamScript } from '../src/exams/exam-script';
import { gradeWritten } from '../src/exams/grading';

const dir = '../apps-script-exam';
const { data } = parseExamFile(parseExamScript(readFileSync('exams/sample-exam.txt', 'utf8')));
const demo = questionsGs({ id: 'demo-1', title: data.title, subject: data.subject, durationMin: data.durationMin, maxViolations: data.maxViolations }, data.questions.create as any);
if (process.argv.includes('--write')) writeFileSync(`${dir}/Questions.gs`, demo);

let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== '' ? ` -> ${JSON.stringify(detail)?.slice(0, 300)}` : ''}`); if (!ok) failures++; };
const code = readFileSync(`${dir}/Code.gs`, 'utf8'), questions = readFileSync(`${dir}/Questions.gs`, 'utf8'), html = readFileSync(`${dir}/Exam.html`, 'utf8');

console.log('\n1. Syntax');
for (const [name, src] of [['Code.gs', code], ['Questions.gs', questions], ['Exam.html script', /<script>([\s\S]*)<\/script>/.exec(html)![1].replace('<?!= info ?>', '{}')]]) {
  try { new Script(src); check(name, true); } catch (e) { check(name, false, (e as Error).message); }
}
check('demo Questions.gs matches the sample exam', questions === demo);
check('no long dashes in the exam text', !(questions + html).includes('—'));

/* ---------- imitation Google services ---------- */
function fakes() {
  const book: Record<string, any> = {};
  const triggers: string[] = [], responses: any[] = [], props: Record<string, string> = {};
  const sheet = (name: string) => {
    const rows: any[][] = [], paint: Record<string, string[]> = {}, notes: Record<string, string[]> = {};
    const s: any = {
      rows, paint, notes, setName: (n: string) => { delete book[name]; name = n; book[n] = s; return s; }, setFrozenRows: () => s,
      // Like Sheets, a leading apostrophe marks plain text and is not part of the value
      appendRow: (r: any[]) => { rows.push(r.map((v) => (typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v))); return s; },
      getLastRow: () => rows.length, getDataRange: () => ({ getValues: () => rows.map((r) => [...r]) }),
      getRange: (row: number, col: number) => {
        const range: any = {
          setValues: (v: any[][]) => { rows[row - 1] = v[0].map((x) => (typeof x === 'string' && x.startsWith("'") ? x.slice(1) : x)); return range; },
          setFontWeight: () => range, setBackgrounds: (v: string[][]) => { paint[row] = v[0]; return range; }, setNotes: (v: string[][]) => { notes[row] = v[0]; return range; },
        };
        return range;
      },
    };
    return (book[name] = s);
  };
  const items: any[] = [];
  const item = (kind: string) => {
    const it: any = { id: items.length, kind, setTitle: () => it, setRequired: () => it, setChoiceValues: () => it, getId: () => it.id };
    for (const k of ['Text', 'MultipleChoice', 'ParagraphText']) it[`as${k}Item`] = () => ({ createResponse: (v: unknown) => ({ item: it, v }) });
    items.push(it);
    return it;
  };
  const form: any = {
    getId: () => 'form1', getEditUrl: () => 'form-url', setDescription: () => form, getItems: () => items,
    addTextItem: () => item('text'), addMultipleChoiceItem: () => item('mcq'), addParagraphTextItem: () => item('para'),
    createResponse: () => { const list: any[] = []; const r: any = { withItemResponse: (x: any) => { list.push(x); return r; }, submit: () => responses.push(list) }; return r; },
  };
  const chain = (name: string) => { const t: any = { forForm: () => t, onFormSubmit: () => t, timeBased: () => t, everyMinutes: () => t, create: () => triggers.push(name) }; return t; };
  let now = Date.now(), uuid = 0;
  class FakeDate extends Date { constructor(...a: any[]) { super(...((a.length ? a : [now]) as [any])); } static now() { return now; } }
  const ctx: any = {
    Date: FakeDate, console: { error: () => null }, Logger: { log: () => null },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props[k] ?? null, setProperty: (k: string, v: string) => (props[k] = v) }) },
    SpreadsheetApp: { create: () => { const first = sheet('Sheet1'); return { getSheets: () => [first], insertSheet: sheet, getId: () => 'ss1', getUrl: () => 'ss-url' }; }, openById: () => ({ getSheetByName: (n: string) => book[n] }), flush: () => null },
    FormApp: { create: () => form, openById: () => form }, ScriptApp: { newTrigger: chain },
    LockService: { getScriptLock: () => ({ waitLock: () => null, releaseLock: () => null }) }, Utilities: { getUuid: () => `token-${++uuid}` },
  };
  createContext(ctx);
  runInContext(`${questions}\n${code}`, ctx);
  return { ctx, book, triggers, responses, form, items, wait: (ms: number) => (now += ms) };
}

console.log('\n2. Grading written answers');
const { ctx } = fakes();
const written = ctx.EXAM.questions.filter((q: any) => q.type === 'written');
const REWORDED = [
  ['It is a label that holds information, and that information can be updated later.', "A name in memory keeping data which may be modified while it's running."],
  ['So we can iterate and avoid duplicate code.', 'Loops let you run something again and again with shorter code.'],
];
written.forEach((q: any, i: number) => {
  check(`Q${i + 1} model answer gets full marks`, ctx.gradeWritten_(q.modelAnswer, q).fraction === 1);
  check(`Q${i + 1} "I don't know" gets zero`, ["I don't know", 'idk', 'مش عارف', ''].every((a) => ctx.gradeWritten_(a, q).fraction === 0));
  REWORDED[i].forEach((a) => check(`Q${i + 1} reworded answer gets credit`, ctx.gradeWritten_(a, q).fraction > 0, a));
});
const samples = [...REWORDED.flat(), "I don't know", 'It is a name.', 'It does not repeat anything.', 'It repeets and avoids duplicat code', 'المتغير بيخزن القيمه'];
check('marks the same as the platform', written.every((q: any) => samples.every((a) => ctx.gradeWritten_(a, q).fraction === gradeWritten(a, q).fraction)));

console.log('\n3. A whole exam');
{
  const g = fakes(), c = g.ctx;
  c.setup();
  c.setup();
  check('setup makes the form, sheets and triggers once', g.triggers.join() === 'onExamFormSubmit,closeExpiredAttempts' && !!g.book.Grades && !!g.book.Alerts && g.items.length === c.EXAM.questions.length + 1);
  check('a single name is refused', (() => { try { c.startExam('Malak', ''); return false; } catch { return true; } })());
  const p = c.startExam('Malak Hassan', '');
  check('the page gets no answers or grading rules', !/modelAnswer|ideas|"answer"|named place in memory/.test(JSON.stringify(p)));
  check('one attempt per name', (() => { try { c.startExam('  malak   HASSAN. ', ''); return false; } catch (e) { return /already/.test((e as Error).message); } })());
  g.wait(60_000);
  const back = c.startExam('', p.token);
  check('a refresh keeps the timer and the order', back.remainingMs === p.remainingMs - 60_000 && JSON.stringify(back.questions) === JSON.stringify(p.questions));
  const right: Record<string, unknown> = {};
  for (const q of p.questions) { const real = c.EXAM.questions[q.id]; right[q.id] = q.type === 'mcq' ? q.options.indexOf(real.options[real.answer]) : real.modelAnswer; }
  const first = p.questions[0];
  c.saveAnswers(p.token, right);
  c.saveAnswers(p.token, { [first.id]: (right[first.id] as number + 1) % 4 });
  c.logEvent(p.token, 'TAB_HIDDEN');
  check('one tab switch counts once', c.logEvent(p.token, 'FOCUS_LOST').violations === 1);
  let s: any;
  for (const k of ['COPY', 'PASTE', 'PRINT', 'RIGHT_CLICK']) s = c.logEvent(p.token, k);
  check('the fifth violation submits', s.submitted && s.violations === 5, s);
  const row = g.book.Grades.rows[1];
  check('grades row: name, MCQ, written, total', row[1] === 'Malak Hassan' && row[2] === 3 && row[3] === 2 && row[4] === 5 && row[5] === 6, row.slice(0, 8));
  check('green for right, red for wrong, with notes', g.book.Grades.paint[2].filter((x: string) => x === '#d9ead3').length === 5 && g.book.Grades.paint[2].filter((x: string) => x === '#f4cccc').length === 1 && g.book.Grades.notes[2].some((n: string) => n.startsWith('Correct answer:')));
  check('every violation is on the Alerts sheet with time, name, event and count', g.book.Alerts.rows.length === 6 && g.book.Alerts.rows[5].slice(1).join() === 'Malak Hassan,RIGHT_CLICK,5', g.book.Alerts.rows);
  check('answers are copied to the form', g.responses.length === 1);
  check('no second attempt after submitting', c.startExam('', p.token).submitted === true && g.book.Grades.rows.length === 2);

  const q = c.startExam('=Omar Ali', '');
  g.wait(c.EXAM.minutes * 60_000 + 20_000);
  const late = c.saveAnswers(q.token, right);
  check('answers after time are ignored', late.submitted && g.book.Grades.rows[2][4] === 0, g.book.Grades.rows[2]);
  const r = c.startExam('Nour Adel', '');
  g.wait(c.EXAM.minutes * 60_000 + 20_000);
  c.closeExpiredAttempts();
  check('an abandoned exam is graded by the timer', g.book.Grades.rows.length === 4 && !!r.token);
  const e = { source: g.form, response: { getItemResponses: () => [{ getItem: () => g.items[0], getResponse: () => 'Direct Person' }] } };
  c.onExamFormSubmit(e);
  check('using the form directly is graded and flagged', g.book.Grades.rows[4][8].includes('NOT protected') && g.book.Alerts.rows.at(-1)![2] === 'FORM_USED_DIRECTLY');
  c.onExamFormSubmit({ source: {}, response: {} });
  check('a forged form event from the page does nothing', g.book.Grades.rows.length === 5);
}
console.log(failures ? `\n${failures} FAILED` : '\nAll Apps Script tests passed');
process.exit(failures ? 1 : 0);
