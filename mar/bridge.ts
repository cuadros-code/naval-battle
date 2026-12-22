import { create } from "zustand";
import { type Cell, isCell, nukeCells } from "../shared/rules.ts";
import { useGame } from "../src/store.ts";

/** Puesto de tiro: `inside` es la orden de estar en la sala de mando; `firing`, que la cámara sigue en ella (también al disparar). */
export const useBridge = create<{ inside: boolean; firing: boolean; vessel: number; fast: boolean; film: boolean }>(() => ({ film: localStorage.getItem("film") === "1", fast: matchMedia("(prefers-reduced-motion: reduce)").matches, inside: false, firing: false, vessel: 1 }));
/** `film`: ver el vuelo completo de cada disparo. Lo elige cada jugador en su equipo. */
export const setFilm = (film: boolean) => { localStorage.setItem("film", film ? "1" : "0"); useBridge.setState({ film }); };
export const enterBridge = () => useBridge.setState({ inside: true });
export const leaveBridge = () => useBridge.setState({ inside: false });

/** Estoy viendo el tablero rival y puedo marcar en él, también mientras juega el otro. */
export function aiming() {
  const { view, look, busy } = useGame.getState();
  return view?.phase === "playing" && look === "foe" && !busy;
}
export const isUsed = (c: Cell) => !!useGame.getState().view?.foe?.received.some((r) => r.x === c.x && r.y === c.y);
/** Casillas que abarca el blanco: una, o dos con la bomba nuclear. */
export function targets(c: Cell): Cell[] { const { nuke, across } = useGame.getState(); return nuke ? nukeCells(c, across) : [c]; }
/** ¿Se puede disparar ahí? La bomba puede cubrir una casilla usada, no dos. */
export const canHit = (c: Cell) => { const t = targets(c); return t.every(isCell) && !t.every(isUsed); };
/** Blanco válido más cercano al punto (x, y), medido en casillas. */
export function nearestTarget(x: number, y: number): Cell | null {
  let best: Cell | null = null, min = Infinity;
  for (let i = 0; i < 100; i++) {
    const c = { x: i % 10, y: Math.floor(i / 10) }, t = targets(c), d = ((c.x + t[t.length - 1].x + 1) / 2 - x) ** 2 + ((c.y + t[t.length - 1].y + 1) / 2 - y) ** 2;
    if (d < min - 1e-9 && canHit(c)) { min = d; best = c; }
  }
  return best;
}
/** Arma o guarda la bomba, o la gira, y ajusta el blanco ya marcado. */
export function setNuke(nuke: boolean, across = useGame.getState().across) {
  const { aim } = useGame.getState();
  useGame.setState({ nuke, across });
  if (aim && !canHit(aim)) useGame.setState({ aim: nearestTarget(aim.x + 0.5, aim.y + 0.5) });
}
