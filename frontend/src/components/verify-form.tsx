'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLang } from './i18n-provider';
import { Button, Input } from './ui';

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
      <Input
        value={serial}
        onChange={(e) => setSerial(e.target.value)}
        dir="ltr"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
        placeholder={ar ? 'الرقم التسلسلي، مثال: CQ-XXXX-XXXX' : 'Serial number, e.g. CQ-XXXX-XXXX'}
        aria-label={ar ? 'الرقم التسلسلي للشهادة' : 'Certificate serial number'}
        className="flex-1 font-mono !text-base"
      />
      <Button type="submit">{ar ? 'تحقق' : 'Check'}</Button>
    </form>
  );
}
