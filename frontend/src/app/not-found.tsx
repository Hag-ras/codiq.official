import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteFooter, SiteHeader } from '@/components/site';
import { getLang } from '@/lib/i18n-server';

export const metadata: Metadata = { title: 'Page not found' };

const TEXT = {
  en: { title: 'This page flew away.', body: 'The link may be wrong, or the page has moved.', home: 'Back home', quiz: 'Free level quiz', bird: 'The Codiq hoopoe, thinking' },
  ar: { title: 'الصفحة دي طارت.', body: 'ممكن يكون اللينك غلط، أو الصفحة اتنقلت.', home: 'ارجع للرئيسية', quiz: 'اختبار مستوى مجاني', bird: 'هدهد كوديك بيفكر' },
};

/** A sheet from a school notebook. It stays paper-coloured in both themes, so the hoopoe's dark beak never disappears. */
export default async function NotFound() {
  const lang = await getLang();
  const t = TEXT[lang];
  const p = lang === 'ar' ? '/ar' : '';
  return (
    <>
      <SiteHeader />
      <main id="main" className="grid place-items-center px-4 py-12">
        <div
          className="relative w-full max-w-md -rotate-1 rounded-[4px_8px_5px_7px] bg-day px-9 pb-9 pt-8 text-center text-night shadow-[0_18px_40px_rgb(0_0_0/0.35)]"
          style={{ backgroundImage: 'repeating-linear-gradient(transparent 0 31px, #bcd0ee80 31px 32px)' }}
        >
          <span aria-hidden className="absolute -top-3 left-1/2 h-7 w-28 -translate-x-1/2 rotate-3 bg-[#dbe7f8]/85" />
          <span aria-hidden className="absolute inset-y-0 start-5 w-0.5 bg-[#d9675f]/70" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/hodhod-think.svg" alt={t.bird} width={168} height={168} className="mx-auto" />
          <p className="-rotate-3 font-mono text-7xl font-extrabold leading-none text-[#c0392f]">404</p>
          <h1 className="mt-4 text-2xl font-extrabold">{t.title}</h1>
          <p className="mt-2 text-[#55534f]">{t.body}</p>
          <pre dir="ltr" className="mx-auto mt-5 w-fit rounded-md bg-night px-4 py-3 text-start font-mono text-[13px] leading-relaxed text-day">
            <span className="text-[#7fa8e3]">&gt;&gt;&gt;</span> find(page){'\n'}None
          </pre>
          <div className="mt-7 flex flex-wrap justify-center gap-3">
            <Link href={p || '/'} className="inline-flex min-h-11 items-center rounded-[10px] bg-[#2b62b3] px-5 font-semibold text-white shadow-[0_4px_0_#163a70] active:translate-y-1 active:shadow-none">{t.home}</Link>
            <Link href={`${p}/level-quiz`} className="inline-flex min-h-11 items-center rounded-[10px] border-2 border-night bg-white/70 px-5 font-semibold">{t.quiz}</Link>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
