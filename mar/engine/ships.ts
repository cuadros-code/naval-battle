import { WET } from "./mood.ts";
import * as THREE from "three";
import { BLACK, Builder, DARK, DECK, GLASS, GRAY, LIGHT, LAMP, Mesh, type P3, type RGB, WHITE, outline } from "./shipkit.ts";
import { rng } from "./textures.ts";

/* Buques en metros: proa hacia +x, y = 0 en la línea de flotación, estribor hacia +z. Las piezas están en shipkit.ts. */
interface HullSpec { L: number; B: number; H: number; D: number; rise: number; stern: number; rake: number; full: number; color?: RGB; deck?: RGB }
function hull(b: Builder, h: HullSpec) {
  const nx = 84, nv = 14, smooth = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp, color = h.color ?? GRAY;
  const sheer = (t: number) => h.H + h.rise * smooth(t, 0.5, 1) ** 1.7;
  const plan = (t: number, from: number, p: number) => (1 - Math.max(0, (t - from) / (1 - from)) ** p) * lerp(h.stern, 1, smooth(t, 0, 0.3));
  const at = (t: number, v: number): P3 => {
    const top = sheer(t), y = v < 0.3 ? lerp(-h.D, 0, v / 0.3) : lerp(0, top, (v - 0.3) / 0.7), k = Math.max(0, y / top);
    const wl = plan(t, h.full - 0.2, 1.65) * 0.95, dk = plan(t, h.full, 2.3);
    const w = y >= 0 ? lerp(wl, dk, k ** 1.5) : wl * Math.sqrt(Math.max(0, 1 - (-y / h.D) ** 3));
    return [(t - 0.5) * h.L - h.rake * (1 - Math.max(0, k)) * smooth(t, 0.72, 1), y, (w * h.B) / 2];
  };
  const mir = (p: P3, s: number): P3 => [p[0], p[1], p[2] * s];
  for (const s of [1, -1]) {
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nv; j++) pos.push(...mir(at(i / nx, j / nv), s));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nv; j++) { const A = i * (nv + 1) + j, B = A + nv + 1; if (s > 0) idx.push(A, B, A + 1, B, B + 1, A + 1); else idx.push(A, A + 1, B, B, A + 1, B + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    b.add(g, color, 3, -99, h.H);
  }
  const U: P3 = [0, 1, 0], up = [U, U, U, U], back: P3 = [-1, 0, 0];
  for (let i = 0; i < nx; i++) {
    const p = at(i / nx, 1), q = at((i + 1) / nx, 1); p[1] -= 0.15; q[1] -= 0.15;
    b.m.quad([p, q, mir(q, -1), mir(p, -1)], up, h.deck ?? DECK, 1);
  }
  for (let j = 0; j < nv; j++) { const p = at(0, j / nv), q = at(0, (j + 1) / nv); b.m.quad([p, q, mir(q, -1), mir(p, -1)], [back, back, back, back], color, 3); }

  const T = (x: number) => x / h.L + 0.5, deckY = (x: number) => sheer(T(x)) - 0.15, half = (x: number) => at(T(x), 1)[2];
  /** Punto del costado a la altura y. */
  const skin = (x: number, y: number, s: number): P3 => mir(at(T(x), 0.3 + (0.7 * y) / sheer(T(x))), s);
  const rails = (x0: number, x1: number) => b.detail(() => { for (const s of [1, -1]) { const ps: P3[] = []; for (let x = x0; x <= x1; x += 4) ps.push([x, deckY(x), (half(x) - 0.3) * s]); b.fence(ps, false); } });
  /** Trancanil, imbornales, anclas y bitas. */
  const fittings = (ax: number, ay: number) => {
    for (const s of [1, -1]) {
      for (let i = 0; i < nx - 1; i++) { const p = mir(at(i / nx, 1), s), q = mir(at((i + 1) / nx, 1), s); b.rod([p[0], p[1] - 0.05, p[2]], [q[0], q[1] - 0.05, q[2]], 0.13, LIGHT, 5, 0); }
      const p = skin(ax, ay, s), k = 1.35; // ancla estibada en su escobén
      b.add(new THREE.CylinderGeometry(k, k * 1.1, 0.5, 16).rotateX(Math.PI / 2 - s * 0.35).translate(p[0], p[1] + 0.9, p[2] + s * 0.1), DARK, 4);
      b.box(p[0], p[1] - 1.6, p[2] + s * 0.32, 0.45, 2.8, 0.4, DARK, { kind: 4 }).box(p[0], p[1] - 2, p[2] + s * 0.35, 2.7, 0.6, 0.6, DARK, { kind: 4, tx: 0.3 });
      for (const d of [-1.15, 1.15]) b.box(p[0] + d, p[1] - 1.8, p[2] + s * 0.4, 0.5, 1.5, 0.35, DARK, { kind: 4, tx: 0.6 });
      b.detail(() => {
        for (let x = -h.L * 0.47; x < h.L * 0.42; x += 6.3) { const q = skin(x, deckY(x) - 0.55, s); b.box(q[0], q[1], q[2], 0.55, 0.22, 0.14, DARK, { kind: 4 }); }
        for (let x = -h.L * 0.46; x < h.L * 0.44; x += h.L * 0.095) { const y = deckY(x), z = (half(x) - 1.1) * s; for (const d of [-0.55, 0.55]) b.cyl(x + d, y, z, 0.24, 0.24, 0.75, DARK, 8, 4).cyl(x + d, y + 0.7, z, 0.32, 0.32, 0.12, DARK, 8, 4); b.box(x, y, z, 1.9, 0.12, 0.7, DARK, { kind: 4 }); }
      });
    }
  };
  return { deckY, half, rails, skin, fittings };
}

