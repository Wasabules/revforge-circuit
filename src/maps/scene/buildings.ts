// Des bâtiments simples, montés par le code : maisons, église, grange, moulin, hangars, tribunes, stands, passerelles.
import { Rng } from '../kit/num.ts';
import type { V3 } from '../../cars/kit/vec.ts';
import { Decor, paint, type Paint } from './decor.ts';

const GLASS = paint(0x2a3640, 0.12, 0.2);
const WOOD = paint(0x6b4f36, 0.85);
const DARK = paint(0x2b2c2e, 0.8);

export interface HouseStyle {
  walls: readonly number[];
  roofs: readonly number[];
  shutters: readonly number[];
}
export const VILLAGE: HouseStyle = { walls: [0xd8cdb4, 0xc9bb9c, 0xe0d8c8, 0xb9ac94, 0xcfc0a6], roofs: [0x8a4b33, 0x7a4330, 0x96563a, 0x6f4a3a], shutters: [0x5d7487, 0x6b7d5a, 0x7a3a32, 0x8d8a80] };
export const MOUNTAIN: HouseStyle = { walls: [0xa79f92, 0xb5ac9d, 0x9c9488, 0xc4bba9], roofs: [0x55504a, 0x5f5850, 0x4b4742], shutters: [0x6b4a30, 0x7a5638, 0x4f5f4a] };

/** Une maison : x le long du faîtage. */
export function house(d: Decor, at: V3, heading: number, o: { l: number; w: number; h: number; style: HouseStyle; seed: number; sink?: number }): void {
  const rng = new Rng(o.seed);
  d.frame(at, heading);
  d.fine = false;
  const wall = paint(rng.pick(o.style.walls), 0.9), roof = paint(rng.pick(o.style.roofs), 0.85), shut = paint(rng.pick(o.style.shutters), 0.7);
  const { l, w, h } = o;
  d.box(-l / 2, -w / 2, -(o.sink ?? 1.5), l / 2, w / 2, h, wall, 'zZ');
  d.gable(-l / 2, -w / 2, l / 2, w / 2, h, w * 0.36, roof, wall, 0.45);
  const cx = rng.range(-l * 0.3, l * 0.3);
  d.box(cx - 0.35, 0.3, h + w * 0.2, cx + 0.35, 0.9, h + w * 0.36 + 0.9, paint(0x8d6a56, 0.9), 'z');
  d.fine = true;
  const floors = Math.max(1, Math.round(h / 2.8)), bays = Math.max(2, Math.round(l / 3.2));
  for (const side of [-1, 1]) for (let f = 0; f < floors; f++) for (let b = 0; b < bays; b++) {
    const x = -l / 2 + (l * (b + 0.5)) / bays, y = side * (w / 2 + 0.015), z = 0.9 + f * 2.7;
    const door = f === 0 && b === (o.seed % bays) && side < 0;
    const hw = 0.48, z0 = door ? 0 : z, z1 = door ? 2.1 : z + 1.25;
    if (z1 > h - 0.2) continue;
    const q = (x0: number, x1: number, zz0: number, zz1: number, yy: number, c: Paint): void => d.face(side < 0 ? [[x0, yy, zz0], [x1, yy, zz0], [x1, yy, zz1], [x0, yy, zz1]] : [[x1, yy, zz0], [x0, yy, zz0], [x0, yy, zz1], [x1, yy, zz1]], c);
    q(x - hw - 0.08, x + hw + 0.08, z0, z1 + 0.08, y, paint(0xe6e0d2, 0.85));
    q(x - hw, x + hw, z0, z1, y + side * 0.01, door ? shut : GLASS);
    if (!door) {
      q(x - hw - 0.5, x - hw - 0.06, z0, z1, y + side * 0.02, shut);
      q(x + hw + 0.06, x + hw + 0.5, z0, z1, y + side * 0.02, shut);
    }
  }
  d.fine = false;
  d.world();
}

