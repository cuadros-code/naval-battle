import { Canvas, type ThreeEvent, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { tr } from "./i18n.ts";
import { type Cell, type Ship, type Shot, FLEET, SIZE, fits, isCell, sameCell } from "../shared/rules.ts";
import { aimTexture, ballGeometry, boatGeometry, marks, sheetGeometry, sheetTexture } from "./paper.ts";
import { clamp, shipAt, turn } from "./placement.ts";
import { type Side, useGame } from "./store.ts";

const BOARD_X = { me: -8.5, foe: 8.5 };
const COLORS = ["#e2382d", "#f07f2e", "#1d9a86", "#8a4fc4", "#2d7de0"];
const SAILS = ["#ffd9d2", "#ffe3cb", "#d3f3ec", "#eadcf8", "#d6e7ff"];
const { damp } = THREE.MathUtils;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const toWorld = (c: Cell) => [c.x - 4.5, c.y - 4.5] as const;

export function Scene() {
  return (
    <Canvas className="scene" flat shadows dpr={[1, 2]} camera={{ fov: 32, near: 1, far: 200 }}>
      <color attach="background" args={["#f3b62f"]} />
      <ambientLight intensity={1.25} />
      <directionalLight position={[-11, 19, 5]} intensity={2.25} castShadow shadow-mapSize={[2048, 2048]} shadow-normalBias={0.03}>
        <orthographicCamera attach="shadow-camera" args={[-20, 20, 14, -14, 1, 60]} />
      </directionalLight>
      <mesh rotation-x={-Math.PI / 2} position-y={-0.06} receiveShadow>
        <planeGeometry args={[160, 160]} />
        <meshLambertMaterial color="#f3b62f" />
      </mesh>
      <Pencil />
      <Board side="me" />
      <Board side="foe" />
      <Projectile />
      <Confetti />
      <CameraRig />
    </Canvas>
  );
}

/** Encuadra la hoja activa en el espacio que dejan libre los paneles. */
function CameraRig() {
  const { camera, size } = useThree();
  const look = useGame((s) => s.look);
  const phase = useGame((s) => s.view?.phase ?? "home");
  const snapped = useRef(false);

  const goal = useMemo(() => {
    const cam = (camera as THREE.PerspectiveCamera).clone();
    cam.clearViewOffset();
    cam.aspect = size.width / size.height;
    cam.updateProjectionMatrix();
    // Los paneles miden distinto en cada fase.
    const [top, bottom] = phase === "home" || phase === "lobby" ? [150, size.height * 0.5] : phase === "over" ? [96, 200] : [104, 128];
    // Al jugar, vista más cenital: casillas más altas y fáciles de tocar.
    const tilt = phase === "home" || phase === "lobby" ? 0.66 : 0.4;
    const free = Math.max(size.height - top - bottom, 160);
    const dir = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt));
    const corners = [[-5.9, -6], [5.2, -6], [-5.9, 5.2], [5.2, 5.2]].map(([x, z]) => new THREE.Vector3(x, 0, z));
    let lo = 10, hi = 120, minY = 0, maxY = 0;
    for (let i = 0; i < 24; i++) {
      const d = (lo + hi) / 2;
      cam.position.copy(dir).multiplyScalar(d);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      const p = corners.map((c) => c.clone().project(cam));
      minY = Math.min(...p.map((v) => v.y)); maxY = Math.max(...p.map((v) => v.y));
      const ok = p.every((v) => Math.abs(v.x) < 0.985) && ((maxY - minY) / 2) * size.height < free;
      if (ok) hi = d; else lo = d;
    }
    const boardMid = (0.5 - (minY + maxY) / 4) * size.height;
    return { tilt, pos: dir.multiplyScalar(hi), shift: boardMid - (top + free / 2) };
  }, [camera, size, phase]);

  const now = useRef({ x: BOARD_X.me, shift: 0, tilt: 0 });
  useFrame((_, dt) => {
    const k = snapped.current && !calm.matches ? 5 : 1e6;
    snapped.current = true;
    const n = now.current, x = BOARD_X[look];
    n.x = damp(n.x, x, k, dt);
    n.shift = damp(n.shift, goal.shift, k, dt);
    n.tilt = damp(n.tilt, goal.tilt, k, dt);
    // Se levanta un poco al cruzar de una hoja a la otra.
    const lift = Math.min(Math.abs(x - n.x), 8) * 0.35;
    camera.position.set(n.x, damp(camera.position.y, goal.pos.y + lift, k, dt), damp(camera.position.z, goal.pos.z, k, dt));
    camera.rotation.set(-Math.PI / 2 + n.tilt, 0, 0);
    (camera as THREE.PerspectiveCamera).setViewOffset(size.width, size.height, 0, n.shift, size.width, size.height);
  });
  return null;
}

