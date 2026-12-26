import { Body, Controller, Headers, HttpCode, Get, Module, Param, Post, Put, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Role } from '@prisma/client';
import { AccessService, PrismaService } from '../common/infra.module';
import { AuthUser, CurrentUser, Public, Roles } from '../common/decorators';

class TrackDto {
  @IsString() @Matches(/^[A-Za-z0-9_-]{8,40}$/) visitId!: string;
  @IsIn(['view', 'signup', 'engaged']) type!: 'view' | 'signup' | 'engaged';
  @IsString() @MaxLength(200) path!: string;
  @IsOptional() @IsString() @MaxLength(200) referrer?: string;
}
class RatingDto {
  @IsInt() @Min(1) @Max(5) stars!: number;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string;
}

/** Only public pages are counted: never the signed-in app, the admin area, classes or exams. */
const PRIVATE = /^\/(dashboard|admin|live|record|exam|checkout|api|_next)(\/|$)/;

/** Crawlers, link previews and audit tools that run the page's JavaScript. The user agent is checked, never stored. */
const BOT = /bot\b|crawl|spider|headless|lighthouse|pagespeed|preview|facebookexternalhit|pingdom|uptime/i;

/** Cookie-free traffic counting. No IP, no user id: just a random id per browser tab and the page. */
@Controller('track')
class TrackController {
  constructor(private prisma: PrismaService) {}

  @Public() @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Post() @HttpCode(204)
  async track(@Body() d: TrackDto, @Headers('user-agent') agent?: string) {
    if (!agent || BOT.test(agent)) return;
    const path = d.path.split('?')[0].split('#')[0];
    if (!path.startsWith('/') || (d.type === 'view' && PRIVATE.test(path))) return;
    let referrer: string | null = null;
    try { if (d.referrer) referrer = new URL(d.referrer).hostname.slice(0, 100); } catch { /* not a URL */ }
    await this.prisma.siteEvent.create({ data: { visitId: d.visitId, type: d.type, path: path.slice(0, 200), referrer } });
  }
}

@Controller('sessions/:id/rating')
class RatingController {
  constructor(private prisma: PrismaService, private access: AccessService) {}

  @Roles(Role.STUDENT)
  @Get()
  async mine(@CurrentUser() u: AuthUser, @Param('id') sessionId: string) {
    await this.access.assertSessionAccess(u, sessionId);
    const r = await this.prisma.sessionRating.findUnique({ where: { sessionId_userId: { sessionId, userId: u.id } }, select: { stars: true, comment: true } });
    return r ?? null;
  }

  @Roles(Role.STUDENT)
  @Put() @HttpCode(200)
  async rate(@CurrentUser() u: AuthUser, @Param('id') sessionId: string, @Body() d: RatingDto) {
    await this.access.assertSessionAccess(u, sessionId);
    const comment = d.comment?.trim() || null;
    const r = await this.prisma.sessionRating.upsert({
      where: { sessionId_userId: { sessionId, userId: u.id } },
      create: { sessionId, userId: u.id, stars: d.stars, comment },
      update: { stars: d.stars, comment },
      select: { stars: true, comment: true },
    });
    return r;
  }
}

const sinceFor = (range?: string) => new Date(Date.now() - (range === '90d' ? 90 : range === '12m' ? 365 : 30) * 86_400_000);

@Roles(Role.ADMIN)
@Controller('admin/analytics')
class InsightsAdminController {
  constructor(private prisma: PrismaService) {}

  /** Page views, visitors, bounce rate (one page, gone within 10 seconds, no sign-up) and visit-to-sign-up conversion. */
  @Get('traffic')
  async traffic(@Query('range') range?: string) {
    const since = sinceFor(range);
    const events = await this.prisma.siteEvent.findMany({ where: { createdAt: { gte: since } }, select: { visitId: true, type: true, path: true, referrer: true, createdAt: true }, take: 200_000 });
    const views = events.filter((e) => e.type === 'view');
    const visits = new Map<string, number>();
    for (const v of views) visits.set(v.visitId, (visits.get(v.visitId) ?? 0) + 1);
    const signupVisits = new Set(events.filter((e) => e.type === 'signup').map((e) => e.visitId));
    const visitCount = visits.size;
    const engaged = new Set(events.filter((e) => e.type !== 'view').map((e) => e.visitId));
    const bounced = [...visits].filter(([id, n]) => n === 1 && !engaged.has(id)).length;
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
    const top = (rows: string[]) => {
      const m = new Map<string, number>();
      for (const r of rows) m.set(r, (m.get(r) ?? 0) + 1);
      return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 8);
    };
    const perDay = new Map<string, number>();
    for (const v of views) { const k = v.createdAt.toISOString().slice(0, 10); perDay.set(k, (perDay.get(k) ?? 0) + 1); }
    const series: { label: string; value: number }[] = [];
    for (let d = new Date(since); d <= new Date(); d.setDate(d.getDate() + 1)) { const k = d.toISOString().slice(0, 10); series.push({ label: k, value: perDay.get(k) ?? 0 }); }
    return {
      pageViews: views.length,
      visits: visitCount,
      pagesPerVisit: visitCount ? Math.round((views.length / visitCount) * 10) / 10 : null,
      bounceRate: pct(bounced, visitCount),
      signups: signupVisits.size,
      conversionRate: pct(signupVisits.size, visitCount),
      topPages: top(views.map((v) => v.path)),
      topReferrers: top(views.map((v) => v.referrer).filter((r): r is string => !!r)),
      series: series.slice(-Math.min(series.length, 90)),
    };
  }

  /** What students think of each class: average stars and the latest comments. */
  @Get('ratings')
  async ratings(@Query('range') range?: string) {
    const since = sinceFor(range);
    const rows = await this.prisma.sessionRating.findMany({
      where: { updatedAt: { gte: since } },
      orderBy: { updatedAt: 'desc' },
      take: 5000,
      select: { stars: true, comment: true, updatedAt: true, session: { select: { id: true, title: true, package: { select: { name: true } } } }, user: { select: { name: true } } },
    });
    const bySession = new Map<string, { id: string; title: string; course: string; count: number; total: number }>();
    for (const r of rows) {
      const e = bySession.get(r.session.id) ?? { id: r.session.id, title: r.session.title, course: r.session.package.name, count: 0, total: 0 };
      e.count += 1; e.total += r.stars; bySession.set(r.session.id, e);
    }
    const distribution = [5, 4, 3, 2, 1].map((s) => ({ stars: s, count: rows.filter((r) => r.stars === s).length }));
    return {
      count: rows.length,
      average: rows.length ? Math.round((rows.reduce((n, r) => n + r.stars, 0) / rows.length) * 10) / 10 : null,
      distribution,
      sessions: [...bySession.values()].map((e) => ({ ...e, average: Math.round((e.total / e.count) * 10) / 10 })).sort((a, b) => a.average - b.average),
      comments: rows.filter((r) => r.comment).slice(0, 30).map((r) => ({ stars: r.stars, comment: r.comment, at: r.updatedAt, session: r.session.title, student: r.user.name })),
    };
  }
}

@Module({ controllers: [TrackController, RatingController, InsightsAdminController] })
export class InsightsModule {}
