import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Exam, ExamAttempt, ExamQuestion, Prisma, Role } from '@prisma/client';
import { randomInt, randomUUID } from 'crypto';
import { PrismaService } from '../common/infra.module';
import { gradeExam, GradedQuestion } from './grading';

/** Answers still in flight when the timer hits zero are accepted for this long. */
const GRACE_MS = 10_000;
/** The exam page checks in every 15s. Background tabs are slowed to about once a minute, so only longer silences are noted. */
const GAP_MS = 90_000;
/** One action often fires several browser events (switching tab also loses focus): count it once. */
const SAME_EVENT_MS = 2_000;
const AWAY = ['TAB_HIDDEN', 'FOCUS_LOST', 'FULLSCREEN_EXIT'];
export const EVENT_KINDS = [...AWAY, 'SCREENSHOT_KEY', 'COPY', 'CUT', 'PASTE', 'RIGHT_CLICK', 'PRINT', 'NO_FULLSCREEN'] as const;
/** Notes for the log that do not count towards auto-submit. */
const NOT_COUNTED = ['NO_FULLSCREEN', 'CONNECTION_GAP', 'RELOADED'];
const MAX_LOG = 300;

export type Layout = { order: string[]; options: Record<string, number[]> };
type Answers = Record<string, number | string>;
type Tx = Prisma.TransactionClient;

function shuffle<T>(list: T[]) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
/** Multiple choice together, then comprehension together, each in a different order for every student. */
function makeLayout(questions: ExamQuestion[]): Layout {
  const of = (k: string) => shuffle(questions.filter((q) => q.kind === k).map((q) => q.id));
  return {
    order: [...of('MCQ'), ...of('WRITTEN')],
    options: Object.fromEntries(questions.filter((q) => q.kind === 'MCQ').map((q) => [q.id, shuffle(q.options.map((_, i) => i))])),
  };
}

export const summary = (a: ExamAttempt | null | undefined) =>
  a && {
    startedAt: a.startedAt, deadlineAt: a.deadlineAt, submittedAt: a.submittedAt, submitReason: a.submitReason, violationCount: a.violationCount,
    mcqScore: a.mcqScore, writtenScore: a.writtenScore, totalScore: a.totalScore, maxScore: a.maxScore,
  };

