import type { MetadataRoute } from 'next';
import { HOME_LANGUAGES, SITE } from '@/lib/seo';
import { TRACK_PAGES } from '@/lib/tracks';

const languages = Object.fromEntries(Object.entries(HOME_LANGUAGES).map(([k, v]) => [k, v === '/' ? SITE : `${SITE}${v}`]));

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE, changeFrequency: 'weekly', priority: 1, alternates: { languages } },
    { url: `${SITE}/ar`, changeFrequency: 'weekly', priority: 0.9, alternates: { languages } },
    { url: `${SITE}/pricing`, changeFrequency: 'weekly', priority: 0.9 },
    ...TRACK_PAGES.map((x) => ({ url: `${SITE}/tracks/${x.slug}`, changeFrequency: 'weekly' as const, priority: 0.8 })),
    { url: `${SITE}/about`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE}/terms`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
  ];
}
