'use client';
import { useEffect, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { TEMPLATE_LABEL, templateFor, waLink, type TemplateId } from '@/lib/whatsapp';
import { BulkEmail, noSelection, type Selection } from '@/components/admin/bulk-email';
import { useNoWhatsApp, WhatsAppCell } from '@/components/admin/no-whatsapp';
import { WhatsAppQueue } from '@/components/admin/whatsapp-queue';
import { Badge, Button, Card, Empty, Field, Input, PageTitle, Select } from '@/components/ui';

type Lead = { id: string; kind: string; name: string; phone: string; email: string | null; track: string | null; whoFor: string | null; score: number | null; level: string | null; lang: string; createdAt: string };

type Person = { id: string; role: string; children: { enrollments: { package: { name: string } }[] }[]; name: string; email: string; phone: string | null; phone2: string | null; track: string | null; language: string | null; createdAt: string; enrollments: { package: { name: string } }[] };
type People = { items: Person[]; total: number; page: number; pages: number };

/** Own packages, or for a parent, their children's */
const packagesOf = (u: Person) => [...new Set([...u.enrollments, ...u.children.flatMap((c) => c.enrollments)].map((e) => e.package.name))];

const Tick = ({ label, checked, onChange, some = false }: { label: string; checked: boolean; some?: boolean; onChange: (on: boolean) => void }) => (
  <input type="checkbox" aria-label={label} checked={checked} ref={(el) => { if (el) el.indeterminate = some && !checked; }} onChange={(e) => onChange(e.target.checked)} className="size-5 cursor-pointer align-middle accent-(--color-clay)" />
);

/** Every student and parent account, enrolled or not, so any of them can be messaged from here. */
function AllPeople({ template, sender, selected, pickPeople, marks }: { marks: ReturnType<typeof useNoWhatsApp>; template: TemplateId; sender: string; selected: Set<string>; pickPeople: (ids: string[], on: boolean) => void }) {
  const [q, setQ] = useState('');
  const [enrolled, setEnrolled] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const params = new URLSearchParams({ role: role || 'STUDENT,PARENT', page: String(page), pageSize: '10', ...(q && { q }), ...(enrolled && { enrolled }) });
  const { data, error } = useQuery({ queryKey: ['users', 'leads', params.toString()], placeholderData: keepPreviousData, queryFn: () => api<People>(`/users?${params}`) });
  const [selecting, setSelecting] = useState(false);
  const [selectError, setSelectError] = useState('');
  const selectAll = async () => {
    setSelecting(true); setSelectError('');
    try { pickPeople((await api<{ ids: string[] }>(`/admin/broadcasts/people?${new URLSearchParams({ role, q, enrolled })}`)).ids, true); } catch (e) { setSelectError((e as Error).message); }
    setSelecting(false);
  };
  const onPage = data?.items.map((u) => u.id) ?? [];
  const pick = (u: Person) => templateFor(template, { account: true, enrolled: packagesOf(u).length > 0 });

  return (
    <>
      <h2 className="mt-10 mb-1 font-mono text-lg font-bold">Students and parents ({data?.total ?? 0})</h2>
      <p className="mb-3 text-sm text-muted">The WhatsApp button uses the message chosen above. “First reply” becomes a welcome message for people without a package, and a check-in for enrolled ones.</p>
      <div className="mb-3 flex flex-wrap gap-3">
        <Input placeholder="Search name, email or mobile" aria-label="Search students and parents" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} className="max-w-xs" />
        <Select aria-label="Account type" value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} className="max-w-[200px]">
          <option value="">Students and parents</option>
          <option value="STUDENT">Students</option>
          <option value="PARENT">Parents</option>
        </Select>
        <Select aria-label="Enrolment" value={enrolled} onChange={(e) => { setEnrolled(e.target.value); setPage(1); }} className="max-w-[200px]">
          <option value="">Enrolled or not</option>
          <option value="yes">Has a package</option>
          <option value="no">No package yet</option>
        </Select>
        {!!data?.total && <Button variant="secondary" disabled={selecting} onClick={() => void selectAll()}>{selecting ? 'Selecting…' : `Select all ${data.total}`}</Button>}
      </div>
      {selectError && <p role="alert" className="mb-3 text-sm text-danger">{selectError}</p>}
      {error ? <Empty>{(error as Error).message}</Empty> : !data ? <p className="text-muted">Loading…</p> : !data.total ? <Empty>Nobody matches.</Empty> : (
        <>
          <Card className="overflow-x-auto !p-0">
            <table className="w-full min-w-[800px] text-left text-[15px]">
              <thead className="border-b border-line text-sm text-muted"><tr><th className="py-3 ps-4"><Tick label="Select everyone on this page" checked={onPage.every((id) => selected.has(id))} some={onPage.some((id) => selected.has(id))} onChange={(on) => pickPeople(onPage, on)} /></th>{['Name', 'Mobile', 'Type', 'Track', 'Package', 'Joined', ''].map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
              <tbody>
                {data.items.map((u) => (
                  <tr key={u.id} className="border-b border-line last:border-0">
                    <td className="py-3 ps-4"><Tick label={`Select ${u.name}`} checked={selected.has(u.id)} onChange={(on) => pickPeople([u.id], on)} /></td>
                    <td className="px-4 py-3 font-semibold">{u.name}<div className="text-sm font-normal text-muted">{u.email}</div></td>
                    <td className="px-4 py-3" dir="ltr">{u.phone ?? ''}{u.phone2 && <div className="text-sm text-muted">{u.phone2}</div>}</td>
                    <td className="px-4 py-3">{u.role === 'PARENT' ? 'Parent' : 'Student'}</td>
                    <td className="px-4 py-3">{u.track ?? ''}</td>
                    <td className="px-4 py-3">{packagesOf(u).length ? packagesOf(u).map((n) => <div key={n}>{n}</div>) : <span className="text-muted">None</span>}</td>
                    <td className="px-4 py-3 text-muted">{fmtDate(u.createdAt)}</td>
                    <td className="px-4 py-3"><WhatsAppCell id={`u:${u.id}`} name={u.name} phone={u.phone} marks={marks} href={u.phone && waLink({ name: u.name, phone: u.phone, track: u.track, whoFor: u.role === 'PARENT' ? 'parent' : 'student', level: null, lang: u.language === 'ar' ? 'ar' : 'en' }, pick(u), sender)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-muted">
            <span>Showing {(data.page - 1) * 10 + 1}–{Math.min(data.page * 10, data.total)} of {data.total}</span>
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

export default function LeadsPage() {
  const { data, isLoading } = useQuery({ queryKey: ['leads'], queryFn: () => api<Lead[]>('/admin/leads') });
  const [sender, setSender] = useState('');
  const [template, setTemplate] = useState<TemplateId>('first');
  useEffect(() => setSender(localStorage.getItem('codiq:wa-sender') ?? ''), []);
  const saveSender = (v: string) => { setSender(v); localStorage.setItem('codiq:wa-sender', v); };

  const [selection, setSelection] = useState<Selection>(noSelection);
  const pickFrom = (list: keyof Selection) => (ids: string[], on: boolean) => setSelection((s) => {
    const next = new Set(s[list]);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    return { ...s, [list]: next };
  });
  const pickLeads = pickFrom('leads');
  const [queueing, setQueueing] = useState(false);
  const marks = useNoWhatsApp();
  const leadIds = (data ?? []).map((l) => l.id);

  const csv = () => {
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = ['name,phone,email,track,who,score,level,language,date', ...(data ?? []).map((l) => [l.name, l.phone, l.email, l.track, l.whoFor, l.score, l.level, l.lang, l.createdAt.slice(0, 10)].map(cell).join(','))];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
    a.download = 'codiq-leads.csv'; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <PageTitle title="Leads" sub="People who booked a free first class from the level quiz, and all your students and parents. Tick people to email them together or message them one by one on WhatsApp." action={<Button variant="secondary" onClick={csv} disabled={!data?.length}>Export CSV</Button>} />
      <Card className="mb-6 grid gap-4 sm:grid-cols-2">
        <Field label="Your name in the message" hint="Saved in this browser.">
          <Input value={sender} onChange={(e) => saveSender(e.target.value)} placeholder="e.g. Ahmed" />
        </Field>
        <Field label="WhatsApp message" hint="Opens WhatsApp with the text filled in. Fill any [BRACKETS], then press Send. If someone asks you to stop, press “Don’t message” next to their name.">
          <Select value={template} onChange={(e) => setTemplate(e.target.value as TemplateId)}>
            {(Object.keys(TEMPLATE_LABEL) as TemplateId[]).map((id) => <option key={id} value={id}>{TEMPLATE_LABEL[id]}</option>)}
          </Select>
        </Field>
      </Card>
      {marks.error && <p role="alert" className="mb-4 text-sm text-danger">Could not load who asked not to be messaged, so the WhatsApp buttons are hidden. Refresh the page to try again.</p>}
      {isLoading ? <p className="text-muted">Loading…</p> : !data?.length ? <Empty>No free-class requests yet. A request is saved only when someone finishes the level quiz and presses “Book a free first class”. Quiz answers alone are not saved. All students and parents are listed below.</Empty> : (
        <Card className="overflow-x-auto !p-0">
          <table className="w-full min-w-[800px] text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted"><tr><th className="py-3 ps-4"><Tick label="Select every lead" checked={leadIds.every((id) => selection.leads.has(id))} some={selection.leads.size > 0} onChange={(on) => pickLeads(leadIds, on)} /></th>{['Name', 'Mobile', 'Track', 'Who', 'Level', 'Date', ''].map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {data.map((l) => (
                <tr key={l.id} className="border-b border-line last:border-0">
                  <td className="py-3 ps-4"><Tick label={`Select ${l.name}`} checked={selection.leads.has(l.id)} onChange={(on) => pickLeads([l.id], on)} /></td>
                  <td className="px-4 py-3 font-semibold">{l.name}{l.email && <div className="text-sm font-normal text-muted">{l.email}</div>}</td>
                  <td className="px-4 py-3" dir="ltr">{l.phone}</td>
                  <td className="px-4 py-3">{l.track ?? ''}</td>
                  <td className="px-4 py-3">{l.whoFor ?? ''}</td>
                  <td className="px-4 py-3">{l.level ? <Badge tone={l.level === 'ready' ? 'good' : l.level === 'building' ? 'accent' : 'neutral'}>{l.level} · {l.score}/4</Badge> : ''}</td>
                  <td className="px-4 py-3 text-muted">{fmtDate(l.createdAt)}</td>
                  <td className="px-4 py-3"><WhatsAppCell id={`l:${l.id}`} name={l.name} phone={l.phone} marks={marks} href={waLink(l, template, sender)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <AllPeople marks={marks} template={template} sender={sender} selected={selection.users} pickPeople={pickFrom('users')} />
      <BulkEmail selection={selection} clear={() => setSelection(noSelection())} sender={sender} onWhatsApp={() => setQueueing(true)} />
      <WhatsAppQueue selection={selection} starting={queueing} template={template} sender={sender} onStarted={() => { setQueueing(false); setSelection(noSelection()); }} onCancel={() => setQueueing(false)} />
    </>
  );
}
