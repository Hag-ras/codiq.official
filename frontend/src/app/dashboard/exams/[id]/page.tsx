'use client';
import { use } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { Card, Empty, PageTitle } from '@/components/ui';
import { ExamReview } from '@/components/exam-review';
import { useT } from '@/components/i18n-provider';
import type { AttemptSummary, ReviewQuestion } from '@/lib/exams';

type Result = AttemptSummary & { title: string; subject: string; name: string; questions: ReviewQuestion[] | null };

export default function ExamResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useT();
  const { data, error } = useQuery({ queryKey: ['exam-result', id], queryFn: () => api<Result>(`/exams/${id}/result`), staleTime: 0, refetchOnMount: 'always' });
  if (error) return <Empty>{(error as Error).message}</Empty>;
  if (!data) return <div className="h-60 animate-pulse rounded-(--radius-card) bg-black/5" />;
  return (
    <>
      <Link href="/dashboard/exams" className="mb-3 inline-block text-sm font-semibold text-muted hover:text-ink">← {t('Back to your exams')}</Link>
      <PageTitle title={data.title} sub={`${data.name} · ${fmtDate(data.submittedAt, true)}`} />
      <div className="mb-6 grid grid-cols-3 gap-3">
        {([['Multiple choice', data.mcqScore], ['Written', data.writtenScore], ['Total', `${data.totalScore} / ${data.maxScore}`]] as const).map(([label, n]) => (
          <Card key={label}><div className="text-sm text-muted">{t(label)}</div><div className="font-mono text-2xl font-bold">{n}</div></Card>
        ))}
      </div>
      {data.questions ? <ExamReview questions={data.questions} /> : <Empty>{t('The correct answers will show here once your teacher releases them.')}</Empty>}
    </>
  );
}
