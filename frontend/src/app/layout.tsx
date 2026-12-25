import type { Metadata } from 'next';
import { SiteTracker } from '@/components/site-tracker';
import localFont from 'next/font/local';
import { I18nProvider } from '@/components/i18n-provider';
import { getLang } from '@/lib/i18n-server';
import { Providers } from '@/components/providers';
import { ScrollProgress } from '@/components/scroll-progress';
import { SiteBackdrop } from '@/components/site-backdrop';
import { ChatLauncher } from '@/components/chat-launcher';
import { WinterSnow } from '@/components/winter-snow';
import { JsonLd } from '@/components/json-ld';
import { DESCRIPTION, SITE, SITE_NAME, SOCIALS } from '@/lib/seo';
import { cookies } from 'next/headers';
import './globals.css';

// Fonts live in the repo (src/fonts) so a build never depends on reaching Google Fonts
const sans = localFont({ src: '../fonts/dm-sans-latin.woff2', weight: '100 1000', display: 'swap', variable: '--font-dm-sans', adjustFontFallback: false });
const arabic = localFont({
  src: [
    { path: '../fonts/cairo.ttf', weight: '200 1000' },
  ],
  display: 'swap',
  variable: '--font-noto-arabic',
  adjustFontFallback: false,
});
const mono = localFont({ src: '../fonts/jetbrains-mono-latin.woff2', weight: '100 800', display: 'swap', variable: '--font-jetbrains', adjustFontFallback: false });

// Handwriting for headings, the same pen as the /links page
const hand = localFont({ src: '../fonts/caveat.ttf', weight: '400 700', display: 'swap', variable: '--font-hand', adjustFontFallback: false });

const handAr = localFont({ src: '../fonts/aref-ruqaa-700.ttf', weight: '700', display: 'swap', variable: '--font-hand-ar', preload: false });

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'Codiq: Think it. Code it. Coding academy for Egypt and the Middle East', template: '%s | Codiq' },
  description: DESCRIPTION,
  applicationName: SITE_NAME,
  alternates: { canonical: '/' },
  icons: { icon: [{ url: '/favicon.ico', sizes: '48x48' }, { url: '/favicon-48.png', sizes: '48x48', type: 'image/png' }, { url: '/favicon-96.png', sizes: '96x96', type: 'image/png' }, { url: '/favicon-192.png', sizes: '192x192', type: 'image/png' }, { url: '/favicon.svg', type: 'image/svg+xml' }], shortcut: '/favicon.ico', apple: '/apple-touch-icon-180.png' },
  openGraph: { type: 'website', siteName: SITE_NAME, url: SITE, title: 'Codiq: Think it. Code it.', description: DESCRIPTION, locale: 'en_EG', alternateLocale: ['ar_EG'] },
  twitter: { card: 'summary_large_image', title: 'Codiq: Think it. Code it.', description: DESCRIPTION },
};

const THEME_INIT = `try{var t=localStorage.getItem('theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=t;document.documentElement.dataset.side=localStorage.getItem('side')==='rail'?'rail':'full'}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  // UI hint only (hides the chat button for staff); the API checks the real session on every request.
  let role: string | null = null;
  try { role = JSON.parse(Buffer.from((await cookies()).get('access_token')?.value.split('.')[1] ?? '', 'base64url').toString()).role ?? null; } catch { /* signed out */ }
  return (
    <html lang={lang} dir={lang === 'ar' ? 'rtl' : 'ltr'} className={`${sans.variable} ${mono.variable} ${arabic.variable} ${hand.variable} ${handAr.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: THEME_INIT }} /></head>
      <body className="flex min-h-dvh flex-col font-sans antialiased" suppressHydrationWarning>
        <I18nProvider lang={lang}><a href="#main" className="skip-link">{lang === 'ar' ? 'تخطَّ إلى المحتوى' : 'Skip to content'}</a><JsonLd data={{ '@context': 'https://schema.org', '@graph': [{ '@type': 'EducationalOrganization', '@id': `${SITE}/#org`, name: SITE_NAME, alternateName: ['Codiq Academy', 'codiq.academy', 'كوديك'], url: SITE, slogan: 'Think it. Code it.', sameAs: SOCIALS.map((x) => x.url), knowsAbout: ['Programming for kids', 'Scratch', 'Python', 'Web development', 'Data structures and algorithms', 'Egyptian Ministry programming curriculum'], description: DESCRIPTION, logo: `${SITE}/apple-touch-icon-180.png`, areaServed: [{ '@type': 'Country', name: 'Egypt' }, { '@type': 'Place', name: 'Middle East' }], image: `${SITE}/opengraph-image`, availableLanguage: ['English', 'Arabic'] }, { '@type': 'WebSite', '@id': `${SITE}/#site`, url: SITE, name: SITE_NAME, publisher: { '@id': `${SITE}/#org` }, inLanguage: ['en', 'ar'] }] }} /><SiteBackdrop /><ScrollProgress /><Providers>{children}<SiteTracker /><ChatLauncher role={role} /><WinterSnow /></Providers></I18nProvider>
      </body>
    </html>
  );
}
