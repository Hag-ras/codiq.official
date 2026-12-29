'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { chatSocket, type ThreadSummary } from '@/lib/chat';
import { api } from '@/lib/api';
import { Logo, cx } from './ui';
import { Avatar } from './avatar';
import { Preferences } from './preferences';
import { useT } from './i18n-provider';
import type { Me, Role } from '@/lib/types';

const NAV: Record<Role, [href: string, label: string][]> = {
  STUDENT: [['/dashboard', 'Home'], ['/dashboard/courses', 'Courses'], ['/dashboard/catalog', 'Packages'], ['/dashboard/sessions', 'Sessions'], ['/dashboard/assignments', 'Assignments'], ['/dashboard/exams', 'Exams'], ['/dashboard/schedule', 'Schedule'], ['/dashboard/billing', 'Billing'], ['/dashboard/support', 'Support chat'], ['/dashboard/profile', 'Profile']],
  PARENT: [['/dashboard', 'Children'], ['/dashboard/schedule', 'Schedule'], ['/dashboard/catalog', 'Packages'], ['/dashboard/billing', 'Billing'], ['/dashboard/support', 'Support chat'], ['/dashboard/profile', 'Profile']],
  INSTRUCTOR: [['/dashboard', 'Teaching'], ['/dashboard/sessions', 'My sessions'], ['/dashboard/schedule', 'Schedule'], ['/dashboard/grading', 'Grading'], ['/dashboard/support', 'Support chat'], ['/dashboard/profile', 'Profile']],
  ASSISTANT: [['/dashboard', 'Sessions'], ['/dashboard/schedule', 'Schedule'], ['/dashboard/grading', 'Grading'], ['/dashboard/inbox', 'Support inbox'], ['/dashboard/profile', 'Profile']],
  ADMIN: [
    ['/dashboard/admin', 'Overview'],
    ['/dashboard/admin/analytics', 'Analytics'],
    ['/dashboard/admin/packages', 'Courses'],
    ['/dashboard/admin/sessions', 'Sessions'],
    ['/dashboard/schedule', 'Schedule'],
    ['/dashboard/admin/payments', 'Payments'],
    ['/dashboard/admin/coupons', 'Coupons'],
    ['/dashboard/admin/leads', 'Leads'],
    ['/dashboard/admin/assignments', 'Assignments'],
    ['/dashboard/admin/exams', 'Exams'],
    ['/dashboard/admin/students', 'Students'],
    ['/dashboard/admin/users', 'Users & team'],
    ['/dashboard/inbox', 'Support inbox'],
    ['/dashboard/admin/files', 'Chat files'],
    ['/dashboard/profile', 'Profile'],
  ],
};
/** Staff only: how many open conversations are waiting for a reply. Kept live from the chat socket. */
function useWaitingChats(enabled: boolean) {
  const [waiting, setWaiting] = useState<Map<string, boolean>>(new Map());
  useEffect(() => {
    if (!enabled) return;
    const isWaiting = (t: ThreadSummary) => t.status === 'OPEN' && t.unreadForStaff > 0;
    const load = () => void api<ThreadSummary[]>('/support/inbox').then((list) => setWaiting(new Map(list.map((t) => [t.id, isWaiting(t)])))).catch(() => null);
    load();
    const s = chatSocket();
    const onThread = (t: ThreadSummary) => setWaiting((cur) => new Map(cur).set(t.id, isWaiting(t)));
    s.on('chat:thread', onThread); s.on('connect', load);
    return () => { s.off('chat:thread', onThread); s.off('connect', load); };
  }, [enabled]);
  return [...waiting.values()].filter(Boolean).length;
}

const ROLE_LABEL: Record<Role, string> = { STUDENT: 'Student', PARENT: 'Parent', INSTRUCTOR: 'Instructor', ASSISTANT: 'Assistant', ADMIN: 'Admin' };

