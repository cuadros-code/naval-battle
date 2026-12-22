import {
  type Cell, type LastShot, type Level, type Phase, type Seat, type Ship, type Shot, type SideView, type View,
  FLEET, NUKE_STREAK, canMove, isCell, nukeCells, sameCell, shipCells, validFleet,
} from "../shared/rules.ts";

interface Player { name: string; connected: boolean; ships: Ship[]; received: Shot[]; rematch: boolean; streak: number; nuke: boolean; moved: boolean }

/** Una partida. Lanza Error con mensaje para el jugador si la jugada no es legal. */
export class Game {
  players: Player[] = [];
  phase: Phase = "lobby";
  turn: Seat = 0;
  winner: Seat | null = null;
  lastShot: LastShot | null = null;
  round = 0;
  private shotCount = 0;
  code: string;
  private extras: boolean;
  bot: Level | null = null;

  /** `extras`: reglas de Mar Abierto, con bombas nucleares y un cambio de posición. */
  constructor(code: string, extras = false) { this.code = code; this.extras = extras; }

  join(name: string): Seat {
    if (this.players.length === 2) throw new Error("That room already has two players.");
    this.players.push({ name, connected: true, ships: [], received: [], rematch: false, streak: 0, nuke: false, moved: false });
    if (this.players.length === 2) this.phase = "placing";
    return (this.players.length - 1) as Seat;
  }

  place(seat: Seat, ships: unknown) {
    if (this.phase !== "placing") throw new Error("Ships can't be placed right now.");
    if (!validFleet(ships)) throw new Error("That fleet isn't valid.");
    this.players[seat].ships = ships.map(({ id, x, y, h }) => ({ id, x, y, h }));
    if (this.players.every((p) => p.ships.length)) {
      // Empieza quien perdió la anterior; en la primera, al azar.
      this.turn = this.winner === null ? (Math.random() < 0.5 ? 0 : 1) : this.other(this.winner);
      this.winner = null;
      this.phase = "playing";
    }
  }

  fire(seat: Seat, cell: unknown) {
    if (this.phase !== "playing") throw new Error("The match isn't in progress.");
    if (this.turn !== seat) throw new Error("It's your rival's turn.");
    if (!isCell(cell)) throw new Error("That cell isn't valid.");
    const me = this.players[seat], target = this.players[this.other(seat)];
    const { nuke, h } = cell as { nuke?: unknown; h?: unknown };
    const used = (c: Cell) => target.received.some((s) => sameCell(s, c));
    if (nuke && !me.nuke) throw new Error("You don't have a nuclear bomb.");
    const cells = nuke ? nukeCells(cell, h === true) : [{ x: cell.x, y: cell.y }];
    if (!cells.every(isCell)) throw new Error("The bomb doesn't fit there.");
    const fresh = cells.filter((c) => !used(c)); // la bomba puede cubrir una casilla ya disparada
    if (!fresh.length) throw new Error("You already fired there.");

    const before = sunkIds(target);
    const shots = fresh.map((c): Shot => ({ ...c, hit: target.ships.some((s) => shipCells(s).some((q) => sameCell(q, c))) }));
    target.received.push(...shots);
    const sunk = sunkIds(target).filter((id) => !before.includes(id)), hits = shots.filter((s) => s.hit).length;
    this.lastShot = { ...(shots.find((s) => s.hit) ?? shots[0]), id: ++this.shotCount, by: seat, sunk: sunk[0] ?? null, ...(nuke ? { nuke: { cells, hits, sunk } } : {}) };

    // La bomba no cuenta para la siguiente, y solo se guarda una.
    if (nuke) { me.nuke = false; me.streak = 0; }
    else if (this.extras && !me.nuke) {
      me.streak = hits ? me.streak + 1 : 0;
      if (me.streak >= NUKE_STREAK) { me.nuke = true; me.streak = 0; }
    }

    if (sunkIds(target).length === FLEET.length) {
      this.phase = "over";
      this.winner = seat;
    } else if (!hits) this.turn = this.other(seat); // acertar da otro disparo
  }

  /** Cambia de sitio un buque intacto, una vez por partida. Gasta el turno. */
  move(seat: Seat, ship: unknown) {
    if (this.phase !== "playing") throw new Error("The match isn't in progress.");
    if (this.turn !== seat) throw new Error("It's your rival's turn.");
    const me = this.players[seat], to = ship as Ship;
    if (!this.extras || me.moved) throw new Error("You already moved a ship this match.");
    if (!isCell(to) || typeof to.h !== "boolean" || !canMove(to, me.ships, me.received)) throw new Error("The ship can't go there.");
    me.ships = me.ships.map((s) => (s.id === to.id ? { id: s.id, x: to.x, y: to.y, h: to.h } : s));
    me.moved = true;
    this.turn = this.other(seat);
  }

  /** Se agotó el tiempo: el turno pasa sin disparar. */
  pass() { if (this.phase === "playing") this.turn = this.other(this.turn); }

  rematch(seat: Seat) {
    if (this.phase !== "over") throw new Error("The match isn't over yet.");
    this.players[seat].rematch = true;
    if (this.players.every((p) => p.rematch)) {
      for (const p of this.players) Object.assign(p, { ships: [], received: [], rematch: false, streak: 0, nuke: false, moved: false });
      this.phase = "placing";
      this.round++;
      this.lastShot = null;
    }
  }

  viewFor(seat: Seat): View {
    const side = (p: Player, own: boolean): SideView => {
      const sunk = sunkIds(p);
      const ships = own || this.phase === "over" ? p.ships : p.ships.filter((s) => sunk.includes(s.id));
      return { name: p.name, connected: p.connected, ready: p.ships.length > 0, rematch: p.rematch, ships, sunk, received: p.received, streak: p.streak, nuke: p.nuke, moved: p.moved };
    };
    const foe = this.players[this.other(seat)];
    return {
      code: this.code, seat, phase: this.phase, turn: this.turn, winner: this.winner,
      lastShot: this.lastShot, round: this.round, bot: this.bot, me: side(this.players[seat], true), foe: foe ? side(foe, false) : null,
    };
  }

  private other(seat: Seat): Seat { return seat === 0 ? 1 : 0; }
}

const isSunk = (ship: Ship, shots: Cell[]) => shipCells(ship).every((c) => shots.some((s) => sameCell(s, c)));
const sunkIds = (p: Player) => p.ships.filter((s) => isSunk(s, p.received)).map((s) => s.id);
