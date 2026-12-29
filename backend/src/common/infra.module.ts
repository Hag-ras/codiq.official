import { ForbiddenException, Global, Injectable, Logger, Module, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, Role } from '@prisma/client';
import { AuthUser } from './decorators';
import { CacheService } from './cache.service';
import { AbortMultipartUploadCommand, CompleteMultipartUploadCommand, CreateMultipartUploadCommand, ListPartsCommand, UploadPartCommand, ListObjectsV2Command, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit {
  async onModuleInit() {
    await this.$connect();
  }
}

@Injectable()
export class StorageService {
  private s3: S3Client;
  private bucket: string;
  constructor(config: ConfigService) {
    this.bucket = config.getOrThrow('S3_BUCKET');
    this.s3 = new S3Client({
      endpoint: config.get('S3_ENDPOINT'),
      region: config.get('S3_REGION', 'us-east-1'),
      forcePathStyle: true,
      // Newer AWS SDK versions add checksum headers to presigned PUTs, which Cloudflare R2 rejects
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
      credentials: { accessKeyId: config.getOrThrow('S3_ACCESS_KEY'), secretAccessKey: config.getOrThrow('S3_SECRET_KEY') },
    });
  }
  uploadUrl(key: string, contentType: string, size?: number) {
    return getSignedUrl(this.s3, new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType, ...(size ? { ContentLength: size } : {}) }), { expiresIn: 900 });
  }
  // ---- Big files in pieces: a dropped connection only re-sends the piece it broke ----
  async startMultipart(key: string, contentType: string) {
    return (await this.s3.send(new CreateMultipartUploadCommand({ Bucket: this.bucket, Key: key, ContentType: contentType }))).UploadId!;
  }
  partUrl(key: string, uploadId: string, part: number, size: number) {
    return getSignedUrl(this.s3, new UploadPartCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, PartNumber: part, ContentLength: size }), { expiresIn: 3600 });
  }
  /** The pieces that have arrived. Asked from storage, so the browser never needs to read its answers. */
  async parts(key: string, uploadId: string) {
    const all: { part: number; size: number; etag: string }[] = [];
    let marker: string | undefined;
    do {
      const r = await this.s3.send(new ListPartsCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }));
      for (const p of r.Parts ?? []) all.push({ part: p.PartNumber!, size: p.Size ?? 0, etag: p.ETag! });
      marker = r.IsTruncated ? r.NextPartNumberMarker : undefined;
    } while (marker);
    return all;
  }
  async completeMultipart(key: string, uploadId: string, parts: { part: number; etag: string }[]) {
    await this.s3.send(new CompleteMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.part, ETag: p.etag })) } }));
  }
  async abortMultipart(key: string, uploadId: string) {
    await this.s3.send(new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId })).catch(() => null);
  }
  /** Size and type of a stored object, or null if it does not exist. */
  async head(key: string) {
    try {
      const r = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: r.ContentLength ?? 0, contentType: r.ContentType ?? '' };
    } catch {
      return null;
    }
  }
  /** Reads a whole object into memory. Only for small files (chat attachments being checked). */
  async bytes(key: string) {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  async put(key: string, body: Buffer, contentType: string) {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType }));
  }
  /** A signed link that opens the file in the browser instead of downloading it (images). */
  inlineUrl(key: string) {
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: 3600 });
  }
  async remove(key: string) {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key })).catch(() => null);
  }
  /** Every stored key that starts with `prefix`. */
  async list(prefix: string) {
    const keys: string[] = [];
    let token: string | undefined;
    do {
      const r = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      for (const o of r.Contents ?? []) if (o.Key) keys.push(o.Key);
      token = r.NextContinuationToken;
    } while (token);
    return keys;
  }
  /** A short-lived link for watching a video; the player asks for a new one when it runs out. */
  videoUrl(key: string) {
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: 600 });
  }
  downloadUrl(key: string, fileName?: string) {
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: key,
        ResponseContentDisposition: fileName ? `attachment; filename="${fileName.replace(/"/g, '')}"` : undefined,
      }),
      { expiresIn: 3600 },
    );
  }
}

/**
 * Sends email through Resend (https://resend.com). Without RESEND_API_KEY it only logs the message,
 * which is what you want in local development. Failures are logged and never thrown, so a mail outage
 * can't break signup, password reset or payment confirmation.
 */
@Injectable()
export class MailService {
  private log = new Logger('Mail');
  constructor(private config: ConfigService) {}

  async send(to: string, subject: string, text: string, html?: string): Promise<boolean> {
    return (await this.trySend(to, { subject, text, html })).ok;
  }

  /** False when no email can go out to other people: there is no key, or the sender is still Resend's test address. */
  get ready() {
    return !!this.config.get<string>('RESEND_API_KEY') && !/@resend\.dev\b/.test(this.config.get<string>('MAIL_FROM', '@resend.dev'));
  }

