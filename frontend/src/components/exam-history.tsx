'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { Badge, Empty } from './ui';
import { useT } from './i18n-provider';
import { END_LABEL, type ExamHistory } from '@/lib/exams';

/** The exams on one student's profile: what they were assigned and the marks. `admin` links through to each attempt. */
export function ExamHistoryTable({ path, admin = false }: { path: string; admin?: boolean }) {
  const t = useT();
  const { data, error } = useQuery({ queryKey: ['exam-history', path], queryFn: () => api<ExamHistory[]>(path), staleTime: 0, refetchOnMount: 'always' });
  return (
    <section className="mb-8">
      <h2 className="mb-3 font-mono text-lg font-bold">{t('Exams')}</h2>
      {error ? <Empty>{(error as Error).message}</Empty> : !data ? <div className="h-20 animate-pulse rounded-xl bg-black/5" /> : !data.length ? <Empty>{t('No exams yet.')}</Empty> : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white">
          <table className="w-full min-w-[640px] text-start text-[15px]">
            <thead className="border-b border-line text-sm text-muted"><tr>{['Exam', 'Status', 'Multiple choice', 'Written', 'Total', 'Violations'].map((h) => <th key={h} className="px-4 py-3 text-start font-semibold">{t(h)}</th>)}</tr></thead>
            <tbody className="divide-y divide-line [&_td]:px-4 [&_td]:py-3">
              {data.map((e) => {
                const a = e.attempt;
                return (
                  <tr key={e.id}>
                    <td>{admin ? <Link href={`/dashboard/admin/exams/${e.id}`} className="font-semibold hover:underline">{e.title}</Link> : <span className="font-semibold">{e.title}</span>}<div className="text-sm text-muted">{e.subject}</div></td>
                    <td>{!e.published ? <Badge>{t('Draft')}</Badge> : !a ? <Badge>{t('Not started')}</Badge> : !a.submittedAt ? <Badge tone="warn">{t('In progress')}</Badge> : <><Badge tone={a.submitReason === 'VIOLATIONS' ? 'bad' : 'good'}>{t(END_LABEL[a.submitReason!])}</Badge><div className="text-sm text-muted">{fmtDate(a.submittedAt, true)}</div></>}</td>
                    <td className="font-mono">{a?.mcqScore ?? '-'}</td>
                    <td className="font-mono">{a?.writtenScore ?? '-'}</td>
                    <td className="font-mono font-bold">{a?.submittedAt ? `${a.totalScore} / ${a.maxScore}` : '-'}</td>
                    <td className="font-mono">{a ? a.violationCount : '-'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
