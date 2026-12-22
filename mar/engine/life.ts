import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Mesh as Parts } from "./shipkit.ts";

/* Lo que se mueve alrededor de la flota propia: cazas, helicóptero y gaviotas. Metros; morro hacia +x. */
const { clamp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** Segundos entre despegues y duración visible de cada caza. */
const CYCLE = 34, SORTIE = 13;

function heli() {
  const paint = (g: THREE.BufferGeometry, r: number, gr: number, b: number) => { const n = g.index ? g.toNonIndexed() : g, a = new Float32Array(n.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) a.set([r, gr, b], i); n.deleteAttribute("uv"); n.setAttribute("color", new THREE.BufferAttribute(a, 3)); return n; };
  const c = [0.3, 0.33, 0.36] as const, dark = [0.05, 0.055, 0.06] as const, ball = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => new THREE.SphereGeometry(1, 20, 14).scale(sx, sy, sz).translate(x, y, z);
  const box = (x: number, y: number, z: number, l: number, h: number, w: number) => new THREE.BoxGeometry(l, h, w).translate(x, y, z);
  const parts = [paint(ball(1, 0, 0, 5.4, 1.65, 1.35), ...c), paint(ball(4.6, 0.25, 0, 1.7, 1.05, 1.12), ...dark), paint(new THREE.CylinderGeometry(0.32, 0.85, 8, 12).rotateZ(Math.PI / 2).translate(-7.2, 0.45, 0), ...c), paint(box(-11.4, 1.7, 0, 1.3, 3, 0.2), ...c), paint(box(-10.8, 0.5, 0, 1.1, 0.12, 3.8), ...c), paint(ball(0.4, 1.7, 0, 2.6, 0.7, 0.85), ...c), paint(new THREE.CylinderGeometry(0.16, 0.2, 1.2, 8).translate(0.4, 2.5, 0), ...dark)];
  for (const s of [1, -1]) parts.push(paint(box(2, -1.75, s * 1.25, 0.8, 0.8, 0.35), ...dark), paint(box(-0.6, -0.6, s * 1.6, 2.4, 0.5, 0.6), ...c));
  return mergeGeometries(parts)!;
}
/** Bandada en una sola llamada: el aleteo y el vuelo van en el shader. */
function flock() {
  const n = 16, g = new THREE.InstancedBufferGeometry(), seed = new Float32Array(n * 4);
  // cuerpo y dos alas de dos tramos; w = distancia al cuerpo
  const p = [[0.42, 0, 0], [-0.4, 0.05, 0.09], [-0.4, 0.05, -0.09], [-0.4, 0.05, 0.09], [-0.72, 0.03, 0.13], [-0.72, 0.03, -0.13]];
  for (const s of [1, -1]) p.push([0.2, 0, 0], [-0.16, 0, 0], [0.16, 0, 0.55 * s], [-0.16, 0, 0], [-0.12, 0, 0.55 * s], [0.16, 0, 0.55 * s], [0.16, 0, 0.55 * s], [-0.12, 0, 0.55 * s], [-0.2, 0, 1.25 * s]);
  g.setAttribute("position", new THREE.Float32BufferAttribute(p.flat(), 3));
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  g.setAttribute("seed", new THREE.InstancedBufferAttribute(seed, 4)); g.instanceCount = n;
  const u = { uTime: { value: 0 }, uAt: { value: V() }, uLight: { value: new THREE.Color() } };
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: u, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `attribute vec4 seed; uniform float uTime; uniform vec3 uAt; varying float vS;
    void main(){ float dir=seed.w<.5?-1.:1., a=seed.x*6.283+dir*uTime*(.10+.07*seed.y), r=34.+58.*seed.z+9.*sin(uTime*.23+seed.y*9.);
      float glide=smoothstep(-.2,.5,sin(uTime*.5+seed.x*20.)), flap=sin(uTime*(8.+3.*seed.y)+seed.z*9.)*glide;
      vec3 q=position*2.3; float w=abs(position.z); q.y+=(flap*w*.62+max(w-.7,0.)*(-.35-flap*.5)+w*.12)*2.3;
      vec2 f=vec2(-sin(a),cos(a))*dir, s=vec2(-f.y,f.x); float bank=dir*.35; q.y+=q.z*bank;
      vec3 c=uAt+vec3(cos(a)*r,26.+26.*seed.y+4.*sin(uTime*.4+seed.w*12.),sin(a)*r);
      vS=(w>1.2?.08:.42)*(.8+.2*flap); vec3 o=c+vec3(f.x*q.x+s.x*q.z,q.y,f.y*q.x+s.y*q.z); gl_Position=projectionMatrix*viewMatrix*vec4(o,1.); }`,
    fragmentShader: "uniform vec3 uLight; varying float vS; void main(){ gl_FragColor=vec4(uLight*vS,1.); }" }));
  m.frustumCulled = false;
  return { m, u };
}

