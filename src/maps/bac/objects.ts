// Ce qu'on renverse au Bac à sable : des groupes d'objets, chacun à sa place, assez loin les uns des autres pour ne pas se réveiller ensemble. Un objet
// endormi ne coûte rien ; un groupe se défait en gardant moins de contacts que la physique n'en compte.
import type { Prop } from '../types.ts';
import { BANDS, BAND_LIST, BOWL, LANES, LOOP, PAD, PITCH, RAMPS, bandY } from './plan.ts';

export type Place = (kind: Prop['kind'], x: number, y: number, z?: number, heading?: number) => void;

/** Le pas des caisses empilées, et leur hauteur. */
export const CRATE = { step: 0.93, size: 0.9 } as const;
/** Un mur ou une pyramide de caisses, face au nord ou à l'est : `n` caisses à la base, `rows` rangs, un de moins par rang s'il est `pointed`. */
function crates(put: Place, x: number, y: number, n: number, rows: number, o: { along?: 'x' | 'y'; pointed?: boolean } = {}): void {
  for (let r = 0; r < rows; r++) {
    const m = o.pointed ? n - r : r % 2 ? n - 1 : n;
    for (let k = 0; k < m; k++) {
      const u = (k - (m - 1) / 2) * CRATE.step;
      put('crate', o.along === 'y' ? x : x + u, o.along === 'y' ? y + u : y, r * CRATE.size);
    }
  }
}
/** Dix quilles en triangle, la première devant ; `heading` : le sens où l'on arrive. */
function pins(put: Place, x: number, y: number, heading: number, rows = 4, step = 1.25): void {
  const c = Math.cos(heading), s = Math.sin(heading);
  for (let r = 0; r < rows; r++) for (let k = 0; k <= r; k++) {
    const u = r * step * 0.87, v = (k - r / 2) * step;
    put('pin', x + c * u - s * v, y + s * u + c * v);
  }
}
/** Des dominos le long d'une ligne brisée arrondie, à pas constant, chacun face au suivant. */
export function dominoLine(points: readonly (readonly [number, number])[], step: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  let left = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const [ax, ay] = points[i], [bx, by] = points[i + 1];
    const l = Math.hypot(bx - ax, by - ay), h = Math.atan2(by - ay, bx - ax);
    let s = left;
    for (; s <= l; s += step) out.push([ax + ((bx - ax) * s) / l, ay + ((by - ay) * s) / l, h]);
    left = s - l;
  }
  return out;
}
/** Le pas des dominos : plus serrés ou plus écartés, la chute s'essouffle. */
export const DOMINO_STEP = 1.35;
/** Le serpentin des dominos : des courbes de 25 m de rayon au moins, que la chute suit d'un bout à l'autre. */
export const DOMINOS = ((): [number, number, number][] => {
  const pts: [number, number][] = [];
  for (let x = 0; x <= 84; x++) pts.push([122 + x, 168 + 10 * Math.sin((x * 2 * Math.PI) / 100)]);
  return dominoLine(pts, DOMINO_STEP);
})();

/** Les portes à viser : leur place, et de plus en plus étroites. */
export const GATES = [0, 1, 2, 3, 4, 5, 6].map((k) => ({ x: -186 - 32 * k, y: 80 + (k % 2 ? 5 : -5), width: 4.2 - 0.32 * k }));
export const SLALOM_LINE = { x0: -178, step: 18, n: 13, y: 44 } as const;

/** Le magasin de porcelaine : des rayons serrés, une allée en S de 3 m. `x`, `y` : son coin sud-ouest. */
export const SHOP = { x: -132, y: 60, w: 40, d: 50, aisle: 3.4 } as const;

