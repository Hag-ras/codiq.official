'use client';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Track } from 'livekit-client';
import type { Participant } from 'livekit-client';
import type { ReceivedDataMessage } from '@livekit/components-core';
import { ConnectionState, RoomEvent } from 'livekit-client';
import { AudioTrack, CarouselLayout, Chat, ConnectionStateToast, FocusLayout, FocusLayoutContainer, GridLayout, LayoutContextProvider, ParticipantTile, isTrackReference, useChat, useConnectionState, useCreateLayoutContext, useDataChannel, useIsMuted, useLocalParticipant, useMaybeTrackRefContext, useParticipantInfo, useParticipants, usePinnedTracks, useTracks } from '@livekit/components-react';
import type { CSSProperties } from 'react';
import { api, uploadFile } from '@/lib/api';
import { cx } from '@/components/ui';
import { Board, type Laser } from './board';
import { CodePanel } from './code';
import { openPdf, renderPage } from './pdf';
import { TOPIC, chunk, decode, encode, type El, type Lang, type Msg, type View } from './types';

type Boards = Record<string, El[]>;
type Act = { t: 'add'; k: string; e: El[] } | { t: 'del'; k: string; ids: string[] } | { t: 'clear'; k: string };
function reducer(s: Boards, a: Act): Boards {
  const cur = s[a.k] ?? [];
  if (a.t === 'clear') return { ...s, [a.k]: [] };
  if (a.t === 'del') return { ...s, [a.k]: cur.filter((e) => !a.ids.includes(e.id)) };
  const map = new Map(cur.map((e) => [e.id, e]));
  a.e.forEach((e) => map.set(e.id, e));
  return { ...s, [a.k]: Array.from(map.values()) };
}

const meta = (metadata?: string): { role?: string; cohost?: boolean; avatar?: string | null } => { try { return JSON.parse(metadata ?? '{}'); } catch { return {}; } };
/** The instructor or an admin. */
const isTrueHost = (metadata?: string) => { const r = meta(metadata).role; return r === 'INSTRUCTOR' || r === 'ADMIN'; };
/** Has host controls in the class: a true host or a promoted co-host. */
export const isHostRole = (metadata?: string) => isTrueHost(metadata) || !!meta(metadata).cohost;
type Material = { id: string; name: string; mimeType: string };

/**
 * The live classroom: video, whiteboard (with optional PDF or PowerPoint slides) and code editor, kept in sync over the
 * LiveKit data channel. The host decides what everyone sees; students follow, and can look around on their own.
 * Only hosts (or anyone, while the host allows drawing) can change the board. Monitors only listen.
 */
