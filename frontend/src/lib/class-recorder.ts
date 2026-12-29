'use client';
import { api } from '@/lib/api';
import { uploadRecording } from '@/lib/upload-recording';

/**
 * Records a live class in the host's own browser, so LiveKit's paid recorder is not needed.
 * Picture: the classroom, shared from this tab. Sound: a mix built from the class's audio tracks, so the
 * "Include the students' voices" choice still works. The video is saved in pieces on this computer while it
 * records (a crash loses almost nothing), then uploaded and attached to the session when the class ends.
 */
export type RecState = 'idle' | 'starting' | 'on' | 'paused';
/** uploading: parts still on their way to the server; saved: the label of the part that just arrived ("Part 2"), empty again a few seconds later */
export type RecSnapshot = { state: RecState; students: boolean; error: string; sessionId: string; uploading: number; saved: string };
type Src = { id: string; track: MediaStreamTrack; host: boolean };

// ---- pieces kept on this computer until the upload has worked ----
let dbp: Promise<IDBDatabase> | null = null;
const open = () => (dbp ??= new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open('codiq-recordings', 1);
  r.onupgradeneeded = () => { r.result.createObjectStore('chunks', { autoIncrement: true }).createIndex('sessionId', 'sessionId'); };
  r.onsuccess = () => res(r.result);
  r.onerror = () => { dbp = null; rej(r.error); };
}));
const done = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
type Size = 'main' | 'small';
async function keep(sessionId: string, take: string, size: Size, blob: Blob, mime: string) {
  try { (await open()).transaction('chunks', 'readwrite').objectStore('chunks').add({ sessionId, take, size, blob, mime }); } catch { /* storage full or blocked: the recording still goes on in memory */ }
}
async function stored(sessionId: string) {
  try { return await done((await open()).transaction('chunks').objectStore('chunks').index('sessionId').getAll(sessionId)) as { take: string; size?: Size; blob: Blob; mime: string }[]; } catch { return []; }
}
async function forget(sessionId: string, take?: string) {
  try {
    const store = (await open()).transaction('chunks', 'readwrite').objectStore('chunks');
    await new Promise<void>((res, rej) => {
      const req = store.index('sessionId').openCursor(sessionId);
      req.onsuccess = () => { const c = req.result; if (!c) return res(); if (!take || c.value.take === take) c.delete(); c.continue(); };
      req.onerror = () => rej(req.error);
    });
  } catch { /* nothing to clean */ }
}
/** Size in bytes of earlier recordings of this class that never reached the server, or 0. */
export async function pendingRecording(sessionId: string) {
  return (await stored(sessionId)).reduce((n, c) => n + c.blob.size, 0);
}
export const discardPending = (sessionId: string) => forget(sessionId);

/** Uploads the full recording, then its smaller copy next to it (the player lists both), then makes it the class's next part. */
type Progress = (sent: number, total: number) => void;
async function upload(sessionId: string, take: string, main: Blob, small: Blob | null, mime: string, onProgress?: Progress) {
  const type = mime.split(';')[0] || 'video/webm';
  const mp4 = type.includes('mp4');
  const name = `class-${sessionId.slice(0, 8)}`;
  const all = main.size + (small && mp4 ? small.size : 0);
  // The full file's key is remembered: if the small copy or the last step fails, a retry doesn't send it again
  const sentKey = `codiq-upload-done:${sessionId}:${take}:${main.size}`;
  let key = localStorage.getItem(sentKey);
  if (!key) {
    key = await uploadRecording(new File([main], `${name}.${mp4 ? 'mp4' : 'webm'}`, { type }), {}, `${sessionId}:${take}:main`, (n) => onProgress?.(n, all));
    try { localStorage.setItem(sentKey, key); } catch { /* only costs a second upload */ }
  }
  // The smaller copy is a bonus: if it fails the class is still saved at the main size
  if (small && mp4) await uploadRecording(new File([small], `${name}.480p.mp4`, { type }), { rendition: 480, baseKey: key }, `${sessionId}:${take}:small`, (n) => onProgress?.(main.size + n, all)).catch(() => null);
  const { label } = await api<{ label: string | null }>(`/live/${sessionId}/recording/attach`, { method: 'POST', json: { key } });
  localStorage.removeItem(sentKey);
  return label;
}