/** Antena de barras curva sobre pedestal. */
function radar(b: Builder, x: number, y: number, z: number, w: number, h: number) {
  b.cyl(x, y, z, 0.45, 0.35, 0.9, GRAY, 10);
  const n = 8, c = (i: number): P3 => { const t = (i / n - 0.5) * 1.5; return [x + 0.9 - Math.cos(t) * 0.9, y + 0.9, z + (Math.sin(t) / Math.sin(0.75)) * (w / 2)]; };
  for (let i = 0; i < n; i++) { const p = c(i), q = c(i + 1), up = (a: P3): P3 => [a[0] + 0.25, a[1] + h, a[2]], m: P3 = [1, 0, 0]; b.m.quad([p, q, up(q), up(p)], [m, m, m, m], DARK, 4); b.rod(p, q, 0.06, GRAY, 4).rod(up(p), up(q), 0.06, GRAY, 4).rod(p, up(p), 0.045, GRAY, 3); }
  return b.rod([x, y + 0.9, z], [x + 0.1, y + 0.9 + h * 0.6, z], 0.2, GRAY, 6);
}
/** Cruceta con drizas, sensores y luces. */
function yard(b: Builder, x: number, y: number, z: number, l: number) {
  b.box(x, y, z, 0.42, 0.32, l, LIGHT);
  for (const s of [1, -1]) {
    b.cyl(x, y + 0.3, z + l * 0.33 * s, 0.38, 0.38, 0.8, WHITE, 10).box(x, y - 0.8, z + l * 0.2 * s, 0.7, 0.8, 0.7, GRAY);
    b.rod([x, y, z + (l / 2) * s], [x, y + 3.2, z + (l / 2) * s], 0.05, WHITE, 4);
    b.detail(() => b.rod([x, y, z + l * 0.45 * s], [x - 2.5, y - 9, z + l * 0.3 * s], 0.018, DARK, 3).rod([x, y, z + l * 0.38 * s], [x - 2.5, y - 9, z + l * 0.24 * s], 0.018, DARK, 3).box(x + 0.25, y + 0.32, z + l * 0.12 * s, 0.2, 0.2, 0.2, LAMP, { kind: 5 }));
  }
}
/** Mástil de celosía. */
function lattice(b: Builder, x: number, y: number, h: number, w: number, z = 0) {
  const top = y + h;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) b.rod([x + sx * w, y, z + sz * w], [x + sx * w * 0.25, top, z + sz * w * 0.25], 0.2, GRAY, 6, 0);
  for (let i = 0; i < 7; i++) {
    const r = w * (1 - (0.75 * i) / 7), r2 = w * (1 - (0.75 * (i + 1)) / 7), y0 = y + (h * i) / 7, y1 = y + (h * (i + 1)) / 7;
    for (const s of [1, -1]) b.rod([x - r, y0, z + r * s], [x + r2, y1, z + r2 * s], 0.07, GRAY, 4, 0).rod([x + r * s, y0, z - r], [x + r2 * s, y1, z + r2], 0.07, GRAY, 4, 0).rod([x - r2, y1, z + r2 * s], [x + r2, y1, z + r2 * s], 0.08, GRAY, 4, 0).rod([x + r2 * s, y1, z - r2], [x + r2 * s, y1, z + r2], 0.08, GRAY, 4, 0);
  }
  b.cyl(x, y + h * 0.42, z, 2.4, 2.4, 0.18, LIGHT, 14).cyl(x, y + h * 0.7, z, 1.9, 1.9, 0.18, LIGHT, 14);
  b.detail(() => { b.fence(outline(4.4, 4.4, 1.4).map(([a, c]): P3 => [x + a, y + h * 0.42 + 0.18, z + c]), true); b.ladder([x - w * 0.7, y, z], [x - 0.5, top, z], [0, 0, 1]); });
  yard(b, x, y + h * 0.5, z, 9); yard(b, x, y + h * 0.76, z, 11.5); yard(b, x, y + h * 0.92, z, 6);
  radar(b, x + 1.8, y + h * 0.43, z, 5.5, 1.4);
  b.cyl(x, top, z, 0.35, 0.18, h * 0.3, LIGHT, 8).ball(x, top + h * 0.31, z, 0.5, WHITE, 10).rod([x, top, z], [x, top + h * 0.55, z], 0.05, DARK);
}
/** Mástil trípode inclinado de escolta moderno. */
function tripod(b: Builder, x: number, y: number, h: number) {
  const tx = x - h * 0.24, at = (k: number): P3 => [x + (tx - x) * k, y + h * k, 0];
  b.rod([x, y, 0], at(1), 0.75, GRAY, 14, 0, 0.42);
  for (const s of [1, -1]) b.rod([x + h * 0.08, y, 2 * s], at(0.72), 0.36, GRAY, 10, 0, 0.28).rod([x + h * 0.02, y + h * 0.24, 1.4 * s], at(0.4), 0.18, GRAY, 6, 0);
  for (const [k, r] of [[0.34, 2.5], [0.56, 2.1], [0.78, 1.6]]) { const p = at(k); b.cyl(p[0], p[1], 0, r * 0.7, r, 0.5, GRAY, 16).cyl(p[0], p[1] + 0.5, 0, r, r, 0.12, LIGHT, 16); b.detail(() => b.fence(outline(r * 1.9, r * 1.9, r * 0.7).map(([a, c]): P3 => [p[0] + a, p[1] + 0.62, c]), true)); }
  yard(b, at(0.46)[0], at(0.46)[1], 0, 13); yard(b, at(0.66)[0], at(0.66)[1], 0, 10); yard(b, at(0.88)[0], at(0.88)[1], 0, 6);
  radar(b, at(0.56)[0] + 1.2, at(0.56)[1] + 0.6, 0, 4.4, 0.9);
  const t = at(1); b.cyl(t[0], t[1], 0, 1.1, 1.1, 0.9, LIGHT, 14).cyl(t[0], t[1] + 0.9, 0, 0.9, 0.7, 1.7, WHITE, 14).rod([t[0], t[1] + 2.5, 0], [t[0], t[1] + 7, 0], 0.06, DARK);
  b.detail(() => b.ladder([x + 0.85, y, 0], [at(0.9)[0] + 0.6, at(0.9)[1], 0], [0, 0, 1]));
}
function ciws(b: Builder, x: number, y: number, z: number, dir: number) {
  b.cyl(x, y, z, 1.6, 1.4, 0.7, GRAY, 16).box(x, y + 0.7, z, 1.7, 0.9, 1.9, LIGHT);
  for (const s of [1, -1]) b.box(x, y + 1.3, z + s * 0.85, 1.3, 1.5, 0.28, LIGHT, { tx: 0.25 });
  b.cyl(x - dir * 0.1, y + 2.5, z, 0.8, 0.8, 1.5, WHITE, 16).ball(x - dir * 0.1, y + 4, z, 0.8).box(x + dir * 0.3, y + 1.5, z, 1.5, 0.8, 0.8, DARK, { kind: 4 });
  for (let i = 0; i < 6; i++) { const t = (i / 6) * 6.283, p = [Math.sin(t) * 0.11, Math.cos(t) * 0.11]; b.rod([x + dir * 0.8, y + 1.95 + p[0], z + p[1]], [x + dir * 2.7, y + 2.05 + p[0], z + p[1]], 0.045, DARK, 4); }
  b.cyl(x - dir * 0.2, y + 0.9, z, 0.62, 0.62, 0.9, DARK, 12, 4);
}
/** Lancha semirrígida con pescante. */
function boat(b: Builder, x: number, y: number, z: number) {
  const s = Math.sign(z);
  b.loft([[-3.6, 0, 0.5, 0.9], [-3.4, 0, 0.75, 1.15], [0, 0, 0.8, 1.2], [2.2, 0.15, 0.65, 0.95], [3.6, 0.45, 0.2, 0.15]].map(([a, c, d, e]) => [a + x, c + y + 1.7, d, e]), [0.05, 0.055, 0.06], 4, 12, z);
  b.box(x - 0.6, y + 2.2, z, 1.2, 1.1, 0.8, LIGHT).box(x - 0.3, y + 2.2, z, 6, 0.14, 1.5, [0.36, 0.11, 0.05]).box(x - 3.7, y + 1.7, z, 0.5, 1.1, 0.7, DARK, { kind: 4 });
  for (const d of [-2.2, 2]) b.box(x + d, y, z, 0.3, 1.1, 1.8, GRAY).rod([x + d, y, z - s * 1.9], [x + d, y + 4, z - s * 1.5], 0.16, GRAY, 6, 0).rod([x + d, y + 4, z - s * 1.5], [x + d, y + 4.2, z + s * 0.4], 0.13, GRAY, 6, 0).rod([x + d, y + 4.2, z + s * 0.3], [x + d, y + 2.4, z + s * 0.1], 0.03, DARK, 3);
}
/** Director de tiro con antena parabólica. */
function director(b: Builder, x: number, y: number, z: number, dir: number) {
  b.cyl(x, y, z, 1.1, 0.8, 1.6, GRAY, 14).box(x, y + 1.6, z, 1.2, 1.3, 1.5, LIGHT);
  b.add(new THREE.SphereGeometry(1.35, 16, 6, 0, Math.PI * 2, 0, 1.05).rotateZ((dir * Math.PI) / 2).translate(x - dir * 0.1, y + 2.6, z), LIGHT).rod([x + dir * 0.6, y + 2.6, z], [x + dir * 1.8, y + 2.6, z], 0.09, DARK, 5);
}
/** Balsas salvavidas en sus cunas. */
function rafts(b: Builder, x: number, y: number, z: number, n: number) {
  for (let i = 0; i < n; i++) { const g = new THREE.CylinderGeometry(0.42, 0.42, 1.5, 12).rotateZ(Math.PI / 2).translate(x + i * 1.8, y + 0.75, z); b.add(g, WHITE).box(x + i * 1.8, y, z, 1, 0.4, 0.7, GRAY); for (const d of [-0.35, 0.35]) b.box(x + i * 1.8 + d, y + 0.3, z, 0.08, 0.9, 0.88, DARK, { kind: 4 }); }
}
/** Ventiladores, taquillas, escotillas y antenas de látigo. */
function clutter(b: Builder, seed: number, x0: number, x1: number, y: number, z: number, n: number) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0), s = r() < 0.5 ? 1 : -1, zz = s * z * (0.45 + r() * 0.5), k = r();
    if (k < 0.34) { const l = 0.8 + r() * 1.8, h = 0.6 + r() * 1.1, w = 0.7 + r() * 1.1; b.box(x, y, zz, l, h, w, r() < 0.5 ? GRAY : LIGHT); b.detail(() => b.box(x, y + h, zz, l + 0.1, 0.07, w + 0.1, LIGHT).box(x, y + h * 0.35, zz, l * 0.8, h * 0.3, w + 0.06, DARK, { kind: 4 })); }
    else if (k < 0.56) b.cyl(x, y, zz, 0.32, 0.32, 0.9 + r(), GRAY, 10).cyl(x, y + 1.2 + r() * 0.5, zz, 0.7, 0.5, 0.35, GRAY, 12);
    else if (k < 0.72) b.detail(() => b.box(x, y, zz, 1.3, 0.35, 1.3, GRAY).box(x, y + 0.35, zz, 1.15, 0.1, 1.15, LIGHT).box(x, y + 0.45, zz, 0.5, 0.06, 0.08, DARK, { kind: 4 }));
    else if (k < 0.88) { b.cyl(x, y, zz, 0.16, 0.12, 1.3, GRAY, 8).box(x, y + 1.3, zz, 0.7, 0.35, 0.35, DARK, { kind: 4 }); }
    else { b.cyl(x, y, zz, 0.25, 0.14, 0.8, WHITE, 8); b.detail(() => b.rod([x, y + 0.8, zz], [x, y + 6 + r() * 4, zz], 0.035, DARK, 4)); }
  }
}
/** Chimenea carenada con rejillas, sombrerete y tubos de escape. */
function funnel(b: Builder, x: number, y: number, h: number, lx: number, lz: number, r: number, seed: number) {
  b.house(x, y, 0, lx, h, lz, { r: Math.min(r, lz * 0.45), tx: 0.16, tz: 0.2, front: 1.1, back: 0.9, ports: false, rails: false, lip: 0, seed });
  const tl = lx * 0.78, tz = lz * 0.78, X = x - 0.9, cap = outline(tl, tz, Math.min(r, tz * 0.45)), wide = cap.map(([a, c]): [number, number] => [a * 1.05, c * 1.08]);
  b.prism(cap, wide, X, y + h, 0, 1.5, BLACK, 4, BLACK); b.prism(wide, wide, X, y + h * 0.82, 0, 0.14, LIGHT);
  for (const s of [-1, 0, 1]) for (const q of [-1, 1]) b.cyl(X + s * tl * 0.27, y + h + 1.2, q * tz * 0.2, tz * 0.16, tz * 0.15, 1.3, DARK, 12, 4);
  for (const s of [1, -1]) for (let i = 0; i < 7; i++) b.box(x + 0.4, y + h * 0.18 + i * 0.42, s * (lz * 0.5 - 0.13 - i * 0.045 * (lz / 6)), lx * 0.5, 0.13, 0.35, DARK, { kind: 4 });
  b.detail(() => b.fence(wide.map(([a, c]): P3 => [X + a * 1.12, y + h * 0.82 + 0.14, c * 1.22]), true));
}

