import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/seo';

export default function robots(): MetadataRoute.Robots {
  return {
    // Public pages are open to everyone, including AI search crawlers; private areas are not for indexing
    rules: [{ userAgent: '*', allow: '/', disallow: ['/dashboard', '/live', '/record', '/checkout', '/login', '/signup', '/complete-profile', '/forgot-password', '/reset-password', '/verify-email', '/api'] }],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
