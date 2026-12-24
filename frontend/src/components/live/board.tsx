'use client';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { CHECK_ROW, CHECK_W, COLORS, H, NOTE_H, NOTE_W, W, bounds, hit, uid, type El, type Kind } from './types';

type Tool = 'select' | 'hand' | 'laser' | 'eraser' | Exclude<Kind, 'image'>;
/** One step that can be undone: what those shapes were, and what they became. */
type Action = { before: El[]; after: El[] };
export type Laser = { x: number; y: number; n: string; at: number; host?: boolean; /** the instructor's pointer, not the laser */ arrow?: boolean };

const TOOLS: ({ id: Tool; label: string; key: string; d: string } | null)[] = [
  { id: 'select', label: 'Select, move and resize', key: 'v', d: 'M5 3l5.5 17 2.5-7 7-2.5z' },
  { id: 'hand', label: 'Hand: drag the board', key: 'h', d: 'M8 13V5.5a1.5 1.5 0 013 0V11m0-6.500a1.5 1.5 0 013 0V11m0-5a1.500 1.5 0 013 0v7m0-4.5a1.5 1.5 0 013 0V14a7 7 0 01-7 7h-1.500a6 6 0 01-4.9-2.600L4 15a1.600 1.600 0 012.600-1.8L8 15' },
  null,
  { id: 'rect', label: 'Rectangle', key: 'r', d: 'M5 5h14v14H5z' },
  { id: 'diamond', label: 'Diamond', key: 'd', d: 'M12 3l9 9-9 9-9-9z' },
  { id: 'ellipse', label: 'Ellipse', key: 'o', d: 'M12 4a8 8 0 100 16 8 8 0 000-16z' },
  { id: 'arrow', label: 'Arrow', key: 'a', d: 'M5 19L19 5M9 5h10v10' },
  { id: 'line', label: 'Line', key: 'l', d: 'M5 19L19 5' },
  null,
  { id: 'pen', label: 'Pencil', key: 'p', d: 'M3 21l3.5-.9L19 7.6 16.4 5 3.9 17.5zM17.8 3.6l2.6 2.6' },
  { id: 'hl', label: 'Highlighter', key: 'm', d: 'M4 20h8M9 15l-1 3 3-1 9-9-2-2z' },
  { id: 'text', label: 'Text', key: 't', d: 'M5 6V4h14v2M12 4v16M9 20h6' },
  { id: 'note', label: 'Sticky note', key: 'n', d: 'M4 4h16v10l-6 6H4zM14 20v-6h6' },
  { id: 'check', label: 'Checklist', key: 'c', d: 'M4 6l1.500 1.5L8 5M4 12l1.500 1.500L8 11M4 18l1.500 1.500L8 17M11 6h9M11 12h9M11 18h9' },
  { id: 'frame', label: 'Frame', key: 'f', d: 'M7 3v18M17 3v18M3 7h18M3 17h18' },
  { id: 'node', label: 'Mind map (Tab adds a branch)', key: 'g', d: 'M3 9h6v6H3zM15 3h6v5h-6zM15 16h6v5h-6zM9 12h3V5.500h3M12 12v6.500h3' },
  null,
  { id: 'eraser', label: 'Eraser', key: 'e', d: 'M16 3l5 5-10 11H5l-2-2zM9 10l5 5' },
  { id: 'laser', label: 'Laser pointer', key: 'q', d: 'M12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2' },
];
const WIDTHS = [3, 6, 12];
const FONTS = [30, 46, 68];
const BOX_FONT = 28;
const NODE_W = 240, NODE_H = 76;
const MIN_ZOOM = 0.2, MAX_ZOOM = 6;
const TYPED: Tool[] = ['text', 'note', 'check', 'node'];
const RESIZABLE = ['rect', 'diamond', 'ellipse', 'line', 'arrow', 'frame', 'image', 'node', 'pen', 'hl'];

/** Makes the text box as wide and tall as what is in it. */
const grow = (el: HTMLTextAreaElement | null) => {
  if (!el) return;
  el.style.width = '0'; el.style.height = '0';
  el.style.width = `${el.scrollWidth + 8}px`; el.style.height = `${el.scrollHeight + 4}px`;
};

const smooth = (p: number[]) => {
  if (p.length < 4) return `M${p[0]} ${p[1]}l0.1 0`;
  let d = `M${p[0]} ${p[1]}`;
  for (let i = 2; i < p.length - 2; i += 2) d += `Q${p[i]} ${p[i + 1]} ${(p[i] + p[i + 2]) / 2} ${(p[i + 1] + p[i + 3]) / 2}`;
  return d + `L${p[p.length - 2]} ${p[p.length - 1]}`;
};

/** A stylus stroke whose thickness follows how hard the pen was pressed: a filled outline around the points. */
const pressurePath = (p: number[], q: number[], w: number) => {
  const n = p.length / 2, left: string[] = [], right: string[] = [];
  const half = (i: number) => (w * (0.35 + (q[i] ?? 50) / 77)) / 2;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    const dx = p[b * 2] - p[a * 2], dy = p[b * 2 + 1] - p[a * 2 + 1], len = Math.hypot(dx, dy) || 1, r = half(i);
    const nx = (-dy / len) * r, ny = (dx / len) * r;
    left.push(`${(p[i * 2] + nx).toFixed(1)} ${(p[i * 2 + 1] + ny).toFixed(1)}`);
    right.push(`${(p[i * 2] - nx).toFixed(1)} ${(p[i * 2 + 1] - ny).toFixed(1)}`);
  }
  const cap = (i: number) => { const r = half(i); return `M${p[i * 2] - r} ${p[i * 2 + 1]}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0Z`; };
  return { body: `M${left.join('L')}L${right.reverse().join('L')}Z`, caps: cap(0) + cap(n - 1) };
};

