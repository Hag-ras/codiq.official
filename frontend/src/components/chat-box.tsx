'use client';
import { useEffect, useRef, useState } from 'react';
import { chatSocket, send, timeLabel, type ChatFile, type ChatMessage, type Receipt, type Reaction, REACTIONS } from '@/lib/chat';
import { uploadFile } from '@/lib/api';
import { Button, cx } from './ui';
import { Avatar } from './avatar';
import { playCodiqSound } from '@/lib/sound';
import { useT } from '@/components/i18n-provider';

/** The message list and the composer. Callers own the messages; this only renders and sends. */
type Sent = { key: string; name: string };
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain,.doc,.docx,.xls,.xlsx,.ppt,.pptx';
const MAX_FILE = 20 * 1024 * 1024;

export function ChatBox({ messages, mine, onSend, typing, disabled, placeholder, allowFiles, staffView, receipts: initialReceipts, isRecipient, meId }: {
  messages: ChatMessage[]; mine: (m: ChatMessage) => boolean; onSend: (body: string, file?: Sent) => Promise<unknown>; typing?: boolean; disabled?: boolean; placeholder?: string;
  /** Show the attach button (only for people who are logged in) */ allowFiles?: boolean;
  /** Admins and assistants see files that are still being checked or were flagged */ staffView?: boolean;
  /** Read receipts from the history request; live changes arrive over the socket */ receipts?: Receipt[];
  /** Your id for reactions (your user id, or the chat's id for a visitor) */ meId?: string;
  /** Which readers count for "Delivered" / "Read" and get an avatar (the other side of the chat, never yourself) */ isRecipient?: (r: Receipt) => boolean;
}) {
  const t = useT();
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const lastTyping = useRef(0);
  // Reactions: live changes arrive over the socket and replace what the message came with
  const [rx, setRx] = useState<Record<string, Reaction[]>>({});
  const [picker, setPicker] = useState<string | null>(null);
  const press = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    const s = chatSocket();
    const on = (d: { messageId: string; reactions: Reaction[] }) => setRx((cur) => ({ ...cur, [d.messageId]: d.reactions }));
    s.on('chat:reactions', on);
    return () => { s.off('chat:reactions', on); };
  }, []);
  const reactionsOf = (m: ChatMessage) => rx[m.id] ?? m.reactions ?? [];
  /** Tap the same reaction again to take it back (like Instagram). */
  const react = (m: ChatMessage, emoji: string) => {
    setPicker(null);
    const mineNow = reactionsOf(m).find((r) => r.id === meId)?.emoji;
    void send('chat:react', { messageId: m.id, emoji: mineNow === emoji ? null : emoji }).catch((e: Error) => setError(e.message));
  };
  const [receipts, setReceipts] = useState<Receipt[]>(initialReceipts ?? []);
  useEffect(() => { setReceipts(initialReceipts ?? []); }, [initialReceipts]);
  const threadId = messages[messages.length - 1]?.threadId;
  useEffect(() => {
    if (!threadId) return;
    const s = chatSocket();
    const on = (d: { threadId: string; receipts: Receipt[] }) => { if (d.threadId === threadId) setReceipts(d.receipts); };
    s.on('chat:receipts', on);
    return () => { s.off('chat:receipts', on); };
  }, [threadId]);
  const others = receipts.filter((r) => (isRecipient ? isRecipient(r) : true));
  // Each reader's avatar sits under the last message they have read
  const seenAt = new Map<string, Receipt[]>();
  for (const r of others) {
    if (!r.read) continue;
    let last: ChatMessage | undefined;
    for (const m of messages) if (new Date(m.createdAt) <= new Date(r.read)) last = m;
    if (last) seenAt.set(last.id, [...(seenAt.get(last.id) ?? []), r]);
  }
  const tick = (m: ChatMessage) => {
    const at = new Date(m.createdAt);
    if (others.some((r) => r.read && new Date(r.read) >= at)) return { label: t('Read'), mark: '✓✓', cls: 'text-[#5aa9ff]' };
    if (others.some((r) => r.delivered && new Date(r.delivered) >= at)) return { label: t('Delivered'), mark: '✓✓', cls: '' };
    return { label: t('Sent'), mark: '✓', cls: '' };
  };
  const lastOwn = [...messages].reverse().find((m) => mine(m))?.id;

  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [messages.length, typing]);
  // The Codiq sound when someone else's message arrives (not for history that was just loaded)
  const lastSeen = useRef<string | null>(null);
  useEffect(() => {
    const m = messages[messages.length - 1];
    if (!m || m.id === lastSeen.current) return;
    const fresh = lastSeen.current !== null || Date.now() - new Date(m.createdAt).getTime() < 15_000;
    lastSeen.current = m.id;
    if (fresh && !mine(m)) playCodiqSound();
  }, [messages, mine]);
  // Tell the server this chat is on screen (for the admin's "in a chat now" count)
  useEffect(() => {
    const s = chatSocket();
    const open = () => s.emit('presence:chat', { open: true });
    open(); s.on('connect', open);
    return () => { s.off('connect', open); s.emit('presence:chat', { open: false }); };
  }, []);
  useEffect(() => {
    const s = chatSocket();
    const up = () => setOnline(true), down = () => setOnline(false);
    setOnline(s.connected);
    s.on('connect', up); s.on('disconnect', down); s.on('connect_error', down);
    return () => { s.off('connect', up); s.off('disconnect', down); s.off('connect_error', down); };
  }, []);

  const submit = async () => {
    const body = text.trim();
    if ((!body && !file) || busy) return;
    setBusy(true); setError('');
    try {
      const sent = file ? { key: (await uploadFile(file, 'chat')).key, name: file.name } : undefined;
      await onSend(body, sent); setText(''); setFile(null);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const pick = (f?: File) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!f) return;
    if (f.size > MAX_FILE) { setError(t('Files can be up to 20 MB')); return; }
    setError(''); setFile(f);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {!online && <p role="status" className="bg-[#f6ecd6] px-4 py-2 text-center text-sm text-[#7a5a17]">{t('Reconnecting…')}</p>}
      <div className="flex min-h-[260px] flex-1 flex-col gap-2 overflow-y-auto p-4" aria-live="polite">
        {!messages.length && <p className="m-auto text-center text-sm text-muted">{t('No messages yet. Say hello.')}</p>}
        {messages.map((m, i) => {
          const own = mine(m);
          // Name and picture start each run of messages from the same person, on both sides
          const head = i === 0 || messages[i - 1].senderId !== m.senderId || mine(messages[i - 1]) !== own;
          const name = m.sender?.name ?? (m.fromStaff ? t('Codiq team') : t('Visitor'));
          const status = own ? tick(m) : null;
          const seen = seenAt.get(m.id);
          return (
            <div key={m.id} className={cx('flex flex-col', own ? 'items-end' : 'items-start')}>
            <div className={cx('flex max-w-[85%] items-end gap-2', own ? 'flex-row-reverse self-end' : 'self-start', head && 'mt-1')}>
              {head ? <Avatar name={name} src={m.sender?.avatar} size={28} /> : <span className="w-7 shrink-0" aria-hidden />}
              <div className={cx('flex min-w-0 flex-col', own && 'items-end')}>
                {head && <span className="mb-0.5 px-1 text-xs font-semibold text-muted">{name}</span>}
                <div className={cx('group/msg relative flex items-center gap-1.5', own && 'flex-row-reverse')}>
                <div className={cx('relative', reactionsOf(m).length > 0 && 'mb-3.5')}>
                <div
                  onDoubleClick={() => react(m, '❤️')}
                  onContextMenu={(e) => { e.preventDefault(); setPicker(m.id); }}
                  onTouchStart={() => { clearTimeout(press.current); press.current = setTimeout(() => setPicker(m.id), 450); }}
                  onTouchEnd={() => clearTimeout(press.current)} onTouchMove={() => clearTimeout(press.current)}
                  className={cx('rounded-2xl px-3.5 py-2 text-[15px] animate-msg [-webkit-touch-callout:none]', own ? 'bg-ink text-paper' : 'bg-paper')}>
                  {m.file && <FileView file={m.file} visible={m.file.check === 'SAFE' || own || !!staffView} own={own} />}
                  {m.body && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.body}</p>}
                  <p className={cx('mt-0.5 text-[11px]', own ? 'text-[#b4b2ac]' : 'text-muted')}>
                    {timeLabel(m.createdAt)}
                    {status && <span className={cx('ms-1.5 font-semibold', status.cls)} title={status.label} aria-label={status.label}>{status.mark}</span>}
                  </p>
                </div>
                  {reactionsOf(m).length > 0 && (
                    <div className={cx('absolute -bottom-3.5 z-10 flex gap-1', own ? 'start-2' : 'end-2')}>
                      {Object.entries(reactionsOf(m).reduce<Record<string, Reaction[]>>((acc, r) => { (acc[r.emoji] ??= []).push(r); return acc; }, {})).map(([emoji, list]) => (
                        <button key={emoji} type="button" onClick={() => react(m, emoji)} title={list.map((r) => r.name).join(', ')}
                          className={cx('flex items-center gap-1 rounded-full border bg-white px-1.5 py-0.5 text-sm leading-none text-ink shadow-md', list.some((r) => r.id === meId) ? 'border-[#4f86d6] bg-[#eaf1fc]' : 'border-line')}>
                          <span>{emoji}</span>{list.length > 1 && <span className="text-xs font-semibold">{list.length}</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button type="button" aria-label="React" onClick={() => setPicker(picker === m.id ? null : m.id)}
                  className="grid size-7 shrink-0 place-items-center rounded-full text-base text-muted opacity-0 transition hover:bg-paper focus:opacity-100 group-hover/msg:opacity-100 max-md:hidden">☺</button>
                {picker === m.id && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setPicker(null)} aria-hidden />
                    <div role="menu" className={cx('absolute -top-11 z-30 flex gap-0.5 rounded-full border border-line bg-white px-2 py-1 shadow-lg animate-pop', own ? 'end-0' : 'start-0')}>
                      {REACTIONS.map((e) => (
                        <button key={e} type="button" role="menuitem" onClick={() => react(m, e)}
                          className={cx('grid size-9 place-items-center rounded-full text-xl transition hover:scale-125', reactionsOf(m).some((r) => r.id === meId && r.emoji === e) && 'bg-paper')}>{e}</button>
                      ))}
                    </div>
                  </>
                )}
                </div>
                {status && m.id === lastOwn && <span className="mt-0.5 px-1 text-[11px] text-muted">{status.label}</span>}
              </div>
            </div>
            {seen && (
              <div className="mt-1 flex gap-0.5 self-end pe-1" title={`${t('Read')}: ${seen.map((r) => r.name).join(', ')}`}>
                {seen.map((r) => <Avatar key={r.id} name={r.name} src={r.avatar} size={16} />)}
              </div>
            )}
            </div>
          );
        })}
        {typing && <p className="self-start px-2 text-sm text-muted">{t('typing…')}</p>}
        <div ref={end} />
      </div>
      {error && <p className="mx-4 mb-2 rounded-lg bg-[#f7e1df] px-3 py-2 text-sm text-danger">{error}</p>}
      {file && (
        <div className="mx-3 mb-2 flex items-center gap-2 rounded-lg border border-line bg-paper px-3 py-2 text-sm">
          <span aria-hidden>📎</span><span className="min-w-0 flex-1 truncate">{file.name}</span><span className="text-muted">{sizeLabel(file.size)}</span>
          <button type="button" onClick={() => setFile(null)} aria-label={t('Remove file')} className="px-1 text-lg leading-none text-muted hover:text-ink">×</button>
        </div>
      )}
      <form className="flex gap-2 border-t border-line p-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {allowFiles && (<>
          <input ref={fileInput} type="file" accept={ACCEPT} className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
          <Button type="button" variant="ghost" className="px-2.5" disabled={busy || disabled} onClick={() => fileInput.current?.click()} aria-label={t('Attach an image or document')} title={t('Attach an image or document')}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" /></svg>
          </Button>
        </>)}
        <textarea
          rows={1} value={text} maxLength={2000} disabled={disabled} placeholder={placeholder ?? t('Write a message')} aria-label={t('Message')}
          className="min-h-11 flex-1 resize-none rounded-[10px] border border-line bg-white px-3 py-2.5 text-[15px] outline-none focus:border-ink"
          onChange={(e) => {
            setText(e.target.value);
            if (Date.now() - lastTyping.current > 2000) { lastTyping.current = Date.now(); void send('chat:typing', {}).catch(() => null); }
          }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void submit(); } }}
        />
        <Button type="submit" disabled={busy || disabled || (!text.trim() && !file)}>{busy && file ? t('Sending…') : t('Send')}</Button>
      </form>
    </div>
  );
}

