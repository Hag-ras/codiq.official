'use client';
import { use, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Cam, Classroom, Mic, isHostRole } from '@/components/live/classroom';
import { DisconnectButton, LiveKitRoom, RoomAudioRenderer, isTrackReference, useLocalParticipant, useParticipantInfo, useParticipants, useRoomContext, useTracks } from '@livekit/components-react';
import '@livekit/components-styles';
import { Track } from 'livekit-client';
import { api } from '@/lib/api';
import { classRecorder } from '@/lib/class-recorder';
import { PendingRecording } from '@/components/pending-recording';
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
  // The class puts its own buttons into the bottom bar
  const [barEnd, setBarEnd] = useState<HTMLDivElement | null>(null);
  const [barMenu, setBarMenu] = useState<HTMLDivElement | null>(null);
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
          {conn.isHost && <div className="px-4 pt-2"><PendingRecording sessionId={sessionId} onSaved={() => qc.invalidateQueries({ queryKey: ['session', sessionId] })} /></div>}
          <Classroom sessionId={sessionId} isHost={conn.isHost} monitor={conn.monitor} materials={session?.materials ?? []} onMaterialAdded={() => qc.invalidateQueries({ queryKey: ['session', sessionId] })} barEnd={barEnd} barMenu={barMenu} />
          <MeetBar title={session?.title ?? t('Live class')} sessionId={sessionId} isHost={conn.isHost} monitor={conn.monitor} endRef={setBarEnd} menuRef={setBarMenu} />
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