/** Torre triple de gran calibre (origen en el eje de giro, apunta a +x). */
function bigTurret() {
  const b = new Builder();
  b.cyl(0, -3, 0, 6.6, 6.6, 3.1, GRAY, 36).cyl(0, -0.25, 0, 6.95, 6.95, 0.3, DARK, 36, 4);
  const plan = (k: number): [number, number][] => [[-11, -4.4], [-11.2, 4.4], [-9.4, 5.6], [-2, 6.2], [4.6, 5.6], [8.4, 4.4], [8.4, -4.4], [4.6, -5.6], [-2, -6.2], [-9.4, -5.6]].map(([x, z]) => [x > 0 ? x * (1 - 0.16 * k) : x * (1 - 0.03 * k), z * (1 - 0.05 * k)]);
  const from = b.m.pos.length, w = b.prism(plan(0), plan(1), 0, 0.05, 0, 4.1, GRAY);
  for (let i = from; i < b.m.pos.length; i += 3) if (b.m.pos[i + 1] > 3 && b.m.pos[i] > 1) b.m.pos[i + 1] -= (b.m.pos[i] - 1) * 0.2; // techo inclinado hacia los cañones
  const roof = (x: number) => 4.15 - Math.max(0, x - 1) * 0.2, tilt = -Math.PI / 2 + 0.09;
  for (const z of [-3, 0, 3]) {
    const cyl = (r1: number, r0: number, l: number, x: number, y: number, c: RGB, kind = 0) => b.add(new THREE.CylinderGeometry(r1, r0, l, 20).rotateZ(tilt).translate(x, y, z), c, kind);
    cyl(1.0, 1.35, 1.7, 8.5, 1.85, [0.05, 0.047, 0.042], 1); cyl(0.86, 0.98, 1.3, 9.8, 1.98, [0.055, 0.05, 0.045], 1); // fuelles de lona
    cyl(0.6, 0.76, 6, 12.6, 2.23, GRAY); cyl(0.45, 0.58, 6, 18.4, 2.75, GRAY); cyl(0.36, 0.45, 5, 23.8, 3.24, GRAY); cyl(0.43, 0.4, 0.8, 26, 3.44, GRAY);
    cyl(0.62, 0.62, 0.16, 15.5, 2.49, LIGHT); cyl(0.29, 0.29, 0.05, 26.42, 3.48, BLACK, 4);
    b.box(7.2, 2.6, z, 0.5, 0.5, 1.9, DARK, { kind: 4 });
  }
  for (const s of [1, -1]) { // telémetro y visores
    b.box(-6.8, 2.1, s * 6.2, 2.4, 1.3, 1.5, GRAY, { tx: 0.15, tz: 0.15 }).box(-5.55, 2.4, s * 6.4, 0.1, 0.6, 0.7, GLASS, { kind: 2 }).box(3.4, 1.7, s * 5.75, 1.1, 0.7, 0.6, GRAY).box(3.9, 1.85, s * 5.8, 0.2, 0.35, 0.45, DARK, { kind: 4 });
    b.box(-7.5, roof(-7), s * 2.4, 1.6, 0.35, 1.4, LIGHT).cyl(-1, roof(-1), s * 3.4, 0.45, 0.45, 0.7, GRAY, 12).cyl(-1, roof(-1) + 0.7, s * 3.4, 0.6, 0.45, 0.25, GRAY, 12);
  }
  b.box(-3.2, roof(-3), 0, 4.6, 0.3, 3.6, LIGHT).cyl(1.6, roof(1.6) - 0.1, 0, 0.8, 0.7, 0.8, GRAY, 14);
  b.detail(() => {
    b.fence([[-10.4, 4.2, -4], [-10.6, 4.2, 4], [-9, 4.2, 5.1], [-2, 4.2, 5.7]], false).fence([[-10.4, 4.2, -4], [-9, 4.2, -5.1], [-2, 4.2, -5.7]], false);
    for (const s of [1, -1]) { b.ladder([-3.5, 0, s * 6.3], [-3.5, 4.2, s * 6.0], [1, 0, 0]); for (let i = 0; i < 4; i++) b.rod([-8 + i * 3.1, 0.5, s * 6.32], [-7 + i * 3.1, 0.5, s * 6.36], 0.04, DARK, 4).box(-7.5 + i * 3.1, 1.5, s * 6.05, 0.7, 0.9, 0.5, i % 2 ? LIGHT : GRAY); }
    for (let i = 0; i < 24; i++) { const t = (i / 24) * 6.283; b.cyl(Math.cos(t) * 6.75, 0.04, Math.sin(t) * 6.75, 0.12, 0.12, 0.1, GRAY, 5, 4); }
  });
  void w;
  return b;
}
/** Montaje doble de artillería secundaria orientado a la banda s. */
function twinMount(b: Builder, x: number, y: number, z: number, s: number) {
  b.cyl(x, y, z, 2.7, 2.7, 0.7, GRAY, 20);
  const lo = outline(4.8, 5.2, 1.1), hi = lo.map(([a, c]): [number, number] => [a * 0.86, c * 0.8 - s * 0.35]);
  b.prism(lo, hi, x, y + 0.7, z, 2.9, GRAY);
  for (const d of [-0.95, 0.95]) b.rod([x + d, y + 2.2, z + s * 2.1], [x + d, y + 2.7, z + s * 4], 0.3, GRAY, 10, 0, 0.24).rod([x + d, y + 2.7, z + s * 4], [x + d, y + 3.8, z + s * 8], 0.17, GRAY, 10, 0, 0.13).box(x + d, y + 1.7, z + s * 2.2, 0.8, 1.3, 0.5, DARK, { kind: 4 });
  b.box(x, y + 3.6, z - s * 0.8, 1.1, 0.45, 1, LIGHT).cyl(x + 1.2, y + 3.6, z, 0.35, 0.35, 0.4, GRAY, 10);
  b.detail(() => { b.box(x - 2.4, y + 1.1, z - s * 0.6, 0.15, 1.7, 0.9, LIGHT).box(x + 2.4, y + 1.1, z - s * 0.6, 0.15, 1.7, 0.9, LIGHT); b.ladder([x, y + 0.7, z - s * 2.75], [x, y + 3.6, z - s * 2.55], [1, 0, 0]); });
}
function crew(b: Builder, seed: number, n: number, x0: number, x1: number, y: (x: number) => number, z: number) {
  const r = rng(seed), vests: RGB[] = [[0.05, 0.07, 0.11], [0.05, 0.07, 0.11], [0.32, 0.12, 0.03]];
  b.detail(() => { for (let i = 0; i < n; i++) { const x = x0 + r() * (x1 - x0); b.person(x, y(x), (r() < 0.5 ? 1 : -1) * z * (0.75 + r() * 0.25), vests[i % 3]); } });
}

function battleship() {
  const b = new Builder(), y = 7.45; b.deck = y;
  const h = hull(b, { L: 232, B: 33, H: 7.6, D: 9, rise: 5.2, stern: 0.5, rake: 13, full: 0.5, deck: [0.17, 0.145, 0.115] });
  h.rails(-112, 104); h.fittings(99, 9);
  // superestructura en terrazas
  b.house(-2, y, 0, 94, 3.3, 25, { r: 5, rb: 4 }); b.house(1, y + 3.3, 0, 76, 3, 19.5, { r: 4.5, rb: 3 }); b.house(20, y + 6.3, 0, 30, 3.1, 14.5, { r: 5, rb: 2 }); b.house(-23, y + 6.3, 0, 25, 2.7, 12.5, { r: 2 });
  // puente y torre de mando
  b.house(25.5, y + 9.4, 0, 15, 3.4, 13.5, { r: 4.4, rb: 1.5, ports: false }).y;
  b.bridge(33.02, y + 11.3, 0, 4.6, 1.15, true, 5); for (const s of [1, -1]) b.bridge(26, y + 11.3, s * 6.77, 8.4, 1.15, false, 8, s);
  b.house(24.5, y + 12.8, 0, 11.5, 3, 10, { r: 3.6, rb: 2 }); b.house(24, y + 15.8, 0, 8.4, 5, 7.6, { r: 3, tx: 0.1, tz: 0.1, ports: true });
  b.house(24, y + 20.8, 0, 10.4, 2.5, 9.4, { r: 3.8, ports: false }); b.bridge(29.24, y + 22.2, 0, 2.2, 0.85, true, 3); for (const s of [1, -1]) b.bridge(24, y + 22.2, s * 4.74, 4.6, 0.85, false, 5, s);
  b.house(24, y + 23.3, 0, 5.6, 2.6, 5.6, { r: 2.4, tx: 0.12, tz: 0.12, doors: false, ports: false });
  const finder = (x: number, yy: number) => { b.cyl(x, yy, 0, 2.3, 2.1, 1, GRAY, 20).box(x - 0.2, yy + 1, 0, 4.4, 2.3, 4.6, GRAY, { tx: 0.1, tz: 0.1 }).add(new THREE.CylinderGeometry(0.62, 0.62, 13, 16).rotateX(Math.PI / 2).translate(x, yy + 2.1, 0), LIGHT); for (const s of [1, -1]) b.box(x + 0.3, yy + 1.45, s * 6.3, 1.3, 1.3, 1.1, GRAY).box(x + 0.98, yy + 1.8, s * 6.3, 0.08, 0.6, 0.6, GLASS, { kind: 2 }); radar(b, x - 0.3, yy + 3.3, 0, 4.6, 1.2); };
  finder(24, y + 25.9);
  for (const s of [1, -1]) { b.box(26, y + 12.75, s * 8.4, 5, 0.16, 4, LIGHT); b.detail(() => b.fence([[23.5, y + 12.9, s * 6.6], [23.5, y + 12.9, s * 10.3], [28.5, y + 12.9, s * 10.3], [28.5, y + 12.9, s * 6.6]], false)); b.cyl(26, y + 12.9, s * 9.4, 0.18, 0.14, 1.1, GRAY, 8).box(26, y + 14, s * 9.4, 0.9, 0.3, 0.3, DARK, { kind: 4 }); }
  lattice(b, 15.4, y + 15, 24, 2.5);
  funnel(b, 3, y + 6.3, 13, 13.5, 8.6, 3.6, 31); funnel(b, -25, y + 9, 11, 12.5, 8.2, 3.4, 32);
  // torre de popa
  b.house(-39, y + 3.3, 0, 9, 6, 9, { r: 3 }); b.house(-39, y + 9.3, 0, 6.6, 5.2, 6.6, { r: 2.8, tx: 0.1, tz: 0.1 }); finder(-39, y + 14.5);
  lattice(b, -11.5, y + 6.3, 19, 2);
  for (const s of [1, -1]) {
    for (const x of [27, 9.5, -9, -27]) twinMount(b, x, y + 3.3, 10.6 * s, s);
    for (const x of [12, -31]) { b.house(x, y + 6.3, 7.2 * s, 3.4, 2.6, 3.4, { r: 1.4, ports: false, doors: false }); director(b, x, y + 8.9, 7.2 * s, x > 0 ? 1 : -1); }
    ciws(b, 17.5, y + 9.4, 6.4 * s, 1); ciws(b, -17, y + 9, 5.2 * s, -1);
    for (const x of [0.5, -5.5]) { b.box(x, y + 6.4, 7.8 * s, 6.6, 0.5, 2.8, GRAY, { ry: s * 0.5 }).box(x, y + 6.9, 7.8 * s, 6.6, 1.5, 2.6, LIGHT, { ry: s * 0.5 }); for (const d of [-0.6, 0.6]) b.box(x + d * Math.sin(s * 0.5), y + 8.4, 7.8 * s + d, 6.2, 0.2, 1, DARK, { kind: 4, ry: s * 0.5 }); }
    boat(b, -36, y + 3.35, 8.9 * s); b.ball(7.5, y + 14.5, 5.9 * s, 1.5).cyl(7.5, y + 9.4, 5.9 * s, 0.7, 0.5, 4, GRAY, 10);
    rafts(b, -44, y, 13.2 * s, 5); rafts(b, 34, y, 13 * s, 4);
    b.cyl(104, h.deckY(104) - 0.1, 1.9 * s, 1, 1, 0.5, GRAY, 16).cyl(104, h.deckY(104) + 0.4, 1.9 * s, 0.6, 0.75, 0.8, DARK, 16, 4);
    for (let x = 84; x < 108; x += 0.8) b.add(new THREE.TorusGeometry(0.32, 0.1, 4, 8).rotateX(Math.round(x / 0.8) % 2 ? 0 : 1.57).translate(x, h.deckY(x) + 0.2, 1.6 * s), DARK, 4);
    const v: P3[] = [[86, h.deckY(86), 0.6 * s], [79, h.deckY(79), 11 * s]]; b.m.quad([v[0], v[1], [79, h.deckY(79) + 1.1, 11 * s], [86.3, h.deckY(86) + 1.5, 0.6 * s]], Array(4).fill([0.8, 0, 0.6 * s]) as P3[], GRAY); // rompeolas
    b.rod([15.4, y + 38, 0], [101, h.deckY(101), 2 * s], 0.03, DARK, 3).rod([-11.5, y + 25, 0], [-104, 8, 5 * s], 0.03, DARK, 3);
    b.detail(() => { b.ladder([46, y, 11 * s], [43.5, y + 3.4, 11 * s], [0, 0, 1]); b.ladder([-49.5, y, 6 * s], [-46.5, y + 3.4, 6 * s], [0, 0, 1]); });
  }
  clutter(b, 5, -45, 42, y + 3.3, 11, 34); clutter(b, 6, -34, 36, y + 6.3, 8.6, 34); clutter(b, 7, -106, -82, y, 11, 24); clutter(b, 8, 84, 97, h.deckY(90) - 0.6, 6, 8); clutter(b, 9, -13, -2, y + 6.3, 5, 9);
  crew(b, 3, 26, -104, 92, h.deckY, 11);
  b.rod([112, h.deckY(112), 0], [113, h.deckY(112) + 7, 0], 0.08).rod([-114, 7, 0], [-117, 14, 0], 0.08);
  b.cyl(47.5, y - 0.1, 0, 6.6, 6.6, h.deckY(47) + 4.3 - y, GRAY, 36);
  return { b, turrets: [[70, h.deckY(70) + 3, 0, 0], [47.5, h.deckY(47) + 7, 0, 0], [-64, y + 3, 0, Math.PI]] };
}

