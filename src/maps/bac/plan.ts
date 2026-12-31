// Le plan du Bac à sable. x vers l'est, le long de la ligne droite ; y vers le nord. Une avenue nord-sud (x = 0) coupe la ligne droite : au nord, la place
// et ses objets, le Mur, le circuit ; au sud, les sauts, puis les revêtements et le rond. Tout part de ce carrefour.
import type { AreaSpec } from '../kit/areas.ts';
import type { Corner } from '../kit/align.ts';
import type { BowlSpec, Knot, RampSpec } from './relief.ts';

/** L'emprise du sol dessiné : au milieu, où tout se passe, des tuiles fines ; de part et d'autre, le long de la seule ligne droite, des larges. */
export const BOX = { x0: -2176, x1: 2176, y0: -640, y1: 640 };
export const CORE = { x0: -640, x1: 896 };
export const BOUNDS = { x0: -2010, x1: 2010, y0: -520, y1: 560 };

/** La ligne droite : 3,4 km, 34 m de large. */
export const LINE = { x0: -1700, x1: 1700, half: 17 };
/** La raquette de l'ouest : un rond plat. */
export const LOOP = { x: -1738, y: 0, r: 62 };
export const AVENUE = { half: 8, y0: -262, y1: 150 };

// ── Les rampes ──
/** Un tremplin : une parabole jusqu'à la pente `g`, à la hauteur `h`, puis plus rien. Sa longueur s'en déduit. */
const kick = (h: number, g: number): Knot[] => [[0, 0, 0], [(2 * h) / g, h, g]];
/**
 * Une réception : le fond du fossé, à la hauteur `low` de `u0` à `u1`, un sommet arrondi, sa pente, son pied. Le fossé reste peu profond : qui saute trop
 * court y roule et ressort, au lieu de piquer dans la montée.
 */
const landing = (u0: number, u1: number, low: number, up: number, h: number, flat: number, down: number): Knot[] => [
  [u0, low, 0], [u1, low, 0], [u1 + up, h, 0], [u1 + up + flat, h, 0], [u1 + up + flat + down, 0, 0],
];
const EAST = 0, WEST = Math.PI;
export const LANES = { small: -50, middle: -80, big: -114 } as const;

export const RAMPS: readonly RampSpec[] = [
  { id: 'puce', x: 60, y: LANES.small, heading: EAST, half: 5, tone: 0x2f9e5b, knots: [...kick(0.5, 0.13), [7.7, 0, 0]] },
  { id: 'saut', x: 130, y: LANES.small, heading: EAST, half: 5.5, tone: 0x2f7fc4, knots: [...kick(1.2, 0.19), ...landing(12.65, 19, 0.75, 8, 1, 2, 16)] },
  { id: 'table', x: 120, y: LANES.middle, heading: EAST, half: 6, tone: 0xe8a820, knots: [[0, 0, 0], [19, 1.9, 0.2], [22, 2.2, 0], [38, 2.2, 0], [62, 0, 0]] },
  { id: 'grand', x: -150, y: LANES.middle, heading: WEST, half: 6.5, tone: 0xe0622a, knots: [...kick(2.6, 0.2), ...landing(26.05, 34, 1.7, 14, 2.6, 4, 40)] },
  { id: 'geant', x: 40, y: LANES.big, heading: EAST, half: 8, tone: 0xd23a3a, knots: [[0, 0, 0], [70, 7, 0.17], [70.05, 5.6, -0.08], [150, 0, 0]] },
  { id: 'vagues', x: -60, y: LANES.small, heading: WEST, half: 6, tone: 0x7a4fc0, knots: waves() },
  { id: 'mur', x: 0, y: 152, heading: Math.PI / 2, half: 95, tone: 0x1f8fa8, knots: [[0, 0, 0], [10, 2.4, 0.48], [13, 3.84, 0.48], [17, 4.8, 0], [22, 4.8, 0], [44, 0, 0]] },
];

/** Six dos d'âne serrés, puis cinq vagues longues. */
function waves(): Knot[] {
  const out: Knot[] = [[0, 0, 0]];
  let u = 0;
  const add = (n: number, pitch: number, h: number): void => {
    for (let k = 0; k < n; k++) {
      out.push([u + pitch / 2, h, 0], [u + pitch, 0, 0]);
      u += pitch;
    }
  };
  add(6, 7, 0.32);
  out.push([u + 24, 0, 0]);
  u += 24;
  add(5, 20, 0.7);
  return out;
}

