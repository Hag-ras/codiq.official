import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Injectable, Module, NotFoundException, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsEnum, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { Prisma, Role, SessionType } from '@prisma/client';
import { CacheService } from '../common/cache.service';
import { hostInClass, isLiveNow } from '../common/live-now';
import { submissionFiles } from '../common/submission-files';
import { assignmentFiles } from '../common/assignment-files';
import { AccessService, activeEnrollment, PrismaService, StorageService } from '../common/infra.module';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { isPresentation, SlidesService } from '../common/slides.service';
import { NotificationsService } from '../notifications/notifications.module';
import { CertificatesModule, CertificatesService } from '../certificates/certificates.module';

/** Accepts watch, youtu.be, embed, shorts and live links (or a bare 11 character id) and returns the video id. */
export function parseYoutubeId(input: string): string | null {
  const v = input.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
  try {
    const u = new URL(v);
    const host = u.hostname.replace(/^www\.|^m\./, '');
    let id: string | null = null;
    if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
    else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = u.searchParams.get('v') ?? /^\/(?:embed|shorts|live|v)\/([^/?]+)/.exec(u.pathname)?.[1] ?? null;
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

/** A recording's file and its smaller copies (480p, 360p), which sit next to it under the same name */
const withSizes = (key: string) => (key.endsWith('.mp4') ? [key, ...[480, 360].map((h) => `${key.replace(/(\.\d{3,4}p)?\.mp4$/, '')}.${h}p.mp4`)] : [key]);

class RenamePartDto {
  @IsString() @MinLength(1) @MaxLength(60) label!: string;
}

class MaterialDto {
  @IsString() name!: string;
  @IsString() fileKey!: string;
  @IsInt() sizeBytes!: number;
  @IsString() mimeType!: string;
}
class AssignmentFileDto {
  @IsString() key!: string;
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
}
class AssignmentDto {
  /** Every attached file, including the ones kept from last time. Left out: the files stay as they are */
  @IsOptional() @IsArray() @ArrayMaxSize(5) @ValidateNested({ each: true }) @Type(() => AssignmentFileDto) files?: AssignmentFileDto[];
  @IsString() @MinLength(2) title!: string;
  @IsString() brief!: string;
  @IsOptional() @IsDateString() dueAt?: string;
  @IsOptional() @IsInt() @Min(1) maxScore?: number;
}
class QuestionDto {
  @IsString() @MinLength(1) text!: string;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(6) @IsString({ each: true }) options!: string[];
  @IsInt() @Min(0) correctIndex!: number;
}
class QuizDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsInt() @Min(0) @Max(100) passScore?: number;
  @IsArray() @ValidateNested({ each: true }) @Type(() => QuestionDto) questions!: QuestionDto[];
}
export class CreateSessionDto {
  @IsString() packageId!: string;
  /** Put the session in one class group of the package (omit for a session shared by every group) */
  @IsOptional() @IsString() groupId?: string;
  @IsString() @MinLength(2) title!: string;
  @IsOptional() @IsString() description?: string;
  @IsEnum(SessionType) type!: SessionType;
  @IsOptional() @IsDateString() startsAt?: string;
  @IsOptional() @IsInt() @Min(5) durationMin?: number;
  @IsOptional() @IsString() instructorId?: string;
  @IsOptional() @IsString() videoKey?: string;
  /** A YouTube link (unlisted is best). Used instead of an uploaded video. */
  @IsOptional() @IsString() youtubeUrl?: string;
  @IsOptional() @IsInt() @Min(1) order?: number;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => MaterialDto) materials?: MaterialDto[];
  @IsOptional() @ValidateNested() @Type(() => AssignmentDto) assignment?: AssignmentDto;
  @IsOptional() @ValidateNested() @Type(() => QuizDto) quiz?: QuizDto;
}
class UpdateSessionDto {
  @IsOptional() @IsString() title?: string;
  @IsOptional() @IsString() description?: string;
  @IsOptional() @IsDateString() startsAt?: string;
  @IsOptional() @IsInt() durationMin?: number;
  @IsOptional() @IsString() instructorId?: string;
  @IsOptional() @IsString() videoKey?: string;
  /** Empty string removes the YouTube video */
  @IsOptional() @IsString() youtubeUrl?: string;
}
class ProgressDto {
  @IsInt() @Min(0) watchedSeconds!: number;
  /** Where the video was left (so it resumes there). Defaults to watchedSeconds. */
  @IsOptional() @IsInt() @Min(0) positionSeconds?: number;
  @IsOptional() completed?: boolean;
}

