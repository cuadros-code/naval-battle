import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { rng } from "./textures.ts";

/* Buques en metros: proa hacia +x, y = 0 en la línea de flotación, estribor hacia +z.
   `kind`: 0 pintura, 1 cubierta, 2 cristal, 3 casco, 4 metal oscuro. */
type RGB = [number, number, number];
const GRAY: RGB = [0.17, 0.195, 0.22], LIGHT: RGB = [0.25, 0.28, 0.3], DECK: RGB = [0.085, 0.095, 0.105], DARK: RGB = [0.03, 0.034, 0.038],
  GLASS: RGB = [0.012, 0.018, 0.024], WHITE: RGB = [0.62, 0.64, 0.64], BLACK: RGB = [0.022, 0.025, 0.028], RED: RGB = [0.3, 0.05, 0.03];

class Builder {
  parts: THREE.BufferGeometry[] = [];
  add(g: THREE.BufferGeometry, color: RGB, kind = 0) {
    const n = g.index ? g.toNonIndexed() : g;
    const c = n.attributes.position.count, col = new Float32Array(c * 3), k = new Float32Array(c).fill(kind);
    for (let i = 0; i < c; i++) col.set(color, i * 3);
    n.deleteAttribute("uv");
    n.setAttribute("color", new THREE.BufferAttribute(col, 3));
    n.setAttribute("kind", new THREE.BufferAttribute(k, 1));
    this.parts.push(n);
    return this;
  }
  /** Bloque apoyado en y, con paredes inclinadas. */
  box(x: number, y: number, z: number, lx: number, ly: number, lz: number, color: RGB = GRAY, o: { tx?: number; tz?: number; front?: number; kind?: number; ry?: number } = {}) {
    const g = new THREE.BoxGeometry(lx, ly, lz), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) {
      p.setZ(i, p.getZ(i) * (1 - (o.tz ?? 0)));
      p.setX(i, p.getX(i) * (1 - (o.tx ?? 0)) - (p.getX(i) > 0 ? o.front ?? 0 : 0));
    }
    const flat = g.toNonIndexed();
    flat.computeVertexNormals();
    if (o.ry) flat.rotateY(o.ry);
    return this.add(flat.translate(x, y + ly / 2, z), color, o.kind);
  }
  cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, color: RGB = GRAY, seg = 12, kind = 0) {
    return this.add(new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z), color, kind);
  }
  rod(a: number[], b: number[], r: number, color: RGB = GRAY, seg = 5) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(r, r, d.length(), seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
    return this.add(g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2), color, 4);
  }
  ball(x: number, y: number, z: number, r: number, color: RGB = WHITE) { return this.add(new THREE.SphereGeometry(r, 16, 12).translate(x, y, z), color); }
  windows(x: number, y: number, z: number, w: number, h: number, alongZ: boolean, n: number) {
    for (let i = 0; i < n; i++) {
      const o = ((i + 0.5) / n - 0.5) * w, s = (w / n) * 0.78;
      this.box(x + (alongZ ? 0 : o), y, z + (alongZ ? o : 0), alongZ ? 0.16 : s, h, alongZ ? s : 0.16, GLASS, { kind: 2 });
    }
    return this;
  }
  done() { return mergeGeometries(this.parts)!; }
}

