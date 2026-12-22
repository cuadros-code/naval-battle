import assert from "node:assert/strict";
import { test } from "node:test";
import { type Ship, FLEET, randomFleet, shipCells, validFleet } from "../shared/rules.ts";
import { Game } from "./game.ts";

const rows = (): Ship[] => FLEET.map((_, id) => ({ id, x: 0, y: id, h: true }));
const started = () => {
  const g = new Game("TEST");
  g.join("Ana"); g.join("Beto");
  g.place(0, rows()); g.place(1, rows());
  g.turn = 0;
  return g;
};

test("las flotas aleatorias siempre son válidas", () => {
  for (let i = 0; i < 500; i++) assert.ok(validFleet(randomFleet()));
});
test("rechaza flotas superpuestas, fuera del tablero o incompletas", () => {
  assert.equal(validFleet(rows().map((s) => ({ ...s, y: 0 }))), false);
  assert.equal(validFleet(rows().map((s) => ({ ...s, x: 8 }))), false);
  assert.equal(validFleet(rows().slice(1)), false);
  assert.equal(validFleet(null), false);
});
test("fallar cambia el turno y acertar lo conserva", () => {
  const g = started();
  g.fire(0, { x: 0, y: 0 });
  assert.equal(g.turn, 0);
  g.fire(0, { x: 9, y: 9 });
  assert.equal(g.turn, 1);
  assert.throws(() => g.fire(0, { x: 5, y: 5 }), /rival's turn/);
});
test("no permite repetir casilla ni casillas inválidas", () => {
  const g = started();
  g.fire(0, { x: 0, y: 0 });
  assert.throws(() => g.fire(0, { x: 0, y: 0 }), /already fired/);
  for (const bad of [null, {}, { x: -1, y: 0 }, { x: 1.5, y: 0 }, { x: "1", y: 0 }])
    assert.throws(() => g.fire(0, bad), /isn't valid/);
});
test("nunca revela barcos enemigos a flote", () => {
  const g = started();
  assert.deepEqual(g.viewFor(0).foe!.ships, []);
  g.fire(0, { x: 0, y: 4 });
  assert.deepEqual(g.viewFor(0).foe!.ships, []);
  g.fire(0, { x: 1, y: 4 });
  assert.equal(g.lastShot!.sunk, 4);
  assert.deepEqual(g.viewFor(0).foe!.ships.map((s) => s.id), [4]);
});
test("hundir todo termina la partida y la revancha la reinicia", () => {
  const g = started();
  for (const s of rows()) for (const c of shipCells(s)) g.fire(0, c);
  assert.equal(g.phase, "over");
  assert.equal(g.winner, 0);
  g.rematch(0);
  assert.equal(g.phase, "over");
  assert.equal(g.viewFor(0).round, 0);
  g.rematch(1);
  assert.equal(g.phase, "placing");
  assert.deepEqual([g.viewFor(0).round, g.viewFor(1).round], [1, 1]);
  g.place(0, rows()); g.place(1, rows());
  assert.equal(g.turn, 1);
});

const armed = () => {
  const g = new Game("TEST", true);
  g.join("Ana"); g.join("Beto");
  g.place(0, rows()); g.place(1, rows());
  g.turn = 0;
  return g;
};
test("dos impactos seguidos dan una bomba nuclear y un fallo corta la racha", () => {
  const g = armed();
  g.fire(0, { x: 0, y: 0 });
  assert.deepEqual([g.viewFor(0).me.streak, g.viewFor(0).me.nuke], [1, false]);
  g.fire(0, { x: 9, y: 9 });
  assert.equal(g.viewFor(0).me.streak, 0);
  g.turn = 0;
  g.fire(0, { x: 1, y: 0 });
  assert.throws(() => g.fire(0, { x: 5, y: 5, nuke: true, h: true }), /don't have/);
  g.fire(0, { x: 2, y: 0 });
  assert.deepEqual([g.viewFor(0).me.nuke, g.viewFor(1).foe!.nuke, g.viewFor(1).me.nuke], [true, true, false]);
  g.fire(0, { x: 9, y: 8 }); // fallar no la pierde
  assert.equal(g.viewFor(0).me.nuke, true);
});
test("la bomba golpea dos casillas, se gasta y conserva el turno si acierta alguna", () => {
  const g = armed();
  g.fire(0, { x: 0, y: 0 }); g.fire(0, { x: 1, y: 0 });
  assert.throws(() => g.fire(0, { x: 9, y: 0, nuke: true, h: true }), /doesn't fit/);
  assert.throws(() => g.fire(0, { x: 0, y: 0, nuke: true, h: true }), /already fired/);
  assert.equal(g.viewFor(0).me.nuke, true);
  g.fire(0, { x: 4, y: 0, nuke: true, h: true }); // (4,0) acierta y (5,0) es agua
  assert.deepEqual(g.players[1].received.slice(2), [{ x: 4, y: 0, hit: true }, { x: 5, y: 0, hit: false }]);
  assert.deepEqual([g.turn, g.lastShot!.hit, g.lastShot!.nuke!.hits, g.viewFor(0).me.nuke, g.viewFor(0).me.streak], [0, true, 1, false, 0]);
  assert.deepEqual(g.viewFor(0).foe!.ships, []);
});
test("la bomba puede fallar, hundir dos buques a la vez y cubrir una casilla usada", () => {
  const g = armed();
  g.players[0].nuke = true;
  g.fire(0, { x: 8, y: 8, nuke: true, h: false });
  assert.deepEqual([g.turn, g.lastShot!.hit, g.players[1].received.length], [1, false, 2]);
  g.turn = 0;
  for (const c of [{ x: 0, y: 3 }, { x: 1, y: 3 }, { x: 0, y: 4 }]) g.fire(0, c);
  g.players[1].ships[4] = { id: 4, x: 1, y: 4, h: true }; // destructor en (1,4)-(2,4); (0,4) queda como tiro previo
  g.players[1].received.push({ x: 1, y: 4, hit: true });
  g.players[0].nuke = true;
  g.fire(0, { x: 2, y: 3, nuke: true, h: false });
  assert.deepEqual([g.lastShot!.nuke!.sunk, g.lastShot!.sunk, g.lastShot!.nuke!.hits], [[3, 4], 3, 2]);
  g.players[0].nuke = true;
  g.fire(0, { x: 2, y: 4, nuke: true, h: true }); // la primera ya estaba usada
  assert.equal(g.players[1].received.filter((s) => s.x === 2 && s.y === 4).length, 1);
});
test("sin reloj no hay bombas y la revancha las quita", () => {
  const g = started();
  g.fire(0, { x: 0, y: 0 }); g.fire(0, { x: 1, y: 0 });
  assert.equal(g.viewFor(0).me.nuke, false);
  const a = armed();
  for (const s of rows()) for (const c of shipCells(s)) a.fire(0, c);
  assert.equal(a.viewFor(0).me.nuke, true);
  a.rematch(0); a.rematch(1);
  assert.equal(a.viewFor(0).me.nuke, false);
});

test("mover un buque: una vez, intacto, sin pisar disparos y gastando el turno", () => {
  const g = armed(), at = (x: number, y: number, id = 4, h = true) => ({ id, x, y, h });
  g.players[0].received.push({ x: 9, y: 9, hit: false }, { x: 0, y: 3, hit: true });
  assert.throws(() => g.move(1, at(5, 5)), /rival's turn/);
  assert.throws(() => g.move(0, at(5, 5, 3)), /can't go/); // tocado
  assert.throws(() => g.move(0, at(8, 9)), /can't go/); // sobre un disparo
  assert.throws(() => g.move(0, at(0, 2)), /can't go/); // sobre otro buque
  assert.throws(() => g.move(0, at(0, 4)), /can't go/); // sin moverse
  for (const bad of [null, {}, at(9, 0), { id: 7, x: 5, y: 5, h: true }, { id: 4, x: 5, y: 5 }]) assert.throws(() => g.move(0, bad), /can't go/);
  g.move(0, at(7, 7, 4, false));
  assert.deepEqual([g.turn, g.players[0].ships[4]], [1, at(7, 7, 4, false)]);
  const seen = g.viewFor(1).foe!;
  assert.deepEqual([seen.moved, seen.ships], [true, []]); // el rival sabe que hubo cambio, no cuál
  g.turn = 0;
  assert.throws(() => g.move(0, at(5, 5)), /already moved/);
  const paper = started();
  assert.throws(() => paper.move(0, at(7, 7)), /already moved/);
});
test("la revancha devuelve el cambio de posición", () => {
  const g = armed();
  g.move(0, { id: 4, x: 7, y: 7, h: false }); g.turn = 0;
  for (const s of rows()) for (const c of shipCells(s)) g.fire(0, c);
  g.rematch(0); g.rematch(1);
  assert.equal(g.viewFor(0).me.moved, false);
});
