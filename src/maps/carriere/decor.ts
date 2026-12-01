// Le bâti de la carrière : blocs, merlons, engins à l'arrêt, trémie, convoyeur, crible. Des formes génériques, faites pour elle.
import type { V3 } from '../../cars/kit/vec.ts';
import { hash2 } from '../kit/num.ts';
import { Decor, paint, type Paint } from '../scene/decor.ts';
import { along } from '../scene/roadside.ts';
import type { Wall } from '../types.ts';

const STONES = [0xd8cfba, 0xc9bda2, 0xe2dac8, 0xbcae91, 0xd1c5ab, 0xc4b69a].map((c) => paint(c, 0.95));
const tone = (k: number): Paint => STONES[((k % STONES.length) + STONES.length) % STONES.length];
const OCHRE = paint(0xd79a2b, 0.55, 0.05), OCHRE_DARK = paint(0xa87420, 0.6, 0.05), RUBBER = paint(0x1c1b1a, 0.92), IRON = paint(0x6b655c, 0.7, 0.3), RUST = paint(0x7d5336, 0.85, 0.15), GLASS = paint(0x24313a, 0.12, 0.2), SHEET = paint(0xa7aba8, 0.6, 0.35);

/** Une pierre anguleuse : une boîte aux coins brouillés, à demi enfoncée. `size` : sa demi-longueur. */
export function stone(d: Decor, at: readonly number[], size: number, yaw: number, seed: number, flat = 0.72): void {
  d.frame(at, yaw);
  const j = (k: number): number => 1 - 0.42 * hash2(seed, k, 971);
  const w = 0.62 + 0.36 * hash2(seed, 30, 971), h = flat * (0.7 + 0.6 * hash2(seed, 31, 971));
  const P = (sx: number, sy: number, top: boolean, k: number): number[] => [sx * size * j(k) * (top ? 0.82 : 1), sy * size * w * j(k + 8) * (top ? 0.8 : 1), top ? size * h * (0.75 + 0.5 * hash2(seed, k + 16, 971)) : -0.3 * size];
  const b = [P(-1, -1, false, 0), P(1, -1, false, 1), P(1, 1, false, 2), P(-1, 1, false, 3)], t = [P(-1, -1, true, 4), P(1, -1, true, 5), P(1, 1, true, 6), P(-1, 1, true, 7)];
  const c = tone(seed);
  const ao = [0.6, 0.6, 1, 1];
  for (let k = 0; k < 4; k++) d.face([b[k], b[(k + 1) % 4], t[(k + 1) % 4], t[k]], c, { ao });
  // Le dessus, cassé en deux.
  d.face([t[0], t[1], t[2]], c);
  d.face([t[0], t[2], t[3]], tone(seed + 1));
}

/** Les pierres d'un merlon, sur son bourrelet de terre (faces.ts). */
export function merlon(d: Decor, w: Wall, seed: number): void {
  let total = 0;
  for (let i = 1; i < w.points.length; i++) total += Math.hypot(w.points[i][0] - w.points[i - 1][0], w.points[i][1] - w.points[i - 1][1]);
  for (let s = 0.6, k = seed; s < total - 0.4; k++) {
    const big = hash2(k, 1, 972) ** 2, size = 0.16 + 0.42 * big;
    const { p, heading } = along(w.points, s);
    const off = 1.5 * (hash2(k, 2, 972) - 0.5);
    d.fine = size < 0.36;
    stone(d, [p[0] - Math.sin(heading) * off, p[1] + Math.cos(heading) * off, p[2] + 0.72 - 0.5 * Math.abs(off)], size, heading + 3 * (hash2(k, 3, 972) - 0.5), k, 0.95);
    s += 0.35 + 1.5 * hash2(k, 4, 972);
  }
  d.fine = false;
  d.world();
}

