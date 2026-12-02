import Link from 'next/link';
import { SiteFooter, SiteHeader } from '@/components/site';
import { ButtonLink } from '@/components/ui';
import { JsonLd } from '@/components/json-ld';
import { translate } from '@/lib/i18n';
import { FAQ, HOME_LANGUAGES, pageMeta, SITE } from '@/lib/seo';
import { TRACK_PAGES } from '@/lib/tracks';

const TITLE = 'كوديك: كورسات برمجة أونلاين في مصر للأطفال والثانوي والجامعة';
const ABOUT = 'كوديك (Codiq) أكاديمية برمجة أونلاين للطلاب في مصر. حصص لايف ومتسجلة للأطفال من ٨ لـ ١٦ سنة، وطلاب أولى ثانوي على منهج الوزارة، وطلاب الجامعة. كل حصة معاها تسجيل ومواد وتكليف وكويز.';
const base = pageMeta('/ar', TITLE, ABOUT);

export const metadata = { ...base, title: { absolute: TITLE }, alternates: { canonical: '/ar', languages: HOME_LANGUAGES }, openGraph: { ...base.openGraph, locale: 'ar_EG', alternateLocale: ['en_EG'] } };

/** The Arabic front door. It has its own address so searches in Arabic can find it (middleware shows the whole page in Arabic). */
export default function ArabicHome() {
  const t = (key: string) => translate('ar', key);
  const h2 = 'mt-10 font-mono text-2xl font-bold';
  return (
    <>
      <SiteHeader />
      <main lang="ar" dir="rtl" className="mx-auto max-w-3xl px-5 pt-14">
        <h1 className="text-[clamp(30px,5vw,46px)] leading-snug font-bold">{TITLE}</h1>
        <p className="mt-4 text-lg leading-loose text-[#4a4945]">{ABOUT}</p>
        <p className="mt-3 text-[17px] leading-loose text-[#4a4945]">بنعلّم الطالب إزاي يفهم ويتعلم البرمجة، مش إزاي يحفظ الكود.</p>
        <div className="mt-6 flex flex-wrap gap-3"><ButtonLink href="/pricing">{t('See packages')}</ButtonLink><ButtonLink href="/signup" variant="secondary">{t('Create an account')}</ButtonLink></div>
        <h2 className={h2}>{t('Three tracks, one school')}</h2>
        <div className="mt-4 flex flex-col gap-4">
          {TRACK_PAGES.map((x) => (
            <div key={x.slug} className="rounded-2xl border border-line bg-white p-5">
              <h3 className="text-xl font-bold"><Link href={`/tracks/${x.slug}`} className="underline">{x.ar.title}</Link></h3>
              <p className="mt-2 leading-loose text-[#4a4945]">{x.ar.answer}</p>
            </div>
          ))}
        </div>
        <h2 className={h2}>{t('Questions parents and students ask')}</h2>
        <div className="mt-4 flex flex-col gap-5">
          {FAQ.map(([q, a]) => <div key={q}><h3 className="text-[17px] font-semibold">{t(q)}</h3><p className="mt-1 leading-loose text-[#4a4945]">{t(a)}</p></div>)}
        </div>
      </main>
      <JsonLd data={{ '@context': 'https://schema.org', '@graph': [
        { '@type': 'WebPage', '@id': `${SITE}/ar#page`, url: `${SITE}/ar`, name: TITLE, description: ABOUT, inLanguage: 'ar-EG', isPartOf: { '@id': `${SITE}/#site` }, about: { '@id': `${SITE}/#org` } },
        { '@type': 'FAQPage', inLanguage: 'ar-EG', mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: t(q), acceptedAnswer: { '@type': 'Answer', text: t(a) } })) },
      ] }} />
      <SiteFooter />
    </>
  );
}
