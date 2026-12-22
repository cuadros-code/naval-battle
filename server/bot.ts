import { type Cell, type Level, type Ship, type View, FLEET, SIZE, canMove, intact, isCell, nukeCells, sameCell, shipCells } from "../shared/rules.ts";

/* La máquina decide solo con `View`, lo mismo que recibe una persona en su celular. */
export type Order = { fire: Cell & { nuke?: true; h?: boolean } } | { move: Ship };

const ALL: Cell[] = Array.from({ length: SIZE * SIZE }, (_, i) => ({ x: i % SIZE, y: Math.floor(i / SIZE) }));
const at = (c: Cell) => c.y * SIZE + c.x;

export function decide(view: View, level: Level, rnd = Math.random): Order {
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)], foe = view.foe!, me = view.me;
  const shot = new Set(foe.received.map(at)), wreck = new Set(foe.ships.filter((s) => foe.sunk.includes(s.id)).flatMap(shipCells).map(at));
  const free = ALL.filter((c) => !shot.has(at(c))), open = foe.received.filter((s) => s.hit && !wreck.has(at(s)));

  if (level && !me.moved && me.received.length > 10 && me.sunk.length >= 2 && rnd() < 0.3) { // salva un buque intacto cuando la batalla aprieta
    const to = me.ships.filter((s) => intact(s, me.received)).flatMap((s) => ALL.flatMap((c) => [true, false].map((h): Ship => ({ id: s.id, x: c.x, y: c.y, h })))).filter((s) => canMove(s, me.ships, me.received));
    if (to.length) return { move: pick(to) };
  }

  const score = weigh(free, open, shot, wreck, foe.sunk, level, rnd);
  if (me.nuke && (level || rnd() < 0.4)) {
    let best: { c: Cell; h: boolean } | null = null, top = -1;
    for (const c of ALL) for (const h of [true, false]) {
      const two = nukeCells(c, h);
      if (!two.every(isCell) || two.every((q) => shot.has(at(q)))) continue;
      const v = two.reduce((n, q) => n + (score.get(at(q)) ?? 0), 0) + rnd() * 1e-3;
      if (v > top) { top = v; best = { c, h }; }
    }
    if (best) return { fire: { ...best.c, nuke: true, h: best.h } };
  }
  const top = Math.max(...free.map((c) => score.get(at(c))!));
  return { fire: pick(free.filter((c) => score.get(at(c))! >= top - 1e-9)) };
}

/** Valor de cada casilla libre según el nivel. */
function weigh(free: Cell[], open: Cell[], shot: Set<number>, wreck: Set<number>, sunk: number[], level: Level, rnd: () => number) {
  const out = new Map(free.map((c) => [at(c), 0]));
  const add = (c: Cell, n: number) => { if (isCell(c) && out.has(at(c))) out.set(at(c), out.get(at(c))! + n); };
  if (level === 2) { // en cuántas posiciones posibles de los buques que quedan cae cada casilla
    const hot = new Set(open.map(at));
    for (const [id, { len }] of FLEET.entries()) if (!sunk.includes(id)) for (const c of ALL) for (const h of [true, false]) {
      const cells = Array.from({ length: len }, (_, i) => (h ? { x: c.x + i, y: c.y } : { x: c.x, y: c.y + i }));
      if (!cells.every((q) => isCell(q) && !wreck.has(at(q)) && (!shot.has(at(q)) || hot.has(at(q))))) continue;
      const n = cells.filter((q) => hot.has(at(q))).length, w = n ? 60 ** n : 1;
      for (const q of cells) add(q, w);
    }
    return out;
  }
  if (open.length && (level === 1 || rnd() < 0.5)) // remata alrededor de lo tocado
    for (const c of open) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) add({ x: c.x + dx, y: c.y + dy }, level === 1 && open.some((q) => sameCell(q, { x: c.x - dx, y: c.y - dy })) ? 3 : 1);
  if (level === 1) for (const c of free) add(c, (c.x + c.y) % 2 ? 0 : 0.5); // busca en damero
  return out;
}
