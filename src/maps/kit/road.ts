// Une route : son tracé, son profil en long, son dévers, ses largeurs et ses vibreurs, en fonctions C2 de l'abscisse (des B-splines cubiques à
// pas constant). `foot` trouve le pied d'un point sur l'axe ; `surface height` est alors une fonction analytique de (u, d), u l'abscisse en
// pas de la table, d l'écart à l'axe, positif à gauche. Rien n'alloue après la construction.
import type { GroundName } from '#revforge';
import type { Alignment } from './align.ts';
import { clamp, smooth, type Fn } from './num.ts';

/** Une bande du profil en travers (bac à gravier, dégagement, voie des stands) : des bords (écart à l'axe, en valeur absolue) le long de s. */
export interface BandSpec {
  side: 1 | -1;
  surface: GroundName;
  /** Ce qui se dessine : la matière de la bande. */
  look: Look;
  /** [abscisse, bord intérieur, bord extérieur] (m), croissants en s ; hors de ces points, pas de bande. */
  knots: readonly (readonly [number, number, number])[];
}

/** Les matières du sol dessiné. */
export type Look = 'asphalt' | 'concrete' | 'grass' | 'meadow' | 'gravel' | 'dirt' | 'rock' | 'kerb' | 'paint' | 'smooth';

export interface KerbSpec {
  side: 1 | -1;
  s0: number;
  s1: number;
  /** La hauteur au dos du vibreur (m). */
  height: number;
}

export interface RoadSpec {
  name: string;
  align: Alignment;
  z: Fn;
  /** La pente en travers (m/m), positive si la gauche est plus haute. */
  bank?: Fn;
  /** Le bombement : la part de pente au bord de la chaussée (m/m), de chaque côté. */
  crown?: Fn;
  left: Fn;
  right: Fn;
  kerbs?: readonly KerbSpec[];
  kerbWidth?: number;
  bands?: readonly BandSpec[];
  /** L'accotement au-delà de la chaussée ou du vibreur : sa largeur, sa matière. */
  shoulder?: { left: Fn; right: Fn; surface: GroundName; look: Look };
  /** La plateforme au-delà du dernier revêtement (m) : elle garde la pente de la route. */
  verge?: number;
  /** Le raccord de la plateforme au terrain (m). */
  blend?: number;
  surface?: GroundName;
  look?: Look;
  /** Au-delà de l'accotement, sur la plateforme. */
  vergeSurface?: GroundName;
  vergeLook?: Look;
  /** Des bandes rugueuses, sur toute la chaussée. */
  rumble?: readonly (readonly [number, number])[];
  /** Un fossé au pied de la plateforme : profondeur (m) à gauche, à droite. */
  ditch?: { left: Fn; right: Fn };
  /** Des ornières : leur profondeur (m), à ±`RUT_AT` de l'axe. */
  ruts?: Fn;
  grip?: Fn;
  /** Une route ouverte rejoint le terrain à ses bouts sur cette longueur (m). */
  endFade?: number;
  /** Une route longue qui ne revient pas près d'elle-même : jusqu'où le long d'elle (m) chercher son autre brin. Absent : partout. */
  medialReach?: number;
}

// Les canaux de la table.
export const CH = { x: 0, y: 1, z: 2, bank: 3, crown: 4, wl: 5, wr: 6, pl: 7, pr: 8, bl: 9, br: 10, kl: 11, kr: 12, dl: 13, dr: 14, rut: 15 } as const;
const K = 16;
/** L'écart des ornières à l'axe, et leur demi-largeur (m). */
export const RUT_AT = 0.76, RUT_HALF = 0.17;

export interface Band {
  side: 1 | -1;
  surface: GroundName;
  look: Look;
  /** Par nœud ; inner > outer : pas de bande. */
  inner: Float32Array;
  outer: Float32Array;
}