/** Helicóptero embarcado con las palas plegadas hacia popa. */
function helicopter(b: Builder, x: number, y: number) {
  const c: RGB = [0.2, 0.225, 0.25], at = (s: number[][]) => s.map(([a, q, r, w]) => [x + a, y + q, r, w]);
  b.loft(at([[5.2, 1.5, 0.05, 0.05], [4.8, 1.55, 0.55, 0.6], [3.4, 1.75, 1.0, 1.05], [0, 1.85, 1.1, 1.15], [-2.6, 1.95, 0.95, 1.0], [-4.2, 2.3, 0.45, 0.4], [-9.4, 2.7, 0.22, 0.18]]), c, 0, 16);
  b.loft(at([[2.2, 2.9, 0.1, 0.3], [1.2, 3.1, 0.45, 0.8], [-1.6, 3.1, 0.45, 0.8], [-3, 2.8, 0.1, 0.3]]), c, 0, 12).loft(at([[4.6, 2.0, 0.05, 0.3], [3.9, 2.3, 0.5, 0.82], [2.9, 2.6, 0.35, 0.8], [2.4, 2.8, 0.05, 0.5]]), GLASS, 2, 12);
  b.cyl(x, y + 3.4, 0, 0.35, 0.25, 0.7, DARK, 10, 4).box(x - 9.5, y + 2.6, 0, 1.4, 2.6, 0.16, c, { tx: 0.35 }).box(x - 8.8, y + 2.6, 0, 1, 0.1, 3.2, c);
  for (const s of [1, -1]) { for (const k of [0.09, 0.2]) b.rod([x, y + 4, 0], [x - 8.2, y + 3.75, s * 8.2 * k], 0.12, DARK, 4); b.cyl(x + 1.6, y, s * 1.35, 0.38, 0.38, 0.3, DARK, 10, 4).rod([x + 1.6, y + 0.3, s * 1.3], [x + 1.4, y + 1.4, s * 0.8], 0.1, DARK).box(x + 0.5, y + 1.5, s * 1.13, 1.3, 1.1, 0.08, DARK, { kind: 4 }); }
  b.cyl(x - 6.8, y, 0, 0.25, 0.25, 0.25, DARK, 8, 4).rod([x - 6.8, y + 0.2, 0], [x - 6.8, y + 2.4, 0], 0.08, DARK);
}

/** Escolta furtivo con lanzadores verticales; el crucero y el destructor comparten línea. */
function escort(L: number, B: number, big: boolean) {
  const b = new Builder(), k = L / 172, y = 6.25, X = (v: number) => v * k, w = B * 0.86; b.deck = y;
  const h = hull(b, { L, B, H: 6.4, D: 6, rise: 4.6, stern: 0.78, rake: 11 * k, full: 0.52 });
  h.rails(-L / 2 + 1, L * 0.45); h.fittings(L * 0.43, 7.2);
  // cañón de proa y silos
  const gun = (gx: number, gy: number, d: number) => {
    b.cyl(gx, gy, 0, 2.5, 2.4, 0.5, GRAY, 24);
    const lo = outline(6, 3.6, 0.5), hi = lo.map(([a, c]): [number, number] => [a * 0.62 - d * 0.7, c * 0.55]); b.prism(lo, hi, gx - d * 0.3, gy + 0.5, 0, 2.9, LIGHT, 0, LIGHT);
    b.box(gx + d * 2, gy + 1.5, 0, 1.2, 0.9, 1, DARK, { kind: 4 }).rod([gx + d * 2.2, gy + 2, 0], [gx + d * 4.4, gy + 2.25, 0], 0.27, GRAY, 12, 0, 0.23).rod([gx + d * 4.4, gy + 2.25, 0], [gx + d * 9.5, gy + 2.85, 0], 0.15, DARK, 12).rod([gx + d * 9.1, gy + 2.8, 0], [gx + d * 9.6, gy + 2.86, 0], 0.2, DARK, 12);
  };
  gun(X(57), h.deckY(X(57)), 1);
  const silos = (sx: number, sy: number, nx: number) => {
    const p = X(1.6), lx = nx * p + 0.8, lz = w * 0.56; b.box(sx, sy - 0.4, 0, lx, 1, lz, GRAY).box(sx, sy + 0.6, 0, lx + 0.2, 0.08, lz + 0.2, LIGHT);
    for (let i = 0; i < nx; i++) for (let j = 0; j < 4; j++) { const cx = sx + (i - (nx - 1) / 2) * p, cz = ((j - 1.5) * lz) / 4.2; b.box(cx, sy + 0.66, cz, p * 0.84, 0.1, lz * 0.2, DARK, { kind: 4 }); b.detail(() => b.box(cx, sy + 0.75, cz, p * 0.7, 0.05, lz * 0.15, GRAY).box(cx - p * 0.4, sy + 0.72, cz, 0.1, 0.12, lz * 0.12, LIGHT)); }
  };
  silos(X(41), h.deckY(X(41)), 8);
  // puente facetado
  b.house(X(20), y, 0, X(27), 5.4, w, { tz: 0.12, front: 2.4, ports: false, r: 0.6, rb: 0 }); b.house(X(19), y + 5.4, 0, X(21.5), 5, w * 0.85, { tz: 0.15, front: 2, back: 0.4, ports: false, r: 0.5, rb: 0 }); b.house(X(18), y + 10.4, 0, X(16), 3.1, w * 0.71, { tz: 0.06, front: 0.7, ports: false, r: 0.4, rb: 0 });
  const bz = w * 0.355, bx = X(18) + X(8) - 0.42;
  b.bridge(bx, y + 12.2, 0, w * 0.62, 1.1, true, 9); for (const s of [1, -1]) b.bridge(X(20), y + 12.2, s * (bz - 0.28), X(10), 1.1, false, 8, s);
  for (const s of [1, -1]) { // alerones, radares planos y guerra electrónica
    const wz = s * (bz + 1.2); b.box(X(20.5), y + 10.3, wz, X(5), 0.25, 3, LIGHT).box(X(20.5), y + 10.5, wz + s * 1.4, X(5), 1.1, 0.12, GRAY).box(X(23), y + 10.5, wz, 0.12, 1.1, 2.8, GRAY); b.cyl(X(21.4), y + 10.5, wz + s * 0.6, 0.16, 0.14, 1.2, GRAY, 8).box(X(21.4), y + 11.7, wz + s * 0.6, 0.6, 0.35, 0.5, DARK, { kind: 4 });
    for (const [px, dir] of [[X(26.6), 1], [X(10.4), -1]] as const) {
      const yaw = dir > 0 ? s * 0.75 : Math.PI - s * 0.75, n: P3 = [Math.cos(yaw) * 0.97, 0.22, Math.sin(yaw) * 0.97], c: P3 = [px, y + 7.7, s * w * 0.375];
      const disc = (r: number, out: number, col: RGB, kind: number) => { const g = new THREE.CylinderGeometry(r, r * 1.06, 0.35, 8).rotateY(Math.PI / 8); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...n).normalize())); b.add(g.translate(c[0] + n[0] * out, c[1] + n[1] * out, c[2] + n[2] * out), col, kind); };
      disc(2.3, 0, GRAY, 0); disc(2.05, 0.12, LIGHT, 0); disc(1.8, 0.2, [0.16, 0.165, 0.155], 4);
    }
    b.box(X(13), y + 9, s * w * 0.4, 2, 2.2, 1.3, LIGHT, { tz: 0.2 }).box(X(13), y + 9.3, s * (w * 0.4 + 0.62), 1.6, 0.6, 0.2, DARK, { kind: 4 });
  }
  b.house(X(16.5), y + 13.5, 0, X(12), 2.6, w * 0.48, { tz: 0.2, tx: 0.12, ports: false, doors: false });
  tripod(b, X(14), y + 16, big ? 21 : 17); director(b, X(20), y + 16.2, 0, 1);
  for (const s of [1, -1]) b.cyl(X(16), y + 16.1, w * 0.17 * s, 0.6, 0.5, 1).ball(X(16), y + 18, w * 0.17 * s, 1.15);
  // chimeneas, hangar y cubierta de vuelo
  b.house(X(-14), y, 0, X(43), 4.5, w * 0.9, { tz: 0.1, ports: false });
  funnel(b, X(-2), y + 4.5, 8.6, X(12), w * 0.56, 1, L); b.house(X(-12.5), y + 4.5, 0, X(6), 3, w * 0.6, { tz: 0.12, ports: false });
  if (big) { funnel(b, X(-23), y + 4.5, 7.8, X(11), w * 0.52, 1, L + 1); lattice(b, X(-12.5), y + 7.5, 13, 1.3); }
  b.house(X(-40), y, 0, X(18), 6.4, w * 0.86, { tz: 0.1, ports: false });
  for (const s of [1, -1]) { // portones del hangar con lamas
    const dx = X(-49) - 0.05, dz = s * w * 0.2; b.box(dx, y + 0.1, dz, 0.24, 5, w * 0.33, GRAY); b.detail(() => { for (let i = 0; i < 11; i++) b.box(dx - 0.14, y + 0.3 + i * 0.44, dz, 0.1, 0.08, w * 0.31, DARK, { kind: 4 }); b.box(dx - 0.1, y + 5.4, dz, 0.4, 0.2, 0.7, LAMP, { kind: 5 }); });
    b.detail(() => { const x0 = -L / 2 + 1.5, x1 = X(-52); for (let x = x0; x < x1; x += 2.4) { const z = (h.half(x) + 0.1) * s, e = (h.half(x + 2.4) + 0.1) * s; b.rod([x, y, z], [x, y - 0.1, z + 1.5 * s], 0.05, LIGHT, 4).rod([x, y - 0.1, z + 1.5 * s], [x + 2.4, y - 0.1, e + 1.5 * s], 0.04, LIGHT, 4); for (const q of [0.4, 0.8, 1.2]) b.rod([x, y - 0.05, z + q * s], [x + 2.4, y - 0.05, e + q * s], 0.02, DARK, 3); } });
    boat(b, X(-10), y + 0.1, s * (w * 0.5 + 0.35)); rafts(b, X(-30), y + 4.55, s * w * 0.4, big ? 5 : 3); rafts(b, X(6), y, s * (w * 0.5 + 0.6), 0);
    b.add(new THREE.CylinderGeometry(0.27, 0.27, 3.6, 12).rotateZ(1.57).translate(X(-36), y + 1.4, s * (w * 0.5 - 0.2)), GRAY);
    for (let i = 0; i < 4; i++) { const px = X(-14.5) + i * 0.95; b.add(new THREE.CylinderGeometry(0.36, 0.36, 5.4, 12).rotateX(1.57 - 0.3 * s).translate(px, y + 9 + (i % 2) * 0.05, s * 1.9), LIGHT); }
    b.box(X(-14.5) + 1.4, y + 7.6, s * 1.9, 4.2, 1.1, 0.3, GRAY);
  }
  ciws(b, X(-37), y + 6.55, 0, -1); ciws(b, X(31.5), h.deckY(X(31)), 0, 1); director(b, X(-31), y + 6.55, 0, -1);
  helicopter(b, X(-63), y + 0.05);
  if (big) { silos(X(-40), y + 6.4, 0); gun(X(-79), y, -1); }
  clutter(b, L, X(-33), X(6), y + 4.6, w * 0.4, 26); clutter(b, L + 1, X(-47), X(-33), y + 6.5, w * 0.36, 9); clutter(b, L + 2, X(63), X(74), h.deckY(X(67)), 3, 8);
  crew(b, L, 12, X(-52), X(48), h.deckY, w * 0.52);
  b.rod([L * 0.47, h.deckY(L * 0.47), 0], [L * 0.475, h.deckY(L * 0.47) + 5, 0], 0.07).rod([-L / 2 + 1, y, 0], [-L / 2 - 1, y + 6, 0], 0.07);
  return { b, silo: [X(41), h.deckY(X(41)) + 1, 0] };
}

