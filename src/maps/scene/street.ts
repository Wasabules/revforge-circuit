// Le mobilier des rues : réverbères, feux, bornes, bancs, abribus, kiosques, voitures garées. Des formes simples, d'après ce que pose la carte.
import type { V3 } from '../../cars/kit/vec.ts';
import type { Lamp } from '../kit/lights.ts';
import { Decor, paint, type Paint } from './decor.ts';

const IRON = paint(0x1c2023, 0.5, 0.45), STEEL = paint(0x5b6166, 0.45, 0.5), GLASS = paint(0x0c1116, 0.08, 0.1), STONE = paint(0x8a867d, 0.9);

/** Un réverbère de rue, une lanterne, une console de façade, une double crosse. */
export function lampPost(d: Decor, l: Lamp): void {
  if (l.hidden) return;
  const h = l.head[2] - l.at[2];
  const bulb = paint(l.color, 0.5, 0, 1);
  d.frame(l.at, l.heading);
  if (l.kind === 'mast') {
    d.cylinder(0, 0, -0.1, 0.5, 0.15, 0.12, 8, IRON);
    d.cylinder(0, 0, 0.5, h - 0.9, 0.085, 0.06, 7, IRON, { top: null });
    d.bar([0, 0, h - 0.95], [0.35, 0, h - 0.2], 0.09, IRON, 6);
    d.bar([0.33, 0, h - 0.22], [1.35, 0, h + 0.06], 0.08, IRON, 6);
    d.box(1.2, -0.17, h + 0.02, 2.05, 0.17, h + 0.16, IRON, 'z');
    d.face([[1.25, 0.14, h + 0.02], [2, 0.14, h + 0.02], [2, -0.14, h + 0.02], [1.25, -0.14, h + 0.02]], bulb);
  } else if (l.kind === 'twin') {
    d.cylinder(0, 0, -0.1, 0.7, 0.2, 0.15, 8, IRON);
    d.cylinder(0, 0, 0.7, h, 0.11, 0.075, 8, IRON, { top: null });
    d.bar([0, 0, h - 0.5], [2, 0, h + 0.05], 0.09, IRON, 6);
    d.box(1.6, -0.2, h, 2.6, 0.2, h + 0.15, IRON, 'z');
    d.face([[1.65, 0.17, h], [2.55, 0.17, h], [2.55, -0.17, h], [1.65, -0.17, h]], bulb);
  } else if (l.kind === 'lantern') {
    d.cylinder(0, 0, -0.1, 0.35, 0.17, 0.13, 8, IRON);
    d.cylinder(0, 0, 0.35, h - 0.42, 0.065, 0.045, 7, IRON, { top: null });
    d.bar([-0.28, 0, h - 0.75], [0.28, 0, h - 0.75], 0.035, IRON);
    // La lanterne : quatre vitres évasées, un chapeau.
    const a = 0.13, b = 0.2, z0 = h - 0.42, z1 = h + 0.06;
    for (const [x0, y0, x1, y1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]] as const) d.face([[x0 * a, y0 * a, z0], [x1 * a, y1 * a, z0], [x1 * b, y1 * b, z1], [x0 * b, y0 * b, z1]], paint(l.color, 0.5, 0, 0.62));
    d.cylinder(0, 0, z1, z1 + 0.2, 0.29, 0.05, 4, IRON);
    d.cylinder(0, 0, z1 + 0.2, z1 + 0.34, 0.04, 0.02, 4, IRON);
  } else if (l.kind === 'arm') {
    d.box(-0.04, -0.12, h - 0.4, 0.06, 0.12, h + 0.15, IRON, '');
    d.bar([0, 0, h + 0.05], [1.5, 0, h + 0.22], 0.06, IRON, 5);
    d.bar([0, 0, h - 0.35], [0.8, 0, h + 0.1], 0.035, IRON);
    d.cylinder(1.5, 0, h - 0.06, h + 0.2, 0.26, 0.09, 8, IRON);
    d.cylinder(1.5, 0, h - 0.14, h - 0.06, 0.12, 0.16, 8, bulb, { top: null });
    d.face([0, 1, 2, 3, 4, 5].map((k) => [1.5 + 0.13 * Math.cos((-k * Math.PI) / 3), 0.13 * Math.sin((-k * Math.PI) / 3), h - 0.14]), bulb);
  } else if (l.kind === 'flood') {
    d.cylinder(0, 0, -0.2, h, 0.22, 0.14, 8, STEEL, { top: null });
    d.box(-1.4, -0.3, h - 0.1, 1.4, 0.3, h + 0.06, STEEL, '');
    for (const y of [-1, 0, 1]) d.box(0.25, y * 0.9 - 0.36, h - 0.55, 0.5, y * 0.9 + 0.36, h + 0.1, IRON, 'X');
    for (const y of [-1, 0, 1]) d.face([[0.51, y * 0.9 - 0.32, h - 0.5], [0.51, y * 0.9 + 0.32, h - 0.5], [0.51, y * 0.9 + 0.32, h + 0.06], [0.51, y * 0.9 - 0.32, h + 0.06]], bulb);
  } else if (l.kind === 'ceiling') {
    const c = l.head;
    d.frame([c[0], c[1], c[2] + 0.1], 0);
    d.box(-0.75, -0.14, 0, 0.75, 0.14, 0.12, STEEL, 'zZ');
    d.face([[-0.72, 0.12, 0], [0.72, 0.12, 0], [0.72, -0.12, 0], [-0.72, -0.12, 0]], bulb);
  }
  d.world();
}