class ResetSessionDto {
  /** A new date for a live class */
  @IsOptional() @IsDateString() startsAt?: string;
}

@Injectable()
export class SessionsService {
  constructor(private prisma: PrismaService, private access: AccessService, private storage: StorageService, private notify: NotificationsService, private certs: CertificatesService, private cache: CacheService, private slides: SlidesService) {}

  private summary(s: any, now = new Date()) {
    return {
      id: s.id, order: s.order, title: s.title, type: s.type, startsAt: s.startsAt, durationMin: s.durationMin,
      packageId: s.packageId, packageName: s.package?.name, groupId: s.groupId ?? null, instructorName: s.instructor?.name ?? null,
      hasRecording: !!s.videoKey || !!s.youtubeId,
      isLiveNow: isLiveNow(s, now),
      completed: s.progress?.[0]?.completed ?? false,
      dueAt: s.assignment?.dueAt ?? null,
      assignmentTitle: s.assignment?.title ?? null, maxScore: s.assignment?.maxScore ?? null,
      submission: s.assignment?.submissions?.[0] ?? null,
      quizScore: s.quiz?.attempts?.[0]?.score ?? null,
      pendingSubmissions: s.assignment?._count?.submissions ?? 0,
    };
  }

  async mine(user: AuthUser) {
    if (user.role === Role.STUDENT) {
      const enrollments = await this.prisma.enrollment.findMany({
        where: { userId: user.id, ...activeEnrollment() },
        include: { package: { select: { id: true, name: true, track: true } }, group: { select: { name: true } } },
      });
      const sessions = await this.prisma.session.findMany({
        // shared sessions, plus the sessions of the group the student was placed in
        where: { OR: enrollments.map((e) => ({ packageId: e.packageId, OR: [{ groupId: null }, ...(e.groupId ? [{ groupId: e.groupId }] : [])] })) },
        orderBy: [{ packageId: 'asc' }, { order: 'asc' }],
        include: {
          package: { select: { name: true } },
          instructor: { select: { name: true } },
          attendance: hostInClass(),
          progress: { where: { userId: user.id } },
          assignment: { select: { title: true, maxScore: true, dueAt: true, submissions: { where: { studentId: user.id }, select: { status: true, score: true, feedback: true, submittedAt: true } } } },
          quiz: { select: { attempts: { where: { studentId: user.id }, orderBy: { score: 'desc' }, take: 1, select: { score: true } } } },
        },
      });
      return {
        packages: enrollments.map((e) => ({ ...e.package, billing: e.billing, activeUntil: e.activeUntil, groupName: e.group?.name ?? null })),
        sessions: sessions.map((s) => this.summary(s)),
      };
    }
    const where: Prisma.SessionWhereInput = user.role === Role.INSTRUCTOR ? { instructorId: user.id } : {};
    const sessions = await this.prisma.session.findMany({
      where,
      orderBy: [{ startsAt: 'desc' }],
      include: {
        package: { select: { name: true } },
        instructor: { select: { name: true } },
        attendance: hostInClass(),
        assignment: { select: { title: true, maxScore: true, dueAt: true, _count: { select: { submissions: { where: { status: 'SUBMITTED' } } } } } },
      },
    });
    return { packages: [], sessions: sessions.map((s) => this.summary(s)) };
  }