interface HullSpec { L: number; B: number; H: number; D: number; rise: number; stern: number; rake: number; full: number; color?: RGB; deck?: RGB }
function hull(b: Builder, h: HullSpec) {
  const nx = 72, nv = 14, pos: number[] = [], idx: number[] = [];
  const smooth = THREE.MathUtils.smoothstep, lerp = THREE.MathUtils.lerp;
  const sheer = (t: number) => h.H + h.rise * smooth(t, 0.5, 1) ** 1.7;
  const plan = (t: number, from: number, p: number) => (1 - Math.max(0, (t - from) / (1 - from)) ** p) * lerp(h.stern, 1, smooth(t, 0, 0.3));
  const at = (t: number, v: number): [number, number, number] => {
    const top = sheer(t), y = v < 0.3 ? lerp(-h.D, 0, v / 0.3) : lerp(0, top, (v - 0.3) / 0.7), k = Math.max(0, y / top);
    const wl = plan(t, h.full - 0.2, 1.65) * 0.95, dk = plan(t, h.full, 2.3);
    const w = y >= 0 ? lerp(wl, dk, k ** 1.5) : wl * Math.sqrt(Math.max(0, 1 - (-y / h.D) ** 3));
    return [(t - 0.5) * h.L - h.rake * (1 - Math.max(0, k)) * smooth(t, 0.72, 1), y, (w * h.B) / 2];
  };
  for (const s of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nv; j++) { const p = at(i / nx, j / nv); pos.push(p[0], p[1], p[2] * s); }
    for (let i = 0; i < nx; i++) for (let j = 0; j < nv; j++) {
      const A = base + i * (nv + 1) + j, B = A + nv + 1;
      if (s > 0) idx.push(A, B, A + 1, B, B + 1, A + 1); else idx.push(A, A + 1, B, B, A + 1, B + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  b.add(g, h.color ?? GRAY, 3);

  const cap: number[] = [];
  for (let i = 0; i < nx; i++) {
    const p = at(i / nx, 1), q = at((i + 1) / nx, 1), y0 = p[1] - 0.15, y1 = q[1] - 0.15;
    cap.push(p[0], y0, p[2], q[0], y1, q[2], p[0], y0, -p[2], q[0], y1, q[2], q[0], y1, -q[2], p[0], y0, -p[2]);
  }
  const d = new THREE.BufferGeometry();
  d.setAttribute("position", new THREE.Float32BufferAttribute(cap, 3));
  d.computeVertexNormals();
  b.add(d, h.deck ?? DECK, 1);
  const tr: number[] = [];
  for (let j = 0; j < nv; j++) { const p = at(0, j / nv), q = at(0, (j + 1) / nv); tr.push(p[0], p[1], -p[2], p[0], p[1], p[2], q[0], q[1], q[2], p[0], p[1], -p[2], q[0], q[1], q[2], q[0], q[1], -q[2]); }
  const t = new THREE.BufferGeometry();
  t.setAttribute("position", new THREE.Float32BufferAttribute(tr, 3));
  t.computeVertexNormals();
  b.add(t, h.color ?? GRAY, 3);

  const deckY = (x: number) => sheer(x / h.L + 0.5) - 0.15, half = (x: number) => at(x / h.L + 0.5, 1)[2];
  /** Barandilla de cabos a lo largo de ambas bandas. */
  const rails = (x0: number, x1: number, step = 3.2) => {
    for (const s of [1, -1]) for (let x = x0; x < x1; x += step) {
      const e = Math.min(x + step, x1), a = [x, deckY(x), (half(x) - 0.25) * s], c = [e, deckY(e), (half(e) - 0.25) * s];
      b.rod(a, [a[0], a[1] + 1.25, a[2]], 0.05, LIGHT, 3);
      for (const y of [0.6, 1.2]) b.rod([a[0], a[1] + y, a[2]], [c[0], c[1] + y, c[2]], 0.03, LIGHT, 3);
    }
  };
  return { deckY, half, rails };
}

/** Mástil de celosía con radares y antenas. */
function mast(b: Builder, x: number, y: number, h: number, w: number) {
  const top = y + h;
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) b.rod([x + sx * w, y, sz * w], [x + sx * w * 0.25, top, sz * w * 0.25], 0.22, GRAY, 6);
  for (let i = 0; i < 6; i++) {
    const k = i / 6, k2 = (i + 1) / 6, r = w * (1 - 0.75 * k), r2 = w * (1 - 0.75 * k2), y0 = y + h * k, y1 = y + h * k2;
    for (const s of [1, -1]) { b.rod([x - r, y0, r * s], [x + r2, y1, r2 * s], 0.09, GRAY, 4); b.rod([x + r * s, y0, -r], [x + r2 * s, y1, r2], 0.09, GRAY, 4); b.rod([x - r2, y1, r2 * s], [x + r2, y1, r2 * s], 0.1, GRAY, 4); }
  }
  for (const [k, l] of [[0.45, 9], [0.68, 12], [0.86, 7]]) {
    b.box(x, y + h * k, 0, 0.5, 0.35, l, LIGHT);
    for (const s of [1, -1]) { b.rod([x, y + h * k, (l / 2) * s], [x, y + h * k + 3.4, (l / 2) * s], 0.07, WHITE, 4); b.cyl(x, y + h * k + 0.3, l * 0.33 * s, 0.4, 0.4, 0.8, WHITE, 8); }
  }
  b.box(x + 1.2, y + h * 0.55, 0, 2.4, 0.3, 3, GRAY).box(x + 1.4, y + h * 0.55 + 0.5, 0, 0.5, 1.5, 6.5, DARK, { kind: 4 });
  b.cyl(x, top, 0, 0.35, 0.18, h * 0.32, LIGHT, 8).ball(x, top + h * 0.33, 0, 0.55).rod([x, top, 0], [x, top + h * 0.6, 0], 0.07, DARK);
}
function ciws(b: Builder, x: number, y: number, z: number, dir: number) {
  b.cyl(x, y, z, 1.5, 1.3, 1, GRAY).box(x, y + 1, z, 1.9, 1.5, 1.7, LIGHT).cyl(x, y + 2.4, z, 0.85, 0.85, 1.4, WHITE, 14).ball(x, y + 3.8, z, 0.85);
  b.rod([x + dir * 0.6, y + 1.9, z], [x + dir * 3, y + 2.1, z], 0.2, DARK, 8);
}
function boat(b: Builder, x: number, y: number, z: number) {
  b.add(new THREE.SphereGeometry(1, 12, 6, 0, 6.29, 1.57, 1.57).scale(4, 1.5, 1.3).translate(x, y + 1.7, z), DARK, 4).box(x, y + 1.6, z, 6.4, 0.3, 2.1, [0.4, 0.12, 0.05]).box(x - 0.8, y + 1.8, z, 1.3, 1.1, 1, LIGHT);
}
/** Equipamiento menudo: ventiladores, taquillas y balsas; rompe las superficies lisas. */
function clutter(b: Builder, seed: number, x0: number, x1: number, y: number, z: number, n: number) {
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0), s = r() < 0.5 ? 1 : -1, zz = s * z * (0.45 + r() * 0.5), k = r();
    if (k < 0.4) b.box(x, y, zz, 0.8 + r() * 1.8, 0.6 + r() * 1.3, 0.7 + r() * 1.2, r() < 0.5 ? GRAY : LIGHT);
    else if (k < 0.65) b.cyl(x, y, zz, 0.35, 0.35, 0.9 + r(), GRAY, 8).cyl(x, y + 1.2 + r() * 0.5, zz, 0.7, 0.55, 0.4, GRAY, 8);
    else if (k < 0.85) b.add(new THREE.CylinderGeometry(0.42, 0.42, 1.7, 10).rotateZ(Math.PI / 2).translate(x, y + 0.75, zz), WHITE);
    else b.rod([x, y, zz], [x, y + 5 + r() * 4, zz], 0.05, DARK, 4);
  }
}
function funnel(b: Builder, x: number, y: number, h: number, lx: number, lz: number) {
  b.box(x, y, 0, lx, h, lz, GRAY, { tx: 0.22, tz: 0.25, front: 1 }).box(x - 0.6, y + h, 0, lx * 0.72, 0.9, lz * 0.72, BLACK, { kind: 4 });
  for (const s of [-1, 0, 1]) b.cyl(x - 0.8 + s * lx * 0.21, y + h + 0.5, 0, 0.85, 0.8, 1.6, BLACK, 12, 4);
  for (let i = 0; i < 5; i++) b.box(x + 0.2, y + 1 + i * 0.55, 0, lx * 0.6, 0.16, lz * 0.99 - i * 0.12, DARK, { kind: 4 });
}

