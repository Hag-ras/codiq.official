import { Body, Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsEnum, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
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

  /** People who created an account but have not enrolled in anything yet: warm leads too. */
  @Get('signups')
  signups() {
    return this.prisma.user.findMany({
      where: { role: { in: [Role.STUDENT, Role.PARENT] }, deletedAt: null, enrollments: { none: {} }, createdAt: { gte: new Date(Date.now() - 90 * 86_400_000) } },
      orderBy: { createdAt: 'desc' }, take: 500,
      select: { id: true, name: true, email: true, phone: true, role: true, track: true, grade: true, language: true, createdAt: true },
    });
  }
}

@Module({ controllers: [LeadsController, AdminLeadsController] })
export class LeadsModule {}
