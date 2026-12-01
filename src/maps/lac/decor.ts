// Le bâti du lac : cabanes de pêche, barques prises dans la glace, bottes de paille, jalons, ponton, arche du départ. Tout sous la neige.
import type { V3 } from '../../cars/kit/vec.ts';
import { Rng, hash2 } from '../kit/num.ts';
import { Decor, paint, type Paint } from '../scene/decor.ts';
import { along } from '../scene/roadside.ts';
import type { Wall } from '../types.ts';

export const SNOW = paint(0xf1f5f8, 0.85);
const SNOW_SHADE = paint(0xdde6ee, 0.9);
const IRON = paint(0x55585c, 0.5, 0.4);

/** Un toit à deux pentes sous sa neige : `t`, son épaisseur ; le faîtage selon x. */
function snowyRoof(d: Decor, x0: number, y0: number, x1: number, y1: number, z: number, rise: number, wood: Paint, wall: Paint, t: number, over = 0.28): void {
  d.gable(x0, y0, x1, y1, z, rise, wood, wall, over);
  const ym = 0.5 * (y0 + y1), k = rise / (ym - y0), e = over + 0.05;
  const a0 = x0 - e, a1 = x1 + e, zl = z - k * e + 0.02, zr = z + rise + 0.02;
  const L = (x: number, up: number): number[] => [x, y0 - e, zl + up], R = (x: number, up: number): number[] => [x, y1 + e, zl + up], M = (x: number, up: number): number[] => [x, ym, zr + up * 1.1];
  d.face([L(a0, t), L(a1, t), M(a1, t), M(a0, t)], SNOW);
  d.face([R(a1, t), R(a0, t), M(a0, t), M(a1, t)], SNOW);
  d.face([L(a0, 0), L(a1, 0), L(a1, t), L(a0, t)], SNOW_SHADE);
  d.face([R(a1, 0), R(a0, 0), R(a0, t), R(a1, t)], SNOW_SHADE);
  d.face([L(a0, 0), L(a0, t), M(a0, t), M(a0, 0)], SNOW_SHADE, { double: true });
  d.face([R(a0, 0), M(a0, 0), M(a0, t), R(a0, t)], SNOW_SHADE, { double: true });
  d.face([L(a1, 0), M(a1, 0), M(a1, t), L(a1, t)], SNOW_SHADE, { double: true });
  d.face([R(a1, 0), R(a1, t), M(a1, t), M(a1, 0)], SNOW_SHADE, { double: true });
}

/** La neige tassée au pied d'un bâti : un glacis qui en fait le tour. */
export function drifted(d: Decor, hx: number, hy: number, seed: number, high = 0.34, wide = 0.75): void {
  const c = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]];
  for (let k = 0; k < 4; k++) {
    const a = c[k], b = c[(k + 1) % 4];
    const h0 = high * (0.5 + 0.9 * hash2(k, seed, 5)), h1 = high * (0.5 + 0.9 * hash2(k + 1, seed, 5) * (k === 3 ? 0 : 1) + (k === 3 ? 0.9 * hash2(0, seed, 5) : 0));
    const n = [Math.sign(b[1] - a[1]), -Math.sign(b[0] - a[0])];
    const A = [a[0], a[1], h0], B = [b[0], b[1], h1];
    const o = (p: number[], q: number[]): number[] => [p[0] + wide * (n[0] + q[0]), p[1] + wide * (n[1] + q[1]), -0.06];
    const t = [Math.sign(b[0] - a[0]), Math.sign(b[1] - a[1])];
    const N = [n[0] * 0.4, n[1] * 0.4, 0.9];
    d.face([o(a, [-t[0], -t[1]]), o(b, t), B, A], SNOW, { normals: [[0, 0, 1], [0, 0, 1], N, N] });
  }
}