/** Torre triple de gran calibre (origen en el eje de giro, apunta a +x). */
function bigTurret() {
  const b = new Builder();
  b.cyl(0, -3, 0, 6.6, 6.6, 3.2, GRAY, 28);
  const s = new THREE.Shape([[-10.5, -4.6], [-10.5, 4.6], [-3, 6.1], [5, 5.4], [8, 3.9], [8, -3.9], [5, -5.4], [-3, -6.1]].map(([x, z]) => new THREE.Vector2(x, z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: 3.9, bevelEnabled: true, bevelSize: 0.25, bevelThickness: 0.25, bevelSegments: 2 }).rotateX(-Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 2 && p.getX(i) > 2) p.setY(i, p.getY(i) - (p.getX(i) - 2) * 0.24);
  g.computeVertexNormals();
  b.add(g, GRAY);
  for (const z of [-3, 0, 3]) {
    const d = new THREE.CylinderGeometry(0.36, 0.72, 19.5, 16).rotateZ(-Math.PI / 2 + 0.09).translate(16.6, 2.55, z);
    b.add(d, GRAY).add(new THREE.CylinderGeometry(1.05, 1.15, 2.4, 16).rotateZ(-Math.PI / 2 + 0.09).translate(8.2, 1.85, z), DARK, 4);
    b.add(new THREE.CylinderGeometry(0.44, 0.44, 0.9, 16).rotateZ(-Math.PI / 2 + 0.09).translate(26, 3.4, z), DARK, 4);
  }
  for (const z of [-5.9, 5.9]) b.box(-6, 2.2, z, 2.2, 0.9, 1.2, DARK, { kind: 4 });
  b.box(-4, 4.1, 0, 5, 0.5, 5, LIGHT).cyl(-7, 4.1, 2.5, 0.5, 0.5, 0.7).cyl(-7, 4.1, -2.5, 0.5, 0.5, 0.7).rod([-9, 4, 3], [-9, 5.3, 3], 0.05).rod([-9, 4, -3], [-9, 5.3, -3], 0.05);
  return b.done();
}

function battleship() {
  const b = new Builder();
  const h = hull(b, { L: 232, B: 33, H: 7.6, D: 9, rise: 5.2, stern: 0.5, rake: 13, full: 0.5, deck: [0.17, 0.145, 0.115] });
  h.rails(-112, 104, 4);
  const y = 7.4;
  b.box(-2, y, 0, 92, 3.4, 25, GRAY, { tz: 0.05 }).box(0, y + 3.4, 0, 76, 3, 20, GRAY, { tz: 0.06, front: 1 }).box(20, y + 6.4, 0, 28, 3.2, 15, GRAY, { tz: 0.08, front: 1.5 }).box(-22, y + 6.4, 0, 24, 2.6, 13);
  b.cyl(24, y + 9.6, 0, 5.4, 4.6, 12, GRAY, 20).box(27, y + 9.6, 0, 11, 3.4, 13, GRAY, { front: 1.2 }).windows(32.2, y + 11.2, 0, 11, 1.1, true, 11).box(26, y + 13, 0, 13, 0.35, 16, LIGHT);
  b.box(24, y + 21, 0, 9, 2.6, 9, GRAY).windows(28.6, y + 22, 0, 8, 0.9, true, 7).box(24, y + 23.6, 0, 11, 0.3, 11, LIGHT);
  b.cyl(24, y + 24, 0, 2.6, 2.2, 3, GRAY, 16).add(new THREE.CylinderGeometry(0.9, 0.9, 13, 12).rotateX(Math.PI / 2).translate(24, y + 28, 0), LIGHT).box(24, y + 26.6, 0, 4, 2.6, 5);
  mast(b, 17, y + 21, 19, 2.6);
  funnel(b, 3, y + 6.4, 13, 13, 8.5); funnel(b, -24, y + 9, 11, 12, 8);
  b.cyl(-37, y + 3.4, 0, 3.6, 3, 11, GRAY, 16).add(new THREE.CylinderGeometry(0.8, 0.8, 12, 12).rotateX(Math.PI / 2).translate(-37, y + 16.5, 0), LIGHT).box(-37, y + 14.4, 0, 4, 3, 5);
  mast(b, -12, y + 6.4, 17, 2);
  for (const s of [1, -1]) {
    for (const x of [26, 9, -9, -27]) { // artillería secundaria doble
      b.cyl(x, y + 3.2, 10.6 * s, 2.7, 2.7, 0.8, GRAY, 16).box(x, y + 4, 10.7 * s, 5, 2.9, 4.6, GRAY, { tx: 0.15, tz: 0.18 });
      for (const d of [-0.8, 0.8]) b.rod([x + d, y + 5.4, 12.6 * s], [x + d, y + 6.6, 18.2 * s], 0.17, DARK, 8);
    }
    ciws(b, 14, y + 9.6, 8 * s, 1); ciws(b, -15, y + 9, 6.5 * s, -1);
    for (const x of [-1, -6]) b.box(x, y + 6.4, 7.6 * s, 6.6, 1.7, 2.6, LIGHT, { ry: s * 0.5 }).box(x, y + 8.1, 7.6 * s, 6.4, 0.3, 2.2, DARK, { kind: 4, ry: s * 0.5 });
    boat(b, -34, y + 3.4, 8.6 * s);
    b.ball(8, y + 14, 6.6 * s, 1.5).cyl(8, y + 9.6, 6.6 * s, 0.6, 0.5, 3.4);
    b.cyl(105, h.deckY(105), 1.6 * s, 0.9, 0.9, 1.2, DARK, 12, 4);
    b.rod([90, h.deckY(90) + 0.3, 2 * s], [108, h.deckY(108) + 0.3, 1.3 * s], 0.28, DARK);
  }
  clutter(b, 5, -44, 44, y + 3.4, 10.5, 60); clutter(b, 6, -34, 38, y + 6.4, 8.5, 50); clutter(b, 7, -108, -78, y, 12, 26); clutter(b, 8, 82, 100, h.deckY(90) - 0.6, 6, 10);
  b.rod([112, h.deckY(112), 0], [113, h.deckY(112) + 7, 0], 0.09).rod([-114, 7, 0], [-117, 14, 0], 0.09);
  // cables del aparejo
  for (const s of [1, -1]) b.rod([17, y + 40, 0], [100, h.deckY(100), 2 * s], 0.035, DARK, 3).rod([-12, y + 24, 0], [-100, 8, 5 * s], 0.035, DARK, 3);
  return { geo: b.done(), turrets: [[70, h.deckY(70) + 3, 0, 0], [47.5, h.deckY(47) + 7, 0, 0], [-62, y + 3, 0, Math.PI]], barbettes: [[47.5, 8]] };
}

/** Escolta furtivo con lanzadores verticales; el crucero y el destructor comparten línea. */
function escort(L: number, B: number, big: boolean) {
  const b = new Builder(), k = L / 172;
  const h = hull(b, { L, B, H: 6.4, D: 6, rise: 4.6, stern: 0.78, rake: 11 * k, full: 0.52 });
  h.rails(-L / 2 + 1, L * 0.45, 3);
  const y = 6.2, X = (v: number) => v * k, w = B * 0.86;
  // proa: cañón y silos
  const gx = X(56), gy = h.deckY(gx);
  b.cyl(gx, gy, 0, 2.6, 2.5, 0.7, GRAY, 20).box(gx - 0.4, gy + 0.6, 0, 6, 2.9, 3.6, LIGHT, { tx: 0.28, tz: 0.4, front: 1 }).rod([gx + 1.6, gy + 2.2, 0], [gx + 9.5, gy + 3.2, 0], 0.17, DARK, 10);
  b.box(X(41), h.deckY(X(41)) - 0.2, 0, X(14), 1, w * 0.56, LIGHT);
  for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) b.box(X(41) + (i - 3.5) * X(1.55), h.deckY(X(41)) + 0.8, (j - 1.5) * w * 0.125, X(1.25), 0.1, w * 0.1, DARK, { kind: 4 });
  // puente facetado con radares planos
  b.box(X(20), y, 0, X(26), 5.6, w, GRAY, { tz: 0.12, front: 2.2 }).box(X(19), y + 5.6, 0, X(21), 5, w * 0.86, GRAY, { tz: 0.16, front: 2, tx: 0.03 }).box(X(18.5), y + 10.6, 0, X(16), 3, w * 0.74, GRAY, { tz: 0.1, front: 0.7 });
  b.windows(X(18.5) + X(8) - 0.35, y + 11.5, 0, w * 0.66, 1.05, true, 11);
  for (const s of [1, -1]) b.windows(X(20), y + 11.5, s * w * 0.357, X(11), 1.05, false, 8);
  b.box(X(17), y + 13.6, 0, X(13), 2.6, w * 0.5, GRAY, { tz: 0.25, tx: 0.2 });
  for (const s of [1, -1]) for (const [px, ry, dz] of [[X(29.4), 0.5, 0.29], [X(9.4), Math.PI - 0.5, 0.3]] as const) {
    const g = new THREE.CylinderGeometry(2.1, 2.1, 0.35, 8).rotateY(Math.PI / 8).rotateZ(-Math.PI / 2 + 0.16).rotateY(-ry * s).translate(px - (ry < 1 ? 2.1 : -0.8), y + 8, s * w * dz);
    b.add(g, [0.2, 0.21, 0.2], 4);
  }
  mast(b, X(12), y + 14, big ? 19 : 15, 1.9);
  for (const s of [1, -1]) { b.cyl(X(16), y + 16, 3.6 * s, 0.5, 0.5, 1.2).ball(X(16), y + 18, 3.6 * s, 1.25); }
  // chimeneas, hangar y cubierta de vuelo
  b.box(X(-14), y, 0, X(44), 4.6, w * 0.92, GRAY, { tz: 0.1 });
  funnel(b, X(-2), y + 4.6, 8.4, X(12), w * 0.56);
  if (big) { funnel(b, X(-23), y + 4.6, 7.6, X(11), w * 0.52); mast(b, X(-13), y + 4.6, 13, 1.4); }
  b.box(X(-39), y, 0, X(18), 6.6, w * 0.86, GRAY, { tz: 0.1 });
  for (const s of [1, -1]) { b.box(X(-48.1), y + 0.2, s * w * 0.2, 0.2, 5, w * 0.32, DARK, { kind: 4 }); }
  ciws(b, X(-36), y + 6.6, 0, -1); ciws(b, X(31.5), h.deckY(X(31)) + 0.6, 0, 1);
  for (const s of [1, -1]) {
    boat(b, X(-12), y + 1.2, s * w * 0.5);
    b.add(new THREE.CylinderGeometry(0.3, 0.3, 3.4, 10).rotateZ(1.57).translate(X(-28), y + 6, s * w * 0.36), LIGHT);
    for (let i = 0; i < 4; i++) b.add(new THREE.CylinderGeometry(0.36, 0.36, 6, 10).rotateX(1.57 - 0.35 * s).translate(X(-15) + i * 0.95, y + 6.4, s * 1.7), LIGHT);
  }
  clutter(b, L, X(-34), X(6), y + 4.6, w * 0.42, 46); clutter(b, L + 1, X(-46), X(-32), y + 6.6, w * 0.4, 16); clutter(b, L + 2, X(60), X(74), h.deckY(X(66)), 3, 9);
  b.rod([L * 0.47, h.deckY(L * 0.47), 0], [L * 0.475, h.deckY(L * 0.47) + 5, 0], 0.07).rod([-L / 2 + 1, y, 0], [-L / 2 - 1, y + 6, 0], 0.07);
  if (big) b.cyl(X(-79), y, 0, 2.4, 2.4, 0.6, GRAY, 16).box(X(-79), y + 0.6, 0, 5.4, 2.7, 3.4, LIGHT, { tx: 0.25, tz: 0.35 }).rod([X(-79) - 1.5, y + 2, 0], [X(-79) - 9, y + 2.9, 0], 0.17, DARK, 10);
  return { geo: b.done(), silo: [X(41), h.deckY(X(41)) + 1, 0] };
}

