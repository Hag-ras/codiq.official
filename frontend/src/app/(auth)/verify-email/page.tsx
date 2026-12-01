'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ButtonLink } from '@/components/ui';
import { useT } from '@/components/i18n-provider';

/** The page the link in the confirmation email opens. */
export default function VerifyEmailPage() {
  const t = useT();
  const [state, setState] = useState<{ kind: 'working' } | { kind: 'done' } | { kind: 'failed'; message: string }>({ kind: 'working' });

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('token');
    if (!token) return setState({ kind: 'failed', message: 'This confirmation link is incomplete.' });
    api('/auth/verify-email', { method: 'POST', json: { token } })
      .then(() => setState({ kind: 'done' }))
      .catch((e: Error) => setState({ kind: 'failed', message: e.message }));
  }, []);

  if (state.kind === 'working') return <p className="py-10 text-center text-muted">{t('Confirming your email…')}</p>;
  if (state.kind === 'done')
    return (
      <>
        <h1 className="font-mono text-2xl font-bold tracking-[-0.03em]">{t('Email confirmed')}</h1>
        <p className="mt-2 text-[15px] text-[#4a4945]">{t('Thank you! Your email address is confirmed.')}</p>
        <ButtonLink href="/dashboard" className="mt-6">{t('Go to my dashboard')}</ButtonLink>
      </>
    );
  return (
    <>
      <h1 className="font-mono text-2xl font-bold tracking-[-0.03em]">{t('This link did not work')}</h1>
      <p className="mt-2 text-[15px] text-[#4a4945]">{t(state.message)}</p>
      <ButtonLink href="/dashboard" className="mt-6">{t('Go to my dashboard')}</ButtonLink>
    </>
  );
}
