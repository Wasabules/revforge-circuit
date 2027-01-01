// Ville-Basse : un quartier de nuit, après la pluie. Une boucle de 2,8 km à angles droits (boulevard, rond-point, pavés, ralentisseurs, tunnel, pont) dans
// une trame de rues qu'on peut toutes prendre. Le sol est un relief lisse sur lequel on pose des îlots : la rue est ce qui reste entre eux.
import { align, cornersToPieces } from '../kit/align.ts';
import { Cover, Outline, SpeedTable, Streets, insetPoints, type Block, type StreetRelief } from '../kit/blocks.ts';
import { finishMap, newSample, propAt, rescueOn, wallThrough, type BuiltMap } from '../kit/build.ts';
import { Ground } from '../kit/ground.ts';
import { Cobbles } from '../kit/lanes.ts';
import { LAMP_TONES, type Lamp } from '../kit/lights.ts';
import { lotsOf, type District, type Lot } from '../kit/lots.ts';
import { Rng, hash2, smooth } from '../kit/num.ts';
import { FOOTPRINTS, pickBody, settle, type ParkedCar } from '../kit/parked.ts';
import { TRUNK } from '../kit/scatter.ts';
import { Terrain } from '../kit/terrain.ts';
import type { Species } from '../scene/foliage.ts';
import type { Plant } from '../scene/plants.ts';
import type { Pose, Post, Prop, Route, Wall } from '../types.ts';
import { BANDSTAND, BED, BLOCKS, BOX_SOIL, BRIDGE, CAFE, CAFE_BOXES, CANAL, CITY, COBBLED, COVERS, CROSSINGS, DRIVEWAYS, DROPS, JUNCTIONS, LOOP, PLAZA, ROUNDABOUT, STREETS, TABLES, TUNNEL, junctionDistance, loopHalf, nearLoop, onStreet, relief, setbacks, street, type Street } from './plan.ts';

/** L'adhérence après la pluie (supposée) : enrobé, pavés, trottoir, herbe. */
export const GRIP = { asphalt: 0.78, cobble: 0.7, walk: 0.76, park: 0.9 } as const;
export interface Signal {
  x: number;
  y: number;
  z: number;
  heading: number;
  phase: number;
}
export interface Spot {
  kind: 'bollard' | 'bench' | 'shelter' | 'kiosk' | 'post' | 'hydrant' | 'planter' | 'barrier' | 'digger' | 'fountain' | 'bandstand' | 'cafe' | 'parterre' | 'bin' | 'column' | 'statue' | 'rail';
  x: number;
  y: number;
  z: number;
  heading: number;
}

export interface VilleMap extends BuiltMap {
  streets: Streets;
  /** Le front bâti de chaque îlot, et ses parcelles. */
  fronts: { block: Block; outline: Outline; lots: Lot[] }[];
  lamps: Lamp[];
  plants: Plant[];
  cars: ParkedCar[];
  signals: Signal[];
  spots: Spot[];
  loopLength: number;
}

/** Des pavés sur une rue nord-sud, effacés à ses deux bouts. */
class CobbleStreet implements StreetRelief {
  readonly box: StreetRelief['box'];
  readonly grip = GRIP.cobble;
  h = 0;
  hx = 0;
  hy = 0;
  /** Les affaissements sans les pierres : ce qu'on dessine. */
  static readonly mean = 0.0175;
  private readonly stones = new Cobbles(0.013, 0.28);
  constructor() {
    this.box = { x0: COBBLED.x - COBBLED.half - 1, x1: COBBLED.x + COBBLED.half + 1, y0: COBBLED.y0, y1: COBBLED.y1 };
  }
  at(x: number, y: number): void {
    const q = this.stones;
    q.at(y - COBBLED.y0, x - COBBLED.x);
    const m = y - this.box.y0 < this.box.y1 - y ? y - this.box.y0 : this.box.y1 - y;
    let w = 1, wy = 0;
    if (m < 3) {
      const t = m / 3;
      w = t * t * t * (t * (6 * t - 15) + 10);
      wy = (10 * t * t * (t - 1) * (t - 1)) * (y - this.box.y0 < this.box.y1 - y ? 1 : -1);
    }
    // Centré : la rue ne monte pas d'un pavé.
    const h = q.h - CobbleStreet.mean;
    // Dans un carrefour, où nulle bordure ne l'arrête, il s'efface sur un mètre.
    const dx = x - COBBLED.x, t = this.box.x1 - COBBLED.x - (dx < 0 ? -dx : dx);
    let wx = 0;
    if (t < 1) {
      const e = t * t * t * (t * (6 * t - 15) + 10);
      wx = -30 * t * t * (t - 1) * (t - 1) * (dx < 0 ? -1 : 1) * w;
      wy *= e;
      w *= e;
    }
    this.h = w * h;
    this.hx = w * q.hv + wx * h;
    this.hy = w * q.hu + wy * h;
  }
}

