'use client';
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { Badge, Button, Card, Empty, Field, Input, PageTitle, Select } from '@/components/ui';
import { ExamReview } from '@/components/exam-review';
import { END_LABEL, EVENT_LABEL, type AttemptSummary, type ReviewQuestion } from '@/lib/exams';

type Detail = {
  exam: {
    id: string; title: string; subject: string; durationMin: number; maxViolations: number; opensAt: string | null; closesAt: string | null; publishedAt: string | null; answersReleased: boolean;
    questions: { id: string; kind: 'MCQ' | 'WRITTEN'; text: string; marks: number; lesson: string | null; hint: string | null; options: string[]; correctIndex: number | null; modelAnswer: string | null; rubric: { ideas: string[][] } | null }[];
  };
  students: { id: string; name: string; email: string; attempt: AttemptSummary | null }[];
  alerts: { id: string; at: string; studentId: string; name: string; kind: string; counted: boolean; count: number }[];
};
type Targets = { students: { id: string; name: string; email: string }[]; packages: { id: string; name: string }[] };
type Attempt = AttemptSummary & { name: string; questions: ReviewQuestion[] };

/** datetime-local wants local time without a zone */
const localInput = (d: string | null) => (d ? new Date(new Date(d).getTime() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16) : '');
const H = ({ children }: { children: React.ReactNode }) => <h2 className="mb-3 font-mono text-lg font-bold">{children}</h2>;
function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-white">
      <table className="w-full min-w-[680px] text-left text-[15px]">
        <thead className="border-b border-line text-sm text-muted"><tr>{head.map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
        <tbody className="divide-y divide-line [&_td]:px-4 [&_td]:py-3">{children}</tbody>
      </table>
    </div>
  );
}

