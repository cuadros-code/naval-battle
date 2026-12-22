import * as THREE from "three";
import { tr } from "../../src/i18n.ts";
import { Builder, type P3, type RGB } from "./shipkit.ts";
import { rng } from "./textures.ts";

/* Salas de mando a escala real (metros): se mira hacia +x (proa), estribor hacia +z y el suelo en y = 0. */
export type RoomKind = "classic" | "modern" | "sub";
export const ROOM_KIND: RoomKind[] = ["modern", "classic", "modern", "sub", "modern"];
/** Dónde se monta la sala en cada buque: justo delante de las ventanas de su puente. */
export const ROOM_AT: P3[] = [[-17.6, 28.3, 20], [36.6, 19.9, 0], [28.9, 17.9, 0], [0, 90, 0], [19.8, 17.9, 0]];

interface Look { wall: RGB; trim: RGB; desk: RGB; floor: RGB; lamps: [P3, RGB][] }
const LOOK: Record<RoomKind, Look> = {
  classic: { wall: [0.3, 0.31, 0.26], trim: [0.2, 0.21, 0.18], desk: [0.13, 0.145, 0.13], floor: [0.06, 0.035, 0.025], lamps: [[[0.1, 2.35, 1.5], [1.5, 1.0, 0.5]], [[0.1, 2.35, -1.5], [1.5, 1.0, 0.5]], [[-1.8, 2.3, 0], [1.2, 0.8, 0.4]], [[0.55, 1.45, 0], [0.1, 0.32, 0.2]]] },
  modern: { wall: [0.2, 0.225, 0.245], trim: [0.12, 0.135, 0.15], desk: [0.075, 0.085, 0.095], floor: [0.035, 0.04, 0.045], lamps: [[[0.1, 2.35, 1.6], [0.35, 0.7, 1.1]], [[0.1, 2.35, -1.6], [0.35, 0.7, 1.1]], [[-1.8, 2.3, 0], [0.45, 0.65, 0.85]], [[0.55, 1.45, 0], [0.08, 0.36, 0.3]]] },
  sub: { wall: [0.16, 0.175, 0.17], trim: [0.11, 0.12, 0.12], desk: [0.07, 0.078, 0.08], floor: [0.035, 0.037, 0.04], lamps: [[[0.5, 2.15, 1.35], [2.4, 0.22, 0.1]], [[0.5, 2.15, -1.35], [2.4, 0.22, 0.1]], [[-1.8, 2.1, 0], [1.6, 0.16, 0.08]], [[0.55, 1.5, 0], [0.14, 0.5, 0.42]]] },
};
const DARK: RGB = [0.025, 0.028, 0.03], STEEL: RGB = [0.3, 0.31, 0.31], BRASS: RGB = [0.42, 0.27, 0.09], RUB: RGB = [0.012, 0.013, 0.014], YEL: RGB = [0.55, 0.36, 0.02];
const LED: RGB[] = [[0.1, 1, 0.35], [0.1, 1, 0.35], [1, 0.5, 0.08], [0.15, 0.6, 1], [1, 0.1, 0.05]];

/** Ejes de un panel que mira a la persona: inclinado `tilt` hacia arriba y girado `yaw`. */
function axes(tilt: number, yaw = 0) {
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), -tilt)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2));
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q).toArray() as P3;
  return { q, R: v(1, 0, 0), U: v(0, 1, 0), N: v(0, 0, 1) };
}
type Axes = ReturnType<typeof axes>;
const on = (c: P3, a: Axes, r: number, u: number, n: number): P3 => [0, 1, 2].map((i) => c[i] + a.R[i] * r + a.U[i] * u + a.N[i] * n) as P3;

