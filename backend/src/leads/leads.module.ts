import { Body, Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ArrayMaxSize, IsArray, IsEmail, IsEnum, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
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

  /** What the WhatsApp queue needs to know about the ticked people. "id" is u:... for an account and l:... for a quiz lead. */
  @Post('contacts') @HttpCode(200)
  async contacts(@Body() dto: ContactsDto) {
    const packages = { some: {} };
    const [users, enrolled, leads] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: dto.userIds }, role: { in: [Role.STUDENT, Role.PARENT] }, deletedAt: null }, select: { id: true, name: true, phone: true, track: true, role: true, language: true }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] }),
      this.prisma.user.findMany({ where: { id: { in: dto.userIds }, OR: [{ enrollments: packages }, { children: { some: { enrollments: packages } } }] }, select: { id: true } }),
      this.prisma.lead.findMany({ where: { id: { in: dto.leadIds } }, select: { id: true, name: true, phone: true, track: true, whoFor: true, level: true, lang: true }, orderBy: { createdAt: 'desc' } }),
    ]);
    const has = new Set(enrolled.map((e) => e.id));
    return [
      ...leads.map((l) => ({ ...l, id: `l:${l.id}`, account: false, enrolled: false })),
      ...users.map((u) => ({ id: `u:${u.id}`, name: u.name, phone: u.phone, track: u.track, whoFor: u.role === Role.PARENT ? 'parent' : 'student', level: null, lang: u.language === 'ar' ? 'ar' : 'en', account: true, enrolled: has.has(u.id) })),
    ];
  }
}

@Module({ controllers: [LeadsController, AdminLeadsController] })
export class LeadsModule {}
