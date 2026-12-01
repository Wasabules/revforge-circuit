// Le plan de Ville-Basse : ses rues, ses îlots, ses reliefs de chaussée et ce qui borde ses trottoirs. Des données et des fonctions pures : la carte en
// tire la physique, le décor le dessin. x vers l'est, y vers le nord ; on roule à droite.
import { arcPoints, rectPoints, type BlockSpec, type Drop, type OutlinePoint } from '../kit/blocks.ts';
import { clamp, smooth } from '../kit/num.ts';

export const CITY = { x0: -96, x1: 960, y0: -128, y1: 704 };

/** Une rue droite : son axe (`c`), sa demi-largeur, de `a` à `b` le long de l'autre coordonnée. */
export interface Street {
  id: string;
  fr: string;
  axis: 'x' | 'y';
  c: number;
  half: number;
  a: number;
  b: number;
  surface: 'asphalt' | 'cobble';
  lamp: 'mast' | 'lantern' | 'twin' | 'arm';
}
export const STREETS: readonly Street[] = [
  { id: 'boulevard', fr: 'BOULEVARD DES FORGES', axis: 'x', c: 0, half: 8.8, a: 0, b: 840, surface: 'asphalt', lamp: 'twin' },
  { id: 'ecluse', fr: 'RUE DE LA VANNE', axis: 'x', c: 140, half: 4.5, a: 0, b: 905, surface: 'asphalt', lamp: 'arm' },
  { id: 'lampistes', fr: 'RUE DES LAMPISTES', axis: 'x', c: 285, half: 4.5, a: 0, b: 905, surface: 'asphalt', lamp: 'arm' },
  { id: 'horloge', fr: "RUE DE L'HORLOGE", axis: 'x', c: 430, half: 5, a: 0, b: 840, surface: 'asphalt', lamp: 'mast' },
  { id: 'butte', fr: 'RUE SOUS LA BUTTE', axis: 'x', c: 575, half: 5, a: 0, b: 840, surface: 'asphalt', lamp: 'mast' },
  { id: 'quai', fr: 'QUAI DES BRUMES', axis: 'y', c: 0, half: 5, a: 0, b: 575, surface: 'asphalt', lamp: 'mast' },
  { id: 'cordier', fr: 'RUE DU CORDIER', axis: 'y', c: 170, half: 4.5, a: 0, b: 430, surface: 'asphalt', lamp: 'arm' },
  { id: 'verriers', fr: 'RUE DES VERRIERS', axis: 'y', c: 330, half: 4.5, a: -70, b: 575, surface: 'asphalt', lamp: 'mast' },
  { id: 'puits', fr: 'RUE DU PUITS', axis: 'y', c: 480, half: 4, a: 0, b: 640, surface: 'asphalt', lamp: 'lantern' },
  { id: 'arsenal', fr: 'RUE DES ATELIERS', axis: 'y', c: 640, half: 5, a: -70, b: 575, surface: 'asphalt', lamp: 'mast' },
  { id: 'tanneurs', fr: 'RUE DES TANNEURS', axis: 'y', c: 840, half: 4.4, a: -70, b: 575, surface: 'cobble', lamp: 'lantern' },
];
export const street = (id: string): Street => STREETS.find((s) => s.id === id)!;
const X = STREETS.filter((s) => s.axis === 'y'), Y = STREETS.filter((s) => s.axis === 'x');

