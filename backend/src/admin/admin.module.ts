import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Module, NotFoundException, Param, Patch, Post } from '@nestjs/common';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { Role } from '@prisma/client';
import { PrismaService } from '../common/infra.module';
import { submissionFiles } from '../common/submission-files';
import { Roles } from '../common/decorators';
import { avatarSrc } from '../common/avatar';
import { AnalyticsController } from './analytics.controller';

class GroupDto {
  @IsString() @MinLength(1) @MaxLength(60) name!: string;
}
class PlaceDto {
  /** null/empty takes the student out of any group */
  @IsOptional() @IsString() groupId?: string | null;
}

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** Class groups inside a package: each has its own sessions (recordings, dates) and its own progress. */
@Roles(Role.ADMIN)
@Controller('admin')
class GroupsController {
  constructor(private prisma: PrismaService) {}

  @Get('courses/:id/groups')
  async list(@Param('id') id: string) {
    const [groups, shared, enrollments] = await Promise.all([
      this.prisma.packageGroup.findMany({ where: { packageId: id }, orderBy: { createdAt: 'asc' }, include: { sessions: { orderBy: { order: 'asc' }, select: { id: true, order: true, title: true, type: true, videoKey: true, youtubeId: true } } } }),
      this.prisma.session.findMany({ where: { packageId: id, groupId: null }, select: { id: true } }),
      this.prisma.enrollment.findMany({ where: { packageId: id }, select: { id: true, groupId: true, userId: true, user: { select: { name: true, email: true } } } }),
    ]);
    const all = [...shared.map((s) => s.id), ...groups.flatMap((g) => g.sessions.map((s) => s.id))];
    const done = await this.prisma.sessionProgress.findMany({ where: { sessionId: { in: all }, completed: true, userId: { in: enrollments.map((e) => e.userId) } }, select: { userId: true, sessionId: true, lastViewedAt: true, updatedAt: true } });
    const doneBy = new Map<string, Set<string>>();
    const lastBy = new Map<string, Date>();
    for (const r of done) {
      doneBy.set(r.userId, (doneBy.get(r.userId) ?? new Set()).add(r.sessionId));
      const at = r.lastViewedAt ?? r.updatedAt;
      if (!lastBy.get(r.userId) || at > lastBy.get(r.userId)!) lastBy.set(r.userId, at);
    }
    const sharedIds = new Set(shared.map((s) => s.id));
    const student = (e: (typeof enrollments)[number], own: Set<string>) => {
      const mine = new Set([...sharedIds, ...own]);
      const have = doneBy.get(e.userId) ?? new Set<string>();
      return { enrollmentId: e.id, name: e.user.name, email: e.user.email, completed: [...mine].filter((x) => have.has(x)).length, total: mine.size, lastActive: lastBy.get(e.userId) ?? null };
    };
    return {
      sharedSessions: shared.length,
      groups: groups.map((g) => ({
        id: g.id, name: g.name,
        sessions: g.sessions.map((s) => ({ id: s.id, order: s.order, title: s.title, type: s.type, hasRecording: !!s.videoKey || !!s.youtubeId })),
        students: enrollments.filter((e) => e.groupId === g.id).map((e) => student(e, new Set(g.sessions.map((s) => s.id)))),
      })),
      unplaced: enrollments.filter((e) => !e.groupId).map((e) => student(e, new Set())),
    };
  }

  @Post('courses/:id/groups') @HttpCode(201)
  async create(@Param('id') id: string, @Body() dto: GroupDto) {
    if (!(await this.prisma.package.findUnique({ where: { id }, select: { id: true } }))) throw new NotFoundException('Course not found');
    const name = dto.name.trim();
    if (await this.prisma.packageGroup.findFirst({ where: { packageId: id, name } })) throw new ConflictException('A group with this name already exists');
    return this.prisma.packageGroup.create({ data: { packageId: id, name } });
  }

  @Patch('groups/:gid')
  async rename(@Param('gid') gid: string, @Body() dto: GroupDto) {
    const g = await this.prisma.packageGroup.findUnique({ where: { id: gid } });
    if (!g) throw new NotFoundException('Group not found');
    const name = dto.name.trim();
    if (await this.prisma.packageGroup.findFirst({ where: { packageId: g.packageId, name, id: { not: gid } } })) throw new ConflictException('A group with this name already exists');
    return this.prisma.packageGroup.update({ where: { id: gid }, data: { name } });
  }

