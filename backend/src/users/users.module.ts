import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Logger, Module, NotFoundException, Param, Patch, Post, Query } from '@nestjs/common';
import { IsEmail, IsEnum, IsOptional, IsString, Matches, MinLength } from 'class-validator';
import { Prisma, Role, Track, Grade } from '@prisma/client';
import * as argon2 from 'argon2';
import { PrismaService, StorageService, UserStateService } from '../common/infra.module';
import { avatarSrc } from '../common/avatar';
import { EG_MOBILE, EG_MOBILE_OR_EMPTY, PHONE2_MESSAGE } from '../auth/dto';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';

class CreateUserDto {
  @IsString() @MinLength(2) name!: string;
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
  @IsEnum(Role) role!: Role;
  @IsOptional() @IsEnum(Track) track?: Track;
}
class UpdateUserDto {
  @IsOptional() @IsString() @MinLength(2) name?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @Matches(EG_MOBILE, { message: 'Enter an Egyptian mobile number like 01012345678' }) phone?: string;
  /** Students only, optional. Empty removes it */
  @IsOptional() @Matches(EG_MOBILE_OR_EMPTY, { message: PHONE2_MESSAGE }) phone2?: string;
  @IsOptional() @IsEnum(Track) track?: Track;
  /** Admin-set new password (the user is logged out everywhere) */
  @IsOptional() @IsString() @MinLength(8) newPassword?: string;
}
class ChangeRoleDto {
  @IsEnum(Role) role!: Role;
}

const select = {
  id: true, name: true, email: true, phone: true, phone2: true, parentPhone: true, role: true, track: true, grade: true, createdAt: true, avatarKey: true, avatarUrl: true,
  _count: { select: { enrollments: true } },
};
const shape = <T extends { id: string; avatarKey: string | null; avatarUrl: string | null }>(u: T) => {
  const { avatarKey, avatarUrl, ...rest } = u;
  return { ...rest, avatar: avatarSrc({ id: u.id, avatarKey, avatarUrl }) };
};

type PeopleFilter = { role?: string; q?: string; track?: string; grade?: string; packageId?: string; enrolled?: string };
/** The people an admin list shows for these filters. Also used by bulk email, so "select everyone who matches" means exactly the list on screen. */
export function peopleWhere({ role, q, track, grade, packageId, enrolled }: PeopleFilter): Prisma.UserWhereInput {
  // role may be a list ("STUDENT,PARENT"). A parent counts as enrolled when one of their children is.
  const roles = (role ?? '').split(',').filter((r): r is Role => r in Role);
  const has = { OR: [{ enrollments: { some: {} } }, { children: { some: { enrollments: { some: {} } } } }] };
  return {
    ...(roles.length ? { role: { in: roles } } : {}),
    ...(q ? { OR: [{ name: { contains: q, mode: 'insensitive' as const } }, { email: { contains: q, mode: 'insensitive' as const } }, { phone: { contains: q } }, { phone2: { contains: q } }] } : {}),
    ...(track && track in Track ? { track: track as Track } : {}),
    ...(grade && grade in Grade ? { grade: grade as Grade } : {}),
    AND: [
      ...(packageId ? [{ enrollments: { some: { packageId } } }] : []),
      ...(!packageId && enrolled === 'yes' ? [has] : !packageId && enrolled === 'no' ? [{ NOT: has }] : []),
    ],
  };
}

@Roles(Role.ADMIN)
@Controller('users')
class UsersController {
  private log = new Logger('Admin');
  constructor(private prisma: PrismaService, private storage: StorageService, private userState: UserStateService) {}

  @Get()
  async list(
    @Query('role') role?: string, @Query('q') q?: string, @Query('page') pageRaw?: string, @Query('pageSize') sizeRaw?: string,
    @Query('track') track?: string, @Query('grade') grade?: string, @Query('packageId') packageId?: string, @Query('enrolled') enrolled?: string,
  ) {
    const where = peopleWhere({ role, q, track, grade, packageId, enrolled });
    // Without ?page the old behaviour stays (a plain list, used by the session forms to pick a teacher)
    if (pageRaw === undefined) return (await this.prisma.user.findMany({ where, select, orderBy: { createdAt: 'desc' }, take: 200 })).map(shape);
    const pageSize = Math.min(Math.max(parseInt(sizeRaw ?? '10', 10) || 10, 1), 100);
    const total = await this.prisma.user.count({ where });
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(Math.max(parseInt(pageRaw, 10) || 1, 1), pages);
    const rows = await this.prisma.user.findMany({ where, select: { ...select, language: true, children: { select: { enrollments: { select: { package: { select: { name: true } } } } } }, enrollments: { select: { package: { select: { name: true } }, group: { select: { name: true } } } } }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * pageSize, take: pageSize });
    return { items: rows.map(shape), total, page, pages, pageSize };
  }