/** La place : sa fontaine, son kiosque à musique, son café, ses parterres en couronne. */
export const PLAZA = { x: 405, y: 357 } as const;
export const BANDSTAND = { x: 374, y: 391, heading: 0.8 } as const;
export const CAFE = { x: 437, y: 393.5 } as const;
export const BED = { r0: 15.4, r1: 19.6, half: 0.52 } as const;
/** Les bacs d'un café, dans son repère : leur milieu, leur sens. */
export const CAFE_BOXES: readonly (readonly [number, number, boolean])[] = [
  ...[-7.4, -4.95, -2.5, 0, 2.5, 4.95, 7.4].map((x) => [x, 6.2, true] as const),
  ...[-1.6, 0.7, 3].flatMap((y) => [[-8.4, y, false], [8.4, y, false]] as const),
];
/** La hauteur de leur terre. */
export const BOX_SOIL = 0.5;
/** Le rond-point : son îlot, et le bord de sa chaussée. */
export const ROUNDABOUT = { x: 840, y: 0, inner: 12.5, outer: 23.5 };
/** Le tunnel sous la butte, le pont du bassin. */
export const TUNNEL = { x0: 78, x1: 276, y: 575, half: 5, walk: 1.1, height: 5.1, hill: 11.5 };
export const BRIDGE = { y0: 350, y1: 374, x0: 9.4, x1: 92, ramp: 34, rise: 2.1, water: -2.6 };
export const CANAL = { x0: -62, x1: -9.6 };
/** Les pavés de la rue des Tanneurs. */
export const COBBLED = { x: 840, y0: 33, y1: 274, half: 4.4 };

/** Le relief : la ville basse au bord du canal, la ville haute au nord-est. */
export function relief(x: number, y: number): number {
  const low = 2.4 * smooth(10, 250, y) + 1.4 * smooth(400, 600, y);
  const high = 8.6 * smooth(16, 292, y) + 7.2 * smooth(296, 590, y);
  const w = smooth(6, 322, x);
  let z = low + (high - low) * w;
  // Le pont : un dos d'âne de 2 m sur le quai.
  const up = smooth(BRIDGE.y0 - BRIDGE.ramp - 4, BRIDGE.y0 + 2, y) * (1 - smooth(BRIDGE.y1 - 2, BRIDGE.y1 + BRIDGE.ramp + 4, y));
  if (up > 0) z += BRIDGE.rise * up * (1 - smooth(14, 44, x < 0 ? -x : x));
  return z;
}

const E = 4.4;
const arcNE = (sx: 1 | -1, sy: 1 | -1): OutlinePoint[] => {
  // Le coin que le rond-point échancre, du sud-ouest (sx, sy : de quel côté du rond-point est l'îlot).
  const R = ROUNDABOUT.outer, bx = Math.sqrt(R * R - 8.8 * 8.8), by = Math.sqrt(R * R - E * E);
  const a0 = (Math.atan2(8.8, bx) * 180) / Math.PI, a1 = (Math.atan2(by, E) * 180) / Math.PI;
  const pts: OutlinePoint[] = [[bx, 8.8, 5], ...arcPoints(0, 0, R, a0, a1, 3), [E, by, 5]];
  const q = pts.map(([x, y, r]) => [840 + sx * x, sy * y, r] as OutlinePoint);
  return sx * sy > 0 ? q.reverse() : q;
};

const OUT = { w: CITY.x0 + 8, e: CITY.x1 - 8, s: CITY.y0 + 8, n: CITY.y1 - 8 };

