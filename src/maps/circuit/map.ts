// Le Circuit du Grand Pré : 3,4 km, treize virages, dans le sens des aiguilles d'une montre, au creux d'un pays d'herbages. Une longue ligne
// droite qui tombe sur le Lavoir (freinage fort), les Peupliers (un enchaînement rapide qui monte), la Butte (en aveugle derrière sa bosse),
// la descente vers l'Épingle du Moulin, la remontée, le Dévers (la piste fuit vers l'extérieur), puis le retour vers les stands.
import { align, cornersToPieces, mergeTurns, type Corner } from '../kit/align.ts';
import { blockWall, finishMap, poseOn, postAt, propAt, routeOf, rescueOn, wallAlong, type Block, type BuiltMap } from '../kit/build.ts';
import { Ground } from '../kit/ground.ts';
import { Rng, clamp, fbm, plateau, smooth, spline, type Knot } from '../kit/num.ts';
import { Road, type BandSpec, type KerbSpec } from '../kit/road.ts';
import { Terrain, bakeHeights } from '../kit/terrain.ts';
import { Fields, clearance, rowOf, scatter, trunks } from '../kit/scatter.ts';
import type { Plant } from '../scene/plants.ts';
import type { Post, Prop, Wall } from '../types.ts';

const CORNERS: Corner[] = [
  [460, 0, 26, 24, 'Lavoir'],
  [414, -140, 55, 30, 'Pont'],
  [560, -266, 80, 40, 'Peupliers 1'],
  [506, -424, 88, 44, 'Peupliers 2'],
  [626, -556, 70, 36, 'Peupliers 3'],
  [498, -668, 66, 36, 'Butte'],
  [112, -612, 15, 15, 'a'],
  [118, -570, 15, 15, 'b'],
  [412, -424, 46, 28, 'Dévers'],
  [345, -212, 52, 30, 'Bascule'],
  [40, -150, 130, 60, 'Grand Courbe'],
  [-150, -268, 46, 28, 'Fontaine'],
  [-372, -205, 60, 34, 'Ruchers'],
  [-322, 0, 66, 40, 'Grand Pré'],
];

/** Le profil en long (abscisse, hauteur). */
const PROFILE: Knot[] = [
  [0, 0], [130, -0.5], [260, -1.4], [390, -2.6], [470, -2.7], [560, -1.0], [670, 2.4], [790, 6.6], [890, 10.6], [975, 14.3], [1045, 17.8], [1100, 20.4],
  [1142, 21.3], [1185, 19.9], [1235, 17.2], [1310, 13.2], [1400, 9.2], [1500, 5.6], [1590, 3.6], [1640, 3.9], [1720, 6.8], [1810, 11.2], [1890, 14.6], [1950, 16.4],
  [2000, 16.6], [2050, 14.9], [2120, 11.0], [2194, 7.6], [2290, 5.0], [2390, 4.3], [2450, 3.6], [2540, 0.8], [2630, -2.6], [2718, -4.6], [2810, -5.0], [2935, -3.4], [3040, -1.2], [3125, 0.1], [3250, 0.8], [3360, 0.5],
];

/** La pente en travers de chaque virage : la valeur (positive : l'extérieur relevé), négative au Dévers. */
const BANK: Record<string, number> = {
  Lavoir: 0.03, Pont: 0.035, 'Peupliers 1': 0.04, 'Peupliers 2': 0.04, 'Peupliers 3': 0.045, Butte: 0.02, Moulin: 0.035, Dévers: -0.04, Bascule: 0.045,
  'Grand Courbe': 0.035, Fontaine: 0.03, Ruchers: 0.065, 'Grand Pré': 0.05,
};

/** Les bacs : abscisses de début et de fin autour du virage, écart du bord de chaussée, profondeur. */
const TRAPS: { name: string; before: number; after: number; gap: number; depth: number }[] = [
  { name: 'Lavoir', before: 4, after: 66, gap: 9, depth: 30 },
  { name: 'Peupliers 1', before: -20, after: 34, gap: 8, depth: 14 },
  { name: 'Peupliers 2', before: -24, after: 26, gap: 8, depth: 13 },
  { name: 'Peupliers 3', before: 0, after: 24, gap: 8, depth: 20 },
  { name: 'Butte', before: -2, after: 60, gap: 7, depth: 22 },
  { name: 'Moulin', before: 16, after: 36, gap: 8, depth: 26 },
  { name: 'Dévers', before: -4, after: 50, gap: 7, depth: 18 },
  { name: 'Bascule', before: -6, after: 40, gap: 8, depth: 16 },
  { name: 'Fontaine', before: -6, after: 36, gap: 7, depth: 13 },
  { name: 'Ruchers', before: -8, after: 30, gap: 8, depth: 18 },
  { name: 'Grand Pré', before: -10, after: 26, gap: 8, depth: 16 },
];

