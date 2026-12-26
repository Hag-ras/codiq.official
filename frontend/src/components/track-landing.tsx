import Link from 'next/link';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { SiteFooter, SiteHeader } from '@/components/site';
import { Hodhod } from '@/components/hodhod';
import { ButtonLink } from '@/components/ui';
import { JsonLd } from '@/components/json-ld';
import { getLang, getT } from '@/lib/i18n-server';
import { publicApi } from '@/lib/server-api';
import { egp } from '@/lib/format';
import { languages, pageMeta, SITE } from '@/lib/seo';
import { TRACK_PAGES, trackPath } from '@/lib/tracks';
import type { Package } from '@/lib/types';

export type TrackProps = { params: Promise<{ track: string }> };
const find = async ({ params }: TrackProps) => { const { track } = await params; return TRACK_PAGES.find((x) => x.slug === track) ?? notFound(); };

/** English lives at /tracks/x and Arabic at /ar/tracks/x (the middleware shows everything under /ar in Arabic). */
export async function trackMetadata(props: TrackProps, address: 'en' | 'ar'): Promise<Metadata> {
  const page = await find(props);
  const c = page[address === 'ar' ? 'ar' : await getLang()];
  const meta = pageMeta(trackPath(page.slug, address), c.title, c.description);
  return { ...meta, alternates: { ...meta.alternates, languages: languages(trackPath(page.slug, 'en'), trackPath(page.slug, 'ar')) } };
}

export async function TrackLanding(props: TrackProps) {
  const page = await find(props);
  const lang = await getLang();
  const t = await getT();
  const c = page[lang];
  const packages = (await publicApi<Package[]>('/packages').catch(() => [] as Package[])).filter((p) => p.track === page.id);
  const url = `${SITE}${trackPath(page.slug, lang)}`;
  const h2 = 'mt-10 font-mono text-2xl font-bold tracking-[-0.03em]';
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-5 pt-14">
        <Hodhod say="track" className="relative ms-auto w-24" />
        <span className="block size-4 rounded-[4px]" style={{ background: page.color }} />
        <h1 className="mt-4 font-mono text-[clamp(30px,5vw,46px)] leading-tight font-bold tracking-[-0.04em]">{c.title}</h1>
        <p className="mt-4 text-lg leading-relaxed text-[#4a4945]">{c.answer}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <ButtonLink href={lang === 'ar' ? '/ar/level-quiz' : '/level-quiz'}>{t('Free level quiz')}</ButtonLink>
          <ButtonLink href={`/pricing?track=${page.id}`} variant="secondary">{t('See packages')}</ButtonLink>
        </div>
        <h2 className={h2}>{lang === 'ar' ? 'هتتعلم إيه' : 'What you learn'}</h2>
        <ul className="mt-4 flex list-disc flex-col gap-2 ps-5 text-[17px] text-[#4a4945]">{c.learn.map((x) => <li key={x}>{x}</li>)}</ul>
        <h2 className={h2}>{t('How it works')}</h2>
        <p className="mt-4 text-[17px] leading-relaxed text-[#4a4945]">{t('Every session includes a recording, materials, an assignment and a quiz. Pay once or monthly; installments on selected packages.')}</p>
        {packages.length > 0 && (
          <>
            <h2 className={h2}>{t('Packages')}</h2>
            <ul className="mt-4 flex flex-col gap-3">
              {packages.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-white px-5 py-4">
                  <span className="font-semibold">{p.name}</span><span className="text-muted">{t('From')} {egp(p.priceMonthly ?? p.priceOneTime)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="mt-8 flex flex-wrap gap-3">
          <ButtonLink href={`/pricing?track=${page.id}`}>{t('See packages')}</ButtonLink>
          <ButtonLink href="/signup" variant="secondary">{t('Create an account')}</ButtonLink>
        </div>
        <h2 className={h2}>{t('Questions parents and students ask')}</h2>
        <div className="mt-4 flex flex-col gap-5">
          {c.faq.map(([q, a]) => <div key={q}><h3 className="text-[17px] font-semibold">{q}</h3><p className="mt-1 text-[16px] leading-relaxed text-[#4a4945]">{a}</p></div>)}
        </div>
        <p className="mt-10 flex flex-wrap gap-x-5 gap-y-2">{TRACK_PAGES.filter((x) => x.slug !== page.slug).map((x) => <Link key={x.slug} href={trackPath(x.slug, lang)} className="font-semibold underline">{x[lang].title}</Link>)}</p>
      </main>
      <JsonLd data={{ '@context': 'https://schema.org', '@graph': [
        { '@type': 'Course', '@id': `${url}#course`, name: c.title, description: c.answer, url, inLanguage: lang, teaches: c.learn, provider: { '@id': `${SITE}/#org` }, hasCourseInstance: { '@type': 'CourseInstance', courseMode: 'Online' } },
        { '@type': 'FAQPage', '@id': `${url}#faq`, mainEntity: c.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
        { '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Codiq', item: lang === 'ar' ? `${SITE}/ar` : SITE }, { '@type': 'ListItem', position: 2, name: c.name, item: url }] },
      ] }} />
      <SiteFooter />
    </>
  );
}
