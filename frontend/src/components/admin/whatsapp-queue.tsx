'use client';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import { message, TEMPLATE_LABEL, templateFor, waNumber, waTextLink, type TemplateId } from '@/lib/whatsapp';
import type { Selection } from '@/components/admin/bulk-email';
import { Badge, Button, Card, cx, Field, Input, Select, Textarea } from '@/components/ui';

type Contact = { id: string; name: string; phone: string | null; track: string | null; whoFor: string | null; level: string | null; lang: string; account: boolean; enrolled: boolean };
type Own = { en: string; ar: string };
type Setup = { template: TemplateId | 'own'; own: Own; fills: Record<string, string>; sender: string };
type Status = 'waiting' | 'sent' | 'skipped';
/** Kept in this browser so a refresh, or coming back tomorrow, continues where it stopped. Only ids are stored, not names or numbers. */
type Queue = Setup & { items: { id: string; status: Status }[]; at: number };

const QUEUE = 'codiq:wa-queue';
const LOG = 'codiq:wa-log';
const read = <T,>(key: string, fallback: T): T => { try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback; } catch { return fallback; } };
const write = (key: string, v: unknown) => { try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage is full or off: the queue still works until the page is closed */ } };

const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
const blanksIn = (s: string) => [...new Set(s.match(/\[[A-Z][A-Z /]*\]/g) ?? [])];
/** Blanks that are the same for everybody, so they are asked once. [TRACK] and [LEVEL] belong to one person. */
const SHARED = ['[YOUR NAME]', '[DAY/TIME]', '[TIME]', '[DURATION]', '[LINK]'];
const reachable = (c: Contact) => { const n = waNumber(c.phone ?? '').length; return n >= 10 && n <= 15; };

function textFor(c: Contact, s: Setup) {
  const lang = c.lang === 'ar' ? 'ar' : 'en';
  const raw = s.template === 'own' ? (s.own[lang].trim() || s.own[lang === 'ar' ? 'en' : 'ar'].trim()).replace(/\{name\}/gi, () => c.name) : message(templateFor(s.template, c), { ...c, phone: c.phone ?? '' }, s.sender);
  return Object.entries(s.fills).reduce((t, [k, v]) => (v.trim() ? t.replaceAll(k, () => v.trim()) : t), raw);
}

const useContacts = (ids: string[], on: boolean) => useQuery({
  queryKey: ['wa-contacts', ids], enabled: on && ids.length > 0, staleTime: Infinity,
  queryFn: () => { const of = (p: string) => ids.filter((i) => i.startsWith(p)).map((i) => i.slice(2)); return api<Contact[]>('/admin/leads/contacts', { method: 'POST', json: { userIds: of('u:'), leadIds: of('l:') } }); },
});

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="wa-title" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
      <div className="max-h-dvh w-full max-w-xl overflow-y-auto rounded-t-2xl bg-white p-6 sm:max-h-[92dvh] sm:rounded-2xl">
        <h2 id="wa-title" className="mb-4 font-mono text-lg font-bold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

