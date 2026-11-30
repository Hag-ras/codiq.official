'use client';
import { forwardRef, useState, type InputHTMLAttributes } from 'react';
import { Input, cx } from './ui';
import { useT } from './i18n-provider';

/** Password field with an eye button that shows or hides what was typed. */
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputHTMLAttributes<HTMLInputElement>, 'type'>>(function PasswordInput({ className, ...p }, ref) {
  const t = useT();
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <Input {...p} ref={ref} type={shown ? 'text' : 'password'} className={cx('pe-11', className)} />
      <button
        type="button"
        onClick={(e) => { e.preventDefault(); setShown((s) => !s); }}
        aria-label={shown ? t('Hide password') : t('Show password')}
        aria-pressed={shown}
        className="absolute inset-y-0 end-0 grid w-11 place-items-center text-muted hover:text-ink"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
          {shown && <path d="M3 3l18 18" />}
        </svg>
      </button>
    </span>
  );
});
