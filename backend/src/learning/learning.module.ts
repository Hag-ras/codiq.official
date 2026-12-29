import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Module, NotFoundException, Param, Patch, Post, Query, Req } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Prisma, Role, SubmissionStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { Request } from 'express';
import { AccessService, PrismaService, StorageService } from '../common/infra.module';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { SlidesService } from '../common/slides.service';
import { submissionFiles, type SubmissionFile } from '../common/submission-files';
import { NotificationsService } from '../notifications/notifications.module';
import { assignmentFiles } from '../common/assignment-files';

class SubmitFileDto {
  @IsString() @MaxLength(300) key!: string;
  @IsString() @MinLength(1) @MaxLength(200) name!: string;
}
class SubmitDto {
  @IsOptional() @IsString() @MaxLength(20000) text?: string;
  @IsOptional() @IsString() fileKey?: string;
  @IsOptional() @IsString() fileName?: string;
  /** Every file of the work, including the ones kept from last time. The mobile app sends fileKey instead. */
  @IsOptional() @IsArray() @ArrayMaxSize(5, { message: 'You can attach up to 5 files' }) @ValidateNested({ each: true }) @Type(() => SubmitFileDto) files?: SubmitFileDto[];
}
class GradeDto {
  @IsInt() @Min(0) score!: number;
  @IsOptional() @IsString() feedback?: string;
}
class AttemptDto {
  @IsArray() @IsInt({ each: true }) answers!: number[];
}
const PURPOSES = ['material', 'recording', 'submission', 'receipt', 'avatar', 'chat', 'thumbnail'] as const;
/** Files people can send in the chat. Images and PDFs are checked automatically; other documents go to an admin. */
export const CHAT_TYPES = /^(image\/(jpeg|png|webp|gif)|application\/pdf|text\/plain|application\/msword|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet|presentationml\.presentation)|application\/vnd\.ms-(excel|powerpoint))$/;
class PresignDto {
  @IsIn(PURPOSES) purpose!: (typeof PURPOSES)[number];
  @IsString() fileName!: string;
  @IsString() contentType!: string;
  /** Bytes. The upload link is signed for exactly this length, so a bigger file is refused by storage. */
  @IsOptional() @IsInt() @Min(1) size?: number;
  /** A smaller copy of a recording already uploaded: its key is the full file's key with ".480p" before the extension */
  @IsOptional() @IsIn([480, 360]) rendition?: number;
  @IsOptional() @IsString() @MaxLength(300) baseKey?: string;
}
/** A recording going up in pieces (storage wants every piece but the last to be the same size, at least 5 MB). */
class MultipartStartDto {
  @IsString() @MaxLength(200) fileName!: string;
  @IsString() @Matches(/^video\/(mp4|webm)$/) contentType!: string;
  @IsInt() @Min(1) size!: number;
  @IsOptional() @IsIn([480, 360]) rendition?: number;
  @IsOptional() @IsString() @MaxLength(300) baseKey?: string;
}
class MultipartDto {
  @IsString() @MaxLength(300) key!: string;
  @IsString() @MaxLength(1000) uploadId!: string;
}
class PartDto extends MultipartDto {
  @IsInt() @Min(1) @Max(1024) part!: number;
  @IsInt() @Min(1) @Max(16 * 1024 * 1024) size!: number;
}
class CompleteDto extends MultipartDto {
  /** The whole file's size: a file with a piece missing is never accepted */
  @IsInt() @Min(1) size!: number;
}
const MB = 1024 * 1024;
const MAX_BYTES: Record<(typeof PURPOSES)[number], number> = { avatar: 5 * MB, thumbnail: 5 * MB, chat: 25 * MB, submission: 50 * MB, receipt: 10 * MB, material: 300 * MB, recording: 8 * 1024 * MB };

@Controller()
class LearningController {
  constructor(private prisma: PrismaService, private access: AccessService, private storage: StorageService, private notify: NotificationsService, private slides: SlidesService) {}