/** Step 1: which message, and the details that are the same for everyone. */
function Start({ ids, template, sender, replacing, onStart, onClose }: { ids: string[]; template: TemplateId; sender: string; replacing: number; onStart: (q: Queue) => void; onClose: () => void }) {
  const [s, setS] = useState<Setup>({ template, own: { en: '', ar: '' }, fills: {}, sender });
  const [lang, setLang] = useState<'en' | 'ar'>('en');
  const { data, error } = useContacts(ids, true);
  const log = read<Record<string, number>>(LOG, {});
  const seen = new Set<string>();
  const ok = (data ?? []).filter((c) => { const n = waNumber(c.phone ?? ''); if (!reachable(c) || seen.has(n)) return false; seen.add(n); return true; });
  const noPhone = (data ?? []).filter((c) => !reachable(c)).length;
  const same = (data?.length ?? 0) - noPhone - ok.length;
  const recent = ok.filter((c) => Date.now() - (log[c.id] ?? 0) < 7 * 86_400_000);
  const [again, setAgain] = useState(false);
  const list = again ? ok : ok.filter((c) => !recent.includes(c));
  const blanks = [...new Set(ok.flatMap((c) => blanksIn(textFor(c, { ...s, fills: {} }))))].filter((b) => SHARED.includes(b));
  const ready = list.length > 0 && blanks.every((b) => s.fills[b]?.trim()) && (s.template !== 'own' || !!(s.own.en.trim() || s.own.ar.trim()));

  return (
    <Dialog title="WhatsApp queue" onClose={onClose}>
      {error ? <p role="alert" className="text-danger">{(error as Error).message}</p> : !data ? <p className="text-muted">Loading…</p> : (
        <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (!replacing || confirm(`You have an unfinished queue with ${people(replacing)} left. Replace it?`)) onStart({ ...s, items: list.map((c) => ({ id: c.id, status: 'waiting' })), at: Date.now() }); }}>
          <p className="text-[15px]">Each chat opens with the text ready. You press Send in WhatsApp, come back here, and go to the next person.</p>
          <Field label="Message">
            <Select autoFocus value={s.template} onChange={(e) => setS({ ...s, template: e.target.value as Setup['template'] })}>
              {(Object.keys(TEMPLATE_LABEL) as TemplateId[]).map((id) => <option key={id} value={id}>{TEMPLATE_LABEL[id]}</option>)}
              <option value="own">Write my own</option>
            </Select>
          </Field>
          {s.template === 'own' && (
            <>
              <div className="flex gap-2" role="group" aria-label="Language">
                {(['en', 'ar'] as const).map((l) => <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)} className={cx('min-h-10 rounded-lg border px-4 text-sm font-semibold', lang === l ? 'border-ink bg-ink text-paper' : 'border-line bg-white')}>{l === 'en' ? 'English' : 'Arabic'}{s.own[l].trim() ? ' ✓' : ''}</button>)}
              </div>
              <Field label="Your message" hint="{name} becomes each person's name. If you write only one language, everybody gets that one.">
                <Textarea dir={lang === 'ar' ? 'rtl' : 'ltr'} rows={6} maxLength={2000} value={s.own[lang]} onChange={(e) => setS({ ...s, own: { ...s.own, [lang]: e.target.value } })} />
              </Field>
            </>
          )}
          {blanks.length > 0 && <div className="grid gap-4 sm:grid-cols-2">{blanks.map((b) => <Field key={b} label={b.slice(1, -1).toLowerCase().replace(/^./, (x) => x.toUpperCase())} hint="The same for everyone"><Input value={s.fills[b] ?? ''} onChange={(e) => setS({ ...s, fills: { ...s.fills, [b]: e.target.value } })} /></Field>)}</div>}
          <div className="text-sm text-muted">
            <p className="text-[15px] text-ink"><strong>{people(list.length)}</strong> in the queue.</p>
            {noPhone > 0 && <p>{people(noPhone)} left out: no usable mobile number</p>}
            {same > 0 && <p>{people(same)} left out: same number as someone else on the list</p>}
            {recent.length > 0 && <label className="mt-1 flex items-center gap-2"><input type="checkbox" className="size-5 accent-(--color-clay)" checked={again} onChange={(e) => setAgain(e.target.checked)} />Also include {people(recent.length)} messaged from this browser in the last 7 days</label>}
          </div>
          <p className="rounded-lg bg-[#f6ecd6] px-3 py-2 text-sm text-[#7a5a17]">WhatsApp can ban a number that messages many people who don&apos;t expect it. Message people who know Codiq, take your time, and stop if someone asks you to.</p>
          <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!ready}>Start with {people(list.length)}</Button></div>
        </form>
      )}
    </Dialog>
  );
}

