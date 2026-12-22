import { isMuted } from "../../src/sound.ts";

let ctx: AudioContext | null = null, rain = 0, rainGain: GainNode, master: GainNode, wet: ConvolverNode, noiseBuf: AudioBuffer;

function boot() {
  if (ctx) { if (ctx.state !== "running") void ctx.resume(); return; }
  ctx = new AudioContext();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16; comp.ratio.value = 6; comp.attack.value = 0.002;
  master = ctx.createGain(); master.gain.value = isMuted() ? 0 : 0.9;
  master.connect(comp).connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  // Eco largo y oscuro de mar abierto
  const ir = ctx.createBuffer(2, ctx.sampleRate * 3.6, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const b = ir.getChannelData(c); let lp = 0; for (let i = 0; i < b.length; i++) { const t = i / b.length; lp += (Math.random() * 2 - 1 - lp) * (0.35 * (1 - t) + 0.03); b[i] = lp * (1 - t) ** 3.2; } }
  wet = ctx.createConvolver(); wet.buffer = ir;
  const wg = ctx.createGain(); wg.gain.value = 0.55; wet.connect(wg).connect(master);
  // Oleaje y viento
  for (const [f, q, g, rate, depth] of [[210, 0.4, 0.2, 0.09, 0.09], [620, 0.5, 0.05, 0.16, 0.03], [90, 0.7, 0.3, 0.05, 0.12]]) {
    const s = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), v = ctx.createGain(), l = ctx.createOscillator(), lg = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; s.playbackRate.value = 0.8 + Math.random() * 0.3; bp.type = "bandpass"; bp.frequency.value = f; bp.Q.value = q; v.gain.value = g; l.frequency.value = rate; lg.gain.value = depth;
    l.connect(lg).connect(v.gain); l.start(); s.connect(bp).connect(v).connect(master); s.start();
  }
  { const s = ctx.createBufferSource(), hp = ctx.createBiquadFilter(); s.buffer = noiseBuf; s.loop = true; hp.type = "highpass"; hp.frequency.value = 1700; rainGain = ctx.createGain(); rainGain.gain.value = rain * 0.07; s.connect(hp).connect(rainGain).connect(master); s.start(); }
  // Tensión: dos graves casi iguales que baten entre sí
  for (const f of [41.2, 41.55, 61.7]) { const o = ctx.createOscillator(), lp = ctx.createBiquadFilter(), v = ctx.createGain(); o.type = "sawtooth"; o.frequency.value = f; lp.type = "lowpass"; lp.frequency.value = 130; v.gain.value = 0.035; o.connect(lp).connect(v).connect(master); o.start(); }
}
addEventListener("pointerup", boot);
export const syncMute = () => { if (ctx) master.gain.setTargetAtTime(isMuted() ? 0 : 0.9, ctx.currentTime, 0.05); };

