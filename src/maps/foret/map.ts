// La Spéciale de la Héronnière : quatre kilomètres de piste en gravier dans une forêt de brume, des crêtes, trois sauts, des ornières, un gué à
// sec. La piste suit le relief de près ; les arbres sont au bord.
import { align, Turtle } from '../kit/align.ts';
import { blockWall, finishMap, poseOn, postAt, propAt, rescueOn, routeOf, wallThrough, type BuiltMap } from '../kit/build.ts';
import { Ground } from '../kit/ground.ts';
import { clamp, fbm, noise2, plateau, smooth } from '../kit/num.ts';
import { Road, blurTable } from '../kit/road.ts';
import { clearance, scatter, trunks } from '../kit/scatter.ts';
import { Terrain, bakeHeights } from '../kit/terrain.ts';
import type { Plant } from '../scene/plants.ts';
import type { Prop, Wall } from '../types.ts';

export const FOREST = { x0: -960, x1: 960, y0: -560, y1: 720 };

function layout(): Turtle {
  const t = new Turtle(8);
  // La première traversée, vers l'est : rapide.
  t.line(110).to(34, 75).line(50).to(-8, 60).line(130).to(30, 48).line(36).to(-34, 42).line(60).to(6, 70).line(90).to(44, 36).line(28).to(-22, 34).line(150).to(16, 90).line(70).to(-12, 55).line(60);
  // La remontée : une épingle à gauche, au bout.
  t.to(66, 30).line(50).to(96, 46).line(36).to(62, 40).line(44).to(178, 13, 0, { ease: 12, dir: 1, name: 'Épingle du Héron' });
  // La deuxième, vers l'ouest : sinueuse, le gué, les crêtes.
  t.line(70).to(150, 45).line(44).to(206, 40).line(60).to(160, 34).line(30).to(200, 38).line(120).to(168, 60).line(80).to(214, 32).line(24).to(150, 30).line(50).to(182, 80).line(140).to(156, 50).line(60).to(190, 70).line(90);
  t.to(128, 32).line(60).to(0, 13, 0, { ease: 12, dir: -1, name: 'Épingle du Bûcher' });
  // La troisième, vers l'est : les grandes crêtes.
  t.line(90).to(28, 60).line(50).to(-14, 46).line(130).to(18, 80).line(60).to(-26, 40).line(36).to(24, 36).line(90).to(2, 110).line(150).to(30, 50).line(40).to(-6, 45).line(120);
  return t;
}

/** Le relief du pays. */
export function hills(x: number, y: number): number {
  return 17 * fbm(x / 330 + 1.3, y / 330, 2, 601) + 5.5 * fbm(x / 120, y / 120, 2, 602) + 6 * Math.sin(y / 210 + 0.6);
}

export interface ForetMap extends BuiltMap {
  road: Road;
  plants: Plant[];
  rocks: { x: number; y: number; z: number; size: number; yaw: number; kind: number }[];
  /** Les sauts, le gué : abscisses. */
  jumps: { s: number; name: string }[];
  ford: number;
  logs: { x: number; y: number; heading: number; l: number }[];
}