/** Un bloc scié : des faces droites, des traces de forage, un coin cassé. */
export function sawn(d: Decor, at: V3, heading: number, l: number, w: number, h: number, seed: number): void {
  d.frame([at[0], at[1], at[2]], heading);
  const rows = h > 2.4 ? 2 : 1, t = h / rows;
  for (let k = 0; k < rows; k++) {
    const c = tone(seed + k), top = tone(seed + k + 2);
    const dx = k * 0.18 * (hash2(seed, 3, 973) - 0.5), z = k * t;
    const a = 0.06;
    d.box(-l / 2 + dx, -w / 2, z - (k ? 0 : 0.3), l / 2 + dx, w / 2, z + t - a, c, 'zZ');
    // Les arêtes abattues.
    const x0 = -l / 2 + dx, x1 = l / 2 + dx, y0 = -w / 2, y1 = w / 2, z0 = z + t - a, z1 = z + t;
    d.face([[x0, y0, z0], [x1, y0, z0], [x1 - a, y0 + a, z1], [x0 + a, y0 + a, z1]], top);
    d.face([[x1, y0, z0], [x1, y1, z0], [x1 - a, y1 - a, z1], [x1 - a, y0 + a, z1]], top);
    d.face([[x1, y1, z0], [x0, y1, z0], [x0 + a, y1 - a, z1], [x1 - a, y1 - a, z1]], top);
    d.face([[x0, y1, z0], [x0, y0, z0], [x0 + a, y0 + a, z1], [x0 + a, y1 - a, z1]], top);
    d.face([[x0 + a, y0 + a, z1], [x1 - a, y0 + a, z1], [x1 - a, y1 - a, z1], [x0 + a, y1 - a, z1]], top);
    d.fine = true;
    for (let x = x0 + 0.2; x < x1 - 0.1; x += 0.28) for (const y of [y0 - 0.005, y1 + 0.005]) d.face(y < 0 ? [[x, y, z + 0.1], [x + 0.05, y, z + 0.1], [x + 0.05, y, z + t * 0.82], [x, y, z + t * 0.82]] : [[x + 0.05, y, z + 0.1], [x, y, z + 0.1], [x, y, z + t * 0.82], [x + 0.05, y, z + t * 0.82]], paint(0xa3977d, 0.95));
    d.fine = false;
  }
  for (let k = 0; k < 4; k++) stone(d, d.frame([at[0], at[1], at[2]], heading).toWorld([(hash2(seed, k, 974) - 0.5) * (l + 1.2), (k % 2 ? 1 : -1) * (w / 2 + 0.25), 0]), 0.14 + 0.2 * hash2(seed, k + 5, 974), hash2(seed, k + 9, 974) * 6, seed + k);
  d.world();
}

/** Une roue d'engin, l'axe selon y. */
function wheel(d: Decor, x: number, y: number, r: number, w: number): void {
  const n = 14;
  const ring = (rad: number, yy: number): number[][] => Array.from({ length: n }, (_, k) => [x + rad * Math.cos((2 * Math.PI * k) / n), yy, r + rad * Math.sin((2 * Math.PI * k) / n)]);
  const a = ring(r, y - w / 2), b = ring(r, y + w / 2), ai = ring(0.52 * r, y - w / 2 + 0.06), bi = ring(0.52 * r, y + w / 2 - 0.06);
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    d.face([a[k], b[k], b[j], a[j]], k % 2 ? RUBBER : paint(0x262422, 0.95));
    d.face([a[k], a[j], ai[j], ai[k]], RUBBER);
    d.face([b[j], b[k], bi[k], bi[j]], RUBBER);
  }
  d.face(ai, OCHRE_DARK);
  d.face([...bi].reverse(), OCHRE_DARK);
}
const prism = (d: Decor, pts: readonly (readonly [number, number])[], y0: number, y1: number, c: Paint, sides: Paint = c): void => {
  // Un profil (x, z) tiré en travers.
  const n = pts.length;
  d.face(pts.map(([x, z]) => [x, y0, z]), sides);
  d.face([...pts].reverse().map(([x, z]) => [x, y1, z]), sides);
  for (let k = 0; k < n; k++) {
    const [ax, az] = pts[k], [bx, bz] = pts[(k + 1) % n];
    d.face([[bx, y0, bz], [ax, y0, az], [ax, y1, az], [bx, y1, bz]], c);
  }
};

