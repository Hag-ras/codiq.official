'use client';
import Link from 'next/link';
import { useMine } from '@/components/home/student-home';
import { useT } from '@/components/i18n-provider';
import { Badge, Card, Empty, PageTitle } from '@/components/ui';
import { fmtDate } from '@/lib/format';
import type { SessionSummary } from '@/lib/types';

/** Every assignment of the student's courses: what is left to do, what waits for the teacher, and the marks. */
export default function AssignmentsPage() {
  const t = useT();
  const { data, error } = useMine();
  if (error) return <Empty>{(error as Error).message}</Empty>;
  if (!data) return <div className="h-40 animate-pulse rounded-(--radius-card) bg-black/5" />;
  const all = data.sessions.filter((s) => s.assignmentTitle);
  // Nearest deadline first; the ones without a deadline last
  const due = (s: SessionSummary) => (s.dueAt ? new Date(s.dueAt).getTime() : Infinity);
  const newest = (a: SessionSummary, b: SessionSummary) => new Date(b.submission!.submittedAt).getTime() - new Date(a.submission!.submittedAt).getTime();
  const groups: [string, SessionSummary[]][] = [
    [t('To do'), all.filter((s) => !s.submission).sort((a, b) => (due(a) === due(b) ? 0 : due(a) - due(b)))],
    [t('Waiting for a mark'), all.filter((s) => s.submission?.status === 'SUBMITTED').sort(newest)],
    [t('Marked'), all.filter((s) => s.submission?.status === 'GRADED').sort(newest)],
  ];

  return (
    <>
      <PageTitle title={t('Assignments')} />
      {!all.length ? <Empty>{t('No assignments yet. When your teacher adds one, it will be here.')}</Empty> : (
        <div className="flex flex-col gap-8">
          {groups.filter(([, list]) => list.length).map(([title, list]) => (
            <section key={title}>
              <h2 className="mb-3 font-mono text-lg font-bold">{title} ({list.length})</h2>
              <div className="flex flex-col gap-3">
                {list.map((s) => (
                  <Link key={s.id} href={`/dashboard/sessions/${s.id}?tab=assignment`} className="block">
                    <Card className="flex flex-wrap items-center justify-between gap-4 hover:border-ink">
                      <div className="min-w-0">
                        <div className="font-semibold break-words" dir="auto">{s.assignmentTitle}</div>
                        <div className="text-sm text-muted">{s.packageName} · {s.title}</div>
                        <div className="text-sm text-muted">{s.submission ? `${t('Turned in')} ${fmtDate(s.submission.submittedAt, true)}` : s.dueAt ? `${t('Due')} ${fmtDate(s.dueAt, true)}` : t('No deadline')}</div>
                      </div>
                      {s.submission?.status === 'GRADED' ? <span className="font-mono text-xl font-bold" dir="ltr">{s.submission.score} / {s.maxScore}</span>
                        : s.submission ? <Badge tone="accent">{t('Turned in')}</Badge>
                        : <span className="flex items-center gap-3">{s.dueAt && new Date(s.dueAt) < new Date() && <Badge tone="bad">{t('Overdue')}</Badge>}<span className="font-semibold text-(--accent)">{t('Open')} <span className="inline-block rtl:-scale-x-100" aria-hidden>→</span></span></span>}
                    </Card>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}