const sizeLabel = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** A file in a message. Until it passes the check, other students see only its name. */
function FileView({ file, visible, own }: { file: ChatFile; visible: boolean; own: boolean }) {
  const t = useT();
  if (file.check === 'REMOVED') return <p className="mb-1 text-sm italic opacity-80">{t('File removed by an admin')}</p>;
  const status = file.check === 'PENDING' ? t('Checking file…') : file.check === 'FLAGGED' ? `⚠ ${t('Hidden: flagged by the check')}` : file.check === 'REVIEW' ? t('Waiting for an admin to review') : null;
  if (!visible || !file.url) return <p className="mb-1 text-sm opacity-80">📎 {file.name} · {status ?? t('Not available')}</p>;
  const isImage = file.type.startsWith('image/');
  return (
    <div className="mb-1">
      {isImage ? (
        <a href={file.url} target="_blank" rel="noreferrer" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={file.url} alt={file.name} className={cx('max-h-60 max-w-full rounded-lg', file.check === 'FLAGGED' && 'blur-md hover:blur-none')} />
        </a>
      ) : (
        <a href={file.url} target="_blank" rel="noreferrer" className={cx('flex items-center gap-2 rounded-lg border px-3 py-2 text-sm underline-offset-2 hover:underline', own ? 'border-white/30' : 'border-line bg-white')}>
          <span aria-hidden>📄</span><span className="min-w-0 truncate">{file.name}</span><span className="shrink-0 opacity-70">{sizeLabel(file.size)}</span>
        </a>
      )}
      {status && <p className={cx('mt-1 text-xs', file.check === 'FLAGGED' ? 'font-semibold text-danger' : 'opacity-80')} title={file.note ?? undefined}>{status}{file.note && file.check !== 'PENDING' ? `: ${file.note}` : ''}</p>}
    </div>
  );
}
