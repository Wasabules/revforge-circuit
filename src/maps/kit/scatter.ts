// Les semis d'une carte : arbres et buissons, posés par la carte elle-même (leurs troncs arrêtent une voiture), et le parcellaire des champs.
import type { Post } from '../types.ts';
import { Rng, hash2 } from './num.ts';
import type { Ground } from './ground.ts';
import type { Species } from '../scene/foliage.ts';
import type { Plant } from '../scene/plants.ts';

/** Le rayon du tronc (m) de chaque essence, à l'échelle 1. */
export const TRUNK: Record<Species, number> = { oak: 0.42, ash: 0.34, poplar: 0.32, birch: 0.19, spruce: 0.3, larch: 0.28, pine: 0.3, bush: 0, young: 0.1, parasol: 0.3, cypress: 0.16, maritime: 0.28, holm: 0.24 };

/** La distance d'un point au bord de la plateforme de la route la plus proche (m) ; 1e9 au large. */
export function clearance(ground: Ground, x: number, y: number): number {
  let best = 1e9;
  for (const b of ground.branches(x, y)) best = Math.min(best, Math.abs(b.d) - b.platform);
  return best;
}

export interface ScatterOptions {
  box: { x0: number; x1: number; y0: number; y1: number };
  spacing: number;
  seed: number;
  /** La chance qu'un pied pousse ici (0 à 1), et quelle essence : null, rien. */
  pick: (x: number, y: number, rng: Rng) => { species: Species; scale: number } | null;
  /** L'écart au bord de plateforme. */
  clear: number;
  /** Une zone interdite. */
  blocked?: (x: number, y: number) => boolean;
}

/** Sème sur une grille brouillée. */
export function scatter(ground: Ground, o: ScatterOptions): Plant[] {
  const out: Plant[] = [];
  const nx = Math.floor((o.box.x1 - o.box.x0) / o.spacing), ny = Math.floor((o.box.y1 - o.box.y0) / o.spacing);
  const rng = new Rng(o.seed);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = o.box.x0 + (i + 0.5 + 0.86 * (hash2(i, j, o.seed) - 0.5)) * o.spacing, y = o.box.y0 + (j + 0.5 + 0.86 * (hash2(i, j, o.seed + 1) - 0.5)) * o.spacing;
    const p = o.pick(x, y, rng);
    if (!p) continue;
    if (o.blocked?.(x, y)) continue;
    if (clearance(ground, x, y) < o.clear) continue;
    out.push({ x, y, z: ground.height(x, y), species: p.species, scale: p.scale, yaw: hash2(i, j, o.seed + 2) * 6.283, tint: hash2(i, j, o.seed + 3) });
  }
  return out;
}

/** Plante le long d'une ligne. */
export function rowOf(ground: Ground, pts: readonly (readonly [number, number])[], o: { step: number; species: Species; scale: [number, number]; jitter: number; seed: number; clear?: number; blocked?: (x: number, y: number) => boolean }): Plant[] {
  const out: Plant[] = [];
  const rng = new Rng(o.seed);
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(l / o.step));
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const x = a[0] + (b[0] - a[0]) * t + rng.range(-o.jitter, o.jitter), y = a[1] + (b[1] - a[1]) * t + rng.range(-o.jitter, o.jitter);
      if (o.blocked?.(x, y) || (o.clear !== undefined && clearance(ground, x, y) < o.clear)) continue;
      out.push({ x, y, z: ground.height(x, y), species: o.species, scale: rng.range(o.scale[0], o.scale[1]), yaw: rng.next() * 6.283, tint: rng.next() });
    }
  }
  return out;
}

/** Les troncs qu'une voiture peut toucher : ceux d'une bande le long des routes. */
export function trunks(ground: Ground, plants: readonly Plant[], within: number): Post[] {
  const out: Post[] = [];
  for (const p of plants) {
    const r = TRUNK[p.species] * p.scale;
    if (r < 0.06) continue;
    let near = 1e9;
    for (const b of ground.branches(p.x, p.y)) near = Math.min(near, Math.abs(b.d) - b.half);
    if (near < within) out.push({ at: [p.x, p.y, p.z], radius: r, height: 4 * p.scale });
  }
  return out;
}

// ── Le parcellaire ──

/** Des champs de formes irrégulières, qui se répètent tous les `period` mètres. */
export class Fields {
  readonly count: number;
  readonly period: number;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  /** Par champ : un nombre de 0 à 1. */
  readonly value: Float32Array;
  constructor(count: number, period: number, seed: number) {
    this.count = count;
    this.period = period;
    const rng = new Rng(seed);
    const n = count * count;
    this.px = Float32Array.from({ length: n }, () => 0.5 + 0.72 * (rng.next() - 0.5));
    this.py = Float32Array.from({ length: n }, () => 0.5 + 0.72 * (rng.next() - 0.5));
    this.value = Float32Array.from({ length: n }, () => rng.next());
  }
  /** Le champ d'un point, son voisin, et la distance (m) à leur limite. */
  at(x: number, y: number): { id: number; other: number; edge: number } {
    const c = this.count, m = this.period / c;
    const u = (((x % this.period) + this.period) % this.period) / m, v = (((y % this.period) + this.period) % this.period) / m;
    const iu = Math.floor(u), iv = Math.floor(v);
    let d1 = 1e9, d2 = 1e9, id = 0, other = 0, ax = 0, ay = 0, bx = 0, by = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const k = ((iv + j + c) % c) * c + ((iu + i + c) % c);
      const x1 = iu + i + this.px[k], y1 = iv + j + this.py[k];
      // Une distance un peu carrée : des champs plutôt que des bulles.
      const dx = Math.abs(x1 - u), dy = Math.abs(y1 - v);
      const d = Math.pow(dx * dx * dx + dy * dy * dy, 1 / 3);
      if (d < d1) {
        d2 = d1;
        other = id;
        bx = ax;
        by = ay;
        d1 = d;
        id = k;
        ax = x1;
        ay = y1;
      } else if (d < d2) {
        d2 = d;
        other = k;
        bx = x1;
        by = y1;
      }
    }
    const l = Math.hypot(ax - bx, ay - by) || 1;
    return { id, other, edge: ((d2 - d1) * m * 1) / Math.max(0.6, l) * 0.8 };
  }
}
