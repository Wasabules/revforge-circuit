// Le Port Mauve : un quai de gymkhana au crépuscule. Un béton lisse à joints de dalles, des couloirs de conteneurs, une borne à contourner, deux tremplins
// à longue réception, un hangar traversant, des rails affleurants, et le bord du quai derrière un muret.
import { align, cornersToPieces } from '../kit/align.ts';
import { finishMap, newSample, propAt, rescueOn, wallThrough, type BuiltMap } from '../kit/build.ts';
import { Ground, type Pad, type PadState } from '../kit/ground.ts';
import { LAMP_TONES, type Lamp } from '../kit/lights.ts';
import { clamp } from '../kit/num.ts';
import { FOOTPRINTS, settle, type ParkedCar } from '../kit/parked.ts';
import { Terrain } from '../kit/terrain.ts';
import type { GameMap, Pose, Post, Prop, Route, Wall } from '../types.ts';
import { CIRCLE, CRANES, CRANE_HALF, DOCK, FAST, GYMKHANA, HANGAR, JUMPS, LORRIES, PARKED, PUDDLES, QUAY, RAILS, STACKS, footprint, type Jump } from './plan.ts';

/** L'adhérence du béton, et de ses flaques (supposées). */
export const GRIP = { slab: 0.95, puddle: 0.68 } as const;
/** Les dalles (m), la largeur et la profondeur d'un joint. */
export const SLAB = { size: 6, joint: 0.05, depth: 0.004 } as const;

export interface PortMap extends BuiltMap {
  lamps: Lamp[];
  posts: Post[];
  cars: ParkedCar[];
  lengths: { gymkhana: number; fast: number };
}

const step5 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (6 * t - 15) + 10));
const step5d = (t: number): number => (t <= 0 || t >= 1 ? 0 : 30 * t * t * (t - 1) * (t - 1));

// Les flaques, prêtes à lire : [x, y, 1/a, 1/b, cos, sin, portée²].
const POOLS = Float64Array.from(PUDDLES.flatMap(([x, y, a, b, h]) => [x, y, 1 / a, 1 / b, Math.cos(h), Math.sin(h), (1.5 * Math.max(a, b)) ** 2]));
/** La place d'un point dans une flaque : négatif dedans (en parts du rayon). */
export function puddleAt(x: number, y: number): number {
  let best = 9;
  for (let o = 0; o < POOLS.length; o += 7) {
    const dx = x - POOLS[o], dy = y - POOLS[o + 1];
    if (dx * dx + dy * dy > POOLS[o + 6]) continue;
    const u = (dx * POOLS[o + 4] + dy * POOLS[o + 5]) * POOLS[o + 2], v = (dy * POOLS[o + 4] - dx * POOLS[o + 5]) * POOLS[o + 3];
    const d = Math.sqrt(u * u + v * v) - 1;
    if (d < best) best = d;
  }
  return best;
}

/** Tout le quai : les joints, les rails, les tremplins, les flaques, et le vide du bassin. */
class Dock implements Pad {
  readonly box = DOCK;
  private h = 0;
  private hx = 0;
  private hy = 0;

  private jump(j: Jump, x: number, y: number): void {
    const u = (x - j.x) * j.ex + (y - j.y) * j.ey, v = -(x - j.x) * j.ey + (y - j.y) * j.ex;
    this.h = 0;
    const total = j.up + j.flat + j.down, a = v < 0 ? -v : v;
    if (u <= 0 || u >= total || a >= j.half + j.side) return;
    let p: number, pd: number;
    if (u < j.up) {
      p = step5(u / j.up);
      pd = step5d(u / j.up) / j.up;
    } else if (u < j.up + j.flat) {
      p = 1;
      pd = 0;
    } else {
      const t = (total - u) / j.down;
      p = step5(t);
      pd = -step5d(t) / j.down;
    }
    let w = 1, wd = 0;
    if (a > j.half) {
      const t = (j.half + j.side - a) / j.side;
      w = step5(t);
      wd = (-step5d(t) / j.side) * (v < 0 ? -1 : 1);
    }
    this.h = j.height * p * w;
    const du = j.height * pd * w, dv = j.height * p * wd;
    this.hx = du * j.ex - dv * j.ey;
    this.hy = du * j.ey + dv * j.ex;
  }

