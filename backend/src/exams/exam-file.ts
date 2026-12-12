import { BadRequestException } from '@nestjs/common';
import { ExamQuestionKind, Prisma } from '@prisma/client';
import { gradeWritten, Rubric } from './grading';

/*
 * The exam file format (see exams/sample-exam.json; text scripts are converted to it by exam-script.ts):
 * { title, subject, durationMin?, maxViolations?, questions: [
 *     { type: "mcq", lesson?, text, options: [..], answer: "A".."F", marks?, hint? },
 *     { type: "written", lesson?, text, modelAnswer, ideas: [["wording", "synonym"], ..], full?, half?, marks?, hint? } ] }
 */
const str = (v: unknown, max = 2000) => (typeof v === 'string' && v.trim() && v.length <= max ? v.trim() : null);
const int = (v: unknown, min: number, max: number) => (Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : null);

/** Checks a whole exam file and reports every problem at once, including model answers that would not get full marks. */
export function parseExamFile(file: any) {
  const errors: string[] = [];
  const warnings: string[] = [];
  const title = str(file?.title, 200), subject = str(file?.subject, 200);
  if (!title) errors.push('"title" is required');
  if (!subject) errors.push('"subject" is required');
  const durationMin = file?.durationMin === undefined ? 60 : int(file.durationMin, 1, 600);
  if (!durationMin) errors.push('"durationMin" must be a whole number from 1 to 600');
  const maxViolations = file?.maxViolations === undefined ? 5 : int(file.maxViolations, 1, 100);
  if (!maxViolations) errors.push('"maxViolations" must be a whole number from 1 to 100');
  const list: any[] = Array.isArray(file?.questions) ? file.questions : [];
  if (!list.length || list.length > 200) errors.push('"questions" must hold 1 to 200 questions');

  const questions: Prisma.ExamQuestionCreateWithoutExamInput[] = [];
  list.slice(0, 200).forEach((q, i) => {
    const at = `Question ${i + 1}`;
    const text = str(q?.text);
    if (!text) return void errors.push(`${at}: "text" is required`);
    const marks = q.marks === undefined ? 1 : int(q.marks, 1, 100);
    if (!marks) return void errors.push(`${at}: "marks" must be a whole number from 1 to 100`);
    if (q.hint !== undefined && q.hint !== '' && !str(q.hint, 500)) return void errors.push(`${at}: "hint" must be text of up to 500 characters`);
    const base = { order: i + 1, text, marks, lesson: str(q.lesson, 100), hint: str(q.hint, 500) };
    if (q.type === 'mcq') {
      const options: unknown[] = Array.isArray(q.options) ? q.options : [];
      if (options.length < 2 || options.length > 6 || !options.every((o) => str(o, 500))) return void errors.push(`${at}: give 2 to 6 non-empty options`);
      if (options.length !== 4) warnings.push(`${at}: has ${options.length} options, not 4`);
      if (new Set(options.map((o) => String(o).trim().toLowerCase())).size !== options.length) errors.push(`${at}: two options are the same`);
      const correctIndex = typeof q.answer === 'string' && /^[A-F]$/i.test(q.answer) ? q.answer.toUpperCase().charCodeAt(0) - 65 : -1;
      if (correctIndex < 0 || correctIndex >= options.length) return void errors.push(`${at}: "answer" must be the letter of one of the options`);
      if (base.hint?.toLowerCase().includes(String(options[correctIndex]).trim().toLowerCase())) warnings.push(`${at}: the hint contains the correct option`);
      questions.push({ ...base, kind: ExamQuestionKind.MCQ, options: options.map((o) => String(o).trim()), correctIndex });
    } else if (q.type === 'written') {
      const modelAnswer = str(q.modelAnswer);
      const ideas: unknown[] = Array.isArray(q.ideas) ? q.ideas : [];
      if (!modelAnswer) return void errors.push(`${at}: "modelAnswer" is required`);
      if (!ideas.length || !ideas.every((i) => Array.isArray(i) && i.length && i.every((w) => str(w, 200)))) return void errors.push(`${at}: "ideas" must be a list of lists of accepted wordings`);
      const rubric: Rubric = { ideas: ideas as string[][], ...(int(q.full, 1, ideas.length) ? { full: q.full } : {}), ...(int(q.half, 0, ideas.length) !== null ? { half: q.half } : {}) };
      const model = gradeWritten(modelAnswer, rubric, text);
      if (model.fraction !== 1) errors.push(`${at}: the model answer would not get full marks (${model.found} of ${model.needed} key ideas found)`);
      if (gradeWritten("I don't know", rubric).fraction !== 0) errors.push(`${at}: "I don't know" would get marks`);
      if (gradeWritten(text, rubric, text).fraction !== 0) warnings.push(`${at}: copying the question text would get marks`);
      if (base.hint && gradeWritten(base.hint, rubric, text).fraction !== 0) warnings.push(`${at}: writing the hint as the answer would get marks`);
      questions.push({ ...base, kind: ExamQuestionKind.WRITTEN, modelAnswer, rubric: rubric as unknown as Prisma.InputJsonValue });
    } else errors.push(`${at}: "type" must be "mcq" or "written"`);
  });
  if (JSON.stringify(file ?? null).includes('—')) errors.push('Remove the long dash (—) characters from the text');

  const letters = [0, 0, 0, 0, 0, 0];
  questions.forEach((q) => q.kind === 'MCQ' && letters[q.correctIndex!]++);
  const abcd = letters.slice(0, 4);
  if (abcd.reduce((a, b) => a + b, 0) >= 8 && Math.max(...abcd) - Math.min(...abcd) > 1) warnings.push(`Correct letters are uneven: A ${abcd[0]}, B ${abcd[1]}, C ${abcd[2]}, D ${abcd[3]}`);

  if (errors.length) throw new BadRequestException(errors.slice(0, 12).join('. '));
  return { data: { title: title!, subject: subject!, durationMin: durationMin!, maxViolations: maxViolations!, questions: { create: questions } }, warnings };
}
