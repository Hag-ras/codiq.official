import { api, ApiError } from '@/lib/api';

/**
 * Sends a recording to storage in 8 MB pieces. A piece that fails is tried again by itself, and an upload that was
 * interrupted (page closed, network lost) carries on from the pieces that already arrived.
 */
export const PART = 8 * 1024 * 1024;
const TRIES = 6;
type Extra = { rendition?: number; baseKey?: string };
type Saved = { key: string; uploadId: string };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** API calls ride out a sleeping or restarting server; a clear refusal (4xx) is not repeated. */
async function call<T>(path: string, json: unknown): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await api<T>(path, { method: 'POST', json }); } catch (e) {
      if (i >= TRIES || (e instanceof ApiError && e.status < 500 && e.status !== 429)) throw e;
      await wait(2000 * i);
    }
  }
}

/** What storage said, in words: the status and its error code, or that the connection dropped. */
async function sendPiece(url: string, piece: Blob) {
  let res: Response;
  // 5 minutes for 8 MB: only a stalled connection takes longer
  try { res = await fetch(url, { method: 'PUT', body: piece, signal: AbortSignal.timeout(300_000) }); } catch (e) {
    return (e as Error).name === 'TimeoutError' ? 'the connection stalled' : 'the connection dropped';
  }
  if (res.ok) return '';
  const code = /<Code>([^<]+)<\/Code>/.exec(await res.text().catch(() => ''))?.[1];
  return `storage answered ${res.status}${code ? ` ${code}` : ''}`;
}

/** `id` names this file on this computer, so a second attempt finds the first one's pieces. Returns the storage key. */
export async function uploadRecording(file: File, extra: Extra, id: string, onProgress?: (sent: number, total: number) => void): Promise<string> {
  const store = `codiq-upload:${id}:${file.size}`;
  const total = Math.ceil(file.size / PART);
  const sizeOf = (n: number) => Math.min(PART, file.size - (n - 1) * PART);
  let up: Saved | null = null;
  let have = new Set<number>();
  try {
    up = JSON.parse(localStorage.getItem(store) ?? 'null') as Saved | null;
    if (up) {
      const { parts } = await call<{ parts: { part: number; size: number }[] }>('/uploads/multipart/parts', up);
      have = new Set(parts.filter((p) => p.size === sizeOf(p.part)).map((p) => p.part));
    }
  } catch { up = null; }
  if (!up) {
    up = await call<Saved>('/uploads/multipart/start', { fileName: file.name, contentType: file.type, size: file.size, ...extra });
    try { localStorage.setItem(store, JSON.stringify(up)); } catch { /* no resume after a reload, the upload still works */ }
  }
  let sent = [...have].reduce((n, p) => n + sizeOf(p), 0);
  onProgress?.(sent, file.size);
  for (let n = 1; n <= total; n++) {
    if (have.has(n)) continue;
    const piece = file.slice((n - 1) * PART, n * PART);
    for (let i = 1; ; i++) {
      // A new link each time: an old one may have expired while the connection was down
      const { url } = await call<{ url: string }>('/uploads/multipart/part', { ...up, part: n, size: piece.size });
      const problem = await sendPiece(url, piece);
      if (!problem) break;
      if (i >= TRIES) throw new Error(`piece ${n} of ${total}: ${problem}`);
      await wait(Math.min(30_000, 2000 * 2 ** (i - 1)));
    }
    sent += piece.size;
    onProgress?.(sent, file.size);
  }
  const { key } = await call<{ key: string }>('/uploads/multipart/complete', { ...up, size: file.size });
  localStorage.removeItem(store);
  return key;
}
