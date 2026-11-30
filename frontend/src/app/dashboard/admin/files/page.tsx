'use client';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { fmtDate } from '@/lib/format';
import type { ChatMessage, FileCheck } from '@/lib/chat';
import { Avatar } from '@/components/avatar';
import { Badge, Button, Empty, PageTitle, cx } from '@/components/ui';

type Row = ChatMessage & { chat: string; checkedAt: string | null; checkedBy: string | null };
const TABS: [FileCheck | '', string][] = [['', 'Needs review'], ['FLAGGED', 'Flagged'], ['REVIEW', 'Not checked'], ['PENDING', 'Checking'], ['SAFE', 'Safe'], ['REMOVED', 'Removed']];
const TONE: Record<FileCheck, 'good' | 'bad' | 'warn'> = { SAFE: 'good', FLAGGED: 'bad', REMOVED: 'bad', REVIEW: 'warn', PENDING: 'warn' };

/** Every image and document sent in chats, with the automatic check's verdict. Admins approve or remove. */
export default function ChatFilesPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<FileCheck | ''>('');
  const [error, setError] = useState('');
  const { data } = useQuery({ queryKey: ['chat-files', status], queryFn: () => api<Row[]>(`/support/files${status ? `?status=${status}` : ''}`) });
  const { data: counts } = useQuery({ queryKey: ['chat-files-counts'], queryFn: () => api<Partial<Record<FileCheck, number>>>('/support/files/counts') });

  const decide = async (r: Row, decision: 'SAFE' | 'REMOVE') => {
    if (decision === 'REMOVE' && !window.confirm(`Delete "${r.file?.name}" from the chat? This can't be undone.`)) return;
    setError('');
    try { await api(`/support/files/${r.id}`, { method: 'PATCH', json: { decision } }); }
    catch (e) { setError((e as Error).message); }
    void qc.invalidateQueries({ queryKey: ['chat-files'] }); void qc.invalidateQueries({ queryKey: ['chat-files-counts'] });
  };

  const waiting = (counts?.FLAGGED ?? 0) + (counts?.REVIEW ?? 0);
  return (
    <>
      <PageTitle title="Chat files" sub={waiting ? `${waiting} file${waiting > 1 ? 's' : ''} waiting for your decision. Students can't see them until you approve.` : 'Images and documents sent in chats. Each one is checked automatically; anything doubtful waits here for you.'} />
      <div className="mb-4 flex flex-wrap gap-2">
        {TABS.map(([s, label]) => {
          const n = s === '' ? waiting : counts?.[s];
          return <button key={label} onClick={() => setStatus(s)} className={cx('min-h-10 rounded-full border px-4 text-sm font-semibold', status === s ? 'border-ink bg-ink text-paper' : 'border-line bg-white')}>{label}{n ? ` (${n})` : ''}</button>;
        })}
      </div>
      {error && <p className="mb-3 rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger">{error}</p>}
      {!data?.length ? <Empty>Nothing here.</Empty> : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((r) => r.file && (
            <div key={r.id} className="flex flex-col gap-3 rounded-xl border border-line bg-white p-4">
              <div className="flex items-center gap-2">
                <Avatar name={r.sender?.name ?? '?'} src={r.sender?.avatar} size={32} />
                <div className="min-w-0 flex-1"><div className="truncate font-semibold">{r.sender?.name}</div><div className="truncate text-xs text-muted">in {r.chat} · {fmtDate(r.createdAt, true)}</div></div>
                <Badge tone={TONE[r.file.check]}>{r.file.check.toLowerCase()}</Badge>
              </div>
              {r.file.url && r.file.type.startsWith('image/') ? (
                <a href={r.file.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={r.file.url} alt={r.file.name} className={cx('max-h-56 w-full rounded-lg bg-paper object-contain', r.file.check === 'FLAGGED' && 'blur-lg hover:blur-none')} />
                </a>
              ) : r.file.url ? (
                <a href={r.file.url} target="_blank" rel="noreferrer" className="rounded-lg border border-line bg-paper px-3 py-3 text-sm hover:underline">📄 {r.file.name}</a>
              ) : <p className="rounded-lg bg-paper px-3 py-3 text-sm text-muted">📄 {r.file.name} (deleted)</p>}
              {r.file.note && <p className={cx('text-sm', r.file.check === 'FLAGGED' ? 'text-danger' : 'text-muted')}>{r.file.note}</p>}
              {r.body && <p className="truncate text-sm text-muted">“{r.body}”</p>}
              {r.file.check !== 'REMOVED' && (
                <div className="mt-auto flex gap-2">
                  {r.file.check !== 'SAFE' && <Button className="min-h-9 flex-1 py-1.5" onClick={() => void decide(r, 'SAFE')}>Approve</Button>}
                  <Button variant="danger" className="min-h-9 flex-1 py-1.5" onClick={() => void decide(r, 'REMOVE')}>Remove</Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