/** Un tombereau : sa benne, sa casquette, ses six roues. */
export function dumper(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  d.box(-4.2, -0.8, 1, 4.1, 0.8, 1.5, IRON, '');
  for (const y of [-1.75, 1.75]) wheel(d, 2.8, y, 0.98, 0.8);
  for (const y of [-1.45, 1.45]) wheel(d, -2.4, y, 0.98, 1.4);
  // La benne, en V, et sa visière.
  prism(d, [[-4.7, 2.5], [-4.2, 1.7], [0.4, 1.9], [1.5, 2.9], [1.6, 3.9], [-4.6, 3.3]], -2.1, 2.1, OCHRE);
  d.box(1.2, -2.1, 3.85, 3.6, 2.1, 4.05, OCHRE, '');
  for (let x = -3.8; x < 1; x += 0.9) for (const y of [-2.16, 2.1]) d.box(x, y, 1.8, x + 0.16, y + 0.06, 3.5, OCHRE_DARK, '');
  // La cabine, à gauche, la passerelle, le museau.
  d.box(1.9, 0.2, 2.1, 3.7, 1.9, 2.3, OCHRE_DARK, '');
  d.box(2, 0.45, 2.3, 3.5, 1.85, 3.75, OCHRE, '');
  d.face([[3.52, 0.6, 2.75], [3.52, 1.7, 2.75], [3.52, 1.7, 3.55], [3.52, 0.6, 3.55]], GLASS);
  d.face([[2.2, 1.87, 2.75], [2.2, 1.87, 3.55], [3.3, 1.87, 3.55], [3.3, 1.87, 2.75]], GLASS);
  d.face([[2.2, 0.43, 2.75], [3.3, 0.43, 2.75], [3.3, 0.43, 3.55], [2.2, 0.43, 3.55]], GLASS);
  d.box(2.1, -1.9, 1.2, 4.4, 1.9, 2.15, OCHRE, 'z');
  d.box(4.4, -1, 1.35, 4.46, 1, 2.05, RUBBER, 'x');
  for (const y of [-1.5, 1.5]) d.box(4.4, y - 0.18, 1.5, 4.47, y + 0.18, 1.75, paint(0xe8e2cc, 0.3), 'x');
  for (const y of [-1.9, 0.0, 1.9]) d.bar([3.65, y, 2.3], [3.65, y, 3.2], 0.05, OCHRE_DARK);
  d.bar([3.65, -1.9, 3.2], [3.65, 0, 3.2], 0.05, OCHRE_DARK);
  d.world();
}

/** Une chargeuse : son godet posé au sol. */
export function loader(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  for (const x of [-1.6, 1.7]) for (const y of [-1.15, 1.15]) wheel(d, x, y, 0.82, 0.66);
  prism(d, [[-3.2, 1.1], [-0.4, 1.1], [-0.4, 2], [-0.9, 2.1], [-3.1, 1.9]], -0.95, 0.95, OCHRE);
  d.box(-0.4, -0.7, 0.9, 2, 0.7, 1.5, OCHRE_DARK, '');
  d.box(-0.75, -0.78, 1.5, 0.75, 0.78, 3.2, OCHRE, '');
  d.box(-0.85, -0.85, 3.2, 0.85, 0.85, 3.3, OCHRE_DARK, '');
  d.face([[0.77, -0.65, 1.9], [0.77, 0.65, 1.9], [0.77, 0.65, 3.1], [0.77, -0.65, 3.1]], GLASS);
  for (const y of [-0.8, 0.8]) d.face(y < 0 ? [[-0.6, y, 1.9], [0.6, y, 1.9], [0.6, y, 3.1], [-0.6, y, 3.1]] : [[0.6, y, 1.9], [-0.6, y, 1.9], [-0.6, y, 3.1], [0.6, y, 3.1]], GLASS);
  for (const y of [-0.55, 0.55]) {
    d.bar([0.9, y, 1.7], [3.1, y, 0.55], 0.22, OCHRE);
    d.bar([1.2, y, 1.2], [2.6, y, 1.15], 0.12, SHEET);
  }
  prism(d, [[3, 0.25], [4.1, 0.05], [4.2, 0.12], [3.35, 0.5], [3.2, 1.15], [2.95, 1.1]], -1.45, 1.45, IRON);
  d.world();
}

