import { FAQ, DESCRIPTION, SITE } from '@/lib/seo';
import { publicApi } from '@/lib/server-api';
import type { Package } from '@/lib/types';

export const revalidate = 3600;

/** A plain-text summary for AI assistants (see llmstxt.org): what Codiq is, what it sells, and answers to common questions. */
export async function GET() {
  const packages = await publicApi<Package[]>('/packages').catch(() => [] as Package[]);
  const lines = [
    '# Codiq',
    '',
    `> ${DESCRIPTION}`,
    '',
    'Codiq is an online programming academy in Egypt. Classes run live in the Codiq classroom and every session is recorded.',
    '',
    '## Pages',
    `- [Home](${SITE}): tracks, how it works, FAQ`,
    `- [Packages and prices](${SITE}/pricing): all packages with prices in EGP`,
    `- [Terms of use](${SITE}/terms)`,
    `- [Privacy policy](${SITE}/privacy)`,
    '',
    '## Packages',
    ...(packages.length
      ? packages.map((p) => `- ${p.name} (${p.track.toLowerCase()} track): ${p.priceOneTime} EGP once${p.priceMonthly ? `, or ${p.priceMonthly} EGP per month` : ''}${p.installmentsAllowed ? ', installments available' : ''}. ${p.description}`.replace(/\s+/g, ' ').trim())
      : [`- See ${SITE}/pricing`]),
    '',
    '## Frequently asked questions',
    ...FAQ.flatMap(([q, a]) => [`### ${q}`, a, '']),
  ];
  return new Response(lines.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}