function jet(b: Builder, x: number, y: number, z: number, ry: number) {
  const g: THREE.BufferGeometry[] = [], c: RGB = [0.3, 0.33, 0.36];
  g.push(new THREE.CylinderGeometry(0.75, 0.95, 10, 10).rotateZ(-Math.PI / 2).scale(1, 0.85, 1.2).translate(-0.8, 2.3, 0), new THREE.ConeGeometry(0.75, 4.6, 10).rotateZ(-Math.PI / 2).scale(1, 0.85, 1.2).translate(6.5, 2.3, 0));
  const slab = (pts: number[][], h: number, yy: number) => new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([a, q]) => new THREE.Vector2(a, q))), { depth: h, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, yy, 0);
  g.push(slab([[2.5, 0.8], [-1.8, 5.8], [-3.6, 5.8], [-3.8, 0.8], [-3.8, -0.8], [-3.6, -5.8], [-1.8, -5.8], [2.5, -0.8]], 0.18, 2.35), slab([[-4.4, 0.6], [-6.6, 3.2], [-7.6, 3.2], [-6.6, 0.6], [-6.6, -0.6], [-7.6, -3.2], [-6.6, -3.2], [-4.4, -0.6]], 0.14, 2.3));
  for (const s of [1, -1]) g.push(new THREE.BoxGeometry(2.3, 2.6, 0.14).applyMatrix4(new THREE.Matrix4().makeShear(0, 0, -0.5, 0, 0.32 * s, 0)).translate(-4.6, 4, 1.2 * s));
  for (const [a, q] of [[4.4, 0], [-2, 1.3], [-2, -1.3]]) g.push(new THREE.CylinderGeometry(0.12, 0.12, 1.8, 5).translate(a, 0.9, q), new THREE.CylinderGeometry(0.4, 0.4, 0.3, 10).rotateX(1.57).translate(a, 0.4, q));
  const place = (q: THREE.BufferGeometry) => q.rotateY(ry).translate(x, y, z);
  for (const q of g) b.add(place(q), c);
  b.add(place(new THREE.SphereGeometry(1, 10, 6).scale(1.9, 0.75, 0.6).translate(3.2, 3.05, 0)), GLASS, 2);
}

