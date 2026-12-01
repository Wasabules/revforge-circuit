// Ce que les essais des cartes mesurent, en fonctions : chacune rend le pire cas, pour qu'on puisse aussi l'essayer sur un sol saboté.
import type { GroundSample, Route, Wall } from '../src/maps/types.ts';
import type { Ground } from '../src/maps/kit/ground.ts';
import type { Road } from '../src/maps/kit/road.ts';

export type GroundFn = (x: number, y: number, out: GroundSample) => GroundSample;
export const newSample = (): GroundSample => ({ height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 });

export interface Continuity {
  /** Le plus grand écart entre la hauteur et ce que la normale annonçait à 1 mm de là (m). */
  jump: number;
  jumpAt: [number, number];
  /** Le plus grand changement de normale à 1 cm de là. */
  turn: number;
  turnAt: [number, number];
  points: number;
}

/** Saute-t-on, en hauteur ou en pente, quelque part autour de ces points ? */
export function continuity(ground: GroundFn, points: Iterable<readonly [number, number]>): Continuity {
  const a = newSample(), b = newSample();
  const out: Continuity = { jump: 0, jumpAt: [0, 0], turn: 0, turnAt: [0, 0], points: 0 };
  let k = 0;
  for (const [x, y] of points) {
    out.points++;
    ground(x, y, a);
    const t = (k++ * 2.399963) % (2 * Math.PI);
    const ux = Math.cos(t), uy = Math.sin(t);
    const e = 1e-3;
    ground(x + e * ux, y + e * uy, b);
    const j = Math.abs(b.height - (a.height - (a.normal[0] * e * ux + a.normal[1] * e * uy) / a.normal[2]));
    if (j > out.jump) {
      out.jump = j;
      out.jumpAt = [x, y];
    }
    ground(x + 0.01 * ux, y + 0.01 * uy, b);
    const n = Math.hypot(b.normal[0] - a.normal[0], b.normal[1] - a.normal[1], b.normal[2] - a.normal[2]);
    if (n > out.turn) {
      out.turn = n;
      out.turnAt = [x, y];
    }
  }
  return out;
}

/** Des points le long d'une route, d'un bord à l'autre de ce qu'elle touche. */
export function* alongRoad(road: Road, step: number, across: number, beyond = 12): Generator<[number, number]> {
  let shift = 0;
  for (let s = 0; s < road.length; s += step) {
    const l = road.widths(s, 1), r = road.widths(s, -1);
    shift = (shift + 0.317) % 1;
    for (let d = -(r.platform + r.blend + beyond); d < l.platform + l.blend + beyond; d += across) {
      const p = road.point(s, d + shift * across);
      yield [p[0], p[1]];
    }
  }
}

/** Des points partout. */
export function* everywhere(b: { x0: number; x1: number; y0: number; y1: number }, n: number): Generator<[number, number]> {
  for (let i = 1; i <= n; i++) yield [b.x0 + ((i * 0.7548776662466927) % 1) * (b.x1 - b.x0), b.y0 + ((i * 0.5698402909980532) % 1) * (b.y1 - b.y0)];
}

/** Les points de chaussée qui n'en sont pas (un trou), sur toute la longueur. */
export function holes(ground: GroundFn, road: Road, allowed: readonly string[], step = 1.5): number {
  const a = newSample();
  let bad = 0;
  const from = road.closed ? 0 : road.endFade * road.ds, to = road.closed ? road.length : road.length - road.endFade * road.ds;
  for (let s = from; s < to; s += step) {
    const l = road.widths(s, 1).half - 0.03, r = road.widths(s, -1).half - 0.03;
    for (let t = 0; t <= 1; t += 0.1) {
      const p = road.point(s, -r + t * (l + r));
      if (!allowed.includes(ground(p[0], p[1], a).surface)) bad++;
    }
  }
  return bad;
}

