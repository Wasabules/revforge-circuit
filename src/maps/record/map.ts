// La Grande Droite : six kilomètres d'enrobé au milieu d'une plaine, pour l'élan, une zone chronométrée, puis le freinage. Une boucle à chaque bout pour
// repartir dans l'autre sens. Rien de dur à moins de 25 m du bord : on sort loin, à 500 km/h, et l'on doit finir dans l'herbe.
import { areaDistance, areaPad } from '../kit/areas.ts';
import { blockWall, finishMap, postAt, propAt, rescueOn, wallThrough, type Block, type BuiltMap } from '../kit/build.ts';
import { Ground } from '../kit/ground.ts';
import { fbm, hash2, smooth } from '../kit/num.ts';
import { rowOf, scatter, trunks } from '../kit/scatter.ts';
import { Terrain, bakeHeights } from '../kit/terrain.ts';
import type { Plant } from '../scene/plants.ts';
import type { Pose, Post, Prop, Route, Wall } from '../types.ts';
import { AREAS, CELL, FIELD, FLAT, GANTRIES, GANTRY, LENGTH, LINE, LOOP, PADDOCK, TURBINE, TURBINES, ZONE, turnaround } from './plan.ts';

/** La distance au plus proche enrobé (m). */
export const paved = (x: number, y: number): number => Math.min(areaDistance(AREAS[0], x, y), areaDistance(AREAS[1], x, y));
/** La distance au segment que font la droite et ses deux boucles : le lointain s'étage autour de lui. */
export const spine = (x: number, y: number): number => Math.hypot(Math.max(0, Math.abs(x) - LOOP.x), y);

/** Les tribunes de la zone, une par sens ; puis, au sud du départ, des hangars, une tour, des tentes, des camions. */
export const BUILDINGS: readonly Block[] = [
  { kind: 'stand', x: 1210, y: 74, heading: 0, l: 48, w: 8.5, h: 9, seed: 11 },
  { kind: 'stand', x: 1282, y: 74, heading: 0, l: 48, w: 8.5, h: 9, seed: 12 },
  { kind: 'stand', x: -1246, y: -74, heading: Math.PI, l: 48, w: 8.5, h: 9, seed: 13 },
  { kind: 'hangar', x: -2856, y: -176, heading: -Math.PI / 2, l: 34, w: 44, h: 13, seed: 1 },
  { kind: 'hangar', x: -2800, y: -176, heading: -Math.PI / 2, l: 34, w: 44, h: 13, seed: 2 },
  { kind: 'tower', x: -2742, y: -168, heading: Math.PI / 2, l: 14, w: 12, h: 17, seed: 3 },
  ...[0, 1, 2, 3].map((k): Block => ({ kind: 'tent', x: -2906 + 9 * k, y: -128, heading: 0, l: 6, w: 6, h: 2.4, seed: k })),
  ...[0, 1, 2].map((k): Block => ({ kind: 'truck', x: -2712 + 6 * k, y: -122, heading: Math.PI / 2, l: 13, w: 2.6, h: 4, seed: k })),
];
/** Des bottes de foin, dans les prés : leur milieu. */
export interface Bale { x: number; y: number; heading: number }

export interface RecordMap extends BuiltMap {
  plants: Plant[];
  bales: Bale[];
  /** Le tour entier, boucles comprises (m). */
  lap: number;
}

