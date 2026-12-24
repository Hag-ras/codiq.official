'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

const MIN_R = 7;
const MAX_R = 36;
const GRAVITY = 1800; // px per second squared
const STEP = 6; // width of one column of settled snow
const DEEPEST = 22; // settled snow never gets taller than this, so it can't swallow the page
const HEAD = 13;
// Working screens: nothing piles along the bottom or stands there, only shallow snow on the page's own shapes
const NO_PILE = ['/dashboard', '/checkout'];
const TREE_LIFE = 20000;
const MOST_GRAINS = 28; // how much snow the pointer can carry
// Snow already settled along the bottom stays there while you move between pages
let keptFloor: number[] = [];
// What the snowman says when clicked
const LINES = ['404: carrot not found', 'while (winter) { chill(); }', "console.log('brr')", 'type "snow" ;)', 'git commit -m "more snow"'];
const AR_LINES = ['الجزرة مش موجودة 404', 'برد! بس الكود لازم يشتغل', 'اكتب "تلج" وشوف', 'مفيش باجز، تلج بس'];
// Where snow also settles, besides the bottom of the window
const LEDGES = 'main .rounded-2xl, main .rounded-xl, main .rounded-\\(--radius-card\\), [data-tilt], [data-snow-ledge]';
const MOST_LEDGES = 30;

// Presses that belong to the page, never to the snowball
const BUSY = 'a, button, input, textarea, select, option, label, summary, img, video, audio, iframe, canvas, [role="button"], [role="dialog"], [role="alertdialog"], [role="menu"], [contenteditable], [draggable="true"]';

/** True only for blank page: not a control, and no words under the pointer (so text can still be selected). */
function emptySpace(e: MouseEvent) {
  const el = e.target;
  if (!(el instanceof Element) || el.closest(BUSY)) return false;
  if (e.clientX >= document.documentElement.clientWidth || e.clientY >= document.documentElement.clientHeight) return false; // scrollbars
  if (!['auto', 'default'].includes(getComputedStyle(el).cursor)) return false;
  const range = document.createRange();
  return ![...el.childNodes].some((n) => {
    if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) return false;
    range.selectNodeContents(n);
    return [...range.getClientRects()].some((r) => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
  });
}

/** Snow colours. On the cream light theme it needs a deeper blue to be seen; dark keeps the pale ones. */
const tone = () => document.documentElement.dataset.theme === 'dark'
  ? { core: '#ffffff', shade: '#c3d4ee', edge: 'rgb(125 156 201 / 0.55)', loose: '#c3d4ee', splat: '#dbe6f8', base: '#a9bbdd', drop: '#e8f0fc', tip: 'rgb(125 156 201 / 0.55)' }
  : { core: '#ffffff', shade: '#9db9e6', edge: 'rgb(43 98 179 / 0.65)', loose: '#7d9fd6', splat: '#a9c2ea', base: '#aec6ee', drop: '#c6d8f6', tip: 'rgb(43 98 179 / 0.7)' };

type Ball = { x: number; y: number; r: number; vx: number; vy: number; spin: number };
type Bit = { x: number; y: number; r: number; vx: number; vy: number; life: number };
// One speck of snow on the pointer, placed relative to the arrow's tip
type Grain = { dx: number; dy: number; r: number };
type Splat = { x: number; y: number; life: number; dots: { dx: number; dy: number; r: number }[] };
type Tree = { x: number; y: number; born: number };
// `under` is the bottom edge that icicles hang from; null where there are none
type Surface = { left: number; base: number; max: number; heights: number[]; under: number | null; since: number };
type Kind = { max: number; inset: number; icicles: boolean };

/** False while the thing, or anything around it, is still hidden or fading in (the page reveals its cards on scroll). */
function onScreen(node: Element) {
  for (let el: Element | null = node; el && el !== document.body; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || Number(style.opacity) < 0.95) return false;
  }
  return true;
}

