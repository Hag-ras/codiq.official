/*
 * Tests for the exam system: automatic grading, question scripts, hints, one attempt, server timing, violations,
 * marks on profiles, PDFs and CSV downloads.
 *   npm run test:exams        (API on API_URL; demo data seeded; run against the LOCAL database only)
 * It cleans up the rows it creates.
 */
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'fs';
import { PrismaClient } from '@prisma/client';
import { parseExamFile } from '../src/exams/exam-file';
import { parseExamScript, parseQuestionsGs } from '../src/exams/exam-script';
import { questionsGs } from '../src/exams/apps-script';
import { gradeWritten, Rubric } from '../src/exams/grading';

if (!/@(localhost|127\.0\.0\.1)[:/]/.test(process.env.DATABASE_URL ?? '')) throw new Error('DATABASE_URL is not local: refusing to run');
const API = process.env.API_URL ?? 'http://localhost:4000';
const prisma = new PrismaClient();
let failures = 0;
const check = (label: string, ok: boolean, detail: unknown = '') => { console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${label}${!ok && detail !== '' ? ` -> ${JSON.stringify(detail)?.slice(0, 300)}` : ''}`); if (!ok) failures++; };
const section = (n: string) => console.log(`\n${n}`);
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const throws = (f: () => unknown) => { try { f(); return ''; } catch (e) { return (e as Error).message; } };

async function call(jar: string | null, method: string, path: string, body?: unknown) {
  const r = await fetch(`${API}/api${path}`, { method, headers: { 'content-type': 'application/json', ...(jar ? { cookie: jar } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const type = r.headers.get('content-type') ?? '';
  const json: any = type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer());
  return { status: r.status, json };
}
async function login(email: string) {
  const r = await fetch(`${API}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'Password123!' }) });
  if (!r.ok) throw new Error(`login failed for ${email}: ${r.status}`);
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}

const file = JSON.parse(readFileSync('exams/sample-exam.json', 'utf8'));
const script = readFileSync('exams/sample-exam.txt', 'utf8');
const rubrics: Rubric[] = file.questions.filter((q: any) => q.type === 'written');
const REWORDED = [
  ['It is a label that holds information, and that information can be updated later.', "A name in memory keeping data which may be modified while it's running."],
  ['So we can iterate and avoid duplicate code.', 'Loops let you run something again and again with shorter code.'],
];

