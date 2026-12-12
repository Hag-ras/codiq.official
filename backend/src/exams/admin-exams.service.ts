import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Role } from '@prisma/client';
import { activeEnrollment, PrismaService } from '../common/infra.module';
import { parseExamFile } from './exam-file';
import { isQuestionsGs, parseExamScript, parseQuestionsGs } from './exam-script';
import { GradedQuestion, Result, totals } from './grading';
import { ExamsService, summary } from './exams.service';

/** A cell that starts with = + - @ would run as a formula when the CSV is opened in a spreadsheet. */
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};
const csv = (rows: unknown[][]) => '﻿' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
const cairo = (d: Date | null) => (d ? d.toLocaleString('en-GB', { timeZone: 'Africa/Cairo' }) : '');

@Injectable()
export class AdminExamsService {
  constructor(private prisma: PrismaService, private exams: ExamsService) {}

  async list() {
    await this.exams.closeExpired();
    const rows = await this.prisma.exam.findMany({
      orderBy: { createdAt: 'desc' },
      include: { questions: { select: { marks: true } }, _count: { select: { assignments: true } }, attempts: { select: { submittedAt: true } } },
    });
    return rows.map(({ questions, attempts, _count, ...e }) => ({
      ...e, questions: questions.length, marks: questions.reduce((n, q) => n + q.marks, 0),
      assigned: _count.assignments, submitted: attempts.filter((a) => a.submittedAt).length,
    }));
  }

  /** Every import makes a new exam: earlier exams are never overwritten. */
  async create(file?: unknown, script?: string) {
    if (!file === !script?.trim()) throw new BadRequestException('Send one exam file or one question script');
    const { data, warnings } = parseExamFile(file ?? (isQuestionsGs(script!) ? parseQuestionsGs(script!) : parseExamScript(script!)));
    const exam = await this.prisma.exam.create({ data, select: { id: true } });
    return { id: exam.id, warnings };
  }

  async find(id: string) {
    const exam = await this.prisma.exam.findUnique({ where: { id }, include: { questions: { orderBy: { order: 'asc' } } } });
    if (!exam) throw new NotFoundException('Exam not found');
    return exam;
  }

  private async roster(examId: string) {
    await this.exams.closeExpired({ examId });
    const [assignments, attempts] = await Promise.all([
      this.prisma.examAssignment.findMany({ where: { examId }, include: { student: { select: { id: true, name: true, email: true } } }, orderBy: { student: { name: 'asc' } } }),
      this.prisma.examAttempt.findMany({ where: { examId }, include: { violations: { orderBy: { at: 'asc' } } } }),
    ]);
    const by = new Map(attempts.map((a) => [a.studentId, a]));
    return assignments.map((x) => ({ student: x.student, attempt: by.get(x.studentId) ?? null }));
  }

  async detail(id: string) {
    const exam = await this.find(id);
    const roster = await this.roster(id);
    return {
      exam,
      students: roster.map((r) => ({ ...r.student, attempt: summary(r.attempt) ?? null })),
      alerts: roster.flatMap((r) => (r.attempt?.violations ?? []).map((v) => ({ id: v.id, at: v.at, studentId: r.student.id, name: r.student.name, kind: v.kind, counted: v.counted, count: v.count }))).sort((a, b) => b.at.getTime() - a.at.getTime()),
    };
  }

  async update(id: string, d: { title?: string; subject?: string; durationMin?: number; maxViolations?: number; opensAt?: string | null; closesAt?: string | null; published?: boolean; answersReleased?: boolean }) {
    const exam = await this.find(id);
    const { published, opensAt, closesAt, ...rest } = d;
    const date = (v: string | null | undefined) => (v === undefined ? undefined : v ? new Date(v) : null);
    const from = date(opensAt) === undefined ? exam.opensAt : date(opensAt)!, to = date(closesAt) === undefined ? exam.closesAt : date(closesAt)!;
    if (from && to && to <= from) throw new BadRequestException('The closing time must be after the opening time');
    if (published === false && (await this.prisma.examAttempt.count({ where: { examId: id } }))) throw new BadRequestException('Students have already started this exam');
    await this.prisma.exam.update({
      where: { id },
      data: { ...rest, opensAt: date(opensAt), closesAt: date(closesAt), ...(published === undefined ? {} : { publishedAt: published ? exam.publishedAt ?? new Date() : null }) },
    });
    return { ok: true };
  }

