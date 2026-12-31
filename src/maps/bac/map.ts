// Le Bac à sable : une plaine de sable tassé, une ligne droite de 3,4 km, et tout ce qu'on peut essayer autour. Le plan est dans plan.ts, les rampes et la
// cuvette dans relief.ts, les objets dans objects.ts, les panneaux dans signs.ts ; ici, le sol qui en sort, les murs, les départs et le circuit.
import { align, cornersToPieces } from '../kit/align.ts';
import { areaDistance, areaPad } from '../kit/areas.ts';
import { finishMap, newSample, poseOn, postAt, routeOf, wallThrough, type BuiltMap } from '../kit/build.ts';
import { Ground, type Pad } from '../kit/ground.ts';
import { clamp, fbm, smooth } from '../kit/num.ts';
import { Road } from '../kit/road.ts';
import { Terrain, bakeHeights } from '../kit/terrain.ts';
import type { GroundSample, Pose, Post, Prop, Route, Wall } from '../types.ts';
import { objects } from './objects.ts';
import { AREAS, BANDS, BOUNDS, BOWL, BOX, CORNERS, DUNES, GOAL, LANES, LINE, PAD, PITCH, RAMPS, TRACK, bandY } from './plan.ts';
import { Bowl, Ramp } from './relief.ts';
import { feet } from './signs.ts';
import { scatter, trunks } from '../kit/scatter.ts';
import type { Plant } from '../scene/plants.ts';

export interface BacMap extends BuiltMap {
  track: Road;
  ramps: Ramp[];
  bowl: Bowl;
  /** Le même sol sans les reliefs posés : ce que dessinent les tuiles du terrain. */
  plain: Ground;
  plants: Plant[];
  stands: Stand[];
}
/** Une tribune : son pied avant, au milieu ; elle regarde à droite de son cap. */
export interface Stand { x: number; y: number; heading: number; l: number; rows: number; seed: number; seat: number }

/** La distance au plus proche enrobé, ou à la plus proche bande (m). */
export const paved = (x: number, y: number): number => {
  let d = 1e9;
  for (const a of AREAS) d = Math.min(d, areaDistance(a, x, y));
  return d;
};

/** Les dunes : deux houles croisées, dont le pas varie un peu, et qui s'éteignent au bord. */
export function dunes(x: number, y: number): number {
  const { x0, x1, y0, y1, edge, height, pitch } = DUNES;
  const w = smooth(x0, x0 + edge, x) * (1 - smooth(x1 - edge, x1, x)) * smooth(y0, y0 + edge, y) * (1 - smooth(y1 - edge, y1, y));
  if (w <= 0) return 0;
  const k = (2 * Math.PI) / pitch;
  const a = Math.sin(k * (x + 14 * Math.sin(y / 47))), b = Math.sin(1.13 * k * (y + 11 * Math.sin(x / 61)) + 0.8);
  return w * height * (0.5 + 0.25 * a + 0.25 * b + 0.25 * a * b);
}