/** Un feu : le mât, le boîtier. Ses trois lampes sont des halos. */
export function trafficLight(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  d.cylinder(0, 0, -0.1, 3.3, 0.07, 0.055, 7, IRON);
  d.box(0.05, -0.17, 2.2, 0.32, 0.17, 3.2, IRON, '');
  d.fine = true;
  for (let k = 0; k < 3; k++) {
    d.cylinder(0.34, 0, 2.28 + 0.31 * k, 2.3 + 0.31 * k, 0.1, 0.1, 8, paint(0x0c0d0e, 0.6));
    d.box(0.32, -0.12, 2.46 + 0.31 * k, 0.48, 0.12, 2.48 + 0.31 * k, IRON, '');
  }
  d.fine = false;
  d.world();
}
/** La place de chaque lampe d'un feu, le rouge en haut. */
export const signalLamps = (at: V3, heading: number): V3[] => [2, 1, 0].map((k) => [at[0] + Math.cos(heading) * 0.36, at[1] + Math.sin(heading) * 0.36, at[2] + 2.36 + 0.31 * k]);

export function bollard(d: Decor, at: V3): void {
  d.frame(at);
  d.cylinder(0, 0, -0.1, 0.78, 0.07, 0.06, 7, IRON, { top: null });
  d.cylinder(0, 0, 0.78, 0.9, 0.085, 0.05, 7, IRON);
  d.fine = true;
  d.cylinder(0, 0, 0.62, 0.7, 0.071, 0.07, 7, paint(0xb9b6ac, 0.5), { top: null });
  d.fine = false;
  d.world();
}

export function bench(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  const wood = paint(0x5a4632, 0.8);
  for (let k = 0; k < 3; k++) d.box(-0.22 + 0.16 * k, -0.9, 0.42, -0.09 + 0.16 * k, 0.9, 0.46, wood, '');
  for (let k = 0; k < 2; k++) d.box(-0.32, -0.9, 0.58 + 0.17 * k, -0.28, 0.9, 0.7 + 0.17 * k, wood, '');
  for (const y of [-0.75, 0.75]) {
    d.box(-0.28, y - 0.03, 0, 0.26, y + 0.03, 0.42, IRON, 'zZ');
    d.bar([-0.26, y, 0.4], [-0.32, y, 0.92], 0.05, IRON);
  }
  d.world();
}