function Board({ side }: { side: Side }) {
  const view = useGame((s) => s.view);
  const draft = useGame((s) => s.draft);
  const data = view?.[side] ?? null;
  const editing = side === "me" && view?.phase === "placing" && !view.me.ready;
  const title = side === "me" ? tr("My fleet", "Mi flota") : data ? tr(`${data.name}'s waters`, `Aguas de ${data.name}`) : tr("Enemy waters", "Aguas enemigas");
  const map = useMemo(() => sheetTexture(side, title), [side, title]);
  useEffect(() => () => map.dispose(), [map]);
  const ships = side === "me" && !data?.ships.length ? draft : data?.ships ?? [];

  return (
    <group position-x={BOARD_X[side]}>
      <mesh geometry={sheetGeometry} receiveShadow castShadow>
        <meshLambertMaterial map={map} side={THREE.DoubleSide} />
      </mesh>
      {editing ? <Dock ships={draft} /> : ships.map((s) => <Boat key={s.id} ship={s} sunk={!!data?.sunk.includes(s.id)} />)}
      {data?.received.map((s) => <Mark key={`${s.x}-${s.y}`} shot={s} side={side} />)}
      {side === "foe" && view?.phase === "playing" && <Aim received={data?.received ?? []} />}
    </group>
  );
}

function Boat({ ship, sunk = false, lifted = false, bad = false }: { ship: Ship; sunk?: boolean; lifted?: boolean; bad?: boolean }) {
  const ref = useRef<THREE.Group>(null!);
  const len = FLEET[ship.id].len;
  const [cx, cz] = toWorld(ship);
  const x = cx + (ship.h ? (len - 1) / 2 : 0), z = cz + (ship.h ? 0 : (len - 1) / 2);
  const yaw = ship.h ? 0 : Math.PI / 2;
  const first = useRef(true);
  useFrame(({ clock }, dt) => {
    const g = ref.current, k = first.current || calm.matches ? 1e6 : 16;
    g.position.x = damp(g.position.x, x, k, dt);
    g.position.z = damp(g.position.z, z, k, dt);
    g.rotation.y = damp(g.rotation.y, yaw, k, dt);
    g.position.y = damp(g.position.y, lifted ? 0.7 : 0, first.current ? 1e6 : 9, dt);
    const roll = sunk || calm.matches ? 0 : Math.sin(clock.elapsedTime * 1.4 + ship.id * 2) * 0.05;
    g.rotation.x = damp(g.rotation.x, roll, first.current ? 1e6 : 5, dt);
    // Hundido: papel aplastado, sin salirse de sus casillas.
    g.scale.y = damp(g.scale.y, sunk ? 0.22 : 1, first.current ? 1e6 : 7, dt);
    first.current = false;
  });
  return (
    <group ref={ref} rotation-order="YXZ">
      {(["hull", "sails"] as const).map((part) => (
        <mesh key={part} geometry={boatGeometry[len][part]} castShadow receiveShadow>
          <meshLambertMaterial
            color={bad ? "#5b5b66" : sunk ? "#c3c9dc" : part === "hull" ? COLORS[ship.id] : SAILS[ship.id]}
            side={THREE.DoubleSide} transparent opacity={bad ? 0.6 : 1}
          />
        </mesh>
      ))}
    </group>
  );
}

