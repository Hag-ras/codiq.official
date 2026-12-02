'use client';
import { useEffect, useState } from 'react';

const SPOTS = [[6, 8], [58, 14], [30, 42], [8, 66], [55, 70], [34, 20], [62, 46], [18, 30]];

/** The viewer's own name and mobile over the video, moving every few seconds, so a shared recording shows who it came from. */
export function Watermark({ text }: { text: string }) {
  const [i, setI] = useState(0);
  useEffect(() => { const t = setInterval(() => setI((n) => (n + 1) % SPOTS.length), 9000); return () => clearInterval(t); }, []);
  const [left, top] = SPOTS[i];
  return (
    <div aria-hidden dir="ltr" className="pointer-events-none absolute z-10 max-w-[40%] truncate font-mono text-[clamp(11px,1.6vw,18px)] font-bold text-white/50 select-none [text-shadow:0_0_2px_#000,0_0_4px_#000]" style={{ left: `${left}%`, top: `${top}%` }}>
      {text}
    </div>
  );
}