export interface Deck { pos: THREE.Vector3; yaw: number; y: number }
export function createLife(jetParts: Parts) {
  const group = new THREE.Group(), metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
  const jetGeo = jetParts.geometry(), glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 4.2, 1.6), fog: false });
  const jets = [0, 1].map(() => { const g = new THREE.Group(), body = new THREE.Mesh(jetGeo, metal); g.add(body); for (const s of [1, -1]) g.add(new THREE.Mesh(new THREE.ConeGeometry(0.36, 3.4, 12, 1, true).rotateZ(Math.PI / 2).translate(-10.3, 2.35, s * 0.56), glow)); group.add(g); return g; });
  const copter = new THREE.Group(), blur = new THREE.MeshBasicMaterial({ color: 0x20262b, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false });
  const rotor = new THREE.Group(), blade = new THREE.BoxGeometry(16.4, 0.06, 0.5); rotor.position.set(0.4, 3.1, 0);
  const steel = new THREE.MeshStandardMaterial({ color: 0x15181b, roughness: 0.7 });
  rotor.add(new THREE.Mesh(new THREE.CircleGeometry(8.2, 40).rotateX(-Math.PI / 2), blur), new THREE.Mesh(blade, steel), new THREE.Mesh(blade.clone().rotateY(Math.PI / 2), steel));
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6).translate(-1, -1.7, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(12, 0.6, 0.3) }));
  copter.add(new THREE.Mesh(heli(), metal), rotor, lamp); group.add(copter);
  const birds = flock(); group.add(birds.m); group.visible = false;
  const up = V(0, 1, 0), basis = new THREE.Matrix4();
  const aim = (o: THREE.Object3D, at: THREE.Vector3, dir: THREE.Vector3, bank: number) => { const f = dir.clone().normalize(), s = f.clone().cross(up).normalize(); o.position.copy(at); o.quaternion.setFromRotationMatrix(basis.makeBasis(f, s.clone().cross(f), s)); o.rotateX(bank); };
  /** Trayectoria del caza: carrera por cubierta, ascenso y viraje. */
  const path = (d: Deck, t: number, lane: number) => {
    const run = 1.9, s = t < run ? 26 * t * t : 26 * run * run + (t - run) * 99, side = Math.max(0, t - 4) ** 2 * 5.5 * (lane ? 1 : 0.9), h = t < run ? 0 : 5 * (t - run) + 1.6 * (t - run) ** 2;
    const c = Math.cos(d.yaw), n = Math.sin(d.yaw), x = 50 + s, z = lane ? -7 : 3 - 0.05 * Math.min(s, 90);
    return V(d.pos.x + x * c + (z - side) * n, d.y + Math.min(h, 170), d.pos.z - x * n + (z - side) * c);
  };
  let launched = -1;
  return {
    group,
    hide() { group.visible = false; },
    /** `deck`: portaaviones a flote o null. `calm`: sin despegues ni aleteo rápido. Devuelve si acaba de salir un caza. */
    update(time: number, center: THREE.Vector3, deck: Deck | null, storm: boolean, calm: boolean, light: THREE.Color, eye: THREE.Vector3) {
      group.visible = true;
      const t = time % CYCLE - 4, turn = Math.floor(time / CYCLE);
      jets.forEach((j, i) => {
        const k = t - i * 1.7, pass = t - 17; j.visible = !!deck && !storm && !calm && ((k > 0 && k < SORTIE) || (pass > 0 && pass < 12));
        if (!j.visible || !deck) return;
        if (pass > 0) { // vuelven juntos y cruzan sobre la flota
          const s = (pass - 6) * 150, dir = V(turn % 2 ? -1 : 1, 0.02, 0.12); aim(j, V(center.x + dir.x * (s - i * 24), 92 + i * 5 + s * 0.02, center.z - 70 + s * 0.12 + i * 21), dir, Math.sin(pass * 0.9) * 0.12); return;
        }
        const at = path(deck, k, i), v = path(deck, k + 0.05, i).sub(at); aim(j, at, v, -clamp((k - 4) * 0.35, 0, 1.05) * (1 - smoothstep(k, 14, 17) * 0.3));
      });
      const a = time * 0.085 + 1.2, r = 175, p = V(center.x + Math.cos(a) * r, 74 + Math.sin(time * 0.5) * 2.5, center.z + Math.sin(a) * r * 0.8);
      copter.visible = !calm; aim(copter, p, V(-Math.sin(a), -0.06, Math.cos(a) * 0.8), 0.13); rotor.rotation.y = time * 31; lamp.visible = time % 1.2 < 0.12;
      birds.m.visible = !storm; birds.u.uTime.value = calm ? time * 0.4 : time; birds.u.uAt.value.set(eye.x - center.x, 0, eye.z - center.z).clampLength(0, 110).add(center); birds.u.uLight.value.copy(light);
      const go = jets[0].visible && t < SORTIE && turn !== launched; if (go) launched = turn;
      return go;
    },
  };
}
export type Life = ReturnType<typeof createLife>;