function carrier() {
  const b = new Builder(), L = 292, y = 18.6;
  const h = hull(b, { L: 284, B: 37, H: 14.5, D: 10, rise: 3.6, stern: 0.72, rake: 15, full: 0.6 });
  // cubierta de vuelo con pista oblicua
  const outline = [[-146, -16], [-146, 17], [-112, 25], [-60, 26], [30, 26], [58, 22], [84, 17], [146, 13], [146, -13], [96, -15], [52, -28], [20, -30], [-70, -30], [-104, -25]];
  const deck = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z))), { depth: 1.7, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, y - 1.7, 0);
  const top = deck.index ? deck.toNonIndexed() : deck, n = top.attributes.normal, faces: Record<string, number[]> = { top: [], side: [] };
  for (let i = 0; i < n.count; i += 3) for (let j = 0; j < 3; j++) faces[n.getY(i) > 0.9 ? "top" : "side"].push(...[0, 1, 2].map((c) => top.attributes.position.getComponent(i + j, c)));
  for (const [k, v] of Object.entries(faces)) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); g.computeVertexNormals(); b.add(g, k === "top" ? DECK : GRAY, k === "top" ? 1 : 0); }
  // voladizos, galerías y ascensores
  for (const s of [1, -1]) {
    for (let i = 0; i < 13; i++) { const x = -118 + i * 14.5; b.box(x, y - 5.4, s * 21, 9, 3.8, 9, GRAY, { tz: -0.12 }); if (i % 3 === 1) b.box(x, y - 11, s * 18.4, 11, 5, 1.2, BLACK, { kind: 4 }); b.box(x + 6, y - 4.4, s * 24.6, 3, 0.25, 3.4, LIGHT); }
    ciws(b, -138, y - 4, 17 * s, -1); ciws(b, 118, y - 4, 15.5 * s, 1);
    b.box(-128, y - 5, 19 * s, 6, 1, 6, GRAY).box(-128, y - 4, 19 * s, 4, 2.6, 3.4, LIGHT, { ry: s });
  }
  for (const [x, z] of [[58, 27], [-20, 29], [-88, 28.5], [-78, -31.5]]) b.box(x, y - 1.5, z, 21, 1.35, 9, DECK, { kind: 1 });
  for (let i = 0; i < 60; i++) for (const s of [1, -1]) if (i % 2) b.rod([-140 + i * 3.7, y - 0.6, s * (i < 45 ? 26.6 : 20)], [-140 + i * 3.7, y - 0.3, s * (i < 45 ? 28.6 : 22)], 0.05, LIGHT, 3);
  // isla
  const ix = -34, iz = 20;
  b.box(ix, y, iz, 32, 6, 8.5, GRAY, { tx: 0.02, tz: 0.03 }).box(ix + 1, y + 6, iz, 27, 4.4, 9.4, GRAY, { front: 0.6 }).box(ix + 3, y + 10.4, iz, 21, 3.4, 9, GRAY, { front: 0.5 }).box(ix + 3, y + 13.8, iz, 18, 3.2, 8, GRAY);
  for (const [yy, w, zz] of [[11.7, 19, 4.6], [7.7, 24, 4.8], [15, 16, 4.1]]) { b.windows(ix + 3, y + yy, iz - zz, w, 1.15, false, 14).windows(ix + 3, y + yy, iz + zz, w, 1.15, false, 14); }
  b.windows(ix + 13.2, y + 11.7, iz, 8, 1.15, true, 7).box(ix + 3, y + 17, iz, 20, 0.3, 9.6, LIGHT);
  const m = new Builder(); mast(m, 0, 0, 22, 2.4); for (const p of m.parts) b.parts.push(p.translate(ix + 1, y + 17, iz));
  b.cyl(ix - 9, y + 13.8, iz, 2, 1.8, 6, GRAY, 14).box(ix - 9, y + 20, iz, 1.2, 4.6, 8.4, DARK, { kind: 4 }).ball(ix + 9, y + 19.4, iz + 2.4, 2).ball(ix + 9, y + 18.7, iz - 2.6, 1.3).ball(ix - 14, y + 12, iz + 2, 1.7);
  b.box(ix - 24, y, iz + 1, 7, 3, 4.5, GRAY).box(ix - 24, y + 3, iz + 1, 3, 6, 1.4, GRAY);
  // aviación embarcada y vehículos
  for (let i = 0; i < 6; i++) jet(b, 92 - i * 12.5, y, 9.5 + (i < 3 ? 0 : 6), -2.5);
  for (let i = 0; i < 4; i++) jet(b, -66 - i * 13, y, 18, 2.2);
  for (let i = 0; i < 3; i++) jet(b, -122 + i * 13, y, -13 - i * 2, 0.9);
  jet(b, 74, y, -6, 0.02); jet(b, 47, y, -18, 0.14);
  const r = rng(12);
  for (let i = 0; i < 14; i++) b.box(-60 + r() * 100, y, 13 + r() * 3, 3, 1.1, 1.5, [0.55, 0.42, 0.06], { ry: r() * 6 }).box(-60 + r() * 100, y, 19 + r() * 4, 1.4, 1.2, 1.2, i % 3 ? LIGHT : RED);
  for (let i = 0; i < 26; i++) { // tripulación de cubierta
    const x = -70 + r() * 150, z = (r() - 0.3) * 24, c: RGB = i % 3 === 0 ? [0.42, 0.33, 0.04] : i % 3 === 1 ? [0.04, 0.2, 0.08] : [0.3, 0.04, 0.03];
    b.cyl(x, y, z, 0.17, 0.2, 0.85, DARK, 7).cyl(x, y + 0.85, z, 0.25, 0.2, 0.62, c, 8).ball(x, y + 1.62, z, 0.15, c);
  }
  void h; void L;
  return { geo: b.done() };
}