  /** Only an empty group can go: its sessions hold recordings, so move or delete those first. */
  @Delete('groups/:gid') @HttpCode(204)
  async remove(@Param('gid') gid: string) {
    const n = await this.prisma.session.count({ where: { groupId: gid } });
    if (n) throw new ConflictException(`This group still has ${n} session(s). Delete them first so no recording is lost`);
    await this.prisma.packageGroup.delete({ where: { id: gid } }).catch(() => { throw new NotFoundException('Group not found'); });
  }

  /** Puts a student into a group (or takes them out with groupId null). */
  @Patch('enrollments/:eid/group') @HttpCode(204)
  async place(@Param('eid') eid: string, @Body() dto: PlaceDto) {
    const e = await this.prisma.enrollment.findUnique({ where: { id: eid }, select: { packageId: true } });
    if (!e) throw new NotFoundException('Enrollment not found');
    const groupId = dto.groupId || null;
    if (groupId && !(await this.prisma.packageGroup.findFirst({ where: { id: groupId, packageId: e.packageId }, select: { id: true } }))) throw new BadRequestException('That group is not in this package');
    await this.prisma.enrollment.update({ where: { id: eid }, data: { groupId } });
  }
}

@Roles(Role.ADMIN)
@Controller('admin')
class AdminController {
  constructor(private prisma: PrismaService) {}

