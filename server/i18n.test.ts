import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("todo mensaje del servidor tiene traducción al español", () => {
  const table = readFileSync("src/i18n.ts", "utf8"), sent = ["game", "rooms"].flatMap((f) =>
    [...readFileSync(`server/${f}.ts`, "utf8").matchAll(/(?:Error\(|"closed", )"([^"]+)"/g)].map((m) => m[1]));
  assert.ok(sent.length > 15);
  assert.deepEqual(sent.filter((m) => !table.includes(`"${m}": "`)), []);
});
