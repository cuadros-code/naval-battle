import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { Server } from "socket.io";
import { type Socket, io as connect } from "socket.io-client";
import { type View, FLEET, SIZE, shipCells } from "../shared/rules.ts";
import { attachRooms } from "./rooms.ts";

const http = createServer();
const server = new Server(http);
const open: Socket[] = [];
before(async () => { attachRooms(server, null, { turn: 250, watch: 400, grace: 40, think: [5, 15] }); await new Promise<void>((r) => http.listen(0, "127.0.0.1", r)); });
after(() => { open.forEach((s) => s.close()); server.close(); });

function client() {
  const s = connect(`http://127.0.0.1:${(http.address() as AddressInfo).port}`, { forceNew: true, transports: ["websocket"] });
  open.push(s);
  const c = {
    s, view: null as View | null, closed: "", clock: null as number | null,
    send: (e: string, p: object = {}) => s.timeout(3000).emitWithAck(e, p),
    until: async (ok: (v: View) => boolean) => {
      const end = Date.now() + 3000;
      while (!(c.view && ok(c.view))) {
        if (Date.now() > end) throw new Error("estado no recibido");
        await new Promise((r) => setTimeout(r, 2));
      }
    },
  };
  s.on("state", (v) => (c.view = v));
  s.on("clock", (left) => (c.clock = left));
  s.on("closed", (m) => (c.closed = m));
  return c;
}
const fleet = FLEET.map((_, id) => ({ id, x: 0, y: id, h: true }));
async function pair(timed = false) {
  const a = client(), b = client();
  const session = await a.send("create", { name: "Ana", timed });
  const other = await b.send("join", { code: session.code.toLowerCase(), name: "Beto" });
  assert.ok(other.ok);
  return { a, b, session };
}

