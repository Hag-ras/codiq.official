import { Controller, Get, HttpCode, Module, NotFoundException, Param, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { AccessService, activeEnrollment, PrismaService } from '../common/infra.module';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { avatarSrc } from '../common/avatar';

/** Plays closer together than this are one view, so reloading the page doesn't inflate the count. */
const SAME_VIEW_MS = 30 * 60_000;

const person = { id: true, name: true, email: true, avatarKey: true, avatarUrl: true } as const;
const withAvatar = <T extends { id: string; avatarKey: string | null; avatarUrl: string | null }>(u: T) => {
  const { avatarKey, avatarUrl, ...rest } = u;
  return { ...rest, avatar: avatarSrc({ id: u.id, avatarKey, avatarUrl }) };
};

/** Students report that they pressed play. Only students count: staff checking a video is not a view. */
@Controller('sessions')
class ViewController {
  constructor(private prisma: PrismaService, private access: AccessService) {}

  @Roles(Role.STUDENT)
  @Post(':id/view') @HttpCode(204)
  async view(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.access.assertSessionOrTrial(u, id);
    const key = { userId: u.id, sessionId: id };
    const now = new Date();
    await this.prisma.sessionProgress.upsert({ where: { userId_sessionId: key }, create: key, update: {} });
    // One conditional write, so two plays arriving together are still counted once
    await this.prisma.sessionProgress.updateMany({
      where: { ...key, OR: [{ lastViewedAt: null }, { lastViewedAt: { lt: new Date(now.getTime() - SAME_VIEW_MS) } }] },
      data: { views: { increment: 1 }, lastViewedAt: now },
    });
    await this.prisma.sessionProgress.updateMany({ where: { ...key, firstViewedAt: null }, data: { firstViewedAt: now } });
  }
}

/** Every route here is under /admin, so only admins reach it. */
@Roles(Role.ADMIN)
@Controller('admin')
class AdminViewsController {
  constructor(private prisma: PrismaService) {}

  /** Totals per session, for the sessions list. */
  @Get('views')
  async totals() {
    const rows = await this.prisma.sessionProgress.groupBy({ by: ['sessionId'], where: { views: { gt: 0 } }, _sum: { views: true }, _count: { _all: true } });
    return Object.fromEntries(rows.map((r) => [r.sessionId, { views: r._sum.views ?? 0, viewers: r._count._all }]));
  }

  /** Who watched one session (and attended it live), plus enrolled students who have done neither. */
  @Get('views/sessions/:id')
  async session(@Param('id') id: string) {
    const s = await this.prisma.session.findUnique({ where: { id }, select: { id: true, title: true, type: true, packageId: true, package: { select: { name: true } } } });
    if (!s) throw new NotFoundException('Session not found');
    const [progress, live, enrolled] = await Promise.all([
      this.prisma.sessionProgress.findMany({ where: { sessionId: id, user: { role: Role.STUDENT } }, include: { user: { select: person } } }),
      this.prisma.liveAttendance.findMany({ where: { sessionId: id, user: { role: Role.STUDENT } }, include: { user: { select: person } } }),
      this.prisma.user.findMany({ where: { role: Role.STUDENT, enrollments: { some: activeEnrollment(s.packageId) } }, select: person }),
    ]);
    const people = new Map<string, (typeof enrolled)[number]>();
    for (const u of [...enrolled, ...progress.map((p) => p.user), ...live.map((a) => a.user)]) people.set(u.id, u);
    const watch = new Map(progress.map((p) => [p.userId, p]));
    const attended = new Map(live.map((a) => [a.userId, a]));
    const isEnrolled = new Set(enrolled.map((u) => u.id));
    const rows = [...people.values()]
      .map((u) => {
        const p = watch.get(u.id), a = attended.get(u.id);
        return {
          ...withAvatar(u), enrolled: isEnrolled.has(u.id),
          views: p?.views ?? 0, watchedSeconds: p?.watchedSeconds ?? 0, completed: p?.completed ?? false,
          lastViewedAt: p?.lastViewedAt ?? null, liveSeconds: a ? a.attendedSeconds : null,
        };
      })
      .sort((a, b) => b.views - a.views || b.watchedSeconds - a.watchedSeconds || a.name.localeCompare(b.name));
    return {
      session: { id: s.id, title: s.title, type: s.type, packageName: s.package.name },
      totals: { views: rows.reduce((n, r) => n + r.views, 0), viewers: rows.filter((r) => r.views > 0).length, attendedLive: live.length, notYet: rows.filter((r) => r.enrolled && !r.views && r.liveSeconds === null).length },
      rows,
    };
  }

  /** One person's profile: details, courses, what they watched and handed in, and payments. */
  @Get('users/:id/profile')
  async profile(@Param('id') id: string) {
    const u = await this.prisma.user.findUnique({
      where: { id },
      select: {
        ...person, phone: true, phone2: true, parentPhone: true, role: true, track: true, grade: true, createdAt: true, lastSeenAt: true,
        parent: { select: { id: true, name: true } }, children: { select: { id: true, name: true } },
      },
    });
    if (!u) throw new NotFoundException('User not found');
    const session = { select: { id: true, title: true, package: { select: { name: true } } } } as const;
    const [progress, live, enrollments, submissions, quizzes, payments] = await Promise.all([
      this.prisma.sessionProgress.findMany({ where: { userId: id }, include: { session } }),
      this.prisma.liveAttendance.findMany({ where: { userId: id }, include: { session } }),
      this.prisma.enrollment.findMany({ where: { userId: id }, orderBy: { createdAt: 'desc' }, select: { billing: true, status: true, activeUntil: true, package: { select: { name: true } } } }),
      this.prisma.submission.findMany({ where: { studentId: id }, orderBy: { submittedAt: 'desc' }, select: { id: true, status: true, score: true, submittedAt: true, assignment: { select: { title: true, maxScore: true, sessionId: true } } } }),
      this.prisma.quizAttempt.findMany({ where: { studentId: id }, orderBy: { createdAt: 'desc' }, select: { id: true, score: true, createdAt: true, quiz: { select: { title: true, sessionId: true } } } }),
      this.prisma.payment.findMany({ where: { studentId: id }, orderBy: { createdAt: 'desc' }, select: { id: true, amount: true, status: true, method: true, createdAt: true, package: { select: { name: true } }, coupon: { select: { code: true } } } }),
    ]);
    const bySession = new Map<string, { id: string; title: string; packageName: string; views: number; watchedSeconds: number; completed: boolean; lastViewedAt: Date | null; liveSeconds: number | null; lastAt: Date }>();
    const row = (s: { id: string; title: string; package: { name: string } }, at: Date) => {
      const r = bySession.get(s.id) ?? { id: s.id, title: s.title, packageName: s.package.name, views: 0, watchedSeconds: 0, completed: false, lastViewedAt: null, liveSeconds: null, lastAt: at };
      if (at > r.lastAt) r.lastAt = at;
      bySession.set(s.id, r);
      return r;
    };
    for (const p of progress) Object.assign(row(p.session, p.updatedAt), { views: p.views, watchedSeconds: p.watchedSeconds, completed: p.completed, lastViewedAt: p.lastViewedAt });
    for (const a of live) row(a.session, a.lastSeenAt).liveSeconds = a.attendedSeconds;
    const sessions = [...bySession.values()].sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
    return {
      user: withAvatar(u),
      totals: { views: sessions.reduce((n, s) => n + s.views, 0), watchedSessions: sessions.filter((s) => s.views > 0).length, watchedSeconds: sessions.reduce((n, s) => n + s.watchedSeconds, 0), liveClasses: live.length },
      sessions, enrollments, submissions, quizzes, payments,
    };
  }
}

@Module({ controllers: [ViewController, AdminViewsController] })
export class ViewsModule {}
