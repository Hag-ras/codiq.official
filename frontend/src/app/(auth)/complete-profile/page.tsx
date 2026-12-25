'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { api } from '@/lib/api';
import { Button, Field, Input, Select, cx } from '@/components/ui';
import { GRADE_LABEL, TRACK_AUDIENCE, TRACK_LABEL, type Grade, type Me } from '@/lib/types';
import { useT } from '@/components/i18n-provider';

const schema = z
  .object({
    accountType: z.enum(['STUDENT', 'PARENT']),
    track: z.enum(['KIDS', 'SCHOOL', 'COLLEGE']).optional(),
    grade: z.enum(['SEC_1', 'SEC_2']).optional(),
    phone: z.string().regex(/^01[0125]\d{8}$/, 'Use an Egyptian mobile like 01012345678'),
    phone2: z.string().regex(/^(01[0125]\d{8})?$/, 'Use an Egyptian mobile like 01012345678'),
    parentPhone: z.string(),
    acceptTerms: z.boolean(),
  })
  .refine((v) => v.accountType === 'PARENT' || !v.phone2 || v.phone2 !== v.phone, { path: ['phone2'], message: 'The second mobile must be different from the first one' })
  .refine((v) => v.accountType === 'PARENT' || !!v.track, { path: ['track'], message: 'Choose a track' })
  .refine((v) => v.accountType === 'PARENT' || v.track !== 'SCHOOL' || !!v.grade, { path: ['grade'], message: 'Choose your school year' })
  .refine((v) => v.accountType === 'PARENT' || /^01[0125]\d{8}$/.test(v.parentPhone), { path: ['parentPhone'], message: "Enter your parent's mobile like 01012345678" });
type Values = z.infer<typeof schema>;

/** Right after sign-up (email or Google): who they are, their track and a mobile number. The dashboard waits for this. */
export default function CompleteProfilePage() {
  const t = useT();
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');
  const { register, handleSubmit, watch, setValue, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { accountType: 'STUDENT', track: 'KIDS', phone: '', phone2: '', parentPhone: '', acceptTerms: false },
  });
  const type = watch('accountType');

  useEffect(() => {
    api<Me>('/auth/me')
      .then((m) => {
        if (m.profileComplete) router.replace('/dashboard');
        else {
          setMe(m);
          if (m.phone) setValue('phone', m.phone);
          if (m.parentPhone) setValue('parentPhone', m.parentPhone);
          if (m.contactOnly) setValue('accountType', m.role === 'PARENT' ? 'PARENT' : 'STUDENT');
        }
      })
      .catch(() => router.replace('/login?next=/complete-profile'));
  }, [router, setValue]);

  const onSubmit = handleSubmit(async (v) => {
    setError('');
    if (me?.needsTerms && !v.acceptTerms) return setError(t('Please accept the Terms and Privacy Policy'));
    try {
      await api('/auth/complete-profile', {
        method: 'POST',
        json: { accountType: v.accountType, track: v.accountType === 'STUDENT' ? v.track : undefined, grade: v.accountType === 'STUDENT' && v.track === 'SCHOOL' ? v.grade : undefined, phone: v.phone, phone2: v.accountType === 'STUDENT' && v.phone2 ? v.phone2 : undefined, parentPhone: v.accountType === 'STUDENT' ? v.parentPhone : undefined, acceptTerms: v.acceptTerms || undefined },
      });
      router.replace('/dashboard');
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  });

  if (!me) return <p className="py-10 text-center text-muted">{t('Loading…')}</p>;

  return (
    <>
      <h1 className="font-mono text-2xl font-bold tracking-[-0.03em]">{t('Complete your profile')}</h1>
      <p className="mt-1 mb-6 text-[15px] text-muted">{t('Welcome, {name}! A few details so we can set up the right classes for you.').replace('{name}', me.name.split(' ')[0])}</p>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        {me.contactOnly && <p className="rounded-lg bg-paper px-3 py-2 text-sm">{t('We now need a mobile number for every account, and a parent\'s mobile for students. Please add them to continue.')}</p>}
        {!me.contactOnly && <div className="grid grid-cols-2 gap-2 rounded-xl bg-paper p-1">
          {(['STUDENT', 'PARENT'] as const).map((k) => (
            <button key={k} type="button" onClick={() => { setValue('accountType', k); if (k === 'PARENT') setValue('phone2', ''); }}
              className={cx('min-h-10 rounded-lg text-sm font-semibold', type === k ? 'bg-white shadow-sm' : 'text-muted')}>
              {k === 'STUDENT' ? t("I'm a student") : t("I'm a parent")}
            </button>
          ))}
        </div>}
        {type === 'STUDENT' && !me.contactOnly && (
          <Field label={t('Track')} error={formState.errors.track?.message && t(formState.errors.track.message)}>
            <Select {...register('track')}>
              {(['KIDS', 'SCHOOL', 'COLLEGE'] as const).map((k) => <option key={k} value={k}>{t(TRACK_LABEL[k])}: {t(TRACK_AUDIENCE[k])}</option>)}
            </Select>
          </Field>
        )}
        {type === 'STUDENT' && !me.contactOnly && watch('track') === 'SCHOOL' && (
          <Field label={t('School year')} error={formState.errors.grade?.message && t(formState.errors.grade.message)}>
            <Select {...register('grade')} defaultValue="">
              <option value="" disabled>{t('Choose…')}</option>
              {(Object.keys(GRADE_LABEL) as Grade[]).map((g) => <option key={g} value={g}>{t(GRADE_LABEL[g])}</option>)}
            </Select>
          </Field>
        )}
        {type === 'PARENT' && !me.contactOnly && <p className="text-sm text-muted">{t('After signing up, link your children from your dashboard. They need their own student account first.')}</p>}
        <Field label={t('Mobile')} error={formState.errors.phone?.message && t(formState.errors.phone.message)} hint={t('Used for Fawry and wallet payments')}>
          <Input inputMode="numeric" autoComplete="tel" placeholder="01012345678" {...register('phone')} />
        </Field>
        {type === 'STUDENT' && (
          <Field label={t('Second mobile (optional)')} error={formState.errors.phone2?.message && t(formState.errors.phone2.message)} hint={t("Another number of yours, in case we can't reach the first one.")}>
            <Input inputMode="numeric" placeholder="01012345678" {...register('phone2')} />
          </Field>
        )}
        {type === 'STUDENT' && (
          <Field label={t("Parent's mobile")} error={formState.errors.parentPhone?.message && t(formState.errors.parentPhone.message)} hint={t('A parent or guardian we can reach. It can be the same as your number.')}>
            <Input inputMode="numeric" placeholder="01012345678" {...register('parentPhone')} />
          </Field>
        )}
        {me.needsTerms && (
          <label className="flex items-start gap-2.5 text-sm leading-relaxed">
            <input type="checkbox" className="mt-1 size-4 shrink-0 accent-(--color-clay)" {...register('acceptTerms')} />
            <span>
              {t('I accept the')} <Link href="/terms" target="_blank" className="font-semibold underline">{t('Terms of Use')}</Link> {t('and')} <Link href="/privacy" target="_blank" className="font-semibold underline">{t('Privacy Policy')}</Link>.{' '}
              {type === 'STUDENT' ? t("If I'm under 18, my parent or guardian knows about this account and agrees.") : t("I confirm that I'm an adult and responsible for any child I link to my account.")}
            </span>
          </label>
        )}
        {error && <p className="rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger">{error}</p>}
        <Button type="submit" disabled={formState.isSubmitting}>{formState.isSubmitting ? t('Saving…') : t('Continue')}</Button>
      </form>
    </>
  );
}