/** Botonera: teclas, diales, conmutadores y pilotos sobre un panel. */
function controls(b: Builder, c: P3, a: Axes, w: number, h: number, seed: number, skip = 0) {
  const r = rng(seed), step = 0.062;
  for (let u = -h / 2 + 0.04; u < h / 2 - 0.02; u += step) for (let x = -w / 2 + 0.05; x < w / 2 - 0.03; x += step) {
    if (Math.abs(x) < skip) continue;
    const k = r(), p = (n: number) => on(c, a, x, u, n), put = (lx: number, ly: number, n: number, col: RGB, kind = 0) => b.obox(p(n / 2), a.R, a.U, a.N, lx, ly, n, col, kind);
    if (k < 0.42) { put(0.04, 0.04, 0.014, r() < 0.2 ? STEEL : [0.05, 0.055, 0.06]); if (r() < 0.45) b.obox(p(0.0145), a.R, a.U, a.N, 0.024, 0.008, 0.003, LED[Math.floor(r() * 5)], 5); }
    else if (k < 0.56) b.rod(p(0), p(0.022), 0.02, RUB, 12, 0, 0.017).obox(p(0.024), a.R, a.U, a.N, 0.036, 0.007, 0.01, STEEL);
    else if (k < 0.72) { put(0.022, 0.022, 0.006, STEEL); b.rod(p(0), on(c, a, x, u + 0.013, 0.032), 0.0045, STEEL, 6); }
    else if (k < 0.86) b.rod(p(0), p(0.01), 0.011, DARK, 8, 0).obox(p(0.011), a.R, a.U, a.N, 0.012, 0.012, 0.004, LED[Math.floor(r() * 5)], 5);
  }
}
/** Manómetro con aro. */
function gauge(b: Builder, c: P3, a: Axes, r: number, ring: RGB, k: number) {
  b.rod(on(c, a, 0, 0, 0), on(c, a, 0, 0, 0.05), r, ring, 24);
  const N = a.N, disc = (R: number, n: number, col: RGB, kind: number) => { for (let i = 0; i < 24; i++) { const p = (j: number) => on(c, a, Math.cos((j / 24) * 6.2832) * R, Math.sin((j / 24) * 6.2832) * R, n); b.m.tri([on(c, a, 0, 0, n), p(i), p(i + 1)], [N, N, N], col, kind, [9, 9, 9], [9, 9, 9]); } };
  disc(r, 0.05, ring, 4); disc(r * 0.86, 0.052, [0.5, 0.5, 0.44], 5);
  for (let i = 0; i < 9; i++) { const t = -0.8 + (i / 8) * 4.74; b.rod(on(c, a, Math.cos(t) * r * 0.66, Math.sin(t) * r * 0.66, 0.053), on(c, a, Math.cos(t) * r * 0.8, Math.sin(t) * r * 0.8, 0.053), 0.003, RUB, 3, 0); }
  b.rod(on(c, a, 0, 0, 0.055), on(c, a, Math.cos(k * 4 - 0.6) * r * 0.7, Math.sin(k * 4 - 0.6) * r * 0.7, 0.055), 0.004, RUB, 3, 0);
}
function wheel(b: Builder, c: P3, a: Axes, r: number, col: RGB) {
  for (let i = 0; i < 18; i++) { const p = (j: number) => on(c, a, Math.cos((j / 18) * 6.2832) * r, Math.sin((j / 18) * 6.2832) * r, 0.1); b.rod(p(i), p(i + 1), 0.013, col, 6, 0); }
  for (let i = 0; i < 4; i++) b.rod(on(c, a, 0, 0, 0.1), on(c, a, Math.cos(i * 1.5708) * r, Math.sin(i * 1.5708) * r, 0.1), 0.009, col, 5, 0);
  b.rod(c, on(c, a, 0, 0, 0.11), 0.02, STEEL, 8);
}

export const DESK = { at: [0.4, 0.82, 0] as P3, tilt: 1.13 };
const SCREEN = { at: [0.88, 1.115, 0] as P3, tilt: 0.52, w: 0.96, h: 0.5 };

