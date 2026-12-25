import type { Metadata } from 'next';
import { SiteFooter, SiteHeader } from '@/components/site';
import { Hodhod } from '@/components/hodhod';
import { LevelQuiz } from '@/components/level-quiz';
import { getLang } from '@/lib/i18n-server';
import { languages, pageMeta } from '@/lib/seo';

export const metadata: Metadata = pageMeta('/level-quiz', 'Free coding level quiz', 'Answer four short questions to find your coding level, then book a free first class with Codiq.', { alternates: { canonical: '/level-quiz', languages: languages('/level-quiz', '/ar/level-quiz') } });

/** A free, no-account way in: find your level, then ask for a free first class. */
export default async function LevelQuizPage() {
  const ar = (await getLang()) === 'ar';
  return (
    <>
      <SiteHeader />
      <main lang={ar ? 'ar' : 'en'} dir={ar ? 'rtl' : 'ltr'} className="relative mx-auto max-w-3xl px-5 pt-14 pb-16">
        <Hodhod say="quiz" className="relative mb-2 ms-auto w-24 md:absolute md:end-5 md:top-5 md:w-[110px]" />
        <h1 className="font-mono text-[clamp(28px,5vw,42px)] font-bold tracking-[-0.04em]">{ar ? 'اختبار مستوى البرمجة المجاني' : 'Free coding level quiz'}</h1>
        <p className="mt-3 text-[17px] leading-relaxed text-[#4a4945]">
          {ar ? 'أربع أسئلة قصيرة تعرّفك مستواك، وبعدها تقدر تحجز أول حصة مجانية مع كوديك. من غير حساب ومن غير دفع.' : 'Four short questions to find your level, then book a free first class with Codiq. No account and no payment.'}
        </p>
        <LevelQuiz />
      </main>
      <SiteFooter />
    </>
  );
}
