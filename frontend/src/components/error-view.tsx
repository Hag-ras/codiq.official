'use client';
import { useEffect } from 'react';

const RELOAD_KEY = 'codiq_reloaded_at';

/** After we deploy a new version, a tab opened before it asks for code files that no longer exist. A reload fixes it. */
const isStaleCode = (e: Error) => /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|module script/i.test(`${e.name} ${e.message}`);

/** Friendly replacement for Next.js's "Application error" screen. Reloads once by itself when the site was just updated. */
export function ErrorView({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const stale = isStaleCode(error);
  useEffect(() => {
    console.error(error);
    if (!stale) return;
    try {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);
      if (Date.now() - last > 30_000) { sessionStorage.setItem(RELOAD_KEY, String(Date.now())); window.location.reload(); }
    } catch { window.location.reload(); }
  }, [error, stale]);

  return (
    <main className="grid min-h-[70dvh] place-items-center px-4 py-16">
      <div className="w-full max-w-md text-center">
        <div className="font-mono text-2xl font-bold">codiq<span className="ms-0.5 inline-block h-[0.86em] w-[0.42em] translate-y-[0.12em] bg-clay" /></div>
        <h1 className="mt-6 font-mono text-xl font-bold">{stale ? 'We just updated Codiq' : 'Something went wrong'}</h1>
        <p className="mt-2 text-muted">{stale ? 'Reload the page to get the latest version.' : 'Sorry about that. Try again, and if it keeps happening, reload the page or go back home.'}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button onClick={() => (stale ? window.location.reload() : reset())} className="min-h-11 rounded-[10px] bg-ink px-5 font-semibold text-paper hover:opacity-90">{stale ? 'Reload' : 'Try again'}</button>
          <a href="/" className="inline-flex min-h-11 items-center rounded-[10px] border border-line px-5 font-semibold hover:border-ink">Go home</a>
        </div>
        {error.digest && <p className="mt-6 text-xs text-muted">Error code: {error.digest}</p>}
      </div>
    </main>
  );
}
