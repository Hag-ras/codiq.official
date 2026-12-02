'use client';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { cx } from '@/components/ui';
import { COLORS, H, NOTE_H, NOTE_W, W, hit, uid, type El, type Kind } from './types';

type Tool = 'select' | 'hand' | 'laser' | 'eraser' | Kind;
type Action = { k: 'add'; els: El[] } | { k: 'del'; els: El[] } | { k: 'mod'; before: El; after: El };
export type Laser = { x: number; y: number; n: string; at: number };

const TOOLS: ({ id: Tool; label: string; key: string; d: string } | null)[] = [
  { id: 'select', label: 'Select and move', key: 'v', d: 'M5 3l5.5 17 2.5-7 7-2.5z' },
  { id: 'hand', label: 'Pan', key: 'h', d: 'M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3' },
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
  null,
  { id: 'eraser', label: 'Eraser', key: 'e', d: 'M16 3l5 5-10 11H5l-2-2zM9 10l5 5' },
  { id: 'laser', label: 'Laser pointer', key: 'q', d: 'M12 9a3 3 0 100 6 3 3 0 000-6zM12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2' },
];
const WIDTHS = [3, 6, 12];
const FONTS = [30, 46, 68];
const NOTE_FONT = 28;
const MAX_ZOOM = 4;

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

const Shape = memo(function Shape({ e }: { e: El }) {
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
  if (e.k === 'rect') return <rect x={Math.min(a[0], a[2])} y={Math.min(a[1], a[3])} width={Math.abs(a[2] - a[0])} height={Math.abs(a[3] - a[1])} rx={4} {...common} />;
  if (e.k === 'diamond') { const mx = (a[0] + a[2]) / 2, my = (a[1] + a[3]) / 2; return <path d={`M${mx} ${a[1]}L${a[2]} ${my}L${mx} ${a[3]}L${a[0]} ${my}Z`} {...common} />; }
  if (e.k === 'ellipse') return <ellipse cx={(a[0] + a[2]) / 2} cy={(a[1] + a[3]) / 2} rx={Math.abs(a[2] - a[0]) / 2} ry={Math.abs(a[3] - a[1]) / 2} {...common} />;
  if (e.k === 'note') return (
    <g>
      <rect x={a[0]} y={a[1]} width={NOTE_W} height={NOTE_H} rx={10} fill="#fff" />
      <rect x={a[0]} y={a[1]} width={NOTE_W} height={NOTE_H} rx={10} fill={e.c} fillOpacity={0.18} stroke={e.c} strokeOpacity={0.45} strokeWidth={2} />
      <foreignObject x={a[0] + 14} y={a[1] + 12} width={NOTE_W - 28} height={NOTE_H - 24}>
        <div dir="auto" style={{ fontSize: NOTE_FONT, lineHeight: 1.3, color: '#1c1d21', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', overflow: 'hidden', height: '100%' }}>{e.t}</div>
      </foreignObject>
    </g>
  );
  return <text x={a[0]} y={a[1]} fill={e.c} fontSize={e.w} fontFamily="var(--font-mono), monospace" fontWeight={600}>{e.t}</text>;
});

/** The box around a shape, for the selection outline. */
const bounds = (e: El) => {
  const a = e.a ?? [];
  if (e.k === 'pen' || e.k === 'hl') {
    const p = e.p ?? [], xs = p.filter((_, i) => i % 2 === 0), ys = p.filter((_, i) => i % 2 === 1);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  if (e.k === 'note') return { x: a[0], y: a[1], w: NOTE_W, h: NOTE_H };
  if (e.k === 'text') return { x: a[0], y: a[1] - e.w, w: (e.t?.length ?? 1) * e.w * 0.6, h: e.w * 1.3 };
  return { x: Math.min(a[0], a[2]), y: Math.min(a[1], a[3]), w: Math.abs(a[2] - a[0]), h: Math.abs(a[3] - a[1]) };
};
const shift = (e: El, dx: number, dy: number): El => ({
  ...e,
  p: e.p?.map((v, i) => Math.round(v + (i % 2 ? dy : dx))),
  a: e.a?.map((v, i) => Math.round(v + (i % 2 ? dy : dx))),
});
/** Drops every other middle point until the stroke fits in one data message. */
const thin = (e: El) => {
  let el = e;
  while (JSON.stringify(el).length > 12000 && el.p && el.p.length > 8) {
    const n = el.p.length / 2, keep = (i: number) => i === 0 || i === n - 1 || i % 2 === 0;
    el = { ...el, p: el.p.filter((_, i) => keep(Math.floor(i / 2))), q: el.q?.filter((_, i) => keep(i)) };
  }
  return el;
};

/** Fits a 16:9 box inside its parent, as large as it can be. */
function Fit({ children, ratio = 16 / 9 }: { children: React.ReactNode; ratio?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, h = el.clientHeight;
      setBox(w / h > ratio ? { w: h * ratio, h } : { w, h: w / ratio });
    });
    ro.observe(el); return () => ro.disconnect();
  }, [ratio]);
  return <div ref={ref} className="grid min-h-0 flex-1 place-items-center overflow-hidden"><div style={{ width: box.w, height: box.h, containerType: 'inline-size' }} className="relative overflow-hidden rounded-lg bg-[#fff] shadow-lg">{box.w > 0 && children}</div></div>;
}