function build(kind: RoomKind) {
  const b = new Builder(), L = LOOK[kind], sub = kind === "sub", old = kind === "classic", r = rng(kind.length * 7), H = sub ? 2.4 : 2.62, W = sub ? 2.7 : 3.4, F = sub ? 2.1 : 2.45, B = -2.6;
  const wall = (x: number, y: number, z: number, lx: number, ly: number, lz: number, c = L.wall, kindOf = 0) => b.box(x, y, z, lx, ly, lz, c, { kind: kindOf });
  // suelo de goma con rejilla y techo
  wall((F + B) / 2, -0.1, 0, F - B, 0.1, W * 2, L.floor, 1); wall((F + B) / 2, H, 0, F - B, 0.1, W * 2);
  wall(B - 0.05, 0, 0, 0.1, H, W * 2);
  if (sub) { wall(F + 0.05, 0, 0, 0.1, H, W * 2); for (const s of [1, -1]) wall((F + B) / 2, 0, s * (W + 0.05), F - B, H, 0.1); }
  else {
    // frente y costados acristalados
    const sill = 0.92, head = 2.22, n = old ? 7 : 5, post = old ? 0.13 : 0.075;
    wall(F + 0.06, 0, 0, 0.12, sill, W * 2); wall(F + 0.06, head, 0, 0.12, H - head, W * 2);
    for (let i = 0; i <= n; i++) { const z = -W + (2 * W * i) / n; wall(F + 0.05, sill, z, 0.14, head - sill, post, L.trim); if (old && i < n) for (const y of [sill, head - 0.07]) wall(F + 0.05, y, z + W / n, 0.13, 0.07, (2 * W) / n, L.trim); }
    wall(F - 0.06, sill - 0.05, 0, 0.26, 0.05, W * 2, L.trim); // repisa
    for (const s of [1, -1]) {
      const z = s * (W + 0.05), x0 = 0.5;
      wall((x0 + B) / 2, 0, z, x0 - B, H, 0.1); wall((F + x0) / 2, 0, z, F - x0, sill, 0.1); wall((F + x0) / 2, head, z, F - x0, H - head, 0.1);
      for (const x of [x0, (F + x0) / 2, F]) wall(x, sill, z, post, head - sill, 0.12, L.trim);
    }
    for (let i = 0; i < n; i += 2) { const z = -W + (2 * W * (i + 0.5)) / n; b.rod([F - 0.03, head - 0.03, z], [F - 0.05, sill + 0.42, z + 0.16], 0.009, DARK, 5).obox([F - 0.03, sill + 0.4, z + 0.17], [1, 0, 0], [0, 0.94, -0.34], [0, 0.34, 0.94], 0.012, 0.62, 0.02, RUB); } // limpiaparabrisas
  }
  // vigas, conductos, cables y luminarias
  for (let x = B + 0.4; x < F; x += 0.95) { wall(x, H - 0.12, 0, 0.07, 0.12, W * 2, L.trim); if (sub) for (const s of [1, -1]) { b.rod([x, 0, s * (W - 0.05)], [x, H * 0.62, s * (W - 0.05)], 0.05, L.trim, 6, 0).rod([x, H * 0.62, s * (W - 0.05)], [x, H - 0.02, s * (W - 0.75)], 0.05, L.trim, 6, 0); } }
  for (let i = 0; i < (sub ? 13 : 8); i++) { const z = (i / (sub ? 12 : 7) - 0.5) * W * 1.7, q = 0.014 + r() * 0.04, y = H - 0.15 - q; b.rod([B, y, z], [F, y, z], q, r() < 0.2 ? BRASS : r() < 0.5 ? L.trim : STEEL, 8, 0); for (let x = B + 0.6; x < F; x += 1.1 + r()) b.rod([x, y, z], [x + 0.05, y, z], q * 1.45, STEEL, 8, 0); }
  for (const [p, c] of L.lamps.slice(0, 3)) { const y = H - 0.17, k = Math.max(...c); wall(p[0], y - 0.05, p[2], 0.85, 0.07, 0.2, L.trim); b.box(p[0], y - 0.065, p[2], 0.78, 0.02, 0.13, c.map((v) => v / k) as RGB, { kind: 5 }); }
  wall(0.3, H - 0.3, 0.55, 0.16, 0.16, 0.2, DARK); b.rod([0.21, H - 0.22, 0.55], [0.16, H - 0.22, 0.55], 0.05, STEEL, 12); // altavoz

  // consola central
  const desk = axes(DESK.tilt), up = axes(SCREEN.tilt), D = L.desk;
  wall(0.72, 0, 0, 0.98, 0.7, 2.72, D); b.box(0.24, 0.02, 0, 0.06, 0.12, 2.6, RUB); for (let i = -3; i <= 3; i++) { b.obox([0.225, 0.42, i * 0.37], [0, 0, 1], [0, 1, 0], [-1, 0, 0], 0.33, 0.42, 0.015, L.trim); for (let j = 0; j < 5; j++) b.obox([0.215, 0.34 + j * 0.035, i * 0.37], [0, 0, 1], [0, 1, 0], [-1, 0, 0], 0.2, 0.01, 0.01, RUB, 4); }
  b.obox(on(DESK.at, desk, 0, 0, -0.03), desk.R, desk.U, desk.N, 2.76, 0.52, 0.06, D); b.obox(on(DESK.at, desk, 0, -0.27, -0.01), desk.R, desk.U, desk.N, 2.8, 0.05, 0.1, RUB, 1);
  b.obox(on(SCREEN.at, up, 0, 0, -0.06), up.R, up.U, up.N, 2.74, 0.62, 0.1, D); wall(1.06, 0.5, 0, 0.4, 0.42, 2.7, D);
  b.obox(on(SCREEN.at, up, 0, 0, -0.004), up.R, up.U, up.N, SCREEN.w + 0.07, SCREEN.h + 0.07, 0.03, RUB);
  for (const s of [1, -1]) {
    controls(b, on(DESK.at, desk, s * 0.83, 0, 0), desk, 0.98, 0.44, 11 + s, 0); controls(b, on(DESK.at, desk, s * 0.24, 0.13, 0), desk, 0.16, 0.15, 21 + s, 0);
    b.obox(on(SCREEN.at, up, s * 0.92, 0.03, 0), up.R, up.U, up.N, 0.7, 0.44, 0.03, RUB);
    b.rod(on(DESK.at, desk, s * 1.34, -0.24, 0.05), on(DESK.at, desk, s * 0.42, -0.24, 0.05), 0.014, STEEL, 10); for (const q of [1.33, 0.88, 0.43]) b.rod(on(DESK.at, desk, s * q, -0.24, 0), on(DESK.at, desk, s * q, -0.24, 0.05), 0.01, STEEL, 8);
    // consolas laterales con asiento
    const a = axes(0.5, -s * 0.75), c: P3 = [0.55, 1.03, s * 2.05];
    b.obox(on(c, a, 0, -0.62, -0.32), a.R, [0, 1, 0], [a.N[0], 0, a.N[2]], 1.2, 0.84, 0.6, D); b.obox(on(c, a, 0, 0, -0.05), a.R, a.U, a.N, 1.2, 0.6, 0.1, D); b.obox(on(c, a, 0, 0.03, 0), a.R, a.U, a.N, 0.9, 0.46, 0.03, RUB);
    const e = axes(1.2, -s * 0.75), t = on(c, a, 0, -0.42, 0.2); b.obox(on(t, e, 0, 0, -0.03), e.R, e.U, e.N, 1.2, 0.36, 0.06, D); controls(b, t, e, 1.1, 0.3, 31 + s);
    const p: P3 = [c[0] + a.N[0] * 0.9, 0, c[2] + a.N[2] * 0.9]; b.cyl(p[0], 0, p[2], 0.24, 0.22, 0.03, STEEL, 16, 4).cyl(p[0], 0, p[2], 0.035, 0.035, 0.46, STEEL, 10, 4).box(p[0], 0.46, p[2], 0.44, 0.08, 0.44, RUB).obox([p[0] + a.N[0] * 0.24, 0.82, p[2] + a.N[2] * 0.24], a.R, [0, 1, 0], [a.N[0], 0, a.N[2]], 0.42, 0.52, 0.07, RUB);
    // armarios electrónicos del fondo
    for (let i = 0; i < 3; i++) { const x = -0.55 - i * 0.68, f = axes(0, s > 0 ? -Math.PI / 2 : Math.PI / 2), m: P3 = [x, 1.05, s * (W - 0.36)]; wall(x, 0, s * (W - 0.18), 0.64, 2.0, 0.34, L.trim); controls(b, m, f, 0.56, 0.5, 50 + i + s * 5); gauge(b, on(m, f, 0, 0.5, 0), f, 0.11, old || sub ? BRASS : STEEL, r()); for (let j = 0; j < 7; j++) b.obox(on(m, f, 0, -0.45 - j * 0.05, 0.003), f.R, f.U, f.N, 0.5, 0.016, 0.01, RUB, 4); }
  }
  // cuadro del disparador: placa con franjas de aviso, llave y aro
  b.obox(on(DESK.at, desk, 0, -0.04, 0.004), desk.R, desk.U, desk.N, 0.33, 0.33, 0.012, RUB);
  for (let i = 0; i < 9; i++) for (const s of [1, -1]) { const q = -0.144 + i * 0.036; b.obox(on(DESK.at, desk, q, s * 0.15 - 0.04, 0.011), desk.R, desk.U, desk.N, 0.018, 0.024, 0.004, YEL).obox(on(DESK.at, desk, s * 0.15, q - 0.04, 0.011), desk.R, desk.U, desk.N, 0.024, 0.018, 0.004, YEL); }
  b.rod(on(DESK.at, desk, 0, -0.04, 0.01), on(DESK.at, desk, 0, -0.04, 0.042), 0.092, STEEL, 32, 4, 0.084).rod(on(DESK.at, desk, 0, -0.04, 0.042), on(DESK.at, desk, 0, -0.04, 0.02), 0.084, DARK, 32, 4, 0.074);
  if (old) { // telégrafo de máquinas y rueda del timón
    for (const s of [1, -1]) { b.cyl(-0.3, 0, s * 1.35, 0.13, 0.08, 0.1, BRASS, 18, 4).cyl(-0.3, 0.1, s * 1.35, 0.045, 0.045, 0.85, BRASS, 14, 4); const f = axes(0.2); b.rod([-0.2, 1.08, s * 1.35], [-0.4, 1.12, s * 1.35], 0.16, BRASS, 24); gauge(b, [-0.4, 1.12, s * 1.35], f, 0.16, BRASS, 0.3 + s * 0.1); b.rod([-0.42, 1.12, s * 1.35], [-0.42, 1.38, s * 1.35 + 0.07], 0.012, BRASS, 8).ball(-0.42, 1.39, s * 1.35 + 0.07, 0.025, RUB, 8); }
    for (let i = 0; i < 6; i++) gauge(b, [F - 0.02, 2.42, -1.5 + i * 0.6], axes(-0.25), 0.085, BRASS, r());
  }
  if (sub) { // periscopio, volantes de lastre y mamparo de instrumentos
    b.cyl(-0.35, 0, -1.25, 0.13, 0.13, H, STEEL, 24, 4).cyl(-0.35, 1.32, -1.25, 0.2, 0.2, 0.42, DARK, 24); b.rod([-0.55, 1.62, -1.25], [-0.68, 1.62, -1.25], 0.06, RUB, 16); for (const s of [1, -1]) b.rod([-0.4, 1.42, -1.25 + s * 0.18], [-0.44, 1.38, -1.25 + s * 0.48], 0.02, RUB, 10);
    for (let i = 0; i < 9; i++) gauge(b, [F, 2.0, -2 + i * 0.5], axes(-0.1), i % 3 ? 0.11 : 0.16, BRASS, r());
    for (const s of [1, -1]) for (let i = 0; i < 3; i++) wheel(b, [F, 1.35 - i * 0.02, s * (1.5 + i * 0.38)], axes(0), 0.13, i % 2 ? [0.4, 0.03, 0.02] : STEEL);
    b.obox([F - 0.02, 1.48, 0], [0, 0, 1], [0, 1, 0], [-1, 0, 0], 2.2, 0.74, 0.05, RUB);
  } else { b.rod([1.75, H, -0.9], [1.75, H - 0.32, -0.9], 0.02, STEEL, 8).box(1.75, H - 0.52, -0.9, 0.12, 0.2, 0.5, DARK); b.rod([1.75, H, 0.9], [1.75, H - 0.32, 0.9], 0.02, STEEL, 8).box(1.75, H - 0.52, 0.9, 0.12, 0.2, 0.5, DARK); for (const s of [1, -1]) b.rod([1.62, 1.02, s * 0.2], [1.62, 1.02, s * W], 0.018, STEEL, 8); }
  // puerta estanca del fondo
  b.obox([B + 0.03, 1.05, 0.9], [0, 0, 1], [0, 1, 0], [1, 0, 0], 0.86, 1.9, 0.06, L.trim);
  return b.base.geometry();
}

