// Le Lac de Givre : deux kilomètres et demi de piste déneigée sur un lac gelé, et une échappée sur la berge. La lame a laissé de la neige tassée, un
// bourrelet de chaque côté, et par endroits la glace nue ; les roues ont poli la trajectoire. Un cercle de glisse, au milieu.
import type { GroundName } from '#revforge';
import { align, cornersToPieces, type Corner } from '../kit/align.ts';
import { areaDistance, type AreaSpec } from '../kit/areas.ts';
import { blockWall, finishMap, poseOn, postAt, propAt, rescueOn, routeOf, wallThrough, type Block, type BuiltMap } from '../kit/build.ts';
import { Ground } from '../kit/ground.ts';
import { Rng, fbm, hash2, noise2, smooth, spline } from '../kit/num.ts';
import { Road, blurTable, type KerbSpec } from '../kit/road.ts';
import { clearance, scatter, trunks } from '../kit/scatter.ts';
import { Terrain, bakeHeights } from '../kit/terrain.ts';
import type { Plant } from '../scene/plants.ts';
import type { GroundSample, Prop, Wall } from '../types.ts';
import { iceAt, lakeAt, polish, type Sheet } from './ice.ts';

export const LAC = { x0: -736, x1: 736, y0: -480, y1: 544 };

/**
 * L'adhérence, en part de l'enrobé sec (μ 1,04). Svendenius (Lund, 2007, mesures du VTI à Arjeplog, 2006) : pneu d'hiver sur neige, μ 0,40 ; clouté,
 * 0,51 ; pneu d'hiver sur glace, 0,08 à 0,10 ; clouté, 0,16. Wong (tableau 1.1) : neige dure, 0,2 ; glace, 0,1. Ici des pneus d'hiver à petits clous
 * (supposé) : la neige tassée à 0,38, la damée, striée, à 0,40 (supposé : les stries retiennent), le poli des roues à 0,25 (supposé, entre les deux) et la glace noire à 0,125.
 */
export const GRIP = { packed: 0.38, groomed: 0.4, polished: 0.25, black: 0.125, powder: 0.33 } as const;
/**
 * Le sol que la physique connaît le mieux : le gravier (roulement 0,03 : la neige tassée) pour la piste, qui ne fait pas crier un pneu comme le ferait
 * l'enrobé glissant (mesuré : 102 dB à 1 m de la roue en dérive, contre 77) ; l'herbe (0,10) pour la poudreuse, le bac (0,30) pour le bourrelet.
 * `grip` rapporte l'adhérence voulue à celle de ces sols (0,7 ; 0,45 ; 0,6 : core/src/vehicle.cpp).
 */
const ON: Record<'track' | 'powder' | 'berm', { surface: GroundName; share: number }> = { track: { surface: 'gravel', share: 0.7 }, powder: { surface: 'grass', share: 0.45 }, berm: { surface: 'gravelTrap', share: 0.6 } };
/** Le bourrelet : sa largeur, et ce que le pneu y trouve encore (0,6 : supposé, une neige que la lame a serrée). */
export const BERM = 2.8;
/** Sous ce recul du bord (m), le pied du bourrelet : de la neige molle, pas encore le tas. */
const BERM_FOOT = 0.45;

const CORNERS: readonly Corner[] = [
  [300, -150, 84, 40, 'Grande Courbe'],
  [238, 36, 62, 30, 'Contre-Appel'],
  [346, 140, 44, 24, 'La Rampe'],
  [268, 240, 46, 22, 'Les Sapins'],
  [112, 268, 34, 18, 'La Combe'],
  [22, 208, 30, 16, 'Le Creux'],
  [-70, 282, 34, 18, 'La Souche'],
  [-180, 226, 36, 18, 'La Cale'],
  [-168, 86, 50, 22, 'Le Retour'],
  [-310, 36, 15, 9, 'Épingle des Cabanes'],
  [-190, -24, 60, 26, 'Les Barques'],
  [-56, 34, 62, 28, 'Le Miroir'],
  [92, -44, 19, 11, 'Le Crochet'],
  [-316, -62, 34, 14, 'Le Ponton'],
  [-316, -150, 34, 14, 'La Boucle'],
];

