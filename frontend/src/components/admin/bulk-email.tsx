'use client';
import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { message, type TemplateId } from '@/lib/whatsapp';
import { Badge, Button, Card, cx, Field, Input, Select, Textarea } from '@/components/ui';

export type Selection = { users: Set<string>; leads: Set<string> };
export const noSelection = (): Selection => ({ users: new Set(), leads: new Set() });

type Lang = 'en' | 'ar';
type Draft = Record<Lang, { subject: string; body: string }>;
type Preview = {
  total: number; ready: boolean; skipped: { optedOut: number; alreadySent: number; noEmail: number; duplicate: number };
  samples: { lang: Lang; count: number; to: string; subject: string; html: string }[];
};
type Item = { id: string; subjectEn: string | null; subjectAr: string | null; createdBy: string; createdAt: string; waiting: number; sent: number; failed: number; stopped: number };
type Detail = { id: string; recipients: { id: string; name: string; email: string; status: string; error: string | null }[] };

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const empty = (): Draft => ({ en: { subject: '', body: '' }, ar: { subject: '', body: '' } });

/** The WhatsApp messages that also make sense as an email to many people. */
const STARTERS: { id: TemplateId; label: string; en: string; ar: string }[] = [
  { id: 'welcome', label: 'Welcome (new sign-up)', en: 'Welcome to Codiq, {name}', ar: 'أهلاً بيك في كوديك يا {name}' },
  { id: 'checkIn', label: 'Check-in (enrolled)', en: 'How are your classes going, {name}?', ar: 'الحصص ماشية معاك إزاي يا {name}؟' },
  { id: 'nudge', label: 'Free class reminder', en: 'Your free first class at Codiq', ar: 'أول حصة مجانية ليك في كوديك' },
];
const starter = (id: TemplateId, sender: string): Draft => {
  const s = STARTERS.find((x) => x.id === id)!;
  const text = (lang: Lang) => message(id, { name: '{name}', phone: '', track: null, whoFor: null, level: null, lang }, sender);
  return { en: { subject: s.en, body: text('en') }, ar: { subject: s.ar, body: text('ar') } };
};