  async detail(user: AuthUser, id: string) {
    const access = await this.access.assertSessionOrTrial(user, id);
    const trial = !!access.trial;
    const isStudent = user.role === Role.STUDENT;
    const s = await this.prisma.session.findUniqueOrThrow({
      where: { id },
      include: {
        package: { select: { id: true, name: true, track: true } },
        instructor: { select: { id: true, name: true } },
        attendance: hostInClass(),
        materials: { select: { id: true, name: true, sizeBytes: true, mimeType: true } },
        assignment: { include: { submissions: isStudent ? { where: { studentId: user.id } } : false } },
        quiz: {
          include: {
            questions: { orderBy: { order: 'asc' } },
            attempts: isStudent ? { where: { studentId: user.id }, orderBy: { createdAt: 'desc' }, take: 1 } : false,
          },
        },
      },
    });
    const mine = isStudent ? await this.prisma.sessionProgress.findUnique({ where: { userId_sessionId: { userId: user.id, sessionId: id } }, select: { positionSeconds: true } }) : null;
    const handedIn = (s.assignment as any)?.submissions?.[0];
    const attempted = !!(s.quiz as any)?.attempts?.length;
    const showAnswers = !isStudent || attempted;
    const locked = trial ? await this.prisma.session.count({ where: { packageId: s.packageId, id: { not: s.id }, OR: [{ groupId: null }, { groupId: s.groupId }] } }) : 0;
    return {
      ...this.summary(s),
      trial, lockedCount: locked,
      youtubeId: s.youtubeId ?? null,
      resumeAt: mine?.positionSeconds ?? 0,
      description: s.description,
      package: s.package,
      instructor: s.instructor,
      materials: trial ? [] : s.materials,
      assignment: !trial && s.assignment && {
        id: s.assignment.id, title: s.assignment.title, brief: s.assignment.brief, dueAt: s.assignment.dueAt, maxScore: s.assignment.maxScore,
        // Storage keys go to staff only: the editor sends them back to keep a file
        files: assignmentFiles(s.assignment).map(({ key, name, size }) => ({ name, size, ...(isStudent ? {} : { key }) })),
        mySubmission: handedIn ? { ...handedIn, files: submissionFiles(handedIn) } : null,
      },
      quiz: !trial && s.quiz && {
        id: s.quiz.id, title: s.quiz.title, passScore: s.quiz.passScore,
        lastAttempt: (s.quiz as any).attempts?.[0] ?? null,
        questions: s.quiz.questions.map((q) => ({ id: q.id, text: q.text, options: q.options, ...(showAnswers ? { correctIndex: q.correctIndex } : {}) })),
      },
    };
  }

  async create(dto: CreateSessionDto) {
    if (!(await this.prisma.package.findUnique({ where: { id: dto.packageId } }))) throw new NotFoundException('Package not found');
    const groupId = dto.groupId || null;
    if (groupId && !(await this.prisma.packageGroup.findFirst({ where: { id: groupId, packageId: dto.packageId } }))) throw new BadRequestException('That group is not in this package');
    if (dto.type === 'LIVE' && !dto.startsAt) throw new BadRequestException('Live sessions need a start time');
    let youtubeId: string | null = null;
    if (dto.youtubeUrl?.trim()) {
      youtubeId = parseYoutubeId(dto.youtubeUrl);
      if (!youtubeId) throw new BadRequestException('That does not look like a YouTube link');
    }
    dto.quiz?.questions.forEach((q, i) => {
      if (q.correctIndex >= q.options.length) throw new BadRequestException(`Question ${i + 1}: pick a correct answer`);
    });
    const order =
      dto.order ?? ((await this.prisma.session.aggregate({ where: { packageId: dto.packageId, groupId }, _max: { order: true } }))._max.order ?? 0) + 1;
    const created = await this.prisma.session.create({
      data: {
        packageId: dto.packageId, groupId, order, title: dto.title, description: dto.description, type: dto.type,
        startsAt: dto.startsAt ? new Date(dto.startsAt) : null, durationMin: dto.durationMin ?? 60,
        instructorId: dto.instructorId, videoKey: dto.videoKey, youtubeId,
        materials: dto.materials?.length ? { create: dto.materials } : undefined,
        assignment: dto.assignment
          ? { create: { ...dto.assignment, files: undefined, dueAt: dto.assignment.dueAt ? new Date(dto.assignment.dueAt) : null } }
          : undefined,
        quiz: dto.quiz?.questions.length
          ? {
              create: {
                title: dto.quiz.title ?? `${dto.title} quiz`,
                passScore: dto.quiz.passScore ?? 60,
                questions: { create: dto.quiz.questions.map((q, i) => ({ ...q, order: i + 1 })) },
              },
            }
          : undefined,
      },
      include: { assignment: { select: { id: true } } },
    });
    if (created.assignment) void this.notify.assignmentPosted(created.assignment.id).catch(() => null);
    await this.cache.delPrefix('pkg:');
    return created;
  }

