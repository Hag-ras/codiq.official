'use client';
import { useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { waNumber } from '@/lib/whatsapp';
import { Button, Empty, Input, PageTitle, Select } from '@/components/ui';
import { Avatar } from '@/components/avatar';
import { GRADE_LABEL, TRACK_LABEL, type Grade, type Package, type Track } from '@/lib/types';

type Student = {
  id: string; name: string; email: string; phone: string | null; phone2: string | null; track: Track | null; grade: Grade | null; avatar: string | null; createdAt: string;
  enrollments: { package: { name: string }; group: { name: string } | null }[];
};
type Res = { items: Student[]; total: number; page: number; pages: number };
const PAGE_SIZE = 10;

export default function StudentsPage() {
  const [f, setF] = useState({ q: '', track: '', grade: '', enrolled: '', packageId: '' });
  const [page, setPage] = useState(1);
  const set = (k: keyof typeof f, v: string) => { setF((x) => ({ ...x, [k]: v, ...(k === 'track' && v !== 'SCHOOL' ? { grade: '' } : {}) })); setPage(1); };
  const params = new URLSearchParams({ role: 'STUDENT', page: String(page), pageSize: String(PAGE_SIZE) });
  Object.entries(f).forEach(([k, v]) => v && params.set(k, v));
  const { data, error } = useQuery({ queryKey: ['users', 'students', params.toString()], placeholderData: keepPreviousData, queryFn: () => api<Res>(`/users?${params}`) });
  const { data: packages } = useQuery({ queryKey: ['packages', 'manage'], queryFn: () => api<Package[]>('/packages/manage/all') });
  const filtered = Object.values(f).some(Boolean);

  return (
    <>
      <PageTitle title="Students" sub="Everyone with a student account in the academy." />
      <div className="mb-4 flex flex-wrap gap-3">
        <Input placeholder="Search name, email or mobile" aria-label="Search students" value={f.q} onChange={(e) => set('q', e.target.value)} className="max-w-xs" />
        <Select aria-label="Track" value={f.track} onChange={(e) => set('track', e.target.value)} className="max-w-[180px]">
          <option value="">All tracks</option>
          {(Object.keys(TRACK_LABEL) as Track[]).map((t) => <option key={t} value={t}>{TRACK_LABEL[t]}</option>)}
        </Select>
        {f.track === 'SCHOOL' && (
          <Select aria-label="School year" value={f.grade} onChange={(e) => set('grade', e.target.value)} className="max-w-[180px]">
            <option value="">All school years</option>
            {(Object.keys(GRADE_LABEL) as Grade[]).map((g) => <option key={g} value={g}>{GRADE_LABEL[g]}</option>)}
          </Select>
        )}
        <Select aria-label="Enrolment" value={f.enrolled} onChange={(e) => set('enrolled', e.target.value)} disabled={!!f.packageId} className="max-w-[200px]">
          <option value="">Enrolled or not</option>
          <option value="yes">Has a package</option>
          <option value="no">No package yet</option>
        </Select>
        <Select aria-label="Package" value={f.packageId} onChange={(e) => set('packageId', e.target.value)} className="max-w-[240px]">
          <option value="">All packages</option>
          {packages?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </Select>
        {filtered && <Button variant="ghost" onClick={() => { setF({ q: '', track: '', grade: '', enrolled: '', packageId: '' }); setPage(1); }}>Clear</Button>}
      </div>
      {error ? <Empty>{(error as Error).message}</Empty> : !data ? <p className="text-muted">Loading…</p> : !data.total ? <Empty>{filtered ? 'No students match these filters.' : 'No students yet.'}</Empty> : (
        <>
          <div className="overflow-x-auto rounded-xl border border-line bg-white">
            <table className="w-full min-w-[900px] text-left text-[15px]">
              <thead className="border-b border-line text-sm text-muted"><tr>{['Student', 'Mobile', 'Track', 'Packages', 'Joined'].map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {data.items.map((s) => (
                  <tr key={s.id}>
                    <td className="max-w-[300px] px-4 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={s.name} src={s.avatar} size={40} />
                        <div className="min-w-0 flex-1"><Link href={`/dashboard/admin/users/${s.id}`} className="block truncate font-semibold hover:underline">{s.name}</Link><div className="truncate text-sm text-muted">{s.email}</div></div>
                      </div>
                    </td>
                    <td className="px-4 py-3" dir="ltr">{s.phone ? <a href={`https://wa.me/${waNumber(s.phone)}`} target="_blank" rel="noreferrer" className="hover:underline">{s.phone}</a> : '-'}{s.phone2 && <a href={`https://wa.me/${waNumber(s.phone2)}`} target="_blank" rel="noreferrer" className="block text-sm text-muted hover:underline">{s.phone2}</a>}</td>
                    <td className="px-4 py-3">{s.track ? TRACK_LABEL[s.track] : '-'}{s.grade && <div className="text-sm text-muted">{GRADE_LABEL[s.grade]}</div>}</td>
                    <td className="px-4 py-3">{s.enrollments.length ? s.enrollments.map((e) => <div key={e.package.name}>{e.package.name}{e.group && <span className="text-sm text-muted"> · {e.group.name}</span>}</div>) : <span className="text-muted">None</span>}</td>
                    <td className="px-4 py-3 text-muted">{fmtDate(s.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
            <span>Showing {(data.page - 1) * PAGE_SIZE + 1}–{Math.min(data.page * PAGE_SIZE, data.total)} of {data.total}</span>
            <div className="flex items-center gap-2">
              <Button variant="secondary" className="min-h-9 py-1.5" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>Previous</Button>
              <span>Page {data.page} of {data.pages}</span>
              <Button variant="secondary" className="min-h-9 py-1.5" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>Next</Button>
            </div>
          </div>
        </>
      )}
    </>
  );
}
