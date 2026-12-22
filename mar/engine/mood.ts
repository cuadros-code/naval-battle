import * as THREE from "three";

/* Ambiente de la partida: hora, tiempo y estado del mar. Los colores son lineales. */
type C = [number, number, number];
export interface Mood {
  name: string;
  /** Hacia el sol o la luna. */ sun: C;
  /** Color por intensidad de su luz. */ light: C;
  zenith: C; horizon: C; sunside: C;
  /** Halo amplio y halo cercano alrededor del astro. */ halo: C; glow: C;
  cloud: C; cloudLow: C; cloudHigh: C;
  /** Más alto, más nubes. */ cover: number;
  disc: number; stars: number;
  fog: number; haze: number;
  deep: C; body: number;
  /** Agua de la vista táctica y luz de relleno de los buques en ella. */ board: C; fill: number;
  /** Luz ambiente de la vista táctica. */ ambient: number;
  smokeAmb: C; smokeHaze: C;
  swell: number; exposure: number; tint: C; rain: number;
}
export const MOODS: Mood[] = [
  { name: "atardecer", sun: [-0.72, 0.2, -0.66], light: [1, 0.73, 0.5], zenith: [0.03, 0.07, 0.14], horizon: [0.115, 0.16, 0.205], sunside: [0.56, 0.33, 0.18], halo: [0.32, 0.16, 0.064], glow: [1.1, 0.68, 0.33],
    cloud: [1.75, 0.96, 0.5], cloudLow: [0.04, 0.056, 0.08], cloudHigh: [0.115, 0.15, 0.2], cover: 0, disc: 60, stars: 0, fog: 0.00011, haze: 0x5a534c, deep: [0.004, 0.017, 0.027], body: 1,
    board: [0.02, 0.092, 0.125], fill: 1.5, ambient: 3.6, smokeAmb: [0.25, 0.26, 0.28], smokeHaze: [0.42, 0.36, 0.32], swell: 1, exposure: 1.45, tint: [1, 1, 1], rain: 0 },
  { name: "despejado", sun: [-0.62, 0.6, -0.5], light: [1.12, 1.04, 0.92], zenith: [0.045, 0.125, 0.33], horizon: [0.2, 0.33, 0.48], sunside: [0.34, 0.42, 0.5], halo: [0.12, 0.11, 0.09], glow: [0.6, 0.55, 0.45],
    cloud: [1.2, 1.15, 1.08], cloudLow: [0.15, 0.19, 0.25], cloudHigh: [0.28, 0.34, 0.42], cover: -0.19, disc: 60, stars: 0, fog: 0.00007, haze: 0x93a9ba, deep: [0.004, 0.034, 0.07], body: 1.5,
    board: [0.02, 0.135, 0.215], fill: 1.7, ambient: 1.2, smokeAmb: [0.42, 0.46, 0.52], smokeHaze: [0.5, 0.58, 0.66], swell: 0.8, exposure: 1.12, tint: [1, 1, 1], rain: 0 },
  { name: "tormenta", sun: [-0.6, 0.42, -0.66], light: [0.3, 0.34, 0.38], zenith: [0.05, 0.063, 0.078], horizon: [0.115, 0.135, 0.15], sunside: [0.16, 0.175, 0.185], halo: [0.02, 0.022, 0.024], glow: [0, 0, 0],
    cloud: [0.34, 0.37, 0.4], cloudLow: [0.022, 0.027, 0.034], cloudHigh: [0.1, 0.115, 0.13], cover: 0.13, disc: 0, stars: 0, fog: 0.00034, haze: 0x474f54, deep: [0.006, 0.02, 0.023], body: 0.8,
    board: [0.035, 0.08, 0.092], fill: 1.7, ambient: 3.2, smokeAmb: [0.2, 0.22, 0.24], smokeHaze: [0.14, 0.16, 0.175], swell: 1.65, exposure: 1.7, tint: [0.94, 1.01, 1.05], rain: 1 },
  { name: "noche", sun: [-0.6, 0.34, -0.72], light: [0.12, 0.155, 0.23], zenith: [0.003, 0.006, 0.016], horizon: [0.012, 0.02, 0.037], sunside: [0.022, 0.032, 0.055], halo: [0.02, 0.028, 0.044], glow: [0.05, 0.065, 0.09],
    cloud: [0.11, 0.14, 0.21], cloudLow: [0.003, 0.005, 0.009], cloudHigh: [0.011, 0.016, 0.027], cover: -0.1, disc: 5, stars: 1, fog: 0.00012, haze: 0x0d141f, deep: [0.0008, 0.003, 0.007], body: 0.18,
    board: [0.01, 0.045, 0.085], fill: 1.5, ambient: 6, smokeAmb: [0.03, 0.036, 0.05], smokeHaze: [0.02, 0.028, 0.045], swell: 0.9, exposure: 2.5, tint: [0.92, 0.99, 1.1], rain: 0 },
];
/** Los dos jugadores comparten código y ronda, así que ven el mismo ambiente. */
export function moodOf(code: string | null | undefined, round = 0): Mood {
  if (!code) return MOODS[0];
  let h = 7;
  for (const c of code.toUpperCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return MOODS[(h + round) % MOODS.length];
}
/** Valores vivos, compartidos por referencia con los materiales. */
export const SUN = new THREE.Vector3(...MOODS[0].sun).normalize();
export const SUN_COLOR = new THREE.Color(...MOODS[0].light);
/** Humedad de cubiertas y cascos bajo la lluvia. */
export const WET = { value: 0 };
