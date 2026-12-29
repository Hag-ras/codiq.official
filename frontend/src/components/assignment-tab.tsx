'use client';
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, openSignedUrl, uploadFile } from '@/lib/api';
import { fmtDate, fmtSize } from '@/lib/format';
import type { SessionDetail } from '@/lib/types';
import { Badge, Button, Card, Textarea } from './ui';
import { Paperclip } from './paperclip';
import { useT } from './i18n-provider';

const MAX_FILES = 5;
const MAX_MB = 50;
/** Sent to storage as plain downloads: browsers name these types differently, or not at all */
const PLAIN = ['zip', 'py', 'ipynb', 'js', 'ts', 'html', 'css', 'json', 'csv', 'java', 'c', 'cpp', 'h', 'cs', 'php', 'sql', 'dart', 'kt', 'sb3', 'md'];
const TYPES: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', txt: 'text/plain', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ...Object.fromEntries(PLAIN.map((e) => [e, 'application/octet-stream'])),
};
const typeOf = (name: string) => TYPES[name.split('.').pop()?.toLowerCase() ?? ''];
const ACCEPT = Object.keys(TYPES).map((e) => `.${e}`).join(',');

/** A file on the list: `key` once it is in storage, `file` while it is still only on this device */
type Item = { id: string; name: string; size?: number; key?: string; file?: File };

/** The assignment of a session. Students write, attach files, turn it in and later see their mark. */
export function AssignmentTab({ s, isStudent }: { s: SessionDetail; isStudent: boolean }) {
  const t = useT();
  const a = s.assignment!;
  const sub = a.mySubmission;
  const [editing, setEditing] = useState(false);
  const late = (at: string) => !!a.dueAt && new Date(at) > new Date(a.dueAt);

  return (
    <div className="grid items-start gap-5 md:grid-cols-[1.2fr_1fr]">
      <Card>
        <h2 className="text-lg font-bold">{a.title}</h2>
        <p className="mt-1 text-sm text-muted">{a.dueAt ? `${t('Due')} ${fmtDate(a.dueAt, true)}` : t('No deadline')} · {a.maxScore} {t('points')}</p>
        <p className="mt-4 text-[15px] leading-relaxed break-words whitespace-pre-line text-[#4a4945]" dir="auto">{a.brief}</p>
        {!!a.files?.length && (
          <ul className="mt-4 flex flex-col gap-2">
            {a.files.map((f, i) => (
              <li key={i}><button type="button" onClick={() => void openSignedUrl(`/sessions/${s.id}/assignment/files/${i}`)} className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-line px-3 text-start text-[15px] hover:border-ink">
                <Paperclip size={18} /><span className="min-w-0 flex-1 truncate" dir="auto">{f.name}</span>{f.size ? <span className="shrink-0 text-sm text-muted" dir="ltr">{fmtSize(f.size)}</span> : null}
              </button></li>
            ))}
          </ul>
        )}
      </Card>
      {isStudent && (
        <Card className="flex min-w-0 flex-col gap-4">
          {sub?.status === 'GRADED' ? (
            <div className="rounded-xl bg-[#e1eee6] p-4 text-[#2f6449]">
              <p className="text-sm font-semibold">{t('Your mark')}</p>
              <p className="mt-1 font-mono text-[32px] leading-none font-bold" dir="ltr">{sub.score} / {a.maxScore}</p>
              {sub.feedback && <><p className="mt-4 text-sm font-semibold">{t("Your teacher's feedback")}</p><p className="mt-1 text-[15px] break-words whitespace-pre-line" dir="auto">{sub.feedback}</p></>}
            </div>
          ) : null}
          {sub && !editing ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">{t('Your work')}</h3>
                <span className="flex flex-wrap gap-1.5"><Badge tone="good">✓ {t('Turned in')} {fmtDate(sub.submittedAt, true)}</Badge>{late(sub.submittedAt) && <Badge tone="warn">{t('Late')}</Badge>}</span>
              </div>
              {sub.text && <p className="rounded-lg bg-paper p-3 text-[15px] break-words whitespace-pre-line" dir="auto">{sub.text}</p>}
              {sub.files.length > 0 && (
                <ul className="flex flex-col gap-2">
                  {sub.files.map((f, i) => (
                    <li key={f.key}><button type="button" onClick={() => void openSignedUrl(`/submissions/${sub.id}/file/${i}`)} className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-line px-3 text-start text-[15px] hover:border-ink">
                      <Paperclip size={18} /><span className="min-w-0 flex-1 truncate" dir="auto">{f.name}</span>{f.size ? <span className="shrink-0 text-sm text-muted" dir="ltr">{fmtSize(f.size)}</span> : null}
                    </button></li>
                  ))}
                </ul>
              )}
              {sub.status === 'SUBMITTED' && (
                <>
                  <p className="text-sm text-muted">{t('Your teacher has not marked it yet. Your mark will appear here.')}</p>
                  <Button variant="secondary" onClick={() => setEditing(true)}>{t('Change my work')}</Button>
                </>
              )}
            </>
          ) : <WorkForm s={s} onDone={() => setEditing(false)} />}
        </Card>
      )}
    </div>
  );
}

