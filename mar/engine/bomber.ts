import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/* Bombardero B-2 y su bomba, en metros: morro hacia +x, derecha hacia +z. Envergadura de 52 m. */
const { clamp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const HALF = 26.2;
/** Borde de salida en doble W: [z, x]. */
const TAIL = [[0, -10.5], [4.6, -7.3], [9, -10.4], [15, -6.2], [24.4, -12.8], [HALF, -7.9]];
const front = (z: number) => 10.5 - Math.abs(z) * 0.7;
const back = (z: number) => { const a = Math.abs(z); for (let i = 1; i < TAIL.length; i++) if (a <= TAIL[i][0]) { const [p, q] = [TAIL[i - 1], TAIL[i]]; return lerp(p[1], q[1], (a - p[0]) / (q[0] - p[0])); } return TAIL[5][1]; };
const hill = (v: number, w: number) => Math.exp(-((v / w) ** 2));
/** Altura de la piel superior o inferior: ala fina, cabina central y dos góndolas de motor. */
function skin(x: number, z: number, top: boolean) {
  const a = Math.abs(z), u = clamp((front(z) - x) / Math.max(0.05, front(z) - back(z)), 0, 1), foil = Math.sqrt(u) * (1 - u) * 2.6, t = lerp(1, 0.14, Math.min(1, a / 22));
  if (!top) return -foil * (t * 0.8 + 0.5 * hill(a, 4.5));
  const edge = smoothstep(u, 0.02, 0.22) * (1 - smoothstep(u, 0.72, 1));
  return foil * t * 0.85 + edge * (1.75 * hill(a, 2.3) * smoothstep(x, -9, 3) + 1.05 * hill(a - 6, 1.75) * smoothstep(x, -7.5, -3) * (1 - smoothstep(x, 1.6, 3.4)));
}

export function createBomber(env: THREE.Texture) {
  const tint = (g: THREE.BufferGeometry, c: number | ((x: number, z: number) => number)) => {
    const n = g.index ? g.toNonIndexed() : g, p = n.attributes.position, a = new Float32Array(p.count * 3), k = new THREE.Color();
    for (let i = 0; i < p.count; i++) { k.set(typeof c === "number" ? c : c(p.getX(i), p.getZ(i))).toArray(a, i * 3); }
    n.deleteAttribute("uv"); n.setAttribute("color", new THREE.BufferAttribute(a, 3)); return n;
  };
  const wing = (top: boolean) => {
    const zs = [...new Set([...Array.from({ length: 81 }, (_, i) => (i / 40 - 1) * HALF), ...TAIL.flatMap(([z]) => [z, -z])])].sort((a, b) => a - b), N = 26, pos: number[] = [], idx: number[] = [];
    zs.forEach((z, i) => { for (let j = 0; j <= N; j++) { const u = (j / N) ** 1.5, x = lerp(front(z), back(z), u); pos.push(x, skin(x, z, top), z); if (i && j) { const a = i * (N + 1) + j, b = a - N - 1; idx.push(...(top ? [b - 1, a - 1, a, b - 1, a, b] : [b - 1, a, a - 1, b - 1, b, a])); } } });
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); g.setIndex(idx); g.computeVertexNormals();
    // paneles apenas distintos y bordes más oscuros
    return tint(g, (x, z) => { const u = (front(z) - x) / (front(z) - back(z)); return u < 0.03 || u > 0.93 ? 0x1c2024 : (Math.floor((x + 40) / 3.3) + Math.floor((Math.abs(z) + 1.2) / 3.1)) % 2 ? 0x33383e : 0x30353a; });
  };
  /** Parche pegado a la piel: ventanas, tomas, toberas y bodega. */
  const patch = (pts: number[][], top: boolean, c: number, off = 0.05) => {
    const n = 8, pos: number[] = [], idx: number[] = [], s = top ? 1 : -1;
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const a = i / n, b = j / n, m = (k: number) => lerp(lerp(pts[0][k], pts[1][k], a), lerp(pts[3][k], pts[2][k], a), b), x = m(0), z = m(1); pos.push(x, skin(x, z, top) + off * s, z); if (i && j) { const q = i * (n + 1) + j, p = q - n - 1; idx.push(p - 1, q - 1, q, p - 1, q, p); } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2)); g.setIndex(idx); g.computeVertexNormals();
    return tint(g, c);
  };
  const parts = [wing(true), wing(false)];
  for (const s of [1, -1]) {
    parts.push(patch([[7.7, 0.12 * s], [7.25, 1.05 * s], [6.2, 1.15 * s], [6.55, 0.12 * s]], true, 0x05080b), patch([[7.05, 1.2 * s], [5.7, 1.95 * s], [5.1, 1.75 * s], [6.0, 1.25 * s]], true, 0x05080b)); // parabrisas
    for (const [a, b] of [[4.4, 5.9], [5.9, 7.4]]) parts.push(patch([[2.5 - (b === 7.4 ? 0 : 0.9), a * s], [2.5 - (b === 7.4 ? 0.9 : 0), b * s], [1.5 - (b === 7.4 ? 0.9 : 0), b * s], [1.5 - (b === 7.4 ? 0 : 0.9), a * s]], true, 0x040506, 0.09)); // tomas en diente de sierra
    parts.push(patch([[-5.2, 4.7 * s], [-5.2, 7.3 * s], [-7.6, 7.0 * s], [-7.2, 5.0 * s]], true, 0x0b0c0d, 0.06)); // toberas
    parts.push(patch([[3.2, 0.25 * s], [3.2, 2.1 * s], [-3.4, 2.1 * s], [-3.4, 0.25 * s]], false, 0x0a0a09, 0.04)); // bodega
    for (let i = 0; i < 6; i++) parts.push(patch([[2.9 - i * 1.1, 0.3 * s], [2.9 - i * 1.1, 2.05 * s], [2.7 - i * 1.1, 2.05 * s], [2.7 - i * 1.1, 0.3 * s]], false, 0x9c8f70, 0.055)); // cuadernas interiores
  }
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, envMap: env, envMapIntensity: 0.9, side: THREE.DoubleSide });
  const plane = new THREE.Group(), hull = new THREE.Mesh(mergeGeometries(parts)!, metal); plane.add(hull);
  const doors = [1, -1].flatMap((s) => [0.25, 2.1].map((z, i) => { // compuertas con bisagra a cada lado de la bodega
    const d = new THREE.Mesh(tint(new THREE.BoxGeometry(6.6, 0.07, 0.92).translate(0, 0, (i ? -0.46 : 0.46) * s), 0x8d9490), metal); d.position.set(-0.1, skin(0, z, false) - 0.07, z * s); plane.add(d); return { d, way: (i ? 1 : -1) * s }; }));

  const lathe = (p: number[][], c: number) => tint(new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), 24), c);
  const shell = [lathe([[0.17, -1.6], [0.23, -1.1], [0.23, 1.1], [0.21, 1.4], [0.13, 1.7], [0, 1.82]], 0xb9bdbb), lathe([[0.236, 0.95], [0.236, 1.08]], 0xa32a16), lathe([[0.236, -0.3], [0.236, -0.22]], 0xc79a1e), lathe([[0, -1.62], [0.17, -1.6]], 0x25282a)];
  for (let i = 0; i < 4; i++) shell.push(tint(new THREE.BoxGeometry(0.46, 0.62, 0.035).translate(0.36, -1.32, 0).rotateY(Math.PI / 4 + (i * Math.PI) / 2), 0x8d9291));
  const bomb = new THREE.Mesh(mergeGeometries(shell)!, metal);

  const group = new THREE.Group(); group.add(plane, bomb);
  for (const m of [hull, bomb, ...doors.map((q) => q.d)]) { m.castShadow = true; m.frustumCulled = false; }
  group.visible = false;
  const up = V(0, 1, 0), basis = new THREE.Matrix4();
  return {
    group, bomb,
    /** `open`: compuertas de 0 a 1. `bank`: alabeo. */
    fly(at: THREE.Vector3, H: THREE.Vector3, S: THREE.Vector3, bank: number, open: number) {
      group.visible = plane.visible = true; plane.position.copy(at);
      plane.quaternion.setFromRotationMatrix(basis.makeBasis(H, up, S)); plane.rotateX(bank); plane.rotateZ(0.035);
      for (const { d, way } of doors) d.rotation.x = way * open * 1.65;
    },
    drop(at: THREE.Vector3 | null, dir?: THREE.Vector3, size = 1) {
      bomb.visible = !!at; if (!at || !dir) return;
      bomb.position.copy(at); bomb.scale.setScalar(size); bomb.quaternion.setFromUnitVectors(up, dir.clone().normalize());
    },
    hide() { group.visible = false; },
  };
}