/** Uploads what earlier, interrupted recordings left on this computer, one part after the other. */
export async function savePending(sessionId: string, onProgress?: Progress) {
  const rows = await stored(sessionId);
  for (const take of [...new Set(rows.map((r) => r.take))].sort()) {
    const mine = rows.filter((r) => r.take === take);
    const mainRows = mine.filter((r) => (r.size ?? 'main') === 'main'), smallRows = mine.filter((r) => r.size === 'small');
    await upload(sessionId, take, new Blob(mainRows.map((r) => r.blob), { type: mine[0].mime }), smallRows.length ? new Blob(smallRows.map((r) => r.blob), { type: mine[0].mime }) : null, mine[0].mime, onProgress);
    await forget(sessionId, take);
  }
}

const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

class ClassRecorder {
  private snap: RecSnapshot = { state: 'idle', students: true, error: '', sessionId: '', uploading: 0, saved: '' };
  private take = '';
  private savedTimer?: number;
  private queue: Promise<unknown> = Promise.resolve();
  private listeners = new Set<() => void>();
  private recs: { rec: MediaRecorder; size: Size; chunks: Blob[] }[] = [];
  private pump?: number;
  private source?: HTMLVideoElement;
  private display?: MediaStream;
  private ctx?: AudioContext;
  private dest?: MediaStreamAudioDestinationNode;
  private nodes = new Map<string, { track: MediaStreamTrack; src: MediaStreamAudioSourceNode; gain: GainNode; host: boolean }>();
  private list: Src[] = [];
  private mime = '';

  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = () => this.snap;
  private set(p: Partial<RecSnapshot>) { this.snap = { ...this.snap, ...p }; this.listeners.forEach((l) => l()); }
  get active() { return this.snap.state === 'on' || this.snap.state === 'paused' || this.snap.state === 'starting'; }
  get busy() { return this.active || this.snap.uploading > 0; }

  /** Tells the recorder which voices exist right now (called whenever the class's audio tracks change). */
  setSources(list: Src[]) { this.list = list; this.sync(); }
  setStudents(students: boolean) { this.set({ students }); this.sync(); }

  private sync() {
    if (!this.ctx || !this.dest) return;
    const ids = new Set(this.list.map((s) => s.id));
    for (const [id, n] of this.nodes) if (!ids.has(id)) { n.src.disconnect(); n.gain.disconnect(); this.nodes.delete(id); }
    for (const s of this.list) {
      let n = this.nodes.get(s.id);
      if (n && n.track !== s.track) { n.src.disconnect(); n.gain.disconnect(); this.nodes.delete(s.id); n = undefined; }
      if (!n) {
        const gain = this.ctx.createGain();
        const src = this.ctx.createMediaStreamSource(new MediaStream([s.track]));
        src.connect(gain); gain.connect(this.dest);
        n = { track: s.track, src, gain, host: s.host }; this.nodes.set(s.id, n);
      }
      n.host = s.host;
      n.gain.gain.value = s.host || this.snap.students ? 1 : 0;
    }
  }