  apply(x: number, y: number, s: PadState): void {
    s.surface = 'smoothFloor';
    s.grip = GRIP.slab;
    if (y < QUAY.edge) {
      // Le bassin : à pic.
      s.z = QUAY.water - 4;
      s.gx = s.gy = 0;
      s.grip = 0.5;
      return;
    }
    let h = 0, hx = 0, hy = 0;
    for (let k = 0; k < JUMPS.length; k++) {
      const j = JUMPS[k];
      const dx = x - j.x, dy = y - j.y;
      if (dx > 34 || dx < -34 || dy > 34 || dy < -34) continue;
      this.jump(j, x, y);
      if (this.h === 0) continue;
      h = this.h;
      hx = this.hx;
      hy = this.hy;
    }
    s.z += h;
    s.gx += hx;
    s.gy += hy;
    // Les joints et les rails s'effacent sur les cinq premiers centimètres d'un tremplin.
    if (h < 0.05) {
      let z = 0, zx = 0, zy = 0;
      const half = SLAB.joint / 2;
      const ex = x - SLAB.size * Math.round(x / SLAB.size), ey = y - SLAB.size * Math.round(y / SLAB.size);
      for (let k = 0; k < 2; k++) {
        const e = k === 0 ? ex : ey;
        if (e >= half || e <= -half) continue;
        const t = e / half, q = 1 - t * t;
        // Un creux en cloche (C1 à ses bords).
        z -= SLAB.depth * q * q;
        const d = (SLAB.depth * 4 * t * q) / half;
        if (k === 0) zx += d;
        else zy += d;
      }
      for (let k = 0; k < RAILS.length; k++) {
        // Un rail affleurant : son champignon, trois millimètres au-dessus.
        const e = (y - RAILS[k]) / 0.07;
        if (e >= 1 || e <= -1) continue;
        const q = 1 - e * e;
        z += 0.003 * q * q;
        zy += (0.003 * -4 * e * q) / 0.07;
      }
      if (z !== 0) {
        const t = h / 0.05, w = 1 - step5(t), wd = -step5d(t) / 0.05;
        s.z += w * z;
        s.gx += w * zx + wd * hx * z;
        s.gy += w * zy + wd * hy * z;
      }
    }
    const up = h > 0.02;
    if (puddleAt(x, y) < 0 && !up) s.grip = GRIP.puddle;
  }
}

