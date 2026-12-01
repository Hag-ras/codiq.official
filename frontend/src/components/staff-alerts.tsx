'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { chatSocket, type ChatMessage } from '@/lib/chat';

/** A short two-note chime, made in the browser (no sound file to download). */
function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [660, 880].forEach((hz, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = hz; o.type = 'sine'; o.connect(g); g.connect(ctx.destination);
      const t = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
      o.start(t); o.stop(t + 0.32);
    });
    setTimeout(() => void ctx.close(), 800);
  } catch { /* no audio allowed yet: the toast and the badge still show */ }
}

/**
 * For admins and assistants, anywhere in the dashboard: when someone writes in the support chat, play a chime, show a
 * pop-up and (if allowed) a desktop notification. Silent while you are already looking at the inbox.
 */
export function StaffAlerts() {
  const router = useRouter();
  const [toast, setToast] = useState<{ who: string; text: string } | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | 'none'>('none');
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => { setPerm(typeof Notification === 'undefined' ? 'none' : Notification.permission); }, []);

  useEffect(() => {
    const s = chatSocket();
    const onMessage = ({ message }: { threadId: string; message: ChatMessage }) => {
      if (message.fromStaff) return; // our own replies and team chat
      if (document.visibilityState === 'visible' && window.location.pathname.startsWith('/dashboard/inbox')) return; // already looking at it
      const who = message.sender?.name ?? 'A visitor';
      const text = (message.body || (message.file ? `📎 ${message.file.name}` : '')).slice(0, 120);
      chime();
      setToast({ who, text });
      clearTimeout(timer.current); timer.current = setTimeout(() => setToast(null), 9000);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
        const n = new Notification(`New message from ${who}`, { body: text, tag: 'codiq-support', icon: '/apple-touch-icon-180.png' });
        n.onclick = () => { window.focus(); router.push('/dashboard/inbox'); n.close(); };
      }
    };
    s.on('chat:message', onMessage);
    return () => { s.off('chat:message', onMessage); clearTimeout(timer.current); };
  }, [router]);

  return (
    <>
      {perm === 'default' && (
        <button onClick={() => void Notification.requestPermission().then(setPerm)}
          className="fixed bottom-4 start-4 z-40 rounded-full border border-line bg-white px-4 py-2 text-sm font-semibold shadow-lg hover:border-ink max-md:bottom-20">
          🔔 Turn on message alerts
        </button>
      )}
      {toast && (
        <button onClick={() => { setToast(null); router.push('/dashboard/inbox'); }} role="status"
          className="fixed end-4 top-4 z-50 w-[min(92vw,360px)] rounded-xl border border-line bg-white p-4 text-start shadow-xl animate-pop">
          <span className="block text-sm font-semibold">New support message from {toast.who}</span>
          <span className="mt-1 block truncate text-sm text-muted">{toast.text}</span>
          <span className="mt-2 block text-xs font-semibold text-clay">Open the inbox →</span>
        </button>
      )}
    </>
  );
}
