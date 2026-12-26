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

function hasVisit() {
  try { return !!sessionStorage.getItem(KEY); } catch { return false; }
}

/** Set once someone opens the admin area in this browser, so the team's own visits stop being counted. */
const TEAM = 'codiq-team';
/** How long a page has to stay on screen before the visit counts as engaged (not a bounce). */
const ENGAGED_MS = 10_000;
const PRIVATE = /^\/(dashboard|live|record|exam|checkout)(\/|$)/;

function optedOut() {
  const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
  // webdriver = an automated browser (test scripts, audits), not a person
  if (nav.doNotTrack === '1' || nav.globalPrivacyControl === true || nav.webdriver) return true;
  try { return localStorage.getItem(TEAM) === '1'; } catch { return false; }
}

function send(type: 'view' | 'signup' | 'engaged', path: string) {
  const id = visitId();
  if (!id || optedOut()) return;
  fetch('/api/track', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ visitId: id, type, path, referrer: document.referrer || undefined }) }).catch(() => null);
}

/** Counts public page views (cookie-free, no IP, honours Do Not Track) for the admin traffic report. */
export function SiteTracker() {
  const path = usePathname();
  useEffect(() => {
    if (path.startsWith('/dashboard/admin')) { try { localStorage.setItem(TEAM, '1'); } catch { /* storage blocked */ } }
    // Signed-in pages are never recorded. Getting to one (logging in, checking out) still means the visit did not bounce.
    if (PRIVATE.test(path)) { if (hasVisit()) send('engaged', '/app'); return; }
    send('view', path);
  }, [path]);
  // Someone who stays and reads one page has not bounced. Only time with the tab visible counts.
  useEffect(() => {
    let left = ENGAGED_MS;
    let since = 0;
    let timer = 0;
    const onVisibility = () => {
      clearTimeout(timer);
      if (document.visibilityState === 'visible') {
        since = Date.now();
        timer = window.setTimeout(() => { if (!PRIVATE.test(location.pathname)) send('engaged', location.pathname); document.removeEventListener('visibilitychange', onVisibility); }, left);
      } else if (since) { left -= Date.now() - since; since = 0; }
    };
    document.addEventListener('visibilitychange', onVisibility);
    onVisibility();
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisibility); };
  }, []);
  return null;
}

/** Call once an account has been created, so the report can show how many visits ended in a sign-up. */
export const trackSignup = () => send('signup', '/signup');