export default function AdminExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const qc = useQueryClient();
  const { data, error } = useQuery({ queryKey: ['admin-exam', id], queryFn: () => api<Detail>(`/admin/exams/${id}`), staleTime: 0, refetchInterval: 20_000 });
  const { data: targets } = useQuery({ queryKey: ['exam-targets'], queryFn: () => api<Targets>('/admin/exams/targets') });
  const [open, setOpen] = useState<string | null>(null);
  const { data: attempt } = useQuery({ queryKey: ['admin-attempt', id, open], queryFn: () => api<Attempt>(`/admin/exams/${id}/attempts/${open}`), enabled: !!open, staleTime: 0 });
  const [pkg, setPkg] = useState('');
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [problem, setProblem] = useState('');
  const [note, setNote] = useState('');
  const [warnings, setWarnings] = useState<string[]>([]);
  useEffect(() => { setWarnings(JSON.parse(sessionStorage.getItem(`exam-warnings-${id}`) ?? '[]')); }, [id]);

  async function act(path: string, method: string, json?: unknown, ok = 'Saved') {
    setProblem(''); setNote('');
    try {
      const r = await api<{ assigned?: number } | undefined>(`/admin/exams/${id}${path}`, { method, ...(json ? { json } : {}) });
      setNote(r?.assigned !== undefined ? `Assigned to ${r.assigned} new student(s)` : ok);
      await Promise.all([qc.invalidateQueries({ queryKey: ['admin-exam', id] }), qc.invalidateQueries({ queryKey: ['admin-attempt', id] })]);
      return true;
    } catch (e) {
      setProblem((e as Error).message);
      return false;
    }
  }

  if (error) return <Empty>{(error as Error).message}</Empty>;
  if (!data) return <div className="h-60 animate-pulse rounded-xl bg-black/5" />;
  const e = data.exam;
  const marks = e.questions.reduce((n, q) => n + q.marks, 0);
  const assigned = new Set(data.students.map((s) => s.id));
  const matches = find.trim() ? targets?.students.filter((s) => !assigned.has(s.id) && `${s.name} ${s.email}`.toLowerCase().includes(find.trim().toLowerCase())).slice(0, 8) ?? [] : [];
  const file = (name: string, label: string) => <a href={`/api/admin/exams/${id}/files/${name}`} className="font-semibold underline">{label}</a>;

  return (
    <>
      <Link href="/dashboard/admin/exams" className="mb-3 inline-block text-sm font-semibold text-muted hover:text-ink">← Exams</Link>
      <PageTitle title={e.title} sub={`${e.subject} · ${e.questions.length} questions · ${marks} marks`} action={<Badge tone={e.publishedAt ? 'good' : 'neutral'}>{e.publishedAt ? 'Published' : 'Draft'}</Badge>} />
      {!!warnings.length && <Card className="mb-4 text-sm"><b>Check these:</b><ul className="list-disc ps-5">{warnings.map((w) => <li key={w}>{w}</li>)}</ul></Card>}
      {problem && <p role="alert" className="mb-3 text-danger">{problem}</p>}
      {note && <p role="status" className="mb-3 text-sm font-semibold">{note}</p>}

      <Card className="mb-8">
        <form key={`${e.title}-${e.subject}-${e.durationMin}-${e.maxViolations}-${e.opensAt}-${e.closesAt}`} className="grid gap-4 sm:grid-cols-4" onSubmit={(ev) => {
          ev.preventDefault();
          const f = new FormData(ev.currentTarget);
          const date = (k: string) => (f.get(k) ? new Date(f.get(k) as string).toISOString() : null);
          void act('', 'PATCH', { title: String(f.get('title')).trim(), subject: String(f.get('subject')).trim(), durationMin: Number(f.get('durationMin')), maxViolations: Number(f.get('maxViolations')), opensAt: date('opensAt'), closesAt: date('closesAt') });
        }}>
          <div className="sm:col-span-2"><Field label="Title"><Input name="title" defaultValue={e.title} maxLength={200} required /></Field></div>
          <div className="sm:col-span-2"><Field label="Subject"><Input name="subject" defaultValue={e.subject} maxLength={200} required /></Field></div>
          <Field label="Minutes"><Input name="durationMin" type="number" min={1} max={600} defaultValue={e.durationMin} required /></Field>
          <Field label="Auto-submit after violations"><Input name="maxViolations" type="number" min={1} max={100} defaultValue={e.maxViolations} required /></Field>
          <Field label="Opens (optional)"><Input name="opensAt" type="datetime-local" defaultValue={localInput(e.opensAt)} /></Field>
          <Field label="Closes (optional)"><Input name="closesAt" type="datetime-local" defaultValue={localInput(e.closesAt)} /></Field>
          <div><Button type="submit" variant="secondary">Save settings</Button></div>
        </form>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <Button variant={e.publishedAt ? 'secondary' : 'accent'} onClick={() => void act('', 'PATCH', { published: !e.publishedAt }, e.publishedAt ? 'Back to draft' : 'Published: assigned students can see it now')}>{e.publishedAt ? 'Unpublish' : 'Publish'}</Button>
          <Button variant="secondary" onClick={() => void act('', 'PATCH', { answersReleased: !e.answersReleased }, e.answersReleased ? 'Answers hidden from students' : 'Students can now see the correct answers')}>{e.answersReleased ? 'Hide answers from students' : 'Release answers to students'}</Button>
          <Button variant="danger" onClick={() => confirm('Delete this exam for good?') && void api(`/admin/exams/${id}`, { method: 'DELETE' }).then(() => router.push('/dashboard/admin/exams')).catch((x) => setProblem(x.message))}>Delete</Button>
        </div>
        <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-[15px]">{file('questions.pdf', 'Questions PDF')}{file('model-answers.pdf', 'Model answers PDF')}{file('grades.csv', 'Grades spreadsheet (CSV)')}{file('alerts.csv', 'Alerts (CSV)')}{file('Questions.gs', 'Questions.gs (Google Form version)')}</p>
      </Card>

      <section className="mb-8">
        <H>Assign</H>
        <Card className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Everyone with an active plan in"><Select value={pkg} onChange={(x) => setPkg(x.target.value)}><option value="">Choose a course</option>{targets?.packages.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Button disabled={!pkg} onClick={() => void act('/assignments', 'POST', { packageId: pkg })}>Assign course</Button>
          </div>
          <Field label="Or pick students"><Input value={find} onChange={(x) => setFind(x.target.value)} placeholder="Search by name or email" /></Field>
          {matches.map((s) => (
            <label key={s.id} className="flex items-center gap-3 text-[15px]"><input type="checkbox" checked={picked.includes(s.id)} onChange={(x) => setPicked(x.target.checked ? [...picked, s.id] : picked.filter((i) => i !== s.id))} /><span><b>{s.name}</b> <span className="text-muted">{s.email}</span></span></label>
          ))}
          {!!picked.length && <div><Button onClick={() => void act('/assignments', 'POST', { studentIds: picked }).then((ok) => { if (ok) { setPicked([]); setFind(''); } })}>Assign {picked.length} student(s)</Button></div>}
        </Card>
      </section>

      <section className="mb-8">
        <H>Students and grades</H>
        {!data.students.length ? <Empty>Not assigned to anyone yet.</Empty> : (
          <Table head={['Name', 'Status', 'MCQ', 'Written', 'Total', 'Violations', '']}>
            {data.students.map((s) => {
              const a = s.attempt;
              return (
                <tr key={s.id}>
                  <td><Link href={`/dashboard/admin/users/${s.id}`} className="font-semibold hover:underline">{s.name}</Link><div className="text-sm text-muted">{s.email}</div></td>
                  <td>{!a ? 'Not started' : !a.submittedAt ? 'In progress' : <>{END_LABEL[a.submitReason!]}<div className="text-sm text-muted">{fmtDate(a.submittedAt, true)}</div></>}</td>
                  <td className="font-mono">{a?.mcqScore ?? '-'}</td><td className="font-mono">{a?.writtenScore ?? '-'}</td>
                  <td className="font-mono font-bold">{a?.submittedAt ? `${a.totalScore} / ${a.maxScore}` : '-'}</td>
                  <td className="font-mono">{a?.violationCount ?? '-'}</td>
                  <td className="whitespace-nowrap text-sm font-semibold">
                    {a ? <>
                      <button className="me-3 underline" onClick={() => setOpen(open === s.id ? null : s.id)}>{open === s.id ? 'Close' : 'Answers'}</button>
                      <button className="text-danger underline" onClick={() => confirm(`Reset ${s.name}'s attempt? Their answers, marks and alerts for this exam are deleted and they can sit it again.`) && void act(`/attempts/${s.id}`, 'DELETE', undefined, 'Attempt reset').then(() => setOpen(null))}>Reset</button>
                    </> : <button className="underline" onClick={() => void act(`/assignments/${s.id}`, 'DELETE', undefined, 'Removed')}>Remove</button>}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </section>

      {open && attempt && (
        <section className="mb-8">
          <H>{attempt.name}: answers</H>
          <p className="mb-3 text-sm text-muted">Written answers are marked by matching key ideas, which can be wrong both ways. Read them and change any mark you disagree with.</p>
          <ExamReview questions={attempt.questions} action={attempt.submittedAt ? (q) => (
            <label className="mt-2 flex items-center gap-2 text-sm font-semibold">Change mark
              <Select className="!w-24" value={q.score} onChange={(x) => void act(`/attempts/${open}/marks`, 'PATCH', { questionId: q.id, score: Number(x.target.value) }, 'Mark changed')}>
                {Array.from({ length: q.marks * 2 + 1 }, (_, i) => i / 2).map((v) => <option key={v} value={v}>{v}</option>)}
              </Select>
            </label>
          ) : undefined} />
        </section>
      )}

      <section className="mb-8">
        <H>Alerts</H>
        {!data.alerts.length ? <Empty>No violations recorded.</Empty> : (
          <Table head={['Time', 'Name', 'Event', 'Violation count']}>
            {data.alerts.map((v) => <tr key={v.id}><td className="text-sm">{fmtDate(v.at, true)}</td><td>{v.name}</td><td>{EVENT_LABEL[v.kind] ?? v.kind}{!v.counted && <span className="text-sm text-muted"> (note only)</span>}</td><td className="font-mono">{v.count}</td></tr>)}
          </Table>
        )}
      </section>

      <section>
        <H>Questions and model answers</H>
        <ol className="flex flex-col gap-3">
          {e.questions.map((q, i) => (
            <li key={q.id}><Card>
              <p dir="auto" className="font-semibold">{i + 1}. {q.text} <span className="font-normal text-muted">[{q.marks}]{q.lesson ? ` · lesson ${q.lesson}` : ''}</span></p>
              {q.hint && <p dir="auto" className="text-sm text-muted">Hint: {q.hint}</p>}
              {q.kind === 'MCQ' ? <ul className="mt-1 text-[15px]">{q.options.map((o, n) => <li key={n} dir="auto" className={n === q.correctIndex ? 'font-bold' : 'text-muted'}>{String.fromCharCode(65 + n)}. {o}{n === q.correctIndex ? ' ✓' : ''}</li>)}</ul>
                : <div className="mt-1 text-[15px]"><p dir="auto">{q.modelAnswer}</p><p className="text-sm text-muted">Key ideas: {q.rubric?.ideas.map((x) => x.join(' / ').replace(/\*/g, '')).join('; ')}</p></div>}
            </Card></li>
          ))}
        </ol>
      </section>
    </>
  );
}
