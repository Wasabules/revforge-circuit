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

/** Une colonne d'affichage : quatre affiches, éclairées sous le chapeau. */
export function posterColumn(d: Decor, at: V3, colors: readonly number[]): void {
  d.frame(at);
  const n = 20, r = 0.6;
  d.cylinder(0, 0, -0.1, 0.35, 0.66, 0.64, n, paint(0x22352c, 0.7), { top: null });
  const P = (a: number, z: number, o = 0): number[] => [(r + o) * Math.cos(a), (r + o) * Math.sin(a), z];
  const arc = (a: number, b: number, z0: number, z1: number, c: ReturnType<typeof paint>, o: number): void => {
    for (let k = 0; k < 5; k++) d.face([P(a + ((b - a) * k) / 5, z0, o), P(a + ((b - a) * (k + 1)) / 5, z0, o), P(a + ((b - a) * (k + 1)) / 5, z1, o), P(a + ((b - a) * k) / 5, z1, o)], c);
  };
  const TITLES = [['NUIT', 'BLEUE'], ['LE BAL', 'DES GRUES'], ['FOIRE', 'DU QUAI'], ['OPERA', 'DE ZINC'], ['VIEUX', 'PAPIERS']] as const;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, b = a + Math.PI / 2, c = colors[k % colors.length], seed = (Math.round(Math.abs(at[0]) * 3 + Math.abs(at[1])) + k) % TITLES.length;
    arc(a, b, 0.35, 2.8, paint(0x2a2c2a, 0.8), 0);
    // L'affiche : une marge claire, un fond, un disque ou des bandes, un titre.
    arc(a + 0.1, b - 0.1, 0.55, 2.66, paint(0xcfc8b8, 0.8, 0, 0.03), 0.006);
    arc(a + 0.17, b - 0.17, 0.95, 2.58, paint(c, 0.8, 0, 0.05), 0.012);
    const m = (a + b) / 2;
    if (k % 2) for (let q = 0; q < 4; q++) arc(a + 0.17, b - 0.17 - 0.24 * q, 1.1 + 0.2 * q, 1.2 + 0.2 * q, paint([0x1d2126, 0xe4dcc8][q % 2], 0.8, 0, 0.02), 0.018);
    else for (let q = 0; q < 9; q++) {
      const t = (q + 0.5) / 9, h = 0.42 * Math.sqrt(1 - (2 * t - 1) ** 2), z = 1.62, w = 0.5;
      d.face([P(m - w * (0.5 - q / 9) * 1.6, z - h, 0.02), P(m - w * (0.5 - (q + 1) / 9) * 1.6, z - h, 0.02), P(m - w * (0.5 - (q + 1) / 9) * 1.6, z + h, 0.02), P(m - w * (0.5 - q / 9) * 1.6, z + h, 0.02)], paint(0xe4dcc8, 0.8, 0, 0.03));
    }
    d.fine = true;
    d.frame([at[0] + (r + 0.016) * Math.cos(m), at[1] + (r + 0.016) * Math.sin(m), at[2]], m + Math.PI / 2);
    TITLES[seed].forEach((line, q) => d.text(line, 0, 0, 2.36 - 0.18 * q, 0.13, paint(k % 2 ? 0xf0e8d6 : 0x191c20, 0.8, 0, 0.03), { align: 'center' }));
    d.text(`${8 + k} - ${21 + k}`, 0, 0, 0.68, 0.1, paint(0x191c20, 0.8), { align: 'center' });
    d.frame(at);
    d.fine = false;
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
  const n = 32, water = paint(0x0b161b, 0.03, 0.15), jet = paint(0xcfe6f0, 0.15, 0, 0.06), wet = paint(0x6f6c65, 0.35);
  d.cylinder(0, 0, -0.6, 0.2, 6.5, 6.4, n, STONE);
  d.cylinder(0, 0, 0.14, 0.62, 5.6, 5.5, n, STONE, { top: null });
  const ring = (r: number, z: number): number[][] => Array.from({ length: n }, (_, k) => [r * Math.cos((2 * Math.PI * k) / n), r * Math.sin((2 * Math.PI * k) / n), z]);
  const o = ring(5.58, 0.7), l = ring(5.58, 0.62), i = ring(5.1, 0.7), w = ring(5.1, 0.46);
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    d.face([l[k], l[j], o[j], o[k]], STONE);
    d.face([o[k], o[j], i[j], i[k]], wet);
    d.face([i[k], i[j], w[j], w[k]], wet);
  }
  d.face(w, water);
  // Le pied galbé, la vasque haute, sa coupe, et l'eau qui en tombe.
  const turn: readonly (readonly [number, number])[] = [[0.3, 1.1], [0.9, 0.75], [1.5, 0.5], [2.1, 0.62], [2.35, 1.5], [2.55, 1.9], [2.68, 1.94]];
  for (let k = 0; k + 1 < turn.length; k++) d.cylinder(0, 0, turn[k][0], turn[k + 1][0], turn[k][1], turn[k + 1][1], 20, wet, { top: null });
  d.face(Array.from({ length: 20 }, (_, k) => [1.86 * Math.cos((2 * Math.PI * k) / 20), 1.86 * Math.sin((2 * Math.PI * k) / 20), 2.62]), water);
  const top: readonly (readonly [number, number])[] = [[2.5, 0.42], [3.2, 0.24], [3.6, 0.3], [3.78, 0.8], [3.9, 0.82]];
  for (let k = 0; k + 1 < top.length; k++) d.cylinder(0, 0, top[k][0], top[k + 1][0], top[k][1], top[k + 1][1], 14, wet);
  d.cylinder(0, 0, 3.9, 4.6, 0.14, 0.05, 8, jet);
  for (let k = 0; k < 20; k++) {
    const t = (2 * Math.PI * (k + 0.5)) / 20, c = Math.cos(t), m = Math.sin(t);
    d.fine = true;
    for (let q = 0; q < 5; q++) {
      const z = (u: number): number => 2.66 - 2.2 * u * u, r = (u: number): number => 1.92 + 0.5 * u;
      d.bar([r(q / 5) * c, r(q / 5) * m, z(q / 5)], [r((q + 1) / 5) * c, r((q + 1) / 5) * m, z((q + 1) / 5)], 0.03, jet, 3);
    }
    d.fine = false;
  }
  // Huit jets, du bord vers le pied.
  for (let k = 0; k < 8; k++) {
    const t = (k * Math.PI) / 4, c = Math.cos(t), m = Math.sin(t);
    for (let q = 0; q < 8; q++) {
      const P = (u: number): number[] => [(4.7 - 2.6 * u) * c, (4.7 - 2.6 * u) * m, 0.5 + 5.6 * u * (1 - u) + 0.4 * u];
      d.bar(P(q / 8), P((q + 1) / 8), 0.045 + 0.005 * q, jet, 4);
    }
    d.cylinder(4.7 * c, 4.7 * m, 0.4, 0.58, 0.09, 0.06, 6, IRON);
    // De petites lampes sous l'eau.
    d.cylinder(3.5 * Math.cos(t + 0.39), 3.5 * Math.sin(t + 0.39), 0.44, 0.48, 0.2, 0.15, 8, paint(0xbfe6ff, 0.5, 0, 0.6));
  }
  d.world();
}