  /** Browser uploads go straight to storage with a short-lived signed URL. */
  @Post('uploads/presign') @HttpCode(200)
  async presign(@CurrentUser() u: AuthUser, @Body() dto: PresignDto, @Req() req: Request) {
    // Older mobile builds do not send the size yet; every other client must
    if (dto.size === undefined && req.headers['x-client'] !== 'mobile') throw new BadRequestException('Missing file size');
    if (dto.size !== undefined && dto.size > MAX_BYTES[dto.purpose]) throw new BadRequestException(`That file is too large (max ${Math.round(MAX_BYTES[dto.purpose] / MB)} MB)`);
    if ((dto.purpose === 'material' || dto.purpose === 'recording') && !this.access.isStaff(u)) throw new ForbiddenException();
    if (dto.purpose === 'submission' && u.role !== Role.STUDENT) throw new ForbiddenException();
    if (dto.purpose === 'thumbnail' && (!this.access.isStaff(u) || !/^image\/(jpeg|png|webp)$/.test(dto.contentType))) throw new BadRequestException('Course pictures must be JPEG, PNG or WebP, uploaded by staff');
    if (dto.purpose === 'avatar' && !/^image\/(jpeg|png|webp)$/.test(dto.contentType)) throw new BadRequestException('Profile pictures must be JPEG, PNG or WebP');
    if ((dto.purpose === 'submission' || dto.purpose === 'receipt') && !/^(image\/(jpeg|png|webp)|application\/pdf|text\/plain|application\/zip|application\/(msword|vnd\.openxmlformats-officedocument\.[a-z.]+)|application\/octet-stream)$/.test(dto.contentType)) throw new BadRequestException('That file type is not allowed');
    if (dto.purpose === 'chat' && !CHAT_TYPES.test(dto.contentType)) throw new BadRequestException('You can send images (JPEG, PNG, WebP, GIF), PDF, Word, Excel, PowerPoint or text files');
    const key = this.newKey(u, dto.purpose, dto);
    return { key, url: await this.storage.uploadUrl(key, dto.contentType, dto.size) };
  }

  private newKey(u: AuthUser, purpose: string, dto: { fileName: string; contentType: string; rendition?: number; baseKey?: string }) {
    const safe = dto.fileName.replace(/[^\w.\-]+/g, '_').slice(-80);
    if (!dto.rendition) return `${purpose}/${u.id}/${randomUUID()}-${safe}`;
    // The player finds the smaller sizes of a recording by name, so they must sit next to the full file
    const b = dto.baseKey ?? '';
    if (purpose !== 'recording' || !b.startsWith(`recording/${u.id}/`) || b.includes('..') || !/\.mp4$/.test(b) || /\.\d{3,4}p\.mp4$/.test(b) || !/^video\/mp4/.test(dto.contentType)) throw new BadRequestException('Invalid recording copy');
    return `${b.replace(/\.mp4$/, '')}.${dto.rendition}p.mp4`;
  }

  /** Only staff, and only their own recording files. */
  private ownRecording(u: AuthUser, key?: string) {
    if (!this.access.isStaff(u)) throw new ForbiddenException();
    if (key !== undefined && (!key.startsWith(`recording/${u.id}/`) || key.includes('..'))) throw new BadRequestException('Invalid recording file');
  }

  @Post('uploads/multipart/start') @HttpCode(200)
  async multipartStart(@CurrentUser() u: AuthUser, @Body() dto: MultipartStartDto) {
    this.ownRecording(u);
    if (dto.size > MAX_BYTES.recording) throw new BadRequestException(`That file is too large (max ${Math.round(MAX_BYTES.recording / MB)} MB)`);
    const key = this.newKey(u, 'recording', dto);
    return { key, uploadId: await this.storage.startMultipart(key, dto.contentType) };
  }

  @Post('uploads/multipart/part') @HttpCode(200)
  async multipartPart(@CurrentUser() u: AuthUser, @Body() dto: PartDto) {
    this.ownRecording(u, dto.key);
    return { url: await this.storage.partUrl(dto.key, dto.uploadId, dto.part, dto.size) };
  }