/** Un abribus : la rue du côté −y. `ad` : la couleur de son panneau éclairé. */
export function busShelter(d: Decor, at: V3, heading: number, ad: number): void {
  d.frame(at, heading);
  for (const x of [-1.9, 1.9]) for (const y of [-0.45, 0.6]) d.box(x - 0.04, y - 0.04, 0, x + 0.04, y + 0.04, 2.35, IRON, 'zZ');
  d.box(-2.1, -0.75, 2.35, 2.1, 0.75, 2.47, paint(0x2a2f33, 0.5, 0.3), '');
  d.face([[2.0, -0.6, 2.345], [-2.0, -0.6, 2.345], [-2.0, 0.6, 2.345], [2.0, 0.6, 2.345]].reverse(), paint(0xffe6c4, 0.6, 0, 0.2));
  d.face([[-1.86, 0.62, 0.25], [1.86, 0.62, 0.25], [1.86, 0.62, 2.2], [-1.86, 0.62, 2.2]], paint(0x1b2429, 0.06, 0.1), { double: true });
  d.box(-1.4, 0.2, 0.42, 1.1, 0.52, 0.47, paint(0x6d6f70, 0.5, 0.3), '');
  // Le panneau, des deux faces.
  d.box(1.82, -0.62, 0.3, 1.96, 0.55, 2.2, IRON, '');
  for (const [x, flip] of [[1.975, false], [1.805, true]] as const) {
    const f = [[x, -0.56, 0.4], [x, 0.49, 0.4], [x, 0.49, 2.1], [x, -0.56, 2.1]], l = paint(ad, 0.6, 0, 0.2);
    d.face(flip ? [...f].reverse() : f, l);
    const g = [[x + (flip ? -0.004 : 0.004), -0.5, 0.6], [x + (flip ? -0.004 : 0.004), 0.43, 0.6], [x + (flip ? -0.004 : 0.004), 0.43, 1.3], [x + (flip ? -0.004 : 0.004), -0.5, 1.5]];
    d.face(flip ? [...g].reverse() : g, paint(0xf2ede0, 0.6, 0, 0.16));
  }
  d.world();
}

/** Une colonne d'affichage, éclairée sous son chapeau. */
export function posterColumn(d: Decor, at: V3, colors: readonly number[]): void {
  d.frame(at);
  d.cylinder(0, 0, -0.1, 0.35, 0.66, 0.64, 16, paint(0x22352c, 0.7), { top: null });
  const n = 16;
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * k) / n, b = (2 * Math.PI * (k + 1)) / n;
    d.face([[0.6 * Math.cos(a), 0.6 * Math.sin(a), 0.35], [0.6 * Math.cos(b), 0.6 * Math.sin(b), 0.35], [0.6 * Math.cos(b), 0.6 * Math.sin(b), 2.8], [0.6 * Math.cos(a), 0.6 * Math.sin(a), 2.8]], paint(colors[Math.floor(k / 4) % colors.length], 0.7, 0, 0.1));
  }
  d.cylinder(0, 0, 2.8, 2.98, 0.82, 0.8, 16, paint(0x22352c, 0.7));
  d.cylinder(0, 0, 2.98, 3.5, 0.72, 0.1, 16, paint(0x2a4036, 0.6, 0.2));
  d.world();
}

export function kiosk(d: Decor, at: V3, sign: string): void {
  d.frame(at);
  const body = paint(0x1f3a30, 0.7);
  d.cylinder(0, 0, -0.1, 0.95, 1.3, 1.3, 6, body, { top: null });
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI * k) / 3, b = (Math.PI * (k + 1)) / 3;
    d.face([[1.28 * Math.cos(a), 1.28 * Math.sin(a), 0.95], [1.28 * Math.cos(b), 1.28 * Math.sin(b), 0.95], [1.28 * Math.cos(b), 1.28 * Math.sin(b), 2.3], [1.28 * Math.cos(a), 1.28 * Math.sin(a), 2.3]], k % 2 ? paint(0xffd9a0, 0.6, 0, 0.26) : body);
  }
  d.cylinder(0, 0, 2.3, 2.6, 1.45, 1.45, 6, body);
  d.cylinder(0, 0, 2.6, 3.5, 1.7, 0.1, 6, paint(0x2d4a3e, 0.6, 0.2));
  d.frame(at, -Math.PI / 2);
  d.text(sign, 0, -1.3, 2.36, 0.2, paint(0xffd9a0, 0.6, 0, 0.3), { align: 'center' });
  d.world();
}