/** Step 2: one person at a time. */
function Run({ queue, save, onClose }: { queue: Queue; save: (q: Queue) => void; onClose: () => void }) {
  const { data, error } = useContacts(queue.items.map((i) => i.id), true);
  const [at, setAt] = useState(() => queue.items.findIndex((i) => i.status === 'waiting'));
  const [edited, setEdited] = useState<Record<string, string>>({});
  const [opened, setOpened] = useState('');
  const item = queue.items[at];
  const who = data?.find((c) => c.id === item?.id);
  const count = (s: Status) => queue.items.filter((i) => i.status === s).length;

  const mark = (status: Status) => {
    const items = queue.items.map((i, n) => (n === at ? { ...i, status } : i));
    if (status === 'sent') write(LOG, { ...read<Record<string, number>>(LOG, {}), [item.id]: Date.now() });
    save({ ...queue, items });
    setOpened('');
    // The next one still waiting after this person, otherwise one that was passed over before
    const after = items.findIndex((i, n) => n > at && i.status === 'waiting');
    setAt(after >= 0 ? after : items.findIndex((i) => i.status === 'waiting'));
  };

  if (error) return <Dialog title="WhatsApp queue" onClose={onClose}><p role="alert" className="text-danger">{(error as Error).message}</p><div className="mt-4 flex justify-end"><Button variant="ghost" onClick={onClose}>Close</Button></div></Dialog>;
  if (!data) return <Dialog title="WhatsApp queue" onClose={onClose}><p className="text-muted">Loading…</p></Dialog>;
  if (!item) return (
    <Dialog title="Queue finished" onClose={onClose}>
      <p className="text-[15px]"><strong>{people(count('sent'))}</strong> marked as sent, {count('skipped')} skipped.</p>
      <div className="mt-6 flex justify-end gap-2">{count('skipped') > 0 && <Button variant="ghost" onClick={() => { const items = queue.items.map((i) => (i.status === 'skipped' ? { ...i, status: 'waiting' as const } : i)); save({ ...queue, items }); setAt(items.findIndex((i) => i.status === 'waiting')); }}>Go through skipped again</Button>}<Button autoFocus onClick={onClose}>Done</Button></div>
    </Dialog>
  );
  const text = edited[item.id] ?? (who ? textFor(who, queue) : '');
  const blanks = blanksIn(text);
  const link = 'inline-flex min-h-11 items-center justify-center rounded-[10px] px-4 py-2.5 text-[15px] font-semibold';

  return (
    <Dialog title={`Person ${at + 1} of ${queue.items.length}`} onClose={onClose}>
      <div className="mb-4 h-2 overflow-hidden rounded-full bg-[#ece9e2]" role="progressbar" aria-label="Queue progress" aria-valuemin={0} aria-valuemax={queue.items.length} aria-valuenow={queue.items.length - count('waiting')}><div className="h-full bg-(--accent) transition-all" style={{ width: `${((queue.items.length - count('waiting')) / queue.items.length) * 100}%` }} /></div>
      {!who || !reachable(who) ? <p className="text-[15px]">This person can&apos;t be messaged any more: the account or the number is gone. Skip to the next one.</p> : (
        <>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p><bdi className="font-semibold">{who.name}</bdi> <span dir="ltr" className="text-sm text-muted">{who.phone}</span></p>
            <span className="flex gap-1.5">{item.status !== 'waiting' && <Badge tone={item.status === 'sent' ? 'good' : 'neutral'}>{item.status === 'sent' ? 'Sent' : 'Skipped'}</Badge>}<Badge>{!who.account ? 'Quiz lead' : who.whoFor === 'parent' ? 'Parent' : 'Student'}</Badge></span>
          </div>
          <Field label="Message" hint="Changes here are only for this person."><Textarea key={item.id} dir="auto" rows={7} value={text} onChange={(e) => setEdited({ ...edited, [item.id]: e.target.value })} /></Field>
          {blanks.length > 0 && <p role="alert" className="mt-2 text-sm text-danger">Fill in {blanks.join(', ')} before opening the chat.</p>}
        </>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
        <span className="flex gap-2"><Button variant="ghost" disabled={at === 0} onClick={() => { setAt(at - 1); setOpened(''); }}>Back</Button><Button variant="ghost" onClick={onClose}>Pause</Button></span>
        <span className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => mark('skipped')}>Skip</Button>
          {who && reachable(who) && (blanks.length || !text.trim() ? <Button disabled>Open WhatsApp</Button> : <a href={waTextLink(who.phone!, text)} target="_blank" rel="noreferrer" onClick={() => setOpened(item.id)} className={cx(link, opened === item.id ? 'border border-line bg-white text-ink' : 'bg-ink text-paper')}>{opened === item.id ? 'Open again' : 'Open WhatsApp'}</a>)}
          {opened === item.id && <Button autoFocus onClick={() => mark('sent')}>I sent it, next</Button>}
        </span>
      </div>
    </Dialog>
  );
}

export function WhatsAppQueue({ selection, starting, template, sender, onStarted, onCancel }: { selection: Selection; starting: boolean; template: TemplateId; sender: string; onStarted: () => void; onCancel: () => void }) {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => setQueue(read<Queue | null>(QUEUE, null)), []);
  const save = (q: Queue | null) => { setQueue(q); write(QUEUE, q); };
  const left = queue?.items.filter((i) => i.status === 'waiting').length ?? 0;
  const close = () => { setOpen(false); if (!left) save(null); };
  const ids = [...[...selection.leads].map((i) => `l:${i}`), ...[...selection.users].map((i) => `u:${i}`)];

  return (
    <>
      {queue && !open && left > 0 && (
        <Card className="mt-10 flex flex-wrap items-center justify-between gap-3">
          <div><p className="font-semibold">Unfinished WhatsApp queue</p><p className="text-sm text-muted">{queue.items.length - left} of {queue.items.length} done · started {fmtDate(new Date(queue.at).toISOString())}</p></div>
          <span className="flex gap-2"><Button variant="ghost" onClick={() => { if (confirm(`Remove this queue? ${people(left)} will not be messaged.`)) save(null); }}>Remove</Button><Button onClick={() => setOpen(true)}>Continue</Button></span>
        </Card>
      )}
      {starting && <Start ids={ids} template={template} sender={sender} replacing={left} onClose={onCancel} onStart={(q) => { save(q); setOpen(true); onStarted(); }} />}
      {open && queue && <Run queue={queue} save={save} onClose={close} />}
    </>
  );
}