/** Colocación: arrastrar mueve, un toque gira. */
function Dock({ ships }: { ships: Ship[] }) {
  const [held, setHeld] = useState<{ ship: Ship; dx: number; dy: number; moved: boolean } | null>(null);
  const commit = (s: Ship) => useGame.setState({ draft: ships.map((o) => (o.id === s.id ? s : o)) });

  const down = (e: ThreeEvent<PointerEvent>) => {
    const c = cellAt(e, BOARD_X.me);
    // La vela sobresale hacia arriba en pantalla: también vale tocar la casilla de encima.
    const ship = shipAt(ships, c) ?? shipAt(ships, { x: c.x, y: c.y + 1 });
    if (!ship) return;
    (e.target as Element).setPointerCapture(e.pointerId);
    setHeld({ ship, dx: c.x - ship.x, dy: c.y - ship.y, moved: false });
  };
  const move = (e: ThreeEvent<PointerEvent>) => {
    if (!held) return;
    const c = cellAt(e, BOARD_X.me);
    const next = clamp({ ...held.ship, x: c.x - held.dx, y: c.y - held.dy });
    if (!sameCell(next, held.ship)) setHeld({ ...held, ship: next, moved: true });
  };
  const up = () => {
    if (!held) return;
    if (held.moved) { if (fits(held.ship, ships)) commit(held.ship); }
    else {
      const turned = turn(held.ship, ships);
      if (turned) commit(turned);
      else useGame.setState({ notice: tr("It doesn't fit rotated there. Move it first.", "No cabe girado ahí. Muévelo primero.") });
    }
    setHeld(null);
  };
  return (
    <>
      <mesh rotation-x={-Math.PI / 2} position-y={0.02} visible={false} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => setHeld(null)}>
        <planeGeometry args={[40, 40]} />
      </mesh>
      {ships.map((s) => {
        const mine = held?.ship.id === s.id;
        const ship = mine ? held.ship : s;
        return <Boat key={s.id} ship={ship} lifted={mine} bad={mine && !fits(ship, ships)} />;
      })}
    </>
  );
}
function cellAt(e: ThreeEvent<PointerEvent>, boardX: number): Cell {
  // Con el dedo fuera de la hoja no hay intersección propia: se usa el rayo contra la mesa.
  const p = e.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3()) ?? e.point;
  return { x: Math.floor(p.x - boardX + SIZE / 2), y: Math.floor(p.z + SIZE / 2) };
}
function Mark({ shot, side }: { shot: Shot; side: Side }) {
  const ref = useRef<THREE.Mesh>(null!);
  const [x, z] = toWorld(shot);
  useFrame((_, dt) => ref.current.scale.setScalar(damp(ref.current.scale.x, 1, 12, dt)));
  const map = marks[`${shot.hit ? "hit" : "miss"}${side === "me" ? "Me" : "Foe"}`];
  return (
    <mesh ref={ref} position={[x, 0.03, z]} rotation-x={-Math.PI / 2} scale={calm.matches ? 1 : 1.8} renderOrder={2}>
      <planeGeometry args={[0.92, 0.92]} />
      {/* Las cruces se ven por encima de los barcos. */}
      <meshBasicMaterial map={map} transparent depthTest={!shot.hit} depthWrite={false} />
    </mesh>
  );
}

function Aim({ received }: { received: Shot[] }) {
  const aim = useGame((s) => s.aim);
  const can = useGame((s) => !s.busy && s.look === "foe" && s.view?.turn === s.view?.seat);
  const ring = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => ring.current?.scale.setScalar(calm.matches ? 1 : 1 + Math.sin(clock.elapsedTime * 6) * 0.07));
  const pick = (e: ThreeEvent<PointerEvent>) => {
    const c = cellAt(e, BOARD_X.foe);
    if (can && isCell(c) && !received.some((s) => sameCell(s, c))) useGame.setState({ aim: c });
  };
  const [x, z] = aim ? toWorld(aim) : [0, 0];
  return (
    <>
      {/* Deslizar el dedo afina la puntería antes de disparar. */}
      <mesh rotation-x={-Math.PI / 2} position-y={0.02} visible={false} onPointerDown={pick} onPointerMove={(e) => { if (e.buttons || e.pointerType === "touch") pick(e); }}>
        <planeGeometry args={[SIZE, SIZE]} />
      </mesh>
      {aim && (
        <>
          {[[0, z, SIZE, 1], [x, 0, 1, SIZE]].map(([px, pz, w, h], i) => (
            <mesh key={i} position={[px, 0.02 + i * 0.005, pz]} rotation-x={-Math.PI / 2} renderOrder={1}>
              <planeGeometry args={[w, h]} />
              <meshBasicMaterial color="#ffd23e" transparent opacity={0.2} depthWrite={false} />
            </mesh>
          ))}
          <mesh ref={ring} position={[x, 0.05, z]} rotation-x={-Math.PI / 2} renderOrder={3}>
            <planeGeometry args={[1.25, 1.25]} />
            <meshBasicMaterial map={aimTexture} transparent depthTest={false} depthWrite={false} />
          </mesh>
        </>
      )}
    </>
  );
}