  @Post()
  async create(@CurrentUser() admin: AuthUser, @Body() dto: CreateUserDto) {
    if (dto.role === Role.ADMIN) new Logger('Admin').warn(`${admin.email} is creating an admin account for ${dto.email}`);
    const email = dto.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) throw new ConflictException('Email already in use');
    return shape(await this.prisma.user.create({
      data: { name: dto.name, email, role: dto.role, track: dto.track, passwordHash: await argon2.hash(dto.password) },
      select,
    }));
  }

  /** Clearing the refresh token forces a fresh login so the new role takes effect. */
  @Patch(':id/role')
  async changeRole(@CurrentUser() admin: AuthUser, @Param('id') id: string, @Body() dto: ChangeRoleDto) {
    if (id === admin.id && dto.role !== Role.ADMIN) throw new BadRequestException("You can't remove your own admin access. Ask another admin to do it");
    const target = await this.prisma.user.findUnique({ where: { id }, select: { role: true, email: true } });
    if (target?.role === Role.ADMIN && dto.role !== Role.ADMIN && (await this.prisma.user.count({ where: { role: Role.ADMIN } })) <= 1)
      throw new BadRequestException('There must always be at least one admin');
    this.log.warn(`${admin.email} changed ${target?.email} (${id}) from ${target?.role} to ${dto.role}`);
    const updated = await this.prisma.user.update({ where: { id }, data: { role: dto.role, refreshTokenHash: null }, select });
    await this.userState.forget(id);
    return shape(updated);
  }

  /** Edit a user's details. Changing the password (or email) logs them out everywhere. */
  @Patch(':id')
  async update(@CurrentUser() admin: AuthUser, @Param('id') id: string, @Body() dto: UpdateUserDto) {
    const target = await this.prisma.user.findUnique({ where: { id }, select: { email: true, role: true, phone: true, phone2: true } });
    if (!target) throw new NotFoundException('User not found');
    if (dto.phone2 && target.role !== Role.STUDENT) throw new BadRequestException('Only student accounts have a second mobile');
    const phone2 = dto.phone2 === undefined ? target.phone2 : dto.phone2 || null;
    if (phone2 && phone2 === (dto.phone ?? target.phone)) throw new BadRequestException('The second mobile must be different from the first one');
    const email = dto.email?.toLowerCase();
    if (email && email !== target.email && (await this.prisma.user.findUnique({ where: { email } }))) throw new ConflictException('Email already in use');
    const { newPassword, email: _e, ...rest } = dto;
    const forceLogout = !!newPassword || (!!email && email !== target.email);
    this.log.warn(`${admin.email} edited ${target.email} (${id}): ${Object.keys(dto).join(', ')}`);
    return shape(
      await this.prisma.user.update({
        where: { id },
        data: { ...rest, phone2, ...(email ? { email } : {}), ...(newPassword ? { passwordHash: await argon2.hash(newPassword) } : {}), ...(forceLogout ? { refreshTokenHash: null } : {}) },
        select,
      }),
    );
  }

  /**
   * Permanently deletes a user and their learning data (enrollments, progress, submissions, quiz attempts).
   * Users with payment records can't be deleted, because those records must be kept for accounting.
   */
  @Delete(':id') @HttpCode(200)
  async remove(@CurrentUser() admin: AuthUser, @Param('id') id: string) {
    if (id === admin.id) throw new BadRequestException("You can't delete your own account");
    const target = await this.prisma.user.findUnique({ where: { id }, select: { email: true, role: true, avatarKey: true } });
    if (!target) throw new NotFoundException('User not found');
    if (target.role === Role.ADMIN && (await this.prisma.user.count({ where: { role: Role.ADMIN } })) <= 1) throw new BadRequestException('There must always be at least one admin');
    const payments = await this.prisma.payment.count({ where: { OR: [{ payerId: id }, { studentId: id }] } });
    if (payments) throw new ConflictException(`${target.email} has ${payments} payment record(s), which must be kept. Change their role or edit them instead of deleting`);
    await this.prisma.$transaction([
      this.prisma.session.updateMany({ where: { instructorId: id }, data: { instructorId: null } }),
      this.prisma.user.updateMany({ where: { parentId: id }, data: { parentId: null } }),
      this.prisma.user.delete({ where: { id } }),
    ]);
    await this.userState.forget(id);
    if (target.avatarKey) await this.storage.remove(target.avatarKey);
    this.log.warn(`${admin.email} DELETED ${target.email} (${id}, ${target.role})`);
    return { ok: true };
  }
}

@Module({ controllers: [UsersController] })
export class UsersModule {}