/** Une pelle : ses chenilles, sa tourelle, sa flèche, le godet au sol. */
export function digger(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  for (const y of [-1.25, 1.25]) prism(d, [[-2, 0.25], [-1.7, 0.02], [1.7, 0.02], [2, 0.25], [2, 0.6], [1.75, 0.85], [-1.75, 0.85], [-2, 0.6]], y - 0.3, y + 0.3, RUBBER, paint(0x2c2926, 0.95));
  d.cylinder(0, 0, 0.8, 1.05, 0.85, 0.85, 14, IRON);
  prism(d, [[-2.3, 1.05], [1.3, 1.05], [1.3, 1.5], [-0.3, 2.2], [-2.3, 2.1]], -1.3, 1.3, OCHRE);
  d.box(-0.1, 0.3, 1.5, 1.4, 1.25, 2.75, OCHRE, '');
  d.face([[1.42, 0.4, 1.7], [1.42, 1.15, 1.7], [1.42, 1.15, 2.65], [1.42, 0.4, 2.65]], GLASS);
  d.face([[1.2, 1.27, 1.7], [0.1, 1.27, 1.7], [0.1, 1.27, 2.65], [1.2, 1.27, 2.65]], GLASS);
  const boom: [number, number, number][] = [[1.1, -0.25, 1.7], [3.1, -0.25, 4.2], [5.2, -0.25, 3.8]];
  d.bar(boom[0], boom[1], 0.46, OCHRE);
  d.bar(boom[1], boom[2], 0.42, OCHRE);
  d.bar([5.2, -0.25, 3.8], [6, -0.25, 1.1], 0.34, OCHRE);
  d.bar([1.5, -0.25, 1.5], [3, -0.25, 3.7], 0.14, SHEET);
  d.bar([3.4, -0.25, 4.6], [5.3, -0.25, 4.1], 0.13, SHEET);
  prism(d, [[5.7, 1.2], [6.3, 1.15], [6.2, 0.35], [5.3, 0.05], [5, 0.25], [5.4, 0.6]], -0.8, 0.3, IRON);
  d.world();
}

/** Une foreuse sur chenilles, son mât dressé. */
export function drill(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  for (const y of [-0.95, 0.95]) prism(d, [[-1.7, 0.2], [-1.4, 0.02], [1.4, 0.02], [1.7, 0.2], [1.5, 0.7], [-1.5, 0.7]], y - 0.24, y + 0.24, RUBBER, paint(0x2c2926, 0.95));
  d.box(-2, -1, 0.75, 1.1, 1, 1.9, OCHRE, '');
  d.box(0.2, -1, 1.9, 1.4, 0, 3, OCHRE_DARK, '');
  for (const [x, y] of [[2, -0.22], [2, 0.22], [2.4, 0]]) d.bar([x, y, 0.2], [x, y, 8.4], 0.1, SHEET);
  for (let z = 0.4; z < 8.2; z += 0.7) d.bar([2, -0.22, z], [2.4, 0, z + 0.35], 0.05, IRON);
  d.bar([1.1, 0, 1.2], [2, 0, 2.6], 0.2, OCHRE);
  d.world();
}

