import { type Leg, type Plan, profile } from "./flight.ts";
import { lang, tr } from "../../src/i18n.ts";

/* Datos del vuelo sobre la imagen. Se escribe directo en la página para no pasar por React en cada fotograma. */
const el = (id: string) => document.getElementById(id)!;
const LABEL: Record<Leg, [string, string]> = tr({ climb: ["Climb and turn", "Ballistic path"], skim: ["Sea-skimming", "Falling on target"], seeker: ["Infrared seeker", "Observation drone"], chase: ["Incoming missile", ""], defence: ["Missile defense", ""], end: ["Terminal phase", "Terminal phase"] },
  { climb: ["Ascenso y viraje", "Trayectoria balística"], skim: ["Vuelo rasante", "Caída sobre el blanco"], seeker: ["Buscador infrarrojo", "Dron de observación"], chase: ["Misil entrante", ""], defence: ["Defensa antimisiles", ""], end: ["Fase terminal", "Fase terminal"] });
document.querySelectorAll("#flight dt").forEach((dt, i) => { dt.textContent = tr(["Distance", "Speed", "Altitude"], ["Distancia", "Velocidad", "Altitud"])[i]; });
const W = 300, H = 46, py = (h: number) => H - 5 - h * (H - 12);
let shape = "", last = 0;

export function showFlight(p: Plan | null, leg: Leg, at: { x: number; y: number; z: number } | null, speed: number, lock: { x: number; y: number; close: number } | null) {
  const box = el("flight"), mark = el("lock");
  box.hidden = !p; mark.hidden = !lock;
  if (lock) { const s = 190 - lock.close * 110; mark.style.transform = `translate(${lock.x}px,${lock.y}px) translate(-50%,-50%)`; mark.style.width = mark.style.height = `${s}px`; }
  if (!p || !at) { shape = ""; return; }
  const dist = Math.hypot(p.to.x - at.x, p.to.z - at.z), x = Math.min(1, Math.max(0, 1 - dist / p.range));
  if (shape !== p.weapon) {
    shape = p.weapon; last = 0;
    const d = Array.from({ length: 121 }, (_, i) => `${i ? "L" : "M"}${(i / 120) * W} ${py(profile(p.weapon, i / 120)).toFixed(1)}`).join("");
    el("path").setAttribute("d", d); el("done").setAttribute("d", d);
    box.classList.toggle("enemy", p.weapon === "inbound");
  }
  el("cut").setAttribute("width", String(x * W));
  el("dot").setAttribute("cx", String(x * W)); el("dot").setAttribute("cy", String(py(profile(p.weapon, x))));
  const now = performance.now(); if (now - last < 90) return; last = now; // cifras legibles
  el("leg").textContent = LABEL[leg][p.weapon === "shell" ? 1 : 0];
  el("dist").textContent = dist >= 1000 ? `${(dist / 1000).toFixed(1).replace(".", tr(".", ","))} km` : `${Math.round(dist / 10) * 10} m`;
  el("speed").textContent = `${(Math.round((speed * 3.6) / 10) * 10).toLocaleString(lang)} km/h`;
  el("alt").textContent = `${Math.max(0, Math.round(at.y))} m`;
}
