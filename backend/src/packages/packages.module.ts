import { BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Module, NotFoundException, Param, Patch, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { PartialType } from '@nestjs/mapped-types';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, MaxLength, Min, MinLength } from 'class-validator';
import { Role, Track } from '@prisma/client';
import { randomBytes } from 'crypto';
import { CacheService } from '../common/cache.service';
import { PrismaService, StorageService } from '../common/infra.module';
import { Public, Roles } from '../common/decorators';

class CreatePackageDto {
  @IsString() @MinLength(2) name!: string;
  @IsEnum(Track) track!: Track;
  @IsString() description!: string;
  /** piasters */
  @IsInt() @Min(0) priceOneTime!: number;
  @IsOptional() @IsInt() @Min(0) priceMonthly?: number;
  @IsOptional() @IsBoolean() installmentsAllowed?: boolean;
  @IsOptional() @IsBoolean() isPublished?: boolean;
  /** Every lesson of the course has been added: certificates can be issued */
  @IsOptional() @IsBoolean() isComplete?: boolean;
  /** Storage key from a "thumbnail" upload; null removes the picture */
  @IsOptional() @IsString() @MaxLength(300) thumbnailKey?: string | null;
}
class UpdatePackageDto extends PartialType(CreatePackageDto) {}
class ListPackagesQueryDto {
  @IsOptional() @IsEnum(Track) track?: Track;
  @IsOptional() @IsString() all?: string;
}

/** The public address of a course's picture (the version changes when the picture does, so caches refresh) */
export const withThumb = <T extends { id: string; thumbnailKey: string | null }>(p: T) => {
  const { thumbnailKey, ...rest } = p;
  return { ...rest, thumbnail: thumbnailKey ? `/api/packages/${p.id}/thumbnail?v=${encodeURIComponent(thumbnailKey.slice(-16))}` : null };
};

const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + '-' + randomBytes(2).toString('hex');

@Controller('packages')
class PackagesController {
  constructor(private prisma: PrismaService, private cache: CacheService, private storage: StorageService) {}

  private checkKey(key?: string | null) {
    if (key && (!key.startsWith('thumbnail/') || key.includes('..'))) throw new BadRequestException('Invalid picture');
  }

  @Public()
  @Get()
  list(@Query() { track, all }: ListPackagesQueryDto) {
    return this.cache.wrap(`pkg:list:${track ?? ''}:${all ? 1 : 0}`, 60, () =>
      this.prisma.package.findMany({
        where: { ...(track ? { track } : {}), ...(all ? {} : { isPublished: true }) },
        include: { _count: { select: { sessions: true } } },
        orderBy: [{ track: 'asc' }, { priceOneTime: 'asc' }],
      }).then((l) => l.map(withThumb)),
    );
  }

  /** The admin's list: hidden courses too, with how many students each has. That number is never public. */
  @Roles(Role.ADMIN)
  @Get('manage/all')
  async manage() {
    const list = await this.prisma.package.findMany({
      include: { _count: { select: { sessions: true, enrollments: true } } },
      orderBy: [{ track: 'asc' }, { priceOneTime: 'asc' }],
    });
    return list.map(withThumb);
  }

  /**
   * One package for its public page: description and the session list. The first session is the free trial
   * (`trialSessionId`, only when it has a recording); every other session is shown locked. Sessions that
   * belong to a class group are not listed, except for a package that has nothing but groups (then the oldest group's).
   */
  @Public()
  @Get(':idOrSlug')
  async one(@Param('idOrSlug') key: string) {
    const pkg = await this.cache.wrap(`pkg:one:${key}`, 60, async () => {
      const p = await this.prisma.package.findFirst({ where: { OR: [{ id: key }, { slug: key }] } });
      if (!p) return null;
      const pick = { id: true, order: true, title: true, type: true, startsAt: true, durationMin: true, videoKey: true, youtubeId: true } as const;
      let sessions = await this.prisma.session.findMany({ where: { packageId: p.id, groupId: null }, orderBy: { order: 'asc' }, select: pick });
      if (!sessions.length) {
        const g = await this.prisma.packageGroup.findFirst({ where: { packageId: p.id }, orderBy: { createdAt: 'asc' }, select: { id: true } });
        if (g) sessions = await this.prisma.session.findMany({ where: { packageId: p.id, groupId: g.id }, orderBy: { order: 'asc' }, select: pick });
      }
      const trialSessionId = sessions[0] && (sessions[0].videoKey || sessions[0].youtubeId) ? sessions[0].id : null;
      return { ...p, trialSessionId, sessions: sessions.map(({ videoKey, youtubeId, ...s }) => s) };
    });
    if (!pkg) throw new NotFoundException('Package not found');
    return withThumb(pkg);
  }

  /** The picture itself: a short redirect to a signed storage link. Public, like the shop;
   *  hidden courses too, because an <img> tag sends no login and the admin page needs to show them. */
  @Public()
  @Get(':id/thumbnail')
  async thumbnail(@Param('id') id: string, @Res() res: Response) {
    const p = await this.prisma.package.findUnique({ where: { id }, select: { thumbnailKey: true } });
    if (!p?.thumbnailKey) throw new NotFoundException();
    res.setHeader('Cache-Control', 'public, max-age=600');
    return res.redirect(302, await this.storage.downloadUrl(p.thumbnailKey));
  }

  @Roles(Role.ADMIN)
  @Post()
  async create(@Body() dto: CreatePackageDto) {
    this.checkKey(dto.thumbnailKey);
    const created = await this.prisma.package.create({ data: { ...dto, slug: slugify(dto.name) } });
    await this.cache.delPrefix('pkg:');
    return withThumb(created);
  }

  @Roles(Role.ADMIN)
  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: UpdatePackageDto) {
    this.checkKey(dto.thumbnailKey);
    const before = dto.thumbnailKey === undefined ? null : await this.prisma.package.findUnique({ where: { id }, select: { thumbnailKey: true } });
    const updated = await this.prisma.package.update({ where: { id }, data: dto });
    await this.cache.delPrefix('pkg:');
    if (before?.thumbnailKey && before.thumbnailKey !== dto.thumbnailKey) await this.storage.remove(before.thumbnailKey).catch(() => null);
    return withThumb(updated);
  }

  /** Permanent delete, only for a course nobody has bought. Otherwise hide it so students keep access. */
  @Roles(Role.ADMIN)
  @Delete(':id') @HttpCode(200)
  async remove(@Param('id') id: string) {
    const pkg = await this.prisma.package.findUnique({ where: { id }, select: { id: true, thumbnailKey: true, _count: { select: { enrollments: true, payments: true } } } });
    if (!pkg) throw new NotFoundException('Package not found');
    if (pkg._count.enrollments || pkg._count.payments)
      throw new ConflictException(`This course has ${pkg._count.enrollments} student(s) and ${pkg._count.payments} payment(s). Hide it from the shop instead of deleting it`);
    await this.prisma.package.delete({ where: { id } });
    if (pkg.thumbnailKey) await this.storage.remove(pkg.thumbnailKey).catch(() => null);
    await this.cache.delPrefix('pkg:');
    return { ok: true };
  }
}

@Module({ controllers: [PackagesController] })
export class PackagesModule {}
