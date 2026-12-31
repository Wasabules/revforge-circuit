// Ce qui dit où l'on va : des portiques au-dessus des entrées, des panneaux au bord. Leurs pieds arrêtent la voiture : la physique et le dessin les
// lisent ici. Tout est écrit dans les deux langues, le français en grand.
import { GLYPHS } from '../kit/glyphs.ts';
import { BANDS, BAND_LIST, DOMINO_SIGN, LANES, LINE, PAD, PITCH, RAMPS, bandY } from './plan.ts';

const E = 0, N = Math.PI / 2, W = Math.PI, S = -Math.PI / 2;

/** Les couleurs des coins de la carte (sRVB) : celles des portiques, des panneaux et des ballons captifs. */
export const TONES = { place: 0xd8452f, slalom: 0xf0901e, jumps: 0x2f7fc4, giant: 0xc4262b, grip: 0x4a8f3a, pad: 0x7a4fc0, ball: 0x178f8f, line: 0x22303c, track: 0x1d3f7a } as const;

export interface Arch {
  x: number;
  y: number;
  /** Le sens où l'on roule pour lire sa face ; l'autre face dit la même chose, ou `back`. */
  heading: number;
  /** La demi-largeur entre les pieds, le dessous du bandeau (m). */
  half: number;
  z: number;
  fr: string;
  en: string;
  back?: readonly [string, string];
  tone: number;
  /** La hauteur des lettres. */
  size: number;
}
export interface Sign {
  x: number;
  y: number;
  heading: number;
  fr: string;
  en: string;
  tone: number;
  size: number;
}

/** La largeur d'un texte en traits, comme l'écrit le décor. */
export function textWidth(text: string, h: number): number {
  const u = h / 6;
  let w = -1.15 * u;
  for (const c of text) w += (GLYPHS[c]?.w ?? 2.4) * u + 1.15 * u;
  return w;
}

const ramp = (id: string) => RAMPS.find((r) => r.id === id)!;
const before = (id: string, d: number): { x: number; y: number; heading: number } => {
  const r = ramp(id);
  return { x: r.x - d * Math.cos(r.heading), y: r.y - d * Math.sin(r.heading), heading: r.heading };
};

/** Tous les 500 m : ce qu'on a parcouru depuis l'ouest, ce qu'il en reste jusqu'à l'est, et l'inverse en face. */
const gantries: Arch[] = [];
for (let k = 1; k < 7; k++) {
  const x = LINE.x0 + 500 * k;
  // Le carrefour du circuit et celui de l'avenue restent dégagés.
  gantries.push({ x, y: 0, heading: E, half: LINE.half + 7.5, z: 8, fr: `${500 * k} M`, en: '', back: [`${3400 - 500 * k} M`, ''], tone: TONES.line, size: 2.6 });
}

export const ARCHES: readonly Arch[] = [
  ...gantries,
  { x: 0, y: 24, heading: N, half: 11, z: 6.4, fr: 'LA PLACE', en: 'PLAYGROUND', back: ['LIGNE DROITE', 'MAIN STRAIGHT'], tone: TONES.place, size: 1 },
  { x: 0, y: -26, heading: S, half: 11, z: 6.4, fr: 'SAUTS / SOLS / ROND', en: 'JUMPS / SURFACES / SKIDPAD', back: ['LIGNE DROITE', 'MAIN STRAIGHT'], tone: TONES.jumps, size: 0.9 },
  { ...before('geant', 24), half: 12, z: 7, fr: 'LE GÉANT', en: 'THE GIANT', tone: TONES.giant, size: 1.3 },
  { ...before('table', 24), half: 10, z: 6.4, fr: 'LA TABLE', en: 'TABLETOP', tone: TONES.jumps, size: 1 },
  { ...before('grand', 24), half: 10, z: 6.4, fr: 'LE GRAND SAUT', en: 'BIG JUMP', tone: TONES.jumps, size: 1 },
  { ...before('puce', 20), half: 9.5, z: 6.4, fr: 'PETITS SAUTS', en: 'SMALL JUMPS', tone: TONES.jumps, size: 0.95 },
  { ...before('vagues', 20), half: 9.5, z: 6.4, fr: 'LES VAGUES', en: 'WAVES', tone: TONES.pad, size: 0.95 },
  { x: -158, y: 44, heading: W, half: 9, z: 6, fr: 'SLALOM', en: 'SLALOM', back: ['LA PLACE', 'PLAYGROUND'], tone: TONES.slalom, size: 0.95 },
  { x: -158, y: 80, heading: W, half: 9, z: 6, fr: 'PORTES', en: 'GATES', back: ['LA PLACE', 'PLAYGROUND'], tone: TONES.slalom, size: 0.95 },
  { x: 24, y: PAD.y, heading: E, half: 10, z: 6.4, fr: 'LE ROND', en: 'SKIDPAD', back: ['LES SOLS', 'SURFACES'], tone: TONES.pad, size: 1 },
];

