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
}
export interface LastShot extends Shot { id: number; by: Seat; sunk: number | null }
/** Lo que un jugador puede saber de la partida. */
export interface View {
  code: string;
  seat: Seat;
  phase: Phase;
  turn: Seat;
  winner: Seat | null;
  lastShot: LastShot | null;
  me: SideView;
  foe: SideView | null;
}
export interface Session { code: string; token: string; lanUrl: string | null }
export type Reply<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export const cellName = (c: Cell) => "ABCDEFGHIJ"[c.x] + (c.y + 1);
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