  async update(user: AuthUser, id: string, dto: UpdateSessionDto) {
    await this.access.assertSessionAccess(user, id); // an instructor can only edit their own sessions
    // Who teaches a session is the admin's decision
    if (user.role !== Role.ADMIN) delete dto.instructorId;
    if (dto.videoKey && !dto.videoKey.startsWith('recording/')) throw new BadRequestException('Invalid video file');
    const { youtubeUrl, ...rest } = dto;
    let youtubeId: string | null | undefined;
    if (youtubeUrl !== undefined) {
      youtubeId = youtubeUrl.trim() ? parseYoutubeId(youtubeUrl) : null;
      if (youtubeUrl.trim() && !youtubeId) throw new BadRequestException('That does not look like a YouTube link');
    }
    const updated = await this.prisma.session.update({ where: { id }, data: { ...rest, ...(youtubeId !== undefined ? { youtubeId } : {}), startsAt: dto.startsAt ? new Date(dto.startsAt) : undefined } });
    await this.cache.delPrefix('pkg:');
    return updated;
  }

  async addMaterial(user: AuthUser, id: string, dto: MaterialDto) {
    await this.access.assertSessionAccess(user, id); // instructors only for their own sessions
    if (!dto.fileKey.startsWith('material/')) throw new BadRequestException('Invalid file'); // never point a material at someone else's upload
    await this.prisma.session.findUniqueOrThrow({ where: { id }, select: { id: true } }).catch(() => { throw new NotFoundException('Session not found'); });
    const material = await this.prisma.material.create({ data: { ...dto, sessionId: id } });
    // Convert in the background now, so the class does not wait for it later
    if (isPresentation(material.name)) void this.slides.url(material).catch(() => null);
    return material;
  }

  async removeMaterial(id: string, materialId: string) {
    const r = await this.prisma.material.deleteMany({ where: { id: materialId, sessionId: id } });
    if (!r.count) throw new NotFoundException('Material not found');
  }

  async saveAssignment(userId: string, id: string, dto: AssignmentDto) {
    const data = { title: dto.title, brief: dto.brief, dueAt: dto.dueAt ? new Date(dto.dueAt) : null, maxScore: dto.maxScore ?? 10 };
    const existed = await this.prisma.assignment.findUnique({ where: { sessionId: id }, select: { id: true, files: true } });
    const before = existed ? assignmentFiles(existed) : [];
    let files = before;
    if (dto.files) {
      files = await Promise.all(dto.files.map(async (f) => {
        const kept = before.find((b) => b.key === f.key);
        if (kept) return kept;
        // Only something this person has just uploaded, never someone else's file
        if (!f.key.startsWith(`material/${userId}/`) || f.key.includes('..')) throw new BadRequestException('Invalid file');
        const stored = await this.storage.head(f.key);
        if (!stored) throw new BadRequestException(`"${f.name}" did not finish uploading. Please attach it again`);
        return { key: f.key, name: f.name, size: stored.size };
      }));
    }
    const saved = await this.prisma.assignment.upsert({ where: { sessionId: id }, create: { sessionId: id, ...data, files: files as object[] }, update: { ...data, files: files as object[] } });
    for (const b of before) if (!files.some((f) => f.key === b.key)) void this.storage.remove(b.key);
    if (!existed) void this.notify.assignmentPosted(saved.id).catch(() => null); // parents hear about new assignments, not edits
    return saved;
  }

