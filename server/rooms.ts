import { randomInt, randomUUID } from "node:crypto";
import type { Server, Socket } from "socket.io";
import { type Reply, type Seat, type Session, TURN_MS } from "../shared/rules.ts";
import { Game } from "./game.ts";

/** `ends` es null mientras quien dispara aún ve la animación anterior. */
interface Clock { timer: NodeJS.Timeout; ends: number | null }
interface Room { game: Game; tokens: string[]; sockets: (Socket | null)[]; touched: number; timed: boolean; clock: Clock | null }
const LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const IDLE_MS = 30 * 60_000;
const MAX_ROOMS = 5000;

/** `watch`: espera máxima a que termine la animación. `grace`: margen para un disparo hecho en el último instante. */
export function attachRooms(io: Server, lanUrl: string | null, { turn = TURN_MS, watch = 9000, grace = 500 } = {}) {
  const rooms = new Map<string, Room>();

  const newCode = () => {
    let code: string;
    do code = Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    while (rooms.has(code));
    return code;
  };
  const broadcast = (room: Room) => {
    room.touched = Date.now();
    room.sockets.forEach((s, seat) => s?.emit("state", room.game.viewFor(seat as Seat)));
  };
  // ---- Reloj de turno. Manda el servidor; los celulares solo lo muestran.
  const sendClock = (room: Room, to = room.sockets) => {
    const ends = room.clock?.ends;
    for (const s of to) s?.emit("clock", ends ? Math.max(0, ends - Date.now()) : null);
  };
  const setClock = (room: Room, running: boolean) => {
    clearTimeout(room.clock?.timer);
    room.clock = null;
    // Sin nadie conectado la partida queda en pausa.
    if (room.timed && room.game.phase === "playing" && room.sockets.some(Boolean)) {
      const timer = setTimeout(() => { room.game.pass(); broadcast(room); newTurn(room); }, turn + grace + (running ? 0 : watch));
      room.clock = { timer, ends: running ? Date.now() + turn : null };
    }
    sendClock(room);
  };
  /** Espera a quien dispara; si está desconectado, el tiempo corre ya. */
  const newTurn = (room: Room) => setClock(room, !room.sockets[room.game.turn]);
  const cleanName = (n: unknown) => (typeof n === "string" ? n.trim().slice(0, 14) : "") || "Capitán";
  const find = (code: unknown) => {
    const room = typeof code === "string" ? rooms.get(code.toUpperCase()) : undefined;
    if (!room) throw new Error("No existe una sala con ese código.");
    return room;
  };

  setInterval(() => {
    for (const [code, r] of rooms)
      if (!r.sockets.some(Boolean) && Date.now() - r.touched > IDLE_MS) rooms.delete(code);
  }, 60_000).unref();

  io.on("connection", (socket) => {
    let at: { room: Room; seat: Seat } | null = null;

    const release = () => {
      if (!at) return;
      const { room, seat } = at;
      at = null;
      if (room.sockets[seat] !== socket) return; // otra conexión ya tomó este puesto
      room.sockets[seat] = null;
      room.game.players[seat].connected = false;
      broadcast(room);
      if (!room.sockets.some(Boolean) || (room.game.turn === seat && room.clock && !room.clock.ends)) newTurn(room);
    };
    const sit = (room: Room, seat: Seat): Session => {
      if (at && (at.room !== room || at.seat !== seat)) release();
      const old = room.sockets[seat];
      room.sockets[seat] = socket;
      if (old && old !== socket) old.emit("closed", "Abriste esta partida en otra pestaña.");
      room.game.players[seat].connected = true;
      at = { room, seat };
      broadcast(room);
      if (room.clock) sendClock(room, [socket]); else newTurn(room);
      return { code: room.game.code, token: room.tokens[seat], lanUrl };
    };
    const enter = (room: Room, name: unknown) => {
      const seat = room.game.join(cleanName(name));
      room.tokens[seat] = randomUUID();
      return sit(room, seat);
    };
    const here = () => {
      if (!at || at.room.sockets[at.seat] !== socket) throw new Error("No estás en una sala.");
      return at;
    };
    /** Registra un mensaje con respuesta; los errores de reglas vuelven como texto. */
    const on = (event: string, fn: (p: any) => object | void) =>
      socket.on(event, (payload: unknown, ack: unknown) => {
        let reply: Reply;
        try { reply = { ok: true, ...fn(payload ?? {}) }; }
        catch (e) { reply = { ok: false, error: (e as Error).message }; }
        if (typeof ack === "function") ack(reply);
      });

    on("create", (p) => {
      if (rooms.size >= MAX_ROOMS) throw new Error("El servidor está lleno. Prueba en unos minutos.");
      const room: Room = { game: new Game(newCode()), tokens: [], sockets: [null, null], touched: Date.now(), timed: p.timed === true, clock: null };
      rooms.set(room.game.code, room);
      return enter(room, p.name);
    });
    on("join", (p) => enter(find(p.code), p.name));
    on("resume", (p) => {
      const room = find(p.code);
      const seat = room.tokens.indexOf(p.token);
      if (seat < 0) throw new Error("Esa partida ya no está disponible.");
      if (!p.takeover && room.sockets[seat]) throw new Error("Esa partida está abierta en otra pestaña.");
      return sit(room, seat as Seat);
    });
    on("place", (p) => { const { room, seat } = here(); room.game.place(seat, p.ships); broadcast(room); newTurn(room); });
    on("fire", (p) => { const { room, seat } = here(); room.game.fire(seat, p); broadcast(room); newTurn(room); });
    // Quien dispara ya ve el tablero: empieza su tiempo.
    on("ready", () => { const { room, seat } = here(); if (room.game.turn === seat && room.clock && !room.clock.ends) setClock(room, true); });
    on("rematch", () => { const { room, seat } = here(); room.game.rematch(seat); broadcast(room); });
    on("leave", () => {
      const { room, seat } = here();
      at = null;
      clearTimeout(room.clock?.timer);
      rooms.delete(room.game.code);
      room.sockets[1 - seat]?.emit("closed", `${room.game.players[seat].name} salió de la partida.`);
      room.sockets = [null, null];
    });
    socket.on("disconnect", release);
  });
}
