import { BadRequestException } from '@nestjs/common';

/*
 * Turns a plain text question script into the exam file format that parseExamFile checks.
 * The script is only ever READ line by line: nothing in an uploaded file is executed.
 * See exams/sample-exam.txt.
 */
const HEADERS: Record<string, string> = { title: 'title', subject: 'subject', minutes: 'durationMin', violations: 'maxViolations' };
const FIELD = /^(lesson|answer|model(?: answer)?|ideas?|full|half|marks|hint)\s*:\s*(.*)$/i;
const QUESTION = /^q(?:uestion)?\s*\d*\s*[:.)]\s*(.*)$/i;
const OPTION = /^\(?([a-f])\s*[).:\-]\s+(.*)$/i;

/** Reads the JSON value that follows `const NAME =` without running anything. Null when the name is not there. */
function literal(source: string, name: string): any {
  const m = new RegExp(`^\\s*(?:const|var|let)\\s+${name}\\s*=\\s*`, 'm').exec(source);
  if (!m) return null;
  const start = m.index + m[0].length;
  let depth = 0, inString = false;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (inString) { if (c === '\\') i++; else if (c === '"') inString = false; }
    else if (c === '"') inString = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) {
      try { return JSON.parse(source.slice(start, i + 1)); } catch { break; }
    }
  }
  throw new BadRequestException(`Could not read ${name}: it must be written as plain JSON (double quotes, no trailing commas)`);
}

/**
 * Questions.gs files from the Google Apps Script exams: either the one this platform writes (var EXAM) or
 * the MCQ / COMP lists format. In the second, a written answer's "groups" are its key ideas: words are matched
 * by their beginning, two thirds of the ideas give full marks and two fifths give half.
 */
export function parseQuestionsGs(source: string) {
  const exam = literal(source, 'EXAM');
  if (exam) {
    const letter = (n: number) => 'ABCDEF'.charAt(n);
    return {
      title: exam.title, subject: exam.subject, durationMin: exam.minutes, maxViolations: exam.maxViolations,
      questions: (exam.questions ?? []).map((q: any) => (q.type === 'mcq' ? { ...q, answer: letter(q.answer) } : q)),
    };
  }
  const mcq: any[] = literal(source, 'MCQ') ?? [], comp: any[] = literal(source, 'COMP') ?? [];
  if (!Array.isArray(mcq) || !Array.isArray(comp)) throw new BadRequestException('MCQ and COMP must be lists');
  const prefix = (term: unknown) => String(term).split(/\s+/).map((w) => (w.length > 3 && /[a-z]$/i.test(w) ? `${w}*` : w)).join(' ');
  return {
    title: 'Imported exam', subject: 'Set the title and subject below',
    questions: [
      ...mcq.map((q) => ({ type: 'mcq', text: q?.q, options: q?.options, answer: 'ABCDEF'.charAt(q?.answer), hint: q?.hint })),
      ...comp.map((q) => {
        const ideas: unknown[] = Array.isArray(q?.groups) ? q.groups : [];
        return {
          type: 'written', text: q?.q, modelAnswer: q?.model, hint: q?.hint,
          ideas: ideas.map((g) => (Array.isArray(g) ? g.map(prefix) : g)),
          full: Math.ceil(ideas.length * 0.67), half: Math.ceil(ideas.length * 0.4),
        };
      }),
    ],
  };
}

export const isQuestionsGs = (source: string) => /^\s*(?:const|var|let)\s+(?:EXAM|MCQ|COMP)\s*=/m.test(source);

export function parseExamScript(source: string) {
  const exam: Record<string, any> = { questions: [] };
  const errors: string[] = [];
  let q: any = null;
  let more: ((line: string) => void) | null = null;

  const close = () => {
    if (!q) return;
    const written = !q.options.length;
    exam.questions.push(written ? { type: 'written', ...q, options: undefined } : { type: 'mcq', ...q, ideas: undefined });
    if (!written && (q.modelAnswer || q.ideas.length)) errors.push(`Question ${exam.questions.length}: has options and a model answer. Keep one kind.`);
    q = null;
  };

  source.replace(/^﻿/, '').split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    const at = `Line ${i + 1}`;
    if (!line) return void (more = null);
    if (line.startsWith('#') || /^\[.*\]$/.test(line)) return;
    let m: RegExpExecArray | null;
    if ((m = QUESTION.exec(line))) {
      close();
      const cur = (q = { text: m[1], options: [] as string[], ideas: [] as string[][] } as any);
      more = (l) => (cur.text = `${cur.text} ${l}`.trim());
      return;
    }
    if (!q) {
      const h = /^([a-z]+)\s*:\s*(.*)$/i.exec(line);
      const key = h && HEADERS[h[1].toLowerCase()];
      if (!key) return void errors.push(`${at}: expected Title, Subject, Minutes, Violations or a question starting with "Q:"`);
      exam[key] = key === 'durationMin' || key === 'maxViolations' ? Number(h![2]) : h![2];
      return;
    }
    const cur = q;
    // Options must come in order (A, then B ...), so an answer line that happens to start "A. " is not mistaken for one
    if ((m = OPTION.exec(line)) && m[1].toUpperCase().charCodeAt(0) - 65 === cur.options.length) {
      const n = cur.options.push(m[2]) - 1;
      more = (l) => (cur.options[n] += ` ${l}`);
      return;
    }
    if ((m = FIELD.exec(line))) {
      const name = m[1].toLowerCase(), value = m[2].trim();
      more = null;
      if (name.startsWith('model')) { cur.modelAnswer = value; more = (l) => (cur.modelAnswer = `${cur.modelAnswer} ${l}`.trim()); }
      else if (name === 'hint') { cur.hint = value; more = (l) => (cur.hint = `${cur.hint} ${l}`.trim()); }
      else if (name.startsWith('idea')) cur.ideas.push(value.split('|').map((w) => w.trim()).filter(Boolean));
      else if (name === 'answer') cur.answer = value.replace(/[).]$/, '');
      else if (name === 'lesson') cur.lesson = value;
      else cur[name] = Number(value);
      return;
    }
    if (more) more(line);
    else errors.push(`${at}: not understood: "${line.slice(0, 60)}"`);
  });
  close();
  if (errors.length) throw new BadRequestException(errors.slice(0, 12).join('. '));
  return exam;
}
