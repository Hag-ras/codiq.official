'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { useT } from '@/components/i18n-provider';
import { Watermark } from '@/components/watermark';

export type Quality = { label: string; url: string };

const SPEEDS = [0.75, 1, 1.25, 1.5, 1.75, 2];
const fmt = (s: number) => {
  s = Number.isFinite(s) ? Math.max(0, Math.floor(s)) : 0;
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(r).padStart(2, '0')}`;
};
const Icon = ({ d, size = 22 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d={d} /></svg>;
const PLAY = 'M8 5v14l11-7z';
const PAUSE = 'M6 5h4v14H6zM14 5h4v14h-4z';
const REPLAY = 'M12 5V2L7 6.5 12 11V8a5 5 0 1 1-5 5H5a7 7 0 1 0 7-8z';
const VOL = 'M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 8v8a4.5 4.5 0 0 0 2.5-4z';
const MUTE = 'M3 9v6h4l5 5V4L7 9zm13.6 3 2.4-2.4-1.4-1.4-2.4 2.4-2.4-2.4-1.4 1.4 2.4 2.4-2.4 2.4 1.4 1.4 2.4-2.4 2.4 2.4 1.4-1.4z';
const FULL = 'M5 5h5v2H7v3H5zm9 0h5v5h-2V7h-3zM5 14h2v3h3v2H5zm12 0h2v5h-5v-2h3z';
const BACK = 'M11 5V1L6 6l5 5V7a6 6 0 1 1-6 6H3a8 8 0 1 0 8-8z';
const FWD = 'M13 5V1l5 5-5 5V7a6 6 0 1 0 6 6h2a8 8 0 1 1-8-8z';
const PIP = 'M3 5h18v14H3zm2 2v10h14V7zm6 4h7v5h-7z';
const GEAR = 'M19.4 13a7.6 7.6 0 000-2l2.1-1.6-2-3.5-2.5 1a7.5 7.5 0 00-1.7-1L15 3.2h-4l-.4 2.7a7.5 7.5 0 00-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 000 2l-2.1 1.6 2 3.5 2.5-1a7.5 7.5 0 001.7 1l.4 2.7h4l.4-2.7a7.5 7.5 0 001.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 110-7 3.5 3.5 0 010 7z';

const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private window */ } },
};
/** "Auto": the largest size the connection and the screen can make use of. */
function suggest(list: Quality[]) {
  const c = (navigator as Navigator & { connection?: { downlink?: number; saveData?: boolean } }).connection;
  const screenH = Math.min(window.screen.height, window.screen.width) * (window.devicePixelRatio || 1);
  const byNet = c?.saveData ? 360 : !c?.downlink ? 720 : c.downlink < 1.5 ? 360 : c.downlink < 3 ? 480 : c.downlink < 7 ? 720 : 1080;
  const cap = Math.min(byNet, screenH <= 500 ? 480 : screenH <= 900 ? 720 : 1080);
  const sizes = list.map((q) => ({ q, h: parseInt(q.label, 10) })).sort((a, b) => b.h - a.h);
  return (sizes.find((s) => s.h <= cap) ?? sizes[sizes.length - 1]).q;
}

/**
 * The Codiq video player for class recordings and uploaded videos: play, skip, seek with preview time,
 * volume, speed, quality (when the recording exists in several sizes), picture in picture, full screen
 * and keyboard shortcuts. Changing quality keeps the place, the speed and whether it was playing.
 */
export function VideoPlayer({ src, qualities = [], title, startAt = 0, watermark, onExpired, onPlay, onTime, onPause, onEnded }: {
  src: string; qualities?: Quality[]; title?: string; startAt?: number;
  /** Shown moving over the picture. Also turns off picture in picture and the phone's own full screen, which would leave it behind. */
  watermark?: string;
  /** Video links are short-lived: asks the page for new ones, and playback carries on from the same place */
  onExpired?: () => void;
  onPlay?: () => void; onTime?: (v: HTMLVideoElement) => void; onPause?: (v: HTMLVideoElement) => void; onEnded?: (v: HTMLVideoElement) => void;
}) {
  const t = useT();
  const wrap = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [choice, setChoice] = useState('auto');
  const [auto, setAuto] = useState<Quality | null>(null);
  const [playing, setPlaying] = useState(false);
  const [started, setStarted] = useState(false);
  const [ended, setEnded] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [menu, setMenu] = useState<'speed' | 'quality' | null>(null);
  const [idle, setIdle] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [pip, setPip] = useState(false);
  /** Height of the picture that is loaded: names the only quality when there are no smaller copies */
  const [height, setHeight] = useState(0);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Where to continue once the next file has loaded */
  const keep = useRef<{ at: number; play: boolean }>({ at: startAt > 5 ? startAt : 0, play: false });

  /** Full screen made by the page itself, for phones that can only full-screen the bare video */
  const [big, setBig] = useState(false);
  const wantsPlay = useRef(false);
  const renewed = useRef(0);

  const hasQualities = qualities.length > 1;
  useEffect(() => { setPip(!!document.pictureInPictureEnabled); setChoice(store.get('codiq-quality') ?? 'auto'); const v = Number(store.get('codiq-volume') ?? 1); if (v >= 0 && v <= 1) setVolume(v); }, []);
  useEffect(() => { if (hasQualities) setAuto(suggest(qualities)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [hasQualities]);
  const picked = hasQualities ? qualities.find((q) => q.label === choice) ?? auto : null;
  const url = hasQualities ? picked?.url : src;

  // The file may have loaded before this page became interactive, so the load events never reached us
  useEffect(() => { setFailed(false); }, [url]);
  useEffect(() => { const v = video.current; if (v && v.readyState >= 1) { setDur(v.duration); setHeight(v.videoHeight); setWaiting(false); } }, [url]);

  const pickQuality = (label: string) => {
    const v = video.current;
    const next = label === 'auto' ? suggest(qualities) : qualities.find((q) => q.label === label);
    if (v && next && next.url !== url) keep.current = { at: v.currentTime, play: !v.paused };
    if (label === 'auto' && next) setAuto(next);
    setChoice(label); store.set('codiq-quality', label); setMenu(null); setFailed(false);
  };
  const pickSpeed = (r: number) => { if (video.current) video.current.playbackRate = r; setSpeed(r); setMenu(null); };
  const toggle = useCallback(() => { const v = video.current; if (!v) return; if (v.paused || v.ended) void v.play().catch(() => null); else v.pause(); }, []);
  const seekTo = (s: number) => { const v = video.current; if (!v || !Number.isFinite(v.duration)) return; v.currentTime = Math.min(Math.max(0, s), v.duration); setTime(v.currentTime); setEnded(false); };
  const seekBy = (d: number) => seekTo((video.current?.currentTime ?? 0) + d);
  const setVol = (n: number) => { const v = video.current; const x = Math.min(1, Math.max(0, n)); if (v) { v.volume = x; v.muted = x === 0; } setVolume(x); setMuted(x === 0); store.set('codiq-volume', String(x)); };
  const toggleMute = () => { const v = video.current; if (!v) return; v.muted = !v.muted; if (!v.muted && v.volume === 0) setVol(0.6); setMuted(v.muted); };
  const toggleFull = () => {
    const el = wrap.current, v = video.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (document.fullscreenElement) void document.exitFullscreen();
    else if (el?.requestFullscreen) void el.requestFullscreen().catch(() => null);
    else if (watermark) setBig((b) => !b); // iPhone: its own full screen would drop the watermark
    else v?.webkitEnterFullscreen?.(); // iPhone
  };
  const togglePip = () => { if (document.pictureInPictureElement) void document.exitPictureInPicture(); else void video.current?.requestPictureInPicture().catch(() => null); };

  const wake = () => { setIdle(false); clearTimeout(idleTimer.current); idleTimer.current = setTimeout(() => setIdle(true), 2800); };
  useEffect(() => () => clearTimeout(idleTimer.current), []);

  const onKey = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'k') toggle();
    else if (k === 'arrowleft') seekBy(-5);
    else if (k === 'arrowright') seekBy(5);
    else if (k === 'j') seekBy(-10);
    else if (k === 'l') seekBy(10);
    else if (k === 'arrowup') setVol(volume + 0.1);
    else if (k === 'arrowdown') setVol(volume - 0.1);
    else if (k === 'f') toggleFull();
    else if (k === 'm') toggleMute();
    else if (k === 'escape') { setMenu(null); setBig(false); }
    else return;
    e.preventDefault(); wake();
  };

  const showBar = !playing || !idle || !!menu;
  const pct = dur ? (time / dur) * 100 : 0;
  const btn = 'grid h-10 min-w-10 shrink-0 place-items-center rounded-xl transition hover:bg-white/15';
  const pop = 'absolute end-0 bottom-full z-20 mb-2 flex min-w-36 flex-col rounded-xl border border-white/10 bg-[#16171b]/95 p-1 shadow-2xl backdrop-blur';
  const option = (on: boolean) => cx('flex items-center justify-between gap-4 rounded-lg px-3 py-2 text-start text-sm font-semibold hover:bg-white/10', on && 'text-[#7fa8e3]');
  const only = height ? `${height}p` : '';
  /** Shown beside the gear: the size that is playing, nothing until it is known */
  const playingSize = !hasQualities ? only : choice !== 'auto' && qualities.some((q) => q.label === choice) ? choice : auto?.label ?? '';

  return (
    // never taller than the window, so the controls stay in view on wide pages
    <div className="mx-auto w-full max-w-[max(560px,calc((100dvh-320px)*16/9))] rounded-[22px] bg-gradient-to-br from-[#4f86d6]/70 via-white/10 to-[#c96a42]/60 p-[2px] shadow-[0_30px_60px_-30px_rgba(79,134,214,.45)]">
      <div ref={wrap} onContextMenu={(e) => e.preventDefault()} dir="ltr" tabIndex={0} role="region" aria-label={title ? `${t('Video player')}: ${title}` : t('Video player')} onKeyDown={onKey} onMouseMove={wake} onTouchStart={wake} onMouseLeave={() => { if (playing) setIdle(true); }}
        className={cx('relative aspect-video w-full overflow-hidden rounded-[20px] bg-[#0b0c0e] text-white outline-none select-none focus-visible:ring-2 focus-visible:ring-[#7fa8e3] [&:fullscreen]:aspect-auto [&:fullscreen]:h-dvh [&:fullscreen]:rounded-none', playing && idle && !menu && 'cursor-none', big && '!fixed inset-0 z-[100] !aspect-auto !h-dvh !rounded-none')}>
        {url && <video ref={video} src={url} playsInline preload="metadata" className="size-full object-contain" controlsList="nodownload noremoteplayback" disableRemotePlayback disablePictureInPicture={!!watermark}
          onLoadStart={() => setWaiting(true)}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget, k = keep.current;
            setDur(v.duration); setHeight(v.videoHeight); v.playbackRate = speed; v.volume = volume; v.muted = muted;
            if (k.at > 0 && k.at < v.duration - (k.play ? 0.5 : 10)) v.currentTime = k.at;
            if (k.play) void v.play().catch(() => null);
            keep.current = { at: 0, play: false };
          }}
          onLoadedData={() => setWaiting(false)} onCanPlay={() => setWaiting(false)} onWaiting={() => setWaiting(true)} onPlaying={() => setWaiting(false)} onSeeked={() => setWaiting(false)}
          onPlay={() => { wantsPlay.current = true; setPlaying(true); setStarted(true); setEnded(false); wake(); onPlay?.(); }}
          onPause={(e) => { if (!e.currentTarget.error) wantsPlay.current = false; setPlaying(false); if (!e.currentTarget.ended) onPause?.(e.currentTarget); }}
          onTimeUpdate={(e) => { setTime(e.currentTarget.currentTime); onTime?.(e.currentTarget); }}
          onProgress={(e) => { const b = e.currentTarget.buffered; if (b.length && e.currentTarget.duration) setBuffered(b.end(b.length - 1) / e.currentTarget.duration); }}
          onEnded={(e) => { setPlaying(false); setEnded(true); onEnded?.(e.currentTarget); }}
          onError={(e) => {
            // Most likely the link ran out: get a new one once, and only give up if that fails straight away too
            if (onExpired && Date.now() - renewed.current > 30_000) {
              renewed.current = Date.now();
              keep.current = { at: e.currentTarget.currentTime || time || keep.current.at, play: wantsPlay.current };
              setWaiting(true); onExpired();
            } else { setFailed(true); setWaiting(false); }
          }} />}
        {watermark && <Watermark text={watermark} />}

        <button type="button" tabIndex={-1} aria-label={playing ? t('Pause') : t('Play')} onClick={() => { if (menu) setMenu(null); else toggle(); }} onDoubleClick={toggleFull} className="absolute inset-0 cursor-[inherit]" />

        {waiting && !failed && <div className="pointer-events-none absolute inset-0 grid place-items-center"><div className="size-12 animate-spin rounded-full border-2 border-white/20 border-t-[#7fa8e3]" /></div>}
        {failed && <div className="absolute inset-0 grid place-content-center gap-3 bg-[#0b0c0e] p-6 text-center">
          <p className="text-white/80">{t('The video could not be played. The link may have expired.')}</p>
          <button className="mx-auto rounded-xl bg-[#2b62b3] px-4 py-2 text-sm font-bold" onClick={() => window.location.reload()}>{t('Reload')}</button>
        </div>}

        {!playing && !waiting && !failed && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <button type="button" aria-label={ended ? t('Watch again') : t('Play')} onClick={toggle} className="pointer-events-auto grid size-20 place-items-center rounded-3xl bg-[#2b62b3] shadow-[0_0_40px_rgba(79,134,214,.6)] transition hover:scale-105">
              <Icon d={ended ? REPLAY : PLAY} size={38} />
            </button>
          </div>
        )}

        <div className={cx('absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-3 pt-10 pb-2 transition-opacity duration-300 sm:px-4 sm:pb-3', showBar ? 'opacity-100' : 'pointer-events-none opacity-0')}>
          <div className="group/seek relative mb-1 flex h-5 items-center"
            onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))); }} onPointerLeave={() => setHover(null)}>
            <div className="absolute inset-x-0 h-1.5 overflow-hidden rounded-full bg-white/20 transition-[height] group-hover/seek:h-2">
              <div className="absolute inset-y-0 start-0 bg-white/30" style={{ width: `${buffered * 100}%` }} />
              <div className="absolute inset-y-0 start-0 bg-gradient-to-r from-[#2b62b3] to-[#7fa8e3]" style={{ width: `${pct}%` }} />
            </div>
            {/* the block cursor of the Codiq logo is the handle */}
            <div className="pointer-events-none absolute h-4 w-2 -translate-x-1/2 rounded-[2px] bg-[#7fa8e3] shadow-lg" style={{ left: `${pct}%` }} />
            {hover !== null && dur > 0 && <span className="pointer-events-none absolute bottom-full mb-1 -translate-x-1/2 rounded-md bg-black/90 px-2 py-0.5 font-mono text-xs" style={{ left: `${Math.min(95, Math.max(5, hover * 100))}%` }}>{fmt(hover * dur)}</span>}
            <input type="range" aria-label={t('Seek')} aria-valuetext={`${fmt(time)} / ${fmt(dur)}`} min={0} max={dur || 0} step={0.1} value={Math.min(time, dur || 0)} onChange={(e) => seekTo(Number(e.target.value))} className="absolute inset-0 size-full cursor-pointer opacity-0" />
          </div>

          <div className="flex items-center gap-0.5 sm:gap-1">
            <button className={btn} aria-label={playing ? t('Pause') : t('Play')} onClick={toggle}><Icon d={ended ? REPLAY : playing ? PAUSE : PLAY} size={26} /></button>
            <button className={cx(btn, 'hidden sm:grid')} aria-label={t('Back 10 seconds')} title="J" onClick={() => seekBy(-10)}><Icon d={BACK} /></button>
            <button className={cx(btn, 'hidden sm:grid')} aria-label={t('Forward 10 seconds')} title="L" onClick={() => seekBy(10)}><Icon d={FWD} /></button>
            <div className="group/vol flex items-center">
              <button className={btn} aria-label={muted ? t('Unmute') : t('Mute')} title="M" onClick={toggleMute}><Icon d={muted ? MUTE : VOL} /></button>
              <input type="range" aria-label={t('Volume')} min={0} max={1} step={0.05} value={muted ? 0 : volume} onChange={(e) => setVol(Number(e.target.value))}
                className="hidden h-1 w-0 cursor-pointer accent-[#7fa8e3] opacity-0 transition-all group-hover/vol:w-20 group-hover/vol:opacity-100 focus:w-20 focus:opacity-100 sm:block" />
            </div>
            <span className="ms-1 font-mono text-xs whitespace-nowrap text-white/85 sm:text-sm">{fmt(time)} <span className="text-white/45">/ {fmt(dur)}</span></span>
            <span className="min-w-0 flex-1" />
            <div className="relative">
              <button className={cx(btn, 'px-2 font-mono text-sm font-bold')} aria-label={t('Playback speed')} aria-expanded={menu === 'speed'} onClick={() => setMenu(menu === 'speed' ? null : 'speed')}>{speed}×</button>
              {menu === 'speed' && <div className={pop} role="menu">{SPEEDS.map((r) => <button key={r} role="menuitemradio" aria-checked={speed === r} className={option(speed === r)} onClick={() => pickSpeed(r)}>{r}× {speed === r && '✓'}</button>)}</div>}
            </div>
            <div className="relative">
              <button className="flex h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2 font-mono text-xs font-bold whitespace-nowrap transition hover:bg-white/15" aria-label={`${t('Quality')} ${playingSize}`} title={t('Quality')} aria-expanded={menu === 'quality'} onClick={() => setMenu(menu === 'quality' ? null : 'quality')}><Icon d={GEAR} />{playingSize && <span>{playingSize}</span>}</button>
              {menu === 'quality' && <div className={pop} role="menu">
                <span className="px-3 py-1 text-xs text-white/50">{t('Quality')}</span>
                {hasQualities ? <>
                  {qualities.map((q) => <button key={q.label} role="menuitemradio" aria-checked={choice === q.label} className={option(choice === q.label)} onClick={() => pickQuality(q.label)}><span>{q.label}{parseInt(q.label, 10) >= 720 && <sup className="ms-1 text-[10px] text-[#7fa8e3]">HD</sup>}</span>{choice === q.label && '✓'}</button>)}
                  <button role="menuitemradio" aria-checked={choice === 'auto'} className={option(choice === 'auto')} onClick={() => pickQuality('auto')}>{t('Auto')} {choice === 'auto' && '✓'}</button>
                </> : <>
                  <button role="menuitemradio" aria-checked className={option(true)} onClick={() => setMenu(null)}><span>{only || t('Original')}{height >= 720 && <sup className="ms-1 text-[10px] text-[#7fa8e3]">HD</sup>}</span>✓</button>
                  <p className="max-w-48 px-3 py-2 text-xs leading-5 text-white/55">{t('This video was saved in one quality only.')}</p>
                </>}
              </div>}
            </div>
            {pip && !watermark && <button className={cx(btn, 'hidden sm:grid')} aria-label={t('Picture in picture')} onClick={togglePip}><Icon d={PIP} /></button>}
            <button className={btn} aria-label={t('Full screen')} title="F" onClick={toggleFull}><Icon d={FULL} /></button>
          </div>
        </div>
        {title && !started && !failed && <div className="pointer-events-none absolute top-3 left-4 max-w-[80%] truncate rounded-lg bg-black/60 px-3 py-1 font-mono text-sm font-bold">{title}</div>}
      </div>
    </div>
  );
}