export function DashboardNav({ me }: { me: Me }) {
  const path = usePathname();
  const router = useRouter();
  const t = useT();
  const items = NAV[me.role];
  useEffect(() => { chatSocket(); }, []); // keeps everyone signed in counted as online
  // The left panel can be folded away to give pages more room. The choice is remembered on this device
  // (the root layout applies it before the first paint) and Ctrl+B / ⌘B switches it.
  const [folded, setFolded] = useState(false);
  const fold = (on: boolean) => {
    setFolded(on);
    document.documentElement.dataset.side = on ? 'rail' : 'full';
    try { localStorage.setItem('side', on ? 'rail' : 'full'); } catch { /* private window */ }
  };
  useEffect(() => { setFolded(document.documentElement.dataset.side === 'rail'); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'b' || (e.target as HTMLElement).closest?.('input, textarea, [contenteditable="true"]')) return;
      e.preventDefault(); fold(document.documentElement.dataset.side !== 'rail');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const toggle = (
    <button type="button" onClick={() => fold(!folded)} aria-expanded={!folded} aria-label={folded ? t('Show the side panel') : t('Hide the side panel')} title={`${folded ? t('Show the side panel') : t('Hide the side panel')} (Ctrl+B)`}
      className="grid size-10 shrink-0 place-items-center rounded-[10px] text-muted hover:bg-black/5 hover:text-ink">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="rtl:-scale-x-100" aria-hidden><path d="M5 4h14a2 2 0 012 2v12a2 2 0 01-2 2H5a2 2 0 01-2-2V6a2 2 0 012-2zM9 4v16" /><path d={folded ? 'M13 9l3 3-3 3' : 'M16 9l-3 3 3 3'} /></svg>
    </button>
  );
  const waiting = useWaitingChats(me.role === 'ADMIN' || me.role === 'ASSISTANT');
  const badge = (href: string) => href === '/dashboard/inbox' && waiting > 0
    ? <span className="ms-auto grid min-w-5 place-items-center rounded-full bg-clay px-1.5 text-[11px] font-bold leading-5 text-white" aria-label={`${waiting} waiting`}>{waiting > 99 ? '99+' : waiting}</span>
    : null;
  const active = (href: string) => (href === '/dashboard' || href === '/dashboard/admin' ? path === href : path.startsWith(href));
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => null);
    router.replace('/login');
    router.refresh();
  };

  return (
    <>
      <aside className="sticky top-0 hidden h-dvh min-w-0 border-e border-line bg-paper md:block">
        {/* folded: just the button, a dot for waiting chats and the profile picture */}
        <div className="side-rail h-full flex-col items-center gap-4 py-5">
          {toggle}
          {waiting > 0 && <Link href="/dashboard/inbox" className="grid min-w-6 place-items-center rounded-full bg-clay px-1.5 text-[11px] font-bold leading-6 text-white" aria-label={`${waiting} waiting`}>{waiting > 99 ? '99+' : waiting}</Link>}
          <Link href="/dashboard/profile" className="mt-auto" aria-label="Your profile"><Avatar name={me.name} src={me.avatar} size={36} /></Link>
        </div>
        <div className="side-full h-full flex-col overflow-y-auto px-4 py-6">
        <div className="mb-8 flex items-center justify-between gap-2 ps-2"><Link href="/"><Logo /></Link>{toggle}</div>
        <nav aria-label={t('Main menu')} className="flex flex-col gap-1">
          {items.map(([href, label]) => (
            <Link key={href} href={href} aria-current={active(href) ? 'page' : undefined}
              className={cx('flex min-h-11 items-center rounded-[10px] px-3 text-[15px] font-semibold', active(href) ? 'bg-ink text-paper' : 'text-[#4a4945] hover:bg-black/5')}>
              {t(label)}{badge(href)}
            </Link>
          ))}
        </nav>
        <div className="mt-auto flex flex-col gap-3 border-t border-line px-2 pt-4">
          <Link href="/dashboard/profile" className="flex items-center gap-3 rounded-[10px] hover:bg-black/5" aria-label="Your profile">
            <Avatar name={me.name} src={me.avatar} size={40} />
            <div className="min-w-0">
              <div className="truncate text-[15px] font-semibold">{me.name}</div>
              <div className="text-sm text-muted">{t(ROLE_LABEL[me.role])}</div>
            </div>
          </Link>
          <button onClick={logout} className="self-start text-sm font-semibold text-muted hover:text-ink">{t('Log out')}</button>
        </div>
        </div>
      </aside>

      {/* Mobile: top bar + bottom tabs */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-paper px-5 py-3 md:hidden">
        <Link href="/"><Logo size={20} /></Link>
        <div className="flex items-center gap-3"><Preferences /><button onClick={logout} className="min-h-11 whitespace-nowrap ps-1 text-sm font-semibold text-muted">{t('Log out')}</button></div>
      </header>
      <nav aria-label={t('Main menu')} className={cx('fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden', items.length > 5 ? 'flex overflow-x-auto' : 'grid')}
        style={items.length > 5 ? undefined : { gridTemplateColumns: `repeat(${items.length}, minmax(0,1fr))` }}>
        {items.map(([href, label]) => (
          <Link key={href} href={href} aria-current={active(href) ? 'page' : undefined}
            className={cx('flex min-h-14 items-center justify-center px-1 text-center text-[13px] font-semibold', items.length > 5 && 'min-w-[96px] shrink-0', active(href) ? 'text-(--accent)' : 'text-muted')}>
            {t(label)}{badge(href) && <span className="ms-1">{badge(href)}</span>}
          </Link>
        ))}
      </nav>
    </>
  );
}
