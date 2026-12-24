export type Kind = 'pen' | 'hl' | 'line' | 'arrow' | 'rect' | 'diamond' | 'ellipse' | 'text' | 'note' | 'check' | 'node' | 'frame' | 'image';
/** One drawn shape in a 1600x900 board space. p = flat x,y points (pen), q = stylus pressure 0-100 per point, a = x1,y1,x2,y2 (shapes) or x,y (text, note). */
/** t = text, checklist lines (a done line starts with ✓) or the image id. up = parent node in a mind map. */
export interface El { id: string; k: Kind; c: string; w: number; p?: number[]; q?: number[]; a?: number[]; t?: string; up?: string }
export type View = 'class' | 'board' | 'code';
export type Lang = 'javascript' | 'python' | 'html';
export type Msg =
  | { t: 'sync' }
  /** `follow: false` means the host is only saying where they are: students stay on the tab they chose */
  | { t: 'view'; v: View; follow?: boolean }
  | { t: 'allow'; v: boolean }
  | { t: 'add'; k: string; e: El[] }
  | { t: 'del'; k: string; ids: string[] }
  | { t: 'clear'; k: string }
  | { t: 'laser'; x: number; y: number; n: string; arrow?: boolean }
  | { t: 'slides'; m: { id: string; name: string } | null; n: number }
  | { t: 'page'; n: number }
  | { t: 'bpage'; n: number; total: number }
  /** The part of board `k` the instructor is looking at (x, y, width, height), so everyone can follow. */
  | { t: 'cam'; k: string; r: number[] }
  /** A pasted picture, sent in pieces. */
  | { t: 'img'; id: string; i: number; n: number; d: string }
  | { t: 'code'; on: boolean; lang: Lang; code: string }
  | { t: 'ask'; what: 'mic' | 'cam'; n: string }
  /** The host's recording choices, read by the recording page: pause it, and whether the students' voices are in it. */
  | { t: 'rec'; paused: boolean; students: boolean };

export const NOTE_W = 280;
export const NOTE_H = 220;
export const CHECK_W = 380;
export const CHECK_ROW = 44;
export const W = 1600;
export const H = 900;
export const COLORS = ['#1c1d21', '#2b62b3', '#b3402a', '#3d7a5a', '#6a4c9c', '#c28a12'];
export const TOPIC = 'class';

export const encode = (m: Msg) => new TextEncoder().encode(JSON.stringify(m));
export const decode = (b: Uint8Array): Msg | null => { try { return JSON.parse(new TextDecoder().decode(b)) as Msg; } catch { return null; } };
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** Splits shapes into groups small enough for one data message. */
export function chunk(els: El[], max = 9000): El[][] {
  const out: El[][] = [];
  let cur: El[] = [], size = 0;
  for (const e of els) {
    const n = JSON.stringify(e).length;
    if (cur.length && size + n > max) { out.push(cur); cur = []; size = 0; }
    cur.push(e); size += n;
  }
  if (cur.length) out.push(cur);
  return out;
}

const segDist = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => {
  const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
};

/** The box around a shape. */
export function bounds(e: El): { x: number; y: number; w: number; h: number } {
  const a = e.a ?? [];
  if (e.k === 'pen' || e.k === 'hl') {
    const p = e.p ?? [], xs = p.filter((_, i) => i % 2 === 0), ys = p.filter((_, i) => i % 2 === 1);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  if (e.k === 'note') return { x: a[0], y: a[1], w: NOTE_W, h: NOTE_H };
  if (e.k === 'check') return { x: a[0], y: a[1], w: CHECK_W, h: 24 + (e.t ?? '').split('\n').length * CHECK_ROW };
  if (e.k === 'text') { const lines = (e.t ?? ' ').split('\n'); return { x: a[0], y: a[1] - e.w, w: Math.max(1, ...lines.map((l) => l.length)) * e.w * 0.6, h: lines.length * e.w * 1.3 }; }
  return { x: Math.min(a[0], a[2]), y: Math.min(a[1], a[3]), w: Math.abs(a[2] - a[0]), h: Math.abs(a[3] - a[1]) };
}

/** Does the eraser (radius r) at x,y touch this shape? */
export function hit(e: El, x: number, y: number, r: number): boolean {
  const pad = r + (e.k === 'hl' ? e.w * 1.5 : e.w / 2);
  if (e.k === 'pen' || e.k === 'hl') {
    const p = e.p ?? [];
    if (p.length < 4) return p.length >= 2 && Math.hypot(x - p[0], y - p[1]) <= pad;
    for (let i = 0; i + 3 < p.length; i += 2) if (segDist(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= pad) return true;
    return false;
  }
  const a = e.a ?? [];
  if (e.k === 'line' || e.k === 'arrow') return segDist(x, y, a[0], a[1], a[2], a[3]) <= pad;
  if (e.k === 'note' || e.k === 'check' || e.k === 'node' || e.k === 'image') { const b = bounds(e); return x >= b.x - r && x <= b.x + b.w + r && y >= b.y - r && y <= b.y + b.h + r; }
  if (e.k === 'frame') { // only its edge and title, so the things inside stay reachable
    const b = bounds(e), within = x >= b.x - r && x <= b.x + b.w + r && y >= b.y - 40 - r && y <= b.y + b.h + r;
    return within && !(x > b.x + r && x < b.x + b.w - r && y > b.y + r && y < b.y + b.h - r);
  }
  if (e.k === 'diamond') {
    const mx = (a[0] + a[2]) / 2, my = (a[1] + a[3]) / 2;
    return [segDist(x, y, mx, a[1], a[2], my), segDist(x, y, a[2], my, mx, a[3]), segDist(x, y, mx, a[3], a[0], my), segDist(x, y, a[0], my, mx, a[1])].some((d) => d <= pad);
  }
  if (e.k === 'rect') {
    const [x1, y1, x2, y2] = [Math.min(a[0], a[2]), Math.min(a[1], a[3]), Math.max(a[0], a[2]), Math.max(a[1], a[3])];
    return [segDist(x, y, x1, y1, x2, y1), segDist(x, y, x2, y1, x2, y2), segDist(x, y, x2, y2, x1, y2), segDist(x, y, x1, y2, x1, y1)].some((d) => d <= pad);
  }
  if (e.k === 'ellipse') {
    const cx = (a[0] + a[2]) / 2, cy = (a[1] + a[3]) / 2, rx = Math.abs(a[2] - a[0]) / 2 || 1, ry = Math.abs(a[3] - a[1]) / 2 || 1;
    const v = Math.sqrt(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2);
    return Math.abs(v - 1) * Math.min(rx, ry) <= pad;
  }
  const b = bounds(e);
  return x >= b.x - r && x <= b.x + b.w + r && y >= b.y - r && y <= b.y + b.h + r;
}
