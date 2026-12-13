import { ForbiddenException, Global, Injectable, Logger, Module, NotFoundException, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaClient, Role } from '@prisma/client';
import { AuthUser } from './decorators';
import { CacheService } from './cache.service';
import { ListObjectsV2Command, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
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
    const key = this.config.get<string>('RESEND_API_KEY');
    if (!key) {
      this.log.log(`[not sent: RESEND_API_KEY is empty] To ${to} | ${subject}\n${text}`);
      return false;
    }
    try {
      const res = await fetch(`${this.config.get('RESEND_API_URL', 'https://api.resend.com')}/emails`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: this.config.get('MAIL_FROM', 'Codiq <onboarding@resend.dev>'), to: [to], subject, text, ...(html ? { html } : {}), ...(this.config.get('MAIL_REPLY_TO') ? { reply_to: this.config.get('MAIL_REPLY_TO') } : {}) }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) {
        this.log.error(`Resend rejected the email to ${to}: ${res.status} ${(await res.text()).slice(0, 300)}`);
        return false;
      }
      return true;
    } catch (e) {
      this.log.error(`Could not reach Resend: ${(e as Error).message}`);
      return false;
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

  async assertSessionAccess(user: AuthUser, sessionId: string) {
    const s = await this.prisma.session.findUnique({ where: { id: sessionId }, select: { id: true, packageId: true, instructorId: true, type: true } });
    if (!s) throw new NotFoundException('Session not found');
    if (user.role === Role.ADMIN || user.role === Role.ASSISTANT) return s;
    if (user.role === Role.INSTRUCTOR && s.instructorId === user.id) return s;
    if (user.role === Role.STUDENT) {
      const e = await this.prisma.enrollment.findFirst({ where: { userId: user.id, ...activeEnrollment(s.packageId) } });
      if (e) return s;
    }
    if (user.role === Role.PARENT) {
      const child = await this.prisma.user.findFirst({ where: { parentId: user.id, enrollments: { some: activeEnrollment(s.packageId) } } });
      if (child) return s;
    }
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