export function buildPort(): PortMap {
  const cell = 32, nx = Math.round((DOCK.x1 - DOCK.x0) / cell) + 1, ny = Math.round((DOCK.y1 - DOCK.y0) / cell) + 1;
  const terrain = new Terrain({ x0: DOCK.x0, y0: DOCK.y0, nx, ny, cell }, new Float32Array(nx * ny));
  const ground = new Ground({ terrain, roads: [], pads: [new Dock()], bounds: DOCK, base: () => 'smoothFloor' });
  const walls: Wall[] = [], posts: Post[] = [], props: Prop[] = [], lamps: Lamp[] = [];
  const through = (pts: readonly (readonly [number, number])[], kind: Wall['kind'], height: number, thickness: number, closed = false, step = 20): void => {
    walls.push(wallThrough(ground, pts, { kind, height, thickness, closed, step }));
  };
  const { west, east, north } = QUAY;
  // Le muret du bord, d'un bout à l'autre ; une clôture sur les trois autres côtés.
  through([[west, QUAY.muret], [east, QUAY.muret]], 'concrete', 0.85, 0.5, false, 12);
  through([[east, QUAY.muret], [east, north], [west, north], [west, QUAY.muret]], 'fence', 2.6, 0.16, false, 12);
  const block = (x: number, y: number, hx: number, hy: number, h: number, kind: Wall['kind'] = 'building'): void => through([[x - hx, y - hy], [x + hx, y - hy], [x + hx, y + hy], [x - hx, y + hy]], kind, h, 0.12, true, 40);
  for (const s of STACKS) {
    const f = footprint(s);
    block(f.x, f.y, f.hx, f.hy, 5.2);
  }
  // Le hangar : deux longs murs, des poteaux aux baies.
  for (const side of [1, -1]) through([[HANGAR.x0, HANGAR.y + side * HANGAR.half], [HANGAR.x1, HANGAR.y + side * HANGAR.half]], 'building', HANGAR.height, 0.4, false, 8);
  for (const x of [HANGAR.x0, HANGAR.x1]) for (const side of [1, -1]) through([[x, HANGAR.y + side * HANGAR.half], [x, HANGAR.y + side * 7.2]], 'building', HANGAR.height, 0.4);
  // Les voitures et les camions, sur leurs places, au pied de la clôture.
  const cars = PARKED.map(([x, y, h, body, paint]) => settle(body, x, y, h, paint, () => 0));
  for (const [x, y, h, l, w, e] of [...cars.map((c) => [c.x, c.y, c.heading, FOOTPRINTS[c.body].length, FOOTPRINTS[c.body].width, FOOTPRINTS[c.body].height]), ...LORRIES.map(([a, b, h]) => [a, b, h, 13.4, 2.5, 3.8])]) {
    const c = Math.cos(h), n = Math.sin(h);
    through([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [x + (c * a * l - n * b * w) / 2, y + (n * a * l + c * b * w) / 2] as const), 'rail', e, 0.1, true, 40);
  }
  const post = (x: number, y: number, radius: number, height: number): void => {
    posts.push({ at: [x, y, 0], radius, height });
  };
  for (const c of CRANES) for (const dx of [-CRANE_HALF, CRANE_HALF]) for (const y of RAILS) post(c + dx, y, 0.75, 14);
  post(CIRCLE.x, CIRCLE.y, CIRCLE.post, 1.3);
  // Les bollards d'amarrage, au pied du muret ; hors du passage étroit.
  for (let x = west + 14; x < 132; x += 24) post(x, 2.1, 0.32, 0.7);

  // ── Les objets ──
  const prop = (kind: Prop['kind'], x: number, y: number, heading = 0): void => {
    props.push(propAt(ground, x, y, heading, kind));
  };
  for (let k = 0; k < 7; k++) prop('cone', -186 + 15 * k, 40);
  // Les épingles : deux rangs de barils et de plots.
  for (const [x, y] of [[-118, 168.5], [-124, 168.5], [-130, 168.5], [-150, 186], [-144, 186], [-138, 186]] as const) prop('barrel', x, y);
  for (const [x, y] of [[-112, 168.5], [-136, 168.5], [-142, 168.5], [-156, 186], [-132, 186], [-126, 186], [-170, 168.5], [-100, 168.5]] as const) prop('cone', x, y);
  for (let k = 0; k < 10; k++) {
    const a = (k * 2 * Math.PI) / 10;
    prop(k % 2 ? 'cone' : 'tyre', CIRCLE.x + 21.5 * Math.cos(a + 0.3), CIRCLE.y + 21.5 * Math.sin(a + 0.3));
  }
  // Les tremplins, balisés.
  for (const j of JUMPS) for (const side of [1, -1]) for (const u of [-5, -1]) prop('cone', j.x + j.ex * u - j.ey * side * (j.half + 2.1), j.y + j.ey * u + j.ex * side * (j.half + 2.1));
  for (const [x, y] of [[112, 78], [122, 78], [-92, 72], [-92, 88], [60, 160], [80, 200], [-20, 176.5], [60, 176], [186, 100], [200, 120], [186, 130]] as const) prop('barrel', x, y);
  for (const y of [72, 84]) prop('board', 127, y, 0);
  for (let k = 0; k < 4; k++) prop('cone', 147 + 2.6 * k, 15.5 - 2.1 * k);
  for (let k = 0; k < 4; k++) prop('tyre', -229 + 0.7 * (k % 2), 30 + 4 * k);

  // ── Les lumières ──
  const flood = (x: number, y: number, heading: number, power: number, color: number = LAMP_TONES.white): void => {
    lamps.push({ kind: 'flood', at: [x, y, 0], heading, head: [x + 1.2 * Math.cos(heading), y + 1.2 * Math.sin(heading), 16], color, power, reach: 52 });
    post(x, y, 0.28, 16);
  };
  flood(-232, 130, 0, 1.1);
  flood(-112, 205, -Math.PI / 2, 1.1);
  flood(90, 205, -Math.PI / 2, 1.1);
  flood(232, 130, Math.PI, 1.1);
  flood(-150, 60, Math.PI / 2, 0.8, LAMP_TONES.warm);
  flood(196, 100, Math.PI, 0.8, LAMP_TONES.warm);
  flood(AISLE_MID, 46, Math.PI / 2, 0.8, LAMP_TONES.warm);
  flood(-96, 74, Math.PI, 0.85, LAMP_TONES.warm);
  flood(128, 136, Math.PI, 0.8, LAMP_TONES.warm);
  // Au pied des portiques, des projecteurs ; dans les allées, des lampes basses ; sous le hangar, des rampes.
  for (const c of CRANES) for (const dx of [-5, 5]) lamps.push({ kind: 'spill', at: [c + dx, 19, 0], heading: 0, head: [c + dx, 19, 12.4], color: LAMP_TONES.sodium, power: 1.1, reach: 26, hidden: true });
  for (let x = HANGAR.x0 + 6; x < HANGAR.x1; x += 8.7) for (const y of [-5.5, 5.5]) lamps.push({ kind: 'ceiling', at: [x, HANGAR.y + y, 7], heading: 0, head: [x, HANGAR.y + y, 6.9], color: LAMP_TONES.cold, power: 0.75, reach: 15 });
  for (const s of STACKS.slice(0, 14)) {
    const f = footprint(s);
    for (const t of [-0.5, 0.5]) lamps.push({ kind: 'spill', at: [f.x + t * f.hx * 1.4, f.y + 3.6, 0], heading: 0, head: [f.x + t * f.hx * 1.4, f.y + 3.2, 4.8], color: LAMP_TONES.sodium, power: 0.42, reach: 13, hidden: true });
  }
  for (let x = 166; x < 226; x += 14) lamps.push({ kind: 'spill', at: [x, 6.6, 0], heading: 0, head: [x, 6.4, 3.6], color: LAMP_TONES.white, power: 0.5, reach: 10, hidden: true });

  // ── Les deux tracés ──
  const sample = newSample();
  const line = (corners: readonly (readonly [number, number, number, number])[], closed: boolean, start: number | undefined, width: (x: number, y: number) => number): { route: Route; length: number; first: [number, number, number] } => {
    const pieces = cornersToPieces(corners, { closed, start });
    const al = align(pieces.pieces, { closed, start: pieces.start, step: 1 });
    const n = Math.round(al.length / 3);
    const count = closed ? n : n + 1;
    const route: Route = { line: [], closed, halfWidth: new Float32Array(count), gates: [] };
    for (let k = 0; k < count; k++) {
      const i = Math.min(Math.round((k * al.length) / n / al.ds), al.n - 1);
      route.line.push([al.x[i], al.y[i], ground.sample(al.x[i], al.y[i], sample).height]);
      route.halfWidth[k] = width(al.x[i], al.y[i]);
    }
    return { route, length: al.length, first: [al.x[0], al.y[0], al.heading[0]] };
  };
  const clear = (x: number, y: number, most: number): number => {
    // L'écart au premier mur, au premier poteau.
    let d = most + 1;
    for (const w of walls) for (let i = 0; i < (w.closed ? w.points.length : w.points.length - 1); i++) {
      const a = w.points[i], b = w.points[(i + 1) % w.points.length];
      const dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      d = Math.min(d, Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y) - w.thickness / 2);
    }
    for (const p of posts) d = Math.min(d, Math.hypot(p.at[0] - x, p.at[1] - y) - p.radius);
    return Math.min(most, Math.max(1.8, d - 0.25));
  };
  const gym = line(GYMKHANA, false, undefined, (x, y) => clear(x, y, y < 44 && y > 36 && x < -84 ? 2.6 : 3.4));
  const fast = line(FAST, true, 260, (x, y) => clear(x, y, y > 14 && y < 24 && x < 110 ? 6 : 5));
  const at = (r: Route, x: number, y: number, from = 0): number => {
    let best = 1e9, k = from;
    for (let i = from; i < r.line.length; i++) {
      const d = Math.hypot(r.line[i][0] - x, r.line[i][1] - y);
      if (d < best - 1e-6) {
        best = d;
        k = i;
      }
      // Un tracé qui repasse au même endroit : la première fois compte.
      if (best < 2 && d > 12) break;
    }
    return k;
  };
  let from = 0;
  const gates: number[] = [3];
  for (const [x, y] of [[-79.5, 53], [20, 63.25], [114, 78], [60, 92.25], [-130, 106.75], [-165, 135.25], [-179.25, 148], [-130, 177], [20, 186], [176, 80], [100, 19]] as const) {
    from = at(gym.route, x, y, from + 2);
    gates.push(from);
  }
  gates.push(gym.route.line.length - 4);
  gym.route.gates = gates;
  fast.route.gates = [0, ...([[80, 21], [190, 3.9], [226, 100], [120, 186], [-60, 186], [-206, 100]] as const).map(([x, y]) => at(fast.route, x, y))].sort((a, b) => a - b);
  const pose = (x: number, y: number, heading: number): Pose => ({ position: [x, y, ground.sample(x, y, sample).height], heading });
  const ceiling: GameMap['ceiling'] = (x, y) => (x > HANGAR.x0 - 0.4 && x < HANGAR.x1 + 0.4 && y > HANGAR.y - HANGAR.half && y < HANGAR.y + HANGAR.half ? HANGAR.height - 1.1 : Infinity);
  const rescueGym = rescueOn(gym.route), rescueFast = rescueOn(fast.route);
  return {
    ...finishMap('port', ground, {
      // Au-delà du muret, on est à l'eau : le jeu ramène aussitôt.
      bounds: { x0: west - 1, x1: east + 1, y0: 19, y1: north + 2 },
      walls, posts, props,
      spawns: [pose(gym.first[0], gym.first[1], gym.first[2]), pose(fast.first[0], fast.first[1], fast.first[2]), pose(-165, 88, Math.PI / 2), pose(20, 150, Math.PI / 2), pose(176, 170, -Math.PI / 2), pose(200, 60, Math.PI / 2)],
      routes: [gym.route, fast.route],
      // Le plus proche des deux tracés ; au cœur du gymkhana, loin de la boucle, seulement qui y roulait (un pilote de la boucle s'y perdrait).
      rescue: (x, y) => {
        const a = rescueGym(x, y), b = rescueFast(x, y);
        const da = Math.hypot(a.position[0] - x, a.position[1] - y), db = Math.hypot(b.position[0] - x, b.position[1] - y);
        const c = rescueFast(a.position[0], a.position[1]);
        const deep = Math.hypot(c.position[0] - a.position[0], c.position[1] - a.position[1]) > 55;
        return da <= db && (!deep || da < 9) ? a : b;
      },
      ceiling,
    }),
    lamps, posts, cars,
    lengths: { gymkhana: gym.length, fast: fast.length },
  };
}

const AISLE_MID = 20;