/** Caza embarcado de 17 m; plegado lleva las puntas de las alas hacia arriba. */
export function fighter(folded: boolean) {
  const b = new Builder(), c: RGB = [0.27, 0.3, 0.33], d: RGB = [0.21, 0.235, 0.26];
  b.loft([[9.2, 2.1, 0.03, 0.03], [8.2, 2.15, 0.27, 0.27], [6.4, 2.3, 0.55, 0.52], [4.4, 2.45, 0.74, 0.66], [2, 2.45, 0.8, 0.8], [0, 2.4, 0.76, 1.15], [-3, 2.35, 0.7, 1.4], [-6, 2.35, 0.6, 1.3], [-7.6, 2.4, 0.42, 1.05]], c, 0, 16);
  b.loft([[5.9, 2.75, 0.03, 0.05], [5, 2.98, 0.4, 0.36], [3.7, 3.1, 0.48, 0.42], [2.2, 3.05, 0.32, 0.3], [1, 3.0, 0.05, 0.1]], GLASS, 2, 12);
  const wing = (pts: number[][], y: number, h: number, col = c) => { b.slab(pts, y, h, col); b.slab(pts.map(([x, z]) => [x, -z]), y, h, col); };
  wing([[5.4, 0.55], [1.8, 1.35], [0.4, 1.5], [-3.9, 1.3]], 2.42, 0.12); wing(folded ? [[0.6, 1.3], [-0.6, 3.7], [-3.9, 3.7], [-4, 1.2]] : [[0.6, 1.3], [-2, 6], [-4.1, 6], [-4, 1.2]], 2.32, 0.17); wing([[-5, 0.9], [-7, 3.1], [-8.4, 3.1], [-7.8, 0.9]], 2.3, 0.12, d);
  for (const s of [1, -1]) {
    if (folded) b.obox([-2.6, 3.45, s * 3.75], [1, 0, 0], [0, 1, 0], [0, 0, 1], 2.7, 2.2, 0.15, d);
    const t = b.m.pos.length; b.box(-5.6, 2.8, s * 1.0, 2.7, 2.9, 0.13, d, { tx: 0.4 }); for (let i = t; i < b.m.pos.length; i += 3) { const q = b.m.pos[i + 1] - 2.8; b.m.pos[i + 2] += s * q * 0.36; b.m.pos[i] -= q * 0.45; }
    b.box(0.9, 1.65, s * 1.2, 2.8, 1.1, 0.75, d).box(2.32, 1.72, s * 1.2, 0.06, 0.95, 0.6, BLACK, { kind: 4 });
    b.add(new THREE.CylinderGeometry(0.42, 0.52, 1.3, 14).rotateZ(Math.PI / 2).translate(-8, 2.35, s * 0.56), DARK, 4);
    b.rod([-1.6, 0.4, s * 1.55], [-1.3, 2, s * 1.1], 0.1, WHITE, 5, 0).add(new THREE.CylinderGeometry(0.4, 0.4, 0.3, 12).rotateX(1.57).translate(-1.6, 0.4, s * 1.7), BLACK, 4);
    if (!folded) b.add(new THREE.CylinderGeometry(0.1, 0.1, 3, 8).rotateZ(1.57).translate(-2.9, 2.4, s * 6.1), LIGHT);
    b.add(new THREE.CapsuleGeometry(0.32, 3.4, 4, 10).rotateZ(1.57).translate(-1, 1.65, s * 2.9), c);
  }
  b.rod([5.2, 0.35, 0], [5, 2, 0], 0.09, WHITE, 5, 0).add(new THREE.CylinderGeometry(0.3, 0.3, 0.35, 10).rotateX(1.57).translate(5.2, 0.3, 0), BLACK, 4);
  return b.base;
}

