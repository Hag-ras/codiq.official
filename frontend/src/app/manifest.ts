import type { MetadataRoute } from 'next';
import { DESCRIPTION, SITE_NAME, TAGLINE } from '@/lib/seo';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME}: ${TAGLINE}`, short_name: SITE_NAME, description: DESCRIPTION, start_url: '/', display: 'browser',
    background_color: '#f5f3ee', theme_color: '#1c1d21', categories: ['education'],
    icons: [{ src: '/favicon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/apple-touch-icon-180.png', sizes: '180x180', type: 'image/png' }, { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }],
  };
}
