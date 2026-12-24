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

const inWinter = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()) <= LAST_SNOW_DAY;

const between = (min: number, max: number) => min + Math.random() * (max - min);

function makeFlake() {
  const duration = between(12, 24);
  return {
    left: `${between(0, 100)}%`,
    size: between(3, 7),
    opacity: between(0.35, 0.7),
    duration: `${duration}s`,
    delay: `${-between(0, duration)}s`, // negative, so the sky is already full on arrival
    drift: `${between(-6, 6)}vw`,
  };
}

/** Light seasonal snow over the whole site (plain CSS animation), plus a snow game for mouse users. Never catches clicks. */
export function WinterSnow() {
  const path = usePathname();
  const [flakes, setFlakes] = useState<ReturnType<typeof makeFlake>[]>([]);
  // Decided in the browser, so no new deploy is needed when winter ends
  useEffect(() => {
    setFlakes((now) => (!inWinter() ? [] : now.length ? now : Array.from({ length: COUNT }, makeFlake)));
  }, [path]);

  if (!flakes.length || NO_SNOW.some((p) => path === p || path.startsWith(p + '/'))) return null;
  return (
    // Above page content and dialogs (z-50), below the scroll bar (z-60) and the full-window video (z-100)
    <div data-snow dir="ltr" aria-hidden className="pointer-events-none fixed inset-0 z-[55] overflow-hidden text-[#7d9cc9] motion-reduce:hidden print:hidden dark:text-[#e6eefb]">
      <style>{'@keyframes snow-fall { from { transform: translate3d(0, -10px, 0); } to { transform: translate3d(var(--drift), calc(100vh + 10px), 0); } }'}</style>
      <WinterGame />
      {flakes.map((f, i) => (
        <span
          key={i}
          className={`absolute top-0 rounded-full bg-current ${i >= PHONE_COUNT ? 'max-sm:hidden' : ''}`}
          style={{ left: f.left, width: f.size, height: f.size, opacity: f.opacity, animation: `snow-fall ${f.duration} linear ${f.delay} infinite`, ['--drift' as string]: f.drift }}
        />
      ))}
    </div>
  );
}
