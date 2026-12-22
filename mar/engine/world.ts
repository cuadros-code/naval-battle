import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { type Cell, type Ship, FLEET, SIZE, canMove, cellNames, fits, intact, isCell, sameCell, shipCells } from "../../shared/rules.ts";
import { SHIPS, tr } from "../../src/i18n.ts";
import { clamp, shipAt, turn } from "../../src/placement.ts";
import { type Effect, type Side, fire, notify, skip, stage, useGame } from "../../src/store.ts";
import { aiming, enterBridge, isUsed, nearestTarget, targets, canHit, leaveBridge, useBridge } from "../bridge.ts";
import { audio } from "./audio.ts";
import { createBomber } from "./bomber.ts";
import { END, type Plan, type Weapon, cameraAt, createWeapons, flightTime, legAt, plan, pointAt } from "./flight.ts";
import { type Fx, createFx } from "./fx.ts";
import { MAX_SHIPS, SWELL, createOcean, waveHeight } from "./ocean.ts";
import { DESK, ROOM_AT, ROOM_KIND, createRooms } from "./room.ts";
import { DIMS, type ShipModel, createShipyard, fighter } from "./ships.ts";
import { type Life, createLife } from "./life.ts";
import { showFlight } from "./telemetry.ts";
import { type Mood, MOODS, SUN, SUN_COLOR, WET, moodOf } from "./mood.ts";
import { createSky } from "./sky.ts";
import { createDebris, createGhost, createRain } from "./weather.ts";
import { noiseTexture, puffTexture, seaTexture } from "./textures.ts";

export const CELL = 60;
const ZONE = { me: 0, foe: -9000 };
const { damp, lerp, smoothstep } = THREE.MathUtils;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const cellPos = (c: Cell, side: Side) => V((c.x - 4.5) * CELL, 0, (c.y - 4.5) * CELL + ZONE[side]);
/** Segundos que se ve la salida del disparo desde la sala de mando y total hasta cortar al blanco. */
/** Momentos del disparo en segundos: salida de la sala, fin del lanzamiento, salvas y duración de la llegada. */
const PACE = {
  film: { inside: 1.45, fire: 2.7, aimed: 0.7, wait: 0.55, cut: 0.2, shots: [0.8, 0.88, 0.96, 1.85, 1.95, 2.05] },
  brief: { inside: 0.5, fire: 1.4, aimed: 0.45, wait: 0.15, cut: 0.03, shots: [0.6, 0.66, 0.72, 0.98, 1.04, 1.1] },
}, /** Ataque del B-2: sala, y final del paso, de la suelta, de la caída y del impacto, contados desde que se sale de la sala. */
STRIKE = { inside: 0.5, film: [2, 3.7, 4.9, 5.6], brief: [1.15, 2.1, 2.1, 2.75] }, ARRIVAL = { own: END, foe: 1.2 };
/** Inclinación de la cámara (rad desde la vertical) al desplegar y al apuntar. */
/** Inclinación del tablero. En vertical casi cenital: las casillas salen cuadradas y más fáciles de tocar. */
const TILT = { deploy: 0.82, aim: 0.56 }, UPRIGHT = 0.36;
const LENS = 34;
const clampTo = THREE.MathUtils.clamp;
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Formación de la portada. */
const FORMATION = [[-150, -560, 0.12], [0, 0, 0.05], [-210, -210, 0.08], [150, 135, 0.02], [250, -250, 0.1]];

const WEAPON = tr(["Deck missile", "406 mm guns", "Vertical missile", "Submarine missile", "Vertical missile"], ["Misil de cubierta", "Cañones de 406 mm", "Misil vertical", "Misil submarino", "Misil vertical"]);

/** Casillas que golpea un disparo y su centro, que en la bomba cae entre dos. */
const cellsOf = (e: Effect): Cell[] => e.nuke?.cells ?? [e];
const middle = (c: Cell[]): Cell => ({ x: (c[0].x + c[c.length - 1].x) / 2, y: (c[0].y + c[c.length - 1].y) / 2 });
const sinks = (e: Effect | undefined, id: number) => !!e && (e.nuke ? e.nuke.sunk.includes(id) : e.sunk === id);

interface Unit { id: number; side: Side; model: ShipModel; shown: boolean; sink: number; pos: THREE.Vector3; yaw: number; kick: number; hits: number; port: boolean; dip: number }

