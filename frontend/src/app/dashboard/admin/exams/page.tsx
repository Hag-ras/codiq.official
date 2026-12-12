'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Badge, Button, Card, Empty, PageTitle, Textarea } from '@/components/ui';

type Row = { id: string; title: string; subject: string; durationMin: number; publishedAt: string | null; questions: number; marks: number; assigned: number; submitted: number };

const EXAMPLE = `Title: Chapter 3 exam
Subject: Programming and AI
Minutes: 60
Violations: 5

Q: Multiple choice question text
Lesson: 3-1
A) first option
B) second option
C) third option
D) fourth option
Answer: B
Hint: optional, shown when the student asks for it

Q: Written question text
Lesson: 3-2
Model: A full model answer
Idea: key idea | another wording
Idea: second key idea | synonym
Full: 2
Half: 1`;

export default function AdminExamsPage() {
  const router = useRouter();
  const { data, error } = useQuery({ queryKey: ['admin-exams'], queryFn: () => api<Row[]>('/admin/exams'), staleTime: 0, refetchOnMount: 'always' });
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);

  async function add() {
    setProblem('');
    let body: { exam: unknown } | { script: string } = { script: text };
    if (text.trimStart().startsWith('{')) {
      try { body = { exam: JSON.parse(text) }; } catch (e) { return setProblem(`This is not valid JSON: ${(e as Error).message}`); }
    }
    setBusy(true);
    try {
      const made = await api<{ id: string; warnings: string[] }>('/admin/exams', { method: 'POST', json: body });
      if (made.warnings.length) sessionStorage.setItem(`exam-warnings-${made.id}`, JSON.stringify(made.warnings));
      router.push(`/dashboard/admin/exams/${made.id}`);
    } catch (e) {
      setProblem((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <PageTitle title="Exams" sub="Timed, protected exams, marked automatically" action={<Button onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'New exam'}</Button>} />
      {adding && (
        <Card className="mb-6 flex flex-col gap-3">
          <p className="text-[15px]">Upload a question script (.txt), a Questions.gs or an exam file (.json), or paste it. The questions, answers and hints are added automatically after a check: every model answer must earn full marks. It starts as a draft, and never replaces an earlier exam.</p>
          <input type="file" accept=".txt,.md,.gs,.json,text/plain,application/json" aria-label="Question script" onChange={(e) => void e.target.files?.[0]?.text().then(setText)} />
          <Textarea aria-label="Question script contents" rows={12} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} className="font-mono text-sm" spellCheck={false} />
          {problem && <p role="alert" className="text-danger">{problem}</p>}
          <div className="flex gap-3"><Button variant="accent" onClick={add} disabled={busy || !text.trim()}>Check and create draft</Button><Button variant="ghost" onClick={() => setText(EXAMPLE)}>Show an example</Button><a className="self-center font-semibold underline" download="codiq-exam-template.txt" href={`data:text/plain;charset=utf-8,${encodeURIComponent(EXAMPLE)}`}>Download template</a></div>
        </Card>
      )}
      {error ? <Empty>{(error as Error).message}</Empty> : !data ? <div className="h-40 animate-pulse rounded-xl bg-black/5" /> : !data.length ? <Empty>No exams yet.</Empty> : (
        <div className="flex flex-col gap-3">
          {data.map((e) => (
            <Link key={e.id} href={`/dashboard/admin/exams/${e.id}`}>
              <Card className="flex flex-wrap items-center justify-between gap-3 hover:border-ink">
                <div><div className="font-semibold">{e.title}</div><div className="text-sm text-muted">{e.subject} · {e.questions} questions · {e.marks} marks · {e.durationMin} min</div></div>
                <div className="flex items-center gap-3 text-sm"><span>{e.submitted} of {e.assigned} submitted</span><Badge tone={e.publishedAt ? 'good' : 'neutral'}>{e.publishedAt ? 'Published' : 'Draft'}</Badge></div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