export function planter(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  d.box(-0.55, -0.28, -0.05, 0.55, 0.28, 0.5, paint(0x6b6660, 0.9), 'zZ');
  for (let k = 0; k < 5; k++) d.cylinder(-0.4 + 0.2 * k, 0.06 * ((k % 2) - 0.5), 0.45, 0.85 + 0.06 * (k % 3), 0.17, 0.03, 5, paint([0x2f4424, 0x3b552c, 0x46592f][k % 3], 0.95));
  d.world();
}

export function fountain(d: Decor, at: V3): void {
  d.frame(at);
  d.cylinder(0, 0, -0.2, 0.5, 4.6, 4.5, 28, STONE, { top: null });
  const ring = (r: number, z: number): number[][] => Array.from({ length: 28 }, (_, k) => [r * Math.cos((2 * Math.PI * k) / 28), r * Math.sin((2 * Math.PI * k) / 28), z]);
  const o = ring(4.5, 0.5), i = ring(4.1, 0.5), w = ring(4.1, 0.34);
  for (let k = 0; k < 28; k++) {
    const j = (k + 1) % 28;
    d.face([o[k], o[j], i[j], i[k]], STONE);
    d.face([i[k], i[j], w[j], w[k]], STONE);
  }
  d.face(w, paint(0x0d171c, 0.04, 0.2));
  d.cylinder(0, 0, 0.2, 1.5, 0.9, 0.6, 12, STONE);
  d.cylinder(0, 0, 1.5, 1.75, 1.5, 1.6, 14, STONE);
  d.cylinder(0, 0, 1.75, 3.2, 0.32, 0.22, 10, STONE);
  d.cylinder(0, 0, 3.2, 3.4, 0.75, 0.8, 12, STONE);
  d.cylinder(0, 0, 3.4, 4.3, 0.2, 0.05, 8, STONE);
  // De petites lampes sous l'eau.
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3 + 0.4;
    d.cylinder(2.6 * Math.cos(a), 2.6 * Math.sin(a), 0.34, 0.37, 0.16, 0.12, 8, paint(0x9fe0ff, 0.5, 0, 0.5));
  }
  d.world();
}

/** L'ouvrage du rond-point : une haute roue de forge, éclairée d'en bas. */
export function forgeWheel(d: Decor, at: V3): void {
  d.frame(at, 0.6);
  d.cylinder(0, 0, -0.2, 0.9, 2.6, 2.4, 20, STONE);
  d.box(-0.9, -0.5, 0.9, 0.9, 0.5, 1.7, STONE, 'z');
  const rust = paint(0x6a4632, 0.7, 0.4), R = 2.9, cz = 4.4;
  const P = (a: number, r: number, y: number): number[] => [r * Math.cos(a), y, cz + r * Math.sin(a)];
  for (let k = 0; k < 28; k++) {
    const a = (2 * Math.PI * k) / 28, b = (2 * Math.PI * (k + 1)) / 28;
    for (const s of [-1, 1]) {
      const f = [P(a, R, s * 0.22), P(b, R, s * 0.22), P(b, R - 0.45, s * 0.22), P(a, R - 0.45, s * 0.22)];
      d.face(s < 0 ? f : [...f].reverse(), rust);
    }
    d.face([P(a, R, 0.22), P(b, R, 0.22), P(b, R, -0.22), P(a, R, -0.22)], rust);
    d.face([P(a, R - 0.45, -0.22), P(b, R - 0.45, -0.22), P(b, R - 0.45, 0.22), P(a, R - 0.45, 0.22)], rust);
    if (k % 2 === 0) d.bar(P(a + 0.1, R - 0.02, 0), P(a + 0.1, R + 0.22, 0), 0.26, rust);
  }
  for (let k = 0; k < 8; k++) d.bar(P((k * Math.PI) / 4, 0.3, 0), P((k * Math.PI) / 4, R - 0.3, 0), 0.2, rust);
  d.bar([0, -0.5, cz], [0, 0.5, cz], 0.7, rust, 10);
  d.world();
}

