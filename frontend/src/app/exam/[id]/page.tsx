'use client';
import { use, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { Button, Card, Empty, Logo, cx } from '@/components/ui';
import { useT } from '@/components/i18n-provider';
import type { Me } from '@/lib/types';
import type { StudentExam } from '@/lib/exams';

type Question = { id: string; kind: 'MCQ' | 'WRITTEN'; text: string; marks: number; options?: string[]; hint?: string };
type Answers = Record<string, number | string | null>;
type Paper = { submitted: false; clientKey: string; remainingMs: number; violationCount: number; maxViolations: number; title: string; subject: string; questions: Question[]; answers: Answers };
type State = { submitted: boolean; reason: string | null; violationCount: number; remainingMs: number };
type Phase = 'intro' | 'running' | 'done' | 'moved';

const HEARTBEAT_MS = 15_000;
const fsSupported = () => typeof document !== 'undefined' && !!document.documentElement.requestFullscreen && document.fullscreenEnabled;
/** Never waits more than a moment: some in-app browsers leave the request unanswered. */
const goFullscreen = () => (fsSupported() && !document.fullscreenElement
  ? Promise.race([document.documentElement.requestFullscreen().catch(() => null), new Promise((ok) => setTimeout(ok, 1500))])
  : Promise.resolve(null));
const clock = (ms: number) => {
  const s = Math.ceil(ms / 1000), h = Math.floor(s / 3600);
  return `${h ? `${h}:` : ''}${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

/*
 * The protected exam page. Everything here can deter and record, not guarantee: the rules that really hold
 * (the timer, one attempt, answers kept off the device, shuffling, grading) are enforced by the API.
 */
export default function ExamPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const t = useT();
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api<Me>('/auth/me') });
  const { data: exams, error: listError } = useQuery({ queryKey: ['my-exams', id], queryFn: () => api<StudentExam[]>('/exams'), staleTime: 0, gcTime: 0, refetchOnWindowFocus: false });
  const info = exams?.find((e) => e.id === id);

  const [phase, setPhase] = useState<Phase>('intro');
  const [paper, setPaper] = useState<Paper | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [left, setLeft] = useState(0);
  const [violations, setViolations] = useState(0);
  const [away, setAway] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [hints, setHints] = useState<Set<string>>(new Set());
  const [unsaved, setUnsaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [endReason, setEndReason] = useState<string | null>(null);

  const running = useRef(false);
  const leaving = useRef(false);
  const key = useRef('');
  const endsAt = useRef(0);
  const pending = useRef<Answers>({});
  const events = useRef<string[]>([]);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const debounce = useRef<ReturnType<typeof setTimeout>>(undefined);

  const finish = useCallback((reason: string | null) => {
    running.current = false;
    setEndReason(reason);
    setPhase('done');
    sessionStorage.removeItem(`exam-key-${id}`);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => null);
  }, [id]);

  const apply = useCallback((s: State) => {
    setViolations(s.violationCount);
    endsAt.current = performance.now() + s.remainingMs;
    if (s.submitted) finish(s.reason);
  }, [finish]);

  const failed = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 409) { running.current = false; setPhase('moved'); return; }
    setUnsaved(true);
  }, []);

  /** Sends queued violations, then unsaved answers. Calls run one at a time; whatever fails is sent again. */
  const sync = useCallback((submit = false) => {
    const run = async () => {
      if (!running.current) return;
      try {
        while (events.current.length && running.current) {
          apply(await api<State>(`/exams/${id}/events`, { method: 'POST', json: { clientKey: key.current, kind: events.current[0] }, keepalive: true }));
          events.current.shift();
        }
        if (!running.current) return;
        const sending = { ...pending.current };
        const state = await api<State>(`/exams/${id}/${submit ? 'submit' : 'answers'}`, { method: submit ? 'POST' : 'PUT', json: { clientKey: key.current, answers: sending } });
        for (const [q, v] of Object.entries(sending)) if (pending.current[q] === v) delete pending.current[q];
        setUnsaved(false);
        apply(state);
      } catch (e) {
        failed(e);
      }
    };
    return (chain.current = chain.current.then(run));
  }, [id, apply, failed]);

  const report = useCallback((kind: string) => {
    if (!running.current || leaving.current) return;
    events.current.push(kind);
    void sync();
  }, [sync]);

  async function start() {
    setBusy(true);
    setError('');
    const full = goFullscreen(); // must be asked for directly from the click
    try {
      const saved = sessionStorage.getItem(`exam-key-${id}`) ?? undefined;
      const p = await api<Paper | { submitted: true; reason: string }>(`/exams/${id}/open`, { method: 'POST', json: { clientKey: saved } });
      await full;
      if (p.submitted) return finish(p.reason);
      key.current = p.clientKey;
      sessionStorage.setItem(`exam-key-${id}`, p.clientKey);
      endsAt.current = performance.now() + p.remainingMs;
      pending.current = {};
      events.current = [];
      setPaper(p);
      setAnswers(p.answers);
      setViolations(p.violationCount);
      setLeft(p.remainingMs);
      setAway(false);
      running.current = true;
      leaving.current = false;
      setPhase('running');
      const how = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
      // Coming back to a running exam by anything other than a refresh means the student had gone elsewhere
      if (saved && how === 'back_forward') report('FOCUS_LOST');
      if (!fsSupported()) report('NO_FULLSCREEN');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (phase !== 'running') return;
    const leftExam = (kind: string) => { if (!running.current || leaving.current) return; setAway(true); setConfirming(false); report(kind); };
    const onVisibility = () => document.visibilityState === 'hidden' && leftExam('TAB_HIDDEN');
    const onBlur = () => leftExam('FOCUS_LOST');
    const onFullscreen = () => !document.fullscreenElement && fsSupported() && leftExam('FULLSCREEN_EXIT');
    const block = (kind: string) => (e: Event) => { e.preventDefault(); report(kind); };
    const copy = block('COPY'), cut = block('CUT'), paste = block('PASTE'), menu = block('RIGHT_CLICK');
    const drag = (e: Event) => e.preventDefault();
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
      // PrintScreen usually only reports the key release; system tools may report nothing at all
      if (k === 'printscreen' || (e.metaKey && e.shiftKey && ['3', '4', '5', 's', '#', '$', '%'].includes(k))) {
        e.preventDefault(); setAway(true); report('SCREENSHOT_KEY'); void navigator.clipboard?.writeText('').catch(() => null);
      } else if (e.type === 'keydown' && mod && k === 'p') { e.preventDefault(); report('PRINT'); }
      else if (e.type === 'keydown' && ((mod && (k === 's' || k === 'u')) || k === 'f12')) e.preventDefault();
    };
    const onPrint = () => report('PRINT');
    const onHide = () => { leaving.current = true; };
    const onShow = () => { leaving.current = false; };
    // A refresh or close must not be recorded as "left the tab": the browser fires beforeunload first
    const onUnload = (e: BeforeUnloadEvent) => { leaving.current = true; e.preventDefault(); setTimeout(() => (leaving.current = false), 1000); };
    const on: [EventTarget, string, EventListener][] = [
      [document, 'visibilitychange', onVisibility], [window, 'blur', onBlur], [document, 'fullscreenchange', onFullscreen],
      [document, 'copy', copy], [document, 'cut', cut], [document, 'paste', paste], [document, 'contextmenu', menu],
      [document, 'dragstart', drag], [document, 'drop', drag], [window, 'keydown', onKey as EventListener], [window, 'keyup', onKey as EventListener],
      [window, 'beforeprint', onPrint], [window, 'beforeunload', onUnload as EventListener], [window, 'pagehide', onHide], [window, 'pageshow', onShow],
    ];
    on.forEach(([target, name, fn]) => target.addEventListener(name, fn));
    const tick = setInterval(() => {
      const ms = Math.max(0, endsAt.current - performance.now());
      setLeft(ms);
      if (ms === 0) void sync(true);
    }, 1000);
    const beat = setInterval(() => void sync(), HEARTBEAT_MS);
    return () => { on.forEach(([target, name, fn]) => target.removeEventListener(name, fn)); clearInterval(tick); clearInterval(beat); };
  }, [phase, report, sync]);

  // Moving to another page of the site while the exam runs (e.g. the Back button)
  useEffect(() => () => {
    if (!running.current) return;
    void api(`/exams/${id}/events`, { method: 'POST', json: { clientKey: key.current, kind: 'FOCUS_LOST' }, keepalive: true }).catch(() => null);
    running.current = false;
  }, [id]);

  function answer(q: string, v: number | string) {
    setAnswers((a) => ({ ...a, [q]: v }));
    pending.current[q] = v;
    clearTimeout(debounce.current);
    debounce.current = setTimeout(() => void sync(), 800);
  }

  const shell = (children: React.ReactNode) => (
    <main className="mx-auto w-full max-w-xl px-5 py-10">
      <div className="mb-6"><Logo /></div>
      {children}
    </main>
  );

  if (phase === 'done' || (phase === 'intro' && info?.attempt?.submittedAt)) {
    const reason = endReason ?? info?.attempt?.submitReason;
    return shell(
      <Card>
        <h1 className="font-mono text-xl font-bold">{t('Exam submitted')}</h1>
        <p className="mt-2 text-muted">{reason === 'TIME' ? t('Time ran out, so your saved answers were submitted.') : reason === 'VIOLATIONS' ? t('The exam was submitted automatically after too many violations.') : t('Your answers were received and marked.')}</p>
        <Link href={`/dashboard/exams/${id}`} className="mt-4 inline-block font-semibold underline">{t('See your result')}</Link>
      </Card>,
    );
  }
  if (phase === 'moved') {
    return shell(
      <Card>
        <p>{t('This exam was opened in another window. Continue there, or reload this page.')}</p>
        <Button className="mt-4" onClick={() => location.reload()}>{t('Reload')}</Button>
      </Card>,
    );
  }
  if (phase === 'intro') {
    if (listError) return shell(<Empty>{(listError as Error).message}</Empty>);
    if (!exams) return shell(<div className="h-60 animate-pulse rounded-(--radius-card) bg-black/5" />);
    if (!info) return shell(<Empty>{t('This exam is not assigned to you.')} <Link href="/dashboard/exams" className="font-semibold underline">{t('Back to your exams')}</Link></Empty>);
    return shell(
      <Card>
        <h1 className="font-mono text-xl font-bold">{info.title}</h1>
        <p className="text-muted">{info.subject}</p>
        <p className="mt-3">{t('Name')}: <b>{me?.name}</b></p>
        <p>{t('{q} questions · {m} marks · {d} minutes', { q: info.questions, m: info.marks, d: info.durationMin })}</p>
        <ul className="mt-4 flex list-disc flex-col gap-1.5 ps-5 text-[15px]">
          <li>{t('You have one attempt. The timer keeps running even if you refresh or close the page.')}</li>
          <li>{t('The exam opens in full screen. Do not switch tabs or apps, take screenshots, copy, paste or print.')}</li>
          <li>{t('Every violation is recorded for your teacher. After {n} violations the exam is submitted automatically.', { n: info.maxViolations })}</li>
          <li>{t('Turn off notifications and close other apps before you start.')}</li>
        </ul>
        {error && <p role="alert" className="mt-3 text-danger">{error}</p>}
        <div className="mt-5 flex flex-wrap items-center gap-4">
          <Button variant="accent" onClick={start} disabled={busy}>{info.attempt ? t('Continue the exam') : t('Start the exam')}</Button>
          {!info.attempt && <Link href="/dashboard/exams" className="font-semibold text-muted">{t('Not now')}</Link>}
        </div>
      </Card>,
    );
  }

  const p = paper!;
  const answered = p.questions.filter((q) => answers[q.id] !== undefined && answers[q.id] !== '').length;
  return (
    <div className="min-h-dvh w-full select-none [-webkit-touch-callout:none]">
      <style>{'@media print { body { display: none !important } }'}</style>
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-paper px-5 py-3">
        <div className="min-w-0"><div className="truncate font-semibold">{p.title}</div><div className="text-sm text-muted">{me?.name}</div></div>
        <div className="flex items-center gap-4">
          <span className="text-sm text-muted">{answered}/{p.questions.length}</span>
          <span className={cx('text-sm font-semibold', violations ? 'text-danger' : 'text-muted')} data-testid="violations">{t('Violations: {n} of {max}', { n: violations, max: p.maxViolations })}</span>
          <span role="timer" className={cx('font-mono text-xl font-bold tabular-nums', left < 5 * 60_000 && 'text-danger')}>{clock(left)}</span>
        </div>
      </header>
      {unsaved && <p role="alert" className="bg-[#f6ecd6] px-5 py-2 text-center text-sm text-[#7a5a17]">{t('Not saved yet: check your internet connection. We keep trying.')}</p>}
      {away ? (
        <div className="mx-auto max-w-md px-5 py-20 text-center">
          <h2 className="font-mono text-xl font-bold">{t('The questions are hidden')}</h2>
          <p className="mt-2 text-muted">{t('You left the exam. This was recorded, and the timer is still running.')}</p>
          <Button className="mt-5" onClick={() => { window.focus(); void goFullscreen().then(() => setAway(false)); }}>{t('Return to the exam')}</Button>
        </div>
      ) : (
        <main className="mx-auto max-w-2xl px-5 py-6">
          {p.questions.map((q, i) => (
            <section key={q.id}>
              {q.kind !== p.questions[i - 1]?.kind && <h2 className="mt-2 mb-3 font-mono text-lg font-bold">{t(q.kind === 'MCQ' ? 'Multiple choice' : 'Comprehension')}</h2>}
              <Card className="mb-4">
                <p dir="auto" className="font-semibold" id={`q-${q.id}`}>{i + 1}. {q.text} <span className="font-normal text-muted">[{q.marks}]</span></p>
                {q.hint && (
                  <div className="mt-2">
                    <button type="button" aria-expanded={hints.has(q.id)} onClick={() => setHints((h) => { const n = new Set(h); if (!n.delete(q.id)) n.add(q.id); return n; })}
                      className="min-h-11 rounded-[10px] border border-line px-3 text-sm font-semibold hover:border-ink">{hints.has(q.id) ? t('Hide hint') : t('Show hint')}</button>
                    {hints.has(q.id) && <p dir="auto" className="mt-2 rounded-[10px] bg-[#f6ecd6] px-3 py-2 text-[15px] text-[#7a5a17]">{q.hint}</p>}
                  </div>
                )}
                {q.kind === 'MCQ' ? (
                  <div role="radiogroup" aria-labelledby={`q-${q.id}`} className="mt-3 flex flex-col gap-2">
                    {q.options!.map((o, n) => (
                      <label key={n} className={cx('flex min-h-11 cursor-pointer items-center gap-3 rounded-[10px] border px-3 py-2', answers[q.id] === n ? 'border-ink bg-black/5' : 'border-line')}>
                        <input type="radio" name={q.id} checked={answers[q.id] === n} onChange={() => answer(q.id, n)} />
                        <span className="font-mono font-bold">{String.fromCharCode(65 + n)}</span><span dir="auto">{o}</span>
                      </label>
                    ))}
                  </div>
                ) : (
                  <textarea aria-labelledby={`q-${q.id}`} dir="auto" rows={4} maxLength={3000} spellCheck={false} autoComplete="off" autoCorrect="off" autoCapitalize="off" data-gramm="false"
                    value={(answers[q.id] as string) ?? ''} onChange={(e) => answer(q.id, e.target.value)} onBlur={() => void sync()}
                    className="mt-3 w-full select-text rounded-[10px] border border-[#d9d4ca] bg-white px-3 py-2.5 text-[15px] text-ink outline-none focus:border-ink" />
                )}
              </Card>
            </section>
          ))}
          {confirming ? (
            <Card className="mb-10">
              <p>{t('Submit now? You answered {a} of {n}. You cannot come back.', { a: answered, n: p.questions.length })}</p>
              <div className="mt-3 flex gap-3">
                <Button variant="accent" disabled={busy} onClick={() => { setBusy(true); void sync(true).then(() => setBusy(false)); }}>{t('Yes, submit')}</Button>
                <Button variant="secondary" onClick={() => setConfirming(false)}>{t('Keep working')}</Button>
              </div>
            </Card>
          ) : <Button className="mb-10" onClick={() => setConfirming(true)}>{t('Submit exam')}</Button>}
        </main>
      )}
    </div>
  );
}