export const BLOCKS: readonly BlockSpec[] = [
  // Première rangée, au nord du boulevard.
  { name: 'A1', kind: 'built', points: rectPoints(5, 8.8, 165.5, 135.5, [8, 6, 8, 6]) },
  { name: 'B1', kind: 'built', points: rectPoints(174.5, 8.8, 325.5, 135.5, [8, 6, 5, 5]) },
  { name: 'C1', kind: 'built', points: rectPoints(334.5, 8.8, 476, 135.5, [6, 6, 5, 5]) },
  { name: 'D1', kind: 'built', points: rectPoints(484, 8.8, 635, 135.5, [6, 6, 5, 5]) },
  { name: 'E1', kind: 'built', points: [[645, 8.8, 6], ...arcNE(-1, 1), [835.6, 135.5, 5], [645, 135.5, 5]] },
  // Deuxième rangée.
  { name: 'A2', kind: 'built', points: rectPoints(5, 144.5, 165.5, 280.5, [8, 5, 5, 5]) },
  { name: 'B2', kind: 'park', points: rectPoints(174.5, 144.5, 325.5, 280.5, 6), walk: 3.4 },
  { name: 'C2', kind: 'built', points: rectPoints(334.5, 144.5, 476, 280.5, 5) },
  { name: 'D2', kind: 'built', points: rectPoints(484, 144.5, 635, 280.5, 5) },
  { name: 'E2', kind: 'built', points: rectPoints(645, 144.5, 835.6, 280.5, [5, 5, 8, 6]) },
  // Troisième rangée.
  { name: 'A3', kind: 'built', points: rectPoints(5, 289.5, 165.5, 425, 5) },
  { name: 'B3', kind: 'built', points: rectPoints(174.5, 289.5, 325.5, 425, 5) },
  { name: 'C3', kind: 'plaza', points: rectPoints(334.5, 289.5, 476, 425, 8), curb: 0.02, walk: 6 },
  { name: 'D3', kind: 'built', points: rectPoints(484, 289.5, 635, 425, [5, 6, 8, 6]) },
  { name: 'E3', kind: 'built', points: rectPoints(645, 289.5, 835.6, 425, [8, 5, 5, 5]) },
  // Quatrième rangée, au pied de la butte.
  { name: 'AB4', kind: 'built', points: rectPoints(5, 435, 325.5, 570, [6, 5, 8, 8]) },
  { name: 'C4', kind: 'built', points: rectPoints(334.5, 435, 476, 570, [8, 5, 5, 5]) },
  { name: 'D4', kind: 'built', points: rectPoints(484, 435, 635, 570, 5) },
  { name: 'E4', kind: 'built', points: rectPoints(645, 435, 835.6, 570, [5, 5, 8, 5]) },
  // Le tour : le quai, le nord, l'est, le sud. Des rues en sortent et finissent en impasse.
  { name: 'OW', kind: 'quay', points: [[325.5, -8.8, 5], [-5, -8.8, 15], [-5, 580, 17], [476, 580, 5], [476, OUT.n, 1], [OUT.w, OUT.n, 1], [OUT.w, OUT.s, 1], [325.5, OUT.s, 1]] },
  { name: 'ONE', kind: 'built', points: [[484, 580, 5], [844.4, 580, 15], [844.4, 289.5, 5], [OUT.e, 289.5, 1], [OUT.e, OUT.n, 1], [484, OUT.n, 1]] },
  { name: 'OE2', kind: 'built', points: [[844.4, 280.5, 5], [844.4, 144.5, 5], [OUT.e, 144.5, 1], [OUT.e, 280.5, 1]] },
  { name: 'OE1', kind: 'built', points: [[844.4, 135.5, 5], ...eastArc(), [844.4, OUT.s, 1], [OUT.e, OUT.s, 1], [OUT.e, 135.5, 1]] },
  { name: 'S2', kind: 'built', points: [[334.5, OUT.s, 1], [635, OUT.s, 1], [635, -8.8, 5], [334.5, -8.8, 5]] },
  { name: 'S3', kind: 'built', points: [[645, OUT.s, 1], [835.6, OUT.s, 1], ...arcNE(-1, -1), [645, -8.8, 6]] },
  // Le terre-plein du boulevard, coupé aux carrefours, et l'îlot du rond-point.
  ...[[16, 158], [183, 318], [342, 468], [491, 627], [653, 803]].map(([a, b], i): BlockSpec => ({ name: `M${i}`, kind: 'median', points: rectPoints(a, -1.6, b, 1.6, 1.55), curb: 0.1, walk: 0.4 })),
  { name: 'R', kind: 'island', points: arcPoints(ROUNDABOUT.x, ROUNDABOUT.y, ROUNDABOUT.inner, 0, 360, 10), curb: 0.07, walk: 2.2 },
];

function eastArc(): OutlinePoint[] {
  const R = ROUNDABOUT.outer, by = Math.sqrt(R * R - E * E), a = (Math.atan2(by, E) * 180) / Math.PI;
  return [[840 + E, by, 5], ...arcPoints(840, 0, R, a, -a, 7), [840 + E, -by, 5]];
}

/** Le retrait des façades derrière la bordure, par îlot : un nombre, ou un par côté. */
export function setbacks(b: BlockSpec): number | number[] {
  const south = (n: number): number[] => b.points.map((p, i) => {
    const q = b.points[(i + 1) % b.points.length];
    return Math.abs(p[1]) < 9 && Math.abs(q[1]) < 9 && p[0] < 819 && q[0] < 819 ? n : 3;
  });
  // Le boulevard a de larges trottoirs.
  return b.points.some((p) => Math.abs(p[1]) < 9) && b.kind !== 'median' ? south(5) : 3;
}

