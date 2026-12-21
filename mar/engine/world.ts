import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { type Cell, type Ship, FLEET, SIZE, cellName, fits, isCell, sameCell, shipCells } from "../../shared/rules.ts";
import { clamp, shipAt, turn } from "../../src/placement.ts";
import { type Effect, type Side, notify, skip, stage, useGame } from "../../src/store.ts";
import { audio } from "./audio.ts";
import { type Fx, createFx } from "./fx.ts";
import { MAX_SHIPS, createOcean, waveHeight } from "./ocean.ts";
import { DIMS, type ShipModel, createShipyard } from "./ships.ts";
import { FOG, SUN, SUN_COLOR, bakeSky } from "./sky.ts";
import { noiseTexture, puffTexture, seaTexture } from "./textures.ts";

export const CELL = 60;
const ZONE = { me: 0, foe: -9000 };
const { damp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const cellPos = (c: Cell, side: Side) => V((c.x - 4.5) * CELL, 0, (c.y - 4.5) * CELL + ZONE[side]);
/** Duración del plano del cañón antes de cortar al blanco. */
const FIRE = 2.1;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Formación de la portada. */
const FORMATION = [[-150, -560, 0.12], [0, 0, 0.05], [-210, -210, 0.08], [150, 135, 0.02], [250, -250, 0.1]];

interface Unit { id: number; side: Side; model: ShipModel; shown: boolean; sink: number; pos: THREE.Vector3; yaw: number; kick: number; hits: number; port: boolean }

const gradePass = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uFlash: { value: 0 }, uAspect: { value: 1 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }",
  fragmentShader: /* glsl */ `
  uniform sampler2D tDiffuse; uniform float uTime,uFlash,uAspect; varying vec2 vUv;
  vec3 aces(vec3 v){ v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
    v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
    return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
  float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  void main(){
    vec2 c=(vUv-.5)*vec2(min(uAspect,1.)*1.2,1.); float r=dot(c,c);
    vec2 ca=(vUv-.5)*r*.006;
    vec3 col=vec3(texture2D(tDiffuse,vUv-ca).r,texture2D(tDiffuse,vUv).g,texture2D(tDiffuse,vUv+ca).b);
    col*=1.45*(1.+uFlash*.35)*(1.-r*.75);
    col=aces(col);
    float l=dot(col,vec3(.2126,.7152,.0722));
    col=mix(vec3(l),col,1.06); col=mix(col,col*vec3(.90,1.0,1.09)+vec3(0.,.004,.010),smoothstep(.45,0.,l)); // sombras frías
    col=pow(col,vec3(1./2.2));
    col+=(h(gl_FragCoord.xy+floor(fract(uTime)*60.)*17.)-.5)*.028;
    gl_FragColor=vec4(col,1.);
  }`,
};

