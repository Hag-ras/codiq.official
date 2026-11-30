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

/** Overview card: counts plus who is online and who was here recently. */
export function OnlineNow() {
  const p = usePresence();
  const list = p?.users.slice(0, 12) ?? [];
  return (
    <Card>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">Online now</h2>
        <span className="flex items-center gap-1.5 text-xs text-muted"><OnlineDot on /> live</span>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3">
        <div className="rounded-xl bg-paper p-3"><div className="font-mono text-[28px] font-bold">{p?.onlineCount ?? '-'}</div><div className="text-sm text-muted">users online{p?.guestsOnline ? ` + ${p.guestsOnline} visitor${p.guestsOnline > 1 ? 's' : ''}` : ''}</div></div>
        <div className="rounded-xl bg-paper p-3"><div className="font-mono text-[28px] font-bold">{p ? p.inChatCount + p.guestsInChat : '-'}</div><div className="text-sm text-muted">in a chat now</div></div>
      </div>
      {!list.length ? <p className="text-sm text-muted">No one has been seen yet.</p> : (
        <ul className="flex flex-col gap-2.5">
          {list.map((u) => (
            <li key={u.id} className="flex items-center gap-3">
              <div className="relative"><Avatar name={u.name} src={u.avatar} size={34} /><OnlineDot on={u.online} className="absolute -bottom-0.5 -right-0.5 ring-2 ring-white" /></div>
              <div className="min-w-0 flex-1"><div className="truncate text-[15px] font-semibold">{u.name}</div><div className="truncate text-xs text-muted">{u.role.toLowerCase()}{u.inChat ? ' · in chat' : ''}</div></div>
              <span className={cx('shrink-0 text-xs', u.online ? 'font-semibold text-[#3d7a5a]' : 'text-muted')}>{seenLabel(u)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
