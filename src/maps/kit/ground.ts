// Le sol d'une carte : le terrain, les routes par-dessus (chacune exacte sur sa plateforme, puis raccordée), et des aires posées sur le tout
// (dalles, pavés, bosses). Un index en cases dit quels tronçons de route passent près d'un point : le pied se cherche là seulement, sur
// chaque brin à part, si bien que deux lacets voisins ne se confondent pas.
import type { GroundName } from '#revforge';
import type { GroundSample } from '../types.ts';
import { clamp } from './num.ts';
import type { Road } from './road.ts';
import type { Terrain } from './terrain.ts';

/** Une aire : elle lit et change l'état du sol sous un point (hauteur, gradient, revêtement, adhérence). */
export interface Pad {
  box: { x0: number; x1: number; y0: number; y1: number };
  apply(x: number, y: number, s: PadState): void;
}

export interface PadState {
  z: number;
  gx: number;
  gy: number;
  surface: GroundName;
  grip: number;
}

const CELL = 16;

export interface GroundSpec {
  terrain: Terrain;
  roads: readonly Road[];
  pads?: readonly Pad[];
  /** Le revêtement hors des routes, de la hauteur et de la pente (m/m). */
  base?: (x: number, y: number, z: number, slope: number) => GroundName;
  bounds: { x0: number; x1: number; y0: number; y1: number };
}

export class Ground {
  readonly terrain: Terrain;
  readonly roads: readonly Road[];
  readonly pads: readonly Pad[];
  private readonly base: NonNullable<GroundSpec['base']>;
  private readonly x0: number;
  private readonly y0: number;
  private readonly nx: number;
  private readonly ny: number;
  private readonly start: Int32Array;
  /** Trois entiers par tronçon : route, premier et dernier nœud (ce dernier peut dépasser n sur une route fermée). */
  private readonly runs: Int32Array;
  private readonly padStart: Int32Array;
  private readonly padList: Int32Array;
  private readonly pad: PadState = { z: 0, gx: 0, gy: 0, surface: 'grass', grip: 1 };
  // Les deux meilleurs brins : hauteur, gradient, poids, gradient du poids.
  private readonly s1 = new Float64Array(6);
  private readonly s2 = new Float64Array(6);
  /** Après `at` : hauteur, gradient ; la route du dernier point (−1 : aucune), son u, d et poids. */
  readonly out = new Float64Array(3);
  lastRoad = -1;
  readonly last = new Float64Array(3);