  async removeAssignment(id: string) {
    await this.prisma.assignment.deleteMany({ where: { sessionId: id } });
  }

  /** Replaces the quiz questions. Earlier attempts are kept, but their answers refer to the old question order. */
  async saveQuiz(id: string, dto: QuizDto) {
    const session = await this.prisma.session.findUnique({ where: { id }, select: { title: true } });
    if (!session) throw new NotFoundException('Session not found');
    if (!dto.questions.length) throw new BadRequestException('Add at least one question');
    dto.questions.forEach((q, i) => {
      if (q.correctIndex >= q.options.length) throw new BadRequestException(`Question ${i + 1}: pick a correct answer`);
    });
    return this.prisma.$transaction(async (tx) => {
      const quiz = await tx.quiz.upsert({
        where: { sessionId: id },
        create: { sessionId: id, title: dto.title || `${session.title} quiz`, passScore: dto.passScore ?? 60 },
        update: { ...(dto.title ? { title: dto.title } : {}), ...(dto.passScore !== undefined ? { passScore: dto.passScore } : {}) },
      });
      await tx.quizQuestion.deleteMany({ where: { quizId: quiz.id } });
      await tx.quizQuestion.createMany({ data: dto.questions.map((q, i) => ({ quizId: quiz.id, order: i + 1, text: q.text, options: q.options, correctIndex: q.correctIndex })) });
      return quiz;
    });
  }

  async removeQuiz(id: string) {
    await this.prisma.quiz.deleteMany({ where: { sessionId: id } });
  }

  async recordingUrl(user: AuthUser, id: string, partId?: string) {
    await this.access.assertSessionOrTrial(user, id); // the free first session plays for anyone signed in
    const s = await this.prisma.session.findUniqueOrThrow({ where: { id }, select: { videoKey: true, youtubeId: true, recordings: { orderBy: { position: 'asc' }, select: { id: true, label: true, key: true } } } });
    if (s.youtubeId) return { youtubeId: s.youtubeId };
    // A class recorded in parts: the player gets the list and plays the one asked for (the first by default)
    if (s.recordings.length) {
      const part = s.recordings.find((r) => r.id === partId) ?? s.recordings[0];
      return { url: await this.storage.videoUrl(part.key), qualities: await this.qualities(part.key), parts: s.recordings.map((r) => ({ id: r.id, label: r.label })), partId: part.id };
    }
    if (!s.videoKey) throw new NotFoundException('No recording yet');
    return { url: await this.storage.videoUrl(s.videoKey), qualities: await this.qualities(s.videoKey) };
  }

  /** Renames a part of a class recording. */
  async renamePart(user: AuthUser, id: string, partId: string, label: string) {
    await this.access.assertSessionAccess(user, id);
    const r = await this.prisma.sessionRecording.updateMany({ where: { id: partId, sessionId: id }, data: { label: label.trim() } });
    if (!r.count) throw new NotFoundException('Part not found');
  }