/** Une église : la nef, le clocher et sa flèche. */
export function church(d: Decor, at: V3, heading: number, style: HouseStyle): void {
  d.frame(at, heading);
  const stone = paint(style.walls[0], 0.92), roof = paint(0x565a60, 0.75);
  d.box(-10, -4.5, -2, 10, 4.5, 7, stone, 'zZ');
  d.gable(-10, -4.5, 10, 4.5, 7, 4.2, roof, stone, 0.4);
  d.box(9, -3, -2, 15, 3, 15.5, stone, 'zZ');
  const top = [[9 - 0.3, -3.3, 15.5], [15.3, -3.3, 15.5], [15.3, 3.3, 15.5], [8.7, 3.3, 15.5]];
  const tip = [12, 0, 29];
  for (let i = 0; i < 4; i++) d.face([top[i], top[(i + 1) % 4], tip], roof);
  d.fine = true;
  for (const [x, y, s] of [[12, -3.02, -1], [12, 3.02, 1]] as const) {
    const p = [[x - 0.7, y, 11], [x + 0.7, y, 11], [x + 0.7, y, 13.8], [x - 0.7, y, 13.8]];
    d.face(s < 0 ? p : [...p].reverse(), DARK);
  }
  for (let k = 0; k < 4; k++) for (const s of [-1, 1]) {
    const x = -7.5 + 4.6 * k, y = s * 4.53;
    const p = [[x - 0.5, y, 2.4], [x + 0.5, y, 2.4], [x + 0.5, y, 5.4], [x - 0.5, y, 5.4]];
    d.face(s < 0 ? p : [...p].reverse(), GLASS);
  }
  d.fine = false;
  d.world();
}

/** Une grange de bois sur un soubassement de pierre. */
export function barn(d: Decor, at: V3, heading: number, o: { l?: number; w?: number; h?: number } = {}): void {
  const l = o.l ?? 24, w = o.w ?? 12, h = o.h ?? 5.2;
  d.frame(at, heading);
  const wood = paint(0x77604a, 0.9), stone = paint(0xa39a8a, 0.95);
  d.box(-l / 2, -w / 2, -2, l / 2, w / 2, 1.2, stone, 'zZ');
  d.box(-l / 2, -w / 2, 1.2, l / 2, w / 2, h, wood, 'zZ');
  d.gable(-l / 2, -w / 2, l / 2, w / 2, h, w * 0.42, paint(0x7d4a36, 0.88), wood, 0.7);
  d.fine = true;
  for (let x = -l / 2 + 0.6; x < l / 2; x += 0.6) for (const s of [-1, 1]) {
    const y = s * (w / 2 + 0.012);
    const p = [[x - 0.03, y, 1.2], [x + 0.03, y, 1.2], [x + 0.03, y, h], [x - 0.03, y, h]];
    d.face(s < 0 ? p : [...p].reverse(), paint(0x4f3f30, 0.95));
  }
  d.face([[-2.4, -w / 2 - 0.03, 0], [2.4, -w / 2 - 0.03, 0], [2.4, -w / 2 - 0.03, 4.2], [-2.4, -w / 2 - 0.03, 4.2]], paint(0x3d3026, 0.95));
  d.fine = false;
  d.world();
}

