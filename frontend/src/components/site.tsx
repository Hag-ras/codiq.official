import { SOCIALS } from '@/lib/seo';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { ButtonLink, Logo } from './ui';
import { Preferences } from './preferences';
import { MobileNav } from './mobile-nav';
import { getLang, getT } from '@/lib/i18n-server';
import { TRACK_PAGES, trackPath } from '@/lib/tracks';

export async function SiteHeader() {
  const t = await getT();
  const signedIn = (await cookies()).has('refresh_token');
  const p = (await getLang()) === 'ar' ? '/ar' : '';
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-paper/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3 sm:gap-4 sm:px-5 sm:py-3.5">
        <Link href={p || '/'} aria-label="Codiq home" className="shrink-0"><Logo /></Link>
        <nav className="hidden items-center gap-7 text-[15px] md:flex">
          <Link href={`${p}/#tracks`.replace('/ar/#', '/ar#')} className="hover:text-clay">{t('Our courses')}</Link>
          <Link href={`${p}/pricing`} className="hover:text-clay">{t('Packages')}</Link>
          <Link href={`${p}/#how`.replace('/ar/#', '/ar#')} className="hover:text-clay">{t('How it works')}</Link>
        </nav>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-2 max-md:hidden">
            <Preferences className="me-1" />
            {signedIn ? (
              <ButtonLink href="/dashboard">{t('Dashboard')}</ButtonLink>
            ) : (
              <>
                <ButtonLink href="/login" variant="ghost">{t('Log in')}</ButtonLink>
                <ButtonLink href="/signup">{t('Get started')}</ButtonLink>
              </>
            )}
          </div>
          <MobileNav
            label="Menu"
            items={[
              { href: `${p}/#tracks`.replace('/ar/#', '/ar#'), label: t('Our courses') },
              { href: `${p}/pricing`, label: t('Packages') },
              { href: `${p}/#how`.replace('/ar/#', '/ar#'), label: t('How it works') },
              ...(signedIn ? [] : [{ href: '/login', label: t('Log in') }]),
            ]}
          >
            <Preferences className="justify-center" />
            <ButtonLink href={signedIn ? '/dashboard' : '/signup'} className="w-full">{signedIn ? t('Dashboard') : t('Get started')}</ButtonLink>
          </MobileNav>
        </div>
      </div>
    </header>
  );
}

const ICONS: Record<(typeof SOCIALS)[number]['name'], React.ReactNode> = {
  Instagram: <><rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" strokeWidth="1.8" /><circle cx="17.2" cy="6.8" r="1.1" fill="currentColor" /></>,
  Facebook: <path fill="currentColor" d="M13.6 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.5-1.5h1.6V4.3c-.3 0-1.200-.1-2.300-.1-2.300 0-3.900 1.400-3.900 4v2.200H7.900v3h2.600V21h3.100z" />,
  TikTok: <path fill="currentColor" d="M16.600 3c.3 2.200 1.600 3.600 3.900 3.800v3c-1.400 0-2.700-.4-3.900-1.200v5.900a5.900 5.900 0 11-5.900-5.900c.3 0 .6 0 .9.1v3.100a2.900 2.900 0 102 2.800V3h3z" />,
  YouTube: <><rect x="2.500" y="5.500" width="19" height="13" rx="4" fill="none" stroke="currentColor" strokeWidth="1.8" /><path fill="currentColor" d="M10 9.200v5.600l4.800-2.800z" /></>,
  LinkedIn: <path fill="currentColor" d="M4.500 9h3v10.500h-3zM6 4a1.800 1.800 0 110 3.600A1.800 1.800 0 016 4zm4 5h2.900v1.500c.5-.9 1.600-1.700 3.200-1.700 3.100 0 3.700 2 3.700 4.700v6h-3v-5.300c0-1.300 0-2.900-1.800-2.900s-2 1.400-2 2.800v5.400h-3z" />,
  X: <path fill="currentColor" d="M17.800 3.500h3L14.200 11l7.800 9.500h-6.100l-4.800-5.800-5.500 5.800H2.600l7-7.900L2.100 3.500h6.200l4.300 5.300zm-1 15.300h1.700L7.400 5.200H5.600z" />,
};
function SocialIcon({ name }: { name: (typeof SOCIALS)[number]['name'] }) {
  return <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>;
}

export async function SiteFooter() {
  const t = await getT();
  const lang = await getLang();
  const p = lang === 'ar' ? '/ar' : '';
  return (
    <>
    <footer className="mt-16 bg-night text-day">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 py-6">
        <div className="flex flex-col gap-2">
          <Logo dark />
          <span className="font-mono text-sm text-[#b4b2ac]">{t('Think it. Code it.')}</span>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#b4b2ac]">
          {TRACK_PAGES.map((x) => <Link key={x.slug} href={trackPath(x.slug, lang)} className="hover:text-day">{lang === 'ar' ? `مسار ${x.ar.name}` : `${x.en.name} track`}</Link>)}
          <Link href={`${p}/about`} className="hover:text-day">{lang === 'ar' ? 'عن كوديك' : t('About')}</Link>
          {lang === 'en' && <a href="/ar" hrefLang="ar" lang="ar" className="hover:text-day">العربية</a>}
          <Link href={`${p}/terms`} className="hover:text-day">{t('Terms')}</Link>
          <Link href={`${p}/privacy`} className="hover:text-day">{t('Privacy')}</Link>
          <span>© {new Date().getFullYear()} Codiq</span>
        </div>
        <div className="flex items-center gap-2">
          {SOCIALS.map((x) => (
            <a key={x.name} href={x.url} target="_blank" rel="me noopener noreferrer" aria-label={x.name} title={x.name}
              className="grid size-11 place-items-center rounded-full border border-white/15 text-[#b4b2ac] transition hover:border-day hover:text-day">
              <SocialIcon name={x.name} />
            </a>
          ))}
        </div>
      </div>
    </footer>
    </>
  );
}
