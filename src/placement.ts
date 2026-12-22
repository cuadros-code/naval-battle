import { type Cell, type Ship, FLEET, SIZE, fits, sameCell, shipCells } from "../shared/rules.ts";

export const shipAt = (ships: Ship[], c: Cell) => ships.find((s) => shipCells(s).some((p) => sameCell(p, c)));
export function clamp(s: Ship): Ship {
  const len = FLEET[s.id].len, lim = (v: number, m: number) => Math.max(0, Math.min(v, m));
  return { ...s, x: lim(s.x, SIZE - (s.h ? len : 1)), y: lim(s.y, SIZE - (s.h ? 1 : len)) };
}
/** Gira y, si no cabe, busca el hueco más cercano. */
export function turn(s: Ship, ships: Ship[], ok: (o: Ship) => boolean = () => true): Ship | null {
  const opts: Ship[] = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) opts.push(clamp({ ...s, h: !s.h, x: s.x + dx, y: s.y + dy }));
  const dist = (o: Ship) => Math.abs(o.x - s.x) + Math.abs(o.y - s.y);
  return opts.filter((o) => fits(o, ships) && ok(o)).sort((a, b) => dist(a) - dist(b))[0] ?? null;
}