/** La trémie : ses pieds, son entonnoir, la rampe où l'on déverse. */
export function hopper(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  for (const x of [-3.6, 3.6]) for (const y of [-2.8, 2.8]) d.bar([x, y, -0.3], [x, y, 5.4], 0.34, IRON);
  for (const y of [-2.8, 2.8]) {
    d.bar([-3.6, y, 0.6], [3.6, y, 4.6], 0.14, IRON);
    d.bar([3.6, y, 0.6], [-3.6, y, 4.6], 0.14, IRON);
  }
  const lo = [[-1, -0.9, 3.4], [1, -0.9, 3.4], [1, 0.9, 3.4], [-1, 0.9, 3.4]], hi = [[-4.1, -3.3, 6.6], [4.1, -3.3, 6.6], [4.1, 3.3, 6.6], [-4.1, 3.3, 6.6]];
  for (let k = 0; k < 4; k++) {
    const j = (k + 1) % 4;
    d.face([lo[k], lo[j], hi[j], hi[k]], RUST);
    d.face([lo[j], lo[k], hi[k], hi[j]], paint(0x4c3a2a, 0.95));
    d.face([hi[k], hi[j], [hi[j][0], hi[j][1], 8], [hi[k][0], hi[k][1], 8]], SHEET, { double: true });
  }
  d.box(-1.2, -1.1, 2.6, 1.2, 1.1, 3.4, IRON, '');
  d.box(4.1, -1.2, 5.2, 5.6, 1.2, 5.35, IRON, '');
  d.box(4.4, -1.1, 5.35, 5.6, 1.1, 7.4, SHEET, '');
  d.face([[5.62, -0.8, 6.1], [5.62, 0.8, 6.1], [5.62, 0.8, 7.1], [5.62, -0.8, 7.1]], GLASS);
  for (const y of [-1.1, 1.1]) d.bar([5.4, y, -0.2], [5.4, y, 5.2], 0.12, IRON);
  d.fine = true;
  for (let z = 0.3; z < 5.2; z += 0.32) d.bar([5.66, -0.3, z], [5.66, 0.3, z], 0.04, IRON);
  for (const y of [-0.3, 0.3]) d.bar([5.66, y, 0], [5.66, y, 6], 0.05, IRON);
  d.fine = false;
  d.world();
}

/** Le convoyeur : une poutre en treillis, sa bande, ses béquilles jusqu'au sol. */
export function conveyor(d: Decor, from: V3, to: V3, ground: (x: number, y: number) => number): void {
  const dx = to[0] - from[0], dy = to[1] - from[1], l = Math.hypot(dx, dy), heading = Math.atan2(dy, dx);
  const z0 = ground(from[0], from[1]) + from[2], z1 = ground(to[0], to[1]) + to[2];
  d.frame([from[0], from[1], z0], heading, Math.atan2(z1 - z0, l));
  const n = Math.round(l / 2.2), len = Math.hypot(l, z1 - z0);
  for (const y of [-0.65, 0.65]) for (const z of [0, 0.9]) d.bar([0, y, z], [len, y, z], 0.1, SHEET);
  for (let k = 0; k < n; k++) for (const y of [-0.65, 0.65]) {
    const a = (len * k) / n, b = (len * (k + 1)) / n;
    d.bar([a, y, 0], [b, y, 0.9], 0.06, SHEET);
    d.bar([b, y, 0], [b, y, 0.9], 0.06, SHEET);
  }
  d.box(-0.4, -0.5, 0.95, len + 0.6, 0.5, 1.02, RUBBER, '');
  d.box(0, -0.3, 1.02, len, 0.3, 1.14, paint(0xcfc4aa, 0.97), 'z');
  d.fine = true;
  for (let x = 0.5; x < len; x += 1.1) d.bar([x, -0.55, 0.9], [x, 0.55, 0.9], 0.09, IRON);
  d.fine = false;
  for (const t of [0.22, 0.55, 0.86]) {
    const x = from[0] + dx * t, y = from[1] + dy * t, g = ground(x, y), top = z0 + (z1 - z0) * t;
    d.frame([x, y, 0], heading);
    for (const s of [-1, 1]) d.bar([0, s * 1.5, g - 0.4], [0, s * 0.6, top], 0.18, IRON);
    d.bar([0, -1.1, g + 0.42 * (top - g)], [0, 1.1, g + 0.42 * (top - g)], 0.1, IRON);
  }
  d.world();
}

