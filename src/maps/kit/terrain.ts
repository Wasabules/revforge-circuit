// Le terrain : une surface B-spline bicubique (C2) à pas constant, calculée une fois d'un relief voulu, taillé en déblai et en remblai autour des
// routes. Elle vaut partout : au-delà de sa grille, elle continue à plat.
import { clamp, softMax, softMin } from './num.ts';
import { CH, type Road } from './road.ts';

export interface TerrainSpec {
  x0: number;
  y0: number;
  nx: number;
  ny: number;
  cell: number;
}

export class Terrain {
  readonly x0: number;
  readonly y0: number;
  readonly nx: number;
  readonly ny: number;
  readonly cell: number;
  /** Les points de contrôle, bordés d'une rangée répétée. */
  readonly c: Float32Array;
  private readonly w: number;
  /** Ce que laisse `at` : hauteur, gradient. */
  readonly f = new Float64Array(3);

  constructor(spec: TerrainSpec, heights: Float32Array) {
    this.x0 = spec.x0;
    this.y0 = spec.y0;
    this.nx = spec.nx;
    this.ny = spec.ny;
    this.cell = spec.cell;
    this.w = spec.nx + 4;
    this.c = new Float32Array(this.w * (spec.ny + 4));
    for (let j = 0; j < spec.ny + 4; j++) {
      for (let i = 0; i < this.w; i++) {
        this.c[j * this.w + i] = heights[clamp(j - 1, 0, spec.ny - 1) * spec.nx + clamp(i - 1, 0, spec.nx - 1)];
      }
    }
  }

