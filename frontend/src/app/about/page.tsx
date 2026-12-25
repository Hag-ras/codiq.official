import Link from 'next/link';
import type { Metadata } from 'next';
import { SiteFooter, SiteHeader } from '@/components/site';
import { Hodhod } from '@/components/hodhod';
import { JsonLd } from '@/components/json-ld';
import { DESCRIPTION, FACTS, languages, pageMeta, SITE, SITE_NAME, SOCIALS } from '@/lib/seo';
import { getLang } from '@/lib/i18n-server';

export const metadata: Metadata = pageMeta('/about', 'About Codiq: coding academy for Egypt and the Middle East', 'Codiq is an online coding and programming academy for Egypt and the Middle East, found at codiq.academy. Live and recorded classes for kids, school and college students.', { alternates: { canonical: '/about', languages: languages('/about', '/ar/about') } });

/** The page that says, in plain words, who Codiq is. Search engines and AI assistants use it to tell Codiq apart from similarly named companies. */
const AR = {
  title: 'عن كوديك',
  intro: 'كوديك (Codiq) أكاديمية أونلاين لتعليم البرمجة في مصر والشرق الأوسط. حصص لايف ومتسجلة للأطفال من ٨ لـ ١٥ سنة، وطلاب أولى وتانية ثانوي نظام البكالوريا على منهج الوزارة، وطلاب الجامعة. كل حصة معاها تسجيل ومواد وتكليف وكويز.',
  who: 'كوديك (codiq.academy) أكاديمية لتعليم البرمجة في مصر والشرق الأوسط، واسمها مكتوب Codiq. مالهاش علاقة بشركات تانية أسماءها شبه كده زي CodeIQ وCodeKick وCodai.',
  glance: 'كوديك في سطور',
  facts: [
    'كوديك (واسمها كمان Codiq Academy) أكاديمية أونلاين بتعلّم البرمجة للطلاب في مصر والشرق الأوسط.',
    'شعارنا: Think it. Code it.',
    'ثلاث مسارات: الأطفال (من ٨ لـ ١٥ سنة)، والمدرسة (منهج البرمجة بتاع وزارة التربية والتعليم، أولى وتانية ثانوي نظام البكالوريا)، والجامعة.',
    'الحصص لايف في فصل كوديك الأونلاين، وكل حصة بتتسجل.',
    'كل حصة فيها التسجيل ومواد المذاكرة وتكليف وكويز.',
    'الأسعار بالجنيه المصري. ادفع مرة واحدة أو شهريًا، وفيه تقسيط على باقات مختارة.',
    'بنعلّم الطالب إزاي يفهم ويتعلم البرمجة، مش إزاي يحفظ الكود.',
    'الموقع: https://codiq.academy',
    'حساباتنا الرسمية: إنستجرام @codiq.official وتيك توك @codiqofficial وصفحة Codiq على فيسبوك.',
  ],
  find: 'تلاقينا على',
  pricing: 'شوف الباقات والأسعار',
};

export default async function About() {
  const ar = (await getLang()) === 'ar';
  if (ar) {
    return (
      <>
        <SiteHeader />
        <main lang="ar" dir="rtl" className="mx-auto max-w-3xl px-5 pt-14">
          <Hodhod say="about" className="relative ms-auto w-24" />
          <h1 className="text-[clamp(32px,5vw,48px)] font-bold">{AR.title}</h1>
          <p className="mt-4 text-lg leading-loose text-[#4a4945]">{AR.intro}</p>
          <p className="mt-4 text-[17px] leading-loose text-[#4a4945]">{AR.who}</p>
          <h2 className="mt-10 text-2xl font-bold">{AR.glance}</h2>
          <ul className="mt-4 flex list-disc flex-col gap-2 ps-5 text-[17px] leading-loose text-[#4a4945]">
            {AR.facts.map((f) => <li key={f}>{f}</li>)}
          </ul>
          <p className="mt-8 text-[17px]">{AR.find} {SOCIALS.map((x, i) => <span key={x.name}>{i ? '، ' : ''}<a href={x.url} rel="me noopener noreferrer" target="_blank" className="font-semibold underline">{x.name}</a></span>)}.</p>
          <p className="mt-10"><Link href="/ar/pricing" className="font-semibold underline">{AR.pricing}</Link></p>
        </main>
        <JsonLd data={{ '@context': 'https://schema.org', '@type': 'AboutPage', url: `${SITE}/ar/about`, inLanguage: 'ar', name: AR.title, about: { '@id': `${SITE}/#org` }, isPartOf: { '@id': `${SITE}/#site` }, description: AR.intro }} />
        <SiteFooter />
      </>
    );
  }
  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-5 pt-14">
        <Hodhod say="about" className="relative ms-auto w-24" />
        <h1 className="font-mono text-[clamp(34px,5vw,52px)] font-bold tracking-[-0.04em]">About Codiq</h1>
        <p className="mt-4 text-lg leading-relaxed text-[#4a4945]">{DESCRIPTION}</p>
        <p className="mt-4 text-[17px] leading-relaxed text-[#4a4945]">
          Codiq (codiq.academy) is an academy for teaching coding and programming in Egypt and the Middle East, written <strong>Codiq</strong>. It is not related to other companies with similar names, such as CodeIQ, CodeKick or Codai.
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
