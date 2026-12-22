import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { waveHeight } from "./ocean.ts";

/* Vuelo del arma entre las dos flotas, en metros. La posición sale de la trayectoria; cámaras y telemetría, de la posición. */
export type Weapon = "missile" | "shell" | "inbound";
export type Leg = "climb" | "skim" | "seeker" | "chase" | "defence" | "end";
/** Duración del último plano, en segundos. */
export const END = 0.6;
const LEGS: Record<Weapon, [Leg, number][]> = {
  missile: [["climb", 1.2], ["skim", 0.8], ["seeker", 0.8], ["end", END]],
  shell: [["climb", 1.2], ["skim", 0.8], ["seeker", 0.8], ["end", END]],
  inbound: [["chase", 1], ["defence", 1.3], ["end", END]],
};
export const flightTime = (w: Weapon) => LEGS[w].reduce((s, [, d]) => s + d, 0);
const { lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export interface Plan { weapon: Weapon; from: THREE.Vector3; to: THREE.Vector3; H: THREE.Vector3; S: THREE.Vector3; range: number }
export function plan(weapon: Weapon, from: THREE.Vector3, to: THREE.Vector3): Plan {
  const d = to.clone().sub(from).setY(0), range = d.length(), H = d.normalize();
  return { weapon, from, to, H, S: V(-H.z, 0, H.x), range };
}
export function legAt(w: Weapon, t: number): { leg: Leg; k: number; dur: number; index: number } {
  let a = 0;
  for (const [index, [leg, dur]] of LEGS[w].entries()) { if (t < a + dur || index === LEGS[w].length - 1) return { leg, k: Math.min(1, Math.max(0, (t - a) / dur)), dur, index }; a += dur; }
  throw new Error("sin tramo");
}
/** Distancia al blanco y altitud en cada tramo. */
function course(p: Plan, leg: Leg, k: number): [number, number] {
  const e = (a: number, b: number) => lerp(a, b, k);
  if (p.weapon === "shell") {
    if (leg === "climb") return [p.range - e(2700, 3650), 1180 + 330 * Math.sin((0.3 + k * 0.35) * Math.PI)];
    if (leg === "skim") return [e(1300, 780), e(1070, 640)];
    if (leg === "seeker") return [e(480, 140), e(410, 120)];
    return [e(140, 0), e(120, 2)];
  }
  if (leg === "climb") return [p.range - 120 - 1000 * k ** 1.35, 330 + 100 * k - 300 * k * k];
  if (leg === "skim") return [e(3750, 3080), 9];
  if (leg === "seeker") return [e(1100, 345), e(12, 54) + 70 * Math.sin(k * Math.PI)];
  if (leg === "chase") return [e(2500, 1660), 10];
  if (leg === "defence") return [e(1100, 345), 11];
  return [e(345, 0), p.weapon === "inbound" ? e(11, 5) : e(54, 5)];
}
export function pointAt(p: Plan, leg: Leg, k: number, time: number): THREE.Vector3 {
  const [dist, alt] = course(p, leg, k), q = p.to.clone().addScaledVector(p.H, -dist);
  return q.setY(leg === "skim" || leg === "chase" || leg === "defence" ? (p.weapon === "shell" ? alt : alt + waveHeight(q.x, q.z, time, 2) * 0.4) : alt);
}
/** Perfil de altitud normalizado para el gráfico: x = avance (0–1). */
export function profile(w: Weapon, x: number) {
  if (w === "shell") return 4 * x * (1 - x);
  const low = w === "inbound" ? 0.1 : 0.12, up = w === "inbound" ? 0 : 1.15 * smoothstep(x, 0, 0.05) * (1 - smoothstep(x, 0.08, 0.3)), pop = w === "inbound" ? 0 : 0.42 * smoothstep(x, 0.82, 0.92) * (1 - smoothstep(x, 0.92, 1));
  return Math.min(1, low * smoothstep(x, 0, 0.02) * (1 - smoothstep(x, 0.97, 1)) + up * 0.86 + pop);
}
export function cameraAt(p: Plan, leg: Leg, k: number, at: THREE.Vector3, time: number, tall: boolean) {
  const shell = p.weapon === "shell", orbit = (phi: number, r: number, h: number) => at.clone().addScaledVector(p.H, -Math.cos(phi) * r).addScaledVector(p.S, Math.sin(phi) * r).add(V(0, h, 0));
  let pos: THREE.Vector3, look: THREE.Vector3, fov = tall ? 62 : 48;
  if (leg === "climb") { // empieza mirando atrás, a la flota que se aleja, y gira hasta quedar detrás del arma
    const e = smoothstep(k, 0.22, 0.92); pos = orbit(lerp(2.8, 0.22, e), shell ? 8.5 : lerp(17, 21, e), shell ? lerp(2.6, 1.8, e) : lerp(6, 3.6, e)); look = at.clone().addScaledVector(p.H, lerp(-3, 5, e)); fov = tall ? 66 : 52;
  } else if (leg === "skim") {
    pos = orbit(lerp(1.95, 0.95, k), shell ? (tall ? 11 : 8) : tall ? 23 : 16, shell ? 2.2 : 1.8); look = at.clone().addScaledVector(p.H, shell ? -1.5 : -2.5);
  } else if (leg === "seeker") {
    if (shell) { const a = 0.6 + k * 0.35; pos = p.to.clone().add(V(Math.cos(a) * 430, 470, Math.sin(a) * 430)); look = p.to.clone(); fov = tall ? 40 : 30; }
    else { pos = at.clone().addScaledVector(p.H, 5).addScaledVector(p.S, Math.sin(k * 9) * 5 * (1 - k)); look = p.to.clone().setY(8); fov = tall ? 48 : 36; }
  } else { // persecución del misil enemigo
    pos = orbit(lerp(1.5, 0.12, smoothstep(k, 0, 0.8)), 20, 4.6); look = at.clone().addScaledVector(p.H, lerp(2, 40, smoothstep(k, 0.1, 0.9)));
  }
  pos.y = Math.max(pos.y, waveHeight(pos.x, pos.z, time) + 3.2);
  return { pos, look, fov };
}

/** Misil antibuque (eje +y, unos 7 m) y proyectil perforante, con su llama. */
export function createWeapons(env: THREE.Texture) {
  const paint = (g: THREE.BufferGeometry, c: number) => { const n = g.index ? g.toNonIndexed() : g, k = new THREE.Color(c), a = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) a.set([k.r, k.g, k.b], i); n.deleteAttribute("uv"); n.setAttribute("color", new THREE.BufferAttribute(a, 3)); return n; };
  const cyl = (r1: number, r0: number, h: number, y: number, c: number) => paint(new THREE.CylinderGeometry(r1, r0, h, 28).translate(0, y, 0), c);
  const lathe = (pts: number[][], c: number) => paint(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 28), c);
  const fin = (pts: number[][], a: number, c: number) => paint(new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: 0.05, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 1 }).translate(0, 0, -0.025).rotateY(a), c);
  const missile = [cyl(0.33, 0.33, 4.6, 0, 0xa9aeb0), lathe([[0.33, 2.3], [0.32, 2.6], [0.27, 2.95], [0.18, 3.24], [0.07, 3.42], [0, 3.46]], 0x2c3034), cyl(0.336, 0.336, 0.16, 1.7, 0x7d2a1a), cyl(0.336, 0.336, 0.09, 0.9, 0x8f7a22), cyl(0.336, 0.336, 0.05, -0.6, 0x3a3f42), cyl(0.33, 0.26, 0.5, -2.55, 0x4c5052), cyl(0.24, 0.29, 0.34, -2.95, 0x17191a), paint(new THREE.BoxGeometry(0.34, 1.1, 0.3).translate(0, -0.75, 0.4), 0x6c7174), paint(new THREE.BoxGeometry(0.28, 0.04, 0.24).translate(0, -0.19, 0.4), 0x08090a), paint(new THREE.BoxGeometry(0.1, 3.4, 0.07).translate(0, 0.2, -0.35), 0x6c7174)];
  for (let i = 0; i < 4; i++) missile.push(fin([[0.3, -2.3], [1.02, -2.55], [1.02, -2.1], [0.3, -1.45]], Math.PI / 4 + (i * Math.PI) / 2, 0x8b9092));
  for (const a of [0, Math.PI]) missile.push(fin([[0.3, -0.45], [1.75, -0.7], [1.75, -0.3], [0.3, 0.55]], a, 0x9ba0a2));
  const shell = [lathe([[0, -0.9], [0.17, -0.9], [0.205, -0.7], [0.205, 0.25], [0.17, 0.6], [0.1, 0.86], [0, 1.02]], 0x5b5f52), cyl(0.212, 0.212, 0.09, -0.6, 0xa06a32), cyl(0.21, 0.21, 0.05, 0.22, 0x9c8420)];
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35, envMap: env, envMapIntensity: 1.4 });
  const fire = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 } },
    vertexShader: "varying vec2 vUv; varying float vN; void main(){ vUv=uv; vec4 m=modelViewMatrix*vec4(position,1.); vec3 n=normalize(normalMatrix*normal+vec3(1e-5)); vN=abs(dot(n,normalize(-m.xyz+vec3(1e-5)))); gl_Position=projectionMatrix*m; }",
    fragmentShader: "uniform float uTime; varying vec2 vUv; varying float vN; void main(){ float f=clamp(vUv.y,0.,1.); float d=.75+.25*sin(f*38.-uTime*70.); vec3 c=mix(vec3(1.,.28,.05),vec3(1.,.86,.6),f*f); gl_FragColor=vec4(c*f*f*vN*vN*d*5.,1.); }" });
  const build = (parts: THREE.BufferGeometry[], flame: [number, number, number]) => {
    const g = new THREE.Group(), body = new THREE.Mesh(mergeGeometries(parts)!, metal), jet = new THREE.Mesh(new THREE.CylinderGeometry(flame[0], 0.02, flame[1], 20, 6, true).translate(0, flame[2] - flame[1] / 2, 0), fire);
    body.castShadow = true; g.add(body, jet); g.visible = false; for (const m of [body, jet]) m.frustumCulled = false;
    return g;
  };
  const group = new THREE.Group(), rocket = build(missile, [0.24, 4.6, -3.05]), salvo = [0, 1, 2].map(() => build(shell, [0.15, 0.34, -0.88]));
  group.add(rocket, ...salvo);
  const up = V(0, 1, 0);
  return {
    group, rocket, salvo,
    hide() { rocket.visible = false; for (const s of salvo) s.visible = false; },
    /** Coloca el arma en `at` apuntando según `v`. Los tres proyectiles vuelan en abanico. */
    place(p: Plan, at: THREE.Vector3, v: THREE.Vector3, time: number, size: number) {
      fire.uniforms.uTime.value = time;
      const q = new THREE.Quaternion().setFromUnitVectors(up, v.clone().normalize());
      if (p.weapon !== "shell") { rocket.visible = true; rocket.scale.setScalar(size); rocket.position.copy(at); rocket.quaternion.copy(q); return [at]; }
      return salvo.map((s, i) => {
        const o = at.clone().addScaledVector(p.S, (i - 1) * 3.1).addScaledVector(p.H, [-3.4, 0, -5.2][i]).add(V(0, [0.7, 0, -0.5][i], 0));
        s.visible = true; s.scale.setScalar(size); s.position.copy(o); s.quaternion.copy(q); s.rotateY(time * 9 + i);
        return o;
      });
    },
  };
}
