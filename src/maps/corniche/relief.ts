// Le relief de la corniche. Le rivage est une ligne dessinée le long des routes ; la pente qui en monte passe à la hauteur de la route là où elle
// est, puis devient une falaise et une montagne. Deux surfaces : le relief avant travaux, et le terrain taillé par les routes (près d'elles au
// pas de 4 m, ailleurs repris du premier). Pas de DOM ni de three.js : la physique le lit.
import { fbm, noise2, ridged, clamp, mix, smooth, softMax, softMin } from '../kit/num.ts';
import { CH, type Road } from '../kit/road.ts';
import { Terrain } from '../kit/terrain.ts';

/** La carte : elle couvre les routes et ce qu'on en voit de près ; au-delà, l'arrière-pays et la mer. */
export const BOX = { x0: -2640, x1: 4400, y0: -2960, y1: 2160 };
export const CELL = 4;
/** Jusqu'où le terrain est calculé au pas fin (m, d'une route). */
export const FINE = 176;
/** La portée de la taille (m). */
const REACH = 64;

type P2 = readonly [number, number];

/** Une ligne lissée par ces points (Catmull-Rom). */
export function smoothLine(pts: readonly P2[], sub: number): P2[] {
  const out: P2[] = [];
  const at = (i: number): P2 => pts[clamp(i, 0, pts.length - 1)];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2);
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      const f = (j: 0 | 1): number => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t2 + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t3);
      out.push([f(0), f(1)]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** Un mont posé sur le relief : une butte au-dessus d'un tunnel, l'aiguille du col. `x1` absent : ronde. */
export interface Bump {
  x: number;
  y: number;
  x1?: number;
  y1?: number;
  /** Positif : une butte ; négatif : un ravin. */
  h: number;
  /** Demi-largeur du sommet, et largeur du flanc (m). */
  r: number;
  w: number;
}

export interface ReliefSpec {
  /** Le rivage, d'ouest en est, la mer à droite. */
  shore: readonly P2[];
  /** Les routes, et les tronçons où le relief les ignore (ponts, tunnels) : [début, fin] par route. */
  roads: readonly Road[];
  free: readonly (readonly (readonly [number, number])[])[];
  /** Sous un pont, on déblaie sans remblayer : la terre reste à tant de mètres sous le tablier. */
  decks: readonly { road: number; s0: number; s1: number; under: number }[];
  bumps: readonly Bump[];
  /** Où la pente est douce (le village) : centre, rayon, part gardée. */
  soft: readonly { x: number; y: number; r: number; k: number }[];
  /** Des replats (la place) : centre, hauteur, rayon, largeur du raccord. */
  flats: readonly { x: number; y: number; z: number; r: number; w: number }[];
  /** La raideur du déblai et du remblai (m/m). */
  cut: (x: number, y: number) => number;
  fill: (x: number, y: number) => number;
}

/** Le plus petit lissage qui ne change pas l'allure : une grille lissée comme une B-spline, plus un flou. */
const grid = (cell: number): { nx: number; ny: number } => ({ nx: Math.ceil((BOX.x1 - BOX.x0) / cell) + 1, ny: Math.ceil((BOX.y1 - BOX.y0) / cell) + 1 });

export class Relief {
  /** Le relief avant travaux, et le terrain. */
  readonly natural: Terrain;
  readonly terrain: Terrain;
  /** La distance signée au rivage (positive à terre). */
  readonly inland: Terrain;
  private readonly height0: Terrain;
  private readonly depth0: Terrain;
  private readonly spec: ReliefSpec;

  constructor(spec: ReliefSpec) {
    this.spec = spec;
    const line = smoothLine(spec.shore, 5);
    this.inland = new Terrain({ x0: BOX.x0, y0: BOX.y0, cell: 24, ...grid(24) }, distances(line));
    const { height, depth } = this.along();
    this.height0 = height;
    this.depth0 = depth;
    const coarse = this.bakeNatural();
    this.natural = coarse;
    this.terrain = this.carve();
  }

  /** La hauteur des routes alentour, et leur distance au rivage : des moyennes pondérées, sans saut. */
  private along(): { height: Terrain; depth: Terrain } {
    const px: number[] = [], py: number[] = [], pz: number[] = [], pd: number[] = [];
    this.spec.roads.forEach((r, k) => {
      for (let s = 4; s < r.length - 4; s += 15) {
        if (this.spec.free[k].some(([a, b]) => s > a - 4 && s < b + 4)) continue;
        const [x, y, z] = r.point(s);
        px.push(x);
        py.push(y);
        pz.push(z);
        pd.push(clamp(this.inland.height(x, y), 24, 320));
      }
    });
    const cell = 40, { nx, ny } = grid(cell);
    const h = new Float32Array(nx * ny), d = new Float32Array(nx * ny);
    const X = Float64Array.from(px), Y = Float64Array.from(py), n = px.length;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = BOX.x0 + i * cell, y = BOX.y0 + j * cell;
      let sw = 0, sz = 0, sd = 0;
      for (let k = 0; k < n; k++) {
        const dx = X[k] - x, dy = Y[k] - y;
        const q = dx * dx + dy * dy + 900;
        const w = 1 / (q * q);
        sw += w;
        sz += w * pz[k];
        sd += w * pd[k];
      }
      h[j * nx + i] = sz / sw;
      d[j * nx + i] = sd / sw;
    }
    const spec = { x0: BOX.x0, y0: BOX.y0, nx, ny, cell };
    return { height: new Terrain(spec, h), depth: new Terrain(spec, d) };
  }

  /** Le relief avant travaux, calculé ; `fine` : avec ses détails. */
  shape(x: number, y: number): number {
    let D = this.inland.height(x, y);
    // Loin du rivage, ses petites criques ne comptent plus.
    if (D < 160 && D > -90) D += 11 * noise2(x / 120, y / 120, 310) + 5 * noise2(x / 44, y / 44, 311) + 2.4 * noise2(x / 17, y / 17, 312);
    const Z = this.height0.height(x, y), R = this.depth0.height(x, y);
    let soft = 1;
    for (const q of this.spec.soft) {
      const r = Math.hypot(x - q.x, y - q.y);
      if (r < q.r * 1.5) soft = Math.min(soft, mix(q.k, 1, smooth(q.r * 0.6, q.r * 1.5, r)));
    }
    let z: number;
    if (D <= 0) {
      // Le fond : une banquette claire, puis le bleu. Des rochers affleurent près du bord.
      const o = -D;
      z = -0.7 - 0.075 * o - 0.0011 * o * o;
      z = Math.max(z, -26);
      z += smooth(46, 6, o) * (0.5 * soft + 0.5) * 2.1 * Math.max(0, noise2(x / 13, y / 13, 317) - 0.12);
    } else {
      const u = D / R;
      const crag = D < 620 ? ridged(x / 70 + 3, y / 70, 3, 321) : 0.45;
      if (u < 1) {
        // La falaise : raide au pied, puis une pente de roche et de broussaille jusqu'à la route.
        // Tantôt une falaise qui tombe droit d'une terrasse, tantôt une pente qui se creuse sous la route.
        const sheer = soft * clamp(0.55 + 0.9 * noise2(x / 270, y / 270, 322) + 0.3 * noise2(x / 80, y / 80, 329), 0, 1);
        const r = 1 - u;
        z = Z * mix(Math.pow(u, 1.12), 1 - r * r * (0.35 + 0.65 * Math.sqrt(r)), sheer) + soft * 8 * (crag - 0.45) * Math.sin(Math.PI * Math.min(1, u * 1.05)) * Math.min(1, Z / 40);
        z = Math.max(z, 0.35 * Math.min(D, 4) - 0.2);
      } else {
        const t = D - R;
        // Au-dessus de la route : par endroits une paroi, ailleurs un versant de garrigue ; puis l'arrière-pays.
        const wall = clamp(0.34 + 1.25 * noise2(x / 230 + 7, y / 230, 323) + 0.28 * noise2(x / 60, y / 60, 324), 0, 1.1);
        const first = soft * soft * (1 + 50 * wall) * (1 - Math.exp(-t / (16 + 12 * wall)));
        const slope = 0.05 + 0.43 * soft;
        // Là où il n'y a pas de paroi, une terrasse au bord de la route, avant la pente.
        const shelf = 26 * (1 - wall) * (1 - Math.exp(-t / 26));
        const up = (t < 420 ? slope * t : slope * (420 + 260 * (1 - Math.exp(-(t - 420) / 260)))) - slope * shelf;
        const rough = smooth(10, 160, t);
        const peaks = smooth(120, 900, t) * (190 * (ridged(x / 760 + 1.3, y / 760, 3, 325) - 0.42) + 60 * fbm(x / 900, y / 900, 2, 326));
        z = Z + first + up + soft * rough * smooth(430, 260, t) * 15 * (crag - 0.45) + peaks;
      }
      // Les bancs de calcaire : la pente monte par gradins, plus ou moins nets.
      const step = soft * smooth(6, 22, D) * smooth(-0.25, 0.4, noise2(x / 240 + 11, y / 240, 327) + 0.45 * noise2(x / 62, y / 62, 335));
      if (step > 0.01) {
        const period = 17, tilt = 0.06 * x - 0.03 * y + 4 * noise2(x / 130, y / 130, 328);
        // Des bancs d'épaisseurs inégales, qui se perdent par endroits.
        const a = (z + tilt) / period + 0.9 * noise2((z + tilt) / 41, 4.2, 333) + 0.35 * noise2(x / 150, y / 150, 334), f = a - Math.floor(a);
        z += step * period * 0.5 * (smooth(0.2, 0.8, f) - f);
      }
    }
    for (const b of this.spec.bumps) {
      let dx = x - b.x, dy = y - b.y;
      if (b.x1 !== undefined) {
        const ex = b.x1 - b.x, ey = b.y1! - b.y;
        const t = clamp((dx * ex + dy * ey) / (ex * ex + ey * ey), 0, 1);
        dx -= t * ex;
        dy -= t * ey;
      }
      const r2 = dx * dx + dy * dy;
      const R2 = b.r + b.w;
      if (r2 > R2 * R2) continue;
      // Une butte a des arêtes et des replats ; un ravin reste lisse.
      const r = Math.sqrt(r2) + (b.h > 0 ? 0.2 * b.w * noise2(x / 13, y / 13, 331) : 0);
      z += b.h * (1 - smooth(b.r, R2, r)) * (b.h > 0 ? 0.86 + 0.4 * ridged(x / 24, y / 24, 2, 332) : 1);
    }
    for (const f of this.spec.flats) {
      const r = Math.hypot(x - f.x, y - f.y);
      if (r < f.r + f.w) z = mix(f.z, z, smooth(f.r, f.r + f.w, r));
    }
    return z;
  }

  /** Les cases de 64 m à moins de `within` d'une route. */
  private near(within: number): (x: number, y: number) => boolean {
    const bin = 64, nx = Math.ceil((BOX.x1 - BOX.x0) / bin) + 1, ny = Math.ceil((BOX.y1 - BOX.y0) / bin) + 1;
    const on = new Uint8Array(nx * ny);
    const k = Math.ceil((within + 46) / bin);
    for (const r of this.spec.roads) for (let s = 0; s < r.length; s += 24) {
      const [x, y] = r.point(s);
      const ci = Math.floor((x - BOX.x0) / bin), cj = Math.floor((y - BOX.y0) / bin);
      for (let j = cj - k; j <= cj + k; j++) for (let i = ci - k; i <= ci + k; i++) {
        if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
        const dx = BOX.x0 + (i + 0.5) * bin - x, dy = BOX.y0 + (j + 0.5) * bin - y;
        if (dx * dx + dy * dy < (within + 46) ** 2) on[j * nx + i] = 1;
      }
    }
    return (x, y) => on[clamp(Math.floor((y - BOX.y0) / bin), 0, ny - 1) * nx + clamp(Math.floor((x - BOX.x0) / bin), 0, nx - 1)] === 1;
  }

  /** Au pas de 8 m près des routes, de 32 m ailleurs (puis interpolé). */
  private bakeNatural(): Terrain {
    const cell = 8, { nx, ny } = grid(cell);
    const out = new Float32Array(nx * ny);
    const near = this.near(330);
    const K = 4;
    const cx = Math.ceil((nx - 1) / K) + 1, cy = Math.ceil((ny - 1) / K) + 1;
    const far = new Float32Array(cx * cy);
    for (let j = 0; j < cy; j++) for (let i = 0; i < cx; i++) far[j * cx + i] = this.shape(BOX.x0 + i * K * cell, BOX.y0 + j * K * cell);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = BOX.x0 + i * cell, y = BOX.y0 + j * cell;
      if (near(x, y)) out[j * nx + i] = this.shape(x, y);
      else {
        const u = i / K, v = j / K, a = Math.min(cx - 2, Math.floor(u)), b = Math.min(cy - 2, Math.floor(v)), s = u - a, t = v - b;
        const o = b * cx + a;
        out[j * nx + i] = (1 - t) * ((1 - s) * far[o] + s * far[o + 1]) + t * ((1 - s) * far[o + cx] + s * far[o + cx + 1]);
      }
    }
    return new Terrain({ x0: BOX.x0, y0: BOX.y0, nx, ny, cell }, out);
  }

  /** Le terrain : le relief, taillé en déblai et en remblai autour des routes (hors des ponts et des tunnels). */
  private carve(): Terrain {
    const { nx, ny } = grid(CELL);
    const out = new Float32Array(nx * ny);
    const n = this.natural;
    // Loin des routes : le relief de 8 m, une fois sur deux ses nœuds, entre eux la moyenne.
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = i >> 1, b = j >> 1, a1 = Math.min(a + (i & 1), n.nx - 1), b1 = Math.min(b + (j & 1), n.ny - 1);
      const w = n.nx + 4;
      out[j * nx + i] = 0.25 * (n.c[(b + 1) * w + a + 1] + n.c[(b + 1) * w + a1 + 1] + n.c[(b1 + 1) * w + a + 1] + n.c[(b1 + 1) * w + a1 + 1]);
    }
    const near = this.near(FINE);
    const segs: number[] = [], only: number[] = [];
    this.spec.roads.forEach((r, k) => {
      const step = 4;
      for (let i = 0; i < r.n; i += step) {
        const s = i * r.ds;
        const deck = this.spec.decks.find((d) => d.road === k && s > d.s0 && s < d.s1);
        if (!deck && this.spec.free[k].some(([a, b]) => s > a && s < b)) continue;
        r.at(i);
        const a = r.point(s, r.c[CH.pl]);
        r.at(i);
        const b = r.point(s, -r.c[CH.pr]);
        segs.push(a[0], a[1], a[2] - (deck?.under ?? 0), b[0], b[1], b[2] - (deck?.under ?? 0));
        only.push(deck ? 1 : 0);
      }
    });
    const S = Float64Array.from(segs), count = segs.length / 6;
    const bin = 32, bx = Math.ceil((BOX.x1 - BOX.x0) / bin) + 1, by = Math.ceil((BOX.y1 - BOX.y0) / bin) + 1;
    const bins: (number[] | undefined)[] = new Array(bx * by);
    for (let k = 0; k < count; k++) {
      const q = 6 * k;
      const i0 = Math.floor((Math.min(S[q], S[q + 3]) - REACH - BOX.x0) / bin), i1 = Math.floor((Math.max(S[q], S[q + 3]) + REACH - BOX.x0) / bin);
      const j0 = Math.floor((Math.min(S[q + 1], S[q + 4]) - REACH - BOX.y0) / bin), j1 = Math.floor((Math.max(S[q + 1], S[q + 4]) + REACH - BOX.y0) / bin);
      for (let j = Math.max(0, j0); j <= Math.min(by - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(bx - 1, i1); i++) (bins[j * bx + i] ??= []).push(k);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const x = BOX.x0 + i * CELL, y = BOX.y0 + j * CELL;
      const list = bins[Math.floor((y - BOX.y0) / bin) * bx + Math.floor((x - BOX.x0) / bin)];
      if (!list && !near(x, y)) continue;
      let h = n.height(x, y);
      if (list) {
        let lo = -Infinity, hi = Infinity, e2 = Infinity;
        const cut = this.spec.cut(x, y), fill = this.spec.fill(x, y);
        for (let m = 0; m < list.length; m++) {
          const q = 6 * list[m];
          const ax = S[q], ay = S[q + 1], az = S[q + 2], dx = S[q + 3] - ax, dy = S[q + 4] - ay;
          let t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = ax + t * dx - x, ey = ay + t * dy - y;
          const d2 = ex * ex + ey * ey;
          if (d2 > REACH * REACH) continue;
          // Les coupes sont tous les 4 m : entre deux, on est encore sur la plateforme.
          const e = Math.max(0, Math.sqrt(d2) - 2.1);
          const z = az + t * (S[q + 5] - az);
          if (only[list[m]] === 0 && z - fill * e > lo) lo = z - fill * e;
          if (z + cut * e < hi) hi = z + cut * e;
          if (d2 < e2) e2 = d2;
        }
        if (e2 < Infinity) {
          const near2 = Math.sqrt(e2);
          // Sous un pont seulement : rien à remblayer.
          if (lo === -Infinity) lo = -1e4;
          if (lo > hi) lo = hi = 0.5 * (lo + hi);
          const k = 1.4 * clamp(near2 / 12, 0.02, 1);
          const held = softMin(softMax(h, lo, k), hi, k);
          const t = clamp((near2 / REACH - 0.75) / 0.25, 0, 1);
          h = held + (h - held) * t * t * (3 - 2 * t);
        }
      }
      out[j * nx + i] = h;
    }
    return new Terrain({ x0: BOX.x0, y0: BOX.y0, nx, ny, cell: CELL }, out);
  }
}

