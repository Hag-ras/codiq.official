'use client';
import { use, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, openSignedUrl, uploadFile } from '@/lib/api';
import { fmtDate, fmtSize } from '@/lib/format';
import { Badge, Button, ButtonLink, Card, Empty, Textarea, cx } from '@/components/ui';
import type { SessionDetail } from '@/lib/types';
import { YouTubePlayer } from '@/components/youtube-player';
import { VideoPlayer, type Quality } from '@/components/video-player';
import { useT } from '@/components/i18n-provider';
import { ClassRating } from '@/components/class-rating';

type Tab = 'video' | 'materials' | 'assignment' | 'quiz';

export default function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useT();
  const { data: s, error } = useQuery({ queryKey: ['session', id], queryFn: () => api<SessionDetail>(`/sessions/${id}`), staleTime: 0, refetchOnMount: 'always' });
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api<{ role: string; name: string; email: string; phone: string | null }>('/auth/me') });
  // Everyone but admins sees their own name over the video; wait to know who is watching before showing it
  const watermark = !me || me.role === 'ADMIN' ? undefined : `${me.name} · ${me.phone || me.email}`;
  const [tab, setTab] = useState<Tab>('video');
  const isStudent = me?.role === 'STUDENT';

  if (error) return <Empty>{(error as Error).message}</Empty>;
  if (!s) return <div className="h-60 animate-pulse rounded-xl bg-black/5" />;

  const tabs: [Tab, string][] = [
    ['video', s.type === 'LIVE' && (!s.hasRecording || s.isLiveNow) ? t('Live class') : t('Recording')],
    ...(s.trial ? [] : [['materials', `${t('Materials')} (${s.materials.length})`] as [Tab, string]]),
    ...(s.assignment ? [['assignment', t('Assignment')] as [Tab, string]] : []),
    ...(s.quiz ? [['quiz', t('Quiz')] as [Tab, string]] : []),
  ];

  return (
    <>
      <Link href={s.trial ? `/packages/${s.package.id}` : `/dashboard/sessions?course=${s.package.id}`} className="text-sm font-semibold text-muted hover:text-ink">← {s.package.name}</Link>
      {s.trial && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3">
          <p className="text-[15px]"><Badge tone="accent">{t('Free trial')}</Badge> <span className="ms-2">{t('This is the first session, free to try. The other sessions are locked until you enrol.')}{s.lockedCount ? ` (${s.lockedCount} ${t('locked')})` : ''}</span></p>
          <ButtonLink href={`/checkout/${s.package.id}`}>{t('Enrol to unlock everything')}</ButtonLink>
        </div>
      )}
      <h1 className="mt-2 font-mono text-[26px] font-bold tracking-[-0.03em]">{s.order}. {s.title}</h1>
      <p className="mt-1 text-[15px] text-muted">
        {s.type === 'LIVE' ? `${t('Live')} · ${fmtDate(s.startsAt, true)}` : t('Recorded')} · {s.durationMin} {t('min')}{s.instructor ? ` · ${s.instructor.name}` : ''}
      </p>

      {(me?.role === 'ADMIN' || me?.role === 'INSTRUCTOR') && (
        <Link href={me.role === 'ADMIN' ? `/dashboard/admin/sessions/${s.id}/edit` : `/dashboard/teach/sessions/${s.id}/edit`} className="mt-3 mr-2 inline-flex min-h-10 items-center rounded-[10px] border border-line bg-white px-4 text-[15px] font-semibold hover:border-ink">{t('Edit session content')}</Link>
      )}
      {me?.role === 'ADMIN' && (
        <Link href={`/dashboard/admin/sessions/${s.id}/views`} className="mt-3 mr-2 inline-flex min-h-10 items-center rounded-[10px] border border-line bg-white px-4 text-[15px] font-semibold hover:border-ink">{t('Views')}</Link>
      )}
      {s.type === 'LIVE' && ['ADMIN', 'ASSISTANT', 'INSTRUCTOR'].includes(me?.role ?? '') && (
        <Link href={`/dashboard/sessions/${s.id}/report`} className="mt-3 inline-flex min-h-10 items-center rounded-[10px] border border-line bg-white px-4 text-[15px] font-semibold hover:border-ink">{t('Attendance & engagement report')}</Link>
      )}

      <div className="mt-6 mb-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
        {tabs.map(([tk, label]) => (
          <button key={tk} onClick={() => setTab(tk)}
            className={cx('-mb-px min-h-11 shrink-0 border-b-2 px-3 text-[15px] font-semibold', tab === tk ? 'border-(--accent) text-ink' : 'border-transparent text-muted')}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'video' && <VideoTab s={s} ready={!!me} watermark={watermark} isStudent={isStudent} canMonitor={me?.role === 'ADMIN'} canEnd={me?.role === 'ADMIN' || me?.role === 'INSTRUCTOR'} />}
      {tab === 'video' && isStudent && s.hasRecording && !s.isLiveNow && <ClassRating sessionId={s.id} />}
      {tab === 'materials' && (s.materials.length ? (
        <ul className="overflow-hidden rounded-(--radius-card) border border-line bg-white">
          {s.materials.map((m) => (
            <li key={m.id} className="flex min-h-14 items-center justify-between gap-3 border-b border-line px-4 last:border-0">
              <span className="min-w-0"><span className="block truncate font-semibold">{m.name}</span><span className="text-sm text-muted">{fmtSize(m.sizeBytes)}</span></span>
              <Button variant="secondary" onClick={() => openSignedUrl(`/materials/${m.id}/download`)}>{t('Download')}</Button>
            </li>
          ))}
        </ul>
      ) : <Empty>{t('No materials for this session.')}</Empty>)}
      {tab === 'assignment' && s.assignment && <AssignmentTab s={s} isStudent={isStudent} />}
      {tab === 'quiz' && s.quiz && <QuizTab s={s} isStudent={isStudent} />}
    </>
  );
}

