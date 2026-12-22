import * as THREE from "three";
import { rng } from "./textures.ts";
import { waveHeight } from "./ocean.ts";

/** Lluvia: trazos en una caja que acompaña a la cámara. Una sola llamada de dibujo. */
export function createRain() {
  const N = 1500, r = rng(5), pos = new Float32Array(N * 6), tip = new Float32Array(N * 2);
  for (let i = 0; i < N; i++) { const p = [r(), r(), r()]; pos.set([...p, ...p], i * 6); tip[i * 2 + 1] = 0.6 + r() * 0.4; }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("tip", new THREE.BufferAttribute(tip, 1));
  const u = { uTime: { value: 0 }, uCam: { value: new THREE.Vector3() }, uLight: { value: new THREE.Color(0.3, 0.34, 0.37) } };
  const m = new THREE.LineSegments(g, new THREE.ShaderMaterial({
    uniforms: u, transparent: true, depthWrite: false,
    vertexShader: `attribute float tip; uniform float uTime; uniform vec3 uCam; varying float vA;
      void main(){ vec3 B=vec3(70.,46.,70.), v=vec3(9.,-46.,6.); vec3 p=mod(position*B+v*uTime-uCam,B)-B*.5; float d=length(p); p+=uCam+v*tip*.030; vA=smoothstep(5.,11.,d)*smoothstep(36.,18.,d)*(tip>0.?.05:.42); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: "uniform vec3 uLight; varying float vA; void main(){ gl_FragColor=vec4(uLight,vA); }",
  }));
  m.frustumCulled = false; m.renderOrder = 7; m.visible = false;
  return { mesh: m, u };
}

/** Restos flotantes en las casillas acertadas. El reparto depende solo de la casilla: no da pistas del buque. */
export function createDebris(max = 17, per = 7) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.1 }), max * per);
  mesh.frustumCulled = false; mesh.count = 0;
  const dark = [0x1b1c1c, 0x35302a, 0x4a4d4e, 0x5a2413].map((c) => new THREE.Color(c)), bits: { x: number; z: number; s: THREE.Vector3; a: number; t: number }[] = [], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3();
  let key = "";
  return {
    mesh,
    update(cells: { x: number; z: number }[], time: number) {
      const k = cells.map((c) => `${c.x},${c.z}`).join();
      if (k !== key) {
        key = k; bits.length = 0;
        for (const c of cells.slice(0, max)) { const r = rng(Math.round(c.x * 7 + c.z * 13)); for (let i = 0; i < per; i++) { const a = r() * 6.28, d = 9 + r() * 17; mesh.setColorAt(bits.length, dark[Math.floor(r() * 4)]); bits.push({ x: c.x + Math.cos(a) * d, z: c.z + Math.sin(a) * d, s: new THREE.Vector3(1.2 + r() * 4.5, 0.3 + r() * 0.7, 0.6 + r() * 1.8), a: r() * 6.28, t: r() * 6.28 }); } }
        mesh.count = bits.length; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      if (!bits.length) return;
      bits.forEach((b, i) => { e.set(Math.sin(time * 0.9 + b.t) * 0.22, b.a + time * 0.02, Math.cos(time * 0.7 + b.t) * 0.2); m.compose(p.set(b.x, waveHeight(b.x, b.z, time) + 0.1, b.z), q.setFromEuler(e), b.s); mesh.setMatrixAt(i, m); });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Silueta de un casco entre el humo. Es la misma para cualquier buque y siempre de perfil a la cámara. */
export function createGhost() {
  const s = new THREE.Shape(([[-46, -4], [40, -4], [52, 9], [30, 8], [28, 13], [17, 13], [15, 22], [9, 22], [8, 34], [6.6, 34], [6, 22], [0, 21], [-1, 15], [-9, 15], [-10, 20], [-16, 20], [-17, 11], [-30, 10], [-31, 7], [-49, 7]] as const).map(([x, y]) => new THREE.Vector2(x, y)));
  const m = new THREE.Mesh(new THREE.ExtrudeGeometry(s, { depth: 9, bevelEnabled: false }).translate(0, 0, -4.5), new THREE.MeshBasicMaterial({ color: 0x050505, transparent: true, opacity: 0, depthWrite: false, fog: true }));
  m.visible = false; m.renderOrder = 4;
  return m as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
}