function WorkForm({ s, onDone }: { s: SessionDetail; onDone: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const a = s.assignment!;
  const sub = a.mySubmission;
  const [text, setText] = useState(sub?.text ?? '');
  const [items, setItems] = useState<Item[]>(() => (sub?.files ?? []).map((f) => ({ id: f.key, name: f.name, size: f.size, key: f.key })));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const picker = useRef<HTMLInputElement>(null);

  const add = (picked: File[]) => {
    const bad = picked.find((f) => !typeOf(f.name)), big = picked.find((f) => f.size > MAX_MB * 1024 * 1024), empty = picked.find((f) => !f.size);
    const good = picked.filter((f) => typeOf(f.name) && f.size && f.size <= MAX_MB * 1024 * 1024);
    const room = MAX_FILES - items.length;
    setError(bad ? t('"{name}" is a type of file we can\'t take. Send a picture, PDF, Word, Excel, PowerPoint, code or ZIP file.', { name: bad.name })
      : big ? t('"{name}" is too large. The limit is {n} MB for each file.', { name: big.name, n: MAX_MB })
      : empty ? t('"{name}" is empty.', { name: empty.name })
      : good.length > room ? t('You can attach up to {n} files.', { n: MAX_FILES }) : '');
    setItems([...items, ...good.slice(0, Math.max(0, room)).map((file) => ({ id: `${Date.now()}-${Math.random()}`, name: file.name, size: file.size, file }))]);
  };

  const turnIn = async () => {
    setError('');
    let list = items;
    try {
      for (const it of items) {
        if (it.key || !it.file) continue;
        const waiting = list.filter((x) => !x.key).length;
        setBusy(waiting > 1 ? t('Uploading files, {n} left…', { n: waiting }) : t('Uploading the file…'));
        const up = await uploadFile(new File([it.file], it.name, { type: typeOf(it.name) }), 'submission');
        // Remembered one by one, so trying again after a lost connection does not send them twice
        list = list.map((x) => (x.id === it.id ? { ...x, key: up.key, file: undefined } : x));
        setItems(list);
      }
      setBusy(t('Turning in…'));
      await api(`/sessions/${s.id}/submissions`, { method: 'POST', json: { text, files: list.map((x) => ({ key: x.key, name: x.name })) } });
      await Promise.all([qc.invalidateQueries({ queryKey: ['session', s.id] }), qc.invalidateQueries({ queryKey: ['sessions', 'mine'] })]);
      onDone();
    } catch (e) { setError((e as Error).message === 'Failed to fetch' ? t('The connection dropped. Check your internet, then press Turn in again.') : (e as Error).message); }
    finally { setBusy(''); }
  };

  return (
    <>
      <h3 className="font-semibold">{t('Your work')}</h3>
      <div className="rounded-[10px] border border-[#d9d4ca] bg-white focus-within:border-ink">
        <Textarea value={text} disabled={!!busy} maxLength={20000} dir="auto" onChange={(e) => setText(e.target.value)} placeholder={t('Write your answer or notes for your teacher')} aria-label={t('Your work')} className="border-0 bg-transparent" />
        {items.length > 0 && (
          <ul className="flex flex-col gap-1.5 px-2 pb-1">
            {items.map((f) => (
              <li key={f.id} className="flex min-h-10 items-center gap-2 rounded-lg bg-paper ps-3 text-[15px]">
                <Paperclip size={16} /><span className="min-w-0 flex-1 truncate" dir="auto">{f.name}</span>{f.size ? <span className="shrink-0 text-sm text-muted" dir="ltr">{fmtSize(f.size)}</span> : null}
                <button type="button" disabled={!!busy} onClick={() => { setItems(items.filter((x) => x.id !== f.id)); setError(''); }} aria-label={`${t('Remove')} ${f.name}`} title={t('Remove')} className="grid size-10 shrink-0 place-items-center rounded-lg text-lg text-muted hover:text-danger disabled:opacity-40">×</button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-x-3 px-1 pb-1">
          <button type="button" disabled={!!busy || items.length >= MAX_FILES} onClick={() => picker.current?.click()} title={t('Attach files')} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-[15px] font-semibold text-(--accent) hover:bg-black/5 disabled:opacity-40">
            <Paperclip />{t('Attach files')}
          </button>
          <span className="px-2 text-sm text-muted">{t('Up to {n} files, {m} MB each', { n: MAX_FILES, m: MAX_MB })}</span>
          <input ref={picker} type="file" multiple accept={ACCEPT} hidden onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} />
        </div>
      </div>
      {a.dueAt && new Date(a.dueAt) < new Date() && <p className="text-sm text-[#7a5a17]">{t('The deadline has passed. You can still turn it in, and it will be marked as late.')}</p>}
      {error && <p role="alert" className="text-sm break-words text-danger">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button variant="accent" className="flex-1" disabled={!!busy || (!text.trim() && !items.length)} onClick={() => void turnIn()}>{busy || (sub ? t('Turn in again') : t('Turn in'))}</Button>
        {sub && <Button variant="ghost" disabled={!!busy} onClick={onDone}>{t('Cancel')}</Button>}
      </div>
    </>
  );
}
