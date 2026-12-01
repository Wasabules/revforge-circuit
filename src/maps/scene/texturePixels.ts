// Les pixels des textures du décor, sans three.js : la page ou un worker les calcule. Tout est répétable sans couture, et pur.
import { Rng, clamp } from '../kit/num.ts';

/** Un bruit de gradient répétable de `period` cases, lu en cases. */
export class TileNoise {
  private readonly g: Float32Array;
  private readonly period: number;
  constructor(period: number, seed: number) {
    const rng = new Rng(seed);
    this.period = period;
    this.g = new Float32Array(2 * period * period);
    for (let i = 0; i < period * period; i++) {
      const a = rng.next() * 2 * Math.PI;
      this.g[2 * i] = Math.cos(a);
      this.g[2 * i + 1] = Math.sin(a);
    }
  }
  at(x: number, y: number): number {
    const p = this.period, g = this.g;
    const fx0 = Math.floor(x), fy0 = Math.floor(y);
    const fx = x - fx0, fy = y - fy0;
    const ix = ((fx0 % p) + p) % p, iy = ((fy0 % p) + p) % p;
    const jx = ix + 1 === p ? 0 : ix + 1, jy = iy + 1 === p ? 0 : iy + 1;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = 2 * (iy * p + ix), b = 2 * (iy * p + jx), c = 2 * (jy * p + ix), d = 2 * (jy * p + jx);
    const n00 = g[a] * fx + g[a + 1] * fy, n10 = g[b] * (fx - 1) + g[b + 1] * fy;
    const n01 = g[c] * fx + g[c + 1] * (fy - 1), n11 = g[d] * (fx - 1) + g[d + 1] * (fy - 1);
    return 1.5 * (n00 + u * (n10 - n00) + v * (n01 - n00 + u * (n00 - n10 - n01 + n11)));
  }
}

/** Un champ répétable, par octaves : `base` cases sur la largeur. */
export function tileFbm(size: number, base: number, octaves: number, seed: number, gain = 0.5): Float32Array {
  const out = new Float32Array(size * size);
  let amp = 1, norm = 0, p = base;
  for (let o = 0; o < octaves && p <= size / 2; o++, p *= 2) {
    const n = new TileNoise(p, seed + 17 * o);
    const k = p / size;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) out[y * size + x] += amp * n.at((x + 0.5) * k, (y + 0.5) * k);
    norm += amp;
    amp *= gain;
  }
  for (let i = 0; i < out.length; i++) out[i] /= norm;
  return out;
}

/** Des cellules répétables (Worley) : distance au plus proche germe, au second, et l'identité du plus proche. */
function cells(size: number, count: number, seed: number, jitter = 0.9): { f1: Float32Array; f2: Float32Array; id: Float32Array } {
  const rng = new Rng(seed);
  const px = new Float32Array(count * count), py = new Float32Array(count * count), v = new Float32Array(count * count);
  for (let i = 0; i < px.length; i++) {
    px[i] = 0.5 + (rng.next() - 0.5) * jitter;
    py[i] = 0.5 + (rng.next() - 0.5) * jitter;
    v[i] = rng.next();
  }
  const f1 = new Float32Array(size * size), f2 = new Float32Array(size * size), id = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = (x * count) / size, w = (y * count) / size;
    const iu = Math.floor(u), iw = Math.floor(w);
    let a = 9, b = 9, best = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const k = ((iw + j + count) % count) * count + ((iu + i + count) % count);
      const dx = iu + i + px[k] - u, dy = iw + j + py[k] - w;
      const d = dx * dx + dy * dy;
      if (d < a) {
        b = a;
        a = d;
        best = v[k];
      } else if (d < b) b = d;
    }
    const o = y * size + x;
    f1[o] = Math.sqrt(a);
    f2[o] = Math.sqrt(b);
    id[o] = best;
  }
  return { f1, f2, id };
}