const HUES = [0x8d3b2f, 0x2f5c74, 0xb98a3a, 0x3f6b4c, 0x6d5844, 0x7f8b92, 0x9a5a2c];
/** Une cabane de pêche, la porte vers −y. */
export function hut(d: Decor, at: V3, heading: number, o: { l: number; w: number; h: number; seed: number }): void {
  const r = new Rng(o.seed * 31 + 7);
  const hx = o.l / 2, hy = o.w / 2, h = o.h - 0.5;
  const body = paint(HUES[o.seed % HUES.length], 0.9), dark = paint([0x5d2a22, 0x22455a, 0x8a652a, 0x2d4f38, 0x4d3e30, 0x5d676d, 0x6f4020][o.seed % 7], 0.95), trim = paint(0xe4ddcc, 0.85);
  d.frame(at, heading);
  // Des patins.
  for (const y of [-hy * 0.7, hy * 0.7]) d.box(-hx - 0.25, y - 0.06, -0.05, hx + 0.25, y + 0.06, 0.16, dark, 'z');
  d.box(-hx, -hy, 0.12, hx, hy, h, body, 'zZ');
  d.fine = true;
  for (let x = -hx + 0.22; x < hx - 0.05; x += 0.24) for (const y of [-hy - 0.006, hy + 0.006]) d.box(x - 0.012, Math.min(y, y * 0.99), 0.14, x + 0.012, Math.max(y, y * 0.99), h - 0.02, dark, 'zZ');
  for (let y = -hy + 0.22; y < hy - 0.05; y += 0.24) for (const x of [-hx - 0.006, hx + 0.006]) d.box(Math.min(x, x * 0.99), y - 0.012, 0.14, Math.max(x, x * 0.99), y + 0.012, h - 0.02, dark, 'zZ');
  d.fine = false;
  for (const [x, y] of [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]]) d.box(x - 0.05, y - 0.05, 0.1, x + 0.05, y + 0.05, h, trim, 'z');
  // La porte, la fenêtre allumée.
  const dx = r.range(-0.3, 0.3) * hx;
  d.box(dx - 0.36, -hy - 0.04, 0.18, dx + 0.36, -hy, Math.min(1.75, h - 0.1), dark, 'Y');
  d.fine = true;
  d.box(dx + 0.22, -hy - 0.08, 0.9, dx + 0.28, -hy - 0.04, 1.0, IRON, 'Y');
  d.fine = false;
  for (const y of [hy + 0.012]) {
    d.box(-0.36, y - 0.01, h * 0.5, 0.36, y + 0.03, h * 0.5 + 0.5, trim, 'y');
    d.face([[0.3, y + 0.035, h * 0.5 + 0.05], [-0.3, y + 0.035, h * 0.5 + 0.05], [-0.3, y + 0.035, h * 0.5 + 0.45], [0.3, y + 0.035, h * 0.5 + 0.45]], paint(0xe8b765, 0.35, 0, 0.16));
  }
  snowyRoof(d, -hx, -hy, hx, hy, h, 0.5, dark, body, r.range(0.12, 0.26));
  // Le tuyau du poêle.
  const px = r.range(-0.5, 0.5) * hx;
  d.cylinder(px, hy * 0.45, h, h + 1.05, 0.06, 0.06, 7, IRON);
  d.cylinder(px, hy * 0.45, h + 1.05, h + 1.14, 0.12, 0.04, 7, IRON);
  drifted(d, hx, hy, o.seed, 0.3);
  d.world();
}

/** Les trous de pêche d'une cabane : un cerne sombre, une brimbale, un traîneau. */
export function fishing(d: Decor, at: V3, seed: number): void {
  const r = new Rng(seed * 17 + 3);
  d.fine = true;
  for (let k = 0; k < 3; k++) {
    d.frame([at[0] + r.range(-4, 4), at[1] + r.range(-4, 4), at[2] + 0.1], r.next() * 6.28);
    d.face(Array.from({ length: 10 }, (_, i) => [0.16 * Math.cos((i * Math.PI) / 5), 0.16 * Math.sin((i * Math.PI) / 5), 0.012]), paint(0x10181c, 0.15));
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + r.range(-0.2, 0.2), q = r.range(0.22, 0.34), s = r.range(0.05, 0.09);
      d.box(Math.cos(a) * q - s, Math.sin(a) * q - s, -0.02, Math.cos(a) * q + s, Math.sin(a) * q + s, s, SNOW, 'z');
    }
    d.bar([-0.34, 0, 0], [0, 0, 0.5], 0.03, paint(0x8a6a44, 0.9));
    d.bar([0.3, 0.1, 0], [0, 0, 0.5], 0.03, paint(0x8a6a44, 0.9));
    d.bar([-0.1, 0, 0.5], [0.42, 0, 0.62], 0.02, paint(0x3a3d40, 0.6));
    d.face([[0.3, 0.005, 0.6], [0.46, 0.005, 0.56], [0.46, 0.005, 0.7], [0.3, 0.005, 0.72]], paint(0xd4552c, 0.7), { double: true });
  }
  d.fine = false;
  d.world();
}

