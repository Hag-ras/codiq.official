import { FACTS, FAQ, DESCRIPTION, SITE, SOCIALS } from '@/lib/seo';
import { publicApi } from '@/lib/server-api';
import { egp } from '@/lib/format';
import type { Package } from '@/lib/types';
import { TRACK_PAGES } from '@/lib/tracks';

export const revalidate = 3600;

/** A plain-text summary for AI assistants (see llmstxt.org): what Codiq is, what it sells, and answers to common questions. */
export async function GET() {
  const packages = await publicApi<Package[]>('/packages').catch(() => [] as Package[]);
  const lines = [
    '# Codiq',
    '',
    `> ${DESCRIPTION}`,
    '',
    'Codiq is an online academy that teaches coding and programming to students in Egypt and the Middle East. Classes run live in the Codiq classroom and every session is recorded.',
    '',
    '## Key facts',
    ...FACTS.map((f) => `- ${f}`),
    '',
    '## Tracks',
    '- Kids (ages 8-16): Scratch, Python, games and animations. Short, hands-on classes.',
    '- School (Egyptian Ministry programming curriculum, secondary 1 and 2, Baccalaureate system): the curriculum, exam practice and past papers.',
    '- College: web development, data structures and algorithms, real projects.',
    '',
    '## How it works',
    '1. Pick a package: choose a track and pay once or monthly.',
    '2. Pay your way: card, Fawry, mobile wallet, InstaPay or installments.',
    '3. Learn live or recorded: join the live classroom or watch any session again.',
    '4. Practise every session: materials, an assignment and a quiz.',
    '',
    '## Pages',
    `- [Home](${SITE}): tracks, how it works, FAQ`,
    ...TRACK_PAGES.map((x) => `- [${x.en.title}](${SITE}/tracks/${x.slug}): ${x.en.answer}`),
    `- [Codiq بالعربي](${SITE}/ar): الصفحة العربية`,
    `- [About Codiq](${SITE}/about): who Codiq is and how it differs from similarly named companies`,
    `- [Packages and prices](${SITE}/pricing): all packages with prices in EGP`,
    `- [Terms of use](${SITE}/terms)`,
    `- [Privacy policy](${SITE}/privacy)`,
    '',
    ...(SOCIALS.length ? ['## Official profiles', ...SOCIALS.map((x) => `- [${x.name}](${x.url})`), ''] : []),
    '## Packages',
    ...(packages.length
      ? packages.map((p) => `- ${p.name} (${p.track.toLowerCase()} track): ${egp(p.priceOneTime)} once${p.priceMonthly ? `, or ${egp(p.priceMonthly)} per month` : ''}${p.installmentsAllowed ? ', installments available' : ''}. ${p.description}`.replace(/\s+/g, ' ').trim())
      : [`- See ${SITE}/pricing`]),
    '',
    '## Frequently asked questions',
    ...FAQ.flatMap(([q, a]) => [`### ${q}`, a, '']),
    ...TRACK_PAGES.flatMap((x) => [`## ${x.en.name} track questions`, ...x.en.faq.flatMap(([q, a]) => [`### ${q}`, a, ''])]),
    '## بالعربي',
    ...TRACK_PAGES.flatMap((x) => [`### [${x.ar.title}](${SITE}/ar/tracks/${x.slug})`, x.ar.answer, '', ...x.ar.faq.flatMap(([q, a]) => [`#### ${q}`, a, ''])]),
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