/** La part des vibreurs intérieurs et extérieurs trouvés où on les attend : à l'intérieur au milieu du virage, à l'extérieur à sa sortie. */
export function kerbsFound(ground: GroundFn, road: Road, flip = 1): { inside: number; outside: number; stray: number; turns: number } {
  const a = newSample();
  let inside = 0, outside = 0, stray = 0;
  for (const t of road.align.turns) {
    const side = (t.angle > 0 ? 1 : -1) * flip;
    const at = (s: number, d: number): string => {
      const p = road.point(((s % road.length) + road.length) % road.length, d);
      return ground(p[0], p[1], a).surface;
    };
    const wi = road.widths(t.mid, side as 1 | -1).half, wo = road.widths(t.s1 % road.length, -side as 1 | -1).half;
    if (at(t.mid, side * (wi + 0.6)) === 'kerb') inside++;
    if (at(t.s1 + 8, -side * (wo + 0.6)) === 'kerb') outside++;
    if (at(t.mid, -side * (road.widths(t.mid, -side as 1 | -1).half + 0.6)) === 'kerb') stray++;
  }
  return { inside, outside, stray, turns: road.align.turns.length };
}

/** La distance la plus courte d'un mur au bord d'une chaussée (m), points et milieux compris. */
export function wallClearance(ground: Ground, walls: readonly Wall[]): { least: number; at: [number, number] } {
  let least = Infinity;
  let where: [number, number] = [0, 0];
  for (const w of walls) {
    const n = w.closed ? w.points.length : w.points.length - 1;
    for (let i = 0; i < n; i++) {
      const p = w.points[i], q = w.points[(i + 1) % w.points.length];
      for (const t of [0, 0.5]) {
        const x = p[0] + t * (q[0] - p[0]), y = p[1] + t * (q[1] - p[1]);
        for (const b of ground.branches(x, y)) {
          const c = Math.abs(b.d) - b.half - w.thickness / 2;
          if (c < least) {
            least = c;
            where = [x, y];
          }
        }
      }
    }
  }
  return { least, at: where };
}

/** Le retour sur la piste, jeté de n'importe où : l'écart au tracé (m) et au cap (rad), au pire. */
export function rescueError(rescue: (x: number, y: number) => { position: readonly number[]; heading: number }, route: Route, points: Iterable<readonly [number, number]>): { off: number; turn: number } {
  let off = 0, turn = 0;
  const l = route.line;
  for (const [x, y] of points) {
    const p = rescue(x, y);
    let best = Infinity, k = 0;
    const n = route.closed ? l.length : l.length - 1;
    for (let i = 0; i < n; i++) {
      const a = l[i], b = l[(i + 1) % l.length];
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((p.position[0] - a[0]) * dx + (p.position[1] - a[1]) * dy) / (dx * dx + dy * dy)));
      const d = Math.hypot(a[0] + t * dx - p.position[0], a[1] + t * dy - p.position[1]);
      if (d < best) {
        best = d;
        k = i;
      }
    }
    off = Math.max(off, best);
    const a = l[k], b = l[(k + 1) % l.length];
    const h = Math.atan2(b[1] - a[1], b[0] - a[0]) - p.heading;
    turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(h), Math.cos(h))));
  }
  return { off, turn };
}

export interface Profile {
  length: number;
  zMin: number;
  zMax: number;
  grade: number;
  bank: number;
  radius: number;
  crest: number;
  dip: number;
  straight: number;
  /** Le cumul des montées (m). */
  climb: number;
}

