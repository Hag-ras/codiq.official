'use client';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { classRecorder, discardPending, pendingRecording, savePending } from '@/lib/class-recorder';
import { useT } from '@/components/i18n-provider';

/** Shown when an earlier recording of this class never reached the server (browser closed, network lost): save it now. */
export function PendingRecording({ sessionId, onSaved }: { sessionId: string; onSaved?: () => void }) {
  const t = useT();
  const rec = useSyncExternalStore(classRecorder.subscribe, classRecorder.getSnapshot, classRecorder.getSnapshot);
  const [bytes, setBytes] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [pct, setPct] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [busy]);
  useEffect(() => { void pendingRecording(sessionId).then(setBytes); }, [sessionId, rec.state, rec.uploading]);
  if (!bytes || rec.state !== 'idle' || rec.uploading > 0) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl bg-[#b3402a]/15 px-4 py-3 text-sm text-inherit ring-1 ring-[#b3402a]/40">
      <span className="min-w-0 flex-1">{t('A recording of this class was not saved yet')} ({Math.round(bytes / 1048576)} MB).</span>
      {err && <span className="basis-full text-[#f08a7a]">{err}</span>}
      <button disabled={busy} className="min-h-9 rounded-lg bg-[#4f86d6] px-3 font-semibold text-white disabled:opacity-60"
        onClick={async () => { setBusy(true); setErr(''); setPct(0); try { await savePending(sessionId, (sent, total) => setPct(Math.floor((sent / total) * 100))); setBytes(0); onSaved?.(); } catch (e) { setErr((e as Error).message); } setBusy(false); }}>
        {busy ? `${t('Saving…')} ${pct}%` : t('Save recording')}
      </button>
      <button disabled={busy} className="min-h-9 rounded-lg bg-white/10 px-3 font-semibold hover:bg-white/20"
        onClick={async () => { if (!confirm(t('Delete the unsaved recording from this computer?'))) return; await discardPending(sessionId); setBytes(0); }}>{t('Delete')}</button>
    </div>
  );
}
