// La Carrière : deux kilomètres de piste de terre dans une carrière de calcaire. Un grand fond plat, une rampe, trois banquettes reliées par des lacets,
// le plateau, puis la descente. Les fronts de taille montent d'un trait ; au bord du vide, des merlons de blocs.
import type { GroundName } from '#revforge';
import { align, cornersToPieces, type Corner } from '../kit/align.ts';
import { areaDistance, type AreaSpec } from '../kit/areas.ts';
import { blockWall, finishMap, poseOn, propAt, rescueOn, routeOf, wallThrough, type Block, type BuiltMap } from '../kit/build.ts';
import { Ground, type GroundSpec } from '../kit/ground.ts';
import { Rng, fbm, hash2, noise2, plateau, smooth, softMax, spline } from '../kit/num.ts';
import { Road, blurTable } from '../kit/road.ts';
import { clearance } from '../kit/scatter.ts';
import { Terrain, bakeHeights } from '../kit/terrain.ts';
import type { Scrub } from '../scene/scrub.ts';
import type { GroundSample, Post, Prop, Wall } from '../types.ts';

export const PIT = { x0: -416, x1: 416, y0: -304, y1: 336 };
/** Le fond : ses bords est, nord et ouest (au sud, il s'ouvre). */
export const FLOOR = { x0: -170, x1: 190, y1: 52, south: -196 } as const;
/** Les fronts : à quelle distance du fond, et de combien ils montent. */
export const FACES: readonly (readonly [number, number])[] = [[0, 12], [41, 12], [83, 10], [123, 4]];

const CORNERS: readonly Corner[] = [
  [96, -126, 60, 30, 'La Sole'],
  [172, -98, 30, 16, 'Pied de rampe'],
  [172, 78, 22, 12, 'Coude Est'],
  [52, 74, 90, 40],
  [-60, 83, 90, 40],
  [-178, 78, 14, 8, 'Premier lacet'],
  [-178, 118, 14, 8, 'Premier lacet, haut'],
  [-92, 122, 90, 40],
  [10, 114, 90, 40],
  [112, 118, 14, 8, 'Second lacet'],
  [112, 158, 14, 8, 'Second lacet, haut'],
  [-104, 160, 34, 20, 'Le Plateau'],
  [-212, 214, 30, 18, 'La Corne'],
  [-246, 120, 60, 30, 'Le Plongeon'],
  [-222, -108, 34, 20, 'Les Blocs'],
  [-112, -116, 60, 30, 'La Cuvette'],
  [-30, -92, 60, 30, 'Le Tas'],
];

/** La cuvette où l'eau a séché : l'argile craquelée. */
export const MUD: AreaSpec = {
  surface: 'gravel', look: 'concrete', grip: 0.93, fillet: 7,
  shapes: [{ kind: 'disc', x: -122, y: -112, r: 13 }, { kind: 'disc', x: -103, y: -108, r: 15 }, { kind: 'disc', x: -86, y: -104, r: 10 }, { kind: 'disc', x: -20, y: -24, r: 11 }, { kind: 'disc', x: -8, y: -31, r: 9 },
    { kind: 'disc', x: 128, y: -136, r: 7 }, { kind: 'disc', x: 136, y: -131, r: 5 }, { kind: 'disc', x: 24, y: -154, r: 8 }, { kind: 'disc', x: 34, y: -150, r: 5 }, { kind: 'disc', x: -150, y: -8, r: 6 }, { kind: 'disc', x: 96, y: 36, r: 6 }, { kind: 'disc', x: -62, y: -84, r: 5 }, { kind: 'disc', x: 140, y: -40, r: 6 }, { kind: 'disc', x: -96, y: -138, r: 6 }, { kind: 'disc', x: -88, y: -142, r: 4 },
  ],
};
/** Les tas de granulats : cônes au talus naturel (centre, rayon, hauteur). */
export const PILES: readonly { x: number; y: number; r: number; h: number }[] = [
  { x: -128, y: 12, r: 13, h: 7.4 }, { x: -104, y: 26, r: 10, h: 5.6 }, { x: -78, y: 14, r: 8, h: 4.2 }, { x: 8, y: 30, r: 9, h: 5 }, { x: -140, y: -44, r: 7, h: 3.6 }, { x: 148, y: -160, r: 10, h: 5.6 }, { x: 122, y: -172, r: 8, h: 4.4 }, { x: -24, y: -142, r: 6, h: 2.4 }, { x: 146, y: -56, r: 6, h: 2.6 }, { x: -46, y: -66, r: 5.4, h: 2 }, { x: -158, y: -108, r: 6, h: 2.6 },
];
/** Les cordons de terre que la lame a poussés, le long des passages d'engins (d'un bout à l'autre). */
export const WINDROWS: readonly (readonly [number, number, number, number])[] = [[-84, -158, 92, -150], [112, -96, 106, -22], [-134, -112, -126, -34], [-92, -4, -30, 32], [-112, -56, -92, -20], [6, -8, 34, 14], [70, -100, 24, -84]];
/** La butte à gravir, le cercle, les bosses. */
export const MOUND = { x: 62, y: -8, r: 27, h: 5.4 } as const;
export const CIRCLE = { x: -70, y: -46, r: 22 } as const;
export const WHOOPS = { x0: 10, x1: 116, y: -62, half: 7, pitch: 9.4, height: 0.62 } as const;
/** La tôle ondulée : abscisses, hauteur totale, pas (m). Elle ne descend jamais sous la piste. */
export const RIPPLES = { height: 0.022, pitch: 0.74, lead: 9 } as const;