export interface Crossing {
  x: number;
  y: number;
  /** La direction de la rue. */
  ex: number;
  ey: number;
  /** La demi-largeur de la rue, celle du passage le long de la rue. */
  half: number;
  width: number;
  street: string;
}

/** Les carrefours : où une rue nord-sud en coupe une est-ouest. */
export const JUNCTIONS = X.flatMap((v) => Y.filter((h) => v.c >= h.a - 1 && v.c <= h.b + 1 && h.c >= v.a - 1 && h.c <= v.b + 1).map((h) => ({ x: v.c, y: h.c, v, h })));

/** Les passages pour piétons : à chaque bras de carrefour, passé l'arrondi de la bordure. */
export const CROSSINGS: readonly Crossing[] = JUNCTIONS.flatMap(({ x, y, v, h }) => {
  const out: Crossing[] = [];
  const round = x === ROUNDABOUT.x && y === ROUNDABOUT.y;
  const arm = (s: Street, sign: 1 | -1, other: Street): void => {
    const at = s.axis === 'x' ? x : y;
    const far = sign > 0 ? s.b - at : at - s.a;
    if (far < 24) return;
    const off = (round ? ROUNDABOUT.outer + 6 : other.half + 9) * sign;
    const p = at + off;
    out.push(s.axis === 'x' ? { x: p, y: s.c, ex: 1, ey: 0, half: s.half, width: 3, street: s.id } : { x: s.c, y: p, ex: 0, ey: 1, half: s.half, width: 3, street: s.id });
  };
  for (const sign of [1, -1] as const) {
    arm(h, sign, v);
    arm(v, sign, h);
  }
  return out;
});

/** Les garages : un bateau, une porte cochère. */
export const DRIVEWAYS: readonly { x: number; y: number; ex: number; ey: number }[] = [
  [60, 140 + 4.5, 1, 0], [118, 140 - 4.5, 1, 0], [250, 140 + 4.5, 1, 0], [560, 140 - 4.5, 1, 0], [720, 140 + 4.5, 1, 0],
  [705, 285 + 4.5, 1, 0], [760, 285 - 4.5, 1, 0], [400, 285 - 4.5, 1, 0], [560, 285 + 4.5, 1, 0], [90, 285 + 4.5, 1, 0],
  [590, 430 - 5, 1, 0], [545, 430 + 5, 1, 0], [430, 430 + 5, 1, 0], [250, 430 - 5, 1, 0], [740, 430 + 5, 1, 0],
  [170 + 4.5, 80, 0, 1], [170 - 4.5, 210, 0, 1], [330 + 4.5, 505, 0, 1], [330 - 4.5, 520, 0, 1], [640 + 5, 350, 0, 1], [640 - 5, 380, 0, 1], [640 + 5, 80, 0, 1],
  [5, 90, 0, 1], [5, 230, 0, 1], [5, 470, 0, 1], [840 - 4.4, 120, 0, 1], [840 + 4.4, 190, 0, 1], [840 - 4.4, 350, 0, 1],
].map(([x, y, ex, ey]) => ({ x, y, ex, ey }));

export const DROPS: readonly Drop[] = [
  ...CROSSINGS.map((c): Drop => ({ x: c.x, y: c.y, ex: c.ex, ey: c.ey, half: c.width / 2 + 0.2, reach: c.half + 4 })),
  ...DRIVEWAYS.map((d): Drop => ({ ...d, half: 1.7, reach: 4 })),
];

/** Les ralentisseurs : sur la boucle, rue des Lampistes et rue du Cordier ; un plateau rue de l'Horloge. */
export const TABLES = [
  { x: 790, y: 285, ex: 1, ey: 0, length: 4.6, ramp: 1.3, height: 0.1, half: 4.5 },
  { x: 735, y: 285, ex: 1, ey: 0, length: 4.6, ramp: 1.3, height: 0.1, half: 4.5 },
  { x: 685, y: 285, ex: 1, ey: 0, length: 4.2, ramp: 1.1, height: 0.1, half: 4.5 },
  { x: 170, y: 70, ex: 0, ey: 1, length: 4.2, ramp: 1.1, height: 0.1, half: 4.5 },
  { x: 560, y: 430, ex: 1, ey: 0, length: 9, ramp: 2.4, height: 0.1, half: 5 },
  { x: 250, y: 285, ex: 1, ey: 0, length: 4.6, ramp: 1.3, height: 0.1, half: 4.5 },
  { x: 480, y: 215, ex: 0, ey: 1, length: 4.6, ramp: 1.3, height: 0.1, half: 4 },
] as const;

