'use client';
import { use, useEffect, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Cam, Classroom, Mic, isHostRole } from '@/components/live/classroom';
import { ChatIcon, DisconnectButton, LeaveIcon, LiveKitRoom, RoomAudioRenderer, isTrackReference, useLocalParticipant, useParticipantInfo, useParticipants, useTracks } from '@livekit/components-react';
import '@livekit/components-styles';
import { Track } from 'livekit-client';
import { api } from '@/lib/api';
import { classRecorder } from '@/lib/class-recorder';
import { PendingRecording } from '@/components/pending-recording';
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
  // When the class ends or the host leaves, a recording in progress is saved before the page moves on
  const [saving, setSaving] = useState(false);
  const rec = useSyncExternalStore(classRecorder.subscribe, classRecorder.getSnapshot, classRecorder.getSnapshot);
  const leave = () => router.push(`/dashboard/sessions/${sessionId}`);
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
          onDisconnected={async () => { if (!classRecorder.busy) return leave(); setSaving(true); await classRecorder.finish(); if (!classRecorder.getSnapshot().error) leave(); else setSaving(false); }} className="flex min-h-0 flex-1 flex-col">
          <TopBar title={session?.title ?? t('Live class')} sessionId={sessionId} isHost={conn.isHost} monitor={conn.monitor} />
          {conn.isHost && <div className="px-4 pt-2"><PendingRecording sessionId={sessionId} onSaved={() => qc.invalidateQueries({ queryKey: ['session', sessionId] })} /></div>}
          <Classroom sessionId={sessionId} isHost={conn.isHost} monitor={conn.monitor} materials={session?.materials ?? []} onMaterialAdded={() => qc.invalidateQueries({ queryKey: ['session', sessionId] })} />
          <Dock isHost={conn.isHost} monitor={conn.monitor} />
          <RoomAudioRenderer />
        </LiveKitRoom>
      ) : (
        <div className="grid flex-1 place-items-center text-[#b4b2ac]">{t('Connecting to the classroom…')}</div>
      )}
      {saving && (
        <div role="alert" className="fixed inset-0 z-50 grid place-items-center bg-[#111214]/95 p-6 text-center">
          <div className="max-w-md">
            <p className="text-lg font-semibold">{t('Saving the recording…')}</p>
            <p className="mt-2 text-[#b4b2ac]">{t('Please keep this page open until it finishes. Long classes can take a few minutes.')}</p>
          </div>
        </div>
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
  const info = useParticipantInfo({ participant: localParticipant });
  const cohost = (() => { try { return !!JSON.parse(info.metadata ?? '{}').cohost; } catch { return false; } })();
  // The class is recorded in this browser (see lib/class-recorder.ts); these are its state and the two choices in the menu
  const rec = useSyncExternalStore(classRecorder.subscribe, classRecorder.getSnapshot, classRecorder.getSnapshot);
  const recording = rec.state === 'starting' ? 'starting' : rec.state === 'idle' ? 'idle' : 'on';
  const paused = rec.state === 'paused';
  const students = rec.students;
  const voices = useTracks([Track.Source.Microphone, Track.Source.ScreenShareAudio]);
  useEffect(() => {
    classRecorder.setSources(voices.flatMap((v) => {
      const track = isTrackReference(v) ? v.publication.track?.mediaStreamTrack : undefined;
      return track ? [{ id: `${v.participant.identity}-${v.source}`, track, host: isHostRole(v.participant.metadata) }] : [];
    }));
  }, [voices]);
  useEffect(() => {
    // Closing the tab mid-class would cut the recording: ask first
    const warn = (e: BeforeUnloadEvent) => { if (classRecorder.busy) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);
  const [menu, setMenu] = useState(false);
  const recError = rec.error;
  const startRecording = async () => {
    if (!isMicrophoneEnabled) {
      if (!confirm(t('Your microphone is off, so the recording would have no sound. Turn it on and start recording?'))) return;
      if (!(await setMic(true))) return;
    }
    await classRecorder.start(sessionId, document.querySelector('[data-record-stage]'));
  };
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
        {rec.uploading > 0 && <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold">{t('Saving the recording…')}</span>}
        {rec.saved && rec.uploading === 0 && !recError && <span className="rounded-full bg-white/10 px-3 py-1 text-sm font-semibold">✓ {rec.saved} {t('saved')}</span>}
        {recError && <button onClick={() => classRecorder.dismissError()} title={t('Dismiss')} className="max-w-[360px] rounded-[10px] bg-[#b3402a] px-3 py-1.5 text-start text-sm font-semibold text-white">{recError}</button>}
        {note && <span role="alert" className="max-w-xs text-xs text-[#f08a7a]">{note}</span>}
        {(isHost || cohost) && recording === 'on' && !participants.some((p) => p.isMicrophoneEnabled) && (
          <button onClick={() => void setMic(true)} className="min-h-10 animate-pulse rounded-[10px] bg-[#b3402a] px-4 text-sm font-bold text-white">{t('No sound is being recorded. Turn mic on')}</button>
        )}
        {(isHost || cohost) && (
          <>
            {/* Everything about recording sits in one menu, so the bar stays short */}
            <div className="relative">
              <button aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu(!menu)}
                className={`min-h-10 rounded-[10px] px-4 text-sm font-semibold ${recording === 'on' ? 'bg-[#b3402a]/90 text-white hover:brightness-110' : 'bg-white/10 hover:bg-white/20'}`}>
                {recording === 'on' ? `● ${paused ? t('Paused') : t('Recording')}` : recording === 'starting' ? t('Starting…') : t('Record')} ▾
              </button>
              {menu && (
                <div role="menu" className="absolute end-0 top-12 z-40 w-64 rounded-xl bg-[#1d1f23] p-2 shadow-xl ring-1 ring-white/15">
                  {recording === 'idle' && <button role="menuitem" className="block w-full rounded-lg px-3 py-2 text-start text-sm font-semibold hover:bg-white/10" onClick={() => { setMenu(false); void startRecording(); }}>{t('Start recording')}</button>}
                  {recording === 'on' && (
                    <button role="menuitem" className="block w-full rounded-lg px-3 py-2 text-start text-sm font-semibold hover:bg-white/10" onClick={() => { setMenu(false); void classRecorder.stop(); }}>
                      ■ {t('Stop and save this part')}
                    </button>
                  )}
                  {recording === 'on' && (
                    <button role="menuitem" className="block w-full rounded-lg px-3 py-2 text-start text-sm font-semibold hover:bg-white/10" onClick={() => { if (paused) classRecorder.resume(); else classRecorder.pause(); setMenu(false); }}>
                      {paused ? `▶ ${t('Resume recording')}` : `⏸ ${t('Pause recording')}`}
                    </button>
                  )}
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/10">
                    <input type="checkbox" checked={students} onChange={() => classRecorder.setStudents(!students)} className="size-4 accent-[#4f86d6]" />
                    {t("Include the students' voices")}
                  </label>
                  <p className="px-3 pb-1 text-xs text-white/50">{t('Pausing leaves that part out of the recording. Stopping saves it as the next part (Part 1, Part 2…); you can start another right after. Your browser asks to share this tab each time: choose Allow.')}</p>
                </div>
              )}
            </div>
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

/** The buttons used most, in one big bar at the bottom where a thumb or a mouse reaches them, on every tab. */
function Dock({ isHost, monitor }: { isHost: boolean; monitor: boolean }) {
  const t = useT();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
  const info = useParticipantInfo({ participant: localParticipant });
  const cohost = (() => { try { return !!JSON.parse(info.metadata ?? '{}').cohost; } catch { return false; } })();
  const [hand, setHand] = useState(false);
  const [note, setNote] = useState('');
  const canShare = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;
  const fail = (what: string) => () => setNote(t(`Allow the ${what} in your browser (the lock icon next to the address), then try again.`));
  const btn = 'flex min-w-16 flex-col items-center justify-center gap-1 rounded-2xl px-3 py-2 text-[12px] font-semibold sm:min-w-20 sm:text-[13px]';
  const off = 'bg-white/10 text-white hover:bg-white/20';
  const on = 'bg-[#3d7a5a] text-white hover:brightness-110';
  return (
    <div className="border-t border-white/10 bg-[#111214] px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {note && <p role="alert" className="mb-1 text-center text-xs text-[#f08a7a]">{note}</p>}
      <div className="mx-auto flex max-w-xl items-center justify-center gap-2 sm:gap-3">
        {!monitor && (
          <>
            <button aria-pressed={isMicrophoneEnabled} className={`${btn} ${isMicrophoneEnabled ? on : off}`} onClick={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled).then(() => setNote('')).catch(fail('microphone'))}>
              <Mic off={!isMicrophoneEnabled} big />{isMicrophoneEnabled ? t('Mic on') : t('Mic off')}
            </button>
            <button aria-pressed={isCameraEnabled} className={`${btn} ${isCameraEnabled ? on : off}`} onClick={() => void localParticipant.setCameraEnabled(!isCameraEnabled).then(() => setNote('')).catch(fail('camera'))}>
              <Cam off={!isCameraEnabled} big />{isCameraEnabled ? t('Camera on') : t('Camera off')}
            </button>
            {canShare && (
              <button aria-pressed={isScreenShareEnabled} className={`${btn} ${isScreenShareEnabled ? on : off}`} onClick={() => void localParticipant.setScreenShareEnabled(!isScreenShareEnabled, { audio: true }).catch(() => null)}>
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M12 20v-4M8 20h8M12 12V8m0 0l-3 3m3-3l3 3" /></svg>
                {isScreenShareEnabled ? t('Stop share') : t('Share')}
              </button>
            )}
            {!isHost && !cohost && (
              <button aria-pressed={hand} className={`${btn} ${hand ? 'bg-clay text-white' : off}`} onClick={async () => { await localParticipant.setAttributes({ hand: hand ? '' : 'up' }); setHand(!hand); }}>
                <span className="text-2xl leading-6" aria-hidden>✋</span>{hand ? t('Lower hand') : t('Raise hand')}
              </button>
            )}
          </>
        )}
        <button className={`${btn} ${off}`} onClick={() => window.dispatchEvent(new Event('codiq:chat'))}>
          <ChatIcon style={{ width: 24, height: 24 }} />{t('Chat')}
        </button>
        <DisconnectButton className={`${btn} !bg-[#b3402a] !text-white hover:!brightness-110`}><LeaveIcon style={{ width: 24, height: 24 }} />{t('Leave')}</DisconnectButton>
      </div>
    </div>
  );
}