  /** Which pieces are already there, so an interrupted upload carries on instead of starting again. */
  @Post('uploads/multipart/parts') @HttpCode(200)
  async multipartParts(@CurrentUser() u: AuthUser, @Body() dto: MultipartDto) {
    this.ownRecording(u, dto.key);
    try {
      return { parts: (await this.storage.parts(dto.key, dto.uploadId)).map(({ part, size }) => ({ part, size })) };
    } catch {
      throw new NotFoundException('That upload is no longer there');
    }
  }

  @Post('uploads/multipart/complete') @HttpCode(200)
  async multipartComplete(@CurrentUser() u: AuthUser, @Body() dto: CompleteDto) {
    this.ownRecording(u, dto.key);
    const parts = await this.storage.parts(dto.key, dto.uploadId);
    if (dto.size > MAX_BYTES.recording || parts.reduce((n, p) => n + p.size, 0) !== dto.size) {
      await this.storage.abortMultipart(dto.key, dto.uploadId);
      throw new BadRequestException('The upload was incomplete. Press Save recording to send it again');
    }
    await this.storage.completeMultipart(dto.key, dto.uploadId, parts);
    return { key: dto.key };
  }

  @Get('materials/:id/download')
  async material(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const m = await this.prisma.material.findUnique({ where: { id } });
    if (!m) throw new NotFoundException();
    await this.access.assertSessionAccess(u, m.sessionId);
    return { url: await this.storage.downloadUrl(m.fileKey, m.name) };
  }

  /** The same material as slides for the classroom: a PowerPoint comes back as its PDF copy. */
  @Get('materials/:id/slides')
  async materialSlides(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    const m = await this.prisma.material.findUnique({ where: { id } });
    if (!m) throw new NotFoundException();
    await this.access.assertSessionAccess(u, m.sessionId);
    return { url: await this.slides.url(m) };
  }

  /** A file the teacher attached to the session's assignment. */
  @Get('sessions/:id/assignment/files/:n')
  async assignmentFile(@CurrentUser() u: AuthUser, @Param('id') sessionId: string, @Param('n') n: string) {
    const { trial } = await this.access.assertSessionAccess(u, sessionId);
    if (trial) throw new ForbiddenException(); // the free first session comes without its assignment
    const a = await this.prisma.assignment.findUnique({ where: { sessionId }, select: { files: true } });
    const file = a ? assignmentFiles(a)[Number(n)] : undefined;
    if (!file) throw new NotFoundException();
    return { url: await this.storage.downloadUrl(file.key, file.name) };
  }

  @Roles(Role.STUDENT)
  @Post('sessions/:id/submissions')
  async submit(@CurrentUser() u: AuthUser, @Param('id') sessionId: string, @Body() dto: SubmitDto) {
    await this.access.assertSessionAccess(u, sessionId);
    const sent = dto.files ?? (dto.fileKey ? [{ key: dto.fileKey, name: dto.fileName ?? 'file' }] : undefined);
    if (sent?.some((f) => !f.key.startsWith(`submission/${u.id}/`) || f.key.includes('..'))) throw new ForbiddenException();
    const a = await this.prisma.assignment.findUnique({ where: { sessionId } });
    if (!a) throw new NotFoundException('This session has no assignment');
    const existing = await this.prisma.submission.findUnique({ where: { assignmentId_studentId: { assignmentId: a.id, studentId: u.id } } });
    if (existing?.status === SubmissionStatus.GRADED) throw new BadRequestException('Already graded');
    const before = existing ? submissionFiles(existing) : [];
    let files: SubmissionFile[] = before; // nothing sent about files: keep what was there
    if (sent) {
      files = await Promise.all(sent.map(async (f) => {
        const kept = before.find((b) => b.key === f.key);
        if (kept) return kept;
        const stored = await this.storage.head(f.key);
        if (!stored) throw new BadRequestException(`"${f.name}" did not finish uploading. Please attach it again`);
        return { key: f.key, name: f.name, size: stored.size };
      }));
    }
    const text = dto.text ?? existing?.text ?? null;
    if (!text?.trim() && !files.length) throw new BadRequestException('Write an answer or attach a file');
    const work = { text, files: files as unknown as Prisma.InputJsonValue, fileKey: files[0]?.key ?? null, fileName: files[0]?.name ?? null };
    const saved = await this.prisma.submission.upsert({
      where: { assignmentId_studentId: { assignmentId: a.id, studentId: u.id } },
      create: { assignmentId: a.id, studentId: u.id, ...work },
      update: { ...work, submittedAt: new Date() },
    });
    // Files the student took off are gone for good
    for (const b of before) if (!files.some((f) => f.key === b.key)) void this.storage.remove(b.key);
    return saved;
  }