export class World {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 1, 2, 30000);
  units: Unit[] = [];
  time = 0;
  fps = 60;
  /** Cámara manual para revisar la imagen en desarrollo. */
  free: { pos: THREE.Vector3; look: THREE.Vector3; fov?: number } | null = null;
  private composer!: EffectComposer;
  private grade!: ShaderPass;
  private bloom!: UnrealBloomPass;
  private ocean!: ReturnType<typeof createOcean>;
  private fx!: Fx;
  private sun = new THREE.DirectionalLight(SUN_COLOR, 4.3);
  private blast = new THREE.PointLight(0xff8a3c, 0, 900, 1.4);
  private labels!: THREE.Mesh;
  private missile!: THREE.Mesh;
  private shot: { e: Effect; born: number; fired: number; shooter: Unit | null; guns: boolean; cam: { pos: THREE.Vector3; look: THREE.Vector3 }; whistled: boolean; hitAt: number } | null = null;
  private shake = 0;
  private flash = 0;
  private held: { ship: Ship; dx: number; dy: number; moved: boolean } | null = null;
  private view = { key: "", pos: V(), look: V(), fov: 50, shift: 0, since: 0 };
  private ratio = Math.min(devicePixelRatio, 1.75);
  private slow = 0;
  private cellKey = "";
  /** Mira: posición suavizada, opacidad y cierre sobre el blanco. */
  private sight = { at: null as Cell | null, x: 0, y: 0, on: 0, lock: 0 };
  private tag = document.getElementById("tag")!;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: "high-performance", antialias: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  async load(progress: (k: number) => void) {
    const step = async (k: number) => { progress(k); await new Promise((r) => setTimeout(r, 20)); };
    await step(0.05);
    const sky = await bakeSky(this.renderer);
    await step(0.35);
    const noise = noiseTexture(), sea = seaTexture();
    await step(0.55);
    const { scene } = this;
    scene.environment = sky.environment;
    scene.environmentIntensity = 1.0;
    scene.fog = new THREE.FogExp2(0x5a534c, FOG * 0.55);
    this.ocean = createOcean(sky.cube, sea, noise);
    this.fx = createFx(puffTexture(), FOG);
    const s = this.sun.shadow;
    this.sun.castShadow = true;
    s.mapSize.set(2048, 2048); s.bias = -0.0004; s.normalBias = 0.25;
    s.camera.near = 10; s.camera.far = 2400;
    scene.add(sky.dome, this.ocean.mesh, this.fx.mesh, this.sun, this.sun.target, this.blast);
    await step(0.65);
    const build = createShipyard(noise);
    for (const side of ["me", "foe"] as const) for (let id = 0; id < FLEET.length; id++) {
      const model = build(id, side === "me" ? 0 : 1);
      model.group.visible = false;
      scene.add(model.group);
      this.units.push({ id, side, model, shown: false, sink: 0, pos: V(), yaw: 0, kick: 0, hits: 0, port: true });
      await step(0.65 + 0.03 * this.units.length);
    }
    this.labels = this.makeLabels();
    this.missile = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.34, 6.2, 10), new THREE.MeshStandardMaterial({ color: 0xb8bcbc, roughness: 0.4 }));
    this.missile.visible = false;
    scene.add(this.labels, this.missile);

    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.16, 0.6, 1.6);
    this.grade = new ShaderPass(gradePass);
    this.composer.addPass(new RenderPass(scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.grade);
    // Si el navegador reinicia la GPU se pierde el cielo horneado: recargar retoma la partida guardada.
    this.canvas.addEventListener("webglcontextrestored", () => location.reload());
    addEventListener("resize", () => this.resize());
    this.resize();
    this.bindInput();
    stage.timed = true;
    stage.timing = (e) => ({ pan: 60, fly: e.board === "foe" ? FIRE * 1000 + 950 : 1500, hold: e.sunk !== null ? 4600 : e.hit ? 2500 : 2100 });
    Object.assign(stage.sounds, { throw() {}, miss: audio.splash, hit: audio.explosion, sunk: audio.sunk, win: audio.win, lose: audio.lose, turn: audio.turn });
    this.syncUnits(0, true);
    // Compila todos los materiales antes del primer plano.
    for (const u of this.units) u.model.group.visible = true;
    this.renderer.compile(scene, this.camera);
    for (const u of this.units) u.model.group.visible = u.shown;
    progress(1);
    let last = performance.now();
    this.renderer.setAnimationLoop((now) => { const raw = (now - last) / 1000; last = now; this.pace(raw); this.update(raw); });
  }

  private resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.ratio);
    this.composer.setSize(w, h);
    this.bloom.setSize((w * this.ratio) / 2, (h * this.ratio) / 2);
    this.grade.uniforms.uAspect.value = w / h;
    this.view.key = "";
  }
  /** Baja la resolución si el celular no mantiene la fluidez. */
  private pace(dt: number) {
    if (dt > 0.4 || document.hidden) return;
    this.fps = lerp(this.fps, 1 / Math.max(dt, 0.001), 0.04);
    this.slow = this.fps < 34 ? this.slow + dt : 0;
    if (this.slow > 1.5 && this.ratio > 0.8) { this.ratio = Math.max(0.8, this.ratio * 0.82); this.slow = 0; this.fps = 45; this.resize(); }
  }

  private makeLabels() {
    const c = document.createElement("canvas"); c.width = c.height = 1200;
    const g = c.getContext("2d")!;
    g.font = "600 54px 'Barlow Condensed'"; g.fillStyle = "#dfe9ec"; g.textAlign = "center"; g.textBaseline = "middle";
    for (let i = 0; i < SIZE; i++) { g.fillText("ABCDEFGHIJ"[i], 150 + i * 100, 64); g.fillText(String(i + 1), 58, 152 + i * 100); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(12 * CELL, 12 * CELL).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    m.renderOrder = 9;
    return m;
  }

  // ---------------------------------------------------------------- estado del juego → escena
  private syncUnits(dt: number, snap = false) {
    const { view, draft } = useGame.getState(), phase = view?.phase ?? "lobby", port = phase === "lobby";
    for (const u of this.units) {
      const data = view?.[u.side];
      const list = u.side === "me" && !data?.ships.length ? draft : data?.ships ?? [];
      let ship = list.find((s) => s.id === u.id);
      if (u.side === "me" && this.held?.ship.id === u.id) ship = this.held.ship;
      const was = u.shown;
      u.shown = !!ship && !(port && u.side === "foe");
      if (!ship || !u.shown) { u.model.group.visible = false; u.sink = 0; continue; }
      const len = FLEET[u.id].len, mid = ((len - 1) / 2) * CELL, p = cellPos(ship, u.side);
      let yaw = ship.h ? 0 : Math.PI / 2;
      if (ship.h) p.x += mid; else p.z += mid;
      if (port) { const f = FORMATION[u.id]; p.set(f[0], 0, f[1]); yaw = f[2]; }
      const jump = snap || !was || port || u.port;
      u.port = port;
      if (jump) { u.pos.copy(p); u.yaw = yaw; }
      else { u.pos.x = damp(u.pos.x, p.x, 9, dt); u.pos.z = damp(u.pos.z, p.z, 9, dt); u.yaw = damp(u.yaw, yaw, 9, dt); }
      // daños en coordenadas del buque
      const cells = shipCells(ship), shots = port ? [] : data?.received ?? [];
      let n = 0;
      cells.forEach((c, i) => { const on = shots.some((s) => sameCell(s, c)), off = (i * CELL - mid) * (ship.h ? 1 : -1); if (u.model.hits[i]) u.model.hits[i].set(off * 0.92, DIMS[u.id].hull, 0, on ? 1 : 0); if (on) n++; });
      const sunk = !!data?.sunk.includes(u.id) && !port;
      if (sunk && u.hits === len && u.sink === 0 && !was) u.sink = 1; // ya estaba hundido al entrar
      if (sunk) u.sink = snap || (!was && this.shot?.e.sunk !== u.id) ? 1 : Math.min(1, u.sink + dt / 13); else u.sink = 0;
      u.hits = n;
      u.model.burn.value = damp(u.model.burn.value, sunk ? 0.85 : 0, 0.7, dt);
    }
  }
  private poseUnits(dt: number, look: Side) {
    const { uShipA, uShipB } = this.ocean.u;
    let n = 0;
    for (const u of this.units) {
      const { group } = u.model, d = DIMS[u.id];
      group.visible = u.shown && u.side === look;
      if (group.visible && this.blocks(u)) group.visible = false;
      if (!group.visible) continue;
      const c = Math.cos(u.yaw), s = Math.sin(u.yaw), at = (a: number, b: number) => waveHeight(u.pos.x + a * c + b * s, u.pos.z - a * s + b * c, this.time);
      const bow = at(d.half * 0.8, 0), aft = at(-d.half * 0.8, 0), mid = at(0, 0), port = at(0, -24), star = at(0, 24);
      u.kick *= Math.exp(-dt * 1.4);
      const k = smoothstep(u.sink, 0, 1), dir = u.id % 2 ? 1 : -1;
      const y = ((bow + aft + mid) / 3) * 0.55 - k * d.hull * (u.id === 3 ? 1.6 : 0.92);
      group.position.set(u.pos.x, y, u.pos.z);
      group.rotation.set(((port - star) / 48) * -0.35 + Math.sin(this.time * 0.55 + u.id) * 0.008 + dir * k * 0.24 + Math.sin(this.time * 5) * u.kick * 0.012, u.yaw, ((bow - aft) / (d.half * 1.6)) * 0.5 + dir * k * 0.045);
      if (n < MAX_SHIPS) { uShipA.value[n].set(u.pos.x, u.pos.z, c, s); uShipB.value[n].set(d.half, d.beam, d.hull * (1 - k * 0.7), d.tower * (1 - k * 0.5)); n++; }
    }
    for (; n < MAX_SHIPS; n++) uShipB.value[n].set(0, 0, 0, 0);
  }
  private fires(dt: number, look: Side, far: boolean) {
    const { view } = useGame.getState();
    if (!view || view.phase === "lobby" || view.phase === "placing") return;
    const data = view[look];
    if (!data) return;
    for (const s of data.received) {
      if (!s.hit) continue;
      const p = cellPos(s, look), u = this.units.find((q) => q.side === look && q.shown && data.ships.some((k) => k.id === q.id && shipCells(k).some((c) => sameCell(c, s))));
      const sunk = u && data.sunk.includes(u.id);
      this.fx.burn(p.x, u ? DIMS[u.id].hull * (sunk ? 0.6 : 1) : 3, p.z, dt * (sunk ? 0.7 : 1), sunk ? 0.8 : 1, far);
    }
  }
  private paintCells(look: Side) {
    const s = useGame.getState(), v = s.view, data = v?.[look], placing = v?.phase === "placing" && !v.me.ready, own = look === "me";
    const ships = own ? (data?.ships.length ? data.ships : s.draft) : [];
    const all = this.held ? ships.map((q) => (q.id === this.held!.ship.id ? this.held!.ship : q)) : ships;
    const key = JSON.stringify([look, data?.received.length, all, v?.phase]);
    if (key === this.cellKey) return;
    this.cellKey = key;
    this.ocean.setCells((x, y) => {
      const shot = data?.received.find((r) => r.x === x && r.y === y);
      if (shot) return shot.hit ? 2 : 1;
      const on = all.find((q) => shipCells(q).some((c) => c.x === x && c.y === y));
      return !on ? 0 : placing && !fits(on, all) ? 4 : 3;
    });
  }

  // ---------------------------------------------------------------- secuencia de disparo
  private direct() {
    const { flying, impact, busy, view } = useGame.getState();
    if (flying && this.shot?.e.id !== flying.id) {
      const shooters = this.units.filter((u) => u.side === "me" && u.shown && !view?.me.sunk.includes(u.id));
      const guns = shooters.find((u) => u.id === 1), launchers = shooters.filter((u) => u.id !== 1 && u.id !== 0);
      const useGuns = !!guns && (!launchers.length || flying.id % 3 !== 0);
      this.fx.clear();
      this.shot = {
        e: flying, born: this.time, fired: 0, guns: useGuns, whistled: false, hitAt: 0,
        shooter: flying.board === "foe" ? (useGuns ? guns! : launchers[flying.id % launchers.length] ?? shooters[0] ?? null) : null,
        cam: this.pickCamera(cellPos(flying, flying.board), flying),
      };
    }
    const s = this.shot;
    if (!s) return;
    if (!flying && !busy) { this.shot = null; this.missile.visible = false; for (const u of this.units) for (const t of u.model.turrets) t.rotation.y = t.userData.home; this.fx.clear(); return; }
    if (impact?.id === s.e.id && !s.hitAt) {
      s.hitAt = this.time;
      this.missile.visible = false;
      const p = cellPos(s.e, s.e.board), own = this.units.find((u) => u.side === s.e.board && u.shown && this.covers(u, s.e));
      this.fx.clear();
      this.ocean.splash(p.x, p.z, s.e.hit ? 42 : 34);
      if (s.e.hit) {
        const y = own ? DIMS[own.id].hull : 4;
        this.fx.explosion(p.x, y, p.z, s.e.sunk !== null ? 1.25 : 1);
        this.shake = s.e.sunk !== null ? 1.6 : 1.1; this.flash = 1;
        if (own) own.kick = 2;
      } else { this.fx.splash(p.x, p.z); this.shake = 0.45; }
    }
    // hundimiento: explosiones encadenadas a lo largo del casco
    if (s.hitAt && s.e.sunk !== null) {
      const u = this.units.find((q) => q.side === s.e.board && q.id === s.e.sunk), n = Math.floor((this.time - s.hitAt) / 0.62);
      if (u && n > s.fired && n <= 4) { s.fired = n; const a = (n % 2 ? 1 : -1) * DIMS[u.id].half * (0.2 + n * 0.13); this.fx.explosion(u.pos.x + Math.cos(u.yaw) * a, DIMS[u.id].hull, u.pos.z - Math.sin(u.yaw) * a, 0.62); this.shake = 0.8; this.flash = 0.5; }
    }
  }
  private covers(u: Unit, c: Cell) {
    const ship = useGame.getState().view?.[u.side]?.ships.find((q) => q.id === u.id);
    return !!ship && shipCells(ship).some((q) => sameCell(q, c));
  }
  /** Elige el ángulo con mejor luz y sin otro buque delante. */
  private pickCamera(target: THREE.Vector3, e: Effect) {
    const units = this.units.filter((u) => u.side === e.board && u.shown), hit = units.find((u) => this.covers(u, e));
    const dist = e.sunk !== null ? 125 + DIMS[e.sunk].half * 1.15 : e.hit ? 150 : 165, height = e.sunk !== null ? 30 : 15 + (e.id % 3) * 7;
    let best = { score: -1e9, pos: V() };
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + e.id, dir = V(Math.cos(a), 0, Math.sin(a)), pos = target.clone().addScaledVector(dir, dist).setY(height);
      const light = -(dir.x * SUN.x + dir.z * SUN.z) / Math.hypot(SUN.x, SUN.z);
      let score = -Math.abs(light - 0.45) * 2;
      for (const u of units) {
        const f = V(Math.cos(u.yaw), 0, -Math.sin(u.yaw));
        if (u === hit) { // de costado en tres cuartos y nunca sobre su propia cubierta
          const q = pos.clone().sub(u.pos);
          score -= Math.abs(Math.abs(dir.dot(f)) - 0.45) * 2.4;
          if (Math.abs(q.dot(f)) < DIMS[u.id].half + 40 && Math.abs(q.x * f.z - q.z * f.x) < DIMS[u.id].beam + 70) score -= 9;
          continue;
        }
        for (let k = 0.1; k <= 1; k += 0.1) { const q = target.clone().lerp(pos, k).sub(u.pos), along = Math.abs(q.dot(f)), side = Math.abs(q.x * f.z - q.z * f.x); if (along < DIMS[u.id].half + 22 && side < DIMS[u.id].beam + 26) score -= k > 0.85 ? 9 : 1.6; }
      }
      if (score > best.score) best = { score, pos };
    }
    return { pos: best.pos, look: target.clone().setY(e.hit ? 26 : 30) };
  }

  /** Truco de cine: en el plano del disparo no se dibujan los buques que taparían la cámara. */
  private blocks(u: Unit) {
    const s = this.shot;
    if (!s?.shooter || s.hitAt || u === s.shooter || this.time - s.born >= FIRE) return false;
    const eye = this.camera.position, f = V(Math.cos(u.yaw), 0, -Math.sin(u.yaw));
    for (let k = 0; k <= 1; k += 0.1) { const q = eye.clone().lerp(s.shooter.pos, k).sub(u.pos); if (Math.abs(q.dot(f)) < DIMS[u.id].half + 25 && Math.abs(q.x * f.z - q.z * f.x) < DIMS[u.id].beam + 30) return true; }
    return false;
  }
  private local(u: Unit, x: number, y: number, z: number) { return u.model.group.localToWorld(V(x, y, z)); }

  private shotCamera(dt: number): { pos: THREE.Vector3; look: THREE.Vector3; fov: number; key: string } {
    const s = this.shot!, t = this.time - s.born, u = s.shooter;
    if (u && t < FIRE && !s.hitAt) {
      u.model.group.updateMatrixWorld();
      const t2 = t / FIRE;
      if (s.guns) {
        const [a, b] = u.model.turrets, aim = -lerp(1.0, 1.28, smoothstep(t, 0, 0.7));
        for (const q of [a, b]) q.rotation.y = aim;
        const shots = [0.85, 0.95, 1.05, 1.32, 1.42, 1.52];
        while (s.fired < 6 && t > shots[s.fired]) {
          const q = s.fired < 3 ? a : b, z = [-3, 3, 0][s.fired % 3];
          const p = q.localToWorld(V(27, 3.6, z)), d = q.localToWorld(V(28, 3.7, z)).sub(p).normalize();
          this.fx.muzzle(p, d); if (s.fired % 3 !== 1) audio.gun();
          this.shake = 0.75; this.flash = 0.6; u.kick = 1.4; s.fired++;
        }
        return { key: `gun${s.e.id}`, pos: this.local(u, lerp(133, 124, t2), lerp(17, 21, t2), lerp(37, 45, t2)), look: this.local(u, 58, 17, 12), fov: 52 };
      }
      const p0 = this.local(u, u.model.silo.x, u.model.silo.y, u.model.silo.z), f = Math.max(0, t - 0.45), y = 4 + 11 * f + 46 * f * f;
      const m = this.missile, d = V(0, 1, 0).add(V(0, 0, -1).multiplyScalar(Math.max(0, f - 0.8) * 0.5)).normalize();
      if (f > 0) {
        if (!s.fired) { s.fired = 1; this.fx.launch(p0); audio.missile(); this.shake = 0.4; }
        const p = p0.clone().addScaledVector(d, y);
        m.visible = true; m.position.copy(p); m.quaternion.setFromUnitVectors(V(0, 1, 0), d);
        const n = Math.max(1, Math.round(dt * 90));
        for (let i = 0; i < n; i++) this.fx.trail(p.clone().addScaledVector(d, -3 - (i / n) * 3), d);
        this.fx.light.pos.copy(p); this.fx.light.power = 0.035;
      }
      const eye = this.local(u, u.model.silo.x + 74, 15, u.id === 3 ? 48 : 41), look = p0.clone().setY(p0.y + 8 + y * 0.55);
      return { key: `vls${s.e.id}`, pos: eye, look, fov: 56 };
    }
    // plano del blanco
    this.missile.visible = false;
    const start = u ? FIRE : 0, dur = u ? 0.95 : 1.5, k = (t - start) / dur;
    if (!s.hitAt) {
      if (!s.whistled) { s.whistled = true; audio.incoming(dur); this.fx.clear(); }
      if (k > 0.35 && k < 1) { const p = cellPos(s.e, s.e.board), a = (k - 0.35) / 0.65, dir = s.cam.pos.clone().sub(p).setY(0).normalize(), sideways = V(-dir.z, 0, dir.x); this.fx.shell(p.x + (sideways.x * 260 - dir.x * 120) * (1 - a), 4 + 250 * (1 - a) ** 1.2, p.z + (sideways.z * 260 - dir.z * 120) * (1 - a)); }
    }
    const drift = calm.matches ? 0 : Math.max(0, t - start), dir = s.cam.look.clone().sub(s.cam.pos).setY(0).normalize();
    const pos = s.cam.pos.clone().addScaledVector(dir, drift * 5).add(V(dir.z * drift * -5, drift * 1.2, dir.x * drift * 5));
    pos.y = Math.max(pos.y, waveHeight(pos.x, pos.z, this.time) + 7);
    return { key: `target${s.e.id}`, pos, look: s.cam.look.clone(), fov: s.e.sunk !== null ? 50 : 46 };
  }

  // ---------------------------------------------------------------- cámara
  private frameCamera(dt: number) {
    const { view, look, resuming } = useGame.getState(), phase = view?.phase ?? "home", cam = this.camera, W = innerWidth, H = innerHeight;
    let want: { pos: THREE.Vector3; look: THREE.Vector3; fov: number; key: string }, shift = 0, grid = 0, far = false;
    const slowT = calm.matches ? 0 : this.time;
    if (this.free) want = { ...this.free, fov: this.free.fov ?? 45, key: "free" };
    else if (this.shot) want = this.shotCamera(dt);
    else if (phase === "home" || phase === "lobby" || resuming) {
      const a = 0.62 + Math.sin(slowT * 0.035) * 0.34;
      want = { key: "port", pos: V(Math.cos(a) * 265, 15 + Math.sin(slowT * 0.08) * 4, Math.sin(a) * 215), look: V(22, 20, 0), fov: W < H ? 54 : 40 };
      shift = W < H * 1.1 ? H * 0.2 : 0;
    } else if (phase === "over" && useGame.getState().look === "foe") {
      // Epílogo sobre los restos de la última batalla
      const last = view!.lastShot!, side: Side = last.by === view!.seat ? "foe" : "me", u = this.units.find((q) => q.side === side && q.id === last.sunk), c = u ? u.pos : V(0, 0, ZONE[side]), a = 0.9 + slowT * 0.03;
      want = { key: "end" + side, pos: c.clone().add(V(Math.cos(a) * 300, 46, Math.sin(a) * 300)), look: c.clone().setY(24), fov: 52 };
    } else {
      const f = this.fit(phase === "over" ? 190 : 124), z = ZONE[look];
      want = { key: look + phase, pos: f.pos.clone().add(V(0, 0, z)), look: V(0, 0, z), fov: 30 };
      shift = f.shift; grid = 1; far = true;
    }
    const v = this.view, cut = v.key !== want.key;
    if (cut) { v.key = want.key; v.since = 0; }
    v.since += dt;
    if (far && !calm.matches) want.pos.y += Math.exp(-v.since * 3.2) * 260; // entra bajando
    cam.fov = want.fov; cam.near = far ? 200 : 1.5; cam.far = far ? 9000 : 26000;
    cam.position.copy(want.pos);
    cam.lookAt(want.look);
    if (!calm.matches && !far) { // pulso de operador de cámara y sacudida
      const t = this.time, n = (f: number, o: number) => Math.sin(t * f + o) + Math.sin(t * f * 1.73 + o * 2.1) * 0.6;
      cam.rotateX(n(0.9, 1) * 0.0016 + n(31, 4) * this.shake * 0.007); cam.rotateY(n(0.7, 2) * 0.0016 + n(27, 1) * this.shake * 0.007); cam.rotateZ(n(0.5, 3) * 0.003 + n(23, 7) * this.shake * 0.006);
    }
    this.shake *= Math.exp(-dt * 2.6); this.flash *= Math.exp(-dt * 7);
    if (shift) cam.setViewOffset(W, H, 0, shift, W, H); else cam.clearViewOffset();
    cam.aspect = W / H; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const zone: Side = this.shot ? (this.shot.shooter && this.time - this.shot.born < FIRE && !this.shot.hitAt ? "me" : this.shot.e.board) : this.view.key.startsWith("end") ? (this.view.key.slice(3) as Side) : phase === "home" || phase === "lobby" || resuming ? "me" : look;
    return { grid, far, zone: this.free ? (this.free.look.z < -4000 ? "foe" as Side : "me" as Side) : zone, focus: want.look };
  }
  /** Encuadre táctico: toda la cuadrícula entre los paneles. */
  private fit(bottom: number) {
    const W = innerWidth, H = innerHeight, top = 108, free = Math.max(H - top - bottom, 160), tilt = 0.3, dir = V(0, Math.cos(tilt), Math.sin(tilt));
    const cam = new THREE.PerspectiveCamera(30, W / H, 1, 1e5), corners = [[-354, -356], [308, -356], [-354, 308], [308, 308]].map(([x, z]) => V(x, 0, z));
    let lo = 300, hi = 9000, a = 0, b = 0;
    for (let i = 0; i < 22; i++) {
      const d = (lo + hi) / 2;
      cam.position.copy(dir).multiplyScalar(d); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
      const p = corners.map((c) => c.clone().project(cam));
      a = Math.min(...p.map((q) => q.y)); b = Math.max(...p.map((q) => q.y));
      if (p.every((q) => Math.abs(q.x) < 0.985) && ((b - a) / 2) * H < free) hi = d; else lo = d;
    }
    return { pos: dir.multiplyScalar(hi), shift: (0.5 - (a + b) / 4) * H - (top + free / 2) };
  }

  // ---------------------------------------------------------------- bucle
  update(elapsed: number) {
    // El primer fotograma puede llegar con una marca anterior al inicio del bucle: el tiempo nunca retrocede.
    const dt = Math.max(0, Math.min(elapsed, 0.05));
    this.time += dt;
    const s = useGame.getState();
    this.syncUnits(dt);
    this.direct();
    const { grid, far, zone, focus } = this.frameCamera(dt);
    this.poseUnits(dt, zone);
    this.fires(dt, zone, far);
    this.paintCells(zone);
    this.fx.update(dt, this.camera);

    const o = this.ocean.u, cam = this.camera;
    o.uCenter.value.set(far ? focus.x : cam.position.x, far ? focus.z : cam.position.z);
    o.uFar.value = far ? 1 : 0;
    this.scene.environmentIntensity = far ? 2.6 : 1; // la vista táctica prioriza distinguir los buques
    o.uFog.value = far ? 0 : FOG;
    o.uGrid.value = grid ? Math.min(1, this.view.since * 1.8) : 0;
    o.uBoard.value.set(0, ZONE[zone]);
    const aim = s.look === "foe" && !this.shot ? s.aim : null;
    this.aimSight(far ? aim : null, dt);
    this.ocean.update(this.time, dt);
    const l = this.fx.light;
    this.blast.position.copy(l.pos); this.blast.intensity = l.power * 90000;
    o.uFlashPos.value.copy(l.pos); o.uFlash.value.set(1, 0.42, 0.13).multiplyScalar(l.power * 1.6);
    this.labels.visible = far; this.labels.position.set(0, 0, ZONE[zone]);
    (this.labels.material as THREE.MeshBasicMaterial).opacity = o.uGrid.value;
    (this.scene.fog as THREE.FogExp2).density = far ? 0 : FOG * 0.55;

    const area = far ? 460 : 300, c = this.sun.shadow.camera;
    if (c.right !== area) { c.left = c.bottom = -area; c.right = c.top = area; c.updateProjectionMatrix(); }
    this.sun.target.position.set(focus.x, 0, focus.z);
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 1200);
    this.grade.uniforms.uTime.value = this.time; this.grade.uniforms.uFlash.value = this.flash;
    this.composer.render(dt);
  }

  private aimSight(aim: Cell | null, dt: number) {
    const m = this.sight, o = this.ocean.u;
    if (aim && (!m.at || !sameCell(aim, m.at))) {
      if (!m.at) { m.x = aim.x; m.y = aim.y; m.lock = 0; } else m.lock = Math.min(m.lock, 0.62);
      audio.lock();
      this.tag.textContent = cellName(aim);
    }
    m.at = aim;
    if (aim) { const k = calm.matches ? 1e3 : 16; m.x = damp(m.x, aim.x, k, dt); m.y = damp(m.y, aim.y, k, dt); m.lock = damp(m.lock, 1, calm.matches ? 1e3 : 9, dt); }
    m.on = damp(m.on, aim ? 1 : 0, 14, dt);
    o.uAim.value.set(m.x, m.y, m.on, m.lock);
    o.uSpin.value = calm.matches ? 0 : this.time * 0.45;
    // La coordenada va fuera de la mira para que el dedo no la tape.
    this.tag.hidden = !aim;
    if (aim) {
      const at = (dy: number) => V((m.x - 4.5) * CELL, 0, (m.y + dy - 4.5) * CELL + ZONE.foe).project(this.camera), p = at(aim.y > 1 ? -1.55 : 1.55);
      this.tag.style.transform = `translate(${((p.x + 1) / 2) * innerWidth}px,${((1 - p.y) / 2) * innerHeight}px) translate(-50%,-50%)`;
    }
  }

  // ---------------------------------------------------------------- entrada táctil
  private cellAt(e: PointerEvent, side: Side): Cell {
    const ray = new THREE.Raycaster(), cam = this.camera;
    ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2), cam);
    const p = ray.ray.intersectPlane(new THREE.Plane(V(0, 1, 0), 0), V()) ?? V(1e6);
    return { x: Math.floor(p.x / CELL + 5), y: Math.floor((p.z - ZONE[side]) / CELL + 5) };
  }
  private bindInput() {
    const el = this.canvas, get = useGame.getState;
    const aim = (e: PointerEvent) => {
      const s = get(), c = this.cellAt(e, "foe");
      if (s.view?.phase === "playing" && s.look === "foe" && !s.busy && s.view.turn === s.view.seat && isCell(c) && !s.view.foe!.received.some((r) => sameCell(r, c))) useGame.setState({ aim: c });
    };
    el.addEventListener("pointerdown", (e) => {
      if (this.shot) return skip();
      const { view, draft } = get();
      if (view?.phase === "placing" && !view.me.ready) {
        const c = this.cellAt(e, "me"), ship = shipAt(draft, c);
        if (ship) { el.setPointerCapture(e.pointerId); this.held = { ship, dx: c.x - ship.x, dy: c.y - ship.y, moved: false }; }
      } else aim(e);
    });
    el.addEventListener("pointermove", (e) => {
      if (this.held) { const h = this.held, c = this.cellAt(e, "me"), next = clamp({ ...h.ship, x: c.x - h.dx, y: c.y - h.dy }); if (!sameCell(next, h.ship)) this.held = { ...h, ship: next, moved: true }; }
      else if (e.buttons) aim(e);
    });
    const drop = (ok: boolean) => {
      const h = this.held;
      this.held = null;
      if (!h || !ok) return;
      const { draft } = get(), put = (s: Ship) => useGame.setState({ draft: draft.map((o) => (o.id === s.id ? s : o)) });
      if (h.moved) { if (fits(h.ship, draft)) put(h.ship); }
      else { const t = turn(h.ship, draft); if (t) put(t); else notify("No cabe girado ahí. Muévelo primero."); }
    };
    el.addEventListener("pointerup", () => drop(true));
    el.addEventListener("pointercancel", () => drop(false));
  }
}
