// Le plan du Port Mauve : le quai, ses piles de conteneurs, ses grues, son hangar, ses rampes, et les deux tracés. x vers l'est le long du quai, y vers
// la terre ; le bassin est au sud de y = 0.

import type { ClosedBodyId } from '../../cars/physics.ts';

export const DOCK = { x0: -256, x1: 256, y0: -128, y1: 256 };
/** Le bord du quai, ses murs, l'eau. */
export const QUAY = { west: -238, east: 238, north: 212, edge: 0, muret: 0.75, water: -3.2 };
/** Les rails des portiques. */
export const RAILS = [9, 29] as const;
export const CRANES = [-128, -16, 92] as const;
export const CRANE_HALF = 8;

/** Une pile de conteneurs : son coin, ses rangs, ses étages (par conteneur). */
export interface Stack {
  x: number;
  y: number;
  /** Conteneurs de 12,2 m bout à bout, deux de front. */
  count: number;
  wide: 1 | 2;
  heading: 0 | 1;
  seed: number;
}
export const BOX = { l: 12.19, w: 2.44, h: 2.59, pitch: 12.5 };
/** Les rangées de la cour : deux de front, coupées d'une allée. */
export const ROWS = [56, 70.5, 85, 99.5, 114, 128.5, 143] as const;
export const AISLE = 20;
export const STACKS: readonly Stack[] = [
  ...ROWS.flatMap((y, k): Stack[] => [
    { x: AISLE - 5.5 - 6 * BOX.pitch, y, count: 6, wide: 2, heading: 0, seed: 10 + k },
    { x: AISLE + 5.5, y, count: 6, wide: 2, heading: 0, seed: 30 + k },
  ]),
  // Le passage étroit, au bord du quai.
  { x: 158, y: 8.4, count: 4, wide: 1, heading: 0, seed: 50 },
  // L'est : des piles isolées.
  { x: 190, y: 40, count: 2, wide: 2, heading: 1, seed: 61 },
  { x: 134, y: 196, count: 3, wide: 2, heading: 0, seed: 62 },
  { x: -84, y: 200, count: 2, wide: 1, heading: 0, seed: 63 },
  { x: -236, y: 70, count: 3, wide: 1, heading: 1, seed: 64 },
  { x: 140, y: 60, count: 2, wide: 1, heading: 1, seed: 65 },
];
/** L'emprise d'une pile : milieu, demi-longueurs. */
export function footprint(s: Stack): { x: number; y: number; hx: number; hy: number } {
  const l = s.count * BOX.pitch - (BOX.pitch - BOX.l), w = s.wide * (BOX.w + 0.08);
  return s.heading === 0 ? { x: s.x + l / 2, y: s.y, hx: l / 2, hy: w / 2 } : { x: s.x, y: s.y + l / 2, hx: w / 2, hy: l / 2 };
}

/** Le hangar, ouvert aux deux bouts. */
export const HANGAR = { x0: -12, x1: 52, y: 186, half: 12, height: 8.2 };

/** Les voitures des dockers : où, vers où, laquelle, sa teinte ; et les camions (leur milieu). */
export const PARKED: readonly (readonly [number, number, number, ClosedBodyId, number])[] = [
  [-224.8, 206.4, Math.PI / 2 + 0.03, 'compact', 2], [-217.6, 206.6, Math.PI / 2 - 0.04, 'van', 0], [-203.2, 206.3, -Math.PI / 2 + 0.02, 'retro', 1], [-196, 206.5, Math.PI / 2, 'city', 3],
  [186, 206.4, Math.PI / 2, 'coupe', 3], [193, 206.5, Math.PI / 2 + 0.05, 'city', 1], [207, 206.4, Math.PI / 2 - 0.03, 'compact', 4],
];
export const LORRIES: readonly (readonly [number, number, number, number, number])[] = [[-170, 207.6, 0.015, 0xc9c4b4, 0x7a2f26], [-128, 207.8, -0.02, 0x3a4048, 0x1f4a6a]];

/** Les rampes : un tremplin, un plateau, une longue réception. `ex`, `ey` : le sens du saut. */
export interface Jump {
  x: number;
  y: number;
  ex: number;
  ey: number;
  up: number;
  flat: number;
  down: number;
  height: number;
  half: number;
  side: number;
}
export const JUMPS: readonly Jump[] = [
  { x: -80, y: 106.75, ex: -1, ey: 0, up: 9, flat: 3, down: 16, height: 0.68, half: 3.4, side: 2.2 },
  { x: 176, y: 150, ex: 0, ey: -1, up: 10, flat: 4, down: 18, height: 0.82, half: 3.6, side: 2.5 },
];

/** Le cercle de dérapage : sa borne, son rayon. */
export const CIRCLE = { x: -165, y: 121, r: 14.25, post: 0.55 };

/** Les flaques : milieu, demi-axes, cap. */
export const PUDDLES: readonly (readonly [number, number, number, number, number])[] = [
  [-120, 150, 13, 6, 0.4], [-205, 100, 8, 4, 1.2], [140, 110, 11, 5, 0.8], [205, 150, 14, 6, 0.2], [-40, 40, 16, 4, 0.05], [70, 164, 9, 4, 0.3], [-190, 190, 10, 5, 2.4], [110, 36, 10, 3.5, 0], [215, 80, 7, 4, 1.5], [20, 19, 9, 3, 0.1], [-100, 20, 12, 3, 0.05],
];

/** Le gymkhana, ouvert : départ à l'ouest, arrivée sur le quai. */
export const GYMKHANA: readonly (readonly [number, number, number, number])[] = [
  [-216, 40, 8, 4],
  ...Array.from({ length: 7 }, (_, k) => [-186 + 15 * k, 40 + (k % 2 ? -2.9 : 2.9), 14, 4] as const),
  [-79.5, 43, 9, 3], [-79.5, 63.25, 8, 3], [114, 63.25, 9, 3], [114, 92.25, 9, 3], [AISLE, 92.25, 6.4, 2], [AISLE, 106.75, 5.8, 2],
  // La borne : un tour et quart, à main droite.
  [-179.25, 106.75, 13, 2], [-179.25, 135.25, 13, 2], [-150.75, 135.25, 13, 2], [-150.75, 106.75, 13, 2], [-179.25, 106.75, 13, 2],
  // Les épingles entre barils.
  [-179.25, 160, 8, 2], [-108, 160, 7, 2], [-108, 177, 7, 2], [-160, 177, 7, 2], [-160, 195, 7, 2], [-50, 195, 14, 4], [-28, 186, 14, 4],
  [176, 186, 12, 4], [176, 19, 11, 4], [30, 19, 10, 2],
];

/** La boucle rapide, fermée : le quai sous les portiques, le passage étroit, l'est, le hangar, l'ouest. */
export const FAST: readonly (readonly [number, number, number, number])[] = [
  [126, 21, 26, 8], [152, 3.9, 22, 6], [226, 3.9, 9, 4], [226, 186, 14, 5], [-206, 186, 16, 5], [-206, 21, 14, 5],
];
