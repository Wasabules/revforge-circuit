// La Corniche : une route côtière de neuf kilomètres, ouverte aux deux bouts, à flanc de falaise autour d'une grande baie. Des calanques, une
// galerie à arcades, une faille, un viaduc courbe, un village, un tunnel sous un cap que l'ancienne route contourne, de longues accélérations.
// Le sol est une seule hauteur : sous un pont, c'est le tablier ; dans un tunnel, la chaussée. Le décor dessine ce qu'il y a dessous et dessus.
import { blockWall, finishMap, poseOn, propAt, rescueOn, wallAlong, wallThrough, type Block, type BuiltMap } from '../kit/build.ts';
import { Ground, type Pad, type PadState } from '../kit/ground.ts';
import { Rng, clamp, fbm, hash2, mix, noise2, plateau, smooth } from '../kit/num.ts';
import { Road, blurTable } from '../kit/road.ts';
import { clearance, scatter, trunks } from '../kit/scatter.ts';
import type { Plant } from '../scene/plants.ts';
import type { Post, Prop, Route, Wall } from '../types.ts';
import { HUMPS, MAIN_PROFILE, WORKS, capeAlign, mainAlign, profileOf, straightsOf, turnsOf } from './layout.ts';
import { BOX, Relief, type Bump } from './relief.ts';

export { BOX } from './relief.ts';

/** Un tronçon couvert : les demi-largeurs et la hauteur de la voûte. */
export interface Vault {
  name: 'tunnel' | 'gallery';
  s0: number;
  s1: number;
  /** La demi-largeur entre murs, la hauteur des murs, celle de la clé. */
  half: number;
  wall: number;
  top: number;
}
export const VAULTS: readonly Vault[] = [
  { name: 'gallery', s0: WORKS.gallery[0], s1: WORKS.gallery[1], half: 5.15, wall: 5.2, top: 6.1 },
  { name: 'tunnel', s0: WORKS.tunnel[0], s1: WORKS.tunnel[1], half: 5.0, wall: 3.4, top: 6.3 },
];
/** La hauteur de la voûte au-dessus de la chaussée, à cet écart de l'axe. */
export function vaultAt(v: Vault, d: number): number {
  const t = clamp(Math.abs(d) / v.half, 0, 1);
  return v.name === 'gallery' ? v.top - (v.top - v.wall) * t * t : v.wall + (v.top - v.wall) * Math.sqrt(Math.max(0, 1 - t * t));
}

/** Une bosse ou un creux, dans le repère de la route : plat au milieu, ses bords en douceur (C2). */
class PatchPad implements Pad {
  readonly box: Pad['box'];
  private readonly x: number;
  private readonly y: number;
  private readonly c: number;
  private readonly n: number;
  constructor(road: Road, s: number, d: number, private readonly hu: number, private readonly hv: number, private readonly edge: number, private readonly h: number) {
    const p = road.point(s, d), a = road.heading(s);
    this.x = p[0];
    this.y = p[1];
    this.c = Math.cos(a);
    this.n = Math.sin(a);
    const r = Math.hypot(hu + edge, hv + edge);
    this.box = { x0: p[0] - r, x1: p[0] + r, y0: p[1] - r, y1: p[1] + r };
  }
  apply(x: number, y: number, s: PadState): void {
    const dx = x - this.x, dy = y - this.y;
    const u = dx * this.c + dy * this.n, v = dy * this.c - dx * this.n;
    const { hu, hv, edge } = this;
    const au = u < 0 ? -u : u, av = v < 0 ? -v : v;
    if (au >= hu + edge || av >= hv + edge) return;
    let wu = 1, du = 0, wv = 1, dv = 0;
    if (au > hu) {
      const t = (hu + edge - au) / edge, r = 1 - t;
      wu = t * t * t * (t * (6 * t - 15) + 10);
      du = ((u < 0 ? 1 : -1) * 30 * t * t * r * r) / edge;
    }
    if (av > hv) {
      const t = (hv + edge - av) / edge, r = 1 - t;
      wv = t * t * t * (t * (6 * t - 15) + 10);
      dv = ((v < 0 ? 1 : -1) * 30 * t * t * r * r) / edge;
    }
    const gu = this.h * du * wv, gv = this.h * wu * dv;
    s.z += this.h * wu * wv;
    s.gx += gu * this.c - gv * this.n;
    s.gy += gu * this.n + gv * this.c;
  }
}

/** Là où l'ancienne route quitte la nouvelle : son enrobé l'emporte sur l'accotement de l'autre. */
class JunctionPad implements Pad {
  readonly box: Pad['box'];
  private readonly from: number;
  private readonly to: number;
  constructor(private readonly road: Road, s0: number, s1: number) {
    this.from = Math.max(0, Math.floor(s0 / road.ds));
    this.to = Math.min(road.n - 1, Math.ceil(s1 / road.ds));
    const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
    for (let s = s0; s <= s1; s += 4) {
      const [x, y] = road.point(s);
      b.x0 = Math.min(b.x0, x - 8);
      b.x1 = Math.max(b.x1, x + 8);
      b.y0 = Math.min(b.y0, y - 8);
      b.y1 = Math.max(b.y1, y + 8);
    }
    this.box = b;
  }
  apply(x: number, y: number, s: PadState): void {
    const r = this.road;
    const u = r.foot(x, y, this.from, this.to);
    if (u < this.from + 0.5 || u > this.to - 0.5) return;
    r.height(x, y, u);
    if (r.f[7] <= r.f[8]) s.surface = 'asphalt';
  }
}

/** Les rustines : une par case de 26 m de la chaussée refaite : [début, fin, bord droit, bord gauche]. */
export const PATCH_STEP = 26;
export const PATCHES: readonly (readonly [number, number, number, number])[] = Array.from({ length: Math.floor((WORKS.patched[1] - WORKS.patched[0]) / PATCH_STEP) }, (_, k) => {
  const s = WORKS.patched[0] + (k + 0.15 + 0.25 * hash2(k, 1, 41)) * PATCH_STEP;
  const l = 2.5 + 9 * hash2(k, 2, 41) ** 2, side = hash2(k, 3, 41) < 0.5 ? -1 : 1;
  const d = side * (0.9 + 1.5 * hash2(k, 4, 41)), w = 0.7 + 0.7 * hash2(k, 5, 41);
  return [s, s + l, d - w, d + w];
});
/** Les joints de la chaussée refaite, et ceux du viaduc. */
export const SEAMS: readonly number[] = Array.from({ length: 24 }, (_, k) => WORKS.patched[0] + 8 + k * PATCH_STEP * 0.98);
export const VIADUCT_JOINTS: readonly number[] = Array.from({ length: 8 }, (_, k) => WORKS.viaduct[0] + 4 + ((WORKS.viaduct[1] - WORKS.viaduct[0] - 8) * k) / 7);
/** Les piles du viaduc, entre ses joints. */
export const VIADUCT_PIERS: readonly number[] = VIADUCT_JOINTS.slice(1, -1);