export function Classroom({ sessionId, isHost: trueHost, monitor, materials, onMaterialAdded, recorderKey }: {
  sessionId: string; isHost: boolean; monitor: boolean; materials: Material[]; onMaterialAdded: () => void;
  /** Set only on the page LiveKit records: no controls, just the class as students see it (slides load with this key instead of a login) */ recorderKey?: string;
}) {
  const recorder = !!recorderKey;
  const { localParticipant } = useLocalParticipant();
  // Co-hosts get the same board, slide and code controls as the host while they are promoted.
  const myInfo = useParticipantInfo({ participant: localParticipant });
  const isHost = trueHost || !!meta(myInfo.metadata).cohost;
  const [asked, setAsked] = useState<{ what: 'mic' | 'cam'; n: string } | null>(null);
  const [toast, setToast] = useState('');
  const [view, setView] = useState<View>('class');
  const [allow, setAllow] = useState(false);
  const [slides, setSlides] = useState<{ id: string; name: string } | null>(null);
  const [page, setPage] = useState(1);
  const [numPages, setNumPages] = useState(0);
  const [bg, setBg] = useState<{ src: string; ratio: number } | null>(null);
  const [slideError, setSlideError] = useState('');
  const [boards, dispatch] = useReducer(reducer, {} as Boards);
  const [shared, setShared] = useState<{ lang: Lang; code: string } | null>(null);
  const [lasers, setLasers] = useState<Record<string, Laser>>({});
  /** What the host chose for the recording: pause it, and whether the students' voices are in it. Only the recording page acts on this. */
  const [rec, setRec] = useState<{ paused: boolean; students: boolean }>({ paused: false, students: true });
  const [busy, setBusy] = useState(false);
  const [people, setPeople] = useState(false);
  // Each person's own screen: slide the faces away to give the shared screen or the board all the room.
  const [faces, setFaces] = useState(true);
  const [boardPage, setBoardPage] = useState({ n: 1, total: 1 });
  const root = useRef<HTMLDivElement>(null);
  const [cams, setCams] = useState<Record<string, number[]>>({});
  const [images, setImages] = useState<Record<string, string>>({});
  const pieces = useRef<Record<string, string[]>>({});
  const fullScreen = () => { void (document.fullscreenElement ? document.exitFullscreen() : root.current?.requestFullscreen())?.catch(() => null); };
  const count = useParticipants().length;

  // Attendance heartbeat: tells the server every 30s that this person is here, focused, and what they did.
  const { chatMessages, send: sendChat } = useChat();
  // The code editor opens the first time it is needed and then stays, so nobody loses their code by switching tabs
  const [coded, setCoded] = useState(false);
  const chatRef = useRef(chatMessages); chatRef.current = chatMessages;
  const acts = useRef(0);
  const counted = useRef(new Set<string>());
  useEffect(() => {
    if (monitor) return;
    let chatSeen = 0, handWas = false;
    const beat = () => {
      const sent = chatRef.current.filter((m) => m.from?.isLocal).length;
      const hand = localParticipant.attributes?.hand === 'up';
      const n = acts.current + Math.max(0, sent - chatSeen) + (hand && !handWas ? 1 : 0);
      chatSeen = sent; handWas = hand; acts.current = 0;
      api(`/live/${sessionId}/heartbeat`, { method: 'POST', json: {
        active: document.visibilityState === 'visible' && document.hasFocus(),
        cam: localParticipant.isCameraEnabled, mic: localParticipant.isMicrophoneEnabled, interactions: Math.min(30, n),
      } }).catch(() => null);
    };
    beat();
    const t = setInterval(beat, 30_000);
    return () => clearInterval(t);
  }, [monitor, sessionId, localParticipant]);

  useEffect(() => { if (view === 'code') setCoded(true); }, [view]);
  const key = slides ? `s:${slides.id}:${page}` : boardPage.n === 1 ? 'board' : `board:${boardPage.n}`;
  const canDraw = !monitor && (isHost || allow);

  // Latest state for answering "sync" requests from people who just joined.
  const live = useRef({ view, allow, slides, page, boards, shared, boardPage, cams, images });
  live.current = { view, allow, slides, page, boards, shared, boardPage, cams, images };

  // Drawing from other people arrives in bursts: apply it once per screen frame instead of re-drawing the board for every message.
  const queued = useRef<Act[]>([]);
  const flushing = useRef(0);
  const remote = useCallback((a: Act) => {
    queued.current.push(a);
    if (flushing.current) return;
    flushing.current = requestAnimationFrame(() => {
      flushing.current = 0;
      const batch = queued.current; queued.current = [];
      batch.forEach((x) => dispatch(x));
    });
  }, []);
  useEffect(() => () => { if (flushing.current) cancelAnimationFrame(flushing.current); }, []);

  // useDataChannel builds a new `send` whenever it is given a new function, so it gets one that never changes and
  // calls the latest handler. A changing `send` made every screen update ask the host for the class state again,
  // which pulled students back to whatever tab the host was on.
  const receive = useRef<(msg: ReceivedDataMessage) => void>(() => {});
  receive.current = (msg) => {
    const m = decode(msg.payload); if (!m) return;
    const from = msg.from;
    const fromHost = isHostRole(from?.metadata);
    const maySketch = fromHost || live.current.allow;
    switch (m.t) {
      case 'sync': {
        if (monitor || !from) return;
        const reply = () => {
          const s = live.current;
          const to = { destinationIdentities: [from.identity] };
          if (isHost) {
            post({ t: 'view', v: s.view }, to); post({ t: 'allow', v: s.allow }, to); post({ t: 'bpage', ...s.boardPage }, to);
            if (s.shared) post({ t: 'code', on: true, lang: s.shared.lang, code: s.shared.code }, to);
          }
          post({ t: 'slides', m: s.slides, n: s.page }, to);
          Object.entries(s.boards).forEach(([k, els]) => chunk(els).forEach((c) => post({ t: 'add', k, e: c }, to)));
          if (isHost) Object.entries(s.cams).forEach(([k, r]) => post({ t: 'cam', k, r }, to));
          Object.entries(s.images).forEach(([id, src]) => sendImage(id, src, to));
        };
        if (isHost) reply(); else if (fromHost) setTimeout(reply, 150 + Math.random() * 1400); // students help a host who reloaded
        return;
      }
      case 'view': if (fromHost) setView(m.v); return; // co-hosts follow each other too
      case 'allow': if (fromHost) setAllow(m.v); return;
      case 'slides': if (fromHost) { setSlides(m.m); setPage(m.n); } return;
      case 'page': if (fromHost) setPage(m.n); return;
      case 'bpage': if (fromHost) setBoardPage({ n: m.n, total: m.total }); return;
      case 'cam': if (fromHost) setCams((c) => ({ ...c, [m.k]: m.r })); return;
      case 'img': {
        if (!maySketch || m.n > 40) return;
        const got = (pieces.current[m.id] ??= []);
        got[m.i] = m.d;
        if (got.filter(Boolean).length === m.n) { const src = got.join(''); delete pieces.current[m.id]; if (src.startsWith('data:image/')) setImages((all) => ({ ...all, [m.id]: src })); }
        return;
      }
      case 'rec': if (fromHost) setRec({ paused: m.paused, students: m.students }); return;
      case 'ask': if (fromHost) setAsked({ what: m.what, n: m.n }); return;
      case 'code': if (fromHost) setShared(m.on ? { lang: m.lang, code: m.code } : null); return;
      case 'add': if (maySketch) remote({ t: 'add', k: m.k, e: m.e }); return;
      case 'del': if (maySketch) remote({ t: 'del', k: m.k, ids: m.ids }); return;
      case 'clear': if (maySketch) remote({ t: 'clear', k: m.k }); return;
      case 'laser': if (maySketch && from) setLasers((l) => ({ ...l, [from.identity]: { x: m.x, y: m.y, n: m.n, at: Date.now(), host: fromHost, arrow: m.arrow } })); return;
    }
  };
  const onData = useCallback((msg: ReceivedDataMessage) => receive.current(msg), []);
  const { send: rawSend } = useDataChannel(TOPIC, onData);
  const post = useCallback((m: Msg, opts: { destinationIdentities?: string[]; reliable?: boolean } = {}) => {
    if (monitor) return;
    void rawSend(encode(m), { reliable: m.t !== 'laser', topic: TOPIC, ...opts }).catch(() => null);
  }, [rawSend, monitor]);

  /** Pictures travel in pieces, because one data message is small. */
  const sendImage = useCallback((id: string, src: string, opts: { destinationIdentities?: string[] } = {}) => {
    const size = 11_000, n = Math.ceil(src.length / size);
    for (let i = 0; i < n; i++) post({ t: 'img', id, i, n, d: src.slice(i * size, (i + 1) * size) }, opts);
  }, [post]);

  // Ask for the current state once, on joining and again after a dropped connection comes back.
  const connected = useConnectionState() === ConnectionState.Connected;
  useEffect(() => { if (connected && !monitor) { const t = setTimeout(() => post({ t: 'sync' }), 600); return () => clearTimeout(t); } }, [connected, monitor, post]);

  // Lasers fade after a moment.
  useEffect(() => {
    const t = setInterval(() => setLasers((l) => { const now = Date.now(); const keep = Object.entries(l).filter(([, v]) => now - v.at < (v.arrow ? 10_000 : 1400)); return keep.length === Object.keys(l).length ? l : Object.fromEntries(keep); }), 400);
    return () => clearInterval(t);
  }, []);

  // A different deck: clear the old one while the new one loads (a PowerPoint takes a moment the first time)
  useEffect(() => { setBg(null); setNumPages(0); }, [slides?.id]);

  // Slides: load the page image for whatever the host is showing.
  useEffect(() => {
    let off = false;
    setSlideError('');
    if (!slides) { setBg(null); setNumPages(0); return; }
    const urlOf = recorderKey ? async (id: string) => (await (await fetch(`/api/live/recorder/${sessionId}/${recorderKey}/material/${id}`)).json() as { url: string }).url : undefined;
    openPdf(slides.id, urlOf).then((d) => { if (!off) setNumPages(d.numPages); }).catch((e) => { if (!off) setSlideError((e as Error).message || 'Could not open the slides'); });
    renderPage(slides.id, page, urlOf).then((r) => { if (!off) setBg(r); }).catch(() => { if (!off) setSlideError('Could not open the slides'); });
    return () => { off = true; };
  }, [slides, page, recorderKey, sessionId]);

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(''), 3500); };
  const moderate = async (action: string, userId?: string, okMsg = 'Done') => {
    try { await api(`/live/${sessionId}/moderate`, { method: 'POST', json: { action, userId } }); say(okMsg); } catch (e) { say((e as Error).message); }
  };
  const ask = (identity: string, what: 'mic' | 'cam', name: string) => {
    post({ t: 'ask', what, n: (localParticipant.name ?? 'The host').split(' ')[0] }, { destinationIdentities: [identity] });
    say(`Asked ${name.split(' ')[0]} to ${what === 'mic' ? 'unmute' : 'turn on the camera'}`);
  };
  const tools: Tools | null = isHost && !monitor ? { trueHost, moderate, ask } : null;

  const changeView = (v: View) => { setView(v); if (isHost) post({ t: 'view', v }); };
  // A stroke still being drawn goes out as a quick, unordered message while it is small (a lost one is replaced by the next); the finished stroke always goes reliably.
  const upsert = (e: El, drawing = false) => {
    if (!counted.current.has(e.id)) { counted.current.add(e.id); acts.current += 1; }
    dispatch({ t: 'add', k: key, e: [e] });
    const m: Msg = { t: 'add', k: key, e: [e] };
    post(m, drawing && encode(m).length < 1100 ? { reliable: false } : {});
  };
  const remove = (ids: string[]) => { dispatch({ t: 'del', k: key, ids }); post({ t: 'del', k: key, ids }); };
  const clear = () => { dispatch({ t: 'clear', k: key }); post({ t: 'clear', k: key }); };
  const laser = (x: number, y: number) => {
    const n = (localParticipant.name ?? 'Me').split(' ')[0];
    setLasers((l) => ({ ...l, me: { x, y, n, at: Date.now(), host: isHost } }));
    post({ t: 'laser', x, y, n });
  };
  const point = (x: number, y: number) => post({ t: 'laser', x, y, n: localParticipant.identity, arrow: true });
  const share = (m: { id: string; name: string } | null) => { setSlides(m); setPage(1); post({ t: 'slides', m, n: 1 }); };
  const goto = (n: number) => { const p = Math.max(1, Math.min(numPages || 1, n)); setPage(p); post({ t: 'page', n: p }); };
  const turn = (n: number, total = boardPage.total) => { const next = { n: Math.max(1, Math.min(total, n)), total }; setBoardPage(next); post({ t: 'bpage', ...next }); };
  const aim = (r: number[]) => { setCams((c) => ({ ...c, [key]: r })); post({ t: 'cam', k: key, r }); };
  const addImage = (id: string, src: string) => { setImages((all) => ({ ...all, [id]: src })); sendImage(id, src); };
  const toggleAllow = () => { setAllow(!allow); post({ t: 'allow', v: !allow }); };
  // Right after a host starts recording, say everything again so the recording page (which joins a few seconds later) is up to date.
  useEffect(() => {
    if (!isHost || monitor) return;
    const again = () => {
      const s = live.current;
      post({ t: 'view', v: s.view }); post({ t: 'allow', v: s.allow }); post({ t: 'slides', m: s.slides, n: s.page }); post({ t: 'bpage', ...s.boardPage });
      Object.entries(s.boards).forEach(([k, els]) => chunk(els).forEach((c) => post({ t: 'add', k, e: c })));
      Object.entries(s.cams).forEach(([k, r]) => post({ t: 'cam', k, r }));
      Object.entries(s.images).forEach(([id, src]) => sendImage(id, src));
    };
    window.addEventListener('codiq:rebroadcast', again);
    return () => window.removeEventListener('codiq:rebroadcast', again);
  }, [isHost, monitor, post, sendImage]);
  const shareCode = useCallback((on: boolean, lang: Lang, code: string) => { post({ t: 'code', on, lang, code: code.slice(0, 12000) }); }, [post]);

  const uploadSlides = async (f: File | undefined) => {
    if (!f) return;
    if (f.type !== 'application/pdf' && !/\.pptx?$/i.test(f.name)) { setSlideError('Slides must be a PDF or PowerPoint file.'); return; }
    setBusy(true); setSlideError('');
    try {
      const r = await uploadFile(f, 'material');
      const m = await api<{ id: string }>(`/sessions/${sessionId}/materials`, { method: 'POST', json: { name: r.name, fileKey: r.key, sizeBytes: r.size, mimeType: r.type } });
      onMaterialAdded();
      share({ id: m.id, name: r.name });
    } catch (e) { setSlideError((e as Error).message); } finally { setBusy(false); }
  };

  const decks = materials.filter((m) => m.mimeType === 'application/pdf' || /\.pptx?$/i.test(m.name));
  const lasersList = useMemo(() => Object.values(lasers), [lasers]);

  const tab = (v: View, label: string) => (
    <button key={v} role="tab" aria-selected={view === v} onClick={() => changeView(v)}
      className={cx('min-h-10 rounded-lg px-4 text-sm font-semibold', view === v ? 'bg-white text-ink' : 'bg-white/10 text-white hover:bg-white/20')}>{label}</button>
  );

  return (
    <div ref={root} data-record-stage className="relative flex min-h-0 flex-1 flex-col bg-night text-white">
      {recorder && <RecorderAudio paused={rec.paused} students={rec.students} />}
      {recorder && rec.paused && (
        <div className="absolute inset-0 z-50 grid place-items-center bg-[#111214]">
          <p className="font-mono text-3xl font-bold tracking-[-0.02em]">Recording paused</p>
        </div>
      )}
      {asked && (
        <div role="alertdialog" className="absolute top-3 left-1/2 z-30 flex w-[min(92vw,460px)] -translate-x-1/2 items-center gap-3 rounded-xl bg-white p-3 text-ink shadow-xl">
          <span className="flex-1 text-[15px]"><b>{asked.n}</b> asks you to {asked.what === 'mic' ? 'unmute your microphone' : 'turn on your camera'}.</span>
          <button className="min-h-10 rounded-lg bg-clay px-4 text-sm font-bold text-white" onClick={() => { void (asked.what === 'mic' ? localParticipant.setMicrophoneEnabled(true) : localParticipant.setCameraEnabled(true)).catch(() => say('Allow camera and microphone access in your browser first')); setAsked(null); }}>
            {asked.what === 'mic' ? 'Unmute' : 'Turn on'}
          </button>
          <button className="min-h-10 rounded-lg px-3 text-sm font-semibold text-muted hover:text-ink" onClick={() => setAsked(null)}>Not now</button>
        </div>
      )}
      {toast && <div role="status" className="absolute bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-lg bg-black/85 px-4 py-2 text-sm text-white shadow-lg">{toast}</div>}
      {!recorder && <div className="flex flex-wrap items-center gap-2 border-b border-white/10 px-4 py-2" role="tablist">
        {tab('class', 'Class')}{tab('board', 'Whiteboard')}{tab('code', 'Code')}
        {!isHost && view !== 'class' && <span className="ms-2 hidden text-sm text-white/60 sm:inline">The instructor can switch this view</span>}
        <span className="ms-auto flex items-center gap-2">
          {view !== 'code' && <button aria-pressed={!faces} onClick={() => setFaces(!faces)} title={faces ? 'Hide faces' : 'Show faces'} aria-label={faces ? 'Hide faces' : 'Show faces'} className={cx('grid size-10 place-items-center rounded-lg', faces ? 'bg-white/10 hover:bg-white/20' : 'bg-white text-ink')}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><circle cx="12" cy="9" r="4" /><path d="M4 21c0-4 3.5-6 8-6s8 2 8 6" />{!faces && <path d="M4 4l16 16" />}</svg></button>}
          <button onClick={fullScreen} title="Full screen" aria-label="Full screen" className="grid size-10 place-items-center rounded-lg bg-white/10 hover:bg-white/20"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" /></svg></button>
        </span>
        {view === 'class' && (
          <button aria-pressed={people} onClick={() => setPeople(!people)} className={cx('min-h-10 rounded-lg px-4 text-sm font-semibold', people ? 'bg-white text-ink' : 'bg-white/10 text-white hover:bg-white/20')}>
            People ({count})
          </button>
        )}
        {isHost && !monitor && view === 'board' && (
          <label className="flex cursor-pointer items-center gap-2 text-sm text-white/80">
            <input type="checkbox" checked={allow} onChange={toggleAllow} className="size-4 accent-[#4f86d6]" /> Students can draw
          </label>
        )}
      </div>}

      {/* The video stays in place behind the other tabs, so its chat keeps every message */}
      {(!recorder || view === 'class') && (
        <div className={cx('min-h-0 flex-1', view === 'class' ? 'flex' : 'hidden')}>
          <div className={cx('relative min-h-0 min-w-0 flex-1', !faces && 'codiq-no-faces')}>
            {recorder ? <RecorderGrid /> : <Conference />}
            {!recorder && <SlideHandle side="start" open={faces} onClick={() => setFaces(!faces)} />}
          </div>
          {people && <aside className="hidden w-72 shrink-0 overflow-y-auto border-s border-white/10 p-3 sm:block"><People tools={tools} /></aside>}
        </div>
      )}
      {(view !== 'class' || coded) && (
        <div className={cx('relative min-h-0 flex-1 flex-col gap-3 p-3 lg:flex-row', view === 'class' ? 'hidden' : 'flex')}>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
            {view === 'board' && (
              <>
                {(isHost && !monitor) || slides ? (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    {isHost && !monitor ? (
                      <>
                        <select aria-label="Slides" value={slides?.id ?? ''} onChange={(e) => { const m = decks.find((x) => x.id === e.target.value); share(m ? { id: m.id, name: m.name } : null); }}
                          className="min-h-9 max-w-60 rounded-lg bg-white/10 px-2 font-semibold text-white">
                          <option value="" className="text-ink">Blank board</option>
                          {decks.map((m) => <option key={m.id} value={m.id} className="text-ink">{m.name}</option>)}
                        </select>
                        <label className={cx('flex min-h-9 cursor-pointer items-center rounded-lg bg-white/10 px-3 font-semibold hover:bg-white/20', busy && 'pointer-events-none opacity-60')}>
                          {busy ? 'Uploading…' : 'Upload slides (PDF or PowerPoint)'}
                          <input type="file" accept=".pdf,.ppt,.pptx,application/pdf,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation" className="sr-only" onChange={(e) => { void uploadSlides(e.target.files?.[0]); e.target.value = ''; }} />
                        </label>
                      </>
                    ) : slides && <span className="font-semibold">{slides.name}</span>}
                    {slides && numPages > 0 && (
                      <span className="flex items-center gap-1">
                        {isHost && !monitor && <button aria-label="Previous slide" disabled={page <= 1} onClick={() => goto(page - 1)} className="grid size-9 place-items-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30">‹</button>}
                        <span className="px-2 font-mono">{page} / {numPages}</span>
                        {isHost && !monitor && <button aria-label="Next slide" disabled={page >= numPages} onClick={() => goto(page + 1)} className="grid size-9 place-items-center rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-30">›</button>}
                      </span>
                    )}
                    {slides && !numPages && !slideError && <span role="status" className="text-white/60">Preparing slides…</span>}
                    {slideError && <span className="text-[#f08a7a]">{slideError}</span>}
                  </div>
                ) : null}
                <Board clean={recorder} els={boards[key] ?? []} bg={bg?.src ?? null} bgRatio={bg?.ratio ?? 16 / 9} canDraw={canDraw} lasers={lasersList} boardKey={key}
                  pages={slides || recorder ? undefined : { ...boardPage, canTurn: isHost && !monitor, go: (n) => turn(n), add: () => turn(boardPage.total + 1, boardPage.total + 1) }}
                  images={images} lead={isHost && !monitor} cam={cams[key] ?? null} onCam={aim} onImage={addImage}
                  onUpsert={(e) => upsert(e)} onDraft={(e) => upsert(e, true)} onRemove={remove} onClear={clear} onLaser={laser}
                  onPoint={isHost && !monitor ? point : undefined} />
              </>
            )}
            {view === 'code' && recorder && !shared && <p className="m-auto text-lg text-white/60">Waiting for the instructor&apos;s code…</p>}
            {(coded || view === 'code') && !(recorder && !shared) && (
              <div className={cx('min-h-0 flex-1 flex-col', view === 'code' ? 'flex' : 'hidden')}><CodePanel clean={recorder} isHost={isHost && !monitor} shared={shared} onShare={shareCode} onRun={() => { acts.current += 1; }} /></div>
            )}
          </div>
          {view === 'class' ? null : recorder ? <RecorderStrip /> : (
            <>
              {view === 'board' && <SlideHandle side="end" open={faces} onClick={() => setFaces(!faces)} />}
              <div className={cx('contents', view === 'board' && !faces && '!hidden')}><Side tools={tools} messages={chatMessages} send={sendChat} /></div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

type ChatProps = { messages: ReturnType<typeof useChat>['chatMessages']; send: ReturnType<typeof useChat>['send'] };

/** The class chat beside the board and code. Its messages are held by the classroom, so they survive tab changes. */
function ChatPanel({ messages, send }: ChatProps) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length]);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    try { await send(t); setText(''); setError(''); } catch { setError('Message not sent. Try again.'); }
  };
  return (
    <div className="flex h-full min-h-0 flex-col gap-2 p-1">
      <ul aria-live="polite" className="min-h-0 flex-1 overflow-y-auto">
        {!messages.length && <li className="p-2 text-sm text-white/45">No messages yet.</li>}
        {messages.map((m, i) => (
          <li key={`${m.timestamp}-${i}`} className="px-2 py-1.5 text-sm">
            <span className="font-semibold">{m.from?.isLocal ? 'You' : m.from?.name || m.from?.identity || 'Someone'}</span>
            <span className="ms-2 text-xs text-white/40">{new Date(m.timestamp).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</span>
            <p dir="auto" className="whitespace-pre-wrap text-white/85 [overflow-wrap:anywhere]">{m.message}</p>
          </li>
        ))}
        <li ref={end} aria-hidden />
      </ul>
      {error && <p role="alert" className="px-2 text-xs text-[#f08a7a]">{error}</p>}
      <form onSubmit={submit} className="flex gap-2">
        <input aria-label="Message the class" dir="auto" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Message the class" className="min-h-10 min-w-0 flex-1 rounded-lg bg-white/10 px-3 text-sm text-white outline-none placeholder:text-white/40" />
        <button disabled={!text.trim()} className="min-h-10 rounded-lg bg-clay px-3 text-sm font-bold text-white disabled:opacity-40">Send</button>
      </form>
    </div>
  );
}

/** The little tab on the edge that slides the faces away and back. */
function SlideHandle({ side, open, onClick }: { side: 'start' | 'end'; open: boolean; onClick: () => void }) {
  const pointsLeft = side === 'start' ? open : !open;
  return (
    <button onClick={onClick} aria-label={open ? 'Hide faces' : 'Show faces'} title={open ? 'Hide faces' : 'Show faces'}
      className={cx('absolute top-1/2 z-20 h-16 w-5 -translate-y-1/2 place-items-center bg-black/60 text-white/80 backdrop-blur hover:bg-black/80 hover:text-white', side === 'start' ? 'start-0 grid rounded-e-lg' : 'end-0 hidden rounded-s-lg lg:grid')}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="rtl:-scale-x-100" aria-hidden><path d={pointsLeft ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} /></svg>
    </button>
  );
}

/** The recording's "Class" view: everyone on camera or sharing a screen, no buttons. */
function RecorderGrid() {
  const tracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }, { source: Track.Source.Camera, withPlaceholder: true }], { onlySubscribed: false });
  const sorted = [...tracks].sort((a, b) => Number(b.source === Track.Source.ScreenShare) - Number(a.source === Track.Source.ScreenShare));
  return <div data-lk-theme="default" className="h-full"><GridLayout tracks={sorted.slice(0, 9)}><Tile /></GridLayout></div>;
}
/** Beside the whiteboard in the recording: the people on camera, small. */
function RecorderStrip() {
  const tracks = useTracks([{ source: Track.Source.ScreenShare, withPlaceholder: false }, { source: Track.Source.Camera, withPlaceholder: false }], { onlySubscribed: false });
  const sorted = [...tracks].sort((a, b) => Number(b.source === Track.Source.ScreenShare) - Number(a.source === Track.Source.ScreenShare) || Number(isHostRole(b.participant.metadata)) - Number(isHostRole(a.participant.metadata)));
  if (!sorted.length) return null;
  const shown = sorted.slice(0, 3);
  // Cameras grow to use the column: square when alone, a bit wider for two, so faces are never cut to a sliver.
  // A shared screen keeps its own shape.
  const shape = shown.length === 1 ? 'aspect-square' : shown.length === 2 ? 'aspect-[4/3]' : 'aspect-video';
  return (
    <aside data-lk-theme="default" className="flex w-80 shrink-0 flex-col gap-2 overflow-hidden">
      {shown.map((t) => <Tile key={`${t.participant.identity}-${t.source}`} trackRef={t} className={cx('min-h-0 w-full shrink-0', t.source === Track.Source.ScreenShare ? 'aspect-video' : shape)} />)}
      {/* whatever height is left carries the brand, so the column never looks unfinished */}
      {shown.length < 3 && (
        <div className="flex min-h-0 flex-1 flex-col justify-center gap-1 overflow-hidden rounded-lg border border-white/10 bg-gradient-to-br from-[#4f86d6]/15 to-[#c96a42]/10 px-5 font-mono">
          <span className="text-[13px] text-white/45">$ codiq --live</span>
          <span className="text-2xl font-bold tracking-[-0.03em] text-white">Think it.</span>
          <span className="flex items-center gap-2 text-2xl font-bold tracking-[-0.03em] text-[#7fa8e3]">Code it.<span className="inline-block h-5 w-2.5 animate-blink bg-[#7fa8e3]" /></span>
        </div>
      )}
    </aside>
  );
}

