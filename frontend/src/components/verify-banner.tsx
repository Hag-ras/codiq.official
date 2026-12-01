'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useT } from './i18n-provider';

/** Shown to people who have not confirmed their email yet. Nothing is blocked: it is a reminder with a "send again" button. */
export function VerifyBanner({ email }: { email: string }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [error, setError] = useState('');
  const resend = async () => {
    setState('sending'); setError('');
    try { await api('/auth/resend-verification', { method: 'POST' }); setState('sent'); }
    catch (e) { setError((e as Error).message); setState('error'); }
  };
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[#e6d6a8] bg-[#f6ecd6] px-4 py-3 text-[15px] text-[#5b4410]">
      <span className="min-w-0 flex-1">
        {state === 'sent' ? t('We sent a new link to {email}. Check your inbox and Spam.', { email }) : t('Please confirm your email address. We sent a link to {email}.', { email })}
        {state === 'error' && <span className="ms-2 font-semibold text-danger">{error}</span>}
      </span>
      {state !== 'sent' && <button onClick={() => void resend()} disabled={state === 'sending'} className="rounded-lg bg-[#5b4410] px-3.5 py-1.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60">{state === 'sending' ? t('Sending…') : t('Send the link again')}</button>}
    </div>
  );
}
