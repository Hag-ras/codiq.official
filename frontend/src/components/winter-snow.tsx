'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { WinterGame } from './winter-game';

/** Last day with snow (Cairo time, YYYY-MM-DD). From the next day the site looks as before. Change it only here. */
const LAST_SNOW_DAY = '2027-03-20';

// The recording stays clean, and nothing should distract from a live class or an exam
const NO_SNOW = ['/record', '/live', '/exam'];
const COUNT = 36;
const PHONE_COUNT = 18;
// Every seventh flake is a tiny piece of code
const GLYPHS = [';', '{}', '</>', '❄', '()', '*'];

// Over the last two weeks winter winds down: fewer flakes and shallower snow, then nothing
const THAW_DAYS = 14;

/** 1 in mid winter, smaller as it thaws, 0 once it is over. */
function season() {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const left = (Date.parse(LAST_SNOW_DAY) - Date.parse(today)) / 86_400_000;
  return left < 0 ? 0 : Math.max(0.25, Math.min(1, left / THAW_DAYS));
}

const between = (min: number, max: number) => min + Math.random() * (max - min);

function makeFlake(_: unknown, i: number) {
  const near = Math.random() ** 1.5; // 0 is far away, 1 is right in front; most are far
  const duration = 24 - near * 15 + between(-2, 2); // near flakes fall faster
  const sway = between(2.5, 5);
  return {
    glyph: i % 7 === 3 ? GLYPHS[Math.floor(i / 7) % GLYPHS.length] : '',
    left: `${between(0, 100)}%`,
    size: 3 + near * 7,
    opacity: 0.35 + near * 0.5,
    duration: `${duration}s`,
    delay: `${-between(0, duration)}s`, // negative, so the sky is already full on arrival
    drift: `${between(1, 5) + near * 6}vw`, // one shared breeze, felt more up close
    sway: `${6 + near * 18}px`,
    swayTime: `${sway}s`,
    swayDelay: `${-between(0, sway)}s`,
  };
}

const KEYFRAMES =
  '@keyframes snow-fall { from { transform: translate3d(0, -12px, 0); } to { transform: translate3d(var(--drift), calc(100vh + 12px), 0); } }' +
  '@keyframes snow-sway { from { transform: translateX(calc(var(--sway) * -1)) rotate(-25deg); } to { transform: translateX(var(--sway)) rotate(25deg); } }';

/** Light seasonal snow over the whole site (plain CSS animation), plus a snow game for mouse users. Never catches clicks. */
export function WinterSnow() {
  const path = usePathname();
  const [flakes, setFlakes] = useState<ReturnType<typeof makeFlake>[]>([]);
  const [strength, setStrength] = useState(0);
  // Decided in the browser, so no new deploy is needed when winter ends
  useEffect(() => {
    const s = season();
    setStrength(s);
    setFlakes((now) => (!s ? [] : now.length ? now : Array.from({ length: COUNT }, makeFlake)));
  }, [path]);

  if (!flakes.length || NO_SNOW.some((p) => path === p || path.startsWith(p + '/'))) return null;
  return (
    // Above page content and dialogs (z-50), below the scroll bar (z-60) and the full-window video (z-100)
    <div data-snow dir="ltr" aria-hidden className="pointer-events-none fixed inset-0 z-[55] overflow-hidden text-[#7d9cc9] motion-reduce:hidden print:hidden dark:text-[#e6eefb]">
      <style>{KEYFRAMES}</style>
      <WinterGame strength={strength} />
      {flakes.slice(0, Math.round(COUNT * strength)).map((f, i) => (
        // Outer element falls, inner one flutters: transforms only, so the browser does it cheaply
        <span key={i} className={`absolute top-0 ${i >= Math.round(PHONE_COUNT * strength) ? 'max-sm:hidden' : ''}`} style={{ left: f.left, opacity: f.opacity, animation: `snow-fall ${f.duration} linear ${f.delay} infinite`, ['--drift' as string]: f.drift }}>
          <span
            className={`block ${f.glyph ? 'font-mono text-[13px] leading-none font-bold' : 'rounded-full bg-[radial-gradient(circle,currentColor_40%,transparent_72%)]'}`}
            style={{ width: f.glyph ? undefined : f.size, height: f.glyph ? undefined : f.size, animation: `snow-sway ${f.swayTime} ease-in-out ${f.swayDelay} infinite alternate`, ['--sway' as string]: f.sway }}
          >
            {f.glyph}
          </span>
        </span>
      ))}
    </div>
  );
}