/** Le cercle de glisse : son centre, le rayon de son axe, sa demi-largeur. */
export const RING = { x: 150, y: -56, r: 33, half: 9 } as const;
/** Les passages dégagés entre la piste et le cercle : de la neige tassée, sans bourrelet. */
export const LINKS: AreaSpec = {
  surface: 'gravel', look: 'concrete',
  shapes: [{ kind: 'rect', x: 228, y: -56, hx: 40, hy: 8, r: 3 }, { kind: 'rect', x: 76, y: -38, hx: 42, hy: 7, r: 3 }],
};
/** Les glaces nues, en plus de celles que le vent a balayées. */
export const SHEETS: readonly Sheet[] = [
  // Le Miroir, Le Crochet, le cercle, la Grande Courbe à sa sortie ; et pas de glace au départ.
  { x: -62, y: 16, r: 46, k: 1.25 }, { x: 18, y: -18, r: 30, k: 0.55 }, { x: RING.x, y: RING.y, r: 50, k: 1.9 }, { x: 262, y: -78, r: 34, k: 0.42 }, { x: -276, y: 40, r: 30, k: 0.35 },
  { x: -120, y: -150, r: 70, k: -1 }, { x: -20, y: -150, r: 60, k: -0.5 },
];

/** Le pays : la rive, une terrasse boisée au nord, des collines. */
export function land(x: number, y: number): number {
  const l = -lakeAt(x, y);
  if (l < -30) return 0;
  const up = Math.max(0, l - 4);
  const bank = 1.5 * smooth(-3, 12, l) + 0.06 * up;
  const hills = smooth(40, 260, l) * (26 + 22 * fbm(x / 260 + 3, y / 260, 3, 701));
  return bank + hills + 1.6 * smooth(6, 40, l) * fbm(x / 48, y / 48, 2, 702);
}
/** Les congères du lac : de longues lames que le vent a couchées, loin de la piste. */
const drifts = (x: number, y: number, near: number): number => smooth(6, 26, near) * smooth(-6, 22, lakeAt(x, y)) * (0.34 * smooth(0.05, 0.5, noise2(x / 34 + 0.3 * noise2(x / 60, y / 60, 711), y / 13, 712)) + 0.1 * fbm(x / 24, y / 24, 2, 713));

export interface LacMap extends BuiltMap {
  road: Road;
  ring: Road;
  plants: Plant[];
  rocks: { x: number; y: number; z: number; size: number; yaw: number; kind: number }[];
  /** Les mottes de neige. */
  clods: { x: number; y: number; z: number; size: number; yaw: number; kind: number }[];
  huts: Block[];
  boats: Block[];
  tents: Block[];
  /** Les rangs de bottes de paille : des murs mous. */
  bales: Wall[];
  /** Par nœud de la piste : la trajectoire (écart à l'axe) et le poli (0 à 1). */
  line: Float64Array;
  gum: Float64Array;
  turn: Record<string, { s0: number; mid: number; s1: number }>;
  /** La part de glace vive, par mailles de `ICE_CELL` sur toute la carte : la physique la lit, le décor la montre. */
  ice: Float32Array;
}

/** La maille du champ de glace (m), et sa taille. */
export const ICE_CELL = 2.5;
export const ICE_NX = Math.round((LAC.x1 - LAC.x0) / ICE_CELL), ICE_NY = Math.round((LAC.y1 - LAC.y0) / ICE_CELL);

/** La trajectoire et le poli du cercle : partout. */
const RING_GUM = 0.6;