  async start(sessionId: string, stage: Element | null) {
    if (this.busy) return;
    this.set({ state: 'starting', error: '', sessionId });
    try {
      if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) throw new Error('This browser cannot record the class. Use Chrome or Edge on a computer.');
      this.take = String(Date.now());
      // "Share this tab": the host presses Allow once. Cropping to the classroom leaves the top bar and the dock out of the video.
      const display = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 20 }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include', surfaceSwitching: 'exclude' } as DisplayMediaStreamOptions);
      const video = display.getVideoTracks()[0];
      try {
        const CropTarget = (window as unknown as { CropTarget?: { fromElement(e: Element): Promise<unknown> } }).CropTarget;
        if (CropTarget && stage && 'cropTo' in video) await (video as unknown as { cropTo(t: unknown): Promise<void> }).cropTo(await CropTarget.fromElement(stage));
      } catch { /* another tab or window was picked, or cropping is missing: record what was shared */ }
      this.display = display;
      this.ctx = new AudioContext();
      void this.ctx.resume();
      this.dest = this.ctx.createMediaStreamDestination();
      this.sync();
      this.mime = TYPES.find((t) => MediaRecorder.isTypeSupported(t)) ?? '';
      const audio = this.dest.stream.getAudioTracks();
      // Full recording at 720p at most, plus a 480p copy for slow connections (only where the player can list sizes: MP4)
      const targets: { size: Size; track: MediaStreamTrack; bps: number }[] = [];
      if (this.mime.includes('mp4')) {
        const src = document.createElement('video');
        src.muted = true; src.playsInline = true; src.srcObject = new MediaStream([video]);
        await src.play().catch(() => null);
        if (!src.videoWidth) await new Promise<void>((res) => { src.onloadedmetadata = () => res(); setTimeout(res, 2000); });
        this.source = src;
        const W = src.videoWidth || 1280, H = src.videoHeight || 720;
        const canvases: { c: HTMLCanvasElement }[] = [];
        const scaled = (h: number) => {
          const c = document.createElement('canvas');
          c.height = Math.round(h / 2) * 2; c.width = Math.round((W * h) / H / 2) * 2;
          canvases.push({ c });
          return c.captureStream(15).getVideoTracks()[0];
        };
        targets.push(H > 720 ? { size: 'main', track: scaled(720), bps: 1_200_000 } : { size: 'main', track: video, bps: 1_200_000 });
        if (H > 520) targets.push({ size: 'small', track: scaled(480), bps: 600_000 });
        if (canvases.length) this.pump = window.setInterval(() => {
          const vw = src.videoWidth, vh = src.videoHeight;
          if (!vw) return;
          for (const { c } of canvases) {
            const g = c.getContext('2d'); if (!g) continue;
            const k = Math.min(c.width / vw, c.height / vh), dw = vw * k, dh = vh * k;
            g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
            g.drawImage(src, (c.width - dw) / 2, (c.height - dh) / 2, dw, dh);
          }
        }, 1000 / 15);
      } else targets.push({ size: 'main', track: video, bps: 1_500_000 });
      const take = this.take;
      this.recs = targets.map((t) => {
        const rec = new MediaRecorder(new MediaStream([t.track, ...audio]), { ...(this.mime ? { mimeType: this.mime } : {}), videoBitsPerSecond: t.bps, audioBitsPerSecond: 96_000 });
        this.mime = rec.mimeType || this.mime;
        const item = { rec, size: t.size, chunks: [] as Blob[] };
        rec.ondataavailable = (e) => { if (e.data.size) { item.chunks.push(e.data); void keep(sessionId, take, item.size, e.data, this.mime); } };
        return item;
      });
      // "Stop sharing" in the browser's own bar ends the recording and saves it
      video.onended = () => { if (this.active) void this.stop(); };
      this.recs.forEach((r) => r.rec.start(5000));
      this.set({ state: 'on' });
    } catch (e) {
      this.cleanup();
      const name = (e as Error).name;
      this.set({ state: 'idle', error: name === 'NotAllowedError' ? 'Recording needs your permission to share this tab. Press Start recording and choose Allow.' : (e as Error).message });
    }
  }

  dismissError() { this.set({ error: '' }); }
  pause() { if (this.recs.length && this.recs.every((r) => r.rec.state === 'recording')) { this.recs.forEach((r) => r.rec.pause()); this.set({ state: 'paused' }); } }
  resume() { if (this.recs.length && this.recs.every((r) => r.rec.state === 'paused')) { this.recs.forEach((r) => r.rec.resume()); this.set({ state: 'on' }); } }

  private cleanup() {
    this.display?.getTracks().forEach((t) => t.stop());
    for (const n of this.nodes.values()) { n.src.disconnect(); n.gain.disconnect(); }
    this.nodes.clear();
    void this.ctx?.close().catch(() => null);
    if (this.pump) clearInterval(this.pump);
    if (this.source) this.source.srcObject = null;
    this.pump = undefined; this.source = undefined;
    this.display = undefined; this.ctx = undefined; this.dest = undefined; this.recs = [];
  }

  /** Ends this part: it is queued for upload in the background and a new part can start right away. */
  async stop() {
    const recs = this.recs;
    if (!recs.length || !this.active) return;
    const { sessionId } = this.snap;
    const take = this.take, mime = this.mime;
    await Promise.all(recs.map(({ rec }) => new Promise<void>((res) => { rec.onstop = () => res(); if (rec.state !== 'inactive') rec.stop(); else res(); })));
    this.cleanup();
    this.set({ state: 'idle', uploading: this.snap.uploading + 1 });
    const blobOf = (size: Size) => { const r = recs.find((x) => x.size === size); return r ? new Blob(r.chunks, { type: mime }) : null; };
    this.queue = this.queue.then(async () => {
      try {
        const label = await upload(sessionId, take, blobOf('main')!, blobOf('small'), mime);
        await forget(sessionId, take);
        this.set({ saved: label ?? this.snap.saved });
        // Good news does not need to stay: it would sit on top of the class
        window.clearTimeout(this.savedTimer);
        this.savedTimer = window.setTimeout(() => this.set({ saved: '' }), 6000);
      } catch (e) {
        this.set({ error: `A part could not be uploaded (${(e as Error).message}). It is saved on this computer: open this class again and press Save recording.` });
      } finally { this.set({ uploading: this.snap.uploading - 1 }); }
    });
  }

  /** Ends the part in progress and waits until everything is on the server (when the class ends or the host leaves). */
  async finish() { await this.stop(); await this.queue; }
}

export const classRecorder = new ClassRecorder();
