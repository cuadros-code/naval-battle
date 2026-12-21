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
  assert.throws(() => g.fire(0, { x: 5, y: 5 }), /turno/);
});
test("no permite repetir casilla ni casillas inválidas", () => {
  const g = started();
  g.fire(0, { x: 0, y: 0 });
  assert.throws(() => g.fire(0, { x: 0, y: 0 }), /Ya disparaste/);
  for (const bad of [null, {}, { x: -1, y: 0 }, { x: 1.5, y: 0 }, { x: "1", y: 0 }])
    assert.throws(() => g.fire(0, bad), /no válida/);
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
  g.rematch(1);
  assert.equal(g.phase, "placing");
  g.place(0, rows()); g.place(1, rows());
  assert.equal(g.turn, 1);
});