/** Une fois et demie plus loin du fond dans le coin nord-ouest : les fronts s'y serrent, le plateau s'avance. */
export function outward(x: number, y: number): number {
  const f = softMax(softMax(y - FLOOR.y1, x - FLOOR.x1, 26), FLOOR.x0 - x, 26);
  const wobble = 4.2 * fbm(x / 64 + 3.1, y / 64, 2, 901) + 1.3 * noise2(x / 15, y / 15, 902);
  return f * (1 + 0.95 * smooth(44, 108, y) * smooth(-128, -196, x)) + wobble;
}
/** Les banquettes, avant les pistes. */
export function benches(x: number, y: number): number {
  const f = outward(x, y);
  let z = 0;
  for (let k = 0; k < FACES.length; k++) z += FACES[k][1] * smooth(FACES[k][0] - 1, FACES[k][0] + 1, f);
  // Au sud, le fond s'arrête à un talus bas, et l'on est dans la garrigue.
  const s = FLOOR.south - y + 5 * noise2(x / 41, 7.7, 903);
  return z + 5.5 * smooth(0, 16, s) * smooth(6, -10, f) + 0.03 * Math.max(0, f - 140) + smooth(128, 170, f) * 2.4 * fbm(x / 60, y / 60, 3, 904) + smooth(14, 60, s) * 5 * fbm(x / 70, y / 70, 3, 905);
}

/** Ce qu'on a posé ou creusé sur le fond. */
function heaps(x: number, y: number): number {
  let z = 0;
  for (const p of PILES) {
    const d = Math.hypot(x - p.x, y - p.y) + 0.7 * noise2(x / 3.1, y / 3.1, 911);
    // Un cône arrondi à sa pointe, évasé à son pied.
    if (d < p.r + 3) z = softMax(z, p.h * (1 - Math.sqrt((d / p.r) ** 2 + 0.03)) + 0.17 * p.h, 1.1);
  }
  for (const [ax, ay, bx, by] of WINDROWS) {
    const ex = bx - ax, ey = by - ay, t = ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey);
    if (t < 0 || t > 1) continue;
    const off = Math.hypot(x - ax - ex * t, y - ay - ey * t) + 1.6 * noise2(x / 19, y / 19, 912);
    if (Math.abs(off) < 6) z += 0.62 * Math.exp(-((off / 2.1) ** 2)) * smooth(0, 0.08, t) * smooth(1, 0.92, t) * (0.7 + 0.6 * noise2(x / 7, y / 7, 913));
  }
  const m = Math.hypot(x - MOUND.x, y - MOUND.y) / MOUND.r;
  if (m < 1) z = Math.max(z, MOUND.h * smooth(1, 0.12, m));
  const wx = x - WHOOPS.x0, len = WHOOPS.x1 - WHOOPS.x0;
  if (wx > 0 && wx < len) z += WHOOPS.height * 0.5 * (1 - Math.cos((2 * Math.PI * wx) / WHOOPS.pitch)) * smooth(WHOOPS.half + 2.5, WHOOPS.half - 1, Math.abs(y - WHOOPS.y)) * smooth(0, 6, wx) * smooth(len, len - 6, wx);
  const c = areaDistance(MUD, x, y);
  z -= 0.42 * smooth(4, -9, c);
  return z;
}

/** Le creux des lacets : entre les deux jambes, une pente douce de l'une à l'autre, pas la banquette. La part du creux, et sa hauteur. */
const islet = (x: number, y: number): [number, number] =>
  x > 0 ? [smooth(44, 88, x) * smooth(117, 110, x) * smooth(120, 125, y) * smooth(156, 151, y), 27 + (4.4 * (y - 118)) / 40] : [smooth(-183, -176, x) * smooth(-104, -148, x) * smooth(80, 85, y) * smooth(116, 111, y), 15.6 + (4.4 * (y - 78)) / 40];

