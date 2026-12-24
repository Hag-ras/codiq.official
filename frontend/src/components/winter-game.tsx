'use client';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

const MIN_R = 7;
const MAX_R = 36;
const GRAVITY = 1800; // px per second squared
const STEP = 6; // width of one column of settled snow
const DEEPEST = 34; // settled snow never gets taller than this, so it can't swallow the page
const HEAD = 13;
// Working screens: nothing piles along the bottom or stands there, only a dusting on the progress bars
const NO_PILE = ['/dashboard', '/checkout'];
// Where snow also settles, besides the bottom of the window: the code window on the home page and progress bars
const LEDGES = '[data-tilt], [data-snow-ledge]';

// Presses that belong to the page, never to the snowball
const BUSY = 'a, button, input, textarea, select, option, label, summary, img, video, audio, iframe, canvas, [role="button"], [role="dialog"], [role="alertdialog"], [role="menu"], [contenteditable], [draggable="true"]';

/** True only for blank page: not a control, and no words under the pointer (so text can still be selected). */
function emptySpace(e: PointerEvent) {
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

type Ball = { x: number; y: number; r: number; vx: number; vy: number; spin: number };
type Bit = { x: number; y: number; r: number; vx: number; vy: number; life: number };
type Surface = { left: number; base: number; max: number; heights: number[] };

/**
 * The snow game, mouse only (on touch screens a drag means scrolling).
 * Snow settles along the bottom and on the code window; brush it away with the pointer. Hold on blank page and move to roll
 * a snowball (bigger if scooped from a pile), let go mid-swing to throw it. The snowman loses its head when hit, then regrows.
 * Draws on its own click-through canvas. Animates only while something moves; settled snow is repainted twice a second.
 */
export function WinterGame() {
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
    const floor: Surface = { left: 0, base: 0, max: DEEPEST, heights: [] };
    const ledges = new Map<Element, Surface>();

    const circle = (x: number, y: number, r: number) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); };
    const draw = (b: Ball) => {
      const fill = ctx.createRadialGradient(b.x - b.r * 0.35, b.y - b.r * 0.4, b.r * 0.1, b.x, b.y, b.r);
      fill.addColorStop(0, '#ffffff');
      fill.addColorStop(1, '#c3d4ee');
      circle(b.x, b.y, b.r);
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = 'rgb(43 98 179 / 0.35)';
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
    const surfaces = () => (pile ? [floor, ...ledges.values()] : [...ledges.values()]);

    // Where the floor and ledges are right now (they move with scrolling and resizing)
    const measure = () => {
      const columns = (width: number, old: number[], start: number) => Array.from({ length: Math.ceil(width / STEP) + 1 }, (_, i) => old[i] ?? start * (0.6 + 0.4 * Math.sin(i * 0.31) * Math.sin(i * 0.07 + 1)));
      const width = document.documentElement.clientWidth;
      floor.base = window.innerHeight;
      if (floor.heights.length !== Math.ceil(width / STEP) + 1) floor.heights = columns(width, floor.heights, 14);
      const seen = new Set(document.querySelectorAll(LEDGES));
      for (const key of ledges.keys()) if (!seen.has(key)) ledges.delete(key);
      seen.forEach((node) => {
        const r = node.getBoundingClientRect();
        // Not while it is under the top bar or out of view
        if (r.width < 80 || r.top < 80 || r.top > window.innerHeight - 40) return void ledges.delete(node);
        // A thin bar gets a thin layer end to end; a window keeps clear of its rounded corners
        const bar = node.getAttribute('data-snow-ledge') === 'bar';
        const inset = bar ? 2 : 14;
        const s = ledges.get(node) ?? { left: 0, base: 0, max: bar ? 10 : DEEPEST, heights: columns(r.width - inset * 2, [], bar ? 5 : 6) };
        s.left = r.left + inset;
        s.base = r.top + 1;
        ledges.set(node, s);
      });
    };

    const snowman = () => {
      const right = document.documentElement.dir === 'rtl'; // opposite the chat button
      const x = right ? document.documentElement.clientWidth - 70 : 70;
      const y = window.innerHeight - 26;
      return { x, y, headY: y - 22 - HEAD + 4 };
    };

    const paintPiles = (dark: boolean) => {
      for (const s of surfaces()) {
        ctx.beginPath();
        ctx.moveTo(s.left, s.base);
        s.heights.forEach((h, i) => ctx.lineTo(s.left + i * STEP, s.base - h));
        ctx.lineTo(s.left + (s.heights.length - 1) * STEP, s.base);
        ctx.closePath();
        ctx.fillStyle = dark ? 'rgb(222 232 248 / 0.88)' : '#eef4fd';
        ctx.fill();
        ctx.strokeStyle = 'rgb(125 156 201 / 0.55)';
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
      paintPiles(document.documentElement.dataset.theme === 'dark');
      paintSnowman(now);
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
        if (landed || b.x - b.r < 0 || b.x + b.r > w || b.y + b.r > h) {
          b.x = Math.min(Math.max(b.x, b.r), w - b.r);
          b.y = Math.min(b.y, h - b.r);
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
        ctx.fillStyle = '#c3d4ee';
        ctx.fill();
        ctx.globalAlpha = 1;
        return true;
      });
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
      frame = press || balls.length || bits.length || cheer ? requestAnimationFrame(tick) : 0;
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
      const from = surfaces().find((s) => inPile(s, e.clientX, e.clientY));
      if (pile && press.at >= headBack && Math.hypot(e.clientX - m.x, e.clientY - m.headY) < HEAD + 4) {
        headBack = press.at + 4000; // picked the head up
        held = { x: e.clientX, y: e.clientY, r: HEAD, vx: 0, vy: 0, spin: 9 };
      } else if (from) {
        settle(from, e.clientX, -18, 5);
        held = { x: e.clientX, y: e.clientY, r: MIN_R + 8, vx: 0, vy: 0, spin: 0 };
      }
      start();
    };

    // Moving the pointer through settled snow brushes it off
    const brush = (e: PointerEvent) => {
      const s = surfaces().find((x) => inPile(x, e.clientX, e.clientY));
      if (!s) return;
      settle(s, e.clientX, -5);
      if (bits.length < 80) bits.push({ x: e.clientX, y: e.clientY, r: 1.5 + Math.random() * 2, vx: e.movementX * 12 + (Math.random() - 0.5) * 80, vy: -80 - Math.random() * 160, life: 0.6 });
      start();
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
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
      for (const s of surfaces()) for (let i = 0; i < 6; i++) if (depth(s, s.left + Math.random() * s.heights.length * STEP) < s.max * 0.75) settle(s, s.left + Math.random() * s.heights.length * STEP, 1.6, 6);
      start();
    };

    fit();
    repaint = window.setInterval(fall, 550);
    window.addEventListener('resize', fit);
    window.addEventListener('scroll', start, { passive: true });
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    return () => {
      window.clearInterval(repaint);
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
  }, [pile]);

  return <canvas ref={canvas} className="absolute inset-0 size-full" />;
}