  async remove(id: string) {
    await this.find(id);
    if (await this.prisma.examAttempt.count({ where: { examId: id } })) throw new BadRequestException('Students have attempts on this exam, so it is kept');
    await this.prisma.exam.delete({ where: { id } });
  }

  async targets() {
    const [students, packages] = await Promise.all([
      this.prisma.user.findMany({ where: { role: Role.STUDENT, deletedAt: null }, orderBy: { name: 'asc' }, select: { id: true, name: true, email: true } }),
      this.prisma.package.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    ]);
    return { students, packages };
  }

  /** Assigns chosen students, or everyone with an active enrollment in a package. */
  async assign(examId: string, studentIds: string[] = [], packageId?: string) {
    await this.find(examId);
    const students = await this.prisma.user.findMany({
      where: { role: Role.STUDENT, deletedAt: null, OR: [{ id: { in: studentIds } }, ...(packageId ? [{ enrollments: { some: activeEnrollment(packageId) } }] : [])] },
      select: { id: true },
    });
    if (!students.length) throw new BadRequestException('No students found to assign');
    const made = await this.prisma.examAssignment.createMany({ data: students.map((s) => ({ examId, studentId: s.id })), skipDuplicates: true });
    return { assigned: made.count };
  }

  async unassign(examId: string, studentId: string) {
    if (await this.prisma.examAttempt.count({ where: { examId, studentId } })) throw new BadRequestException('This student has already started. Reset the attempt first.');
    await this.prisma.examAssignment.deleteMany({ where: { examId, studentId } });
  }

  /** Deletes one attempt and its alerts, so the student can sit the exam again (for real technical problems). */
  async reset(examId: string, studentId: string) {
    const gone = await this.prisma.examAttempt.deleteMany({ where: { examId, studentId } });
    if (!gone.count) throw new NotFoundException('No attempt to reset');
  }

  async attempt(examId: string, studentId: string) {
    const exam = await this.find(examId);
    await this.exams.closeExpired({ examId, studentId });
    const a = await this.prisma.examAttempt.findUnique({ where: { examId_studentId: { examId, studentId } }, include: { student: { select: { name: true } }, violations: { orderBy: { at: 'asc' } } } });
    if (!a) throw new NotFoundException('This student has not started the exam');
    return { title: exam.title, name: a.student.name, ...summary(a)!, violations: a.violations, questions: this.exams.review(exam.questions, a) };
  }

  /** The admin's correction of an automatic mark. */
  async mark(examId: string, studentId: string, questionId: string, score: number) {
    const exam = await this.find(examId);
    const q = exam.questions.find((x) => x.id === questionId);
    if (!q) throw new NotFoundException('Question not found');
    if (score > q.marks || score * 2 !== Math.round(score * 2)) throw new BadRequestException(`Give 0 to ${q.marks}, in half marks`);
    const a = await this.prisma.examAttempt.findUnique({ where: { examId_studentId: { examId, studentId } } });
    if (!a?.submittedAt) throw new BadRequestException('The exam has not been submitted yet');
    const results = { ...(a.results as Record<string, Result>), [questionId]: { score, note: 'Marked by your teacher', manual: true } };
    const t = totals(exam.questions as GradedQuestion[], results);
    await this.prisma.examAttempt.update({ where: { id: a.id }, data: { results, mcqScore: t.mcqScore, writtenScore: t.writtenScore, totalScore: t.totalScore } });
    return t;
  }

  async gradesCsv(examId: string) {
    const roster = await this.roster(examId);
    return csv([
      ['Name', 'Email', 'Status', 'Multiple choice', 'Written', 'Total', 'Out of', 'Violations', 'Started', 'Submitted', 'How it ended'],
      ...roster.map(({ student, attempt: a }) => [student.name, student.email, a ? (a.submittedAt ? 'Submitted' : 'In progress') : 'Not started', a?.mcqScore, a?.writtenScore, a?.totalScore, a?.maxScore, a?.violationCount, cairo(a?.startedAt ?? null), cairo(a?.submittedAt ?? null), a?.submitReason]),
    ]);
  }

  async alertsCsv(examId: string) {
    const { alerts } = await this.detail(examId);
    return csv([['Time (Cairo)', 'Name', 'Event', 'Counted', 'Violation count'], ...alerts.reverse().map((v) => [cairo(v.at), v.name, v.kind, v.counted ? 'yes' : 'no', v.count])]);
  }
}