function carrier() {
  const b = new Builder(), y = 18.6; b.deck = y;
  const h = hull(b, { L: 284, B: 37, H: 14.5, D: 10, rise: 3.6, stern: 0.72, rake: 15, full: 0.6 }); h.fittings(122, 11);
  // cubierta de vuelo con pista oblicua
  const edge = [[-146, -16], [-146, 17], [-112, 25], [-60, 26], [30, 26], [58, 22], [84, 17], [146, 13], [146, -13], [96, -15], [52, -28], [20, -30], [-70, -30], [-104, -25]] as [number, number][];
  b.prism(edge, edge, 0, y - 1.7, 0, 1.7, GRAY, 0, null);
  for (const f of THREE.ShapeUtils.triangulateShape(edge.map(([x, z]) => new THREE.Vector2(x, z)), [])) for (const [yy, up, c, kind] of [[y, 1, DECK, 1], [y - 1.7, -1, GRAY, 0]] as const) { const v: P3 = [0, up, 0]; b.m.tri(f.map((i): P3 => [edge[i][0], yy, edge[i][1]]), [v, v, v], c, kind, [9, 9, 9], [9, 9, 9]); }
  /** Borde de la cubierta en x para la banda s. */
  const rim = (x: number, s: number) => { const e = s > 0 ? edge.slice(1, 8) : [edge[0], ...edge.slice(8).reverse()]; for (let i = 0; i < e.length - 1; i++) if (x >= e[i][0] && x <= e[i + 1][0]) return e[i][1] + ((e[i + 1][1] - e[i][1]) * (x - e[i][0])) / (e[i + 1][0] - e[i][0]); return 13 * s; };
  const lifts: [number, number][] = [[52, 1], [-12, 1], [-88, 1], [-78, -1]], near = (x: number, s: number, m: number) => lifts.some(([q, t]) => t === s && Math.abs(q - x) < m);
  for (const s of [1, -1]) {
    // voladizo que une el casco con la cubierta
    for (let x = -132; x < 100; x += 8) {
      const e = x + 8, P = (q: number, yy: number, z: number): P3 => [q, yy, z * s], a = Math.abs(rim(x, s)) - 0.6, c = Math.abs(rim(e, s)) - 0.6, i0 = h.skin(x, 8.4, 1)[2], i1 = h.skin(e, 8.4, 1)[2];
      const open = near(x + 4, s, 10.5);
      if (!open) {
        const n: P3 = [0, -0.55, 0.83 * s], m: P3 = [0, 0, s];
        b.m.quad([P(x, 8.4, i0 - 0.1), P(e, 8.4, i1 - 0.1), P(e, y - 5.2, c - 2.4), P(x, y - 5.2, a - 2.4)], [n, n, n, n], GRAY, 0, [9, 9, 9, 9], [5, 5, 0, 0]);
        b.m.quad([P(x, y - 5.2, a - 2.4), P(e, y - 5.2, c - 2.4), P(e, y - 1.7, c - 2.2), P(x, y - 1.7, a - 2.2)], [m, m, m, m], GRAY, 0, [0, 0, 3.5, 3.5], [3.5, 3.5, 0, 0]);
        b.obox([x + 4, y - 5.25, s * ((a + c) / 2 - 1.6)], [1, 0, 0], [0, 1, 0], [0, 0, 1], 8, 0.16, 2.4, LIGHT); // galería
        if (x % 24 === 4) b.box(x + 4, y - 5, s * ((a + c) / 2 - 2.3), 4.4, 2.6, 0.5, BLACK, { kind: 4 });
        b.detail(() => {
          b.fence([P(x, y - 5.15, a - 0.5), P(e, y - 5.15, c - 0.5)], false, 2.7);
          for (let i = 0; i < 3; i++) if (x % 24 !== 4) { const q = x + 1.6 + i * 2.4; b.add(new THREE.CylinderGeometry(0.42, 0.42, 1.6, 10).rotateZ(1.57).translate(q, y - 6.1, s * (a - 0.7)), WHITE); }
          b.rod(P(x, y - 2.3, a - 2), P(e, y - 2.3, c - 2), 0.1, LIGHT, 5, 0).rod(P(x, y - 2.7, a - 2.05), P(e, y - 2.7, c - 2.05), 0.06, DARK, 4);
          if (x % 16 === 4) b.obox(P(x + 2, y - 4, a - 2.2), [1, 0, 0], [0, 1, 0], [0, 0, 1], 1, 2, 0.16, LIGHT).box(x + 2, y - 2.9, s * (a - 2.1), 0.3, 0.2, 0.4, LAMP, { kind: 5 });
        });
      }
      // redes de seguridad del borde
      b.detail(() => { const r0 = Math.abs(rim(x, s)), r1 = Math.abs(rim(e, s)); b.rod(P(x, y - 0.3, r0 + 1.4), P(e, y - 0.3, r1 + 1.4), 0.05, LIGHT, 4); for (const k of [0.45, 0.9]) b.rod(P(x, y - 0.2, r0 + k), P(e, y - 0.2, r1 + k), 0.025, DARK, 3); for (let i = 0; i < 3; i++) { const q = x + i * 2.7, r = r0 + ((r1 - r0) * i) / 3; b.rod(P(q, y - 0.15, r), P(q, y - 0.3, r + 1.4), 0.05, LIGHT, 4); } });
    }
    ciws(b, -139, y - 4.4, 16 * s, -1); b.box(-139, y - 5.4, 14.5 * s, 7, 1, 7, GRAY); ciws(b, 112, y - 5.4, 16.2 * s, 1); b.box(112, y - 6.4, 13.6 * s, 7, 1, 8, GRAY);
    b.box(-128, y - 5.6, 21 * s, 7, 1, 7, GRAY).box(-128, y - 4.6, 22 * s, 4, 1, 3, GRAY).box(-128, y - 3.6, 22 * s, 4.4, 2.4, 3.6, LIGHT, { ry: s });
    for (let x = -120; x < 90; x += 21) b.detail(() => b.rod([x, y - 1, rim(x, s) + 0.6 * s], [x, y + 5.5, rim(x, s) + 4.5 * s], 0.05, DARK, 4)); // antenas abatibles
    b.detail(() => { for (let x = -110; x < 90; x += 5.5) { const p = h.skin(x, 6.4, s); b.box(p[0], p[1], p[2], 0.5, 0.35, 0.16, DARK, { kind: 4 }); } });
  }
  for (const [x, s] of lifts) { // ascensores y bocas del hangar
    const r = rim(x, s), hz = h.skin(x, 11, s)[2]; b.box(x, 8.7, hz - s * 0.1, 20.5, 6.9, 0.5, LIGHT).box(x, 9, hz, 19, 6.2, 0.6, BLACK, { kind: 4 });
    for (let i = 0; i < 4; i++) b.box(x - 7.4 + i * 2.1, 9, hz + s * 0.1, 1.9, 6.2, 0.6, GRAY);
    for (let i = 0; i < 5; i++) b.box(x - 1 + i * 2, 14.6, hz + s * 0.35, 0.5, 0.22, 0.2, LAMP, { kind: 5 });
    b.box(x, y - 1.4, r + s * 4.2, 21, 1.25, 9.6, DECK, { kind: 1 }).box(x, y - 2, r + s * 4.2, 20, 0.6, 8.6, GRAY);
    for (const d of [-9.6, 9.6]) b.rod([x + d, y - 1.9, r + s * 7], [x + d, 9.5, hz], 0.32, GRAY, 6, 0).box(x + d, 8.6, hz, 0.7, y - 10.4, 0.9, LIGHT);
    b.box(x, y - 3.2, hz + (r - hz) * 0.4, 20, 1.6, Math.abs(r - hz) * 0.8, GRAY); b.feet.push([x, r + s * 4, 21, 9.4]);
  }
  // isla
  const ix = -34, iz = 20, side = (yy: number, w: number, z: number, n: number) => { for (const s of [1, -1]) b.bridge(ix + 2, yy, iz + s * z, w, 1.15, false, n, s); };
  b.house(ix, y, iz, 32, 5.6, 8.4, { r: 1.2, rb: 1 }); b.house(ix + 1, y + 5.6, iz, 27, 3.4, 9.2, { r: 1.5 });
  b.house(ix + 2, y + 9, iz, 22, 3.4, 9.6, { r: 1.2, ports: false }); side(y + 11, 18, 4.82, 14); b.bridge(ix + 13.02, y + 11, iz, 6.6, 1.15, true, 6);
  b.house(ix + 2, y + 12.4, iz, 19, 3.2, 8.4, { r: 1.2, ports: false }); side(y + 14.3, 15.6, 4.22, 12); b.bridge(ix + 11.52, y + 14.3, iz, 5.6, 1.15, true, 5);
  b.house(ix + 1, y + 15.6, iz, 14, 2.2, 6.6, { r: 1, ports: false });
  lattice(b, ix + 1, y + 17.9, 20, 2.3, iz);
  b.house(ix - 11, y + 12.4, iz, 5, 6, 4.6, { r: 1.4, ports: false, doors: false }); radar(b, ix - 11, y + 18.5, iz, 8.6, 4.2);
  b.ball(ix + 9.6, y + 17.4, iz + 2.4, 1.7).ball(ix + 9.6, y + 17, iz - 2.6, 1.2).ball(ix - 14.5, y + 11, iz + 2.4, 1.6).cyl(ix - 14.5, y + 5.6, iz + 2.4, 0.7, 0.6, 4.2, GRAY, 10);
  for (const s of [1, -1]) { b.box(ix + 11, y + 9, iz + s * 6, 4, 0.2, 3, LIGHT); b.detail(() => b.fence([[ix + 9, y + 9.2, iz + s * 4.8], [ix + 9, y + 9.2, iz + s * 7.4], [ix + 13, y + 9.2, iz + s * 7.4], [ix + 13, y + 9.2, iz + s * 4.8]], false)); }
  b.box(ix - 25, y, iz + 1, 8, 2.2, 3.4, [0.42, 0.33, 0.05]).box(ix - 22.4, y + 2.2, iz + 1, 2.2, 1.6, 2.4, GLASS, { kind: 2 }).rod([ix - 26, y + 2, iz + 1], [ix - 15, y + 9.5, iz + 1], 0.3, [0.42, 0.33, 0.05], 6, 0).rod([ix - 26, y + 6, iz + 1], [ix - 16, y + 9.2, iz + 1], 0.06, DARK); // grúa de cubierta
  // aviación embarcada, tractores y dotación
  const parked = fighter(true), ready = fighter(false), jet = (m: Mesh, x: number, z: number, ry: number) => { b.m.stamp(m, x, y + 0.02, z, ry); b.feet.push([x, z, 9, 5]); };
  for (let i = 0; i < 6; i++) jet(parked, 94 - i * 11.6, 8.6 + (i < 3 ? 0 : 6.4), -2.2);
  for (let i = 0; i < 5; i++) jet(parked, -64 - i * 10.4, 18.6, 2.1);
  for (let i = 0; i < 4; i++) jet(parked, -128 + i * 10.6, -10 - i * 2.3, 0.95);
  jet(ready, 72, -6.4, 0.02); jet(ready, 47, -18, 0.14); jet(ready, 22, 6, 0.5);
  const r = rng(12), yellow: RGB = [0.5, 0.38, 0.06];
  for (let i = 0; i < 13; i++) { const x = -58 + r() * 100, z = 12 + r() * 3, ry = r() * 6; b.box(x, y + 0.3, z, 3.4, 0.8, 1.7, yellow, { ry }).box(x, y + 1.1, z, 1, 0.7, 1, DARK, { ry, kind: 4 }); for (const [a, c] of [[1.1, 0.8], [1.1, -0.8], [-1.1, 0.8], [-1.1, -0.8]]) b.cyl(x + a * Math.cos(ry) + c * Math.sin(ry), y, z - a * Math.sin(ry) + c * Math.cos(ry), 0.35, 0.35, 0.5, BLACK, 8, 4); }
  const vests: RGB[] = [[0.46, 0.34, 0.04], [0.04, 0.2, 0.08], [0.32, 0.04, 0.03], [0.05, 0.1, 0.32], [0.55, 0.55, 0.52], [0.24, 0.05, 0.28]];
  b.detail(() => { for (let i = 0; i < 64; i++) b.person(-76 + r() * 176, y, (r() - 0.34) * 30, vests[i % 6]); });
  for (const [x, z] of [[62, -6.4], [36, -20]]) b.obox([x, y + 1.7, z], [0.45, 0.89, 0], [0, 0, 1], [-0.89, 0.45, 0], 4, 9, 0.3, GRAY); // deflectores de chorro
  b.detail(() => { for (const x of [-101, -89, -77, -65]) b.rod([x, y + 0.12, -1 + x * 0.135 + 20], [x, y + 0.12, -29], 0.04, BLACK, 4); });
  return { b };
}