export function buildBac(): BacMap {
  const c = cornersToPieces(CORNERS, { closed: true, start: 300 });
  const al = align(c.pieces, { closed: true, start: c.start, step: 1 });
  const L = al.length;
  const T = (name: string) => al.turns.find((t) => t.name === name)!;
  const banked = T('Le Relevé');
  const at = (s: number): number => ((Math.round(s / al.ds) % al.n) + al.n) % al.n;
  const tilt = (s: number): number => {
    if (s < banked.s0 - 30 || s > banked.s1 + 30) return 0;
    const t = clamp(Math.abs(al.curvature[at(s)]) * banked.radius, 0, 1);
    return TRACK.bank * t * t * (3 - 2 * t);
  };
  // La butte du belvédère : on y monte par une longue courbe, l'épingle est en haut.
  const [climb0, climb1] = [T('La Montée').s0 - 30, T('Épingle du Belvédère').s0 - 10], [fall0, fall1] = [T('Épingle du Belvédère').s1 + 6, T('La Descente').s1];
  const hill = (s: number): number => 9 * smooth(climb0, climb1, s) * (1 - smooth(fall0, fall1, s));
  const track = new Road({
    name: 'circuit',
    align: al,
    // Le bord intérieur du relevé reste au ras du sol.
    z: (s) => tilt(s) * (TRACK.half + TRACK.verge) + hill(s),
    bank: (s) => -tilt(s),
    left: () => TRACK.half,
    right: () => TRACK.half,
    verge: TRACK.verge,
    blend: 8,
    vergeSurface: 'gravel',
    vergeLook: 'dirt',
  });
  const box = BOX, cell = 8;
  const nx = Math.round((box.x1 - box.x0) / cell) + 1, ny = Math.round((box.y1 - box.y0) / cell) + 1;
  const spec = { x0: box.x0, y0: box.y0, nx, ny, cell };
  const terrain = new Terrain(spec, bakeHeights({ ...spec, roads: [track], cut: 0.4, fill: (x) => (x > 380 ? 0.2 : 0.3), round: 0.6, reach: 60, blur: 1, base: dunes }));
  const ramps = RAMPS.map((r) => new Ramp(r)), bowl = new Bowl(BOWL);
  const flat: Pad[] = AREAS.map(areaPad);
  const base = () => 'gravel' as const;
  const plain = new Ground({ terrain, roads: [track], pads: flat, bounds: box, base });
  const model = new Ground({ terrain, roads: [track], pads: [...flat, ...ramps, bowl], bounds: box, base });

  // La neige et la glace : les pneus du jeu n'y tiennent pas comme sur du gravier.
  const half = BANDS.step / 2, snowY = bandY('snow'), iceY = bandY('ice');
  const ground = (x: number, y: number, out: GroundSample): GroundSample => {
    model.sample(x, y, out);
    const cold = y < snowY + half && y > iceY - half && x > BANDS.x0 && x < BANDS.x1;
    out.snow = cold ? 1 : 0;
    out.ice = cold && y < iceY + half ? 1 : 0;
    return out;
  };

  // ── Ce qui pousse : des buissons au large, quelques bosquets de pins autour du circuit et loin des sauts ──
  const plants = scatter(model, {
    box: { x0: -1500, x1: 1500, y0: BOUNDS.y0 - 60, y1: BOUNDS.y1 + 60 }, spacing: 15, seed: 1211, clear: 9,
    blocked: (px, py) => paved(px, py) < 14 || ramps.some((r) => px > r.box.x0 - 30 && px < r.box.x1 + 30 && py > r.box.y0 - 30 && py < r.box.y1 + 40),
    pick: (px, py, rng) => {
      const u = rng.next(), wood = fbm(px / 120, py / 120, 3, 1212);
      const grove = (py > 170 && Math.abs(px) > 130) || py < -530 || py > 370;
      if (grove && wood > 0.24 && u < 0.42) return { species: u < 0.3 ? 'parasol' : 'holm', scale: rng.range(0.7, 1.05) };
      return u > 0.9 && wood > -0.15 ? { species: 'bush', scale: rng.range(0.35, 0.85) } : null;
    },
  });

  // Un buisson n'a pas de tronc : son feuillage part du sable.
  for (const p of plants) if (p.species === 'bush') p.z -= 0.3 * p.scale;

  // ── Les objets, les pieds des panneaux ──
  const props: Prop[] = [];
  objects((kind, x, y, z = 0, heading = 0) => {
    props.push({ kind, pose: { position: [x, y, model.height(x, y) + z], heading } });
  });
  const posts: Post[] = [...feet().map(([x, y, r, h]) => postAt(model, x, y, r, h)), ...trunks(model, plants, Infinity)];

  // ── Le terrain de ballon : des murs de pneus, un but à chaque bout, deux entrées au sud ──
  const { x, y, hx, hy } = PITCH, door = 14, g = GOAL.half, back = hx + GOAL.depth;
  const tyres = (...pts: [number, number][]): Wall => wallThrough(model, pts.map(([u, v]) => [x + u, y + v] as const), { kind: 'tyres', height: 1.3, thickness: 0.7, step: 6 });
  const walls: Wall[] = [
    tyres([-hx, g], [-hx, hy], [hx, hy], [hx, g]),
    tyres([-hx, g], [-back, g], [-back, -g], [-hx, -g], [-hx, -hy + door]),
    tyres([hx, g], [back, g], [back, -g], [hx, -g], [hx, -hy + door]),
    tyres([-hx + door, -hy], [hx - door, -hy]),
  ];

  // Une tribune, qui regarde le Géant retomber.
  const stands: Stand[] = [{ x: 250, y: LANES.big - 26, heading: Math.PI, l: 48, rows: 9, seed: 71, seat: 0xc4262b }];
  for (const t of stands) {
    const depth = 0.25 + t.rows * 0.82, c0 = Math.cos(t.heading), s0 = Math.sin(t.heading);
    const P = (u: number, v: number): [number, number] => [t.x + c0 * u - s0 * v, t.y + s0 * u + c0 * v];
    walls.push(wallThrough(model, [P(-t.l / 2, 0), P(t.l / 2, 0), P(t.l / 2, depth), P(-t.l / 2, depth)], { kind: 'building', height: 1.6 + t.rows * 0.46 + 3, thickness: 0.2, closed: true, step: 8 }));
  }

  // ── Les tracés : le circuit, et la ligne droite, d'un bout à l'autre ──
  const lap = routeOf(track, { step: 3, gates: Array.from({ length: 8 }, (_, k) => (k * L) / 8) });
  const from = LINE.x0 + 14, to = LINE.x1 - 150, n = Math.round((to - from) / 5);
  const straight: Route = {
    line: Array.from({ length: n + 1 }, (_, i) => [from + ((to - from) * i) / n, -7, 0]),
    closed: false,
    halfWidth: new Float32Array(n + 1).fill(9),
    gates: Array.from({ length: 7 }, (_, k) => Math.round((n * k) / 6)),
  };

  const pose = (px: number, py: number, heading: number): Pose => ({ position: [px, py, model.height(px, py)], heading });
  const spawns: Pose[] = [
    pose(0, 36, Math.PI / 2), // la place, face à la pyramide
    pose(LINE.x0 + 14, -7, 0), // la ligne droite, d'un bout à l'autre
    pose(20, LANES.middle, 0), // la table
    pose(-330, LANES.big, 0), // le géant
    pose(BANDS.x1 + 10, bandY('gravel'), Math.PI), // les revêtements
    pose(PAD.x, PAD.y - PAD.rings[2], 0), // le rond
    poseOn(model, track, 0), // le circuit
    pose(PITCH.x - 34, PITCH.y, 0), // le ballon géant
  ];

  return {
    ...finishMap('bac', model, { bounds: BOUNDS, walls, posts, props, spawns, routes: [lap, straight], rescue: rescueNear(model, lap, props, posts, walls) }),
    ground, track, ramps, bowl, plain, plants, stands,
  };
}

