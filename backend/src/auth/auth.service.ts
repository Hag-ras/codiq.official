import { ConflictException, HttpException, HttpStatus, Injectable, UnauthorizedException, BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Role, User } from '@prisma/client';
import * as argon2 from 'argon2';
import { createHash, randomBytes } from 'crypto';
import { MailService, PrismaService } from '../common/infra.module';
import { asLang, resetPasswordMail, verifyEmailMail, welcomeMail } from '../common/mail-templates';
import { avatarSrc } from '../common/avatar';
import { AccountLockoutService } from './account-lockout.service';
import { CompleteProfileDto, GoogleDto, LoginDto, RegisterDto } from './dto';

/** Bump when the Terms or Privacy Policy change in a way users must accept again. Shown on the legal pages too. */
export const TERMS_VERSION = '2026-10-30';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

@Injectable()
export class AuthService {
  constructor(
    private prisma: PrismaService,
    private jwt: JwtService,
    private config: ConfigService,
    private lockout: AccountLockoutService,
    private mail: MailService,
  ) {}

  async register(dto: RegisterDto) {
    const email = dto.email.toLowerCase();
    if (await this.prisma.user.findUnique({ where: { email } })) throw new ConflictException('An account with this email already exists');
    const isParent = dto.accountType === 'PARENT';
    // Complete only when everything the profile step asks for came with the sign-up (the mobile app sends it all)
    const complete = !!dto.accountType && !!dto.phone && (isParent || (!!dto.track && !!dto.parentPhone));
    const user = await this.prisma.user.create({
      data: {
        email,
        name: dto.name,
        phone: dto.phone,
        parentPhone: isParent ? null : dto.parentPhone,
        role: isParent ? Role.PARENT : Role.STUDENT,
        track: isParent ? null : dto.track,
        profileCompletedAt: complete ? new Date() : null,
        passwordHash: await argon2.hash(dto.password),
        termsAcceptedAt: new Date(),
        termsVersion: TERMS_VERSION,
        language: asLang(dto.language),
      },
    });
    void this.sendVerification(user); // doubles as the welcome email
    return this.issue(user);
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    if (this.lockout.locked(email)) throw new HttpException('Too many attempts. Try again in 15 minutes.', HttpStatus.TOO_MANY_REQUESTS);
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || !(await argon2.verify(user.passwordHash, dto.password))) {
      this.lockout.fail(email);
      throw new UnauthorizedException('Wrong email or password');
    }
    this.lockout.clear(email);
    return this.issue(user, dto.remember ?? true);
  }

  /**
   * Sign in or sign up with a Google ID token. The token is verified against GOOGLE_CLIENT_ID.
   * Unknown email + no accountType => { needsProfile: true } so the UI can ask student/parent and track.
   */
  async google(dto: GoogleDto) {
    const clientId = this.config.get<string>('GOOGLE_CLIENT_ID');
    if (!clientId) throw new ServiceUnavailableException('Google sign-in is not configured yet');
    let payload;
    try {
      const ticket = await new OAuth2Client().verifyIdToken({ idToken: dto.credential, audience: clientId.split(',').map((c) => c.trim()).filter(Boolean) });
      payload = ticket.getPayload();
    } catch {
      throw new UnauthorizedException('Google sign-in failed. Please try again');
    }
    if (!payload?.sub || !payload.email || !payload.email_verified) throw new UnauthorizedException('Your Google email is not verified');
    const email = payload.email.toLowerCase();

    let user = await this.prisma.user.findFirst({ where: { OR: [{ googleId: payload.sub }, { email }] } });
    if (user) {
      // Google verified this email, so it is safe to link an existing email/password account
      if (!user.googleId) user = await this.prisma.user.update({ where: { id: user.id }, data: { googleId: payload.sub, avatarUrl: payload.picture, ...(user.emailVerifiedAt ? {} : { emailVerifiedAt: new Date() }) } });
      return { needsProfile: false as const, ...(await this.issue(user, dto.remember ?? true)) };
    }
    // New Google account: create it now; student/parent, track, mobile and (if not ticked yet) the Terms are asked next
    const isParent = dto.accountType === 'PARENT';
    user = await this.prisma.user.create({
      data: {
        email,
        name: payload.name ?? email.split('@')[0],
        googleId: payload.sub,
        avatarUrl: payload.picture,
        emailVerifiedAt: new Date(), // Google confirmed this address
        role: isParent ? Role.PARENT : Role.STUDENT,
        track: isParent ? null : dto.track,
        // Google-only accounts get an unusable random password; they can set one via "Forgot password"
        passwordHash: await argon2.hash(randomBytes(32).toString('hex')),
        termsAcceptedAt: dto.acceptTerms === true ? new Date() : null,
        termsVersion: dto.acceptTerms === true ? TERMS_VERSION : null,
        profileCompletedAt: null,
        language: asLang(dto.language),
      },
    });
    void this.mail.sendTemplate(user.email, welcomeMail(user.name, `${this.config.get('FRONTEND_URL')}/dashboard`, asLang(user.language)));
    return { needsProfile: false as const, ...(await this.issue(user, dto.remember ?? true)) };
  }

  /** Refreshes under way or just finished, keyed by the token they were made with */
  private recentRefreshes = new Map<string, ReturnType<AuthService['rotate']>>();

  /**
   * Several requests often arrive with the same refresh cookie at once (page prefetches, open tabs, the chat).
   * Rotating for each of them would sign the user out, so for 30 seconds they all get the same new tokens.
   * (Kept in memory: move it to Redis before running more than one API instance.)
   */
  async refresh(token?: string) {
    if (!token) throw new UnauthorizedException();
    const earlier = this.recentRefreshes.get(token);
    if (!earlier) {
      const result = this.rotate(token);
      this.recentRefreshes.set(token, result);
      result.then(
        () => setTimeout(() => this.recentRefreshes.delete(token), 30_000).unref(),
        () => this.recentRefreshes.delete(token),
      );
      return result;
    }
    let r = await earlier;
    for (let next = this.recentRefreshes.get(r.refreshToken); next; next = this.recentRefreshes.get(r.refreshToken)) r = await next;
    // Logged out, password changed or signed in elsewhere since then: don't hand the tokens out again
    const user = await this.prisma.user.findUnique({ where: { id: r.user.id } });
    if (!user?.refreshTokenHash || !(await argon2.verify(user.refreshTokenHash, r.refreshToken))) throw new UnauthorizedException();
    return r;
  }

  /** Rotating refresh tokens: each use invalidates the previous one. */
  private async rotate(token: string) {
    let sub: string, remember = true;
    try {
      const p = await this.jwt.verifyAsync(token, { secret: this.config.getOrThrow('JWT_REFRESH_SECRET') });
      sub = p.sub; remember = !p.s;
    } catch {
      throw new UnauthorizedException();
    }
    const user = await this.prisma.user.findUnique({ where: { id: sub } });
    if (!user?.refreshTokenHash || !(await argon2.verify(user.refreshTokenHash, token))) throw new UnauthorizedException();
    return this.issue(user, remember);
  }

  async logout(token?: string) {
    if (!token) return;
    try {
      const { sub } = await this.jwt.verifyAsync(token, { secret: this.config.getOrThrow('JWT_REFRESH_SECRET') });
      await this.prisma.user.update({ where: { id: sub }, data: { refreshTokenHash: null } });
    } catch {
      /* already invalid */
    }
  }

  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!user) return; // don't reveal which emails exist
    const raw = randomBytes(32).toString('hex');
    await this.prisma.user.update({
      where: { id: user.id },
      data: { resetTokenHash: sha256(raw), resetTokenExpires: new Date(Date.now() + 3_600_000) },
    });
    const link = `${this.config.get('FRONTEND_URL')}/reset-password?token=${raw}`;
    await this.mail.sendTemplate(user.email, resetPasswordMail(user.name, link, asLang(user.language)));
  }

  /** Emails a fresh 24 hour link that confirms the address. Also the welcome email for new email sign-ups. */
  private async sendVerification(user: User) {
    const raw = randomBytes(32).toString('hex');
    await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifyHash: sha256(raw), emailVerifyExpires: new Date(Date.now() + 86_400_000) } });
    const link = `${this.config.get('FRONTEND_URL')}/verify-email?token=${raw}`;
    await this.mail.sendTemplate(user.email, verifyEmailMail(user.name, link, asLang(user.language)));
  }

  async verifyEmail(token: string) {
    const user = await this.prisma.user.findFirst({ where: { emailVerifyHash: sha256(token), emailVerifyExpires: { gt: new Date() } } });
    if (!user) throw new BadRequestException('This confirmation link is invalid or has expired. Log in and ask for a new one.');
    // The link stays valid until it expires, so opening it twice (a mail app preview, a refresh) still says "confirmed".
    if (!user.emailVerifiedAt) await this.prisma.user.update({ where: { id: user.id }, data: { emailVerifiedAt: new Date() } });
  }

  async resendVerification(id: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    if (user.emailVerifiedAt) return;
    await this.sendVerification(user);
  }

  async resetPassword(token: string, password: string) {
    const user = await this.prisma.user.findFirst({ where: { resetTokenHash: sha256(token), resetTokenExpires: { gt: new Date() } } });
    if (!user) throw new BadRequestException('This reset link is invalid or has expired');
    await this.prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await argon2.hash(password), resetTokenHash: null, resetTokenExpires: null, refreshTokenHash: null },
    });
  }

  async me(id: string) {
    const u = await this.prisma.user.findUniqueOrThrow({
      where: { id },
      select: { id: true, email: true, name: true, phone: true, parentPhone: true, role: true, track: true, grade: true, avatarKey: true, avatarUrl: true, profileCompletedAt: true, termsAcceptedAt: true, emailVerifiedAt: true, children: { select: { id: true, name: true, track: true } } },
    });
    const { avatarKey, avatarUrl, profileCompletedAt, termsAcceptedAt, emailVerifiedAt, ...rest } = u;
    // Staff accounts are made by an admin and never go through the profile step
    const staff = u.role === Role.ADMIN || u.role === Role.INSTRUCTOR;
    // Mobile is required for everyone, and a parent's mobile for students: older accounts without them are asked once
    const contactMissing = !u.phone || (u.role === Role.STUDENT && !u.parentPhone);
    const isMember = u.role === Role.STUDENT || u.role === Role.PARENT;
    return { ...rest, avatar: avatarSrc({ id, avatarKey, avatarUrl }), profileComplete: staff || !isMember || (!!profileCompletedAt && !contactMissing), contactOnly: !!profileCompletedAt && isMember && contactMissing, needsTerms: !termsAcceptedAt, emailVerified: !!emailVerifiedAt };
  }

  /** The step after sign-up. Only allowed once: after that, role and track change through support/admin. */
  async completeProfile(id: string, dto: CompleteProfileDto, currentRefreshToken?: string) {
    // New tokens must keep the "Remember me" choice made at sign-in
    const remember = !(currentRefreshToken && this.jwt.decode(currentRefreshToken)?.s);
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id } });
    if (user.role !== Role.STUDENT && user.role !== Role.PARENT) throw new BadRequestException('This account does not need this step');
    if (dto.phone2 && dto.phone2 === dto.phone) throw new BadRequestException('The second mobile must be different from the first one');
    if (user.profileCompletedAt) {
      // Already set up: only fill in a missing mobile / parent mobile; role and track stay as they are
      const student = user.role === Role.STUDENT;
      if (user.phone && (!student || user.parentPhone)) throw new BadRequestException('Your profile is already complete');
      if (student && !dto.parentPhone) throw new BadRequestException("Enter your parent's mobile number");
      return this.issue(await this.prisma.user.update({ where: { id }, data: { phone: dto.phone, ...(student ? { parentPhone: dto.parentPhone, ...(dto.phone2 ? { phone2: dto.phone2 } : {}) } : {}) } }), remember);
    }
    if (!user.termsAcceptedAt && dto.acceptTerms !== true) throw new BadRequestException('Please accept the Terms and Privacy Policy to continue');
    const isParent = dto.accountType === 'PARENT';
    const updated = await this.prisma.user.update({
      where: { id },
      data: {
        role: isParent ? Role.PARENT : Role.STUDENT,
        track: isParent ? null : dto.track,
        grade: !isParent && dto.track === 'SCHOOL' ? dto.grade ?? null : null,
        phone: dto.phone,
        phone2: isParent ? null : dto.phone2 || null,
        parentPhone: isParent ? null : dto.parentPhone,
        profileCompletedAt: new Date(),
        ...(user.termsAcceptedAt ? {} : { termsAcceptedAt: new Date(), termsVersion: TERMS_VERSION }),
      },
    });
    // The role is inside the access token, so hand out fresh tokens
    return this.issue(updated, remember);
  }

  private async issue(user: User, remember = true) {
    const accessToken = await this.jwt.signAsync(
      { sub: user.id, role: user.role, email: user.email },
      { secret: this.config.getOrThrow('JWT_ACCESS_SECRET'), expiresIn: '15m' },
    );
    const refreshToken = await this.jwt.signAsync(
      { sub: user.id, n: randomBytes(8).toString('hex'), ...(remember ? {} : { s: 1 }) },
      { secret: this.config.getOrThrow('JWT_REFRESH_SECRET'), expiresIn: remember ? '30d' : '1d' },
    );
    await this.prisma.user.update({ where: { id: user.id }, data: { refreshTokenHash: await argon2.hash(refreshToken) } });
    return { accessToken, refreshToken, remember, user: { id: user.id, name: user.name, email: user.email, role: user.role, track: user.track } };
  }
}
