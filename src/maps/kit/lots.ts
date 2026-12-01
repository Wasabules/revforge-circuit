// Les parcelles d'un front bâti : un contour de façades découpé en immeubles. Les coins tombent toujours au milieu d'une parcelle.
import { Rng } from './num.ts';
import type { Outline } from './blocks.ts';

/** Ce que dit un quartier d'un point de son front ; null : on n'y bâtit pas. */
export interface District {
  id: string;
  /** Les étages au-dessus du rez-de-chaussée. */
  floors: readonly [number, number];
  width: readonly [number, number];
  depth: number;
}

export interface Lot {
  /** La façade, le long du front (l'îlot à gauche), et l'arrière, dans le même ordre. */
  front: [number, number][];
  back: [number, number][];
  length: number;
  district: string;
  floors: number;
  seed: number;
  /** Un coin de rue. */
  corner: boolean;
  /** Des voisins de part et d'autre (leur indice), −1 : un pignon nu. */
  prev: number;
  next: number;
}

/** Le profil d'un front sur une plage d'abscisses : des points serrés sur les arrondis. */
function polyline(o: Outline, s0: number, s1: number): [number, number][] {
  const out: [number, number][] = [];
  const push = (s: number): void => {
    const p = o.at(s);
    const last = out[out.length - 1];
    if (!last || Math.hypot(p.x - last[0], p.y - last[1]) > 0.02) out.push([p.x, p.y]);
  };
  push(s0);
  for (const turn of [0, o.length]) for (const p of o.pieces) {
    const a = p.s0 + turn, n = p.kind === 'line' ? 1 : Math.max(1, Math.ceil(p.length / 1.6));
    for (let i = 0; i <= n; i++) {
      const s = a + (p.length * i) / n;
      if (s > s0 + 0.05 && s < s1 - 0.05) push(s);
    }
  }
  push(s1 - 1e-6);
  return out;
}

/** Le front rentré de `depth` : l'arrière d'une parcelle, point par point ; là où il se croiserait, il se resserre. */
export function inward(front: readonly (readonly [number, number])[], depth: number): [number, number][] {
  const n = front.length;
  return front.map((p, i) => {
    const a = front[Math.max(0, i - 1)], b = front[Math.min(n - 1, i + 1)];
    const ux = p[0] - a[0], uy = p[1] - a[1], vx = b[0] - p[0], vy = b[1] - p[1];
    const lu = Math.hypot(ux, uy) || 1, lv = Math.hypot(vx, vy) || 1;
    // Les bouts sont d'équerre ; un sommet suit la bissectrice.
    const nx = i === 0 ? -vy / lv : i === n - 1 ? -uy / lu : -uy / lu - vy / lv, ny = i === 0 ? vx / lv : i === n - 1 ? ux / lu : ux / lu + vx / lv;
    const l = Math.hypot(nx, ny) || 1;
    const c = i === 0 || i === n - 1 ? 1 : Math.max(0.5, l / 2);
    return [p[0] + (nx / l) * (depth / c), p[1] + (ny / l) * (depth / c)];
  });
}

export function lotsOf(o: Outline, seed: number, pick: (x: number, y: number, nx: number, ny: number) => District | null): Lot[] {
  const rng = new Rng(seed);
  const L = o.length;
  // Les coins francs : des arcs convexes courts.
  const corners = o.pieces.filter((p) => p.kind === 'arc' && p.turn > 0 && p.r < 8 && p.length > 1.5).map((p) => [p.s0, p.s0 + p.length] as [number, number]);
  const districtAt = (s: number): District | null => {
    const p = o.at(s);
    return pick(p.x, p.y, p.nx, p.ny);
  };
  // Les plages bâties, au demi-mètre.
  const n = Math.round(L / 0.5);
  const on = Array.from({ length: n }, (_, i) => districtAt((i * L) / n));
  const runs: [number, number][] = [];
  const all = on.every((v) => v !== null);
  if (all) {
    // Tout le tour : on part du milieu du plus long côté.
    const longest = o.pieces.filter((p) => p.kind === 'line').sort((a, b) => b.length - a.length)[0];
    const s = longest.s0 + longest.length * 0.5;
    runs.push([s, s + L]);
  } else {
    const first = on.findIndex((v) => v === null);
    for (let i = 0; i < n; i++) {
      const k = (first + i) % n;
      if (on[k] === null) continue;
      const s = ((first + i) * L) / n;
      const last = runs[runs.length - 1];
      if (last && s - last[1] < 0.75) last[1] = s;
      else runs.push([s, s]);
    }
  }
  const lots: Lot[] = [];
  for (const [a, b] of runs) {
    if (b - a < 4) continue;
    const base = lots.length;
    let s = a;
    while (s < b - 0.2) {
      const d = districtAt(s + 0.3) ?? districtAt(s + 2);
      if (!d) break;
      let w = rng.range(d.width[0], d.width[1]);
      let corner = false;
      for (const [c0, c1] of corners) for (const t of [0, L]) {
        const e0 = c0 + t, e1 = c1 + t;
        if (e1 <= s || e0 >= s + w + 6) continue;
        // Un coin dans cette parcelle, ou juste après : elle le prend en entier, ou s'arrête bien avant.
        if (e0 - s > 14) w = e0 - s - 6.5;
        else {
          w = e1 + 6.5 - s;
          corner = true;
        }
      }
      if (s + w > b - 7) w = b - s;
      // Une dernière parcelle trop longue se coupe en deux.
      if (!corner && w > d.width[1] * 1.6) w *= 0.5;
      const front = polyline(o, s, s + w);
      lots.push({
        front, back: inward(front, d.depth), length: w, district: d.id, floors: d.floors[0] + rng.int(d.floors[1] - d.floors[0] + 1), seed: Math.floor(rng.next() * 1e9), corner,
        prev: s === a ? -1 : lots.length - 1, next: lots.length + 1,
      });
      s += w;
    }
    const end = lots.length - 1;
    if (end >= base) {
      lots[end].next = all ? base : -1;
      if (all) lots[base].prev = end;
    }
  }
  return lots;
}
