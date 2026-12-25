import type { NextConfig } from 'next';

const dev = process.env.NODE_ENV !== 'production';

// Allowed sources. Extra entries are what this app really loads: Google sign-in, the YouTube player,
// Pyodide (Python in the code editor, from a blob worker), LiveKit (its own wss host) and files from storage.
const csp = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'self'", // /record/... frames itself, so 'self' and not 'none'
  "form-action 'self'",
  `script-src 'self' 'unsafe-inline' ${dev ? "'unsafe-eval'" : "'wasm-unsafe-eval'"} https://accounts.google.com https://www.youtube.com https://cdn.jsdelivr.net https://unpkg.com`,
  "style-src 'self' 'unsafe-inline' https://accounts.google.com",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https: wss:" + (dev ? ' http://localhost:* ws://localhost:*' : ''),
  "frame-src 'self' https://accounts.google.com https://www.youtube-nocookie.com https://www.youtube.com",
  "worker-src 'self' blob:",
  "media-src 'self' blob: https:",
  ...(dev ? [] : ['upgrade-insecure-requests']),
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), display-capture=(self), geolocation=(), payment=()' },
  ...(dev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]),
];

// The browser talks to /api on the same origin; Next proxies to NestJS.
// This keeps auth cookies first-party and lets middleware read them.
const config: NextConfig = {
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  async rewrites() {
    return [{ source: '/links', destination: '/links.html' }, { source: '/api/:path*', destination: `${process.env.API_URL ?? 'http://localhost:4000'}/api/:path*` }];
  },
};

export default config;