/** Write, check, send. Nothing goes out before the last button on the second step. */
function Compose({ selection, sender, onClose, onSent }: { selection: Selection; sender: string; onClose: () => void; onSent: () => void }) {
  const [lang, setLang] = useState<Lang>('en');
  const [draft, setDraft] = useState<Draft>(empty);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [shown, setShown] = useState<Lang>('en');
  // One id per composed email: pressing Send twice, or again after a lost connection, can't send it twice
  const requestId = useRef(crypto.randomUUID());
  const count = selection.users.size + selection.leads.size;
  const written = draft.en.subject || draft.en.body || draft.ar.subject || draft.ar.body;
  const content = { subjectEn: draft.en.subject, bodyEn: draft.en.body, subjectAr: draft.ar.subject, bodyAr: draft.ar.body };
  const audience = { ...content, userIds: [...selection.users], leadIds: [...selection.leads] };
  const set = (k: 'subject' | 'body', v: string) => setDraft((d) => ({ ...d, [lang]: { ...d[lang], [k]: v } }));

  const check = useMutation({
    mutationFn: () => api<Preview>('/admin/broadcasts/preview', { method: 'POST', json: audience }),
    onSuccess: (p) => { setPreview(p); setShown(p.samples[0]?.lang ?? 'en'); },
  });
  const test = useMutation({ mutationFn: () => api<{ to: string }>('/admin/broadcasts/test', { method: 'POST', json: content }) });
  const send = useMutation({ mutationFn: () => api('/admin/broadcasts', { method: 'POST', json: { ...audience, requestId: requestId.current } }), onSuccess: onSent });
  const busy = check.isPending || send.isPending;
  const close = () => { if (!send.isPending && (!written || confirm('Close without sending? The text you wrote will be lost.'))) onClose(); };

  const error = (check.error ?? test.error ?? send.error) as Error | null;
  const sample = preview?.samples.find((s) => s.lang === shown);
  const skips = preview && ([
    [preview.skipped.optedOut, 'turned emails off or unsubscribed'],
    [preview.skipped.alreadySent, 'already got this exact message in the last 30 days'],
    [preview.skipped.noEmail, 'left no email address'],
    [preview.skipped.duplicate, 'share an address with someone else on the list'],
  ] as const).filter(([n]) => n > 0);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="bulk-title" onKeyDown={(e) => { if (e.key === 'Escape') close(); }}>
      <div className="max-h-dvh w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-6 sm:max-h-[92dvh] sm:rounded-2xl">
        <h2 id="bulk-title" className="font-mono text-lg font-bold">{preview ? 'Check before sending' : `Email ${people(count)}`}</h2>
        {!preview ? (
          <form className="mt-4 grid gap-4" onSubmit={(e) => { e.preventDefault(); test.reset(); check.mutate(); }}>
            <Field label="Start from">
              <Select autoFocus defaultValue="" onChange={(e) => { const id = e.target.value as TemplateId | ''; if (!written || confirm('Replace what you wrote?')) setDraft(id ? starter(id, sender) : empty()); }}>
                <option value="">Empty message</option>
                {STARTERS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </Select>
            </Field>
            <div className="flex gap-2" role="group" aria-label="Language">
              {(['en', 'ar'] as const).map((l) => (
                <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={cx('min-h-10 rounded-lg border px-4 text-sm font-semibold', lang === l ? 'border-ink bg-ink text-paper' : 'border-line bg-white')}>
                  {l === 'en' ? 'English' : 'Arabic'}{draft[l].subject && draft[l].body ? ' ✓' : ''}
                </button>
              ))}
            </div>
            <Field label="Subject"><Input dir={lang === 'ar' ? 'rtl' : 'ltr'} maxLength={150} value={draft[lang].subject} onChange={(e) => set('subject', e.target.value)} /></Field>
            <Field label="Message" hint="{name} becomes each person's name. Links work as they are.">
              <Textarea dir={lang === 'ar' ? 'rtl' : 'ltr'} rows={9} maxLength={10000} value={draft[lang].body} onChange={(e) => set('body', e.target.value)} />
            </Field>
            <p className="text-sm text-muted">Each person gets the email in the language of their account. If you write only one language, everybody gets that one.</p>
            {error && <p role="alert" className="rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger">{error.message}</p>}
            {test.data && <p role="status" className="rounded-lg bg-[#e1eee6] px-3 py-2 text-sm text-[#2f6449]">Test sent to {test.data.to}.</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
              <Button type="button" variant="secondary" disabled={!written || test.isPending} onClick={() => { check.reset(); test.mutate(); }}>{test.isPending ? 'Sending…' : 'Send me a test'}</Button>
              <Button type="submit" disabled={!written || busy}>{check.isPending ? 'Checking…' : 'Review'}</Button>
            </div>
          </form>
        ) : (
          <div className="mt-4 grid gap-4">
            <p className="text-[15px]"><strong>{people(preview.total)}</strong> will get this email.</p>
            {!!skips?.length && <ul className="list-disc ps-5 text-sm text-muted">{skips.map(([n, why]) => <li key={why}>{people(n)} skipped: {why}</li>)}</ul>}
            {preview.total > 80 && <p className="rounded-lg bg-[#f6ecd6] px-3 py-2 text-sm text-[#7a5a17]">Resend&apos;s free plan sends 100 emails a day, and that includes sign-up and password emails. If you are on it, send to fewer people at a time.</p>}
            {!preview.ready && <p role="alert" className="rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger">Email is not set up on the server yet, so this can&apos;t be sent.</p>}
            {preview.samples.length > 1 && (
              <div className="flex gap-2" role="group" aria-label="Preview language">
                {preview.samples.map((s) => <button key={s.lang} type="button" aria-pressed={shown === s.lang} onClick={() => setShown(s.lang)} className={cx('min-h-10 rounded-lg border px-4 text-sm font-semibold', shown === s.lang ? 'border-ink bg-ink text-paper' : 'border-line bg-white')}>{s.lang === 'en' ? 'English' : 'Arabic'} ({s.count})</button>)}
              </div>
            )}
            {sample && (
              <div>
                <p className="mb-2 text-sm text-muted">As <bdi>{sample.to}</bdi> will see it. Subject: <bdi className="font-semibold text-ink">{sample.subject}</bdi></p>
                <iframe title="Email preview" sandbox="" srcDoc={sample.html} className="h-[340px] w-full rounded-xl border border-line bg-[#f5f3ee]" />
              </div>
            )}
            {error && <p role="alert" className="rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger">{error.message}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => { setPreview(null); send.reset(); }}>Back to edit</Button>
              <Button disabled={busy || !preview.total || !preview.ready} onClick={() => send.mutate()}>{send.isPending ? 'Sending…' : `Send to ${people(preview.total)}`}</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const STATUS: Record<string, { label: string; tone: 'good' | 'bad' | 'neutral' | 'accent' }> = {
  SENT: { label: 'Sent', tone: 'good' }, FAILED: { label: 'Failed', tone: 'bad' }, STOPPED: { label: 'Not sent', tone: 'neutral' }, PENDING: { label: 'Waiting', tone: 'accent' }, SENDING: { label: 'Sending', tone: 'accent' },
};

function Recipients({ id, live }: { id: string; live: boolean }) {
  const { data, error } = useQuery({ queryKey: ['broadcast', id], queryFn: () => api<Detail>(`/admin/broadcasts/${id}`), refetchInterval: live ? 3000 : false });
  if (error) return <p className="mt-3 text-sm text-danger">{(error as Error).message}</p>;
  if (!data) return <p className="mt-3 text-sm text-muted">Loading…</p>;
  return (
    <ul className="mt-3 max-h-72 divide-y divide-line overflow-y-auto border-t border-line text-sm">
      {data.recipients.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="min-w-0 break-words"><strong>{r.name}</strong> <span className="text-muted">{r.email}</span>{r.error && <span className="block text-danger">{r.error}</span>}</span>
          <Badge tone={STATUS[r.status]?.tone}>{STATUS[r.status]?.label ?? r.status}</Badge>
        </li>
      ))}
    </ul>
  );
}

function History() {
  const qc = useQueryClient();
  const [open, setOpen] = useState('');
  const { data } = useQuery({ queryKey: ['broadcasts'], queryFn: () => api<{ ready: boolean; items: Item[] }>('/admin/broadcasts'), refetchInterval: (q) => (q.state.data?.items.some((i) => i.waiting) ? 3000 : false) });
  const act = useMutation({ mutationFn: ({ id, what }: { id: string; what: 'stop' | 'retry' }) => api(`/admin/broadcasts/${id}/${what}`, { method: 'POST' }), onSettled: () => { void qc.invalidateQueries({ queryKey: ['broadcasts'] }); void qc.invalidateQueries({ queryKey: ['broadcast'] }); } });
  const waiting = data?.items.reduce((a, i) => a + i.waiting, 0) ?? 0;
  // The last poll of the list stops the polling of the open one too, so refresh it once more at the end
  useEffect(() => { if (!waiting) void qc.invalidateQueries({ queryKey: ['broadcast'] }); }, [waiting, qc]);
  if (!data?.items.length) return null;
  return (
    <section className="mt-10">
      <h2 className="mb-3 font-mono text-lg font-bold">Emails sent from here</h2>
      {act.error && <p role="alert" className="mb-3 text-sm text-danger">{(act.error as Error).message}</p>}
      <div className="grid gap-3">
        {data.items.map((i) => (
          <Card key={i.id}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold"><bdi>{i.subjectEn || i.subjectAr}</bdi></p>
                <p className="text-sm text-muted">{fmtDate(i.createdAt)} · {i.createdBy}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2" role="status">
                {i.waiting > 0 && <Badge tone="accent">{i.waiting} waiting</Badge>}
                <Badge tone="good">{i.sent} sent</Badge>
                {i.failed > 0 && <Badge tone="bad">{i.failed} failed</Badge>}
                {i.stopped > 0 && <Badge>{i.stopped} not sent</Badge>}
                {i.waiting > 0 && <Button variant="danger" className="min-h-9 py-1.5" disabled={act.isPending} onClick={() => act.mutate({ id: i.id, what: 'stop' })}>Stop</Button>}
                {i.failed > 0 && <Button variant="secondary" className="min-h-9 py-1.5" disabled={act.isPending} onClick={() => act.mutate({ id: i.id, what: 'retry' })}>Try failed again</Button>}
                <Button variant="ghost" className="min-h-9 py-1.5" aria-expanded={open === i.id} onClick={() => setOpen(open === i.id ? '' : i.id)}>{open === i.id ? 'Hide people' : 'Show people'}</Button>
              </div>
            </div>
            {open === i.id && <Recipients id={i.id} live={i.waiting > 0} />}
          </Card>
        ))}
      </div>
    </section>
  );
}

/** The bar that appears once someone is ticked, the email form behind it, and what was sent before. */
export function BulkEmail({ selection, clear, sender, onWhatsApp }: { selection: Selection; clear: () => void; sender: string; onWhatsApp: () => void }) {
  const qc = useQueryClient();
  const [writing, setWriting] = useState(false);
  const count = selection.users.size + selection.leads.size;
  return (
    <>
      <History />
      {count > 0 && (
        <div className="sticky bottom-4 z-30 mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-white p-3 ps-5 shadow-lg">
          <span className="font-semibold" role="status">{people(count)} selected</span>
          <span className="flex flex-wrap gap-2"><Button variant="ghost" onClick={clear}>Clear</Button><Button variant="secondary" onClick={onWhatsApp}>WhatsApp queue</Button><Button onClick={() => setWriting(true)}>Write email</Button></span>
        </div>
      )}
      {writing && <Compose selection={selection} sender={sender} onClose={() => setWriting(false)} onSent={() => { setWriting(false); clear(); void qc.invalidateQueries({ queryKey: ['broadcasts'] }); }} />}
    </>
  );
}
