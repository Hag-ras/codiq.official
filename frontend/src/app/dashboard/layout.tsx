import { redirect } from 'next/navigation';
import { serverApi } from '@/lib/server-api';
import { DashboardNav } from '@/components/dashboard-nav';
import { Preferences } from '@/components/preferences';
import { StaffAlerts } from '@/components/staff-alerts';
import { VerifyBanner } from '@/components/verify-banner';
import type { Me } from '@/lib/types';

import type { Metadata } from 'next';
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const me = await serverApi<Me>('/auth/me');
  if (!me) redirect('/login?next=/dashboard');
  if (!me.profileComplete) redirect('/complete-profile');
  return (
    <div data-track={me.role === 'STUDENT' ? me.track ?? undefined : undefined} className="side-grid min-h-dvh md:grid md:grid-cols-[var(--side,240px)_minmax(0,1fr)]">
      <DashboardNav me={me} />
      {(me.role === 'ADMIN' || me.role === 'ASSISTANT') && <StaffAlerts />}
      <main id="main" tabIndex={-1} className="min-w-0 outline-none px-5 pt-6 pb-28 md:px-10 md:pt-10 md:pb-12">
        <div className="mx-auto max-w-5xl">
          <Preferences className="mb-4 hidden justify-end md:flex" />
          {me.emailVerified === false && (me.role === 'STUDENT' || me.role === 'PARENT') && <VerifyBanner email={me.email} />}
          <div className="page-enter">{children}</div>
        </div>
      </main>
    </div>
  );
}