/** Le crible : un portique, trois tamis penchés, des goulottes. */
export function screen(d: Decor, at: V3, heading: number): void {
  d.frame(at, heading);
  for (const x of [-3.4, 3.4]) for (const y of [-1.7, 1.7]) d.bar([x, y, -0.3], [x, y, 6.2], 0.24, IRON);
  for (const z of [2.6, 4.4, 6.1]) {
    d.box(-3.6, -1.9, z - 0.1, 3.6, 1.9, z, IRON, '');
    for (const y of [-1.9, 1.9]) d.bar([-3.6, y, z + 0.95], [3.6, y, z + 0.95], 0.05, OCHRE);
  }
  prism(d, [[-3, 5.2], [3, 4.5], [3, 5.4], [-3, 6.4]], -1.4, 1.4, OCHRE);
  prism(d, [[2.6, 2.2], [4.6, 1.4], [4.6, 1.9], [2.6, 4.2]], -0.6, 0.6, RUST);
  prism(d, [[-2.6, 4], [-4.6, 1.9], [-4.6, 1.4], [-2.6, 2.2]], -0.6, 0.6, RUST);
  d.world();
}

/** Un hangar de tôle ondulée. */
export function shed(d: Decor, at: V3, heading: number, l: number, w: number, h: number): void {
  d.frame(at, heading);
  d.box(-l / 2, -w / 2, -0.3, l / 2, w / 2, h, SHEET, 'zZ');
  d.gable(-l / 2, -w / 2, l / 2, w / 2, h, 1.3, paint(0x8e6a4c, 0.8, 0.2), SHEET, 0.35);
  d.fine = true;
  for (let x = -l / 2 + 0.3; x < l / 2; x += 0.42) for (const y of [-w / 2 - 0.02, w / 2 + 0.02]) d.box(x, Math.min(y, y * 0.995), 0, x + 0.16, Math.max(y, y * 0.995), h, paint(0x979b98, 0.6, 0.35), 'zZ');
  d.fine = false;
  d.box(-1.8, -w / 2 - 0.06, 0, 1.8, -w / 2, 3.4, paint(0x5b4a3a, 0.8), 'Y');
  d.world();
}

/** Un bungalow de chantier. */
export function cabin(d: Decor, at: V3, heading: number, l: number, w: number, h: number): void {
  d.frame(at, heading);
  d.box(-l / 2, -w / 2, 0.15, l / 2, w / 2, h, paint(0xe2dcc8, 0.75), '');
  d.box(-l / 2 - 0.05, -w / 2 - 0.05, h - 0.18, l / 2 + 0.05, w / 2 + 0.05, h, paint(0x3f6a7a, 0.6), '');
  for (const x of [-1.6, 1.2]) d.face([[x - 0.5, -w / 2 - 0.01, 1.1], [x + 0.5, -w / 2 - 0.01, 1.1], [x + 0.5, -w / 2 - 0.01, 2.0], [x - 0.5, -w / 2 - 0.01, 2.0]], GLASS);
  d.face([[2.1, -w / 2 - 0.01, 0.2], [2.8, -w / 2 - 0.01, 0.2], [2.8, -w / 2 - 0.01, 2.2], [2.1, -w / 2 - 0.01, 2.2]], paint(0x3f6a7a, 0.6));
  d.world();
}
