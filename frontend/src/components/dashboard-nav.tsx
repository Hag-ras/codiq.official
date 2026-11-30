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
  STUDENT: [['/dashboard', 'Home'], ['/dashboard/courses', 'Courses'], ['/dashboard/sessions', 'Sessions'], ['/dashboard/schedule', 'Schedule'], ['/dashboard/billing', 'Billing'], ['/dashboard/support', 'Support chat'], ['/dashboard/profile', 'Profile']],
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
    ['/dashboard/admin/assignments', 'Assignments'],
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
      <aside className="sticky top-0 hidden h-dvh flex-col border-e border-line bg-paper px-4 py-6 md:flex">
        <Link href="/" className="mb-8 px-2"><Logo /></Link>
        <nav className="flex flex-col gap-1">
          {items.map(([href, label]) => (
            <Link key={href} href={href}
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
      </aside>

      {/* Mobile: top bar + bottom tabs */}
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-paper px-5 py-3 md:hidden">
        <Link href="/"><Logo size={20} /></Link>
        <div className="flex items-center gap-3"><Preferences /><button onClick={logout} className="min-h-11 text-sm font-semibold text-muted">{t('Log out')}</button></div>
      </header>
      <nav className={cx('fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden', items.length > 5 ? 'flex overflow-x-auto' : 'grid')}
        style={items.length > 5 ? undefined : { gridTemplateColumns: `repeat(${items.length}, minmax(0,1fr))` }}>
        {items.map(([href, label]) => (
          <Link key={href} href={href}
            className={cx('flex min-h-14 items-center justify-center px-1 text-center text-[13px] font-semibold', items.length > 5 && 'min-w-[96px] shrink-0', active(href) ? 'text-(--accent)' : 'text-muted')}>
            {t(label)}{badge(href) && <span className="ms-1">{badge(href)}</span>}
          </Link>
        ))}
      </nav>
    </>
  );
}