/** Le sol de la carrière : celui de la boîte à outils, et la tôle ondulée de la piste. */
export class QuarryGround extends Ground {
  /** Par nœud de la piste : la part d'ondulation (0 à 1). */
  readonly rippled: Float32Array;
  /** Sans elle : ce que le maillage large dessine. */
  flat = false;
  constructor(spec: GroundSpec, rippled: Float32Array) {
    super(spec);
    this.rippled = rippled;
  }
  override sample(x: number, y: number, s: GroundSample): GroundSample {
    super.sample(x, y, s);
    if (this.flat || this.lastRoad !== 0) return s;
    const r = this.roads[0], u = this.last[0];
    let i = Math.floor(u);
    const k = u - i;
    i = ((i % r.n) + r.n) % r.n;
    const j = i + 1 === r.n ? 0 : i + 1;
    const w0 = this.rippled[i], w1 = this.rippled[j];
    if (w0 === 0 && w1 === 0) return s;
    // `sample` a laissé la route au pied de ce point.
    r.height(x, y, u);
    const { f, c, cu } = r;
    const edge = f[8] - f[7];
    if (edge <= 0) return s;
    const t = edge > 1 ? 1 : edge;
    const side = t * t * (3 - 2 * t), sideD = edge > 1 ? 0 : 6 * t * (1 - t);
    const w = w0 + k * (w1 - w0);
    const a = (2 * Math.PI * u * r.ds) / RIPPLES.pitch;
    const h = 0.5 * RIPPLES.height * (1 - Math.cos(a)), hs = (Math.PI * RIPPLES.height * Math.sin(a)) / RIPPLES.pitch;
    // Le gradient : u croît de t/h le long de la route (comme dans Road.height), d vers la gauche.
    const tx = cu[0], ty = cu[1], l2 = tx * tx + ty * ty, l = Math.sqrt(l2);
    const den = Math.max(0.08, l2 - ((x - c[0]) * f[14] + (y - c[1]) * f[15]));
    const gu = w * side * hs * r.ds + (w1 - w0) * side * h;
    const gd = f[6] >= 0 ? -w * sideD * h : w * sideD * h;
    const nx = -ty / l, ny = tx / l;
    const gx = -s.normal[0] / s.normal[2] + (gu * tx) / den + gd * nx, gy = -s.normal[1] / s.normal[2] + (gu * ty) / den + gd * ny;
    const n = 1 / Math.sqrt(1 + gx * gx + gy * gy);
    s.height += w * side * h;
    s.normal[0] = -gx * n;
    s.normal[1] = -gy * n;
    s.normal[2] = n;
    return s;
  }
}

export interface Face {
  /** La ligne du pied, dans l'ordre où la roche est à gauche. */
  points: [number, number][];
  /** La place de l'éboulis devant lui (m). */
  scree: number;
  /** La taille de ses blocs : 1, ou plus s'il est loin de la piste. */
  coarse: number;
  /** Ce qui finit : son début, sa fin. */
  ends: readonly [boolean, boolean];
}

export interface CarriereMap extends BuiltMap {
  groundModel: QuarryGround;
  road: Road;
  scrubs: Scrub[];
  rocks: { x: number; y: number; z: number; size: number; yaw: number; kind: number }[];
  /** Les merlons : des murs, dessinés en blocs. */
  merlons: Wall[];
  /** Les fronts de taille à dessiner. */
  faces: Face[];
  /** Les blocs sciés du passage, les engins, la trémie, les pieds du convoyeur. */
  blocks: Block[];
  machines: Block[];
  /** Le convoyeur : du pied à la tête. */
  belt: { from: [number, number, number]; to: [number, number, number] };
  turn: Record<string, { s0: number; mid: number; s1: number }>;
  jumps: { s: number; name: string }[];
  ripples: [number, number][];
  flat: Ground;
}