/** How much snow a thing can hold, judging by what it is. Null: none (no visible box to sit on). */
function kindOf(node: Element): Kind | null {
  if (node.matches('[data-snow-ledge="bar"]')) return { max: 7, inset: 2, icicles: false };
  if (node.matches('[data-tilt], [data-snow-ledge]')) return { max: DEEPEST, inset: 14, icicles: true };
  if (node.parentElement?.closest('[data-tilt]')) return null;
  const style = getComputedStyle(node);
  if (style.backgroundColor === 'rgba(0, 0, 0, 0)' && !parseFloat(style.borderTopWidth)) return null;
  if (node.matches('a, button, input, select, textarea')) return null; // controls stay clean
  return { max: 8, inset: 9, icicles: true };
}

/**
 * The snow game, mouse only (on touch screens a drag means scrolling).
 * Snow settles along the bottom and on the code window; brush it away with the pointer. Hold on blank page and move to roll
 * a snowball (bigger if scooped from a pile), let go mid-swing to throw it. The snowman loses its head when hit, then regrows.
 * Snow also gathers on a resting pointer (shake it off), a rolled ball picks up the piles, throws at the edges leave a
 * melting splat, a double click plants a tree, the snowman talks, and typing "snow" starts a short blizzard.
 * Draws on its own click-through canvas. Animates only while something moves; settled snow is repainted twice a second.
 */
