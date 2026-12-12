import { SiteFooter, SiteHeader } from '@/components/site';
import { PricingGrid } from '@/components/pricing-grid';
import { publicApi } from '@/lib/server-api';
import { getT } from '@/lib/i18n-server';
import type { Metadata } from 'next';
import { JsonLd } from '@/components/json-ld';
import { languages, pageMeta, SITE, SITE_NAME } from '@/lib/seo';
import type { Package, Track } from '@/lib/types';

export const metadata: Metadata = pageMeta('/pricing', 'Programming class packages and prices in Egypt', 'Codiq packages for kids, school and college programming classes. Pay once or monthly with card, Fawry, wallet or InstaPay. Every session has a recording, materials, an assignment and a quiz.', { alternates: { canonical: '/pricing', languages: languages('/pricing', '/ar/pricing') } });

export default async function PricingPage({ searchParams }: { searchParams: Promise<{ track?: Track }> }) {
  const { track } = await searchParams;
  const t = await getT();
  const packages = await publicApi<Package[]>('/packages').catch(() => [] as Package[]);
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-5 pt-14">
        <h1 className="font-mono text-[clamp(34px,5vw,52px)] font-bold tracking-[-0.04em]">{t('Packages')}</h1>
        <p className="mt-2 mb-8 max-w-xl text-[17px] text-[#4a4945]">
          {t('Every session includes a recording, materials, an assignment and a quiz. Pay once or monthly; installments on selected packages.')}
        </p>
        <PricingGrid packages={packages} initialTrack={track} />
      </main>
      {packages.length > 0 && (
        <JsonLd data={{ '@context': 'https://schema.org', '@graph': packages.map((p) => ({
          '@type': 'Course', name: p.name, description: p.description || `${p.name}: programming classes at Codiq`, url: `${SITE}/pricing?track=${p.track}`,
          provider: { '@type': 'EducationalOrganization', name: SITE_NAME, url: SITE },
          offers: [
            { '@type': 'Offer', price: p.priceOneTime / 100, priceCurrency: 'EGP', category: 'One-time', availability: 'https://schema.org/InStock', url: `${SITE}/pricing?track=${p.track}` },
            ...(p.priceMonthly ? [{ '@type': 'Offer', price: p.priceMonthly / 100, priceCurrency: 'EGP', category: 'Monthly', availability: 'https://schema.org/InStock', url: `${SITE}/pricing?track=${p.track}` }] : []),
          ],
        })) }} />
      )}
      <SiteFooter />
    </>
  );
}
