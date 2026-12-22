import * as THREE from "three";
import { rng } from "./textures.ts";

/* Piezas de astillero en metros: proa hacia +x, y = 0 en la línea de flotación, estribor hacia +z.
   Tipos: 0 pintura, 1 cubierta, 2 cristal, 3 casco, 4 metal oscuro, 5 luz encendida. */
export type RGB = [number, number, number];
export type P3 = [number, number, number];
type P2 = [number, number];
export const GRAY: RGB = [0.18, 0.205, 0.23], LIGHT: RGB = [0.27, 0.3, 0.32], DECK: RGB = [0.085, 0.095, 0.105], ROOF: RGB = [0.105, 0.118, 0.13], DARK: RGB = [0.03, 0.034, 0.038],
  GLASS: RGB = [0.012, 0.018, 0.024], WHITE: RGB = [0.6, 0.62, 0.62], BLACK: RGB = [0.022, 0.025, 0.028], RED: RGB = [0.3, 0.05, 0.03], LAMP: RGB = [1, 0.78, 0.45];

const add3 = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: P3, b: P3): P3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: P3): P3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Triángulos sueltos. `info` = tipo, altura sobre la base y distancia al borde superior (sombras de contacto y churretes). */
export class Mesh {
  pos: number[] = []; nor: number[] = []; col: number[] = []; info: number[] = [];
  tri(p: P3[], n: P3[], c: RGB, kind: number, foot: number[], head: number[]) {
    const flip = dot(cross(sub(p[1], p[0]), sub(p[2], p[0])), n[0]) < 0; // la cara visible siempre mira hacia su normal
    for (const i of flip ? [0, 2, 1] : [0, 1, 2]) { this.pos.push(...p[i]); this.nor.push(...n[i]); this.col.push(...c); this.info.push(kind, foot[i], head[i]); }
  }
  quad(p: P3[], n: P3[], c: RGB, kind = 0, foot = [9, 9, 9, 9], head = foot) {
    for (const t of [[0, 1, 2], [0, 2, 3]]) this.tri(t.map((i) => p[i]), t.map((i) => n[i]), c, kind, t.map((i) => foot[i]), t.map((i) => head[i]));
  }
  stamp(m: Mesh, x: number, y: number, z: number, ry: number) {
    const c = Math.cos(ry), s = Math.sin(ry);
    for (let i = 0; i < m.pos.length; i += 3) {
      const [a, b, d] = [m.pos[i], m.pos[i + 1], m.pos[i + 2]], [e, f, g] = [m.nor[i], m.nor[i + 1], m.nor[i + 2]];
      this.pos.push(a * c + d * s + x, b + y, -a * s + d * c + z); this.nor.push(e * c + g * s, f, -e * s + g * c);
      this.col.push(m.col[i], m.col[i + 1], m.col[i + 2]); this.info.push(m.info[i], m.info[i + 1], m.info[i + 2]);
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    for (const [name, data] of [["position", this.pos], ["normal", this.nor], ["color", this.col], ["info", this.info]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(data, 3));
    return g;
  }
}

/** Contorno rectangular con esquinas redondeadas a proa (rf) y a popa (rb). */
export function outline(lx: number, lz: number, rf = 0, rb = rf): P2[] {
  const out: P2[] = [], a = lx / 2, b = lz / 2;
  for (const [cx, cz, r, from] of [[a - rf, b - rf, rf, Math.PI / 2], [a - rf, -b + rf, rf, 0], [-a + rb, -b + rb, rb, -Math.PI / 2], [-a + rb, b - rb, rb, -Math.PI]] as const) {
    if (r < 0.05) out.push([cx, cz]);
    else for (let i = 0; i <= 5; i++) { const t = from - (i / 5) * (Math.PI / 2); out.push([cx + Math.cos(t) * r, cz + Math.sin(t) * r]); }
  }
  return out;
}
export interface Wall { lo: P3[]; hi: P3[]; y: number; h: number }
export interface Shaped { tx?: number; tz?: number; front?: number; kind?: number; ry?: number }

export class Builder {
  base = new Mesh();
  /** Detalle menudo: solo se dibuja en los planos cercanos. */
  fine = new Mesh();
  m = this.base;
  /** Plantas apoyadas en la cubierta principal, para su sombra de contacto. */
  feet: number[][] = [];
  deck = -99;
  detail(f: () => void) { const was = this.m; this.m = this.fine; f(); this.m = was; return this; }
  private print(x: number, y: number, z: number, lx: number, lz: number) { if (Math.abs(y - this.deck) < 1.6 && lx * lz > 1.5) this.feet.push([x, z, lx, lz]); }

  add(g: THREE.BufferGeometry, color: RGB, kind = 0, y0 = -99, y1 = 99) {
    const n = g.index ? g.toNonIndexed() : g, p = n.attributes.position, q = n.attributes.normal;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i); this.m.pos.push(p.getX(i), y, p.getZ(i)); this.m.nor.push(q.getX(i), q.getY(i), q.getZ(i)); this.m.col.push(...color); this.m.info.push(kind, y - y0, y1 - y); }
    return this;
  }
  /** Bloque apoyado en y, con paredes inclinadas. */
  box(x: number, y: number, z: number, lx: number, ly: number, lz: number, color: RGB = GRAY, o: Shaped = {}) {
    const g = new THREE.BoxGeometry(lx, ly, lz), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) { p.setZ(i, p.getZ(i) * (1 - (o.tz ?? 0))); p.setX(i, p.getX(i) * (1 - (o.tx ?? 0)) - (p.getX(i) > 0 ? o.front ?? 0 : 0)); }
    const flat = g.toNonIndexed(); flat.computeVertexNormals();
    if (o.ry) flat.rotateY(o.ry);
    this.print(x, y, z, lx, lz);
    return this.add(flat.translate(x, y + ly / 2, z), color, o.kind, y, y + ly);
  }
  /** Caja orientada por tres ejes, centrada en c. */
  obox(c: P3, ax: P3, ay: P3, az: P3, lx: number, ly: number, lz: number, color: RGB = GRAY, kind = 0) {
    const X = [ax, ay, az], L = [lx / 2, ly / 2, lz / 2];
    for (let i = 0; i < 3; i++) for (const s of [1, -1]) {
      const n = X[i].map((v) => v * s) as P3, f = add3(c, X[i], L[i] * s), u = (i + 1) % 3, v = (i + 2) % 3, at = (a: number, b: number) => add3(add3(f, X[u], a * L[u]), X[v], b * L[v]);
      this.m.quad([at(-1, -1), at(1, -1), at(1, 1), at(-1, 1)], [n, n, n, n], color, kind);
    }
    return this;
  }
  cyl(x: number, y: number, z: number, r0: number, r1: number, h: number, color: RGB = GRAY, seg = 12, kind = 0) {
    this.print(x, y, z, r0 * 1.7, r0 * 1.7);
    return this.add(new THREE.CylinderGeometry(r1, r0, h, seg).translate(x, y + h / 2, z), color, kind, y, y + h);
  }
  /** Tubo sin tapas entre dos puntos. */
  rod(a: number[], b: number[], r: number, color: RGB = GRAY, seg = 5, kind = 4, r1 = r) {
    const A = a as P3, B = b as P3, d = unit(sub(B, A)), u = unit(cross(d, Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), v = cross(d, u);
    const dir = (i: number): P3 => { const t = (i / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t); return [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s]; };
    for (let i = 0; i < seg; i++) { const n = dir(i), k = dir(i + 1); this.m.quad([add3(A, n, r), add3(A, k, r), add3(B, k, r1), add3(B, n, r1)], [n, k, k, n], color, kind); }
    return this;
  }
  ball(x: number, y: number, z: number, r: number, color: RGB = WHITE, seg = 16) { return this.add(new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7)).translate(x, y, z), color); }
  /** Cuerpo por secciones elípticas [x, y, semialto, semiancho]. */
  loft(secs: number[][], color: RGB, kind = 0, n = 12, z = 0) {
    const pos: number[] = [], idx: number[] = [], N = n + 1;
    secs.forEach(([x, y, a, b], i) => { for (let j = 0; j <= n; j++) { const t = (j / n) * Math.PI * 2; pos.push(x, y + Math.sin(t) * a, z + Math.cos(t) * b); if (i && j < n) { const A = (i - 1) * N + j, B = A + N; idx.push(A, B, A + 1, B, B + 1, A + 1); } } });
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const q = g.attributes.normal, p = g.attributes.position; let out = 0;
    for (let i = 0; i < p.count; i++) out += q.getY(i) * (p.getY(i) - secs[Math.floor(i / N)][1]);
    if (out < 0) { for (let i = 0; i < q.count; i++) q.setXYZ(i, -q.getX(i), -q.getY(i), -q.getZ(i)); for (let i = 0; i < idx.length; i += 3) [idx[i], idx[i + 1]] = [idx[i + 1], idx[i]]; g.setIndex(idx); }
    return this.add(g, color, kind);
  }
  /** Placa horizontal recortada. */
  slab(pts: number[][], y: number, h: number, color: RGB, kind = 0) { return this.prism(pts as P2[], pts as P2[], 0, y, 0, h, color, kind, color) && this; }

  /** Prisma entre dos contornos; suaviza las esquinas poco pronunciadas. */
  prism(lo2: P2[], hi2: P2[], x: number, y: number, z: number, h: number, color: RGB = GRAY, kind = 0, roof: RGB | null = ROOF): Wall {
    const n = lo2.length, lo = lo2.map(([a, b]): P3 => [a + x, y, b + z]), hi = hi2.map(([a, b]): P3 => [a + x, y + h, b + z]);
    let area = 0; for (let i = 0; i < n; i++) { const [a, b] = [lo[i], lo[(i + 1) % n]]; area += a[0] * b[2] - b[0] * a[2]; }
    const face = lo.map((p, i): P3 => { const q = unit(cross(sub(hi[i], p), sub(lo[(i + 1) % n], p))); return area > 0 ? [-q[0], -q[1], -q[2]] : q; });
    const soft = (i: number, j: number) => dot(face[i], face[j]) > 0.8 ? unit(add3(face[i], face[j])) : face[i];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = soft(i, (i + n - 1) % n), b = soft(i, j);
      this.m.quad([lo[i], lo[j], hi[j], hi[i]], [a, b, b, a], color, kind, [0, 0, h, h], [h, h, 0, 0]);
    }
    const flat = (ps: P3[], up: number, c: RGB) => { for (const f of THREE.ShapeUtils.triangulateShape(ps.map((p) => new THREE.Vector2(p[0], p[2])), [])) { const v: P3 = [0, up, 0]; this.m.tri(f.map((i) => ps[i]), [v, v, v], c, kind, [9, 9, 9], [9, 9, 9]); } };
    if (roof) { flat(hi, 1, roof); flat(lo, -1, color); }
    return { lo, hi, y, h };
  }

  /** Caseta completa: paredes, alero, barandilla, puertas, ojos de buey, escalas y tuberías. */
  house(x: number, y: number, z: number, lx: number, h: number, lz: number, o: { r?: number; rb?: number; tx?: number; tz?: number; front?: number; back?: number; seed?: number; ports?: boolean; rails?: boolean; lip?: number; doors?: boolean; color?: RGB } = {}): Wall {
    const lo = outline(lx, lz, o.r ?? 0, o.rb ?? o.r ?? 0), hi = lo.map(([a, b]): P2 => [a * (1 - (o.tx ?? 0)) - (a > 0 ? (o.front ?? 0) * (a / (lx / 2)) : (o.back ?? 0) * (a / (lx / 2))), b * (1 - (o.tz ?? 0))]);
    const w = this.prism(lo, hi, x, y, z, h, o.color ?? GRAY), lip = o.lip ?? 0.3;
    this.print(x, y, z, lx, lz);
    if (lip) { const e = hi.map(([a, b]): P2 => [a * (1 + (2 * lip) / lx), b * (1 + (2 * lip) / lz)]); this.prism(e, e, x, y + h - 0.02, z, 0.16, LIGHT); }
    this.detail(() => { if (o.rails !== false) this.fence(w.hi.map((p) => add3(p, [0, 0.12, 0])), true); this.dress(w, o.seed ?? Math.round(x * 7 + y * 13 + lx * 3), o.ports ?? true, o.doors ?? true); });
    return w;
  }
  /** Barandilla de candeleros y tres cabos. */
  fence(ps: P3[], closed: boolean, step = 2.3) {
    for (let i = 0; i < ps.length - (closed ? 0 : 1); i++) {
      const a = ps[i], b = ps[(i + 1) % ps.length], L = Math.hypot(...sub(b, a)), n = Math.max(1, Math.round(L / step));
      if (L < 0.02) continue;
      for (let k = 0; k < n; k++) { const p = add3(a, sub(b, a), k / n); if (L > 1.2 || i % 2 === 0) this.rod(p, [p[0], p[1] + 1.08, p[2]], 0.035, LIGHT, 3); }
      for (const y of [0.4, 0.74, 1.08]) this.rod([a[0], a[1] + y, a[2]], [b[0], b[1] + y, b[2]], 0.022, LIGHT, 3);
    }
    return this;
  }
  ladder(a: P3, b: P3, side: P3) {
    for (const s of [0.22, -0.22]) this.rod(add3(a, side, s), add3(b, side, s), 0.035, LIGHT, 3);
    const n = Math.round(Math.hypot(...sub(b, a)) / 0.42);
    for (let i = 1; i < n; i++) { const p = add3(a, sub(b, a), i / n); this.rod(add3(p, side, 0.22), add3(p, side, -0.22), 0.022, LIGHT, 3); }
    return this;
  }
  /** Reparte equipo por las paredes largas de una caseta. */
  dress(w: Wall, seed: number, ports: boolean, doors: boolean) {
    const r = rng(seed + 1000), n = w.lo.length, cx = w.lo.reduce((s, p) => s + p[0], 0) / n, cz = w.lo.reduce((s, p) => s + p[2], 0) / n;
    for (let i = 0; i < n; i++) {
      const a = w.lo[i], b = w.lo[(i + 1) % n], c = w.hi[i], d = w.hi[(i + 1) % n], L = Math.hypot(...sub(b, a));
      if (L < 2.4 || w.h < 1.6) continue;
      const t = unit(sub(b, a)), up = unit(sub(c, a)); let nn = unit(cross(t, up));
      if (nn[0] * (a[0] - cx) + nn[2] * (a[2] - cz) < 0) nn = [-nn[0], -nn[1], -nn[2]];
      const at = (s: number, y: number, out: number): P3 => { const k = y / w.h, p = add3(add3(a, sub(c, a), k), sub(add3(b, sub(d, b), k), add3(a, sub(c, a), k)), s / L); return add3(p, nn, out); };
      const bx = (s: number, y: number, lx: number, ly: number, lz: number, col: RGB = GRAY, kind = 0) => this.obox(at(s, y, lz / 2), t, up, nn, lx, ly, lz, col, kind);
      const busy: number[] = [], free = (s: number, m: number) => busy.every((q) => Math.abs(q - s) > m) && busy.push(s);
      if (doors && w.h > 2.2) for (let s = 1.6 + r() * 3; s < L - 1; s += 7 + r() * 6) {
        busy.push(s);
        bx(s, 1.2, 1.12, 2.0, 0.1, LIGHT); bx(s, 1.2, 0.86, 1.74, 0.17, GRAY); bx(s, 1.2, 0.42, 0.07, 0.25, DARK, 4); bx(s, 1.45, 0.07, 0.5, 0.23, DARK, 4);
        bx(s, 0.18, 1.3, 0.1, 0.5, DARK, 4); bx(s, 2.42, 0.24, 0.16, 0.24, LAMP, 5);
      }
      if (ports) for (let lv = 1.75; lv < w.h - 0.5; lv += 2.75) for (let s = 1.3 + r() * 0.6; s < L - 0.8; s += 2.7) {
        if (lv < 2.5 && busy.some((q) => Math.abs(q - s) < 1.1)) continue;
        const p = at(s, lv, 0.09), ring = (R: number, out: number, col: RGB, kind: number) => { const q = add3(p, nn, out); for (let k = 0; k < 8; k++) { const f = (j: number): P3 => { const g = (j / 8) * 6.2832; return add3(add3(q, t, Math.cos(g) * R), up, Math.sin(g) * R); }; this.m.tri([q, f(k), f(k + 1)], [nn, nn, nn], col, kind, [9, 9, 9], [9, 9, 9]); } };
        ring(0.33, 0, LIGHT, 0); ring(0.21, 0.03, r() < 0.12 ? LAMP : GLASS, r() < 0.12 ? 5 : 2); bx(s, lv + 0.38, 0.6, 0.05, 0.22, GRAY);
      }
      for (let s = 1 + r() * 2; s < L - 0.7; s += 1.7 + r() * 2.2) {
        const k = r(), y = 0.5 + r() * Math.max(0.1, w.h - 1.6);
        if (!free(s, 0.8)) continue;
        if (k < 0.24) { const q = 0.05 + r() * 0.06; this.rod(at(s, 0, 0.16), at(s, w.h, 0.16), q, GRAY, 5, 0); for (let h = 0.6; h < w.h; h += 1.6) bx(s, h, q * 4, 0.1, 0.2, GRAY); }
        else if (k < 0.36) this.ladder(at(s, 0.1, 0.2), at(s, w.h + 0.9, 0.2), t);
        else if (k < 0.56) { bx(s, y, 0.9, 0.7, 0.24, GRAY); for (let j = -2; j <= 2; j++) bx(s, y + j * 0.12, 0.76, 0.05, 0.3, DARK, 4); }
        else if (k < 0.74) bx(s, y, 0.4 + r() * 0.5, 0.5 + r() * 0.5, 0.2 + r() * 0.2, r() < 0.5 ? LIGHT : GRAY);
        else if (k < 0.82) { bx(s, 1.1, 0.75, 0.75, 0.22, RED); bx(s, 1.1, 0.5, 0.5, 0.3, DARK, 4); }
        else if (k < 0.92) { bx(s, 0.5, 1.5, 0.9, 0.6, LIGHT); bx(s, 0.98, 1.56, 0.06, 0.66, GRAY); }
      }
      if (w.h > 2) { this.rod(at(0.3, w.h - 0.42, 0.14), at(L - 0.3, w.h - 0.42, 0.14), 0.07, GRAY, 4, 0); this.rod(at(0.3, w.h - 0.62, 0.1), at(L - 0.3, w.h - 0.62, 0.1), 0.045, LIGHT, 4, 0); }
    }
  }
  /** Banda de ventanas de puente con montantes y visera. */
  bridge(x: number, y: number, z: number, w: number, h: number, alongZ: boolean, n: number, out = 1) {
    const ax: P3 = alongZ ? [0, 0, 1] : [1, 0, 0], nn: P3 = alongZ ? [out, 0, 0] : [0, 0, out], up: P3 = [0, 1, 0], c: P3 = [x, y, z];
    this.obox(add3(c, nn, 0.02), ax, up, nn, w + 0.3, h + 0.3, 0.14, LIGHT);
    for (let i = 0; i < n; i++) this.obox(add3(add3(c, ax, ((i + 0.5) / n - 0.5) * w), nn, 0.07), ax, up, nn, (w / n) * 0.84, h, 0.14, GLASS, 2);
    this.obox(add3(add3(c, up, h / 2 + 0.24), nn, 0.3), ax, up, nn, w + 0.7, 0.09, 0.8, GRAY);
    return this;
  }
  person(x: number, y: number, z: number, vest: RGB) {
    return this.cyl(x, y, z, 0.17, 0.19, 0.85, DARK, 6).cyl(x, y + 0.85, z, 0.24, 0.2, 0.6, vest, 7).ball(x, y + 1.62, z, 0.15, vest, 6);
  }
}
