import type { Metadata } from 'next';
import { SiteFooter, SiteHeader } from '@/components/site';
import { VerifyForm } from '@/components/verify-form';
import { getLang } from '@/lib/i18n-server';
import { languages, pageMeta } from '@/lib/seo';

export const metadata: Metadata = pageMeta('/verify', 'Verify a Codiq certificate', 'Check that a Codiq certificate is real. Enter the serial number printed on the certificate.', { alternates: { canonical: '/verify', languages: languages('/verify', '/ar/verify') } });

/** The page the FAQ points to: anyone can check a certificate by its serial number. */
export default async function VerifyHome() {
  const ar = (await getLang()) === 'ar';
  return (
    <>
      <SiteHeader />
      <main lang={ar ? 'ar' : 'en'} dir={ar ? 'rtl' : 'ltr'} className="mx-auto max-w-xl px-5 pt-14">
        <h1 className="font-mono text-[clamp(28px,5vw,40px)] font-bold tracking-[-0.04em]">{ar ? 'التحقق من الشهادة' : 'Verify a certificate'}</h1>
        <p className="mt-3 text-[17px] leading-relaxed text-[#4a4945]">
          {ar ? 'كل شهادة من كوديك عليها رقم تسلسلي. اكتبه هنا وهنقولك لو الشهادة حقيقية، واسم الطالب والكورس وتاريخ الإصدار.' : 'Every Codiq certificate has a serial number. Enter it here and we will tell you if the certificate is real, with the student name, course and date it was issued.'}
        </p>
        <VerifyForm />
      </main>
      <SiteFooter />
    </>
  );
}