function Projectile() {
  const flying = useGame((s) => s.flying);
  return flying ? <Ball key={flying.id} to={flying} board={flying.board} /> : null;
}
function Ball({ to, board }: { to: Cell; board: Side }) {
  const ref = useRef<THREE.Mesh>(null!);
  const t = useRef(0);
  const [x, z] = toWorld(to);
  const from = board === "foe" ? 14 : -16;
  useFrame((_, dt) => {
    const k = (t.current = Math.min(1, t.current + dt / 0.68));
    const m = ref.current;
    m.position.set(BOARD_X[board] + x * k, 3 * (1 - k) + Math.sin(k * Math.PI) * 5 + 0.3, THREE.MathUtils.lerp(from, z, k));
    m.rotation.set(k * 9, k * 6, 0);
  });
  return <mesh ref={ref} geometry={ballGeometry} castShadow position={[0, -5, 0]}><meshLambertMaterial color="#ffffff" flatShading /></mesh>;
}

function Confetti() {
  const impact = useGame((s) => s.impact);
  return impact && !calm.matches ? <Burst key={impact.id} {...impact} /> : null;
}
function Burst({ x, y, hit, sunk, board }: { x: number; y: number; hit: boolean; sunk: number | null; board: Side }) {
  const ref = useRef<THREE.InstancedMesh>(null!);
  const count = sunk !== null ? 90 : hit ? 45 : 14;
  const [cx, cz] = toWorld({ x, y });
  const bits = useMemo(() => Array.from({ length: count }, () => {
    const a = Math.random() * Math.PI * 2, r = Math.random() * (hit ? 4.5 : 2.2);
    return { p: new THREE.Vector3(BOARD_X[board] + cx, 0.3, cz), v: new THREE.Vector3(Math.cos(a) * r, (hit ? 5 : 3) + Math.random() * 5, Math.sin(a) * r), spin: Math.random() * 12, s: 0.6 + Math.random() * 0.8 };
  }), []);
  const age = useRef(0);
  useEffect(() => {
    const palette = (hit ? ["#e2382d", "#ffffff", "#ffd23e", "#f07f2e"] : ["#ffffff", "#8fb0ff"]).map((c) => new THREE.Color(c));
    bits.forEach((_, i) => ref.current.setColorAt(i, palette[i % palette.length]));
    ref.current.instanceColor!.needsUpdate = true;
  }, []);
  const o = useMemo(() => new THREE.Object3D(), []);
  useFrame((_, dt) => {
    dt = Math.min(dt, 0.05);
    age.current += dt;
    bits.forEach((b, i) => {
      b.v.y -= 13 * dt;
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < 0.06) { b.p.y = 0.06; b.v.set(0, 0, 0); b.spin = 0; }
      o.position.copy(b.p);
      o.rotation.set(age.current * b.spin, i, age.current * b.spin * 0.7);
      o.scale.setScalar(b.s * Math.max(0, Math.min(1, 2.2 - age.current)));
      o.updateMatrix();
      ref.current.setMatrixAt(i, o.matrix);
    });
    ref.current.instanceMatrix.needsUpdate = true;
    ref.current.visible = age.current < 2.2;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <boxGeometry args={[0.2, 0.015, 0.14]} />
      <meshLambertMaterial />
    </instancedMesh>
  );
}

function Pencil() {
  return (
    <group position={[0, 0.3, 1]} rotation={[Math.PI / 2, 0, 0.09]}>
      <mesh castShadow><cylinderGeometry args={[0.32, 0.32, 10, 6]} /><meshLambertMaterial color="#e2382d" flatShading /></mesh>
      <mesh position-y={5.5} castShadow><coneGeometry args={[0.32, 1, 6]} /><meshLambertMaterial color="#f6dcb2" flatShading /></mesh>
      <mesh position-y={5.86}><coneGeometry args={[0.1, 0.3, 6]} /><meshLambertMaterial color="#1c2f73" /></mesh>
      <mesh position-y={-5.3} castShadow><cylinderGeometry args={[0.32, 0.32, 0.6, 12]} /><meshLambertMaterial color="#ffffff" /></mesh>
    </group>
  );
}
