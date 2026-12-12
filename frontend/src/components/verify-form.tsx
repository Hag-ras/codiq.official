'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLang } from './i18n-provider';

/** Type the serial printed on a certificate and go to its check page. Arabic visitors stay under /ar. */
export function VerifyForm() {
  const router = useRouter();
  const lang = useLang();
  const [serial, setSerial] = useState('');
  const ar = lang === 'ar';
  const go = (e: React.FormEvent) => {
    e.preventDefault();
    const s = serial.trim().replace(/\s+/g, '');
    if (s) router.push(`${ar ? '/ar' : ''}/verify/${encodeURIComponent(s)}`);
  };
  return (
    <form onSubmit={go} className="mt-8 flex flex-col gap-3 sm:flex-row">
      <input
        value={serial}
        onChange={(e) => setSerial(e.target.value)}
        dir="ltr"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        placeholder={ar ? 'الرقم التسلسلي، مثال: CQ-XXXX-XXXX' : 'Serial number, e.g. CQ-XXXX-XXXX'}
        aria-label={ar ? 'الرقم التسلسلي للشهادة' : 'Certificate serial number'}
        className="min-h-12 flex-1 rounded-xl border border-line bg-white px-4 font-mono text-base outline-none focus:border-ink"
      />
      <button type="submit" className="min-h-12 rounded-xl bg-ink px-6 font-semibold text-white transition hover:opacity-90 active:scale-95">{ar ? 'تحقق' : 'Check'}</button>
    </form>
  );
}