export interface Guard {
  road: 0 | 1;
  side: 1 | -1;
  s0: number;
  s1: number;
  kind: 'muret' | 'rail' | 'parapet' | 'tunnel' | 'pillars' | 'dry';
  /** Son mur. */
  wall: Wall;
}

export interface CornicheMap extends BuiltMap {
  main: Road;
  cape: Road;
  relief: Relief;
  /** Où l'ancienne route quitte la nouvelle et la rejoint (abscisses de la nouvelle). */
  leave: number;
  join: number;
  guards: Guard[];
  /** Les façades du village et le reste du bâti. */
  blocks: Block[];
  plants: Plant[];
  rocks: { x: number; y: number; z: number; size: number; yaw: number; kind: number }[];
  /** Les parois : où la falaise borde la route (route, côté, abscisses). */
  faces: { road: 0 | 1; side: 1 | -1; s0: number; s1: number }[];
  turn: ReturnType<typeof turnsOf>;
  straight: ReturnType<typeof straightsOf>;
  /** Où le relief ignore la route : ponts et tunnels. */
  free: readonly (readonly (readonly [number, number])[])[];
  shore: readonly (readonly [number, number])[];
}

/** La raideur du déblai : une paroi. */
const CUT = (x: number, y: number): number => 2.3 + 1.2 * smooth(-0.3, 0.4, noise2(x / 120, y / 120, 351));
const FILL = (x: number, y: number): number => 1.7 + 1.1 * smooth(-0.3, 0.4, noise2(x / 140, y / 140, 352));

