// Les courbes à une dimension dont sont faites les carrosseries. Toutes rendent une fonction lisse de x, prolongée en ligne droite
// au-delà de ses bouts ; elles sont tabulées une fois, puis lues par une cubique, pour que les normales tirées d'elles restent lisses.

export type Fn = (x: number) => number;
export type Knot = readonly [number, number];

const TABLE = 512;

/** Une table lue par des cubiques de Catmull-Rom : la dérivée est continue. */
function tabulate(x0: number, x1: number, raw: Fn, slope0: number, slope1: number): Fn {
  const h = (x1 - x0) / TABLE;
  const t = new Float64Array(TABLE + 3);
  for (let i = 0; i <= TABLE; i++) t[i + 1] = raw(x0 + i * h);
  t[0] = t[1] - slope0 * h;
  t[TABLE + 2] = t[TABLE + 1] + slope1 * h;
  const y0 = t[1], y1 = t[TABLE + 1];
  return (x) => {
    if (x <= x0) return y0 + slope0 * (x - x0);
    if (x >= x1) return y1 + slope1 * (x - x1);
    const s = (x - x0) / h;
    let i = s | 0;
    if (i >= TABLE) i = TABLE - 1;
    const f = s - i;
    const a = t[i], b = t[i + 1], c = t[i + 2], d = t[i + 3];
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  };
}

const sorted = (knots: readonly Knot[]): Knot[] => [...knots].sort((a, b) => a[0] - b[0]);

/** La spline cubique naturelle (C2) qui passe par ses points : pour une ligne dont on connaît les points de passage. */
export function spline(knots: readonly Knot[]): Fn {
  const k = sorted(knots);
  const n = k.length;
  if (n === 1) return () => k[0][1];
  if (n === 2) {
    const s = (k[1][1] - k[0][1]) / (k[1][0] - k[0][0]);
    return (x) => k[0][1] + s * (x - k[0][0]);
  }
  const m = new Float64Array(n), u = new Float64Array(n);
  for (let i = 1; i < n - 1; i++) {
    const sig = (k[i][0] - k[i - 1][0]) / (k[i + 1][0] - k[i - 1][0]);
    const p = sig * m[i - 1] + 2;
    m[i] = (sig - 1) / p;
    const d = (k[i + 1][1] - k[i][1]) / (k[i + 1][0] - k[i][0]) - (k[i][1] - k[i - 1][1]) / (k[i][0] - k[i - 1][0]);
    u[i] = ((6 * d) / (k[i + 1][0] - k[i - 1][0]) - sig * u[i - 1]) / p;
  }
  m[n - 1] = 0;
  for (let i = n - 2; i >= 0; i--) m[i] = m[i] * m[i + 1] + u[i];
  const raw: Fn = (x) => {
    let lo = 0;
    while (lo < n - 2 && x > k[lo + 1][0]) lo++;
    const h = k[lo + 1][0] - k[lo][0];
    const a = (k[lo + 1][0] - x) / h, b = (x - k[lo][0]) / h;
    return a * k[lo][1] + b * k[lo + 1][1] + (((a * a * a - a) * m[lo] + (b * b * b - b) * m[lo + 1]) * h * h) / 6;
  };
  const e = 1e-5;
  return tabulate(k[0][0], k[n - 1][0], raw, (raw(k[0][0] + e) - raw(k[0][0])) / e, (raw(k[n - 1][0]) - raw(k[n - 1][0] - e)) / e);
}

/** La ligne brisée par ces points (constante au-delà de ses bouts), pour une grandeur qui n'a pas à être lisse. */
export function linear(knots: readonly Knot[]): Fn {
  const k = sorted(knots);
  return (x) => {
    if (x <= k[0][0]) return k[0][1];
    for (let i = 1; i < k.length; i++) {
      if (x <= k[i][0]) return k[i - 1][1] + ((k[i][1] - k[i - 1][1]) * (x - k[i - 1][0])) / (k[i][0] - k[i - 1][0]);
    }
    return k[k.length - 1][1];
  };
}

/**
 * La ligne brisée par ces points, dont les angles sont fondus sur `width` (écart type d'une gaussienne) : tendue entre les points, sans
 * dépassement ; constante au-delà de ses bouts.
 */
export function soft(knots: readonly Knot[], width: number): Fn {
  const k = sorted(knots);
  const n = k.length;
  if (n < 3 || width <= 0) return spline(k);
  const poly = linear(k);
  const M = 24;
  const w: number[] = [];
  let sum = 0;
  for (let i = -M; i <= M; i++) {
    const g = Math.exp(-0.5 * ((3 * i) / M) ** 2);
    w.push(g);
    sum += g;
  }
  const raw: Fn = (x) => {
    let a = 0;
    for (let i = -M; i <= M; i++) a += w[i + M] * poly(x + (3 * width * i) / M);
    return a / sum;
  };
  return tabulate(k[0][0] - 3 * width, k[n - 1][0] + 3 * width, raw, 0, 0);
}

export const constant = (v: number): Fn => () => v;
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0 à 1 entre a et b, lisse (C2). */
export function ramp(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * t * (t * (6 * t - 15) + 10);
}
/** Une cloche : 1 en 0, 0 au-delà de ±1, lisse (C2). */
export function bump(t: number): number {
  const a = 1 - t * t;
  return a <= 0 ? 0 : a * a * a;
}
/** max(x, 0) lissé sur e. */
export const softPlus = (x: number, e: number): number => 0.5 * (x + Math.sqrt(x * x + e * e));