export function buildRecord(): RecordMap {
  const box = FIELD, nx = (box.x1 - box.x0) / CELL + 1, ny = (box.y1 - box.y0) / CELL + 1;
  const spec = { x0: box.x0, y0: box.y0, nx, ny, cell: CELL };
  // Plate sous la piste et loin autour ; la plaine n'ondule qu'au-delà.
  const base = (x: number, y: number): number => smooth(0, 340, spine(x, y) - FLAT) * (3.4 * fbm(x / 330, y / 330, 3, 1301) + 1.6);
  const ground = new Ground({ terrain: new Terrain(spec, bakeHeights({ ...spec, roads: [], cut: 1, fill: 1, blur: 1, base })), roads: [], pads: AREAS.map(areaPad), bounds: box });

  const walls: Wall[] = BUILDINGS.map((b) => {
    const c = Math.cos(b.heading), s = Math.sin(b.heading), hl = b.l / 2, hw = b.w / 2;
    const P = (u: number, v: number): [number, number] => [b.x + c * u - s * v, b.y + s * u + c * v];
    // Une tribune se pose par son pied avant ; un hangar est ouvert devant, ses vantaux poussés.
    if (b.kind === 'stand') return wallThrough(ground, [P(-hl, 0), P(hl, 0), P(hl, b.w), P(-hl, b.w)], { kind: 'building', height: b.h, thickness: 0.2, closed: true });
    if (b.kind === 'hangar') return wallThrough(ground, [P(-hl, -0.55 * hw), P(-hl, -hw), P(hl, -hw), P(hl, hw), P(-hl, hw), P(-hl, 0.55 * hw)], { kind: 'building', height: b.h, thickness: 0.3 });
    return blockWall(ground, b);
  });

  // ── Ce qui pousse ──
  const built = (x: number, y: number): boolean => BUILDINGS.some((b) => Math.hypot(b.x - x, b.y - y) < 46) || TURBINES.some(([u, v]) => Math.hypot(u - x, v - y) < 22);
  const plants: Plant[] = scatter(ground, {
    box, spacing: 13, seed: 1310, clear: 0, blocked: built,
    pick: (x, y, rng) => {
      const d = spine(x, y), u = rng.next();
      // Des bosquets, de plus en plus serrés en s'éloignant ; rien avant 150 m de l'axe.
      const wood = fbm(x / 170 + 3, y / 170, 3, 1311) - 0.34 + 0.16 * smooth(260, 700, d);
      if (d < 150) return null;
      if (wood > 0) return u < 0.62 ? { species: u < 0.3 ? 'oak' : u < 0.48 ? 'ash' : u < 0.55 ? 'birch' : 'young', scale: rng.range(0.7, 1.15) } : null;
      return u < 0.012 ? { species: 'oak', scale: rng.range(0.7, 1.1) } : u < 0.03 ? { species: 'bush', scale: rng.range(0.4, 0.9) } : null;
    },
  });
  // Des rangs de peupliers le long de la droite : c'est à eux qu'on voit qu'on va vite.
  for (const [x0, x1, y] of [[-2350, -1650, 176], [-700, 60, 184], [1900, 2640, 176], [-2200, -1500, -196], [-420, 420, -182], [1700, 2500, -190]] as const) {
    plants.push(...rowOf(ground, [[x0, y], [x1, y]], { step: 14, species: 'poplar', scale: [0.85, 1.1], jitter: 1, seed: 1320 + Math.round(x0 / 50), blocked: built }));
  }
  const bales: Bale[] = [];
  for (let k = 0; k < 900 && bales.length < 90; k++) {
    const x = box.x0 + 90 + hash2(k, 1, 1330) * (box.x1 - box.x0 - 180), y = (hash2(k, 2, 1330) < 0.5 ? -1 : 1) * (104 + 230 * hash2(k, 3, 1330));
    if (fbm(x / 240, y / 240, 2, 1331) < 0.08 || built(x, y) || spine(x, y) < 215 && Math.abs(x) > LINE.x1 || plants.some((p) => Math.hypot(p.x - x, p.y - y) < 5)) continue;
    bales.push({ x, y, heading: 6.28 * hash2(k, 4, 1330) });
  }

  const posts: Post[] = [
    ...GANTRIES.flatMap((g) => [-1, 1].map((v) => postAt(ground, g.x, v * GANTRY.half, 1.1, GANTRY.z + 5))),
    ...TURBINES.map(([x, y]) => postAt(ground, x, y, TURBINE.radius, TURBINE.h)),
    ...bales.map((b) => postAt(ground, b.x, b.y, 0.75, 1.35)),
    ...trunks(ground, plants, Infinity),
  ];
  // Des cônes séparent les deux voies à l'entrée des boucles, et gardent la voie du départ : tout s'envole.
  const props: Prop[] = [];
  for (const way of [-1, 1]) for (let k = 0; k < 6; k++) props.push(propAt(ground, way * (LINE.x1 + 14 + 11 * k), 0, 0, 'cone'));
  for (const v of [-4, -1.4, 1.4, 4]) props.push(propAt(ground, PADDOCK.x + v, -18, 0, 'cone'));

  // ── Les tracés : l'aller et le retour ; puis chaque zone seule, de son départ, pour le seul 500 m lancé ──
  const at = (x: number, y: number): [number, number, number] => [x, y, ground.height(x, y)];
  const lap: Route = { line: [], closed: true, halfWidth: new Float32Array(0), gates: [] };
  const loop = turnaround(), half: number[] = [], step = 5;
  for (const way of [1, -1]) {
    const first = lap.line.length;
    for (let s = 0; s < LENGTH; s += step) {
      lap.line.push(at(way * (LINE.x0 + s), -way * LINE.lane));
      half.push(LINE.half - LINE.lane);
    }
    lap.gates.push(...[0, 1000, 2000, 3000, ZONE.from, ZONE.to].map((s) => first + s / step));
    for (let k = 0; k < loop.x.length - 1; k++) {
      lap.line.push(at(way * loop.x[k], way * loop.y[k]));
      half.push(7);
    }
  }
  lap.halfWidth = Float32Array.from(half);
  const flying = (way: 1 | -1): Route => {
    const line: Route['line'] = [];
    for (let s = 0; s <= ZONE.to + 300; s += step) line.push(at(way * (LINE.x0 + s), way * LINE.lane));
    return { line, closed: false, halfWidth: new Float32Array(line.length).fill(LINE.half - LINE.lane), gates: [ZONE.from / step, ZONE.to / step] };
  };
  const pose = (x: number, y: number, heading: number): Pose => ({ position: at(x, y), heading });
  const nearest = rescueOn(lap);
  // Six mètres avant la ligne : elle se franchit, et le chronomètre part. Les deux autres départs sont à plus de 60 m de lui : plus près, ce serait des places
  // de sa grille, et l'adversaire qu'on y poserait serait sur la voie du retour.
  const grid = LINE.x1 + 6, solo = LINE.x1 - 60, { lane } = LINE;
  return {
    ...finishMap('record', ground, {
      bounds: { x0: box.x0 + 64, x1: box.x1 - 64, y0: box.y0 + 64, y1: box.y1 - 64 },
      walls, posts, props,
      spawns: [pose(-grid, -lane, 0), pose(-solo, lane, 0), pose(solo, -lane, Math.PI), pose(PADDOCK.x, PADDOCK.y + 8, Math.PI / 2)],
      routes: [lap, flying(1), flying(-1)],
      // Les deux sens se touchent : sur la droite, c'est le cap de la voiture qui dit lequel elle suivait.
      rescue: (x, y, heading) => {
        if (heading === undefined || Math.abs(x) > LINE.x1) return nearest(x, y);
        const way = Math.cos(heading) < 0 ? -1 : 1;
        return pose(x, -way * lane, way > 0 ? 0 : Math.PI);
      },
    }),
    plants, bales,
    lap: 2 * (LENGTH + loop.length),
  };
}