export function buildLac(): LacMap {
  const c = cornersToPieces(CORNERS, { closed: true, start: 330 });
  const al = align(c.pieces, { closed: true, start: c.start, step: 1 });
  const L = al.length, n = al.n;
  const turn = Object.fromEntries(al.turns.map((t) => [t.name, t]));
  const at = (s: number): number => ((Math.round(s / al.ds) % n) + n) % n;
  // La part de berge de la piste, du pied de la rampe à son retour.
  const ashore0 = turn['La Rampe'].s0 - 4, ashore1 = turn['Le Retour'].s0 + 8;
  const shore = (s: number): number => smooth(ashore0 - 30, ashore0 + 30, s) * (1 - smooth(ashore1 - 40, ashore1 + 10, s));

  const bends = blurTable(Float64Array.from(al.curvature), 14, true), wide = blurTable(Float64Array.from(al.curvature), 46, true);
  const line = Float64Array.from({ length: n }, (_, i) => 3.1 * Math.tanh(bends[i] * 42) - 2.2 * Math.tanh(wide[i] * 60));
  // Le poli : là où l'on freine, où l'on tourne, où l'on relance.
  const gum = blurTable(Float64Array.from({ length: n }, (_, i) => {
    let m = 0.1;
    for (const t of al.turns) for (const k of [0, L]) m = Math.max(m, smooth(t.s0 - 60, t.s0 - 18, i * al.ds - k) * (1 - smooth(t.s1 - 4, t.s1 + 34, i * al.ds - k)) * (t.radius < 40 ? 0.85 : 0.65));
    // La terre de la berge tient la neige : moins de glace.
    return m * (1 - 0.6 * shore(i * al.ds));
  }), 5, true);

  const heights = spline([[0, 0], [ashore0 - 60, 0], [ashore0 - 22, 0], [ashore0 + 6, 0.9], [720, 2.4], [766, 4.6], [838, 8], [920, 10.6], [996, 10], [1060, 7.4], [1099, 6.4], [1150, 8], [1212, 11], [1270, 10.6], [1330, 7.6], [1368, 4.4], [1394, 2], [ashore1 - 6, 0.5], [ashore1 + 20, 0], [ashore1 + 70, 0], [L - 40, 0]], L);
  const lakeLevel = Float64Array.from({ length: n }, (_, i) => heights(i * al.ds) * shore(i * al.ds));
  const z0 = blurTable(lakeLevel, 5, true);
  // Le lac travaille : deux bourrelets de glace soudés en travers, et les ondulations longues de la neige tassée.
  const ridges = [206, 2180];
  const rough = (s: number): number => 0.005 * noise2(s / 8.3, 2.1, 721) + 0.011 * noise2(s / 29, 4.4, 722) + 0.012 * shore(s) * noise2(s / 6.1, 7.7, 723);
  const half = (s: number): number => 5.6 - 1.5 * shore(s) + 0.9 * smooth(0.02, 0.05, Math.abs(bends[at(s)])) + 0.22 * noise2(s / 41, 1.5, 724);

  // Les bourrelets : des tas inégaux, bout à bout, qui s'ouvrent devant les passages du cercle.
  const openAt = (side: 1 | -1): [number, number][] => {
    const gaps: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const s = i * al.ds;
      const nx = -Math.sin(al.heading[i]), ny = Math.cos(al.heading[i]);
      const a = half(s) + 1.4;
      if (areaDistance(LINKS, al.x[i] + nx * side * a, al.y[i] + ny * side * a) > -1) continue;
      const last = gaps[gaps.length - 1];
      if (last && s - last[1] < 4) last[1] = s;
      else gaps.push([s, s]);
    }
    return gaps;
  };
  const berms = (side: 1 | -1, length: number, gaps: readonly (readonly [number, number])[], seed: number, high: number): KerbSpec[] => {
    const out: KerbSpec[] = [];
    let k = 0;
    for (let s = 0; s < length; k++) {
      const l = Math.min(length - s, 9 + 13 * hash2(k, side, seed));
      let a = s - 4.5, b = s + l + 4.5;
      for (const [g0, g1] of gaps) {
        if (s < g1 + 5 && s + l > g0 - 5) {
          if (s < g0) b = Math.min(b, g0);
          else a = Math.max(a, g1);
        }
      }
      if (b - a > 8.5 && !gaps.some(([g0, g1]) => a > g0 - 1 && b < g1 + 1)) out.push({ side, s0: a, s1: b, height: high * (0.72 + 0.62 * hash2(k, side, seed + 1)) });
      s += l;
    }
    return out;
  };
  const road = new Road({
    name: 'piste',
    align: al,
    z: (s) => z0[at(s)] + rough(s) + ridges.reduce((h, r) => h + 0.06 * Math.exp(-(((s - r) / 1.5) ** 2)), 0),
    bank: (s) => -0.028 * shore(s) * Math.tanh(bends[at(s)] * 40) + 0.004 * noise2(s / 9, 3.1, 725),
    left: half,
    right: (s) => half(s + 1000),
    kerbs: [...berms(1, L, openAt(1), 731, 0.4), ...berms(-1, L, openAt(-1), 733, 0.4)],
    kerbWidth: BERM,
    surface: 'gravel',
    look: 'concrete',
    vergeLook: 'concrete',
    verge: 1.6,
    blend: 7,
  });
  // Le cercle : un anneau ; son bourrelet extérieur s'ouvre aux deux passages (à l'est, à l'ouest).
  const circle = (): ReturnType<typeof align> => {
    const m = Math.round(2 * Math.PI * RING.r), o = { closed: true, length: 2 * Math.PI * RING.r, ds: (2 * Math.PI * RING.r) / m, n: m, x: new Float64Array(m), y: new Float64Array(m), heading: new Float64Array(m), curvature: new Float64Array(m).fill(1 / RING.r), turns: [], straights: [] };
    for (let i = 0; i < m; i++) {
      const t = (2 * Math.PI * i) / m;
      o.x[i] = RING.x + RING.r * Math.cos(t);
      o.y[i] = RING.y + RING.r * Math.sin(t);
      o.heading[i] = t + Math.PI / 2;
    }
    return o;
  };
  const cl = circle();
  const ringGaps: [number, number][] = [];
  for (let i = 0; i < cl.n; i++) {
    const t = (2 * Math.PI * i) / cl.n, a = RING.r + RING.half + 1.4;
    if (areaDistance(LINKS, RING.x + a * Math.cos(t), RING.y + a * Math.sin(t)) > -1) continue;
    const s = i * cl.ds, last = ringGaps[ringGaps.length - 1];
    if (last && s - last[1] < 4) last[1] = s;
    else ringGaps.push([s, s]);
  }
  // Le passage de l'est est à cheval sur le départ de l'abscisse : un seul trou, dit deux fois.
  const outer = ringGaps.flatMap((g): [number, number][] => [g, [g[0] + cl.length, g[1] + cl.length], [g[0] - cl.length, g[1] - cl.length]]);
  const ring = new Road({
    name: 'cercle',
    align: cl,
    z: () => 0,
    left: () => RING.half,
    right: () => RING.half,
    kerbs: [...berms(1, cl.length, [], 741, 0.34), ...berms(-1, cl.length, outer, 743, 0.4)],
    kerbWidth: BERM,
    surface: 'gravel',
    look: 'concrete',
    vergeLook: 'concrete',
    verge: 1,
    blend: 5,
  });

  const box = LAC, cell = 4;
  const nx = Math.round((box.x1 - box.x0) / cell) + 1, ny = Math.round((box.y1 - box.y0) / cell) + 1;
  const spec = { x0: box.x0, y0: box.y0, nx, ny, cell };
  const terrain = new Terrain(spec, bakeHeights({
    ...spec,
    roads: [road, ring],
    cut: 0.62,
    fill: 0.5,
    round: 1.2,
    reach: 60,
    trendScale: 34,
    blur: 1,
    reference: land,
    base: (x, y, trend, near) => land(x, y) + trend * smooth(120, 14, near) * smooth(10, -10, lakeAt(x, y)) + drifts(x, y, Math.min(near, Math.max(0, areaDistance(LINKS, x, y)))) + 0.7 * fbm(x / 21, y / 21, 2, 751) * smooth(3, 14, near) * smooth(0, -16, lakeAt(x, y)),
  }));
  const model = new Ground({ terrain, roads: [road, ring], bounds: box });

  // ── Le sol : la hauteur du modèle, la neige et la glace par-dessus ──
  const lerp = (t: Float64Array, u: number): number => {
    const i = Math.floor(u), k = u - i;
    const a = ((i % n) + n) % n;
    return t[a] + k * (t[a + 1 === n ? 0 : a + 1] - t[a]);
  };
  // Le champ de glace, cuit une fois : ses bords sont ceux de l'image.
  const ice = new Float32Array(ICE_NX * ICE_NY);
  for (let j = 0; j < ICE_NY; j++) for (let i = 0; i < ICE_NX; i++) ice[j * ICE_NX + i] = iceAt(box.x0 + (i + 0.5) * ICE_CELL, box.y0 + (j + 0.5) * ICE_CELL, SHEETS);
  const iceHere = (x: number, y: number): number => {
    let u = (x - box.x0) / ICE_CELL - 0.5, v = (y - box.y0) / ICE_CELL - 0.5;
    u = u < 0 ? 0 : u > ICE_NX - 1.001 ? ICE_NX - 1.001 : u;
    v = v < 0 ? 0 : v > ICE_NY - 1.001 ? ICE_NY - 1.001 : v;
    const i = u | 0, j = v | 0, p = u - i, q = v - j, o = j * ICE_NX + i;
    return (1 - q) * ((1 - p) * ice[o] + p * ice[o + 1]) + q * ((1 - p) * ice[o + ICE_NX] + p * ice[o + ICE_NX + 1]);
  };
  const trackGrip = (x: number, y: number, u: number, d: number): number => {
    const snow = GRIP.packed + (GRIP.groomed - GRIP.packed) * lerp(ashore, u);
    const p = polish(lerp(gum, u), d - lerp(line, u));
    const worn = snow + (GRIP.polished - snow) * p;
    return worn + (GRIP.black - worn) * iceHere(x, y);
  };
  const ashore = Float64Array.from({ length: n }, (_, i) => shore(i * al.ds));
  const ground = (x: number, y: number, out: GroundSample): GroundSample => {
    model.sample(x, y, out);
    const k = model.lastRoad, u = model.last[0], d = model.last[1];
    const a = d < 0 ? -d : d;
    out.snow = 1;
    out.ice = 0;
    if (out.surface === 'kerb') {
      const r = model.roads[k];
      if (a - r.f[8] < BERM_FOOT) {
        out.surface = ON.powder.surface;
        out.grip = GRIP.powder / ON.powder.share;
      } else {
        out.surface = ON.berm.surface;
        out.grip = 1;
      }
      return out;
    }
    if (out.surface === 'gravel') {
      const mu = k === 0 ? trackGrip(x, y, u, d) : mixIce(GRIP.packed + (GRIP.polished - GRIP.packed) * RING_GUM, iceHere(x, y));
      out.grip = mu / ON.track.share;
      // Le poli des roues est déjà un peu de la glace.
      out.ice = mu >= GRIP.packed ? 0 : (GRIP.packed - mu) / (GRIP.packed - GRIP.black);
      return out;
    }
    // Hors de la piste : un passage dégagé, une glace que le vent a balayée, ou la poudreuse.
    const bare = iceHere(x, y);
    out.ice = bare;
    if (areaDistance(LINKS, x, y) < 0) {
      out.surface = ON.track.surface;
      out.grip = mixIce(GRIP.packed, bare) / ON.track.share;
    } else if (bare > 0.5) {
      out.surface = ON.track.surface;
      out.grip = mixIce(GRIP.powder, bare) / ON.track.share;
    } else {
      out.surface = ON.powder.surface;
      out.grip = GRIP.powder / ON.powder.share;
      out.ice = 0;
    }
    return out;
  };
  const mixIce = (snow: number, part: number): number => snow + (GRIP.black - snow) * part;

  // ── Les cabanes de pêche, les barques prises, les tentes du départ ──
  const huts: Block[] = [], boats: Block[] = [], tents: Block[] = [];
  const walls: Wall[] = [];
  const rng = new Rng(77);
  const HUTS: readonly (readonly [number, number, number])[] = [
    [-340, 62, 0.5], [-352, 22, 2.1], [-374, 44, 1.2], [-398, 8, 0.2], [-330, -10, 2.7], [-418, 52, 0.9],
    [-150, -100, 0.3], [-118, -112, 1.4], [-96, -96, 2.6], [-40, -108, 0.8], [40, -104, 2.2],
    [-110, 78, 0.6], [-20, 92, 1.9], [58, 66, 2.9], [120, 60, 0.4], [340, -20, 1.1], [362, -64, 2.4], [330, -112, 0.1], [400, 20, 1.8], [-230, -232, 0.7], [-140, -252, 2.0], [90, -240, 1.2], [230, -230, 0.3],
  ];
  HUTS.forEach(([x, y, h], k) => {
    const b: Block = { kind: 'hut', x, y, heading: h, l: rng.range(2.6, 4), w: rng.range(2, 2.6), h: rng.range(2, 2.5), seed: k + 1 };
    if (clearance(model, x, y) < 4 || lakeAt(x, y) < 8) return;
    huts.push(b);
    walls.push(blockWall(model, b));
  });
  const BOATS: readonly (readonly [number, number, number, number])[] = [[-206, -52, 0.5, 5.4], [-178, -60, 2.3, 4.6], [-232, -46, 1.1, 5], [-150, 60, 0.2, 5.2], [-70, 118, 1.5, 6], [-40, 126, 1.35, 5], [-96, 112, 1.8, 4.6], [-226, 118, 0.1, 5.6], [-236, 134, 0.4, 4.8], [180, 92, 2.6, 5.4], [-352, -108, 0.9, 5.2]];
  BOATS.forEach(([x, y, h, l], k) => {
    if (clearance(model, x, y) < 3.2) return;
    const b: Block = { kind: 'boat', x, y, heading: h, l, w: 0.34 * l, h: 0.62, seed: k + 1 };
    boats.push(b);
    walls.push(blockWall(model, b));
  });
  for (const [s, d, kind, l, w, h] of [[36, -17, 'tent', 5, 5, 3.4], [44, -17, 'tent', 5, 5, 3.4], [58, -19, 'truck', 10.4, 2.6, 3.6], [86, -17.5, 'tent', 5, 5, 3.4], [L - 8, -17, 'cabin', 6, 3, 2.9]] as const) {
    const p = road.point(s, d);
    const b: Block = { kind, x: p[0], y: p[1], heading: road.heading(s) + (kind === 'tent' ? 0.05 : kind === 'truck' ? 0.06 : 0), l, w, h, seed: Math.round(s) };
    tents.push(b);
    walls.push(blockWall(model, b));
  }

  // ── Les bottes de paille : au dos des virages serrés, sur l'îlot du cercle ──
  const bales: Wall[] = [];
  const row = (pts: readonly (readonly [number, number])[], closed = false): void => {
    bales.push(wallThrough(model, pts, { kind: 'tyres', height: 0.92, thickness: 0.6, closed, step: 2.4 }));
  };
  const back = (name: string, from: number, to: number, off: number): void => {
    const t = al.turns.find((q) => q.name === name)!, side = (t.angle > 0 ? -1 : 1) as 1 | -1;
    const pts: [number, number][] = [];
    for (let s = t.s0 + from; s <= t.s1 + to; s += 3) {
      const p = road.point(s, side * (road.widths(s, side).half + BERM + off));
      if (areaDistance(LINKS, p[0], p[1]) < 1) {
        if (pts.length > 2) row(pts.slice());
        pts.length = 0;
      } else pts.push([p[0], p[1]]);
    }
    if (pts.length > 2) row(pts);
  };
  back('Épingle des Cabanes', 4, 4, 0.9);
  back('Le Crochet', 2, -4, 0.9);
  back('Le Ponton', 10, -6, 0.9);
  back('La Rampe', 8, -8, 0.9);
  {
    const pts: [number, number][] = [];
    const m = 26, r = RING.r - RING.half - BERM - 1.6;
    for (let k = 0; k < m; k++) pts.push([RING.x + r * Math.cos((2 * Math.PI * k) / m), RING.y + r * Math.sin((2 * Math.PI * k) / m)]);
    row(pts, true);
  }
  walls.push(...bales);

  // ── La forêt de la berge : des sapins de tous les âges ──
  const blocked = (x: number, y: number): boolean => tents.some((b) => Math.hypot(b.x - x, b.y - y) < 12);
  const plants: Plant[] = scatter(model, {
    box, spacing: 6, seed: 761, clear: 1.9, blocked,
    pick: (x, y, r) => {
      const l = -lakeAt(x, y);
      if (l < 5) return null;
      const dense = fbm(x / 150, y / 150, 2, 762), gap = fbm(x / 52 + 4, y / 52, 2, 763);
      const away = smooth(330, 250, l);
      const edge = smooth(5, 24, l);
      const p = (0.3 + 0.34 * smooth(-0.2, 0.3, dense)) * (0.35 + 0.65 * edge) * (gap > 0.36 ? 0.12 : 1) * (0.35 + 0.65 * away);
      const u = r.next();
      if (u > p) return u > 0.985 && l < 60 ? { species: 'spruce', scale: r.range(0.1, 0.2) } : null;
      const t = r.next();
      const far = clearance(model, x, y);
      if (far < 4 && t < 0.3) return { species: 'spruce', scale: r.range(0.28, 0.5) };
      return t < 0.74 ? { species: 'spruce', scale: r.range(0.62, 1.22) } : t < 0.9 ? { species: 'spruce', scale: r.range(0.26, 0.55) } : { species: 'spruce', scale: r.range(1, 1.22) };
    },
  });
  const rocks: LacMap['rocks'] = [];
  for (let k = 0; k < 1400; k++) {
    const x = box.x0 + hash2(k, 1, 771) * (box.x1 - box.x0), y = box.y0 + hash2(k, 2, 771) * (box.y1 - box.y0);
    const l = -lakeAt(x, y);
    if (l < -2 || l > 26 || hash2(k, 3, 771) > 0.8 || clearance(model, x, y) < 2) continue;
    const big = hash2(k, 4, 771);
    rocks.push({ x, y, z: model.height(x, y) - 0.1, size: 0.25 + 1.1 * big * big, yaw: hash2(k, 5, 771) * 6.283, kind: Math.floor(hash2(k, 6, 771) * 3) });
  }
  // Les mottes que la lame a laissées, sur les bourrelets et à leur pied.
  const clods: LacMap['clods'] = [];
  const spill = (r: Road, count: number, seed: number, gap: (x: number, y: number) => boolean): void => {
    for (let k = 0; k < count; k++) {
      const s = r.length * hash2(k, 1, seed), side = k % 2 ? 1 : -1;
      const w = r.widths(s, side as 1 | -1);
      if (w.kerb < 0.1) continue;
      const t = hash2(k, 2, seed);
      const p = r.point(s, side * (w.half + (0.12 + 1.02 * t) * BERM));
      if (gap(p[0], p[1])) continue;
      const big = hash2(k, 3, seed);
      clods.push({ x: p[0], y: p[1], z: model.height(p[0], p[1]) + 0.03, size: (0.05 + 0.13 * big * big) * (t < 0.25 ? 0.6 : 1), yaw: 6.283 * hash2(k, 4, seed), kind: k % 3 });
    }
  };
  spill(road, 5200, 781, (x, y) => areaDistance(LINKS, x, y) < 1);
  spill(ring, 620, 783, (x, y) => areaDistance(LINKS, x, y) < 1);
  const posts = trunks(model, plants, 18);
  for (const r of rocks) if (r.size > 0.6 && clearance(model, r.x, r.y) < 14) posts.push({ at: [r.x, r.y, r.z], radius: r.size * 0.8, height: r.size });
  for (const s of [L - 24, 4]) for (const d of [-8.9, 8.9]) if (s === 4) posts.push(postAt(model, ...(road.point(s, d).slice(0, 2) as [number, number]), 0.16, 5));

  // ── Ce qu'on renverse : des fûts au départ, des flèches et des pneus aux virages, des cônes sur le cercle ──
  const props: Prop[] = [];
  for (const t of al.turns) {
    const out = (t.angle > 0 ? -1 : 1) as 1 | -1;
    if (t.radius < 64) for (const q of t.radius < 20 ? [0.3, 0.6] : [0.35]) {
      const s = t.s0 + q * (t.s1 - t.s0);
      const p = road.point(s, out * (road.widths(s, out).half + BERM + 0.35));
      if (areaDistance(LINKS, p[0], p[1]) > 2) props.push(propAt(model, p[0], p[1], road.heading(s), 'board'));
    }
    if (t.radius < 40) for (const u of [-0.08, 0.08]) {
      const s = t.mid + u * (t.s1 - t.s0);
      const p = road.point(s, -out * (road.widths(s, -out as 1 | -1).half - 0.25));
      props.push(propAt(model, p[0], p[1], 0, 'cone'));
    }
  }
  for (const s of [-4, 12]) for (const d of [-6.2, 6.2]) {
    const p = road.point(L + s, d * (road.widths((L + s) % L, d > 0 ? 1 : -1).half + 1) / 6.2);
    props.push(propAt(model, p[0], p[1], 0, 'barrel'));
  }
  for (let k = 0; k < 8; k++) {
    const t = (2 * Math.PI * (k + 0.5)) / 8, r = RING.r - RING.half + 0.5;
    props.push(propAt(model, RING.x + r * Math.cos(t), RING.y + r * Math.sin(t), t, 'cone'));
  }
  for (const x of [196, 260]) for (const y of [-49, -63]) props.push(propAt(model, x, y, 0, 'tyre'));

  const gates = [10, 300, 560, 800, 1040, 1290, 1560, 1800, 2060, 2300];
  const route = routeOf(road, { step: 3, gates });
  const slide = routeOf(ring, { step: 3, gates: [0, cl.length / 3, (2 * cl.length) / 3] });
  const spawns = [poseOn(model, road, 2, 0), poseOn(model, road, L - 10, 2.4), poseOn(model, road, L - 10, -2.4), poseOn(model, road, turn['Les Sapins'].s0 - 20, 0), poseOn(model, road, turn['Le Retour'].s1 + 10, 0), poseOn(model, road, turn['Les Barques'].s0 - 10, 0), poseOn(model, ring, cl.length * 0.12, 0)];
  for (const p of spawns) p.position[2] = model.height(p.position[0], p.position[1]);
  return {
    ...finishMap('lac', model, { bounds: { x0: box.x0 + 40, x1: box.x1 - 40, y0: box.y0 + 40, y1: box.y1 - 40 }, walls, posts, props, spawns, routes: [route, slide], rescue: rescueOn(route) }),
    ground,
    road, ring, plants, rocks, clods, huts, boats, tents, bales, line, gum, turn, ice,
  };
}