export function objects(put: Place): void {
  // ── La place ──
  crates(put, 0, 88, 6, 6, { pointed: true });
  pins(put, -30, 84, Math.PI / 2);
  pins(put, 30, 84, Math.PI / 2);
  for (const x of [-9, 9]) put('ball', x, 112);
  // Un mur de barils, un mur de pneus.
  for (let k = 0; k < 8; k++) for (let r = 0; r < 3; r++) put('barrel', 60 + (k - 3.5) * 0.62, 84, 0.86 * r);
  for (let k = 0; k < 7; k++) for (let r = 0; r < 4; r++) put('tyre', 86 + (k - 3) * 0.68, 84, 0.22 * r);
  // Trois tours de caisses, et un mur derrière elles.
  for (const [x, y] of [[112, 70], [122, 84], [112, 98]] as const) for (let r = 0; r < 5; r++) for (const u of [0, 1]) for (const v of [0, 1]) put('crate', x + u * CRATE.step, y + v * CRATE.step, r * CRATE.size);
  crates(put, 60, 118, 9, 4);

  // ── Le magasin de porcelaine ──
  shop(put);

  // ── Le slalom et les portes ──
  for (let k = 0; k < SLALOM_LINE.n; k++) put('cone', SLALOM_LINE.x0 - SLALOM_LINE.step * k, SLALOM_LINE.y);
  for (const g of GATES) for (const side of [-1, 1]) put('pin', g.x, g.y + side * (g.width / 2 + 0.36));

  // ── Les dominos ──
  for (const [x, y, h] of DOMINOS) put('domino', x, y, 0, h);
  put('ball', DOMINOS[DOMINOS.length - 1][0] + 3, DOMINOS[DOMINOS.length - 1][1]);

  // ── Le terrain de ballon ──
  put('ball', PITCH.x, PITCH.y);
  for (const [u, v] of [[-22, -16], [-22, 16], [22, -16], [22, 16]] as const) put('ball', PITCH.x + u, PITCH.y + v);

  // ── Les sauts : des plots au pied des rampes, des cibles au bout ──
  for (const r of RAMPS) {
    if (r.id === 'mur') continue;
    const c = Math.cos(r.heading), s = Math.sin(r.heading);
    for (const u of [-9, -4]) for (const v of [-1, 1]) put('cone', r.x + c * u - s * v * (r.half + 0.5), r.y + s * u + c * v * (r.half + 0.5));
  }
  crates(put, 420, LANES.big, 8, 5, { along: 'y' });
  pins(put, 262, LANES.middle, 0);
  pins(put, 268, LANES.small, 0, 3);
  crates(put, -356, LANES.middle, 7, 4, { along: 'y' });
  for (const v of [-4, 0, 4]) put('ball', -306, LANES.small + v);

  // ── Le rond ──
  for (let k = 0; k < 8; k++) put('tyre', PAD.x + 2.4 * Math.cos((k * Math.PI) / 4), PAD.y + 2.4 * Math.sin((k * Math.PI) / 4));
  for (let k = 0; k < 12; k++) put('cone', PAD.x + PAD.rings[1] * Math.cos((k * Math.PI) / 6), PAD.y + PAD.rings[1] * Math.sin((k * Math.PI) / 6));

  // ── Les revêtements : un plot à chaque séparation, tous les 50 m ──
  for (let k = 0; k <= BAND_LIST.length; k++) for (let x = BANDS.x1 - 30; x > BANDS.x0; x -= 50) put('cone', x, BANDS.top - BANDS.step * k);
  for (const id of ['snow', 'ice'] as const) for (const v of [-1, 1]) put('barrel', BANDS.x0 + 12, bandY(id) + 4 * v);

  // ── Les deux bouts de la ligne droite ──
  for (let k = 0; k < 10; k++) put(k % 2 ? 'barrel' : 'tyre', LOOP.x + 7 * Math.cos((k * Math.PI) / 5), LOOP.y + 7 * Math.sin((k * Math.PI) / 5));
  for (let k = 0; k < 10; k++) put('cone', BOWL.x + 12 * Math.cos((k * Math.PI) / 5), BOWL.y + 12 * Math.sin((k * Math.PI) / 5));
}

/** Deux allées en S entre des rayons de cartons, de quilles, de poubelles et de plots. */
function shop(put: Place): void {
  const { x, y, w } = SHOP;
  const shelf = (kind: Prop['kind'], ax: number, ay: number, bx: number, by: number, step: number): void => {
    const l = Math.hypot(bx - ax, by - ay), n = Math.round(l / step);
    for (let k = 0; k <= n; k++) put(kind, ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n);
  };
  // Les cloisons du S : trois rayons en travers, ouverts chacun d'un côté.
  shelf('bin', x, y + 10, x + w - 7, y + 10, 1.5);
  shelf('crate', x + 7, y + 20, x + w, y + 20, 1.6);
  shelf('pin', x, y + 30, x + w - 7, y + 30, 1.6);
  shelf('bin', x + 7, y + 40, x + w, y + 40, 1.5);
  // Des îlots au milieu des allées : il faut choisir son côté.
  for (const [u, v, kind] of [[10, 5, 'cone'], [22, 5, 'cone'], [34, 5, 'cone'], [12, 15, 'barrel'], [26, 15, 'barrel'], [14, 25, 'board'], [28, 25, 'board'], [12, 35, 'cone'], [24, 35, 'barrel'], [34, 35, 'cone']] as const) put(kind, x + u, y + v, 0, kind === 'board' ? Math.PI / 2 : 0);
  // La vitrine : deux petites pyramides.
  crates(put, x + 10, y + 46, 4, 4, { pointed: true });
  crates(put, x + 28, y + 46, 4, 4, { pointed: true });
}