/** Une barque retournée au ciel, prise dans la glace et pleine de neige. */
export function boat(d: Decor, at: V3, heading: number, l: number, seed: number): void {
  const r = new Rng(seed * 13 + 1);
  const hull = paint([0x35566b, 0x7a3a30, 0x8b8577, 0x3d5a43, 0x6a5236][seed % 5], 0.85), inside = paint(0x6f6350, 0.95), rim = paint(0xbcae92, 0.9);
  d.frame([at[0], at[1], at[2] + r.range(-0.1, 0.02)], heading, r.range(-0.05, 0.05));
  const half = l / 2, beam = 0.17 * l, deep = 0.62;
  const n = 9;
  /** Une membrure : sa demi-largeur, sa hauteur de bord, de la poupe à la proue. */
  const rib = (k: number): { x: number; b: number; top: number; keel: number } => {
    const t = k / (n - 1);
    return { x: -half + l * t, b: beam * (t < 0.25 ? 0.78 + 0.88 * t : 1 - ((t - 0.25) / 0.75) ** 2.6), top: deep * (0.86 + 0.3 * t * t), keel: 0.28 * Math.max(0, (t - 0.8) / 0.2) ** 2 };
  };
  const P = (k: number, j: number): number[] => {
    const q = rib(k);
    // De la quille au bord.
    const y = [0, 0.62, 0.9, 1][j] * q.b, z = q.keel + [0, 0.12, 0.45, 1][j] * (q.top - q.keel);
    return [q.x, y, z];
  };
  for (let k = 0; k + 1 < n; k++) for (let j = 0; j < 3; j++) for (const s of [1, -1]) {
    const a = P(k, j), b = P(k + 1, j), c = P(k + 1, j + 1), e = P(k, j + 1);
    for (const p of [a, b, c, e]) p[1] *= s;
    d.face(s > 0 ? [b, a, e, c] : [a, b, c, e], j === 2 ? hull : paint(0x4a4238, 0.95));
    d.face(s > 0 ? [a, b, c, e] : [b, a, e, c], inside, { ao: [0.5, 0.5, 0.8, 0.8] });
  }
  for (let k = 0; k + 1 < n; k++) for (const s of [1, -1]) {
    const a = P(k, 3), b = P(k + 1, 3);
    d.bar([a[0], a[1] * s, a[2]], [b[0], b[1] * s, b[2]], 0.05, rim);
  }
  // Le tableau arrière, les bancs, la neige dedans.
  const st = [0, 1, 2, 3].map((j) => P(0, j));
  d.face([...st.map((p) => [p[0], p[1], p[2]]), ...[...st].reverse().map((p) => [p[0], -p[1], p[2]])], hull, { double: true });
  for (const t of [0.22, 0.5, 0.74]) {
    const q = rib(t * (n - 1));
    d.box(q.x - 0.12, -q.b * 0.94, q.top * 0.66, q.x + 0.12, q.b * 0.94, q.top * 0.72, rim, '');
    d.box(q.x - 0.13, -q.b * 0.9, q.top * 0.72, q.x + 0.13, q.b * 0.9, q.top * 0.72 + 0.08, SNOW, 'z');
  }
  const fill: number[][] = [];
  for (let k = 0; k < n; k++) fill.push([rib(k).x, rib(k).b * 0.86, rib(k).top * 0.5]);
  for (let k = n - 1; k >= 0; k--) fill.push([rib(k).x, -rib(k).b * 0.86, rib(k).top * 0.5]);
  d.face(fill.reverse(), SNOW);
  // La glace l'a soulevée : un bourrelet de neige autour.
  for (let k = 0; k + 1 < n; k++) for (const s of [1, -1]) {
    const a = rib(k), b = rib(k + 1);
    const q = [[a.x, s * a.b * 0.9, 0.2], [b.x, s * b.b * 0.9, 0.2], [b.x, s * (b.b + 0.7), -0.08], [a.x, s * (a.b + 0.7), -0.08]];
    d.face(s > 0 ? [q[0], q[3], q[2], q[1]] : q, SNOW, { normals: [0, 1, 2, 3].map(() => [0, s * 0.3, 0.95]) });
  }
  d.world();
}