const boxText: React.CSSProperties = { fontSize: BOX_FONT, lineHeight: 1.3, color: '#1c1d21', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', overflow: 'hidden', height: '100%', fontFamily: 'sans-serif' };

const Shape = memo(function Shape({ e, img }: { e: El; img?: string }) {
  const a = e.a ?? [];
  const common = { stroke: e.c, strokeWidth: e.w, fill: 'none', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  if (e.k === 'pen') {
    if (e.q && (e.p?.length ?? 0) >= 4) { const s = pressurePath(e.p!, e.q, e.w); return <g fill={e.c}><path d={s.body} /><path d={s.caps} /></g>; }
    return <path d={smooth(e.p ?? [])} {...common} />;
  }
  if (e.k === 'hl') return <path d={smooth(e.p ?? [])} {...common} strokeWidth={e.w * 3} strokeOpacity={0.32} strokeLinecap="butt" />;
  if (e.k === 'line') return <line x1={a[0]} y1={a[1]} x2={a[2]} y2={a[3]} {...common} />;
  if (e.k === 'arrow') {
    const ang = Math.atan2(a[3] - a[1], a[2] - a[0]), h = 14 + e.w * 2;
    const head = `M${a[2] - h * Math.cos(ang - 0.45)} ${a[3] - h * Math.sin(ang - 0.45)}L${a[2]} ${a[3]}L${a[2] - h * Math.cos(ang + 0.45)} ${a[3] - h * Math.sin(ang + 0.45)}`;
    return <g {...common}><line x1={a[0]} y1={a[1]} x2={a[2]} y2={a[3]} /><path d={head} /></g>;
  }
  const b = bounds(e);
  if (e.k === 'rect') return <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={4} {...common} />;
  if (e.k === 'diamond') { const mx = b.x + b.w / 2, my = b.y + b.h / 2; return <path d={`M${mx} ${b.y}L${b.x + b.w} ${my}L${mx} ${b.y + b.h}L${b.x} ${my}Z`} {...common} />; }
  if (e.k === 'ellipse') return <ellipse cx={b.x + b.w / 2} cy={b.y + b.h / 2} rx={b.w / 2} ry={b.h / 2} {...common} />;
  if (e.k === 'frame') return (
    <g>
      <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={14} fill="none" stroke={e.c} strokeWidth={3} strokeDasharray="14 8" />
      <text x={b.x + 6} y={b.y - 12} fill={e.c} fontSize={28} fontWeight={700} fontFamily="sans-serif">{e.t || 'Frame'}</text>
    </g>
  );
  if (e.k === 'image') return img
    ? <image href={img} x={b.x} y={b.y} width={b.w} height={b.h} preserveAspectRatio="none" />
    : <g><rect x={b.x} y={b.y} width={b.w} height={b.h} fill="#ece9e2" /><text x={b.x + b.w / 2} y={b.y + b.h / 2} textAnchor="middle" fontSize={24} fill="#75736c" fontFamily="sans-serif">Loading picture…</text></g>;
  if (e.k === 'note' || e.k === 'node') return (
    <g>
      <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={e.k === 'node' ? 22 : 10} fill="#fff" />
      <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={e.k === 'node' ? 22 : 10} fill={e.c} fillOpacity={0.16} stroke={e.c} strokeOpacity={e.k === 'node' ? 1 : 0.45} strokeWidth={e.k === 'node' ? 3 : 2} />
      <foreignObject x={b.x + 14} y={b.y + 10} width={Math.max(1, b.w - 28)} height={Math.max(1, b.h - 20)}>
        <div style={e.k === 'node' ? { height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center' } : { height: '100%' }}><div dir="auto" style={e.k === 'node' ? { ...boxText, height: 'auto', maxHeight: '100%', fontWeight: 600 } : boxText}>{e.t}</div></div>
      </foreignObject>
    </g>
  );
  if (e.k === 'check') return (
    <g fontFamily="sans-serif">
      <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={12} fill="#fff" stroke={e.c} strokeOpacity={0.5} strokeWidth={2} />
      {(e.t ?? '').split('\n').map((line, i) => {
        const done = line.startsWith('✓'), text = done ? line.slice(1) : line, y = b.y + 12 + i * CHECK_ROW;
        return (
          <g key={i}>
            <rect x={b.x + 16} y={y + 8} width={28} height={28} rx={6} fill={done ? e.c : '#fff'} stroke={e.c} strokeWidth={3} />
            {done && <path d={`M${b.x + 22} ${y + 22}l6 6 11-12`} fill="none" stroke="#fff" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round" />}
            <text x={b.x + 58} y={y + 32} fontSize={BOX_FONT} fill="#1c1d21" opacity={done ? 0.5 : 1} textDecoration={done ? 'line-through' : undefined}>{text.length > 24 ? `${text.slice(0, 23)}…` : text}</text>
          </g>
        );
      })}
    </g>
  );
  return (
    <text x={a[0]} y={a[1]} fill={e.c} fontSize={e.w} fontFamily="var(--font-mono), monospace" fontWeight={600} style={{ whiteSpace: 'pre' }}>
      {(e.t ?? '').split('\n').map((line, i) => <tspan key={i} x={a[0]} y={a[1] + i * e.w * 1.3}>{line || '\u00a0'}</tspan>)}
    </text>
  );
});

const shift = (e: El, dx: number, dy: number): El => ({
  ...e,
  p: e.p?.map((v, i) => Math.round(v + (i % 2 ? dy : dx))),
  a: e.a?.map((v, i) => Math.round(v + (i % 2 ? dy : dx))),
});
/** Stretches a shape so its box goes from (x, y, w, h) to the new width and height. */
const stretch = (e: El, nw: number, nh: number): El => {
  if (e.k === 'line' || e.k === 'arrow') return { ...e, a: [e.a![0], e.a![1], Math.round(e.a![2] + nw), Math.round(e.a![3] + nh)] };
  const b = bounds(e);
  let w = Math.max(30, b.w + nw), h = Math.max(30, b.h + nh);
  if (e.k === 'image') h = (w * b.h) / (b.w || 1); // pictures keep their shape
  if (e.p) return { ...e, p: e.p.map((v, i) => Math.round(i % 2 ? b.y + ((v - b.y) * h) / (b.h || 1) : b.x + ((v - b.x) * w) / (b.w || 1))) };
  return { ...e, a: [b.x, b.y, Math.round(b.x + w), Math.round(b.y + h)] };
};
/** Drops every other middle point until the stroke fits in one data message. */
const thin = (e: El) => {
  let el = e;
  while (JSON.stringify(el).length > 12000 && el.p && el.p.length > 8) {
    const n = el.p.length / 2, keep = (i: number) => i === 0 || i === n - 1 || i % 2 === 0;
    el = { ...el, p: el.p.filter((_, i) => keep(Math.floor(i / 2))), q: el.q?.filter((_, i) => keep(i)) };
  }
  return el;
};
/** Shrinks a picture until it is small enough to send to the class. */
async function shrink(file: Blob): Promise<{ src: string; w: number; h: number }> {
  const bitmap = await createImageBitmap(file);
  for (const [max, quality] of [[1400, 0.8], [1100, 0.7], [800, 0.65], [600, 0.55]]) {
    const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bitmap.width * k)); c.height = Math.max(1, Math.round(bitmap.height * k));
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bitmap, 0, 0, c.width, c.height);
    const src = c.toDataURL('image/jpeg', quality);
    if (src.length < 220_000 || max === 600) return { src, w: bitmap.width, h: bitmap.height };
  }
  throw new Error('Picture too large');
}

const Icon = ({ d }: { d: string }) => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const pill = 'flex items-center gap-0.5 rounded-2xl border border-black/10 bg-[#fbfbfa] p-1 text-[#2a2b30] shadow-lg';
const btn = 'grid h-11 min-w-11 shrink-0 place-items-center rounded-xl transition-colors hover:bg-black/5 disabled:opacity-30 disabled:hover:bg-transparent';
const on = 'bg-[#2b62b3] text-white hover:bg-[#2b62b3]';
const sep = <span className="mx-0.5 h-7 w-px bg-black/10" />;

type Drag = { id: number; tool: Tool; el: El | null; moving: El[]; resize: boolean; marquee: boolean; erased: El[]; lastSend: number; x: number; y: number; cx: number; cy: number };

/**
 * Whiteboard with an endless canvas. 100% shows the 1600x900 page, or the slide across the whole width; drag with the hand to go further.
 * The owner of the board (the host, or anyone while drawing is allowed) gets the toolbar.
 * The instructor leads the camera: others follow it until they move around themselves.
 */
export function Board({ clean, els, bg, bgRatio, canDraw, lasers, boardKey, pages, images, lead, cam, onCam, onImage, onUpsert, onDraft, onRemove, onClear, onLaser, onPoint }: {
  /** The recorded page: the board alone, without any buttons */
  clean?: boolean;
  els: El[]; bg: string | null; bgRatio: number; canDraw: boolean; lasers: Laser[]; boardKey: string;
  /** Pages of the blank board. Left out while slides are shown (they have their own page buttons). */
  pages?: { n: number; total: number; canTurn: boolean; go: (n: number) => void; add: () => void };
  images: Record<string, string>; lead: boolean; cam: number[] | null; onCam: (r: number[]) => void; onImage: (id: string, src: string) => void;
  onUpsert: (e: El) => void; /** a shape still being drawn: sent quickly, the finished one follows through onUpsert */ onDraft?: (e: El) => void; onRemove: (ids: string[]) => void; onClear: () => void; onLaser: (x: number, y: number) => void;
  /** Instructor only: where the pointer is, so the class can follow it like on a shared screen */ onPoint?: (x: number, y: number) => void;
}) {
  const svg = useRef<SVGSVGElement | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [svgEl, setSvgEl] = useState<SVGSVGElement | null>(null);
  const attach = useCallback((n: SVGSVGElement | null) => { svg.current = n; setSvgEl(n); }, []);
  const [size_, setBox] = useState({ w: 0, h: 0 });
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(COLORS[1]);
  const [size, setSize] = useState(1);
  const [palette, setPalette] = useState(false);
  const [grid, setGrid] = useState(true);
  /** Your own camera; null is the starting view (the blank page, or slides across the whole width). */
  const [mine, setMine] = useState<{ z: number; cx: number; cy: number } | null>(null);
  const [following, setFollowing] = useState(true);
  const [draft, setDraft] = useState<El[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [typing, setTyping] = useState<{ x: number; y: number; k: Tool; id: string; edit?: El } | null>(null);
  const [space, setSpace] = useState(false);
  const [error, setError] = useState('');
  /** Where the pen or mouse is. Drawn by us because many tablet drivers show no system cursor for the stylus. */
  const [tip, setTip] = useState<{ x: number; y: number; eraser: boolean } | null>(null);
  const [, bump] = useState(0);
  const undo = useRef<Action[]>([]);
  const redo = useRef<Action[]>([]);
  const drag = useRef<Drag | null>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const clipboard = useRef<El[]>([]);
  const current = useRef(els);
  current.current = els;
  const penSeen = useRef(0);
  const lastLaser = useRef(0);
  const lastPoint = useRef(0);
  const lastCam = useRef(0);
  const typedRef = useRef(false);

  useEffect(() => { undo.current = []; redo.current = []; drag.current = null; setDraft([]); setTyping(null); setSelected([]); setMine(null); setFollowing(true); bump((n) => n + 1); }, [boardKey]);
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); return () => ro.disconnect();
  }, []);

  const cw = size_.w || W, ch = size_.h || H;
  const fit = Math.min(cw / W, ch / H);
  const follow = !lead && following && cam;
  // Where the slide sits on the 1600x900 page: always its own proportions, never stretched
  const sw = bg ? (bgRatio >= W / H ? W : H * bgRatio) : W, sh = bg ? sw / bgRatio : H;
  const slide = { x: (W - sw) / 2, y: (H - sh) / 2, w: sw, h: sh };
  /** The view `span` board units across the slide; when the slide is taller than the screen, `down` (0-1) says how far it is scrolled. */
  const across = (down: number) => {
    const seen = (ch * slide.w) / cw;
    return { z: cw / slide.w / fit, cx: W / 2, cy: seen >= slide.h ? H / 2 : slide.y + down * (slide.h - seen) + seen / 2 };
  };
  const home = bg ? across(0) : { z: 1, cx: W / 2, cy: H / 2 };
  const followed = () => {
    const [x, y, w, h] = cam!;
    // Instructor sees the slide across their width: show it across yours too, scrolled the same share of the way
    if (bg && Math.abs(x - slide.x) < 3 && Math.abs(w - slide.w) < 3) return across(slide.h > h ? Math.max(0, Math.min(1, (y - slide.y) / (slide.h - h))) : 0);
    return { z: Math.min(cw / w, ch / h) / fit, cx: x + w / 2, cy: y + h / 2 };
  };
  const view = follow ? followed() : mine ?? home;
  const scale = fit * view.z; // screen pixels per board unit
  const vw = cw / scale, vh = ch / scale, vx = view.cx - vw / 2, vy = view.cy - vh / 2;
  const viewRef = useRef(view); viewRef.current = view;

  /** Any move of your own stops following the instructor. */
  const look = useCallback((fn: (v: { z: number; cx: number; cy: number }) => { z: number; cx: number; cy: number }) => {
    const next = fn(viewRef.current);
    next.z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, next.z));
    next.cx = Math.max(-8000, Math.min(9600, next.cx)); next.cy = Math.max(-6000, Math.min(60_000, next.cy));
    viewRef.current = next; setFollowing(false); setMine(next);
  }, []);
  /** Zooms keeping the point at (fx, fy), given as a 0-1 position on screen, where it is. */
  const zoomBy = (factor: number, fx = 0.5, fy = 0.5) => look((v) => {
    const z = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, v.z * factor)), dx = (fx - 0.5) * (cw / fit), dy = (fy - 0.5) * (ch / fit);
    return { z, cx: v.cx + dx / v.z - dx / z, cy: v.cy + dy / v.z - dy / z };
  });

  // The instructor tells the class where they are looking
  useEffect(() => {
    if (!lead || !size_.w) return;
    // Sent while you are still scrolling or zooming (at most every 60ms), and once more where you stop
    const t = setTimeout(() => { lastCam.current = Date.now(); onCam([Math.round(vx), Math.round(vy), Math.round(vw), Math.round(vh)]); }, Math.max(0, 60 - (Date.now() - lastCam.current)));
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead, vx, vy, vw, vh, boardKey]);

  // Wheel pans, Ctrl+wheel (or pinch on a trackpad) zooms. Needs a non-passive listener to stop the page from zooming.
  useEffect(() => {
    const el = svgEl; if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomBy(Math.exp(-e.deltaY / 200), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      else look((v) => ({ ...v, cx: v.cx + e.deltaX / (fit * v.z), cy: v.cy + e.deltaY / (fit * v.z) }));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const at = (clientX: number, clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: Math.round(vx + ((clientX - r.left) / r.width) * vw), y: Math.round(vy + ((clientY - r.top) / r.height) * vh) };
  };
  // Each person's own choice: put the tool bars away and give the board their room. Keyboard shortcuts keep working.
  const [bare, setBare] = useState(false);
  // The bar on the side: the board goes on downwards, so there is always one more screen below what is used
  const scrolling = useRef<{ y: number; cy: number; span: number; track: number } | null>(null);
  const reach = () => {
    const used = [bg ? { y: slide.y, h: slide.h } : { y: 0, h: H }, ...els.map(bounds)];
    const from = Math.min(vy, ...used.map((b) => b.y));
    return { from, span: Math.max(vy + vh, ...used.map((b) => b.y + b.h)) + vh - from };
  };
  const bar = reach();
  const scrollDown = (by: number) => look((v) => ({ ...v, cy: v.cy + by }));
  const push = (a: Action) => { undo.current.push(a); redo.current = []; bump((n) => n + 1); };
  const add = (list: El[]) => { list.forEach(onUpsert); push({ before: [], after: list }); };
  const change = (before: El[], after: El[]) => { after.forEach(onUpsert); push({ before, after }); };
  const drop = (list: El[]) => { if (!list.length) return; onRemove(list.map((e) => e.id)); push({ before: list, after: [] }); setSelected([]); };

  const inside = (e: El, x: number, y: number) => { const b = bounds(e); return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; };
  const topAt = (x: number, y: number) => [...current.current].reverse().find((e) => hit(e, x, y, 12 / scale) || ((e.k === 'rect' || e.k === 'ellipse' || e.k === 'diamond') && inside(e, x, y)));
  const chosen = () => current.current.filter((e) => selected.includes(e.id));

  const erase = (x: number, y: number) => {
    const d = drag.current!;
    // Pictures and frames survive the eraser (it is for ink); select them and press Delete instead
    const gone = current.current.filter((e) => e.k !== 'image' && e.k !== 'frame' && !d.erased.some((g) => g.id === e.id) && hit(e, x, y, 14 / scale));
    if (gone.length) { d.erased.push(...gone); onRemove(gone.map((g) => g.id)); }
  };

  const addImage = async (file: Blob, x = view.cx, y = view.cy) => {
    if (!file.type.startsWith('image/')) return;
    try {
      setError('');
      const p = await shrink(file);
      const w = Math.min(vw * 0.5, p.w, (vh * 0.7 * p.w) / p.h), h = (w * p.h) / p.w, id = uid();
      onImage(id, p.src);
      const el: El = { id: uid(), k: 'image', c: color, w: 0, t: id, a: [Math.round(x - w / 2), Math.round(y - h / 2), Math.round(x + w / 2), Math.round(y + h / 2)] };
      add([el]); setTool('select'); setSelected([el.id]);
    } catch { setError('That picture could not be added.'); }
  };

  const copies = (list: El[], by: number) => {
    const ids = new Map(list.map((e) => [e.id, uid()]));
    return list.map((e) => ({ ...shift(e, by, by), id: ids.get(e.id)!, up: e.up ? ids.get(e.up) ?? e.up : undefined }));
  };
  const duplicate = (list: El[]) => { if (!list.length) return; const c = copies(list, 30); add(c); setSelected(c.map((e) => e.id)); };
  const branch = (parent: El) => {
    const b = bounds(parent), n = current.current.filter((e) => e.up === parent.id).length;
    const x = b.x + b.w + 120, y = b.y + (n % 2 ? -1 : 1) * Math.ceil(n / 2) * (NODE_H + 30);
    const el: El = { id: uid(), k: 'node', c: parent.c, w: BOX_FONT, a: [x, y, x + NODE_W, y + NODE_H], t: 'New idea', up: parent.id };
    add([el]); setSelected([el.id]); typedRef.current = false; setTyping({ x, y, k: 'node', id: el.id, edit: el });
  };

  /** What is in the text box, as the shape it will become; null while it is empty. */
  const typed = (value: string): El | null => {
    const k = typing!.k;
    const t = (k === 'check' ? value.split('\n').map((l) => l.trim()).filter((l) => l && l !== '✓').slice(0, 12).join('\n') : value.trim()).slice(0, k === 'node' ? 120 : 400);
    if (!t && k !== 'frame') return null;
    if (typing!.edit) return { ...typing!.edit, t };
    const { x, y, id } = typing!;
    if (k === 'note' || k === 'check') return { id, k, c: color, w: BOX_FONT, a: [x, y], t };
    if (k === 'node') return { id, k, c: color, w: BOX_FONT, a: [x, y, x + NODE_W, y + NODE_H], t };
    return { id, k: 'text', c: color, w: FONTS[size], a: [x, y + FONTS[size]], t };
  };
  // The class reads along while you type, not only once you finish
  const typingLive = (value: string) => { const el = typed(value); if (el) onUpsert(el); else onRemove([typing!.id]); };
  const cancelText = () => {
    typedRef.current = true;
    if (typing!.edit) onUpsert(typing!.edit); else onRemove([typing!.id]);
    setTyping(null);
  };
  const commitText = (value: string) => {
    if (!typing || typedRef.current) return;
    typedRef.current = true;
    const el = typed(value);
    if (typing.edit) {
      if (!el) drop([typing.edit]);
      else if (el.t !== typing.edit.t) change([typing.edit], [el]);
      else onUpsert(typing.edit);
    } else if (el) {
      add([el]);
      if (el.k === 'node') { setTool('select'); setSelected([el.id]); }
    } else onRemove([typing.id]);
    setTyping(null);
  };
  const startEdit = (f: El) => {
    if (!['text', 'note', 'check', 'node', 'frame'].includes(f.k)) return;
    const b = bounds(f); typedRef.current = false; setTyping({ x: b.x, y: f.k === 'frame' ? b.y - 44 : b.y, k: f.k as Tool, id: f.id, edit: f });
  };

  const down = (e: React.PointerEvent) => {
    if (typing) return;
    if (e.pointerType === 'pen') penSeen.current = Date.now();
    else if (e.pointerType === 'touch') {
      if (Date.now() - penSeen.current < 1500) return; // the hand resting on the tablet while drawing
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.current.size >= 2) { drag.current = null; setDraft([]); setMarquee(null); return; } // two fingers move and zoom
    }
    if (drag.current && drag.current.id !== e.pointerId && e.pointerType !== 'pen') return;
    if (e.button === 2) return;
    e.preventDefault();
    setPalette(false);
    const { x, y } = at(e.clientX, e.clientY);
    // The pen's eraser end, the middle mouse button and the space bar work whatever tool is chosen
    const use: Tool = !canDraw || e.button === 1 || space ? 'hand' : e.button === 5 || (e.pointerType === 'pen' && e.buttons & 32) ? 'eraser' : tool;
    try { svg.current!.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    const d: Drag = { id: e.pointerId, tool: use, el: null, moving: [], resize: false, marquee: false, erased: [], lastSend: 0, x, y, cx: e.clientX, cy: e.clientY };
    drag.current = d;
    if (use === 'hand') return;
    if (use === 'laser') { onLaser(x, y); return; }
    if (use === 'eraser') { erase(x, y); return; }
    if (use === 'select') {
      const one = selected.length === 1 ? current.current.find((s) => s.id === selected[0]) : undefined;
      if (one && RESIZABLE.includes(one.k)) {
        const b = bounds(one), hx = one.a && (one.k === 'line' || one.k === 'arrow') ? one.a[2] : b.x + b.w, hy = one.a && (one.k === 'line' || one.k === 'arrow') ? one.a[3] : b.y + b.h;
        if (Math.hypot(x - hx, y - hy) < 22 / scale) { d.resize = true; d.moving = [one]; return; }
      }
      const found = topAt(x, y);
      if (found?.k === 'check') {
        const b = bounds(found), row = Math.floor((y - b.y - 12) / CHECK_ROW), lines = (found.t ?? '').split('\n');
        if (x < b.x + 56 && row >= 0 && row < lines.length) {
          lines[row] = lines[row].startsWith('✓') ? lines[row].slice(1) : `✓${lines[row]}`;
          change([found], [{ ...found, t: lines.join('\n') }]); drag.current = null; return;
        }
      }
      if (!found) { setSelected([]); d.marquee = true; return; }
      const ids = e.shiftKey ? (selected.includes(found.id) ? selected : [...selected, found.id]) : selected.includes(found.id) ? selected : [found.id];
      setSelected(ids);
      const moving = current.current.filter((s) => ids.includes(s.id));
      // A frame carries what is inside it
      for (const f of moving.filter((s) => s.k === 'frame')) {
        const b = bounds(f);
        for (const s of current.current) { const c = bounds(s); if (!moving.includes(s) && c.x >= b.x && c.y >= b.y && c.x + c.w <= b.x + b.w && c.y + c.h <= b.y + b.h) moving.push(s); }
      }
      d.moving = moving;
      return;
    }
    if (TYPED.includes(use)) { drag.current = null; typedRef.current = false; setTyping({ x, y, k: use, id: uid() }); return; }
    const w = WIDTHS[size];
    d.el = use === 'pen' || use === 'hl'
      ? { id: uid(), k: use, c: color, w, p: [x, y], ...(use === 'pen' && e.pointerType === 'pen' ? { q: [Math.round(e.pressure * 100)] } : {}) }
      : { id: uid(), k: use as Kind, c: color, w, a: [x, y, x, y] };
    setDraft([d.el]);
  };

  const move = (e: React.PointerEvent) => {
    if (e.pointerType === 'pen') penSeen.current = Date.now();
    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      const before = [...touches.current.values()];
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (before.length === 2) {
        const after = [...touches.current.values()], r = svg.current!.getBoundingClientRect();
        const mid = (p: { x: number; y: number }[]) => ({ x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 });
        const gap = (p: { x: number; y: number }[]) => Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1;
        const m0 = mid(before), m1 = mid(after);
        look((v) => ({ ...v, cx: v.cx - (m1.x - m0.x) / (fit * v.z), cy: v.cy - (m1.y - m0.y) / (fit * v.z) }));
        zoomBy(gap(after) / gap(before), (m1.x - r.left) / r.width, (m1.y - r.top) / r.height);
        return;
      }
    }
    const { x, y } = at(e.clientX, e.clientY);
    const d = drag.current;
    if (onPoint && (d?.tool ?? tool) !== 'laser' && Date.now() - lastPoint.current > 40) { lastPoint.current = Date.now(); onPoint(x, y); }
    if (canDraw && e.pointerType !== 'touch') setTip({ x, y, eraser: (d?.tool ?? tool) === 'eraser' });
    if (canDraw && (d?.tool ?? tool) === 'laser' && (d || e.pointerType !== 'touch')) { const now = Date.now(); if (now - lastLaser.current > 40) { lastLaser.current = now; onLaser(x, y); } }
    if (!d || d.id !== e.pointerId) return;
    if (d.tool === 'hand') {
      const dx = e.clientX - d.cx, dy = e.clientY - d.cy;
      d.cx = e.clientX; d.cy = e.clientY;
      look((v) => ({ ...v, cx: v.cx - dx / (fit * v.z), cy: v.cy - dy / (fit * v.z) }));
      return;
    }
    if (d.tool === 'eraser') { erase(x, y); return; }
    if (d.tool === 'select') {
      if (d.marquee) {
        const m = { x: Math.min(x, d.x), y: Math.min(y, d.y), w: Math.abs(x - d.x), h: Math.abs(y - d.y) };
        setMarquee(m);
        setSelected(current.current.filter((s) => { const b = bounds(s); return b.x >= m.x && b.y >= m.y && b.x + b.w <= m.x + m.w && b.y + b.h <= m.y + m.h; }).map((s) => s.id));
        return;
      }
      if (!d.moving.length || Math.hypot(x - d.x, y - d.y) < 3) return;
      const next = d.moving.map((s) => (d.resize ? stretch(s, x - d.x, y - d.y) : shift(s, x - d.x, y - d.y)));
      d.el = next[0]; setDraft(next);
      const now = Date.now();
      if (now - d.lastSend > 40 && next.length < 8) { d.lastSend = now; next.forEach((s) => { if (JSON.stringify(s).length < 12000) (onDraft ?? onUpsert)(s); }); }
      return;
    }
    if (!d.el) return;
    let el = d.el;
    if (el.k === 'pen' || el.k === 'hl') {
      // Take every sample the tablet reported since the last frame, so fast handwriting stays round
      const native = e.nativeEvent;
      const samples = native.getCoalescedEvents?.() ?? [];
      const p = [...el.p!], q = el.q ? [...el.q] : undefined;
      for (const s of samples.length ? samples : [native]) {
        const pt = at(s.clientX, s.clientY);
        if (Math.hypot(pt.x - p[p.length - 2], pt.y - p[p.length - 1]) < 2.5 / view.z) continue;
        p.push(pt.x, pt.y); q?.push(Math.round(s.pressure * 100));
      }
      if (p.length === el.p!.length) return;
      el = { ...el, p, ...(q ? { q } : {}) };
    } else {
      let [x2, y2] = [x, y];
      if (e.shiftKey) {
        const a = el.a!;
        if (el.k === 'line' || el.k === 'arrow') { // snap to 45 degree steps
          const ang = Math.round(Math.atan2(y - a[1], x - a[0]) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(x - a[0], y - a[1]);
          x2 = Math.round(a[0] + len * Math.cos(ang)); y2 = Math.round(a[1] + len * Math.sin(ang));
        } else { // square, circle
          const side = Math.max(Math.abs(x - a[0]), Math.abs(y - a[1]));
          x2 = a[0] + side * Math.sign(x - a[0] || 1); y2 = a[1] + side * Math.sign(y - a[1] || 1);
        }
      }
      el = { ...el, a: [el.a![0], el.a![1], x2, y2] };
    }
    d.el = el; setDraft([el]);
    const now = Date.now();
    if (now - d.lastSend > 40 && JSON.stringify(el).length < 12000) { d.lastSend = now; (onDraft ?? onUpsert)(el); }
  };

  const up = (e: React.PointerEvent) => {
    touches.current.delete(e.pointerId);
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null; setMarquee(null);
    if (d.tool === 'eraser' && d.erased.length) push({ before: d.erased, after: [] });
    if (d.tool === 'select') {
      if (d.el && draft.length) change(d.moving, draft.map(thin));
    } else if (d.el) {
      let el = thin(d.el);
      const tiny = el.k === 'pen' || el.k === 'hl' ? false : Math.hypot(el.a![2] - el.a![0], el.a![3] - el.a![1]) < 4;
      if (el.k === 'frame') el = { ...el, t: 'Frame' };
      if (!tiny) { add([el]); if (el.k === 'frame') { setTool('select'); setSelected([el.id]); } }
    }
    setDraft([]);
  };

  const apply = (from: El[], to: El[]) => {
    const keep = new Set(to.map((e) => e.id));
    const gone = from.filter((e) => !keep.has(e.id)).map((e) => e.id);
    if (gone.length) onRemove(gone);
    to.forEach(onUpsert);
  };
  const doUndo = () => { const a = undo.current.pop(); if (!a) return; apply(a.after, a.before); redo.current.push(a); setSelected([]); bump((n) => n + 1); };
  const doRedo = () => { const a = redo.current.pop(); if (!a) return; apply(a.before, a.after); undo.current.push(a); setSelected([]); bump((n) => n + 1); };
  const clearAll = () => {
    if (!els.length || !confirm('Clear everything on this page for everyone?')) return;
    const gone = [...els]; onClear(); push({ before: gone, after: [] });
  };
  const everything = () => {
    const boxes = [slide, ...els.map(bounds)];
    const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y));
    return { x: x - 40, y: y - 40, w: Math.max(...boxes.map((b) => b.x + b.w)) - x + 80, h: Math.max(...boxes.map((b) => b.y + b.h)) - y + 80 };
  };
  const showAll = () => { const b = everything(); look(() => ({ z: Math.min(cw / b.w, ch / b.h) / fit, cx: b.x + b.w / 2, cy: b.y + b.h / 2 })); };
  /** Saves the whole page, including what lies outside it, as a picture. */
  const exportPng = () => {
    const b = everything(), k = Math.min(1, 4000 / Math.max(b.w, b.h));
    const copy = svg.current!.cloneNode(true) as SVGSVGElement;
    copy.querySelectorAll('[data-ui]').forEach((n) => n.remove());
    copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    copy.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`);
    copy.setAttribute('width', String(Math.round(b.w * k))); copy.setAttribute('height', String(Math.round(b.h * k)));
    const back = copy.querySelector('[data-paper]');
    back?.setAttribute('x', String(b.x)); back?.setAttribute('y', String(b.y)); back?.setAttribute('width', String(b.w)); back?.setAttribute('height', String(b.h));
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d')!.drawImage(img, 0, 0);
      try { const a = document.createElement('a'); a.href = c.toDataURL('image/png'); a.download = `codiq-board-${new Date().toISOString().slice(0, 10)}.png`; a.click(); } catch { setError('This browser could not save the picture.'); }
    };
    img.onerror = () => setError('This browser could not save the picture.');
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  };

  // Keyboard shortcuts, also handy on the tablet's express keys (most can be set to send Ctrl+Z, E, P...)
  useEffect(() => {
    const typingIn = (t: EventTarget | null) => !!(t as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable="true"]');
    const onKey = (e: KeyboardEvent) => {
      if (typingIn(e.target)) return;
      const k = e.key.toLowerCase();
      if (k === ' ') { e.preventDefault(); setSpace(true); return; }
      if (!canDraw) return;
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); }
        else if (k === 'y') { e.preventDefault(); doRedo(); }
        else if (k === 'd') { e.preventDefault(); duplicate(chosen()); }
        else if (k === 'a') { e.preventDefault(); setTool('select'); setSelected(current.current.map((s) => s.id)); }
        else if (k === 'c') clipboard.current = chosen();
        else if (k === 'x') { clipboard.current = chosen(); drop(chosen()); }
        return;
      }
      if (k === 'delete' || k === 'backspace') { drop(chosen()); return; }
      if (k === 'escape') { setSelected([]); setPalette(false); return; }
      if (k === 'tab') { const one = chosen(); if (one.length === 1 && one[0].k === 'node') { e.preventDefault(); branch(one[0]); } return; }
      if (k.startsWith('arrow') && selected.length) {
        e.preventDefault();
        const step = e.shiftKey ? 40 : 8, list = chosen();
        change(list, list.map((s) => shift(s, k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0, k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0)));
        return;
      }
      if (k === 'i') { document.getElementById('codiq-board-image')?.click(); return; }
      const found = TOOLS.find((x) => x?.key === k);
      if (found) { setTool(found.id); setSelected([]); }
    };
    const onUp = (e: KeyboardEvent) => { if (e.key === ' ') setSpace(false); };
    const onPaste = (e: ClipboardEvent) => {
      if (!canDraw || typingIn(e.target)) return;
      const file = [...(e.clipboardData?.files ?? [])].find((f) => f.type.startsWith('image/'));
      if (file) { e.preventDefault(); void addImage(file); return; }
      if (clipboard.current.length) { e.preventDefault(); duplicate(clipboard.current); return; }
      const text = e.clipboardData?.getData('text')?.trim();
      if (text) { e.preventDefault(); add([{ id: uid(), k: 'note', c: color, w: BOX_FONT, a: [Math.round(view.cx - NOTE_W / 2), Math.round(view.cy - NOTE_H / 2)], t: text.slice(0, 400) }]); }
    };
    window.addEventListener('keydown', onKey); window.addEventListener('keyup', onUp); window.addEventListener('paste', onPaste);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onUp); window.removeEventListener('paste', onPaste); };
  });

  const moved = new Map(draft.map((e) => [e.id, e]));
  const shown = els.map((e) => moved.get(e.id) ?? e);
  const fresh = draft.filter((e) => !els.some((s) => s.id === e.id));
  const all = [...shown, ...fresh];
  const sel = tool === 'select' ? all.filter((e) => selected.includes(e.id)) : [];
  const one = sel.length === 1 ? sel[0] : undefined;
  const cursor = !canDraw || tool === 'hand' || space ? 'cursor-grab active:cursor-grabbing' : tool === 'select' ? 'cursor-default' : TYPED.includes(tool) ? 'cursor-text' : 'cursor-none';
  const showTip = canDraw && !space && tip && !(['select', 'hand', ...TYPED] as string[]).includes(tip.eraser ? 'eraser' : tool);
  const left = (x: number) => (x - vx) * scale;
  const top = (y: number) => (y - vy) * scale;
  const dot = Math.max((tool === 'hl' ? WIDTHS[size] * 1.5 : WIDTHS[size] / 2), 4.5 / scale);
  const editStyle = (k: Tool) => {
    const w = k === 'note' ? NOTE_W : k === 'check' ? CHECK_W : NODE_W;
    const h = k === 'note' ? NOTE_H : k === 'node' ? NODE_H : Math.max(160, ((typing?.edit?.t ?? '').split('\n').length + 2) * CHECK_ROW);
    const box = typing?.edit && (k === 'node') ? bounds(typing.edit) : null;
    return { left: left(typing!.x), top: top(typing!.y), width: Math.max(180, (box?.w ?? w) * scale), height: Math.max(56, (box?.h ?? h) * scale), fontSize: Math.max(13, BOX_FONT * scale), borderColor: typing?.edit?.c ?? color };
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div ref={wrap} className="relative min-h-0 flex-1 overflow-hidden rounded-lg bg-[#fff] shadow-lg"
        onDragOver={(e) => { if (canDraw) e.preventDefault(); }}
        onDrop={(e) => { if (!canDraw) return; e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { const p = at(e.clientX, e.clientY); void addImage(f, p.x, p.y); } }}>
        <svg ref={attach} viewBox={`${vx} ${vy} ${vw} ${vh}`} className={cx('absolute inset-0 size-full touch-none select-none', cursor)}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setTip(null)} onContextMenu={(e) => e.preventDefault()}
          onDoubleClick={(e) => { if (!canDraw || tool !== 'select') return; const { x, y } = at(e.clientX, e.clientY); const f = topAt(x, y); if (f) startEdit(f); }}>
          <defs><pattern id="codiq-dots" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="20" cy="20" r="1.6" fill="#c9c6be" /></pattern></defs>
          <rect data-paper x={vx} y={vy} width={vw} height={vh} fill="#fff" />
          {grid && !bg && scale > 0.18 && <rect data-ui x={vx} y={vy} width={vw} height={vh} fill="url(#codiq-dots)" />}
          {bg && <>
            <rect x={0} y={0} width={W} height={H} fill="#fff" stroke="#d9d4ca" strokeWidth={2} />
            <image href={bg} x={slide.x} y={slide.y} width={slide.w} height={slide.h} />
          </>}
          {all.map((e) => {
            const parent = e.up ? all.find((p) => p.id === e.up) : undefined;
            if (!parent) return null;
            const a = bounds(parent), b = bounds(e), right = b.x + b.w / 2 >= a.x + a.w / 2;
            const x1 = right ? a.x + a.w : a.x, y1 = a.y + a.h / 2, x2 = right ? b.x : b.x + b.w, y2 = b.y + b.h / 2, m = (x1 + x2) / 2;
            return <path key={`up-${e.id}`} d={`M${x1} ${y1}C${m} ${y1} ${m} ${y2} ${x2} ${y2}`} fill="none" stroke={e.c} strokeWidth={3} />;
          })}
          {all.map((e) => (typing?.id === e.id ? null : <Shape key={e.id} e={e} img={e.k === 'image' ? images[e.t ?? ''] : undefined} />))}
          <g data-ui pointerEvents="none">
            {sel.map((e) => { const b = bounds(e); return <rect key={e.id} x={b.x - 6 / scale} y={b.y - 6 / scale} width={b.w + 12 / scale} height={b.h + 12 / scale} fill="none" stroke="#2b62b3" strokeWidth={1.5 / scale} strokeDasharray={`${6 / scale} ${4 / scale}`} />; })}
            {one && RESIZABLE.includes(one.k) && (() => { const b = bounds(one), line = one.k === 'line' || one.k === 'arrow'; return <circle cx={line ? one.a![2] : b.x + b.w} cy={line ? one.a![3] : b.y + b.h} r={9 / scale} fill="#fff" stroke="#2b62b3" strokeWidth={3 / scale} />; })()}
            {marquee && <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="#2b62b3" fillOpacity={0.08} stroke="#2b62b3" strokeWidth={1 / scale} />}
            {lasers.map((l) => (
              <g key={l.n} transform={`translate(${l.x} ${l.y})`}>
                {l.arrow ? <path transform={`scale(${1.4 / scale})`} d="M0 0V17L4.5 13L7.5 20L10.5 18.7L7.5 12H13Z" fill="#1c1d21" stroke="#fff" strokeWidth={1.5} /> : <>
                  <circle r={22} fill="#b3402a" opacity={0.2} /><circle r={9} fill="#b3402a" />
                  {!l.host && <text y={-18} textAnchor="middle" fontSize={24} fontWeight={700} fill="#b3402a">{l.n}</text>}
                </>}
              </g>
            ))}
            {showTip && (
              <g transform={`translate(${tip.x} ${tip.y})`}>
                {tip.eraser
                  ? <circle r={14 / scale} fill="#fff" fillOpacity={0.6} stroke="#1c1d21" strokeWidth={2 / scale} />
                  : <>
                    <circle r={dot} fill={tool === 'laser' ? '#b3402a' : color} fillOpacity={tool === 'hl' ? 0.35 : 1} />
                    <circle r={dot + 2.5 / scale} fill="none" stroke="#fff" strokeWidth={1.5 / scale} />
                    <circle r={dot + 4 / scale} fill="none" stroke="#1c1d21" strokeOpacity={0.6} strokeWidth={1.2 / scale} />
                  </>}
              </g>
            )}
          </g>
        </svg>
        {!clean && (
          <div className="absolute end-1 top-14 bottom-2 w-4 touch-none rounded-full bg-black/5" title="Scroll down for more space"
            onPointerDown={(e) => {
              const r = e.currentTarget.getBoundingClientRect(), at = bar.from + ((e.clientY - r.top) / r.height) * bar.span;
              // A click beside the handle jumps there; holding and moving drags
              let cy = view.cy;
              if (at < vy || at > vy + vh) { cy = at; look((v) => ({ ...v, cy })); }
              scrolling.current = { y: e.clientY, cy, span: bar.span, track: r.height };
              try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
            }}
            onPointerMove={(e) => { const g = scrolling.current; if (g) look((v) => ({ ...v, cy: g.cy + ((e.clientY - g.y) / g.track) * g.span })); }}
            onPointerUp={() => { scrolling.current = null; }} onPointerCancel={() => { scrolling.current = null; }}>
            <div role="scrollbar" aria-label="Scroll the board" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(((vy - bar.from) / bar.span) * 100)} tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); scrollDown((e.key === 'ArrowDown' ? 1 : -1) * vh * 0.25); } }}
              className="absolute inset-x-0.5 min-h-8 cursor-grab rounded-full bg-black/30 hover:bg-black/45 active:cursor-grabbing"
              style={{ top: `${((vy - bar.from) / bar.span) * 100}%`, height: `${(vh / bar.span) * 100}%` }} />
          </div>
        )}
        {typing && (typing.k === 'note' || typing.k === 'check' || typing.k === 'node'
          ? <textarea autoFocus aria-label={typing.k === 'check' ? 'Checklist, one item per line' : 'Text'} dir="auto" maxLength={400} defaultValue={typing.edit?.t ?? ''} onFocus={(e) => e.currentTarget.select()}
            placeholder={typing.k === 'check' ? 'One item per line. Ctrl+Enter when done.' : ''}
            className="absolute resize-none rounded-md border-2 bg-[#fff] p-2 leading-[1.3] text-[#1c1d21] shadow-lg outline-none" style={editStyle(typing.k)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (typing.k === 'node' ? !e.shiftKey : e.ctrlKey || e.metaKey)) { e.preventDefault(); commitText(e.currentTarget.value); } if (e.key === 'Escape') cancelText(); }}
            onChange={(e) => typingLive(e.currentTarget.value)}
            onBlur={(e) => commitText(e.currentTarget.value)} />
          : typing.k === 'frame'
          ? <input autoFocus aria-label="Frame name" dir="auto" maxLength={200} defaultValue={typing.edit?.t ?? ''} className="absolute rounded border border-[#2b62b3] bg-[#fff] px-1 font-mono font-semibold outline-none"
            style={{ left: left(typing.x), top: top(typing.y), color: typing.edit?.c ?? color, fontSize: Math.max(13, 28 * scale), minWidth: 140 }}
            onKeyDown={(e) => { if (e.key === 'Enter') commitText(e.currentTarget.value); if (e.key === 'Escape') cancelText(); }}
            onChange={(e) => typingLive(e.currentTarget.value)}
            onBlur={(e) => commitText(e.currentTarget.value)} />
          : <textarea ref={grow} autoFocus aria-label="Text" dir="auto" wrap="off" rows={1} maxLength={400} defaultValue={typing.edit?.t ?? ''}
            title="Enter for a new line. Click outside or press Ctrl+Enter when done."
            className="absolute resize-none overflow-hidden rounded border border-[#2b62b3] bg-[#fff] px-1 font-mono leading-[1.3] font-semibold whitespace-pre outline-none"
            style={{ left: left(typing.x), top: top(typing.y), color: typing.edit?.c ?? color, fontSize: Math.max(13, (typing.edit?.w ?? FONTS[size]) * scale), minWidth: 140 }}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); commitText(e.currentTarget.value); } if (e.key === 'Escape') cancelText(); }}
            onChange={(e) => { grow(e.currentTarget); typingLive(e.currentTarget.value); }}
            onBlur={(e) => commitText(e.currentTarget.value)} />
        )}
        {sel.length > 0 && !typing && (
          <div className={cx(pill, 'absolute top-2 left-1/2 -translate-x-1/2')}>
            {one?.k === 'node' && <button className={cx(btn, 'px-3 text-sm font-bold')} onClick={() => branch(one)}>+ Branch</button>}
            {one && ['text', 'note', 'check', 'node', 'frame'].includes(one.k) && <button className={cx(btn, 'px-3 text-sm font-bold')} onClick={() => startEdit(one)}>Edit</button>}
            <button className={cx(btn, 'px-3 text-sm font-bold')} onClick={() => duplicate(chosen())}>Duplicate</button>
            <button className={cx(btn, 'px-3 text-sm font-bold text-[#b3402a]')} onClick={() => drop(chosen())}>Delete</button>
          </div>
        )}
        {!clean && bare && (
          <button onClick={() => setBare(false)} className="absolute bottom-2 start-1/2 -translate-x-1/2 rounded-full bg-[#1c1d21]/85 px-4 py-2 text-sm font-bold text-white shadow-lg hover:bg-[#1c1d21]">Show tools</button>
        )}
        {!lead && !following && cam && <button onClick={() => setFollowing(true)} className="absolute top-2 end-2 rounded-xl bg-[#2b62b3] px-4 py-2 text-sm font-bold text-white shadow-lg">Follow instructor</button>}
        {error && <p role="alert" className="absolute bottom-2 start-2 rounded-lg bg-[#1c1d21] px-3 py-2 text-sm text-white">{error}</p>}
      </div>

      {!clean && !bare && <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
        {pages && (pages.canTurn || pages.total > 1) && (
          <div className={pill}>
            {pages.canTurn && <button aria-label="Previous page" disabled={pages.n <= 1} onClick={() => pages.go(pages.n - 1)} className={btn}><Icon d="M15 6l-6 6 6 6" /></button>}
            <span className="px-2 font-mono text-xs font-bold whitespace-nowrap">Page {pages.n} / {pages.total}</span>
            {pages.canTurn && <button aria-label="Next page" disabled={pages.n >= pages.total} onClick={() => pages.go(pages.n + 1)} className={btn}><Icon d="M9 6l6 6-6 6" /></button>}
            {pages.canTurn && <button aria-label="New page" title="New page" disabled={pages.total >= 30} onClick={pages.add} className={btn}><Icon d="M12 5v14M5 12h14" /></button>}
          </div>
        )}
        {canDraw && (
          <div className={cx(pill, 'relative max-w-full flex-wrap justify-center max-lg:order-first')} role="toolbar" aria-label="Whiteboard tools">
            {TOOLS.map((t, i) => t ? (
              <button key={t.id} title={`${t.label} (${t.key.toUpperCase()})`} aria-label={t.label} aria-pressed={tool === t.id} onClick={() => { setTool(t.id); setSelected([]); }} className={cx(btn, tool === t.id && on)}><Icon d={t.d} /></button>
            ) : <span key={i} className="mx-0.5 h-7 w-px bg-black/10" />)}
            <label title="Picture (I). You can also paste or drop one" className={cx(btn, 'cursor-pointer')}>
              <Icon d="M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01" />
              <input id="codiq-board-image" type="file" accept="image/*" aria-label="Add a picture" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void addImage(f); e.target.value = ''; }} />
            </label>
            {sep}
            <button aria-label="Color and size" title="Color and size" aria-expanded={palette} onClick={() => setPalette(!palette)} className={btn}><span className="size-6 rounded-full ring-2 ring-black/15" style={{ background: color }} /></button>
            {palette && (
              <div className={cx(pill, 'absolute end-0 bottom-full z-20 mb-2 flex-col gap-1 p-2')}>
                <div className="flex gap-1">{COLORS.map((c) => <button key={c} aria-label={`Color ${c}`} aria-pressed={color === c} onClick={() => { setColor(c); setPalette(false); const list = chosen(); if (list.length) change(list, list.map((s) => ({ ...s, c }))); }} className={cx(btn, color === c && 'bg-black/10')}><span className="size-6 rounded-full" style={{ background: c }} /></button>)}</div>
                <div className="flex justify-center gap-1">{WIDTHS.map((w, i) => <button key={w} aria-label={`Size ${i + 1}`} aria-pressed={size === i} onClick={() => setSize(i)} className={cx(btn, size === i && 'bg-black/10')}><span className="rounded-full bg-[#2a2b30]" style={{ width: 6 + i * 6, height: 6 + i * 6 }} /></button>)}</div>
              </div>
            )}
          </div>
        )}
        <div className={pill}>
          {canDraw && <>
            <button title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!undo.current.length} onClick={doUndo} className={btn}><Icon d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" /></button>
            <button title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!redo.current.length} onClick={doRedo} className={btn}><Icon d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3" /></button>
            {sep}
          </>}
          <button aria-label="Zoom out" disabled={view.z <= MIN_ZOOM} onClick={() => zoomBy(1 / 1.25)} className={btn}><Icon d="M5 12h14" /></button>
          <button title={bg ? 'Slide across the whole width' : 'Back to the page at 100%'} onClick={() => { setMine(null); setFollowing(false); }} className={cx(btn, 'min-w-14 font-mono text-xs font-bold')}>{Math.round((view.z / home.z) * 100)}%</button>
          <button aria-label="Zoom in" disabled={view.z >= MAX_ZOOM} onClick={() => zoomBy(1.25)} className={btn}><Icon d="M12 5v14M5 12h14" /></button>
          <button title={bg ? 'Show the whole slide' : 'Show everything'} aria-label={bg ? 'Show the whole slide' : 'Show everything'} onClick={showAll} className={btn}><Icon d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5M9 9h6v6H9z" /></button>
          {!bg && <button title="Dot grid" aria-label="Dot grid" aria-pressed={grid} onClick={() => setGrid(!grid)} className={cx(btn, grid && 'bg-black/10')}><Icon d="M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01" /></button>}
          <button title="Save as picture" aria-label="Save as picture" onClick={exportPng} className={btn}><Icon d="M12 4v11M7 11l5 5 5-5M5 20h14" /></button>
          <button title="Hide the tools" aria-label="Hide the tools" onClick={() => { setBare(true); setPalette(false); }} className={btn}><Icon d="M6 9l6 6 6-6" /></button>
          {canDraw && <button title="Clear page" aria-label="Clear page" onClick={clearAll} className={btn}><Icon d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></button>}
        </div>
      </div>}
    </div>
  );
}