  /** Like send, but says why it failed. With an idempotency key, Resend delivers a repeated request only once (within 24 hours). */
  async trySend(to: string, m: { subject: string; text: string; html?: string }, opts: { headers?: Record<string, string>; idempotencyKey?: string } = {}): Promise<{ ok: boolean; status?: number; error?: string }> {
    const { subject, text, html } = m;
    const key = this.config.get<string>('RESEND_API_KEY');
    if (!key) {
      this.log.log(`[not sent: RESEND_API_KEY is empty] To ${to} | ${subject}\n${text}`);
      return { ok: false, error: 'Email is not set up on the server' };
    }
    try {
      const res = await fetch(`${this.config.get('RESEND_API_URL', 'https://api.resend.com')}/emails`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(opts.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}) },
        body: JSON.stringify({ from: this.config.get('MAIL_FROM', 'Codiq <onboarding@resend.dev>'), to: [to], subject, text, ...(html ? { html } : {}), ...(opts.headers ? { headers: opts.headers } : {}), ...(this.config.get('MAIL_REPLY_TO') ? { reply_to: this.config.get('MAIL_REPLY_TO') } : {}) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        const why = (await res.text()).slice(0, 300);
        this.log.error(`Resend rejected the email to ${to}: ${res.status} ${why}`);
        return { ok: false, status: res.status, error: why };
      }
      return { ok: true };
    } catch (e) {
      this.log.error(`Could not reach Resend: ${(e as Error).message}`);
      return { ok: false, error: `Could not reach the email service: ${(e as Error).message}` };
    }
  }

  sendTemplate(to: string, m: { subject: string; text: string; html: string }) {
    return this.send(to, m.subject, m.text, m.html);
  }
}

export const activeEnrollment = (packageId?: string) => ({
  ...(packageId ? { packageId } : {}),
  status: 'ACTIVE' as const,
  OR: [{ activeUntil: null }, { activeUntil: { gt: new Date() } }],
});

/** Resource-level authorization: who may open a given session's content. */
@Injectable()
export class AccessService {
  constructor(private prisma: PrismaService) {}

  /**
   * The free-trial session of a package: its first session, when that one has a recording.
   * Shared sessions come first; a package that only has group sessions uses its oldest group's.
   */
  async trialSessionId(packageId: string): Promise<string | null> {
    let first = await this.prisma.session.findFirst({ where: { packageId, groupId: null }, orderBy: { order: 'asc' }, select: { id: true, videoKey: true, youtubeId: true } });
    if (!first) {
      const g = await this.prisma.packageGroup.findFirst({ where: { packageId }, orderBy: { createdAt: 'asc' }, select: { id: true } });
      if (g) first = await this.prisma.session.findFirst({ where: { packageId, groupId: g.id }, orderBy: { order: 'asc' }, select: { id: true, videoKey: true, youtubeId: true } });
    }
    return first && (first.videoKey || first.youtubeId) ? first.id : null;
  }

  /** Full access only: enrolled students (in the right group), their parents, and staff. Never the free trial. */
  async assertSessionAccess(user: AuthUser, sessionId: string) {
    const s = await this.assertSessionOrTrial(user, sessionId);
    if (s.trial) throw new ForbiddenException('Enrol in this package to open this');
    return s;
  }

  /** Like assertSessionAccess, but the free first session is also allowed (marked trial: true). Use only for the video itself. */
  async assertSessionOrTrial(user: AuthUser, sessionId: string): Promise<{ id: string; packageId: string; instructorId: string | null; type: string; groupId: string | null; trial?: boolean }> {
    const s = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { id: true, packageId: true, instructorId: true, type: true, groupId: true } });
    if (!s) throw new NotFoundException('Session not found');
    if (user.role === Role.ADMIN || user.role === Role.ASSISTANT) return s;
    if (user.role === Role.INSTRUCTOR && s.instructorId === user.id) return s;
    // A group's sessions are only for the students placed in that group
    const inGroup = (e: { groupId: string | null }) => !s.groupId || e.groupId === s.groupId;
    if (user.role === Role.STUDENT) {
      const e = await this.prisma.enrollment.findFirst({ where: { userId: user.id, ...activeEnrollment(s.packageId) }, select: { groupId: true } });
      if (e && inGroup(e)) return s;
    }
    if (user.role === Role.PARENT) {
      const kids = await this.prisma.enrollment.findMany({ where: { user: { parentId: user.id }, ...activeEnrollment(s.packageId) }, select: { groupId: true } });
      if (kids.some(inGroup)) return s;
    }
    if ((user.role === Role.STUDENT || user.role === Role.PARENT) && (await this.trialSessionId(s.packageId)) === s.id) return { ...s, trial: true };
    throw new ForbiddenException('You are not enrolled in this package');
  }

  isStaff(user: AuthUser) {
    return user.role === Role.ADMIN || user.role === Role.INSTRUCTOR;
  }
}

/**
 * A user's role and deleted flag, cached briefly so the JWT strategy and the role guards don't each hit the
 * database on every request. Call forget(id) whenever a user's role changes or the account is deleted.
 */
@Injectable()
export class UserStateService {
  constructor(private prisma: PrismaService, private cache: CacheService) {}

  get(id: string) {
    return this.cache.wrap(`user:state:${id}`, 60, async () => {
      const u = await this.prisma.user.findUnique({ where: { id }, select: { role: true, deletedAt: true } });
      return u ? { role: u.role, deleted: !!u.deletedAt } : null;
    });
  }

  forget(id: string) {
    return this.cache.del(`user:state:${id}`);
  }
}

@Global()
@Module({
  providers: [PrismaService, CacheService, UserStateService, StorageService, MailService, AccessService],
  exports: [PrismaService, CacheService, UserStateService, StorageService, MailService, AccessService],
})
export class InfraModule {}
