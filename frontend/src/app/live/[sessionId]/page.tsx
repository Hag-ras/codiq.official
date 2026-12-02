'use client';
import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Classroom } from '@/components/live/classroom';
import { LiveKitRoom, RoomAudioRenderer, useLocalParticipant, useParticipantInfo, useParticipants } from '@livekit/components-react';
import '@livekit/components-styles';
import { api } from '@/lib/api';
import { Logo } from '@/components/ui';
import type { SessionDetail } from '@/lib/types';
import { useT } from '@/components/i18n-provider';

export default function LivePage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params);
  const t = useT();
  const router = useRouter();
  const qc = useQueryClient();
  const { data: session } = useQuery({ queryKey: ['session', sessionId], queryFn: () => api<SessionDetail>(`/sessions/${sessionId}`) });
  // ?monitor=1 lets admins and assistants watch without being seen or heard.
  const [monitor, setMonitor] = useState<boolean | null>(null);
  useEffect(() => { setMonitor(new URLSearchParams(window.location.search).get('monitor') === '1'); }, []);
  const { data: conn, error } = useQuery({
    queryKey: ['live-token', sessionId, monitor],
    queryFn: () => api<{ token: string; url: string; isHost: boolean; monitor: boolean }>(`/live/${sessionId}/token${monitor ? '?monitor=1' : ''}`),
    enabled: monitor !== null,
    staleTime: Infinity,
  });

  if (error)
    return (
      <div className="grid min-h-dvh place-items-center bg-night p-6 text-center text-day">
        <div><p className="mb-4 text-lg">{(error as Error).message}</p><Link href="/dashboard" className="underline">{t('Back to dashboard')}</Link></div>
      </div>
    );

  return (
    <div className="flex h-dvh flex-col bg-[#111214] text-day" data-lk-theme="default">
      {conn ? (
        <LiveKitRoom serverUrl={conn.url} token={conn.token} connect video={conn.isHost} audio={conn.isHost}
          onDisconnected={() => router.push(`/dashboard/sessions/${sessionId}`)} className="flex min-h-0 flex-1 flex-col">
          <TopBar title={session?.title ?? t('Live class')} sessionId={sessionId} isHost={conn.isHost} monitor={conn.monitor} />
          <Classroom sessionId={sessionId} isHost={conn.isHost} monitor={conn.monitor} materials={session?.materials ?? []} onMaterialAdded={() => qc.invalidateQueries({ queryKey: ['session', sessionId] })} />
          <RoomAudioRenderer />
        </LiveKitRoom>
      ) : (
        <div className="grid flex-1 place-items-center text-[#b4b2ac]">{t('Connecting to the classroom…')}</div>
      )}
    </div>
  );
}

function TopBar({ title, sessionId, isHost, monitor }: { title: string; sessionId: string; isHost: boolean; monitor: boolean }) {
  const t = useT();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const [note, setNote] = useState('');
  // The mic and camera are reachable from every tab, so nobody teaches on the whiteboard muted without knowing
  const setMic = async (on: boolean) => { try { await localParticipant.setMicrophoneEnabled(on); setNote(''); return true; } catch { setNote(t('Allow the microphone in your browser (the lock icon next to the address), then try again.')); return false; } };
  const participants = useParticipants();
  const [hand, setHand] = useState(false);
  const [recording, setRecording] = useState<'idle' | 'starting' | 'on'>('idle');
  const info = useParticipantInfo({ participant: localParticipant });
  const cohost = (() => { try { return !!JSON.parse(info.metadata ?? '{}').cohost; } catch { return false; } })();
  const hands = participants.filter((p) => p.attributes?.hand === 'up');

  const toggleHand = async () => {
    await localParticipant.setAttributes({ hand: hand ? '' : 'up' });
    setHand(!hand);
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-2.5">
      <div className="flex min-w-0 items-center gap-4">
        <Logo dark size={18} />
        <span className="truncate text-[15px] font-semibold">{title}</span>
        <span className="text-sm text-[#b4b2ac]">{participants.length} {t('in class')}</span>
      </div>
      <div className="flex items-center gap-2">
        {hands.length > 0 && (
          <span className="rounded-full bg-clay px-3 py-1 text-sm font-semibold">
            ✋ {hands.map((p) => p.name?.split(' ')[0]).join(', ')}
          </span>
        )}
        {monitor && <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold">👁 {t('Monitoring quietly')}</span>}
        {!isHost && !cohost && !monitor && (
          <button onClick={toggleHand} className="min-h-10 rounded-[10px] bg-white/10 px-4 text-sm font-semibold hover:bg-white/20">
            {hand ? t('Lower hand') : t('Raise hand')}
          </button>
        )}
        {note && <span role="alert" className="max-w-xs text-xs text-[#f08a7a]">{note}</span>}
        {!monitor && (
          <>
            <button aria-pressed={isMicrophoneEnabled} onClick={() => void setMic(!isMicrophoneEnabled)} className={`min-h-10 rounded-[10px] px-4 text-sm font-semibold ${isMicrophoneEnabled ? 'bg-[#3d7a5a] text-white hover:brightness-110' : 'bg-white/10 hover:bg-white/20'}`}>{isMicrophoneEnabled ? t('Mic on') : t('Mic off')}</button>
            <button aria-pressed={isCameraEnabled} onClick={() => void localParticipant.setCameraEnabled(!isCameraEnabled).catch(() => setNote(t('Allow the camera in your browser, then try again.')))} className={`min-h-10 rounded-[10px] px-4 text-sm font-semibold ${isCameraEnabled ? 'bg-[#3d7a5a] text-white hover:brightness-110' : 'bg-white/10 hover:bg-white/20'}`}>{isCameraEnabled ? t('Camera on') : t('Camera off')}</button>
          </>
        )}
        {(isHost || cohost) && recording === 'on' && !participants.some((p) => p.isMicrophoneEnabled) && (
          <button onClick={() => void setMic(true)} className="min-h-10 animate-pulse rounded-[10px] bg-[#b3402a] px-4 text-sm font-bold text-white">{t('No sound is being recorded. Turn mic on')}</button>
        )}
        {(isHost || cohost) && (
          <>
          <button disabled={recording !== 'idle'} className="min-h-10 rounded-[10px] bg-white/10 px-4 text-sm font-semibold hover:bg-white/20 disabled:opacity-60"
            onClick={async () => {
              if (!isMicrophoneEnabled) {
                if (!confirm(t('Your microphone is off, so the recording would have no sound. Turn it on and start recording?'))) return;
                if (!(await setMic(true))) return;
              }
              setRecording('starting');
              try {
                await api(`/live/${sessionId}/recording/start`, { method: 'POST' }); setRecording('on');
                // The recording page joins a few seconds later: repeat the current state for it
                for (const ms of [5000, 12000, 25000]) setTimeout(() => window.dispatchEvent(new Event('codiq:rebroadcast')), ms);
              } catch { setRecording('idle'); }
            }}>
            {recording === 'on' ? `● ${t('Recording')}` : recording === 'starting' ? t('Starting…') : t('Record class')}
          </button>
          <button className="min-h-10 rounded-[10px] bg-[#b3402a] px-4 text-sm font-semibold text-white hover:brightness-110"
            onClick={async () => {
              if (!confirm(t('End the class for everyone? Nobody but a host can come back in.'))) return;
              await api(`/live/${sessionId}/end`, { method: 'POST' }).catch((e) => alert((e as Error).message));
            }}>
            {t('End class')}
          </button>
          </>
        )}
      </div>
    </div>
  );
}
