'use client';
import { api, uploadFile } from '@/lib/api';

/**
 * Records a live class in the host's own browser, so LiveKit's paid recorder is not needed.
 * Picture: the classroom, shared from this tab. Sound: a mix built from the class's audio tracks, so the
 * "Include the students' voices" choice still works. The video is saved in pieces on this computer while it
 * records (a crash loses almost nothing), then uploaded and attached to the session when the class ends.
 */
export type RecState = 'idle' | 'starting' | 'on' | 'paused' | 'saving';
export type RecSnapshot = { state: RecState; students: boolean; error: string; sessionId: string };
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
async function keep(sessionId: string, blob: Blob, mime: string) {
  try { (await open()).transaction('chunks', 'readwrite').objectStore('chunks').add({ sessionId, blob, mime }); } catch { /* storage full or blocked: the recording still goes on in memory */ }
}
async function stored(sessionId: string) {
  try { return await done((await open()).transaction('chunks').objectStore('chunks').index('sessionId').getAll(sessionId)) as { blob: Blob; mime: string }[]; } catch { return []; }
}
async function forget(sessionId: string) {
  try {
    const store = (await open()).transaction('chunks', 'readwrite').objectStore('chunks');
    for (const k of await done(store.index('sessionId').getAllKeys(sessionId))) store.delete(k);
  } catch { /* nothing to clean */ }
}
/** Size in bytes of an earlier recording of this class that never reached the server, or 0. */
export async function pendingRecording(sessionId: string) {
  return (await stored(sessionId)).reduce((n, c) => n + c.blob.size, 0);
}
export const discardPending = forget;

async function upload(sessionId: string, blob: Blob, mime: string) {
  const base = mime.split(';')[0] || 'video/webm';
  const file = new File([blob], `class-${sessionId.slice(0, 8)}.${base.includes('mp4') ? 'mp4' : 'webm'}`, { type: base });
  const r = await uploadFile(file, 'recording');
  await api(`/live/${sessionId}/recording/attach`, { method: 'POST', json: { key: r.key } });
}

/** Uploads what an earlier, interrupted recording left on this computer. */
export async function savePending(sessionId: string) {
  const rows = await stored(sessionId);
  if (!rows.length) return;
  await upload(sessionId, new Blob(rows.map((r) => r.blob), { type: rows[0].mime }), rows[0].mime);
  await forget(sessionId);
}

const TYPES = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

class ClassRecorder {
  private snap: RecSnapshot = { state: 'idle', students: true, error: '', sessionId: '' };
  private listeners = new Set<() => void>();
  private rec?: MediaRecorder;
  private display?: MediaStream;
  private ctx?: AudioContext;
  private dest?: MediaStreamAudioDestinationNode;
  private nodes = new Map<string, { track: MediaStreamTrack; src: MediaStreamAudioSourceNode; gain: GainNode; host: boolean }>();
  private list: Src[] = [];
  private chunks: Blob[] = [];
  private mime = '';

  subscribe = (l: () => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };
  getSnapshot = () => this.snap;
  private set(p: Partial<RecSnapshot>) { this.snap = { ...this.snap, ...p }; this.listeners.forEach((l) => l()); }
  get active() { return this.snap.state === 'on' || this.snap.state === 'paused' || this.snap.state === 'starting'; }
  get busy() { return this.active || this.snap.state === 'saving'; }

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
      await forget(sessionId);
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
      this.chunks = [];
      const rec = new MediaRecorder(new MediaStream([video, ...this.dest.stream.getAudioTracks()]), { ...(this.mime ? { mimeType: this.mime } : {}), videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 96_000 });
      this.mime = rec.mimeType || this.mime;
      rec.ondataavailable = (e) => { if (e.data.size) { this.chunks.push(e.data); void keep(sessionId, e.data, this.mime); } };
      // "Stop sharing" in the browser's own bar ends the recording and saves it
      video.onended = () => { if (this.active) void this.finish(); };
      rec.start(5000);
      this.rec = rec;
      this.set({ state: 'on' });
    } catch (e) {
      this.cleanup();
      const name = (e as Error).name;
      this.set({ state: 'idle', error: name === 'NotAllowedError' ? 'Recording needs your permission to share this tab. Press Start recording and choose Allow.' : (e as Error).message });
    }
  }

  dismissError() { this.set({ error: '' }); }
  pause() { if (this.rec?.state === 'recording') { this.rec.pause(); this.set({ state: 'paused' }); } }
  resume() { if (this.rec?.state === 'paused') { this.rec.resume(); this.set({ state: 'on' }); } }

  private cleanup() {
    this.display?.getTracks().forEach((t) => t.stop());
    for (const n of this.nodes.values()) { n.src.disconnect(); n.gain.disconnect(); }
    this.nodes.clear();
    void this.ctx?.close().catch(() => null);
    this.display = undefined; this.ctx = undefined; this.dest = undefined; this.rec = undefined;
  }

  /** Stops, uploads and attaches the recording. Resolves true when it is safely on the server (or there was nothing to save). */
  async finish(): Promise<boolean> {
    const rec = this.rec;
    if (!rec || !this.active) return !this.snap.error;
    const sessionId = this.snap.sessionId;
    this.set({ state: 'saving', error: '' });
    await new Promise<void>((res) => { rec.onstop = () => res(); if (rec.state !== 'inactive') rec.stop(); else res(); });
    this.cleanup();
    return this.send(sessionId);
  }

  /** Uploads the pieces recorded so far (also the "try again" after a failed upload). */
  async send(sessionId: string): Promise<boolean> {
    this.set({ state: 'saving', error: '', sessionId });
    try {
      if (this.chunks.length) await upload(sessionId, new Blob(this.chunks, { type: this.mime }), this.mime);
      else await savePending(sessionId);
      this.chunks = [];
      await forget(sessionId);
      this.set({ state: 'idle' });
      return true;
    } catch (e) {
      this.set({ state: 'idle', error: `The recording could not be uploaded (${(e as Error).message}). It is saved on this computer: open this class again and press Save recording.` });
      return false;
    }
  }
}

export const classRecorder = new ClassRecorder();
