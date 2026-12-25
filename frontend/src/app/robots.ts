import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/seo';

const PRIVATE = ['/dashboard', '/live', '/record', '/checkout', '/login', '/signup', '/complete-profile', '/forgot-password', '/reset-password', '/verify-email', '/unsubscribe', '/api'];
/** AI search and answer crawlers, named on purpose so it is clear they are welcome on public pages. */
const AI_BOTS = ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-User', 'Claude-SearchBot', 'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot-Extended', 'Bingbot', 'CCBot', 'Meta-ExternalAgent', 'Amazonbot', 'DuckAssistBot'];

export default function robots(): MetadataRoute.Robots {
  return {
    // Public pages are open to everyone, including AI search crawlers; private areas are not for indexing
    rules: [{ userAgent: '*', allow: '/', disallow: PRIVATE }, ...AI_BOTS.map((userAgent) => ({ userAgent, allow: '/', disallow: PRIVATE }))],
    sitemap: `${SITE}/sitemap.xml`,
    host: SITE,
  };
}
