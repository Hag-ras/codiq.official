'use client';
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { chatSocket, type ThreadSummary } from '@/lib/chat';
import { Avatar } from './avatar';
import { Card, cx } from './ui';

export type PresenceUser = ThreadSummary['user'] & { lastSeenAt: string | null; online: boolean; inChat: boolean };
export type Presence = { onlineCount: number; inChatCount: number; guestsOnline: number; guestsInChat: number; users: PresenceUser[] };

/** Presence for admin and assistant screens, refreshed live when someone comes or goes. */
export function usePresence() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['presence'], queryFn: () => api<Presence>('/support/inbox/presence'), refetchInterval: 60_000 });
  useEffect(() => {
    const s = chatSocket();
    const refresh = () => void qc.invalidateQueries({ queryKey: ['presence'] });
    s.on('presence', refresh);
    return () => { s.off('presence', refresh); };
  }, [qc]);
  return q.data;
}

/** Presence of just the given people (a page of users, the open chat), refreshed when someone comes or goes. */
export type SeenInfo = { id: string; lastSeenAt: string | null; online: boolean; inChat: boolean };
export function usePresenceFor(ids: string[]) {
  const qc = useQueryClient();
  const key = [...new Set(ids)].sort().slice(0, 100).join(',');
  const q = useQuery({ queryKey: ['presence-for', key], queryFn: () => api<SeenInfo[]>(`/support/inbox/presence/lookup?ids=${encodeURIComponent(key)}`), enabled: !!key, refetchInterval: 60_000 });
  useEffect(() => {
    const s = chatSocket();
    const refresh = () => void qc.invalidateQueries({ queryKey: ['presence-for'] });
    s.on('presence', refresh);
    return () => { s.off('presence', refresh); };
  }, [qc]);
  return new Map((q.data ?? []).map((p) => [p.id, p]));
}

/** "Online now", or "5 min ago", "yesterday 14:05", a date. */
export function seenLabel(u: { online?: boolean; lastSeenAt: string | null }) {
  if (u.online) return 'Online now';
  if (!u.lastSeenAt) return 'Never';
  const d = new Date(u.lastSeenAt), mins = Math.round((Date.now() - +d) / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export const OnlineDot = ({ on, className }: { on: boolean; className?: string }) => (
  <span className={cx('inline-block size-2.5 shrink-0 rounded-full', on ? 'bg-[#3d7a5a]' : 'bg-line', className)} aria-hidden />
);

/** Overview card: two counts and a short stack of the people online right now. Small on purpose: it never grows with the number of users. */
export function OnlineNow() {
  const p = usePresence();
  const online = (p?.users ?? []).filter((u) => u.online);
  const shown = online.slice(0, 6);
  const extra = Math.max(0, (p?.onlineCount ?? 0) - shown.length);
  return (
    <Card className="flex h-full flex-col">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[15px] font-semibold">Online now</h2>
        <span className="flex items-center gap-1.5 text-xs text-muted"><OnlineDot on /> live</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-paper p-3"><div className="font-mono text-[28px] font-bold">{p?.onlineCount ?? '-'}</div><div className="text-sm text-muted">users online</div></div>
        <div className="rounded-xl bg-paper p-3"><div className="font-mono text-[28px] font-bold">{p ? p.inChatCount + p.guestsInChat : '-'}</div><div className="text-sm text-muted">in a chat now</div></div>
      </div>
      {(p?.guestsOnline ?? 0) > 0 && <p className="mt-2 text-xs text-muted">+ {p!.guestsOnline} visitor{p!.guestsOnline > 1 ? 's' : ''} on the website</p>}
      <div className="mt-auto flex min-h-9 items-center pt-4">
        {!shown.length ? <p className="text-sm text-muted">No one is signed in right now.</p> : (
          <div className="flex items-center">
            {/* each avatar tucks a quarter under the one before it, so faces and initials stay visible */}
            <div className="flex items-center">
              {shown.map((u, i) => (
                <span key={u.id} title={`${u.name} (${u.role})`} style={{ zIndex: shown.length - i, marginInlineStart: i ? -9 : 0 }} className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-(--surface) ring-1 ring-line"><Avatar name={u.name} src={u.avatar} size={36} /></span>
              ))}
              {extra > 0 && <span style={{ marginInlineStart: -9 }} className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-(--surface) ring-1 ring-line"><span className="grid size-9 place-items-center rounded-full bg-paper text-xs font-bold">+{extra > 99 ? '99' : extra}</span></span>}
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}