  @Roles(Role.INSTRUCTOR, Role.ADMIN, Role.ASSISTANT)
  @Get('submissions')
  async submissions(@CurrentUser() u: AuthUser, @Query('status') status?: SubmissionStatus) {
    const rows = await this.prisma.submission.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(u.role === Role.INSTRUCTOR ? { assignment: { session: { instructorId: u.id } } } : {}),
      },
      orderBy: { submittedAt: 'asc' },
      include: {
        student: { select: { name: true } },
        assignment: { select: { title: true, maxScore: true, dueAt: true, session: { select: { id: true, title: true, package: { select: { name: true } } } } } },
      },
    });
    return rows.map((s) => ({ ...s, files: submissionFiles(s).map(({ name, size }) => ({ name, size })) }));
  }

  /** One file of the work; without a number, the first. */
  @Get(['submissions/:id/file', 'submissions/:id/file/:n'])
  async submissionFile(@CurrentUser() u: AuthUser, @Param('id') id: string, @Param('n') n = '0') {
    const s = await this.prisma.submission.findUnique({ where: { id }, include: { assignment: { select: { sessionId: true } } } });
    if (!s) throw new NotFoundException();
    if (s.studentId !== u.id) await this.assertStaffFor(u, s.assignment.sessionId);
    const file = submissionFiles(s)[Number(n)];
    if (!file) throw new NotFoundException();
    return { url: await this.storage.downloadUrl(file.key, file.name) };
  }

  @Roles(Role.INSTRUCTOR, Role.ADMIN, Role.ASSISTANT)
  @Patch('submissions/:id/grade')
  async grade(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() dto: GradeDto) {
    const s = await this.prisma.submission.findUnique({ where: { id }, include: { assignment: true } });
    if (!s) throw new NotFoundException();
    await this.assertStaffFor(u, s.assignment.sessionId);
    if (dto.score > s.assignment.maxScore) throw new BadRequestException(`Max score is ${s.assignment.maxScore}`);
    const graded = await this.prisma.submission.update({ where: { id }, data: { ...dto, status: SubmissionStatus.GRADED, gradedAt: new Date() } });
    void this.notify.assignmentGraded(graded.id).catch(() => null);
    return graded;
  }

  @Roles(Role.STUDENT)
  @Post('sessions/:id/quiz/attempts')
  async attempt(@CurrentUser() u: AuthUser, @Param('id') sessionId: string, @Body() dto: AttemptDto) {
    await this.access.assertSessionAccess(u, sessionId);
    const quiz = await this.prisma.quiz.findUnique({ where: { sessionId }, include: { questions: { orderBy: { order: 'asc' } } } });
    if (!quiz) throw new NotFoundException('This session has no quiz');
    if (dto.answers.length !== quiz.questions.length) throw new BadRequestException('Answer every question');
    const right = quiz.questions.filter((q, i) => q.correctIndex === dto.answers[i]).length;
    const score = Math.round((right / quiz.questions.length) * 100);
    const made = await this.prisma.quizAttempt.create({ data: { quizId: quiz.id, studentId: u.id, answers: dto.answers, score } });
    void this.notify.quizResult(made.id).catch(() => null);
    return { score, passed: score >= quiz.passScore, correct: quiz.questions.map((q) => q.correctIndex) };
  }

  private async assertStaffFor(u: AuthUser, sessionId: string) {
    if (u.role === Role.ADMIN || u.role === Role.ASSISTANT) return;
    const s = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { instructorId: true } });
    if (u.role !== Role.INSTRUCTOR || s?.instructorId !== u.id) throw new ForbiddenException();
  }
}

@Module({ controllers: [LearningController] })
export class LearningModule {}