export function digger(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  const y = paint(0xc98a1a, 0.55), k = paint(0x1b1c1d, 0.8);
  for (const s of [-0.85, 0.85]) d.box(-1.5, s - 0.26, 0, 1.5, s + 0.26, 0.62, k, 'z');
  d.box(-1.6, -0.95, 0.75, 1.1, 0.95, 1.45, y, '');
  d.box(0, -0.9, 1.45, 1.05, 0, 2.5, GLASS, 'z', y);
  d.bar([1, 0.4, 1.3], [2.4, 0.4, 3.2], 0.32, y);
  d.bar([2.4, 0.4, 3.2], [3.6, 0.4, 1.6], 0.26, y);
  d.box(3.3, 0.05, 0.9, 3.9, 0.75, 1.5, k, '');
  d.world();
}

/** Une barrière de chantier : deux lisses rayées. */
export function roadworkFence(d: Decor, at: V3, heading: number, l: number): void {
  d.frame(at, heading);
  for (const z of [0.45, 0.85]) for (let k = 0; k * 0.4 < l; k++) d.box(-l / 2 + 0.4 * k, -0.02, z, -l / 2 + 0.4 * Math.min(k + 1, l / 0.4), 0.02, z + 0.16, paint(k % 2 ? 0xd9d5ca : 0xb0382a, 0.6), '');
  for (const x of [-l / 2 + 0.1, l / 2 - 0.1]) d.box(x - 0.03, -0.25, 0, x + 0.03, 0.25, 1.05, STEEL, 'z');
  d.world();
}

// ── Les voitures garées ──

/** Un couple de la caisse : x, bas, ceinture, toit, demi-largeurs à la ceinture et au toit ; le verre jusqu'au couple suivant (côté, dessus). */
type Frame = readonly [x: number, zs: number, zb: number, zr: number, wb: number, wr: number, glass?: '' | 's' | 't' | 'st'];
interface CarShape {
  frames: readonly Frame[];
  wheels: readonly [number, number];
  track: number;
  r: number;
}
const CARS: readonly CarShape[] = [
  // Une citadine.
  { frames: [[1.93, 0.36, 0.6, 0.63, 0.58, 0.46], [1.84, 0.22, 0.74, 0.78, 0.76, 0.6], [1.35, 0.2, 0.86, 0.91, 0.82, 0.68], [0.98, 0.2, 0.9, 0.95, 0.835, 0.72, 't'], [0.28, 0.2, 0.92, 1.43, 0.84, 0.6, 's'], [-0.45, 0.2, 0.94, 1.48, 0.84, 0.61, 's'], [-1.35, 0.2, 0.97, 1.45, 0.84, 0.6, 't'], [-1.82, 0.22, 0.98, 1.02, 0.8, 0.66], [-1.93, 0.38, 0.86, 0.88, 0.68, 0.56]], wheels: [1.22, -1.22], track: 0.755, r: 0.3 },
  // Une berline.
  { frames: [[2.22, 0.36, 0.56, 0.59, 0.6, 0.48], [2.1, 0.22, 0.68, 0.72, 0.8, 0.64], [1.5, 0.19, 0.8, 0.85, 0.87, 0.7], [0.96, 0.19, 0.86, 0.91, 0.885, 0.74, 't'], [0.16, 0.19, 0.88, 1.36, 0.89, 0.61, 's'], [-0.4, 0.19, 0.9, 1.4, 0.89, 0.62, 's'], [-0.98, 0.19, 0.91, 1.36, 0.885, 0.6, 't'], [-1.68, 0.2, 0.93, 0.97, 0.87, 0.7], [-2.12, 0.26, 0.9, 0.93, 0.8, 0.64], [-2.22, 0.4, 0.8, 0.82, 0.68, 0.55]], wheels: [1.36, -1.36], track: 0.79, r: 0.32 },
  // Un break.
  { frames: [[2.2, 0.38, 0.6, 0.63, 0.6, 0.48], [2.08, 0.24, 0.74, 0.78, 0.82, 0.66], [1.5, 0.22, 0.88, 0.93, 0.89, 0.73], [1.05, 0.22, 0.93, 0.98, 0.905, 0.76, 't'], [0.32, 0.22, 0.95, 1.5, 0.91, 0.65, 's'], [-0.6, 0.22, 0.97, 1.54, 0.91, 0.66, 's'], [-1.65, 0.22, 1.0, 1.5, 0.905, 0.65, 't'], [-2.1, 0.24, 1.0, 1.04, 0.86, 0.72], [-2.2, 0.42, 0.86, 0.88, 0.74, 0.6]], wheels: [1.38, -1.38], track: 0.81, r: 0.34 },
  // Une fourgonnette.
  { frames: [[2.4, 0.4, 0.78, 0.82, 0.74, 0.6], [2.3, 0.28, 0.96, 1.02, 0.9, 0.74], [1.75, 0.25, 1.12, 1.18, 0.945, 0.82, 't'], [0.95, 0.25, 1.16, 1.88, 0.95, 0.78, 's'], [0.3, 0.25, 1.18, 1.94, 0.95, 0.8], [-2.2, 0.25, 1.2, 1.94, 0.95, 0.82], [-2.36, 0.26, 1.2, 1.86, 0.93, 0.8], [-2.4, 0.4, 1.18, 1.8, 0.9, 0.77]], wheels: [1.55, -1.55], track: 0.85, r: 0.35 },
  // Une sportive.
  { frames: [[2.12, 0.28, 0.46, 0.48, 0.62, 0.5], [2.0, 0.18, 0.58, 0.61, 0.84, 0.66], [1.4, 0.17, 0.74, 0.77, 0.91, 0.72], [0.75, 0.17, 0.78, 0.83, 0.9, 0.73, 't'], [-0.12, 0.17, 0.81, 1.2, 0.9, 0.57, 's'], [-0.7, 0.17, 0.83, 1.22, 0.915, 0.57, 't'], [-1.6, 0.18, 0.87, 0.91, 0.93, 0.7], [-2.02, 0.28, 0.84, 0.87, 0.84, 0.66], [-2.12, 0.4, 0.74, 0.76, 0.7, 0.55]], wheels: [1.28, -1.28], track: 0.82, r: 0.33 },
];