export const CIRCUIT = { x0: -620, x1: 860, y0: -920, y1: 300 };

export interface CircuitMap extends BuiltMap {
  road: Road;
  length: number;
  plants: Plant[];
  fields: Fields;
  blocks: Block[];
  /** Les passerelles, par abscisse. */
  bridges: { s: number; name: string }[];
  /** Les abscisses dont le décor a besoin. */
  marks: { turn: Record<string, { s0: number; mid: number; s1: number; side: 1 | -1; radius: number }>; pit: { from: number; to: number } };
}

export function buildCircuit(): CircuitMap {
  const draft = cornersToPieces(CORNERS, { closed: true, start: 390 });
  const al = align(mergeTurns(draft.pieces, 'a', 'b', { r: 15.5, ease: 16, name: 'Moulin' }), { closed: true, start: draft.start, step: 1 });
  const L = al.length;
  const turn: CircuitMap['marks']['turn'] = {};
  for (const t of al.turns) turn[t.name] = { s0: t.s0, mid: t.mid, s1: t.s1, side: t.angle > 0 ? 1 : -1, radius: t.radius };
  const around = (s: number, f: (s: number) => number): number => f(s) + f(s - L) + f(s + L);

  const kerbs: KerbSpec[] = [], bands: BandSpec[] = [];
  for (const t of al.turns) {
    const inner: 1 | -1 = t.angle > 0 ? 1 : -1, outer = -inner as 1 | -1;
    const len = t.s1 - t.s0;
    const h = t.name === 'Moulin' ? 0.05 : 0.042;
    kerbs.push({ side: inner, s0: t.s0 + 0.22 * len, s1: t.s1 - 0.2 * len, height: h });
    kerbs.push({ side: outer, s0: t.s1 - 0.16 * len, s1: t.s1 + 30, height: 0.036 });
    if (t.name !== 'Grand Courbe') kerbs.push({ side: outer, s0: t.s0 - 30, s1: t.s0 + 0.04 * len, height: 0.03 });
  }
  for (const p of TRAPS) {
    const t = turn[p.name];
    const w = 6 + p.gap;
    const a = t.s0 + 0.15 * (t.s1 - t.s0) - p.before, b = t.s1 + p.after;
    const m = a + 0.42 * (b - a);
    bands.push({
      side: -t.side as 1 | -1, surface: 'gravelTrap', look: 'gravel',
      knots: [[a, w + 1.5, w + 1.6], [a + 0.12 * (b - a), w, w + 0.45 * p.depth], [m - 0.08 * (b - a), w, w + 0.92 * p.depth], [m + 0.1 * (b - a), w, w + p.depth], [b - 0.2 * (b - a), w, w + 0.55 * p.depth], [b, w + 1, w + 1.1]],
    });
  }
  // Les stands : la voie se détache après le Grand Pré, longe le muret, et rend avant le Lavoir. Puis l'aire des stands, et le paddock.
  const pit = { from: turn['Grand Pré'].s1 + 40, to: L + 320 };
  bands.push({
    side: -1, surface: 'asphalt', look: 'asphalt',
    knots: [[pit.from - 30, 6.2, 6.3], [pit.from, 6.2, 11], [pit.from + 45, 9.2, 16], [pit.from + 75, 11.2, 22.5], [L + 190, 11.2, 22.5], [L + 225, 11.2, 18], [pit.to - 60, 8.6, 14], [pit.to - 25, 6.2, 11], [pit.to + 5, 6.2, 6.3]],
  });
  bands.push({ side: -1, surface: 'asphalt', look: 'asphalt', knots: [[pit.from + 90, 33.5, 34], [pit.from + 150, 33.5, 60], [L + 120, 33.5, 60], [L + 185, 33.5, 34]] });

  const road = new Road({
    name: 'piste',
    align: al,
    z: spline(PROFILE, L),
    bank: (s) => {
      let b = 0;
      for (const t of al.turns) b += around(s, (q) => -Math.sign(t.angle) * (BANK[t.name] ?? 0.03) * plateau(q, t.s0 + 0.3 * (t.s1 - t.s0), t.s1 - 0.3 * (t.s1 - t.s0), 34));
      return b;
    },
    crown: (s) => {
      // Les lignes droites sont à peine bombées ; les virages, plans.
      let c = 1;
      for (const t of al.turns) c *= 1 - clamp(around(s, (q) => plateau(q, t.s0 - 10, t.s1 + 10, 30)), 0, 1);
      return 0.012 * c;
    },
    left: () => 6,
    right: () => 6,
    kerbs,
    kerbWidth: 1.2,
    bands,
    verge: 3,
    blend: 16,
    vergeSurface: 'grass',
  });

  const box = CIRCUIT, cell = 4;
  const nx = Math.round((box.x1 - box.x0) / cell) + 1, ny = Math.round((box.y1 - box.y0) / cell) + 1;
  const spec = { x0: box.x0, y0: box.y0, nx, ny, cell };
  const terrain = new Terrain(spec, bakeHeights({
    ...spec,
    roads: [road],
    cut: 0.24,
    fill: 0.2,
    round: 1.2,
    reach: 130,
    trendScale: 55,
    blur: 2,
    base: (x, y, trend, near) => {
      const far = smooth(10, 220, near);
      const edge = Math.max(Math.abs((x - 120) / 740), Math.abs((y + 310) / 610));
      const hills = 9 * fbm(x / 310, y / 310, 3, 11) + 2.2 * fbm(x / 90, y / 90, 2, 5);
      // Le pays remonte au sud et à l'est ; au nord, il descend doucement vers la rivière.
      const bowl = 16 * smooth(0.62, 1.15, edge) * (0.65 + 0.35 * Math.sin(x / 210 + 1) * Math.cos(y / 260));
      return trend + far * (hills + bowl);
    },
  }));
  const ground = new Ground({ terrain, roads: [road], bounds: box });

  // ── Les murs ──
  const walls: Wall[] = [];
  const w = (side: 1 | -1, s0: number, s1: number, offset: number | ((s: number) => number), kind: Wall['kind'], height: number, thickness?: number): void => {
    walls.push(wallAlong(ground, { road, side, s0, s1, offset, kind, height, thickness }));
  };
  // Le muret des stands, et la façade.
  w(-1, pit.from + 70, L + 215, 10, 'concrete', 1.05, 0.3);
  // La ligne droite, côté tribunes.
  w(1, turn['Grand Pré'].s1 + 46, L + turn.Lavoir.s0 - 46, 15, 'rail', 0.85, 0.12);
  // Les rails au large, de part et d'autre ; devant les bacs, des pneus au fond.
  const outside = (s: number, side: 1 | -1): number => {
    const q = road.widths(((s % L) + L) % L, side);
    return q.platform + 3.5;
  };
  const runs: [1 | -1, number, number][] = [
    [1, turn.Lavoir.s0 - 40, turn.Pont.s0 + 10],
    [1, turn['Peupliers 1'].s0 - 46, turn['Peupliers 1'].s1 + 50],
    [1, turn['Peupliers 3'].s0 - 40, turn.Butte.s1 + 90],
    [1, turn.Moulin.s0 - 70, turn.Moulin.s1 + 60],
    [1, turn.Fontaine.s0 - 40, turn.Fontaine.s1 + 50],
    [1, turn.Ruchers.s0 - 50, turn['Grand Pré'].s1 + 40],
    [-1, turn['Peupliers 2'].s0 - 40, turn['Peupliers 2'].s1 + 46],
    [-1, turn['Dévers'].s0 - 40, turn['Dévers'].s1 + 60],
    [-1, turn.Bascule.s0 - 40, turn.Bascule.s1 + 60],
  ];
  for (const [side, s0, s1] of runs) w(side, s0, s1, (s) => outside(s, side), 'rail', 0.85, 0.12);
  for (const p of TRAPS) {
    if (p.depth < 18) continue;
    const t = turn[p.name];
    const side = -t.side as 1 | -1;
    const a = t.s0 + 0.15 * (t.s1 - t.s0), b = t.s1 + p.after * 0.5;
    w(side, a, b, (s) => outside(s, side) - 1.2, 'tyres', 1.1, 0.7);
  }

  // ── Les bâtiments : leur emprise arrête une voiture ──
  const blocks: Block[] = [];
  const at = (s: number, d: number): [number, number] => {
    const p = road.point(((s % L) + L) % L, d);
    return [p[0], p[1]];
  };
  const head = (s: number): number => road.heading(((s % L) + L) % L);
  const block = (kind: string, s: number, d: number, l: number, depth: number, h: number, turn = 0, seed = 1): void => {
    const [x, y] = at(s, d);
    blocks.push({ kind, x, y, heading: head(s) + turn, l, w: depth, h, seed });
  };
  block('pits', L - 10, -31, 132, 7, 8, Math.PI);
  block('tower', L + 64, -29.5, 12, 9, 15, Math.PI);
  block('stand', L - 6, 26.3, 112, 12.6, 8, 0, 15);
  block('stand', L + 108, 24.2, 60, 8.5, 6, 0, 10);
  block('stand', L - 120, 24.2, 64, 8.5, 6, 0, 10);
  block('stand', turn.Lavoir.mid + 6, 62, 46, 7.7, 5, 0, 9);
  block('stand', turn.Moulin.mid, 59, 34, 6, 4, 0, 7);
  for (let i = 0; i < 9; i++) block('truck', L - 70 + i * 17, -51 - (i % 2) * 2, 13, 2.6, 4, Math.PI / 2 + 0.02 * (i % 3), i);
  blocks.push({ kind: 'mill', x: 34, y: -512, heading: -0.5, l: 8, w: 8, h: 11, seed: 1 });
  blocks.push({ kind: 'barn', x: 300, y: -108, heading: 0.2, l: 24, w: 12, h: 7, seed: 1 });
  blocks.push({ kind: 'barn', x: 266, y: -92, heading: 1.75, l: 14, w: 9, h: 6, seed: 2 });
  blocks.push({ kind: 'wash', x: 540, y: 64, heading: 0.3, l: 15, w: 9, h: 4, seed: 1 });
  blocks.push({ kind: 'church', x: -40, y: 214, heading: 0.5, l: 26, w: 10, h: 12, seed: 1 });
  {
    const v = new Rng(77);
    for (let i = 0; i < 26; i++) {
      const a = i * 2.39, r = 26 + 18 * Math.sqrt(i);
      const x = -40 + Math.cos(a) * r * 1.6, y = 214 + Math.sin(a) * r * 0.55;
      const b: Block = { kind: 'house', x, y, heading: a + v.range(-0.3, 0.3), l: v.range(9, 15), w: v.range(7, 9), h: v.pick([3.2, 5.8, 5.8]), seed: i + 3 };
      if (y < 150 || y > 282 || blocks.some((o) => Math.hypot(o.x - x, o.y - y) < 17)) continue;
      blocks.push(b);
    }
  }
  const bridges = [{ s: 0.5 * (turn.Pont.s1 + turn['Peupliers 1'].s0), name: 'LE PONT' }, { s: turn.Moulin.s1 + 150, name: 'REVFORGE' }];
  for (const t of al.turns) {
    const side = t.angle > 0 ? -1 : 1;
    const s = t.s0 - 14;
    block('marshal', s, side * (road.widths(((s % L) + L) % L, side as 1 | -1).platform + 6), 2.8, 2.4, 2.8);
  }
  for (const b of blocks) walls.push(blockWall(ground, b));
  const masts: Post[] = [];
  const mast = (s: number, d: number, r: number): void => {
    const [x, y] = at(s, d);
    masts.push(postAt(ground, x, y, r, 6));
  };
  for (const d of [-9.4, 9.4]) for (const s of [-0.5, 0.5]) mast(s, d, 0.16);
  for (const b of bridges) for (const d of [-12.5, 12.5]) mast(b.s, d, 1.3);

  // ── Les objets ──
  const props: Prop[] = [];
  const cone = (s: number, d: number): void => {
    const [x, y] = road.point(((s % L) + L) % L, d);
    props.push(propAt(ground, x, y, 0, 'cone'));
  };
  for (let i = 0; i < 6; i++) cone(pit.to - 22 + 4 * i, -7.4 + 0.1 * i);
  const board = (s: number, d: number): void => {
    const [x, y] = road.point(((s % L) + L) % L, d);
    props.push(propAt(ground, x, y, road.heading(((s % L) + L) % L), 'board'));
  };
  for (const p of TRAPS) {
    const t = turn[p.name];
    board(t.mid, -t.side * 13.2);
  }

  // ── Les arbres : des bois au loin, des peupliers le long de leur enchaînement, des haies entre les champs, des chênes seuls ──
  const fields = new Fields(11, 1540, 31);
  const stands = (x: number, y: number): boolean => (x > -330 && x < 470 && y > 0 && y < 62) || blocks.some((b) => Math.hypot(b.x - x, b.y - y) < 0.55 * b.l + 5);
  const infield = (x: number, y: number): boolean => x > -400 && x < 640 && y > -690 && y < 20;
  const woods = (x: number, y: number): number => fbm(x / 260 + 3, y / 260, 3, 401) + 0.5 * smooth(0.85, 1.25, Math.max(Math.abs((x - 120) / 560), Math.abs((y + 300) / 440))) - 0.42;
  const plants: Plant[] = scatter(ground, {
    box, spacing: 9.5, seed: 71, clear: 9, blocked: stands,
    pick: (x, y, rng) => {
      const w = woods(x, y);
      const inside = infield(x, y);
      // Des bosquets jusque dans la boucle, à l'écart de la piste.
      const grove = inside ? fbm(x / 95 + 9, y / 95, 2, 412) - 0.34 - 0.6 * smooth(50, 24, clearance(ground, x, y)) : -1;
      if (w > -0.05 && !inside || grove > 0) {
        const edge = inside ? grove < 0.1 : w < 0.08;
        if (rng.next() > (edge ? 0.45 : 0.75)) return null;
        const t = rng.next();
        return edge && t < 0.45 ? { species: 'bush', scale: rng.range(0.8, 1.7) } : t < 0.5 ? { species: 'oak', scale: rng.range(0.7, 1.15) } : t < 0.82 ? { species: 'ash', scale: rng.range(0.75, 1.1) } : { species: 'birch', scale: rng.range(0.8, 1.15) };
      }
      const c = rng.next();
      if (inside) return c < 0.006 ? { species: 'oak', scale: rng.range(0.75, 1.1) } : c < 0.014 ? { species: 'bush', scale: rng.range(0.5, 1) } : c < 0.02 ? { species: 'birch', scale: rng.range(0.7, 1) } : null;
      return c < 0.003 ? { species: 'oak', scale: rng.range(0.9, 1.25) } : null;
    },
  });
  // Les haies.
  plants.push(...scatter(ground, {
    box, spacing: 3.2, seed: 72, clear: 16, blocked: stands,
    pick: (x, y, rng) => {
      if (infield(x, y) || woods(x, y) > -0.02) return null;
      const f = fields.at(x, y);
      if (f.edge > 1.5 || ((f.id * 31 + f.other * 31) % 7) < 2) return null;
      const t = rng.next();
      return t < 0.86 ? { species: 'bush', scale: rng.range(0.75, 1.35) } : t < 0.94 ? { species: 'ash', scale: rng.range(0.5, 0.85) } : { species: 'oak', scale: rng.range(0.6, 0.95) };
    },
  }));
  const along = (s0: number, s1: number, d: number): [number, number][] => Array.from({ length: Math.ceil((s1 - s0) / 12) + 1 }, (_, i) => {
    const p = road.point(Math.min(s1, s0 + 12 * i), d);
    return [p[0], p[1]];
  });
  const row = (pts: [number, number][], species: Plant['species'], step: number, seed: number, scale: [number, number], clear = 6): void => {
    plants.push(...rowOf(ground, pts, { step, species, scale, jitter: 0.5, seed, clear, blocked: stands }));
  };
  row(along(turn.Pont.s1 + 10, turn['Peupliers 1'].s0 - 30, 27), 'poplar', 8.5, 1, [0.85, 1.1]);
  row(along(turn['Peupliers 1'].s1 - 20, turn['Peupliers 3'].s0 + 10, 42), 'poplar', 8.5, 2, [0.85, 1.15]);
  row(along(turn['Peupliers 2'].s0 - 60, turn['Peupliers 3'].s0 - 10, -46), 'poplar', 9, 3, [0.8, 1.1]);
  row(along(turn.Butte.s1 + 110, turn.Moulin.s0 - 110, 26), 'ash', 15, 4, [0.6, 0.9]);
  row(along(turn.Bascule.s1 + 60, turn['Grand Courbe'].s0 + 30, 30), 'birch', 11, 5, [0.8, 1.1]);
  row(along(turn.Ruchers.s1 + 4, turn['Grand Pré'].s0 - 4, 44), 'oak', 17, 6, [0.8, 1.05]);

  const gates = [0, 690, 1290, 1780, 2240, 2780, 3040];
  const route = routeOf(road, { gates });
  const spawns = [
    poseOn(ground, road, L - 14, 2.2),
    poseOn(ground, road, L - 22, -2.2),
    poseOn(ground, road, L - 30, 2.2),
    poseOn(ground, road, L - 38, -2.2),
    poseOn(ground, road, L - 46, 2.2),
    poseOn(ground, road, L - 54, -2.2),
    poseOn(ground, road, 40, -15),
  ];
  return {
    ...finishMap('circuit', ground, { bounds: { x0: box.x0 + 60, x1: box.x1 - 60, y0: box.y0 + 60, y1: box.y1 - 60 }, walls, posts: [...masts, ...trunks(ground, plants, 70)], props, spawns, routes: [route], rescue: rescueOn(route) }),
    road,
    length: L,
    plants,
    fields,
    blocks,
    bridges,
    marks: { turn, pit },
  };
}