/** Les coefficients de la B-spline cubique qui passe par ces valeurs. */
function prefilter(v: Float64Array, closed: boolean): Float64Array {
  const n = v.length;
  const c = Float64Array.from(v);
  for (let it = 0; it < 40; it++) {
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) continue;
      c[i] = (6 * v[i] - c[(i + n - 1) % n] - c[(i + 1) % n]) / 4;
    }
  }
  return c;
}

/** Lisse une table (moyenne glissante répétée : une cloche). */
export function blurTable(v: Float64Array, radius: number, closed: boolean, passes = 3): Float64Array {
  const n = v.length;
  let a = v;
  for (let p = 0; p < passes; p++) {
    const b = new Float64Array(n);
    let sum = 0;
    const at = (i: number): number => (closed ? a[((i % n) + n) % n] : a[clamp(i, 0, n - 1)]);
    for (let i = -radius; i <= radius; i++) sum += at(i);
    for (let i = 0; i < n; i++) {
      b[i] = sum / (2 * radius + 1);
      sum += at(i + radius + 1) - at(i - radius);
    }
    a = b;
  }
  return a;
}
/** Le plus grand (ou le plus petit) sur ±radius nœuds. */
export function spreadTable(v: Float64Array, radius: number, closed: boolean, pick: (a: number, b: number) => number): Float64Array {
  const n = v.length;
  const b = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let m = v[i];
    for (let k = -radius; k <= radius; k++) {
      const j = closed ? (i + k + n) % n : clamp(i + k, 0, n - 1);
      m = pick(m, v[j]);
    }
    b[i] = m;
  }
  return b;
}

/** La part du vibreur dans sa largeur : il monte sur les deux tiers, puis redescend (C2). */
export const KERB_RISE = 0.66;
const step5 = (t: number): number => t * t * t * (t * (6 * t - 15) + 10);
const step5d = (t: number): number => 30 * t * t * (t - 1) * (t - 1);
export const kerbShape = (u: number): number => (u <= 0 || u >= 1 ? 0 : u < KERB_RISE ? step5(u / KERB_RISE) : 1 - step5((u - KERB_RISE) / (1 - KERB_RISE)));
const kerbShapeD = (u: number): number => (u <= 0 || u >= 1 ? 0 : u < KERB_RISE ? step5d(u / KERB_RISE) / KERB_RISE : -step5d((u - KERB_RISE) / (1 - KERB_RISE)) / (1 - KERB_RISE));
export const DITCH_WIDTH = 1.8;

export class Road {
  readonly spec: RoadSpec;
  readonly align: Alignment;
  readonly closed: boolean;
  readonly n: number;
  readonly ds: number;
  readonly length: number;
  readonly kerbWidth: number;
  readonly data: Float64Array;
  readonly bands: Band[] = [];
  /** Par nœud : les indices de bandes actives (−1 : aucune), quatre au plus. */
  readonly bandsAt: Int8Array;
  readonly rumbleAt: Uint8Array;
  /** Hors de la chaussée, la largeur de l'accotement. */
  readonly shoulderL: Float32Array;
  readonly shoulderR: Float32Array;
  readonly gripAt: Float32Array | null;
  readonly endFade: number;
  /** Où commence le fossé, depuis l'axe (valeur absolue), par nœud. */
  readonly ditchL: Float32Array;
  readonly ditchR: Float32Array;

  // Ce que laisse `foot` : le poids et ses dérivées, les coordonnées.
  readonly f = new Float64Array(16);
  readonly c = new Float64Array(K);
  readonly cu = new Float64Array(K);