/** Range une couche : teinte (0,5 : neutre), hauteur, et la normale tirée de la hauteur. `relief` : la hauteur totale, en pixels. */
function layer(size: number, tint: Float32Array, height: Float32Array, relief: number, out: Uint8Array, offset: number): void {
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = y * size + x;
    const l = height[y * size + ((x + size - 1) % size)], r = height[y * size + ((x + 1) % size)];
    const d = height[((y + size - 1) % size) * size + x], u = height[((y + 1) % size) * size + x];
    const nx = (l - r) * 0.5 * relief, ny = (d - u) * 0.5 * relief;
    const k = 1 / Math.sqrt(1 + nx * nx + ny * ny);
    const q = offset + 4 * o;
    out[q] = clamp(Math.round(255 * tint[o]), 0, 255);
    out[q + 1] = clamp(Math.round(255 * height[o]), 0, 255);
    out[q + 2] = clamp(Math.round(127.5 + 127.5 * nx * k), 0, 255);
    out[q + 3] = clamp(Math.round(127.5 + 127.5 * ny * k), 0, 255);
  }
}

/** Les couches du détail, dans cet ordre ; une répétition fait 2,4 m au sol. */
export const DETAIL = { asphalt: 0, concrete: 1, gravel: 2, dirt: 3, grass: 4, rock: 5 } as const;
export const DETAIL_SIZE = 512, DETAIL_LAYERS = 6, NOISE_SIZE = 256;