function submarine() {
  const b = new Builder(), L = 170, R = 8.6, pos: number[] = [], idx: number[] = [], nx = 100, ns = 48, tile: RGB = [0.036, 0.04, 0.044];
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ns; j++) {
    const t = i / nx, a = (j / ns) * Math.PI * 2;
    const r = R * (t > 0.86 ? Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.14) ** 2)) : t < 0.32 ? 1 - ((0.32 - t) / 0.32) ** 2.1 * 0.97 : 1);
    pos.push((t - 0.5) * L, Math.min(Math.sin(a) * r, r * 0.84) - 3.6, Math.cos(a) * r); // cubierta plana sobre los silos
    if (i < nx && j < ns) { const A = i * (ns + 1) + j, B = A + ns + 1; idx.push(A, A + 1, B, B, A + 1, B + 1); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); b.add(g, BLACK, 3);
  const y = R * 0.84 - 3.6;
  // vela con base carenada y puente abierto
  const foil = (k: number, w: number): [number, number][] => { const o: [number, number][] = []; for (let i = 0; i <= 11; i++) { const t = i / 11; o.push([9.4 * k - t * 19.6 * k, 2.35 * w * (1.55 * Math.sqrt(t) * (1 - t) ** 0.7 + 0.02)]); } return [...o, ...o.slice(1, -1).reverse().map(([x, z]): [number, number] => [x, -z])]; };
  b.prism(foil(1.1, 1.35), foil(1.01, 1.03), 34, y - 0.3, 0, 1.5, BLACK, 0, null); b.prism(foil(1.01, 1.03), foil(0.97, 0.96), 34, y + 1.2, 0, 8, BLACK, 0, null); b.prism(foil(0.97, 0.96), foil(0.93, 0.8), 34, y + 9.2, 0, 0.5, BLACK, 0, tile);
  b.box(39, y + 9.72, 0, 2.4, 0.9, 1.9, BLACK, { tx: 0.1 }).box(39, y + 10.64, 0, 1.9, 0.02, 1.4, DARK, { kind: 4 }).box(40.3, y + 10.4, 0, 0.1, 0.6, 1.5, GLASS, { kind: 2 });
  for (const s of [1, -1]) { // timones de la vela
    const f = (k: number): [number, number][] => [[2.7 * k, 0], [1.6 * k, 0.22 * k], [-2.4 * k, 0.03], [-2.4 * k, -0.03], [1.6 * k, -0.22 * k]], ring = (k: number, z: number) => f(k).map(([a, q]): P3 => [35.4 + a, y + 5.6 + q, z * s]), lo = ring(1, 1.6), hi = ring(0.72, 8.6);
    for (let i = 0; i < 5; i++) { const j = (i + 1) % 5, q = lo[i][1] + lo[j][1] - 2 * (y + 5.6) >= 0 ? 1 : -1, n: P3 = [i === 0 || i === 4 ? 0.2 : -0.03, q, 0]; b.m.quad([lo[i], lo[j], hi[j], hi[i]], [n, n, n, n], BLACK, 0); }
    b.box(-78, -3.2, s * 7, 6, 0.6, 9, BLACK, { tx: 0.35 }).box(-79, -5.6, s * 11.3, 5, 5.4, 0.45, BLACK, { tx: 0.3 });
    for (let i = 0; i < 24; i++) b.box(-56 + i * 5.4, y - 1.25, s * (R * 0.7), 2.6, 0.2, 0.3, [0.01, 0.011, 0.012]); // imbornales
    b.detail(() => { for (let i = 0; i < 17; i++) b.box(-52 + i * 7, y, s * 4.3, 0.7, 0.3, 0.18, DARK, { kind: 4 }); b.rod([-60, y + 0.12, s * 4.7], [66, y + 0.12, s * 4.7], 0.05, DARK, 4); b.rod([-56, y - 0.7, s * 6.1], [58, y - 0.7, s * 6.1], 0.22, BLACK, 6, 0); });
  }
  for (const [x, r, k, top] of [[36.4, 0.26, 6.4, 0.34], [34.8, 0.16, 8, 0.24], [33, 0.36, 4.6, 0.36], [31, 0.12, 9.4, 0.12], [29.4, 0.3, 2.6, 0.3]]) b.cyl(x, y + 9.3, 0.25, r, r, k, DARK, 12, 4).cyl(x, y + 9.3 + k, 0.25, top, top * 0.8, 0.8, DARK, 12, 4);
  b.ball(33, y + 14.8, 0.25, 0.6, DARK, 12).box(29.4, y + 12.2, 0.25, 0.4, 0.5, 2.2, DARK, { kind: 4 });
  b.box(-78, 0, 0, 7, 6.4, 0.6, BLACK, { tx: 0.35 });
  for (let i = 0; i < 10; i++) for (const z of [-2.1, 2.1]) { const x = 17 - i * 5.2; b.cyl(x, y - 0.02, z, 1.82, 1.8, 0.1, DARK, 28, 4).cyl(x, y + 0.06, z, 1.66, 1.6, 0.12, tile, 28, 1); b.detail(() => { b.box(x + 1.75, y + 0.02, z, 0.5, 0.22, 0.7, BLACK).cyl(x, y + 0.18, z, 0.28, 0.28, 0.05, DARK, 10, 4); }); }
  for (const x of [54, 24.5, -44]) b.cyl(x, y, 0, 0.75, 0.7, 0.16, DARK, 18, 4).cyl(x, y + 0.14, 0, 0.5, 0.5, 0.06, tile, 18);
  b.loft([[60, y + 0.1, 0.05, 0.2], [58, y + 0.1, 0.5, 0.9], [54.5, y, 0.05, 0.3]], BLACK, 0, 10).detail(() => { for (const [x, z] of [[38.6, 0.3], [39.3, -0.4]]) b.person(x, y + 9.4, z, [0.05, 0.07, 0.11]); b.rod([37.6, y + 9.7, 0], [37.4, y + 14.6, 0], 0.03, LIGHT, 3); });
  return { b, silo: [6, y + 0.4, 2] };
}

/** Marcas pintadas: cubierta (parte superior) y número de casco (inferior). */
function paint(id: number, numeral: string, feet: number[][]) {
  const c = document.createElement("canvas"); c.width = id === 0 ? 2048 : 1024; c.height = c.width / 2;
  const g = c.getContext("2d")!, W = c.width, D = c.height * 0.72;
  const L = [292, 232, 172, 170, 112][id], B = [62, 33, 19, 17.2, 15.5][id], sx = W / L, sz = D / B;
  g.save(); g.translate(W / 2, D / 2); g.scale(sx, sz); // metros
  g.strokeStyle = g.fillStyle = "rgba(225,228,222,.85)"; g.lineWidth = 0.5;
  if (id === 0) {
    g.save(); g.rotate(-0.135); g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(-146, -1); g.lineTo(62, -1); g.moveTo(-146, -21); g.lineTo(50, -21); g.stroke();
    g.setLineDash([7, 4]); g.beginPath(); g.moveTo(-146, -11); g.lineTo(56, -11); g.stroke(); g.setLineDash([]);
    g.fillRect(-140, -20, 2.4, 18); g.strokeStyle = "rgba(20,20,20,.9)"; g.lineWidth = 0.28;
    for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(-104 + i * 12, -21); g.lineTo(-104 + i * 12, -1); g.stroke(); }
    g.restore();
    g.strokeStyle = "rgba(225,228,222,.7)"; g.lineWidth = 0.35;
    for (const z of [-7, 6]) { g.setLineDash([3, 3]); g.beginPath(); g.moveTo(50, z); g.lineTo(143, z * 0.75); g.stroke(); g.setLineDash([]); g.fillStyle = "rgba(0,0,0,.6)"; g.fillRect(50, z - 0.4, 88, 0.5); }
    g.strokeStyle = "rgba(190,40,25,.8)"; g.beginPath(); g.moveTo(-60, 12.4); g.lineTo(100, 9); g.stroke();
    g.fillStyle = "rgba(225,228,222,.8)"; g.save(); g.translate(124, 0); g.rotate(-Math.PI / 2); g.font = "700 17px 'Barlow Condensed'"; g.textAlign = "center"; g.fillText(numeral, 0, 6); g.restore();
    g.fillStyle = "rgba(8,8,9,.33)"; for (let i = 0; i < 90; i++) { const a = (i * 97.3) % 280 - 140, z = ((i * 53.7) % 44) - 24; g.fillRect(a, z, 9 + (i % 7) * 5, 0.35); }
  } else if (id === 2 || id === 4) {
    const x = -L * 0.375, r = B * 0.36;
    g.lineWidth = 0.32; g.beginPath(); g.arc(x, 0, r, 0, 7); g.stroke(); g.beginPath(); g.moveTo(x - r * 1.5, 0); g.lineTo(x + r * 1.5, 0); g.moveTo(x, -r); g.lineTo(x, r); g.stroke();
    g.strokeRect(x - r * 1.6, -r * 1.15, r * 3.2, r * 2.3);
  } else if (id === 1) {
    g.lineWidth = 0.3; g.beginPath(); g.arc(-98, 0, 8, 0, 7); g.stroke();
    g.strokeStyle = "rgba(20,14,8,.35)"; g.lineWidth = 0.09; for (let z = -16; z < 16; z += 0.55) { g.beginPath(); g.moveTo(-116, z); g.lineTo(116, z); g.stroke(); } // tablones
  }
  // sombra de contacto de todo lo que se apoya en la cubierta
  for (const grow of [2.6, 1.9, 1.3, 0.8, 0.4]) { g.fillStyle = "rgba(4,5,6,.13)"; for (const [x, z, lx, lz] of feet) { g.beginPath(); g.roundRect(x - lx / 2 - grow, z - lz / 2 - grow, lx + grow * 2, lz + grow * 2, grow); g.fill(); } }
  g.restore();
  g.font = `700 ${c.height * 0.27}px 'Barlow Condensed'`; g.textBaseline = "middle"; g.textAlign = "center";
  if (id !== 3) { g.fillStyle = "rgba(12,13,14,.9)"; g.fillText(numeral, W / 4 + W * 0.004, D + (c.height - D) / 2 + W * 0.004); g.fillStyle = "rgba(226,229,226,.92)"; g.fillText(numeral, W / 4, D + (c.height - D) / 2); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.flipY = false;
  return { tex: t, size: new THREE.Vector2(L, B), num: [[118, 7.5, 0, 8], [86, 5.4, 0, 6], [66, 4.8, 0, 5], [0, 0, 0, 0], [42, 4.6, 0, 4.4]][id] };
}

