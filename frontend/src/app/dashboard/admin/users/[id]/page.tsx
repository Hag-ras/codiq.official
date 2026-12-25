'use client';
import { use } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { egp, fmtDate } from '@/lib/format';
import { Avatar } from '@/components/avatar';
import { Badge, Card, Empty } from '@/components/ui';
import { GRADE_LABEL, TRACK_LABEL } from '@/lib/types';
import type { Grade, Track } from '@/lib/types';

type Person = { id: string; name: string };
type Profile = {
  user: { id: string; name: string; email: string; avatar: string | null; phone: string | null; phone2: string | null; parentPhone: string | null; role: string; track: Track | null; grade: Grade | null; createdAt: string; lastSeenAt: string | null; parent: Person | null; children: Person[] };
  totals: { views: number; watchedSessions: number; watchedSeconds: number; liveClasses: number };
  sessions: { id: string; title: string; packageName: string; views: number; watchedSeconds: number; completed: boolean; lastViewedAt: string | null; liveSeconds: number | null }[];
  enrollments: { billing: string; status: string; activeUntil: string | null; package: { name: string } }[];
  submissions: { id: string; status: string; score: number | null; submittedAt: string; assignment: { title: string; maxScore: number; sessionId: string } }[];
  quizzes: { id: string; score: number; createdAt: string; quiz: { title: string; sessionId: string } }[];
  payments: { id: string; amount: number; status: string; method: string; createdAt: string; package: { name: string }; coupon: { code: string } | null }[];
};

function Table({ title, head, empty, children }: { title: string; head: string[]; empty: string; children: React.ReactNode[] }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 font-mono text-lg font-bold">{title}</h2>
      {!children.length ? <Empty>{empty}</Empty> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[640px] text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted"><tr>{head.map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-line [&_td]:px-4 [&_td]:py-3">{children}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export default function AdminUserProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, error } = useQuery({ queryKey: ['admin-profile', id], queryFn: () => api<Profile>(`/admin/users/${id}/profile`), staleTime: 0, refetchOnMount: 'always' });

  if (error) return <Empty>{(error as Error).message}</Empty>;
  if (!data) return <div className="h-60 animate-pulse rounded-xl bg-black/5" />;
  const u = data.user;
  const details: [string, React.ReactNode][] = [
    ['Mobile', u.phone ?? '-'],
    ...(u.role === 'STUDENT' ? [...(u.phone2 ? [['Second mobile', u.phone2] as [string, React.ReactNode]] : []), ['Parent mobile', u.parentPhone ?? '-'] as [string, React.ReactNode], ['Track', u.track ? TRACK_LABEL[u.track] : '-'] as [string, React.ReactNode], ...(u.track === 'SCHOOL' ? [['School year', u.grade ? GRADE_LABEL[u.grade] : 'Not chosen'] as [string, React.ReactNode]] : [])] : []),
    ...(u.parent ? [['Parent account', <Link key="p" href={`/dashboard/admin/users/${u.parent.id}`} className="font-semibold underline">{u.parent.name}</Link>] as [string, React.ReactNode]] : []),
    ...(u.children.length ? [['Children', <span key="c" className="flex flex-wrap gap-x-3">{u.children.map((c) => <Link key={c.id} href={`/dashboard/admin/users/${c.id}`} className="font-semibold underline">{c.name}</Link>)}</span>] as [string, React.ReactNode]] : []),
    ['Joined', fmtDate(u.createdAt)],
    ['Last seen', fmtDate(u.lastSeenAt, true)],
  ];

  return (
    <>
      <Link href="/dashboard/admin/users" className="mb-3 inline-block text-sm font-semibold text-muted hover:text-ink">← Users & team</Link>
      <div className="mb-5 flex flex-wrap items-center gap-4">
        <Avatar name={u.name} src={u.avatar} size={72} />
        <div className="min-w-0">
          <h1 className="font-mono text-[26px] font-bold tracking-[-0.03em]">{u.name}</h1>
          <p className="text-[15px] break-all text-muted">{u.email}</p>
          <div className="mt-1"><Badge>{u.role.toLowerCase()}</Badge></div>
        </div>
      </div>
      <Card className="mb-5">
        <dl className="grid gap-4 sm:grid-cols-3">{details.map(([k, v]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd className="font-semibold">{v}</dd></div>)}</dl>
      </Card>
      <Table title="Packages" head={['Package', 'Plan', 'Status', 'Active until']} empty="No packages.">
        {data.enrollments.map((e) => (
          <tr key={e.package.name}><td className="font-semibold">{e.package.name}</td><td>{e.billing === 'MONTHLY' ? 'Monthly' : 'One-time'}</td><td>{e.status.toLowerCase()}</td><td>{e.activeUntil ? fmtDate(e.activeUntil) : 'No end date'}</td></tr>
        ))}
      </Table>
      <Table title="Payments" head={['Date', 'Package', 'Amount', 'Method', 'Coupon', 'Status']} empty="No payments.">
        {data.payments.map((p) => (
          <tr key={p.id}><td>{fmtDate(p.createdAt)}</td><td>{p.package.name}</td><td className="font-mono">{egp(p.amount)}</td><td>{p.method.toLowerCase()}</td><td className="font-mono">{p.coupon?.code ?? '-'}</td><td><Badge tone={p.status === 'PAID' ? 'good' : 'warn'}>{p.status.toLowerCase()}</Badge></td></tr>
        ))}
      </Table>
    </>
  );
}