/** Google Meet's layout: the time and class name on the left, the round call buttons in the middle, the panels on the right. */
function MeetBar({ title, sessionId, isHost, monitor, endRef, menuRef }: { title: string; sessionId: string; isHost: boolean; monitor: boolean; endRef: (el: HTMLDivElement | null) => void; menuRef: (el: HTMLDivElement | null) => void }) {
  const t = useT();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled, isScreenShareEnabled } = useLocalParticipant();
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
  const recNote = rec.uploading > 0 ? t('Saving the recording…') : rec.saved && !recError && recording === 'idle' ? `✓ ${rec.saved} ${t('saved')}` : '';
  const startRecording = async () => {
    if (!isMicrophoneEnabled) {
      if (!confirm(t('Your microphone is off, so the recording would have no sound. Turn it on and start recording?'))) return;
      if (!(await setMic(true))) return;
    }
    await classRecorder.start(sessionId, document.querySelector('[data-record-stage]'));
  };
  const hands = participants.filter((p) => p.attributes?.hand === 'up');


  const host = isHost || cohost;
  const canShare = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia;
  const fail = (what: string) => () => setNote(t(`Allow the ${what} in your browser (the lock icon next to the address), then try again.`));
  const more = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: PointerEvent) => { if (!more.current?.contains(e.target as Node)) setMenu(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [menu]);
  // The red button: hosts choose between ending the class and only leaving it
  const room = useRoomContext();
  const [out, setOut] = useState(false);
  const [ending, setEnding] = useState(false);
  const outRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!out) return;
    const away = (e: PointerEvent) => { if (!outRef.current?.contains(e.target as Node)) setOut(false); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [out]);
  const endClass = async () => {
    setEnding(true);
    try { await api(`/live/${sessionId}/end`, { method: 'POST' }); await room.disconnect(); }
    catch (e) { alert((e as Error).message); }
    finally { setEnding(false); }
  };
  const hangUp = <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 9c-4 0-7.7 1.2-10.3 3.4a1 1 0 000 1.5l2.2 2.3a1 1 0 001.3.1l2.8-2a1 1 0 00.4-.8v-2.1a12 12 0 017.2 0v2.1a1 1 0 00.4.8l2.8 2a1 1 0 001.3-.1l2.2-2.3a1 1 0 000-1.5C19.700 10.200 16 9 12 9z" /></svg>;
  const [now, setNow] = useState('');
  useEffect(() => {
    const tick = () => setNow(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    tick();
    const i = setInterval(tick, 10_000);
    return () => clearInterval(i);
  }, []);
  const round = 'grid size-11 shrink-0 place-items-center rounded-full sm:size-12';
  const calm = 'bg-white/10 text-white hover:bg-white/20';
  const red = 'bg-[#d93a2b] text-white hover:brightness-110';
  const lit = 'bg-[#7fa8e3] text-[#111214] hover:brightness-110';
  const item = 'block w-full rounded-lg px-3 py-2 text-start text-sm font-semibold hover:bg-white/10';
  const chip = 'rounded-full px-3 py-1.5 text-sm font-semibold';
  return (
    <div className="relative bg-[#111214] px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      {/* What needs attention floats above the bar */}
      <div className="pointer-events-none absolute inset-x-0 bottom-full z-30 mb-2 flex flex-wrap items-center justify-center gap-2 px-3 [&>*]:pointer-events-auto">
        {hands.length > 0 && <span className={`${chip} bg-clay text-white`}>✋ {hands.map((p) => p.name?.split(' ')[0]).join(', ')}</span>}
        {monitor && <span className={`${chip} bg-[#2a2c31]`}>👁 {t('Monitoring quietly')}</span>}
        {/* On wide screens this is in the bar itself, so it never covers the whiteboard tools */}
        {recNote && <span className={`${chip} bg-[#2a2c31] lg:hidden`}>{recNote}</span>}
        {recError && <button onClick={() => classRecorder.dismissError()} title={t('Dismiss')} className="max-w-[360px] rounded-[10px] bg-[#b3402a] px-3 py-1.5 text-start text-sm font-semibold text-white">{recError}</button>}
        {note && <span role="alert" className={`${chip} bg-[#2a2c31] text-[#f08a7a]`}>{note}</span>}
        {host && recording === 'on' && !participants.some((p) => p.isMicrophoneEnabled) && (
          <button onClick={() => void setMic(true)} className="min-h-10 animate-pulse rounded-full bg-[#b3402a] px-4 text-sm font-bold text-white">{t('No sound is being recorded. Turn mic on')}</button>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 lg:grid lg:grid-cols-[1fr_auto_1fr]">
        <div className="hidden min-w-0 items-center gap-3 text-[15px] font-semibold lg:flex">
          <span className="font-mono">{now}</span><span className="h-4 w-px bg-white/25" />
          <span className="truncate">{title}</span>
          {recording !== 'idle' && <span className="shrink-0 text-sm text-[#f08a7a]">● {paused ? t('Paused') : t('Recording')}</span>}
          {recNote && <span role="status" className="min-w-0 shrink-[0.5] truncate text-sm text-white/70">{recNote}</span>}
        </div>
        <div className="flex items-center justify-center gap-2 sm:gap-3">
          {!monitor && (
            <>
              <button aria-pressed={isMicrophoneEnabled} aria-label={isMicrophoneEnabled ? t('Mic on') : t('Mic off')} title={isMicrophoneEnabled ? t('Mic on') : t('Mic off')} className={`${round} ${isMicrophoneEnabled ? calm : red}`} onClick={() => void localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled).then(() => setNote('')).catch(fail('microphone'))}>
                <Mic off={!isMicrophoneEnabled} big />
              </button>
              <button aria-pressed={isCameraEnabled} aria-label={isCameraEnabled ? t('Camera on') : t('Camera off')} title={isCameraEnabled ? t('Camera on') : t('Camera off')} className={`${round} ${isCameraEnabled ? calm : red}`} onClick={() => void localParticipant.setCameraEnabled(!isCameraEnabled).then(() => setNote('')).catch(fail('camera'))}>
                <Cam off={!isCameraEnabled} big />
              </button>
              {canShare && (
                <button aria-pressed={isScreenShareEnabled} aria-label={isScreenShareEnabled ? t('Stop share') : t('Share')} title={isScreenShareEnabled ? t('Stop share') : t('Share')} className={`${round} ${isScreenShareEnabled ? lit : calm}`} onClick={() => void localParticipant.setScreenShareEnabled(!isScreenShareEnabled, { audio: true }).catch(() => null)}>
                  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M12 20v-4M8 20h8M12 12V8m0 0l-3 3m3-3l3 3" /></svg>
                </button>
              )}
              {!host && (
                <button aria-pressed={hand} aria-label={hand ? t('Lower hand') : t('Raise hand')} title={hand ? t('Lower hand') : t('Raise hand')} className={`${round} ${hand ? lit : calm}`} onClick={async () => { await localParticipant.setAttributes({ hand: hand ? '' : 'up' }); setHand(!hand); }}>
                  <span className="text-xl leading-6" aria-hidden>✋</span>
                </button>
              )}
            </>
          )}
          <div ref={more} className="relative">
            <button aria-expanded={menu} aria-label={t('More options')} title={t('More options')} onClick={() => setMenu(!menu)} className={`${round} ${calm}`}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="12" cy="5" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="12" cy="19" r="2" /></svg>
            </button>
            {/* Always in the page, so the class can put its own choices into it */}
            <div className={`absolute bottom-full left-1/2 z-40 mb-3 max-h-[70vh] w-72 -translate-x-1/2 overflow-y-auto rounded-xl bg-[#1d1f23] p-2 shadow-xl ring-1 ring-white/15 ${menu ? '' : 'hidden'}`}>
              <div ref={menuRef} />
              {host && (
                <>
                  <div className="my-1 h-px bg-white/10" />
                  {recording === 'idle' && <button className={item} onClick={() => { setMenu(false); void startRecording(); }}>● {t('Start recording')}</button>}
                  {recording === 'starting' && <p className="px-3 py-2 text-sm">{t('Starting…')}</p>}
                  {recording === 'on' && <button className={item} onClick={() => { setMenu(false); void classRecorder.stop(); }}>■ {t('Stop and save this part')}</button>}
                  {recording === 'on' && <button className={item} onClick={() => { if (paused) classRecorder.resume(); else classRecorder.pause(); setMenu(false); }}>{paused ? `▶ ${t('Resume recording')}` : `⏸ ${t('Pause recording')}`}</button>}
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-white/10">
                    <input type="checkbox" checked={students} onChange={() => classRecorder.setStudents(!students)} className="size-4 accent-[#4f86d6]" />
                    {t("Include the students' voices")}
                  </label>
                  <p className="px-3 pb-1 text-xs text-white/50">{t('Pausing leaves that part out of the recording. Stopping saves it as the next part (Part 1, Part 2…); you can start another right after. Your browser asks to share this tab each time: choose Allow.')}</p>
                  <div className="my-1 h-px bg-white/10" />
                  <button className={`${item} text-[#f08a7a]`}
                    onClick={async () => {
                      if (!confirm(t('End the class for everyone? Nobody but a host can come back in.'))) return;
                      await endClass();
                    }}>
                    {t('End class')}
                  </button>
                </>
              )}
            </div>
          </div>
          {host ? (
            // A host who only leaves keeps the class open for everyone, so say which one it is
            <div ref={outRef} className="relative">
              <button aria-expanded={out} aria-label={t('Leave or end the class')} title={t('Leave or end the class')} onClick={() => setOut(!out)} className="grid h-11 w-16 place-items-center rounded-full bg-[#d93a2b] text-white hover:brightness-110 sm:h-12 sm:w-[72px]">{hangUp}</button>
              {out && (
                <div className="absolute end-0 bottom-full z-40 mb-3 w-72 max-w-[calc(100vw-1.5rem)] rounded-xl bg-[#1d1f23] p-2 shadow-xl ring-1 ring-white/15">
                  <button disabled={ending} onClick={() => void endClass()} className="block w-full rounded-lg bg-[#d93a2b] px-3 py-2.5 text-start text-white hover:brightness-110 disabled:opacity-60">
                    <span className="block text-sm font-bold">{t('End class for everyone')}</span>
                    <span className="block text-xs text-white/85">{t('The class is over. Students can no longer join.')}</span>
                  </button>
                  <button disabled={ending} onClick={() => void room.disconnect()} className="mt-1 block w-full rounded-lg px-3 py-2.5 text-start hover:bg-white/10 disabled:opacity-60">
                    <span className="block text-sm font-semibold">{t('Just leave')}</span>
                    <span className="block text-xs text-white/60">{t('The class stays open and students can still join.')}</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <DisconnectButton aria-label={t('Leave')} title={t('Leave')} className="!grid !h-11 !w-16 !place-items-center !rounded-full !bg-[#d93a2b] !p-0 !text-white hover:!brightness-110 sm:!h-12 sm:!w-[72px]">{hangUp}</DisconnectButton>
          )}
        </div>
        <div ref={endRef} className="flex items-center justify-end gap-1 sm:gap-2" />
      </div>
    </div>
  );
}