  /** Everything the admin overview page needs, in one call. Amounts are in piasters. */
  @Get('stats')
  async stats() {
    const now = new Date();
    const since30 = new Date(now.getTime() - 30 * 86_400_000);
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const activeEnr = { status: 'ACTIVE' as const, OR: [{ activeUntil: null }, { activeUntil: { gt: now } }] };

    const [roles, newUsers, activeEnrollments, enrollmentsByPkg, paidAgg, paidRecent, awaitingReview, pending, recentPayments, recentUsers, sessionsCount, packagesCount] =
      await Promise.all([
        this.prisma.user.groupBy({ by: ['role'], _count: { _all: true } }),
        this.prisma.user.count({ where: { createdAt: { gte: since30 } } }),
        this.prisma.enrollment.count({ where: activeEnr }),
        this.prisma.enrollment.findMany({ where: activeEnr, select: { package: { select: { track: true } } } }),
        this.prisma.payment.aggregate({ where: { status: 'PAID' }, _sum: { amount: true }, _count: { _all: true } }),
        this.prisma.payment.findMany({ where: { status: 'PAID', paidAt: { gte: sixMonthsAgo } }, select: { amount: true, paidAt: true } }),
        this.prisma.payment.count({ where: { status: 'AWAITING_REVIEW' } }),
        this.prisma.payment.count({ where: { status: 'PENDING' } }),
        this.prisma.payment.findMany({
          orderBy: { createdAt: 'desc' }, take: 8,
          select: { id: true, amount: true, method: true, status: true, createdAt: true, provider: true, discountAmount: true, coupon: { select: { code: true } }, payer: { select: { name: true } }, package: { select: { name: true } } },
        }),
        this.prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 6, select: { id: true, name: true, email: true, role: true, createdAt: true, avatarKey: true, avatarUrl: true } }),
        this.prisma.session.count(),
        this.prisma.package.count(),
      ]);

    const months: Record<string, number> = {};
    for (let i = 5; i >= 0; i--) months[monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1))] = 0;
    for (const p of paidRecent) if (p.paidAt) { const k = monthKey(p.paidAt); if (k in months) months[k] += p.amount; }

    const byTrack: Record<string, number> = { KIDS: 0, SCHOOL: 0, COLLEGE: 0 };
    for (const e of enrollmentsByPkg) byTrack[e.package.track]++;

    return {
      users: { total: roles.reduce((n, r) => n + r._count._all, 0), newLast30Days: newUsers, byRole: Object.fromEntries(roles.map((r) => [r.role, r._count._all])) },
      enrollments: { active: activeEnrollments, byTrack },
      revenue: { total: paidAgg._sum.amount ?? 0, paidPayments: paidAgg._count._all, byMonth: Object.entries(months).map(([month, amount]) => ({ month, amount })) },
      payments: { awaitingReview, pending },
      content: { sessions: sessionsCount, packages: packagesCount },
      recentPayments,
      recentUsers: recentUsers.map(({ avatarKey, avatarUrl, ...u }) => ({ ...u, avatar: avatarSrc({ id: u.id, avatarKey, avatarUrl }) })),
    };
  }

  /** One course: instructors, enrolled students (with contact data and progress) and its payment log. */
  @Get('courses/:id')
  async course(@Param('id') id: string) {
    const pkg = await this.prisma.package.findUnique({
      where: { id },
      include: {
        sessions: {
          orderBy: { order: 'asc' },
          select: { id: true, order: true, title: true, type: true, startsAt: true, groupId: true, instructor: { select: { id: true, name: true, email: true, avatarKey: true, avatarUrl: true } } },
        },
        enrollments: {
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { id: true, name: true, email: true, phone: true, role: true, track: true, createdAt: true, avatarKey: true, avatarUrl: true, parent: { select: { name: true, email: true, phone: true } } } } },
        },
        payments: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true, amount: true, discountAmount: true, method: true, billing: true, status: true, providerRef: true, createdAt: true, paidAt: true,
            coupon: { select: { code: true } }, student: { select: { id: true, name: true } }, payer: { select: { name: true, email: true } },
          },
        },
      },
    });
    if (!pkg) throw new NotFoundException('Course not found');

    const now = new Date();
    const userIds = pkg.enrollments.map((e) => e.userId);
    // A student's progress counts the shared sessions plus their own group's
    const scope = (groupId: string | null) => pkg.sessions.filter((s) => !s.groupId || s.groupId === groupId);
    const doneRows = await this.prisma.sessionProgress.findMany({ where: { sessionId: { in: pkg.sessions.map((s) => s.id) }, userId: { in: userIds }, completed: true }, select: { userId: true, sessionId: true } });
    const doneBy = new Map<string, Set<string>>();
    for (const r of doneRows) doneBy.set(r.userId, (doneBy.get(r.userId) ?? new Set()).add(r.sessionId));
    const groups = await this.prisma.packageGroup.findMany({ where: { packageId: id }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true } });

    const instructors = new Map<string, { id: string; name: string; email: string; avatar: string | null; sessions: number }>();
    for (const s of pkg.sessions) {
      const i = s.instructor;
      if (!i) continue;
      const row = instructors.get(i.id) ?? { id: i.id, name: i.name, email: i.email, avatar: avatarSrc({ id: i.id, avatarKey: i.avatarKey, avatarUrl: i.avatarUrl }), sessions: 0 };
      row.sessions++;
      instructors.set(i.id, row);
    }

    const paid = pkg.payments.filter((p) => p.status === 'PAID');
    return {
      id: pkg.id, name: pkg.name, track: pkg.track, description: pkg.description, priceOneTime: pkg.priceOneTime, priceMonthly: pkg.priceMonthly, isPublished: pkg.isPublished, isComplete: pkg.isComplete, installmentsAllowed: pkg.installmentsAllowed,
      totals: {
        revenue: paid.reduce((n, p) => n + p.amount, 0), paidPayments: paid.length, discounts: paid.reduce((n, p) => n + p.discountAmount, 0),
        pending: pkg.payments.filter((p) => p.status === 'PENDING' || p.status === 'AWAITING_REVIEW').length,
        students: pkg.enrollments.length, sessions: pkg.sessions.length,
      },
      instructors: [...instructors.values()],
      groups,
      sessions: pkg.sessions.map((s) => ({ id: s.id, order: s.order, title: s.title, type: s.type, startsAt: s.startsAt, groupId: s.groupId, instructorName: s.instructor?.name ?? null })),
      students: pkg.enrollments.map((e) => ({
        enrollmentId: e.id, billing: e.billing, status: e.status, activeUntil: e.activeUntil, enrolledAt: e.createdAt,
        active: e.status === 'ACTIVE' && (!e.activeUntil || e.activeUntil > now),
        groupId: e.groupId, groupName: groups.find((g) => g.id === e.groupId)?.name ?? null,
        completedSessions: scope(e.groupId).filter((s) => doneBy.get(e.userId)?.has(s.id)).length,
        totalSessions: scope(e.groupId).length,
        id: e.user.id, name: e.user.name, email: e.user.email, phone: e.user.phone, role: e.user.role, track: e.user.track, joinedAt: e.user.createdAt,
        avatar: avatarSrc({ id: e.user.id, avatarKey: e.user.avatarKey, avatarUrl: e.user.avatarUrl }),
        parent: e.user.parent,
      })),
      payments: pkg.payments,
    };
  }

  /** Every assignment with how much work has come in. */
  @Get('assignments')
  async assignments() {
    const list = await this.prisma.assignment.findMany({
      orderBy: { session: { createdAt: 'desc' } },
      include: {
        session: { select: { id: true, title: true, package: { select: { id: true, name: true, track: true } }, instructor: { select: { name: true } } } },
        submissions: { select: { status: true, score: true } },
      },
    });
    const enrolled = await this.prisma.enrollment.groupBy({ by: ['packageId'], where: { status: 'ACTIVE' }, _count: { _all: true } });
    const byPkg = new Map(enrolled.map((e) => [e.packageId, e._count._all]));
    return list.map((a) => {
      const graded = a.submissions.filter((s) => s.status === 'GRADED');
      return {
        id: a.id, title: a.title, dueAt: a.dueAt, maxScore: a.maxScore,
        session: { id: a.session.id, title: a.session.title, instructorName: a.session.instructor?.name ?? null },
        package: a.session.package,
        students: byPkg.get(a.session.package.id) ?? 0,
        submitted: a.submissions.length, graded: graded.length, toGrade: a.submissions.length - graded.length,
        averageScore: graded.length ? Math.round((graded.reduce((n, s) => n + (s.score ?? 0), 0) / graded.length) * 10) / 10 : null,
      };
    });
  }

  @Get('assignments/:id')
  async assignment(@Param('id') id: string) {
    const a = await this.prisma.assignment.findUnique({
      where: { id },
      include: {
        session: { select: { id: true, title: true, package: { select: { id: true, name: true, track: true } }, instructor: { select: { name: true } } } },
        submissions: {
          orderBy: { submittedAt: 'desc' },
          include: { student: { select: { id: true, name: true, email: true, avatarKey: true, avatarUrl: true } } },
        },
      },
    });
    if (!a) throw new NotFoundException('Assignment not found');
    const submitted = new Set(a.submissions.map((s) => s.studentId));
    const now = new Date();
    const enrolled = await this.prisma.enrollment.findMany({
      where: { packageId: a.session.package.id, status: 'ACTIVE', OR: [{ activeUntil: null }, { activeUntil: { gt: now } }] },
      orderBy: { user: { name: 'asc' } },
      select: { user: { select: { id: true, name: true, email: true, phone: true, avatarKey: true, avatarUrl: true } } },
    });
    return {
      notSubmitted: enrolled.filter((e) => !submitted.has(e.user.id)).map(({ user: u }) => ({
        id: u.id, name: u.name, email: u.email, phone: u.phone, avatar: avatarSrc({ id: u.id, avatarKey: u.avatarKey, avatarUrl: u.avatarUrl }),
      })),
      id: a.id, title: a.title, brief: a.brief, dueAt: a.dueAt, maxScore: a.maxScore,
      session: { id: a.session.id, title: a.session.title, instructorName: a.session.instructor?.name ?? null },
      package: a.session.package,
      submissions: a.submissions.map((s) => ({
        id: s.id, text: s.text, fileName: s.fileName, hasFile: !!s.fileKey, files: submissionFiles(s).map(({ name, size }) => ({ name, size })), status: s.status, score: s.score, feedback: s.feedback, submittedAt: s.submittedAt, gradedAt: s.gradedAt,
        student: { id: s.student.id, name: s.student.name, email: s.student.email, avatar: avatarSrc({ id: s.student.id, avatarKey: s.student.avatarKey, avatarUrl: s.student.avatarUrl }) },
      })),
    };
  }
}

@Module({ controllers: [AdminController, GroupsController, AnalyticsController] })
export class AdminModule {}
