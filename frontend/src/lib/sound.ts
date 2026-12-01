let ctx: AudioContext | null = null;
const audio = () => {
  if (typeof window === 'undefined') return null;
  if (!ctx) { const C = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; if (!C) return null; ctx = new C(); }
  return ctx;
};
// Browsers only allow sound after the person has used the page: the first click or key wakes the audio up
if (typeof window !== 'undefined') for (const e of ['pointerdown', 'keydown']) window.addEventListener(e, () => { void audio()?.resume(); }, { once: true, passive: true });

/**
 * The Codiq message sound: two quick keystroke ticks (a nod to typing code), then a soft two-note "ding"
 * (E5 then B5). Short, friendly, and recognisable. Made in the browser, so there is no file to download.
 */
export function playCodiqSound() {
  try {
    const a = audio();
    if (!a) return;
    if (a.state === 'suspended') void a.resume();
    const t0 = a.currentTime + 0.02;
    const master = a.createGain(); master.gain.value = 0.9; master.connect(a.destination);

    // two keystroke ticks: very short bursts of filtered noise
    const buf = a.createBuffer(1, Math.floor(a.sampleRate * 0.03), a.sampleRate);
    const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    [0, 0.075].forEach((dt) => {
      const src = a.createBufferSource(); src.buffer = buf;
      const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2600; f.Q.value = 1.2;
      const g = a.createGain(); g.gain.value = 0.22;
      src.connect(f); f.connect(g); g.connect(master); src.start(t0 + dt);
    });

    // the ding
    [[659.25, 0.17], [987.77, 0.29]].forEach(([hz, dt]) => {
      for (const [type, level] of [['sine', 0.2], ['triangle', 0.05]] as const) {
        const o = a.createOscillator(); o.type = type; o.frequency.value = hz;
        const g = a.createGain(); const t = t0 + dt;
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(level, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
        o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.6);
      }
    });
  } catch { /* sound is a nicety: never break the chat */ }
}