const Icon = ({ d }: { d: string }) => <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const pill = 'flex items-center gap-0.5 rounded-xl border border-black/10 bg-[#fbfbfa] p-1 text-[#2a2b30] shadow-lg';
const btn = 'grid h-9 min-w-9 shrink-0 place-items-center rounded-lg transition-colors hover:bg-black/5 disabled:opacity-30 disabled:hover:bg-transparent';
const on = 'bg-[#2b62b3] text-white hover:bg-[#2b62b3]';

/**
 * Whiteboard. Everything is drawn in a fixed 1600x900 space so it looks the same on every screen.
 * The owner of the board (the host, or anyone while drawing is allowed) gets the toolbar.
 * `bg` is an optional slide image drawn behind the shapes. Zoom and pan are each viewer's own.
 */
export function Board({ els, bg, bgRatio, canDraw, lasers, boardKey, pages, onUpsert, onRemove, onClear, onLaser }: {
  els: El[]; bg: string | null; bgRatio: number; canDraw: boolean; lasers: Laser[]; boardKey: string;
  /** Pages of the blank board. Left out while slides are shown (they have their own page buttons). */
  pages?: { n: number; total: number; canTurn: boolean; go: (n: number) => void; add: () => void };
  onUpsert: (e: El) => void; onRemove: (ids: string[]) => void; onClear: () => void; onLaser: (x: number, y: number) => void;
}) {
  const svg = useRef<SVGSVGElement | null>(null);
  const [svgEl, setSvgEl] = useState<SVGSVGElement | null>(null);
  const attach = useCallback((n: SVGSVGElement | null) => { svg.current = n; setSvgEl(n); }, []);
  const [tool, setTool] = useState<Tool>('pen');
  const [color, setColor] = useState(COLORS[1]);
  const [size, setSize] = useState(1);
  const [palette, setPalette] = useState(false);
  const [grid, setGrid] = useState(true);
  const [view, setView] = useState({ z: 1, x: 0, y: 0 });
  const [draft, setDraft] = useState<El | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [typing, setTyping] = useState<{ x: number; y: number; k: 'text' | 'note'; edit?: El } | null>(null);
  /** Where the pen or mouse is. Drawn by us because many tablet drivers show no system cursor for the stylus. */
  const [tip, setTip] = useState<{ x: number; y: number; eraser: boolean } | null>(null);
  const [, bump] = useState(0);
  const undo = useRef<Action[]>([]);
  const redo = useRef<Action[]>([]);
  const drag = useRef<{ id: number; tool: Tool; el: El | null; before: El | null; erased: El[]; lastSend: number; x: number; y: number; cx: number; cy: number } | null>(null);
  const current = useRef(els);
  current.current = els;
  const penSeen = useRef(0);
  const lastLaser = useRef(0);

  useEffect(() => { undo.current = []; redo.current = []; drag.current = null; setDraft(null); setTyping(null); setSelected(null); bump((n) => n + 1); }, [boardKey]);

  const clampView = (z: number, x: number, y: number) => {
    const zz = Math.max(1, Math.min(MAX_ZOOM, z));
    return { z: zz, x: Math.max(0, Math.min(W - W / zz, x)), y: Math.max(0, Math.min(H - H / zz, y)) };
  };
  /** Zooms keeping the point at (fx, fy), given as a 0-1 position on screen, where it is. */
  const zoomBy = (factor: number, fx = 0.5, fy = 0.5) => setView((v) => {
    const z = Math.max(1, Math.min(MAX_ZOOM, v.z * factor));
    return clampView(z, v.x + (fx * W) / v.z - (fx * W) / z, v.y + (fy * H) / v.z - (fy * H) / z);
  });

  // Wheel pans, Ctrl+wheel (or pinch on a trackpad) zooms. Needs a non-passive listener to stop the page from zooming.
  useEffect(() => {
    const el = svgEl; if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomBy(Math.exp(-e.deltaY / 200), (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      else setView((v) => clampView(v.z, v.x + (e.deltaX / r.width) * (W / v.z), v.y + (e.deltaY / r.height) * (H / v.z)));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const at = (clientX: number, clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: Math.round(view.x + ((clientX - r.left) / r.width) * (W / view.z)), y: Math.round(view.y + ((clientY - r.top) / r.height) * (H / view.z)) };
  };
  const push = (a: Action) => { undo.current.push(a); redo.current = []; bump((n) => n + 1); };
  const topAt = (x: number, y: number) => [...current.current].reverse().find((e) => hit(e, x, y, 14 / view.z) || ((e.k === 'rect' || e.k === 'ellipse' || e.k === 'diamond') && inside(e, x, y)));
  const inside = (e: El, x: number, y: number) => { const b = bounds(e); return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h; };

  const erase = (x: number, y: number) => {
    const d = drag.current!;
    const gone = current.current.filter((e) => !d.erased.some((g) => g.id === e.id) && hit(e, x, y, 16 / view.z));
    if (gone.length) { d.erased.push(...gone); onRemove(gone.map((g) => g.id)); }
  };

  const commitText = (value: string) => {
    if (!typing) return;
    const t = value.trim();
    if (typing.edit) {
      if (!t) { onRemove([typing.edit.id]); push({ k: 'del', els: [typing.edit] }); }
      else if (t !== typing.edit.t) { const after = { ...typing.edit, t }; onUpsert(after); push({ k: 'mod', before: typing.edit, after }); }
    } else if (t) {
      const el: El = typing.k === 'note'
        ? { id: uid(), k: 'note', c: color, w: NOTE_FONT, a: [typing.x, typing.y], t: t.slice(0, 400) }
        : { id: uid(), k: 'text', c: color, w: FONTS[size], a: [typing.x, typing.y + FONTS[size]], t: t.slice(0, 200) };
      onUpsert(el); push({ k: 'add', els: [el] });
    }
    setTyping(null);
  };

  const down = (e: React.PointerEvent) => {
    if (typing) return;
    if (e.pointerType === 'pen') penSeen.current = Date.now();
    else if (e.pointerType === 'touch' && Date.now() - penSeen.current < 1500) return; // the hand resting on the tablet while drawing
    if (drag.current) return;
    e.preventDefault();
    setPalette(false);
    const { x, y } = at(e.clientX, e.clientY);
    // The pen's eraser end and the middle mouse button work whatever tool is chosen
    const use: Tool = !canDraw || e.button === 1 ? 'hand' : e.button === 5 || (e.pointerType === 'pen' && e.buttons & 32) ? 'eraser' : tool;
    if (e.button === 2) return;
    svg.current!.setPointerCapture(e.pointerId);
    drag.current = { id: e.pointerId, tool: use, el: null, before: null, erased: [], lastSend: 0, x, y, cx: e.clientX, cy: e.clientY };
    if (use === 'hand') return;
    if (use === 'laser') { onLaser(x, y); return; }
    if (use === 'eraser') { erase(x, y); return; }
    if (use === 'select') {
      const found = topAt(x, y);
      setSelected(found?.id ?? null);
      if (found) drag.current.before = found;
      return;
    }
    if (use === 'text' || use === 'note') { drag.current = null; setTyping({ x, y, k: use }); return; }
    const w = WIDTHS[size];
    const el: El = use === 'pen' || use === 'hl'
      ? { id: uid(), k: use, c: color, w, p: [x, y], ...(use === 'pen' && e.pointerType === 'pen' ? { q: [Math.round(e.pressure * 100)] } : {}) }
      : { id: uid(), k: use, c: color, w, a: [x, y, x, y] };
    drag.current.el = el; setDraft(el);
  };

  const move = (e: React.PointerEvent) => {
    if (e.pointerType === 'pen') penSeen.current = Date.now();
    const { x, y } = at(e.clientX, e.clientY);
    const d = drag.current;
    if (canDraw && e.pointerType !== 'touch') setTip({ x, y, eraser: (d?.tool ?? tool) === 'eraser' });
    if (canDraw && (d?.tool ?? tool) === 'laser' && (d || e.pointerType !== 'touch')) { const now = Date.now(); if (now - lastLaser.current > 40) { lastLaser.current = now; onLaser(x, y); } }
    if (!d || d.id !== e.pointerId) return;
    if (d.tool === 'hand') {
      const r = svg.current!.getBoundingClientRect(), dx = e.clientX - d.cx, dy = e.clientY - d.cy;
      d.cx = e.clientX; d.cy = e.clientY;
      setView((v) => clampView(v.z, v.x - (dx / r.width) * (W / v.z), v.y - (dy / r.height) * (H / v.z)));
      return;
    }
    if (d.tool === 'eraser') { erase(x, y); return; }
    if (d.tool === 'select') {
      if (!d.before || Math.hypot(x - d.x, y - d.y) < 3) return;
      d.el = shift(d.before, x - d.x, y - d.y); setDraft(d.el);
    } else {
      if (!d.el) return;
      let el = d.el;
      if (el.k === 'pen' || el.k === 'hl') {
        // Take every sample the tablet reported since the last frame, so fast handwriting stays round
        const native = e.nativeEvent;
        const samples = native.getCoalescedEvents?.() ?? [];
        const p = [...el.p!], q = el.q ? [...el.q] : undefined;
        for (const s of samples.length ? samples : [native]) {
          const pt = at(s.clientX, s.clientY);
          if (Math.hypot(pt.x - p[p.length - 2], pt.y - p[p.length - 1]) < 2.5) continue;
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
      d.el = el; setDraft(el);
    }
    const now = Date.now();
    if (now - d.lastSend > 90 && JSON.stringify(d.el).length < 12000) { d.lastSend = now; onUpsert(d.el); }
  };

  const up = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    if (d.tool === 'eraser' && d.erased.length) push({ k: 'del', els: d.erased });
    if (d.el) {
      const el = thin(d.el);
      if (d.before) { onUpsert(el); push({ k: 'mod', before: d.before, after: el }); }
      else {
        const tiny = el.k === 'pen' || el.k === 'hl' ? false : Math.hypot(el.a![2] - el.a![0], el.a![3] - el.a![1]) < 4;
        if (!tiny) { onUpsert(el); push({ k: 'add', els: [el] }); }
      }
    }
    setDraft(null);
  };

  const apply = (a: Action, inverse: boolean) => {
    if (a.k === 'mod') { onUpsert(inverse ? a.before : a.after); return; }
    const add = (a.k === 'add') !== inverse;
    if (add) a.els.forEach(onUpsert); else onRemove(a.els.map((e) => e.id));
  };
  const doUndo = () => { const a = undo.current.pop(); if (!a) return; apply(a, true); redo.current.push(a); bump((n) => n + 1); };
  const doRedo = () => { const a = redo.current.pop(); if (!a) return; apply(a, false); undo.current.push(a); bump((n) => n + 1); };
  const removeSelected = () => { const el = current.current.find((x) => x.id === selected); if (!el) return; onRemove([el.id]); push({ k: 'del', els: [el] }); setSelected(null); };
  const clearAll = () => {
    if (!els.length || !confirm('Clear everything on this page for everyone?')) return;
    const gone = [...els]; onClear(); push({ k: 'del', els: gone });
  };

  // Keyboard shortcuts, also handy on the tablet's express keys (most can be set to send Ctrl+Z, E, P...)
  useEffect(() => {
    if (!canDraw) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
      const k = e.key.toLowerCase();
      if (e.ctrlKey || e.metaKey) {
        if (k === 'z') { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); }
        else if (k === 'y') { e.preventDefault(); doRedo(); }
        return;
      }
      if (k === 'delete' || k === 'backspace') { removeSelected(); return; }
      const found = TOOLS.find((x) => x?.key === k);
      if (found) setTool(found.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const shownEls = draft ? els.filter((e) => e.id !== draft.id) : els;
  const sel = tool === 'select' && selected ? (draft?.id === selected ? draft : els.find((e) => e.id === selected)) : undefined;
  const box = sel ? bounds(sel) : null;
  const cursor = !canDraw || tool === 'hand' ? 'cursor-grab active:cursor-grabbing' : tool === 'select' ? 'cursor-default' : tool === 'text' || tool === 'note' ? 'cursor-text' : 'cursor-none';
  const showTip = canDraw && tip && !['select', 'hand', 'text', 'note'].includes(tip.eraser ? 'eraser' : tool);
  const left = (x: number) => `${((x - view.x) / (W / view.z)) * 100}%`;
  const top = (y: number) => `${((y - view.y) / (H / view.z)) * 100}%`;
  const cqw = (units: number) => `${(units / (W / view.z)) * 100}cqw`;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <Fit>
        <svg ref={attach} viewBox={`${view.x} ${view.y} ${W / view.z} ${H / view.z}`} className={cx('size-full touch-none select-none', cursor)}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setTip(null)} onContextMenu={(e) => e.preventDefault()}
          onDoubleClick={(e) => { if (!canDraw || tool !== 'select') return; const { x, y } = at(e.clientX, e.clientY); const f = topAt(x, y); if (f && (f.k === 'text' || f.k === 'note')) setTyping({ x: f.a![0], y: f.k === 'text' ? f.a![1] - f.w : f.a![1], k: f.k, edit: f }); }}>
          <defs><pattern id="codiq-dots" width="40" height="40" patternUnits="userSpaceOnUse"><circle cx="20" cy="20" r="1.6" fill="#c9c6be" /></pattern></defs>
          <rect width={W} height={H} fill="#fff" />
          {grid && !bg && <rect width={W} height={H} fill="url(#codiq-dots)" />}
          {bg && <image href={bg} x={bgRatio >= W / H ? 0 : (W - H * bgRatio) / 2} y={bgRatio >= W / H ? (H - W / bgRatio) / 2 : 0} width={bgRatio >= W / H ? W : H * bgRatio} height={bgRatio >= W / H ? W / bgRatio : H} />}
          {shownEls.map((e) => (typing?.edit?.id === e.id ? null : <Shape key={e.id} e={e} />))}
          {draft && <Shape e={draft} />}
          {box && <rect x={box.x - 10} y={box.y - 10} width={box.w + 20} height={box.h + 20} fill="none" stroke="#2b62b3" strokeWidth={2 / view.z} strokeDasharray={`${8 / view.z} ${6 / view.z}`} pointerEvents="none" />}
          {lasers.map((l) => (
            <g key={l.n} transform={`translate(${l.x} ${l.y})`} pointerEvents="none">
              <circle r={22} fill="#b3402a" opacity={0.2} /><circle r={9} fill="#b3402a" />
              <text y={-18} textAnchor="middle" fontSize={24} fontWeight={700} fill="#b3402a">{l.n}</text>
            </g>
          ))}
          {showTip && (
            <g transform={`translate(${tip.x} ${tip.y})`} pointerEvents="none">
              {tip.eraser
                ? <circle r={16 / view.z} fill="#fff" fillOpacity={0.6} stroke="#1c1d21" strokeWidth={2 / view.z} />
                : <>
                  <circle r={Math.max((tool === 'hl' ? WIDTHS[size] * 1.5 : WIDTHS[size] / 2), 4 / view.z)} fill={tool === 'laser' ? '#b3402a' : color} fillOpacity={tool === 'hl' ? 0.35 : 1} />
                  <circle r={Math.max((tool === 'hl' ? WIDTHS[size] * 1.5 : WIDTHS[size] / 2), 4 / view.z) + 3 / view.z} fill="none" stroke="#fff" strokeWidth={1.5 / view.z} />
                  <circle r={Math.max((tool === 'hl' ? WIDTHS[size] * 1.5 : WIDTHS[size] / 2), 4 / view.z) + 4.5 / view.z} fill="none" stroke="#1c1d21" strokeOpacity={0.55} strokeWidth={1.2 / view.z} />
                </>}
            </g>
          )}
        </svg>
        {typing && (typing.k === 'note'
          ? <textarea autoFocus aria-label="Note text" dir="auto" maxLength={400} defaultValue={typing.edit?.t ?? ''} className="absolute resize-none rounded-md border-2 bg-[#fff] p-[1cqw] leading-[1.3] text-[#1c1d21] shadow-lg outline-none"
            style={{ left: left(typing.x), top: top(typing.y), width: cqw(NOTE_W), height: cqw(NOTE_H), fontSize: cqw(NOTE_FONT), borderColor: typing.edit?.c ?? color }}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); commitText(e.currentTarget.value); } if (e.key === 'Escape') setTyping(null); }}
            onBlur={(e) => commitText(e.currentTarget.value)} />
          : <input autoFocus aria-label="Text" dir="auto" maxLength={200} defaultValue={typing.edit?.t ?? ''} className="absolute rounded border border-[#2b62b3] bg-[#fff] px-1 font-mono font-semibold outline-none"
            style={{ left: left(typing.x), top: top(typing.y), color: typing.edit?.c ?? color, fontSize: cqw(typing.edit?.w ?? FONTS[size]), minWidth: 120 }}
            onKeyDown={(e) => { if (e.key === 'Enter') commitText(e.currentTarget.value); if (e.key === 'Escape') setTyping(null); }}
            onBlur={(e) => commitText(e.currentTarget.value)} />
        )}
      </Fit>

      {(canDraw || pages) && (
        <div className="flex flex-wrap items-center justify-center gap-2 text-sm">
          {pages && (pages.canTurn || pages.total > 1) && (
            <div className={pill}>
              {pages.canTurn && <button aria-label="Previous page" disabled={pages.n <= 1} onClick={() => pages.go(pages.n - 1)} className={btn}><Icon d="M15 6l-6 6 6 6" /></button>}
              <span className="px-2 font-mono text-xs font-bold whitespace-nowrap">Page {pages.n} / {pages.total}</span>
              {pages.canTurn && <button aria-label="Next page" disabled={pages.n >= pages.total} onClick={() => pages.go(pages.n + 1)} className={btn}><Icon d="M9 6l6 6-6 6" /></button>}
              {pages.canTurn && <button aria-label="New page" title="New page" disabled={pages.total >= 30} onClick={pages.add} className={btn}><Icon d="M12 5v14M5 12h14" /></button>}
            </div>
          )}
          {canDraw && (
            <div className={cx(pill, 'relative max-w-full flex-wrap justify-center')} role="toolbar" aria-label="Whiteboard tools">
              {TOOLS.map((t, i) => t ? (
                <button key={t.id} title={`${t.label} (${t.key.toUpperCase()})`} aria-label={t.label} aria-pressed={tool === t.id} onClick={() => { setTool(t.id); setSelected(null); }} className={cx(btn, tool === t.id && on)}><Icon d={t.d} /></button>
              ) : <span key={i} className="mx-0.5 h-6 w-px bg-black/10" />)}
              <span className="mx-0.5 h-6 w-px bg-black/10" />
              <button aria-label="Color and size" title="Color and size" aria-expanded={palette} onClick={() => setPalette(!palette)} className={btn}><span className="size-5 rounded-full ring-2 ring-black/15" style={{ background: color }} /></button>
              {palette && (
                <div className={cx(pill, 'absolute end-0 bottom-full z-20 mb-2 flex-col gap-1 p-2')}>
                  <div className="flex gap-1">{COLORS.map((c) => <button key={c} aria-label={`Color ${c}`} aria-pressed={color === c} onClick={() => { setColor(c); setPalette(false); }} className={cx(btn, color === c && 'bg-black/10')}><span className="size-5 rounded-full" style={{ background: c }} /></button>)}</div>
                  <div className="flex gap-1">{WIDTHS.map((w, i) => <button key={w} aria-label={`Size ${i + 1}`} aria-pressed={size === i} onClick={() => setSize(i)} className={cx(btn, size === i && 'bg-black/10')}><span className="rounded-full bg-[#2a2b30]" style={{ width: 5 + i * 5, height: 5 + i * 5 }} /></button>)}</div>
                </div>
              )}
            </div>
          )}
          <div className={pill}>
            {canDraw && <>
              <button title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!undo.current.length} onClick={doUndo} className={btn}><Icon d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" /></button>
              <button title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!redo.current.length} onClick={doRedo} className={btn}><Icon d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3" /></button>
              <span className="mx-0.5 h-6 w-px bg-black/10" />
            </>}
            <button aria-label="Zoom out" disabled={view.z <= 1} onClick={() => zoomBy(1 / 1.25)} className={btn}><Icon d="M5 12h14" /></button>
            <button title="Fit the whole page" onClick={() => setView({ z: 1, x: 0, y: 0 })} className={cx(btn, 'min-w-12 font-mono text-xs font-bold')}>{Math.round(view.z * 100)}%</button>
            <button aria-label="Zoom in" disabled={view.z >= MAX_ZOOM} onClick={() => zoomBy(1.25)} className={btn}><Icon d="M12 5v14M5 12h14" /></button>
            {!bg && <button title="Dot grid" aria-label="Dot grid" aria-pressed={grid} onClick={() => setGrid(!grid)} className={cx(btn, grid && 'bg-black/10')}><Icon d="M6 6h.01M12 6h.01M18 6h.01M6 12h.01M12 12h.01M18 12h.01M6 18h.01M12 18h.01M18 18h.01" /></button>}
            {canDraw && <button title="Clear page" aria-label="Clear page" onClick={clearAll} className={btn}><Icon d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></button>}
          </div>
        </div>
      )}
    </div>
  );
}
