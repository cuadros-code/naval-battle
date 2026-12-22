import { io } from "socket.io-client";
import { create } from "zustand";
import { type Cell, type LastShot, type Level, type Reply, type Session, type Ship, type View, randomFleet } from "../shared/rules.ts";
import { DEFAULT_NAME, LEVELS, fromServer, tr } from "./i18n.ts";
import { sounds } from "./sound.ts";

export type Side = "me" | "foe";
export interface Effect extends LastShot { board: Side }
interface State {
  online: boolean;
  /** Intentando volver a una partida guardada. */
  resuming: boolean;
  session: Session | null;
  view: View | null;
  /** Hoja que muestra la cámara. */
  look: Side;
  aim: Cell | null;
  /** El próximo disparo es la bomba nuclear, y si sus dos casillas van en horizontal. */
  nuke: boolean;
  across: boolean;
  draft: Ship[];
  /** Eligiendo el nuevo puesto de un buque propio, y ese puesto si ya hay uno válido. */
  moving: boolean;
  moveTo: Ship | null;
  /** Hay una animación en curso o un disparo sin confirmar. */
  busy: boolean;
  flying: Effect | null;
  impact: Effect | null;
  notice: string | null;
  /** Fin del turno en el reloj de este equipo, o null si no corre. */
  ends: number | null;
}
export const useGame = create<State>(() => ({
  online: false, resuming: false, session: null, view: null, look: "me", aim: null, nuke: false, across: true, moving: false, moveTo: null,
  draft: randomFleet(), busy: false, flying: null, impact: null, notice: null, ends: null,
}));
const { setState: set, getState: get } = useGame;

/** Ritmo y sonido de cada disparo. Cada versión del juego puede sustituirlos. */
export const stage = {
  sounds: sounds as Record<keyof typeof sounds, () => void>,
  timing: (e: Effect) => ({ pan: 700, fly: 700, hold: e.sunk !== null ? 1500 : 850 }),
  /** Las partidas creadas aquí tienen tiempo límite por turno. */
  timed: false,
};
let endWait: (() => void) | null = null;
/** Adelanta la animación en curso. */
export const skip = () => endWait?.();
const pause = (ms: number) => new Promise<void>((r) => {
  const done = () => { clearTimeout(t); endWait = null; r(); };
  const t = setTimeout(done, ms);
  endWait = done;
});

const socket = io({ autoConnect: false, reconnectionDelayMax: 2000 });

let noticeTimer = 0;
export function notify(notice: string) {
  set({ notice });
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => set({ notice: null }), 3500);
}

async function send<T = object>(event: string, payload: object = {}): Promise<Reply<T>> {
  if (!socket.connected) return { ok: false, error: tr("Connection lost. Retrying…", "Sin conexión. Reintentando…") };
  try {
    const r: Reply<T> = await socket.timeout(5000).emitWithAck(event, payload);
    return r.ok ? r : { ok: false, error: fromServer(r.error) };
  }
  catch { return { ok: false, error: tr("The server isn't responding. Try again.", "El servidor no responde. Prueba otra vez.") }; }
}

// ---- Sesión: sessionStorage distingue pestañas; localStorage sobrevive a cerrar el navegador.
const KEY = "battle-paper";
function saved(): { s: Session; takeover: boolean } | null {
  const tab = sessionStorage.getItem(KEY), device = localStorage.getItem(KEY);
  const raw = tab ?? device;
  return raw ? { s: JSON.parse(raw), takeover: !!tab } : null;
}
function save(session: Session) {
  sessionStorage.setItem(KEY, JSON.stringify(session));
  localStorage.setItem(KEY, JSON.stringify(session));
  history.replaceState(null, "", `?sala=${session.code}`);
  set({ session });
}
function goHome(message?: string) {
  sessionStorage.removeItem(KEY);
  localStorage.removeItem(KEY);
  history.replaceState(null, "", location.pathname);
  queue.length = 0;
  set({ session: null, view: null, look: "me", aim: null, nuke: false, moving: false, moveTo: null, draft: randomFleet(), flying: null, impact: null, busy: false, ends: null });
  if (message) notify(message);
}
export const invitedTo = () => new URLSearchParams(location.search).get("sala")?.toUpperCase() ?? "";

async function enter(event: "create" | "join", payload: object) {
  const r = await send<Session>(event, payload);
  if (r.ok) save({ code: r.code, token: r.token, lanUrl: r.lanUrl });
  else notify(r.error);
}
export const createRoom = (name: string, bot?: Level) => enter("create", { name: name.trim() || DEFAULT_NAME, timed: stage.timed, bot });
export const joinRoom = (code: string, name: string) => enter("join", { code, name: name.trim() || DEFAULT_NAME });

export async function placeFleet() {
  const r = await send("place", { ships: get().draft });
  if (!r.ok) notify(r.error);
}
export async function fire() {
  const { aim, busy, nuke, across } = get();
  if (!aim || busy) return;
  set({ busy: true });
  const r = await send("fire", nuke ? { ...aim, nuke, h: across } : aim);
  if (r.ok) set({ aim: null, nuke: false });
  else { set({ busy: false }); notify(r.error); }
}
/** Confirma el cambio de posición. */
export async function moveShip() {
  const { moveTo, busy } = get();
  if (!moveTo || busy) return;
  set({ busy: true });
  const r = await send("move", moveTo);
  if (!r.ok) { set({ busy: false }); notify(r.error); }
}
export async function askRematch() {
  const r = await send("rematch");
  if (!r.ok) notify(r.error);
}
export async function leave() { await send("leave"); goHome(); }