  constructor(spec: RoadSpec) {
    this.spec = spec;
    const a = (this.align = spec.align);
    const n = (this.n = a.n);
    this.closed = a.closed;
    this.ds = a.ds;
    this.length = a.length;
    this.kerbWidth = spec.kerbWidth ?? 1.2;
    this.endFade = a.closed ? 0 : (spec.endFade ?? 30) / a.ds;
    const table = (f: Fn): Float64Array => Float64Array.from({ length: n }, (_, i) => f(i * a.ds));
    const wl = table(spec.left), wr = table(spec.right);
    const zero = (): number => 0;
    const kerb = (side: 1 | -1): Float64Array => table((s) => {
      let h = 0;
      for (const k of spec.kerbs ?? []) {
        if (k.side !== side) continue;
        for (const shift of a.closed ? [-a.length, 0, a.length] : [0]) {
          const s0 = k.s0 + shift, s1 = k.s1 + shift;
          h = Math.max(h, k.height * Math.min(smooth(s0, s0 + 4, s), 1 - smooth(s1 - 4, s1, s)));
        }
      }
      return h;
    });
    const kl = kerb(1), kr = kerb(-1);
    this.shoulderL = Float32Array.from(table(spec.shoulder?.left ?? zero));
    this.shoulderR = Float32Array.from(table(spec.shoulder?.right ?? zero));
    this.gripAt = spec.grip ? Float32Array.from(table(spec.grip)) : null;
    // Les bandes.
    this.bandsAt = new Int8Array(4 * n).fill(-1);
    const fill = new Uint8Array(n);
    for (const b of spec.bands ?? []) {
      const inner = new Float32Array(n).fill(1), outer = new Float32Array(n).fill(0);
      const k = b.knots;
      for (let i = 0; i < n; i++) {
        for (const shift of a.closed ? [0, a.length, -a.length] : [0]) {
          const s = i * a.ds + shift;
          if (s < k[0][0] || s > k[k.length - 1][0]) continue;
          let j = 0;
          while (j < k.length - 2 && s > k[j + 1][0]) j++;
          const t = (s - k[j][0]) / (k[j + 1][0] - k[j][0]);
          inner[i] = k[j][1] + t * (k[j + 1][1] - k[j][1]);
          outer[i] = k[j][2] + t * (k[j + 1][2] - k[j][2]);
          if (outer[i] > inner[i] && fill[i] < 4) this.bandsAt[4 * i + fill[i]++] = this.bands.length;
        }
      }
      this.bands.push({ side: b.side, surface: b.surface, look: b.look, inner, outer });
    }
    // La plateforme : tout ce qui est revêtu, plus l'accotement plat, élargie d'avance et lissée.
    const verge = spec.verge ?? 2;
    const medial = { 1: this.medial(1), '-1': this.medial(-1) };
    const platform = (side: 1 | -1): Float64Array => {
      const w = side > 0 ? wl : wr, h = side > 0 ? kl : kr, sh = side > 0 ? this.shoulderL : this.shoulderR;
      const raw = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        let p = w[i] + sh[i] + (h[i] > 0 ? this.kerbWidth : 0);
        for (let j = 0; j < 4; j++) {
          const b = this.bandsAt[4 * i + j];
          if (b >= 0 && this.bands[b].side === side) p = Math.max(p, this.bands[b].outer[i]);
        }
        raw[i] = p + verge;
      }
      const r = Math.max(2, Math.round(9 / a.ds));
      const wide = spreadTable(raw, 2 * r, a.closed, Math.max);
      // À l'intérieur d'un virage serré, ou près d'un autre brin, l'accotement se réduit : il faut de quoi raccorder avant l'axe médian.
      for (let i = 0; i < n; i++) wide[i] = Math.max(raw[i] - verge + 0.4, Math.min(wide[i], 0.6 * medial[side][i]));
      return blurTable(wide, Math.round(r * 0.6), a.closed);
    };
    const pl = platform(1), pr = platform(-1);
    const dl = table(spec.ditch?.left ?? zero), dr = table(spec.ditch?.right ?? zero);
    this.ditchL = Float32Array.from(pl);
    this.ditchR = Float32Array.from(pr);
    const blend = spec.blend ?? 8;
    const band = (side: 1 | -1): Float64Array => {
      const p = side > 0 ? pl : pr;
      // Le raccord finit avant l'axe médian : au-delà, un autre brin (ou l'autre côté du virage) est plus près.
      const raw = Float64Array.from({ length: n }, (_, i) => clamp(0.9 * medial[side][i] - p[i], 1.2, blend));
      const r = Math.max(2, Math.round(6 / a.ds));
      return blurTable(spreadTable(raw, r, a.closed, Math.min), Math.max(1, Math.round(r / 3)), a.closed);
    };
    const bl = band(1), br = band(-1);
    const channels: [Float64Array, boolean][] = [
      [Float64Array.from(a.x), true], [Float64Array.from(a.y), true], [table(spec.z), true], [table(spec.bank ?? zero), false], [table(spec.crown ?? zero), false],
      [wl, false], [wr, false], [pl, false], [pr, false], [bl, false], [br, false], [kl, false], [kr, false], [dl, false], [dr, false], [table(spec.ruts ?? zero), false],
    ];
    this.data = new Float64Array((n + 3) * K);
    channels.forEach(([v, exact], ch) => {
      const c = exact ? prefilter(v, a.closed) : v;
      for (let j = 0; j < n + 3; j++) {
        const i = j - 1;
        let val: number;
        if (a.closed) val = c[((i % n) + n) % n];
        else if (i < 0) val = 2 * c[0] - c[1];
        else if (i >= n) val = c[n - 1] + (i - n + 1) * (c[n - 1] - c[n - 2]);
        else val = c[i];
        this.data[j * K + ch] = val;
      }
    });
    this.rumbleAt = new Uint8Array(n);
    for (const [s0, s1] of spec.rumble ?? []) for (let i = Math.ceil(s0 / a.ds); i <= s1 / a.ds && i < n; i++) this.rumbleAt[i] = 1;
  }

  /** La distance de l'axe médian de chaque côté, par nœud : le plus petit cercle tangent à l'axe en ce nœud qui touche un autre point de l'axe. */
  private medial(side: 1 | -1): Float64Array {
    const { x, y, heading, n, ds } = this.align;
    const out = new Float64Array(n).fill(200);
    const step = Math.max(1, Math.round(2 / ds));
    const far = this.spec.medialReach === undefined ? n : Math.ceil(this.spec.medialReach / ds / step) * step;
    for (let i = 0; i < n; i++) {
      const nx = -Math.sin(heading[i]) * side, ny = Math.cos(heading[i]) * side;
      let m = 200;
      const last = Math.min(n, i + far + 1);
      for (let j = Math.max(i % step, i - far); j < last; j += step) {
        const dx = x[j] - x[i], dy = y[j] - y[i];
        const t = dx * nx + dy * ny;
        if (t <= 1e-6) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 < 2 * t * m && d2 > 4) m = d2 / (2 * t);
      }
      out[i] = m;
    }
    return out;
  }

  /** Le nœud d'une abscisse (m). */
  node(s: number): number {
    const i = Math.round(s / this.ds);
    return this.closed ? ((i % this.n) + this.n) % this.n : clamp(i, 0, this.n - 1);
  }

  /** Lit tous les canaux (`c`) et leurs dérivées par rapport à u (`cu`) en u ; rend C''·1 dans f[14], f[15]. */
  at(u: number): void {
    const { data, c, cu, f } = this;
    let i = Math.floor(u);
    if (this.closed) {
      if (i < 0 || i >= this.n) {
        const m = ((u % this.n) + this.n) % this.n;
        i = Math.floor(m);
        if (i >= this.n) i = this.n - 1;
        u = m;
      }
    } else i = i < 0 ? 0 : i > this.n - 2 ? this.n - 2 : i;
    const t = u - i, r = 1 - t;
    const w0 = (r * r * r) / 6, w1 = (3 * t * t * t - 6 * t * t + 4) / 6, w2 = (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, w3 = (t * t * t) / 6;
    const d0 = -0.5 * r * r, d1 = 1.5 * t * t - 2 * t, d2 = -1.5 * t * t + t + 0.5, d3 = 0.5 * t * t;
    const o = i * K;
    for (let k = 0; k < K; k++) {
      const a = data[o + k], b = data[o + K + k], e = data[o + 2 * K + k], g = data[o + 3 * K + k];
      c[k] = w0 * a + w1 * b + w2 * e + w3 * g;
      cu[k] = d0 * a + d1 * b + d2 * e + d3 * g;
    }
    f[14] = r * data[o] + (3 * t - 2) * data[o + K] + (1 - 3 * t) * data[o + 2 * K] + t * data[o + 3 * K];
    f[15] = r * data[o + 1] + (3 * t - 2) * data[o + K + 1] + (1 - 3 * t) * data[o + 2 * K + 1] + t * data[o + 3 * K + 1];
  }

  /** Le pied de (x, y) sur l'axe, cherché entre les nœuds a et b (b peut dépasser n sur une route fermée) : u, non ramené à la table (−1e9 : aucun). */
  foot(x: number, y: number, a: number, b: number): number {
    const { data, n, closed } = this;
    let best = Infinity, at = a;
    const stepBy = b - a > 24 ? 5 : b - a > 10 ? 3 : 1;
    for (let j = a; j <= b; j += stepBy) {
      let i = j;
      if (closed && i >= n) i -= n;
      const o = (i + 1) * K;
      const dx = data[o] - x, dy = data[o + 1] - y;
      const d = dx * dx + dy * dy;
      if (d < best) {
        best = d;
        at = j;
      }
    }
    if (stepBy > 1) {
      const lo = at - stepBy + 1 < a ? a : at - stepBy + 1, hi = at + stepBy - 1 > b ? b : at + stepBy - 1;
      for (let j = lo; j <= hi; j++) {
        let i = j;
        if (closed && i >= n) i -= n;
        const o = (i + 1) * K;
        const dx = data[o] - x, dy = data[o + 1] - y;
        const d = dx * dx + dy * dy;
        if (d < best) {
          best = d;
          at = j;
        }
      }
    }
    let u = at;
    let moved = 1;
    for (let it = 0; it < 9 && (moved > 1e-7 || moved < -1e-7); it++) {
      let m = u;
      if (closed) m = m >= n ? m - n : m < 0 ? m + n : m;
      let i = Math.floor(m);
      if (closed) {
        if (i >= n) i = n - 1;
      } else i = i < 0 ? 0 : i > n - 2 ? n - 2 : i;
      const t = m - i, r = 1 - t;
      const o = i * K;
      const x0 = data[o], x1 = data[o + K], x2 = data[o + 2 * K], x3 = data[o + 3 * K];
      const y0 = data[o + 1], y1 = data[o + K + 1], y2 = data[o + 2 * K + 1], y3 = data[o + 3 * K + 1];
      const w0 = (r * r * r) / 6, w1 = (3 * t * t * t - 6 * t * t + 4) / 6, w2 = (-3 * t * t * t + 3 * t * t + 3 * t + 1) / 6, w3 = (t * t * t) / 6;
      const d0 = -0.5 * r * r, d1 = 1.5 * t * t - 2 * t, d2 = -1.5 * t * t + t + 0.5, d3 = 0.5 * t * t;
      const ex = x - (w0 * x0 + w1 * x1 + w2 * x2 + w3 * x3), ey = y - (w0 * y0 + w1 * y1 + w2 * y2 + w3 * y3);
      const tx = d0 * x0 + d1 * x1 + d2 * x2 + d3 * x3, ty = d0 * y0 + d1 * y1 + d2 * y2 + d3 * y3;
      const cx = r * x0 + (3 * t - 2) * x1 + (1 - 3 * t) * x2 + t * x3, cy = r * y0 + (3 * t - 2) * y1 + (1 - 3 * t) * y2 + t * y3;
      const g = ex * tx + ey * ty;
      let h = tx * tx + ty * ty - (ex * cx + ey * cy);
      if (h < 0.08) h = 0.08;
      let du = g / h;
      du = du > 1.5 ? 1.5 : du < -1.5 ? -1.5 : du;
      u += du;
      if (!closed) u = u < 0 ? 0 : u > n - 1 ? n - 1 : u;
      moved = !closed && (u === 0 || u === n - 1) ? 0 : du;
    }
    // Un pied qui fuit hors du tronçon : la route n'est pas là.
    return moved > 1e-4 || moved < -1e-4 || u < a - 3 || u > b + 3 ? -1e9 : u;
  }

  /**
   * La hauteur de la route et son gradient au pied u, pour le point (x, y) : remplit `f` :
   * 0 hauteur, 1-2 gradient (x, y), 3 poids W, 4-5 son gradient, 6 d, 7 |d|, 8 demi-chaussée, 9 plateforme, 10 hauteur du vibreur.
   */
  height(x: number, y: number, u: number): void {
    const { f, c, cu } = this;
    this.at(u);
    const tx = cu[0], ty = cu[1];
    const l2 = tx * tx + ty * ty, l = Math.sqrt(l2);
    const nx = -ty / l, ny = tx / l;
    const ex = x - c[0], ey = y - c[1];
    const d = ex * nx + ey * ny;
    let h = l2 - (ex * f[14] + ey * f[15]);
    if (h < 0.08) h = 0.08;
    const ux = tx / h, uy = ty / h;
    const left = d >= 0;
    const side = left ? 1 : -1, a = left ? d : -d;
    const w = left ? c[5] : c[6], wu = left ? cu[5] : cu[6];
    const p = left ? c[7] : c[8], pu = left ? cu[7] : cu[8];
    const b = left ? c[9] : c[10], bu = left ? cu[9] : cu[10];
    const kh = left ? c[11] : c[12], ku = left ? cu[11] : cu[12];
    // Dévers et bombement (une parabole : pas d'arête au milieu).
    let z = c[2] + c[3] * d, zu = cu[2] + cu[3] * d, zd = c[3];
    if (c[4] !== 0) {
      const q = a / w;
      z -= 0.5 * c[4] * a * q;
      zu -= 0.5 * (cu[4] * a * q - (c[4] * a * q * wu) / w);
      zd -= side * c[4] * q;
    }
    if (kh > 1e-6 && a > w) {
      const v = (a - w) / this.kerbWidth;
      if (v < 1) {
        const q = kerbShape(v), qd = kerbShapeD(v) / this.kerbWidth;
        z += kh * q;
        zu += ku * q - kh * qd * wu;
        zd += side * kh * qd;
      }
    }
    const dep = left ? c[13] : c[14];
    if (dep > 1e-6) {
      const v = (a - (p - DITCH_WIDTH)) / DITCH_WIDTH;
      if (v > 0 && v < 1) {
        // Un creux en cloche, plat aux deux bords (C2).
        const q = 64 * v * v * v * (1 - v) * (1 - v) * (1 - v), qd = (192 * v * v * (1 - v) * (1 - v) * (1 - 2 * v)) / DITCH_WIDTH;
        z -= dep * q;
        zu -= (left ? cu[13] : cu[14]) * q - dep * qd * pu;
        zd -= side * dep * qd;
      }
    }
    if (c[15] > 1e-6 && a < 1.6) {
      const t = (a - RUT_AT) / RUT_HALF;
      const g = Math.exp(-t * t);
      z -= c[15] * g;
      zu -= cu[15] * g;
      zd += (side * c[15] * 2 * t * g) / RUT_HALF;
    }
    f[0] = z;
    f[1] = zu * ux + zd * nx;
    f[2] = zu * uy + zd * ny;
    // Le poids de la route : 1 sur la plateforme, 0 au bout du raccord (C2).
    const t = (a - p) / b;
    let W: number, Wx = 0, Wy = 0;
    if (t <= 0) W = 1;
    else if (t >= 1) W = 0;
    else {
      const r = 1 - t, r3 = r * r * r, t3 = t * t * t, q = r3 + t3;
      W = r3 / q;
      const dW = (-3 * t * t * r * r) / (q * q) / b;
      Wx = dW * (side * nx - (pu + t * bu) * ux);
      Wy = dW * (side * ny - (pu + t * bu) * uy);
    }
    if (this.endFade > 0) {
      const m = u < this.n - 1 - u ? u : this.n - 1 - u;
      if (m < this.endFade) {
        const v = m / this.endFade;
        const e = step5(v), ed = (step5d(v) / this.endFade) * (u < this.n - 1 - u ? 1 : -1);
        Wx = Wx * e + W * ed * ux;
        Wy = Wy * e + W * ed * uy;
        W *= e;
      }
    }
    f[3] = W;
    f[4] = Wx;
    f[5] = Wy;
    f[6] = d;
    f[7] = a;
    f[8] = w;
    f[9] = p;
    f[10] = kh;
  }

  /** Après `height` : le revêtement à ce pied. `fallback` : au-delà de la plateforme revêtue. */
  surfaceAt(u: number, fallback: GroundName): GroundName {
    const { f, spec } = this;
    const a = f[7], w = f[8];
    let i = Math.round(u);
    if (this.closed) i = ((i % this.n) + this.n) % this.n;
    if (a <= w) return this.rumbleAt[i] === 1 ? 'rumbleStrip' : (spec.surface ?? 'asphalt');
    if (f[10] > 0.004 && a <= w + this.kerbWidth) return 'kerb';
    const side = f[6] >= 0 ? 1 : -1;
    for (let j = 0; j < 4; j++) {
      const b = this.bandsAt[4 * i + j];
      if (b < 0) break;
      const band = this.bands[b];
      if (band.side === side && a >= band.inner[i] && a < band.outer[i]) return band.surface;
    }
    const sh = side > 0 ? this.shoulderL[i] : this.shoulderR[i];
    if (sh > 0 && a <= w + sh + (f[10] > 0.004 ? this.kerbWidth : 0)) return spec.shoulder!.surface;
    return spec.vergeSurface ?? fallback;
  }

  /** Le point de l'axe, et un écart d à gauche : position et hauteur de la route. */
  point(s: number, d = 0): [number, number, number] {
    const u = s / this.ds;
    this.at(this.closed ? u : clamp(u, 0, this.n - 1));
    const { c, cu } = this;
    const l = Math.hypot(cu[0], cu[1]);
    const x = c[0] - (cu[1] / l) * d, y = c[1] + (cu[0] / l) * d;
    this.height(x, y, this.closed ? u : clamp(u, 0, this.n - 1));
    return [x, y, this.f[0]];
  }

  heading(s: number): number {
    const u = s / this.ds;
    this.at(this.closed ? u : clamp(u, 0, this.n - 1));
    return Math.atan2(this.cu[1], this.cu[0]);
  }

  /** Les largeurs en s : demi-chaussée, plateforme, raccord, vibreur, d'un côté. */
  widths(s: number, side: 1 | -1): { half: number; platform: number; blend: number; kerb: number; shoulder: number } {
    const u = s / this.ds;
    this.at(this.closed ? u : clamp(u, 0, this.n - 1));
    const { c } = this;
    const i = this.node(s);
    return side > 0
      ? { half: c[5], platform: c[7], blend: c[9], kerb: c[11], shoulder: this.shoulderL[i] }
      : { half: c[6], platform: c[8], blend: c[10], kerb: c[12], shoulder: this.shoulderR[i] };
  }
}