/** Le détail du sol, couche après couche : teinte, hauteur, normale. */
export function detailPixels(): Uint8Array<ArrayBuffer> {
  const size = DETAIL_SIZE, n = size * size, layers = DETAIL_LAYERS;
  const data = new Uint8Array(4 * n * layers);
  const tint = new Float32Array(n), height = new Float32Array(n);
  // L'enrobé : des granulats de 6 à 10 mm, clairs ou sombres, dans leur bitume.
  {
    const a = cells(size, 150, 1), b = tileFbm(size, 6, 5, 3), f = tileFbm(size, 40, 3, 9);
    for (let i = 0; i < n; i++) {
      const stone = clamp((a.f2[i] - a.f1[i]) * 2.6, 0, 1);
      const bright = a.id[i] > 0.82 ? 0.28 : a.id[i] < 0.2 ? -0.16 : 0.1 * (a.id[i] - 0.5);
      tint[i] = 0.5 + stone * bright - 0.13 * (1 - stone) + 0.08 * b[i] + 0.06 * f[i];
      height[i] = clamp(0.5 + 0.42 * (stone - 0.5) + 0.12 * b[i] + 0.06 * f[i], 0, 1);
    }
    layer(size, tint, height, 2.2, data, 4 * n * DETAIL.asphalt);
  }
  // Le béton lissé : presque uni, des pores, un léger balayage.
  {
    const b = tileFbm(size, 4, 6, 21), f = tileFbm(size, 64, 3, 22);
    const pores = cells(size, 48, 23, 1);
    for (let i = 0; i < n; i++) {
      const pore = pores.id[i] > 0.75 ? clamp(1 - pores.f1[i] * 9, 0, 1) : 0;
      tint[i] = 0.5 + 0.1 * b[i] + 0.08 * f[i] - 0.22 * pore;
      height[i] = clamp(0.5 + 0.08 * b[i] + 0.12 * f[i] - 0.35 * pore, 0, 1);
    }
    layer(size, tint, height, 1.2, data, 4 * n * DETAIL.concrete);
  }
  // Le gravier : des cailloux ronds de 2 à 4 cm.
  {
    const a = cells(size, 62, 31), c = cells(size, 110, 32), b = tileFbm(size, 5, 4, 33);
    for (let i = 0; i < n; i++) {
      const big = clamp(1 - a.f1[i] * 1.5, 0, 1), small = clamp(1 - c.f1[i] * 1.6, 0, 1);
      const top = Math.max(big * (0.6 + 0.4 * a.id[i]), small * 0.55);
      tint[i] = 0.34 + 0.22 * top + 0.22 * (a.id[i] - 0.5) + 0.08 * (c.id[i] - 0.5) + 0.06 * b[i];
      height[i] = clamp(top, 0, 1);
    }
    layer(size, tint, height, 7, data, 4 * n * DETAIL.gravel);
  }
  // La terre : du bruit, des cailloux épars.
  {
    const b = tileFbm(size, 4, 7, 41), a = cells(size, 44, 42, 1);
    for (let i = 0; i < n; i++) {
      const stone = a.id[i] > 0.72 ? clamp(1 - a.f1[i] * 3.2, 0, 1) : 0;
      tint[i] = 0.5 + 0.24 * b[i] + 0.16 * stone * (a.id[i] > 0.86 ? 1 : 0.4);
      height[i] = clamp(0.4 + 0.4 * b[i] + 0.5 * stone, 0, 1);
    }
    layer(size, tint, height, 5, data, 4 * n * DETAIL.dirt);
  }
  // L'herbe vue de haut : des milliers de brins jetés les uns sur les autres.
  {
    const rng = new Rng(51);
    const low = tileFbm(size, 5, 4, 52);
    for (let i = 0; i < n; i++) {
      tint[i] = 0.27 + 0.05 * low[i];
      height[i] = 0.12;
    }
    for (let k = 0; k < 15000; k++) {
      const x0 = rng.next() * size, y0 = rng.next() * size;
      const a = rng.next() * 2 * Math.PI, len = rng.range(9, 24), bend = rng.range(-0.05, 0.05);
      const shade = rng.range(-0.1, 0.2) + (rng.next() < 0.08 ? 0.18 : 0);
      let x = x0, y = y0, t = a;
      const z0 = (k / 15000) * 0.75;
      for (let s = 0; s < len; s += 0.7) {
        const f = s / len;
        const ix = ((Math.round(x) % size) + size) % size, iy = ((Math.round(y) % size) + size) % size;
        const o = iy * size + ix;
        const h = 0.18 + z0 * (0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, f * 0.9 + 0.1)));
        if (h >= height[o] - 0.12) {
          tint[o] = 0.34 + 0.26 * z0 + shade * 0.75 + 0.1 * f + 0.06 * low[o];
          height[o] = Math.max(height[o], h);
        }
        x += Math.cos(t) * 0.7;
        y += Math.sin(t) * 0.7;
        t += bend;
      }
    }
    layer(size, tint, height, 5, data, 4 * n * DETAIL.grass);
  }
  // La roche : des plans cassés, des fissures.
  {
    const b = tileFbm(size, 4, 7, 61, 0.55), w = tileFbm(size, 3, 4, 62);
    const a = cells(size, 7, 63), c = cells(size, 19, 64);
    for (let i = 0; i < n; i++) {
      const crack = clamp((a.f2[i] - a.f1[i]) * 5, 0, 1), fine = clamp((c.f2[i] - c.f1[i]) * 4, 0, 1);
      height[i] = clamp(0.5 + 0.22 * (a.id[i] - 0.5) + 0.12 * (c.id[i] - 0.5) + 0.3 * b[i] - 0.22 * (1 - crack) - 0.1 * (1 - fine), 0, 1);
      tint[i] = 0.5 + 0.16 * (a.id[i] - 0.5) + 0.2 * b[i] + 0.1 * w[i] - 0.2 * (1 - crack) - 0.08 * (1 - fine);
    }
    layer(size, tint, height, 11, data, 4 * n * DETAIL.rock);
  }
  return data;
}

/** Quatre bruits répétables : de grandes taches, des moyennes, des fines, et des traînées (étirées selon x). */
export function noisePixels(): Uint8Array<ArrayBuffer> {
  const size = NOISE_SIZE, n = size * size;
  const a = tileFbm(size, 4, 6, 71), b = tileFbm(size, 6, 5, 72), c = tileFbm(size, 24, 3, 73);
  const streak = new Float32Array(n);
  {
    const s = new TileNoise(128, 74), l = new TileNoise(8, 75);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) streak[y * size + x] = 0.7 * s.at((x * 8) / size + 0.31, (y * 128) / size) + 0.6 * l.at((x * 8) / size, (y * 8) / size);
  }
  const d = new Uint8Array(4 * n);
  const q = (v: number): number => clamp(Math.round(127.5 + 127.5 * v * 1.25), 0, 255);
  for (let i = 0; i < n; i++) {
    d[4 * i] = q(a[i]);
    d[4 * i + 1] = q(b[i]);
    d[4 * i + 2] = q(c[i]);
    d[4 * i + 3] = q(streak[i]);
  }
  return d;
}
