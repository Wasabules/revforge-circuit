// Ce qui ne bouge pas : les murs (des lignes brisées à hauteur constante, d'une épaisseur), et les poteaux, rangés dans une grille. Un mur est
// une suite de pans droits et de cylindres à ses sommets : on glisse d'un pan à l'autre sans accrocher.
import type { GameMap, Wall } from '../../maps/types.ts';

export interface WallMaterial {
  friction: number;
  restitution: number;
  /** Un mur mou (des pneus) : sa fréquence (Hz) et son amortissement face à la voiture ; 0, rigide. */
  softHz: number;
}
export const WALL_MATERIALS: Readonly<Record<Wall['kind'], WallMaterial>> = {
  concrete: { friction: 0.45, restitution: 0.12, softHz: 0 },
  rail: { friction: 0.28, restitution: 0.08, softHz: 14 },
  tyres: { friction: 0.75, restitution: 0.05, softHz: 5 },
  building: { friction: 0.5, restitution: 0.1, softHz: 0 },
  rock: { friction: 0.6, restitution: 0.08, softHz: 0 },
  fence: { friction: 0.35, restitution: 0.08, softHz: 8 },
};
export const WALL_KINDS = ['concrete', 'rail', 'tyres', 'building', 'rock', 'fence'] as const;
const POST: WallMaterial = { friction: 0.5, restitution: 0.08, softHz: 0 };

const CELL = 16;

export class Statics {
  /** Les pans : ax ay az bx by bz, hauteur, demi-épaisseur. */
  readonly seg: Float64Array;
  readonly segMaterial: WallMaterial[] = [];
  readonly segments: number;
  /** Les cylindres (poteaux, sommets des murs) : x, y, bas, haut, rayon. */
  readonly cyl: Float64Array;
  readonly cylMaterial: WallMaterial[] = [];
  /** Le sommet d'un mur entre deux pans : sa normale moyenne (vers la gauche du mur) et son angle (positif à gauche) ; un angle nul, un bout. */
  private readonly corner: Float64Array;
  readonly cylinders: number;

  private readonly x0: number;
  private readonly y0: number;
  private readonly nx: number;
  private readonly ny: number;
  private readonly start: Int32Array;
  private readonly items: Int32Array;
  private readonly stamp: Int32Array;
  private mark = 0;
  /** Ce qu'a trouvé la dernière recherche : un pan k en k, un cylindre j en −1 − j. */
  readonly found = new Int32Array(512);