async function main() {
  section('1. Grading of written answers');
  file.questions.filter((q: any) => q.type === 'written').forEach((q: any, i: number) => {
    check(`Q${i + 1} model answer gets full marks`, gradeWritten(q.modelAnswer, rubrics[i]).fraction === 1);
    for (const none of ["I don't know", 'I do not know.', 'idk', 'No idea', 'مش عارف', '', '   ']) if (gradeWritten(none, rubrics[i]).fraction !== 0) check(`"${none}" gets zero`, false);
    REWORDED[i].forEach((a) => check(`Q${i + 1} reworded answer gets full marks`, gradeWritten(a, rubrics[i]).fraction === 1, [a, gradeWritten(a, rubrics[i])]));
    check(`Q${i + 1} unrelated answer gets zero`, gradeWritten('The weather in Cairo is sunny today.', rubrics[i]).fraction === 0);
  });
  check('half the ideas get half marks', gradeWritten('It is a name.', rubrics[0]).fraction === 0.5);
  check('a negated idea is not credited', gradeWritten('It does not repeat anything.', { ideas: [['repeat']] }).fraction === 0);
  check('one typo in a long word is forgiven', gradeWritten('It repeets and avoids duplicat code', rubrics[1]).fraction === 1);
  check('Arabic spelling variants match', gradeWritten('المتغير بيخزن القيمه', { ideas: [['القيمة']] }).fraction === 1);

  section('2. Question scripts and exam files');
  const fromScript = parseExamFile(parseExamScript(script)), fromJson = parseExamFile(file);
  check('the sample script and sample JSON give the same exam', JSON.stringify(fromScript.data) === JSON.stringify(fromJson.data), [fromScript.data, fromJson.data]);
  check('a script with an unknown line is refused with its number', /Line 3/.test(throws(() => parseExamScript('Title: x\nSubject: y\nwhat is this\n'))));
  check('code in a script is only text, never run', /not understood|expected/.test(throws(() => parseExamScript('process.exit(1)'))));
  const bad = { ...file, questions: [{ type: 'written', text: 'x?', modelAnswer: 'apples', ideas: [['bananas']] }] };
  check('a model answer that would not get full marks is refused', /full marks/.test(throws(() => parseExamFile(bad))));
  check('long dashes are refused', /dash/.test(throws(() => parseExamFile({ ...file, title: 'a — b' }))));
  const leak = parseExamFile({ ...file, questions: [{ ...file.questions[0], hint: 'It is a variable' }] });
  check('a hint that gives away the answer is flagged', leak.warnings.some((w) => w.includes('hint')));

  const lists = `// bank\nconst MCQ = [{"q": "Pick the second", "options": ["a [1]", "b", "c", "d"], "answer": 1}];\nconst COMP = [{"q": "Why use it?", "model": "It runs without installing anything, in a browser.", "groups": [["browser"], ["without install"]]}];\nprocess.exit(1);`;
  const gs = parseExamFile(parseQuestionsGs(lists)).data;
  check('a Questions.gs with MCQ and COMP lists imports, its code is not run', gs.questions.create.length === 2 && gs.questions.create[0].correctIndex === 1);
  const round = parseExamFile(parseQuestionsGs(questionsGs({ id: 'x', ...fromJson.data } as any, fromJson.data.questions.create as any))).data;
  check('the platform Questions.gs imports back to the same exam', JSON.stringify(round) === JSON.stringify(fromJson.data), [round, fromJson.data]);
  check('repeating the question earns nothing', gradeWritten('Explain how a variable stores a value', { ideas: [['stores a value']] }, 'Explain how a variable stores a value.').fraction === 0);

  const made = { exams: [] as string[], users: [] as string[] };
  try {
    section('3. Import, publish and assign');
    const admin = await login('sara@codiq.app'), student = await login('malak@codiq.app'), other = await login('omar@codiq.app'), parent = await login('nour@codiq.app');
    const malak = await prisma.user.findUniqueOrThrow({ where: { email: 'malak@codiq.app' } });
    const omar = await prisma.user.findUniqueOrThrow({ where: { email: 'omar@codiq.app' } });
    const imported = await call(admin, 'POST', '/admin/exams', { script });
    check('admin uploads a script and gets a draft', imported.status === 201, imported.json);
    const id = imported.json.id as string; made.exams.push(id);
    const again = await call(admin, 'POST', '/admin/exams', { exam: file });
    made.exams.push(again.json.id);
    check('a second upload makes a new exam, nothing is overwritten', again.status === 201 && again.json.id !== id);
    check('a student cannot create or read exams as admin', (await call(student, 'POST', '/admin/exams', { script })).status === 403 && (await call(student, 'GET', `/admin/exams/${id}`)).status === 403);
    check('a parent cannot read model answers', (await call(parent, 'GET', `/admin/exams/${id}/files/model-answers.pdf`)).status === 403);
    await call(admin, 'POST', `/admin/exams/${id}/assignments`, { studentIds: [malak.id] });
    check('a draft is invisible to the assigned student', !(await call(student, 'GET', '/exams')).json.some((e: any) => e.id === id) && (await call(student, 'POST', `/exams/${id}/open`, {})).status === 404);
    check('publishing works', (await call(admin, 'PATCH', `/admin/exams/${id}`, { published: true })).status === 200);
    check('an unassigned student cannot open it', (await call(other, 'POST', `/exams/${id}/open`, {})).status === 404);

    section('4. Taking the exam');
    const [a, b] = await Promise.all([call(student, 'POST', `/exams/${id}/open`, {}), call(student, 'POST', `/exams/${id}/open`, {})]);
    check('two starts at once still make one attempt', (await prisma.examAttempt.count({ where: { examId: id } })) === 1, [a.status, b.status]);
    await prisma.examAttempt.deleteMany({ where: { examId: id } });
    const paper = (await call(student, 'POST', `/exams/${id}/open`, {})).json;
    const sent = JSON.stringify(paper);
    check('the paper has no correct answers, model answers or grading rules', !/correctIndex|modelAnswer|rubric|ideas/.test(sent) && !sent.includes('named place in memory'));
    check('hints are included', paper.questions.filter((q: any) => q.hint).length === 3);
    check('multiple choice comes first, then comprehension', paper.questions.map((q: any) => q.kind).join() === 'MCQ,MCQ,MCQ,MCQ,WRITTEN,WRITTEN');
    const rows = await prisma.examQuestion.findMany({ where: { examId: id } });
    const layout = (await prisma.examAttempt.findFirstOrThrow({ where: { examId: id } })).layout as any;
    const right: Record<string, unknown> = {};
    for (const q of paper.questions) {
      const row = rows.find((r) => r.id === q.id)!;
      right[q.id] = q.kind === 'MCQ' ? layout.options[q.id].indexOf(row.correctIndex) : row.modelAnswer;
      if (q.kind === 'MCQ' && q.options[right[q.id] as number] !== row.options[row.correctIndex!]) check('shuffled options map back correctly', false);
    }
    const keyA = paper.clientKey;
    check('answers save', (await call(student, 'PUT', `/exams/${id}/answers`, { clientKey: keyA, answers: right })).status === 200);
    const re = (await call(student, 'POST', `/exams/${id}/open`, { clientKey: keyA })).json;
    check('a refresh keeps the answers, order and the timer', JSON.stringify(re.questions) === JSON.stringify(paper.questions) && JSON.stringify(re.answers) === JSON.stringify(Object.fromEntries(Object.keys(re.answers).map((k) => [k, right[k]]))) && re.remainingMs <= paper.remainingMs && re.violationCount === 0);
    const moved = (await call(student, 'POST', `/exams/${id}/open`, {})).json;
    check('opening in another window is a violation', moved.violationCount === 1 && moved.clientKey !== keyA);
    check('the old window can no longer save', (await call(student, 'PUT', `/exams/${id}/answers`, { clientKey: keyA, answers: {} })).status === 409);
    const k = moved.clientKey;
    const ev = (kind: string) => call(student, 'POST', `/exams/${id}/events`, { clientKey: k, kind });
    await ev('TAB_HIDDEN'); const twice = await ev('FOCUS_LOST');
    check('one tab switch is counted once', twice.json.violationCount === 2, twice.json);
    check('an unknown event kind is refused', (await ev('NOPE')).status === 400);
    await ev('COPY'); await ev('PASTE');
    const last = await ev('PRINT');
    check('the fifth violation submits the exam', last.json.submitted && last.json.reason === 'VIOLATIONS' && last.json.violationCount === 5, last.json);
    check('no second attempt', (await call(student, 'POST', `/exams/${id}/open`, {})).json.submitted === true);
    const late = await call(student, 'POST', `/exams/${id}/submit`, { clientKey: k, answers: {} });
    check('submitting again changes nothing', late.json.submitted && (await prisma.examAttempt.count({ where: { examId: id } })) === 1);

    section('5. Marks, release and profiles');
    let result = (await call(student, 'GET', `/exams/${id}/result`)).json;
    check('all correct answers get full marks', result.mcqScore === 4 && result.writtenScore === 2 && result.totalScore === 6 && result.maxScore === 6, result);
    check('correct answers are hidden until released', result.questions === null);
    await call(admin, 'PATCH', `/admin/exams/${id}`, { answersReleased: true });
    result = (await call(student, 'GET', `/exams/${id}/result`)).json;
    check('released answers show per question', result.questions?.length === 6);
    const wq = result.questions.find((q: any) => q.kind === 'WRITTEN');
    const marked = await call(admin, 'PATCH', `/admin/exams/${id}/attempts/${malak.id}/marks`, { questionId: wq.id, score: 0.5 });
    check('admin can override a written mark', marked.json.totalScore === 5.5, marked.json);
    check('a mark above the maximum is refused', (await call(admin, 'PATCH', `/admin/exams/${id}/attempts/${malak.id}/marks`, { questionId: wq.id, score: 2 })).status === 400);
    const prof = (await call(admin, 'GET', `/admin/users/${malak.id}/exams`)).json;
    check('the grade shows on the admin student profile', prof.find((e: any) => e.id === id)?.attempt.totalScore === 5.5);
    const child = await call(parent, 'GET', `/parents/children/${malak.id}/exams`);
    const isChild = malak.parentId === (await prisma.user.findUniqueOrThrow({ where: { email: 'nour@codiq.app' } })).id;
    check('the parent sees their child, and only their child', (isChild ? child.status === 200 : child.status === 403) && (await call(parent, 'GET', `/parents/children/${omar.id}/exams`)).status === (omar.parentId === malak.parentId && omar.parentId ? 200 : 403), [isChild, child.status]);
    const grades = (await call(admin, 'GET', `/admin/exams/${id}/files/grades.csv`)).json.toString();
    const alerts = (await call(admin, 'GET', `/admin/exams/${id}/files/alerts.csv`)).json.toString();
    check('grades spreadsheet has the student and marks', grades.includes(malak.name) && grades.includes('"5.5"'), grades);
    check('alerts file lists time, name, event and count', alerts.includes('TAB_HIDDEN') && alerts.includes(malak.name) && alerts.split('\r\n').length >= 6, alerts);
    for (const name of ['questions.pdf', 'model-answers.pdf']) {
      const pdf = (await call(admin, 'GET', `/admin/exams/${id}/files/${name}`)).json as Buffer;
      check(`${name} downloads`, pdf.subarray(0, 4).toString() === '%PDF');
      if (process.env.PDF_OUT) writeFileSync(`${process.env.PDF_OUT}/${name}`, pdf);
    }
    const gs = (await call(admin, 'GET', `/admin/exams/${id}/files/Questions.gs`)).json.toString();
    check('Questions.gs downloads for the Google version', gs.includes('var EXAM =') && gs.includes('modelAnswer'));
    check('a student cannot download Questions.gs', (await call(student, 'GET', `/admin/exams/${id}/files/Questions.gs`)).status === 403);
    check('an exam with attempts cannot be deleted', (await call(admin, 'DELETE', `/admin/exams/${id}`)).status === 400);

    section('6. Server side timing');
    await call(admin, 'POST', `/admin/exams/${id}/assignments`, { studentIds: [omar.id] });
    const p2 = (await call(other, 'POST', `/exams/${id}/open`, {})).json;
    const first = p2.questions[0];
    const good = ((await prisma.examAttempt.findFirstOrThrow({ where: { examId: id, studentId: omar.id } })).layout as any).options[first.id].indexOf(rows.find((r) => r.id === first.id)!.correctIndex);
    await call(other, 'PUT', `/exams/${id}/answers`, { clientKey: p2.clientKey, answers: { [first.id]: good } });
    await prisma.examAttempt.updateMany({ where: { examId: id, studentId: omar.id }, data: { deadlineAt: new Date(Date.now() - 60_000) } });
    const tooLate = await call(other, 'PUT', `/exams/${id}/answers`, { clientKey: p2.clientKey, answers: right });
    const row = await prisma.examAttempt.findFirstOrThrow({ where: { examId: id, studentId: omar.id } });
    check('answers after the deadline are ignored and saved ones are marked', tooLate.json.submitted && row.submitReason === 'TIME' && row.totalScore === 1, [tooLate.json, row.totalScore]);
    check('reset allows a retake', (await call(admin, 'DELETE', `/admin/exams/${id}/attempts/${omar.id}`)).status === 204 && (await call(other, 'POST', `/exams/${id}/open`, {})).json.submitted === false);
    await prisma.examAttempt.updateMany({ where: { examId: id, studentId: omar.id }, data: { deadlineAt: new Date(Date.now() - 60_000) } });
    check('an abandoned attempt is closed when someone looks', (await call(admin, 'GET', `/admin/exams/${id}`)).json.students.find((s: any) => s.id === omar.id).attempt.submitReason === 'TIME');
    await call(admin, 'PATCH', `/admin/exams/${id}`, { closesAt: new Date(Date.now() - 1000).toISOString() });
    await call(admin, 'DELETE', `/admin/exams/${id}/attempts/${omar.id}`);
    check('a closed exam cannot be started', (await call(other, 'POST', `/exams/${id}/open`, {})).status === 400);
    await wait(10);
  } finally {
    if (!process.env.KEEP) await prisma.exam.deleteMany({ where: { id: { in: made.exams.filter(Boolean) } } });
    await prisma.$disconnect();
  }
  console.log(failures ? `\n${failures} FAILED` : '\nAll exam tests passed');
  process.exit(failures ? 1 : 0);
}
main();