const gradePass = {
  uniforms: { tDiffuse: { value: null }, uFade: { value: 1 }, uIr: { value: 0 }, uTime: { value: 0 }, uFlash: { value: 0 }, uAspect: { value: 1 }, uExposure: { value: 1.45 }, uTint: { value: new THREE.Vector3(1, 1, 1) }, uSunS: { value: new THREE.Vector3() }, uBlastS: { value: new THREE.Vector4() }, uShockS: { value: 0 }, uDrops: { value: 0 }, uBolt: { value: 0 } },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }",
  fragmentShader: /* glsl */ `
  uniform sampler2D tDiffuse; uniform float uTime,uFlash,uAspect,uFade,uIr,uExposure,uShockS,uDrops,uBolt; uniform vec3 uTint,uSunS; uniform vec4 uBlastS; varying vec2 vUv;
  vec3 aces(vec3 v){ v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v;
    v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
    return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
  float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  void main(){
    vec2 asp=vec2(uAspect,1.), uv=vUv; float gl=0.;
    if(uBlastS.w>.004||uShockS>.004){ // onda de choque y aire caliente alrededor de la explosión
      vec2 b=(uv-uBlastS.xy)*asp; float d=length(b);
      uv-=b/(d+1e-4)/asp*smoothstep(.045,0.,abs(d-uBlastS.z))*uShockS*.022;
      float hot=smoothstep(.26,.03,length((b-vec2(0.,.10))*vec2(1.5,.85)))*uBlastS.w;
      uv+=vec2(sin(vUv.y*95.-uTime*15.)+sin(vUv.y*41.-uTime*9.+vUv.x*30.),cos(vUv.x*70.+uTime*8.))*.0015*hot; }
    if(uDrops>.01) for(int i=0;i<2;i++){ // gotas en el objetivo
      float n=i==0?5.:11.; vec2 g=vUv*asp*n+float(i)*3.7, id=floor(g), f=fract(g)-.5; float k=h(id+17.), q=h(id+41.);
      vec2 o=f-(vec2(k,q)-.5)*.55; o.y*=.82; float rr=mix(.05,.15,h(id+5.)), m=smoothstep(rr,rr*.45,length(o))*step(1.-uDrops*.42,h(id+29.));
      uv-=o/asp/n*m*1.1; gl+=m*smoothstep(.2,.9,dot(o/rr,vec2(-.5,.75)))*.035; }
    vec2 c=(vUv-.5)*vec2(min(uAspect,1.)*1.2,1.); float r=dot(c,c);
    vec2 ca=(vUv-.5)*r*.006;
    vec3 col=vec3(texture2D(tDiffuse,uv-ca).r,texture2D(tDiffuse,uv).g,texture2D(tDiffuse,uv+ca).b);
    if(uSunS.z>.004){ // rayos: solo suman lo que brilla en pantalla, así que un buque los tapa
      vec2 st=(uSunS.xy-vUv)/14., p=vUv+st*h(gl_FragCoord.xy+floor(fract(uTime)*60.)); vec3 ray=vec3(0.); float w=1.;
      for(int i=0;i<14;i++){ ray+=min(max(texture2D(tDiffuse,clamp(p,.001,.999)).rgb-1.5,0.),3.)*w; w*=.90; p+=st; }
      col+=ray*uSunS.z*.026;
      vec3 core=texture2D(tDiffuse,clamp(uSunS.xy,.001,.999)).rgb; float vis=smoothstep(3.,9.,core.g)*uSunS.z; // destellos internos de la lente
      if(vis>.004) for(int i=0;i<4;i++){ float t=float(i)*.42+.55, sz=.035+.03*float(i%3); vec2 q=(vUv-mix(uSunS.xy,vec2(.5),t*1.35))*asp; float d=length(q);
        col+=mix(vec3(1.,.55,.25),vec3(.35,.8,.7),float(i)/3.)*(smoothstep(sz,sz*.86,d)*.35+smoothstep(sz*.12,0.,abs(d-sz*.92))*.5)*vis*.06; } }
    col=max(col+gl,vec3(0.));
    col*=uExposure*uTint*(1.+uFlash*.35+uBolt*.9)*(1.-r*.75);
    col=aces(col);
    float l=dot(col,vec3(.2126,.7152,.0722));
    col=mix(vec3(l),col,1.06); col=mix(col,col*vec3(.90,1.0,1.09)+vec3(0.,.004,.010),smoothstep(.45,0.,l)); // sombras frías
    col=pow(max(col,vec3(0.)),vec3(1./2.2));
    if(uIr>.5){ // sensor infrarrojo: monocromo, contraste alto, líneas y grano
      float t=dot(col,vec3(.45,.4,.15)); t=smoothstep(.10,.92,t); t*=.90+.10*sin(gl_FragCoord.y*1.6);
      t+=(h(gl_FragCoord.xy*.5+floor(uTime*24.)*31.)-.5)*.10; t*=1.-r*.55; col=vec3(.93,1.,.95)*t; }
    col+=(h(gl_FragCoord.xy+floor(fract(uTime)*60.)*17.)-.5)*.028;
    gl_FragColor=vec4(col*uFade,1.);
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
  private weapons!: ReturnType<typeof createWeapons>;
  private life!: Life;
  private bomber!: ReturnType<typeof createBomber>;
  private infrared = false;
  private film = false;
  private seen = new Set<string>();
  private sky!: Awaited<ReturnType<typeof createSky>>;
  private mood = MOODS[0];
  /** Fundido mientras se cambia de ambiente: 1 = imagen visible. */
  private veil = 1;
  private painting = false;
  private rain = createRain();
  private debris = createDebris();
  private ghost = createGhost();
  private fill = new THREE.HemisphereLight(0xd8ecff, 0x2c4654, 0);
  private bolt = { next: 6, power: 0 };
  private drops = 0;
  private boom: { at: THREE.Vector3; t: number; k: number } | null = null;
  /** Detalle: 0 completo; 1 sin lente, lluvia ni calor. Baja antes que la resolución. */
  private tier = 0;
  private tap: { x: number; y: number; again: boolean; moved: boolean } | null = null;
  private shot: { e: Effect; born: number; fired: number; shooter: Unit | null; guns: boolean; cam: { pos: THREE.Vector3; look: THREE.Vector3 }; whistled: boolean; hitAt: number; inside: boolean; plan: Plan; leg: number; fired2: number; film: boolean } | null = null;
  private rooms!: ReturnType<typeof createRooms>;
  /** Buque desde el que se dispara mientras el jugador está en su sala de mando. */
  private post: { unit: Unit; target: Cell; cells: Cell[]; pressed: number; since: number } | null = null;
  private beam!: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** Giro, inclinación y acercamiento que el jugador añade al encuadre táctico. */
  private orbit = { yaw: 0, tilt: 0, zoom: 1, wyaw: 0, wtilt: 0, wzoom: 1 };
  private fingers = new Map<number, { x: number; y: number }>();
  private shake = 0;
  private flash = 0;
  private held: { ship: Ship; dx: number; dy: number; moved: boolean } | null = null;
  private view = { key: "", pos: V(), look: V(), fov: 50, shift: 0, since: 0, first: true };
  private ratio = Math.min(devicePixelRatio, 1.75);
  private slow = 0;
  private cellKey = "";
  /** Mira: posición suavizada, opacidad y cierre sobre el blanco. */
  private sight = { at: null as Cell | null, x: 0, y: 0, on: 0, lock: 0, w: 0, h: 0, nuke: 0 };
  private tag = document.getElementById("tag")!;

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, powerPreference: "high-performance", antialias: false });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  async load(progress: (k: number) => void) {
    const step = async (k: number) => { progress(k); await new Promise((r) => setTimeout(r, 20)); };
    await step(0.05);
    this.mood = moodOf(new URLSearchParams(location.search).get("sala"));
    const sky = this.sky = await createSky(this.renderer, this.mood);
    await step(0.35);
    const noise = noiseTexture(), sea = seaTexture();
    await step(0.55);
    const { scene } = this;
    scene.environment = sky.environment;
    scene.environmentIntensity = 1.0;
    scene.fog = new THREE.FogExp2(0, 0);
    this.ocean = createOcean(sky.cube, sea, noise);
    this.fx = createFx(puffTexture(), this.mood.fog);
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
      this.units.push({ id, side, model, shown: false, sink: 0, pos: V(), yaw: 0, kick: 0, hits: 0, port: true, dip: 0 });
      await step(0.65 + 0.03 * this.units.length);
    }
    this.labels = this.makeLabels();
    this.weapons = createWeapons(sky.environment);
    this.bomber = createBomber(sky.environment); this.life = createLife(fighter(false));
    this.beam = this.makeBeam();
    scene.add(this.labels, this.weapons.group, this.bomber.group, this.life.group, this.beam, this.rain.mesh, this.debris.mesh, this.ghost, this.fill);
    this.rooms = createRooms(noise, sky.environment);
    for (const g of Object.values(this.rooms.rooms)) scene.add(g);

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
    stage.timing = (e) => {
      const own = e.board === "foe", film = this.film = useBridge.getState().film && !calm.matches; // el disparo conserva la versión con la que empezó
      const nuke = e.nuke ? (film ? 5600 : e.nuke.sunk.length ? 5000 : 4400) : 0; // tiempo para ver crecer el hongo
      if (e.nuke) return { pan: 60, fly: ((own ? STRIKE.inside : 0) + STRIKE[film ? "film" : "brief"][3]) * 1000, hold: nuke };
      return film
        ? { pan: 60, fly: (own ? PACE.film.fire + flightTime("missile") : flightTime("inbound")) * 1000, hold: e.sunk !== null ? 4600 : e.hit ? 2500 : 2100 }
        : { pan: 60, fly: (own ? PACE.brief.fire + ARRIVAL.own : ARRIVAL.foe) * 1000, hold: e.sunk !== null ? 3200 : e.hit ? 1800 : 1200 };
    };
    Object.assign(stage.sounds, { throw() {}, miss: audio.splash, hit: audio.explosion, sunk: audio.sunk, win: audio.win, lose: audio.lose, turn: audio.turn });
    this.applyMood();
    this.syncUnits(0, true);
    // Compila todos los materiales antes del primer plano.
    for (const u of this.units) u.model.group.visible = true;
    for (const w of [this.weapons.rocket, ...this.weapons.salvo]) w.visible = true;
    this.rain.mesh.visible = this.ghost.visible = this.bomber.group.visible = this.life.group.visible = true;
    for (const kind of ["classic", "modern", "sub"] as const) { this.rooms.update(kind, { target: "A1", vessel: "", weapon: "", left: null, shots: [], aim: null, state: "ready" }, 0, 0, 0); this.renderer.compile(scene, this.camera); this.composer.render(0); }
    this.rooms.update(null, null, 0, 0, 0); this.weapons.hide(); this.rain.mesh.visible = this.ghost.visible = this.bomber.group.visible = this.life.group.visible = false;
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
  }
  /** Baja la resolución si el celular no mantiene la fluidez. */
  private pace(dt: number) {
    if (dt > 0.4 || document.hidden) return;
    this.fps = lerp(this.fps, 1 / Math.max(dt, 0.001), 0.04);
    this.slow = this.fps < 34 ? this.slow + dt : 0;
    if (this.slow > 1.2 && !this.tier) { this.tier = 1; this.slow = 0; this.fps = 45; return; }
    if (this.slow > 1.5 && this.ratio > 0.8) { this.ratio = Math.max(0.8, this.ratio * 0.82); this.slow = 0; this.fps = 45; this.resize(); }
  }

  /** Pasa el ambiente a todas las luces y materiales. */
  private applyMood() {
    const m = this.mood, o = this.ocean.u;
    SUN.set(...m.sun).normalize(); SUN_COLOR.setRGB(...m.light);
    this.sun.color.copy(SUN_COLOR); WET.value = m.rain;
    (this.scene.fog as THREE.FogExp2).color.set(m.haze);
    o.uDeep.value.set(...m.deep); o.uTac.value.set(...m.board); o.uBody.value = m.body; o.uRain.value = m.rain;
    this.grade.uniforms.uTint.value.set(...m.tint); this.fx.setMood(m); audio.weather(m.rain);
  }
  /** Cambia el cielo bajo un fundido, sin tocar un disparo en curso. */
  private async changeMood(m: Mood) {
    this.painting = true;
    await new Promise((r) => setTimeout(r, calm.matches ? 0 : 260));
    this.mood = m;
    await this.sky.paint(m, (now, old) => {
      this.scene.environment = now;
      this.scene.traverse((q) => { const mat = (q as THREE.Mesh).material; for (const k of Array.isArray(mat) ? mat : [mat]) if (k && (k as THREE.MeshStandardMaterial).envMap === old) (k as THREE.MeshStandardMaterial).envMap = now; });
    });
    this.applyMood(); this.painting = false;
  }
  /** Lluvia, relámpagos, gotas, onda de choque y sol en pantalla. */
  private atmosphere(dt: number, far: boolean) {
    const m = this.mood, g = this.grade.uniforms, o = this.ocean.u, cam = this.camera, rich = !this.tier, live = !far && !this.post;
    const { view } = useGame.getState(), want = view ? moodOf(view.code, view.round ?? 0) : m; // un servidor anterior no envía la ronda
    if (want !== m && !this.painting && !this.shot) void this.changeMood(want);
    this.veil = calm.matches ? (this.painting ? 0 : 1) : Math.min(1, Math.max(0, this.veil + (this.painting ? -dt * 5 : dt * 2.5)));
    const b = this.bolt; b.power *= Math.exp(-dt * 5);
    if (m.rain && !calm.matches && (b.next -= dt) < 0) { b.next = 9 + Math.random() * 11; b.power = 0.55 + Math.random() * 0.35; const a = Math.random() * 6.28; this.sky.bolt.set(Math.cos(a), 0.25, Math.sin(a), 0).normalize(); audio.thunder(1.2 + Math.random() * 2.5); }
    if (!m.rain) b.power = 0;
    this.sky.bolt.w = b.power * 2.2; o.uBolt.value = far ? 0 : b.power; g.uBolt.value = live ? b.power * 0.35 : 0;
    this.rain.mesh.visible = m.rain > 0 && !far && rich && !this.infrared;
    if (this.rain.mesh.visible) { this.rain.u.uTime.value = this.time % 1000; this.rain.u.uCam.value.copy(cam.position); }
    this.drops = Math.max(this.drops * Math.exp(-dt * 0.55), m.rain * 0.55);
    g.uDrops.value = live && rich && !calm.matches && !this.infrared && this.shot ? this.drops : 0;
    const q = V();
    const e = this.boom, age = e ? this.time - e.t : 9;
    if (e && age < 6) {
      o.uShock.value.set(e.at.x, e.at.z, 14 + age * 135, Math.exp(-age * 2.4) * e.k);
      q.copy(e.at).setY(12).project(cam); const seen = live && rich && q.z < 1 && !this.infrared;
      g.uBlastS.value.set((q.x + 1) / 2, (q.y + 1) / 2, age * 0.85, seen && !calm.matches ? Math.exp(-age * 0.5) * e.k : 0); g.uShockS.value = seen && !calm.matches ? Math.exp(-age * 4) * e.k : 0;
    } else { o.uShock.value.w = 0; g.uBlastS.value.w = 0; g.uShockS.value = 0; }
    q.copy(cam.position).addScaledVector(SUN, 5000).project(cam);
    const edge = Math.max(Math.abs(q.x), Math.abs(q.y));
    g.uSunS.value.set((q.x + 1) / 2, (q.y + 1) / 2, live && rich && !this.infrared && m.disc > 10 && q.z < 1 ? 1 - smoothstep(edge, 0.9, 1.35) : 0);
    g.uExposure.value = far || this.post ? 1.45 : m.exposure;
    this.fill.intensity = far ? m.fill : this.view.key.startsWith("b2") ? 1.6 : 0; // luz rebotada del mar en la panza del bombardero
  }

  /** Haz vertical que marca el blanco en tres dimensiones. */
  private makeBeam() {
    const g = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0);
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uNuke: { value: 0 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
      fragmentShader: "uniform float uOn,uTime,uNuke; varying vec2 vUv; void main(){ float f=1.-vUv.y; float ring=smoothstep(.06,0.,abs(fract(vUv.y*3.-uTime*.7)-.5)); gl_FragColor=vec4(mix(vec3(.16,.75,.42),vec3(1.1,.55,.08),uNuke)*(f*f*.55+ring*f*.5)*uOn,1.); }" });
    const b = new THREE.Mesh(g, m); b.scale.set(CELL * 0.42, 150, CELL * 0.42); b.renderOrder = 8; b.visible = false; b.frustumCulled = false;
    return b;
  }
  private makeLabels() {
    const c = document.createElement("canvas"); c.width = c.height = 1200;
    const g = c.getContext("2d")!;
    g.shadowColor = "rgba(0,12,20,.9)"; g.shadowBlur = 14; g.font = "700 60px 'Barlow Condensed'"; g.fillStyle = "#f2f8f9"; g.textAlign = "center"; g.textBaseline = "middle";
    for (let i = 0; i < SIZE; i++) { g.fillText("ABCDEFGHIJ"[i], 150 + i * 100, 64); g.fillText(String(i + 1), 58, 152 + i * 100); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(12 * CELL, 12 * CELL).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    m.renderOrder = 9;
    return m;
  }

  // ---------------------------------------------------------------- estado del juego → escena
  private syncUnits(dt: number, snap = false) {
    const { view, draft, moveTo } = useGame.getState(), phase = view?.phase ?? "lobby", port = phase === "lobby";
    for (const u of this.units) {
      const data = view?.[u.side];
      const list = u.side === "me" && !data?.ships.length ? draft : data?.ships ?? [];
      let ship = list.find((s) => s.id === u.id);
      if (u.side === "me" && moveTo?.id === u.id) ship = moveTo;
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
      if (sunk) u.sink = snap || (!was && !sinks(this.shot?.e, u.id)) ? 1 : Math.min(1, u.sink + dt / 13); else u.sink = 0;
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
      group.rotation.set(((port - star) / 48) * -0.35 + Math.sin(this.time * 0.55 + u.id) * 0.008 + dir * k * 0.4 + Math.sin(this.time * 5) * u.kick * 0.012, u.yaw, ((bow - aft) / (d.half * 1.6)) * 0.5 + dir * k * 0.075);
      const near = !this.view.key.startsWith(u.side) && u.pos.distanceToSquared(this.camera.position) < 620 ** 2, rise = bow - y;
      if (near && !this.post && u.id !== 3 && !u.sink && rise > 1.5 && u.dip <= 1.5 && Math.random() < 0.8) this.fx.bow(V(u.pos.x + c * d.half * 0.95, 1, u.pos.z - s * d.half * 0.95), V(c, 0, -s), Math.min(1.5, rise / 2.2));
      u.dip = rise;
      if (near && u.sink > 0 && u.sink < 0.9 && Math.random() < dt * 14) { const a = (Math.random() * 1.7 - 0.85) * d.half, w = (Math.random() < 0.5 ? 1 : -1) * d.beam * 0.6; this.fx.boil(u.pos.x + a * c + w * s, u.pos.z - a * s + w * c); }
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
    const ships = own ? (data?.ships.length ? this.fleet() : s.draft) : [], shots = data?.received ?? [], moving = own && s.moving;
    const all = this.held ? ships.map((q) => (q.id === this.held!.ship.id ? this.held!.ship : q)) : ships;
    const key = JSON.stringify([look, shots.length, all, v?.phase, moving]);
    if (key === this.cellKey) return;
    this.cellKey = key;
    this.ocean.setCells((x, y) => {
      const shot = data?.received.find((r) => r.x === x && r.y === y);
      const on = all.find((q) => shipCells(q).some((c) => c.x === x && c.y === y));
      if (moving && on && !data!.ships.some((q) => q.id === on.id && sameCell(q, on) && q.h === on.h) && !canMove(on, data!.ships, shots)) return 4;
      if (shot) return shot.hit ? 2 : 1;
      return !on ? 0 : placing && !fits(on, all) ? 4 : moving && intact(on, shots) ? 5 : 3;
    });
  }

  /** Flota propia con el cambio de puesto que se está eligiendo. */
  private fleet(): Ship[] { const { view, moveTo } = useGame.getState(); return (view?.me.ships ?? []).map((q) => (q.id === moveTo?.id ? moveTo : q)); }
  /** Cazas, helicóptero, gaviotas y señales de luz, solo alrededor de la flota propia y nunca en el tablero. */
  private bustle(zone: Side, far: boolean) {
    const key = this.view.key, s = this.shot, fired = s ? !!s.shooter && !s.hitAt && this.time - s.born < this.beat(s).fire && !s.e.nuke : true;
    if (zone !== "me" || far || this.tier || !fired || key.startsWith("end")) return this.life.hide();
    const own = this.units.filter((u) => u.side === "me" && u.shown), afloat = own.filter((u) => !u.sink), c = V(), ship = afloat.find((u) => u.id === 0);
    if (!own.length) return this.life.hide();
    for (const u of own) c.add(u.pos); c.divideScalar(own.length);
    const m = this.mood, night = m.stars > 0, lum = night ? 0.16 : m.rain ? 0.4 : 0.85, light = SUN_COLOR.clone().lerp(new THREE.Color(1, 1, 1), 0.6).multiplyScalar(lum);
    if (this.life.update(this.time, c, ship ? { pos: ship.pos, yaw: ship.yaw, y: ship.model.group.position.y + DIMS[0].hull } : null, m.rain > 0, calm.matches, light, this.camera.position) && !this.shot) audio.jet();
    if (calm.matches) return;
    const talk = afloat.filter((u) => u.id !== 3), who = talk[Math.floor(this.time / 7) % Math.max(1, talk.length)], beat = this.time % 7; // un buque habla y luego contesta otro
    if (who && beat < 4.5 && "1011101000101110001010".charCodeAt(Math.floor(beat / 0.2)) === 49 && who !== this.post?.unit) {
      const x = DIMS[who.id].half * 0.12, y = DIMS[who.id].hull + DIMS[who.id].tower * 0.42, p = this.local(who, x, y, DIMS[who.id].beam * 0.7);
      this.fx.flash(p.x, p.y, p.z, night ? 15 : 8, night ? 5 : 3.5, 0.05);
    }
  }

  // ---------------------------------------------------------------- secuencia de disparo
  private direct() {
    const { flying, impact, busy } = useGame.getState();
    if (flying && this.shot?.e.id !== flying.id) {
      const own = flying.board === "foe", shooter = own ? this.post?.unit ?? this.gunner() : null;
      this.fx.clear();
      const to = cellPos(middle(cellsOf(flying)), flying.board), from = shooter ? shooter.pos.clone() : V(to.x * 0.4, 0, ZONE.foe + 200), weapon: Weapon = !own ? "inbound" : shooter?.id === 1 ? "shell" : "missile";
      this.shot = {
        e: flying, born: this.time, fired: 0, guns: shooter?.id === 1, whistled: false, hitAt: 0, inside: own && !!this.post, plan: plan(weapon, from, to), leg: -1, fired2: 0, film: this.film,
        shooter,
        cam: this.pickCamera(to, flying, to.clone().sub(from).setY(0).normalize()),
      };
    }
    const s = this.shot;
    if (!s) return;
    if (!flying && !busy) { this.shot = null; this.boom = null; this.ghost.visible = false; this.weapons.hide(); this.bomber.hide(); for (const u of this.units) for (const t of u.model.turrets) t.rotation.y = t.userData.home; this.fx.clear(); return; }
    if (impact?.id === s.e.id && !s.hitAt) {
      s.hitAt = this.time;
      this.weapons.hide();
      const p = cellPos(middle(cellsOf(s.e)), s.e.board), own = this.units.find((u) => u.side === s.e.board && u.shown && this.covers(u, s.e));
      s.fired = 0; this.fx.clear();
      this.ocean.splash(p.x, p.z, s.e.hit ? 42 : 34);
      this.boom = { at: p.clone(), t: this.time, k: s.e.hit ? 1 : 0.35 }; this.drops = Math.max(this.drops, s.e.hit ? 0.2 : 0.6);
      if (s.e.nuke) {
        this.fx.nuke(p.x, p.z, calm.matches); this.ocean.splash(p.x, p.z, 120); audio.nuke();
        this.boom.k = 1.5; this.drops = Math.max(this.drops, 0.7); this.shake = 2.6; this.flash = calm.matches ? 1 : 14;
        for (const u of this.units) if (u.side === s.e.board && u.shown && cellsOf(s.e).some((c) => this.covers(u, c))) u.kick = 3;
      } else if (s.e.hit) {
        const y = own ? DIMS[own.id].hull : 4;
        this.fx.explosion(p.x, y, p.z, s.e.sunk !== null ? 1.25 : 1);
        this.shake = s.e.sunk !== null ? 1.6 : 1.1; this.flash = 1;
        if (own) own.kick = 2;
      } else { this.fx.splash(p.x, p.z); this.shake = 0.45; }
    }
    // casco entre el humo cuando se acierta a un buque que aún no se conoce
    { const g = this.ghost, age = s.hitAt ? this.time - s.hitAt : -1; g.visible = age >= 0 && age < 2.4 && !s.e.nuke && s.e.hit && s.e.board === "foe" && s.e.sunk === null && !this.units.some((u) => u.side === "foe" && u.shown && this.covers(u, s.e));
      if (g.visible) { const p = cellPos(s.e, "foe"), d = s.cam.pos.clone().sub(p); g.position.set(p.x, waveHeight(p.x, p.z, this.time) * 0.5, p.z); g.rotation.set(0, Math.atan2(d.x, d.z), 0); g.scale.setScalar(0.82); g.material.opacity = 0.62 * smoothstep(age, 0.02, 0.16) * (1 - smoothstep(age, 1.1, 2.3)); } }
    // la salva horquilla el blanco: los otros dos proyectiles caen al agua a los lados
    if (s.hitAt && s.guns && !s.e.nuke && s.fired2 < 2 && this.time - s.hitAt > 0.16 + s.fired2 * 0.2) { const k = s.fired2++ ? 1 : -1, q = s.plan.to.clone().addScaledVector(s.plan.H, k * 58).addScaledVector(s.plan.S, k * 34); this.fx.splash(q.x, q.z); this.ocean.splash(q.x, q.z, 30); this.shake = Math.max(this.shake, 0.5); audio.splash(); }
    // hundimiento: explosiones encadenadas a lo largo del casco
    if (s.hitAt && s.e.sunk !== null && !s.e.nuke) {
      const u = this.units.find((q) => q.side === s.e.board && q.id === s.e.sunk), n = Math.floor((this.time - s.hitAt) / (s.film ? 0.62 : 0.5));
      if (u && n > s.fired && n <= 4) { s.fired = n; const a = (n % 2 ? 1 : -1) * DIMS[u.id].half * (0.2 + n * 0.13); this.fx.explosion(u.pos.x + Math.cos(u.yaw) * a, DIMS[u.id].hull, u.pos.z - Math.sin(u.yaw) * a, 0.62); this.shake = 0.8; this.flash = 0.5; }
    }
  }
  /** Turnos rotatorios: cada disparo sale del siguiente buque propio que siga a flote. */
  private gunner(): Unit | null {
    const { view } = useGame.getState(), alive = [1, 3, 2, 0, 4].map((id) => this.units.find((u) => u.side === "me" && u.id === id)!).filter((u) => u.shown && !view?.me.sunk.includes(u.id));
    return alive.length ? alive[Math.floor((view?.lastShot?.id ?? 0) / 2) % alive.length] : null;
  }
  /** Entra o sale de la sala de mando según el turno, el blanco y el propio disparo. */
  private station() {
    const { view, aim, busy, look } = useGame.getState(), mine = view?.phase === "playing" && view.turn === view.seat && look === "foe";
    const next = this.gunner(); if (next && !this.post && useBridge.getState().vessel !== next.id) useBridge.setState({ vessel: next.id });
    const s = this.shot, open = useBridge.getState().inside;
    if (open && (!mine || (!aim && !busy) || s)) leaveBridge();
    if (this.post) {
      if (aim) { this.post.target = aim; this.post.cells = targets(aim); }
      if (!busy && !s) this.post.pressed = 0; // el servidor rechazó el disparo
      const stay = s ? !!s.shooter && !s.hitAt && this.time - s.born < this.beat(s).inside : (open && mine) || (busy && this.post.pressed);
      if (!stay) {
        this.post = null; useBridge.setState({ firing: false });
        if (!s) for (const u of this.units) for (const t of u.model.turrets) t.rotation.y = t.userData.home;
      }
    } else if (open && mine && aim && !busy && next) { this.post = { unit: next, target: aim, cells: targets(aim), pressed: 0, since: this.time }; useBridge.setState({ firing: true }); audio.station(); }
  }
  /** Pulsa el botón físico de la consola. */
  press() {
    const p = this.post, s = useGame.getState();
    if (!p || p.pressed || s.busy || !s.aim || this.time - p.since < 0.35) return;
    p.pressed = this.time; audio.press(); navigator.vibrate?.(35); void fire();
  }
  private roomCamera() {
    const { unit, since } = this.post!, at = ROOM_AT[unit.id], g = this.rooms.rooms[ROOM_KIND[unit.id]], tall = innerWidth < innerHeight, m = unit.model.group;
    m.updateMatrixWorld(); g.position.set(...at).applyMatrix4(m.matrixWorld); g.quaternion.copy(m.quaternion); g.updateMatrixWorld(true);
    const k = calm.matches ? 1 : 1 - Math.exp(-(this.time - since) * 13), eye = V(lerp(-1.75, -0.62, k), 1.74, 0), look = V(1.0, lerp(1.5, tall ? 1.16 : 1.08, k), 0);
    return { key: "room", pos: g.localToWorld(eye), look: g.localToWorld(look), fov: tall ? 68 : 60 };
  }
  private covers(u: Unit, c: Cell) {
    const ship = useGame.getState().view?.[u.side]?.ships.find((q) => q.id === u.id);
    return !!ship && shipCells(ship).some((q) => sameCell(q, c));
  }
  /** Elige el ángulo con mejor luz y sin otro buque delante. */
  private pickCamera(target: THREE.Vector3, e: Effect, H: THREE.Vector3) {
    const units = this.units.filter((u) => u.side === e.board && u.shown), hit = units.find((u) => this.covers(u, e));
    const dist = e.nuke ? (innerWidth < innerHeight ? 530 : 440) : e.sunk !== null ? 125 + DIMS[e.sunk].half * 1.15 : e.hit ? 150 : 165, height = e.nuke ? 34 : e.sunk !== null ? 30 : 15 + (e.id % 3) * 7;
    let best = { score: -1e9, pos: V() };
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2 + e.id, dir = V(Math.cos(a), 0, Math.sin(a)), pos = target.clone().addScaledVector(dir, dist).setY(height);
      const light = -(dir.x * SUN.x + dir.z * SUN.z) / Math.hypot(SUN.x, SUN.z);
      let score = -Math.abs(light - 0.45) * 1.4 - Math.abs(dir.dot(H) - 0.25) * 2.2; // de lado respecto a la llegada, para verla entrar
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
    return { pos: best.pos, look: target.clone().setY(e.nuke ? 108 : e.hit ? 26 : 30) };
  }

  /** Truco de cine: en el plano del disparo no se dibujan los buques que taparían la cámara. */
  private blocks(u: Unit) {
    const s = this.shot;
    if (this.post) return false;
    if (!s?.shooter || s.hitAt || u === s.shooter || this.time - s.born >= this.beat(s).fire) return false;
    const eye = this.camera.position, f = V(Math.cos(u.yaw), 0, -Math.sin(u.yaw));
    for (let k = 0; k <= 1; k += 0.1) { const q = eye.clone().lerp(s.shooter.pos, k).sub(u.pos); if (Math.abs(q.dot(f)) < DIMS[u.id].half + 25 && Math.abs(q.x * f.z - q.z * f.x) < DIMS[u.id].beam + 30) return true; }
    return false;
  }
  private beat(s: { film: boolean; e: Effect }) { return s.e.nuke ? { ...PACE.brief, inside: STRIKE.inside, fire: STRIKE.inside } : s.film ? PACE.film : PACE.brief; }
  private local(u: Unit, x: number, y: number, z: number) { return u.model.group.localToWorld(V(x, y, z)); }

  private shotCamera(dt: number): { pos: THREE.Vector3; look: THREE.Vector3; fov: number; key: string } {
    const s = this.shot!, t = this.time - s.born, u = s.shooter, { inside: INSIDE, fire: FIRE, aimed, wait, cut, shots } = this.beat(s);
    if (s.e.nuke) { const c = this.strike(s, t - (u ? STRIKE.inside : 0)); if (c) return c; }
    else if (u && t < FIRE && !s.hitAt) {
      u.model.group.updateMatrixWorld();
      const t2 = s.inside ? Math.max(0, (t - INSIDE) / (FIRE - INSIDE)) : t / FIRE;
      if (s.guns) {
        const [a, b] = u.model.turrets, aim = -lerp(s.inside ? 0.62 : 1.0, 1.28, smoothstep(t, 0, aimed));
        for (const q of [a, b]) q.rotation.y = aim;
        while (s.fired < 6 && t > shots[s.fired]) {
          const q = s.fired < 3 ? b : a, z = [-3, 3, 0][s.fired % 3];
          const p = q.localToWorld(V(27, 3.6, z)), d = q.localToWorld(V(28, 3.7, z)).sub(p).normalize();
          this.fx.muzzle(p, d); if (s.fired % 3 !== 1) audio.gun();
          this.shake = 0.75; this.flash = 0.6; u.kick = 1.4; s.fired++;
        }
        return { key: `gun${s.e.id}`, pos: this.local(u, lerp(133, 124, t2), lerp(17, 21, t2), lerp(37, 45, t2)), look: this.local(u, 58, 17, 12), fov: 52 };
      }
      const p0 = this.local(u, u.model.silo.x, u.model.silo.y, u.model.silo.z), out = s.inside && t >= INSIDE, f = Math.max(0, out ? t - INSIDE - cut : t - wait), y = 4 + 11 * f + 46 * f * f;
      const m = this.weapons.rocket, d = V(0, 1, 0).add(V(0, 0, -1).multiplyScalar(Math.max(0, f - 0.8) * 0.5)).normalize();
      if (out && s.fired < 2) { s.fired = 2; this.fx.clear(); m.visible = false; } // el plano exterior repite la salida desde el primer instante
      if (f > 0) {
        if (!s.fired) { s.fired = 1; this.fx.launch(p0); audio.missile(); this.shake = 0.4; }
        if (s.fired === 2) { s.fired = 3; this.fx.launch(p0); this.shake = 0.4; }
        const p = p0.clone().addScaledVector(d, y);
        this.weapons.place(s.plan, p, d, this.time, 1.15);
        const n = Math.max(1, Math.round(dt * 90));
        for (let i = 0; i < n; i++) this.fx.trail(p.clone().addScaledVector(d, -3 - (i / n) * 3), d);
        this.fx.light.pos.copy(p); this.fx.light.power = 0.035;
      }
      const eye = this.local(u, u.model.silo.x + 74, 15, u.id === 3 ? 48 : 41), look = p0.clone().setY(p0.y + 8 + y * 0.55);
      return { key: `vls${s.e.id}`, pos: eye, look, fov: 56 };
    }
    const start = u ? FIRE : 0;
    if (!s.hitAt && !s.e.nuke) { const c = this.flight(s, s.film ? t - start : flightTime(s.plan.weapon) - END + (t - start) * (END / (u ? ARRIVAL.own : ARRIVAL.foe)), dt); if (c) return c; }
    else { showFlight(null, "end", null, 0, null); this.infrared = false; }
    // plano del blanco
    const drift = calm.matches ? 0 : s.e.nuke ? Math.max(0, this.time - s.hitAt) : Math.max(0, t - start - (s.film ? flightTime(s.plan.weapon) - END : 0)), dir = s.cam.look.clone().sub(s.cam.pos).setY(0).normalize();
    const pos = s.cam.pos.clone().addScaledVector(dir, drift * 5).add(V(dir.z * drift * -5, drift * 1.2, dir.x * drift * 5));
    pos.y = Math.max(pos.y, waveHeight(pos.x, pos.z, this.time) + 7);
    return { key: `target${s.e.id}`, pos, look: s.cam.look.clone(), fov: s.e.sunk !== null ? 50 : 46 };
  }

  /** Ataque del B-2: paso, suelta de la bomba, caída y llegada. Devuelve la cámara hasta el impacto. */
  private strike(s: NonNullable<World["shot"]>, t: number) {
    const { H, S, to } = s.plan, [pass, drop, fall, hit] = STRIKE[s.film ? "film" : "brief"], tall = innerWidth < innerHeight, b = this.bomber, id = s.e.id;
    const turn = smoothstep(t, hit - 0.7, hit + 3), at = to.clone().addScaledVector(H, 170 * (t - hit) + 120).addScaledVector(S, turn * 90).setY(340 + turn * 30);
    b.fly(at, H, S, Math.sin(t * 1.3) * 0.05 + turn * 0.5, smoothstep(t, pass - 0.35, pass + 0.2) * (1 - turn));
    if (s.hitAt) { b.drop(null); if (t > hit + 4) b.hide(); return null; }
    showFlight(null, "end", null, 0, null);
    if (t < 0) { b.hide(); return null; }
    const leg = t < pass ? 0 : t < drop ? 1 : t < fall ? 2 : 3, step = (n: number, f: () => void) => { if (s.leg < n) { s.leg = n; f(); } };
    step(0, () => { this.fx.clear(); audio.bomber(drop); }); if (leg === 1 && t > pass + 0.3) step(1, () => audio.release()); if (leg > 1) step(2, () => audio.incoming(hit - drop));
    this.shake = Math.max(this.shake, leg === 3 ? 0.12 : 0.2);
    const rel = (f: number, y: number, r: number) => at.clone().addScaledVector(H, f).addScaledVector(S, r).add(V(0, y, 0)), far = tall ? 1.35 : 1;
    if (leg === 0) { // de frente y baja, sube hasta mostrar el ala completa sobre el mar
      b.drop(null); const k = smoothstep(t, 0, pass), a = lerp(0.42, 2.5, k), r = lerp(50, 58, k) * (tall ? 2.05 : 1);
      return { key: `b2a${id}`, pos: rel(Math.cos(a) * r, lerp(-7, 30, k) * (tall ? 1.7 : 1), Math.sin(a) * r), look: rel(lerp(2, -1, k), 0, 0), fov: tall ? 58 : 46 };
    }
    if (leg === 1) { // bajo la panza: se abre la bodega y cae la bomba
      const f = Math.max(0, t - pass - 0.3), y = -1.2 - 6 * f - 13 * f * f, p = rel(-0.1 - f * 2.5, y, 1.15);
      b.drop(p, H.clone().add(V(0, -f * 0.9, 0)), 1.35);
      return { key: `b2b${id}`, pos: rel(-15 * far, -13 * far, 12 * far), look: rel(0, -1, 1).lerp(p, lerp(0.4, 0.85, smoothstep(f, 0.3, 1.2))), fov: tall ? 60 : 50 };
    }
    if (leg === 2) { // cae tras la bomba, con el blanco al fondo
      const k = (t - drop) / (fall - drop), p = to.clone().addScaledVector(H, lerp(-150, -50, k)).setY(lerp(300, 130, k)), d = to.clone().sub(p).normalize();
      b.drop(p, d, 1.35);
      return { key: `b2c${id}`, pos: p.clone().addScaledVector(d, -6.5).addScaledVector(S, 1.6).add(V(0, 1.5, 0)), look: to.clone().lerp(p, 0.25), fov: tall ? 62 : 50 };
    }
    const k = Math.min(1, (t - fall) / (hit - fall)), p = to.clone().addScaledVector(H, -26 * (1 - k)).setY(lerp(300, 8, k ** 1.25)); // desde el agua, con el avión alejándose
    b.drop(p, to.clone().sub(p).add(V(0, -1, 0)), 5);
    this.fx.vapor(p, 3.5);
    return { key: `target${id}`, pos: s.cam.pos.clone().setY(Math.max(s.cam.pos.y, waveHeight(s.cam.pos.x, s.cam.pos.z, this.time) + 7)), look: s.cam.look.clone().lerp(p, 0.9 * (1 - k ** 3)), fov: 46 };
  }

  /** Vuelo del arma hasta el blanco: mueve el modelo, deja la estela y devuelve la cámara de cada tramo. */
  private flight(s: NonNullable<World["shot"]>, t: number, dt: number) {
    const p = s.plan, { leg, k, dur, index } = legAt(p.weapon, t), at = pointAt(p, leg, k, this.time), step = 0.02, v = pointAt(p, leg, k + step, this.time).sub(at).divideScalar(step * dur), speed = v.length(), dir = v.clone().normalize(), shell = p.weapon === "shell";
    if (s.leg !== index) {
      s.leg = index; s.fired2 = 0; this.fx.clear(); this.weapons.hide();
      if (leg === "end") audio.incoming(!s.film && p.weapon === "inbound" ? ARRIVAL.foe : dur); else if (leg === "seeker") audio.seeker(dur); else audio.cruise(dur, shell);
      if (leg === "defence") audio.ciws(dur);
    }
    const own = leg === "seeker" && !shell, tips = own ? [] : this.weapons.place(p, at, v, this.time, leg === "defence" || leg === "end" || leg === "seeker" ? (shell ? 5 : 2) : 1);
    // estela repartida a lo largo de lo recorrido en este fotograma
    const run = speed * dt, gap = shell ? 4 : 3.4, n = Math.min(24, Math.ceil(run / gap));
    for (const q of tips) for (let i = 0; i < n; i++) {
      const w = q.clone().addScaledVector(dir, -(shell ? 1.6 : 6) - (i / n) * run);
      this.fx.vapor(w, shell ? (leg === "climb" || leg === "skim" ? 0.5 : 2.4) : leg === "end" || leg === "defence" ? 3.6 : 2.2, shell ? 0 : 0.5);
      if (!shell && w.y < 16 && i % 2 === 0) this.fx.spray(w, dir);
    }
    if (!own) { if (leg === "seeker" || leg === "end" || leg === "defence") for (const q of tips) this.fx.flash(q.x - dir.x * 5, q.y, q.z - dir.z * 5, shell ? 6 : 12 + (leg === "defence" ? (1 - k) * 22 : 0), 7, 0.05); if (!shell) { this.fx.light.pos.copy(at).addScaledVector(dir, -8); this.fx.light.power = 0.012; } }
    this.shake = Math.max(this.shake, leg === "end" ? 0.12 : own ? 0.34 : leg === "defence" ? 0.3 : 0.2);
    this.infrared = leg === "seeker";
    if (leg === "end") { // panorámica que acompaña al arma hasta el impacto
      showFlight(s.film ? p : null, leg, at, speed, null);
      return { pos: s.cam.pos.clone().setY(Math.max(s.cam.pos.y, waveHeight(s.cam.pos.x, s.cam.pos.z, this.time) + 7)), look: s.cam.look.clone().lerp(at, 0.96 * (1 - k ** 4)), fov: s.e.sunk !== null ? 50 : 46, key: `target${s.e.id}` };
    }
    const cam = leg === "defence" ? this.defend(s, at, k, dt) : cameraAt(p, leg, k, at, this.time, innerWidth < innerHeight);
    let lock: { x: number; y: number; close: number } | null = null;
    if (leg === "seeker") { const c = this.camera, q = p.to.clone().setY(6).project(c); if (this.view.key === `${leg}${s.e.id}` && q.z < 1) lock = { x: ((q.x + 1) / 2) * innerWidth, y: ((1 - q.y) / 2) * innerHeight, close: k }; }
    showFlight(p, leg, at, speed, lock);
    return { ...cam, key: `${leg}${s.e.id}` };
  }
  /** Los buques propios a flote más cercanos abren fuego contra el misil que se acerca. */
  private defend(s: NonNullable<World["shot"]>, at: THREE.Vector3, k: number, dt: number) {
    const { view } = useGame.getState(), p = s.plan, near = this.units.filter((u) => u.side === "me" && u.shown && u.id !== 3 && !view?.me.sunk.includes(u.id)).sort((a, b) => a.pos.distanceTo(p.to) - b.pos.distanceTo(p.to)).slice(0, 2);
    // puesto de cámara sobre el buque que defiende: al costado si está atravesado, a su banda si apunta al misil
    const post = (u: Unit) => { const along = Math.abs(Math.cos(u.yaw) * p.H.x - Math.sin(u.yaw) * p.H.z), d = DIMS[u.id]; return { along, back: lerp(d.beam + 58, d.half + 30, along), side: lerp(d.half * 0.66, d.beam + 9, along) }; };
    near.forEach((u, i) => {
      const y = DIMS[u.id].hull + 6, w = post(u), gun = u.pos.clone().addScaledVector(p.H, -lerp(8, DIMS[u.id].half * 0.5, w.along)).addScaledVector(p.S, i ? 0 : w.side * 0.55 * (1 - w.along)).setY(y);
      if ((this.time * 1.05 + i * 0.4) % 1 < 0.66) for (let n = 0; n < Math.max(1, Math.round(dt * 95)); n++) {
        const far = at.distanceTo(gun), aim = at.clone().addScaledVector(p.H, far * 0.32).add(V((Math.random() - 0.5) * far * 0.035, (Math.random() - 0.35) * far * 0.03, 0));
        this.fx.tracer(gun, aim.sub(gun).normalize());
        if (Math.random() < 0.4) this.fx.plink(at.x + (Math.random() - 0.5) * 70, at.z + p.H.z * Math.random() * 90);
      }
    });
    const u = near[0], c = u?.pos ?? p.to;
    if (u && s.fired2 < 2 && k > 0.12 + s.fired2 * 0.36) { s.fired2++; for (const q of near) this.fx.flares(q.pos.clone().setY(DIMS[q.id].hull + 8), p.H.clone().negate()); }
    const w = u ? post(u) : { back: 60, side: 0 };
    return { pos: c.clone().addScaledVector(p.H, w.back).addScaledVector(p.S, w.side + k * 5).setY(u ? DIMS[u.id].hull + 15 : 22), look: at.clone().setY(at.y + 6), fov: innerWidth < innerHeight ? 54 : 40 };
  }

  // ---------------------------------------------------------------- cámara
  private frameCamera(dt: number) {
    const { view, look, resuming } = useGame.getState(), phase = view?.phase ?? "home", cam = this.camera, W = innerWidth, H = innerHeight;
    let want: { pos: THREE.Vector3; look: THREE.Vector3; fov: number; key: string }, shift = 0, grid = 0, far = false;
    const slowT = calm.matches ? 0 : this.time;
    if (this.shot && this.post) this.shotCamera(dt); // el disparo avanza aunque se vea desde dentro
    if (this.free) want = { ...this.free, fov: this.free.fov ?? 45, key: "free" };
    else if (this.post) want = this.roomCamera();
    else if (this.shot) want = this.shotCamera(dt);
    else if (phase === "home" || phase === "lobby" || resuming) {
      const a = 0.62 + Math.sin(slowT * 0.035) * 0.34;
      want = { key: "port", pos: V(Math.cos(a) * 265, 15 + Math.sin(slowT * 0.08) * 4, Math.sin(a) * 215), look: V(22, 20, 0), fov: W < H ? 54 : 40 };
      shift = W < H * 1.1 ? H * 0.2 : 0;
    } else if (phase === "over" && useGame.getState().look === "foe") {
      // Epílogo sobre los restos de la última batalla
      const last = view!.lastShot!, side: Side = last.by === view!.seat ? "foe" : "me", u = this.units.find((q) => q.side === side && q.id === last.sunk), c = u ? u.pos : V(0, 0, ZONE[side]), a = 0.9 + slowT * 0.03;
      want = { key: "end" + side, pos: c.clone().add(V(Math.cos(a) * 300, 46, Math.sin(a) * 300)), look: c.clone().setY(24), fov: 52 };
    } else if (phase === "placing" && view!.me.ready) {
      // Flota en posición: pasada aérea mientras el rival termina
      const a = 0.75 + slowT * 0.05;
      want = { key: "review", pos: V(Math.cos(a) * 520, 120, Math.sin(a) * 520), look: V(0, 0, 0), fov: W < H ? 62 : 46 };
    } else {
      const f = this.fit(phase === "over" ? 190 : (look === "foe" ? view?.me.nuke : phase === "playing" && view?.me.moved === false) ? 182 : 124, (phase === "placing" ? TILT.deploy : TILT.aim) * (W < H ? UPRIGHT : 1)), z = ZONE[look];
      want = { key: look + phase, pos: f.pos.clone().add(V(0, 0, z)), look: V(0, 0, z), fov: LENS };
      shift = f.shift; grid = 1; far = true;
    }
    const v = this.view, cut = v.key !== want.key;
    if (cut) { v.key = want.key; v.since = 0; const first = far && phase === "placing" && !this.seen.has(v.key); // al apuntar, la cámara nunca se mueve bajo el dedo
      if (far) this.seen.add(v.key); v.first = first; const sweep = calm.matches || !first ? 0 : 1; this.orbit = { yaw: -0.8 * sweep, tilt: 0.5 * sweep, zoom: 1 + 0.7 * sweep, wyaw: 0, wtilt: 0, wzoom: 1 }; }
    v.since += dt;
    if (far && v.first && !calm.matches) want.pos.y += Math.exp(-v.since * 3.2) * 90; // entra bajando
    cam.fov = want.fov; cam.near = far ? 100 : want.key === "room" ? 0.12 : 1.5; cam.far = far ? 9000 : 26000;
    cam.position.copy(want.pos);
    cam.lookAt(want.look);
    if (!calm.matches && !far) { // pulso de operador de cámara y sacudida
      const hand = this.shot && !this.post ? 0.0027 : 0.0016, t = this.time, n = (f: number, o: number) => Math.sin(t * f + o) + Math.sin(t * f * 1.73 + o * 2.1) * 0.6;
      cam.rotateX(n(0.9, 1) * hand + n(31, 4) * this.shake * 0.007); cam.rotateY(n(0.7, 2) * hand + n(27, 1) * this.shake * 0.007); cam.rotateZ(n(0.5, 3) * 0.003 + n(23, 7) * this.shake * 0.006);
    }
    if (!this.shot && this.infrared) this.infrared = false;
    if (!this.shot) showFlight(null, "end", null, 0, null);
    this.shake *= Math.exp(-dt * 2.6); this.flash *= Math.exp(-dt * 7);
    if (shift) cam.setViewOffset(W, H, 0, shift, W, H); else cam.clearViewOffset();
    cam.aspect = W / H; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const zone: Side = this.post ? "me" : this.shot ? (this.shot.shooter && this.time - this.shot.born < this.beat(this.shot).fire && !this.shot.hitAt || v.key.startsWith("climb") ? "me" : this.shot.e.board) : this.view.key.startsWith("end") ? (this.view.key.slice(3) as Side) : phase === "home" || phase === "lobby" || resuming ? "me" : look;
    return { grid, far, zone: this.free ? (this.free.look.z < -4000 ? "foe" as Side : "me" as Side) : zone, focus: want.look };
  }
  /** Encuadre táctico: toda la cuadrícula entre los paneles. */
  private fit(bottom: number, base: number) {
    const o = this.orbit, W = innerWidth, H = innerHeight, top = 108, free = Math.max(H - top - bottom, 160), tilt = clampTo(base + o.tilt, 0.12, 1.12);
    const dir = V(Math.sin(o.yaw) * Math.sin(tilt), Math.cos(tilt), Math.cos(o.yaw) * Math.sin(tilt)), flat = V(0, Math.cos(base), Math.sin(base));
    // El tamaño y la posición salen del encuadre base; el giro del jugador no mueve el tablero en pantalla.
    const cam = new THREE.PerspectiveCamera(LENS, W / H, 1, 1e5), corners = [[-354, -356], [308, -356], [-354, 308], [308, 308]].map(([x, z]) => V(x, 0, z));
    let lo = 300, hi = 9000, a = 0, b = 0;
    for (let i = 0; i < 22; i++) {
      const d = (lo + hi) / 2;
      cam.position.copy(flat).multiplyScalar(d); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
      const p = corners.map((c) => c.clone().project(cam));
      a = Math.min(...p.map((q) => q.y)); b = Math.max(...p.map((q) => q.y));
      if (p.every((q) => Math.abs(q.x) < 0.985) && ((b - a) / 2) * H < free) hi = d; else lo = d;
    }
    return { pos: dir.multiplyScalar(hi / o.zoom), shift: (0.5 - (a + b) / 4) * H - (top + free / 2) };
  }

  // ---------------------------------------------------------------- bucle
  update(elapsed: number) {
    // El primer fotograma puede llegar con una marca anterior al inicio del bucle: el tiempo nunca retrocede.
    const dt = Math.max(0, Math.min(elapsed, 0.05));
    // La secuencia de disparo sigue el reloj real para no quedarse atrás en equipos lentos.
    this.time += this.shot ? Math.max(0, Math.min(elapsed, 0.4)) : dt;
    const s = useGame.getState();
    { const o = this.orbit, k = this.view.since < 2 && !this.fingers.size ? (useGame.getState().view?.phase === "placing" ? 2.4 : 5) : 14; o.yaw = damp(o.yaw, o.wyaw, k, dt); o.tilt = damp(o.tilt, o.wtilt, k, dt); o.zoom = damp(o.zoom, o.wzoom, k, dt); }
    this.syncUnits(dt);
    this.direct();
    this.station();
    const { grid, far, zone, focus } = this.frameCamera(dt);
    SWELL.value = this.mood.swell * (far ? 0.3 : 1); // el tablero se dibuja sobre un mar tendido
    this.poseUnits(dt, zone);
    { const d = s.view && s.view.phase !== "lobby" && s.view.phase !== "placing" ? s.view[zone] : null; this.debris.update((d?.received ?? []).filter((q) => q.hit).map((q) => { const p = cellPos(q, zone); return { x: p.x, z: p.z }; }), this.time); }
    for (const u of this.units) for (const f of u.model.fine) f.visible = !far && u.pos.distanceToSquared(this.camera.position) < 430 ** 2;
    this.instruments(dt);
    this.bustle(zone, far);
    this.fires(dt, zone, far);
    this.paintCells(zone);
    this.fx.update(dt, this.camera);

    const o = this.ocean.u, cam = this.camera;
    o.uCenter.value.set(far ? focus.x : cam.position.x, far ? focus.z : cam.position.z);
    o.uFar.value = far ? 1 : 0;
    this.scene.environmentIntensity = far ? this.mood.ambient : 1; // la vista táctica prioriza distinguir los buques
    o.uFog.value = far ? 0 : this.mood.fog;
    o.uGrid.value = grid ? Math.min(1, this.view.since * (this.view.first ? 1.8 : 10)) : 0;
    o.uBoard.value.set(0, ZONE[zone]);
    const aim = s.look === "foe" && !this.shot ? s.aim : null;
    this.aimSight(far ? aim : null, dt);
    this.ocean.update(this.time, dt);
    const l = this.fx.light;
    this.blast.position.copy(l.pos); this.blast.intensity = l.power * (this.post ? 14000 : 90000);
    o.uFlashPos.value.copy(l.pos); o.uFlash.value.set(1, 0.42, 0.13).multiplyScalar(l.power * 1.6);
    this.labels.visible = far; this.labels.position.set(0, 0, ZONE[zone]);
    (this.labels.material as THREE.MeshBasicMaterial).opacity = o.uGrid.value;
    (this.scene.fog as THREE.FogExp2).density = far ? 0 : this.mood.fog * 0.55;

    const area = this.post ? 34 : far ? 460 : 300, sh = this.sun.shadow, c = this.sun.shadow.camera;
    if (c.right !== area) { c.left = c.bottom = -area; c.right = c.top = area; c.near = this.post ? 1000 : 10; c.far = this.post ? 1400 : 2400; sh.bias = this.post ? -0.00008 : -0.0004; sh.normalBias = this.post ? 0.02 : 0.25; c.updateProjectionMatrix(); }
    this.sun.target.position.set(focus.x, this.post ? focus.y : 0, focus.z);
    this.sun.position.copy(this.sun.target.position).addScaledVector(SUN, 1200);
    this.grade.uniforms.uTime.value = this.time; this.grade.uniforms.uFlash.value = this.flash;
    this.grade.uniforms.uFade.value = calm.matches ? 1 : smoothstep(this.view.since, this.shot && !this.post ? -0.06 : 0, this.view.key === "room" ? 0.16 : this.shot && !this.post ? 0.09 : this.view.first ? 0.22 : 0.1);
    this.atmosphere(dt, far); this.grade.uniforms.uFade.value *= this.veil;
    this.grade.uniforms.uIr.value = this.infrared ? 1 : 0;
    this.composer.render(dt);
  }

  /** Pantallas, botón y luces de la sala de mando. */
  private instruments(dt: number) {
    const p = this.post, { ends, view } = useGame.getState();
    if (!p) { this.rooms.update(null, null, dt, this.time, 0); return; }
    if (!this.shot) for (const t of p.unit.model.turrets.slice(0, 2)) t.rotation.y = damp(t.rotation.y, -0.62, 1.6, dt); // las torres buscan el blanco
    this.rooms.update(ROOM_KIND[p.unit.id], {
      target: cellNames(p.cells), pair: p.cells.length > 1 ? p.cells : undefined, vessel: p.cells.length > 1 ? tr("B-2 bomber", "Bombardero B-2") : SHIPS[p.unit.id], weapon: p.cells.length > 1 ? tr("Nuclear bomb", "Bomba nuclear") : WEAPON[p.unit.id], left: ends === null ? null : Math.min(20, Math.max(0, Math.ceil((ends - performance.now()) / 1000))),
      shots: view?.foe?.received ?? [], aim: p.target, state: p.pressed ? "fired" : "ready",
    }, dt, this.time, this.flash * 0.9);
    this.rooms.view.multiplyMatrices(this.camera.matrixWorldInverse, this.rooms.rooms[ROOM_KIND[p.unit.id]].matrixWorld);
  }
  /** ¿El toque cae sobre el botón rojo? El margen garantiza un blanco cómodo para el dedo. */
  private onButton(e: PointerEvent) {
    if (!this.post) return false;
    const g = this.rooms.rooms[ROOM_KIND[this.post.unit.id]], px = (p: THREE.Vector3) => { const q = g.localToWorld(p).project(this.camera); return [((q.x + 1) / 2) * innerWidth, ((1 - q.y) / 2) * innerHeight]; };
    const [x, y] = px(V(...DESK.at)), [x1, y1] = px(V(DESK.at[0], DESK.at[1], 0.12));
    return Math.hypot(e.clientX - x, e.clientY - y) < Math.max(46, Math.hypot(x1 - x, y1 - y) * 1.35);
  }

  private aimSight(aim: Cell | null, dt: number) {
    const m = this.sight, o = this.ocean.u, cells = aim ? targets(aim) : [], c = aim ? middle(cells) : null, pair = cells.length > 1, name = cellNames(cells);
    if (c && (!m.at || !sameCell(c, m.at))) {
      if (!m.at) { m.x = c.x; m.y = c.y; m.lock = 0; } else m.lock = Math.min(m.lock, 0.62);
      audio.lock();
      this.tag.textContent = name; this.tag.classList.toggle("nuke-tag", pair);
    }
    const fast = calm.matches ? 1e3 : 1;
    if (c) { m.x = damp(m.x, c.x, 26 * fast, dt); m.y = damp(m.y, c.y, 26 * fast, dt); m.lock = damp(m.lock, 1, 18 * fast, dt);
      m.w = damp(m.w, pair ? cells[1].x - cells[0].x : 0, 26 * fast, dt); m.h = damp(m.h, pair ? cells[1].y - cells[0].y : 0, 26 * fast, dt); m.nuke = damp(m.nuke, pair ? 1 : 0, 20 * fast, dt); }
    m.at = c;
    m.on = damp(m.on, aim ? 1 : 0, 14, dt);
    o.uAim.value.set(m.x, m.y, m.on, m.lock); o.uPair.value.set(m.w, m.h, m.nuke);
    const bm = this.beam, r = CELL * lerp(0.42, 0.62, m.nuke), b = bm.material.uniforms; bm.visible = m.on > 0.02; bm.position.set((m.x - 4.5) * CELL, 0, (m.y - 4.5) * CELL + ZONE.foe); bm.scale.set(r, 150 * m.lock, r); b.uOn.value = m.on; b.uNuke.value = m.nuke; b.uTime.value = calm.matches ? 0 : this.time;
    o.uSpin.value = calm.matches ? 0 : this.time * 0.45;
    // La coordenada va fuera de la mira para que el dedo no la tape.
    this.tag.hidden = !aim;
    if (aim && c) {
      const off = pair ? 2.25 : 1.55, up = c.y > (pair ? 1.9 : 1), side = clampTo(m.x, 0.9, 8.1), p = V(((pair ? side : m.x) - 4.5) * CELL, 0, (m.y + (up ? -off : off) - 4.5) * CELL + ZONE.foe).project(this.camera);
      this.tag.style.transform = `translate(${((p.x + 1) / 2) * innerWidth}px,${((1 - p.y) / 2) * innerHeight}px) translate(-50%,-50%)`;
    }
  }

  // ---------------------------------------------------------------- entrada táctil
  /** Punto del tablero bajo la pantalla, en casillas con decimales. */
  private spotAt(px: number, py: number, side: Side): Cell {
    const ray = new THREE.Raycaster(), cam = this.camera;
    ray.setFromCamera(new THREE.Vector2((px / innerWidth) * 2 - 1, 1 - (py / innerHeight) * 2), cam);
    const p = ray.ray.intersectPlane(new THREE.Plane(V(0, 1, 0), 0), V()) ?? V(1e6);
    return { x: p.x / CELL + 5, y: (p.z - ZONE[side]) / CELL + 5 };
  }
  private cellAt(e: PointerEvent, side: Side): Cell { const p = this.spotAt(e.clientX, e.clientY, side); return { x: Math.floor(p.x), y: Math.floor(p.y) }; }
  private bindInput() {
    const el = this.canvas, get = useGame.getState;
    const mark = (c: Cell) => { const was = get().aim; if (was && sameCell(was, c)) return; useGame.setState({ aim: c, notice: null }); navigator.vibrate?.(8); };
    /** Primer toque: marca la casilla exacta. Repetido sobre el blanco, entra a la sala al soltar. */
    const aim = (e: PointerEvent) => {
      const c = this.cellAt(e, "foe"), was = get().aim;
      if (!aiming() || !isCell(c)) return;
      this.tap = { x: e.clientX, y: e.clientY, again: !!was && targets(was).some((q) => sameCell(q, c)), moved: false };
      if (this.tap.again) return;
      if (get().nuke) { // la pareja empieza en la casilla tocada; en el borde se corre hacia dentro
        const { across } = get(), q = { x: Math.min(c.x, across ? SIZE - 2 : SIZE - 1), y: Math.min(c.y, across ? SIZE - 1 : SIZE - 2) };
        if (canHit(q)) mark(q); else notify(tr("You already fired at both cells.", "Ya disparaste en esas dos casillas."));
      } else if (isUsed(c)) notify(tr("You already fired there. Choose another cell.", "Ya disparaste ahí. Elige otra casilla.")); else mark(c);
    };
    /** Al arrastrar con el dedo la mira va por encima, para que no la tape. */
    const drag = (e: PointerEvent) => {
      const t = this.tap;
      if (!t || !aiming()) return;
      if (!t.moved && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 9) return;
      t.moved = true;
      const p = this.spotAt(e.clientX, e.clientY - (e.pointerType === "mouse" ? 0 : 46), "foe"), c = nearestTarget(p.x, p.y);
      if (c) mark(c);
    };
    /** El encuadre se puede girar y acercar mientras se ve el tablero. */
    const turning = () => { const { view } = get(); return !this.shot && !this.post && !!view && view.phase !== "lobby" && !(view.phase === "placing" && view.me.ready); };
    const spin = (dx: number, dy: number) => { const o = this.orbit; o.wyaw = clampTo(o.wyaw - dx * 0.006, -0.95, 0.95); o.wtilt = clampTo(o.wtilt - dy * 0.005, -0.6, 0.5); };
    const zoom = (k: number) => { const o = this.orbit; o.wzoom = clampTo(o.wzoom * k, 0.85, 2.2); };
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("wheel", (e) => { e.preventDefault(); if (turning()) zoom(Math.exp(-e.deltaY * 0.0012)); }, { passive: false });
    el.addEventListener("pointerdown", (e) => {
      if (this.post) { if (this.onButton(e)) this.press(); return; }
      if (this.shot) return skip();
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.fingers.size > 1 || e.button === 2) { this.held = null; this.tap = null; return; }
      const { view, draft, moving, busy } = get(), sail = moving && !busy;
      if (sail || (view?.phase === "placing" && !view.me.ready)) {
        const c = this.cellAt(e, "me"), ship = shipAt(sail ? this.fleet() : draft, c);
        if (sail && ship && !intact(ship, view!.me.received)) return notify(tr("That ship is damaged and can't move.", "Ese buque tiene daños y no puede moverse."));
        if (sail && ship && get().moveTo?.id !== ship.id) useGame.setState({ moveTo: null }); // solo se mueve uno
        el.setPointerCapture(e.pointerId);
        if (ship) { this.held = { ship, dx: c.x - ship.x, dy: c.y - ship.y, moved: false }; audio.lock(); }
      } else aim(e);
    });
    el.addEventListener("pointermove", (e) => {
      const f = this.fingers.get(e.pointerId);
      if (this.post) { el.style.cursor = this.onButton(e) ? "pointer" : ""; return; }
      if (el.style.cursor) el.style.cursor = "";
      if (!f) return;
      const dx = e.clientX - f.x, dy = e.clientY - f.y, two = this.fingers.size === 2 ? [...this.fingers].find(([id]) => id !== e.pointerId)![1] : null;
      if (two && turning()) { const was = Math.hypot(f.x - two.x, f.y - two.y), now = Math.hypot(e.clientX - two.x, e.clientY - two.y); if (was > 8) zoom(now / was); spin(dx / 2, dy / 2); }
      f.x = e.clientX; f.y = e.clientY;
      if (two) return;
      if (this.held) { const h = this.held, c = this.cellAt(e, "me"), next = clamp({ ...h.ship, x: c.x - h.dx, y: c.y - h.dy }); if (!sameCell(next, h.ship)) { const u = this.units.find((q) => q.side === "me" && q.id === h.ship.id)!; this.ocean.splash(u.pos.x, u.pos.z, 26); this.held = { ...h, ship: next, moved: true }; } }
      else if (e.buttons & 2 || get().view?.phase === "placing") { if (turning()) spin(dx, dy); }
      else if (e.buttons) drag(e);
    });
    const drop = (ok: boolean) => {
      const h = this.held;
      this.held = null;
      if (!h || !ok) return;
      const { draft, view, moving } = get();
      if (moving) { // el mismo gesto que al desplegar, sin pisar casillas ya disparadas
        const { ships, received } = view!.me, ok = (s: Ship) => canMove(s, ships, received), to = h.moved ? h.ship : turn(h.ship, ships, ok), home = ships.find((s) => s.id === h.ship.id)!;
        if (to && ok(to)) useGame.setState({ moveTo: to, notice: null });
        else if (to && sameCell(to, home) && to.h === home.h) useGame.setState({ moveTo: null });
        else notify(h.moved ? tr("It can't go there: the spot is taken or was already fired at.", "No puede quedar ahí: está ocupado o ya le dispararon.") : tr("It doesn't fit rotated there. Move it first.", "No cabe girado ahí. Muévelo primero."));
        return;
      }
      const put = (s: Ship) => useGame.setState({ draft: draft.map((o) => (o.id === s.id ? s : o)) });
      if (h.moved) { if (fits(h.ship, draft)) put(h.ship); }
      else { const t = turn(h.ship, draft); if (t) put(t); else notify(tr("It doesn't fit rotated there. Move it first.", "No cabe girado ahí. Muévelo primero.")); }
    };
    el.addEventListener("pointerup", (e) => { this.fingers.delete(e.pointerId); drop(true);
      const t = this.tap, { view, busy, aim } = get(); this.tap = null;
      if (t?.again && !t.moved && aim && aiming() && !busy && view!.turn === view!.seat) enterBridge();
    });
    el.addEventListener("pointercancel", (e) => { this.fingers.delete(e.pointerId); this.tap = null; drop(false); });
  }
}