  constructor(map: GameMap) {
    const seg: number[] = [], cyl: number[] = [], corner: number[] = [];
    for (const w of map.walls) {
      const n = w.points.length;
      const m = WALL_MATERIALS[w.kind];
      const half = Math.max(0.5 * w.thickness, 0.02);
      const last = w.closed ? n : n - 1;
      for (let k = 0; k < last; k++) {
        const a = w.points[k], b = w.points[(k + 1) % n];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4) continue;
        seg.push(a[0], a[1], a[2], b[0], b[1], b[2], w.height, half);
        this.segMaterial.push(m);
      }
      for (let k = 0; k < n; k++) {
        const p = w.points[k];
        cyl.push(p[0], p[1], p[2], p[2] + w.height, half);
        if (!w.closed && (k === 0 || k === n - 1)) corner.push(0, 0, 0);
        else {
          const a = w.points[(k + n - 1) % n], b = w.points[(k + 1) % n];
          const la = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
          const ux = (p[0] - a[0]) / la, uy = (p[1] - a[1]) / la, vx = (b[0] - p[0]) / lb, vy = (b[1] - p[1]) / lb;
          const turn = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
          corner.push(-(uy + vy), ux + vx, Math.abs(turn) < 1e-9 ? 1e-9 : turn);
        }
        this.cylMaterial.push(m);
      }
    }
    for (const p of map.posts) {
      cyl.push(p.at[0], p.at[1], p.at[2], p.at[2] + p.height, p.radius);
      corner.push(0, 0, 0);
      this.cylMaterial.push(POST);
    }
    this.seg = Float64Array.from(seg);
    this.cyl = Float64Array.from(cyl);
    this.corner = Float64Array.from(corner);
    this.segments = this.segMaterial.length;
    this.cylinders = this.cylMaterial.length;
    // La grille couvre tout ce qui existe ; hors d'elle, il n'y a rien.
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const grow = (x: number, y: number, r: number): void => {
      x0 = Math.min(x0, x - r);
      y0 = Math.min(y0, y - r);
      x1 = Math.max(x1, x + r);
      y1 = Math.max(y1, y + r);
    };
    for (let k = 0; k < this.segments; k++) {
      grow(this.seg[8 * k], this.seg[8 * k + 1], this.seg[8 * k + 7]);
      grow(this.seg[8 * k + 3], this.seg[8 * k + 4], this.seg[8 * k + 7]);
    }
    for (let k = 0; k < this.cylinders; k++) grow(this.cyl[5 * k], this.cyl[5 * k + 1], this.cyl[5 * k + 4]);
    if (!(x1 >= x0)) {
      x0 = y0 = 0;
      x1 = y1 = 1;
    }
    this.x0 = x0;
    this.y0 = y0;
    this.nx = Math.max(1, Math.ceil((x1 - x0) / CELL));
    this.ny = Math.max(1, Math.ceil((y1 - y0) / CELL));
    const total = this.nx * this.ny;
    const counts = new Int32Array(total + 1);
    const each = (put: (cell: number, item: number) => void): void => {
      for (let k = 0; k < this.segments; k++) {
        const o = 8 * k, r = this.seg[o + 7];
        this.cells(Math.min(this.seg[o], this.seg[o + 3]) - r, Math.min(this.seg[o + 1], this.seg[o + 4]) - r, Math.max(this.seg[o], this.seg[o + 3]) + r, Math.max(this.seg[o + 1], this.seg[o + 4]) + r, (c, cx, cy) => {
          // Un pan long et de biais ne touche qu'une bande de cases.
          const px = this.x0 + (cx + 0.5) * CELL, py = this.y0 + (cy + 0.5) * CELL;
          const dx = this.seg[o + 3] - this.seg[o], dy = this.seg[o + 4] - this.seg[o + 1];
          const l = Math.hypot(dx, dy);
          const off = Math.abs((px - this.seg[o]) * dy - (py - this.seg[o + 1]) * dx) / l;
          if (off <= CELL * 0.7072 + r) put(c, k);
        });
      }
      for (let k = 0; k < this.cylinders; k++) {
        const o = 5 * k, r = this.cyl[o + 4];
        this.cells(this.cyl[o] - r, this.cyl[o + 1] - r, this.cyl[o] + r, this.cyl[o + 1] + r, (c) => put(c, -1 - k));
      }
    };
    each((c) => counts[c + 1]++);
    for (let c = 0; c < total; c++) counts[c + 1] += counts[c];
    this.start = counts;
    this.items = new Int32Array(counts[total]);
    const at = counts.slice(0, total);
    each((c, item) => {
      this.items[at[c]++] = item;
    });
    this.stamp = new Int32Array(this.segments + this.cylinders);
  }

  private cells(x0: number, y0: number, x1: number, y1: number, visit: (cell: number, cx: number, cy: number) => void): void {
    const i0 = Math.max(0, Math.floor((x0 - this.x0) / CELL)), i1 = Math.min(this.nx - 1, Math.floor((x1 - this.x0) / CELL));
    const j0 = Math.max(0, Math.floor((y0 - this.y0) / CELL)), j1 = Math.min(this.ny - 1, Math.floor((y1 - this.y0) / CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) visit(j * this.nx + i, i, j);
  }

  /** Les pans et les cylindres des cases que touche ce rectangle, dans `found` ; rend leur nombre. */
  query(x0: number, y0: number, x1: number, y1: number): number {
    const mark = ++this.mark;
    const i0 = Math.max(0, Math.floor((x0 - this.x0) / CELL)), i1 = Math.min(this.nx - 1, Math.floor((x1 - this.x0) / CELL));
    const j0 = Math.max(0, Math.floor((y0 - this.y0) / CELL)), j1 = Math.min(this.ny - 1, Math.floor((y1 - this.y0) / CELL));
    let n = 0;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const c = j * this.nx + i;
        for (let k = this.start[c]; k < this.start[c + 1]; k++) {
          const item = this.items[k];
          const id = item >= 0 ? item : this.segments - 1 - item;
          if (this.stamp[id] === mark) continue;
          this.stamp[id] = mark;
          if (n < this.found.length) this.found[n++] = item;
        }
      }
    }
    return n;
  }

  /** Le sommet d'un mur vu de son côté creux, ou presque plat : ses deux pans suffisent. */
  hiddenFrom(cylinder: number, x: number, y: number): boolean {
    const turn = this.corner[3 * cylinder + 2];
    if (turn === 0) return false;
    const left = (x - this.cyl[5 * cylinder]) * this.corner[3 * cylinder] + (y - this.cyl[5 * cylinder + 1]) * this.corner[3 * cylinder + 1] > 0;
    return left ? turn > -0.28 : turn < 0.28;
  }

  /** La part du chemin de (x, y, z) vers (x + dx…) libre de murs et de poteaux (0 à 1), à `margin` près : pour la caméra. */
  clearShare(x: number, y: number, z: number, dx: number, dy: number, dz: number, margin: number): number {
    const n = this.query(Math.min(x, x + dx) - margin, Math.min(y, y + dy) - margin, Math.max(x, x + dx) + margin, Math.max(y, y + dy) + margin);
    let best = 1;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-9) return 1;
    for (let k = 0; k < n; k++) {
      const item = this.found[k];
      if (item >= 0) {
        const o = 8 * item, s = this.seg;
        const ux = s[o + 3] - s[o], uy = s[o + 4] - s[o + 1];
        const den = dx * uy - dy * ux;
        if (Math.abs(den) < 1e-9) continue;
        const wx = s[o] - x, wy = s[o + 1] - y;
        const t = (wx * uy - wy * ux) / den, u = (wx * dy - wy * dx) / den;
        if (t < 0 || t > 1 || u < -0.02 || u > 1.02) continue;
        const zt = z + dz * t, base = s[o + 2] + (s[o + 5] - s[o + 2]) * u;
        if (zt > base + s[o + 6] + 0.1 || zt < base - 2) continue;
        const l = Math.sqrt(l2), ul = Math.hypot(ux, uy);
        // L'épaisseur du mur, vue sous l'angle du chemin.
        const thick = (s[o + 7] + margin) * Math.min((l * ul) / Math.abs(den), 6);
        best = Math.min(best, t - thick / l);
      } else {
        const o = 5 * (-1 - item), c = this.cyl;
        const r = c[o + 4] + margin;
        const t = ((c[o] - x) * dx + (c[o + 1] - y) * dy) / l2;
        if (t < 0 || t > 1) continue;
        const px = x + dx * t - c[o], py = y + dy * t - c[o + 1];
        const d2 = px * px + py * py;
        if (d2 > r * r) continue;
        const zt = z + dz * t;
        if (zt > c[o + 3] || zt < c[o + 2] - 2) continue;
        best = Math.min(best, t - Math.sqrt((r * r - d2) / l2));
      }
    }
    return Math.max(best, 0);
  }
}
