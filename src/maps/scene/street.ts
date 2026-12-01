// Le mobilier des rues : réverbères, feux, bornes, bancs, abribus, kiosques, camions. Des formes simples, d'après ce que pose la carte.
import type { V3 } from '../../cars/kit/vec.ts';
import type { Lamp } from '../kit/lights.ts';
import { Decor, paint } from './decor.ts';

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

/** Un porteur garé : sa cabine vitrée, sa caisse bâchée à arêtes rivées, ses roues, ses garde-boue, ses feux. Le milieu à l'origine. */
export function lorry(d: Decor, at: V3, heading: number, body: number, cab: number): void {
  d.frame(at, heading);
  const skin = paint(body, 0.6), edge = paint(0x8c8f90, 0.4, 0.5), k = paint(cab, 0.32, 0.1), dark = paint(0x131415, 0.85), tyre = paint(0x0d0e0f, 0.92), rim = paint(0x6a6e70, 0.5, 0.4);
  // La caisse, ses cornières, ses lisses.
  d.box(-6.7, -1.24, 1.06, 4.1, 1.24, 3.72, skin, '');
  for (const y of [-1.25, 1.25]) for (const z of [1.06, 3.66]) d.bar([-6.7, y, z], [4.1, y, z], 0.09, edge);
  for (const x of [-6.68, 4.08]) for (const y of [-1.25, 1.25]) d.bar([x, y, 1.02], [x, y, 3.72], 0.09, edge);
  // Le châssis, les flancs protégés, le pare-chocs arrière.
  d.box(-6.5, -0.45, 0.62, 6.4, 0.45, 1.06, dark, '');
  for (const s of [-1, 1]) {
    for (const z of [0.5, 0.78]) d.box(-2.6, s * 1.16 - 0.02, z, 2.5, s * 1.16 + 0.02, z + 0.13, edge, '');
    d.box(0.2, s * 0.8 - 0.28, 0.52, 1.7, s * 0.8 + 0.28, 0.98, paint(0x2a2d30, 0.5, 0.4), '');
  }
  d.box(-6.75, -1.15, 0.5, -6.6, 1.15, 0.64, edge, '');
  // La cabine : un tablier droit, un pare-brise penché, des portes.
  const side = (s: number): number[][] => {
    const q = [[4.35, s * 1.2, 0.95], [6.62, s * 1.2, 0.62], [6.66, s * 1.2, 1.75], [6.42, s * 1.14, 2.98], [6.1, s * 1.1, 3.1], [4.35, s * 1.1, 3.1]];
    return s > 0 ? [...q].reverse() : q;
  };
  for (const s of [-1, 1] as const) {
    d.face(side(s), k);
    const w = [[4.75, s * 1.205, 1.85], [6.36, s * 1.205, 1.85], [6.24, s * 1.165, 2.8], [4.75, s * 1.165, 2.8]];
    d.face(s > 0 ? [...w].reverse() : w, GLASS);
    d.box(6.28, s * 1.36 - 0.1, 2.0, 6.4, s * 1.36 + 0.1, 2.62, dark, '');
    d.bar([6.34, s * 1.18, 2.7], [6.34, s * 1.36, 2.62], 0.04, dark);
  }
  d.face([[6.62, -1.2, 0.62], [6.62, 1.2, 0.62], [6.66, 1.2, 1.75], [6.66, -1.2, 1.75]], k);
  d.face([[6.66, -1.2, 1.75], [6.66, 1.2, 1.75], [6.42, 1.14, 2.98], [6.42, -1.14, 2.98]], k);
  d.face([[6.664, -1.08, 1.84], [6.664, 1.08, 1.84], [6.47, 1.04, 2.84], [6.47, -1.04, 2.84]], GLASS);
  d.face([[6.42, -1.14, 2.98], [6.42, 1.14, 2.98], [6.1, 1.1, 3.1], [6.1, -1.1, 3.1]], k);
  d.face([[4.35, -1.1, 3.1], [6.1, -1.1, 3.1], [6.1, 1.1, 3.1], [4.35, 1.1, 3.1]], k);
  d.face([[4.35, 1.1, 3.1], [4.35, 1.2, 0.95], [4.35, -1.2, 0.95], [4.35, -1.1, 3.1]], k);
  // La calandre, le pare-chocs, les optiques, les feux.
  d.box(6.6, -0.8, 1.02, 6.69, 0.8, 1.52, dark, 'x');
  for (let i = 0; i < 4; i++) d.box(6.68, -0.76, 1.08 + 0.11 * i, 6.7, 0.76, 1.12 + 0.11 * i, edge, 'x');
  d.box(6.45, -1.22, 0.42, 6.8, 1.22, 0.82, paint(0x232628, 0.6), '');
  for (const s of [-1, 1]) {
    d.box(6.76, s * 0.92 - 0.17, 0.54, 6.82, s * 0.92 + 0.17, 0.72, paint(0x9aa4a8, 0.08, 0.5), 'x');
    d.box(-6.79, s * 0.95 - 0.2, 0.52, -6.74, s * 0.95 + 0.2, 0.62, paint(0x55100d, 0.25), 'X');
  }
  // Les roues : jumelées à l'arrière, sous leurs garde-boue.
  for (const x of [-4.6, -3.5, 5.45]) for (const s of [-1, 1]) {
    const r = 0.48, y = s * 1.18, wide = x < 0 ? 0.56 : 0.3, n = 18;
    const ring = (q: number, yy: number): number[][] => Array.from({ length: n }, (_, i) => [x + q * Math.cos((s * 2 * Math.PI * i) / n), yy, r + q * Math.sin((s * 2 * Math.PI * i) / n)]);
    d.bar([x, y, r], [x, y - s * wide, r], 2 * r, tyre, n);
    d.face(ring(r, y).reverse(), tyre);
    d.face(ring(0.62 * r, y + s * 0.006).reverse(), rim);
    d.face(ring(0.4 * r, y + s * 0.012).reverse(), x < 0 ? dark : rim);
    d.face(ring(0.2 * r, y + s * 0.018).reverse(), edge);
    d.box(x - 0.56, s * 1.02 - 0.2, 1.0, x + 0.56, s * 1.02 + 0.2, 1.05, dark, '');
  }
  d.world();
}