/** Une voiture garée : une caisse tendue sur ses couples, vitrée, des roues. De loin, sans les roues ni les feux. */
export function parkedCar(d: Decor, at: V3, heading: number, pitch: number, model: number, color: number): void {
  const s = CARS[model % CARS.length];
  d.frame(at, heading, pitch);
  const body = paint(color, 0.3, 0.25), dark = paint(0x0b0c0d, 0.8), tyre = paint(0x0d0e0f, 0.92), rim = paint(0x5d6266, 0.35, 0.6);
  const M = 13;
  const ring = (f: Frame): number[][] => {
    const [x, zs, zb, zr, wb, wr] = f;
    const right = [[0.9 * wb, zs], [0.985 * wb, zs + 0.14], [wb, 0.5 * (zs + zb) + 0.04], [0.975 * wb, zb], [wr, zr - 0.05], [0.82 * wr, zr], [0, zr + 0.025]];
    return [...right.map(([y, z]) => [x, -y, z]), ...right.slice(0, 6).reverse().map(([y, z]) => [x, y, z])];
  };
  const R = s.frames.map(ring);
  const n = R.length;
  const normal = (i: number, j: number): number[] => {
    const a = R[Math.max(0, i - 1)][j], b = R[Math.min(n - 1, i + 1)][j], c = R[i][Math.max(0, j - 1)], e = R[i][Math.min(M - 1, j + 1)];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [e[0] - c[0], e[1] - c[1], e[2] - c[2]];
    const q = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...q) || 1;
    return q.map((k) => k / l);
  };
  const N = R.map((r, i) => r.map((_, j) => normal(i, j)));
  for (let i = 0; i + 1 < n; i++) {
    const g = s.frames[i][6] ?? '';
    for (let j = 0; j + 1 < M; j++) {
      const k = Math.min(j, M - 2 - j);
      const glass = (k === 3 && (g.includes('s') || (g === 't' && false))) || (k >= 4 && g.includes('t'));
      const c = glass ? GLASS : k === 0 ? dark : body;
      d.face([R[i][j], R[i][j + 1], R[i + 1][j + 1], R[i + 1][j]].reverse(), c, { normals: [N[i + 1][j], N[i + 1][j + 1], N[i][j + 1], N[i][j]] });
    }
  }
  d.face([...R[0]], body);
  d.face([...R[n - 1]].reverse(), body);
  const [x0, zs] = [s.frames[1][0], s.frames[2][1]], x1 = s.frames[n - 2][0], hw = 0.85 * s.frames[3][4];
  d.face([[x0, hw, zs], [x1, hw, zs], [x1, -hw, zs], [x0, -hw, zs]], dark);
  // Les passages de roue, d'un trait sombre, et les roues.
  for (const sd of [-1, 1]) for (const x of s.wheels) {
    const y = sd * (s.frames[3][4] + 0.006), q = Array.from({ length: 8 }, (_, k) => [x + (s.r + 0.05) * Math.cos((Math.PI * k) / 7), y, s.r * 0.86 + (s.r + 0.05) * Math.sin((Math.PI * k) / 7)]);
    q.push([x - s.r - 0.05, y, zs], [x + s.r + 0.05, y, zs]);
    d.face(sd < 0 ? [...q].reverse() : q, dark, { double: true });
  }
  d.fine = true;
  for (const sd of [-1, 1]) for (const x of s.wheels) {
    const y = sd * (s.track + 0.115), disc = (r: number, yy: number): number[][] => Array.from({ length: 14 }, (_, k) => [x + r * Math.cos((sd * 2 * Math.PI * k) / 14), yy, s.r + r * Math.sin((sd * 2 * Math.PI * k) / 14)]);
    const turn = (q: number[][]): number[][] => (sd > 0 ? [...q].reverse() : [...q].reverse());
    d.bar([x, y, s.r], [x, sd * (s.track - 0.06), s.r], 2 * s.r, tyre, 14);
    d.face(turn(disc(s.r, y)), tyre);
    d.face(turn(disc(0.66 * s.r, y + sd * 0.004)), rim);
    d.face(turn(disc(0.2 * s.r, y + sd * 0.008)), dark);
    for (let k = 0; k < 5; k++) {
      const a = (2 * Math.PI * k) / 5 + 0.3, b = a + 0.5;
      const w = [[0.24, a], [0.58, a - 0.06], [0.58, b + 0.06], [0.24, b]].map(([r, t]) => [x + r * s.r * Math.cos(sd * t), y + sd * 0.007, s.r + r * s.r * Math.sin(sd * t)]);
      d.face(turn(w), dark);
    }
  }
  for (const sd of [-1, 1]) {
    const f = s.frames[1], e = s.frames[n - 2];
    // Les optiques, les feux, les rétroviseurs.
    d.box(f[0] - 0.16, sd * 0.68 * f[4] - 0.16, f[2] - 0.16, f[0] + 0.05, sd * 0.68 * f[4] + 0.16, f[2] - 0.02, paint(0xa9b0b4, 0.08, 0.6), 'x');
    d.box(e[0] - 0.06, sd * 0.74 * e[4] - 0.14, e[2] - 0.22, e[0] + 0.2, sd * 0.74 * e[4] + 0.14, e[2] - 0.04, paint(0x5a0f0d, 0.2), 'X');
    const w = s.frames[3];
    d.box(w[0] - 0.32, sd * (w[4] + 0.09) - 0.08, w[2] + 0.02, w[0] - 0.2, sd * (w[4] + 0.09) + 0.08, w[2] + 0.14, body, '');
  }
  d.box(s.frames[0][0] - 0.08, -0.5, s.frames[0][1] + 0.02, s.frames[0][0] + 0.02, 0.5, s.frames[0][1] + 0.14, dark, 'x');
  for (const [x, dir] of [[s.frames[0][0] + 0.03, 1], [s.frames[n - 1][0] - 0.02, -1]] as const) {
    const zp = dir > 0 ? s.frames[0][1] + 0.1 : s.frames[n - 1][1] + 0.16;
    const q = [[x, -0.26, zp], [x, 0.26, zp], [x, 0.26, zp + 0.11], [x, -0.26, zp + 0.11]];
    d.face(dir > 0 ? q : [...q].reverse(), paint(0xc4c1b8, 0.6));
  }
  d.fine = false;
  d.world();
}

export const spotPaint = (c: number): Paint => paint(c);
