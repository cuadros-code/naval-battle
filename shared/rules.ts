export const SIZE = 10;
export const FLEET = [
  { name: "Portaaviones", len: 5 },
  { name: "Acorazado", len: 4 },
  { name: "Crucero", len: 3 },
  { name: "Submarino", len: 3 },
  { name: "Destructor", len: 2 },
] as const;

export interface Cell { x: number; y: number }
/** `id` es el índice en FLEET; (x, y) es la casilla superior izquierda. */
export interface Ship extends Cell { id: number; h: boolean }
export interface Shot extends Cell { hit: boolean }
/** Tiempo para disparar en las partidas con reloj. */
export const TURN_MS = 20_000;
/** Impactos seguidos que dan una bomba nuclear en las partidas con reloj. */
export const NUKE_STREAK = 2;
export type Seat = 0 | 1;
export type Phase = "lobby" | "placing" | "playing" | "over";

export interface SideView {
  name: string;
  connected: boolean;
  ready: boolean;
  rematch: boolean;
  /** Propios: todos. Del rival: solo los hundidos, o todos al terminar. */
  ships: Ship[];
  sunk: number[];
  received: Shot[];
  /** Impactos seguidos hacia la próxima bomba, y si ya tiene una guardada. */
  streak: number;
  nuke: boolean;
  /** Ya gastó su único cambio de posición. */
  moved: boolean;
}
/** Niveles de la máquina. */
export const LEVELS = ["Recluta", "Oficial", "Almirante"] as const;
export type Level = 0 | 1 | 2;
/** En una bomba nuclear, (x, y) es una casilla acertada si la hubo y `sunk` el primer hundido; el detalle va en `nuke`. */
export interface LastShot extends Shot { id: number; by: Seat; sunk: number | null; nuke?: { cells: Cell[]; hits: number; sunk: number[] } }
/** Lo que un jugador puede saber de la partida. */
export interface View {
  code: string;
  seat: Seat;
  phase: Phase;
  turn: Seat;
  winner: Seat | null;
  lastShot: LastShot | null;
  /** Revanchas jugadas en la sala. */
  round: number;
  /** Nivel de la máquina si el rival no es una persona. */
  bot: Level | null;
  me: SideView;
  foe: SideView | null;
}
export interface Session { code: string; token: string; lanUrl: string | null }
export type Reply<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export const cellName = (c: Cell) => "ABCDEFGHIJ"[c.x] + (c.y + 1);
/** Las dos casillas de una bomba nuclear: `c` y la siguiente a la derecha (`h`) o hacia abajo. */
export const nukeCells = (c: Cell, h: boolean): Cell[] => [{ x: c.x, y: c.y }, h ? { x: c.x + 1, y: c.y } : { x: c.x, y: c.y + 1 }];
export const cellNames = (cells: Cell[]) => cells.map(cellName).join(" y ");
export const sameCell = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
export const isCell = (c: any): c is Cell =>
  !!c && [c.x, c.y].every((n) => Number.isInteger(n) && n >= 0 && n < SIZE);

export function shipCells(s: Ship): Cell[] {
  return Array.from({ length: FLEET[s.id].len }, (_, i) =>
    s.h ? { x: s.x + i, y: s.y } : { x: s.x, y: s.y + i });
}
export function fits(ship: Ship, others: Ship[]): boolean {
  const mine = shipCells(ship);
  return mine.every(isCell) &&
    !others.some((o) => o.id !== ship.id && shipCells(o).some((c) => mine.some((m) => sameCell(m, c))));
}
/** Un buque sin impactos puede cambiar de sitio. */
export const intact = (s: Ship, received: Shot[]) => !shipCells(s).some((c) => received.some((r) => r.hit && sameCell(r, c)));
/** ¿Puede el buque pasar a `to`? No vale donde el rival ya disparó: sus marcas dejarían de ser ciertas. */
export function canMove(to: Ship, fleet: Ship[], received: Shot[]): boolean {
  const from = fleet.find((s) => s.id === to.id);
  return !!from && intact(from, received) && !(sameCell(from, to) && from.h === to.h) && fits(to, fleet) &&
    !shipCells(to).some((c) => received.some((r) => sameCell(r, c)));
}
export function validFleet(v: unknown): v is Ship[] {
  return Array.isArray(v) && v.length === FLEET.length &&
    v.every((s, i) => isCell(s) && (s as Ship).id === i && typeof (s as Ship).h === "boolean") &&
    v.every((s) => fits(s, v));
}
export function randomFleet(): Ship[] {
  const out: Ship[] = [];
  while (out.length < FLEET.length) {
    const r = () => Math.floor(Math.random() * SIZE);
    const s = { id: out.length, x: r(), y: r(), h: Math.random() < 0.5 };
    if (fits(s, out)) out.push(s);
  }
  return out;
}