export function buildForet(): ForetMap {
  const turtle = layout();
  const al = align(turtle.pieces, { closed: false, start: [-760, -330, 8], step: 1 });
  const L = al.length;
  const at = (s: number): number => clamp(Math.round(s / al.ds), 0, al.n - 1);
  const bend = (s: number): number => al.curvature[at(s)];
  // Les longues lignes droites portent les sauts.
  const longest = al.straights.map((l) => ({ s: (l.s0 + l.s1) / 2, l: l.s1 - l.s0 })).filter((l) => l.l > 115 && l.s > 200 && l.s < L - 260);
  const jumpAt = [longest[0].s, longest[Math.floor(longest.length / 2)].s, longest[longest.length - 1].s];
  const jumps = [{ s: jumpAt[0] + 6, name: 'La Planche' }, { s: jumpAt[1] + 4, name: 'La Souche' }, { s: jumpAt[2] + 4, name: 'Le Grand Saut' }];
  const fordLine = longest.find((l) => l.s > L * 0.42 && Math.abs(l.s - jumpAt[1]) > 150) ?? longest[2];
  const ford = fordLine.s;

  const follow = blurTable(Float64Array.from({ length: al.n }, (_, i) => hills(al.x[i], al.y[i])), 26, false, 3);
  // Un tremplin : la pente monte sur vingt mètres, bascule en huit, et l'on retombe dans une descente qui rend ce qu'elle a pris.
  const kick = (u: number): number => smooth(-28, -8, u) * (1 - smooth(-4, 4, u)), land = (u: number): number => smooth(-4, 4, u) * (1 - smooth(14, 44, u));
  const N = 160, du = 0.5;
  let up = 0, down = 0;
  for (let k = 0; k < N; k++) {
    up += kick(-30 + (k + 0.5) * du) * du;
    down += land(-30 + (k + 0.5) * du) * du;
  }
  const shape = new Float64Array(N + 1);
  for (let k = 0; k < N; k++) shape[k + 1] = shape[k] + (kick(-30 + (k + 0.5) * du) - (up / down) * land(-30 + (k + 0.5) * du)) * du;
  const jump = (u: number, slope: number): number => {
    const t = (u + 30) / du;
    if (t <= 0 || t >= N) return 0;
    const k = Math.floor(t);
    return slope * (shape[k] + (t - k) * (shape[k + 1] - shape[k]));
  };
  const rough = (s: number): number => 0.016 * noise2(s / 5.2, 1.1, 611) + 0.009 * noise2(s / 2.7, 5.3, 612) + 0.045 * noise2(s / 17, 2.2, 613);
  const road = new Road({
    name: 'piste',
    align: al,
    z: (s) => follow[at(s)] + rough(s) * smooth(20, 60, s) + jump(s - jumps[0].s, 0.064) + jump(s - jumps[1].s, 0.066) + jump(s - jumps[2].s, 0.074) - 0.75 * Math.exp(-(((s - ford) / 8.5) ** 2)),
    bank: (s) => -0.05 * Math.tanh(bend(s) * 40) + 0.011 * noise2(s / 4.1, 8.2, 614) + 0.012 * noise2(s / 11, 3.3, 615),
    crown: (s) => 0.03 * (1 - smooth(0.006, 0.02, Math.abs(bend(s)))),
    left: (s) => 2.55 + 0.35 * noise2(s / 47, 2.5, 616) + 0.5 * smooth(0.02, 0.06, Math.abs(bend(s))),
    right: (s) => 2.55 + 0.35 * noise2(s / 43, 6.5, 617) + 0.5 * smooth(0.02, 0.06, Math.abs(bend(s))),
    surface: 'gravel',
    look: 'gravel',
    verge: 2.3,
    blend: 5,
    vergeSurface: 'grass',
    ditch: { left: (s) => 0.24 * smooth(-0.1, 0.3, noise2(s / 70, 1, 618)) * smooth(30, 60, s) * (1 - plateau(s, ford - 10, ford + 10, 8)), right: (s) => 0.24 * smooth(-0.1, 0.3, noise2(s / 64, 9, 619)) * smooth(30, 60, s) * (1 - plateau(s, ford - 10, ford + 10, 8)) },
    ruts: (s) => (0.012 + 0.034 * smooth(0.05, 0.5, noise2(s / 58, 4.4, 620))) * (1 - plateau(s, ford - 8, ford + 8, 6)) * smooth(30, 60, s) * (1 - 0.7 * smooth(0.03, 0.06, Math.abs(bend(s)))),
    grip: (s) => 1 - 0.12 * plateau(s, ford - 6, ford + 6, 4),
    endFade: 14,
  });

  const box = FOREST, cell = 4;
  const nx = Math.round((box.x1 - box.x0) / cell) + 1, ny = Math.round((box.y1 - box.y0) / cell) + 1;
  const spec = { x0: box.x0, y0: box.y0, nx, ny, cell };
  // Le ruisseau à sec : un sillon en travers, au gué.
  const [fx, fy] = road.point(ford), fh = road.heading(ford);
  const terrain = new Terrain(spec, bakeHeights({
    ...spec,
    roads: [road],
    cut: 0.8,
    fill: 0.62,
    round: 1,
    reach: 60,
    trendScale: 30,
    blur: 1,
    reference: hills,
    base: (x, y, trend, near) => {
      const u = (x - fx) * Math.cos(fh) + (y - fy) * Math.sin(fh), v = -(x - fx) * Math.sin(fh) + (y - fy) * Math.cos(fh);
      const creek = -1.5 * Math.exp(-(((u + 6 * Math.sin(v / 28)) / 6.5) ** 2)) * smooth(130, 60, Math.abs(v)) * smooth(2, 12, near);
      return hills(x, y) + trend * smooth(200, 40, near) + creek + 1.1 * fbm(x / 26, y / 26, 2, 621) * smooth(2, 12, near) + 14 * smooth(760, 940, Math.abs(x)) + 14 * smooth(330, 520, Math.abs(y - 80));
    },
  }));
  const ground = new Ground({ terrain, roads: [road], bounds: box });

  // ── La forêt ──
  const creekAt = (x: number, y: number): boolean => {
    const u = (x - fx) * Math.cos(fh) + (y - fy) * Math.sin(fh), v = -(x - fx) * Math.sin(fh) + (y - fy) * Math.cos(fh);
    return Math.abs(u + 6 * Math.sin(v / 28)) < 6 && Math.abs(v) < 120;
  };
  const plants: Plant[] = scatter(ground, {
    box, spacing: 5.6, seed: 631, clear: 1.5, blocked: creekAt,
    pick: (x, y, rng) => {
      const kind = fbm(x / 170, y / 170, 2, 632), gap = fbm(x / 60 + 4, y / 60, 2, 633);
      const c = clearance(ground, x, y);
      // Dense dans les parcelles d'épicéas, plus clair sous les bouleaux ; des clairières.
      const dense = kind > 0 ? 0.62 : 0.36;
      const u = rng.next();
      if (gap > 0.34) return u < 0.05 ? { species: 'bush', scale: rng.range(0.4, 0.9) } : u < 0.1 ? { species: 'young', scale: rng.range(0.4, 0.8) } : null;
      if (u > dense * (c < 4 ? 0.55 : 1) * (c > 140 ? 0.6 : 1)) return null;
      const t = rng.next();
      if (c < 5 && t < 0.4) return { species: t < 0.25 ? 'young' : 'bush', scale: rng.range(0.45, 0.95) };
      if (kind > 0) return t < 0.82 ? { species: 'spruce', scale: rng.range(0.75, 1.3) } : { species: 'birch', scale: rng.range(0.8, 1.15) };
      return t < 0.46 ? { species: 'birch', scale: rng.range(0.85, 1.25) } : t < 0.76 ? { species: 'pine', scale: rng.range(0.85, 1.25) } : t < 0.9 ? { species: 'ash', scale: rng.range(0.7, 1.05) } : { species: 'spruce', scale: rng.range(0.6, 1) };
    },
  });
  const rocks: ForetMap['rocks'] = [];
  for (let k = 0; k < 240; k++) {
    const v = ((k * 0.618034) % 1) * 220 - 110, w = (((k * 0.414214) % 1) - 0.5) * 9;
    if (Math.abs(v) < 3.8) continue;
    const u = -6 * Math.sin(v / 28) + w;
    const x = fx + u * Math.cos(fh) - v * Math.sin(fh), y = fy + u * Math.sin(fh) + v * Math.cos(fh);
    const size = 0.16 + 0.5 * ((k * 0.7549) % 1) ** 2;
    rocks.push({ x, y, z: ground.height(x, y), size, yaw: k, kind: k % 3 });
  }
  for (let k = 0; k < 260; k++) {
    const s = 40 + ((k * 0.618034) % 1) * (L - 80), side = k % 2 ? 1 : -1;
    const a = road.widths(s, side as 1 | -1).platform + 0.4 + 9 * ((k * 0.7549) % 1);
    const p = road.point(s, side * a);
    if (clearance(ground, p[0], p[1]) < 0.35) continue;
    const size = 0.18 + 0.6 * ((k * 0.5437) % 1) ** 3;
    rocks.push({ x: p[0], y: p[1], z: ground.height(p[0], p[1]), size, yaw: k * 1.7, kind: k % 3 });
  }
  const posts = trunks(ground, plants, 14);
  for (const r of rocks) if (r.size > 0.42 && clearance(ground, r.x, r.y) < 8) posts.push({ at: [r.x, r.y, r.z], radius: r.size * 0.85, height: r.size });

  // ── Les grumes empilées, au bord ; les objets ──
  const logs: ForetMap['logs'] = [];
  const walls: Wall[] = [];
  for (const [s, off] of [[230, 8.2], [980, -8.4], [1710, 8.4], [2480, -8.2], [3210, 8.2], [L - 320, -8.4]] as const) {
    const p = road.point(s, off);
    const h = road.heading(s);
    if (clearance(ground, p[0], p[1]) < 1.2) continue;
    logs.push({ x: p[0], y: p[1], heading: h, l: 9 });
    const c = Math.cos(h) * 4.5, q = Math.sin(h) * 4.5;
    walls.push(wallThrough(ground, [[p[0] - c, p[1] - q], [p[0] + c, p[1] + q]], { kind: 'building', height: 1.7, thickness: 2 }));
  }
  {
    const p = road.point(16, -14);
    walls.push(blockWall(ground, { kind: 'truck', x: p[0], y: p[1], heading: road.heading(16) + 0.1, l: 13, w: 2.6, h: 4, seed: 1 }));
  }
  for (const s of [54, L - 124]) for (const d of [-4.2, 4.2]) {
    const p = road.point(s, d);
    posts.push(postAt(ground, p[0], p[1], 0.14, 4.4));
  }
  const props: Prop[] = [];
  for (const t of al.turns) {
    const inner = t.angle > 0 ? 1 : -1;
    if (t.radius < 36) for (const u of [-0.12, 0.12]) {
      const s = t.mid + u * (t.s1 - t.s0);
      const p = road.point(s, inner * (road.widths(s, inner).half + 0.55));
      props.push(propAt(ground, p[0], p[1], 0, 'tyre'));
    }
    if (t.radius < 45) {
      const s = t.mid;
      const p = road.point(s, -inner * (road.widths(s, -inner as 1 | -1).half + 1.1));
      props.push(propAt(ground, p[0], p[1], road.heading(s), 'board'));
    }
  }
  for (const [s, side] of [[46, 1], [46, -1], [L - 130, 1], [L - 130, -1]] as const) {
    const p = road.point(s, side * 3.2);
    props.push(propAt(ground, p[0], p[1], 0, 'barrel'));
  }

  const gates = [50, 720, 1380, 2050, 2700, 3350, L - 120].filter((s, i, a) => s < L - 100 && (i === 0 || s > a[i - 1]));
  const route = routeOf(road, { from: 30, to: L - 40, step: 3, gates });
  const spawns = [poseOn(ground, road, 36, 0), poseOn(ground, road, 30, 0), ...al.turns.filter((t) => t.name).map((t) => poseOn(ground, road, t.s1 + 12, 0)), poseOn(ground, road, ford - 60, 0), poseOn(ground, road, jumps[2].s - 110, 0)];
  return {
    ...finishMap('foret', ground, { bounds: { x0: box.x0 + 60, x1: box.x1 - 60, y0: box.y0 + 60, y1: box.y1 - 60 }, walls, posts, props, spawns, routes: [route], rescue: rescueOn(route) }),
    road, plants, rocks, jumps, ford, logs,
  };
}