const DISTRICTS = {
  boulevard: { id: 'boulevard', floors: [4, 6], width: [12, 19], depth: 13 },
  centre: { id: 'centre', floors: [3, 4], width: [9, 15], depth: 11 },
  old: { id: 'old', floors: [1, 3], width: [6.5, 10.5], depth: 10 },
  works: { id: 'works', floors: [2, 4], width: [13, 22], depth: 14 },
  quay: { id: 'quay', floors: [3, 4], width: [9, 14], depth: 11 },
} as const satisfies Record<string, District>;

function districtAt(b: Block, x: number, y: number, nx: number, ny: number): District | null {
  // Au-delà des bords de la carte : rien à voir.
  if (x < CITY.x0 + 14 || x > CITY.x1 - 14 || y < CITY.y0 + 14 || y > CITY.y1 - 14) return null;
  if (b.name === 'OW') {
    // Le long du canal, un quai.
    if (x < 4 && y > -4 && y < 576) return null;
    if (y > 570 && y < 600 && x > TUNNEL.x0 - 1 && x < TUNNEL.x1 + 1) return null;
  }
  if (b.name === 'A3' && nx < -0.5 && y > BRIDGE.y0 - 3 && y < BRIDGE.y1 + 3) return null;
  if (b.name === 'AB4' && ny > 0.5 && x > TUNNEL.x0 - 1 && x < TUNNEL.x1 + 1) return null;
  if (Math.abs(y) < 16 && x < 830) return DISTRICTS.boulevard;
  if (x > 806 || (x > 640 && y > 150 && y < 290)) return DISTRICTS.old;
  if (Math.abs(x) < 10) return DISTRICTS.quay;
  if (y < 150 && x > 320) return DISTRICTS.works;
  return DISTRICTS.centre;
}

/** Où la rue finit en impasse : le mur qui la ferme. */
export const DEAD_ENDS = [
  { street: 'verriers', t: -62, dir: -1 }, { street: 'arsenal', t: -62, dir: -1 }, { street: 'tanneurs', t: -62, dir: -1 },
  { street: 'ecluse', t: 898, dir: 1 }, { street: 'lampistes', t: 898, dir: 1 }, { street: 'puits', t: 634, dir: 1 },
] as const;


