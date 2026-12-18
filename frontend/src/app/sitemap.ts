import type { MetadataRoute } from 'next';
import { languages, SITE } from '@/lib/seo';
import { TRACK_PAGES, trackPath } from '@/lib/tracks';

const full = (path: string) => (path === '/' ? SITE : `${SITE}${path}`);

/** An English page and its Arabic twin, each listing both. */
function pair(en: string, ar: string, priority: number): MetadataRoute.Sitemap {
  const alternates = { languages: Object.fromEntries(Object.entries(languages(en, ar)).map(([k, v]) => [k, full(v)])) };
  return [en, ar].map((path) => ({ url: full(path), changeFrequency: 'weekly' as const, priority, alternates }));
}

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    ...pair('/', '/ar', 1),
    ...pair('/pricing', '/ar/pricing', 0.9),
    ...TRACK_PAGES.flatMap((x) => pair(trackPath(x.slug, 'en'), trackPath(x.slug, 'ar'), 0.8)),
    ...pair('/about', '/ar/about', 0.6),
    ...pair('/level-quiz', '/ar/level-quiz', 0.7),
    ...pair('/verify', '/ar/verify', 0.4),
    { url: `${SITE}/terms`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
  ];
}