/** Eslora, semimanga, altura del casco y de la superestructura, para agua, sombras y cámaras. */
export const DIMS = [
  { half: 143, beam: 19, hull: 17, tower: 40 }, { half: 116, beam: 16.5, hull: 9, tower: 40 }, { half: 86, beam: 9.5, hull: 7, tower: 34 },
  { half: 85, beam: 8.6, hull: 3.4, tower: 11 }, { half: 56, beam: 7.7, hull: 7, tower: 30 },
];
export const MAX_HITS = 5;

/** `fine`: detalle que solo se dibuja en los planos cercanos. */
export interface ShipModel { group: THREE.Group; hits: THREE.Vector4[]; burn: { value: number }; turrets: THREE.Object3D[]; fine: THREE.Object3D[]; silo: THREE.Vector3 }

export function createShipyard(noise: THREE.Texture) {
  const plans = [carrier, battleship, () => escort(172, 19, true), submarine, () => escort(112, 15.5, false)].map((f) => {
    const p = f() as { b: Builder; turrets?: number[][]; silo?: number[] };
    return { ...p, feet: p.b.feet, geo: p.b.base.geometry(), detail: p.b.fine.geometry() };
  });
  const gun = bigTurret(), turret = gun.base.geometry(), turretFine = gun.fine.geometry();
  const numerals = [["68", "61", "57", "", "104"], ["91", "35", "22", "", "177"]];

  return function build(id: number, fleet: 0 | 1): ShipModel {
    const plan = plans[id], art = paint(id, numerals[fleet][id], plan.feet);
    const hits = Array.from({ length: MAX_HITS }, () => new THREE.Vector4(0, 0, 0, 0)), burn = { value: 0 };
    const make = (decals: boolean) => {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide });
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, { uNoise: { value: noise }, uPaint: { value: art.tex }, uDeck: { value: art.size }, uNum: { value: new THREE.Vector4(...art.num) }, uHits: { value: hits }, uBurn: burn, uWet: WET, uDecals: { value: decals ? 1 : 0 }, uSub: { value: id === 3 ? 1 : 0 } });
        s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 info; varying float vKind; varying vec2 vSpan; varying vec3 vO,vON;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvKind=info.x; vSpan=info.yz; vO=position; vON=normal;");
        s.fragmentShader = s.fragmentShader.replace("#include <common>", /* glsl */ `#include <common>
          uniform sampler2D uNoise,uPaint; uniform vec2 uDeck; uniform vec4 uNum,uHits[${MAX_HITS}]; uniform float uWet,uBurn,uDecals,uSub; varying float vKind; varying vec2 vSpan; varying vec3 vO,vON;
          float gRough,gGlow,gLamp; float seam(float v,float w){ float f=abs(fract(v)-.5)*2., a=fwidth(v)*2.; return smoothstep(1.-w-a,1.-w+a*.2,f)*clamp(w/max(a,1e-4),0.,1.); }`)
          .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
          { vec3 an=abs(vON); bool side=an.y<.6; float k=floor(vKind+.5);
            vec2 q=side?(an.z>an.x?vO.xy:vO.zy):vO.xz;
            float n1=texture2D(uNoise,q*.021).r, n2=texture2D(uNoise,q*.13).g, streak=texture2D(uNoise,vec2(q.x*.19,q.y*.011+.3)).g, st2=texture2D(uNoise,vec2(q.x*.6,q.y*.03)).b;
            vec3 c=diffuseColor.rgb; gRough=.62; gGlow=0.;
            if(k==0.||k==3.){
              vec2 pl=side?vec2(q.x/8.4+floor(q.y/2.7)*.5,q.y/2.7):q/vec2(5.,5.); float h=fract(sin(dot(floor(pl+.5),vec2(12.9,78.2)))*43758.5);
              c*=(.93+.13*n1)*(.975+.05*h); c*=1.-.15*max(seam(pl.x,.006),seam(pl.y,.016)); // cordones de soldadura
              if(side){ float run=streak*.55+st2*.45, fall=exp(-max(vSpan.y,0.)*.42); // churretes que nacen en el borde superior
                c*=1.-smoothstep(.50,.80,run)*(.10+.42*fall)*(.5+.7*n1);
                float rust=smoothstep(.62,.84,run)*(k==3.?.55:.35)*(.25+fall)*(1.-uSub); c=mix(c,vec3(.155,.062,.028),clamp(rust,0.,.6));
                c=mix(c,vec3(.30,.31,.30),(k==3.?1.:0.)*(1.-uSub)*smoothstep(4.5,1.8,vO.y+n1*1.6)*smoothstep(.45,.75,n2)*.16); } // sal
              else c*=.86+.22*n2;
              gRough=.44+.20*n2-.08*h;
            }
            if(side&&k<4.5) c*=mix(.58,1.,smoothstep(0.,1.7,vSpan.x)); // oclusión en el pie de las paredes
            if(vON.y<-.5) c*=.55;
            if(k==3.&&uSub<.5){ float w=vO.y+(n1-.5)*.12; vec3 boot=vec3(.018,.019,.02); c=mix(c,boot,1.-smoothstep(1.55,1.65,w)); c=mix(c,vec3(.075,.017,.012)*(.7+.6*n1),1.-smoothstep(.15,.3,w));
              c=mix(c,vec3(.10,.095,.07),smoothstep(2.6,1.2,w)*n1*.35); gRough=mix(.22,gRough,smoothstep(1.5,4.5,vO.y)); }
            if(uSub>.5){ vec2 tl=vec2(q.x/1.5,q.y/1.5); c*=(.8+.5*n1)*(1.-.35*max(seam(tl.x,.05),seam(tl.y,.05))); gRough=mix(.16,.5,smoothstep(1.,3.6,vO.y)*n1*1.4); }
            if(k==1.){ c*=.68+.62*n1; c*=.88+.24*n2; gRough=.88-.25*smoothstep(.55,.7,n1); }
            if(k==2.) gRough=.05; if(k==4.) gRough=.40; float lamp=k==5.?1.:0.;
            if(uDecals>.5){
              if(vON.y>.8&&k==1.){ vec4 d=texture2D(uPaint,vec2(vO.x/uDeck.x+.5,(vO.z/uDeck.y+.5)*.72)); c=mix(c,d.rgb,d.a*(.55+.4*n2)); }
              if(k==3.&&uNum.w>0.&&an.z>.3){ vec2 u=vec2((vO.x-uNum.x)*sign(vO.z)/uNum.w*.5+.5,(uNum.y+uNum.w*.5-vO.y)/uNum.w);
                if(all(greaterThan(u,vec2(0)))&&all(lessThan(u,vec2(1)))){ vec4 d=texture2D(uPaint,vec2(.25+(u.x-.5)*.28,.72+u.y*.28)); c=mix(c,d.rgb,d.a*(.7+.25*n2)); } }
            }
            { float up=vON.y>.6?1.:0., puddle=smoothstep(.46,.60,n1)*up; float line=k==3.?smoothstep(5.5,1.6,vO.y+(n2-.5)*2.2)*(1.-uSub):0.; float w=max(uWet*mix(.55,1.,puddle),line*.85); c*=1.-.38*w; gRough=mix(gRough,mix(.24,.07,puddle*uWet),w); } // agua sobre la chapa
            // daños: chapa quemada, brasas y hollín general
            float dmg=0., core=0.; for(int i=0;i<${MAX_HITS};i++){ if(uHits[i].w<.5) continue; float d=length((vO-uHits[i].xyz)*vec3(.8,.75,.65)); dmg=max(dmg,smoothstep(27.,5.,d+n1*15.)); core=max(core,smoothstep(12.,2.,d+n2*8.)); }
            dmg=max(dmg,uBurn*(.45+.5*n1)); c=mix(c,vec3(.012,.011,.010),dmg*.93); gRough=mix(gRough,.92,dmg); gGlow=core*smoothstep(.45,.72,texture2D(uNoise,q*.07).b); gLamp=lamp*(1.-smoothstep(.2,.6,max(dmg,uBurn)));
            diffuseColor.rgb=c; }`)
          .replace("#include <roughnessmap_fragment>", "float roughnessFactor=gRough;")
          .replace("#include <normal_fragment_maps>", /* glsl */ `#include <normal_fragment_maps>
          { // chapa ligeramente abollada
            vec3 an=abs(vON); vec2 q=an.y<.6?(an.z>an.x?vO.xy:vO.zy):vO.xz; float h=(texture2D(uNoise,q*.034).r*.5+texture2D(uNoise,q*.11).b*.12)*(vKind>1.5&&vKind<2.5?0.:.75);
            if(vKind>2.5&&vKind<3.5&&an.y<.6){ vec2 fr=q/vec2(2.4,2.7); float far_=1.-smoothstep(.12,.35,max(fwidth(fr.x),fwidth(fr.y))); h+=(1.-uSub)*far_*.045*cos(fr.x*6.2832)*cos(fr.y*6.2832); } // chapa hundida entre cuadernas
            vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition); vec3 r1=cross(dy,normal), r2=cross(normal,dx); float det=dot(dx,r1);
            vec3 nb=abs(det)*normal-sign(det)*(dFdx(h)*r1+dFdy(h)*r2)*.2; if(dot(nb,nb)>1e-20) normal=normalize(nb); }`)
          .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance+=vec3(1.,.16,.02)*gGlow*2.6+vec3(1.,.62,.28)*gLamp*2.2;");
      };
      m.customProgramCacheKey = () => "ship";
      return m;
    };
    const group = new THREE.Group(), mat = make(true), plain = make(false);
    const mesh = new THREE.Mesh(plan.geo, mat);
    group.add(mesh);
    const fine = [new THREE.Mesh(plan.detail, plain)]; group.add(fine[0]);
    const turrets = (plan.turrets ?? []).map(([x, y, z, ry], i) => {
      const t = new THREE.Mesh(turret, plain);
      t.position.set(x, y, z); t.rotation.y = ry; t.userData.home = ry; group.add(t);
      const d = new THREE.Mesh(turretFine, plain); t.add(d); fine.push(d);
      return t;
    });
    group.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    for (const f of fine) f.castShadow = false;
    group.rotation.order = "YXZ";
    return { group, hits, burn, turrets, fine, silo: new THREE.Vector3(...((plan.silo ?? [104, 15, 19]) as [number, number, number])) };
  };
}