@Injectable()
export class ExamsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Exams');
  private timer?: NodeJS.Timeout;
  constructor(private prisma: PrismaService) {}

  /** Grades abandoned attempts once their time is over (also done on demand, for when the server was asleep). */
  onModuleInit() {
    this.timer = setInterval(() => void this.closeExpired().catch((e) => this.log.error(e.message)), 60_000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
  }

  async closeExpired(where: Prisma.ExamAttemptWhereInput = {}) {
    const late = await this.prisma.examAttempt.findMany({ where: { ...where, submittedAt: null, deadlineAt: { lt: new Date(Date.now() - GRACE_MS) } }, select: { id: true }, take: 200 });
    for (const a of late) await this.locked(a.id, async (tx, attempt) => { if (!attempt.submittedAt) await this.finish(tx, attempt, 'TIME'); });
  }

  /** Runs work on one attempt with its row locked, so saves, violations and submitting never overwrite each other. */
  private locked<T>(id: string, work: (tx: Tx, attempt: ExamAttempt) => Promise<T>) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM "ExamAttempt" WHERE id = ${id} FOR UPDATE`;
      return work(tx, await tx.examAttempt.findUniqueOrThrow({ where: { id } }));
    }, { maxWait: 15_000, timeout: 20_000 });
  }

  private async finish(tx: Tx, a: ExamAttempt, reason: 'STUDENT' | 'TIME' | 'VIOLATIONS') {
    const questions = await tx.examQuestion.findMany({ where: { examId: a.examId } });
    const g = gradeExam(questions as GradedQuestion[], a.answers as Answers);
    const now = new Date();
    return tx.examAttempt.update({
      where: { id: a.id },
      data: { submittedAt: now > a.deadlineAt ? a.deadlineAt : now, submitReason: reason, results: g.results, mcqScore: g.mcqScore, writtenScore: g.writtenScore, totalScore: g.totalScore, maxScore: g.maxScore },
    });
  }

  private async assigned(studentId: string, examId: string) {
    const row = await this.prisma.examAssignment.findUnique({ where: { examId_studentId: { examId, studentId } }, include: { exam: { include: { questions: { orderBy: { order: 'asc' } } } } } });
    if (!row?.exam.publishedAt) throw new NotFoundException('Exam not found');
    return row.exam;
  }

  async listFor(studentId: string) {
    await this.closeExpired({ studentId });
    const rows = await this.prisma.examAssignment.findMany({
      where: { studentId, exam: { publishedAt: { not: null } } },
      orderBy: { assignedAt: 'desc' },
      include: { exam: { include: { questions: { select: { marks: true } }, attempts: { where: { studentId } } } } },
    });
    return rows.map(({ exam, assignedAt }) => ({
      id: exam.id, title: exam.title, subject: exam.subject, durationMin: exam.durationMin, maxViolations: exam.maxViolations,
      opensAt: exam.opensAt, closesAt: exam.closesAt, assignedAt, answersReleased: exam.answersReleased,
      questions: exam.questions.length, marks: exam.questions.reduce((n, q) => n + q.marks, 0),
      attempt: summary(exam.attempts[0]) ?? null,
    }));
  }

  /** What the exam page needs. Correct answers, model answers and grading rules never leave the server here. */
  private paper(exam: Exam & { questions: ExamQuestion[] }, a: ExamAttempt) {
    const layout = a.layout as Layout;
    const answers = a.answers as Answers;
    const byId = new Map(exam.questions.map((q) => [q.id, q]));
    const questions = layout.order.map((id) => byId.get(id)!).filter(Boolean).map((q) => ({
      id: q.id, kind: q.kind, text: q.text, marks: q.marks, hint: q.hint ?? undefined,
      options: q.kind === 'MCQ' ? layout.options[q.id].map((i) => q.options[i]) : undefined,
    }));
    const shown: Answers = {};
    for (const [id, v] of Object.entries(answers)) shown[id] = typeof v === 'number' ? layout.options[id].indexOf(v) : v;
    return {
      submitted: false as const, clientKey: a.clientKey, remainingMs: Math.max(0, a.deadlineAt.getTime() - Date.now()),
      violationCount: a.violationCount, maxViolations: exam.maxViolations, title: exam.title, subject: exam.subject, questions, answers: shown,
    };
  }

  /** Starts the one attempt, or returns to it after a refresh. Opening it anywhere but the tab that holds the key counts as a violation. */
  async open(studentId: string, examId: string, clientKey?: string) {
    const exam = await this.assigned(studentId, examId);
    const key = { examId_studentId: { examId, studentId } };
    let a = await this.prisma.examAttempt.findUnique({ where: key });
    if (!a) {
      const now = new Date();
      if (exam.opensAt && now < exam.opensAt) throw new BadRequestException('This exam is not open yet');
      if (exam.closesAt && now >= exam.closesAt) throw new BadRequestException('This exam is closed');
      const end = now.getTime() + exam.durationMin * 60_000;
      const deadlineAt = new Date(exam.closesAt ? Math.min(end, exam.closesAt.getTime()) : end);
      try {
        a = await this.prisma.examAttempt.create({ data: { examId, studentId, deadlineAt, clientKey: randomUUID(), layout: makeLayout(exam.questions) } });
        return this.paper(exam, a);
      } catch (e) {
        // Two "start" requests at once: the unique key lets only one create the attempt
        if ((e as { code?: string }).code !== 'P2002') throw e;
        a = await this.prisma.examAttempt.findUniqueOrThrow({ where: key });
      }
    }
    const next = await this.locked(a.id, async (tx, cur) => {
      if (cur.submittedAt) return cur;
      if (Date.now() >= cur.deadlineAt.getTime()) return this.finish(tx, cur, 'TIME');
      if (clientKey === cur.clientKey) return this.record(tx, cur, 'RELOADED', exam.maxViolations);
      const moved = await tx.examAttempt.update({ where: { id: cur.id }, data: { clientKey: randomUUID(), lastSeenAt: new Date() } });
      return this.record(tx, moved, 'REOPENED', exam.maxViolations);
    });
    return next.submittedAt ? { submitted: true as const, reason: next.submitReason } : this.paper(exam, next);
  }

  private async record(tx: Tx, a: ExamAttempt, kind: string, max: number) {
    const counted = !NOT_COUNTED.includes(kind);
    const count = a.violationCount + (counted ? 1 : 0);
    if ((await tx.examViolation.count({ where: { attemptId: a.id } })) < MAX_LOG) await tx.examViolation.create({ data: { attemptId: a.id, kind, counted, count } });
    const next = counted ? await tx.examAttempt.update({ where: { id: a.id }, data: { violationCount: count } }) : a;
    return counted && count >= max ? this.finish(tx, next, 'VIOLATIONS') : next;
  }

  /** Shared checks for everything the open exam page sends. */
  private async during<T>(studentId: string, examId: string, clientKey: string, work: (tx: Tx, a: ExamAttempt, exam: Exam & { questions: ExamQuestion[] }) => Promise<T>) {
    const exam = await this.assigned(studentId, examId);
    const a = await this.prisma.examAttempt.findUnique({ where: { examId_studentId: { examId, studentId } }, select: { id: true } });
    if (!a) throw new BadRequestException('Start the exam first');
    return this.locked(a.id, async (tx, cur) => {
      if (!cur.submittedAt && cur.clientKey !== clientKey) throw new ConflictException('This exam was opened in another window. Continue there, or reload this page.');
      if (!cur.submittedAt && Date.now() > cur.deadlineAt.getTime() + GRACE_MS) cur = await this.finish(tx, cur, 'TIME');
      return work(tx, cur, exam);
    });
  }

  /** Turns what the page sends (shown option positions, text) into stored answers, ignoring anything unknown. */
  private merge(exam: { questions: ExamQuestion[] }, a: ExamAttempt, sent: Record<string, unknown>) {
    const layout = a.layout as Layout;
    const answers = { ...(a.answers as Answers) };
    for (const q of exam.questions) {
      if (!Object.prototype.hasOwnProperty.call(sent, q.id)) continue;
      const v = sent[q.id];
      if (v === null || v === '') delete answers[q.id];
      else if (q.kind === 'MCQ' && Number.isInteger(v) && layout.options[q.id]?.[v as number] !== undefined) answers[q.id] = layout.options[q.id][v as number];
      else if (q.kind === 'WRITTEN' && typeof v === 'string') answers[q.id] = v.slice(0, 3000);
    }
    return answers;
  }

  private state(a: ExamAttempt) {
    return { submitted: !!a.submittedAt, reason: a.submitReason, violationCount: a.violationCount, remainingMs: Math.max(0, a.deadlineAt.getTime() - Date.now()) };
  }

  save(studentId: string, examId: string, clientKey: string, sent: Record<string, unknown>) {
    return this.during(studentId, examId, clientKey, async (tx, a, exam) => {
      if (a.submittedAt) return this.state(a);
      if (Date.now() - a.lastSeenAt.getTime() > GAP_MS) await this.record(tx, a, 'CONNECTION_GAP', exam.maxViolations);
      return this.state(await tx.examAttempt.update({ where: { id: a.id }, data: { answers: this.merge(exam, a, sent), lastSeenAt: new Date() } }));
    });
  }

  event(studentId: string, examId: string, clientKey: string, kind: string) {
    return this.during(studentId, examId, clientKey, async (tx, a, exam) => {
      if (a.submittedAt) return this.state(a);
      const recent = await tx.examViolation.findFirst({
        where: { attemptId: a.id, kind: AWAY.includes(kind) ? { in: AWAY } : kind, ...(kind === 'NO_FULLSCREEN' ? {} : { at: { gt: new Date(Date.now() - SAME_EVENT_MS) } }) },
      });
      return this.state(recent ? a : await this.record(tx, a, kind, exam.maxViolations));
    });
  }

  submit(studentId: string, examId: string, clientKey: string, sent: Record<string, unknown>) {
    return this.during(studentId, examId, clientKey, async (tx, a, exam) => {
      if (a.submittedAt) return this.state(a);
      const saved = await tx.examAttempt.update({ where: { id: a.id }, data: { answers: this.merge(exam, a, sent) } });
      return this.state(await this.finish(tx, saved, 'STUDENT'));
    });
  }

  /** A student's own marks. Per question detail (with the right answers) only once an admin releases it. */
  async resultFor(studentId: string, examId: string) {
    const exam = await this.assigned(studentId, examId);
    await this.closeExpired({ studentId, examId });
    const a = await this.prisma.examAttempt.findUnique({ where: { examId_studentId: { examId, studentId } }, include: { student: { select: { name: true } } } });
    if (!a?.submittedAt) throw new BadRequestException('No result yet');
    return { title: exam.title, subject: exam.subject, name: a.student.name, ...summary(a)!, questions: exam.answersReleased ? this.review(exam.questions, a) : null };
  }

  review(questions: ExamQuestion[], a: ExamAttempt) {
    const layout = a.layout as Layout;
    const answers = a.answers as Answers;
    const results = (a.results ?? {}) as Record<string, { score: number; note: string; manual?: boolean }>;
    const byId = new Map(questions.map((q) => [q.id, q]));
    return layout.order.map((id) => byId.get(id)!).filter(Boolean).map((q) => {
      const mine = answers[q.id];
      return {
        id: q.id, kind: q.kind, text: q.text, marks: q.marks,
        answer: q.kind === 'MCQ' ? (typeof mine === 'number' ? q.options[mine] : null) : ((mine as string) ?? null),
        correct: q.kind === 'MCQ' ? q.options[q.correctIndex!] : q.modelAnswer!,
        score: results[q.id]?.score ?? 0, note: results[q.id]?.note ?? '', manual: !!results[q.id]?.manual,
      };
    });
  }

  /** Every exam assigned to a student, for the admin profile page and the parent's view. */
  async historyOf(studentId: string, publishedOnly: boolean) {
    await this.closeExpired({ studentId });
    const rows = await this.prisma.examAssignment.findMany({
      where: { studentId, ...(publishedOnly ? { exam: { publishedAt: { not: null } } } : {}) },
      orderBy: { assignedAt: 'desc' },
      include: { exam: { select: { id: true, title: true, subject: true, publishedAt: true, attempts: { where: { studentId } } } } },
    });
    return rows.map(({ exam, assignedAt }) => ({ id: exam.id, title: exam.title, subject: exam.subject, published: !!exam.publishedAt, assignedAt, attempt: summary(exam.attempts[0]) ?? null }));
  }

  async childHistory(parentId: string, childId: string) {
    const kid = await this.prisma.user.findFirst({ where: { id: childId, parentId, role: Role.STUDENT }, select: { id: true } });
    if (!kid) throw new ForbiddenException();
    return this.historyOf(childId, true);
  }
}