/** Un kiosque à musique : son socle et ses marches, huit colonnes de fonte, une rambarde, un toit de zinc, le plafond éclairé. */
export function bandstand(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  const green = paint(0x1d3a30, 0.5, 0.2), zinc = paint(0x4f5f62, 0.5, 0.35), cream = paint(0xd9cfb6, 0.7), glow = paint(0xffdca6, 0.7, 0, 0.55);
  const N = 8, A = (k: number): number => ((k + 0.5) * 2 * Math.PI) / N;
  const P = (k: number, r: number, z: number): number[] => [r * Math.cos(A(k)), r * Math.sin(A(k)), z];
  for (let k = 0; k < N; k++) {
    const j = k + 1;
    d.face([P(k, 4.3, -0.5), P(j, 4.3, -0.5), P(j, 4.2, 0.8), P(k, 4.2, 0.8)], STONE);
    d.face([P(k, 4.3, 0.8), P(j, 4.3, 0.8), P(j, 4.3, 0.92), P(k, 4.3, 0.92)], cream);
    d.face([P(k, 4.3, 0.92), P(j, 4.3, 0.92), [0, 0, 0.92]], paint(0x6b5a45, 0.6));
    // La frise, le plafond, les deux pans du toit.
    d.face([P(k, 4.05, 3.72), P(j, 4.05, 3.72), P(j, 4.05, 4.05), P(k, 4.05, 4.05)], green, { double: true });
    d.face([P(k, 4.75, 3.98), P(k, 4.05, 4.02), P(j, 4.05, 4.02), P(j, 4.75, 3.98)].reverse(), cream, { double: true });
    d.face([P(j, 4.05, 4.02), P(k, 4.05, 4.02), [0, 0, 4.35]], glow);
    d.face([P(k, 4.8, 3.98), P(j, 4.8, 3.98), P(j, 2.6, 4.75), P(k, 2.6, 4.75)], zinc);
    d.face([P(k, 2.6, 4.75), P(j, 2.6, 4.75), P(j, 0.6, 6), P(k, 0.6, 6)], zinc);
    // Une colonne, sa console.
    const c = P(k, 3.85, 0);
    d.cylinder(c[0], c[1], 0.92, 1.25, 0.16, 0.12, 8, green, { top: null });
    d.cylinder(c[0], c[1], 1.25, 3.55, 0.08, 0.065, 8, green, { top: null });
    d.cylinder(c[0], c[1], 3.55, 3.75, 0.07, 0.17, 8, green, { top: null });
    d.fine = true;
    for (const s of [-1, 1]) d.bar([c[0], c[1], 3.2], [c[0] + s * 0.5 * Math.cos(A(k) + Math.PI / 2 + s * 0.39), c[1] + s * 0.5 * Math.sin(A(k) + Math.PI / 2 + s * 0.39), 3.72], 0.04, green);
    d.fine = false;
    if (k === 0) continue;
    // La rambarde, sauf devant les marches.
    const a = P(k - 1, 3.85, 0), q = P(k, 3.85, 0), u = (t: number, z: number): number[] => [a[0] + (q[0] - a[0]) * t, a[1] + (q[1] - a[1]) * t, z];
    d.bar(u(0, 1.85), u(1, 1.85), 0.07, green);
    d.bar(u(0, 1.1), u(1, 1.1), 0.04, green);
    d.fine = true;
    for (let t = 1; t < 18; t++) d.bar(u(t / 18, 1.1), u(t / 18, 1.85), 0.022, green, 3);
    d.fine = false;
  }
  d.cylinder(0, 0, 5.9, 6.7, 0.62, 0.55, 8, green);
  d.cylinder(0, 0, 6.7, 7.4, 0.75, 0.06, 8, zinc);
  // Les marches, entre les deux premières colonnes.
  d.frame(at, heading);
  for (let k = 0; k < 4; k++) d.box(3.9, -1.3, -0.5, 5.2 - 0.32 * k, 1.3, 0.23 * (k + 1) - 0.02, STONE, 'zx');
  // Des pupitres, des chaises repliées.
  d.fine = true;
  for (let k = 0; k < 7; k++) {
    const t = 1.2 + k * 0.6, x = 1.9 * Math.cos(t), y = 1.9 * Math.sin(t);
    d.bar([x, y, 0.92], [x, y, 1.95], 0.025, IRON);
    d.box(x - 0.2, y - 0.02, 1.9, x + 0.2, y + 0.02, 2.2, IRON, '');
  }
  d.fine = false;
  d.world();
}