/** La distance au bord d'un carrefour le long d'une rue : pour n'y mettre ni plaque, ni voiture garée, ni ligne. */
export function junctionDistance(s: Street, t: number): number {
  let d = 1e9;
  for (const j of JUNCTIONS) {
    if (j.v !== s && j.h !== s) continue;
    const at = s.axis === 'x' ? j.x : j.y, other = s.axis === 'x' ? j.v : j.h;
    const round = j.x === ROUNDABOUT.x && j.y === ROUNDABOUT.y;
    d = Math.min(d, Math.abs(t - at) - (round ? ROUNDABOUT.outer : other.half));
  }
  return d;
}

/** Un point d'une rue : t le long, d à gauche. */
export const onStreet = (s: Street, t: number, d: number): [number, number] => (s.axis === 'x' ? [t, s.c + d] : [s.c - d, t]);

/** Les plaques d'égout. */
export const COVERS: readonly { x: number; y: number; depth: number }[] = STREETS.flatMap((s) => {
  const out: { x: number; y: number; depth: number }[] = [];
  let k = 0;
  for (let t = s.a + 22; t < s.b - 12; t += 31 + ((k * 17) % 11), k++) {
    if (junctionDistance(s, t) < 4 || s.surface === 'cobble') continue;
    if (TABLES.some((q) => Math.abs((q.ex > 0 ? q.x : q.y) - t) < 7 && Math.abs((q.ex > 0 ? q.y : q.x) - s.c) < 1)) continue;
    const lane = s.half > 8 ? (k % 2 ? 5.2 : -5.4) : k % 3 === 0 ? 1.4 : k % 3 === 1 ? -1.9 : -0.4;
    const [x, y] = onStreet(s, t, lane);
    out.push({ x, y, depth: 0.005 + 0.0035 * ((k * 0.37) % 1) });
  }
  return out;
});

// ── La boucle ──

/** Les sommets de la boucle, dans le sens du parcours : est sur le boulevard, rond-point, pavés, butte, tunnel, quai. */
export const LOOP: readonly (readonly [number, number, number, number])[] = [
  [822.5, -5.2, 8, 3], [830.5, -17.7, 11, 3], [857.3, -17.7, 15.5, 2], [857.3, 6, 12, 2], [849.5, 15, 12, 2], [840.8, 18.9, 7, 2],
  [840.8, 285, 10.5, 4], [640, 285, 10.5, 4], [640, 430, 10.5, 4], [330, 430, 10.5, 4], [330, 575, 10.5, 4], [0, 575, 11.5, 4], [0, 140, 11, 4], [170, 140, 10.5, 4], [170, -5.2, 12, 4],
];

/** Où commence et finit chaque demi-largeur roulable. */
export function loopHalf(x: number, y: number): number {
  if (y < 30 && Math.hypot(x - ROUNDABOUT.x, y) < 34) return 4;
  if (Math.abs(y + 5.2) < 2 && x > 176) return 3.4;
  if (Math.abs(x - 840) < 3) return 3.9;
  if (Math.abs(x) < 3 || Math.abs(y - 430) < 3 || Math.abs(y - 575) < 3 || Math.abs(x - 640) < 3) return 4.5;
  return 4;
}

/** La boucle passe-t-elle près d'ici : on n'y gare pas de voiture sur la chaussée. */
export function nearLoop(x: number, y: number): boolean {
  const n = LOOP.length;
  for (let i = 0; i < n; i++) {
    const a = LOOP[i], b = LOOP[(i + 1) % n];
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / l2, 0, 1);
    if (Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y) < 9) return true;
  }
  return false;
}
