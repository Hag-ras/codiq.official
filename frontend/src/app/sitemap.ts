import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/seo';

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE}/pricing`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${SITE}/pricing?track=KIDS`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${SITE}/pricing?track=SCHOOL`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${SITE}/pricing?track=COLLEGE`, changeFrequency: 'weekly', priority: 0.7 },
    { url: `${SITE}/about`, changeFrequency: 'monthly', priority: 0.6 },
    { url: `${SITE}/terms`, changeFrequency: 'yearly', priority: 0.2 },
    { url: `${SITE}/privacy`, changeFrequency: 'yearly', priority: 0.2 },
  ];
}