  /** Removes one part: its file goes, and the session's first-part pointer moves on if it was that one. */
  async deletePart(user: AuthUser, id: string, partId: string) {
    await this.access.assertSessionAccess(user, id);
    const part = await this.prisma.sessionRecording.findFirst({ where: { id: partId, sessionId: id } });
    if (!part) throw new NotFoundException('Part not found');
    await Promise.all(withSizes(part.key).map((k) => this.storage.remove(k).catch(() => null)));
    await this.prisma.sessionRecording.delete({ where: { id: partId } });
    const first = await this.prisma.sessionRecording.findFirst({ where: { sessionId: id }, orderBy: { position: 'asc' }, select: { key: true } });
    await this.prisma.session.update({ where: { id }, data: { videoKey: first?.key ?? null } });
  }

  /** The video files of a session as save-to-disk links, one per size. Only the admin route calls this. */
  async downloadFiles(id: string) {
    const s = await this.prisma.session.findUnique({ where: { id }, select: { videoKey: true, title: true } });
    if (!s) throw new NotFoundException('Session not found');
    if (!s.videoKey) return { files: [] };
    const parts = await this.prisma.sessionRecording.findMany({ where: { sessionId: id }, orderBy: { position: 'asc' } });
    if (parts.length) {
      const base = s.title.replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || `session-${id}`;
      return { files: await Promise.all(parts.map(async (p) => ({ label: p.label, url: await this.storage.downloadUrl(p.key, `${base}-${p.label.replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || 'part'}${/\.[A-Za-z0-9]{2,5}$/.exec(p.key)?.[0] ?? '.mp4'}`) }))) };
    }
    const m = /^(recording\/.+?)(?:\.\d{3,4}p)?\.mp4$/.exec(s.videoKey);
    const sizes: [string, string][] = m ? [['720p', `${m[1]}.mp4`], ['480p', `${m[1]}.480p.mp4`], ['360p', `${m[1]}.360p.mp4`]] : [];
    const found = (await Promise.all(sizes.map(async (f) => ((await this.storage.head(f[1])) ? f : null)))).filter((f) => !!f);
    const files: [string, string][] = found.some((f) => f[0] !== '720p') ? found : [['', s.videoKey]];
    // Header values must be plain ASCII, so other characters (Arabic titles) are dropped from the file name
    const name = s.title.replace(/[^A-Za-z0-9 _-]+/g, '').trim().replace(/\s+/g, '-') || `session-${id}`;
    const ext = /\.[A-Za-z0-9]{2,5}$/.exec(s.videoKey)?.[0] ?? '.mp4';
    return { files: await Promise.all(files.map(async ([label, key]) => ({ label, url: await this.storage.downloadUrl(key, `${name}${label ? `-${label}` : ''}${ext}`) }))) };
  }

  /** The sizes a class recording exists in, best first. Empty when there is only the one file (uploads and older recordings). */
  private async qualities(videoKey: string) {
    const m = /^(recording\/.+?)(?:\.\d{3,4}p)?\.mp4$/.exec(videoKey);
    if (!m) return [];
    const files: [string, string][] = [['720p', `${m[1]}.mp4`], ...[480, 360].map((h): [string, string] => [`${h}p`, `${m[1]}.${h}p.mp4`])];
    const found = (await Promise.all(files.map(async ([label, key]) => ((await this.storage.head(key)) ? { label, key } : null)))).filter((f) => !!f);
    if (!found.some((f) => f.label !== '720p')) return [];
    return Promise.all(found.map(async (f) => ({ label: f.label, url: await this.storage.videoUrl(f.key) })));
  }

  /**
   * Removes a session's recordings from storage: everything LiveKit saved in its folder (all sizes, earlier takes too)
   * and the video file it points at. A file another session also uses is left alone.
   */
  private async deleteVideoFiles(id: string, videoKey: string | null) {
    const base = (key: string) => key.replace(/(\.\d{3,4}p)?\.mp4$/, '');
    const others = await this.prisma.session.findMany({ where: { id: { not: id }, videoKey: { not: null } }, select: { videoKey: true } });
    const keep = new Set(others.map((o) => base(o.videoKey!)));
    const keys = new Set(await this.storage.list(`recording/${id}/`));
    for (const p of await this.prisma.sessionRecording.findMany({ where: { sessionId: id }, select: { key: true } })) withSizes(p.key).forEach((k) => keys.add(k));
    if (videoKey?.startsWith('recording/')) {
      keys.add(videoKey);
      if (videoKey.endsWith('.mp4')) for (const h of [1080, 720, 480, 360]) { keys.add(`${base(videoKey)}.mp4`); keys.add(`${base(videoKey)}.${h}p.mp4`); }
    }
    await Promise.all([...keys].filter((k) => !keep.has(base(k))).map((k) => this.storage.remove(k)));
  }