export function buildCorniche(): CornicheMap {
  const al = mainAlign();
  const L = al.length;
  const turn = turnsOf(al), straight = straightsOf(al);
  const profile = profileOf(MAIN_PROFILE);
  const bend = (s: number): number => al.curvature[clamp(Math.round(s / al.ds), 0, al.n - 1)];
  const { align: cal, leave, join } = capeAlign(al);

  // ── La nouvelle route ──
  // Le dévers vient et s'en va sur une trentaine de mètres, même où la clothoïde est plus courte.
  const banked = (curvature: Float64Array, k: number, most: number, r: number): Float64Array => blurTable(Float64Array.from(curvature, (c) => -most * Math.tanh(c * k)), r, false);
  const bankMain = banked(al.curvature, 190, 0.07, 7), bankCape = banked(cal.curvature, 70, 0.058, 5);
  const nodeOf = (t: Float64Array, s: number): number => t[clamp(Math.round(s), 0, t.length - 1)];
  const [t0, t1] = WORKS.tired, [p0, p1] = WORKS.patched, [v0, v1] = WORKS.viaduct, [w0, w1] = WORKS.village;
  const [b0, b1] = WORKS.belvedere;
  const village = (s: number): number => plateau(s, w0 + 6, w1 - 10, 40);
  const tired = (s: number): number => plateau(s, t0 + 20, t1 - 20, 40);
  const patched = (s: number): number => plateau(s, p0, p1, 30);
  const under = (s: number): number => Math.max(...VAULTS.map((v) => plateau(s, v.s0 - 4, v.s1 + 4, 14)), plateau(s, v0 - 4, v1 + 4, 14), plateau(s, WORKS.bridge[0] - 2, WORKS.bridge[1] + 2, 6));
  // Les ondulations : longues et douces partout ; plus courtes et plus fortes où la chaussée est fatiguée.
  const wave = (s: number): number => 0.016 * noise2(s / 52, 2.7, 5) + 0.004 * noise2(s / 13, 3.3, 6) * (1 - 0.5 * village(s)) + tired(s) * (0.024 * noise2(s / 9.5, 8.1, 7) + 0.03 * noise2(s / 23, 5.2, 8)) + 0.004 * patched(s) * noise2(s / 5.5, 4.4, 9);
  // Les tabliers du viaduc fléchissent un peu entre leurs joints, où la pente casse.
  const sag = (s: number): number => {
    if (s < v0 || s > v1) return 0;
    const span = (v1 - v0 - 8) / 7, t = (((s - v0 - 4) % span) + span) % span / span;
    return -0.022 * Math.sin(Math.PI * t) * plateau(s, v0 + 12, v1 - 12, 8);
  };
  const hump = (s: number): number => {
    let z = 0;
    for (const h of HUMPS) if (Math.abs(s - h) < 2.6) z += 0.085 * Math.cos(((s - h) / 2.6) * (Math.PI / 2)) ** 2 * smooth(2.6, 1.6, Math.abs(s - h));
    return z;
  };
  const fork = (s: number): number => Math.max(plateau(s, leave - 30, leave + 190, 30), plateau(s, join - 180, join + 30, 30));
  // Le bombement se prolongerait sur un large dégagement : il s'y efface.
  const apron = (s: number): number => Math.max(plateau(s, b0 - 6, b1 + 6, 20), plateau(s, -20, 78, 20), plateau(s, L - 78, L + 20, 20));
  const wide = (s: number, side: 1 | -1): number => {
    const k = side * bend(s);
    return mix(3.75 + 0.5 * smooth(0.008, 0.026, k) + 0.2 * smooth(0.012, 0.03, -k), 3.05, village(s)) + 0.15 * under(s);
  };
  const band = (side: 1 | -1, s0: number, s1: number, width: number): { side: 1 | -1; surface: 'asphalt'; look: 'concrete'; knots: [number, number, number][] } => ({
    side, surface: 'asphalt', look: 'concrete',
    knots: Array.from({ length: Math.round((s1 - s0) / 6) + 1 }, (_, k) => {
      const s = s0 + ((s1 - s0) * k) / Math.round((s1 - s0) / 6);
      return [s, wide(s, side), wide(s, side) + width];
    }),
  });
  const main = new Road({
    name: 'corniche',
    align: al,
    z: (s) => profile(s) + wave(s) + sag(s) + hump(s),
    bank: (s) => nodeOf(bankMain, s / al.ds) * (1 - 0.6 * village(s)) + 0.002 * noise2(s / 40, 11, 9) + tired(s) * 0.009 * noise2(s / 8, 12, 10) - 0.014 * fork(s) * (1 - smooth(0.0002, 0.0012, Math.abs(bend(s)))),
    crown: (s) => 0.022 * (1 - smooth(0.0008, 0.004, Math.abs(bend(s)))) * (1 - fork(s)) * (1 - apron(s)),
    left: (s) => wide(s, 1),
    right: (s) => wide(s, -1),
    shoulder: { left: (s) => 0.95 * (1 - village(s)) * (1 - under(s)), right: (s) => 0.95 * (1 - village(s)) * (1 - under(s)), surface: 'gravel', look: 'gravel' },
    bands: [
      // Les trottoirs : au village, dans les tunnels, sur les ponts.
      ...([1, -1] as const).flatMap((side) => [band(side, w0 - 8, w1 + 8, 1.5), ...VAULTS.map((v) => band(side, v.s0 - 3, v.s1 + 3, 1.0)), band(side, v0 - 4, v1 + 4, 1.5), band(side, WORKS.bridge[0] - 4, WORKS.bridge[1] + 4, 1.5)]),
      // Le belvédère : un dégagement de gravier où faire demi-tour. Les deux bouts de la route ont le leur.
      { side: -1, surface: 'gravel', look: 'gravel', knots: [[b0, 3.75, 4.7], [b0 + 16, 3.75, 13], [b0 + 34, 3.75, 19], [b1 - 34, 3.75, 19], [b1 - 16, 3.75, 13], [b1, 3.75, 4.7]] },
      { side: 1, surface: 'gravel', look: 'gravel', knots: [[14, 3.75, 11], [58, 3.75, 11], [80, 3.75, 4.7]] },
      { side: 1, surface: 'gravel', look: 'gravel', knots: [[L - 84, 3.75, 4.7], [L - 60, 3.75, 11], [L - 14, 3.75, 11]] },
    ],
    verge: 1,
    blend: 5,
    vergeSurface: 'gravel',
    vergeLook: 'dirt',
    endFade: 10,
    medialReach: 900,
  });

  // ── L'ancienne route ──
  const cbend = (s: number): number => cal.curvature[clamp(Math.round(s / cal.ds), 0, cal.n - 1)];
  const C = cal.length;
  /** La surface de la nouvelle route, prolongée : l'ancienne en part et y revient à plat. */
  const onMain = (x: number, y: number, s: number): number => {
    const u = main.foot(x, y, Math.max(0, Math.floor(s - 60)), Math.min(main.n - 1, Math.ceil(s + 60)));
    main.height(x, y, u);
    return main.f[0];
  };
  const JOIN = 104;
  const cz = new Float64Array(cal.n), cb = new Float64Array(cal.n);
  {
    const zA = onMain(cal.x[JOIN], cal.y[JOIN], leave + JOIN), zB = onMain(cal.x[cal.n - 1 - JOIN], cal.y[cal.n - 1 - JOIN], join - JOIN);
    const own = profileOf([{ s: JOIN - 20, z: zA, l: 0 }, { s: 240, z: zA + 5, l: 70 }, { s: 470, z: 52, l: 90 }, { s: 640, z: 56, l: 80 }, { s: 800, z: 55, l: 80 }, { s: C - 240, z: 56, l: 90 }, { s: C - JOIN + 20, z: zB, l: 0 }]);
    for (let i = 0; i < cal.n; i++) {
      const s = i * cal.ds, end = Math.min(s, C - s);
      const at = s < C / 2 ? leave + s : join - (C - s);
      let z = own(s) + 0.022 * noise2(s / 11, 9.3, 25) + 0.018 * noise2(s / 27, 1.7, 27), b = nodeOf(bankCape, i);
      if (end < JOIN + 40) {
        const nx = -Math.sin(cal.heading[i]), ny = Math.cos(cal.heading[i]);
        const t = smooth(JOIN - 8, JOIN + 36, end);
        z = mix(onMain(cal.x[i], cal.y[i], at), z, t);
        b = mix((onMain(cal.x[i] + nx, cal.y[i] + ny, at) - onMain(cal.x[i] - nx, cal.y[i] - ny, at)) / 2, b, t);
      }
      cz[i] = z;
      cb[i] = b;
    }
  }
  const table = (t: Float64Array) => (s: number): number => t[clamp(Math.round(s / cal.ds), 0, cal.n - 1)];
  const cwide = (s: number, side: 1 | -1): number => 2.95 + 0.55 * smooth(0.012, 0.03, side * cbend(s));
  const cape = new Road({
    name: 'ancienne',
    align: cal,
    z: table(cz),
    bank: table(cb),
    crown: (s) => 0.02 * smooth(JOIN, JOIN + 40, Math.min(s, C - s)) * (1 - smooth(0.002, 0.012, Math.abs(cbend(s)))),
    left: (s) => cwide(s, 1),
    right: (s) => cwide(s, -1),
    shoulder: { left: (s) => 0.6 * smooth(60, 96, Math.min(s, C - s)), right: (s) => 0.6 * smooth(60, 96, Math.min(s, C - s)), surface: 'gravel', look: 'gravel' },
    verge: 0.9,
    blend: 4,
    vergeSurface: 'gravel',
    vergeLook: 'dirt',
    endFade: 98,
  });
  const roads = [main, cape] as const;

  // ── Le rivage ──
  const P = (s: number, d: number): [number, number] => {
    const p = main.point(s, d);
    return [p[0], p[1]];
  };
  const Q = (s: number, d: number): [number, number] => {
    const p = cape.point(s, d);
    return [p[0], p[1]];
  };
  const shore: [number, number][] = [
    [-5200, -5400], [-3600, -4100], [-2640, -3080], [-2260, -2800], P(0, -105), P(150, -82), P(300, -62), P(440, -84), P(560, -118), P(700, -84), P(850, -62), P(960, -84), P(1032, -104),
    // La calanque des Genêts.
    P(1078, -62), P(1128, -40), P(1166, -50), P(1196, -62), P(1232, -48), P(1290, -38), P(1352, -56), P(1420, -100), P(1490, -74), P(1600, -56), P(1750, -64), P(1900, -50), P(2060, -72), P(2200, -58), P(2400, -78), P(2550, -60),
    // Le cap Fauve, la galerie, le belvédère et l'aiguille de la Faille.
    P(2700, -82), P(2800, -56), P(2900, -44), P(3000, -42), P(3100, -50), P(3200, -92), P(3270, -74), P(3350, -60), P(3440, -128), P(3540, -76), P(3660, -58), P(3768, -86), P(3860, -56), P(3948, -44), P(4040, -56), P(4145, -82), P(4250, -62), P(4330, -58),
    // L'anse du viaduc.
    P(4440, -78), P(4500, -62), P(4536, -18), P(4548, 60), P(4590, 150), P(4640, 190), P(4700, 150), P(4738, 62), P(4752, -16), P(4800, -58), P(4880, -70),
    // Le village et son port.
    P(4960, -62), P(5050, -70), P(5150, -64), P(5230, -40), P(5293, -30), P(5351, -28), P(5410, -62), P(5450, -80), P(5528, -84), P(5610, -96), P(5700, -78),
    // Le cap.
    P(5790, -82), Q(150, -62), Q(250, -52), Q(345, -60), Q(400, -64), Q(480, -70), Q(560, -58), Q(636, -66), Q(720, -54), Q(776, -62), Q(850, -54), Q(905, -70), Q(970, -44), Q(1040, -58), Q(1080, -60), P(6700, -72),
    P(6840, -64), P(7000, -78), P(7200, -58), P(7380, -70), P(7560, -56), P(7740, -84), P(7870, -104),
    // La calanque du Tamis.
    P(7960, -54), P(8030, -36), P(8074, -52), P(8132, -40), P(8200, -46), P(8270, -96), P(8360, -54), P(8480, -66), P(8620, -52), P(8763, -62), P(8935, -96), P(9060, -58), P(9213, -84), P(9420, -62), P(9600, -84), P(9699, -92),
    [4010, -2000], [4400, -2560], [4800, -3300], [5600, -4400], [6800, -6000],
  ];

  // ── Le relief ──
  const free = [[[WORKS.bridge[0] + 1, WORKS.bridge[1] - 1], [v0 + 5, v1 - 5], [WORKS.tunnel[0] + 3, WORKS.tunnel[1] - 3]], []] as const;
  const bumps: Bump[] = [];
  {
    // La butte du tunnel : assez de roche au-dessus de la voûte dès ses têtes.
    const [a, b] = WORKS.tunnel;
    const p = main.point(a + 52), q = main.point((a + b) / 2), r = main.point(b - 52);
    bumps.push({ x: p[0], y: p[1], x1: q[0], y1: q[1], h: 26, r: 14, w: 62 }, { x: q[0], y: q[1], x1: r[0], y1: r[1], h: 26, r: 14, w: 62 });
    bumps.push({ x: q[0] + 30, y: q[1] - 120, h: 46, r: 30, w: 190 });
    // La Faille : une aiguille côté mer, un éperon côté terre.
    const n = main.point(WORKS.crest + 2, -34), m = main.point(WORKS.crest - 4, 40);
    bumps.push({ x: n[0], y: n[1], h: 34, r: 7, w: 34 }, { x: m[0], y: m[1], h: 24, r: 10, w: 40 });
    // Le ravin sous le pont.
    const r0 = main.point(1196, 34), r1 = main.point(1196, -48);
    bumps.push({ x: r0[0], y: r0[1], x1: r1[0], y1: r1[1], h: -19, r: 3, w: 22 });
    const r2 = main.point(1196, 80);
    bumps.push({ x: r0[0], y: r0[1], x1: r2[0], y1: r2[1], h: -14, r: 2, w: 24 });
    // Des écueils et des aiguilles, au large des caps.
    for (const [s, d, h, r, w] of [[560, -150, 15, 4, 13], [1448, -146, 26, 5, 16], [1470, -172, 14, 3, 12], [2740, -124, 20, 4, 14], [3436, -176, 34, 6, 17], [3462, -206, 18, 3, 13], [4150, -130, 18, 4, 13], [7874, -152, 24, 5, 15], [8272, -138, 30, 6, 16], [8300, -166, 15, 3, 12], [8940, -142, 22, 5, 14]] as const) {
      const p = main.point(s, d);
      bumps.push({ x: p[0], y: p[1], h, r, w });
    }
    for (const [s, d, h, r, w] of [[640, -112, 24, 5, 15], [774, -104, 30, 5, 17], [800, -136, 16, 3, 12]] as const) {
      const p = cape.point(s, d);
      bumps.push({ x: p[0], y: p[1], h, r, w });
    }
  }
  const square = main.point(5385, 30), place = main.point(5378, 15), ends = [main.point(2), main.point(L - 2)];
  const relief = new Relief({
    shore, roads, free, bumps,
    decks: [{ road: 0, s0: v0 + 4, s1: v1 - 4, under: 2.6 }, { road: 0, s0: WORKS.bridge[0] + 0.5, s1: WORKS.bridge[1] - 0.5, under: 2.2 }],
    soft: [{ x: square[0], y: square[1], r: 150, k: 0.2 }],
    flats: [{ x: place[0], y: place[1], z: 16.45, r: 13, w: 12 }, { x: ends[0][0], y: ends[0][1], z: ends[0][2], r: 16, w: 30 }, { x: ends[1][0], y: ends[1][1], z: ends[1][2], r: 16, w: 30 }],
    cut: CUT, fill: FILL,
  });

  // ── Le sol ──
  const pads: Pad[] = [new JunctionPad(cape, 24, 120), new JunctionPad(cape, C - 120, C - 24)];
  const half = (s: number): number => Math.min(main.widths(s, 1).half, main.widths(s, -1).half);
  for (const s of VIADUCT_JOINTS) pads.push(new PatchPad(main, s, 0, 0.06, half(s) - 0.15, 0.14, 0.0065), new PatchPad(main, s + 0.5, 0, 0.1, half(s) - 0.15, 0.16, -0.004));
  for (const s of [WORKS.bridge[0] + 0.5, WORKS.bridge[1] - 0.5]) pads.push(new PatchPad(main, s, 0, 0.06, half(s) - 0.15, 0.14, 0.0065));
  for (const s of SEAMS) pads.push(new PatchPad(main, s, 0, 0.05, 3.3, 0.18, (hash2(s, 1, 43) < 0.5 ? 1 : -1) * 0.006));
  for (const [a, b, r, l] of PATCHES) pads.push(new PatchPad(main, 0.5 * (a + b), 0.5 * (r + l), 0.5 * (b - a) - 0.12, 0.5 * (l - r) - 0.12, 0.24, 0.0062));
  // La chaussée fatiguée : des affaissements au bord, des bosses de racines, quelques cuvettes.
  for (let k = 0; k < 26; k++) {
    const s = t0 + 30 + ((t1 - t0 - 60) * (k + hash2(k, 1, 47))) / 26, side = hash2(k, 2, 47) < 0.62 ? -1 : 1;
    const edge = k % 3 !== 0;
    pads.push(edge ? new PatchPad(main, s, side * 2.9, 1.6 + 2.2 * hash2(k, 3, 47), 0.35, 1.75, -0.025 - 0.019 * hash2(k, 4, 47)) : new PatchPad(main, s, side * (0.6 + 1.4 * hash2(k, 5, 47)), 0.3, 1.0, 1.45, 0.02 + 0.012 * hash2(k, 6, 47)));
  }
  const ground = new Ground({
    terrain: relief.terrain,
    roads,
    pads,
    bounds: BOX,
    base: (x, y, z, slope) => (slope > 0.9 || z < 1.4 || (z < 40 && Math.abs(x - place[0]) < 110 && Math.abs(y - place[1]) < 70) ? 'gravel' : 'grass'),
  });

  // ── Ce qui borde la route ──
  const guards: Guard[] = [];
  const walls: Wall[] = [];
  const posts: Post[] = [];
  const offsetOf = (g: Omit<Guard, 'wall'>): ((s: number) => number) => {
    const r = roads[g.road];
    if (g.kind === 'tunnel') return (s) => VAULTS.find((v) => s > v.s0 - 12 && s < v.s1 + 12)!.half + 0.16;
    if (g.kind === 'pillars') return () => VAULTS[0].half + 0.3;
    if (g.kind === 'parapet') return (s) => r.widths(s, g.side).half + 1.6;
    if (g.kind === 'dry') return (s) => r.widths(s, g.side).platform + 0.1;
    return (s) => r.widths(s, g.side).half + Math.max(0.62, r.widths(s, g.side).shoulder) + 0.32;
  };
  const SHAPE: Record<Guard['kind'], { kind: Wall['kind']; height: number; thickness: number }> = {
    muret: { kind: 'concrete', height: 0.78, thickness: 0.44 }, rail: { kind: 'rail', height: 0.75, thickness: 0.14 }, parapet: { kind: 'concrete', height: 0.95, thickness: 0.3 },
    tunnel: { kind: 'building', height: 3.4, thickness: 0.3 }, pillars: { kind: 'concrete', height: 0.72, thickness: 0.4 }, dry: { kind: 'rock', height: 0.85, thickness: 0.5 },
  };
  const keep = (g: Omit<Guard, 'wall'>, wall: Wall): void => {
    guards.push({ ...g, wall });
    walls.push(wall);
  };
  const put = (g: Omit<Guard, 'wall'>): void => {
    if (g.s1 - g.s0 < 5) return;
    keep(g, wallAlong(ground, { road: roads[g.road], side: g.side, s0: g.s0, s1: g.s1, offset: offsetOf(g), ...SHAPE[g.kind], step: 3 }));
  };
  // Côté mer, la nouvelle route. Les trous : le belvédère, le quai (il a son parapet), la fourche et la jonction.
  const [g0, g1] = WORKS.gallery, [u0, u1] = WORKS.tunnel;
  const SEA: [number, number, Guard['kind']][] = [
    [10, 330, 'rail'], [330, 470, 'muret'], [470, 930, 'rail'], [930, WORKS.bridge[0] - 5, 'muret'], [WORKS.bridge[1] + 5, 1470, 'muret'], [1470, 2080, 'rail'], [2080, 2250, 'muret'], [2250, g0 - 4, 'rail'], [g0 - 4, g1 + 4, 'pillars'], [g1 + 4, b0, 'muret'],
    [b1, 3700, 'muret'], [3700, 3900, 'rail'], [3900, v0 - 5, 'muret'], [v1 + 5, 5210, 'rail'], [5210, 5284, 'muret'], [w1 + 8, leave + 18, 'muret'], [5906, u0 - 5, 'rail'], [u1 + 5, 6566, 'rail'], [join + 4, 7230, 'rail'], [7230, 7380, 'muret'], [7380, 7850, 'rail'],
    [7850, 8410, 'muret'], [8410, 8900, 'rail'], [8900, 9010, 'muret'], [9010, L - 10, 'rail'],
  ];
  for (const [s0, s1, kind] of SEA) put({ road: 0, side: -1, s0, s1, kind });
  for (const side of [1, -1] as const) {
    put({ road: 0, side, s0: v0 - 5, s1: v1 + 5, kind: 'parapet' });
    put({ road: 0, side, s0: WORKS.bridge[0] - 5, s1: WORKS.bridge[1] + 5, kind: 'parapet' });
    put({ road: 0, side, s0: u0 - 5, s1: u1 + 5, kind: 'tunnel' });
  }
  put({ road: 0, side: 1, s0: g0 - 4, s1: g1 + 4, kind: 'tunnel' });
  // Les piliers de la galerie.
  for (let s = g0 + 1; s <= g1 - 0.5; s += 6) {
    const [x, y, z] = main.point(s, -(VAULTS[0].half + 0.35));
    posts.push({ at: [x, y, z], radius: 0.5, height: 5 });
  }
  // Le tour du belvédère, et celui des deux demi-tours.
  {
    const pts: [number, number][] = [];
    for (let s = b0; s <= b1 + 0.1; s += 4) {
      const w = main.widths(s, -1);
      const d = Math.max(w.half + w.shoulder + 0.32, w.platform - 0.75);
      pts.push(P(s, -d));
    }
    keep({ road: 0, side: -1, s0: b0, s1: b1, kind: 'muret' }, wallThrough(ground, pts, { kind: 'concrete', height: 0.78, thickness: 0.44 }));
  }
  // Les deux bouts : la route continue ailleurs, barrée par des blocs.
  for (const s of [5, L - 5]) walls.push(wallThrough(ground, [P(s, main.widths(s, 1).platform - 0.3), P(s, -main.widths(s, -1).half - 1.2)], { kind: 'concrete', height: 0.9, thickness: 0.6 }));
  // L'ancienne route : un muret tout du long, côté mer ; aux deux bouts, il suit le bord dehors des deux chaussées.
  put({ road: 1, side: -1, s0: 92, s1: C - 92, kind: 'muret' });
  for (const [s0, s1, at] of [[leave + 18, leave + 96, 92], [join - 96, join + 4, C - 92]] as const) {
    const pts: [number, number][] = [];
    for (let s = s0; s <= s1 + 0.1; s += 3) {
      const w = main.widths(s, -1);
      let d = w.half + w.shoulder + 0.32;
      for (let e = 3; e < 30; e += 0.25) {
        const [x, y] = main.point(s, -e);
        const u = cape.foot(x, y, 0, cape.n - 1);
        if (u < 1 || u > cape.n - 2) continue;
        cape.height(x, y, u);
        if (cape.f[7] < cape.f[8] + 1.2 && Math.abs((s < 6200 ? s - leave : s - join + C) - u * cape.ds) < 40) d = Math.max(d, e);
      }
      pts.push(P(s, -d));
    }
    // Le raccord au muret de l'ancienne route.
    const [x, y] = cape.point(at, -(cape.widths(at, -1).half + cape.widths(at, -1).shoulder + 0.32));
    if (at < C / 2) {
      while (pts.length && Math.hypot(pts[pts.length - 1][0] - x, pts[pts.length - 1][1] - y) > Math.hypot(pts[Math.max(0, pts.length - 2)][0] - x, pts[Math.max(0, pts.length - 2)][1] - y)) pts.pop();
      pts.push([x, y]);
    } else {
      while (pts.length > 1 && Math.hypot(pts[0][0] - x, pts[0][1] - y) > Math.hypot(pts[1][0] - x, pts[1][1] - y)) pts.shift();
      pts.unshift([x, y]);
    }
    keep({ road: 0, side: -1, s0, s1, kind: 'muret' }, wallThrough(ground, pts, { kind: 'concrete', height: 0.78, thickness: 0.44, step: 3 }));
  }
  // Côté terre : la falaise où elle se dresse au bord de la plateforme, sinon un mur de pierre sèche, par endroits.
  const faces: CornicheMap['faces'] = [];
  const covered = (s: number): boolean => VAULTS.some((v) => s > v.s0 - 5 && s < v.s1 + 5) || (s > v0 - 6 && s < v1 + 6) || (s > WORKS.bridge[0] - 6 && s < WORKS.bridge[1] + 6);
  roads.forEach((r, k) => {
    for (const side of [1, -1] as const) {
      type Edge = 'rock' | 'dry' | 'void' | null;
      let from = -1;
      let last = null as Edge;
      const close = (s: number): void => {
        if (from < 0 || last === null) return;
        if (s - from > 8) {
          if (last === 'rock') {
            walls.push(wallAlong(ground, { road: r, side, s0: from, s1: s, offset: (t) => r.widths(t, side).platform + 1.15, kind: 'rock', height: 2.4, thickness: 0.5, step: 3 }));
            faces.push({ road: k as 0 | 1, side, s0: from, s1: s });
          } else put({ road: k as 0 | 1, side, s0: from, s1: s, kind: last === 'void' ? 'rail' : 'dry' });
        }
      };
      const from0 = k === 0 ? 6 : 110, to = k === 0 ? L - 6 : C - 118;
      for (let s = from0; s <= to + 3; s += 3) {
        let now = null as Edge;
        if (s <= to && !(k === 0 && covered(s)) && !(k === 0 && s > w0 - 12 && s < w1 + 12)) {
          const w = r.widths(s, side);
          const a = r.point(s, side * (w.platform + 0.8)), b = r.point(s, side * (w.platform + 3.6));
          const other = ground.branches(b[0], b[1]).some((q) => q.road !== k && Math.abs(q.d) < q.platform + 3);
          const rise = (ground.height(b[0], b[1]) - ground.height(a[0], a[1])) / 2.8;
          if (!other) {
            if (rise > 0.72) now = 'rock';
            else if (side === 1 && rise < -0.5) now = 'void';
            else if (side === 1 && k === 0 && noise2(s / 70, 3, 61) > 0.12 && Math.abs(rise) < 0.5) now = 'dry';
          }
        }
        if (now !== last) {
          close(s);
          from = s;
          last = now;
        }
      }
    }
  });

  // ── Le village ──
  const blocks: Block[] = [];
  {
    const v = new Rng(77);
    const row = (side: 1 | -1, s0: number, s1: number): void => {
      for (let s = s0; s < s1; ) {
        const l = v.range(6.6, 10.4), w = v.range(7.5, 9.5), h = v.pick([6.2, 6.4, 8.9, 9.2, 6.3]);
        const mid = s + l / 2;
        const off = main.widths(mid, side).half + 1.62 + w / 2;
        const [x, y] = main.point(mid, side * off);
        blocks.push({ kind: 'front', x, y, heading: main.heading(mid) + (side > 0 ? 0 : Math.PI), l, w, h, seed: blocks.length + 1 });
        s += l + (v.next() < 0.2 ? 2.2 : 0.06);
      }
    };
    row(1, 5300, 5352);
    row(1, 5402, 5496);
    row(-1, 5412, 5480);
    // L'église au fond de la place, des maisons derrière.
    const c = main.point(5380, 37);
    blocks.push({ kind: 'church', x: c[0], y: c[1], heading: main.heading(5378) + Math.PI / 2, l: 19, w: 9, h: 8.5, seed: 3 });
    for (const [s, d, a] of [[5318, 27, 0.1], [5344, 30, -0.2], [5410, 30, 0.3], [5432, 26, 0], [5462, 27, -0.1], [5486, 30, 0.2], [5452, 46, 0.15], [5420, 50, -0.1], [5334, 50, 0.1], [5302, 46, 0.3], [5520, 24, 0], [5540, 40, 0.4], [5270, 30, 0.2], [5246, 22, 0]] as const) {
      const p = main.point(s, d);
      const b: Block = { kind: 'house', x: p[0], y: p[1], heading: main.heading(s) + a, l: v.range(8, 12), w: v.range(7, 8.5), h: v.pick([3.4, 6.2, 6.4]), seed: 40 + blocks.length };
      if (blocks.some((o) => Math.hypot(o.x - b.x, o.y - b.y) < 0.5 * (o.l + b.l))) continue;
      blocks.push(b);
    }
    // Des cabanons et un mas, le long de la route.
    for (const [s, d, kind, l, w, h] of [[160, 34, 'mas', 14, 8, 5.8], [790, 40, 'cabanon', 6, 4.6, 2.7], [1560, 24, 'cabanon', 5.4, 4.2, 2.6], [2160, 30, 'cabanon', 6.4, 4.6, 2.7], [4990, 30, 'mas', 13, 8, 5.6], [6880, 34, 'cabanon', 6, 4.4, 2.7], [7440, 36, 'mas', 12, 8, 5.4], [8700, 30, 'cabanon', 6.2, 4.6, 2.7], [9260, 30, 'mas', 14, 8.5, 5.8], [9520, 32, 'cabanon', 6, 4.4, 2.7]] as const) {
      const p = main.point(s, d);
      if (clearance(ground, p[0], p[1]) < 8) continue;
      blocks.push({ kind, x: p[0], y: p[1], heading: main.heading(s), l, w, h, seed: Math.round(s) });
    }
    for (const b of blocks) walls.push(blockWall(ground, b));
    // Le parapet du quai, de part et d'autre de la rue.
    for (const [s0, s1] of [[5284, 5414], [5472, w1 + 8]] as const) {
      keep({ road: 0, side: -1, s0, s1, kind: 'muret' }, wallAlong(ground, { road: main, side: -1, s0, s1, offset: (s) => main.widths(s, -1).half + 2.05 - 0.8 * smooth(w1 - 6, w1 + 8, s) - 0.8 * smooth(5292, 5284, s), kind: 'concrete', height: 0.8, thickness: 0.4, step: 3 }));
    }
  }

  // ── Le couvert ──
  const { terrain, inland } = relief;
  const nearRoad = (x: number, y: number): boolean => ground.branches(x, y).length > 0;
  const blockedBy = (x: number, y: number): boolean => blocks.some((b) => Math.abs(b.x - x) < 0.6 * b.l + 3 && Math.abs(b.y - y) < 0.6 * b.l + 3);
  const tunnelTop = (x: number, y: number): boolean => ground.branches(x, y).some((b) => b.road === 0 && Math.abs(b.d) < 13 && VAULTS.some((v) => b.u * main.ds > v.s0 - 14 && b.u * main.ds < v.s1 + 14));
  const plants: Plant[] = scatter(ground, {
    box: { x0: BOX.x0 + 40, x1: BOX.x1 - 40, y0: BOX.y0 + 40, y1: BOX.y1 - 40 }, spacing: 10.2, seed: 271, clear: 2.2, blocked: (x, y) => blockedBy(x, y) || tunnelTop(x, y),
    pick: (x, y, rng) => {
      const D = inland.height(x, y);
      if (D < 9 || D > 460) return null;
      terrain.at(x, y);
      const z = terrain.f[0], slope = Math.hypot(terrain.f[1], terrain.f[2]);
      if (z < 3 || slope > 1.25) return null;
      // Serré près des routes, clair au loin.
      const far = smooth(150, 420, D);
      if (hash2(Math.round(x), Math.round(y), 279) < 0.62 * far) return null;
      const grove = fbm(x / 130, y / 130, 3, 281), open = smooth(0.1, -0.25, grove);
      const u = rng.next(), t = rng.next();
      const p = (0.24 + 0.3 * smooth(0, 0.35, grove)) * (1 - 0.75 * open) * (1 - 0.55 * smooth(0.7, 1.2, slope));
      if (u < p) return { species: t < 0.42 ? 'parasol' : t < 0.58 ? 'maritime' : t < 0.78 ? 'holm' : 'bush', scale: t < 0.42 ? rng.range(0.62, 1.1) : t < 0.58 ? rng.range(0.55, 0.9) : t < 0.78 ? rng.range(0.5, 0.95) : rng.range(0.6, 1.1) };
      return u < p + 0.2 * (1 - far) ? { species: 'bush', scale: rng.range(0.28, 0.75) } : null;
    },
  });
  // Les platanes de la place, les cyprès, les pins de la pinède et du belvédère.
  const tree = (s: number, d: number, species: Plant['species'], scale: number, seed: number): void => {
    const [x, y] = main.point(s, d);
    if (blocks.some((b) => Math.hypot(b.x - x, b.y - y) < 0.5 * Math.max(b.l, b.w) + 0.6)) return;
    plants.push({ x, y, z: ground.height(x, y), species, scale, yaw: hash2(seed, 1, 291) * 6.283, tint: hash2(seed, 2, 291) });
  };
  for (const [k, [s, d]] of ([[5362, 12], [5372, 18], [5388, 18], [5396, 11], [5364, 22], [5392, 25]] as const).entries()) tree(s, d, 'oak', 0.56, k);
  for (let k = 0; k < 26; k++) tree(24 + k * 14 + 5 * hash2(k, 3, 293), (k % 2 ? 1 : -1) * (9.4 + 5 * hash2(k, 4, 293)), 'parasol', 0.85 + 0.4 * hash2(k, 5, 293), 20 + k);
  for (let k = 0; k < 7; k++) tree(b0 + 14 + k * 12, -(24 + 3 * hash2(k, 6, 293)), 'parasol', 0.7 + 0.3 * hash2(k, 7, 293), 60 + k);
  for (const [k, b] of blocks.entries()) if (b.kind === 'mas') for (let j = 0; j < 4; j++) {
    const c = Math.cos(b.heading), n = Math.sin(b.heading), u = -b.l / 2 - 2 + j * (b.l / 3 + 1), w = -b.w / 2 - 3.5;
    const x = b.x + c * u - n * w, y = b.y + n * u + c * w;
    if (clearance(ground, x, y) > 1) plants.push({ x, y, z: ground.height(x, y), species: 'cypress', scale: 0.8 + 0.3 * hash2(k, j, 295), yaw: j, tint: hash2(k, j, 296) });
  }
  // Les éboulis, au pied des parois et sur la pente ; les rochers du rivage.
  const rocks: CornicheMap['rocks'] = [];
  for (let k = 0; k < 15000; k++) {
    const on = k % 5 === 0 ? cape : main;
    const s = hash2(k, 1, 301) * on.length, d = (hash2(k, 2, 301) - 0.5) * 170;
    const [x, y] = on.point(s, d);
    const c = clearance(ground, x, y);
    if (c < 0.9 || blockedBy(x, y) || tunnelTop(x, y)) continue;
    terrain.at(x, y);
    const z = terrain.f[0], slope = Math.hypot(terrain.f[1], terrain.f[2]);
    if (z < -0.8) continue;
    const wet = smooth(3, 0.5, z), steep = smooth(0.6, 1.3, slope);
    const here = 0.1 + 0.55 * wet + 0.4 * steep;
    if (hash2(k, 3, 301) > here * smooth(-0.15, 0.35, fbm(x / 36, y / 36, 2, 311))) continue;
    const big = hash2(k, 4, 301);
    rocks.push({ x, y, z: ground.height(x, y), size: 0.22 + 0.8 * big * big + (c > 5 && big > 0.93 ? 1.5 * hash2(k, 5, 301) : 0) + 0.7 * wet * big, yaw: hash2(k, 6, 301) * 6.283, kind: Math.floor(hash2(k, 7, 301) * 3) });
  }
  posts.push(...trunks(ground, plants.filter((p) => p.species !== 'bush' && nearRoad(p.x, p.y)), 22));
  for (const r of rocks) if (r.size > 0.5 && clearance(ground, r.x, r.y) < 14) posts.push({ at: [r.x, r.y, r.z], radius: r.size * 0.8, height: r.size });

  // ── Les objets ──
  const props: Prop[] = [];
  // Un petit chantier dans la chaussée refaite.
  for (let k = 0; k < 9; k++) {
    const p = P(1880 + k * 4, -3.35);
    props.push(propAt(ground, p[0], p[1], 0, 'cone'));
  }
  for (const s of [1872, 1920]) {
    const p = P(s, -3.4);
    props.push(propAt(ground, p[0], p[1], main.heading(s), 'board'));
  }
  for (const [s, d] of [[5300, -4.3], [5306, -4.3], [5460, 4.2]] as const) {
    const p = P(s, d);
    props.push(propAt(ground, p[0], p[1], 0, 'cone'));
  }

  // ── Les tracés ──
  // Aucune porte entre la fourche et la jonction : on choisit le tunnel ou le cap.
  // Les deux bouts sont barrés : la dernière porte laisse de quoi s'arrêter (185 m ; de 200 km/h, il en faut 160).
  const between = [960, 1480, 2850, WORKS.crest + 30, 4310, 5290, 5750, 6760, 7600, 8400];
  const gatesOf = (first: number, last: number): [number, number][] => [first, ...between, last].map((s) => [0, s]);
  const east = chain([[main, 36, L - 46]], gatesOf(60, L - 190));
  const back = chain([[main, 36, L - 46]], gatesOf(190, L - 70));
  const west: Route = { line: [...back.line].reverse(), closed: false, halfWidth: Float32Array.from(back.halfWidth).reverse(), gates: [...back.gates].reverse().map((g) => back.line.length - 1 - g) };
  // L'ancienne route, chronométrée à part : du musoir de la fourche au bout de la jonction.
  const old = chain([[cape, 112, C], [main, join, 6900]], [[0, 160], [0, 372], [0, 640], [0, 850], [0, 1130], [1, 6850]]);

  const onEast = rescueOn(east), onOld = rescueOn(old);
  const built = finishMap('corniche', ground, {
    bounds: { x0: BOX.x0 + 60, x1: BOX.x1 - 60, y0: BOX.y0 + 60, y1: BOX.y1 - 60 },
    walls, posts, props,
    spawns: [poseOn(ground, main, 50, -1.8), poseOn(ground, main, 40, 1.8), poseOn(ground, main, 1500, -1.8), poseOn(ground, main, b0 + 40, -11), poseOn(ground, main, 4380, -1.8), poseOn(ground, main, 5560, -1.6), poseOn(ground, main, 6830, -1.8), poseOn(ground, cape, 138, -1), poseOn(ground, main, 8420, -1.8), poseOn(ground, main, L - 54, 1.8, true)],
    routes: [east, old, west],
    // Sur la route la plus proche, l'ancienne ou la nouvelle.
    rescue: (x, y) => {
      const a = onEast(x, y), b = onOld(x, y);
      const d = (p: typeof a): number => Math.hypot(p.position[0] - x, p.position[1] - y);
      return d(b) < d(a) ? b : a;
    },
    water: -0.3,
    ceiling: (x, y) => {
      for (const b of ground.branches(x, y)) {
        if (b.road !== 0) continue;
        const s = b.u * main.ds;
        for (const v of VAULTS) if (s > v.s0 && s < v.s1 && Math.abs(b.d) < v.half + 0.6) return main.point(s, b.d)[2] + vaultAt(v, b.d);
      }
      return Infinity;
    },
    tunnel: {
      half: VAULTS[0].half,
      rise: VAULTS[0].top,
      // La galerie est ouverte d'un côté : elle ne renvoie presque rien.
      inside: (x, y) => {
        let t = 0;
        for (const b of ground.branches(x, y)) {
          if (b.road !== 0) continue;
          const s = b.u * main.ds;
          for (const v of VAULTS) if (Math.abs(b.d) < v.half + 0.6) t = Math.max(t, (v.name === 'tunnel' ? 1 : 0.2) * Math.min(smooth(v.s0 - 8, v.s0 + 22, s), smooth(v.s1 + 8, v.s1 - 22, s)));
        }
        return t;
      },
    },
  });
  return { ...built, main, cape, relief, leave, join, guards, blocks, plants, rocks, faces, turn, straight, free, shore };
}

/** Un tracé fait de morceaux de routes mis bout à bout ; les portes : [morceau, abscisse]. */
function chain(parts: readonly (readonly [Road, number, number])[], gates: readonly (readonly [number, number])[]): Route {
  const line: Route['line'] = [], half: number[] = [], starts: { from: number; s0: number; s1: number; n: number }[] = [];
  parts.forEach(([road, s0, s1], k) => {
    const n = Math.max(2, Math.round((s1 - s0) / 3));
    starts.push({ from: line.length - (k ? 1 : 0), s0, s1, n });
    for (let i = k ? 1 : 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      line.push(road.point(s));
      half.push(Math.min(road.widths(s, 1).half, road.widths(s, -1).half));
    }
  });
  return { line, closed: false, halfWidth: Float32Array.from(half), gates: gates.map(([k, s]) => { const p = starts[k]; return p.from + Math.round(((s - p.s0) / (p.s1 - p.s0)) * p.n); }) };
}