  at(x: number, y: number): void {
    const { c, w, f } = this;
    let u = (x - this.x0) / this.cell, v = (y - this.y0) / this.cell;
    u = u < 0 ? 0 : u > this.nx - 1 ? this.nx - 1 : u;
    v = v < 0 ? 0 : v > this.ny - 1 ? this.ny - 1 : v;
    const i = u | 0, j = v | 0;
    const s = u - i, t = v - j, r = 1 - s, q = 1 - t;
    const a0 = (r * r * r) / 6, a1 = (3 * s * s * s - 6 * s * s + 4) / 6, a2 = (-3 * s * s * s + 3 * s * s + 3 * s + 1) / 6, a3 = (s * s * s) / 6;
    const e0 = -0.5 * r * r, e1 = 1.5 * s * s - 2 * s, e2 = -1.5 * s * s + s + 0.5, e3 = 0.5 * s * s;
    const b0 = (q * q * q) / 6, b1 = (3 * t * t * t - 6 * t * t + 4) / 6, b2 = (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, b3 = (t * t * t) / 6;
    const g0 = -0.5 * q * q, g1 = 1.5 * t * t - 2 * t, g2 = -1.5 * t * t + t + 0.5, g3 = 0.5 * t * t;
    let o = j * w + i;
    const h0 = a0 * c[o] + a1 * c[o + 1] + a2 * c[o + 2] + a3 * c[o + 3], x0 = e0 * c[o] + e1 * c[o + 1] + e2 * c[o + 2] + e3 * c[o + 3];
    o += w;
    const h1 = a0 * c[o] + a1 * c[o + 1] + a2 * c[o + 2] + a3 * c[o + 3], x1 = e0 * c[o] + e1 * c[o + 1] + e2 * c[o + 2] + e3 * c[o + 3];
    o += w;
    const h2 = a0 * c[o] + a1 * c[o + 1] + a2 * c[o + 2] + a3 * c[o + 3], x2 = e0 * c[o] + e1 * c[o + 1] + e2 * c[o + 2] + e3 * c[o + 3];
    o += w;
    const h3 = a0 * c[o] + a1 * c[o + 1] + a2 * c[o + 2] + a3 * c[o + 3], x3 = e0 * c[o] + e1 * c[o + 1] + e2 * c[o + 2] + e3 * c[o + 3];
    f[0] = b0 * h0 + b1 * h1 + b2 * h2 + b3 * h3;
    f[1] = (b0 * x0 + b1 * x1 + b2 * x2 + b3 * x3) / this.cell;
    f[2] = (g0 * h0 + g1 * h1 + g2 * h2 + g3 * h3) / this.cell;
  }

  height(x: number, y: number): number {
    this.at(x, y);
    return this.f[0];
  }
}

export interface BakeSpec extends TerrainSpec {
  /** Le relief avant travaux. `trend` : la hauteur des routes alentour, et `near` la distance à la plus proche plateforme (m ; approchée au loin). */
  base(x: number, y: number, trend: number, near: number): number;
  /** Un relief de référence : la tendance est alors l'écart des routes à lui. */
  reference?: (x: number, y: number) => number;
  roads: readonly Road[];
  /** Les talus : pente de déblai et de remblai (m/m), et l'arrondi (m). */
  cut: number | ((x: number, y: number) => number);
  fill: number | ((x: number, y: number) => number);
  round?: number;
  /** Jusqu'où une route taille le terrain (m). */
  reach?: number;
  /** La portée de la tendance (m). */
  trendScale?: number;
  blur?: number;
}

/** La hauteur voulue aux points de la grille, taillée par les routes. */
export function bakeHeights(o: BakeSpec): Float32Array {
  const { nx, ny, cell, x0, y0 } = o;
  const reach = o.reach ?? 90;
  const out = new Float32Array(nx * ny);
  // Des coupes en travers des routes : un segment de plateforme tous les 3 m.
  const segs: number[] = [];
  for (const r of o.roads) {
    const step = Math.max(1, Math.round(3 / r.ds));
    for (let i = 0; i < r.n; i += step) {
      const s = i * r.ds;
      r.at(i);
      const pl = r.c[CH.pl], pr = r.c[CH.pr];
      const a = r.point(s, pl), b = r.point(s, -pr);
      segs.push(a[0], a[1], a[2], b[0], b[1], b[2]);
    }
  }
  const count = segs.length / 6;
  const S = Float64Array.from(segs);
  // La tendance, sur une grille grossière, lissée par la même surface.
  const tc = 24;
  const tnx = Math.ceil(((nx - 1) * cell) / tc) + 1, tny = Math.ceil(((ny - 1) * cell) / tc) + 1;
  const trendH = new Float32Array(tnx * tny), nearH = new Float32Array(tnx * tny);
  const ref = o.reference ? Float64Array.from({ length: count }, (_, k) => o.reference!(0.5 * (S[6 * k] + S[6 * k + 3]), 0.5 * (S[6 * k + 1] + S[6 * k + 4]))) : null;
  const ts = o.trendScale ?? 40;
  for (let j = 0; j < tny; j++) for (let i = 0; i < tnx; i++) {
    const x = x0 + i * tc, y = y0 + j * tc;
    let sw = 0, sz = 0, dn = 1e12;
    for (let k = 0; k < count; k += 2) {
      const q = 6 * k;
      const dx = 0.5 * (S[q] + S[q + 3]) - x, dy = 0.5 * (S[q + 1] + S[q + 4]) - y;
      const e2 = dx * dx + dy * dy;
      if (e2 < dn) dn = e2;
      const d2 = e2 + ts * ts;
      const w = 1 / (d2 * d2);
      sw += w;
      sz += w * (0.5 * (S[q + 2] + S[q + 5]) - (ref ? ref[k] : 0));
    }
    trendH[j * tnx + i] = count ? sz / sw : 0;
    nearH[j * tnx + i] = Math.sqrt(dn);
  }
  const trend = new Terrain({ x0, y0, nx: tnx, ny: tny, cell: tc }, trendH), far = new Terrain({ x0, y0, nx: tnx, ny: tny, cell: tc }, nearH);
  // Les segments, rangés par case.
  const bin = 32;
  const bx = Math.ceil(((nx - 1) * cell) / bin) + 1, by = Math.ceil(((ny - 1) * cell) / bin) + 1;
  const bins: number[][] = Array.from({ length: bx * by }, () => []);
  for (let k = 0; k < count; k++) {
    const q = 6 * k;
    const lx = Math.min(S[q], S[q + 3]) - reach, hx = Math.max(S[q], S[q + 3]) + reach, ly = Math.min(S[q + 1], S[q + 4]) - reach, hy = Math.max(S[q + 1], S[q + 4]) + reach;
    for (let j = clamp(Math.floor((ly - y0) / bin), 0, by - 1); j <= clamp(Math.floor((hy - y0) / bin), 0, by - 1); j++) {
      for (let i = clamp(Math.floor((lx - x0) / bin), 0, bx - 1); i <= clamp(Math.floor((hx - x0) / bin), 0, bx - 1); i++) bins[j * bx + i].push(k);
    }
  }
  const round = o.round ?? 1.5;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = x0 + i * cell, y = y0 + j * cell;
    let lo = -Infinity, hi = Infinity, near = Infinity;
    const cut = typeof o.cut === 'number' ? o.cut : o.cut(x, y), fill = typeof o.fill === 'number' ? o.fill : o.fill(x, y);
    for (const k of bins[Math.floor((y - y0) / bin) * bx + Math.floor((x - x0) / bin)]) {
      const q = 6 * k;
      const ax = S[q], ay = S[q + 1], az = S[q + 2], dx = S[q + 3] - ax, dy = S[q + 4] - ay;
      let t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + t * dx - x, ey = ay + t * dy - y;
      const e = Math.sqrt(ex * ex + ey * ey);
      if (e > reach) continue;
      const z = az + t * (S[q + 5] - az);
      if (z - fill * e > lo) lo = z - fill * e;
      if (z + cut * e < hi) hi = z + cut * e;
      if (e < near) near = e;
    }
    // Près d'une route, la distance exacte au bord de plateforme ; au-delà de la portée, une distance approchée, qui la prolonge.
    const away = far.height(x, y);
    const t0 = clamp((near / reach - 0.5) / 0.4, 0, 1);
    let h = o.base(x, y, trend.height(x, y), near < reach ? near + (Math.max(away - 8, 0) - near) * t0 : Math.max(away - 8, 0));
    if (near < Infinity) {
      // Au bord de la portée, la contrainte s'efface : le talus a rejoint le terrain, ou on l'y mène.
      if (lo > hi) lo = hi = 0.5 * (lo + hi);
      const k = round * clamp(near / 12, 0.02, 1);
      const held = softMin(softMax(h, lo, k), hi, k);
      const t = clamp((near / reach - 0.75) / 0.25, 0, 1);
      h = held + (h - held) * t * t * (3 - 2 * t);
    }
    out[j * nx + i] = h;
  }
  for (let p = 0; p < (o.blur ?? 1); p++) {
    const a = Float32Array.from(out);
    for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i;
      out[k] = 0.25 * a[k] + 0.125 * (a[k - 1] + a[k + 1] + a[k - nx] + a[k + nx]) + 0.0625 * (a[k - nx - 1] + a[k - nx + 1] + a[k + nx - 1] + a[k + nx + 1]);
    }
  }
  return out;
}