  constructor(spec: GroundSpec) {
    this.terrain = spec.terrain;
    this.roads = spec.roads;
    this.pads = spec.pads ?? [];
    this.base = spec.base ?? (() => 'grass');
    const b = spec.bounds;
    this.x0 = b.x0;
    this.y0 = b.y0;
    const nx = (this.nx = Math.ceil((b.x1 - b.x0) / CELL)), ny = (this.ny = Math.ceil((b.y1 - b.y0) / CELL));
    const cells: number[][] = Array.from({ length: nx * ny }, () => []);
    const half = CELL * Math.SQRT1_2;
    const lists: Map<number, number[]>[] = [];
    spec.roads.forEach((r, k) => {
      const touched = new Map<number, number[]>();
      lists.push(touched);
      for (let i = 0; i < r.n; i++) {
        r.at(i);
        const x = r.c[0], y = r.c[1];
        const reach = Math.max(r.c[7] + r.c[9], r.c[8] + r.c[10]) + half + r.ds;
        const i0 = clamp(Math.floor((x - reach - b.x0) / CELL), 0, nx - 1), i1 = clamp(Math.floor((x + reach - b.x0) / CELL), 0, nx - 1);
        const j0 = clamp(Math.floor((y - reach - b.y0) / CELL), 0, ny - 1), j1 = clamp(Math.floor((y + reach - b.y0) / CELL), 0, ny - 1);
        for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) {
          const cx = b.x0 + (q + 0.5) * CELL - x, cy = b.y0 + (j + 0.5) * CELL - y;
          if (cx * cx + cy * cy > reach * reach) continue;
          const c = j * nx + q;
          const list = touched.get(c);
          if (list) list.push(i);
          else touched.set(c, [i]);
        }
      }
      const gap = Math.ceil(12 / r.ds);
      for (const [c, nodes] of touched) {
        const found: [number, number][] = [];
        for (const i of nodes) {
          const lastRun = found[found.length - 1];
          if (lastRun && i - lastRun[1] <= gap) lastRun[1] = i;
          else found.push([i, i]);
        }
        if (r.closed && found.length > 1) {
          const first = found[0], lastRun = found[found.length - 1];
          if (first[0] + r.n - lastRun[1] <= gap) {
            lastRun[1] = first[1] + r.n;
            found.shift();
          }
        }
        for (const [a, e] of found) {
          const a1 = r.closed ? a - 2 : Math.max(0, a - 2), e1 = r.closed ? e + 2 : Math.min(r.n - 1, e + 2);
          if (a1 < 0) cells[c].push(k, a1 + r.n, e1 + r.n);
          else cells[c].push(k, a1, e1);
        }
      }
    });
    this.start = new Int32Array(nx * ny + 1);
    const runs: number[] = [];
    cells.forEach((c, i) => {
      this.start[i] = runs.length / 3;
      for (const v of c) runs.push(v);
    });
    this.start[nx * ny] = runs.length / 3;
    this.runs = Int32Array.from(runs);
    const padCells: number[][] = Array.from({ length: nx * ny }, () => []);
    this.pads.forEach((p, k) => {
      const i0 = clamp(Math.floor((p.box.x0 - b.x0) / CELL), 0, nx - 1), i1 = clamp(Math.floor((p.box.x1 - b.x0) / CELL), 0, nx - 1);
      const j0 = clamp(Math.floor((p.box.y0 - b.y0) / CELL), 0, ny - 1), j1 = clamp(Math.floor((p.box.y1 - b.y0) / CELL), 0, ny - 1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) padCells[j * nx + i].push(k);
    });
    this.padStart = new Int32Array(nx * ny + 1);
    const list: number[] = [];
    padCells.forEach((c, i) => {
      this.padStart[i] = list.length;
      for (const v of c) list.push(v);
    });
    this.padStart[nx * ny] = list.length;
    this.padList = Int32Array.from(list);
  }

  /** La hauteur et le gradient, sans les aires ni le revêtement ; garde la route la plus présente dans `lastRoad`, `last`. */
  private shape(x: number, y: number, cell: number): void {
    const { terrain, out, s1, s2, last } = this;
    terrain.at(x, y);
    const g = terrain.f;
    let n1 = -1, n2 = -1;
    if (cell >= 0) {
      for (let k = this.start[cell]; k < this.start[cell + 1]; k++) {
        const ri = this.runs[3 * k];
        const r = this.roads[ri];
        const u = r.foot(x, y, this.runs[3 * k + 1], this.runs[3 * k + 2]);
        if (u < -1e8) continue;
        r.height(x, y, u);
        const f = r.f;
        const W = f[3];
        if (W <= 0) continue;
        // Deux tronçons d'une case peuvent mener au même pied : il ne compte qu'une fois.
        if (n1 === ri && Math.abs(this.wrap(r, u - last[0])) < 1.5) continue;
        if (n1 < 0 || W > s1[3]) {
          if (n1 >= 0) {
            for (let q = 0; q < 6; q++) s2[q] = s1[q];
            n2 = n1;
          }
          for (let q = 0; q < 6; q++) s1[q] = f[q];
          n1 = ri;
          last[0] = u;
          last[1] = f[6];
          last[2] = W;
        } else if (n2 < 0 || W > s2[3]) {
          for (let q = 0; q < 6; q++) s2[q] = f[q];
          n2 = ri;
        }
      }
    }
    this.lastRoad = n1;
    if (n1 < 0) {
      out[0] = g[0];
      out[1] = g[1];
      out[2] = g[2];
      return;
    }
    const W = s1[3];
    if (n2 < 0 || W >= 1) {
      const dz = s1[0] - g[0];
      out[0] = g[0] + W * dz;
      out[1] = g[1] + W * (s1[1] - g[1]) + s1[4] * dz;
      out[2] = g[2] + W * (s1[2] - g[2]) + s1[5] * dz;
      return;
    }
    // Deux brins à la fois : chacun pèse par ce que l'autre lui laisse.
    const V = s2[3];
    const a = W * (1 - V), b = V * (1 - W), c = (1 - W) * (1 - V);
    const D = a + b + c, N = a * s1[0] + b * s2[0] + c * g[0];
    const ax = s1[4] * (1 - V) - W * s2[4], ay = s1[5] * (1 - V) - W * s2[5];
    const bx = s2[4] * (1 - W) - V * s1[4], by = s2[5] * (1 - W) - V * s1[5];
    const cx = -s1[4] * (1 - V) - (1 - W) * s2[4], cy = -s1[5] * (1 - V) - (1 - W) * s2[5];
    const z = N / D;
    out[0] = z;
    out[1] = (a * s1[1] + b * s2[1] + c * g[1] + ax * s1[0] + bx * s2[0] + cx * g[0] - z * (ax + bx + cx)) / D;
    out[2] = (a * s1[2] + b * s2[2] + c * g[2] + ay * s1[0] + by * s2[0] + cy * g[0] - z * (ay + by + cy)) / D;
  }

  private wrap(r: Road, du: number): number {
    return r.closed ? (du > r.n / 2 ? du - r.n : du < -r.n / 2 ? du + r.n : du) : du;
  }

  private cellOf(x: number, y: number): number {
    const i = Math.floor((x - this.x0) / CELL), j = Math.floor((y - this.y0) / CELL);
    return i < 0 || j < 0 || i >= this.nx || j >= this.ny ? -1 : j * this.nx + i;
  }

  /** Le contrat : le sol à la verticale de (x, y). */
  sample(x: number, y: number, s: GroundSample): GroundSample {
    const cell = this.cellOf(x, y);
    this.shape(x, y, cell);
    const { out } = this;
    let z = out[0], gx = out[1], gy = out[2];
    let grip = 1;
    let surface: GroundName;
    if (this.lastRoad >= 0 && this.last[2] >= 0.5) {
      const r = this.roads[this.lastRoad];
      // `height` a pu être rappelée sur un autre brin : on la refait si le poids ne correspond plus.
      if (r.f[3] !== this.s1[3] || r.f[6] !== this.last[1]) r.height(x, y, this.last[0]);
      const fallback = this.base(x, y, z, Math.sqrt(gx * gx + gy * gy));
      surface = r.surfaceAt(this.last[0], fallback);
      if (r.gripAt !== null) grip = r.gripAt[this.nodeOf(r, this.last[0])];
    } else surface = this.base(x, y, z, Math.sqrt(gx * gx + gy * gy));
    if (cell >= 0) {
      const a = this.padStart[cell], b = this.padStart[cell + 1];
      if (b > a) {
        const p = this.pad;
        p.z = z;
        p.gx = gx;
        p.gy = gy;
        p.surface = surface;
        p.grip = grip;
        for (let k = a; k < b; k++) {
          const q = this.pads[this.padList[k]];
          if (x < q.box.x0 || x > q.box.x1 || y < q.box.y0 || y > q.box.y1) continue;
          q.apply(x, y, p);
        }
        z = p.z;
        gx = p.gx;
        gy = p.gy;
        surface = p.surface;
        grip = p.grip;
      }
    }
    const l = 1 / Math.sqrt(1 + gx * gx + gy * gy);
    s.height = z;
    s.normal[0] = -gx * l;
    s.normal[1] = -gy * l;
    s.normal[2] = l;
    s.surface = surface;
    s.grip = grip;
    return s;
  }

  private nodeOf(r: Road, u: number): number {
    const i = Math.round(u);
    return r.closed ? ((i % r.n) + r.n) % r.n : clamp(i, 0, r.n - 1);
  }

  /** Les brins de route autour d'un point : [route, u, d, poids], du plus proche au plus lointain. Pour la construction, pas pour le jeu. */
  branches(x: number, y: number): { road: number; u: number; d: number; weight: number; platform: number; half: number }[] {
    const cell = this.cellOf(x, y);
    const out: { road: number; u: number; d: number; weight: number; platform: number; half: number }[] = [];
    if (cell < 0) return out;
    for (let k = this.start[cell]; k < this.start[cell + 1]; k++) {
      const ri = this.runs[3 * k], r = this.roads[ri];
      const u = r.foot(x, y, this.runs[3 * k + 1], this.runs[3 * k + 2]);
      if (u < -1e8) continue;
      r.height(x, y, u);
      out.push({ road: ri, u, d: r.f[6], weight: r.f[3], platform: r.f[9], half: r.f[8] });
    }
    return out.sort((a, b) => Math.abs(a.d) - Math.abs(b.d));
  }

  /** La hauteur seule. */
  height(x: number, y: number): number {
    return this.sample(x, y, this.probe).height;
  }
  private readonly probe: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 };
}