/** Les noms des bandes, à leur entrée est (on les prend vers l'ouest) et à leur bout ouest. */
const bands: Sign[] = BAND_LIST.flatMap((b, k) => {
  const y = BANDS.top - BANDS.step * k;
  return [
    { x: BANDS.x1 + 3, y, heading: W, fr: b.fr, en: b.en, tone: TONES.grip, size: 0.62 },
    { x: BANDS.x0 - 3, y: bandY(b.id) - BANDS.step / 2, heading: E, fr: b.fr, en: b.en, tone: TONES.grip, size: 0.62 },
  ];
});

/** Les distances de freinage, des deux côtés, avant chaque bout. */
export const BRAKING = [500, 400, 300, 200, 100] as const;
export interface Marker { x: number; y: number; heading: number; metres: number }
export const MARKERS: readonly Marker[] = BRAKING.flatMap((m) => [-1, 1].flatMap((side) => [
  { x: LINE.x1 - m, y: side * (LINE.half + 5.5), heading: E, metres: m },
  { x: LINE.x0 + m, y: side * (LINE.half + 5.5), heading: W, metres: m },
]));

export const SIGNS: readonly Sign[] = [
  ...bands,
  { x: -104, y: 53, heading: N, fr: 'PORCELAINE', en: 'CHINA SHOP', tone: TONES.place, size: 0.8 },
  { x: -103, y: 146, heading: N, fr: 'LE MUR', en: 'THE WALL', tone: TONES.ball, size: 0.9 },
  { x: 103, y: 146, heading: N, fr: 'LE MUR', en: 'THE WALL', tone: TONES.ball, size: 0.9 },
  { ...DOMINO_SIGN, fr: 'DOMINOS', en: 'DOMINOES', tone: TONES.place, size: 0.8 },
  { x: PITCH.x - PITCH.hx + 5, y: PITCH.y - PITCH.hy - 8, heading: E, fr: 'BALLON GÉANT', en: 'GIANT BALL', tone: TONES.ball, size: 0.8 },
  { x: 268, y: -24, heading: E, fr: 'CIRCUIT', en: 'RACE TRACK', tone: TONES.track, size: 0.9 },
  { x: LINE.x1 - 60, y: LINE.half + 9, heading: E, fr: 'LA CUVETTE', en: 'THE BOWL', tone: TONES.giant, size: 1.2 },
  { x: LINE.x0 + 60, y: -LINE.half - 9, heading: W, fr: 'DEMI-TOUR', en: 'TURN AROUND', tone: TONES.line, size: 1.2 },
  { x: 14, y: -276, heading: S, fr: 'LES DUNES', en: 'THE DUNES', tone: TONES.slalom, size: 0.9 },
  { x: -524, y: LANES.big - 14, heading: E, fr: 'ÉLAN DU GÉANT', en: 'GIANT RUN-UP', tone: TONES.giant, size: 0.9 },
];

/** La taille d'un panneau : sa largeur, sa hauteur, son bas. */
export const signSize = (s: Sign): { w: number; h: number; z: number } => ({ w: Math.max(textWidth(s.fr, s.size), textWidth(s.en, 0.62 * s.size)) + 0.9 * s.size, h: 2.45 * s.size, z: 1.5 });

/** Les pieds de tout cela : [x, y, rayon, hauteur]. */
export function feet(): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  for (const a of ARCHES) for (const v of [-a.half, a.half]) out.push([a.x - Math.sin(a.heading) * v, a.y + Math.cos(a.heading) * v, 0.3, a.z + 2]);
  for (const s of SIGNS) {
    const { w, h, z } = signSize(s);
    for (const v of [-0.35 * w, 0.35 * w]) out.push([s.x - Math.sin(s.heading) * v, s.y + Math.cos(s.heading) * v, 0.09, z + h]);
  }
  return out;
}
