import {
  type Cell, type LastShot, type Phase, type Seat, type Ship, type Shot, type SideView, type View,
  FLEET, isCell, sameCell, shipCells, validFleet,
} from "../shared/rules.ts";

interface Player { name: string; connected: boolean; ships: Ship[]; received: Shot[]; rematch: boolean }

/** Una partida. Lanza Error con mensaje para el jugador si la jugada no es legal. */
export class Game {
  players: Player[] = [];
  phase: Phase = "lobby";
  turn: Seat = 0;
  winner: Seat | null = null;
  lastShot: LastShot | null = null;
  private shotCount = 0;
  code: string;

  constructor(code: string) { this.code = code; }

  join(name: string): Seat {
    if (this.players.length === 2) throw new Error("Esa sala ya tiene dos jugadores.");
    this.players.push({ name, connected: true, ships: [], received: [], rematch: false });
    if (this.players.length === 2) this.phase = "placing";
    return (this.players.length - 1) as Seat;
  }

  place(seat: Seat, ships: unknown) {
    if (this.phase !== "placing") throw new Error("Ahora no se pueden colocar barcos.");
    if (!validFleet(ships)) throw new Error("La flota no es válida.");
    this.players[seat].ships = ships.map(({ id, x, y, h }) => ({ id, x, y, h }));
    if (this.players.every((p) => p.ships.length)) {
      // Empieza quien perdió la anterior; en la primera, al azar.
      this.turn = this.winner === null ? (Math.random() < 0.5 ? 0 : 1) : this.other(this.winner);
      this.winner = null;
      this.phase = "playing";
    }
  }

  fire(seat: Seat, cell: unknown) {
    if (this.phase !== "playing") throw new Error("La partida no está en juego.");
    if (this.turn !== seat) throw new Error("Es el turno de tu rival.");
    if (!isCell(cell)) throw new Error("Casilla no válida.");
    const target = this.players[this.other(seat)];
    if (target.received.some((s) => sameCell(s, cell))) throw new Error("Ya disparaste ahí.");

    const ship = target.ships.find((s) => shipCells(s).some((c) => sameCell(c, cell)));
    const shot: Shot = { x: cell.x, y: cell.y, hit: !!ship };
    target.received.push(shot);
    const sunk = ship && isSunk(ship, target.received) ? ship.id : null;
    this.lastShot = { ...shot, id: ++this.shotCount, by: seat, sunk };

    if (sunkIds(target).length === FLEET.length) {
      this.phase = "over";
      this.winner = seat;
    } else if (!shot.hit) this.turn = this.other(seat); // acertar da otro disparo
  }

  /** Se agotó el tiempo: el turno pasa sin disparar. */
  pass() { if (this.phase === "playing") this.turn = this.other(this.turn); }

  rematch(seat: Seat) {
    if (this.phase !== "over") throw new Error("La partida no ha terminado.");
    this.players[seat].rematch = true;
    if (this.players.every((p) => p.rematch)) {
      for (const p of this.players) Object.assign(p, { ships: [], received: [], rematch: false });
      this.phase = "placing";
      this.lastShot = null;
    }
  }

  viewFor(seat: Seat): View {
    const side = (p: Player, own: boolean): SideView => {
      const sunk = sunkIds(p);
      const ships = own || this.phase === "over" ? p.ships : p.ships.filter((s) => sunk.includes(s.id));
      return { name: p.name, connected: p.connected, ready: p.ships.length > 0, rematch: p.rematch, ships, sunk, received: p.received };
    };
    const foe = this.players[this.other(seat)];
    return {
      code: this.code, seat, phase: this.phase, turn: this.turn, winner: this.winner,
      lastShot: this.lastShot, me: side(this.players[seat], true), foe: foe ? side(foe, false) : null,
    };
  }

  private other(seat: Seat): Seat { return seat === 0 ? 1 : 0; }
}

const isSunk = (ship: Ship, shots: Cell[]) => shipCells(ship).every((c) => shots.some((s) => sameCell(s, c)));
const sunkIds = (p: Player) => p.ships.filter((s) => isSunk(s, p.received)).map((s) => s.id);
