import assert from "node:assert/strict";
import { test } from "node:test";
import { type Level, type View, randomFleet } from "../shared/rules.ts";
import { decide } from "./bot.ts";
import { Game } from "./game.ts";

/** Partida de la máquina contra una flota quieta; devuelve sus turnos hasta hundirla. */
function solo(level: Level) {
  const g = new Game("TEST", true);
  g.join("A"); g.join("B");
  g.place(0, randomFleet()); g.place(1, randomFleet());
  let n = 0;
  while (g.phase === "playing") {
    g.turn = 1;
    const o = decide(g.viewFor(1), level);
    if ("move" in o) g.move(1, o.move); else g.fire(1, o.fire);
    assert.ok(++n <= 101, "no termina");
  }
  return n;
}
test("500 partidas por nivel sin jugadas ilegales y cada nivel es mejor", () => {
  const mean = ([0, 1, 2] as const).map((l) => Array.from({ length: 500 }, () => solo(l)).reduce((a, b) => a + b) / 500);
  console.log("turnos medios:", mean.map((m) => m.toFixed(1)).join(" / "));
  assert.ok(mean[0] > mean[1] + 4 && mean[1] > mean[2] + 4, mean.join());
});
test("300 duelos completos entre niveles, con movimientos y bombas", () => {
  let moves = 0, nukes = 0;
  for (let i = 0; i < 300; i++) {
    const g = new Game("TEST", true), lv = [(i % 2) + 1, 2] as Level[];
    g.join("A"); g.join("B"); g.place(0, randomFleet()); g.place(1, randomFleet());
    for (let n = 0; g.phase === "playing"; n++) {
      assert.ok(n < 250, "no termina");
      const s = g.turn, o = decide(g.viewFor(s), lv[s]);
      if ("move" in o) { g.move(s, o.move); moves++; } else { g.fire(s, o.fire); if (o.fire.nuke) nukes++; }
    }
  }
  assert.ok(moves > 50 && nukes > 100, `${moves} ${nukes}`);
});
test("decide sin ver la flota rival", () => {
  const g = new Game("TEST", true);
  g.join("A"); g.join("B"); g.place(0, randomFleet()); g.place(1, randomFleet());
  g.turn = 1;
  const v: View = g.viewFor(1);
  assert.deepEqual(v.foe!.ships, []);
  for (const l of [0, 1, 2] as const) assert.ok(decide(v, l));
});
