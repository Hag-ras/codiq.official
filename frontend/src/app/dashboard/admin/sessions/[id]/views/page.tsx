'use client';
import { use, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { fmtWatch } from '@/lib/watch';
import { Avatar } from '@/components/avatar';
import { Badge, Card, Empty, Input, PageTitle } from '@/components/ui';

type Viewer = { id: string; name: string; email: string; avatar: string | null; enrolled: boolean; views: number; watchedSeconds: number; completed: boolean; lastViewedAt: string | null; liveSeconds: number | null };
type Data = { session: { id: string; title: string; type: 'LIVE' | 'RECORDED'; packageName: string }; totals: { views: number; viewers: number; attendedLive: number; notYet: number }; rows: Viewer[] };

export default function SessionViewsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [q, setQ] = useState('');
  const { data, error } = useQuery({ queryKey: ['admin-session-views', id], queryFn: () => api<Data>(`/admin/views/sessions/${id}`), staleTime: 0, refetchOnMount: 'always' });

  if (error) return <Empty>{(error as Error).message}</Empty>;
  if (!data) return <div className="h-60 animate-pulse rounded-xl bg-black/5" />;
  const live = data.session.type === 'LIVE';
  const find = q.trim().toLowerCase();
  const rows = data.rows.filter((r) => !find || r.name.toLowerCase().includes(find) || r.email.toLowerCase().includes(find));

  return (
    <>
      <Link href="/dashboard/admin/sessions" className="mb-3 inline-block text-sm font-semibold text-muted hover:text-ink">← All sessions</Link>
      <PageTitle title={data.session.title} sub={`${data.session.packageName} · who watched the recording${live ? ' and who attended live' : ''}`} />
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {([['Views', data.totals.views], ['Students who watched', data.totals.viewers], ...(live ? [['Attended live', data.totals.attendedLive]] : []), ['Enrolled, not seen yet', data.totals.notYet]] as [string, number][]).map(([label, n]) => (
          <Card key={label}><div className="text-sm text-muted">{label}</div><div className="font-mono text-2xl font-bold">{n}</div></Card>
        ))}
      </div>
      <Input placeholder="Search name or email" value={q} onChange={(e) => setQ(e.target.value)} className="mb-4 max-w-xs" aria-label="Search viewers" />
      {!rows.length ? <Empty>{data.rows.length ? 'Nobody matches that search.' : 'No students yet.'}</Empty> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[760px] text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted">
              <tr>{['Student', 'Views', 'Watched', ...(live ? ['Live class'] : []), 'Last viewed', ''].map((h, i) => <th key={i} className="px-4 py-3 font-semibold">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">
                    <Link href={`/dashboard/admin/users/${r.id}`} className="flex items-center gap-3">
                      <Avatar name={r.name} src={r.avatar} size={40} />
                      <span className="min-w-0"><span className="block truncate font-semibold hover:underline">{r.name}</span><span className="block truncate text-sm text-muted">{r.email}{r.enrolled ? '' : ' · not enrolled now'}</span></span>
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-mono text-lg font-bold">{r.views}</td>
                  <td className="px-4 py-3">{r.watchedSeconds ? fmtWatch(r.watchedSeconds) : '-'} {r.completed && <Badge tone="good">Finished</Badge>}</td>
                  {live && <td className="px-4 py-3">{r.liveSeconds === null ? '-' : fmtWatch(r.liveSeconds)}</td>}
                  <td className="px-4 py-3 text-sm">{fmtDate(r.lastViewedAt, true)}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap"><Link href={`/dashboard/admin/users/${r.id}`} className="text-sm font-semibold hover:underline">Profile →</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-3 text-sm text-muted">A view is counted when a student presses play. Plays within 30 minutes count once, and staff are not counted.</p>
    </>
  );
}
