import * as THREE from "three";
import { type Mood, SUN, SUN_COLOR } from "./mood.ts";

const MAX = 1500;
interface P {
  x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number;
  s0: number; s1: number; drag: number; g: number; rot: number; spin: number; alpha: number; heat: number; cool: number;
  r: number; gr: number; b: number; stretch: number; spr: number; wind: number; d: number;
  /** Trayectoria propia en lugar de la física. */
  path?: (p: P) => void;
}
export const WIND = new THREE.Vector3(7, 0, 4.5);
const R = Math.random, spread = (n: number) => (R() - 0.5) * 2 * n;

const vert = /* glsl */ `
attribute vec4 aPos,aCol,aFx; attribute vec4 aVel; varying vec2 vUv,vQ; varying vec4 vCol; varying float vHeat,vRot,vDist,vY;
void main(){
  vec4 mv=viewMatrix*vec4(aPos.xyz,1.); vec2 q=position.xy; float c=cos(aFx.x),s=sin(aFx.x);
  if(aVel.w>0.){ vec3 vv=mat3(viewMatrix)*aVel.xyz; float l=length(vv.xy)+1e-4; vec2 d=vv.xy/l; q=d*q.y*(1.+l*aVel.w)+vec2(d.y,-d.x)*q.x; mv.xy+=q*aPos.w; }
  else mv.xy+=vec2(c*q.x-s*q.y,s*q.x+c*q.y)*aPos.w;
  vQ=position.xy*2.; vUv=(position.xy+.5)*.5*.98+.005+vec2(mod(aFx.z,2.),floor(aFx.z/2.))*.5;
  vCol=aCol; vHeat=aFx.y; vRot=aFx.x; vDist=-mv.z; vY=aPos.y+position.y*aPos.w; gl_Position=projectionMatrix*mv;
}`;
const frag = /* glsl */ `
precision highp float; uniform sampler2D uTex; uniform vec3 uSunV,uUpV,uSunColor,uAmb,uHaze; uniform float uFog; varying vec2 vUv,vQ; varying vec4 vCol; varying float vHeat,vRot,vDist,vY;
void main(){
  vec4 t=texture2D(uTex,vUv); float a=t.r;
  if(vHeat>3.){ float d=max(0.,1.-length(vQ)); float k=d*d*vCol.a; gl_FragColor=vec4(vCol.rgb*k*(vHeat-3.),0.); return; } // chispas y destellos
  a*=vCol.a; if(a<.004) discard;
  a*=smoothstep(-2.,3.,vY+2.5);
  float c=cos(vRot),s=sin(vRot); vec2 n2=t.gb*2.-1.; n2=vec2(c*n2.x-s*n2.y,s*n2.x+c*n2.y);
  vec3 N=vec3(n2,sqrt(max(0.,1.-dot(n2,n2))));
  float w=max(0.,dot(N,uSunV)*.6+.4), back=pow(max(0.,-uSunV.z),3.)*(1.-t.r)*.9;
  vec3 lit=vCol.rgb*(uSunColor*(w*w*1.7+back)+uAmb*(1.15+.55*dot(N,uUpV)));
  float h=clamp(vHeat*(.12+t.a*1.35)*smoothstep(0.,.8,t.r),0.,1.4);
  vec3 fire=mix(vec3(1.,.09,.008),vec3(1.,.55,.16),smoothstep(.15,1.,h))*h*h*5.5;
  float f=exp(-vDist*uFog); lit=mix(uHaze,lit,f);
  gl_FragColor=vec4((lit*(1.-min(h*.8,.85))+fire*f)*a,a*(1.-min(h*.55,.6)));
}`;