export function buildCarriere(): CarriereMap {
  const c = cornersToPieces(CORNERS, { closed: true, start: 46 });
  const al = align(c.pieces, { closed: true, start: c.start, step: 1 });
  const L = al.length, n = al.n;
  const turn = Object.fromEntries(al.turns.filter((t) => t.name).map((t) => [t.name, t]));
  const at = (s: number): number => ((Math.round(s / al.ds) % n) + n) % n;
  const bends = blurTable(Float64Array.from(al.curvature), 8, true);
  const T = (k: string): { s0: number; mid: number; s1: number } => turn[k];
  // Le profil : le fond, la rampe, les banquettes, les lacets qui montent, le plateau, le plongeon.
  const knots: [number, number][] = [
    [0, 0.1], [T('La Sole').s1, 0], [T('Pied de rampe').mid, 0.3], [T('Pied de rampe').s1 + 14, 1.6], [T('Coude Est').s0 - 6, 10.6], [T('Coude Est').s1, 12], [T('Coude Est').s1 + 70, 12.2],
    [T('Premier lacet').s0 - 92, 12.6], [T('Premier lacet').s0, 16], [T('Premier lacet, haut').mid, 19.6], [T('Premier lacet, haut').s1 + 90, 24], [T('Premier lacet, haut').s1 + 120, 24.4],
    [T('Second lacet').s0 - 70, 25], [T('Second lacet').s0, 27.6], [T('Second lacet, haut').mid, 30.6], [T('Second lacet, haut').s1 + 70, 34], [T('Second lacet, haut').s1 + 110, 34.4],
    [T('Le Plateau').s1, 36.2], [T('La Corne').mid, 37.4], [T('La Corne').s1, 37.2], [T('Le Plongeon').s0 + 6, 35.6], [T('Le Plongeon').s1 + 12, 29.6], [T('Les Blocs').s0 - 84, 15.2], [T('Les Blocs').s0 - 36, 6.8], [T('Les Blocs').s0 + 6, 2.1], [T('Les Blocs').s1, 0.4], [T('La Cuvette').s0, -0.1], [T('La Cuvette').s1, -0.2], [T('Le Tas').s0, 0.1],
  ];
  const heights = spline(knots, L);
  const z0 = blurTable(Float64Array.from({ length: n }, (_, i) => heights(i * al.ds)), 7, true);
  // Deux sauts : une rampe, un bord, une réception en pente.
  const kick = (u: number): number => smooth(-26, -8, u) * (1 - smooth(-4, 4, u)), land = (u: number): number => smooth(-4, 4, u) * (1 - smooth(14, 42, u));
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
  const jumps = [{ s: T('Coude Est').s1 + 172, name: 'Le Pas' }, { s: T('Second lacet, haut').s1 + 118, name: 'La Banquette' }];
  const wrapTo = (s: number, a: number): number => {
    const d = s - a;
    return d > L / 2 ? d - L : d < -L / 2 ? d + L : d;
  };
  const rough = (s: number): number => 0.015 * noise2(s / 5.1, 1.1, 921) + 0.009 * noise2(s / 2.6, 5.3, 922) + 0.05 * noise2(s / 19, 2.2, 923);
  const ripples: [number, number][] = [[T('Premier lacet, haut').s1 + 104, T('Second lacet').s0 - 34], [T('Coude Est').s1 + 30, T('Coude Est').s1 + 104], [T('Les Blocs').s0 - 60, T('Les Blocs').s0 - 8]];
  const rippled = Float32Array.from({ length: n }, (_, i) => ripples.reduce((m, [a, b]) => Math.max(m, plateau(i * al.ds, a + RIPPLES.lead, b - RIPPLES.lead, RIPPLES.lead)), 0));
  const open = (s: number): number => smooth(L - 40, L, s) + (1 - smooth(T('La Sole').s0, T('Pied de rampe').s0, s));
  const half = (s: number, seed: number): number => 4.7 + 0.35 * noise2(s / 39, 2.5, seed) + 0.8 * smooth(0.025, 0.06, Math.abs(bends[at(s)])) + 0.6 * open(s);
  const road = new Road({
    name: 'piste',
    align: al,
    z: (s) => z0[at(s)] + rough(s) * (1 - 0.8 * Math.min(1, rippled[at(s)])) + jump(wrapTo(s, jumps[0].s), 0.084) + jump(wrapTo(s, jumps[1].s), 0.078),
    bank: (s) => -0.045 * Math.tanh(bends[at(s)] * 42) + 0.009 * noise2(s / 4.3, 8.2, 924) + 0.009 * noise2(s / 11, 3.3, 925),
    crown: (s) => 0.024 * (1 - smooth(0.006, 0.02, Math.abs(bends[at(s)]))),
    left: (s) => half(s, 926),
    right: (s) => half(s, 927),
    surface: 'gravel',
    look: 'gravel',
    verge: 2.6,
    blend: 3,
    vergeSurface: 'gravel',
    vergeLook: 'dirt',
    ruts: (s) => (0.008 + 0.034 * smooth(0.0, 0.45, noise2(s / 52, 4.4, 928))) * (1 - rippled[at(s)]) * (1 - 0.7 * smooth(0.03, 0.06, Math.abs(bends[at(s)]))),
  });

  const box = PIT, cell = 2;
  const nx = Math.round((box.x1 - box.x0) / cell) + 1, ny = Math.round((box.y1 - box.y0) / cell) + 1;
  const spec = { x0: box.x0, y0: box.y0, nx, ny, cell };
  const terrain = new Terrain(spec, bakeHeights({
    ...spec,
    roads: [road],
    cut: 2.6,
    fill: 1.15,
    round: 0.6,
    reach: 46,
    trendScale: 16,
    blur: 0,
    reference: benches,
    base: (x, y, trend, near) => {
      const f = outward(x, y);
      const floor = smooth(-2, -8, f) * smooth(FLOOR.south - 2, FLOOR.south + 8, y);
      const [dip, level] = islet(x, y);
      return benches(x, y) * (1 - dip) + level * dip + trend * smooth(9, 2, near) * (1 - dip) + (heaps(x, y) + 0.34 * fbm(x / 44, y / 44, 2, 933) + 0.15 * fbm(x / 15, y / 15, 3, 931)) * floor * smooth(1, 7, near) + 0.5 * fbm(x / 13, y / 13, 2, 932) * (1 - floor) * smooth(2, 9, near);
    },
  }));
  const heapAt = (x: number, y: number): boolean => {
    for (let k = 0; k < PILES.length; k++) {
      const p = PILES[k];
      if ((x - p.x) ** 2 + (y - p.y) ** 2 < (p.r * 1.02) ** 2) return true;
    }
    return false;
  };
  const groundSpec: GroundSpec = {
    terrain,
    roads: [road],
    bounds: box,
    base: (x, y, _z, slope) => (slope > 0.32 && heapAt(x, y) ? 'gravelTrap' : 'gravel'),
  };
  const model = new QuarryGround(groundSpec, rippled);
  const flat = new QuarryGround(groundSpec, rippled);
  flat.flat = true;
  // Le plateau et la garrigue : de l'herbe sèche ; l'argile séchée tient un peu moins.
  const ground = (x: number, y: number, out: GroundSample): GroundSample => {
    model.sample(x, y, out);
    if (out.surface === 'gravel' && (model.lastRoad < 0 || model.last[2] < 0.5)) {
      if (wild(x, y)) out.surface = 'grass' as GroundName;
      else if (areaDistance(MUD, x, y) < 0) out.grip = MUD.grip!;
    }
    return out;
  };

  // ── Les murs : les fronts au-dessus de la piste, les merlons au-dessus du vide ──
  const walls: Wall[] = [];
  const merlons: Wall[] = [];
  const faces: Face[] = [];
  const along = (side: 1 | -1): void => {
    let kind = 0, from = 0;
    const state = (s: number): number => {
      const w = road.widths(s, side);
      const a = road.point(s, side * w.platform), b = road.point(s, side * (w.platform + 6)), e = road.point(s, side * (w.platform + 3));
      const up6 = flat.height(b[0], b[1]) - a[2], up3 = flat.height(e[0], e[1]) - a[2];
      if (up6 > 2.6 || up3 > 1.6) return 1;
      return up6 < -1.5 || up3 < -0.9 ? -1 : 0;
    };
    const step = 3, count = Math.round(L / step);
    // De petits trous dans un merlon ou un front se bouchent.
    let raw = Array.from({ length: count }, (_, i) => state((i * L) / count));
    for (const radius of [3]) {
      raw = raw.map((v, i) => {
        if (v !== 0) return v;
        const before = raw.slice(Math.max(0, i - radius), i).find((q) => q !== 0), after = raw.slice(i + 1, i + 1 + radius).find((q) => q !== 0);
        return before !== undefined && before === after ? before : 0;
      });
    }
    const emit = (k: number, i0: number, i1: number): void => {
      const s0 = (i0 * L) / count - (k < 0 ? 4 : 0), s1 = (i1 * L) / count + (k < 0 ? 4 : 0);
      if (s1 - s0 < 5) return;
      const m = Math.max(1, Math.round((s1 - s0) / 3));
      const pts: [number, number, number][] = [];
      for (let q = 0; q <= m; q++) {
        const s = (((s0 + ((s1 - s0) * q) / m) % L) + L) % L;
        const w = road.widths(s, side);
        const p = road.point(s, side * (k > 0 ? w.platform - 0.35 : w.half + 1.95));
        pts.push([p[0], p[1], flat.height(p[0], p[1])]);
      }
      const wall: Wall = { points: pts, closed: false, height: k > 0 ? 3 : 1.05, thickness: k > 0 ? 0.7 : 1.7, kind: 'rock' };
      walls.push(wall);
      if (k < 0) merlons.push(wall);
      else {
        // La roche à gauche de sa ligne : on la renverse du côté droit.
        const line: [number, number][] = [];
        for (let q = 0; q <= 2 * m; q++) {
          const s = (((s0 + ((s1 - s0) * q) / (2 * m)) % L) + L) % L;
          const w = road.widths(s, side);
          const p = road.point(s, side * (w.platform + 0.1));
          line.push([p[0], p[1]]);
        }
        faces.push({ points: side > 0 ? line : line.reverse(), scree: 0.9, coarse: 1, ends: [true, true] });
      }
    };
    for (let i = 0; i <= raw.length; i++) {
      const now = i < raw.length ? raw[i] : 0;
      if (now === kind) continue;
      if (kind !== 0) emit(kind, from, i);
      kind = now;
      from = i;
    }
  };
  along(1);
  along(-1);

  // Les fronts que la piste ne longe pas : les courbes de niveau des banquettes, suivies à pas constant, loin de la piste.
  const contour = (level: number): [number, number][] => {
    const pts: [number, number][] = [];
    const cx = 10, cy = -60;
    for (let t = -0.62; t <= Math.PI + 0.62; t += 0.0035) {
      const ux = Math.cos(t), uy = Math.sin(t);
      let a = 0, b = 560;
      for (let k = 0; k < 26; k++) {
        const m = 0.5 * (a + b);
        if (outward(cx + ux * m, cy + uy * m) > level) b = m;
        else a = m;
      }
      const x = cx + ux * a, y = cy + uy * a;
      const last = pts[pts.length - 1];
      if (last && Math.hypot(x - last[0], y - last[1]) < 1.6) continue;
      pts.push([x, y]);
    }
    return pts;
  };
  const inBox = (x: number, y: number, m: number): boolean => x > box.x0 + m && x < box.x1 - m && y > box.y0 + m && y < box.y1 - m;
  /** Où le front d'un niveau est vraiment là, loin des pistes ; `near` : l'écart qu'il faut au bord de plateforme. */
  const stands = (x: number, y: number, least: number): boolean => {
    const near = flat.branches(x, y).reduce((m, b) => Math.min(m, Math.abs(b.d) - b.platform), 99);
    if (near < least || !inBox(x, y, 6)) return false;
    const g = outward(x + 3, y) - outward(x - 3, y), h = outward(x, y + 3) - outward(x, y - 3), l = Math.hypot(g, h) || 1;
    return flat.height(x + (7 * g) / l, y + (7 * h) / l) - flat.height(x - (7 * g) / l, y - (7 * h) / l) > 2.6;
  };
  const runs = (line: readonly [number, number][], keep: (x: number, y: number) => boolean, each: (run: [number, number][]) => void): void => {
    const on = line.map((p) => keep(p[0], p[1]));
    // Un trou de quelques pas, au milieu d'un front, se bouche : pas de brèche en dents de scie.
    for (let i = 1; i < on.length; i++) if (!on[i] && on[i - 1]) {
      let j = i;
      while (j < on.length && !on[j]) j++;
      if (j < on.length && j - i <= 6) on.fill(true, i, j);
    }
    let run: [number, number][] = [];
    for (let i = 0; i <= line.length; i++) {
      if (i < line.length && on[i]) run.push(line[i]);
      else {
        if (run.length > 4) each(run);
        run = [];
      }
    }
  };
  const thin = (run: readonly [number, number][], every: number): [number, number][] => run.filter((_, i) => i % every === 0 || i === run.length - 1);
  for (const [level] of FACES) {
    // Parcourue dans le sens direct autour du fond, la roche est à droite : on renverse.
    runs(contour(level - 3).reverse(), (x, y) => stands(x, y, 0.8), (run) => {
      // Par morceaux : ceux que la piste ne voit que de loin ont de plus gros blocs.
      for (let i = 0; i + 6 < run.length; i += 40) {
        const points = run.slice(i, run.length - i < 54 ? run.length : i + 41);
        const m = points[points.length >> 1];
        let near = 1e9;
        for (let k = 0; k < al.n; k += 8) near = Math.min(near, Math.hypot(al.x[k] - m[0], al.y[k] - m[1]));
        faces.push({ points, scree: 2.3, coarse: near > 75 || m[1] < -120 ? 2 : 1, ends: [i === 0, run.length - i < 54] });
        if (run.length - i < 54) break;
      }
    });
    // La paroi est devant l'éboulis.
    runs(contour(level - 4.6).reverse(), (x, y) => stands(x, y, 0.5), (run) => walls.push(wallThrough(flat, thin(run, 2), { kind: 'rock', height: 3, thickness: 0.8, step: 6 })));
    // Sur la banquette, au bord du vide : un merlon.
    runs(contour(level + 5.2), (x, y) => stands(x, y, 0.4), (run) => {
      const m = wallThrough(flat, thin(run, 2), { kind: 'rock', height: 1.05, thickness: 1.7, step: 6 });
      walls.push(m);
      merlons.push(m);
    });
  }

  // Le bord sud, et les bords de la carte : des merlons.
  const south: [number, number][] = [];
  for (let x = FLOOR.x0 - 6; x <= FLOOR.x1 + 6; x += 6) south.push([x, FLOOR.south + 5 - 5 * noise2(x / 41, 7.7, 903) + 2]);
  const bund = wallThrough(flat, south, { kind: 'rock', height: 1.05, thickness: 1.7, step: 6 });
  walls.push(bund);
  merlons.push(bund);
  // Au creux des lacets, un merlon du pied du front à la corde : on ne coupe pas.
  for (const [x0, x1, y] of [[34, 97, 138], [-96, -163, 98]]) {
    const m = wallThrough(flat, [[x0, y + 3], [0.5 * (x0 + x1), y - 1], [x1, y]], { kind: 'rock', height: 1.05, thickness: 1.7, step: 5 });
    walls.push(m);
    merlons.push(m);
  }

  // ── Les blocs sciés du passage, les engins, la trémie ──
  const rng = new Rng(91);
  const blocks: Block[] = [];
  for (let k = 0; k < 9; k++) for (const side of [1, -1] as const) {
    const s = T('Les Blocs').s1 + 4 + k * 5.4 + (side > 0 ? 0 : 2.4);
    const l = rng.range(2.6, 3.6), w = rng.range(1.7, 2.3), h = rng.pick([1.5, 1.6, 2.9, 3.1]);
    const p = road.point(s % L, side * (road.widths(s % L, side).half + 0.9 + w / 2 + rng.range(0, 0.5)));
    blocks.push({ kind: 'sawn', x: p[0], y: p[1], heading: road.heading(s % L) + rng.range(-0.16, 0.16), l, w, h, seed: 10 * k + side + 2 });
  }
  for (const [x, y, h] of [[-40, 8, 0.3], [-46, 12, 1.1], [-36, 16, 2.4], [128, 24, 0.8], [134, 18, 0.2], [100, -176, 0.4], [-96, -150, 0.9], [-90, -156, 0.1], [-60, -148, 1.6]] as const) blocks.push({ kind: 'sawn', x, y, heading: h, l: rng.range(2, 3), w: rng.range(1.5, 2), h: rng.range(1.2, 1.8), seed: Math.round(x * 3 + y) });
  const machines: Block[] = [
    { kind: 'dumper', x: 96, y: 22, heading: 0.5, l: 9.6, w: 4.6, h: 4.6, seed: 1 },
    { kind: 'dumper', x: 108, y: -168, heading: 2.9, l: 9.6, w: 4.6, h: 4.6, seed: 2 },
    { kind: 'loader', x: -62, y: 26, heading: 2.2, l: 8, w: 3, h: 3.5, seed: 3 },
    { kind: 'digger', x: 30, y: 34, heading: 1.25, l: 6.4, w: 3.4, h: 3.4, seed: 4 },
    { kind: 'hopper', x: -152, y: -166, heading: 0, l: 9, w: 7, h: 9, seed: 5 },
    { kind: 'shed', x: -112, y: -176, heading: 0.05, l: 14, w: 7, h: 4.4, seed: 6 },
    { kind: 'screen', x: -52, y: -168, heading: 0.1, l: 8, w: 4, h: 7.5, seed: 7 },
    { kind: 'cabin', x: 40, y: -158, heading: 1.5, l: 6, w: 2.6, h: 2.8, seed: 8 },
    { kind: 'drill', x: -60, y: 190, heading: 0.4, l: 5.4, w: 2.6, h: 3, seed: 9 },
  ];
  const belt = { from: [-146, -166, 7.4] as [number, number, number], to: [-58, -168, 7.2] as [number, number, number] };
  for (const b of [...blocks, ...machines]) walls.push({ ...blockWall(flat, b), kind: b.kind === 'sawn' ? 'rock' : 'building' });
  // Le godet de la pelle, au bout de son bras.
  for (const m of machines) if (m.kind === 'digger') walls.push(blockWall(flat, { ...m, x: m.x + 5.6 * Math.cos(m.heading), y: m.y + 5.6 * Math.sin(m.heading), l: 1.6, w: 1.4, h: 4 }));

  // ── Les éboulis, au pied des fronts ──
  const rocks: CarriereMap['rocks'] = [];
  let seed = 0;
  for (const f of faces) for (let i = 0; i + 1 < f.points.length; i++) {
    const [ax, ay] = f.points[i], [bx, by] = f.points[i + 1];
    const l = Math.hypot(bx - ax, by - ay) || 1;
    const heap = smooth(-0.1, 0.5, noise2(ax / 13, ay / 13, 941));
    for (let k = 0; k < Math.round(l * (0.16 + 1.5 * heap) + hash2(seed, 9, 942) - 0.5); k++, seed++) {
      const t = hash2(seed, 1, 942), out = (0.15 + 0.95 * hash2(seed, 2, 942) ** 1.5) * f.scree;
      // À droite de la ligne : du côté du fond.
      const x = ax + t * (bx - ax) + ((by - ay) / l) * out, y = ay + t * (by - ay) - ((bx - ax) / l) * out;
      const big = hash2(seed, 3, 942);
      if (clearance(flat, x, y) < -0.9) continue;
      rocks.push({ x, y, z: flat.height(x, y) - 0.05, size: 0.14 + 0.75 * big ** 4 * (0.4 + heap), yaw: 6.283 * hash2(seed, 4, 942), kind: seed % 3 });
    }
  }
  // ── La garrigue : des buissons, des arbrisseaux ; presque rien dans la carrière ──
  const scrubs: Scrub[] = [];
  const step = 5.2;
  for (let j = 0; j < (box.y1 - box.y0) / step; j++) for (let i = 0; i < (box.x1 - box.x0) / step; i++) {
    const x = box.x0 + (i + 0.5 + 0.86 * (hash2(i, j, 951) - 0.5)) * step, y = box.y0 + (j + 0.5 + 0.86 * (hash2(i, j, 952) - 0.5)) * step;
    if (!inBox(x, y, 8) || clearance(flat, x, y) < 2.6) continue;
    const u = hash2(i, j, 953), t = hash2(i, j, 954), q = hash2(i, j, 955);
    let kind: Scrub['kind'], size: number;
    if (wild(x, y)) {
      const n = fbm(x / 46, y / 46, 2, 952);
      if (u > 0.07 + 0.3 * smooth(-0.05, 0.35, n)) continue;
      kind = t < 0.5 ? 0 : t < 0.82 ? 1 : 2;
      size = kind === 0 ? 0.5 + 0.8 * q : kind === 1 ? 0.35 + 0.4 * q : 1.3 + 1.5 * q;
    } else {
      const f = outward(x, y);
      if (u > (f < -2 && f > -12 ? 0.05 : f > 4 ? 0.03 : 0)) continue;
      kind = t < 0.6 ? 0 : 1;
      size = 0.28 + 0.4 * q;
    }
    // Pas sur une arête : le terrain dessiné au loin l'arrondit, et le buisson flotterait.
    const z = flat.height(x, y);
    const gx = (flat.height(x + 3, y) - flat.height(x - 3, y)) / 6, gy = (flat.height(x, y + 3) - flat.height(x, y - 3)) / 6;
    const bend = Math.max(Math.abs(flat.height(x + 4, y) + flat.height(x - 4, y) - 2 * z), Math.abs(flat.height(x, y + 4) + flat.height(x, y - 4) - 2 * z));
    const slope = Math.hypot(gx, gy);
    if (bend > 0.5 || slope > 0.6 || heapAt(x, y)) continue;
    scrubs.push({ x, y, z: z - 0.3 * slope * size - 0.12 * bend, size, yaw: 6.283 * hash2(i, j, 956), tint: hash2(i, j, 957), kind });
  }
  // Le pied d'un gros arbrisseau arrête une voiture ; le reste plie.
  const posts: Post[] = scrubs.filter((b) => b.kind === 2 && b.size > 1.9 && clearance(flat, b.x, b.y) < 14).map((b) => ({ at: [b.x, b.y, b.z], radius: 0.1 * b.size, height: 0.7 * b.size }));

  // ── Ce qu'on renverse ──
  const props: Prop[] = [];
  const put = (s: number, d: number, kind: Prop['kind']): void => {
    const p = road.point(((s % L) + L) % L, d);
    props.push(propAt(flat, p[0], p[1], road.heading(((s % L) + L) % L), kind));
  };
  for (const s of [-6, 8]) for (const d of [-6.6, 6.6]) put(s, d, 'barrel');
  for (const t of al.turns.filter((q) => q.name && q.radius < 40)) {
    const inner = (t.angle > 0 ? 1 : -1) as 1 | -1;
    for (const u of [-0.12, 0.12]) put(t.mid + u * (t.s1 - t.s0), inner * (road.widths(t.mid, inner).half + 0.35), 'tyre');
    put(t.s0 + 0.25 * (t.s1 - t.s0), -inner * (road.widths(t.s0, -inner as 1 | -1).half - 0.5), 'board');
  }
  for (const j of jumps) for (const d of [-5.2, 5.2]) put(j.s - 34, d, 'barrel');
  for (let k = 0; k < 14; k++) {
    const t = (2 * Math.PI * k) / 14;
    props.push(propAt(flat, CIRCLE.x + 8 * Math.cos(t), CIRCLE.y + 8 * Math.sin(t), t, k % 2 ? 'tyre' : 'barrel'));
    props.push(propAt(flat, CIRCLE.x + (CIRCLE.r + 1) * Math.cos(t), CIRCLE.y + (CIRCLE.r + 1) * Math.sin(t), t, 'tyre'));
  }
  for (let k = 0; k < 6; k++) for (const y of [WHOOPS.y - WHOOPS.half - 1.5, WHOOPS.y + WHOOPS.half + 1.5]) props.push(propAt(flat, WHOOPS.x0 + 8 + 18 * k, y, 0, 'cone'));
  for (let k = 0; k < 5; k++) props.push(propAt(flat, 84 + 1.2 * k, -154 + 0.4 * (k % 2), 0, 'barrel'));

  const gates = [12, 150, 330, 560, T('Premier lacet, haut').mid, 960, T('Second lacet, haut').mid, 1300, T('La Corne').mid, 1640, 1800].map((s) => Math.round(s)).filter((s, i, a) => s < L - 30 && (i === 0 || s > a[i - 1] + 30));
  const route = routeOf(road, { step: 3, gates });
  const free = (x: number, y: number, heading: number): ReturnType<typeof poseOn> => ({ position: [x, y, flat.height(x, y)], heading });
  const spawns = [poseOn(flat, road, 2, 0), poseOn(flat, road, L - 9, 2), poseOn(flat, road, L - 9, -2), poseOn(flat, road, T('Coude Est').s1 + 10, 0), poseOn(flat, road, T('Premier lacet, haut').s1 + 30, 0), poseOn(flat, road, T('La Corne').s0 - 40, 0), free(40, -90, 1.2), free(-70, -70, 2)];
  return {
    ...finishMap('carriere', model, { bounds: { x0: box.x0 + 30, x1: box.x1 - 30, y0: box.y0 + 30, y1: box.y1 - 30 }, walls, posts, props, spawns, routes: [route], rescue: rescueOn(route) }),
    ground, groundModel: model, flat,
    road, scrubs, rocks, merlons, faces, blocks, machines, belt, turn, jumps, ripples,
  };
}

/** La garrigue : le plateau, et ce qui est au sud du fond. */
export function wild(x: number, y: number): boolean {
  return y < FLOOR.south - 8 || (y > 60 || x > 250 || x < -262 ? outward(x, y) > 132 : false);
}
