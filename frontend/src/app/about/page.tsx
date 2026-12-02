import Link from 'next/link';
import type { Metadata } from 'next';
import { SiteFooter, SiteHeader } from '@/components/site';
import { JsonLd } from '@/components/json-ld';
import { DESCRIPTION, FACTS, SITE, SITE_NAME, SOCIALS } from '@/lib/seo';

export const metadata: Metadata = {
  title: 'About Codiq: online programming academy in Egypt',
  description: 'Codiq is an online programming academy in Egypt, found at codiq.academy. Live and recorded classes for kids, school and college students.',
  alternates: { canonical: '/about' },
};

/** The page that says, in plain words, who Codiq is. Search engines and AI assistants use it to tell Codiq apart from similarly named companies. */
export default function About() {
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-5 pt-14">
        <h1 className="font-mono text-[clamp(34px,5vw,52px)] font-bold tracking-[-0.04em]">About Codiq</h1>
        <p className="mt-4 text-lg leading-relaxed text-[#4a4945]">{DESCRIPTION}</p>
        <p className="mt-4 text-[17px] leading-relaxed text-[#4a4945]">
          Codiq (codiq.academy) is its own academy, written <strong>Codiq</strong> and run from Egypt. It is not related to other companies with similar names, such as CodeIQ, CodeKick or Codai.
        </p>
        <h2 className="mt-10 font-mono text-2xl font-bold tracking-[-0.03em]">Codiq at a glance</h2>
        <ul className="mt-4 flex list-disc flex-col gap-2 ps-5 text-[17px] leading-relaxed text-[#4a4945]">
          {FACTS.map((f) => <li key={f}>{f}</li>)}
        </ul>
        {SOCIALS.length > 0 && (
          <p className="mt-8 text-[17px]">Find us on {SOCIALS.map((x, i) => <span key={x.name}>{i ? ', ' : ''}<a href={x.url} rel="me noopener noreferrer" target="_blank" className="font-semibold underline">{x.name}</a></span>)}.</p>
        )}
        <p className="mt-10"><Link href="/pricing" className="font-semibold underline">See packages and prices</Link></p>
      </main>
      <JsonLd data={{ '@context': 'https://schema.org', '@type': 'AboutPage', url: `${SITE}/about`, name: 'About Codiq', about: { '@id': `${SITE}/#org` }, isPartOf: { '@id': `${SITE}/#site` }, description: DESCRIPTION, publisher: { '@type': 'EducationalOrganization', name: SITE_NAME, url: SITE } }} />
      <SiteFooter />
    </>
  );
}