function submarine() {
  const b = new Builder(), L = 170, R = 8.6, pos: number[] = [], idx: number[] = [], nx = 90, ns = 40;
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= ns; j++) {
    const t = i / nx, a = (j / ns) * Math.PI * 2;
    const r = R * (t > 0.86 ? Math.sqrt(Math.max(0, 1 - ((t - 0.86) / 0.14) ** 2)) : t < 0.32 ? 1 - ((0.32 - t) / 0.32) ** 2.1 * 0.97 : 1);
    const flat = Math.min(Math.sin(a) * r, r * 0.84); // cubierta plana sobre los silos
    pos.push((t - 0.5) * L, flat - 3.6, Math.cos(a) * r);
    if (i < nx && j < ns) { const A = i * (ns + 1) + j, B = A + ns + 1; idx.push(A, A + 1, B, B, A + 1, B + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  b.add(g, BLACK, 3);
  const y = R * 0.84 - 3.6;
  const s = new THREE.Shape(); s.moveTo(9, 0); s.quadraticCurveTo(8.4, 2.1, 4, 2.2); s.lineTo(-5, 1.6); s.lineTo(-10, 0); s.lineTo(-5, -1.6); s.lineTo(4, -2.2); s.quadraticCurveTo(8.4, -2.1, 9, 0);
  b.add(new THREE.ExtrudeGeometry(s, { depth: 9.5, bevelEnabled: true, bevelSize: 0.3, bevelThickness: 0.4, bevelSegments: 3, curveSegments: 10 }).rotateX(-Math.PI / 2).translate(34, y - 0.4, 0), BLACK);
  b.windows(42.6, y + 7.4, 0, 2, 0.5, true, 3);
  b.box(35, y + 5.4, 0, 5.4, 0.4, 17, BLACK, { tx: 0.35 });
  for (const [x, r, k] of [[37, 0.25, 6.5], [35.4, 0.16, 8], [33.6, 0.32, 4.4], [31.6, 0.12, 9.5]]) b.cyl(x, y + 9, 0.3, r, r, k, DARK, 10, 4);
  b.ball(33.6, y + 13.6, 0.3, 0.6, DARK).box(38.6, y + 9.4, 0, 1.4, 1, 2.8, DARK);
  b.box(-78, 0, 0, 7, 6.4, 0.7, BLACK, { tx: 0.35 }).box(-77, -3, 0, 6, 0.6, 22, BLACK, { tx: 0.3 });
  for (let i = 0; i < 10; i++) for (const z of [-2.1, 2.1]) b.cyl(17 - i * 5.2, y - 0.02, z, 1.75, 1.7, 0.16, [0.035, 0.039, 0.043], 22, 4);
  for (let i = 0; i < 16; i++) b.rod([-50 + i * 7, y, 4.4], [-50 + i * 7, y + 0.35, 4.4], 0.12, DARK).rod([-50 + i * 7, y, -4.4], [-50 + i * 7, y + 0.35, -4.4], 0.12, DARK);
  return { geo: b.done(), silo: [6, y + 0.4, 2] };
}

/** Marcas pintadas: cubierta (parte superior) y número de casco (inferior). */
function paint(id: number, numeral: string) {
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

export interface ShipModel { group: THREE.Group; hits: THREE.Vector4[]; burn: { value: number }; turrets: THREE.Object3D[]; silo: THREE.Vector3 }

export function createShipyard(noise: THREE.Texture) {
  const plans = [carrier, battleship, () => escort(172, 19, true), submarine, () => escort(112, 15.5, false)].map((f) => f() as { geo: THREE.BufferGeometry; turrets?: number[][]; barbettes?: number[][]; silo?: number[] });
  const turret = bigTurret();
  const numerals = [["68", "61", "57", "", "104"], ["91", "35", "22", "", "177"]];

  return function build(id: number, fleet: 0 | 1): ShipModel {
    const plan = plans[id], art = paint(id, numerals[fleet][id]);
    const hits = Array.from({ length: MAX_HITS }, () => new THREE.Vector4(0, 0, 0, 0)), burn = { value: 0 };
    const make = (decals: boolean) => {
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide });
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, { uNoise: { value: noise }, uPaint: { value: art.tex }, uDeck: { value: art.size }, uNum: { value: new THREE.Vector4(...art.num) }, uHits: { value: hits }, uBurn: burn, uDecals: { value: decals ? 1 : 0 }, uSub: { value: id === 3 ? 1 : 0 } });
        s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float kind; varying float vKind; varying vec3 vO,vON;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvKind=kind; vO=position; vON=normal;");
        s.fragmentShader = s.fragmentShader.replace("#include <common>", /* glsl */ `#include <common>
          uniform sampler2D uNoise,uPaint; uniform vec2 uDeck; uniform vec4 uNum,uHits[${MAX_HITS}]; uniform float uBurn,uDecals,uSub; varying float vKind; varying vec3 vO,vON;
          float gRough,gGlow; float seam(float v,float w){ float f=abs(fract(v)-.5)*2., a=fwidth(v)*2.; return smoothstep(1.-w-a,1.-w+a*.2,f)*clamp(w/max(a,1e-4),0.,1.); }`)
          .replace("#include <color_fragment>", /* glsl */ `#include <color_fragment>
          { vec3 an=abs(vON); bool side=an.y<.6; float k=floor(vKind+.5);
            vec2 q=side?(an.z>an.x?vO.xy:vO.zy):vO.xz;
            float n1=texture2D(uNoise,q*.021).r, n2=texture2D(uNoise,q*.13).g, streak=texture2D(uNoise,vec2(q.x*.19,q.y*.011+.3)).g, st2=texture2D(uNoise,vec2(q.x*.6,q.y*.03)).b;
            vec3 c=diffuseColor.rgb; gRough=.62; gGlow=0.;
            if(k==0.||k==3.){
              vec2 pl=side?vec2(q.x/7.3+floor(q.y/2.45)*.5,q.y/2.45):q/vec2(4.,4.); float h=fract(sin(dot(floor(pl+.5),vec2(12.9,78.2)))*43758.5);
              c*=(.90+.20*n1)*(.955+.09*h); c*=1.-.30*max(seam(pl.x,.012),seam(pl.y,.03));
              if(side){ c*=mix(1.,.70,smoothstep(.56,.84,streak*.6+st2*.4)*(.35+.5*n1)); // churretes de sal y hollín
                float rust=smoothstep(.66,.86,streak*.55+st2*.5)*(k==3.?1.:.5)*(1.-uSub); c=mix(c,vec3(.17,.066,.028),rust*.55); }
              else c*=.82+.3*n2;
              gRough=.50+.22*n2-.1*h;
            }
            if(k==3.&&uSub<.5){ float w=vO.y+(n1-.5)*.12; vec3 boot=vec3(.018,.019,.02); c=mix(c,boot,1.-smoothstep(1.55,1.65,w)); c=mix(c,vec3(.075,.017,.012)*(.7+.6*n1),1.-smoothstep(.15,.3,w));
              c=mix(c,vec3(.10,.095,.07),smoothstep(2.6,1.2,w)*n1*.35); gRough=mix(.22,gRough,smoothstep(1.5,4.5,vO.y)); }
            if(uSub>.5){ vec2 tl=vec2(q.x/1.5,q.y/1.5); c*=(.8+.5*n1)*(1.-.35*max(seam(tl.x,.05),seam(tl.y,.05))); gRough=mix(.16,.5,smoothstep(1.,3.6,vO.y)*n1*1.4); }
            if(k==1.){ c*=.68+.62*n1; c*=.88+.24*n2; gRough=.88-.25*smoothstep(.55,.7,n1); }
            if(k==2.) gRough=.07; if(k==4.) gRough=.42;
            if(uDecals>.5){
              if(vON.y>.8&&k==1.){ vec4 d=texture2D(uPaint,vec2(vO.x/uDeck.x+.5,(vO.z/uDeck.y+.5)*.72)); c=mix(c,d.rgb,d.a*(.55+.4*n2)); }
              if(k==3.&&uNum.w>0.&&an.z>.3){ vec2 u=vec2((vO.x-uNum.x)*sign(vO.z)/uNum.w*.5+.5,(uNum.y+uNum.w*.5-vO.y)/uNum.w);
                if(all(greaterThan(u,vec2(0)))&&all(lessThan(u,vec2(1)))){ vec4 d=texture2D(uPaint,vec2(.25+(u.x-.5)*.28,.72+u.y*.28)); c=mix(c,d.rgb,d.a*(.7+.25*n2)); } }
            }
            // daños: chapa quemada, brasas y hollín general
            float dmg=0., core=0.; for(int i=0;i<${MAX_HITS};i++){ if(uHits[i].w<.5) continue; float d=length((vO-uHits[i].xyz)*vec3(.8,.75,.65)); dmg=max(dmg,smoothstep(27.,5.,d+n1*15.)); core=max(core,smoothstep(12.,2.,d+n2*8.)); }
            dmg=max(dmg,uBurn*(.45+.5*n1)); c=mix(c,vec3(.012,.011,.010),dmg*.93); gRough=mix(gRough,.92,dmg); gGlow=core*smoothstep(.45,.72,texture2D(uNoise,q*.07).b);
            diffuseColor.rgb=c; }`)
          .replace("#include <roughnessmap_fragment>", "float roughnessFactor=gRough;")
          .replace("#include <normal_fragment_maps>", /* glsl */ `#include <normal_fragment_maps>
          { // chapa ligeramente abollada
            vec3 an=abs(vON); vec2 q=an.y<.6?(an.z>an.x?vO.xy:vO.zy):vO.xz; float h=(texture2D(uNoise,q*.034).r*.5+texture2D(uNoise,q*.11).b*.12)*(vKind>1.5&&vKind<2.5?0.:1.);
            vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition); vec3 r1=cross(dy,normal), r2=cross(normal,dx); float det=dot(dx,r1);
            normal=normalize(abs(det)*normal-sign(det)*(dFdx(h)*r1+dFdy(h)*r2)*.2); }`)
          .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance+=vec3(1.,.16,.02)*gGlow*2.6;");
      };
      m.customProgramCacheKey = () => "ship";
      return m;
    };
    const group = new THREE.Group(), mat = make(true), plain = make(false);
    const mesh = new THREE.Mesh(plan.geo, mat);
    group.add(mesh);
    const turrets = (plan.turrets ?? []).map(([x, y, z, ry], i) => {
      const t = new THREE.Mesh(turret, plain);
      t.position.set(x, y, z); t.rotation.y = ry; t.userData.home = ry; group.add(t);
      if (i === 1) { const b = new THREE.Mesh(new Builder().cyl(0, -8, 0, 6.6, 6.6, 6, GRAY, 28).done(), plain); b.position.set(x, y, z); group.add(b); }
      return t;
    });
    group.traverse((o) => { o.castShadow = o.receiveShadow = true; });
    group.rotation.order = "YXZ";
    return { group, hits, burn, turrets, silo: new THREE.Vector3(...((plan.silo ?? [-90, 19, -12]) as [number, number, number])) };
  };
}
