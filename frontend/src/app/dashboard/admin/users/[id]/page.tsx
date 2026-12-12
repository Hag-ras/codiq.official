'use client';
import { use } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { egp, fmtDate } from '@/lib/format';
import { fmtWatch } from '@/lib/watch';
import { Avatar } from '@/components/avatar';
import { ExamHistoryTable } from '@/components/exam-history';
import { Badge, Card, Empty } from '@/components/ui';
import { TRACK_LABEL } from '@/lib/types';
import type { Track } from '@/lib/types';

type Person = { id: string; name: string };
type Profile = {
  user: { id: string; name: string; email: string; avatar: string | null; phone: string | null; parentPhone: string | null; role: string; track: Track | null; createdAt: string; lastSeenAt: string | null; parent: Person | null; children: Person[] };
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
    ...(u.role === 'STUDENT' ? [['Parent mobile', u.parentPhone ?? '-'] as [string, React.ReactNode], ['Track', u.track ? TRACK_LABEL[u.track] : '-'] as [string, React.ReactNode]] : []),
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
      <div className="mb-8 grid grid-cols-2 gap-3 md:grid-cols-4">
        {([['Video views', data.totals.views], ['Sessions watched', data.totals.watchedSessions], ['Time watched', fmtWatch(data.totals.watchedSeconds)], ['Live classes attended', data.totals.liveClasses]] as [string, React.ReactNode][]).map(([label, n]) => (
          <Card key={label}><div className="text-sm text-muted">{label}</div><div className="font-mono text-2xl font-bold">{n}</div></Card>
        ))}
      </div>

      <Table title="Sessions" head={['Session', 'Views', 'Watched', 'Live class', 'Last viewed']} empty="Nothing watched or attended yet.">
        {data.sessions.map((s) => (
          <tr key={s.id}>
            <td><Link href={`/dashboard/admin/sessions/${s.id}/views`} className="font-semibold hover:underline">{s.title}</Link><div className="text-sm text-muted">{s.packageName}</div></td>
            <td className="font-mono font-bold">{s.views}</td>
            <td>{s.watchedSeconds ? fmtWatch(s.watchedSeconds) : '-'} {s.completed && <Badge tone="good">Finished</Badge>}</td>
            <td>{s.liveSeconds === null ? '-' : fmtWatch(s.liveSeconds)}</td>
            <td className="text-sm">{fmtDate(s.lastViewedAt, true)}</td>
          </tr>
        ))}
      </Table>
      <Table title="Packages" head={['Package', 'Plan', 'Status', 'Active until']} empty="No packages.">
        {data.enrollments.map((e) => (
          <tr key={e.package.name}><td className="font-semibold">{e.package.name}</td><td>{e.billing === 'MONTHLY' ? 'Monthly' : 'One-time'}</td><td>{e.status.toLowerCase()}</td><td>{e.activeUntil ? fmtDate(e.activeUntil) : 'No end date'}</td></tr>
        ))}
      </Table>
      {u.role === 'STUDENT' && <ExamHistoryTable admin path={`/admin/users/${u.id}/exams`} />}
      <Table title="Assignments" head={['Assignment', 'Submitted', 'Grade']} empty="Nothing submitted.">
        {data.submissions.map((s) => (
          <tr key={s.id}><td><Link href={`/dashboard/sessions/${s.assignment.sessionId}`} className="font-semibold hover:underline">{s.assignment.title}</Link></td><td>{fmtDate(s.submittedAt, true)}</td><td>{s.score === null ? 'Waiting' : `${s.score}/${s.assignment.maxScore}`}</td></tr>
        ))}
      </Table>
      <Table title="Quizzes" head={['Quiz', 'Taken', 'Score']} empty="No quiz attempts.">
        {data.quizzes.map((a) => (
          <tr key={a.id}><td><Link href={`/dashboard/sessions/${a.quiz.sessionId}`} className="font-semibold hover:underline">{a.quiz.title}</Link></td><td>{fmtDate(a.createdAt, true)}</td><td className="font-mono">{a.score}%</td></tr>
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
