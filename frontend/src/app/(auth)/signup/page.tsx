'use client';
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '@/lib/api';
import { Button, Field, Input } from '@/components/ui';
import { PasswordInput } from '@/components/password-input';
import { GoogleButton, OrDivider } from '@/components/google-button';
import { safeNext } from '@/lib/safe-next';
import { trackSignup } from '@/components/site-tracker';
import { useLang, useT } from '@/components/i18n-provider';

// Student/parent, track and the parent's mobile are asked on the next step (/complete-profile), for email and Google sign-ups alike
const schema = z.object({
  name: z.string().min(2, 'Enter your full name'),
  email: z.string().email('Enter a valid email'),
  phone: z.string().regex(/^01[0125]\d{8}$/, 'Use an Egyptian mobile like 01012345678'),
  password: z.string().min(8, 'At least 8 characters'),
  acceptTerms: z.boolean().refine((v) => v === true, 'Please accept the Terms and Privacy Policy'),
});
type Values = z.infer<typeof schema>;

function SignupForm() {
  const t = useT();
  const lang = useLang();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const fromGoogle = params.get('google') === '1';
  const [error, setError] = useState('');
  // Until the page's JavaScript is ready a submit would be a plain form post and could put the password in the URL
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  const { register, handleSubmit, watch, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { acceptTerms: false },
  });
  const accepted = watch('acceptTerms');

  const onSubmit = handleSubmit(async (v) => {
    setError('');
    try {
      await api('/auth/register', { method: 'POST', json: { ...v, language: lang } });
      trackSignup();
      router.replace(next);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  });

  return (
    <>
      <h1 className="font-mono text-2xl font-bold tracking-[-0.03em]">{t('Create an account')}</h1>
      <p className="mt-1 mb-6 text-[15px] text-muted">
        {t('Already have one?')} <Link href={`/login?next=${encodeURIComponent(next)}`} className="font-semibold text-ink underline">{t('Log in')}</Link>
      </p>
      {fromGoogle && (
        <p className="mb-4 rounded-lg bg-[#f6ecd6] px-3 py-2 text-sm text-[#7a5a17]">
          {t("We couldn't find a Codiq account for that Google email. Continue with Google below to create one.")}
        </p>
      )}
      <form method="post" onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label={t('Full name')} error={formState.errors.name?.message}><Input autoComplete="name" {...register('name')} /></Field>
        <Field label={t('Email')} error={formState.errors.email?.message}><Input type="email" autoComplete="email" {...register('email')} /></Field>
        <Field label={t('Mobile')} error={formState.errors.phone?.message && t(formState.errors.phone.message)}><Input inputMode="numeric" autoComplete="tel" placeholder="01012345678" {...register('phone')} /></Field>
        <Field label={t('Password')} error={formState.errors.password?.message}><PasswordInput autoComplete="new-password" {...register('password')} /></Field>
        <div>
          <label className="flex items-start gap-2.5 text-sm leading-relaxed">
            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-(--color-clay)" {...register('acceptTerms')} />
            <span>
              {t('I accept the')} <Link href="/terms" target="_blank" className="font-semibold underline">{t('Terms of Use')}</Link> {t('and')} <Link href="/privacy" target="_blank" className="font-semibold underline">{t('Privacy Policy')}</Link>.{' '}
              {t("If I'm under 18, my parent or guardian knows about this account and agrees.")}
            </span>
          </label>
          {formState.errors.acceptTerms && <p className="mt-1 text-sm text-danger">{t(formState.errors.acceptTerms.message ?? '')}</p>}
        </div>
        {error && <p className="rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={!ready || formState.isSubmitting}>{formState.isSubmitting ? t('Creating…') : t('Create account')}</Button>
      </form>
      <OrDivider />
      <GoogleButton text="signup_with" next={next} extra={{ acceptTerms: accepted, language: lang }} />
    </>
  );
}

export default function SignupPage() {
  return <Suspense><SignupForm /></Suspense>;
}
