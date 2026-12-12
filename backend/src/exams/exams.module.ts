import { Body, Controller, Delete, Get, HttpCode, Module, Param, Patch, Post, Put, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsObject, IsOptional, IsString, MaxLength, MinLength, Max, Min, ValidateIf } from 'class-validator';
import { Role } from '@prisma/client';
import type { Response } from 'express';
import { AuthUser, CurrentUser, Roles } from '../common/decorators';
import { AdminExamsService } from './admin-exams.service';
import { questionsGs } from './apps-script';
import { examPdf } from './exam-pdf';
import { EVENT_KINDS, ExamsService } from './exams.service';

class OpenDto {
  @IsOptional() @IsString() @MaxLength(100) clientKey?: string;
}
class AnswersDto {
  @IsString() @MaxLength(100) clientKey!: string;
  @IsObject() answers!: Record<string, unknown>;
}
class EventDto {
  @IsString() @MaxLength(100) clientKey!: string;
  @IsIn(EVENT_KINDS) kind!: string;
}
class UpdateExamDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) subject?: string;
  @IsOptional() @IsInt() @Min(1) @Max(600) durationMin?: number;
  @IsOptional() @IsInt() @Min(1) @Max(100) maxViolations?: number;
  @ValidateIf((_, v) => v !== undefined && v !== null && v !== '') @IsDateString() opensAt?: string | null;
  @ValidateIf((_, v) => v !== undefined && v !== null && v !== '') @IsDateString() closesAt?: string | null;
  @IsOptional() @IsBoolean() published?: boolean;
  @IsOptional() @IsBoolean() answersReleased?: boolean;
}
class ImportDto {
  @IsOptional() @IsObject() exam?: Record<string, unknown>;
  /** A plain text question script (read, never executed) */
  @IsOptional() @IsString() @MaxLength(90_000) script?: string;
}
class AssignDto {
  @IsOptional() @IsArray() @IsString({ each: true }) studentIds?: string[];
  @IsOptional() @IsString() packageId?: string;
}
class MarkDto {
  @IsString() questionId!: string;
  @IsNumber() @Min(0) score!: number;
}

/** A whole class often shares one internet address, and every exam page saves and checks in often. */
const BUSY = { default: { limit: 6000, ttl: 60_000 } };

@Roles(Role.STUDENT)
@Throttle(BUSY)
@Controller('exams')
class StudentExamsController {
  constructor(private exams: ExamsService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.exams.listFor(u.id); }
  @Post(':id/open') @HttpCode(200) open(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() d: OpenDto) { return this.exams.open(u.id, id, d.clientKey); }
  @Put(':id/answers') save(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() d: AnswersDto) { return this.exams.save(u.id, id, d.clientKey, d.answers); }
  @Post(':id/events') @HttpCode(200) event(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() d: EventDto) { return this.exams.event(u.id, id, d.clientKey, d.kind); }
  @Post(':id/submit') @HttpCode(200) submit(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body() d: AnswersDto) { return this.exams.submit(u.id, id, d.clientKey, d.answers); }
  @Get(':id/result') result(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.exams.resultFor(u.id, id); }
}

@Roles(Role.PARENT)
@Controller('parents/children')
class ParentExamsController {
  constructor(private exams: ExamsService) {}
  @Get(':id/exams') list(@CurrentUser() u: AuthUser, @Param('id') id: string) { return this.exams.childHistory(u.id, id); }
}

/** Every route here is under /admin, so only admins reach it. */
@Roles(Role.ADMIN)
@Controller('admin')
class AdminExamsController {
  constructor(private admin: AdminExamsService, private exams: ExamsService) {}

  @Get('users/:id/exams') ofStudent(@Param('id') id: string) { return this.exams.historyOf(id, false); }
  @Get('exams') list() { return this.admin.list(); }
  @Post('exams') create(@Body() d: ImportDto) { return this.admin.create(d.exam, d.script); }
  @Get('exams/targets') targets() { return this.admin.targets(); }
  @Get('exams/:id') detail(@Param('id') id: string) { return this.admin.detail(id); }
  @Patch('exams/:id') update(@Param('id') id: string, @Body() d: UpdateExamDto) { return this.admin.update(id, d); }
  @Delete('exams/:id') @HttpCode(204) remove(@Param('id') id: string) { return this.admin.remove(id); }
  @Post('exams/:id/assignments') @HttpCode(200) assign(@Param('id') id: string, @Body() d: AssignDto) { return this.admin.assign(id, d.studentIds, d.packageId); }
  @Delete('exams/:id/assignments/:studentId') @HttpCode(204) unassign(@Param('id') id: string, @Param('studentId') s: string) { return this.admin.unassign(id, s); }
  @Get('exams/:id/attempts/:studentId') attempt(@Param('id') id: string, @Param('studentId') s: string) { return this.admin.attempt(id, s); }
  @Delete('exams/:id/attempts/:studentId') @HttpCode(204) reset(@Param('id') id: string, @Param('studentId') s: string) { return this.admin.reset(id, s); }
  @Patch('exams/:id/attempts/:studentId/marks') mark(@Param('id') id: string, @Param('studentId') s: string, @Body() d: MarkDto) { return this.admin.mark(id, s, d.questionId, d.score); }

  @Get('exams/:id/files/:name')
  async file(@Param('id') id: string, @Param('name') name: string, @Res() res: Response) {
    const exam = await this.admin.find(id);
    const slug = exam.title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60).replace(/[^\x20-\x7e]/g, '') || 'exam';
    const kinds: Record<string, [string, () => Promise<Buffer | string>]> = {
      'questions.pdf': ['application/pdf', () => examPdf(exam, exam.questions, false)],
      'model-answers.pdf': ['application/pdf', () => examPdf(exam, exam.questions, true)],
      'grades.csv': ['text/csv; charset=utf-8', () => this.admin.gradesCsv(id)],
      'alerts.csv': ['text/csv; charset=utf-8', () => this.admin.alertsCsv(id)],
      'Questions.gs': ['text/plain; charset=utf-8', async () => questionsGs(exam, exam.questions)],
    };
    if (!Object.prototype.hasOwnProperty.call(kinds, name)) return void res.status(404).json({ message: 'No such file' });
    const body = await kinds[name][1]();
    // The exam id in the name keeps downloads from different exams apart
    res.set({ 'Content-Type': kinds[name][0], 'Content-Disposition': `attachment; filename="${slug}-${exam.id.slice(-6)}-${name}"`, 'Cache-Control': 'private, no-store' });
    res.send(Buffer.from(body as any));
  }
}

@Module({ controllers: [StudentExamsController, ParentExamsController, AdminExamsController], providers: [ExamsService, AdminExamsService] })
export class ExamsModule {}
