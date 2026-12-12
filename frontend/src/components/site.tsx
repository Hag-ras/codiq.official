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
          <Link href={`${p}/#tracks`.replace('/ar/#', '/ar#')} className="hover:text-clay">{t('Tracks')}</Link>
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
              { href: `${p}/#tracks`.replace('/ar/#', '/ar#'), label: t('Tracks') },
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

export async function SiteFooter() {
  const t = await getT();
  const lang = await getLang();
  const p = lang === 'ar' ? '/ar' : '';
  return (
    <>
    <footer className="mt-24 bg-night text-day">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-6 px-5 pt-10 pb-24">
        <div className="flex flex-col gap-2">
          <Logo dark />
          <span className="font-mono text-sm text-[#b4b2ac]">{t('Think it. Code it.')}</span>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-[#b4b2ac]">
          <Link href={`${p}/pricing`} className="hover:text-day">{t('Packages')}</Link>
          {TRACK_PAGES.map((x) => <Link key={x.slug} href={trackPath(x.slug, lang)} className="hover:text-day">{lang === 'ar' ? `مسار ${x.ar.name}` : `${x.en.name} track`}</Link>)}
          <Link href={`${p}/about`} className="hover:text-day">{lang === 'ar' ? 'عن كوديك' : t('About')}</Link>
          {lang === 'en' && <a href="/ar" hrefLang="ar" lang="ar" className="hover:text-day">العربية</a>}
          <Link href="/login" className="hover:text-day">{t('Log in')}</Link>
          <Link href={`${p}/terms`} className="hover:text-day">{t('Terms')}</Link>
          <Link href={`${p}/privacy`} className="hover:text-day">{t('Privacy')}</Link>
          {SOCIALS.map((x) => <a key={x.name} href={x.url} target="_blank" rel="me noopener noreferrer" className="hover:text-day">{x.name}</a>)}
          <span>© {new Date().getFullYear()} Codiq</span>
        </div>
      </div>
    </footer>
    </>
  );
}
