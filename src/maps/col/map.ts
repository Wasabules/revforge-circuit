// Le Col des Aiguières : une route de montagne ouverte, de la vallée au col. Six kilomètres, quatre cents mètres de montée, douze lacets :
// la forêt, le balcon taillé dans la falaise au-dessus du vide, les lacets d'en haut, l'alpage. Un bombement, des dévers, des affaissements,
// des bandes rugueuses avant les lacets, du gravier sur l'accotement, un fossé côté montagne.
import { align, Turtle } from '../kit/align.ts';
import { blockWall, finishMap, poseOn, propAt, rescueOn, routeOf, wallAlong, type Block, type BuiltMap } from '../kit/build.ts';
import { Ground } from '../kit/ground.ts';
import { Rng, clamp, fbm, hash2, noise2, plateau, ridged, smooth, spline } from '../kit/num.ts';
import { Road } from '../kit/road.ts';
import { scatter, trunks, clearance } from '../kit/scatter.ts';
import { Terrain, bakeHeights } from '../kit/terrain.ts';
import type { Plant } from '../scene/plants.ts';
import type { Prop, Wall } from '../types.ts';

export const COL = { x0: -960, x1: 1280, y0: -480, y1: 1760 };

/** Le tracé, morceau par morceau : longueurs, caps, rayons, pentes. */
function layout(): Turtle {
  const t = new Turtle(4);
  // La vallée.
  t.line(190, 0.015).to(26, 95, 0.03).line(90, 0.035).to(-10, 75, 0.04).line(60, 0.045).to(20, 65, 0.045).line(90, 0.05).to(-14, 60, 0.05).line(60, 0.055).to(8, 90, 0.06).line(120, 0.07).to(14, 100, 0.08).line(90, 0.085);
  // Les lacets de la forêt.
  t.to(176, 13, 0.055, { name: 'L1', ease: 12, dir: 1 }).line(80, 0.085).to(156, 60, 0.09).line(50, 0.092).to(180, 55, 0.09).line(90, 0.088);
  t.to(6, 12.5, 0.055, { name: 'L2', ease: 12, dir: -1 }).line(70, 0.09).to(28, 50, 0.095).line(55, 0.098).to(0, 52, 0.095).line(85, 0.092);
  t.to(176, 13, 0.055, { name: 'L3', ease: 12, dir: 1 }).line(85, 0.088).to(151, 48, 0.09).line(45, 0.092).to(178, 52, 0.09).line(95, 0.088);
  t.to(4, 12.5, 0.055, { name: 'L4', ease: 12, dir: -1 });
  // Le balcon.
  t.line(80, 0.08).to(34, 45, 0.075).line(30, 0.07).to(-30, 34, 0.065).line(28, 0.06).to(38, 27, 0.06, { name: 'Ravin' }).line(45, 0.06).to(-34, 40, 0.06).line(30, 0.065).to(16, 60, 0.07);
  t.line(70, 0.07).to(-28, 36, 0.06).line(22, 0.06).to(36, 25, 0.055, { name: 'Cascade' }).line(40, 0.06).to(-22, 50, 0.07).line(90, 0.075).to(12, 80, 0.08).line(95, 0.088);
  // Les lacets d'en haut.
  t.to(176, 14, 0.05, { name: 'L5', ease: 13, dir: 1 }).line(80, 0.095).to(152, 62, 0.1).line(55, 0.102).to(178, 55, 0.1).line(75, 0.098);
  t.to(6, 12.5, 0.055, { name: 'L6', ease: 12, dir: -1 }).line(90, 0.098).to(29, 60, 0.105).line(32, 0.108).to(2, 60, 0.105).line(80, 0.1);
  t.to(176, 13, 0.055, { name: 'L7', ease: 12, dir: 1 }).line(70, 0.1).to(153, 48, 0.105).line(50, 0.108).to(179, 52, 0.105).line(75, 0.1);
  t.to(5, 13, 0.055, { name: 'L8', ease: 12, dir: -1 }).line(80, 0.095).to(26, 60, 0.092).line(60, 0.09).to(0, 70, 0.088).line(70, 0.085);
  t.to(172, 14.5, 0.05, { name: 'L9', ease: 13, dir: 1 });
  // L'alpage.
  t.line(120, 0.085).to(142, 85, 0.085).line(100, 0.08).to(184, 78, 0.075).line(110, 0.095).to(136, 62, 0.07).line(130, 0.045).to(176, 90, 0.06).line(120, 0.09);
  t.to(22, 16, 0.05, { name: 'L10', ease: 14, dir: -1 }).line(130, 0.09).to(166, 15, 0.05, { name: 'L11', ease: 13, dir: 1 }).line(110, 0.095).to(128, 70, 0.085).line(80, 0.07);
  t.to(30, 18, 0.05, { name: 'L12', ease: 15, dir: -1 }).line(110, 0.06).to(62, 80, 0.035).line(190, 0.01);
  return t;
}

