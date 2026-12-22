'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { TEMPLATE_LABEL, waLink, type TemplateId } from '@/lib/whatsapp';
import { Badge, Button, Card, Empty, Field, Input, PageTitle, Select } from '@/components/ui';

type Lead = { id: string; kind: string; name: string; phone: string; email: string | null; track: string | null; whoFor: string | null; score: number | null; level: string | null; lang: string; createdAt: string };

type Signup = { id: string; name: string; email: string; phone: string | null; role: string; track: string | null; grade: string | null; language: string | null; createdAt: string };

export default function LeadsPage() {
  const { data: signups } = useQuery({ queryKey: ['leads', 'signups'], queryFn: () => api<Signup[]>('/admin/leads/signups') });
  const { data, isLoading } = useQuery({ queryKey: ['leads'], queryFn: () => api<Lead[]>('/admin/leads') });
  const [sender, setSender] = useState('');
  const [template, setTemplate] = useState<TemplateId>('first');
  useEffect(() => setSender(localStorage.getItem('codiq:wa-sender') ?? ''), []);
  const saveSender = (v: string) => { setSender(v); localStorage.setItem('codiq:wa-sender', v); };

  const csv = () => {
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = ['name,phone,email,track,who,score,level,language,date', ...(data ?? []).map((l) => [l.name, l.phone, l.email, l.track, l.whoFor, l.score, l.level, l.lang, l.createdAt.slice(0, 10)].map(cell).join(','))];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([rows.join('\n')], { type: 'text/csv' }));
    a.download = 'codiq-leads.csv'; a.click(); URL.revokeObjectURL(a.href);
  };
  return (
    <>
      <PageTitle title="Leads" sub="People who booked a free first class from the level quiz, and people who signed up but have not enrolled yet." action={<Button variant="secondary" onClick={csv} disabled={!data?.length}>Export CSV</Button>} />
      <Card className="mb-6 grid gap-4 sm:grid-cols-2">
        <Field label="Your name in the message" hint="Saved in this browser.">
          <Input value={sender} onChange={(e) => saveSender(e.target.value)} placeholder="e.g. Ahmed" />
        </Field>
        <Field label="Message to send" hint="Opens WhatsApp with the text filled in. Fill any [BRACKETS], then press Send.">
          <Select value={template} onChange={(e) => setTemplate(e.target.value as TemplateId)}>
            {(Object.keys(TEMPLATE_LABEL) as TemplateId[]).map((id) => <option key={id} value={id}>{TEMPLATE_LABEL[id]}</option>)}
          </Select>
        </Field>
      </Card>
      {isLoading ? <p className="text-muted">Loading…</p> : !data?.length ? <Empty>No free-class requests yet. A request is saved only when someone finishes the level quiz and presses “Book a free first class”. Quiz answers alone are not saved. Sign-ups without a package are listed below.</Empty> : (
        <Card className="overflow-x-auto !p-0">
          <table className="w-full min-w-[800px] text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted"><tr>{['Name', 'Mobile', 'Track', 'Who', 'Level', 'Date', ''].map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {data.map((l) => (
                <tr key={l.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 font-semibold">{l.name}{l.email && <div className="text-sm font-normal text-muted">{l.email}</div>}</td>
                  <td className="px-4 py-3" dir="ltr">{l.phone}</td>
                  <td className="px-4 py-3">{l.track ?? ''}</td>
                  <td className="px-4 py-3">{l.whoFor ?? ''}</td>
                  <td className="px-4 py-3">{l.level ? <Badge tone={l.level === 'ready' ? 'good' : l.level === 'building' ? 'accent' : 'neutral'}>{l.level} · {l.score}/4</Badge> : ''}</td>
                  <td className="px-4 py-3 text-muted">{fmtDate(l.createdAt)}</td>
                  <td className="px-4 py-3"><a href={waLink(l, template, sender)} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-lg bg-ink px-3 text-sm font-semibold text-paper">WhatsApp</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <h2 className="mt-10 mb-1 font-mono text-lg font-bold">Signed up, not enrolled yet ({signups?.length ?? 0})</h2>
      <p className="mb-3 text-sm text-muted">Accounts created in the last 90 days with no package. The WhatsApp button uses the message chosen above (“First reply” becomes the welcome message for sign-ups).</p>
      {!signups ? <p className="text-muted">Loading…</p> : !signups.length ? <Empty>Everyone who signed up recently has enrolled.</Empty> : (
        <Card className="overflow-x-auto !p-0">
          <table className="w-full min-w-[700px] text-left text-[15px]">
            <thead className="border-b border-line text-sm text-muted"><tr>{['Name', 'Mobile', 'Type', 'Track', 'Joined', ''].map((h, i) => <th key={i} className="px-4 py-3 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {signups.map((u) => (
                <tr key={u.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3 font-semibold">{u.name}<div className="text-sm font-normal text-muted">{u.email}</div></td>
                  <td className="px-4 py-3" dir="ltr">{u.phone ?? ''}</td>
                  <td className="px-4 py-3">{u.role === 'PARENT' ? 'Parent' : 'Student'}</td>
                  <td className="px-4 py-3">{u.track ?? ''}</td>
                  <td className="px-4 py-3 text-muted">{fmtDate(u.createdAt)}</td>
                  <td className="px-4 py-3">{u.phone && <a href={waLink({ name: u.name, phone: u.phone, track: u.track, whoFor: u.role === 'PARENT' ? 'parent' : 'student', level: null, lang: u.language === 'ar' ? 'ar' : 'en' }, template === 'first' ? 'welcome' : template, sender)} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center rounded-lg bg-ink px-3 text-sm font-semibold text-paper">WhatsApp</a>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