/** Les bornes d'une route : pente, dévers, rayons en plan et en long. */
export function profile(road: Road): Profile {
  const o: Profile = { length: road.length, zMin: 1e9, zMax: -1e9, grade: 0, bank: 0, radius: 1e9, crest: 1e9, dip: 1e9, straight: 0, climb: 0 };
  const z = new Float64Array(road.n);
  for (let i = 0; i < road.n; i++) {
    road.at(i);
    z[i] = road.c[2];
    o.zMin = Math.min(o.zMin, z[i]);
    o.zMax = Math.max(o.zMax, z[i]);
    o.grade = Math.max(o.grade, Math.abs(road.cu[2] / road.ds));
    o.bank = Math.max(o.bank, Math.abs(road.c[3]));
    const k = Math.abs(road.align.curvature[i]);
    if (k > 1e-6) o.radius = Math.min(o.radius, 1 / k);
  }
  const h = Math.round(5 / road.ds);
  for (let i = 0; i < road.n; i++) {
    const a = road.closed ? (i + road.n - h) % road.n : i - h, b = road.closed ? (i + h) % road.n : i + h;
    if (a < 0 || b >= road.n) continue;
    const k = (z[b] - 2 * z[i] + z[a]) / (h * road.ds) ** 2;
    if (k < -1e-9) o.crest = Math.min(o.crest, -1 / k);
    if (k > 1e-9) o.dip = Math.min(o.dip, 1 / k);
    const j = road.closed ? (i + 1) % road.n : Math.min(road.n - 1, i + 1);
    o.climb += Math.max(0, z[j] - z[i]);
  }
  // La plus longue ligne droite (courbure nulle), bouclée.
  let run = 0;
  for (let i = 0; i < 2 * road.n; i++) {
    if (Math.abs(road.align.curvature[i % road.n]) < 1e-9) run += road.ds;
    else run = 0;
    if (!road.closed && i === road.n - 1) break;
    o.straight = Math.max(o.straight, Math.min(run, road.length));
  }
  return o;
}

/** Le temps moyen d'un appel (µs), au meilleur de plusieurs passes, sur des points de la route et autour. */
export function callTime(ground: GroundFn, road: Road, n = 100000): number {
  const a = newSample();
  const px = new Float64Array(4096), py = new Float64Array(4096);
  for (let i = 0; i < 4096; i++) {
    const p = road.point((i * 37.77) % road.length, ((i * 7.31) % 24) - 12);
    px[i] = p[0];
    py[i] = p[1];
  }
  let best = Infinity, sum = 0;
  for (let pass = 0; pass < 6; pass++) {
    const t = performance.now();
    for (let i = 0; i < n; i++) sum += ground(px[i & 4095], py[i & 4095], a).height;
    best = Math.min(best, ((performance.now() - t) * 1000) / n);
  }
  return sum === Infinity ? 0 : best;
}

/** L'écart entre une tuile dessinée et le sol, sur les mailles que `keep` retient : sommets, milieux d'arêtes et centres. */
export function drawnError(ground: GroundFn, tiles: readonly { mesh: { geometry: { getAttribute(n: string): { array: ArrayLike<number> }; getIndex(): { array: ArrayLike<number> } | null } } }[], keep: (e: number) => boolean): { worst: number; at: [number, number]; triangles: number } {
  const a = newSample();
  let worst = 0, triangles = 0;
  let where: [number, number] = [0, 0];
  const probe = (x: number, y: number, z: number): void => {
    const d = Math.abs(ground(x, y, a).height - z);
    if (d > worst) {
      worst = d;
      where = [x, y];
    }
  };
  for (const t of tiles) {
    const g = t.mesh.geometry;
    const p = g.getAttribute('position').array, r = g.getAttribute('aRoad').array, idx = g.getIndex()!.array;
    for (let i = 0; i < idx.length; i += 3) {
      const v = [idx[i], idx[i + 1], idx[i + 2]];
      if (!v.every((k) => keep(r[4 * k + 2]))) continue;
      const P = v.map((k) => [p[3 * k], p[3 * k + 1], p[3 * k + 2]]);
      // Les jupes, debout, ne sont pas du sol.
      if (Math.abs((P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1])) < 1e-4) continue;
      triangles++;
      for (const [wa, wb, wc] of [[1, 0, 0], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5], [1 / 3, 1 / 3, 1 / 3]]) probe(wa * P[0][0] + wb * P[1][0] + wc * P[2][0], wa * P[0][1] + wb * P[1][1] + wc * P[2][1], wa * P[0][2] + wb * P[1][2] + wc * P[2][2]);
    }
  }
  return { worst, at: where, triangles };
}
