'use client';
import { use, useEffect, useState } from 'react';
import { LiveKitRoom, RoomAudioRenderer, useRoomContext } from '@livekit/components-react';
import '@livekit/components-styles';
import { Classroom } from '@/components/live/classroom';
import { Logo } from '@/components/ui';

/** Makes sure the recording browser is really playing the voices it should capture. */
function PlayAudio() {
  const room = useRoomContext();
  useEffect(() => {
    const go = () => void room.startAudio().catch(() => null);
    const t = setInterval(go, 3000); go();
    return () => clearInterval(t);
  }, [room]);
  return null;
}

/**
 * The page LiveKit opens (headless) and records for "Record class": the whole class as students see it, in a Codiq frame.
 * It has no login: the secret key in the address and the token LiveKit adds to it are what let it in. It cannot speak or draw.
 */
export default function RecordingPage({ params }: { params: Promise<{ sessionId: string; key: string }> }) {
  const { sessionId, key } = use(params);
  // The class is laid out on a 1280x720 stage and scaled to the size being recorded (1080p down to 360p),
  // so every quality shows the same picture. A frame is used so the layout sees 1280 pixels whatever the recorder's window is.
  const [mode, setMode] = useState<{ framed: boolean; scale: number; query: string } | null>(null);
  useEffect(() => {
    const inside = new URLSearchParams(window.location.search).has('framed');
    setMode({ framed: inside, scale: inside ? 1 : window.innerWidth / 1280, query: window.location.search });
    if (inside) return;
    const relay = (e: MessageEvent) => { if (e.origin === window.location.origin && (e.data === 'START_RECORDING' || e.data === 'END_RECORDING')) console.log(e.data); };
    window.addEventListener('message', relay);
    return () => window.removeEventListener('message', relay);
  }, []);
  if (!mode) return <div className="fixed inset-0 z-[9999] bg-[#0b0c0e]" />;
  if (!mode.framed && Math.abs(mode.scale - 1) > 0.02) return (
    <div className="fixed inset-0 z-[9999] overflow-hidden bg-[#0b0c0e]">
      <iframe title="Class" allow="autoplay" src={`/record/${sessionId}/${key}${mode.query}${mode.query ? '&' : '?'}framed=1`}
        style={{ width: 1280, height: 720, border: 0, transform: `scale(${mode.scale})`, transformOrigin: '0 0' }} />
    </div>
  );
  return <Stage sessionId={sessionId} recorderKey={key} framed={mode.framed} />;
}

function Stage({ sessionId, recorderKey: key, framed }: { sessionId: string; recorderKey: string; framed: boolean }) {
  // LiveKit starts and stops on these messages from the top page
  const signal = (m: string) => { if (framed) window.parent.postMessage(m, window.location.origin); else console.log(m); };
  const [conn, setConn] = useState<{ url: string; token: string } | null>(null);
  const [info, setInfo] = useState<{ title: string; course: string }>({ title: '', course: '' });
  const [secs, setSecs] = useState(0);

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const url = q.get('url'), token = q.get('token');
    if (url && token) setConn({ url, token });
    fetch(`/api/live/recorder/${sessionId}/${key}/info`).then((r) => (r.ok ? r.json() : null)).then((d) => d && setInfo(d)).catch(() => null);
    const t = setInterval(() => setSecs((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [sessionId, key]);

  const clock = `${String(Math.floor(secs / 3600)).padStart(2, '0')}:${String(Math.floor(secs / 60) % 60).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;

  return (
    <div data-lk-theme="default" className="fixed inset-0 z-[9999] flex flex-col overflow-hidden bg-[#0b0c0e] text-white">
      {/* soft colour glow and a faint grid, so the frame feels designed rather than empty */}
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-70" style={{ background: 'radial-gradient(60% 50% at 12% 0%, rgba(79,134,214,.28), transparent 70%), radial-gradient(50% 45% at 100% 100%, rgba(201,106,66,.22), transparent 70%)' }} />
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.07]" style={{ backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)', backgroundSize: '48px 48px' }} />

      <header className="relative z-10 flex items-center justify-between gap-6 px-8 pt-5 pb-3">
        <div className="flex min-w-0 items-center gap-5">
          <Logo dark size={26} />
          <span aria-hidden className="h-7 w-px bg-white/25" />
          <div className="min-w-0">
            <div className="truncate font-mono text-[22px] font-bold tracking-[-0.02em]">{info.title || 'Live class'}</div>
            {info.course && <div className="truncate text-sm text-white/60">{info.course}</div>}
          </div>
        </div>
        <div className="flex items-center gap-3 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 font-mono text-sm">
          <span className="size-2.5 animate-pulse rounded-full bg-[#ff4d3d]" /> REC <span className="text-white/70">{clock}</span>
        </div>
      </header>

      <main className="relative z-10 mx-4 mb-2 flex min-h-0 flex-1 flex-col">
        {/* gradient edge + code-style corner brackets */}
        <div className="relative flex min-h-0 flex-1 rounded-[22px] bg-gradient-to-br from-[#4f86d6]/70 via-white/10 to-[#c96a42]/70 p-[2px] shadow-[0_0_60px_rgba(79,134,214,.18)]">
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-[20px] bg-[#111214]">
            {conn ? (
              <LiveKitRoom serverUrl={conn.url} token={conn.token} connect video={false} audio={false}
                onConnected={() => signal('START_RECORDING')} onDisconnected={() => signal('END_RECORDING')}
                className="flex min-h-0 flex-1 flex-col">
                <Classroom sessionId={sessionId} isHost={false} monitor recorderKey={key} materials={[]} onMaterialAdded={() => undefined} />
                <RoomAudioRenderer />
                <PlayAudio />
              </LiveKitRoom>
            ) : <div className="m-auto text-white/50">Waiting for the class…</div>}
          </div>
        </div>
        {(['left-3 top-3', 'right-3 top-3', 'left-3 bottom-3', 'right-3 bottom-3'] as const).map((pos, i) => (
          <span key={pos} aria-hidden className={`pointer-events-none absolute ${pos} font-mono text-lg font-bold text-white/25`}>{['{', '}', '<', '/>'][i]}</span>
        ))}
      </main>

      <footer className="relative z-10 flex items-center justify-between px-8 pt-1 pb-4 font-mono text-sm text-white/55">
        <span>Think it. Code it.</span>
        <span className="tracking-wide">codiq.academy</span>
      </footer>
    </div>
  );
}