/** La montagne : son versant sud, la vallée et son torrent, les crêtes de part et d'autre du col. */
const FACE = spline([[-520, 150], [-330, 62], [-190, 4], [-120, -9], [-60, -4], [20, 4], [110, 34], [200, 92], [330, 168], [420, 222], [520, 262], [640, 318], [760, 372], [900, 396], [1050, 428], [1200, 455], [1330, 478], [1460, 492], [1560, 480], [1760, 420]]);
/** L'ordonnée de la route au balcon, par x : elle n'y revient jamais en arrière. */
const LEDGE = spline([[234, 445], [263, 440], [297, 418], [323, 404], [353, 404], [391, 415], [430, 426], [459, 426], [495, 408], [523, 415], [555, 439], [592, 452], [639, 437], [704, 411], [743, 403], [792, 413], [850, 425]]);
export function mountain(x: number, y: number): number {
  const z = FACE(y);
  const up = smooth(60, 700, y);
  // Des contreforts et des ravins dans le versant.
  const spurs = 20 * up * Math.sin(x / 118 + 0.7 * Math.sin(y / 210)) + 14 * fbm(x / 150, y / 150, 3, 61);
  // Les sommets : à l'ouest et à l'est du col, plus haut que lui.
  const west = Math.exp(-(((x + 520) / 330) ** 2) - ((y - 1330) / 430) ** 2), east = Math.exp(-(((x - 1090) / 360) ** 2) - ((y - 1240) / 480) ** 2);
  const crag = ridged(x / 330 + 2, y / 330, 5, 71);
  const peaks = west * (130 + 250 * crag) + east * (110 + 270 * crag);
  // Sous le balcon, le vide : le versant se dérobe.
  const gulf = -50 * smooth(252, 312, x) * smooth(850, 790, x) * smooth(200, 262, y) * smooth(5, 38, LEDGE(x) - y);
  const wild = smooth(-190, -420, y) * 60 * fbm(x / 240, y / 240, 3, 81);
  return z + spurs + peaks + gulf + wild;
}

/** Le balcon : des talus bien plus raides, au-dessus comme au-dessous. */
const BALCONY = (x: number, y: number): number => smooth(225, 290, x) * smooth(880, 810, x) * smooth(230, 290, y) * smooth(520, 470, y);

export interface ColMap extends BuiltMap {
  road: Road;
  plants: Plant[];
  /** Les rochers posés. */
  rocks: { x: number; y: number; z: number; size: number; yaw: number; kind: number }[];
  blocks: Block[];
  /** Les lacets : abscisses. */
  hairpins: { name: string; s0: number; mid: number; s1: number; side: 1 | -1 }[];
  /** Par nœud : de quel côté est la montagne (1 à gauche, −1 à droite), en douceur. */
  uphill: Float32Array;
  zones: { forest: number; balcony: number; upper: number; alp: number; top: number };
  guards: { side: 1 | -1; s0: number; s1: number; kind: 'muret' | 'rail' }[];
}

