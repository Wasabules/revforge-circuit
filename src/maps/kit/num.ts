// Les petits calculs des cartes : raccords, tirages et bruits. Tout est déterministe (une graine, pas d'horloge) et sans dépendance.

export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** De 0 à 1 entre a et b, dérivées première et seconde nulles aux bouts. */
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * t * (t * (6 * t - 15) + 10);
};
/** Le plus petit de deux, l'arête arrondie sur k. */
export const softMin = (a: number, b: number, k: number): number => {
  const h = clamp(0.5 + (0.5 * (b - a)) / k, 0, 1);
  return b + (a - b) * h - k * h * (1 - h);
};
export const softMax = (a: number, b: number, k: number): number => -softMin(-a, -b, k);
export const deg = (a: number): number => (a * Math.PI) / 180;
/** Un angle ramené dans ]−π, π]. */
export const wrapAngle = (a: number): number => {
  let r = a % (2 * Math.PI);
  if (r > Math.PI) r -= 2 * Math.PI;
  if (r <= -Math.PI) r += 2 * Math.PI;
  return r;
};

/** Un générateur à graine (mulberry32). */
export class Rng {
  private a: number;
  constructor(seed: number) {
    this.a = seed >>> 0;
  }
  next(): number {
    this.a = (this.a + 0x6d2b79f5) >>> 0;
    let t = this.a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a: number, b: number): number {
    return a + (b - a) * this.next();
  }
  int(n: number): number {
    return Math.floor(this.next() * n);
  }
  pick<T>(a: readonly T[]): T {
    return a[this.int(a.length)];
  }
  gauss(): number {
    return Math.sqrt(-2 * Math.log(1 - this.next())) * Math.cos(2 * Math.PI * this.next());
  }
}

/** Un entier haché, pour une case : de 0 à 1. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 2147483647 - 59);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

// Les directions du bruit : une table, plutôt qu'un sinus par case.
const DIR_X = Float64Array.from({ length: 256 }, (_, i) => Math.cos((i / 128) * Math.PI)), DIR_Y = Float64Array.from({ length: 256 }, (_, i) => Math.sin((i / 128) * Math.PI));
const grad = (ix: number, iy: number, seed: number, dx: number, dy: number): number => {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 2147483647 - 59);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  h = (h ^ (h >>> 15)) >>> 24;
  return DIR_X[h] * dx + DIR_Y[h] * dy;
};

/** Un bruit de gradient, de −1 à 1 environ, dérivée seconde continue. */
export function noise2(x: number, y: number, seed = 0): number {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = grad(ix, iy, seed, fx, fy), b = grad(ix + 1, iy, seed, fx - 1, fy);
  const c = grad(ix, iy + 1, seed, fx, fy - 1), d = grad(ix + 1, iy + 1, seed, fx - 1, fy - 1);
  return 1.5 * (a + u * (b - a) + v * (c - a + u * (a - b - c + d)));
}

/** Des octaves de bruit, la somme ramenée vers −1 à 1. */
export function fbm(x: number, y: number, octaves: number, seed = 0, gain = 0.5, lacunarity = 2.03): number {
  let sum = 0, amp = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise2(x, y, seed + 101 * o);
    norm += amp;
    amp *= gain;
    const t = x * 0.8 - y * 0.6;
    y = (x * 0.6 + y * 0.8) * lacunarity;
    x = t * lacunarity;
  }
  return sum / norm;
}

/** Des crêtes : de 0 (vallée) à 1 (arête). */
export function ridged(x: number, y: number, octaves: number, seed = 0, gain = 0.5, lacunarity = 2.05): number {
  let sum = 0, amp = 1, norm = 0, weight = 1;
  for (let o = 0; o < octaves; o++) {
    const n = 1 - Math.abs(noise2(x, y, seed + 57 * o));
    const v = n * n * weight;
    weight = clamp(v * 1.6, 0, 1);
    sum += amp * v;
    norm += amp;
    amp *= gain;
    const t = x * 0.8 - y * 0.6;
    y = (x * 0.6 + y * 0.8) * lacunarity;
    x = t * lacunarity;
  }
  return sum / norm;
}