export interface Panel { target: string; vessel: string; weapon: string; left: number | null; shots: { x: number; y: number; hit: boolean }[]; aim: { x: number; y: number } | null; pair?: { x: number; y: number }[]; state: "ready" | "fired" }

export function createRooms(noise: THREE.Texture, env: THREE.Texture) {
  const flash = { value: new THREE.Color(0) };
  const material = (kind: RoomKind) => {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, envMap: env, envMapIntensity: kind === "sub" ? 0.02 : 0.16 }), lamps = LOOK[kind].lamps;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uNoise: { value: noise }, uL: { value: lamps.map(([p]) => new THREE.Vector3(...p)) }, uC: { value: lamps.map(([, c]) => new THREE.Color(...c)) }, uFlashIn: flash, uShut: { value: kind === "sub" ? 1 : 0 } });
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 info; varying float vKind; varying vec3 vO,vON;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvKind=info.x; vO=position; vON=normal;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", /* glsl */ `#include <common>
        uniform sampler2D uNoise; uniform vec3 uL[4],uC[4],uFlashIn; uniform float uShut; varying float vKind; varying vec3 vO,vON; float gK,gR;`)
        .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
        { gK=floor(vKind+.5); vec3 an=abs(vON); vec2 q=an.y>.6?vO.xz:(an.z>an.x?vO.xy:vO.zy);
          float a=texture2D(uNoise,q*.37).r, b=texture2D(uNoise,q*2.1).g, c=texture2D(uNoise,q*vec2(1.3,9.)).a; gR=.5+.25*b;
          diffuseColor.rgb*=.93+.14*a; diffuseColor.rgb*=1.-.35*smoothstep(.6,.86,c)*smoothstep(.5,.7,a); // rozaduras
          if(gK==0.&&an.y<.6) diffuseColor.rgb*=mix(.72,1.,smoothstep(0.,.5,vO.y));
          if(gK==1.){ vec2 g=abs(fract(q*14.)-.5); float k=smoothstep(.3,.2,length(g))*(1.-smoothstep(.3,.8,fwidth(q.x)*14.)); diffuseColor.rgb*=.8+.7*k; gR=.75; }
          if(gK==4.) gR=.30+.2*c; }`)
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor=gR;")
        .replace("#include <metalnessmap_fragment>", "float metalnessFactor=gK==4.?.75:.05;")
        .replace("#include <emissivemap_fragment>", /* glsl */ `
        if(gK==5.) totalEmissiveRadiance+=vColor.rgb*1.5;
        else { vec3 n=normalize(vON+vec3(1e-5)), e=normalize((inverse(modelViewL)*vec4(0.,0.,0.,1.)).xyz-vO+vec3(1e-5)); if(dot(n,e)<0.) n=-n;
          vec3 sum=vec3(0.); float gl=mix(34.,14.,gR);
          for(int i=0;i<4;i++){ vec3 l=uL[i]-vO; float d2=dot(l,l); l/=sqrt(d2+1e-4); float at=1./(d2+.45);
            sum+=uC[i]*at*(diffuseColor.rgb*(max(dot(n,l),0.)*.85+.15)+pow(max(dot(n,normalize(l+e+vec3(1e-5))),1e-4),gl)*.16*(1.-gR*.6)); }
          vec3 w=normalize(vec3(3.,1.5,0.)-vO+vec3(1e-5)); sum+=uFlashIn*diffuseColor.rgb*(max(dot(n,w),0.)+.15);
          totalEmissiveRadiance+=sum; }`)
        .replace("uniform vec3 diffuse;", "uniform vec3 diffuse; uniform mat4 modelViewL;");
      s.uniforms.modelViewL = { value: view };
    };
    m.customProgramCacheKey = () => "room";
    return m;
  };
  const view = new THREE.Matrix4();
  // pantallas
  const canvas = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return { g: c.getContext("2d")!, t }; };
  const main = canvas(1024, 534), side = canvas(1024, 512), INK = "#7df0bd", DIM = "rgba(125,240,189,.28)";
  const lit = (t: THREE.Texture, k = 1.05) => new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(k, k, k), fog: false });
  { // sonar en cascada y estado de sistemas: arte fijo de los monitores secundarios
    const g = side.g, r = rng(4); g.fillStyle = "#04120f"; g.fillRect(0, 0, 1024, 512);
    for (let y = 0; y < 512; y += 3) for (let x = 0; x < 512; x += 4) { const v = r() * 0.35 + 0.7 * Math.exp(-(((x - 190 - Math.sin(y / 70) * 40) / 12) ** 2)) + 0.5 * Math.exp(-(((x - 380 + y * 0.12) / 8) ** 2)); g.fillStyle = `rgba(90,235,170,${Math.min(1, v * 0.8)})`; g.fillRect(x, y, 4, 3); }
    g.strokeStyle = DIM; g.lineWidth = 3; for (const q of [70, 140, 210]) { g.beginPath(); g.arc(768, 256, q, 0, 7); g.stroke(); }
    g.beginPath(); g.moveTo(538, 256); g.lineTo(998, 256); g.moveTo(768, 26); g.lineTo(768, 486); g.stroke();
    const w = g.createConicGradient(-1.2, 768, 256); w.addColorStop(0, "rgba(125,240,189,0)"); w.addColorStop(0.22, "rgba(125,240,189,.55)"); w.addColorStop(0.221, "rgba(125,240,189,0)"); g.fillStyle = w; g.beginPath(); g.arc(768, 256, 210, 0, 7); g.fill();
    g.fillStyle = INK; for (const [x, y] of [[840, 190], [700, 330], [810, 390], [650, 200]]) { g.beginPath(); g.arc(x, y, 8, 0, 7); g.fill(); }
  }
  const half = (from: number) => { const p = new THREE.PlaneGeometry(1, 1), uv = p.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, from + uv.getX(i) * 0.5); return p; };
  const sonar = half(0), scope = half(0.5), sideMat = lit(side.t, 0.8), mainMat = lit(main.t);
  const make = (kind: RoomKind) => {
    const group = new THREE.Group(), shell = new THREE.Mesh(build(kind), material(kind)); shell.castShadow = shell.receiveShadow = true; group.add(shell);
    const plane = (geo: THREE.BufferGeometry, mat: THREE.Material, c: P3, a: Axes, w: number, h: number) => { const m = new THREE.Mesh(geo, mat); m.position.set(...on(c, a, 0, 0, 0.016)); m.quaternion.copy(a.q); m.scale.set(w, h, 1); group.add(m); };
    const up = axes(SCREEN.tilt); plane(new THREE.PlaneGeometry(1, 1), mainMat, SCREEN.at, up, SCREEN.w, SCREEN.h);
    for (const s of [1, -1]) { plane(s > 0 ? sonar : scope, sideMat, on(SCREEN.at, up, s * 0.92, 0.03, 0), up, 0.64, 0.38); const a = axes(0.5, -s * 0.75); plane(s > 0 ? scope : sonar, sideMat, on([0.55, 1.03, s * 2.05], a, 0, 0.03, 0), a, 0.84, 0.4); }
    if (kind === "sub") { plane(sonar, sideMat, [2.06, 1.48, -0.54], axes(0), 1.0, 0.64); plane(scope, sideMat, [2.06, 1.48, 0.54], axes(0), 1.0, 0.64); }
    for (const m of group.children) m.frustumCulled = false; // se sube a la GPU durante la carga, no al entrar
    group.visible = false;
    return group;
  };
  const rooms = Object.fromEntries((["classic", "modern", "sub"] as const).map((k) => [k, make(k)])) as Record<RoomKind, THREE.Group>;

  // botón de disparo y tapa protectora, compartidos por todas las salas
  const desk = axes(DESK.tilt), fire = new THREE.Group(), pivot = new THREE.Group(); fire.position.set(...on(DESK.at, desk, 0, -0.04, 0.02)); fire.quaternion.copy(desk.q);
  const red = new THREE.MeshStandardMaterial({ color: 0x9a0c06, roughness: 0.28, emissive: 0xff1a08, emissiveIntensity: 0.4, envMap: env, envMapIntensity: 0.5 });
  const cap = new THREE.Mesh(new THREE.LatheGeometry([[0, 0.062], [0.03, 0.06], [0.053, 0.052], [0.066, 0.038], [0.07, 0.022], [0.066, 0.012], [0.04, 0.008], [0.04, -0.02]].reverse().map(([x, y]) => new THREE.Vector2(x, y)), 40).rotateX(Math.PI / 2), red);
  const glass = new THREE.MeshStandardMaterial({ color: 0xff5a38, transparent: true, opacity: 0.26, roughness: 0.08, envMap: env, envMapIntensity: 0.8, depthWrite: false });
  const lid = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.23, 0.1), glass), rim = new THREE.LineSegments(new THREE.EdgesGeometry(lid.geometry), new THREE.LineBasicMaterial({ color: 0xff8a5c }));
  pivot.position.set(-0.125, 0, 0.02); lid.position.set(0.125, 0, 0.045); lid.add(rim); pivot.add(lid); fire.add(cap, pivot);

  const draw = (p: Panel) => {
    const { g } = main; g.fillStyle = "#03110e"; g.fillRect(0, 0, 1024, 534);
    const o = 30, c = 47.4; g.lineWidth = 2; g.strokeStyle = DIM; g.beginPath(); for (let i = 0; i <= 10; i++) { g.moveTo(o + i * c, o); g.lineTo(o + i * c, o + 10 * c); g.moveTo(o, o + i * c); g.lineTo(o + 10 * c, o + i * c); } g.stroke();
    for (const s of p.shots) { const x = o + (s.x + 0.5) * c, y = o + (s.y + 0.5) * c; g.fillStyle = s.hit ? "#ff6a3c" : "rgba(125,240,189,.6)"; if (s.hit) g.fillRect(x - 14, y - 14, 28, 28); else { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); } }
    for (const q of p.pair ?? []) { g.strokeStyle = "#ffd36b"; g.lineWidth = 6; g.strokeRect(o + q.x * c + 3, o + q.y * c + 3, c - 6, c - 6); }
    if (p.aim && !p.pair) { const x = o + (p.aim.x + 0.5) * c, y = o + (p.aim.y + 0.5) * c; g.strokeStyle = "#eafff5"; g.lineWidth = 5; g.beginPath(); g.arc(x, y, 30, 0, 7); g.moveTo(o, y); g.lineTo(x - 30, y); g.moveTo(x + 30, y); g.lineTo(o + 10 * c, y); g.moveTo(x, o); g.lineTo(x, y - 30); g.moveTo(x, y + 30); g.lineTo(x, o + 10 * c); g.stroke(); }
    const X = 546, late = p.left !== null && p.left <= 5; g.textBaseline = "alphabetic"; g.textAlign = "left";
    g.fillStyle = INK; g.font = "600 46px 'Barlow Condensed'"; g.fillText(p.vessel, X, 72); g.fillText(p.weapon, X, 122);
    g.fillStyle = "#eafff5"; g.font = `700 ${p.pair ? 128 : 216}px 'Barlow Condensed'`; if (p.pair) g.fillStyle = "#ffd36b"; g.fillText(p.target, X - 6, p.pair ? 288 : 322, 454);
    const fired = p.state === "fired"; g.fillStyle = fired ? "#ff6a3c" : late ? "#ff4a24" : INK; g.fillRect(X, 368, 448, 136);
    g.fillStyle = "#03110e"; g.font = "700 104px 'Barlow Condensed'"; g.textAlign = "center"; g.fillText(fired ? tr("Fire", "Fuego") : p.left === null ? tr("Ready", "Listo") : `${p.left} s`, X + 224, 473);
    main.t.needsUpdate = true;
  };
  let key = "", open = 0, press = 0;
  return {
    rooms, fire, view,
    /** Actualiza instrumentos y mecanismo del botón. */
    update(kind: RoomKind | null, p: Panel | null, dt: number, time: number, glow: number) {
      for (const [k, g] of Object.entries(rooms)) g.visible = k === kind;
      if (!kind || !p) { open = press = 0; key = ""; return; }
      if (fire.parent !== rooms[kind]) rooms[kind].add(fire);
      const down = p.state === "fired";
      open = THREE.MathUtils.damp(open, 1, 7, dt); press = THREE.MathUtils.damp(press, down ? 1 : 0, 26, dt);
      pivot.rotation.y = -open * 2.55; cap.position.z = -press * 0.024;
      red.emissiveIntensity = down ? 2.6 : 0.45 + 0.4 * (0.5 + 0.5 * Math.sin(time * 5)) * open;
      flash.value.setRGB(1, 0.55, 0.22).multiplyScalar(glow);
      const k = JSON.stringify(p); if (k !== key) { key = k; draw(p); }
    },
  };
}