function noise(type: BiquadFilterType, from: number, to: number, dur: number, gain: number, delay = 0, attack = 0.002, q = 0.7, send = 1) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noiseBuf; s.loop = true; f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  s.connect(f).connect(g); g.connect(master); if (send) g.connect(wet);
  s.start(t, Math.random() * 3); s.stop(t + dur + 0.05);
}
function tone(from: number, to: number, dur: number, gain: number, delay = 0, type: OscillatorType = "sine", attack = 0.003) {
  if (!ctx) return;
  const t = ctx.currentTime + delay, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g); g.connect(master); g.connect(wet); o.start(t); o.stop(t + dur + 0.05);
}
export const audio = {
  gun() { noise("lowpass", 7000, 110, 1.5, 1); tone(105, 26, 1.1, 1); noise("highpass", 2500, 900, 0.09, 0.6); },
  missile() { noise("bandpass", 260, 1500, 2.2, 0.8, 0, 0.12, 0.6); noise("lowpass", 900, 90, 1.8, 0.8); tone(70, 34, 1.4, 0.6); },
  incoming(d: number) { noise("bandpass", 3400, 640, d, 0.22, 0, d * 0.75, 7); tone(1500, 480, d, 0.045, 0, "sine", d * 0.6); },
  splash() { noise("lowpass", 1900, 120, 1.1, 0.8); tone(75, 30, 0.7, 0.7); noise("bandpass", 900, 2600, 2.8, 0.26, 0.25, 0.5, 0.5); },
  explosion() { noise("lowpass", 9000, 70, 2.6, 1); tone(88, 22, 1.8, 1); noise("bandpass", 1500, 320, 0.7, 0.8, 0.05); for (let i = 0; i < 7; i++) noise("bandpass", 2600 + Math.random() * 2600, 1100, 0.1, 0.13, 0.5 + Math.random() * 1.5, 0.002, 6); },
  sunk() { audio.explosion(); noise("lowpass", 5000, 60, 3.2, 1, 0.75); tone(64, 19, 2.6, 1, 0.75); tone(148, 61, 3.4, 0.1, 1.5, "sawtooth", 0.9); tone(211, 83, 3, 0.05, 1.9, "sawtooth", 0.8); }, // casco que cede
  nuke() { noise("highpass", 5200, 1400, 0.16, 0.8); noise("lowpass", 7000, 38, 6.5, 1, 0.05, 0.02); tone(62, 15, 5.5, 1, 0.05); tone(41, 18, 7, 0.8, 0.5, "sine", 0.6); noise("bandpass", 240, 70, 7, 0.7, 0.7, 1.2, 0.5); },
  lock() { tone(1850, 1240, 0.07, 0.05); noise("bandpass", 3200, 1800, 0.05, 0.12, 0, 0.002, 3, 0); },
  /** Despegue de un caza, a lo lejos. */
  jet() { noise("bandpass", 420, 900, 3.2, 0.14, 0, 1.1, 0.7); noise("lowpass", 300, 120, 4.5, 0.2, 0.2, 1.2); },
  /** Paso del B-2, compuertas y silbido de la bomba. */
  bomber(d: number) { noise("bandpass", 190, 420, d, 0.75, 0, d * 0.45, 0.6); noise("lowpass", 130, 80, d + 1.5, 0.9, 0, d * 0.4); tone(58, 47, d + 1, 0.22, 0, "sawtooth", d * 0.4); },
  release() { noise("lowpass", 1500, 160, 0.28, 0.7); tone(120, 52, 0.25, 0.5); },
  arm() { [0, 0.16, 0.32].forEach((d) => tone(520, 515, 0.11, 0.1, d, "square")); tone(92, 184, 0.7, 0.16, 0, "sawtooth", 0.3); },
  station() { noise("lowpass", 900, 140, 0.5, 0.5); tone(160, 70, 0.22, 0.3); [0.28, 0.46].forEach((d) => tone(1180, 1180, 0.1, 0.05, d, "square")); }, // compuerta y aviso
  press() { noise("highpass", 3800, 1500, 0.05, 0.6, 0, 0.001, 1, 0); tone(210, 95, 0.09, 0.6); [0.1, 0.34].forEach((d) => tone(620, 610, 0.18, 0.13, d, "sawtooth")); },
  /** Paso del arma en vuelo. */
  cruise(d: number, shell: boolean) { if (shell) { noise("bandpass", 1500, 900, d, 0.3, 0, 0.15, 2); tone(520, 330, d, 0.03, 0, "sine", 0.2); } else { noise("bandpass", 480, 820, d, 0.55, 0, 0.12, 0.8); noise("lowpass", 220, 160, d, 0.6, 0, 0.1); tone(128, 142, d, 0.07, 0, "sawtooth", 0.15); } },
  seeker(d: number) { for (let t = 0, g = 0.24; t < d; t += g, g = Math.max(0.055, g * 0.84)) tone(1480, 1470, 0.045, 0.06, t, "square"); },
  ciws(d: number) { for (let t = 0.1; t < d; t += 0.95) { const l = Math.min(0.62, d - t); noise("bandpass", 900, 640, l, 0.55, t, 0.01, 0.9); tone(74, 70, l, 0.4, t, "sawtooth", 0.01); } },
  weather(k: number) { rain = k; if (ctx) rainGain.gain.setTargetAtTime(k * 0.07, ctx.currentTime, 0.6); },
  thunder(delay: number) { noise("lowpass", 420, 45, 4.2, 0.45, delay, 0.25, 0.6); noise("lowpass", 1100, 80, 1.1, 0.16, delay, 0.02); },
  tick(last: boolean) { tone(last ? 980 : 740, last ? 960 : 730, last ? 0.32 : 0.09, 0.14); },
  turn() { tone(880, 872, 1.3, 0.13, 0, "sine", 0.006); },
  win() { [[98, 0], [147, 0.25], [196, 0.5], [247, 0.8]].forEach(([f, d]) => { tone(f, f, 3.4, 0.16, d, "triangle", 0.3); tone(f * 2, f * 2, 3, 0.05, d, "sine", 0.4); }); },
  lose() { [[110, 0], [104, 0.6], [82, 1.3]].forEach(([f, d]) => tone(f, f * 0.98, 3.4, 0.2, d, "triangle", 0.4)); },
};