function VideoTab({ s, ready, watermark, isStudent, canMonitor, canEnd }: { s: SessionDetail; ready: boolean; watermark?: string; isStudent: boolean; canMonitor: boolean; canEnd: boolean }) {
  const t = useT();
  const qc = useQueryClient();
  // For a host who left without ending: closes the class from here, without going back in
  const [ending, setEnding] = useState(false);
  const endClass = async () => {
    if (!confirm(t('End the class for everyone? Nobody but a host can come back in.'))) return;
    setEnding(true);
    try { await api(`/live/${s.id}/end`, { method: 'POST' }); await Promise.all([qc.invalidateQueries({ queryKey: ['session', s.id] }), qc.invalidateQueries({ queryKey: ['sessions', 'mine'] }), qc.invalidateQueries({ queryKey: ['schedule'] })]); }
    catch (e) { alert((e as Error).message); }
    finally { setEnding(false); }
  };
  const endButton = canEnd && s.isLiveNow && s.startsAt && new Date(s.startsAt) <= new Date() && <Button variant="secondary" disabled={ending} onClick={() => void endClass()}>{t('End class')}</Button>;
  // The links expire after a few minutes. They are only replaced when the player asks, so playback is never reloaded for nothing.
  const [partId, setPartId] = useState('');
  const { data, refetch } = useQuery({ queryKey: ['recording', s.id, partId], gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, placeholderData: keepPreviousData, queryFn: () => api<{ url?: string; youtubeId?: string; qualities?: Quality[]; parts?: { id: string; label: string }[]; partId?: string }>(`/sessions/${s.id}/recording${partId ? `?part=${partId}` : ''}`), enabled: s.hasRecording, staleTime: Infinity });
  const lastSent = useRef(0);
  const counted = useRef('');
  /** Pressing play counts as a view, once per visit to the page (the server also merges visits close together) */
  const countView = () => {
    if (!isStudent || counted.current === s.id) return;
    counted.current = s.id;
    api(`/sessions/${s.id}/view`, { method: 'POST' }).catch(() => { counted.current = ''; });
  };
  const [checking, setChecking] = useState('');
  const checkRecording = async () => {
    setChecking('…');
    try { const r = await api<{ attached: boolean; found?: string[] }>(`/live/${s.id}/recording/sync`, { method: 'POST' }); if (r.attached) return window.location.reload(); setChecking(r.found?.length ? `LiveKit says: ${r.found.join(' | ')}` : t('LiveKit has no recording for this class. It was probably never started: press Record class during the class.')); }
    catch (e) { setChecking((e as Error).message); }
  };

  if (!s.hasRecording)
    return (
      <Card className="flex flex-col items-start gap-3">
        {s.isLiveNow ? <Badge tone="live">● {t('Live now')}</Badge> : <Badge>{fmtDate(s.startsAt, true)}</Badge>}
        <p className="text-[15px] text-[#4a4945]">
          {s.isLiveNow ? t('The class is running. Join with camera and mic, or just watch and chat.')
            : s.startsAt && new Date(s.startsAt) <= new Date() ? t('This class has finished. If it was recorded, the recording will appear here.')
            : t('The classroom opens 15 minutes before start. The recording will appear here after class.')}
        </p>
        {canMonitor && !s.isLiveNow && (
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => void checkRecording()} disabled={checking === '…'}>{t('Check for the recording')}</Button>
            {checking && checking !== '…' && <span className="text-sm text-muted">{checking}</span>}
          </div>
        )}
        {s.isLiveNow && (
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/live/${s.id}`} variant="accent">{t('Join class')}</ButtonLink>
            {canMonitor && <ButtonLink href={`/live/${s.id}?monitor=1`} variant="secondary">{t('Monitor quietly')}</ButtonLink>}
            {endButton}
          </div>
        )}
      </Card>
    );

  const report = (el: HTMLVideoElement, completed = false) => {
    if (!isStudent) return;
    const t = Math.floor(el.currentTime);
    if (!completed && t - lastSent.current < 15) return;
    lastSent.current = t;
    api(`/sessions/${s.id}/progress`, { method: 'POST', json: { watchedSeconds: t, positionSeconds: completed ? 0 : t, completed: completed || el.currentTime / el.duration > 0.9 } }).catch(() => null);
  };

  return (
    <div className={data?.url ? undefined : 'overflow-hidden rounded-[22px] bg-night'}>
      {/* A class that is still running can already have a saved part (the host stopped one, or left without ending): keep the way back in */}
      {s.isLiveNow && (
        <div className="mb-3 flex flex-wrap items-center gap-3 rounded-[14px] bg-paper p-4">
          <Badge tone="live">● {t('Live now')}</Badge>
          <span className="min-w-0 flex-1 text-[15px] text-[#4a4945]">{t('The class is still running.')}</span>
          <ButtonLink href={`/live/${s.id}`} variant="accent">{t('Join class')}</ButtonLink>
          {canMonitor && <ButtonLink href={`/live/${s.id}?monitor=1`} variant="secondary">{t('Monitor quietly')}</ButtonLink>}
          {endButton}
        </div>
      )}
      {data?.parts && data.parts.length > 1 && (
        <div role="tablist" aria-label={t('Parts of this class')} className="mb-3 flex flex-wrap gap-2">
          {data.parts.map((p) => (
            <button key={p.id} role="tab" aria-selected={p.id === data.partId} onClick={() => setPartId(p.id)}
              className={`min-h-10 rounded-full px-4 text-sm font-semibold ${p.id === data.partId ? 'bg-night text-white' : 'bg-paper text-ink hover:bg-line'}`}>{p.label}</button>
          ))}
        </div>
      )}
      {ready && data?.youtubeId ? (
        <YouTubePlayer videoId={data.youtubeId} watermark={watermark} startAt={isStudent ? s.resumeAt : 0} onPlay={countView} onProgress={(t, done, ended) => { api(`/sessions/${s.id}/progress`, { method: 'POST', json: { watchedSeconds: t, positionSeconds: ended ? 0 : t, completed: done } }).catch(() => null); }} />
      ) : ready && data?.url ? (
        <VideoPlayer key={`${s.id}-${data.partId ?? ''}`} watermark={watermark} onExpired={() => void refetch()} src={data.url} qualities={data.qualities} title={s.title} startAt={isStudent ? s.resumeAt : 0}
          onPlay={countView} onTime={(v) => report(v)} onPause={(v) => report(v)} onEnded={(v) => report(v, true)} />
      ) : (
        <div className="aspect-video w-full animate-pulse" />
      )}
    </div>
  );
}

function AssignmentTab({ s, isStudent }: { s: SessionDetail; isStudent: boolean }) {
  const t = useT();
  const a = s.assignment!;
  const sub = a.mySubmission;
  const qc = useQueryClient();
  const [text, setText] = useState(sub?.text ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  return (
    <div className="grid gap-5 md:grid-cols-[1.2fr_1fr]">
      <Card>
        <h2 className="text-lg font-bold">{a.title}</h2>
        <p className="mt-1 text-sm text-muted">{a.dueAt ? `${t('Due')} ${fmtDate(a.dueAt, true)}` : t('No deadline')} · {a.maxScore} {t('points')}</p>
        <p className="mt-4 text-[15px] leading-relaxed whitespace-pre-line text-[#4a4945]">{a.brief}</p>
      </Card>
      {isStudent && (
        <Card className="flex flex-col gap-4">
          {sub?.status === 'GRADED' ? (
            <>
              <div className="flex items-center justify-between"><h3 className="font-semibold">{t('Graded')}</h3><Badge tone="good">{sub.score}/{a.maxScore}</Badge></div>
              {sub.feedback && <p className="rounded-lg bg-paper p-3 text-[15px]">{sub.feedback}</p>}
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <h3 className="font-semibold">{t('Your answer')}</h3>
                {sub && <Badge tone="accent">{t('Submitted')} {fmtDate(sub.submittedAt)}</Badge>}
              </div>
              <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t('Write your answer or notes for your teacher')} />
              <input type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
              {sub?.fileName && !file && <p className="text-sm text-muted">{t('Attached')}: {sub.fileName}</p>}
              {error && <p className="text-sm text-danger">{error}</p>}
              <Button variant="accent" disabled={busy || (!text.trim() && !file && !sub?.fileName)}
                onClick={async () => {
                  setBusy(true); setError('');
                  try {
                    const up = file ? await uploadFile(file, 'submission') : null;
                    await api(`/sessions/${s.id}/submissions`, { method: 'POST', json: { text, ...(up ? { fileKey: up.key, fileName: up.name } : {}) } });
                    await qc.invalidateQueries({ queryKey: ['session', s.id] });
                    setFile(null);
                  } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
                }}>
                {busy ? t('Submitting…') : sub ? t('Resubmit') : t('Submit')}
              </Button>
            </>
          )}
        </Card>
      )}
    </div>
  );
}

function QuizTab({ s, isStudent }: { s: SessionDetail; isStudent: boolean }) {
  const t = useT();
  const q = s.quiz!;
  const qc = useQueryClient();
  const [answers, setAnswers] = useState<number[]>(() => q.lastAttempt?.answers ?? Array(q.questions.length).fill(-1));
  const [result, setResult] = useState<{ score: number; passed: boolean; correct: number[] } | null>(
    q.lastAttempt ? { score: q.lastAttempt.score, passed: q.lastAttempt.score >= q.passScore, correct: q.questions.map((x) => x.correctIndex ?? -1) } : null,
  );
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!isStudent) setResult({ score: 0, passed: true, correct: q.questions.map((x) => x.correctIndex ?? -1) }); }, [isStudent, q]);
  const locked = !!result;

  return (
    <div className="flex flex-col gap-4">
      {result && isStudent && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono text-3xl font-bold">{result.score}%</div>
            <div className="text-sm text-muted">{result.passed ? t('Passed') : t('Pass mark is {n}%', { n: q.passScore })}</div>
          </div>
          <Button variant="secondary" onClick={() => { setResult(null); setAnswers(Array(q.questions.length).fill(-1)); }}>{t('Try again')}</Button>
        </Card>
      )}
      {q.questions.map((question, qi) => (
        <Card key={question.id}>
          <p className="mb-3 font-semibold"><span className="mr-2 font-mono text-muted">{qi + 1}.</span>{question.text}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {question.options.map((o, oi) => {
              const picked = answers[qi] === oi;
              const right = locked && result!.correct[qi] === oi;
              const wrong = locked && picked && !right;
              return (
                <button key={oi} disabled={locked} onClick={() => setAnswers(answers.map((a, i) => (i === qi ? oi : a)))}
                  className={cx('flex min-h-12 items-center gap-3 rounded-xl border px-3 text-left text-[15px] transition',
                    right ? 'border-[#3d7a5a] bg-[#e1eee6]' : wrong ? 'border-danger bg-[#f7e1df]' : picked ? 'border-(--accent) bg-(--accent-soft)' : 'border-line hover:border-[#c9c3b8]')}>
                  <span className="font-mono text-sm text-muted">{'ABCDEF'[oi]}</span>{o}
                </button>
              );
            })}
          </div>
        </Card>
      ))}
      {isStudent && !locked && (
        <Button variant="accent" disabled={busy || answers.includes(-1)} className="self-start"
          onClick={async () => {
            setBusy(true);
            try {
              setResult(await api(`/sessions/${s.id}/quiz/attempts`, { method: 'POST', json: { answers } }));
              qc.invalidateQueries({ queryKey: ['sessions', 'mine'] });
            } finally { setBusy(false); }
          }}>
          {t('Submit quiz')}
        </Button>
      )}
    </div>
  );
}