/** La cuvette de l'est : un fond de 40 m de rayon, un bord relevé à 29°. */
export const BOWL: BowlSpec = {
  x: 1752, y: 0, open: Math.PI, from: 0.62, to: 1.25, paved: 82,
  knots: [[38, 0, 0], [70, 8.8, 0.55], [78, 11, 0], [86, 8.8, -0.5], [112, 0, 0]],
};

// ── Les revêtements ──
export const BANDS = { x0: -330, x1: -24, top: -146, step: 16 } as const;
export type BandId = 'dry' | 'wet' | 'gravel' | 'grass' | 'trap' | 'snow' | 'ice';
export const BAND_LIST: readonly { id: BandId; fr: string; en: string }[] = [
  { id: 'dry', fr: 'ENROBÉ', en: 'ASPHALT' }, { id: 'wet', fr: 'MOUILLÉ', en: 'WET' }, { id: 'gravel', fr: 'GRAVIER', en: 'GRAVEL' }, { id: 'grass', fr: 'HERBE', en: 'GRASS' },
  { id: 'trap', fr: 'GRAVIER PROFOND', en: 'DEEP GRAVEL' }, { id: 'snow', fr: 'NEIGE', en: 'SNOW' }, { id: 'ice', fr: 'GLACE', en: 'ICE' },
];
/** Le milieu d'une bande. */
export const bandY = (id: BandId): number => BANDS.top - BANDS.step * (BAND_LIST.findIndex((b) => b.id === id) + 0.5);
/** L'adhérence de la neige et de la glace, en part de l'enrobé, comme au Lac de Givre ; rapportée au gravier (0,7), que lit la physique. */
export const SNOW_GRIP = 0.38 / 0.7, ICE_GRIP = 0.125 / 0.7, WET_GRIP = 0.65;

/** Le rond. */
export const PAD = { x: 104, y: -206, r: 60, rings: [15, 25, 35, 45, 55] } as const;
/** La place, au nord de la ligne droite. */
export const PLAZA = { x0: -152, x1: 152, y0: 26, y1: 152 };
/** Le terrain de ballon. */
export const PITCH = { x: 248, y: 98, hx: 62, hy: 34 };
/** Un but à chaque bout : sa demi-largeur, sa profondeur. Les murs de pneus s'ouvrent aux deux coins du sud. */
export const GOAL = { half: 7, depth: 6 };
export const DOMINO_SIGN = { x: 113, y: 181, heading: 0 };
/** Le slalom et les portes, à l'ouest de la place. */
export const SLALOM = { x0: -410, x1: -152, y0: 28, y1: 96 };

