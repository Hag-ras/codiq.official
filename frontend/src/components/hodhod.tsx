'use client';
import { useEffect, useState } from 'react';

/** The hat is worn from 1 December to 7 January (Egyptian Christmas), Cairo time. Decided in the browser, so no deploy is needed to take it off. */
function christmas() {
  const [month, day] = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', month: '2-digit', day: '2-digit' }).format(new Date()).split(/\D/).map(Number);
  return month === 12 || (month === 1 && day! <= 7);
}

export function Hodhod({ pose, alt, size, className }: { pose: 'hello' | 'think'; alt: string; size: number; className?: string }) {
  const [hat, setHat] = useState(false);
  useEffect(() => setHat(christmas()), []);
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/hodhod-${pose}${hat ? '-xmas' : ''}.svg`} alt={alt} width={size} height={size} className={className} />;
}
