// Le plan de la Grande Droite, en mètres : six kilomètres d'enrobé sur l'axe x, une boucle de demi-tour à chaque bout, et de quoi lire où l'on en est.
// Tout se compte depuis le départ de chaque sens : la piste se prend des deux bouts, et se ressemble dans les deux sens.
import { align } from '../kit/align.ts';
import type { AreaSpec } from '../kit/areas.ts';

/** La droite : ses deux départs, sa demi-largeur, et l'écart de chaque voie à l'axe (on roule à droite). */
export const LINE = { x0: -3000, x1: 3000, half: 11, lane: 3 } as const;
export const LENGTH = LINE.x1 - LINE.x0;
/** La zone chronométrée, depuis le départ. Il reste 1,5 km après elle. */
export const ZONE = { from: 4000, to: 4500 } as const;
/** La boucle : son rayon, sa demi-largeur, le rayon des deux courbes qui y mènent, son milieu (elles quittent la voie pile au bout de la droite). */
const R = 90, ENTRY = 120;
export const LOOP = { r: R, half: 9, entry: ENTRY, x: LINE.x1 + Math.sqrt((R + ENTRY) ** 2 - (LINE.lane + ENTRY) ** 2) } as const;

/** Le terrain, en mailles de 16 m : la plaine est plate, une maille plus fine n'y dessinerait rien de plus. */
export const FIELD = { x0: -3584, x1: 3584, y0: -768, y1: 768 } as const;
export const CELL = 16;
/** La bande du milieu, dessinée deux fois plus fin. */
export const NEAR_Y = 256;
/** Jusqu'où le sol est rigoureusement plat de part et d'autre de la piste. */
export const FLAT = 230;

/** L'aire du départ, au sud, et la voie qui y mène. */
export const PADDOCK = { x: -2800, y: -112, hx: 130, hy: 30 } as const;

/** Les aires, dans l'ordre où elles se recouvrent. */
export const AREAS: readonly AreaSpec[] = [
  {
    surface: 'asphalt', look: 'asphalt', fillet: 80,
    shapes: [
      { kind: 'rect', x: 0, y: 0, hx: LOOP.x - LOOP.r + 4, hy: LINE.half },
      { kind: 'ring', x: LOOP.x, y: 0, r: LOOP.r, half: LOOP.half },
      { kind: 'ring', x: -LOOP.x, y: 0, r: LOOP.r, half: LOOP.half },
    ],
  },
  {
    surface: 'asphalt', look: 'asphalt', fillet: 16,
    shapes: [
      { kind: 'rect', x: PADDOCK.x, y: PADDOCK.y, hx: PADDOCK.hx, hy: PADDOCK.hy, r: 8 },
      { kind: 'rect', x: PADDOCK.x, y: -48, hx: 6, hy: 44 },
    ],
  },
];

/** Le demi-tour de l'est, d'une voie à l'autre, un point tous les 5 m environ : deux courbes à droite, et la boucle à gauche entre elles. */
export function turnaround(): { x: number[]; y: number[]; length: number } {
  const t = (Math.acos((LINE.lane + ENTRY) / (R + ENTRY)) * 180) / Math.PI, side = { turn: -t, r: ENTRY, ease: 0 };
  const a = align([side, { turn: 180 + 2 * t, r: R, ease: 0 }, side], { start: [LINE.x1, -LINE.lane, 0], step: 5 });
  return { x: [...a.x], y: [...a.y], length: a.length };
}

export interface Gantry {
  x: number;
  /** Ce qu'on lit en roulant vers l'est, puis vers l'ouest : français, anglais. */
  east: readonly [string, string];
  west: readonly [string, string];
  tone: number;
}
/** Leurs pieds sont à 29 m du bord : rien de dur n'est plus près. */
export const GANTRY = { half: 40, z: 12 } as const;
export const TONES = { start: 0x1d3f7a, in: 0x12806a, out: 0xc4262b, board: 0x22303c } as const;
const metres = (v: number): string => `${v} M`;
const { from, to } = ZONE;
/** Les portiques de la zone : l'entrée et la sortie d'un sens disent, au dos, où en est l'autre. */
export const GANTRIES: readonly Gantry[] = [1, -1].flatMap((way) => {
  const at = (s: number): number => way * (LINE.x0 + s);
  const two = (x: number, there: readonly [string, string], back: readonly [string, string], tone: number): Gantry => ({ x, east: way > 0 ? there : back, west: way > 0 ? back : there, tone });
  return [
    two(at(120), ['LA GRANDE DROITE', 'THE LONG STRAIGHT'], ['DEMI-TOUR', 'TURN AROUND'], TONES.start),
    two(at(from), ['ZONE CHRONO', 'TIMED ZONE'], [metres(LENGTH - from), ''], TONES.in),
    two(at(to), ['FREINEZ', 'BRAKE'], [metres(LENGTH - to), ''], TONES.out),
  ];
});

/** Les bornes, tous les 500 m, des deux côtés, sauf sous un portique : en mousse, comme tout ce qui est près du bord. */
export const POSTS_Y = LINE.half + 1.6, BOARDS_Y = LINE.half + 11.5;
export const BOARDS: readonly number[] = Array.from({ length: LENGTH / 500 - 1 }, (_, k) => 500 * (k + 1)).filter((s) => !GANTRIES.some((g) => Math.abs(g.x - LINE.x0 - s) < 1));
/** Les panneaux de freinage : ce qui reste avant le bout. */
export const BRAKING: readonly number[] = [1000, 800, 600, 400, 200];

/** Les éoliennes, au nord, loin de tout. */
export const TURBINE = { h: 78, blade: 42, radius: 2.3 } as const;
export const TURBINES: readonly (readonly [number, number])[] = Array.from({ length: 12 }, (_, k) => [-3050 + 560 * k, 470 + 95 * Math.sin(2.4 * k)] as const);