// ── Les splines ──

export type Fn = (x: number) => number;
export type Knot = readonly [number, number];

/** La spline cubique C2 par ces points ; `period` : elle boucle. Au-delà de ses bouts, une spline ouverte continue en ligne droite. */
export function spline(knots: readonly Knot[], period?: number): Fn {
  const k = [...knots].sort((a, b) => a[0] - b[0]);
  const n = k.length;
  if (n === 1) return () => k[0][1];
  if (period === undefined) {
    const h: number[] = [];
    for (let i = 0; i + 1 < n; i++) h.push(k[i + 1][0] - k[i][0]);
    // Les dérivées secondes, naturelles aux bouts.
    const m = new Float64Array(n), c = new Float64Array(n), r = new Float64Array(n);
    for (let i = 1; i < n - 1; i++) {
      const b = 2 * (h[i - 1] + h[i]) - h[i - 1] * c[i - 1];
      c[i] = h[i] / b;
      r[i] = (6 * ((k[i + 1][1] - k[i][1]) / h[i] - (k[i][1] - k[i - 1][1]) / h[i - 1]) - h[i - 1] * r[i - 1]) / b;
    }
    for (let i = n - 2; i > 0; i--) m[i] = r[i] - c[i] * m[i + 1];
    const s0 = (k[1][1] - k[0][1]) / h[0] - (h[0] * m[1]) / 6, s1 = (k[n - 1][1] - k[n - 2][1]) / h[n - 2] + (h[n - 2] * m[n - 2]) / 6;
    return (x) => {
      if (x <= k[0][0]) return k[0][1] + s0 * (x - k[0][0]);
      if (x >= k[n - 1][0]) return k[n - 1][1] + s1 * (x - k[n - 1][0]);
      let lo = 0, hi = n - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (k[mid][0] > x) hi = mid;
        else lo = mid;
      }
      const a = (k[hi][0] - x) / h[lo], b = (x - k[lo][0]) / h[lo];
      return a * k[lo][1] + b * k[hi][1] + (((a * a * a - a) * m[lo] + (b * b * b - b) * m[hi]) * h[lo] * h[lo]) / 6;
    };
  }
  // Périodique : le système cyclique, par un pivot dense (quelques dizaines de points au plus).
  const h = k.map((p, i) => (i + 1 < n ? k[i + 1][0] : k[0][0] + period) - p[0]);
  const A = Array.from({ length: n }, () => new Float64Array(n + 1));
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n, q = (i + 1) % n;
    A[i][p] += h[p];
    A[i][i] += 2 * (h[p] + h[i]);
    A[i][q] += h[i];
    A[i][n] = 6 * ((k[q][1] - k[i][1]) / h[i] - (k[i][1] - k[p][1]) / h[p]);
  }
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const f = A[j][i] / A[i][i];
      if (f !== 0) for (let c = i; c <= n; c++) A[j][c] -= f * A[i][c];
    }
  }
  const m = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = A[i][n];
    for (let c = i + 1; c < n; c++) s -= A[i][c] * m[c];
    m[i] = s / A[i][i];
  }
  return (x0) => {
    let x = (x0 - k[0][0]) % period;
    if (x < 0) x += period;
    x += k[0][0];
    let lo = 0, hi = n;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (k[mid][0] > x) hi = mid;
      else lo = mid;
    }
    const q = (lo + 1) % n;
    const b = (x - k[lo][0]) / h[lo], a = 1 - b;
    return a * k[lo][1] + b * k[q][1] + (((a * a * a - a) * m[lo] + (b * b * b - b) * m[q]) * h[lo] * h[lo]) / 6;
  };
}

/** Un palier de `value` entre s0 et s1, ses rampes de longueur `ease` en deçà et au-delà. */
export const plateau = (s: number, s0: number, s1: number, ease: number): number => smooth(s0 - ease, s0, s) * (1 - smooth(s1, s1 + ease, s));