export function buildVille(): VilleMap {
  const box = CITY, cell = 8;
  const nx = Math.round((box.x1 - box.x0) / cell) + 1, ny = Math.round((box.y1 - box.y0) / cell) + 1;
  const heights = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) heights[j * nx + i] = relief(box.x0 + i * cell, box.y0 + j * cell);
  const terrain = new Terrain({ x0: box.x0, y0: box.y0, nx, ny, cell }, heights);
  const reliefs: StreetRelief[] = [new CobbleStreet(), ...TABLES.map((t) => new SpeedTable(t)), ...COVERS.map((c) => new Cover(c.x, c.y, c.depth))];
  const streets = new Streets(BLOCKS, { drops: DROPS, reliefs, box, grips: GRIP });
  const ground = new Ground({ terrain, roads: [], pads: [streets], bounds: box, base: () => 'asphalt' });
  const z = (x: number, y: number): number => ground.height(x, y);

  // ── Les fronts bâtis et leurs murs ──
  const walls: Wall[] = [];
  const fronts: VilleMap['fronts'] = [];
  streets.blocks.forEach((block) => {
    if (block.kind !== 'built' && block.kind !== 'quay') return;
    const outline = new Outline(insetPoints(block.points, setbacks(block)));
    const lots = lotsOf(outline, 1000 + 37 * block.index, (x, y, ax, ay) => districtAt(block, x, y, ax, ay));
    fronts.push({ block, outline, lots });
    // Un mur le long de chaque suite de parcelles.
    let run: [number, number][] = [];
    const flush = (): void => {
      if (run.length > 1) walls.push(wallThrough(ground, run, { kind: 'building', height: 11, thickness: 0.2, step: 10 }));
      run = [];
    };
    lots.forEach((l) => {
      if (l.prev < 0 || lots[l.prev].next < 0) flush();
      for (const p of l.front) {
        const q = run[run.length - 1];
        if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) run.push(p);
      }
      if (l.next < 0) {
        // Le pignon du bout ferme le passage derrière.
        run.push(l.back[l.back.length - 1]);
        flush();
      }
    });
    flush();
  });
  const through = (pts: readonly (readonly [number, number])[], kind: Wall['kind'], height: number, thickness: number, step = 4): void => {
    walls.push(wallThrough(ground, pts, { kind, height, thickness, step }));
  };
  // Le tunnel : ses piédroits, et les têtes jusqu'aux façades.
  for (const side of [1, -1] as const) {
    const w = TUNNEL.y + side * (TUNNEL.half + TUNNEL.walk), f = TUNNEL.y + side * (TUNNEL.half + 12);
    through([[TUNNEL.x0, f], [TUNNEL.x0, w], [TUNNEL.x1, w], [TUNNEL.x1, f]], 'concrete', TUNNEL.height, 0.3, 8);
  }
  // Le quai : le parapet, d'un bout à l'autre ; et celui du bassin, sous le pont.
  const PARAPET = CANAL.x1 + 0.2;
  through([[5, -12.2], [-2, -12.6], [PARAPET, -4], [PARAPET, 571], [-4, 584.5], [TUNNEL.x0 - 40, 583.2]], 'concrete', 0.95, 0.35, 8);
  through([[BRIDGE.x0 - 1.5, BRIDGE.y0 - 4], [BRIDGE.x0 - 1.5, BRIDGE.y1 + 4]], 'concrete', 0.95, 0.35, 4);
  // Les impasses.
  const spots: Spot[] = [];
  const spot = (kind: Spot['kind'], x: number, y: number, heading = 0): void => {
    spots.push({ kind, x, y, z: z(x, y), heading });
  };
  const props: Prop[] = [];
  const prop = (kind: Prop['kind'], x: number, y: number, heading = 0): void => {
    props.push(propAt(ground, x, y, heading, kind));
  };
  for (const e of DEAD_ENDS) {
    const s = street(e.street), w = s.half + 4;
    through([onStreet(s, e.t, w), onStreet(s, e.t, -w)], 'concrete', 1, 0.5, 4);
    for (let k = 0; k < 4; k++) {
      const [x, y] = onStreet(s, e.t - e.dir * 3.2, (k - 1.5) * 1.9);
      prop(k === 1 || k === 2 ? 'board' : 'cone', x, y, s.axis === 'x' ? 0 : Math.PI / 2);
    }
  }
  // Le chantier, rue de la Vanne : des plots, des barils, une pelle.
  for (let k = 0; k < 6; k++) prop('cone', 862 + 5 * k, 140 + 3.2 - 0.9 * k * 0.5);
  for (let k = 0; k < 4; k++) prop('barrel', 884 + 2.2 * k, 137.2 + 0.4 * k);
  prop('board', 866, 141.4, 0.2);
  const digger = { x: 889, y: 143.1 };
  spot('digger', digger.x, digger.y, 2.6);
  const closed = (x: number, y: number, heading: number, l: number, w: number, kind: Wall['kind'], h: number): void => {
    const c = Math.cos(heading), s = Math.sin(heading);
    const P = (u: number, v: number): [number, number] => [x + c * u - s * v, y + s * u + c * v];
    walls.push(wallThrough(ground, [P(-l / 2, -w / 2), P(l / 2, -w / 2), P(l / 2, w / 2), P(-l / 2, w / 2)], { kind, height: h, thickness: 0.1, closed: true, step: 10 }));
  };
  closed(digger.x, digger.y, 2.6, 4.6, 2.2, 'building', 2.4);

  // ── Les réverbères ──
  const posts: Post[] = [], lamps: Lamp[] = [];
  const post = (x: number, y: number, radius: number, height: number): void => {
    posts.push({ at: [x, y, z(x, y)], radius, height });
  };
  /** Ni sur un passage, ni sur un bateau, ni dans la rue. */
  const free = (x: number, y: number, gap = 1.4): boolean =>
    streets.distance(x, y) < -0.2
    && !CROSSINGS.some((c) => Math.abs((x - c.x) * c.ex + (y - c.y) * c.ey) < c.width / 2 + gap && Math.abs(-(x - c.x) * c.ey + (y - c.y) * c.ex) < c.half + 5)
    && !DRIVEWAYS.some((d) => Math.abs((x - d.x) * d.ex + (y - d.y) * d.ey) < 1.7 + gap && Math.abs(-(x - d.x) * d.ey + (y - d.y) * d.ex) < 5);
  const addLamp = (kind: Lamp['kind'], x: number, y: number, heading: number, o: { h: number; arm: number; color: number; power: number; reach: number; radius: number }): void => {
    const g = z(x, y);
    lamps.push({ kind, at: [x, y, g], heading, head: [x + Math.cos(heading) * o.arm, y + Math.sin(heading) * o.arm, g + o.h], color: o.color, power: o.power, reach: o.reach });
    if (o.radius > 0) post(x, y, o.radius, o.h);
  };
  const inTunnel = (x: number, y: number): boolean => x > TUNNEL.x0 - 4 && x < TUNNEL.x1 + 4 && Math.abs(y - TUNNEL.y) < 12;
  for (const s of STREETS) {
    const round = (t: number): boolean => Math.hypot(onStreet(s, t, 0)[0] - ROUNDABOUT.x, onStreet(s, t, 0)[1] - ROUNDABOUT.y) < ROUNDABOUT.outer + 2;
    const pitch = { mast: 15.5, lantern: 11, arm: 13.5, twin: 33 }[s.lamp];
    let k = 0;
    for (let t = s.a + pitch * 0.7; t < s.b - 3; t += pitch, k++) {
      if (junctionDistance(s, t) < 2.5 || round(t)) continue;
      const side = k % 2 ? 1 : -1;
      const left = s.axis === 'x' ? Math.PI / 2 : Math.PI;
      if (s.lamp === 'twin') {
        const [x, y] = onStreet(s, t, 0);
        if (streets.distance(x, y) > -0.8) continue;
        for (const q of [1, -1] as const) addLamp('twin', x, y, left + (q > 0 ? 0 : Math.PI), { h: 9.2, arm: 2.1, color: LAMP_TONES.white, power: 1.5, reach: 30, radius: q > 0 ? 0.11 : 0 });
        continue;
      }
      const out = s.half + (s.lamp === 'arm' ? 2.95 : 0.55);
      const [x, y] = onStreet(s, t, side * out);
      if (inTunnel(x, y) || (s.id === 'quai' && side > 0 && s.lamp !== 'mast')) continue;
      if (s.lamp !== 'arm' && !free(x, y)) continue;
      if (s.lamp === 'arm' && streets.distance(x, y) > -2.5) continue;
      const heading = left + (side > 0 ? Math.PI : 0);
      if (s.lamp === 'mast') addLamp('mast', x, y, heading, { h: 7.6, arm: 1.7, color: s.id === 'quai' || s.id === 'verriers' ? LAMP_TONES.cold : s.id === 'butte' ? LAMP_TONES.sodium : s.id === 'arsenal' ? LAMP_TONES.white : LAMP_TONES.warm, power: 1.15, reach: 24, radius: 0.09 });
      else if (s.lamp === 'lantern') addLamp('lantern', x, y, heading, { h: 4.3, arm: 0, color: LAMP_TONES.sodium, power: 1.05, reach: 21, radius: 0.08 });
      else addLamp('arm', x, y, heading, { h: 6.2, arm: 1.5, color: LAMP_TONES.sodium, power: 0.9, reach: 20, radius: 0 });
    }
  }
  // Le rond-point, la place, le parc, le tunnel.
  for (let k = 0; k < 7; k++) {
    const a = ((k + 0.5) * 2 * Math.PI) / 7 + 0.35, r = ROUNDABOUT.outer + 0.7;
    const x = ROUNDABOUT.x + r * Math.cos(a), y = ROUNDABOUT.y + r * Math.sin(a);
    if (free(x, y, 2.5)) addLamp('mast', x, y, a + Math.PI, { h: 8.6, arm: 1.9, color: LAMP_TONES.warm, power: 1.3, reach: 27, radius: 0.1 });
  }
  // Un cercle de lanternes autour de la fontaine, d'autres le long des allées.
  for (let k = 0; k < 8; k++) addLamp('lantern', PLAZA.x + 13.2 * Math.cos(((k + 0.5) * Math.PI) / 4), PLAZA.y + 13.2 * Math.sin(((k + 0.5) * Math.PI) / 4), 0, { h: 4.6, arm: 0, color: LAMP_TONES.warm, power: 1.15, reach: 20, radius: 0.09 });
  for (const x of [356, 380.5, 429.5, 454]) for (const y of [309, 408]) addLamp('lantern', x, y, 0, { h: 4.6, arm: 0, color: LAMP_TONES.warm, power: 1.1, reach: 22, radius: 0.09 });
  for (const x of [351, 459]) for (const y of [333, 381]) addLamp('lantern', x, y, 0, { h: 4.6, arm: 0, color: LAMP_TONES.warm, power: 1.1, reach: 22, radius: 0.09 });
  for (const [dx, dy] of [[-29, 0], [29, 0], [0, 29], [-8, -29], [-31, -26], [31, -27], [-12, 45], [8, 45]] as const) addLamp('lantern', PLAZA.x + dx, PLAZA.y + dy, 0, { h: 4.6, arm: 0, color: LAMP_TONES.warm, power: 1.1, reach: 22, radius: 0.09 });
  const hidden = (x: number, y: number, h: number, color: number, power: number, reach: number): void => {
    lamps.push({ kind: 'spill', at: [x, y, z(x, y)], heading: 0, head: [x, y, z(x, y) + h], color, power, reach, hidden: true });
  };
  hidden(PLAZA.x, PLAZA.y, 2.2, LAMP_TONES.cold, 1.3, 14);
  hidden(BANDSTAND.x, BANDSTAND.y, 3.6, LAMP_TONES.warm, 2.6, 15);
  for (const [dx, dy] of [[-5, 1], [0, 2], [5, 1], [-4, 5], [4, 5]] as const) hidden(CAFE.x + dx, CAFE.y + dy, 3.1, LAMP_TONES.warm, 0.8, 11);
  for (let k = 0; k < 10; k++) addLamp('lantern', 250 + 46 * Math.cos((k * Math.PI) / 5), 212 + 40 * Math.sin((k * Math.PI) / 5), 0, { h: 4.4, arm: 0, color: LAMP_TONES.cold, power: 0.8, reach: 22, radius: 0.08 });
  for (let x = TUNNEL.x0 + 4, k = 0; x < TUNNEL.x1 - 2; x += 8.5, k++) {
    const g = terrain.height(x, TUNNEL.y);
    lamps.push({ kind: 'ceiling', at: [x, TUNNEL.y, g + TUNNEL.height - 0.25], heading: 0, head: [x, TUNNEL.y + (k % 2 ? 1.6 : -1.6), g + TUNNEL.height - 0.35], color: LAMP_TONES.tunnel, power: 1, reach: 17 });
  }

  // ── Les arbres ──
  const plants: Plant[] = [];
  const rng = new Rng(77);
  const tree = (x: number, y: number, species: Species, scale: number): void => {
    plants.push({ x, y, z: z(x, y) - 0.05, species, scale, yaw: rng.next() * 6.283, tint: rng.range(0.9, 1.08) });
    post(x, y, Math.max(0.1, TRUNK[species] * scale), 6);
  };
  const clearOf = (x: number, y: number, r: number): boolean => !lamps.some((l) => Math.hypot(l.at[0] - x, l.at[1] - y) < r);
  for (let t = 24, k = 0; t < 806; t += 17.5, k++) for (const side of [1, -1] as const) {
    const [x, y] = [t + (side > 0 ? 0 : 8.5), side * (8.8 + 1.5)];
    if (junctionDistance(street('boulevard'), x) < 8 || !free(x, y, 2.2) || !clearOf(x, y, 2.5)) continue;
    tree(x, y, hash2(k, side) > 0.3 ? 'ash' : 'young', hash2(k, side) > 0.3 ? rng.range(0.52, 0.64) : rng.range(0.9, 1.1));
  }
  for (const m of streets.blocks) if (m.kind === 'median') {
    const a = m.points[0][0], b = m.points[1][0];
    for (let x = a + 10; x < b - 8; x += 11) if (clearOf(x, 0, 3)) tree(x, 0, 'bush', rng.range(0.4, 0.55));
  }
  // La place : deux allées d'arbres, deux rangs sur les côtés, et les parterres.
  for (let k = 0; k < 5; k++) for (const side of [-1, 1]) for (const y of [304.5, 413]) tree(PLAZA.x + side * (12.2 + 12.2 * k), y, 'ash', rng.range(0.5, 0.64));
  for (const x of [345.5, 464.5]) for (const y of [321, 345, 369, 393]) tree(x, y, 'ash', rng.range(0.5, 0.62));
  for (let k = 0; k < 4; k++) for (const t of [-0.22, 0.22]) {
    const a = ((k + 0.5) * Math.PI) / 2 + t;
    tree(PLAZA.x + 17.6 * Math.cos(a), PLAZA.y + 17.6 * Math.sin(a), 'young', rng.range(0.8, 1));
  }
  for (let k = 0; k < 46; k++) {
    const x = rng.range(186, 314), y = rng.range(156, 269);
    if (Math.hypot((x - 250) / 1.3, y - 212) < 24 || Math.abs(x - 250) < 5 || Math.abs(y - 212) < 5 || !clearOf(x, y, 3) || plants.some((p) => Math.hypot(p.x - x, p.y - y) < 5.5)) continue;
    tree(x, y, rng.pick(['oak', 'ash', 'birch', 'bush'] as const), rng.range(0.6, 0.9));
  }
  // Les buissons des bacs du café, et ceux du bord des parterres.
  const shrub = (x: number, y: number, up: number, scale: number): void => {
    plants.push({ x, y, z: z(x, y) + up, species: 'bush', scale, yaw: rng.next() * 6.283, tint: rng.range(0.85, 1.05) });
  };
  for (const [u, v, along] of CAFE_BOXES) for (const t of [-0.4, 0.4]) shrub(CAFE.x + u + (along ? t : 0), CAFE.y + v + (along ? 0 : t), BOX_SOIL - 0.12, rng.range(0.2, 0.26));
  for (let k = 0; k < 4; k++) for (let t = -0.88; t <= 0.89; t += 0.11) {
    const a = ((k + 0.5) * Math.PI) / 2 + t * BED.half;
    shrub(PLAZA.x + (BED.r1 - 0.55) * Math.cos(a), PLAZA.y + (BED.r1 - 0.55) * Math.sin(a), 0.06, rng.range(0.3, 0.38));
  }
  for (let y = 24; y < 560; y += 17) if (Math.abs(y - 362) > 42 && free(-6.2, y) && clearOf(-6.2, y, 3)) tree(-6.3, y, 'young', rng.range(0.9, 1.25));
  for (let t = 46; t < 270; t += 21) for (const side of [1, -1] as const) {
    const [x, y] = onStreet(street('tanneurs'), t + (side > 0 ? 0 : 10), side * 5.05);
    if (t % 2 && free(x, y) && clearOf(x, y, 2) && hash2(t, side) > 0.6) {
      spot('planter', x, y, Math.PI / 2);
      post(x, y, 0.42, 0.8);
    }
  }

  // ── Les feux, les bornes, les bancs, les abribus ──
  const signals: Signal[] = [];
  for (const c of CROSSINGS) {
    const s = street(c.street);
    const j = JUNCTIONS.reduce((a, b) => (Math.hypot(a.x - c.x, a.y - c.y) < Math.hypot(b.x - c.x, b.y - c.y) ? a : b));
    const major = (j.y === 0 && j.x > 0 && j.x < 800) || (j.y === 430 && (j.x === 330 || j.x === 640)) || (j.x === 640 && j.y === 285) || (j.x === 840 && j.y === 285);
    // Le feu : à droite en arrivant, avant le passage.
    const toward = Math.sign((j.x - c.x) * c.ex + (j.y - c.y) * c.ey) || 1;
    const hx = c.ex * toward, hy = c.ey * toward;
    const sx = c.x - hx * 2.3 + hy * (s.half + 0.75), sy = c.y - hy * 2.3 - hx * (s.half + 0.75);
    if (major && streets.distance(sx, sy) < -0.3) {
      signals.push({ x: sx, y: sy, z: z(sx, sy), heading: Math.atan2(-hy, -hx), phase: s.axis === 'x' ? 0 : 0.5 });
      post(sx, sy, 0.08, 3.2);
    }
    for (const side of [1, -1] as const) for (const off of [-2.3, 2.3]) {
      const x = c.x + c.ex * off - c.ey * side * (s.half + 0.5), y = c.y + c.ey * off + c.ex * side * (s.half + 0.5);
      if (streets.distance(x, y) < -0.3 && streets.distance(x, y) > -1.2 && Math.hypot(x - sx, y - sy) > 1 && hash2(Math.round(x * 3), Math.round(y * 3)) > 0.35) {
        spot('bollard', x, y);
        post(x, y, 0.07, 0.9);
      }
    }
  }
  for (const [t, side, id] of [[120, 1, 'boulevard'], [262, -1, 'boulevard'], [520, 1, 'boulevard'], [575, -1, 'boulevard'], [560, 1, 'horloge'], [230, -1, 'horloge'], [505, 1, 'arsenal']] as const) {
    const s = street(id), [x, y] = onStreet(s, t, side * (s.half + 1.25));
    const heading = (s.axis === 'x' ? 0 : Math.PI / 2) + (side > 0 ? Math.PI : 0);
    if (!free(x, y, 3.2)) continue;
    // Pas d'arbre ni de lampe dans l'abri.
    for (let k = plants.length - 1; k >= 0; k--) if (Math.hypot(plants[k].x - x, plants[k].y - y) < 4) plants.splice(k, 1);
    for (let k = posts.length - 1; k >= 0; k--) if (Math.hypot(posts[k].at[0] - x, posts[k].at[1] - y) < 2.4 && posts[k].height === 6) posts.splice(k, 1);
    if (!clearOf(x, y, 2.6)) continue;
    spot('shelter', x, y, heading);
    closed(x, y, heading, 4, 1.3, 'fence', 2.4);
  }
  for (const [x, y, h] of [[PLAZA.x + 10.6, PLAZA.y, Math.PI], [PLAZA.x - 10.6, PLAZA.y, 0], [PLAZA.x, PLAZA.y + 10.6, -Math.PI / 2], [PLAZA.x, PLAZA.y - 10.6, Math.PI / 2], [348.5, 351, 0], [348.5, 375, 0], [461.5, 351, Math.PI], [461.5, 375, Math.PI], [230, 235, 0], [270, 190, 0], [-7.4, 60, 0], [-7.4, 130, 0], [-7.4, 215, 0], [-7.4, 440, 0], [-7.4, 500, 0]] as const) {
    if (Math.abs(streets.distance(x, y)) < 0.5 || !clearOf(x, y, 1.2)) continue;
    spot('bench', x, y, h);
    closed(x, y, h + Math.PI / 2, 1.9, 0.6, 'fence', 0.8);
  }
  spot('fountain', PLAZA.x, PLAZA.y, 0);
  posts.push({ at: [PLAZA.x, PLAZA.y, z(PLAZA.x, PLAZA.y)], radius: 6.4, height: 1.2 });
  spot('bandstand', BANDSTAND.x, BANDSTAND.y, BANDSTAND.heading);
  posts.push({ at: [BANDSTAND.x, BANDSTAND.y, z(BANDSTAND.x, BANDSTAND.y)], radius: 4.6, height: 4 });
  spot('cafe', CAFE.x, CAFE.y, 0);
  closed(CAFE.x, CAFE.y, 0, 17.4, 12.9, 'fence', 0.9);
  for (let k = 0; k < 4; k++) {
    // Les parterres, en quarts de couronne.
    const m = ((k + 0.5) * Math.PI) / 2, at = (r: number, t: number): [number, number] => [PLAZA.x + r * Math.cos(m + t), PLAZA.y + r * Math.sin(m + t)];
    spot('parterre', PLAZA.x, PLAZA.y, m);
    const ring = [...[-1, -0.5, 0, 0.5, 1].map((t) => at(BED.r1, t * BED.half)), ...[1, 0.5, 0, -0.5, -1].map((t) => at(BED.r0, t * BED.half))];
    walls.push(wallThrough(ground, ring, { kind: 'fence', height: 0.8, thickness: 0.1, closed: true, step: 10 }));
  }
  spot('statue', ROUNDABOUT.x, ROUNDABOUT.y, 0);
  posts.push({ at: [ROUNDABOUT.x, ROUNDABOUT.y, z(ROUNDABOUT.x, ROUNDABOUT.y)], radius: 2.4, height: 5 });
  for (const [x, y] of [[344, 357], [466, 357]] as const) {
    spot('kiosk', x, y, 0);
    posts.push({ at: [x, y, z(x, y)], radius: 1.35, height: 3 });
  }
  for (const [t, d, id] of [[300, 11, 'boulevard'], [440, -11, 'boulevard'], [700, 11, 'boulevard'], [395, 6.2, 'horloge']] as const) {
    const [x, y] = onStreet(street(id), t, d);
    if (!free(x, y) || !clearOf(x, y, 2)) continue;
    spot('column', x, y);
    post(x, y, 0.62, 3.4);
  }

  // ── Les voitures garées ──
  const cars: ParkedCar[] = [];
  const park = (x: number, y: number, heading: number): void => {
    if (posts.some((p) => Math.hypot(p.at[0] - x, p.at[1] - y) < 2.7) || spots.some((p) => Math.hypot(p.x - x, p.y - y) < 3.4) || cars.some((c) => Math.hypot(c.x - x, c.y - y) < 5.2)) return;
    const body = pickBody(rng), f = FOOTPRINTS[body];
    cars.push(settle(body, x, y, heading, rng.int(5), z));
    closed(x, y, heading, f.length, f.width, 'rail', f.height);
  };
  for (const s of STREETS) {
    if (s.id === 'tanneurs' || s.id === 'butte') continue;
    let k = 0;
    for (let t = s.a + 14; t < s.b - 14; t += 5.9, k++) {
      if (junctionDistance(s, t) < 12.5) continue;
      for (const side of [1, -1] as const) {
        const loop = nearLoop(...onStreet(s, t, 0));
        const u = hash2(Math.round(t), side, s.c);
        if (s.id === 'boulevard') {
          // Sur le large trottoir, entre les arbres.
          if (u > 0.26) continue;
          const [x, y] = onStreet(s, t, side * (s.half + 1.15));
          if (free(x, y, 3) && streets.distance(x, y) < -0.9) park(x, y, side > 0 ? Math.PI : 0);
          continue;
        }
        // Sur la boucle, à cheval sur le trottoir, de loin en loin ; ailleurs, le long d'un seul bord.
        if (loop ? u > 0.16 : side < 0 || u > 0.45) continue;
        const [x, y] = onStreet(s, t, side * (s.half + (loop ? 0.95 : -1.15)));
        const heading = (s.axis === 'x' ? 0 : Math.PI / 2) + (side > 0 ? Math.PI : 0) + (u - 0.1) * 0.06;
        if (loop ? !free(x, y, 3.4) || (s.id === 'quai' && side > 0) : !CROSSINGS.every((c) => Math.hypot(c.x - x, c.y - y) > 9) || !DRIVEWAYS.every((d) => Math.hypot(d.x - x, d.y - y) > 5)) continue;
        if (inTunnel(x, y) || TABLES.some((q) => Math.hypot(q.x - x, q.y - y) < 9)) continue;
        park(x, y, heading);
      }
    }
  }
  // Des poubelles (renversables) et des plots de chantier.
  for (const [t, d, id] of [[90, 6.4, 'lampistes'], [128, 6.2, 'cordier'], [262, -6.4, 'cordier'], [702, -6.1, 'lampistes'], [768, 6.3, 'lampistes'], [480, -6.8, 'horloge'], [600, 6.6, 'horloge'], [470, 6.3, 'verriers'], [520, -6.2, 'verriers'], [350, -6.6, 'arsenal'], [60, 6.5, 'quai'], [180, -6.6, 'quai'], [210, 5.9, 'tanneurs'], [112, -5.9, 'tanneurs'], [60, -6.3, 'ecluse'], [100, 6.2, 'ecluse']] as const) {
    const [x, y] = onStreet(street(id), t, d);
    if (clearOf(x, y, 0.7) && !cars.some((c) => Math.hypot(c.x - x, c.y - y) < 3)) prop('bin', x, y);
  }
  for (let k = 0; k < 7; k++) {
    const [x, y] = onStreet(street('arsenal'), 324 + 3.4 * k, 2.9 + 1.3 * Math.sin((k * Math.PI) / 6));
    prop('cone', x, y);
  }
  prop('board', ...onStreet(street('arsenal'), 321, 3.6), Math.PI / 2);

  // ── La boucle ──
  const pieces = cornersToPieces(LOOP, { closed: true, start: 500 });
  const al = align(pieces.pieces, { closed: true, start: pieces.start, step: 1 });
  const n = Math.round(al.length / 3);
  const loop: Route = { line: [], closed: true, halfWidth: new Float32Array(n), gates: [] };
  const at = (s: number): [number, number, number] => {
    const i = ((Math.round(s / al.ds) % al.n) + al.n) % al.n;
    return [al.x[i], al.y[i], al.heading[i]];
  };
  for (let k = 0; k < n; k++) {
    const [x, y] = at((k * al.length) / n);
    loop.line.push([x, y, ground.height(x, y)]);
    loop.halfWidth[k] = Math.min(loopHalf(x, y), Math.max(2.6, streets.distance(x, y) - 0.2));
  }
  // Une porte au milieu de chaque droite, la première au départ.
  const gateAt = (x: number, y: number): number => {
    let best = 1e9, k = 0;
    loop.line.forEach((p, i) => {
      const d = Math.hypot(p[0] - x, p[1] - y);
      if (d < best) {
        best = d;
        k = i;
      }
    });
    return k;
  };
  loop.gates = [0, ...([[620, -5.2], [840.6, 150], [740, 285], [640, 360], [480, 430], [330, 505], [180, 575], [0, 480], [0, 250], [90, 140], [170, 70]] as const).map(([x, y]) => gateAt(x, y))];
  // Les sommets entre deux droites portent leur propre départ : la grille est au-dessus du premier point.
  const sample = newSample();
  const pose = (x: number, y: number, heading: number): Pose => ({ position: [x, y, ground.sample(x, y, sample).height], heading });
  void sample;
  // Quelques mètres avant la ligne : posée dessus, le premier tour comptait ou non, à un arrondi près.
  const start = at(-6);
  return {
    ...finishMap('ville', ground, {
      bounds: { x0: CITY.x0 + 10, x1: CITY.x1 - 10, y0: CITY.y0 + 10, y1: CITY.y1 - 10 },
      walls, posts, props,
      spawns: [pose(start[0], start[1], start[2]), pose(840.6, 70, Math.PI / 2), pose(296, 573, Math.PI), pose(-1.5, 420, -Math.PI / 2), pose(405, 427.6, 0), pose(420, 318, Math.PI), pose(720, 5.2, Math.PI)],
      routes: [loop],
      rescue: rescueOn(loop),
      ceiling: (x, y) => {
        const dy = y - TUNNEL.y, w = TUNNEL.half + TUNNEL.walk;
        if (x < TUNNEL.x0 - 0.6 || x > TUNNEL.x1 + 0.6 || dy > w || dy < -w) return Infinity;
        return terrain.height(x, y) + 3 + (TUNNEL.height - 3) * Math.sqrt(Math.max(0, 1 - (dy * dy) / (w * w)));
      },
      tunnel: {
        half: TUNNEL.half + TUNNEL.walk,
        rise: TUNNEL.height,
        inside: (x, y) => (Math.abs(y - TUNNEL.y) > TUNNEL.half + TUNNEL.walk ? 0 : Math.min(smooth(TUNNEL.x0 - 8, TUNNEL.x0 + 22, x), smooth(TUNNEL.x1 + 8, TUNNEL.x1 - 22, x))),
      },
    }),
    streets, fronts, lamps, plants, cars, signals, spots,
    loopLength: al.length,
  };
}

export const streetOf = (id: string): Street => street(id);