/** Un café de plein air : son pavillon vitré, ses tables, ses parasols fermés, ses bacs, une guirlande d'ampoules. La terrasse s'ouvre vers +y. */
export function cafe(d: Decor, at: V3, heading: number, sign: string, boxes: readonly (readonly [number, number, boolean])[], lift: (x: number, y: number) => number): void {
  d.frame(at, heading);
  const green = paint(0x21332c, 0.6), wood = paint(0x5a4630, 0.7), bulb = paint(0xffd8a0, 0.5, 0, 1.6), canvas = paint(0x8d2f28, 0.85), cane = paint(0x8a6a3c, 0.75);
  // Le pavillon.
  d.box(-4.2, -6.2, -0.5, 4.2, -3, 0.75, green, 'z');
  d.box(-4.2, -6.2, 0.75, 4.2, -6, 2.9, green, 'zZ');
  for (const [x0, x1] of [[-4.2, -4.05], [4.05, 4.2]] as const) for (const y of [-6.2, -4.6, -3.15]) d.box(x0, y, 0.75, x1, y + 0.15, 2.9, green, 'zZ');
  for (let k = 0; k <= 6; k++) d.box(-4.2 + 1.4 * k - (k ? 0.1 : 0), -3.12, 0.75, -4.2 + 1.4 * k + (k < 6 ? 0.1 : 0), -3, 2.9, green, 'zZ');
  d.box(-4.5, -6.5, 2.9, 4.5, -2.4, 3.12, green, '');
  // Dedans : un fond clair, un comptoir, des étagères de verres, un plafond lumineux.
  d.face([[-4, -5.98, 0.75], [4, -5.98, 0.75], [4, -5.98, 2.9], [-4, -5.98, 2.9]].reverse(), paint(0xd8a864, 0.8, 0, 0.12));
  d.face([[-4, -6, 2.88], [4, -6, 2.88], [4, -3, 2.88], [-4, -3, 2.88]].reverse(), paint(0xffe0b0, 0.7, 0, 0.42));
  d.box(-3.2, -4.9, 0.75, 2.6, -4.4, 1.2, wood, 'z');
  for (const z of [1.55, 1.95]) {
    d.box(-3.4, -5.96, z, 3.4, -5.75, z + 0.03, wood, '');
    for (let k = 0; k < 34; k++) d.box(-3.3 + 0.195 * k, -5.9, z + 0.03, -3.24 + 0.195 * k, -5.84, z + 0.16 + 0.09 * ((k * 7) % 3) / 2, paint([0x3c5a3a, 0x7a4a22, 0xb8b8ac][(k * 5) % 3], 0.2), 'z');
  }
  // L'enseigne se lit depuis la terrasse.
  d.frame(at, heading + Math.PI);
  d.text(sign, 0, 2.38, 3.18, 0.4, paint(0xffd8a0, 0.6, 0, 0.6), { align: 'center' });
  d.frame(at, heading);
  // Les tables, leurs chaises, les parasols repliés.
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
    const x = -6.2 + 3.1 * i + 0.3 * Math.sin(i * 3 + j * 5), y = -1 + 2.5 * j + 0.25 * Math.cos(i * 5 + j), t = i * 1.3 + j * 2.1, g = lift(x, y);
    d.cylinder(x, y, g - 0.05, g + 0.04, 0.26, 0.24, 10, IRON);
    d.cylinder(x, y, g + 0.04, g + 0.72, 0.035, 0.035, 6, IRON, { top: null });
    d.cylinder(x, y, g + 0.72, g + 0.76, 0.38, 0.38, 14, paint(0x9a958c, 0.25, 0.1));
    d.fine = true;
    for (let k = 0; k < 2 + ((i + j) % 2); k++) {
      const a = t + (k * 2 * Math.PI) / (2 + ((i + j) % 2)), c = Math.cos(a), n = Math.sin(a);
      const Q = (u: number, v: number, z: number): number[] => [x + c * u - n * v, y + n * u + c * v, z + g];
      d.face([Q(0.45, -0.2, 0.46), Q(0.85, -0.2, 0.46), Q(0.85, 0.2, 0.46), Q(0.45, 0.2, 0.46)], cane, { double: true });
      d.face([Q(0.86, -0.2, 0.58), Q(0.86, 0.2, 0.58), Q(0.93, 0.17, 0.9), Q(0.93, -0.17, 0.9)], cane, { double: true });
      for (const [u, v] of [[0.47, -0.18], [0.47, 0.18], [0.86, -0.18], [0.86, 0.18]] as const) d.bar(Q(u, v, 0), Q(u, v, u > 0.8 ? 0.6 : 0.46), 0.028, cane, 3);
    }
    d.fine = false;
    if ((i + j) % 2) continue;
    d.bar([x + 0.6, y + 0.5, g], [x + 0.6, y + 0.5, g + 2.75], 0.05, wood, 6);
    d.cylinder(x + 0.6, y + 0.5, g + 1.15, g + 1.5, 0.12, 0.17, 8, canvas, { top: null });
    d.cylinder(x + 0.6, y + 0.5, g + 1.5, g + 2.6, 0.17, 0.05, 8, canvas);
    d.box(x + 0.35, y + 0.25, g - 0.05, x + 0.85, y + 0.75, g + 0.09, paint(0x55575a, 0.8), 'z');
  }
  // Les bacs, tout autour.
  const box = (x: number, y: number, along: boolean): void => {
    const hx = along ? 0.75 : 0.25, hy = along ? 0.25 : 0.75, g = lift(x, y);
    d.box(x - hx, y - hy, g - 0.1, x + hx, y + hy, g + 0.55, wood, 'zZ');
    d.face([[x - hx, y - hy, g + 0.5], [x + hx, y - hy, g + 0.5], [x + hx, y + hy, g + 0.5], [x - hx, y + hy, g + 0.5]], paint(0x1d160f, 0.95));
  };
  for (const [x, y, along] of boxes) box(x, y, along);
  // Les guirlandes, du pavillon aux mâts.
  for (const x of [-8, -2.7, 2.7, 8]) d.cylinder(x, 5.7, lift(x, 5.7) - 0.1, 3.6, 0.05, 0.04, 6, IRON);
  const strand = (a: readonly number[], b: readonly number[]): void => {
    const m = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.6);
    const at = (t: number): number[] => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t - 0.9 * t * (1 - t)];
    for (let k = 0; k < m; k++) {
      d.bar(at(k / m), at((k + 1) / m), 0.014, IRON, 3);
      const p = at((k + 0.5) / m);
      d.box(p[0] - 0.035, p[1] - 0.035, p[2] - 0.11, p[0] + 0.035, p[1] + 0.035, p[2] - 0.02, bulb, '');
    }
  };
  strand([-4.2, -2.5, 3.1], [-8, 5.7, 3.55]);
  strand([-1.4, -2.5, 3.1], [-2.7, 5.7, 3.55]);
  strand([1.4, -2.5, 3.1], [2.7, 5.7, 3.55]);
  strand([4.2, -2.5, 3.1], [8, 5.7, 3.55]);
  for (const [x0, x1] of [[-8, -2.7], [-2.7, 2.7], [2.7, 8]] as const) strand([x0, 5.7, 3.55], [x1, 5.7, 3.55]);
  d.world();
}

