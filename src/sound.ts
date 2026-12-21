let ctx: AudioContext | null = null;
let muted = localStorage.getItem("muted") === "1";
export const isMuted = () => muted;
export function setMuted(m: boolean) { muted = m; localStorage.setItem("muted", m ? "1" : "0"); }

/** Los navegadores solo permiten audio después de un toque. */
export function unlockAudio() {
  ctx ??= new AudioContext();
  if (ctx.state !== "running") void ctx.resume();
}
addEventListener("pointerup", unlockAudio);

function noise(from: number, to: number, dur: number, gain: number, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = buf;
  f.type = "bandpass"; f.Q.value = 0.8;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t);
}
function tone(freq: number, dur: number, gain: number, delay = 0) {
  if (!ctx || muted) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t); o.stop(t + dur);
}
export const sounds = {
  throw: () => noise(500, 2400, 0.5, 0.25),
  miss: () => noise(1800, 300, 0.35, 0.5),
  hit: () => { noise(3000, 150, 0.4, 1); tone(120, 0.3, 0.5); },
  sunk: () => { noise(3500, 100, 0.9, 1); [330, 262, 196].forEach((f, i) => tone(f, 0.35, 0.3, 0.15 + i * 0.16)); },
  win: () => [392, 494, 587, 784].forEach((f, i) => tone(f, 0.45, 0.3, i * 0.14)),
  lose: () => [330, 294, 247, 196].forEach((f, i) => tone(f, 0.5, 0.25, i * 0.2)),
  turn: () => tone(660, 0.18, 0.2),
};