export function WinterGame({ strength }: { strength: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const path = usePathname();
  const pile = !NO_PILE.some((p) => path === p || path.startsWith(p + '/'));
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx || !window.matchMedia('(pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;

    let held: Ball | null = null;
    let press: { x: number; y: number; at: number } | null = null;
    let balls: Ball[] = [];
    let bits: Bit[] = [];
    let trail: { x: number; y: number; t: number }[] = [];
    let frame = 0;
    let last = 0;
    let repaint = 0;
    let headBack = 0; // when the snowman gets its head again
    let hits = 0;
    let cheer: { x: number; y: number; life: number } | null = null;
    const floor: Surface = { left: 0, base: 0, max: DEEPEST * strength, heights: keptFloor, under: null, since: 0 };
    const ledges = new Map<Element, Surface>();
    const kept = new WeakMap<Element, Surface>(); // so snow is still there after scrolling away and back
    const kinds = new WeakMap<Element, Kind | null>();
    const pointer = { x: 0, y: 0, moved: 0, inside: false };
    let grains: Grain[] = []; // snow lying on the pointer
    let landing: (Grain & { from: number })[] = []; // specks on their way down to it
    const stacked: number[] = []; // height of the heap in each 2px column
    let catcher = 0;
    let shakes: number[] = [];
    let lastDir = 0;
    let splats: Splat[] = [];
    let trees: Tree[] = [];
    let flurry: Bit[] = [];
    let storm = 0;
    let typed = '';
    let say: { text: string; until: number } | null = null;
    let line = 0;

    const circle = (x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); };
    const draw = (b: Ball) => {
      const fill = ctx.createRadialGradient(b.x - b.r * 0.35, b.y - b.r * 0.4, b.r * 0.1, b.x, b.y, b.r);
      const c = tone();
      fill.addColorStop(0, c.core);
      fill.addColorStop(1, c.shade);
      circle(b.x, b.y, b.r);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = c.edge;
      ctx.stroke();
      // A few dents that turn with the ball, so you can see it roll
      ctx.fillStyle = 'rgb(125 156 201 / 0.45)';
      for (const [a, d, s] of [[0, 0.55, 0.13], [2.3, 0.4, 0.09], [4.1, 0.65, 0.1]]) {
        circle(b.x + Math.cos(b.spin + a) * b.r * d, b.y + Math.sin(b.spin + a) * b.r * d, b.r * s);
        ctx.fill();
      }
    };

    // Grows a column by a little, keeping the pile's top gentle
    const settle = (s: Surface, x: number, amount: number, spread = 3) => {
      const mid = Math.round((x - s.left) / STEP);
      for (let i = mid - spread; i <= mid + spread; i++) {
        if (i < 0 || i >= s.heights.length) continue;
        s.heights[i] = Math.max(0, Math.min(s.max, s.heights[i] + amount * (1 - Math.abs(i - mid) / (spread + 1))));
      }
    };
    const depth = (s: Surface, x: number) => s.heights[Math.round((x - s.left) / STEP)] ?? 0;
    const inPile = (s: Surface, x: number, y: number) => depth(s, x) > 3 && y <= s.base && y >= s.base - depth(s, x) - 6;
    const surfaces = () => [...(pile ? [floor] : []), ...ledges.values()].filter((s) => s.max > 0);

    // Where the floor and ledges are right now (they move with scrolling and resizing)
    const measure = () => {
      const columns = (width: number, old: number[], start: number) => Array.from({ length: Math.ceil(width / STEP) + 1 }, (_, i) => old[i] ?? start * (0.6 + 0.4 * Math.sin(i * 0.31) * Math.sin(i * 0.07 + 1)));
      const width = document.documentElement.clientWidth;
      floor.base = window.innerHeight;
      if (floor.heights.length !== Math.ceil(width / STEP) + 1) floor.heights = columns(width, floor.heights, 2);
      ledges.clear();
      // Nothing settles over an open dialog
      if ([...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]')].some((d) => d.getClientRects().length)) return;
      for (const node of document.querySelectorAll(LEDGES)) {
        if (ledges.size >= MOST_LEDGES) break;
        const r = node.getBoundingClientRect();
        if (r.top < 80 || r.top > window.innerHeight - 40 || r.width < 80) continue; // out of view, or under the top bar
        if (!kinds.has(node)) kinds.set(node, kindOf(node));
        const kind = kinds.get(node);
        if (!kind || !onScreen(node)) continue; // snow only lands once you can see the thing
        const n = Math.ceil((r.width - kind.inset * 2) / STEP) + 1;
        let s = kept.get(node);
        if (!s || s.heights.length !== n) s = { left: 0, base: 0, max: kind.max * strength, heights: columns(r.width - kind.inset * 2, [], 0), under: null, since: performance.now() };
        s.left = r.left + kind.inset;
        s.base = r.top + 1;
        s.under = kind.icicles ? r.bottom - 1 : null;
        kept.set(node, s);
        ledges.set(node, s);
      }
    };

    // Icicles grow over a minute, counted from when their card first showed
    const paintIcicles = (now: number) => {
      for (const s of ledges.values()) {
        if (s.under === null) continue;
        const grown = Math.max(0, Math.min(1, (now - s.since) / 60000)) * strength;
        const width = (s.heights.length - 1) * STEP;
        for (let i = 0, x = 16; x < width - 12; i++, x += 46) {
          const chance = Math.abs(Math.sin(i * 12.9898 + width) * 43758.5453) % 1; // same spot every frame
          if (chance > 0.4) continue;
          const at = s.left + x + chance * 9;
          const long = (4 + chance * 18) * grown;
          const fill = ctx.createLinearGradient(0, s.under, 0, s.under + long);
          fill.addColorStop(0, tone().drop);
          fill.addColorStop(1, tone().tip);
          ctx.beginPath();
          ctx.moveTo(at - 2.5, s.under);
          ctx.quadraticCurveTo(at - 0.5, s.under + long * 0.5, at, s.under + long);
          ctx.quadraticCurveTo(at + 0.5, s.under + long * 0.5, at + 2.5, s.under);
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
        }
      }
    };

    const snowman = () => {
      const right = document.documentElement.dir === 'rtl'; // opposite the chat button
      const x = right ? document.documentElement.clientWidth - 70 : 70;
      const y = window.innerHeight - 26;
      return { x, y, headY: y - 22 - HEAD + 4 };
    };

    const paintPiles = () => {
      const c = tone();
      for (const s of surfaces()) {
        if (!s.heights.some((h) => h > 1)) continue;
        // A soft, rounded top: curve through the middle of each pair of columns
        const top = () => {
          ctx.moveTo(s.left, s.base - s.heights[0]);
          for (let i = 1; i < s.heights.length; i++) {
            ctx.quadraticCurveTo(s.left + (i - 1) * STEP, s.base - s.heights[i - 1], s.left + (i - 0.5) * STEP, s.base - (s.heights[i - 1] + s.heights[i]) / 2);
          }
        };
        const end = s.left + (s.heights.length - 1) * STEP;
        ctx.beginPath();
        top();
        ctx.lineTo(end, s.base);
        ctx.lineTo(s.left, s.base);
        ctx.closePath();
        // Bright on top, blue in its own shadow
        const fill = ctx.createLinearGradient(0, s.base - s.max, 0, s.base);
        fill.addColorStop(0, '#ffffff');
        fill.addColorStop(1, c.base);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.beginPath();
        top();
        ctx.strokeStyle = c.edge;
        ctx.stroke();
      }
    };

    const paintSnowman = (now: number) => {
      if (!pile) return;
      const m = snowman();
      draw({ x: m.x, y: m.y, r: 22, vx: 0, vy: 0, spin: Math.PI / 2 });
      // The Codiq cursor, blinking on its chest
      if (Math.floor(now / 550) % 2 === 0) { ctx.fillStyle = '#2b62b3'; ctx.fillRect(m.x - 3, m.y - 1, 6, 12); }
      if (now < headBack) return;
      draw({ x: m.x, y: m.headY, r: HEAD, vx: 0, vy: 0, spin: 9 });
      ctx.fillStyle = '#1c1d21';
      for (const dx of [-5, 5]) { circle(m.x + dx, m.headY - 2, 1.8); ctx.fill(); }
      ctx.fillStyle = '#2b62b3'; // scarf
      ctx.fillRect(m.x - 12, m.headY + HEAD - 4, 24, 6);
      ctx.fillRect(m.x + 7, m.headY + HEAD, 5, 10);
    };

    const paintTrees = (now: number) => {
      trees = trees.filter((t) => now - t.born < TREE_LIFE);
      for (const t of trees) {
        const grow = Math.min(1, (now - t.born) / 700);
        const k = grow * (2 - grow); // eases out
        ctx.globalAlpha = Math.min(1, (TREE_LIFE - (now - t.born)) / 2000);
        for (let i = 0; i < 3; i++) {
          const base = t.y - i * 13 * k;
          const half = (19 - i * 4) * k;
          ctx.beginPath();
          ctx.moveTo(t.x - half, base);
          ctx.lineTo(t.x, base - 22 * k);
          ctx.lineTo(t.x + half, base);
          ctx.closePath();
          ctx.fillStyle = '#3d7a5a';
          ctx.fill();
          ctx.fillStyle = '#eef4fd';
          ctx.fillRect(t.x - half, base - 2, half * 2, 3);
        }
        if (Math.floor(now / 550) % 2 === 0) { ctx.fillStyle = '#2b62b3'; ctx.fillRect(t.x - 3 * k, t.y - 58 * k, 6 * k, 11 * k); }
        ctx.globalAlpha = 1;
      }
    };

    // A new speck heads for the tip of the arrow cursor, where a little cap of snow would rest
    const catchSpeck = () => {
      // Of two spots, mostly in the middle, it takes the lower one: loose snow levels itself into a low cap
      const spot = () => (Math.random() + Math.random()) * 8 - 6;
      const columnOf = (at: number) => Math.max(0, Math.round((at + 6) / 2));
      const [a, b] = [spot(), spot()];
      const x = (stacked[columnOf(a)] ?? 0) <= (stacked[columnOf(b)] ?? 0) ? a : b;
      const column = columnOf(x);
      const r = 1.1 + Math.random() * 1.5;
      const height = stacked[column] ?? 0;
      stacked[column] = Math.min(6, height + r * 0.5);
      // Neighbours rise a little too: loose snow cannot stand in a thin tower
      for (const side of [column - 1, column + 1]) if (side >= 0) stacked[side] = Math.max(stacked[side] ?? 0, stacked[column] - 1.5);
      landing.push({ dx: x + (Math.random() - 0.5) * 1.5, dy: Math.max(0, x) * 0.35 - height, r, from: 18 + Math.random() * 22 });
    };

    // Throws some of it off: it falls away from wherever the pointer is
    const shed = (count: number, kick: number) => {
      for (const g of grains.splice(Math.max(0, grains.length - count))) bits.push({ x: pointer.x + g.dx, y: pointer.y + g.dy, r: g.r, vx: (Math.random() - 0.5) * kick, vy: -Math.random() * kick * 0.4, life: 0.5 + Math.random() * 0.4 });
      stacked.length = 0;
      for (const g of grains) { const c = Math.max(0, Math.round((g.dx + 6) / 2)); stacked[c] = Math.max(stacked[c] ?? 0, Math.max(0, g.dx) * 0.35 - g.dy); }
    };

    const paintCap = (dt: number) => {
      if (!pointer.inside || held) return;
      landing = landing.filter((g) => {
        g.from -= 55 * dt; // drifting down, not dropping
        if (g.from > 0) return true;
        grains.push(g);
        return false;
      });
      const c = tone();
      const speck = (g: Grain, lift: number, grow: number) => circle(pointer.x + g.dx + Math.sin(lift / 6) * 2, pointer.y + g.dy - lift, g.r + grow);
      // Outline everything first and fill on top, so the specks merge into one lumpy clump
      ctx.fillStyle = c.edge;
      for (const g of grains) { speck(g, 0, 0.8); ctx.fill(); }
      grains.forEach((g, i) => { speck(g, 0, 0); ctx.fillStyle = i % 4 ? c.core : c.drop; ctx.fill(); });
      ctx.fillStyle = c.loose;
      for (const g of landing) { speck(g, g.from, 0); ctx.fill(); }
    };

    const paintSay = (now: number) => {
      if (!say || !pile) return;
      if (now > say.until) return void (say = null);
      const m = snowman();
      ctx.font = `600 13px ${getComputedStyle(document.body).fontFamily}`;
      ctx.direction = document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      const width = ctx.measureText(say.text).width + 20;
      const x = Math.max(width / 2 + 8, Math.min(m.x, document.documentElement.clientWidth - width / 2 - 8));
      const y = m.headY - 48;
      ctx.beginPath();
      ctx.roundRect(x - width / 2, y - 16, width, 28, 9);
      ctx.fillStyle = '#1c1d21';
      ctx.fill();
      ctx.fillStyle = '#f5f3ee';
      ctx.fillText(say.text, x, y + 3);
      ctx.direction = 'ltr';
    };

    const splat = (b: Ball) => {
      splats.push({ x: b.x, y: b.y, life: 5, dots: Array.from({ length: 14 }, (_, i) => ({ dx: i ? (Math.random() - 0.5) * b.r * 2.4 : 0, dy: i ? (Math.random() - 0.5) * b.r * 2.4 : 0, r: i ? 2 + Math.random() * b.r * 0.4 : b.r * 0.9 })) });
      if (splats.length > 6) splats.shift();
    };

    const burst = (b: Ball) => {
      for (let i = 0; i < 10 + b.r; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = 60 + Math.random() * 340;
        bits.push({ x: b.x, y: b.y, r: 1.5 + Math.random() * b.r * 0.18, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 120, life: 0.6 + Math.random() * 0.6 });
      }
    };

    const tick = (now: number) => {
      const dt = Math.max(0, Math.min((now - last) / 1000, 0.033));
      last = now;
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);
      measure();
      paintPiles();
      paintIcicles(now);
      // A splat slides slowly down the glass while it melts
      splats = splats.filter((p) => {
        p.life -= dt;
        p.y += 12 * dt;
        ctx.globalAlpha = Math.max(0, Math.min(0.9, p.life / 3));
        ctx.fillStyle = tone().splat;
        for (const d of p.dots) { circle(p.x + d.dx, p.y + d.dy * (1 + (5 - p.life) * 0.12), d.r); ctx.fill(); }
        ctx.globalAlpha = 1;
        return p.life > 0;
      });
      paintTrees(now);
      paintSnowman(now);
      paintSay(now);
      if (press && !held && now - press.at > 250) held = { x: press.x, y: press.y, r: MIN_R, vx: 0, vy: 0, spin: 0 };
      if (held) { held.r = Math.min(MAX_R, held.r + 4 * dt); draw(held); }
      balls = balls.filter((b) => {
        const before = b.y + b.r;
        const from = { x: b.x, y: b.y };
        b.vy += GRAVITY * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.spin += (b.vx * dt) / b.r;
        const m = snowman();
        // Checked along the whole step: a fast throw travels further in one frame than the head is wide
        const dx = b.x - from.x;
        const dy = b.y - from.y;
        const t = Math.max(0, Math.min(1, ((m.x - from.x) * dx + (m.headY - from.y) * dy) / (dx * dx + dy * dy || 1)));
        if (pile && now >= headBack && Math.hypot(from.x + dx * t - m.x, from.y + dy * t - m.headY) < b.r + HEAD) {
          // Head off: it flies away as a snowball of its own
          headBack = now + 4000;
          cheer = { x: m.x, y: m.headY - 20, life: 1.2 };
          hits++;
          burst(b);
          bits.push(...Array.from({ length: 12 }, () => ({ x: m.x, y: m.headY, r: 2 + Math.random() * 3, vx: b.vx * 0.3 + (Math.random() - 0.5) * 300, vy: -Math.random() * 400, life: 0.9 })));
          return false;
        }
        // Landing on a surface leaves snow behind
        const landed = surfaces().find((s) => {
          const top = s.base - depth(s, b.x);
          return b.vy > 0 && b.x >= s.left && b.x <= s.left + s.heights.length * STEP && before <= s.base && b.y + b.r >= top;
        });
        const wall = b.x - b.r < 0 || b.x + b.r > w || (b.vy < 0 && b.y - b.r < 0);
        if (landed || wall || b.y + b.r > h) {
          b.x = Math.min(Math.max(b.x, b.r), w - b.r);
          b.y = Math.max(b.r, Math.min(b.y, h - b.r));
          if (wall) splat(b);
          if (landed) settle(landed, b.x, b.r * 0.5, Math.ceil(b.r / STEP) + 1);
          burst(b);
          return false;
        }
        draw(b);
        return true;
      });
      bits = bits.filter((p) => {
        p.life -= dt;
        p.vy += GRAVITY * 0.5 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.life <= 0) return false;
        ctx.globalAlpha = Math.min(1, p.life * 1.6);
        circle(p.x, p.y, p.r);
        ctx.fillStyle = tone().loose;
        ctx.fill();
        ctx.globalAlpha = 1;
        return true;
      });
      if (now < storm) for (let i = 0; i < 4; i++) flurry.push({ x: Math.random() * (w + 300) - 300, y: -8, r: 1 + Math.random() * 3, vx: 120 + Math.random() * 180, vy: 220 + Math.random() * 260, life: 5 });
      flurry = flurry.filter((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        circle(p.x, p.y, p.r);
        ctx.fillStyle = document.documentElement.dataset.theme === 'dark' ? '#e6eefb' : '#6d8fc9';
        ctx.fill();
        return p.y < h;
      });
      paintCap(dt);
      if (cheer) {
        cheer.life -= dt;
        cheer.y -= 30 * dt;
        ctx.globalAlpha = Math.max(0, Math.min(1, cheer.life * 2));
        ctx.font = `700 14px ${getComputedStyle(document.documentElement).getPropertyValue('--font-jetbrains') || 'monospace'}`;
        ctx.textAlign = 'center';
        ctx.fillStyle = document.documentElement.dataset.theme === 'dark' ? '#8db3ea' : '#2b62b3';
        ctx.fillText(`hits++ // ${hits}`, Math.max(cheer.x, 60), cheer.y);
        ctx.globalAlpha = 1;
        if (cheer.life <= 0) cheer = null;
      }
      const busy = press || landing.length || balls.length || bits.length || cheer || splats.length || flurry.length || now < storm || trees.some((t) => now - t.born < 700);
      frame = busy ? requestAnimationFrame(tick) : 0;
    };

    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      el.width = window.innerWidth * dpr;
      el.height = window.innerHeight * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      start();
    };
    const start = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };

    const down = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || !emptySpace(e)) return;
      e.preventDefault(); // otherwise the drag selects the page's text
      window.getSelection()?.removeAllRanges();
      press = { x: e.clientX, y: e.clientY, at: performance.now() };
      trail = [];
      const m = snowman();
      if (pile && Math.hypot(e.clientX - m.x, e.clientY - m.y) < 24) {
        const lines = document.documentElement.dir === 'rtl' ? AR_LINES : LINES;
        say = { text: lines[line++ % lines.length], until: performance.now() + 2600 };
        press = null;
        start();
        return;
      }
      const from = surfaces().find((s) => inPile(s, e.clientX, e.clientY));
      if (pile && press.at >= headBack && Math.hypot(e.clientX - m.x, e.clientY - m.headY) < HEAD + 4) {
        headBack = press.at + 4000; // picked the head up
        held = { x: e.clientX, y: e.clientY, r: HEAD, vx: 0, vy: 0, spin: 9 };
      } else if (from || grains.length >= 15) {
        // Scooped from a pile, or made from what the pointer has gathered
        if (from) settle(from, e.clientX, -18, 5);
        held = { x: e.clientX, y: e.clientY, r: MIN_R + (from ? 8 : 0) + grains.length / 6, vx: 0, vy: 0, spin: 0 };
        grains = [];
        landing = [];
        stacked.length = 0;
      }
      start();
    };

    // A clump breaks off a ledge and tumbles down
    const drop = (s: Surface, x: number, amount: number) => {
      settle(s, x, -amount, 4);
      bits.push(...Array.from({ length: 7 }, (_, i) => ({ x: x + (Math.random() - 0.5) * 18, y: s.base - 3, r: i ? 1.5 + Math.random() * 2 : Math.min(7, 2 + amount * 0.5), vx: (Math.random() - 0.5) * 60, vy: Math.random() * 40, life: 0.7 + Math.random() * 0.6 })));
    };

    // Moving the pointer through settled snow brushes it off
    const brush = (e: PointerEvent) => {
      const s = surfaces().find((x) => inPile(x, e.clientX, e.clientY));
      if (!s) return;
      if (s !== floor && depth(s, e.clientX) > 4 && Math.random() < 0.15) drop(s, e.clientX, depth(s, e.clientX));
      settle(s, e.clientX, -5);
      if (bits.length < 80) bits.push({ x: e.clientX, y: e.clientY, r: 1.5 + Math.random() * 2, vx: e.movementX * 12 + (Math.random() - 0.5) * 80, vy: -80 - Math.random() * 160, life: 0.6 });
      start();
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const now = performance.now();
      Object.assign(pointer, { x: e.clientX, y: e.clientY, moved: now, inside: true });
      if (grains.length) {
        // A fast sweep loses some; quick left-right shakes lose the lot
        if (Math.hypot(e.movementX, e.movementY) > 16) shed(2, 140);
        if (Math.abs(e.movementX) > 6 && Math.sign(e.movementX) !== lastDir) {
          lastDir = Math.sign(e.movementX);
          shakes = [...shakes.filter((t) => now - t < 600), now];
          if (shakes.length >= 4) {
            shed(grains.length, 320);
            shakes = [];
          }
        }
      }
      if (grains.length || landing.length) start();
      if (!press) return brush(e);
      if (!(e.buttons & 1)) return release(); // let go outside the window
      // A plain click makes nothing: the ball appears once the mouse has really moved (or after a short hold)
      if (!held && Math.hypot(e.clientX - press.x, e.clientY - press.y) < 8) return;
      held ??= { x: press.x, y: press.y, r: MIN_R, vx: 0, vy: 0, spin: 0 };
      const dx = e.clientX - held.x;
      held.r = Math.min(MAX_R, held.r + Math.hypot(dx, e.clientY - held.y) * 0.012);
      held.spin += dx / held.r;
      held.x = e.clientX;
      held.y = e.clientY;
      // Rolled through settled snow, the ball picks it up and leaves a track
      const through = surfaces().find((x) => depth(x, e.clientX) > 2 && e.clientY >= x.base - depth(x, e.clientX) - held!.r && e.clientY <= x.base + held!.r);
      if (through) {
        held.r = Math.min(MAX_R, held.r + 0.7);
        settle(through, e.clientX, -4, Math.ceil(held.r / STEP));
      }
      trail.push({ x: e.clientX, y: e.clientY, t: performance.now() });
      if (trail.length > 8) trail.shift();
      document.documentElement.style.userSelect = 'none';
    };

    function release() {
      press = null;
      document.documentElement.style.userSelect = '';
      if (!held) return;
      // Throw speed is the mouse speed over the last tenth of a second; holding still first just drops it
      const now = performance.now();
      const recent = trail.filter((p) => now - p.t < 100);
      const a = recent[0];
      const b = recent[recent.length - 1];
      const secs = a && b ? Math.max((b.t - a.t) / 1000, 0.016) : 1;
      const speed = (d: number) => Math.min(Math.max(d / secs, -2600), 2600);
      balls.push({ ...held, vx: a && b ? speed(b.x - a.x) : 0, vy: a && b ? speed(b.y - a.y) : 0 });
      if (balls.length > 6) balls.shift();
      held = null;
    }

    // Snow keeps settling, so a cleared patch slowly fills again
    const fall = () => {
      if (document.hidden) return;
      for (const s of surfaces()) {
        const somewhere = () => s.left + Math.random() * s.heights.length * STEP;
        const flakes = Math.max(1, Math.min(6, Math.round(s.heights.length / 8))); // wider things catch more
        for (let i = 0; i < flakes; i++) {
          const x = somewhere();
          if (depth(s, x) < s.max * 0.75) settle(s, x, 0.8 * strength, 6);
        }
        // Now and then a heavy patch slides off by itself
        const x = somewhere();
        if (s !== floor && Math.random() < 0.004 && depth(s, x) > s.max * 0.6) drop(s, x, depth(s, x));
      }
      start();
    };

    const plant = (e: MouseEvent) => {
      if (!pile || !emptySpace(e)) return;
      trees.push({ x: e.clientX, y: e.clientY, born: performance.now() });
      if (trees.length > 6) trees.shift();
      start();
    };
    const type = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]')) return;
      typed = (typed + e.key.toLowerCase()).slice(-4);
      if (typed !== 'snow' && !typed.endsWith('تلج')) return;
      typed = '';
      storm = performance.now() + 6000;
      for (const s of surfaces()) for (let i = 0; i < s.heights.length; i += 3) settle(s, s.left + i * STEP, 5);
      start();
    };
    const leave = () => { pointer.inside = false; start(); };
    const gather = () => {
      if (document.hidden || !pointer.inside || held || performance.now() - pointer.moved < 500 || grains.length + landing.length >= MOST_GRAINS * strength) return;
      catchSpeck();
      start();
    };

    fit();
    window.addEventListener('dblclick', plant);
    window.addEventListener('keydown', type);
    document.documentElement.addEventListener('pointerleave', leave);
    repaint = window.setInterval(fall, 550);
    catcher = window.setInterval(gather, 230);
    window.addEventListener('resize', fit);
    window.addEventListener('scroll', start, { passive: true });
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    return () => {
      window.clearInterval(repaint);
      window.clearInterval(catcher);
      keptFloor = floor.heights;
      window.removeEventListener('dblclick', plant);
      window.removeEventListener('keydown', type);
      document.documentElement.removeEventListener('pointerleave', leave);
      window.removeEventListener('resize', fit);
      window.removeEventListener('scroll', start);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('blur', release);
      cancelAnimationFrame(frame);
      document.documentElement.style.userSelect = '';
    };
  }, [pile, strength]);

  return <canvas ref={canvas} className="absolute inset-0 size-full" />;
}
