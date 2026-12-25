'use client';
import { useEffect, useRef, useState } from 'react';
import { useLang } from './i18n-provider';

/** The hat is worn from 1 December to 7 January (Egyptian Christmas), Cairo time. Decided in the browser, so no deploy is needed to take it off. */
function christmas() {
  const [month, day] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', month: '2-digit', day: '2-digit' }).format(new Date()).split(/\D/).map(Number);
  return month === 12 || (month === 1 && day! <= 7);
}

/** The hoopoe flies in once when the page opens and lands where it is placed. A tap makes it hop. */
export function Hodhod({ className = '' }: { className?: string }) {
  const [src, setSrc] = useState('');
  const [hops, setHops] = useState(0);
  const lang = useLang();
  useEffect(() => setSrc(`/hodhod-fly${christmas() ? '-xmas' : ''}.svg`), []);
  return (
    <div aria-hidden onClick={() => setHops((n) => n + 1)} className={`aspect-square cursor-pointer ${className}`}>
      {src && (
        <>
          <span className="hodhod-puff">{Array.from({ length: 8 }, (_, i) => <i key={i} style={{ '--x': `${(i - 3.5) * 18}px`, '--y': `${-12 - (i % 3) * 10}px` } as React.CSSProperties} />)}</span>
          <span className="hodhod-bubble">{lang === 'ar' ? 'أهلاً! 👋' : 'Hello! 👋'}</span>
        </>
      )}
      {src && (
        <div className="hodhod-flight size-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img key={hops} src={src} alt="" className={`size-full ${hops ? 'hodhod-hop' : 'hodhod-idle'}`} />
        </div>
      )}
    </div>
  );
}

/** A second hoopoe that rises into view, thinking, when the visitor scrolls down to it. */
export function HodhodPeek({ className = '' }: { className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [src, setSrc] = useState('');
  useEffect(() => {
    setSrc(`/hodhod-think${christmas() ? '-xmas' : ''}.svg`);
    const io = new IntersectionObserver(([e]) => setSeen(e!.isIntersecting), { threshold: 0.6 });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} aria-hidden className={`pointer-events-none aspect-square overflow-hidden ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" className={`size-full transition-transform duration-700 ease-[cubic-bezier(.3,1.5,.5,1)] motion-reduce:transition-none ${seen ? 'translate-y-0' : 'translate-y-full motion-reduce:translate-y-0'}`} />}
    </div>
  );
}
