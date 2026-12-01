'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { chatSocket, replaceMessage, send, type ChatMessage, type Receipt, type ThreadSummary } from '@/lib/chat';
import { ChatBox } from '@/components/chat-box';
import { TeamSettings } from '@/components/team-settings';
import { OnlineDot, seenLabel, usePresenceFor } from '@/components/online-now';
import { Avatar } from '@/components/avatar';
import { Badge, Button, Card, Empty, Input, PageTitle, cx } from '@/components/ui';

type Found = ThreadSummary['user'] & { threadId: string | null };

export default function InboxPage() {
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [filter, setFilter] = useState<'OPEN' | 'RESOLVED' | 'TEAM'>('OPEN');
  const [me, setMe] = useState<{ id: string; role: string } | null>(null);
  const [menu, setMenu] = useState(false);
  const [settings, setSettings] = useState(false);
  const [newGroup, setNewGroup] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>();
  const [typingId, setTypingId] = useState<string | null>(null);
  const activeRef = useRef<string | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  activeRef.current = activeId;
  const meRef = useRef<string | undefined>(undefined);
  meRef.current = me?.id;
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Found[] | null>(null);
  const [startError, setStartError] = useState('');

  const loadList = useCallback(async () => { setThreads(await api<ThreadSummary[]>('/support/inbox').catch(() => [])); }, []);
  const open = useCallback(async (id: string) => {
    setActiveId(id);
    const r = await api<{ thread: ThreadSummary; messages: ChatMessage[]; receipts: Receipt[] }>(`/support/inbox/${id}`).catch(() => null);
    if (!r || activeRef.current !== id) return;
    setMessages(r.messages); setReceipts(r.receipts);
    void send('chat:read', { threadId: id }).catch(() => null);
  }, []);

  useEffect(() => {
    void loadList();
    api<{ id: string; role: string }>('/auth/me').then(setMe).catch(() => null);
    const s = chatSocket();
    const onThread = (t: ThreadSummary) => setThreads((cur) => [t, ...cur.filter((x) => x.id !== t.id)].sort((a, b) => +new Date(b.lastMessageAt) - +new Date(a.lastMessageAt)));
    const onMessage = ({ threadId, message }: { threadId: string; message: ChatMessage }) => {
      if (threadId !== activeRef.current) return;
      setMessages((cur) => (cur.some((m) => m.id === message.id) ? cur : [...cur, message]));
      if (message.senderId !== meRef.current) void send('chat:read', { threadId }).catch(() => null);
    };
    const onTyping = ({ userId }: { userId: string }) => {
      setTypingId(userId); clearTimeout(typingTimer.current); typingTimer.current = setTimeout(() => setTypingId(null), 3000);
    };
    const onCleared = ({ threadId }: { threadId: string }) => { if (threadId === activeRef.current) setMessages([]); };
    const onUpdate = ({ threadId, message }: { threadId: string; message: ChatMessage }) => { if (threadId === activeRef.current) setMessages((cur) => replaceMessage(cur, message)); };
    const onRemoved = ({ threadId }: { threadId: string }) => {
      setThreads((cur) => cur.filter((x) => x.id !== threadId));
      if (threadId === activeRef.current) { setActiveId(null); setMessages([]); }
    };
    const onConnect = () => { void loadList(); if (activeRef.current) void open(activeRef.current); };
    s.on('chat:thread', onThread); s.on('chat:message', onMessage); s.on('chat:typing', onTyping); s.on('connect', onConnect); s.on('chat:cleared', onCleared); s.on('chat:removed', onRemoved); s.on('chat:update', onUpdate);
    return () => { s.off('chat:thread', onThread); s.off('chat:message', onMessage); s.off('chat:typing', onTyping); s.off('connect', onConnect); s.off('chat:cleared', onCleared); s.off('chat:removed', onRemoved); s.off('chat:update', onUpdate); clearTimeout(typingTimer.current); };
  }, [loadList, open]);

  // Search everyone with an account (debounced); empty box shows the conversations again
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) { setFound(null); return; }
    const timer = setTimeout(() => { void api<Found[]>(`/support/inbox/users?q=${encodeURIComponent(q)}`).then(setFound).catch(() => setFound([])); }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const startWith = async (u: Found) => {
    setStartError('');
    try {
      const t = await api<ThreadSummary>('/support/inbox/start', { method: 'POST', json: { userId: u.id } });
      setThreads((cur) => [t, ...cur.filter((x) => x.id !== t.id)]);
      setFilter(t.team ? 'TEAM' : t.status);
      setQuery(''); setFound(null);
      void open(t.id);
    } catch (e) { setStartError((e as Error).message); }
  };

  const isAdmin = me?.role === 'ADMIN';
  const seenMap = usePresenceFor([...threads.filter((t) => !t.team).map((t) => t.user.id), ...(activeId ? threads.filter((t) => t.id === activeId && !t.team).map((t) => t.user.id) : [])].slice(0, 100));
  const seenOf = (id: string) => seenMap.get(id);
  const createGroup = async () => {
    setStartError('');
    try {
      const t = await api<ThreadSummary>('/support/inbox/team', { method: 'POST', json: { title: newGroup ?? '' } });
      setThreads((cur) => [t, ...cur.filter((x) => x.id !== t.id)]);
      setNewGroup(null); setFilter('TEAM'); void open(t.id); setSettings(true);
    } catch (e) { setStartError((e as Error).message); }
  };
  const clearChat = async (t: ThreadSummary) => {
    setMenu(false);
    if (!window.confirm(`Delete every message in the chat with ${t.user.name}? The conversation stays in the list. This can't be undone.`)) return;
    await api(`/support/inbox/${t.id}/clear`, { method: 'POST' }).catch((e: Error) => setStartError(e.message));
  };
  const deleteChat = async (t: ThreadSummary) => {
    setMenu(false);
    if (!window.confirm(`Delete the chat with ${t.user.name} and all its messages? This can't be undone.`)) return;
    await api(`/support/inbox/${t.id}`, { method: 'DELETE' }).catch((e: Error) => setStartError(e.message));
  };

  const shown = threads.filter((t) => (filter === 'TEAM' ? t.team : !t.team && t.status === filter));
  const active = threads.find((t) => t.id === activeId) ?? null;
  const waiting = threads.reduce((n, t) => n + (!t.team && t.status === 'OPEN' && t.unreadForStaff ? 1 : 0), 0);

  return (
    <>
      <PageTitle title="Support inbox" sub={waiting ? `${waiting} conversation${waiting > 1 ? 's' : ''} waiting for a reply.` : 'Live chats with parents and students. Search to message anyone.'} />
      <div className="grid gap-4 md:grid-cols-[320px_1fr]">
        <div className={cx('flex flex-col gap-3', active && 'max-md:hidden')}>
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search anyone: name, email or phone" aria-label="Search users to chat with" />
          {startError && <p className="rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger">{startError}</p>}
          {found ? (
            !found.length ? <Empty>No one matches “{query.trim()}”.</Empty> : (
              <div className="flex flex-col gap-2">
                {found.map((u) => (
                  <button key={u.id} onClick={() => void startWith(u)} className="flex items-center gap-3 rounded-xl border border-line bg-white p-3 text-left hover:border-ink">
                    <Avatar name={u.name} src={u.avatar} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{u.name}</span><span className="shrink-0 text-xs text-muted">{u.role.toLowerCase()}</span></div>
                      <p className="truncate text-sm text-muted">{u.email}{u.phone ? ` · ${u.phone}` : ''}</p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-clay">{u.threadId ? 'Open chat' : 'Message'}</span>
                  </button>
                ))}
              </div>
            )
          ) : (<>
          <div className="flex gap-2">
            {(['OPEN', 'RESOLVED', 'TEAM'] as const).map((f) => (
              <Button key={f} variant={filter === f ? 'primary' : 'secondary'} className="min-h-9 py-1.5" onClick={() => setFilter(f)}>{f === 'OPEN' ? 'Open' : f === 'RESOLVED' ? 'Resolved' : 'Team'}</Button>
            ))}
          </div>
          {filter === 'TEAM' && isAdmin && (newGroup === null
            ? <Button variant="secondary" className="min-h-9 py-1.5" onClick={() => setNewGroup('')}>+ New group</Button>
            : <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void createGroup(); }}>
                <Input autoFocus value={newGroup} onChange={(e) => setNewGroup(e.target.value)} placeholder="Group name, e.g. Teaching team" aria-label="Group name" maxLength={60} />
                <Button type="submit" className="min-h-9 py-1.5">Create</Button>
                <Button type="button" variant="ghost" className="min-h-9 py-1.5" onClick={() => setNewGroup(null)}>Cancel</Button>
              </form>)}
          {!shown.length ? <Empty>{filter === 'TEAM' ? `No team groups yet.${isAdmin ? ' Create one for the staff to talk together.' : ''}` : `No ${filter === 'OPEN' ? 'open' : 'resolved'} conversations.`}</Empty> : (
            <div className="flex flex-col gap-2">
              {shown.map((t) => (
                <button key={t.id} onClick={() => { setMenu(false); setSettings(false); void open(t.id); }} className={cx('flex items-center gap-3 rounded-xl border bg-white p-3 text-left hover:border-ink', t.id === activeId ? 'border-ink' : 'border-line')}>
                  <div className="relative shrink-0"><Avatar name={t.user.name} src={t.user.avatar} size={40} />{!t.team && seenOf(t.user.id)?.online && <OnlineDot on className="absolute -bottom-0.5 -right-0.5 ring-2 ring-white" />}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2"><span className="truncate font-semibold">{t.user.name}</span>{!t.team && t.unreadForStaff > 0 && <Badge tone="accent">{t.unreadForStaff}</Badge>}</div>
                    <p className="truncate text-sm text-muted">{t.last ? `${t.last.fromStaff && !t.team ? 'You: ' : ''}${t.last.body}` : '-'}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
          </>)}
        </div>

        {active ? (
          <Card className="flex h-[72dvh] flex-col overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <Button variant="ghost" className="min-h-9 py-1.5 md:hidden" onClick={() => setActiveId(null)} aria-label="Back to list">←</Button>
                <Avatar name={active.user.name} src={active.user.avatar} size={36} />
                <div className="min-w-0"><div className="truncate font-semibold">{active.user.name} <span className="text-sm font-normal text-muted">· {active.team ? 'team group' : active.user.role.toLowerCase()}</span></div>
                  <div className="truncate text-sm text-muted">{active.team ? `${active.memberIds?.length ?? 0} member${active.memberIds?.length === 1 ? '' : 's'}` : <>{(() => { const p = seenOf(active.user.id); return p ? <span className={p.online ? 'font-semibold text-[#3d7a5a]' : ''}>{p.inChat ? 'In this chat now' : seenLabel(p)} · </span> : null; })()}{active.user.email}{active.user.phone ? ` · ${active.user.phone}` : ''}</>}</div></div>
              </div>
              <div className="flex items-center gap-2">
                {!active.team && (
                  <Button variant="secondary" className="min-h-9 py-1.5" onClick={() => void send('chat:resolve', { threadId: active.id, resolved: active.status === 'OPEN' })}>
                    {active.status === 'OPEN' ? 'Mark resolved' : 'Reopen'}
                  </Button>
                )}
                {isAdmin && active.team && (
                  <Button variant="secondary" className="min-h-9 py-1.5" onClick={() => { setMenu(false); setSettings((v) => !v); }} aria-expanded={settings}>Members & settings</Button>
                )}
                {isAdmin && (
                  <div className="relative">
                    <Button variant="ghost" className="min-h-9 px-2.5 py-1.5" onClick={() => setMenu((v) => !v)} aria-label="Delete or clear this chat" aria-expanded={menu} title="Delete or clear">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6" /></svg>
                    </Button>
                    {menu && (
                      <div className="absolute end-0 top-full z-20 mt-1 w-52 overflow-hidden rounded-xl border border-line bg-white shadow-lg">
                        <button className="block w-full px-4 py-2.5 text-left text-sm hover:bg-paper" onClick={() => void clearChat(active)}>Clear all messages</button>
                        <button className="block w-full px-4 py-2.5 text-left text-sm text-danger hover:bg-paper" onClick={() => void deleteChat(active)}>Delete chat</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            {settings && active.team ? (
              <TeamSettings key={active.id} group={active} meId={me?.id} onClose={() => setSettings(false)} onSaved={(t) => setThreads((cur) => cur.map((x) => (x.id === t.id ? t : x)))} />
            ) : <ChatBox meId={me?.id} messages={messages} receipts={receipts} isRecipient={(r) => r.id !== me?.id && (active.team || r.id === (active.user.id.startsWith('g_') ? active.id : active.user.id))} typing={typingId === active.user.id} mine={(m) => (active.team ? m.senderId === me?.id : m.fromStaff)} allowFiles staffView onSend={(body, file) => send('chat:reply', { threadId: active.id, body, file })} placeholder={active.team ? `Message ${active.user.name}` : `Reply to ${active.user.name}`} />}
          </Card>
        ) : <div className="max-md:hidden"><Empty>Pick a conversation to read and reply.</Empty></div>}
      </div>
    </>
  );
}