test("partida completa por la red", async () => {
  const { a, b, session } = await pair();
  assert.equal((await client().send("join", { code: session.code })).ok, false);
  await a.send("place", { ships: fleet });
  await b.until((v) => v.foe!.ready);
  assert.deepEqual(b.view!.foe!.ships, []);
  await b.send("place", { ships: fleet });
  await a.until((v) => v.phase === "playing");
  const all = Array.from({ length: SIZE * SIZE }, (_, i) => ({ x: i % SIZE, y: Math.floor(i / SIZE) }));
  const targets = [...fleet.flatMap(shipCells), ...all];
  const next = [0, 0];
  let shots = 0;
  while (a.view!.phase === "playing") {
    const c = a.view!.turn === a.view!.seat ? a : b;
    assert.ok((await c.send("fire", targets[next[c.view!.seat]++])).ok);
    const id = ++shots;
    await Promise.all([a.until((v) => v.lastShot?.id === id), b.until((v) => v.lastShot?.id === id)]);
  }
  assert.equal(shots, 17);
  assert.equal(b.view!.phase, "over");
});
test("reconexión conserva el puesto y exige el token", async () => {
  const { a, b, session } = await pair();
  a.s.close();
  await b.until((v) => !v.foe!.connected);
  const again = client();
  assert.equal((await again.send("resume", { code: session.code, token: "x" })).ok, false);
  assert.ok((await again.send("resume", { code: session.code, token: session.token })).ok);
  await again.until((v) => v.seat === 0 && v.me.name === "Ana");
  await b.until((v) => v.foe!.connected);
});
test("salir avisa al rival", async () => {
  const { a, b } = await pair();
  await a.send("leave");
  await new Promise((r) => setTimeout(r, 50));
  assert.match(b.closed, /Ana left the match/);
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function battle(timed: boolean) {
  const { a, b, session } = await pair(timed);
  await a.send("place", { ships: fleet });
  await b.send("place", { ships: fleet });
  await Promise.all([a, b].map((c) => c.until((v) => v.phase === "playing")));
  const [on, off] = a.view!.turn === a.view!.seat ? [a, b] : [b, a];
  return { a, b, on, off, session };
}
test("al agotarse el tiempo pasa el turno", async () => {
  const { on, off } = await battle(true);
  const first = on.view!.seat;
  assert.equal(off.clock, null); // el tiempo no corre durante la animación
  await off.send("ready"); // el rival no puede iniciar un reloj ajeno
  await wait(20);
  assert.equal(on.clock, null);
  await on.send("ready");
  await wait(20);
  assert.ok(on.clock! > 200 && on.clock! <= 250 && off.clock! > 200);
  await wait(160);
  assert.equal(on.view!.turn, first);
  await on.send("ready"); // repetirlo no regala tiempo
  await off.until((v) => v.turn !== first);
  assert.equal(off.view!.lastShot, null);
  assert.equal((await on.send("fire", { x: 0, y: 0 })).ok, false);
  await on.until((v) => v.turn === first); // sin avisar, también vence tras la espera máxima
});
test("disparar reinicia el reloj y acertar conserva el turno", async () => {
  const { on } = await battle(true);
  const me = on.view!.seat;
  for (let x = 0; x < 3; x++) {
    await on.send("ready");
    await wait(150);
    assert.ok((await on.send("fire", { x, y: 0 })).ok);
  }
  assert.equal(on.view!.turn, me);
});
test("si se desconecta quien dispara, su tiempo corre; sin nadie, hay pausa", async () => {
  const { a, b, on, off, session } = await battle(true);
  const first = on.view!.seat;
  on.s.close();
  await off.until((v) => v.turn !== first);
  off.s.close();
  await wait(800);
  const again = client();
  await again.send("resume", { code: session.code, token: session.token });
  await again.until((v) => v.phase === "playing");
  assert.equal(again.view!.turn, off.view!.turn);
  assert.ok(a && b);
});
test("las partidas de papel no tienen reloj", async () => {
  const { on } = await battle(false);
  await on.send("ready");
  await wait(750);
  assert.equal(on.clock, null);
  assert.equal(on.view!.turn, on.view!.seat);
});

test("partida contra la máquina: espera, juega, sobrevive a la desconexión y acepta la revancha", async () => {
  const a = client();
  const session = await a.send("create", { name: "Ana", timed: true, bot: 2 });
  await a.until((v) => v.phase === "placing");
  assert.deepEqual([a.view!.bot, a.view!.foe!.name, a.view!.foe!.ready, a.view!.foe!.ships], [2, "Computer 3", true, []]);
  assert.equal((await client().send("join", { code: session.code, name: "Otro" })).ok, false);
  await a.send("place", { ships: fleet });
  const shots = () => a.view!.me.received.length, cells = Array.from({ length: 100 }, (_, i) => ({ x: i % 10, y: Math.floor(i / 10) }));
  const step = async () => {
    if (a.view!.turn === 0) { const c = cells.find((q) => !a.view!.foe!.received.some((r) => r.x === q.x && r.y === q.y))!; await a.send("fire", c); }
    else { a.s.emit("ready"); await new Promise((r) => setTimeout(r, 6)); }
  };
  while (shots() < 2) await step();
  // sin nadie mirando, la máquina no juega
  a.s.close();
  await new Promise((r) => setTimeout(r, 60));
  const b = client();
  assert.ok((await b.send("resume", { code: session.code, token: session.token })).ok);
  await b.until((v) => v.phase === "playing");
  Object.assign(a, { s: b.s, send: b.send, until: b.until }); Object.defineProperty(a, "view", { get: () => b.view });
  const end = Date.now() + 15000;
  while (a.view!.phase === "playing" && Date.now() < end) await step();
  assert.equal(a.view!.phase, "over");
  assert.ok((await a.send("rematch")).ok);
  await a.until((v) => v.phase === "placing");
  assert.deepEqual([a.view!.round, a.view!.foe!.ready], [1, true]);
});
test("la máquina no dispara hasta que la persona termina de ver", async () => {
  const a = client();
  await a.send("create", { name: "Ana", timed: true, bot: 0 });
  await a.send("place", { ships: fleet });
  while (a.view!.turn === 0) { const n = a.view!.foe!.received.length; await a.send("fire", { x: n % 10, y: Math.floor(n / 10) }); await new Promise((r) => setTimeout(r, 5)); }
  const before = a.view!.me.received.length;
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(a.view!.me.received.length, before);
  a.s.emit("ready");
  await a.until((v) => v.me.received.length > before);
});
