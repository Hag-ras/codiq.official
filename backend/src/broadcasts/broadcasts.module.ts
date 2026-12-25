import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Injectable, Logger, Module, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Query, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import { Prisma, Role } from '@prisma/client';
import { ArrayMaxSize, IsArray, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { createHash, randomBytes } from 'crypto';
import { MailService, PrismaService } from '../common/infra.module';
import { asLang, broadcastMail, type Lang } from '../common/mail-templates';
import { AuthUser, CurrentUser, Public, Roles } from '../common/decorators';
import { peopleWhere } from '../users/users.module';

const MIN = 60_000;
/** The same text is not sent to the same person again within this time. */
const REPEAT_WINDOW = 30 * 24 * 60 * MIN;
/** A row that stayed SENDING this long belongs to a server that stopped half way. */
const STUCK = 10 * MIN;

class ContentDto {
  @IsOptional() @IsString() @MaxLength(150) subjectEn?: string;
  @IsOptional() @IsString() @MaxLength(10_000) bodyEn?: string;
  @IsOptional() @IsString() @MaxLength(150) subjectAr?: string;
  @IsOptional() @IsString() @MaxLength(10_000) bodyAr?: string;
}
class AudienceDto extends ContentDto {
  @IsArray() @ArrayMaxSize(2000) @IsString({ each: true }) userIds!: string[];
  @IsArray() @ArrayMaxSize(2000) @IsString({ each: true }) leadIds!: string[];
}
class SendDto extends AudienceDto {
  @Matches(/^[A-Za-z0-9-]{16,64}$/) requestId!: string;
}

type Text = { subject: string; body: string };
type Content = Record<Lang, Text | null>;
type Recipient = { userId: string | null; email: string; name: string; lang: Lang };

const emailHash = (email: string) => createHash('sha256').update(email.trim().toLowerCase()).digest('hex');

/** The text in each language. One language is enough: everybody then gets that one. */
function contentOf(d: ContentDto): Content {
  const one = (label: string, subject?: string, body?: string): Text | null => {
    const s = subject?.trim() ?? '';
    const b = body?.trim() ?? '';
    if (!s && !b) return null;
    if (!s || !b) throw new BadRequestException(`The ${label} email needs both a subject and a message`);
    const blank = /\[[A-Z][A-Z /]*\]/.exec(`${s}\n${b}`);
    if (blank) throw new BadRequestException(`Fill in ${blank[0]} in the ${label} email first`);
    return { subject: s, body: b };
  };
  const c = { en: one('English', d.subjectEn, d.bodyEn), ar: one('Arabic', d.subjectAr, d.bodyAr) };
  if (!c.en && !c.ar) throw new BadRequestException('Write a subject and a message first');
  return c;
}
const pick = (c: Content, lang: Lang): { lang: Lang; text: Text } => (c[lang] ? { lang, text: c[lang]! } : lang === 'ar' ? { lang: 'en', text: c.en! } : { lang: 'ar', text: c.ar! });
const hashOf = (c: Content) => createHash('sha256').update(JSON.stringify([c.en, c.ar])).digest('hex');

/**
 * Bulk email from the Leads page. Pressing Send only writes one row per person; a loop inside the API then sends them one by one,
 * so closing the page or restarting the server loses nobody. Each row is claimed before sending, so two servers never send the same one.
 */
@Injectable()
export class BroadcastsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Broadcasts');
  private timer?: NodeJS.Timeout;
  private running = false;
  private stopping = false;

  constructor(private prisma: PrismaService, private mail: MailService, private config: ConfigService) {}

  get ready() { return this.mail.ready; }
  private get web() { return this.config.get<string>('FRONTEND_URL', 'http://localhost:3000').replace(/\/$/, ''); }

  onModuleInit() {
    setTimeout(() => void this.pump(), 20_000).unref();
    this.timer = setInterval(() => void this.pump(), 5 * MIN);
    this.timer.unref();
  }
  onModuleDestroy() { this.stopping = true; if (this.timer) clearInterval(this.timer); }

  /** Who would really get it, and how many of the chosen people are left out and why. */
  async resolve(d: AudienceDto, content: Content) {
    const [users, leads] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: d.userIds }, role: { in: [Role.STUDENT, Role.PARENT] }, deletedAt: null }, select: { id: true, name: true, email: true, language: true, emailNotifications: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.lead.findMany({ where: { id: { in: d.leadIds } }, select: { name: true, email: true, lang: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    const skipped = { optedOut: 0, alreadySent: 0, noEmail: 0, duplicate: 0 };
    const byEmail = new Map<string, Recipient & { off: boolean }>();
    // Accounts first: when a lead later signed up, the account knows their language and their email setting.
    // A lead whose account was not selected is still checked against that account below.
    for (const p of [...users.map((u) => ({ userId: u.id as string | null, email: u.email, name: u.name, lang: asLang(u.language), off: !u.emailNotifications })), ...leads.map((l) => ({ userId: null, email: l.email ?? '', name: l.name, lang: asLang(l.lang), off: false }))]) {
      const email = p.email.trim().toLowerCase();
      if (!email) skipped.noEmail++;
      else if (byEmail.has(email)) skipped.duplicate++;
      else byEmail.set(email, { ...p, email });
    }
    const emails = [...byEmail.keys()];
    const [offAccounts, optOuts, already] = await Promise.all([
      this.prisma.user.findMany({ where: { email: { in: emails }, emailNotifications: false }, select: { email: true } }),
      this.prisma.emailOptOut.findMany({ where: { emailHash: { in: emails.map(emailHash) } }, select: { emailHash: true } }),
      this.prisma.broadcastRecipient.findMany({ where: { email: { in: emails }, status: { in: ['PENDING', 'SENDING', 'SENT'] }, broadcast: { contentHash: hashOf(content), createdAt: { gt: new Date(Date.now() - REPEAT_WINDOW) } } }, select: { email: true } }),
    ]);
    const off = new Set(offAccounts.map((u) => u.email.toLowerCase()));
    const out = new Set(optOuts.map((o) => o.emailHash));
    const got = new Set(already.map((a) => a.email));
    const people: Recipient[] = [];
    for (const { off: turnedOff, ...p } of byEmail.values()) {
      if (turnedOff || off.has(p.email) || out.has(emailHash(p.email))) skipped.optedOut++;
      else if (got.has(p.email)) skipped.alreadySent++;
      else people.push(p);
    }
    return { people, skipped };
  }

  render(content: Content, p: { lang: Lang; name: string }, token: string) {
    const { lang, text } = pick(content, p.lang);
    return broadcastMail({ lang, name: p.name, ...text, unsubscribeUrl: `${this.web}/unsubscribe/${token}` });
  }

  async preview(d: AudienceDto) {
    const content = contentOf(d);
    const { people, skipped } = await this.resolve(d, content);
    const samples = (['en', 'ar'] as const).flatMap((lang) => {
      const p = people.find((x) => pick(content, x.lang).lang === lang);
      if (!p) return [];
      const m = this.render(content, p, 'preview');
      return [{ lang, count: people.filter((x) => pick(content, x.lang).lang === lang).length, to: p.name, subject: m.subject, html: m.html }];
    });
    return { total: people.length, skipped, samples, ready: this.ready };
  }

  /** Every written language, to the admin's own address only. */
  async test(admin: AuthUser, d: ContentDto) {
    this.mustBeReady();
    const content = contentOf(d);
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: admin.id }, select: { name: true, email: true } });
    for (const lang of (['en', 'ar'] as const).filter((l) => content[l])) {
      const r = await this.mail.trySend(me.email, this.render(content, { lang, name: me.name }, 'preview'));
      if (!r.ok) throw new ServiceUnavailableException('The test email could not be sent. Please try again in a minute');
    }
    return { to: me.email };
  }

  async send(admin: AuthUser, d: SendDto) {
    const before = await this.prisma.broadcast.findUnique({ where: { requestId: d.requestId }, select: { id: true } });
    if (before) return before;
    this.mustBeReady();
    const content = contentOf(d);
    const { people } = await this.resolve(d, content);
    if (!people.length) throw new BadRequestException('Nobody is left to send to: everyone you chose is skipped');
    try {
      const b = await this.prisma.broadcast.create({
        data: {
          requestId: d.requestId, contentHash: hashOf(content), createdBy: admin.email,
          subjectEn: content.en?.subject, bodyEn: content.en?.body, subjectAr: content.ar?.subject, bodyAr: content.ar?.body,
          recipients: { createMany: { data: people.map((p) => ({ ...p, token: randomBytes(24).toString('base64url') })) } },
        },
        select: { id: true },
      });
      this.log.warn(`${admin.email} is emailing ${people.length} people (${b.id})`);
      void this.pump();
      return b;
    } catch (e) {
      // The same request arrived twice at the same moment: the other one is already sending
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const twin = await this.prisma.broadcast.findUnique({ where: { requestId: d.requestId }, select: { id: true } });
        if (twin) return twin;
      }
      throw e;
    }
  }

  async list() {
    const rows = await this.prisma.broadcast.findMany({ orderBy: { createdAt: 'desc' }, take: 30, select: { id: true, subjectEn: true, subjectAr: true, createdBy: true, createdAt: true } });
    const counts = await this.prisma.broadcastRecipient.groupBy({ by: ['broadcastId', 'status'], where: { broadcastId: { in: rows.map((r) => r.id) } }, _count: true });
    const n = (id: string, ...s: string[]) => counts.filter((c) => c.broadcastId === id && s.includes(c.status)).reduce((a, c) => a + c._count, 0);
    return { ready: this.ready, items: rows.map((r) => ({ ...r, waiting: n(r.id, 'PENDING', 'SENDING'), sent: n(r.id, 'SENT'), failed: n(r.id, 'FAILED'), stopped: n(r.id, 'STOPPED') })) };
  }

  async one(id: string) {
    const b = await this.prisma.broadcast.findUnique({
      where: { id },
      select: { id: true, subjectEn: true, bodyEn: true, subjectAr: true, bodyAr: true, recipients: { orderBy: { name: 'asc' }, select: { id: true, name: true, email: true, lang: true, status: true, error: true, updatedAt: true } } },
    });
    if (!b) throw new NotFoundException('Email not found');
    return b;
  }

  async stop(id: string) {
    const { count } = await this.prisma.broadcastRecipient.updateMany({ where: { broadcastId: id, status: 'PENDING' }, data: { status: 'STOPPED' } });
    return { stopped: count };
  }

  async retry(id: string) {
    this.mustBeReady();
    const { count } = await this.prisma.broadcastRecipient.updateMany({ where: { broadcastId: id, status: 'FAILED' }, data: { status: 'PENDING', error: null } });
    if (!count) throw new ConflictException('There is nothing to try again');
    void this.pump();
    return { retrying: count };
  }

  async byToken(token: string) {
    const r = await this.prisma.broadcastRecipient.findUnique({ where: { token }, select: { email: true, lang: true } });
    if (!r) throw new NotFoundException('This link is not valid');
    return r;
  }
  async optOut(token: string) {
    const { email } = await this.byToken(token);
    await this.prisma.emailOptOut.upsert({ where: { emailHash: emailHash(email) }, create: { emailHash: emailHash(email) }, update: {} });
  }
  isOut(email: string) { return this.prisma.emailOptOut.findUnique({ where: { emailHash: emailHash(email) } }).then((r) => !!r); }

  private mustBeReady() {
    if (!this.ready) throw new ServiceUnavailableException('Email is not set up on the server yet (RESEND_API_KEY and MAIL_FROM)');
  }

  /** Sends whatever is waiting. A server without email settings (a developer's computer) never touches the queue. */
  async pump() {
    if (this.running || !this.ready) return;
    this.running = true;
    try {
      // Unknown whether these went out, so an admin decides: "Try again" is safe for 24 hours because of the idempotency key
      await this.prisma.broadcastRecipient.updateMany({ where: { status: 'SENDING', updatedAt: { lt: new Date(Date.now() - STUCK) } }, data: { status: 'FAILED', error: 'The server restarted while sending this one' } });
      while (!this.stopping) {
        const next = await this.prisma.broadcastRecipient.findFirst({ where: { status: 'PENDING' }, orderBy: [{ broadcast: { createdAt: 'asc' } }, { id: 'asc' }], include: { broadcast: true, user: { select: { emailNotifications: true } } } });
        if (!next) break;
        const { count } = await this.prisma.broadcastRecipient.updateMany({ where: { id: next.id, status: 'PENDING' }, data: { status: 'SENDING' } });
        if (!count) continue; // another server took it, or it was just stopped
        // They may have unsubscribed since Send was pressed
        if (next.user?.emailNotifications === false || (await this.isOut(next.email))) {
          await this.mark(next.id, 'STOPPED', 'Turned emails off');
          continue;
        }
        const b = next.broadcast;
        const content: Content = { en: b.subjectEn && b.bodyEn ? { subject: b.subjectEn, body: b.bodyEn } : null, ar: b.subjectAr && b.bodyAr ? { subject: b.subjectAr, body: b.bodyAr } : null };
        const mail = this.render(content, { lang: asLang(next.lang), name: next.name }, next.token);
        const opts = { idempotencyKey: `broadcast-${next.id}`, headers: { 'List-Unsubscribe': `<${this.web}/api/unsubscribe/${next.token}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } };
        let r = await this.mail.trySend(next.email, mail, opts);
        if (r.status === 429 && !/quota/i.test(r.error ?? '')) {
          await new Promise((ok) => setTimeout(ok, 2000)); // too fast: wait and try once more
          r = await this.mail.trySend(next.email, mail, opts);
        }
        await this.mark(next.id, r.ok ? 'SENT' : 'FAILED', r.ok ? null : /quota/i.test(r.error ?? '') ? 'The daily or monthly email limit was reached' : (r.error ?? 'Unknown error').slice(0, 300));
        await new Promise((ok) => setTimeout(ok, 600)); // leaves room for receipts and password emails
      }
    } catch (e) {
      this.log.error(`Sending stopped: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
  }
  private mark(id: string, status: string, error: string | null) { return this.prisma.broadcastRecipient.updateMany({ where: { id }, data: { status, error } }); }
}

@Roles(Role.ADMIN)
@Controller('admin/broadcasts')
class AdminBroadcastsController {
  constructor(private prisma: PrismaService, private broadcasts: BroadcastsService) {}

  @Get() list() { return this.broadcasts.list(); }

  /** Ids of everyone the Leads page filters match, not only the page on screen. */
  @Get('people')
  async people(@Query('role') role?: string, @Query('q') q?: string, @Query('enrolled') enrolled?: string) {
    const roles = (role ?? '').split(',').filter((r) => r === 'STUDENT' || r === 'PARENT').join(',') || 'STUDENT,PARENT';
    const rows = await this.prisma.user.findMany({ where: { AND: [peopleWhere({ role: roles, q, enrolled }), { deletedAt: null }] }, select: { id: true }, orderBy: { createdAt: 'desc' }, take: 2000 });
    return { ids: rows.map((r) => r.id) };
  }

  @Post('preview') @HttpCode(200) preview(@Body() dto: AudienceDto) { return this.broadcasts.preview(dto); }
  @Throttle({ default: { limit: 6, ttl: MIN } })
  @Post('test') @HttpCode(200) test(@CurrentUser() u: AuthUser, @Body() dto: ContentDto) { return this.broadcasts.test(u, dto); }
  @Post() send(@CurrentUser() u: AuthUser, @Body() dto: SendDto) { return this.broadcasts.send(u, dto); }
  @Get(':id') one(@Param('id') id: string) { return this.broadcasts.one(id); }
  @Post(':id/stop') @HttpCode(200) stop(@Param('id') id: string) { return this.broadcasts.stop(id); }
  @Post(':id/retry') @HttpCode(200) retry(@Param('id') id: string) { return this.broadcasts.retry(id); }
}

/** The link at the bottom of a bulk email. Opening it changes nothing (mail scanners open links); the button, or the mail app's own unsubscribe, posts. */
@Public()
@Controller('unsubscribe')
class UnsubscribeController {
  constructor(private broadcasts: BroadcastsService) {}

  @Get(':token')
  async show(@Param('token') token: string) {
    const { email, lang } = await this.broadcasts.byToken(token);
    return { email: email.replace(/^(.{1,2})[^@]*/, '$1***'), lang, done: await this.broadcasts.isOut(email) };
  }

  @Post(':token') @HttpCode(200)
  async stop(@Param('token') token: string) {
    await this.broadcasts.optOut(token);
    return { ok: true };
  }
}

@Module({ controllers: [AdminBroadcastsController, UnsubscribeController], providers: [BroadcastsService] })
export class BroadcastsModule {}
