import * as THREE from "three";

export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function dataTexture(data: Uint8Array<ArrayBuffer>, n: number, repeat = true) {
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Ruido fractal que se repite sin costura. */
function tiledNoise(n: number, base: number, octaves: number, seed: number) {
  const r = rng(seed), out = new Float32Array(n * n);
  let amp = 1, sum = 0;
  for (let o = 0, f = base; o < octaves; o++, f *= 2, amp *= 0.5) {
    const g = Float32Array.from({ length: f * f }, r);
    sum += amp;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = (x / n) * f, v = (y / n) * f, i = Math.floor(u), j = Math.floor(v);
      const a = u - i, b = v - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
      const i1 = (i + 1) % f, j1 = (j + 1) % f;
      out[y * n + x] += amp * ((g[j * f + i] * (1 - s) + g[j * f + i1] * s) * (1 - t) + (g[j1 * f + i] * (1 - s) + g[j1 * f + i1] * s) * t);
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

export function noiseTexture() {
  const n = 256, layers = [tiledNoise(n, 4, 6, 1), tiledNoise(n, 16, 4, 2), tiledNoise(n, 8, 5, 3), tiledNoise(n, 64, 2, 4)];
  const d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) for (let c = 0; c < 4; c++) d[i * 4 + c] = Math.max(0, Math.min(255, ((layers[c][i] - 0.5) * 1.7 + 0.5) * 255));
  return dataTexture(d, n);
}

function fft(re: Float32Array, im: Float32Array, off: number, stride: number, n: number) {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = off + i * stride, b = off + j * stride;
      [re[a], re[b]] = [re[b], re[a]]; [im[a], im[b]] = [im[b], im[a]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (2 * Math.PI) / len;
    for (let i = 0; i < n; i += len) for (let k = 0; k < len / 2; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
      const a = off + (i + k) * stride, b = off + (i + k + len / 2) * stride;
      const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr;
      re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
    }
  }
}

/** Oleaje fino: espectro de Phillips a pendientes (RG), espuma (B) y altura (A), en mosaico. */
export function seaTexture() {
  const n = 256, r = rng(77), N = n * n;
  const gauss = () => Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r());
  const H = [new Float32Array(N), new Float32Array(N)], X = [new Float32Array(N), new Float32Array(N)], Z = [new Float32Array(N), new Float32Array(N)];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const kx = i < n / 2 ? i : i - n, kz = j < n / 2 ? j : j - n, k = Math.hypot(kx, kz), p = j * n + i;
    if (k < 1.5) continue;
    const dir = (kx * 0.8 + kz * 0.6) / k;
    const amp = Math.sqrt((Math.exp(-20 / (k * k)) / k ** 3.7) * (0.12 + dir * dir)) * Math.exp(-((k / 95) ** 2));
    const a = gauss() * amp, b = gauss() * amp;
    H[0][p] = a; H[1][p] = b;
    X[0][p] = -kx * b; X[1][p] = kx * a;
    Z[0][p] = -kz * b; Z[1][p] = kz * a;
  }
  for (const [re, im] of [H, X, Z]) {
    for (let y = 0; y < n; y++) fft(re, im, y * n, 1, n);
    for (let x = 0; x < n; x++) fft(re, im, x, n, n);
  }
  const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / N);
  const sh = rms(H[0]), ss = (rms(X[0]) + rms(Z[0])) / 2;
  const d = new Uint8Array(N * 4), q = (v: number) => Math.max(0, Math.min(255, Math.round((v * 0.5 + 0.5) * 255)));
  for (let p = 0; p < N; p++) {
    const h = H[0][p] / sh, sx = X[0][p] / ss, sz = Z[0][p] / ss;
    d.set([q(sx / 3.5), q(sz / 3.5), q((h * 0.6 + Math.hypot(sx, sz) * 0.35 - 0.6) / 2), q(h / 3.5)], p * 4);
  }
  return dataTexture(d, n);
}

/** Cuatro nubes de humo: densidad (R), normal (GB) y detalle (A). */
export function puffTexture() {
  const S = 128, n = S * 2, d = new Uint8Array(n * n * 4);
  for (let k = 0; k < 4; k++) {
    const a = tiledNoise(S, 4, 5, 20 + k), b = tiledNoise(S, 8, 4, 40 + k), h = new Float32Array(S * S);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x + 0.5) / S * 2 - 1, v = (y + 0.5) / S * 2 - 1, i = y * S + x;
      const rad = Math.hypot(u, v) + (a[i] - 0.5) * 0.95 + (b[i] - 0.5) * 0.3;
      const edge = Math.min(1, Math.max(0, (0.97 - Math.hypot(u, v)) * 6));
      h[i] = Math.max(0, Math.min(1, (0.86 - rad) * 1.75)) * edge;
    }
    const ox = (k % 2) * S, oy = (k >> 1) * S;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const at = (i: number, j: number) => {
        const cx = Math.max(0, Math.min(S - 1, i)), cy = Math.max(0, Math.min(S - 1, j)), p = cy * S + cx;
        return Math.sqrt(h[p]) + b[p] * 0.35;
      };
      const nx = (at(x - 2, y) - at(x + 2, y)) * 2.6, ny = (at(x, y - 2) - at(x, y + 2)) * 2.6, l = Math.hypot(nx, ny, 1);
      d.set([h[y * S + x] * 255, (nx / l * 0.5 + 0.5) * 255, (ny / l * 0.5 + 0.5) * 255, b[y * S + x] * 255], ((oy + y) * n + ox + x) * 4);
    }
  }
  return dataTexture(d, n, false);
}
