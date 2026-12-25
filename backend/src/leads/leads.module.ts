import { Body, Controller, Get, HttpCode, Module, NotFoundException, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsEnum, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { Role, Track } from '@prisma/client';
import { PrismaService } from '../common/infra.module';
import { Public, Roles } from '../common/decorators';

class CreateLeadDto {
  @IsIn(['level_quiz', 'free_class']) kind!: string;
  @IsString() @MinLength(2) @MaxLength(80) name!: string;
  @Matches(/^\+?[0-9][0-9\s-]{7,17}$/, { message: 'Enter a valid mobile number' }) phone!: string;
  @IsOptional() @IsEmail() @MaxLength(120) email?: string;
  @IsOptional() @IsEnum(Track) track?: Track;
  @IsOptional() @IsIn(['student', 'parent']) whoFor?: string;
  @IsOptional() @IsInt() @Min(0) @Max(20) score?: number;
  @IsOptional() @IsIn(['starting', 'building', 'ready']) level?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
  @IsOptional() @IsIn(['en', 'ar']) lang?: string;
  /** Honeypot: real visitors never see or fill this field. */
  @IsOptional() @IsString() website?: string;
}

class ContactsDto {
  @IsArray() @ArrayMaxSize(2000) @IsString({ each: true }) userIds!: string[];
  @IsArray() @ArrayMaxSize(2000) @IsString({ each: true }) leadIds!: string[];
}

class NoWhatsAppDto {
  /** u:... for an account, l:... for a quiz lead */
  @Matches(/^[ul]:.+$/) id!: string;
  @IsBoolean() on!: boolean;
}

/** 01012345678, +201012345678 and 00201012345678 are one number. Same rule as waNumber in the website. */
const waNumber = (phone: string) => {
  const d = phone.replace(/\D/g, '');
  return d.startsWith('00') ? d.slice(2) : d.startsWith('0') ? `20${d.slice(1)}` : d;
};

/** Anyone can leave their details: the level quiz result and the free first class request. */
@Controller('leads')
class LeadsController {
  constructor(private prisma: PrismaService) {}

  @Public()
  @Throttle({ default: { limit: 6, ttl: 60_000 } })
  @Post() @HttpCode(204)
  async create(@Body() dto: CreateLeadDto) {
    if (dto.website) return; // a bot filled the hidden field: pretend it worked
    const { website: _website, ...data } = dto;
    await this.prisma.lead.create({ data: { ...data, name: data.name.trim(), phone: data.phone.replace(/\s+/g, ''), email: data.email?.trim().toLowerCase() || null } });
  }
}

@Roles(Role.ADMIN)
@Controller('admin/leads')
class AdminLeadsController {
  constructor(private prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.lead.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 });
  }

  /** Everyone who asked us not to message them on WhatsApp, with all their numbers. */
  private async marked() {
    const noWhatsAppAt = { not: null };
    const [users, leads] = await Promise.all([
      this.prisma.user.findMany({ where: { noWhatsAppAt, deletedAt: null }, select: { id: true, phone: true, phone2: true } }),
      this.prisma.lead.findMany({ where: { noWhatsAppAt }, select: { id: true, phone: true } }),
    ]);
    const numbers = (...p: (string | null)[]) => p.flatMap((x) => (x ? [waNumber(x)] : []));
    return [...users.map((u) => ({ id: `u:${u.id}`, numbers: numbers(u.phone, u.phone2) })), ...leads.map((l) => ({ id: `l:${l.id}`, numbers: numbers(l.phone) }))];
  }

  @Get('no-whatsapp')
  async noWhatsApp() {
    const m = await this.marked();
    return { ids: m.map((x) => x.id), numbers: [...new Set(m.flatMap((x) => x.numbers))] };
  }

  /** Removing the mark also removes it from anyone else marked with the same number, otherwise it would still apply. */
  @Post('no-whatsapp') @HttpCode(204)
  async setNoWhatsApp(@Body() { id: key, on }: NoWhatsAppDto) {
    const id = key.slice(2);
    const who = key.startsWith('u:')
      ? await this.prisma.user.findFirst({ where: { id, role: { in: [Role.STUDENT, Role.PARENT] }, deletedAt: null }, select: { phone: true, phone2: true } })
      : await this.prisma.lead.findUnique({ where: { id }, select: { phone: true } });
    if (!who) throw new NotFoundException('This person was not found');
    const phone = who.phone && waNumber(who.phone);
    const keys = on ? [key] : [key, ...(await this.marked()).filter((m) => phone && m.numbers.includes(phone)).map((m) => m.id)];
    const of = (p: string) => ({ id: { in: keys.filter((k) => k.startsWith(p)).map((k) => k.slice(2)) } });
    const data = { noWhatsAppAt: on ? new Date() : null };
    await this.prisma.$transaction([this.prisma.user.updateMany({ where: of('u:'), data }), this.prisma.lead.updateMany({ where: of('l:'), data })]);
  }

  /** What the WhatsApp queue needs to know about the ticked people. "id" is u:... for an account and l:... for a quiz lead. Someone who asked us to stop comes back without a number, so no chat can be opened. */
  @Post('contacts') @HttpCode(200)
  async contacts(@Body() dto: ContactsDto) {
    const packages = { some: {} };
    const [users, enrolled, leads, marked] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: dto.userIds }, role: { in: [Role.STUDENT, Role.PARENT] }, deletedAt: null }, select: { id: true, name: true, phone: true, track: true, role: true, language: true }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
      this.prisma.user.findMany({ where: { id: { in: dto.userIds }, OR: [{ enrollments: packages }, { children: { some: { enrollments: packages } } }] }, select: { id: true } }),
      this.prisma.lead.findMany({ where: { id: { in: dto.leadIds } }, select: { id: true, name: true, phone: true, track: true, whoFor: true, level: true, lang: true }, orderBy: { createdAt: 'desc' } }),
      this.marked(),
    ]);
    const ids = new Set(marked.map((m) => m.id));
    const numbers = new Set(marked.flatMap((m) => m.numbers));
    const has = new Set(enrolled.map((e) => e.id));
    const all = [
      ...leads.map((l) => ({ ...l, id: `l:${l.id}`, account: false, enrolled: false })),
      ...users.map((u) => ({ id: `u:${u.id}`, name: u.name, phone: u.phone, track: u.track, whoFor: u.role === Role.PARENT ? 'parent' : 'student', level: null, lang: u.language === 'ar' ? 'ar' : 'en', account: true, enrolled: has.has(u.id) })),
    ];
    return all.map((c) => (ids.has(c.id) || (c.phone && numbers.has(waNumber(c.phone))) ? { ...c, phone: null, noWhatsApp: true } : { ...c, noWhatsApp: false }));
  }
}

@Module({ controllers: [LeadsController, AdminLeadsController] })
export class LeadsModule {}