export function createFx(tex: THREE.Texture, fog: number) {
  const pool: P[] = [];
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const buf = Object.fromEntries(["aPos", "aCol", "aFx", "aVel"].map((k) => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute(k, a);
    return [k, a];
  })) as Record<string, THREE.InstancedBufferAttribute>;
  const u = {
    uTex: { value: tex }, uSunV: { value: new THREE.Vector3() }, uUpV: { value: new THREE.Vector3() }, uSunColor: { value: SUN_COLOR.clone().multiplyScalar(1.15) },
    uAmb: { value: new THREE.Color(0.25, 0.26, 0.28) }, uHaze: { value: new THREE.Color(0.42, 0.36, 0.32) }, uFog: { value: fog },
  };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: u, vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;

  const add = (x: number, y: number, z: number, o: Partial<P>) => {
    if (pool.length >= MAX) return;
    pool.push({ x, y, z, vx: 0, vy: 0, vz: 0, age: 0, life: 2, s0: 5, s1: 10, drag: 0, g: 0, rot: R() * 6.3, spin: spread(0.4), alpha: 0.6, heat: 0, cool: 1, r: 0.5, gr: 0.5, b: 0.5, stretch: 0, spr: Math.floor(R() * 4), wind: 1, d: 0, ...o });
  };
  const flash = (x: number, y: number, z: number, size: number, power: number, life = 0.16) =>
    add(x, y, z, { life, s0: size * 0.6, s1: size, heat: 3 + power, r: 1, gr: 0.72, b: 0.42, alpha: 1, wind: 0 });

  let glow = 0;
  const api = {
    mesh, flash,
    setMood(m: Mood) { u.uSunColor.value.copy(SUN_COLOR).multiplyScalar(1.15); u.uAmb.value.setRGB(...m.smokeAmb); u.uHaze.value.setRGB(...m.smokeHaze); u.uFog.value = m.fog; },
    light: { pos: new THREE.Vector3(), power: 0 },
    /** Columna de agua de un proyectil que falla. */
    splash(x: number, z: number) {
      for (let i = 0; i < 170; i++) { // chorros: anchos abajo, afilados y desiguales arriba
        const h = R() ** 1.4, a = (i % 7) * 0.9 + spread(0.35), lean = (i % 7) / 7, w = (1 - h) * 9 + 2;
        add(x + spread(w), spread(3), z + spread(w), { vx: Math.cos(a) * (3 + lean * 8) * (0.4 + h), vz: Math.sin(a) * (3 + lean * 8) * (0.4 + h), vy: 12 + h * (62 - lean * 22), g: 17, drag: 0.14, life: 2.2 + R() * 2.2, s0: 2.5 + R() * 3, s1: 7 + R() * 9, alpha: 0.6, r: 0.95, gr: 0.93, b: 0.9, stretch: 0.012, wind: 0.35 });
      }
      for (let i = 0; i < 70; i++) { // corona baja
        const a = R() * 6.283, v = 10 + R() * 22;
        add(x + Math.cos(a) * 6, 0, z + Math.sin(a) * 6, { vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 4 + R() * 12, g: 15, drag: 0.7, life: 1.3 + R() * 1.4, s0: 2.5, s1: 8 + R() * 8, alpha: 0.42, r: 0.95, gr: 0.93, b: 0.9, stretch: 0.015, wind: 0.5 });
      }
      for (let i = 0; i < 110; i++) { // gotas
        const a = R() * 6.283, v = R() * 17;
        add(x, 2, z, { vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 18 + R() * 42, g: 15, life: 2.5 + R() * 1.6, s0: 0.5 + R() * 0.7, s1: 0.5, alpha: 0.8, r: 1, gr: 1, b: 1, stretch: 0.06, wind: 0.2 });
      }
      for (let i = 0; i < 26; i++) // bruma
        add(x + spread(16), 4 + R() * 26, z + spread(16), { vy: 2 + R() * 3, drag: 0.4, life: 4 + R() * 3, s0: 14, s1: 38, alpha: 0.13, r: 0.85, gr: 0.88, b: 0.92 });
    },
    explosion(x: number, y: number, z: number, k = 1) {
      flash(x, y + 10, z, 170 * k, 2.6, 0.22); flash(x, y + 8, z, 62 * k, 10, 0.12);
      for (let i = 0; i < 74 * k; i++) { // bola de fuego que se vuelve humo
        const a = R() * 6.283, e = R(), v = (7 + R() * 25) * k;
        add(x + spread(4), y + R() * 5, z + spread(4), { vx: Math.cos(a) * v * (1 - e * 0.6), vz: Math.sin(a) * v * (1 - e * 0.6), vy: 6 + e * (i % 3 ? 30 : 62) * k, drag: 1.5, g: -2.5, life: 2.6 + R() * 3.4, s0: 6 * k, s1: (26 + R() * 24) * k, heat: 1.4, cool: 1 + R() * 1.3, alpha: 0.85, r: 0.05, gr: 0.047, b: 0.045 });
      }
      for (let i = 0; i < 85 * k; i++) { // chispas
        const a = R() * 6.283, v = 15 + R() * 60;
        add(x, y + 2, z, { vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 12 + R() * 62, g: 15, drag: 0.35, life: 1 + R() * 2, s0: 0.35 + R() * 0.45, s1: 0.2, heat: 11 + R() * 12, r: 1, gr: 0.5, b: 0.15, alpha: 1, stretch: 0.13, wind: 0 });
      }
      for (let i = 0; i < 30 * k; i++) { // metralla con estela
        const a = R() * 6.283, v = 10 + R() * 34, s = R();
        add(x, y + 2, z, { vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 20 + R() * 34, g: 13, drag: 0.2, life: 2.5 + R() * 1.5, s0: 1 + s * 2, s1: 1 + s * 2, alpha: 1, r: 0.02, gr: 0.02, b: 0.02, spin: spread(9), stretch: 0.012, wind: 0 });
      }
      for (let i = 0; i < 36; i++) { // onda contra el agua
        const a = (i / 36) * 6.283, v = 48 * k;
        add(x, 1.5, z, { vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 1.5, drag: 1.5, life: 1.5, s0: 5, s1: 18, alpha: 0.13, r: 0.8, gr: 0.76, b: 0.7 });
      }
      api.light.pos.set(x, y + 14, z); api.light.power = 0.55 * k;
    },
    /** Explosión nuclear: bola de fuego, columna, hongo que rueda sobre sí mismo y oleada en la base. `calm` quita el destello. */
    nuke(x: number, z: number, calm: boolean) {
      if (!calm) { flash(x, 40, z, 620, 3.4, 0.5); flash(x, 24, z, 210, 14, 0.32); }
      const top = (t: number) => 22 + 178 * (1 - Math.exp(-t * 0.62)), wide = (t: number) => 12 + 48 * (1 - Math.exp(-t * 0.75));
      for (let i = 0; i < 230; i++) { // sombrero: un anillo que gira hacia dentro
        const a = R() * 6.283, f = R() * 6.283, k = 0.45 + R() * 0.6, c = Math.cos(a), s = Math.sin(a);
        add(x, 20, z, { life: 6.5 + R() * 2, s0: 16, s1: 44 + R() * 16, heat: 1.55, cool: 0.34 + R() * 0.3, alpha: 0.9, r: 0.16, gr: 0.135, b: 0.12, spin: spread(0.7), path: (p) => {
          const t = p.age, w = wide(t), q = f + t * 1.5 * Math.exp(-t * 0.12), m = w * 0.62 * k, r = w * 0.72 + Math.cos(q) * m;
          p.x = x + c * r + WIND.x * t * 0.3; p.z = z + s * r + WIND.z * t * 0.3; p.y = top(t) + Math.sin(q) * m * 0.72; } });
      }
      for (let i = 0; i < 130; i++) { // columna
        const a = R() * 6.283, h = R(), k = R(), c = Math.cos(a), s = Math.sin(a);
        add(x, 5, z, { life: 6 + R() * 2, s0: 10, s1: 26 + R() * 10, heat: 1.35, cool: 0.55 + h * 0.2, alpha: 0.85, r: 0.2, gr: 0.175, b: 0.155, path: (p) => {
          const t = p.age, u = (h + t * 0.13) % 1, r = (7 + 13 * (1 - u) ** 5 + 7 * u ** 5 + t) * k;
          p.x = x + c * r + WIND.x * t * 0.3 * u; p.z = z + s * r + WIND.z * t * 0.3 * u; p.y = 4 + u * (top(t) - 8); } });
      }
      for (let i = 0; i < 130; i++) { // oleada de agua y vapor a ras de mar
        const a = R() * 6.283, k = 0.72 + R() * 0.4, y = R(), c = Math.cos(a), s = Math.sin(a);
        add(x, 3, z, { life: 5 + R() * 2.5, s0: 9, s1: 34 + R() * 16, alpha: 0.55, r: 0.86, gr: 0.84, b: 0.8, path: (p) => { const e = 1 - Math.exp(-p.age * 0.75), r = 10 + 125 * e * k; p.x = x + c * r; p.z = z + s * r; p.y = 4 + y * 26 * e; } });
      }
      for (let i = 0; i < 64; i++) { // anillo de condensación
        const a = (i / 64) * 6.283, c = Math.cos(a), s = Math.sin(a);
        add(x, 70, z, { life: 2.6, s0: 10, s1: 34, alpha: 0.26, r: 0.95, gr: 0.95, b: 0.96, path: (p) => { const r = 24 + 175 * (1 - Math.exp(-p.age * 1.1)); p.x = x + c * r; p.z = z + s * r; p.y = 78 + p.age * 9; } });
      }
      for (let i = 0; i < 120; i++) { const a = R() * 6.283, v = 25 + R() * 95; add(x, 6, z, { vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 25 + R() * 95, g: 17, drag: 0.35, life: 1.6 + R() * 2.4, s0: 0.8 + R(), s1: 0.3, heat: 11 + R() * 12, r: 1, gr: 0.5, b: 0.15, alpha: 1, stretch: 0.09, wind: 0 }); }
      api.light.pos.set(x, 70, z); api.light.power = calm ? 0.7 : 1.5; glow = 1;
    },
    muzzle(p: THREE.Vector3, d: THREE.Vector3) {
      flash(p.x + d.x * 5, p.y + d.y * 5, p.z + d.z * 5, 34, 3.2, 0.12);
      for (let i = 0; i < 9; i++) { const k = i * 2.4; add(p.x + d.x * k, p.y + d.y * k, p.z + d.z * k, { vx: d.x * 62, vy: d.y * 62, vz: d.z * 62, drag: 7, life: 0.24 + R() * 0.2, s0: 3 + i * 0.5, s1: 13, heat: 1.4, cool: 3, alpha: 1, r: 0.3, gr: 0.24, b: 0.2 }); }
      for (let i = 0; i < 26; i++) { const v = 16 + R() * 72; add(p.x, p.y, p.z, { vx: d.x * v + spread(6), vy: d.y * v + spread(5) + 1, vz: d.z * v + spread(6), drag: 2.5, g: -0.6, life: 2.4 + R() * 3, s0: 3, s1: 18 + R() * 15, heat: 0.7, cool: 5, alpha: 0.42, r: 0.42, gr: 0.38, b: 0.34 }); }
      for (let i = 0; i < 16; i++) { const k = 12 + R() * 34; add(p.x + d.x * k + spread(9), 0.5, p.z + d.z * k + spread(9), { vx: d.x * 15, vz: d.z * 15, vy: 3 + R() * 5, g: 6, drag: 1, life: 1.4 + R(), s0: 4, s1: 14, alpha: 0.4, r: 0.95, gr: 0.93, b: 0.9 }); }
      for (let i = 0; i < 14; i++) add(p.x, p.y, p.z, { vx: d.x * 90 + spread(18), vy: d.y * 90 + spread(14), vz: d.z * 90 + spread(18), drag: 1.5, g: 8, life: 0.5 + R() * 0.5, s0: 0.7, s1: 0.2, heat: 12, r: 1, gr: 0.55, b: 0.2, alpha: 1, stretch: 0.04, wind: 0 });
      api.light.pos.copy(p).addScaledVector(d, 16); api.light.power = 0.09;
    },
    launch(p: THREE.Vector3) {
      flash(p.x, p.y + 3, p.z, 30, 3, 0.25);
      for (let i = 0; i < 46; i++) { const a = R() * 6.283, v = 8 + R() * 25; add(p.x, p.y + 1, p.z, { vx: Math.cos(a) * v, vz: Math.sin(a) * v, vy: 1 + R() * 8, drag: 1.7, life: 3 + R() * 3, s0: 4, s1: 23 + R() * 10, heat: i < 16 ? 1.2 : 0, cool: 3, alpha: 0.6, r: 0.72, gr: 0.7, b: 0.68 }); }
      api.light.pos.copy(p).y += 8; api.light.power = 0.08;
    },
    trail(p: THREE.Vector3, d: THREE.Vector3) {
      flash(p.x, p.y, p.z, 11, 1.6, 0.04);
      add(p.x - d.x * 2, p.y - d.y * 2, p.z - d.z * 2, { vx: -d.x * 34, vy: -d.y * 34, vz: -d.z * 34, drag: 4, life: 0.35, s0: 2.4, s1: 5, heat: 1.4, cool: 2.6, alpha: 1, r: 0.5, gr: 0.5, b: 0.5 });
      add(p.x - d.x * 7 + spread(1), p.y - d.y * 7, p.z - d.z * 7 + spread(1), { vx: -d.x * 9 + spread(2), vy: -d.y * 9, vz: -d.z * 9 + spread(2), drag: 1, life: 4 + R() * 2, s0: 3, s1: 15 + R() * 7, alpha: 0.6, r: 0.78, gr: 0.77, b: 0.75 });
    },
    /** Estela que queda en el aire tras el arma en vuelo. */
    vapor(p: THREE.Vector3, size: number, heat = 0) { add(p.x + spread(size * 0.15), p.y + spread(size * 0.15), p.z + spread(size * 0.15), { vx: spread(1.2), vy: spread(0.8), vz: spread(1.2), life: 1.6 + R() * 1.2, s0: size * 0.5, s1: size * 2.6, heat, cool: 9, alpha: 0.34, r: 0.8, gr: 0.79, b: 0.77 }); },
    /** Agua levantada por el vuelo rasante. */
    spray(p: THREE.Vector3, d: THREE.Vector3) { for (const s of [1, -1]) add(p.x - d.z * s * 2, 0.8, p.z + d.x * s * 2, { vx: -d.z * s * (7 + R() * 7), vz: d.x * s * (7 + R() * 7), vy: 3 + R() * 5, g: 9, drag: 0.8, life: 0.9 + R() * 0.6, s0: 1.4, s1: 6 + R() * 4, alpha: 0.38, r: 0.95, gr: 0.94, b: 0.92, wind: 0.4 }); },
    /** Trazadora del cañón antimisiles. */
    tracer(p: THREE.Vector3, d: THREE.Vector3) { const v = 620 + R() * 60; add(p.x + d.x * R() * 14, p.y + d.y * R() * 14, p.z + d.z * R() * 14, { vx: d.x * v, vy: d.y * v, vz: d.z * v, g: 4, life: 1 + R() * 0.7, s0: 0.55, s1: 0.5, heat: 15, r: 1, gr: 0.5, b: 0.16, alpha: 1, stretch: 0.028, wind: 0 }); if (R() < 0.3) flash(p.x, p.y, p.z, 5, 5, 0.05); },
    /** Salpicadura menuda de los disparos que caen cortos. */
    plink(x: number, z: number) { for (let i = 0; i < 3; i++) add(x + spread(2), 0.5, z + spread(2), { vy: 9 + R() * 11, g: 15, life: 1.1, s0: 1.2, s1: 3.4, alpha: 0.6, r: 0.95, gr: 0.95, b: 0.95, stretch: 0.02, wind: 0.2 }); },
    /** Proa que rompe la ola. */
    bow(p: THREE.Vector3, f: THREE.Vector3, k: number) { for (let i = 0; i < 12; i++) { const s = i % 2 ? 1 : -1, v = 5 + R() * 9; add(p.x + spread(3), p.y + R() * 2, p.z + spread(3), { vx: -f.z * s * v + f.x * 4, vz: f.x * s * v + f.z * 4, vy: (6 + R() * 11) * k, g: 13, drag: 0.5, life: 1.2 + R() * 0.9, s0: 1.2, s1: 6 + R() * 5, alpha: 0.42, r: 0.95, gr: 0.94, b: 0.92, wind: 0.8 }); } },
    /** Aire y vapor que escapan del casco al hundirse. */
    boil(x: number, z: number) { for (let i = 0; i < 3; i++) add(x + spread(7), 0.5, z + spread(7), { vy: 5 + R() * 9, vx: spread(3), vz: spread(3), g: 9, drag: 0.5, life: 1 + R(), s0: 2, s1: 8 + R() * 6, alpha: 0.5, r: 0.95, gr: 0.95, b: 0.94, wind: 0.3 }); add(x + spread(6), 3, z + spread(6), { vy: 6 + R() * 5, drag: 0.3, life: 3 + R() * 2, s0: 6, s1: 26, alpha: 0.2, r: 0.85, gr: 0.86, b: 0.87 }); },
    /** Señuelos térmicos que caen en abanico. */
    flares(p: THREE.Vector3, d: THREE.Vector3) {
      for (let i = 0; i < 9; i++) { const a = (i / 8 - 0.5) * 2.2, vx = (d.x * Math.cos(a) - d.z * Math.sin(a)) * 34, vz = (d.z * Math.cos(a) + d.x * Math.sin(a)) * 34, vy = 38 + R() * 12; add(p.x, p.y, p.z, { vx, vz, vy, g: 15, drag: 0.35, life: 3, s0: 5.5, s1: 3, heat: 9, r: 1, gr: 0.72, b: 0.42, alpha: 1, wind: 0.3 });
        for (let j = 0; j < 7; j++) add(p.x, p.y, p.z, { vx: vx * (0.55 + j * 0.06), vz: vz * (0.55 + j * 0.06), vy: vy * (0.55 + j * 0.06), g: 13, drag: 0.5, life: 2.6 + R(), s0: 1.4, s1: 7, alpha: 0.32, r: 0.85, gr: 0.84, b: 0.82 }); }
    },
    /** Trazadora del proyectil que llega. */
    shell(x: number, y: number, z: number) { flash(x, y, z, 11, 16, 0.07); add(x, y, z, { life: 1.4, s0: 1.6, s1: 6, alpha: 0.2, r: 0.7, gr: 0.7, b: 0.7 }); },
    /** Incendio continuo. `far` lo reduce en la vista táctica para no tapar la cuadrícula. */
    burn(x: number, y: number, z: number, dt: number, size: number, far: boolean) {
      const k = far ? 1.9 : 1;
      if (R() < dt * (far ? 5 : 26)) add(x + spread(7 * size), y + R() * 2, z + spread(7 * size), { vy: 9 + R() * 10, life: 0.8 + R() * 0.9, s0: (5 + R() * 5) * size * k, s1: 5 * k, heat: 1.25, cool: 1.15, alpha: 0.62, r: 0.06, gr: 0.045, b: 0.04, wind: 0.8 });
      if (R() < dt * (far ? 1.8 : 9)) add(x + spread(5), y + 6, z + spread(5), { vx: spread(1.5), vy: 10 + R() * 7, vz: spread(1.5), life: far ? 3.4 : 6 + R() * 5, s0: 9 * size, s1: far ? 20 : 36 + R() * 24, drag: 0.1, heat: 0.7, cool: 2, alpha: far ? 0.2 : 0.7, r: 0.04, gr: 0.038, b: 0.037 });
      if (!far && R() < dt * 9) add(x + spread(6), y + 4, z + spread(6), { vx: spread(6), vy: 12 + R() * 16, vz: spread(6), life: 1.5 + R() * 1.8, s0: 0.5, s1: 0.2, heat: 11, r: 1, gr: 0.42, b: 0.1, alpha: 1, drag: 0.4, wind: 1.4 });
    },
    clear() { pool.length = 0; glow = 0; },
    update(dt: number, cam: THREE.Camera) {
      let n = 0;
      const c = cam.matrixWorld.elements, cx = c[12], cy = c[13], cz = c[14], fx = -c[8], fy = -c[9], fz = -c[10];
      for (const p of pool) {
        p.age += dt;
        if (p.age >= p.life || (p.y < -6 && p.vy < 0)) continue;
        if (p.path) { p.path(p); p.rot += p.spin * dt; p.d = (p.x - cx) * fx + (p.y - cy) * fy + (p.z - cz) * fz; pool[n++] = p; continue; }
        const k = Math.exp(-p.drag * dt), w = Math.min(1, p.age * 0.7) * p.wind * dt;
        p.vx *= k; p.vy = p.vy * k - p.g * dt; p.vz *= k;
        p.x += p.vx * dt + WIND.x * w; p.y += p.vy * dt; p.z += p.vz * dt + WIND.z * w; p.rot += p.spin * dt;
        p.d = (p.x - cx) * fx + (p.y - cy) * fy + (p.z - cz) * fz;
        pool[n++] = p;
      }
      pool.length = n;
      pool.sort((a, b) => b.d - a.d);
      const { aPos, aCol, aFx, aVel } = buf;
      for (let i = 0; i < n; i++) {
        const p = pool[i], t = p.age / p.life, big = 1 - (1 - t) ** 2, hot = p.heat > 3;
        aPos.setXYZW(i, p.x, p.y, p.z, p.s0 + (p.s1 - p.s0) * big);
        const near = hot ? 1 : Math.min(1, Math.max(0, (p.d - 4) / 22)); // no tapar la lente
        aCol.setXYZW(i, p.r, p.gr, p.b, p.alpha * Math.min(1, hot ? 1 : p.age * 12) * (1 - t) ** (hot ? 1 : 0.8) * near);
        aFx.setXYZW(i, p.rot, hot ? p.heat : p.heat * Math.exp(-p.age * p.cool), p.spr, 0);
        aVel.setXYZW(i, p.vx, p.vy, p.vz, p.stretch);
      }
      for (const a of Object.values(buf)) { a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); a.needsUpdate = true; }
      g.instanceCount = n;
      const view = cam.matrixWorldInverse;
      u.uSunV.value.copy(SUN).transformDirection(view); u.uUpV.value.set(0, 1, 0).transformDirection(view);
      api.light.power *= Math.exp(-dt * 5.5);
      if (glow > 0.02) { glow *= Math.exp(-dt * 0.6); api.light.power = Math.max(api.light.power, glow * 0.55); } // la nube ilumina el mar varios segundos
    },
  };
  return api;
}
export type Fx = ReturnType<typeof createFx>;
