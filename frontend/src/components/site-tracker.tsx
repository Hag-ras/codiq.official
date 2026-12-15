'use client';
import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const KEY = 'codiq-visit';

/** Random id for this browser tab's visit. Not stored in a cookie and not linked to any account. */
function visitId() {
  try {
    let id = sessionStorage.getItem(KEY);
    if (!id) { id = crypto.randomUUID().replace(/-/g, ''); sessionStorage.setItem(KEY, id); }
    return id;
  } catch { return null; }
}

const optedOut = () => typeof navigator !== 'undefined' && (navigator.doNotTrack === '1' || (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true);

function send(type: 'view' | 'signup', path: string) {
  const id = visitId();
  if (!id || optedOut()) return;
  fetch('/api/track', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ visitId: id, type, path, referrer: document.referrer || undefined }) }).catch(() => null);
}

/** Counts public page views (cookie-free, no IP, honours Do Not Track) for the admin traffic report. */
export function SiteTracker() {
  const path = usePathname();
  useEffect(() => { send('view', path); }, [path]);
  return null;
}

/** Call once an account has been created, so the report can show how many visits ended in a sign-up. */
export const trackSignup = () => send('signup', '/signup');