const rect = (x0: number, x1: number, y0: number, y1: number, r = 0) => ({ kind: 'rect' as const, x: (x0 + x1) / 2, y: (y0 + y1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, r });
const band = (id: BandId) => rect(BANDS.x0, BANDS.x1, bandY(id) - BANDS.step / 2, bandY(id) + BANDS.step / 2);

export const AREAS: readonly AreaSpec[] = [
  // La ligne droite, ses deux bouts ; à part, pour que leur emprise reste serrée.
  { surface: 'asphalt', look: 'asphalt', shapes: [rect(LINE.x0, LINE.x1, -LINE.half, LINE.half)] },
  { surface: 'asphalt', look: 'asphalt', fillet: 30, shapes: [rect(LINE.x0 - 40, LINE.x0 + 30, -LINE.half, LINE.half), { kind: 'disc', x: LOOP.x, y: LOOP.y, r: LOOP.r }] },
  { surface: 'asphalt', look: 'asphalt', fillet: 30, shapes: [rect(LINE.x1 - 30, LINE.x1 + 30, -LINE.half, LINE.half), { kind: 'disc', x: BOWL.x, y: BOWL.y, r: BOWL.paved }] },
  // L'avenue, la place, le slalom, le terrain de ballon.
  {
    surface: 'asphalt', look: 'asphalt', fillet: 7,
    shapes: [
      rect(-AVENUE.half, AVENUE.half, AVENUE.y0, AVENUE.y1), rect(PLAZA.x0, PLAZA.x1, PLAZA.y0, PLAZA.y1, 6), rect(SLALOM.x0, SLALOM.x1, SLALOM.y0, SLALOM.y1, 6),
      rect(PITCH.x - PITCH.hx, PITCH.x + PITCH.hx, PITCH.y - PITCH.hy, PITCH.y + PITCH.hy, 6), rect(PITCH.x - PITCH.hx - GOAL.depth, PITCH.x + PITCH.hx + GOAL.depth, PITCH.y - GOAL.half, PITCH.y + GOAL.half),
      // L'aire des dominos.
      rect(114, 214, 152, 184, 6),
    ],
  },
  // Les trois couloirs de sauts, et le bout de chacun.
  {
    surface: 'asphalt', look: 'asphalt', fillet: 7,
    shapes: [rect(-330, 330, LANES.small - 7, LANES.small + 7, 4), rect(-400, 330, LANES.middle - 7.5, LANES.middle + 7.5, 4), rect(-520, 520, LANES.big - 9, LANES.big + 9, 4)],
  },
  // Le rond, et l'entrée des bandes.
  { surface: 'asphalt', look: 'asphalt', fillet: 7, shapes: [{ kind: 'disc', x: PAD.x, y: PAD.y, r: PAD.r }, rect(-AVENUE.half, PAD.x, PAD.y - 7, PAD.y + 7), rect(BANDS.x1 - 1, 0, BANDS.top - 7 * BANDS.step, BANDS.top), rect(BANDS.x0 - 16, BANDS.x0 + 1, BANDS.top - 7 * BANDS.step, BANDS.top, 4)] },
  { surface: 'asphalt', look: 'asphalt', shapes: [band('dry')] },
  { surface: 'asphalt', look: 'asphalt', grip: WET_GRIP, wet: true, shapes: [band('wet')] },
  { surface: 'gravel', look: 'gravel', shapes: [band('gravel')] },
  { surface: 'grass', look: 'grass', shapes: [band('grass')] },
  { surface: 'gravelTrap', look: 'gravel', shapes: [band('trap')] },
  { surface: 'gravel', look: 'concrete', grip: SNOW_GRIP, shapes: [band('snow')] },
  { surface: 'gravel', look: 'concrete', grip: ICE_GRIP, shapes: [band('ice')] },
];
/** Les indices d'`AREAS` que lit le décor. */
export const AREA = { line: 0, west: 1, east: 2, plaza: 3, jumps: 4, south: 5, dry: 6, wet: 7, gravel: 8, grass: 9, trap: 10, snow: 11, ice: 12 } as const;

// ── Les dunes ──
/** Au sud : des bosses de sable, sans tracé. Leur milieu, leur étendue, le pas et la hauteur d'une vague. */
export const DUNES = { x0: -430, x1: 430, y0: -510, y1: -285, edge: 40, height: 3.2, pitch: 62 } as const;
/** Les tuiles qui les portent, plus fines : à 4 m la maille, une roue flotterait de 6 cm sur une crête. */
export const DUNE_TILES = { x0: -448, x1: 448, y0: -512, y1: -256 } as const;

// ── Le circuit ──
/** Le côté de la ligne droite où il passe. */
export const TRACK = { y: 7, half: 6.5, verge: 1.6, bank: 0.38 };
export const CORNERS: readonly Corner[] = [
  [330, TRACK.y, 220, 60, 'La Sortie'],
  [770, 212, 74, 40, 'Le Relevé'],
  [262, 212, 60, 30, 'La Bascule'],
  [176, 292, 46, 24, 'Esse 1'],
  [92, 222, 40, 22, 'Esse 2'],
  [6, 300, 40, 22, 'Esse 3'],
  [-86, 226, 42, 22, 'Esse 4'],
  [-190, 330, 60, 30, 'La Montée'],
  [-420, 330, 15, 9, 'Épingle du Belvédère'],
  [-268, 208, 34, 18, 'Le Crochet'],
  [-430, 150, 60, 30, 'La Descente'],
  [-560, TRACK.y, 62, 30, 'Le Retour'],
];
