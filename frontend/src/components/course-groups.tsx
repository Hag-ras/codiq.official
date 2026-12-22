'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { Badge, Button, ButtonLink, Card, Empty, Input, Select } from '@/components/ui';

type Student = { enrollmentId: string; name: string; email: string; completed: number; total: number; lastActive: string | null };
type Group = { id: string; name: string; sessions: { id: string; order: number; title: string; type: string; hasRecording: boolean }[]; students: Student[] };
type Data = { sharedSessions: number; groups: Group[]; unplaced: Student[] };

function Bar({ done, total }: { done: number; total: number }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-black/10"><div className="h-full bg-(--accent)" style={{ width: `${pct}%` }} /></div>
      <span className="font-mono text-sm">{done}/{total}</span>
    </div>
  );
}

/** Class groups of one course: each group has its own sessions (recordings, dates) and its own progress. */
export function CourseGroups({ courseId }: { courseId: string }) {
  const qc = useQueryClient();
  const key = ['course-groups', courseId];
  const { data, error } = useQuery({ queryKey: key, queryFn: () => api<Data>(`/admin/courses/${courseId}/groups`), staleTime: 0, refetchOnMount: 'always' });
  const [name, setName] = useState('');
  const [err, setErr] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['admin-course', courseId] }); };
  const run = async (f: () => Promise<unknown>) => { setErr(''); try { await f(); refresh(); } catch (e) { setErr((e as Error).message); } };

  if (error) return <Empty>{(error as Error).message}</Empty>;
  if (!data) return <div className="mb-8 h-24 animate-pulse rounded-xl bg-black/5" />;
  const move = (s: Student, groupId: string) => run(() => api(`/admin/enrollments/${s.enrollmentId}/group`, { method: 'PATCH', json: { groupId: groupId || null } }));
  const picker = (s: Student, current: string) => (
    <Select value={current} onChange={(e) => void move(s, e.target.value)} aria-label={`Group of ${s.name}`} className="!min-h-9 max-w-44 !py-1 text-sm">
      <option value="">No group</option>
      {data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
    </Select>
  );

  return (
    <section className="mb-8">
      <h2 className="mb-1 font-mono text-lg font-bold">Class groups ({data.groups.length})</h2>
      <p className="mb-3 max-w-3xl text-sm text-muted">
        Use groups when one set of students moves faster than another. Each group has its own sessions with its own recordings, and its own progress.
        {data.sharedSessions > 0 && ` The ${data.sharedSessions} session(s) added without a group stay visible to every group.`} A student sees nothing from a group until you place them in it.
      </p>
      <form className="mb-4 flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; void run(async () => { await api(`/admin/courses/${courseId}/groups`, { method: 'POST', json: { name } }); setName(''); }); }}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="New group, e.g. Saturday group" aria-label="New group name" maxLength={60} />
        <Button type="submit">Add group</Button>
      </form>
      {err && <p role="alert" className="mb-3 rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger">{err}</p>}

      <div className="flex flex-col gap-4">
        {data.groups.map((g) => (
          <Card key={g.id}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-bold">{g.name} <Badge>{g.students.length} student{g.students.length === 1 ? '' : 's'}</Badge></h3>
              <div className="flex flex-wrap gap-2">
                <ButtonLink href={`/dashboard/admin/sessions/new?package=${courseId}&group=${g.id}`} variant="secondary">Add session to this group</ButtonLink>
                <Button variant="ghost" onClick={() => { const n = prompt('Rename group', g.name); if (n?.trim()) void run(() => api(`/admin/groups/${g.id}`, { method: 'PATCH', json: { name: n } })); }}>Rename</Button>
                <Button variant="ghost" onClick={() => { if (confirm(`Delete the group "${g.name}"? Its students become ungrouped.`)) void run(() => api(`/admin/groups/${g.id}`, { method: 'DELETE' })); }}>Delete</Button>
              </div>
            </div>
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <h4 className="mb-2 text-sm font-semibold text-muted">Sessions of this group</h4>
                {!g.sessions.length ? <p className="text-sm text-muted">No sessions yet. Add one to give this group its own recordings.</p> : (
                  <ol className="divide-y divide-line rounded-lg border border-line bg-white text-[15px]">
                    {g.sessions.map((s) => (
                      <li key={s.id} className="flex items-center gap-3 px-3 py-2">
                        <span className="w-6 font-mono text-muted">{s.order}</span>
                        <Link href={`/dashboard/admin/sessions/${s.id}/edit`} className="min-w-0 flex-1 truncate font-semibold hover:underline">{s.title}</Link>
                        {s.type === 'LIVE' ? <Badge>Live</Badge> : <Badge tone={s.hasRecording ? 'good' : 'warn'}>{s.hasRecording ? 'Video' : 'No video'}</Badge>}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
              <div>
                <h4 className="mb-2 text-sm font-semibold text-muted">Progress</h4>
                {!g.students.length ? <p className="text-sm text-muted">No students placed here yet.</p> : (
                  <ul className="divide-y divide-line rounded-lg border border-line bg-white text-[15px]">
                    {g.students.map((s) => (
                      <li key={s.enrollmentId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                        <div className="min-w-0"><div className="truncate font-semibold">{s.name}</div><div className="text-xs text-muted">{s.lastActive ? `Last finished ${fmtDate(s.lastActive)}` : 'Nothing finished yet'}</div></div>
                        <div className="flex items-center gap-3"><Bar done={s.completed} total={s.total} />{picker(s, g.id)}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </Card>
        ))}
        {data.groups.length > 0 && data.unplaced.length > 0 && (
          <Card>
            <h3 className="mb-2 text-lg font-bold">Not in a group yet ({data.unplaced.length})</h3>
            <ul className="divide-y divide-line rounded-lg border border-line bg-white text-[15px]">
              {data.unplaced.map((s) => (
                <li key={s.enrollmentId} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0"><div className="truncate font-semibold">{s.name}</div><div className="text-xs text-muted">{s.email}</div></div>
                  {picker(s, '')}
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </section>
  );
}