/** La distance signée à une ligne, sur la grille de 24 m : positive à sa gauche (la terre). */
function distances(line: readonly P2[]): Float32Array {
  const cell = 24, { nx, ny } = grid(cell);
  const out = new Float32Array(nx * ny);
  const n = line.length - 1;
  const S = new Float64Array(4 * n);
  for (let k = 0; k < n; k++) S.set([line[k][0], line[k][1], line[k + 1][0] - line[k][0], line[k + 1][1] - line[k][1]], 4 * k);
  // La terre, un polygone : le rivage, fermé loin au nord.
  const poly: P2[] = [...line, [60000, line[n][1] - 3000], [60000, 60000], [-60000, 60000], [-60000, line[0][1] - 3000]];
  const m = poly.length;
  // La parité des croisements de chaque rangée : dedans ou dehors.
  const inside = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const y = BOX.y0 + j * cell;
    const xs: number[] = [];
    for (let k = 0; k < m; k++) {
      const a = poly[k], b = poly[(k + 1) % m];
      if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    xs.sort((a, b) => a - b);
    let at = 0;
    for (let i = 0; i < nx; i++) {
      while (at < xs.length && xs[at] < BOX.x0 + i * cell) at++;
      inside[j * nx + i] = at % 2;
    }
  }
  const toSegment = (k: number, x: number, y: number): number => {
    const o = 4 * k;
    const px = x - S[o], py = y - S[o + 1], ex = S[o + 2], ey = S[o + 3];
    let t = (px * ex + py * ey) / (ex * ex + ey * ey);
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const dx = px - t * ex, dy = py - t * ey;
    return dx * dx + dy * dy;
  };
  // Par blocs : les segments qui peuvent être les plus proches d'un bloc, puis ceux-là seulement.
  const B = 8, radius = cell * B * 0.71;
  const near = new Float64Array(n);
  const list: number[] = [];
  for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const cx = BOX.x0 + (bi + 0.5 * (B - 1)) * cell, cy = BOX.y0 + (bj + 0.5 * (B - 1)) * cell;
    let least = Infinity;
    for (let k = 0; k < n; k++) {
      near[k] = Math.sqrt(toSegment(k, cx, cy));
      if (near[k] < least) least = near[k];
    }
    list.length = 0;
    for (let k = 0; k < n; k++) if (near[k] <= least + 2 * radius) list.push(k);
    for (let j = bj; j < Math.min(ny, bj + B); j++) for (let i = bi; i < Math.min(nx, bi + B); i++) {
      let best = Infinity;
      for (let q = 0; q < list.length; q++) {
        const d = toSegment(list[q], BOX.x0 + i * cell, BOX.y0 + j * cell);
        if (d < best) best = d;
      }
      out[j * nx + i] = (inside[j * nx + i] ? 1 : -1) * Math.sqrt(best);
    }
  }
  return out;
}
