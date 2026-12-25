import { Equals, IsBoolean, IsEmail, IsEnum, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import { Grade, Track } from '@prisma/client';

export const EG_MOBILE = /^01[0125]\d{8}$/;
/** The optional second mobile: a number, or an empty string to remove it */
export const EG_MOBILE_OR_EMPTY = /^(01[0125]\d{8})?$/;
export const PHONE2_MESSAGE = 'Enter the second mobile like 01012345678, or leave it empty';

export class RegisterDto {
  @IsString() @MinLength(2) name!: string;
  @IsEmail() email!: string;
  @IsString() @MinLength(8) @MaxLength(128) password!: string;
  @IsOptional() @Matches(EG_MOBILE, { message: 'Enter an Egyptian mobile number like 01012345678' }) phone?: string;
  @IsOptional() @Matches(EG_MOBILE, { message: "Enter your parent's Egyptian mobile number like 01012345678" }) parentPhone?: string;
  /** Optional: the web asks for it after sign-up (complete-profile). The mobile app may still send it here. */
  @IsOptional() @IsIn(['STUDENT', 'PARENT']) accountType?: 'STUDENT' | 'PARENT';
  @ValidateIf((o) => o.accountType === 'STUDENT') @IsEnum(Track) track?: Track;
  /** Must be true: the Terms and Privacy Policy were accepted (for under-18 students, with a parent's permission) */
  @Equals(true, { message: 'Please accept the Terms and Privacy Policy to create an account' }) acceptTerms!: boolean;
  /** Language of the site when they signed up; our emails to them use it */
  @IsOptional() @IsIn(['en', 'ar']) language?: 'en' | 'ar';
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MaxLength(128) password!: string;
  /** "Remember me": 30 days when true (default), otherwise until the browser closes, or after a day without use */
  @IsOptional() @IsBoolean() remember?: boolean;
}

export class VerifyEmailDto {
  @IsString() token!: string;
}

export class ForgotPasswordDto {
  @IsEmail() email!: string;
}

export class ResetPasswordDto {
  @IsString() token!: string;
  @IsString() @MinLength(8) @MaxLength(128) password!: string;
}

export class GoogleDto {
  /** The Google ID token (JWT) returned by Google Identity Services */
  @IsString() credential!: string;
  /** Only needed the first time, when the account is created */
  @IsOptional() @IsIn(['STUDENT', 'PARENT']) accountType?: 'STUDENT' | 'PARENT';
  @ValidateIf((o) => o.accountType === 'STUDENT') @IsEnum(Track) track?: Track;
  /** Needed only when the account is created */
  @IsOptional() acceptTerms?: boolean;
  @IsOptional() @IsIn(['en', 'ar']) language?: 'en' | 'ar';
  @IsOptional() @IsBoolean() remember?: boolean;
}

/** The step right after sign-up: who they are, their track and a mobile number. */
export class CompleteProfileDto {
  @IsIn(['STUDENT', 'PARENT']) accountType!: 'STUDENT' | 'PARENT';
  @ValidateIf((o) => o.accountType === 'STUDENT') @IsEnum(Track) track?: Track;
  @Matches(EG_MOBILE, { message: 'Enter an Egyptian mobile number like 01012345678' }) phone!: string;
  /** Students, optional: another number of their own */
  @IsOptional() @Matches(EG_MOBILE_OR_EMPTY, { message: PHONE2_MESSAGE }) phone2?: string;
  /** School-track students: which secondary-school year they are in */
  @IsOptional() @IsEnum(Grade) grade?: Grade;
  /** Students: a parent's or guardian's mobile, different from their own */
  @ValidateIf((o) => o.accountType === 'STUDENT') @Matches(EG_MOBILE, { message: "Enter your parent's Egyptian mobile number like 01012345678" }) parentPhone?: string;
  /** Required when they have not accepted the Terms yet (Google sign-up without ticking the box) */
  @IsOptional() acceptTerms?: boolean;
}
