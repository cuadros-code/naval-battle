import * as THREE from "three";
import { SIZE } from "../shared/rules.ts";

export const SHEET = { w: 12.6, h: 14.6 };
const PX = 100;

function canvas(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const el = document.createElement("canvas");
  el.width = w; el.height = h;
  draw(el.getContext("2d")!);
  const t = new THREE.CanvasTexture(el);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Hoja cuadriculada (propia) o papel carbón (rival), con coordenadas a mano. */
export function sheetTexture(kind: "me" | "foe", title: string) {
  const mine = kind === "me";
  const ink = mine ? "#1c2f73" : "#ffffff";
  return canvas(SHEET.w * PX, SHEET.h * PX, (c) => {
    const { width: W, height: H } = c.canvas;
    const x0 = W / 2 - 500, y0 = H / 2 - 500;
    c.fillStyle = mine ? "#fbfcff" : "#233c93";
    c.fillRect(0, 0, W, H);
    c.lineWidth = 2;
    c.strokeStyle = mine ? "#c3d5f3" : "#3b56b4";
    c.beginPath();
    for (let x = x0 % 50; x < W; x += 50) { c.moveTo(x, 0); c.lineTo(x, H); }
    for (let y = y0 % 50; y < H; y += 50) { c.moveTo(0, y); c.lineTo(W, y); }
    c.stroke();
    c.strokeStyle = ink;
    c.globalAlpha = mine ? 0.55 : 0.6;
    c.lineWidth = 3;
    c.beginPath();
    for (let i = 1; i < SIZE; i++) {
      c.moveTo(x0 + i * 100, y0); c.lineTo(x0 + i * 100, y0 + 1000);
      c.moveTo(x0, y0 + i * 100); c.lineTo(x0 + 1000, y0 + i * 100);
    }
    c.stroke();
    c.globalAlpha = 1;
    c.lineWidth = 8;
    c.strokeRect(x0, y0, 1000, 1000);
    c.fillStyle = ink;
    c.textAlign = "center"; c.textBaseline = "middle";
    c.font = "700 62px Kalam";
    for (let i = 0; i < SIZE; i++) {
      c.fillText("ABCDEFGHIJ"[i], x0 + i * 100 + 50, y0 - 42);
      c.fillText(String(i + 1), x0 - 56, y0 + i * 100 + 56);
    }
    c.font = "700 84px Kalam";
    c.fillText(title, W / 2, 92, W - 200);
  });
}

const scribble = (color: string, draw: (c: CanvasRenderingContext2D) => void) =>
  canvas(128, 128, (c) => { c.strokeStyle = color; c.lineWidth = 15; c.lineCap = "round"; draw(c); });
const cross = (c: CanvasRenderingContext2D) => {
  c.beginPath();
  c.moveTo(24, 20); c.quadraticCurveTo(70, 58, 106, 108);
  c.moveTo(104, 24); c.quadraticCurveTo(58, 66, 20, 102);
  c.stroke();
};
const ring = (c: CanvasRenderingContext2D) => {
  c.lineWidth = 11;
  c.beginPath(); c.ellipse(64, 64, 33, 30, 0.4, 0.2, Math.PI * 2 + 0.5); c.stroke();
};
export const marks = {
  hitMe: scribble("#e2382d", cross),
  hitFoe: scribble("#ff6a55", cross),
  missMe: scribble("#3f63c9", ring),
  missFoe: scribble("#d8e3ff", ring),
};
export const aimTexture = scribble("#ffd23e", (c) => {
  c.lineWidth = 12;
  c.beginPath(); c.arc(64, 64, 40, 0, 7); c.stroke();
  c.beginPath();
  for (const [a, b, d, e] of [[64, 4, 64, 40], [64, 88, 64, 124], [4, 64, 40, 64], [88, 64, 124, 64]]) { c.moveTo(a, b); c.lineTo(d, e); }
  c.stroke();
});

/** Hoja con una esquina levantada. */
export const sheetGeometry = (() => {
  const g = new THREE.PlaneGeometry(SHEET.w, SHEET.h, 42, 48).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const d = p.getX(i) / (SHEET.w / 2) + p.getZ(i) / (SHEET.h / 2) - 1.62;
    if (d > 0) p.setY(i, d * d * 9);
  }
  g.computeVertexNormals();
  return g;
})();

/** Barco de papel plegado: casco en V y una vela triangular por cada par de casillas. */
export const boatGeometry = [2, 3, 4, 5].reduce((all, len) => {
  type P = [number, number, number];
  const h = len / 2 - 0.08, w = 0.4, v: number[] = [];
  const tri = (...ps: P[]) => ps.forEach((p) => v.push(...p));
  const TL: P = [-h, 0.62, 0], TR: P = [h, 0.62, 0], KL: P = [-h * 0.62, 0.02, 0], KR: P = [h * 0.62, 0.02, 0];
  for (const s of [1, -1]) {
    const ML: P = [-h * 0.5, 0.36, s * w], MR: P = [h * 0.5, 0.36, s * w];
    tri(TL, KL, ML); tri(KL, KR, MR); tri(KL, MR, ML); tri(KR, TR, MR);
  }
  const hull = v.splice(0);
  const sails = len === 5 ? 3 : len === 4 ? 2 : 1;
  for (let i = 0; i < sails; i++) {
    const x = (i - (sails - 1) / 2) * 1.05, b = 0.54, top = i === Math.floor(sails / 2) ? 1.3 : 1.05;
    for (const s of [1, -1]) {
      tri([x - b, 0.16, 0], [x, 0.16, s * 0.3], [x, top, 0]);
      tri([x + b, 0.16, 0], [x, top, 0], [x, 0.16, s * 0.3]);
    }
  }
  const solid = (points: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    g.computeVertexNormals();
    return g;
  };
  all[len] = { hull: solid(hull), sails: solid(v) };
  return all;
}, {} as Record<number, { hull: THREE.BufferGeometry; sails: THREE.BufferGeometry }>);

/** Bola de papel arrugado. */
export const ballGeometry = (() => {
  const g = new THREE.IcosahedronGeometry(0.42, 2);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + 0.16 * Math.sin(v.x * 23 + v.y * 17) * Math.cos(v.z * 19));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
})();
