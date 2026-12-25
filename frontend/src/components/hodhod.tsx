'use client';
import { useEffect, useRef, useState } from 'react';
import { useLang } from './i18n-provider';

/** The hat is worn from 1 December to 7 January (Egyptian Christmas), Cairo time. Decided in the browser, so no deploy is needed to take it off. */
function christmas() {
  const [month, day] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', month: '2-digit', day: '2-digit' }).format(new Date()).split(/\D/).map(Number);
  return month === 12 || (month === 1 && day! <= 7);
}

/** A little jump when clicked or tapped, the same for both birds. */
function hop(e: React.MouseEvent<HTMLElement>) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  e.currentTarget.querySelector('img')?.animate([{ translate: '0 0' }, { translate: '0 -28px' }, { translate: '0 0' }], { duration: 500, easing: 'ease-in-out' });
}

/** What the hoopoe says on each page, in a short speech bubble. */
const LINES = {
  home: { en: 'Ready to write your first code?', ar: 'جاهز تكتب أول كود؟' },
  quiz: { en: 'Find your level!', ar: 'يلا نعرف مستواك!' },
  about: { en: 'Nice to meet you!', ar: 'اتشرفت بيك!' },
  track: { en: 'See what you’ll learn', ar: 'شوف هتتعلم إيه' },
};

/** The hoopoe flies in once when the page opens and lands where it is placed. A tap makes it hop. */
export function Hodhod({ className = '', say }: { className?: string; say: keyof typeof LINES }) {
  const [src, setSrc] = useState('');
  const lang = useLang();
  useEffect(() => setSrc(`/hodhod-fly${christmas() ? '-xmas' : ''}.svg`), []);
  return (
    <div aria-hidden onClick={hop} className={`aspect-square cursor-pointer ${className}`}>
      {src && (
        <>
          <span className="hodhod-puff">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ '--x': `${(i - 3.5) * 18}px`, '--y': `${-12 - (i % 3) * 10}px` } as React.CSSProperties} />)}</span>
          <span className="hodhod-bubble">{LINES[say][lang === 'ar' ? 'ar' : 'en']}</span>
        </>
      )}
      {src && (
        <div className="hodhod-flight size-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt="" className="size-full hodhod-idle" />
        </div>
      )}
    </div>
  );
}

/** A second hoopoe that rises into view, thinking, when the visitor scrolls down to it. */
export function HodhodPeek({ className = '', after }: { className?: string; after?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [src, setSrc] = useState('');
  useEffect(() => {
    setSrc(`/hodhod-think${christmas() ? '-xmas' : ''}.svg`);
    // It comes last: only once the visitor has really scrolled to the cards (`after`), and never while the first bird is still landing.
    const target = (after && document.querySelector(after)) || ref.current!;
    const born = Date.now();
    let timer = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e!.isIntersecting) return;
      io.disconnect();
      timer = window.setTimeout(() => setSeen(true), Math.max(900, 4200 - (Date.now() - born)));
    }, { rootMargin: '0px 0px -35% 0px' });
    io.observe(target);
    return () => { io.disconnect(); clearTimeout(timer); };
  }, [after]);
  return (
    // clipped at the bottom only, so it can rise from nowhere and still jump above its box
    <div ref={ref} aria-hidden onClick={hop} className={`aspect-square [clip-path:inset(-50%_-50%_0_-50%)] ${seen ? 'cursor-pointer' : 'pointer-events-none'} ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" className={`size-full transition-transform duration-700 ease-[cubic-bezier(.3,1.5,.5,1)] motion-reduce:transition-none ${seen ? 'translate-y-0' : 'translate-y-full motion-reduce:translate-y-0'}`} />}
    </div>
  );
}