/** Un moulin à vent de pierre. */
export function windmill(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  const stone = paint(0xc6b999, 0.95);
  d.cylinder(0, 0, -1, 9.5, 4.1, 3.2, 20, stone);
  d.cylinder(0, 0, 9.5, 13.2, 3.5, 0.05, 20, paint(0x5c5148, 0.9));
  d.bar([0, -2.6, 10.2], [0, -4.6, 10.5], 0.4, WOOD, 8);
  for (let k = 0; k < 4; k++) {
    const a = 0.5 + (k * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
    const P = (r: number, v: number): number[] => [c * r - s * v, -4.5, 10.5 + s * r + c * v];
    d.bar(P(0, 0), P(8.2, 0), 0.22, WOOD);
    for (let r = 1.6; r < 8.1; r += 0.8) d.bar(P(r, -0.1), P(r, 1.5), 0.07, WOOD);
    d.bar(P(1.6, 1.5), P(8, 1.5), 0.08, WOOD);
    d.face([P(1.6, 0.1), P(8, 0.1), P(8, 1.45), P(1.6, 1.45)].map((p) => [p[0], p[1] + 0.05, p[2]]), paint(0xe2dcc9, 0.9), { double: true });
  }
  d.fine = true;
  d.face([[-0.6, -4.12, 0], [0.6, -4.12, 0], [0.6, -4.05, 2.1], [-0.6, -4.05, 2.1]], DARK);
  d.fine = false;
  d.world();
}

const SHIRTS = [0xa5483d, 0x46688f, 0xc9c7be, 0x343a45, 0xc2a05a, 0x5b7457, 0x6d5a72, 0x7b7f86, 0xb07a52, 0xd9d6cc, 0x2b2f36, 0x8fa3b5];

/** Une tribune : `l` m de long le long de x, face à −y ; gradins, public, et un toit si `roof`. */
export function grandstand(d: Decor, at: V3, heading: number, o: { l: number; rows: number; roof: boolean; seed: number; fill?: number; seat: number; accent: number }): void {
  const rng = new Rng(o.seed);
  d.frame(at, heading);
  d.fine = false;
  const concrete = paint(0xb2afa7, 0.9), steel = paint(0xd7dadb, 0.45, 0.3), seat = paint(o.seat, 0.7);
  const step = 0.82, rise = 0.46, z0 = 1.6;
  const depth = o.rows * step, top = z0 + o.rows * rise;
  d.box(-o.l / 2, 0, -1.2, o.l / 2, 0.25, z0, paint(0xe8e6df, 0.8), 'z');
  // Un bandeau de couleur au pied.
  d.face([[-o.l / 2, -0.012, 0.35], [o.l / 2, -0.012, 0.35], [o.l / 2, -0.012, 1.25], [-o.l / 2, -0.012, 1.25]], paint(o.accent, 0.6));
  for (let r = 0; r < o.rows; r++) {
    const y = 0.25 + r * step, z = z0 + r * rise;
    d.face([[-o.l / 2, y, z], [o.l / 2, y, z], [o.l / 2, y + step, z], [-o.l / 2, y + step, z]], concrete);
    d.face([[-o.l / 2, y + step, z], [o.l / 2, y + step, z], [o.l / 2, y + step, z + rise], [-o.l / 2, y + step, z + rise]], concrete);
    d.box(-o.l / 2 + 0.3, y + step * 0.42, z, o.l / 2 - 0.3, y + step * 0.86, z + 0.34, seat, 'zy', paint(o.seat, 0.6));
    d.face([[-o.l / 2 + 0.3, y + step * 0.42, z], [o.l / 2 - 0.3, y + step * 0.42, z], [o.l / 2 - 0.3, y + step * 0.42, z + 0.34], [-o.l / 2 + 0.3, y + step * 0.42, z + 0.34]], paint(o.seat, 0.8));
  }
  const yb = 0.25 + depth;
  d.face([[o.l / 2, yb, -1], [-o.l / 2, yb, -1], [-o.l / 2, yb, top], [o.l / 2, yb, top]], concrete);
  for (const s of [-1, 1]) {
    const x = (s * o.l) / 2;
    const p = [[x, 0, -1], [x, yb, -1], [x, yb, top], [x, 0, z0]];
    d.face(s > 0 ? p : [...p].reverse(), concrete);
  }
  if (o.roof) {
    const zr = top + 3.6, y0 = -2.6, y1 = yb + 1.2;
    d.box(-o.l / 2 - 1, y0, zr, o.l / 2 + 1, y1, zr + 0.35, steel, '', paint(0xc9cccd, 0.6, 0.1));
    d.face([[-o.l / 2 - 1, y0 - 0.02, zr - 0.35], [o.l / 2 + 1, y0 - 0.02, zr - 0.35], [o.l / 2 + 1, y0 - 0.02, zr + 0.5], [-o.l / 2 - 1, y0 - 0.02, zr + 0.5]], paint(o.accent, 0.55), { double: true });
    const n = Math.max(2, Math.round(o.l / 10));
    for (let k = 0; k <= n; k++) {
      const x = -o.l / 2 + (o.l * k) / n;
      d.bar([x, yb + 0.3, -1], [x, yb + 0.3, zr], 0.34, steel);
      d.bar([x, yb + 0.3, zr - 2.6], [x, y0 + 2.2, zr], 0.16, steel);
      d.bar([x, y0, zr - 0.1], [x, y1, zr - 0.1], 0.24, steel);
    }
  }
  // Le public : de près, des bustes ; de loin, une tache par personne, qui porte aussi son ombre.
  d.stand = true;
  const fill = o.fill ?? 0.5;
  for (let r = 0; r < o.rows; r++) for (let x = -o.l / 2 + 0.6; x < o.l / 2 - 0.5; x += 0.58) {
    const crowd = fill * (0.55 + 0.7 * Math.sin(x * 0.11 + r * 0.7 + o.seed) ** 2);
    if (rng.next() > crowd) continue;
    const y = 0.25 + r * step + step * 0.6 + rng.range(-0.05, 0.05), z = z0 + r * rise + 0.34, px = x + rng.range(-0.1, 0.1);
    const c = paint(rng.pick(SHIRTS), 0.95), up = rng.next() < 0.05 ? 0.24 : 0;
    const skin = paint(rng.next() < 0.75 ? 0xb98a6e : 0x6b4a38, 0.85), hair = paint(rng.pick([0x2b2019, 0x4b3524, 0x8a6a42, 0xb9b6ae, 0x7d2f28]), 0.95);
    const h = 0.5 + up + rng.range(-0.04, 0.06), w0 = 0.17, w1 = 0.2;
    d.tier = 'far';
    d.face([[px - w1, y - 0.12, z], [px + w1, y - 0.12, z], [px + w1 * 0.8, y - 0.08, z + h], [px - w1 * 0.8, y - 0.08, z + h]], c);
    d.face([[px - 0.09, y - 0.1, z + h], [px + 0.09, y - 0.1, z + h], [px + 0.08, y - 0.08, z + h + 0.24], [px - 0.08, y - 0.08, z + h + 0.24]], skin);
    d.tier = 'near';
    const A = [[px - w0, y - 0.12, z], [px + w0, y - 0.12, z], [px + w0, y + 0.1, z], [px - w0, y + 0.1, z]];
    const B = [[px - w1, y - 0.1, z + h * 0.78], [px + w1, y - 0.1, z + h * 0.78], [px + w1, y + 0.08, z + h * 0.78], [px - w1, y + 0.08, z + h * 0.78]];
    const C = [[px - 0.07, y - 0.06, z + h], [px + 0.07, y - 0.06, z + h], [px + 0.07, y + 0.05, z + h], [px - 0.07, y + 0.05, z + h]];
    for (let k = 0; k < 4; k++) {
      const j = (k + 1) % 4;
      if (k !== 2) d.face([A[k], A[j], B[j], B[k]], c);
      d.face([B[k], B[j], C[j], C[k]], c);
    }
    // Les jambes, vers l'avant.
    if (!up) d.box(px - 0.16, y - 0.42, z - 0.02, px + 0.16, y - 0.1, z + 0.13, paint(rng.pick([0x2d3442, 0x3a3d42, 0x5a5348, 0x23262b]), 0.95), 'zY');
    const hz = z + h + 0.02;
    d.cylinder(px, y - 0.02, hz, hz + 0.15, 0.075, 0.1, 6, skin, { top: null });
    d.cylinder(px, y - 0.01, hz + 0.15, hz + 0.25, 0.105, 0.05, 6, hair);
  }
  d.stand = false;
  d.fine = false;
  d.world();
}

/** Les stands : `l` m le long de x, garages ouverts face à −y, un étage vitré, une tour au bout. */
export function pitBuilding(d: Decor, at: V3, heading: number, o: { l: number; w: number; accent: number; name: string }): void {
  d.frame(at, heading);
  d.fine = false;
  const white = paint(0xe9e8e2, 0.75), grey = paint(0x8f9496, 0.7), accent = paint(o.accent, 0.55);
  const { l, w } = o;
  const bay = 6, n = Math.floor(l / bay);
  // Le rez-de-chaussée : des garages en retrait.
  d.box(-l / 2, 3.2, -1, l / 2, w, 4.2, white, 'z');
  for (let k = 0; k <= n; k++) {
    const x = -l / 2 + (l * k) / n;
    d.box(x - 0.22, 0, -1, x + 0.22, 3.4, 4.2, white, 'zZ');
  }
  d.box(-l / 2, 0, 3.5, l / 2, 3.4, 4.2, white, '', white);
  for (let k = 0; k < n; k++) {
    const x0 = -l / 2 + (l * k) / n + 0.22, x1 = x0 + l / n - 0.44;
    d.face([[x0, 3.18, 0], [x1, 3.18, 0], [x1, 3.18, 3.5], [x0, 3.18, 3.5]], k % 3 === 1 ? paint(0x3a3f44, 0.8) : paint(0x52585c, 0.75));
    d.fine = true;
    d.face([[x0 + 0.4, 3.15, 0.2], [x1 - 0.4, 3.15, 0.2], [x1 - 0.4, 3.15, 2.5], [x0 + 0.4, 3.15, 2.5]], paint([0x8c2f28, 0x274b78, 0x2f3a35, 0xb98a2f][k % 4], 0.6));
    d.face([[x0, 0.02, 0.012], [x1, 0.02, 0.012], [x1, 3.16, 0.012], [x0, 3.16, 0.012]], paint(0x75787a, 0.55));
    d.frameText(o.accent, `${k + 1}`, x0 + (x1 - x0) / 2, -0.02, 3.6, 0.45);
    d.fine = false;
  }
  // L'étage : des baies vitrées sous un bandeau.
  d.box(-l / 2 + 1, 1.2, 4.2, l / 2 - 1, w - 0.5, 7.6, white, 'zy');
  d.face([[-l / 2 + 1, 1.2, 4.9], [l / 2 - 1, 1.2, 4.9], [l / 2 - 1, 1.2, 7.1], [-l / 2 + 1, 1.2, 7.1]], GLASS);
  d.face([[-l / 2 + 1, 1.2, 4.2], [l / 2 - 1, 1.2, 4.2], [l / 2 - 1, 1.2, 4.9], [-l / 2 + 1, 1.2, 4.9]], white);
  d.face([[-l / 2 + 1, 1.2, 7.1], [l / 2 - 1, 1.2, 7.1], [l / 2 - 1, 1.2, 7.6], [-l / 2 + 1, 1.2, 7.6]], white);
  for (let k = 0; k <= n * 2; k++) {
    const x = -l / 2 + 1 + ((l - 2) * k) / (n * 2);
    d.box(x - 0.05, 1.1, 4.9, x + 0.05, 1.2, 7.1, grey, 'zZY');
  }
  d.box(-l / 2, -1.2, 7.6, l / 2, w, 8, grey, '', paint(0xb9bcbc, 0.8));
  d.face([[-l / 2, -1.22, 7.55], [l / 2, -1.22, 7.55], [l / 2, -1.22, 8.05], [-l / 2, -1.22, 8.05]], accent);
  // Le balcon.
  d.bar([-l / 2, 0.05, 5.2], [l / 2, 0.05, 5.2], 0.06, grey);
  d.fine = true;
  for (let x = -l / 2; x <= l / 2; x += 1.5) d.bar([x, 0.05, 4.2], [x, 0.05, 5.2], 0.04, grey);
  d.fine = false;
  // La tour de course.
  const tx = -l / 2 - 8;
  d.box(tx - 5, 2, -1, tx + 5, w - 1, 11, white, 'z');
  d.box(tx - 5.6, 1.2, 11, tx + 5.6, w - 0.4, 14.6, white, 'zy');
  d.face([[tx - 5.6, 1.2, 11.7], [tx + 5.6, 1.2, 11.7], [tx + 5.6, 1.2, 14], [tx - 5.6, 1.2, 14]], GLASS);
  d.face([[tx - 5.6, 1.2, 11], [tx + 5.6, 1.2, 11], [tx + 5.6, 1.2, 11.7], [tx - 5.6, 1.2, 11.7]], accent);
  d.face([[tx - 5.6, 1.2, 14], [tx + 5.6, 1.2, 14], [tx + 5.6, 1.2, 14.6], [tx - 5.6, 1.2, 14.6]], white);
  d.box(tx - 6.2, 0.4, 14.6, tx + 6.2, w, 15, grey, '', grey);
  d.text(o.name, tx, 1.98, 8.4, 1, accent, { align: 'center' });
  d.bar([tx, 6, 15], [tx, 6, 21], 0.12, grey);
  d.world();
}

/** Une passerelle par-dessus la route : le long de y, de y0 à y1, à la hauteur z. */
export function footbridge(d: Decor, at: V3, heading: number, o: { y0: number; y1: number; z: number; name: string; color: number; text: number }): void {
  d.frame(at, heading);
  d.fine = false;
  const steel = paint(0xc9ccce, 0.5, 0.2), face = paint(o.color, 0.6);
  for (const x of [-1.3, 1.3]) {
    d.box(x - 0.1, o.y0, o.z, x + 0.1, o.y1, o.z + 0.3, steel, '');
    d.box(x - 0.1, o.y0, o.z + 2.4, x + 0.1, o.y1, o.z + 2.6, steel, '');
    const n = Math.round((o.y1 - o.y0) / 2.4);
    for (let k = 0; k <= n; k++) {
      const y = o.y0 + ((o.y1 - o.y0) * k) / n;
      d.bar([x, y, o.z + 0.2], [x, y, o.z + 2.5], 0.1, steel);
      if (k < n) d.bar([x, y, o.z + (k % 2 ? 2.45 : 0.25)], [x, y + (o.y1 - o.y0) / n, o.z + (k % 2 ? 0.25 : 2.45)], 0.08, steel);
    }
  }
  d.box(-1.3, o.y0, o.z, 1.3, o.y1, o.z + 0.12, paint(0x6d6f70, 0.9), '');
  for (const y of [o.y0 + 0.5, o.y1 - 0.5]) {
    for (const x of [-1.2, 1.2]) d.bar([x, y, -1.5], [x, y, o.z + 0.2], 0.4, steel);
    d.bar([-1.2, y, o.z * 0.2], [1.2, y, o.z * 0.75], 0.12, steel);
    const s = y < 0 ? -1 : 1;
    for (let k = 0; k < 14; k++) d.box(-1.1 + 0, y + s * (0.6 + k * 0.45), o.z * (1 - (k + 1) / 14) - 0.08, 1.1, y + s * (0.6 + (k + 1) * 0.45) + (s < 0 ? -0.0 : 0), o.z * (1 - (k + 1) / 14), paint(0x8a8c8d, 0.8), '');
  }
  // Le bandeau, des deux côtés.
  const ym = 0.5 * (o.y0 + o.y1), hw = Math.min(8.5, 0.42 * (o.y1 - o.y0));
  d.box(-1.52, ym - hw, o.z + 0.25, -1.46, ym + hw, o.z + 2.2, face, '');
  d.box(1.46, ym - hw, o.z + 0.25, 1.52, ym + hw, o.z + 2.2, face, '');
  for (const s of [-1, 1]) {
    const c = d.toWorld([s * 1.53, ym, o.z + 0.62]);
    const keep = heading + (s < 0 ? 0 : Math.PI) - Math.PI / 2;
    d.frame(c, keep);
    d.text(o.name, 0, -0.01, 0, 1.15, paint(o.text, 0.5), { align: 'center' });
    d.frame(at, heading);
  }
  d.world();
}

/** Un hangar cintré : l le long de x, w de large, ouvert (porte à demi poussée) face à −x. */
export function hangar(d: Decor, at: V3, heading: number, o: { l: number; w: number; h: number; color: number; roof: number; open?: number; number?: string }): void {
  d.frame(at, heading);
  d.fine = false;
  const { l, w, h } = o;
  const wall = paint(o.color, 0.7, 0.15), roof = paint(o.roof, 0.6, 0.2);
  const eave = h * 0.62, n = 12;
  const arc = Array.from({ length: n + 1 }, (_, k) => {
    const t = k / n;
    return [-w / 2 + w * t, eave + (h - eave) * Math.sin(Math.PI * t)];
  });
  for (let k = 0; k < n; k++) {
    const [y0, z0] = arc[k], [y1, z1] = arc[k + 1];
    const N = (kk: number): number[] => {
      const t = kk / n, a = -Math.cos(Math.PI * t) * (h - eave) * Math.PI, b = w;
      const q = Math.hypot(a, b);
      return [0, a / q, b / q];
    };
    d.face([[-l / 2, y0, z0], [l / 2, y0, z0], [l / 2, y1, z1], [-l / 2, y1, z1]], roof, { normals: [N(k), N(k), N(k + 1), N(k + 1)] });
    d.face([[-l / 2, y1, z1], [l / 2, y1, z1], [l / 2, y0, z0], [-l / 2, y0, z0]], paint(0x585c5e, 0.9));
  }
  d.face([[-l / 2, -w / 2, -0.5], [l / 2, -w / 2, -0.5], [l / 2, -w / 2, eave], [-l / 2, -w / 2, eave]], wall, { double: true });
  d.face([[l / 2, w / 2, -0.5], [-l / 2, w / 2, -0.5], [-l / 2, w / 2, eave], [l / 2, w / 2, eave]], wall, { double: true });
  for (const x of [-l / 2, l / 2]) {
    for (let k = 0; k < n; k++) {
      const [y0, z0] = arc[k], [y1, z1] = arc[k + 1];
      // Ouvert, on en voit le fond du dedans.
      const open = x < 0 && o.open !== undefined;
      const base = open ? eave * 0.92 : -0.5;
      const p = [[x, y1, base], [x, y0, base], [x, y0, z0], [x, y1, z1]];
      d.face(x < 0 ? p : [...p].reverse(), wall, { double: o.open !== undefined });
    }
  }
  if (o.open !== undefined) {
    // Les vantaux, poussés de part et d'autre.
    const half = w / 2, gap = o.open * half;
    for (const s of [-1, 1]) {
      const a = s * gap, b = s * half;
      const x = -l / 2 - 0.15;
      d.box(x - 0.08, Math.min(a, b), 0, x + 0.08, Math.max(a, b), eave * 0.92, paint(o.color, 0.6, 0.2), '');
      d.fine = true;
      for (let y = Math.min(a, b) + 1.2; y < Math.max(a, b); y += 1.2) d.face([[x - 0.09, y + 0.03, 0.1], [x - 0.09, y - 0.03, 0.1], [x - 0.09, y - 0.03, eave * 0.9], [x - 0.09, y + 0.03, eave * 0.9]], DARK);
      d.fine = false;
    }
  }
  if (o.number) {
    const c = d.toWorld([-l / 2 - 0.02, 0, eave + (h - eave) * 0.25]);
    d.frame(c, heading + Math.PI / 2 - Math.PI);
    d.text(o.number, 0, -0.02, 0, h * 0.14, paint(0xf0efe8, 0.6), { align: 'center' });
    d.frame(at, heading);
  }
  d.fine = true;
  for (let x = -l / 2 + 3; x < l / 2; x += 4) for (const s of [-1, 1]) {
    const y = s * (w / 2 + 0.02);
    const p = [[x - 1, y, eave * 0.55], [x + 1, y, eave * 0.55], [x + 1, y, eave * 0.82], [x - 1, y, eave * 0.82]];
    d.face(s < 0 ? p : [...p].reverse(), GLASS);
  }
  d.fine = false;
  d.world();
}

/** Un camion ou une remorque, garé : x vers l'avant. */
export function truck(d: Decor, at: V3, heading: number, body: number, cab: number): void {
  d.frame(at, heading);
  const c = paint(body, 0.55), k = paint(cab, 0.4), t = paint(0x1a1b1c, 0.9);
  d.box(-6, -1.25, 1.05, 4.6, 1.25, 4, c, '');
  d.box(4.9, -1.2, 0.5, 7, 1.2, 3.2, k, '');
  d.face([[7.01, -1, 1.7], [7.01, 1, 1.7], [7.01, 1, 2.8], [7.01, -1, 2.8]], GLASS);
  d.box(-5.8, -1.1, 0.7, 5, 1.1, 1.05, DARK, '');
  for (const x of [-4.8, -3.6, 3.6, 5.9]) for (const y of [-1.2, 0.9]) d.box(x - 0.48, y, 0, x + 0.48, y + 0.3, 0.96, t, 'z');
  d.world();
}

/** Une tente à toit pointu. */
export function tent(d: Decor, at: V3, heading: number, s: number, color: number): void {
  d.frame(at, heading);
  const c = paint(color, 0.8);
  const z = 2.4, top = [0, 0, z + s * 0.32];
  const q = [[-s / 2, -s / 2, z], [s / 2, -s / 2, z], [s / 2, s / 2, z], [-s / 2, s / 2, z]];
  for (let i = 0; i < 4; i++) d.face([q[i], q[(i + 1) % 4], top], c, { double: true });
  for (const p of q) d.bar([p[0], p[1], 0], p, 0.07, paint(0xcfd2d3, 0.4, 0.4));
  d.face([[s / 2, s / 2, 0], [-s / 2, s / 2, 0], [-s / 2, s / 2, z], [s / 2, s / 2, z]], c, { double: true });
  d.world();
}

/** Un mât et son drapeau. */
export function flag(d: Decor, at: V3, heading: number, h: number, bands: readonly number[]): void {
  d.frame(at, heading);
  d.bar([0, 0, -0.3], [0, 0, h], 0.09, paint(0xd9dadb, 0.4, 0.4), 6);
  const w = 1.8 / bands.length;
  bands.forEach((b, i) => {
    const y = (x: number): number => 0.14 * Math.sin(x * 2.6);
    const x0 = 0.06 + i * w, x1 = x0 + w;
    d.face([[x0, y(x0), h - 1.25], [x1, y(x1), h - 1.28], [x1, y(x1), h - 0.1], [x0, y(x0), h - 0.06]], paint(b, 0.8), { double: true });
  });
  d.world();
}

/** Une tour de contrôle : un fût, une vigie vitrée. */
export function controlTower(d: Decor, at: V3, heading: number, o: { l: number; w: number; h: number; accent: number }): void {
  d.frame(at, heading);
  const white = paint(0xd9d8d1, 0.8), grey = paint(0x83888a, 0.7);
  d.box(-o.l / 2, -o.w / 2, -1, o.l / 2, o.w / 2, 4.2, white, 'z', grey);
  d.box(-3, -3, 4.2, 3, 3, o.h - 4, white, 'z');
  d.face([[-3.01, 3, o.h - 6.4], [-3.01, -3, o.h - 6.4], [-3.01, -3, o.h - 5.6], [-3.01, 3, o.h - 5.6]], paint(o.accent, 0.6));
  const z0 = o.h - 4, z1 = o.h - 1.2;
  const ring = (r: number, z: number): number[][] => Array.from({ length: 8 }, (_, k) => [r * Math.cos(((k + 0.5) * Math.PI) / 4), r * Math.sin(((k + 0.5) * Math.PI) / 4), z]);
  const a = ring(4.2, z0), b = ring(5, z1), c = ring(5.6, z1), e = ring(5.6, z1 + 0.5), f = ring(4.4, z0 - 0.5);
  for (let k = 0; k < 8; k++) {
    const j = (k + 1) % 8;
    d.face([f[k], f[j], a[j], a[k]], white);
    d.face([a[k], a[j], b[j], b[k]], GLASS);
    d.face([b[j], b[k], c[k], c[j]].map((p) => p), grey, { double: true });
    d.face([c[k], c[j], e[j], e[k]], grey);
    d.bar(a[k], b[k], 0.16, grey);
  }
  d.face(e, grey);
  d.bar([0, 0, z1], [0, 0, z1 + 6], 0.1, grey);
  d.world();
}

/** Un avion de tourisme, aile haute : x vers le nez. */
export function lightPlane(d: Decor, at: V3, heading: number, body: number, accent: number): void {
  d.frame(at, heading);
  d.fine = false;
  const white = paint(body, 0.4), trim = paint(accent, 0.45), dark = paint(0x1c1e20, 0.8);
  const sections: [number, number, number, number][] = [[4, 0.45, 1.0, 1.65], [3.2, 0.55, 0.8, 1.75], [1.4, 0.58, 0.75, 2.2], [-0.4, 0.55, 0.78, 2.15], [-2.4, 0.3, 0.95, 1.75], [-4.2, 0.1, 1.2, 1.6]];
  for (let k = 0; k + 1 < sections.length; k++) {
    const [x0, w0, a0, b0] = sections[k], [x1, w1, a1, b1] = sections[k + 1];
    const R = (x: number, w: number, a: number, b: number): number[][] => [[x, -w, a], [x, w, a], [x, w, b], [x, -w, b]];
    const p = R(x0, w0, a0, b0), q = R(x1, w1, a1, b1);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      d.face([p[i], p[j], q[j], q[i]], i === 2 && k === 2 ? GLASS : i === 0 ? trim : white, { double: true });
    }
  }
  for (const s of [-1, 1]) {
    const y = s * 0.585;
    const win = [[1.5, y, 1.5], [-0.6, y * 0.96, 1.5], [-0.4, y * 0.95, 2.05], [1.2, y, 2.1]];
    d.face(s < 0 ? [win[1], win[0], win[3], win[2]] : win, GLASS, { double: true });
    const band = [[3.2, s * 0.56, 1.25], [-3.6, s * 0.2, 1.35], [-3.6, s * 0.2, 1.48], [3.2, s * 0.56, 1.45]];
    d.face(band, trim, { double: true });
  }
  // L'aile, les empennages.
  const slab = (pts: number[][], t: number, c: Paint): void => {
    const up = pts.map((p) => [p[0], p[1], p[2] + t]);
    d.face(up, c);
    d.face([...pts].reverse(), c);
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      d.face([pts[i], pts[j], up[j], up[i]], c);
    }
  };
  slab([[0.1, -5, 2.35], [1.5, -5, 2.4], [1.7, 0, 2.22], [1.5, 5, 2.4], [0.1, 5, 2.35], [0, 0, 2.2]].reverse().map((p) => p), 0.14, white);
  slab([[-4.2, -1.7, 1.45], [-3.4, -1.7, 1.45], [-3.2, 0, 1.45], [-3.4, 1.7, 1.45], [-4.2, 1.7, 1.45]].reverse(), 0.07, white);
  d.face([[-3.1, 0.04, 1.6], [-4.3, 0.04, 1.55], [-4.5, 0.04, 2.75], [-3.95, 0.04, 2.75]], trim, { double: true });
  for (const s of [-1, 1]) {
    d.bar([1, s * 0.55, 1], [0.95, s * 2.6, 2.3], 0.07, white);
    d.bar([0.5, s * 0.5, 0.85], [0.4, s * 1.15, 0.3], 0.09, white);
    d.cylinder(0.4, s * 1.2, 0.02, 0.42, 0.18, 0.18, 8, dark);
  }
  d.bar([3.5, 0, 0.95], [3.6, 0, 0.3], 0.08, white);
  d.cylinder(3.6, 0, 0.02, 0.36, 0.15, 0.15, 8, dark);
  // L'hélice, à l'arrêt.
  d.bar([4.1, 0, 1.3], [4.4, 0, 1.3], 0.24, trim, 8);
  d.bar([4.35, -0.75, 0.85], [4.35, 0.75, 1.75], 0.09, dark);
  d.world();
}
