'use client';
import { io, type Socket } from 'socket.io-client';
import { api, AUTH_CHANGED } from './api';

export type FileCheck = 'PENDING' | 'SAFE' | 'FLAGGED' | 'REVIEW' | 'REMOVED';
export type ChatFile = { name: string; type: string; size: number; check: FileCheck; note: string | null; url: string | null };
/** Who received and read a chat: delivered/read are the times they last did, up to which every message counts */
export type Receipt = { id: string; name: string; avatar: string | null; delivered: string | null; read: string | null };
/** One person's reaction to a message (one each). `id` is a user id, or the thread id for a visitor. */
export type Reaction = { id: string; emoji: string; name: string };
export const REACTIONS = ['❤️', '😂', '😮', '😢', '👍', '🔥'];
export type ChatMessage = { id: string; threadId: string; senderId: string; fromStaff: boolean; body: string; createdAt: string; sender?: { name: string; avatar: string | null }; file?: ChatFile | null; reactions?: Reaction[] };
/** Replaces a message that changed (its file was checked, approved or removed). */
export const replaceMessage = (cur: ChatMessage[], m: ChatMessage) => cur.map((x) => (x.id === m.id ? m : x));
export type ThreadSummary = {
  id: string; team?: boolean; memberIds?: string[]; status: 'OPEN' | 'RESOLVED'; lastMessageAt: string; unreadForStaff: number; unreadForUser: number;
  user: { id: string; name: string; email: string; phone: string | null; role: string; avatar: string | null }; // role is "visitor" for people who are not logged in, "team" for a staff group chat
  last: { body: string; fromStaff: boolean } | null;
};

export const GUEST_KEY_STORAGE = 'codiq_guest_chat';
export const getGuestKey = () => { try { return localStorage.getItem(GUEST_KEY_STORAGE); } catch { return null; } };
export const saveGuestKey = (k: string) => { try { localStorage.setItem(GUEST_KEY_STORAGE, k); } catch { /* private mode: the chat still works until the page closes */ } };

let socket: Socket | null = null;

// The socket is authenticated once, when it connects. After a login or logout, drop it so the next use reconnects as the new person.
if (typeof window !== 'undefined') {
  window.addEventListener(AUTH_CHANGED, () => {
    if (!socket) return;
    const old = socket;
    socket = null;
    old.disconnect();
  });
}

/** Signed-in users pass their access token in the handshake: on the live site the socket goes to another host, which never sees the site's cookie. Guests get null. */
async function wsToken(): Promise<string | null> {
  try {
    const get = () => fetch('/api/auth/ws-token', { credentials: 'include', cache: 'no-store' });
    let r = await get();
    // Access token expired (15 min): refresh it once, if there is a session at all
    if (r.status === 401 && (await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })).ok) r = await get();
    return r.ok ? ((await r.json()) as { token: string | null }).token : null;
  } catch { return null; }
}
let refreshing = false;

/** One shared connection. The access_token cookie authenticates it; when that has expired we refresh it and retry. */
export function chatSocket(): Socket {
  if (socket) return socket;
  const s = io(process.env.NEXT_PUBLIC_WS_URL ?? 'http://localhost:4000', { withCredentials: true, transports: ['websocket'], reconnectionDelayMax: 5000, auth: (cb) => { wsToken().then((token) => cb({ token, guestKey: getGuestKey() })); } });
  s.on('connect_error', async (err) => {
    if (err.message !== 'unauthorized' || refreshing) return;
    refreshing = true;
    try { await api('/auth/me'); s.connect(); } catch { /* signed out: the page will redirect */ } finally { refreshing = false; }
  });
  // A tab in the background can lose the connection (the browser pauses it, or the phone sleeps): come back as soon as the tab is used again.
  if (typeof window !== 'undefined') {
    const wake = () => { if (document.visibilityState === 'visible' && !s.connected) s.connect(); };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('focus', wake);
    s.on('disconnect', (reason) => { if (reason === 'io server disconnect' || reason === 'transport close' || reason === 'ping timeout') setTimeout(() => { if (!s.connected) s.connect(); }, 1500); });
  }
  socket = s;
  return s;
}

export function send(event: string, payload: object): Promise<{ guestKey?: string }> {
  return new Promise((resolve, reject) => {
    chatSocket().timeout(8000).emit(event, payload, (err: Error | null, res?: { ok: boolean; error?: string; guestKey?: string }) => {
      if (err) reject(new Error('No connection. Check your internet and try again.'));
      else if (!res?.ok) reject(new Error(res?.error ?? 'Could not send'));
      else resolve(res);
    });
  });
}

export const timeLabel = (d: string) => new Date(d).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