/** Un parterre en arc : une bordure de pierre, une haie basse, la terre plantée. Le centre de l'arc à l'origine. */
export function parterre(d: Decor, at: V3, middle: number, half: number, r0: number, r1: number, lift: (x: number, y: number) => number): void {
  d.frame(at, 0);
  const n = 14, kerb = paint(0x8d8a82, 0.8), soil = paint(0x1f1811, 0.95);
  const P = (r: number, t: number, z: number): number[] => {
    const x = r * Math.cos(middle + t * half), y = r * Math.sin(middle + t * half);
    return [x, y, z + lift(x, y)];
  };
  for (let k = 0; k < n; k++) {
    const a = -1 + (2 * k) / n, b = -1 + (2 * (k + 1)) / n;
    d.face([P(r1, a, -0.1), P(r1, b, -0.1), P(r1, b, 0.36), P(r1, a, 0.36)], kerb);
    d.face([P(r0, b, -0.1), P(r0, a, -0.1), P(r0, a, 0.36), P(r0, b, 0.36)], kerb);
    d.face([P(r1 - 0.28, a, 0.36), P(r1, a, 0.36), P(r1, b, 0.36), P(r1 - 0.28, b, 0.36)], kerb);
    d.face([P(r0, a, 0.36), P(r0 + 0.28, a, 0.36), P(r0 + 0.28, b, 0.36), P(r0, b, 0.36)], kerb);
    d.face([P(r0 + 0.28, a, 0.3), P(r1 - 0.28, a, 0.3), P(r1 - 0.28, b, 0.3), P(r0 + 0.28, b, 0.3)], soil);
    // Une haie basse au bord du dedans, des touffes fleuries au milieu ; au-dehors, les buissons de la carte.
    for (const [r, w] of [[r0 + 0.5, 0.2]] as const) {
      const leaf = paint([0x22341c, 0x273b20, 0x1f301a][k % 3], 0.95), h = 0.62 + 0.02 * (k % 2);
      d.face([P(r + w, a, 0.3), P(r + w, b, 0.3), P(r + w, b, h), P(r + w, a, h)], leaf);
      d.face([P(r - w, b, 0.3), P(r - w, a, 0.3), P(r - w, a, h), P(r - w, b, h)], leaf);
      d.face([P(r - w, a, h), P(r + w, a, h), P(r + w, b, h), P(r - w, b, h)], leaf);
      if (k === 0) d.face([P(r - w, a, 0.3), P(r + w, a, 0.3), P(r + w, a, h), P(r - w, a, h)], leaf);
      if (k === n - 1) d.face([P(r + w, b, 0.3), P(r - w, b, 0.3), P(r - w, b, h), P(r + w, b, h)], leaf);
    }
    d.fine = true;
    // Des touffes : un coussin de feuilles, quelques fleurs dessus.
    for (let q = 0; q < 4; q++) {
      const c = P(r0 + 1.05 + ((r1 - r0 - 2.1) * (q + 0.5)) / 4, a + (b - a) * (0.25 + 0.17 * ((q * 2 + k) % 4)), 0.3), w = 0.2 + 0.05 * ((k + q) % 3);
      d.cylinder(c[0], c[1], c[2] - 0.02, c[2] + 0.13, w, w, 7, paint([0x24361b, 0x2a3d20, 0x1f3018][(k + q) % 3], 0.95), { top: null });
      d.cylinder(c[0], c[1], c[2] + 0.13, c[2] + 0.22, w, 0.5 * w, 7, paint(0x2b3f21, 0.95));
      const tone = paint([0x7d5f66, 0x8f8871, 0x6a6474, 0x80704a][(k * 3 + q) % 4], 0.9);
      for (let f = 0; f < 4; f++) {
        const t = f * 1.7 + q + k, u = 0.6 * w;
        d.cylinder(c[0] + u * Math.cos(t), c[1] + u * Math.sin(t), c[2] + 0.17, c[2] + 0.27 + 0.03 * (f % 2), 0.02, 0.045, 5, tone);
      }
    }
    d.fine = false;
  }
  for (const e of [-1, 1]) {
    const q = [P(r0, e, -0.1), P(r1, e, -0.1), P(r1, e, 0.36), P(r0, e, 0.36)];
    d.face(e < 0 ? q : [...q].reverse(), kerb);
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