export function buildCol(): ColMap {
  const turtle = layout();
  const al = align(turtle.pieces, { closed: false, start: [-716, 12, 4], step: 1 });
  const L = al.length;
  const base = turtle.profile(al, 2, 9);
  const turn = Object.fromEntries(al.turns.filter((t) => t.name).map((t) => [t.name, t]));
  const hairpins = al.turns.filter((t) => /^L\d/.test(t.name)).map((t) => ({ name: t.name, s0: t.s0, mid: t.mid, s1: t.s1, side: (t.angle > 0 ? 1 : -1) as 1 | -1 }));
  const zones = { forest: turn.L1.s0 - 90, balcony: turn.L4.s1 + 60, upper: turn.L5.s0 - 60, alp: turn.L9.s1, top: L - 190 };

  // La chaussée a vécu : des ondulations longues partout, quelques affaissements côté vide, plus de rudesse dans les lacets.
  const sags: [number, number, number][] = [[620, 0.05, 1], [1105, 0.045, -1], [1430, 0.05, 1], [2110, 0.04, -1], [2470, 0.05, -1], [2760, 0.045, -1], [3240, 0.05, 1], [3560, 0.045, -1], [3905, 0.05, 1], [4480, 0.05, 1], [4840, 0.046, -1], [5350, 0.05, 1]];
  const rough = (s: number): number => 0.011 * noise2(s / 11, 3.3, 5) + 0.006 * noise2(s / 4.6, 7.1, 6) + 0.02 * noise2(s / 34, 1.7, 7);
  const bend = (s: number): number => al.curvature[clamp(Math.round(s / al.ds), 0, al.n - 1)];
  const wide = (s: number, side: 1 | -1): number => 3.25 + 0.95 * smooth(0.025, 0.07, side * bend(s)) + 0.35 * smooth(0.03, 0.07, -side * bend(s));

  // De quel côté monte le versant.
  const uphill = new Float32Array(al.n);
  for (let i = 0; i < al.n; i++) {
    const nx = -Math.sin(al.heading[i]), ny = Math.cos(al.heading[i]);
    const e = 14;
    uphill[i] = clamp((FACE(al.y[i] + ny * e) - FACE(al.y[i] - ny * e) + 0.2 * nx) / (2 * e) / 0.32, -1, 1);
  }
  const up = (s: number): number => uphill[clamp(Math.round(s / al.ds), 0, al.n - 1)];
  const nearHairpin = (s: number): number => hairpins.reduce((m, h) => Math.max(m, plateau(s, h.s0 - 6, h.s1 + 6, 10)), 0);
  const ditch = (side: 1 | -1) => (s: number): number => (s < 60 || s > L - 260 ? 0 : 0.34 * smooth(0.25, 0.75, side * up(s)) * (1 - nearHairpin(s)));

  const rumble: [number, number][] = [];
  for (const h of hairpins) {
    for (const d of [74, 56, 40]) rumble.push([h.s0 - d, h.s0 - d + 4]);
    for (const d of [36, 52, 70]) rumble.push([h.s1 + d, h.s1 + d + 4]);
  }
  const road = new Road({
    name: 'route',
    align: al,
    z: (s) => base(s) + rough(s) - sags.reduce((z, [at, d]) => z + d * Math.exp(-(((s - at) / 3.4) ** 2)), 0),
    bank: (s) => -0.052 * Math.tanh(bend(s) * 46) + 0.003 * noise2(s / 8.5, 11, 9) + sags.reduce((z, [at, , side]) => z + side * 0.012 * Math.exp(-(((s - at) / 4) ** 2)), 0),
    crown: (s) => 0.024 * (1 - smooth(0.004, 0.02, Math.abs(bend(s)))),
    left: (s) => wide(s, 1),
    right: (s) => wide(s, -1),
    shoulder: { left: () => 0.75, right: () => 0.75, surface: 'gravel', look: 'dirt' },
    verge: 2.6,
    blend: 5,
    vergeSurface: 'grass',
    vergeLook: 'grass',
    rumble,
    ditch: { left: ditch(1), right: ditch(-1) },
    endFade: 14,
  });
  // Deux petites routes plates : l'aire de départ dans la vallée, et le terre-plein du col, sur l'axe de la route.

  const box = COL, cell = 4;
  const nx = Math.round((box.x1 - box.x0) / cell) + 1, ny = Math.round((box.y1 - box.y0) / cell) + 1;
  const spec = { x0: box.x0, y0: box.y0, nx, ny, cell };
  const terrain = new Terrain(spec, bakeHeights({
    ...spec,
    roads: [road],
    cut: (x, y) => 1.05 + 0.75 * BALCONY(x, y),
    fill: (x, y) => 0.78 + 1.3 * BALCONY(x, y),
    round: 1.6,
    reach: 70,
    trendScale: 34,
    blur: 1,
    reference: mountain,
    base: (x, y, trend, near) => {
      const r = 9 * fbm(x / 42, y / 42, 3, 91) * smooth(4, 40, near) + 2.2 * fbm(x / 15, y / 15, 2, 92) * smooth(3, 14, near);
      return mountain(x, y) + trend * smooth(460, 130, near) + r;
    },
  }));
  const ground = new Ground({
    terrain,
    roads: [road],
    bounds: box,
    base: (_x, _y, _z, slope) => (slope > 0.95 ? 'gravel' : 'grass'),
  });

  // ── Les protections : murets au balcon et au dos des lacets, rails dans la forêt et les lacets d'en haut, rien dans l'alpage ──
  const guards: ColMap['guards'] = [];
  const voidSide = (s: number): 1 | -1 => (up(s) > 0 ? -1 : 1);
  const add = (s0: number, s1: number, kind: 'muret' | 'rail'): void => {
    // On coupe où le vide change de côté.
    let a = s0;
    let side = voidSide(s0);
    for (let s = s0; s <= s1; s += 2) {
      const now = voidSide(s);
      if (now !== side || s + 2 > s1) {
        if (s - a > 12) guards.push({ side, s0: a, s1: s, kind });
        a = s;
        side = now;
      }
    }
  };
  for (let k = 0; k < hairpins.length; k++) {
    const h = hairpins[k];
    // Le dos du lacet : l'extérieur du virage.
    guards.push({ side: -h.side as 1 | -1, s0: h.s0 - 8, s1: h.s1 + 8, kind: h.mid < zones.alp ? 'muret' : 'rail' });
  }
  const between = (a: string, b: string): [number, number] => [turn[a].s1 + 12, turn[b].s0 - 12];
  add(zones.forest - 260, turn.L1.s0 - 12, 'rail');
  for (const [a, b] of [['L1', 'L2'], ['L2', 'L3'], ['L3', 'L4']]) add(...between(a, b), 'rail');
  add(turn.L4.s1 + 12, turn.L5.s0 - 12, 'muret');
  for (const [a, b] of [['L5', 'L6'], ['L6', 'L7'], ['L7', 'L8'], ['L8', 'L9']]) add(...between(a, b), 'rail');
  add(turn.L9.s1 + 12, turn.L9.s1 + 190, 'rail');
  add(turn.L11.s1 + 12, turn.L11.s1 + 120, 'rail');
  const walls: Wall[] = guards.map((g) =>
    wallAlong(ground, { road, side: g.side, s0: g.s0, s1: g.s1, offset: (s) => road.widths(s, g.side).half + 1.15, kind: g.kind === 'muret' ? 'concrete' : 'rail', height: g.kind === 'muret' ? 0.8 : 0.75, thickness: g.kind === 'muret' ? 0.42 : 0.14, step: 3 }),
  );
  // La falaise, côté montagne : où le terrain se dresse juste derrière le fossé, une paroi arrête la voiture.
  for (const side of [1, -1] as const) {
    let from = -1;
    for (let s = 60; s < L - 60; s += 3) {
      const w = road.widths(s, side);
      const a = road.point(s, side * (w.platform + 1)), b = road.point(s, side * (w.platform + 4));
      const steep = (ground.height(b[0], b[1]) - ground.height(a[0], a[1])) / 3 > 0.8;
      if (steep && from < 0) from = s;
      if ((!steep || s + 3 >= L - 60) && from >= 0) {
        if (s - from > 9) walls.push(wallAlong(ground, { road, side, s0: from, s1: s, offset: (t) => road.widths(t, side).platform + 1.3, kind: 'rock', height: 2.2, thickness: 0.6, step: 3 }));
        from = -1;
      }
    }
  }

  // ── Le hameau, les chalets, le refuge ──
  const blocks: Block[] = [];
  {
    const v = new Rng(12);
    const p0 = road.point(20, 0);
    blocks.push({ kind: 'church', x: p0[0] + 36, y: p0[1] + 46, heading: 0.4, l: 26, w: 10, h: 12, seed: 1 });
    for (let k = 0; k < 40 && blocks.length < 14; k++) {
      const x = p0[0] + v.range(-70, 210), y = p0[1] + v.range(-70, 84);
      const a = v.range(-0.4, 0.4) + (v.next() < 0.5 ? 0 : 1.57);
      const b: Block = { kind: 'house', x, y, heading: a, l: v.range(9, 14), w: v.range(7, 9), h: v.pick([3.4, 5.6]), seed: k + 2 };
      if (clearance(ground, x, y) < 8.5 || blocks.some((o) => Math.hypot(o.x - x, o.y - y) < (o.kind === 'church' ? 26 : 18))) continue;
      blocks.push(b);
    }
    for (const [s, off] of [[zones.alp + 260, 46], [zones.alp + 420, -54], [zones.alp + 640, 60], [zones.alp + 900, -44], [L - 520, 70]] as const) {
      const p = road.point(s, off);
      if (clearance(ground, p[0], p[1]) < 10) continue;
      blocks.push({ kind: 'chalet', x: p[0], y: p[1], heading: v.range(0, 3.1), l: v.range(8, 12), w: 6.5, h: 2.9, seed: Math.round(s) });
    }
    const r = road.point(L - 70, 26);
    blocks.push({ kind: 'refuge', x: r[0], y: r[1], heading: road.heading(L - 70) + 0.1, l: 20, w: 10, h: 5.8, seed: 5 });
    for (const b of blocks) walls.push(blockWall(ground, b));
  }

  // ── Le couvert : forêt de sapins, puis mélèzes, puis l'alpage et ses rochers ──
  const steepAt = (x: number, y: number): number => {
    terrain.at(x, y);
    return Math.hypot(terrain.f[1], terrain.f[2]);
  };
  const plants: Plant[] = scatter(ground, {
    box, spacing: 7.4, seed: 171, clear: 2.4, blocked: (x, y) => blocks.some((b) => Math.hypot(b.x - x, b.y - y) < 0.6 * b.l + 3),
    pick: (x, y, rng) => {
      terrain.at(x, y);
      const z = terrain.f[0], slope = Math.hypot(terrain.f[1], terrain.f[2]);
      if (slope > 1.05) return null;
      const n = fbm(x / 130, y / 130, 3, 181);
      // La lisière : la forêt s'arrête vers 330 m, effilochée.
      const tree = smooth(395, 255, z + 70 * n);
      const open = smooth(0.12, 0.4, fbm(x / 85 + 5, y / 85, 2, 182)) * 0.75;
      const valley = y < -40 && z < 26 ? 0.2 : 1;
      const c = clearance(ground, x, y);
      const room = smooth(2, 9, c);
      const p = 0.62 * tree * (1 - open) * valley * (0.3 + 0.7 * room);
      const u = rng.next();
      if (u > p) return z < 430 && u > 0.985 && slope < 0.8 ? { species: 'bush', scale: rng.range(0.4, 0.8) } : null;
      const t = rng.next();
      const high = smooth(140, 300, z);
      if (z < 40 && t < 0.4) return { species: t < 0.16 ? 'ash' : t < 0.3 ? 'birch' : 'bush', scale: rng.range(0.7, 1.1) };
      if (t < 0.12) return { species: 'young', scale: rng.range(0.5, 0.9) };
      return t < 0.12 + 0.6 * high ? { species: 'larch', scale: rng.range(0.62, 1.12) * (1 - 0.3 * high) } : { species: 'spruce', scale: rng.range(0.6, 1.2) * (1 - 0.3 * high) };
    },
  });
  const rocks: ColMap['rocks'] = [];
  for (let k = 0; k < 9000; k++) {
    const x = box.x0 + hash2(k, 1, 201) * (box.x1 - box.x0), y = box.y0 + hash2(k, 2, 201) * (box.y1 - box.y0);
    terrain.at(x, y);
    const z = terrain.f[0];
    const here = 0.05 + 0.5 * smooth(230, 430, z) + 0.45 * smooth(0.6, 1, steepAt(x, y)) * smooth(0, 60, z);
    const clump = smooth(-0.05, 0.4, fbm(x / 48, y / 48, 2, 211));
    if (hash2(k, 3, 201) > here * clump) continue;
    if (clearance(ground, x, y) < 1.6) continue;
    const big = hash2(k, 4, 201);
    rocks.push({ x, y, z: ground.height(x, y), size: 0.25 + 0.9 * big * big + (big > 0.965 ? 1.8 * hash2(k, 5, 201) : 0), yaw: hash2(k, 6, 201) * 6.283, kind: Math.floor(hash2(k, 7, 201) * 3) });
  }
  const posts = trunks(ground, plants, 26);
  for (const r of rocks) if (r.size > 0.55 && clearance(ground, r.x, r.y) < 22) posts.push({ at: [r.x, r.y, r.z], radius: r.size * 0.8, height: r.size });

  const props: Prop[] = [];
  // Un chantier : quelques cônes au bord d'un affaissement.
  for (let k = 0; k < 7; k++) {
    const s = 2452 + k * 5;
    const side = voidSide(s);
    const [x, y] = road.point(s, side * 2.75);
    props.push(propAt(ground, x, y, 0, 'cone'));
  }
  for (const s of [2444, 2494]) {
    const [x, y] = road.point(s, voidSide(s) * 2.9);
    props.push(propAt(ground, x, y, road.heading(s), 'board'));
  }

  const gates = [60, ...hairpins.filter((_, i) => i % 2 === 1).map((h) => h.s1 + 30), zones.upper - 400, zones.alp + 200].sort((a, b) => a - b);
  const route = routeOf(road, { from: 36, to: L - 90, step: 3, gates: [...gates, L - 110] });
  const down = routeOf(road, { from: 36, to: L - 90, step: 3, reverse: true, gates: [L - 130, ...[...gates].reverse().slice(0, -1), 60] });
  return {
    ...finishMap('col', ground, {
      bounds: { x0: box.x0 + 80, x1: box.x1 - 80, y0: box.y0 + 80, y1: box.y1 - 80 },
      walls, posts, props,
      spawns: [poseOn(ground, road, 54, -1.5), poseOn(ground, road, 44, 1.5), poseOn(ground, road, zones.balcony + 60, -1.5), poseOn(ground, road, zones.upper, -1.5), poseOn(ground, road, zones.alp + 60, -1.5), poseOn(ground, road, L - 110, 1.5, true)],
      routes: [route, down],
      rescue: rescueOn(route),
    }),
    road, plants, rocks, blocks, hairpins, uphill, zones, guards,
  };
}