/** Un rang de bottes de paille, deux étages, coiffé de neige. */
export function baleWall(d: Decor, w: Wall, seed: number): void {
  const straw = [0xbfa568, 0xb1975c, 0xcab27b, 0xa68c55].map((c) => paint(c, 0.95));
  let total = 0;
  for (let i = 1; i < w.points.length; i++) total += Math.hypot(w.points[i][0] - w.points[i - 1][0], w.points[i][1] - w.points[i - 1][1]);
  if (w.closed) total += Math.hypot(w.points[0][0] - w.points[w.points.length - 1][0], w.points[0][1] - w.points[w.points.length - 1][1]);
  const pts = w.closed ? [...w.points, w.points[0]] : w.points;
  const len = 1.02;
  for (const tier of ['far', 'near'] as const) {
    d.tier = tier;
    d.stand = true;
    let k = seed;
    if (tier === 'far') d.sweep(pts, [[-0.28, -0.1], [-0.28, 0.9], [0.28, 0.9], [0.28, -0.1]], (_, j) => (j === 1 ? SNOW : straw[1]));
    else for (let row = 0; row < 2; row++) for (let s = row ? 0.5 * len : 0; s + 0.3 < total; s += len, k++) {
      const m = Math.min(s + len / 2, total - 0.2);
      const { p, heading } = along(pts, m);
      const j = (q: number): number => hash2(k, q, 41) - 0.5;
      d.frame([p[0], p[1], p[2] + 0.455 * row], heading + 0.07 * j(1));
      const c = straw[k % 4];
      d.box(-0.49, -0.27 + 0.05 * j(2), row ? 0 : -0.12, 0.49, 0.27 + 0.05 * j(2), 0.45, c, row ? 'z' : 'zZ', paint(0xd9c48d, 0.95));
      for (const x of [-0.2, 0.2]) d.box(x - 0.012, -0.285 + 0.05 * j(2), row ? 0 : -0.1, x + 0.012, 0.285 + 0.05 * j(2), 0.46, paint(0x7a5c2c, 0.9), 'z');
      if (row) d.box(-0.46, -0.25 + 0.05 * j(2), 0.45, 0.46, 0.25 + 0.05 * j(2), 0.5 + 0.06 * (j(3) + 0.5), SNOW, 'z');
    }
    d.stand = false;
  }
  d.tier = 'all';
  d.world();
}

/** Un jalon à neige : une perche, deux bandes, un cerne réfléchissant. */
export function stake(d: Decor, at: V3, lean: number, seed: number): void {
  const a = hash2(seed, 2, 51) * 6.28;
  const top: number[] = [Math.cos(a) * lean, Math.sin(a) * lean, 1.75];
  const q = (t: number): number[] => [top[0] * t, top[1] * t, 1.75 * t];
  d.frame(at);
  d.fine = true;
  d.bar([0, 0, -0.3], q(0.62), 0.045, paint(0x8a5a2c, 0.9), 5);
  d.bar(q(0.62), q(0.8), 0.05, paint(0xd8561f, 0.6), 5);
  d.bar(q(0.8), q(0.86), 0.052, paint(0xe9edf0, 0.3, 0.1), 5);
  d.bar(q(0.86), q(1), 0.05, paint(0xd8561f, 0.6), 5);
  d.fine = false;
  d.world();
}

/** L'arche du départ : deux pylônes, une traverse, son nom des deux côtés. */
export function arch(d: Decor, at: V3, heading: number, half: number, text: string): void {
  const beam = paint(0x1f3f57, 0.6), edge = paint(0xe9edf0, 0.6), ink = paint(0xf2f6f9, 0.6);
  d.frame(at, heading);
  for (const y of [-half, half]) {
    for (const [x, z] of [[-0.16, 0], [0.16, 0]]) {
      d.bar([x, y - 0.16, z - 0.3], [x, y - 0.16, 5.2], 0.07, IRON);
      d.bar([x, y + 0.16, z - 0.3], [x, y + 0.16, 5.2], 0.07, IRON);
    }
    d.fine = true;
    for (let k = 0; k < 8; k++) {
      const z = 0.2 + 0.6 * k;
      d.bar([-0.16, y - 0.16, z], [-0.16, y + 0.16, z + 0.6], 0.03, IRON);
      d.bar([0.16, y + 0.16, z], [0.16, y - 0.16, z + 0.6], 0.03, IRON);
      d.bar([-0.16, y - 0.16, z + 0.6], [0.16, y - 0.16, z], 0.03, IRON);
    }
    d.fine = false;
    d.box(-0.45, y - 0.45, -0.2, 0.45, y + 0.45, 0.3, SNOW, 'z');
  }
  d.box(-0.2, -half - 0.3, 4.2, 0.2, half + 0.3, 5.35, beam, '');
  d.box(-0.215, -half - 0.3, 4.2, 0.215, half + 0.3, 4.28, edge, '');
  d.box(-0.24, -half - 0.32, 5.35, 0.24, half + 0.32, 5.47, SNOW, 'z');
  for (const s of [1, -1]) {
    d.frame(at, heading);
    const p = d.toWorld([-0.225 * s, 0, 4.48]);
    d.frame(p, heading + (s > 0 ? -Math.PI / 2 : Math.PI / 2));
    d.text(text, 0, 0, 0, 0.66, ink, { align: 'center' });
  }
  d.world();
}