  private async find(id: string) {
    const s = await this.prisma.session.findUnique({ where: { id }, select: { videoKey: true, type: true } });
    if (!s) throw new NotFoundException('Session not found');
    return s;
  }

  /** Takes the video off a session and deletes its files. */
  async deleteRecording(id: string) {
    const s = await this.find(id);
    await this.deleteVideoFiles(id, s.videoKey); // first: if storage refuses, the session still points at its video
    await this.prisma.sessionRecording.deleteMany({ where: { sessionId: id } });
    await this.prisma.session.update({ where: { id }, data: { videoKey: null, youtubeId: null } });
    await this.prisma.sessionProgress.updateMany({ where: { sessionId: id }, data: { positionSeconds: 0 } });
  }

  /**
   * Puts a session back to "not held yet": video deleted, class open again, attendance and watch progress cleared.
   * Materials, the assignment, the quiz and what students handed in stay.
   */
  async reset(id: string, dto: ResetSessionDto) {
    const s = await this.find(id);
    await this.deleteVideoFiles(id, s.videoKey);
    await this.prisma.$transaction([
      this.prisma.liveAttendance.deleteMany({ where: { sessionId: id } }),
      this.prisma.sessionProgress.deleteMany({ where: { sessionId: id } }),
      this.prisma.session.update({ where: { id }, data: { videoKey: null, youtubeId: null, endedAt: null, ...(s.type === 'LIVE' && dto.startsAt ? { startsAt: new Date(dto.startsAt) } : {}) } }),
    ]);
  }

  /** Deletes the session with everything in it, including its videos. */
  async removeSession(id: string) {
    const s = await this.find(id);
    const parts = await this.prisma.sessionRecording.findMany({ where: { sessionId: id }, select: { key: true } }); // the rows go with the session, their files must go too
    await this.prisma.session.delete({ where: { id } });
    await Promise.all(parts.flatMap((p) => withSizes(p.key)).map((k) => this.storage.remove(k).catch(() => null)));
    await this.deleteVideoFiles(id, s.videoKey).catch(() => null); // the session is gone either way
  }

  async progress(user: AuthUser, id: string, dto: ProgressDto) {
    const session = await this.access.assertSessionOrTrial(user, id);
    const where = { userId_sessionId: { userId: user.id, sessionId: id } };
    const old = await this.prisma.sessionProgress.findUnique({ where, select: { watchedSeconds: true } });
    const position = dto.positionSeconds ?? dto.watchedSeconds;
    const saved = await this.prisma.sessionProgress.upsert({
      where,
      create: { userId: user.id, sessionId: id, watchedSeconds: dto.watchedSeconds, positionSeconds: position, completed: !!dto.completed },
      // Watching the start again must not lower the total watched time
      update: { watchedSeconds: Math.max(old?.watchedSeconds ?? 0, dto.watchedSeconds), positionSeconds: position, ...(dto.completed ? { completed: true } : {}) },
    });
    if (dto.completed) void this.certs.tryIssue(user.id, session.packageId).catch(() => null); // finishing the last lesson earns the certificate
    return saved;
  }
}

@Controller('sessions')
class SessionsController {
  constructor(private sessions: SessionsService, private prisma: PrismaService, private access: AccessService, private cache: CacheService) {}

  @Get('mine') mine(@CurrentUser() u: AuthUser) { return this.sessions.mine(u); }