/** Une voiture perdue revient au plus près : sur le circuit si elle en sort, sinon là où le sol est plat et libre, tournée vers le milieu de la carte. */
function rescueNear(ground: Ground, lap: Route, props: readonly Prop[], posts: readonly Post[], walls: readonly Wall[]): (x: number, y: number) => Pose {
  const s = newSample(), step = 24, free: number[] = [];
  const busy = [...props.map((p) => p.pose.position), ...posts.map((p) => p.at), ...walls.flatMap((w) => w.points)];
  // Les gênes, rangées par case de 24 m : une place ne regarde que ses voisines.
  const cells = new Map<string, (readonly number[])[]>();
  for (const p of busy) {
    const k = `${Math.floor(p[0] / step)},${Math.floor(p[1] / step)}`;
    const list = cells.get(k);
    if (list) list.push(p);
    else cells.set(k, [p]);
  }
  for (let y = BOUNDS.y0 + 20; y <= BOUNDS.y1 - 20; y += step) for (let x = BOUNDS.x0 + 20; x <= BOUNDS.x1 - 20; x += step) {
    const near = ground.branches(x, y).some((b) => Math.abs(b.d) < TRACK.half + 6);
    if (near) continue;
    const h = Math.atan2(-60 - y, -x), cx = Math.cos(h), cy = Math.sin(h);
    let ok = true;
    // Plat sous la voiture, et rien devant elle sur douze mètres.
    for (let u = -4; ok && u <= 12; u += 2) for (const v of [-2.2, 0, 2.2]) {
      ground.sample(x + cx * u - cy * v, y + cy * u + cx * v, s);
      if (s.normal[2] < 0.985) ok = false;
    }
    for (let i = -1; ok && i <= 1; i++) for (let j = -1; ok && j <= 1; j++) for (const p of cells.get(`${Math.floor(x / step) + i},${Math.floor(y / step) + j}`) ?? []) {
      const dx = p[0] - x, dy = p[1] - y, u = dx * cx + dy * cy, v = dy * cx - dx * cy;
      if (u > -5 && u < 14 && Math.abs(v) < 4) {
        ok = false;
        break;
      }
    }
    if (ok) free.push(x, y, h);
  }
  const { line } = lap, n = line.length;
  return (x, y) => {
    let best = Infinity, k = 0;
    line.forEach((p, i) => {
      const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
      if (d < best) {
        best = d;
        k = i;
      }
    });
    // Le long de la ligne droite, le circuit n'est qu'une voie parmi d'autres ; ailleurs, on y revient de loin.
    const reach = y < 40 ? 10 : 32;
    if (best < reach * reach) {
      const a = line[(k + n - 1) % n], b = line[(k + 1) % n];
      return { position: [line[k][0], line[k][1], line[k][2]], heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    }
    best = Infinity;
    for (let i = 0; i < free.length; i += 3) {
      const d = (free[i] - x) ** 2 + (free[i + 1] - y) ** 2;
      if (d < best) {
        best = d;
        k = i;
      }
    }
    return { position: [free[k], free[k + 1], ground.height(free[k], free[k + 1])], heading: free[k + 2] };
  };
}

