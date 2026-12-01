// Les ouvrages de la corniche : murets de pierre claire, parapets, viaduc, pont de pierre, tunnel et galerie à arcades. Chacun suit la route de la
// carte : ce qui arrête une voiture est ce qu'on voit.
import type { V3 } from '../../cars/kit/vec.ts';
import { clamp, hash2, mix, smooth } from '../kit/num.ts';
import type { Wall } from '../types.ts';
import { Decor, paint, type Paint } from '../scene/decor.ts';
import { VAULTS, VIADUCT_JOINTS, VIADUCT_PIERS, vaultAt, type CornicheMap, type Vault } from './map.ts';
import { WORKS } from './layout.ts';

/** Les pierres du pays : un calcaire clair, un peu roux. */
export const STONE = [0xc4b8a1, 0xb9ac94, 0xcdc2ac, 0xb2a48c, 0xbfb29b].map((c) => paint(c, 0.95));
const MORTAR = paint(0x8c8270, 1);
const CONCRETE = paint(0xbdb7aa, 0.9), CONCRETE_DARK = paint(0xa39d90, 0.92);

interface Strip {
  p: V3[];
  len: number[];
  total: number;
}
const strip = (points: readonly V3[]): Strip => {
  const len = [0];
  for (let i = 1; i < points.length; i++) len.push(len[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  return { p: points as V3[], len, total: len[len.length - 1] };
};
/** Un point d'une ligne et sa gauche, à cette longueur : la recherche avance avec `from`. */
function at(s: Strip, u: number, from: { i: number }): { x: number; y: number; z: number; nx: number; ny: number } {
  while (from.i < s.len.length - 2 && u > s.len[from.i + 1]) from.i++;
  const a = s.p[from.i], b = s.p[from.i + 1], l = s.len[from.i + 1] - s.len[from.i] || 1;
  const t = clamp((u - s.len[from.i]) / l, 0, 1), dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l;
  return { x: mix(a[0], b[0], t), y: mix(a[1], b[1], t), z: mix(a[2], b[2], t), nx: -dy, ny: dx };
}

/** Un muret de pierre claire : des blocs de près, une bande aux mêmes tons de loin. `low` : sans couronnement (pierre sèche). */
export function masonry(d: Decor, w: Wall, seed: number, o: { dry?: boolean; deep?: number } = {}): void {
  const t = w.thickness / 2, h = w.height, deep = o.deep ?? 1.1;
  d.tier = 'far';
  d.stand = true;
  d.sweep(w.points, [[-t, -deep], [-t, h], [t, h], [t, -deep]], (i) => STONE[(i * 7 + seed) % 3], { ao: [0.62, 1, 1, 0.62] });
  d.tier = 'near';
  // Le mortier, derrière les pierres : pas de jour entre elles.
  d.sweep(w.points, [[-t + 0.015, -deep], [-t + 0.015, h - 0.03], [t - 0.015, h - 0.03], [t - 0.015, -deep]], MORTAR, { ao: [0.6, 1, 1, 0.6] });
  const s = strip(w.points);
  let k = seed;
  d.world();
  const rows = o.dry ? [[-deep, 0.1], [0.1, 0.36], [0.36, 0.62], [0.62, h]] : [[-deep, 0.2], [0.2, h - 0.17]];
  for (const [z0, z1] of rows) {
    const from = { i: 0 };
    for (let u = 0; u < s.total - 0.02; ) {
      const l = Math.min(s.total - u, (o.dry ? 0.32 : 0.62) + (o.dry ? 0.5 : 0.75) * ((k * 0.618) % 1));
      const a = at(s, u, from), b = at(s, u + l, from), bulge = t + (o.dry ? 0.05 : 0.02) * ((k * 0.37) % 1);
      const c = STONE[(k * 3) % STONE.length], gap = o.dry ? 0.025 * ((k * 0.53) % 1) : 0;
      for (const side of [-1, 1]) {
        const P = (q: typeof a, z: number): number[] => [q.x + q.nx * side * bulge, q.y + q.ny * side * bulge, q.z + z];
        const f = [P(a, z0 + gap), P(b, z0 + gap), P(b, z1), P(a, z1)];
        d.face(side < 0 ? f : [f[1], f[0], f[3], f[2]], c, { ao: z0 < 0 ? [0.6, 0.6, 1, 1] : undefined });
      }
      if (o.dry && z1 === h) {
        const P = (q: typeof a, y: number): number[] => [q.x + q.nx * y, q.y + q.ny * y, q.z + z1];
        d.face([P(a, -bulge), P(b, -bulge), P(b, bulge), P(a, bulge)], c);
      }
      u += l;
      k++;
    }
  }
  if (!o.dry) {
    // Le couronnement : de longues dalles qui débordent.
    const from = { i: 0 };
    for (let u = 0; u < s.total - 0.05; ) {
      const l = Math.min(s.total - u, 1.0 + 0.7 * ((k * 0.71) % 1));
      const a = at(s, u, from), b = at(s, u + l, from);
      const c = STONE[(k * 2 + 1) % STONE.length], y = t + 0.06, zb = h - 0.17, zt = h + 0.015 * ((k * 0.43) % 1);
      const P = (q: typeof a, v: number, z: number): number[] => [q.x + q.nx * v, q.y + q.ny * v, q.z + z];
      d.face([P(a, -y, zb), P(b, -y, zb), P(b, -y, zt), P(a, -y, zt)], c);
      d.face([P(b, y, zb), P(a, y, zb), P(a, y, zt), P(b, y, zt)], c);
      d.face([P(a, -y, zt), P(b, -y, zt), P(b, y, zt), P(a, y, zt)], c);
      u += l;
      k++;
    }
  }
  d.stand = false;
  d.tier = 'all';
  d.world();
}

/** Un parapet de béton ajouré : un muret bas, des potelets, une lisse. */
export function parapet(d: Decor, w: Wall): void {
  const t = w.thickness / 2, h = w.height;
  d.sweep(w.points, [[-t, -0.5], [-t, 0.42], [t, 0.42], [t, -0.5]], CONCRETE, { ao: [0.6, 1, 1, 0.6] });
  d.tier = 'far';
  d.stand = true;
  d.sweep(w.points, [[-t * 0.8, 0.42], [-t * 0.8, h], [t * 0.8, h], [t * 0.8, 0.42]], CONCRETE_DARK);
  d.tier = 'near';
  d.sweep(w.points, [[-t, h - 0.16], [-t, h], [t, h], [t, h - 0.16], [-t, h - 0.16]], CONCRETE);
  const s = strip(w.points), from = { i: 0 };
  for (let u = 0.4; u < s.total; u += 0.8) {
    const q = at(s, u, from);
    d.frame([q.x, q.y, q.z], Math.atan2(-q.nx, q.ny));
    const wide = Math.round(u / 0.8) % 6 === 0;
    d.box(wide ? -0.16 : -0.07, -t * 0.75, 0.42, wide ? 0.16 : 0.07, t * 0.75, h - 0.16, CONCRETE, 'zZ');
  }
  d.stand = false;
  d.tier = 'all';
  d.world();
}

/** Une route en ouvrage : ses points à un écart et une hauteur donnés. */
const along = (map: CornicheMap, s: number, d: number, z: number): V3 => {
  const p = map.main.point(s, d);
  return [p[0], p[1], p[2] + z];
};

/** Le tablier, ses consoles et ses piles. */
export function viaduct(d: Decor, map: CornicheMap): void {
  const [a, b] = WORKS.viaduct;
  const s0 = a - 1, s1 = b + 1, W = 6.35, B = 3.5;
  const span = VIADUCT_JOINTS[1] - VIADUCT_JOINTS[0];
  /** L'épaisseur de la poutre : plus forte sur les piles. */
  const depth = (s: number): number => {
    const t = clamp((s - VIADUCT_JOINTS[0]) / span, 0, VIADUCT_JOINTS.length - 1), f = t - Math.floor(t);
    return 1.9 + 2.5 * Math.pow(Math.abs(2 * f - 1), 2.2);
  };
  const n = Math.round((s1 - s0) / 4);
  for (let i = 0; i < n; i++) {
    const u = s0 + ((s1 - s0) * i) / n, v = s0 + ((s1 - s0) * (i + 1)) / n;
    const P = (s: number, y: number, z: number): V3 => along(map, s, y, z);
    const da = depth(u), db = depth(v);
    for (const q of [1, -1]) {
      const face = (f: V3[], c: Paint, ao?: number[]): void => d.face(q < 0 ? f : [f[1], f[0], f[3], f[2]], c, ao ? { ao: q < 0 ? ao : [ao[1], ao[0], ao[3], ao[2]] } : {});
      // Le bandeau, la console, la joue de la poutre.
      face([P(u, q * W, -0.62), P(v, q * W, -0.62), P(v, q * W, 0.05), P(u, q * W, 0.05)], CONCRETE);
      face([P(u, q * B, -1.05), P(v, q * B, -1.05), P(v, q * W, -0.62), P(u, q * W, -0.62)], CONCRETE_DARK, [0.5, 0.5, 0.8, 0.8]);
      face([P(u, q * (B - 0.5), -da), P(v, q * (B - 0.5), -db), P(v, q * B, -1.05), P(u, q * B, -1.05)], CONCRETE, [0.9, 0.9, 0.6, 0.6]);
      // Le trottoir et sa rive, au-dessus du bord de la route.
      const inner = (s: number): number => map.main.widths(s, q as 1 | -1).half + 1.62;
      const top: V3[] = [P(u, q * inner(u), 0.05), P(v, q * inner(v), 0.05), P(v, q * W, 0.05), P(u, q * W, 0.05)];
      d.face(q > 0 ? top : [top[1], top[0], top[3], top[2]], CONCRETE_DARK);
    }
    d.face([P(u, -(B - 0.5), -da), P(u, B - 0.5, -da), P(v, B - 0.5, -db), P(v, -(B - 0.5), -db)], CONCRETE_DARK, { ao: [0.6, 0.6, 0.6, 0.6] });
  }
  // Les piles : deux fûts qui s'évasent, un chevêtre, un socle de pierre à la flottaison.
  const ground = map.relief.terrain;
  for (const s of VIADUCT_PIERS) {
    const [x, y, z] = map.main.point(s), h = map.main.heading(s);
    const foot = ground.height(x, y) - 1.5;
    d.frame([x, y, 0], h);
    const top = z - 4.35;
    const shaft = (y0: number, z0: number, z1: number, hx0: number, hx1: number, hy0: number, hy1: number, c: Paint): void => {
      const R = (zz: number, hx: number, hy: number): number[][] => [[-hx, y0 - hy, zz], [hx, y0 - hy, zz], [hx, y0 + hy, zz], [-hx, y0 + hy, zz]];
      const lo = R(z0, hx0, hy0), hi = R(z1, hx1, hy1);
      for (let k = 0; k < 4; k++) d.face([lo[k], lo[(k + 1) % 4], hi[(k + 1) % 4], hi[k]], c, { ao: [0.85, 0.85, 1, 1] });
      d.face(hi, c);
    };
    for (const q of [-1, 1]) {
      shaft(q * 2.1, foot, top - 1.6, 1.5, 0.95, 1.35, 0.9, CONCRETE);
      // Une rainure le long du fût.
      for (const e of [-1, 1]) {
        const f = [[e * 1.46, q * 2.1 - 0.2, Math.max(foot, 1)], [e * 1.46, q * 2.1 + 0.2, Math.max(foot, 1)], [e * 1.0, q * 2.1 + 0.16, top - 3], [e * 1.0, q * 2.1 - 0.16, top - 3]];
        d.face(e > 0 ? f : [f[1], f[0], f[3], f[2]], paint(0x938d80, 0.95));
      }
    }
    shaft(0, top - 1.6, top, 1.15, 1.15, 3.3, 3.6, CONCRETE);
    for (const zz of [0.34, 0.67]) {
      const k = mix(foot, top, zz);
      d.box(-0.6, -2.1, k - 0.5, 0.6, 2.1, k + 0.5, CONCRETE_DARK, '');
    }
    if (foot < 2) d.box(-2.6, -4.6, Math.max(foot, -6), 2.6, 4.6, 2.1, STONE[3], 'z', STONE[1]);
    d.world();
  }
  // Les culées.
  for (const [s, dir] of [[s0, -1], [s1, 1]] as const) {
    const [x, y, z] = map.main.point(s), h = map.main.heading(s);
    d.frame([x, y, z], h);
    d.box(dir < 0 ? -4 : -0.6, -6.5, -13, dir < 0 ? 0.6 : 4, 6.5, -0.05, STONE[1], 'zZ');
    d.world();
  }
}

/** Le pont de pierre du ravin : une arche, ses tympans. */
export function archBridge(d: Decor, map: CornicheMap): void {
  const [a, b] = WORKS.bridge;
  const s0 = a - 3, s1 = b + 3, W = 6.3, n = 24;
  const mid = 0.5 * (a + b), R = 0.5 * (b - a) - 1.2, rise = 11;
  const soffit = (s: number): number | null => {
    const t = (s - mid) / R;
    return Math.abs(t) >= 1 ? null : -1.5 - rise * (1 - Math.sqrt(1 - t * t));
  };
  const ground = map.relief.terrain;
  for (let i = 0; i < n; i++) {
    const u = s0 + ((s1 - s0) * i) / n, v = s0 + ((s1 - s0) * (i + 1)) / n;
    const P = (s: number, y: number, z: number): V3 => along(map, s, y, z);
    for (const q of [1, -1]) {
      const low = (s: number): number => {
        const f = soffit(s);
        if (f !== null) return f;
        const p = map.main.point(s, q * W);
        return Math.min(-1, ground.height(p[0], p[1]) - p[2] - 1.5);
      };
      const za = low(u), zb = low(v);
      const f = [P(u, q * W, za), P(v, q * W, zb), P(v, q * W, 0.05), P(u, q * W, 0.05)];
      d.face(q < 0 ? f : [f[1], f[0], f[3], f[2]], STONE[(i * 5) % 3 + 1], { ao: q < 0 ? [0.7, 0.7, 1, 1] : [0.7, 0.7, 1, 1] });
      // Le cordon sous le parapet, les claveaux.
      const e = W + 0.18, g = [P(u, q * e, -0.35), P(v, q * e, -0.35), P(v, q * e, 0.06), P(u, q * e, 0.06)];
      d.face(q < 0 ? g : [g[1], g[0], g[3], g[2]], STONE[2]);
      if (soffit(u) !== null && soffit(v) !== null) {
        const r = W + 0.07, k = [P(u, q * r, za), P(v, q * r, zb), P(v, q * r, zb + 0.75), P(u, q * r, za + 0.75)];
        d.face(q < 0 ? k : [k[1], k[0], k[3], k[2]], STONE[i % 2 ? 2 : 0]);
      }
      const inner = (s: number): number => map.main.widths(s, q as 1 | -1).half + 1.62;
      const top: V3[] = [P(u, q * inner(u), 0.05), P(v, q * inner(v), 0.05), P(v, q * e, 0.05), P(u, q * e, 0.05)];
      d.face(q > 0 ? top : [top[1], top[0], top[3], top[2]], STONE[3]);
    }
    const za = soffit(u), zb = soffit(v);
    if (za !== null && zb !== null) d.face([P(u, -W, za), P(u, W, za), P(v, W, zb), P(v, -W, zb)], STONE[1], { ao: [0.55, 0.55, 0.55, 0.55] });
  }
  // Les pieds de l'arche, jusqu'au fond du ravin.
  for (const s of [mid - R, mid + R]) {
    const [x, y, z] = map.main.point(s), h = map.main.heading(s);
    d.frame([x, y, z], h);
    const out = s < mid ? -1 : 1;
    d.box(out < 0 ? -3.4 : -0.1, -W, -32, out < 0 ? 0.1 : 3.4, W, -1.5 - rise + 0.2, STONE[1], 'zZ');
  }
  d.world();
}

const ARC = [0.98, 0.9, 0.78, 0.62, 0.42, 0.2, 0, -0.2, -0.42, -0.62, -0.78, -0.9, -0.98];
/** Le profil intérieur d'une voûte, de la gauche vers la droite (vu dans le sens de la route). */
const inside = (v: Vault): [number, number][] => [[v.half, -0.2], [v.half, v.wall], ...ARC.map((t): [number, number] => [t * v.half, vaultAt(v, t * v.half)]), [-v.half, v.wall], [-v.half, -0.2]];

/** Le tunnel : la voûte, ses lampes, ses deux têtes de pierre. */
export function tunnel(d: Decor, map: CornicheMap): void {
  const v = VAULTS.find((q) => q.name === 'tunnel')!;
  const prof = inside(v);
  const step = 3.5, n = Math.round((v.s1 - v.s0) / step);
  const path = Array.from({ length: n + 1 }, (_, i) => along(map, v.s0 + ((v.s1 - v.s0) * i) / n, 0, 0));
  const LAMP = 14;
  const toLamp = (s: number): number => Math.abs(((s - v.s0 - 7 + LAMP * 1000) % LAMP) - LAMP / 2) / (LAMP / 2);
  // Le jour entre par les bouts ; entre les lampes, la voûte s'assombrit.
  const day = (s: number): number => Math.max(smooth(34, 2, s - v.s0), smooth(34, 2, v.s1 - s));
  const plaster = [0xb9b2a2, 0xb2ab9b, 0xbdb6a6];
  d.sweep(path, prof, (i, k) => {
    const s = v.s0 + ((v.s1 - v.s0) * (i + 0.5)) / n;
    const lit = 1 - toLamp(s), high = k > 1 && k < prof.length - 2 ? 1 : 0.6;
    const tile = k === 0 || k === prof.length - 2;
    return paint(tile ? 0xcfd2cc : plaster[(i * 7 + k) % 3], tile ? 0.45 : 0.95, 0, (0.022 + 0.075 * lit * lit * high) * (1 - 0.5 * day(s)));
  }, { ao: prof.map(() => 0.16) });
  // Une plinthe sombre et un liseré, pour lire la vitesse.
  for (const q of [1, -1]) {
    const y = q * (v.half - 0.02);
    const line = (z0: number, z1: number, c: Paint): void => d.sweep(path, q > 0 ? [[y, z0], [y, z1]] : [[y, z1], [y, z0]], c, { ao: [0.2, 0.2] });
    line(0, 0.5, paint(0x4b4a45, 0.8, 0, 0.01));
    line(1.5, 1.62, paint(0xc7a12f, 0.6, 0, 0.06));
  }
  for (let s = v.s0 + 14; s < v.s1 - 6; s += LAMP) for (const q of [1, -1]) {
    const [x, y, z] = map.main.point(s, q * 2.7);
    d.frame([x, y, z + vaultAt(v, 2.7) - 0.16], map.main.heading(s));
    d.box(-0.95, -0.16, 0, 0.95, 0.16, 0.14, paint(0xfff0cf, 0.4, 0, 1), '');
  }
  // Des niches de secours, des bornes rouges.
  d.fine = true;
  for (let s = v.s0 + 60; s < v.s1 - 40; s += 90) for (const q of [1, -1]) {
    const [x, y, z] = map.main.point(s, q * (v.half - 0.05));
    d.frame([x, y, z], map.main.heading(s));
    d.box(-0.5, q > 0 ? -0.3 : 0, 0.6, 0.5, q > 0 ? 0 : 0.3, 2.2, paint(0xb5352a, 0.5, 0, 0.1), '');
    d.box(-0.6, q > 0 ? -0.12 : 0, 2.5, 0.6, q > 0 ? 0 : 0.12, 2.95, paint(0xe9f3ee, 0.4, 0, 0.6), '');
  }
  d.fine = false;
  d.world();
  // Les têtes : un mur de pierre percé de la voûte, un bandeau, le nom ; un tube derrière, sous la terre.
  for (const [s, dir] of [[v.s0, -1], [v.s1, 1]] as const) {
    const [x, y, z] = map.main.point(s);
    d.frame([x, y, z], map.main.heading(s) + (dir > 0 ? Math.PI : 0));
    portal(d, v, 'TUNNEL DU CAP', 13.5, 12.5);
    d.world();
    // L'extrados : ce qu'on verrait d'en haut, là où la terre s'ouvre.
    const m = 4, tube = Array.from({ length: m + 1 }, (_, i) => along(map, s - dir * (0.2 + (9 * i) / m), 0, 0));
    if (dir > 0) tube.reverse();
    d.sweep(tube, [[-6.3, -1], [-6.3, 5.4], [-3.6, 7.2], [3.6, 7.2], [6.3, 5.4], [6.3, -1]], STONE[1]);
  }
}

/** Une tête de tunnel, dans un repère où l'on entre vers +x : le mur, l'arc, le couronnement. */
function portal(d: Decor, v: Vault, name: string, halfWide: number, high: number): void {
  const x = -0.5;
  const ring = [[v.half, -0.4], [v.half, v.wall], ...ARC.map((t) => [t * v.half, vaultAt(v, t * v.half)]), [-v.half, v.wall], [-v.half, -0.4]];
  const n = ring.length;
  // Le mur, par assises, percé de l'arc.
  const hole = (z: number): number => (z <= v.wall ? v.half : z >= v.top ? 0 : v.half * Math.sqrt(1 - ((z - v.wall) / (v.top - v.wall)) ** 2));
  const rows = 14, z0 = -1.5;
  for (let r = 0; r < rows; r++) {
    const a = z0 + ((high - z0) * r) / rows, b = z0 + ((high - z0) * (r + 1)) / rows;
    for (const q of [1, -1]) {
      const ha = hole(Math.max(a, -0.4)), hb = hole(b);
      let y = 0;
      for (let k = 0; ; k++) {
        const l = 1.1 + 0.9 * hash2(r, k * 2 + (q > 0 ? 1 : 0), 91), y1 = Math.min(halfWide, y + l);
        const A = Math.max(y, ha), B = Math.max(y1, ha), C = Math.max(y1, hb), E = Math.max(y, hb);
        if (B > A + 1e-3 || C > E + 1e-3) {
          const f = [[x, q * B, a], [x, q * A, a], [x, q * E, b], [x, q * C, b]];
          d.face(q > 0 ? f : [f[1], f[0], f[3], f[2]], STONE[[0, 2, 4][Math.floor(hash2(r * 31 + k, q + 2, 92) * 3)]], { ao: r < 2 ? [0.7, 0.7, 0.9, 0.9] : undefined });
        }
        y = y1;
        if (y >= halfWide) break;
      }
    }
  }
  // Les claveaux, en saillie.
  for (let i = 0; i + 1 < n; i++) {
    const grow = (p: number[]): number[] => { const l = Math.hypot(p[0], p[1] - 2.4) || 1; return [p[0] + (p[0] / l) * 0.85, p[1] + ((p[1] - 2.4) / l) * 0.85]; };
    const a = ring[i], b = ring[i + 1], A = grow(a), B = grow(b), q = x - 0.16;
    d.face([[q, a[0], a[1]], [q, b[0], b[1]], [q, B[0], B[1]], [q, A[0], A[1]]], STONE[i % 2 ? 2 : 4]);
    d.face([[q, A[0], A[1]], [q, B[0], B[1]], [x, B[0], B[1]], [x, A[0], A[1]]], STONE[1]);
    d.face([[q, b[0], b[1]], [q, a[0], a[1]], [x + 0.6, a[0], a[1]], [x + 0.6, b[0], b[1]]], STONE[3], { ao: [0.5, 0.5, 0.3, 0.3] });
  }
  // Le bandeau et le couronnement, les ailes.
  d.box(x - 0.35, -halfWide - 0.2, high - 0.1, x + 0.6, halfWide + 0.2, high + 0.5, STONE[2], '');
  for (const q of [1, -1]) {
    const y0 = q * (halfWide - 0.8), y1 = q * (halfWide + 0.4);
    d.box(x - 0.5, Math.min(y0, y1), -1.5, x + 0.8, Math.max(y0, y1), high + 0.9, STONE[0], 'z', STONE[2]);
    // Un mur en retour, qui descend vers la route.
    const w = [[x, q * (halfWide + 0.2), -1.5], [x, q * (halfWide + 0.2), high], [x - 6, q * (halfWide + 0.6), high * 0.42], [x - 6, q * (halfWide + 0.6), -1.5]];
    d.face(w, STONE[1], { double: true });
  }
  d.box(x - 0.3, -3.2, v.top + 1.15, x + 0.1, 3.2, v.top + 2.1, STONE[2], '');
  const p = d.toWorld([x - 0.31, 0, v.top + 1.4]);
  const keep = d.toWorld([1, 0, 0]), o = d.toWorld([0, 0, 0]);
  d.frame(p, Math.atan2(keep[1] - o[1], keep[0] - o[0]) - Math.PI / 2);
  d.fine = true;
  d.text(name, 0, -0.01, 0, 0.5, paint(0x4b4438, 0.9), { align: 'center' });
  d.fine = false;
}

/** La galerie : un mur côté rocher, des arcades côté mer, une dalle. */
export function gallery(d: Decor, map: CornicheMap): void {
  const v = VAULTS.find((q) => q.name === 'gallery')!;
  const step = 3, n = Math.round((v.s1 - v.s0) / step);
  // La voûte déborde un peu dans ses deux têtes.
  const sAt = (i: number): number => v.s0 - 0.5 + ((v.s1 - v.s0 + 1) * i) / n;
  const path = Array.from({ length: n + 1 }, (_, i) => along(map, sAt(i), 0, 0));
  const ceil: [number, number][] = [5.15, 3.4, 1.7, 0, -1.7, -3.4, -4.9].map((y) => [y, vaultAt(v, y)]);
  const LIME = [paint(0xd9d0bd, 0.92), paint(0xd2c8b4, 0.92), paint(0xddd5c3, 0.92)];
  // Le mur du fond et la voûte surbaissée.
  d.sweep(path, [[v.half, -0.2], [v.half, 1.1]], { ...STONE[1], glow: 0.03 }, { ao: [0.7, 0.95] });
  d.sweep(path, [[v.half, 1.1], [v.half, v.wall], ...ceil], (i, k) => ({ ...LIME[(i >> 1) % 3], glow: [0.035, 0.03, 0.03, 0.035, 0.045, 0.055, 0.065, 0.07][k] ?? 0.05 }), { ao: [0.95, 0.9, 0.8, 0.75, 0.75, 0.78, 0.84, 0.9, 1] });
  // La dalle et son acrotère, la terre par-dessus.
  d.sweep(path, [[-6.3, 6.1], [-6.3, 7.4], [-5.6, 7.4], [-5.6, 6.9], [6.6, 7.2]], (_, k) => (k === 3 ? paint(0x8d8664, 1) : STONE[2]), { ao: [0.9, 1, 1, 0.8, 0.8] });
  d.sweep(path, [[-6.0, v.wall + 0.1], [-6.0, 5.9], [-6.3, 6.1]], STONE[0]);
  // Les arcades : un pilier tous les six mètres, un arc entre deux.
  const bay = 6, count = Math.floor((v.s1 - v.s0 - 1) / bay);
  const y0 = -(v.half - 0.25), y1 = -6.0;
  for (let k = 0; k <= count; k++) {
    const s = v.s0 + 1 + k * bay;
    const [x, y, z] = map.main.point(s);
    d.frame([x, y, z], map.main.heading(s));
    d.box(-0.62, y1, -1.5, 0.62, y0, 3.7, LIME[k % 3], 'zZ');
    d.box(-0.78, y1 - 0.1, -1.5, 0.78, y0 + 0.1, 0.5, STONE[1], 'z');
    d.box(-0.74, y1 - 0.08, 3.5, 0.74, y0 + 0.08, 3.76, STONE[2], '');
    d.box(-0.64, y1, 3.7, 0.64, y0, v.wall + 0.62, LIME[k % 3], 'zZ');
    if (k === count) break;
    // L'arc, en claveaux ; le tympan monte jusqu'à la dalle.
    const r = (bay - 1.24) / 2, m = 8;
    const A = (i: number): [number, number] => { const t = (Math.PI * i) / m; return [0.62 + r - r * Math.cos(t), 3.7 + 1.55 * Math.sin(t)]; };
    const bend = (px: number, py: number, pz: number): V3 => { const q = map.main.point(s + px, py); return [q[0], q[1], q[2] + pz]; };
    d.world();
    for (let i = 0; i < m; i++) {
      const [xa, za] = A(i), [xb, zb] = A(i + 1), top = v.wall + 0.6;
      d.face([bend(xa, y1, za), bend(xb, y1, zb), bend(xb, y1, top), bend(xa, y1, top)], LIME[(k + i) % 3]);
      d.face([bend(xb, y0, zb), bend(xa, y0, za), bend(xa, y0, top), bend(xb, y0, top)], LIME[k % 3], { ao: [0.9, 0.9, 0.8, 0.8] });
      d.face([bend(xa, y1, za), bend(xa, y0, za), bend(xb, y0, zb), bend(xb, y1, zb)], { ...STONE[2], glow: 0.03 }, { ao: [0.95, 0.85, 0.85, 0.95] });
    }
  }
  d.world();
  // Le muret entre les piliers, les deux têtes.
  for (const [s, dir] of [[v.s0, -1], [v.s1, 1]] as const) {
    const [x, y, z] = map.main.point(s);
    d.frame([x, y, z], map.main.heading(s) + (dir > 0 ? Math.PI : 0));
    // La mer est à droite dans le sens de la route : à gauche, vu de l'autre bout.
    const q = dir > 0 ? 1 : -1;
    const ring = [...ceil].map(([yy, zz]) => [dir > 0 ? -yy : yy, zz]);
    for (let i = 0; i + 1 < ring.length; i++) {
      const f = [[-0.35, ring[i][0], ring[i][1]], [-0.35, ring[i + 1][0], ring[i + 1][1]], [-0.35, ring[i + 1][0], 7.8], [-0.35, ring[i][0], 7.8]];
      d.face(dir > 0 ? f : f, STONE[(i * 2) % 4], { double: true });
    }
    const wall = -q * 5.15;
    d.box(-0.6, Math.min(wall, wall - q * 5), -1.5, 0.4, Math.max(wall, wall - q * 5), 9.6, STONE[0], 'z', STONE[2]);
    d.box(-0.6, Math.min(q * 4.8, q * 6.4), -1.5, 0.5, Math.max(q * 4.8, q * 6.4), 8.1, STONE[0], 'z', STONE[2]);
    d.box(-0.7, -6.5, 7.6, 0.2, 6.5, 8.0, STONE[2], '');
    const p = d.toWorld([-0.72, 0, 6.65]), o = d.toWorld([0, 0, 0]), e = d.toWorld([1, 0, 0]);
    d.frame(p, Math.atan2(e[1] - o[1], e[0] - o[0]) - Math.PI / 2);
    d.fine = true;
    d.text('GALERIE DU CAP FAUVE', 0, -0.01, 0, 0.42, paint(0x4b4438, 0.9), { align: 'center' });
    d.fine = false;
    d.world();
  }
}

/** La part de jour sur la chaussée d'un tronçon couvert (1 : dehors) : les lampes en éclairent des flaques. */
export function daylight(s: number, d: number): number {
  for (const v of VAULTS) {
    if (s < v.s0 - 1 || s > v.s1 + 1) continue;
    if (v.name === 'gallery') return mix(1, 0.86, Math.min(smooth(v.s0 - 1, v.s0 + 8, s), smooth(v.s1 + 1, v.s1 - 8, s)) * smooth(-4, 5, d));
    const end = Math.max(smooth(38, 0, s - v.s0), smooth(38, 0, v.s1 - s));
    const lamp = 1 - Math.abs(((s - v.s0 - 7 + 14000) % 14) - 7) / 7;
    return Math.max(end * end, 0.46 + 0.3 * lamp * lamp * smooth(5, 1, Math.abs(d)));
  }
  return 1;
}
/** De combien on est sous terre (0 : dehors, 1 : au cœur du tunnel), pour l'air et l'exposition. */
export function buried(s: number): number {
  let t = 0;
  for (const v of VAULTS) t = Math.max(t, (v.name === 'tunnel' ? 1 : 0.12) * Math.min(smooth(v.s0 - 16, v.s0 + 26, s), smooth(v.s1 + 16, v.s1 - 26, s)));
  return t;
}