  @Roles(Role.ADMIN)
  @Get()
  all(@Query('packageId') packageId?: string) {
    return this.prisma.session.findMany({
      where: packageId ? { packageId } : {},
      orderBy: [{ packageId: 'asc' }, { groupId: 'asc' }, { order: 'asc' }],
      include: { group: { select: { id: true, name: true } }, package: { select: { name: true } }, instructor: { select: { name: true } }, _count: { select: { materials: true } } },
    });
  }

  @Get(':id') detail(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.sessions.detail(u, id); }

  @Get(':id/recording') recording(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('part') part?: string) { return this.sessions.recordingUrl(u, id, part); }

  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @Patch(':id/recording/parts/:partId') @HttpCode(204)
  renamePart(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('partId') partId: string, @Body() dto: RenamePartDto) { return this.sessions.renamePart(u, id, partId, dto.label); }

  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @Delete(':id/recording/parts/:partId') @HttpCode(204)
  removePart(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('partId') partId: string) { return this.sessions.deletePart(u, id, partId); }

  @Roles(Role.STUDENT)
  @Post(':id/progress') @HttpCode(200)
  progress(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: ProgressDto) { return this.sessions.progress(u, id, dto); }

  @Roles(Role.ADMIN)
  @Post() create(@Body() dto: CreateSessionDto) { return this.sessions.create(dto); }

  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @Patch(':id') update(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: UpdateSessionDto) { return this.sessions.update(u, id, dto); }

  /** Instructors can add files to their own sessions (for example slides shared in a live class). */
  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @Post(':id/materials') addMaterial(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: MaterialDto) { return this.sessions.addMaterial(u, id, dto); }

  // Content of a session (materials, assignment, quiz) is managed by an admin or by the instructor who teaches it.
  // assertSessionAccess lets an instructor through only for their own sessions.
  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @Delete(':id/materials/:materialId') @HttpCode(204)
  async removeMaterial(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('materialId') materialId: string) {
    await this.access.assertSessionAccess(u, id);
    return this.sessions.removeMaterial(id, materialId);
  }

  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @Put(':id/assignment') async saveAssignment(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: AssignmentDto) {
    await this.access.assertSessionAccess(u, id);
    return this.sessions.saveAssignment(u.id, id, dto);
  }

  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @Delete(':id/assignment') @HttpCode(204)
  async removeAssignment(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.access.assertSessionAccess(u, id);
    return this.sessions.removeAssignment(id);
  }

  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @Put(':id/quiz') async saveQuiz(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: QuizDto) {
    await this.access.assertSessionAccess(u, id);
    return this.sessions.saveQuiz(id, dto);
  }

  @Roles(Role.ADMIN, Role.INSTRUCTOR)
  @Delete(':id/quiz') @HttpCode(204)
  async removeQuiz(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    await this.access.assertSessionAccess(u, id);
    return this.sessions.removeQuiz(id);
  }

  @Roles(Role.ADMIN)
  @Get(':id/recording/download')
  downloadRecording(@Param('id') id: string) { return this.sessions.downloadFiles(id); }

  @Roles(Role.ADMIN)
  @Delete(':id/recording') @HttpCode(204)
  removeRecording(@Param('id') id: string) { return this.sessions.deleteRecording(id); }

  @Roles(Role.ADMIN)
  @Post(':id/reset') @HttpCode(204)
  reset(@Param('id') id: string, @Body() dto: ResetSessionDto) { return this.sessions.reset(id, dto); }

  @Roles(Role.ADMIN)
  @Delete(':id') @HttpCode(204)
  async remove(@Param('id') id: string) {
    await this.sessions.removeSession(id);
    await this.cache.delPrefix('pkg:');
  }
}

@Module({ imports: [CertificatesModule], controllers: [SessionsController], providers: [SessionsService], exports: [SessionsService] })
export class SessionsModule {}