// ---- Los estados se muestran en orden, esperando a que cada disparo termine de verse.
const queue: View[] = [];
let draining = false;
async function drain() {
  if (draining) return;
  draining = true;
  while (queue.length) await present(queue.shift()!);
  draining = false;
  const { view } = get();
  if (view?.phase === "playing" && (view.turn === view.seat || view.bot != null)) socket.emit("ready"); // la máquina espera a que se vea su turno
}
async function present(next: View) {
  const prev = get().view;
  const shot = next.lastShot;
  const turnLook: Side = next.phase === "over" || (next.phase === "playing" && next.turn === next.seat) ? "foe" : "me";
  if (prev?.phase === "playing" && shot && shot.id > (prev.lastShot?.id ?? 0)) {
    const board: Side = shot.by === next.seat ? "foe" : "me";
    const effect = { ...shot, board };
    const { sounds } = stage, time = stage.timing(effect);
    set({ busy: true });
    if (get().look !== board) { set({ look: board }); await pause(time.pan); }
    set({ flying: effect, notice: null });
    sounds.throw();
    await pause(time.fly);
    if (!get().session) return;
    set({ view: { ...next, turn: prev.turn, phase: "playing", winner: null }, flying: null, impact: effect });
    sounds[shot.sunk !== null ? "sunk" : shot.hit ? "hit" : "miss"]();
    if (shot.hit) navigator.vibrate?.(shot.sunk !== null ? [80, 50, 160] : 70);
    await pause(time.hold);
    if (!get().session) return;
    if (next.phase === "over") sounds[next.winner === next.seat ? "win" : "lose"]();
    else if (next.turn !== prev.turn && next.turn === next.seat) sounds.turn();
    if (next.phase === "playing" && next.me.nuke && !prev.me.nuke) notify(tr("Two hits in a row: you have a nuclear bomb.", "Dos impactos seguidos: tienes una bomba nuclear."));
    if (next.phase === "playing" && next.foe?.nuke && !prev.foe?.nuke) notify(tr(`${next.foe.name} has a nuclear bomb.`, `${next.foe.name} tiene una bomba nuclear.`));
    set({ view: next, look: turnLook, busy: false });
    return;
  }
  if (next.phase === "placing" && prev?.phase !== "placing") set({ draft: randomFleet(), aim: null, nuke: false, impact: null });
  if (prev && (prev.turn !== next.turn || prev.phase !== next.phase)) set({ moving: false, moveTo: null });
  const sailed = !prev || prev.phase !== "playing" ? null : next.me.moved && !prev.me.moved ? "me" : next.foe?.moved && !prev.foe?.moved ? "foe" : null;
  if (sailed) notify(sailed === "me" ? tr("Your ship is in its new position.", "Tu buque ya está en su nuevo puesto.") : tr(`${next.foe!.name} moved a ship. Your turn.`, `${next.foe!.name} movió un buque. Te toca.`));
  if (sailed === "foe") stage.sounds.turn();
  // Cambió el turno sin disparo ni movimiento: se agotó el tiempo.
  if (!sailed && prev?.phase === "playing" && next.phase === "playing" && prev.turn !== next.turn) {
    const late = prev.turn === prev.seat;
    notify(late ? tr("Time's up. You lose your turn.", "Se acabó tu tiempo. Pierdes el turno.") : tr(`${next.foe!.name} ran out of time. Your turn.`, `A ${next.foe!.name} se le acabó el tiempo. Te toca.`));
    if (late) set({ aim: null }); // si se le acabó al rival, se conserva el blanco preparado
    if (!late) stage.sounds.turn();
  }
  const changed = !prev || prev.phase !== next.phase || prev.turn !== next.turn;
  set({ view: next, busy: false, ...(changed && { look: turnLook }) });
}

export function start() {
  if (saved()) set({ resuming: true });
  socket.on("connect", async () => {
    const old = saved();
    const invite = invitedTo();
    // Una invitación a otra sala tiene prioridad sobre la partida guardada.
    if (old && (old.takeover || !invite || invite === old.s.code)) {
      const r = await send<Session>("resume", { ...old.s, takeover: old.takeover });
      if (r.ok) save({ code: r.code, token: r.token, lanUrl: r.lanUrl });
      else if (old.takeover) goHome(r.error);
      // Si otra pestaña del mismo equipo la tiene abierta, no se toca su sesión.
    }
    set({ online: true, resuming: false });
  });
  socket.on("disconnect", () => set({ online: false }));
  socket.on("state", (v: View) => { if (v.bot != null && v.foe) v.foe.name = LEVELS[v.bot]; queue.push(v); void drain(); });
  socket.on("clock", (left: number | null) => set({ ends: left === null ? null : performance.now() + left }));
  socket.on("closed", (message: string) => goHome(fromServer(message)));
  // Al desbloquear el celular, reconectar sin esperar.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !socket.connected) socket.connect(); });
  socket.connect();
}
