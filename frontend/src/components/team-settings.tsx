'use client';
import { useEffect, useRef, useState } from 'react';
import { api, uploadFile } from '@/lib/api';
import type { ThreadSummary } from '@/lib/chat';
import { Avatar, toSquareJpeg } from '@/components/avatar';
import { Button, Input } from '@/components/ui';

type Staff = ThreadSummary['user'];

/** Admin panel for a team group: name, picture and members. */
export function TeamSettings({ group, meId, onSaved, onClose }: { group: ThreadSummary; meId?: string; onSaved: (t: ThreadSummary) => void; onClose: () => void }) {
  const [staff, setStaff] = useState<Staff[] | null>(null);
  const [title, setTitle] = useState(group.user.name);
  const [members, setMembers] = useState<string[]>(group.memberIds ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => { void api<Staff[]>('/support/inbox/staff').then(setStaff).catch((e: Error) => setError(e.message)); }, []);

  const run = async (fn: () => Promise<ThreadSummary>, done: string) => {
    setBusy(true); setError(''); setNote('');
    try { onSaved(await fn()); setNote(done); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const saveName = () => run(() => api<ThreadSummary>(`/support/inbox/team/${group.id}`, { method: 'PATCH', json: { title } }), 'Name saved.');
  const savePicture = (f?: File) => f && run(async () => {
    if (!f.type.startsWith('image/')) throw new Error('Please choose an image file');
    const { key } = await uploadFile(await toSquareJpeg(f), 'avatar');
    if (file.current) file.current.value = '';
    return api<ThreadSummary>(`/support/inbox/team/${group.id}`, { method: 'PATCH', json: { imageKey: key } });
  }, 'Picture saved.');
  const removePicture = () => run(() => api<ThreadSummary>(`/support/inbox/team/${group.id}`, { method: 'PATCH', json: { imageKey: null } }), 'Picture removed.');
  const saveMembers = () => run(() => api<ThreadSummary>(`/support/inbox/team/${group.id}/members`, { method: 'PATCH', json: { memberIds: members } }), 'Members saved.');
  const toggle = (id: string) => setMembers((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  const changed = [...members].sort().join() !== [...(group.memberIds ?? [])].sort().join();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold">Group settings</h2>
        <Button variant="ghost" className="min-h-9 py-1.5" onClick={onClose}>Done</Button>
      </div>
      {error && <p className="rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger">{error}</p>}
      {note && !error && <p className="rounded-lg bg-paper px-3 py-2 text-sm">{note}</p>}

      <section className="flex items-center gap-4">
        <Avatar name={group.user.name} src={group.user.avatar} size={64} />
        <div className="flex flex-wrap gap-2">
          <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => void savePicture(e.target.files?.[0])} />
          <Button variant="secondary" className="min-h-9 py-1.5" disabled={busy} onClick={() => file.current?.click()}>{group.user.avatar ? 'Change picture' : 'Add picture'}</Button>
          {group.user.avatar && <Button variant="ghost" className="min-h-9 py-1.5" disabled={busy} onClick={() => void removePicture()}>Remove</Button>}
        </div>
      </section>

      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void saveName(); }}>
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={60} aria-label="Group name" />
        <Button type="submit" className="min-h-9 py-1.5" disabled={busy || title.trim() === group.user.name}>Save name</Button>
      </form>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Members <span className="font-normal text-muted">({members.length})</span></h3>
          <Button className="min-h-9 py-1.5" disabled={busy || !changed || !members.length} onClick={() => void saveMembers()}>Save members</Button>
        </div>
        <p className="text-sm text-muted">Tick who is in this group. Only members (and admins) can see it.</p>
        {!staff ? <p className="text-sm text-muted">Loading…</p> : staff.map((u) => (
          <label key={u.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-line bg-white p-2.5">
            <input type="checkbox" className="size-4" checked={members.includes(u.id)} onChange={() => toggle(u.id)} />
            <Avatar name={u.name} src={u.avatar} size={32} />
            <span className="min-w-0 flex-1 truncate">{u.name}{u.id === meId ? ' (you)' : ''}</span>
            <span className="text-xs text-muted">{u.role.toLowerCase()}</span>
          </label>
        ))}
      </section>
    </div>
  );
}