/** Un ponton de bois, sa neige, ses pieux ; il part vers +x de son milieu. */
export function pier(d: Decor, at: V3, heading: number, l: number, w: number): void {
  const wood = paint(0x7a6a56, 0.95), pile = paint(0x55483a, 0.95);
  d.frame(at, heading);
  for (let x = -l / 2 + 0.6; x <= l / 2; x += 2.4) for (const y of [-w / 2 + 0.1, w / 2 - 0.1]) d.cylinder(x, y, -0.5, 1.35, 0.12, 0.1, 7, pile, { top: SNOW });
  d.box(-l / 2, -w / 2, 0.55, l / 2, w / 2, 0.7, wood, '');
  d.fine = true;
  for (let x = -l / 2 + 0.24; x < l / 2; x += 0.24) d.box(x - 0.008, -w / 2 - 0.004, 0.56, x + 0.008, w / 2 + 0.004, 0.706, pile, 'z');
  d.fine = false;
  d.box(-l / 2 + 0.05, -w / 2 + 0.12, 0.7, l / 2 - 0.1, w / 2 - 0.12, 0.82, SNOW, 'z');
  d.world();
}

/** Une motoneige générique, sous une bâche de neige. */
export function sled(d: Decor, at: V3, heading: number, seed: number): void {
  const body = paint([0xb2452a, 0x2d6a8a, 0xd0a02e][seed % 3], 0.45, 0.1), black = paint(0x1c1d20, 0.8);
  d.frame(at, heading);
  for (const y of [-0.42, 0.42]) {
    d.box(0.2, y - 0.08, 0.02, 1.4, y + 0.08, 0.07, black, '');
    d.bar([1.4, y, 0.05], [1.62, y, 0.26], 0.08, black);
    d.bar([0.8, y, 0.06], [0.72, y * 0.5, 0.44], 0.05, IRON);
  }
  d.box(-1.45, -0.2, 0.02, 0.3, 0.2, 0.3, black, 'z');
  d.box(-1.3, -0.24, 0.3, 0.2, 0.24, 0.52, body, 'z');
  d.box(-1.05, -0.17, 0.52, 0.05, 0.17, 0.72, black, 'z');
  d.box(-1.0, -0.15, 0.72, 0.0, 0.15, 0.79, SNOW, 'z');
  d.face([[0.2, -0.36, 0.36], [1.2, -0.3, 0.34], [1.05, -0.28, 0.62], [0.35, -0.32, 0.86]], body);
  d.face([[1.2, 0.3, 0.34], [0.2, 0.36, 0.36], [0.35, 0.32, 0.86], [1.05, 0.28, 0.62]], body);
  d.face([[0.35, -0.32, 0.86], [1.05, -0.28, 0.62], [1.05, 0.28, 0.62], [0.35, 0.32, 0.86]], SNOW);
  d.face([[1.2, -0.3, 0.34], [1.2, 0.3, 0.34], [1.05, 0.28, 0.62], [1.05, -0.28, 0.62]], body);
  d.face([[0.2, 0.36, 0.36], [0.2, -0.36, 0.36], [0.35, -0.32, 0.86], [0.35, 0.32, 0.86]], black);
  d.face([[0.32, -0.28, 0.84], [0.32, 0.28, 0.84], [0.2, 0.24, 1.15], [0.2, -0.24, 1.15]], paint(0x9fb0ba, 0.2), { double: true });
  d.bar([0.15, -0.38, 0.98], [0.15, 0.38, 0.98], 0.04, black);
  d.world();
}