export const Mic = ({ off, big }: { off: boolean; big?: boolean }) => (
  <svg width={big ? 24 : 16} height={big ? 24 : 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 3a3 3 0 013 3v6a3 3 0 01-6 0V6a3 3 0 013-3zM6 11a6 6 0 0012 0M12 17v4" />{off && <path d="M4 4l16 16" />}
  </svg>
);
export const Cam = ({ off, big }: { off: boolean; big?: boolean }) => (
  <svg width={big ? 24 : 16} height={big ? 24 : 16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M3 7h11v10H3zM14 11l7-4v10l-7-4" />{off && <path d="M4 4l16 16" />}
  </svg>
);

type Tools = {
  trueHost: boolean;
  moderate: (action: string, userId?: string, okMsg?: string) => void;
  ask: (identity: string, what: 'mic' | 'cam', name: string) => void;
};

function PersonRow({ p, n, tools }: { p: Participant; n: number; tools: Tools | null }) {
  const micOff = useIsMuted({ source: Track.Source.Microphone, participant: p });
  const camOff = useIsMuted({ source: Track.Source.Camera, participant: p });
  const [open, setOpen] = useState(false);
  const m = meta(p.metadata);
  const host = isTrueHost(p.metadata);
  const name = p.name || p.identity;
  const can = tools && !p.isLocal && !host && !(m.cohost && !tools.trueHost);
  const item = 'block w-full rounded px-3 py-2 text-start text-sm hover:bg-white/10';
  const run = (fn: () => void) => () => { setOpen(false); fn(); };
  return (
    <li className="relative flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/5">
      <span className="w-6 shrink-0 text-end font-mono text-white/50">{n}</span>
      <span className="min-w-0 flex-1 truncate font-semibold">{name}{p.isLocal && <span className="font-normal text-white/50"> (you)</span>}</span>
      {p.attributes?.hand === 'up' && <span title="Hand raised">✋</span>}
      {host ? <span className="rounded bg-clay px-1.5 text-[11px] font-bold">HOST</span> : m.cohost && <span className="rounded bg-[#6a4c9c] px-1.5 text-[11px] font-bold">CO-HOST</span>}
      <span className={cx('grid size-6 place-items-center rounded', micOff ? 'text-white/35' : 'bg-[#3d7a5a] text-white', p.isSpeaking && !micOff && 'ring-2 ring-white/70')} title={micOff ? 'Mic off' : 'Mic on'}><Mic off={micOff} /></span>
      <span className={cx('grid size-6 place-items-center rounded', camOff ? 'text-white/35' : 'bg-[#3d7a5a] text-white')} title={camOff ? 'Camera off' : 'Camera on'}><Cam off={camOff} /></span>
      {can && (
        <>
          <button aria-label={`Actions for ${name}`} aria-expanded={open} onClick={() => setOpen(!open)} className="grid size-7 place-items-center rounded hover:bg-white/15">⋯</button>
          {open && (
            <div role="menu" className="absolute end-0 top-9 z-20 w-56 rounded-lg bg-[#1d1f23] p-1 shadow-xl ring-1 ring-white/15">
              {micOff ? <button role="menuitem" className={item} onClick={run(() => tools.ask(p.identity, 'mic', name))}>Ask to unmute</button>
                : <button role="menuitem" className={item} onClick={run(() => tools.moderate('mute', p.identity, `${name.split(' ')[0]} muted`))}>Mute</button>}
              {camOff ? <button role="menuitem" className={item} onClick={run(() => tools.ask(p.identity, 'cam', name))}>Ask to turn on camera</button>
                : <button role="menuitem" className={item} onClick={run(() => tools.moderate('camera-off', p.identity, `${name.split(' ')[0]}'s camera stopped`))}>Turn off camera</button>}
              <button role="menuitem" className={item} onClick={run(() => tools.moderate('stop-share', p.identity, 'Screen share stopped'))}>Stop screen share</button>
              {tools.trueHost && (m.cohost
                ? <button role="menuitem" className={item} onClick={run(() => tools.moderate('uncohost', p.identity, `${name.split(' ')[0]} is no longer a co-host`))}>Remove co-host</button>
                : <button role="menuitem" className={item} onClick={run(() => tools.moderate('cohost', p.identity, `${name.split(' ')[0]} is now a co-host`))}>Make co-host</button>)}
              <button role="menuitem" className={cx(item, 'text-[#f08a7a]')} onClick={run(() => { if (confirm(`Remove ${name} from the class? They will not be able to rejoin.`)) tools.moderate('remove', p.identity, `${name.split(' ')[0]} was removed`); })}>Remove from class</button>
            </div>
          )}
        </>
      )}
    </li>
  );
}

/** Everyone in the room, numbered, with who has their camera and mic on. Hosts first. Hosts also get moderation menus. */
function People({ tools }: { tools: Tools | null }) {
  const all = useParticipants();
  const list = [...all].sort((a, b) => Number(isTrueHost(b.metadata)) - Number(isTrueHost(a.metadata)) || Number(!!meta(b.metadata).cohost) - Number(!!meta(a.metadata).cohost) || (a.name ?? '').localeCompare(b.name ?? ''));
  return (
    <div data-lk-theme="default">
      <div className="mb-2 flex items-center justify-between gap-2 px-2">
        <h2 className="text-sm font-semibold text-white/70">Participants ({all.length})</h2>
        {tools && all.length > 1 && <button onClick={() => { if (confirm('Mute everyone except hosts?')) tools.moderate('mute-all', undefined, 'Everyone muted'); }} className="rounded-lg bg-white/10 px-3 py-1 text-xs font-semibold hover:bg-white/20">Mute all</button>}
      </div>
      <ul>{list.map((p, i) => <PersonRow key={p.identity} p={p} n={i + 1} tools={tools} />)}</ul>
    </div>
  );
}

/** Next to the whiteboard and the code editor: a grid of who is on camera, plus people and chat tabs. */
function Side({ tools, messages, send }: { tools: Tools | null } & ChatProps) {
  const [tab, setTab] = useState<'people' | 'chat'>('people');
  useEffect(() => { const go = () => setTab('chat'); window.addEventListener('codiq:chat', go); return () => window.removeEventListener('codiq:chat', go); }, []);
  const count = useParticipants().length;
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: false }, { source: Track.Source.ScreenShare, withPlaceholder: false }], { onlySubscribed: false });
  const sorted = [...tracks].sort((a, b) => Number(b.source === Track.Source.ScreenShare) - Number(a.source === Track.Source.ScreenShare) || Number(isHostRole(b.participant.metadata)) - Number(isHostRole(a.participant.metadata)));
  const pill = (active: boolean) => cx('min-h-9 flex-1 rounded-lg px-3 text-sm font-semibold', active ? 'bg-white text-ink' : 'bg-white/10 text-white hover:bg-white/20');
  return (
    <aside data-lk-theme="default" className="flex h-72 shrink-0 gap-3 lg:h-auto lg:w-80 lg:flex-col">
      {sorted.length > 0 && (
        <div className="grid min-h-0 w-1/2 content-start gap-2 overflow-y-auto sm:grid-cols-2 lg:max-h-[40%] lg:w-full">
          {sorted.slice(0, 6).map((t) => <Tile key={`${t.participant.identity}-${t.source}`} trackRef={t} className="aspect-video min-h-0" />)}
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="flex gap-2"><button className={pill(tab === 'people')} onClick={() => setTab('people')}>People ({count})</button><button className={pill(tab === 'chat')} onClick={() => setTab('chat')}>Chat</button></div>
        <div className="min-h-0 flex-1 overflow-y-auto rounded-lg bg-white/5 p-1">{tab === 'people' ? <People tools={tools} /> : <ChatPanel messages={messages} send={send} />}</div>
      </div>
    </aside>
  );
}

/** A person's tile; when their camera is off it shows their profile picture instead of the grey silhouette. */
function Tile(props: React.ComponentProps<typeof ParticipantTile>) {
  const ctx = useMaybeTrackRefContext();
  const avatar = meta((props.trackRef ?? ctx)?.participant?.metadata).avatar;
  const style = avatar ? ({ ...props.style, '--avatar': `url("${avatar.replace(/"/g, '%22')}")` } as CSSProperties) : props.style;
  return <ParticipantTile {...props} data-avatar={avatar ? '1' : undefined} style={style} />;
}

/** The class video with its buttons: the same as LiveKit's own, but with profile pictures and the microphone and camera as icons. */
function Conference() {
  const layout = useCreateLayoutContext();
  const [widget, setWidget] = useState<{ showChat?: boolean }>({});
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }, { source: Track.Source.ScreenShare, withPlaceholder: false }], { updateOnlyOn: [RoomEvent.ActiveSpeakersChanged], onlySubscribed: false });
  const shares = tracks.filter(isTrackReference).filter((t) => t.publication.source === Track.Source.ScreenShare);
  const pinned = usePinnedTracks(layout)?.[0];
  const same = (a: { participant: Participant; source: Track.Source }, b: { participant: Participant; source: Track.Source }) => a.participant.identity === b.participant.identity && a.source === b.source;
  const others = tracks.filter((t) => !pinned || !same(t, pinned));
  const autoPinned = useRef<string | null>(null);
  // A shared screen takes the big spot on its own, and the grid comes back when it stops
  useEffect(() => {
    const first = shares.find((t) => t.publication.isSubscribed);
    if (first && autoPinned.current === null) { layout.pin.dispatch?.({ msg: 'set_pin', trackReference: first }); autoPinned.current = first.publication.trackSid; }
    else if (autoPinned.current && !shares.some((t) => t.publication.trackSid === autoPinned.current)) { layout.pin.dispatch?.({ msg: 'clear_pin' }); autoPinned.current = null; }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shares.map((t) => `${t.publication.trackSid}_${t.publication.isSubscribed}`).join()]);
  const box = useRef<HTMLDivElement>(null);
  // The chat button lives in the bottom dock: it opens the chat here when the class video is on screen
  useEffect(() => {
    const open = () => { if (box.current && box.current.offsetParent !== null) setWidget((w) => ({ showChat: !w.showChat })); };
    window.addEventListener('codiq:chat', open);
    return () => window.removeEventListener('codiq:chat', open);
  }, []);
  return (
    <div ref={box} className="lk-video-conference" data-lk-theme="default">
      <LayoutContextProvider value={layout} onWidgetChange={setWidget}>
        <div className="lk-video-conference-inner">
          {pinned ? (
            <div className="lk-focus-layout-wrapper">
              <FocusLayoutContainer>
                <CarouselLayout tracks={others}><Tile /></CarouselLayout>
                {isTrackReference(pinned) || pinned ? <FocusLayout trackRef={pinned} /> : null}
              </FocusLayoutContainer>
            </div>
          ) : (
            <div className="lk-grid-layout-wrapper"><GridLayout tracks={tracks}><Tile /></GridLayout></div>
          )}
        </div>
        <Chat style={{ display: widget.showChat ? 'grid' : 'none' }} />
      </LayoutContextProvider>
      <ConnectionStateToast />
    </div>
  );
}

/** The recording's sound: everyone, or only the hosts, and nothing while the host has paused. */
function RecorderAudio({ paused, students }: { paused: boolean; students: boolean }) {
  const tracks = useTracks([Track.Source.Microphone, Track.Source.ScreenShareAudio], { onlySubscribed: true });
  return <>{!paused && tracks.filter((t) => isTrackReference(t) && (students || isHostRole(t.participant.metadata))).map((t) => (isTrackReference(t) ? <AudioTrack key={`${t.participant.identity}-${t.source}`} trackRef={t} /> : null))}</>;
}
