'use client';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { Badge, ButtonLink, Card, Empty, PageTitle } from '@/components/ui';
import { useT } from '@/components/i18n-provider';
import type { StudentExam } from '@/lib/exams';

export default function MyExamsPage() {
  const t = useT();
  const { data, error } = useQuery({ queryKey: ['my-exams'], queryFn: () => api<StudentExam[]>('/exams'), staleTime: 0, refetchOnMount: 'always' });
  if (error) return <Empty>{(error as Error).message}</Empty>;
  if (!data) return <div className="h-40 animate-pulse rounded-(--radius-card) bg-black/5" />;
  const now = Date.now();
  return (
    <>
      <PageTitle title={t('Exams')} />
      {!data.length ? <Empty>{t('No exams yet.')}</Empty> : (
        <div className="flex flex-col gap-3">
          {data.map((e) => {
            const a = e.attempt;
            const early = e.opensAt && new Date(e.opensAt).getTime() > now, over = e.closesAt && new Date(e.closesAt).getTime() <= now;
            return (
              <Card key={e.id} className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="font-semibold">{e.title}</div>
                  <div className="text-sm text-muted">{e.subject} · {t('{q} questions · {m} marks · {d} minutes', { q: e.questions, m: e.marks, d: e.durationMin })}</div>
                  {!a && early && <div className="text-sm text-muted">{t('Opens {date}', { date: fmtDate(e.opensAt, true) })}</div>}
                  {!a && e.closesAt && !over && <div className="text-sm text-muted">{t('Closes {date}', { date: fmtDate(e.closesAt, true) })}</div>}
                </div>
                {a?.submittedAt ? (
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-lg font-bold">{a.totalScore} / {a.maxScore}</span>
                    <Link href={`/dashboard/exams/${e.id}`} className="font-semibold underline">{t('See your result')}</Link>
                  </div>
                ) : a ? <ButtonLink href={`/exam/${e.id}`} variant="accent">{t('Continue the exam')}</ButtonLink>
                  : over ? <Badge tone="bad">{t('Missed')}</Badge>
                  : early ? <Badge>{t('Not open yet')}</Badge>
                  : <ButtonLink href={`/exam/${e.id}`} variant="accent">{t('Open exam')}</ButtonLink>}
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}
