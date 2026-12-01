// Le village de la Corniche : des façades serrées au bord de la route, une place et son clocher, le port en contrebas, et le long de la côte des mas
// et des cabanons. Les emprises viennent de la carte (ses murs arrêtent les voitures) ; tout nom est inventé.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Block } from '../kit/build.ts';
import { Rng, hash2 } from '../kit/num.ts';
import { Decor, paint, type Paint } from '../scene/decor.ts';
import type { CornicheMap } from './map.ts';
import { STONE } from './works.ts';

const PLASTER = [0xe3c79a, 0xd9a97c, 0xe8d8b4, 0xd58f6a, 0xecd9c0, 0xe0b98a, 0xcf9a78, 0xf0e3cb, 0xe6c3a5];
const SHUTTER = [0x5f7f8f, 0x6a8a72, 0x8aa3ad, 0x4f6d5a, 0x7d6f8f, 0x8f5a44, 0x9fb0a0];
const TILE = [0xb5714c, 0xa9623f, 0xc07f58, 0xb06a48];
const GLASS = paint(0x2c3a42, 0.15, 0.2), IRON = paint(0x2f3234, 0.6, 0.3), WOOD = paint(0x7a5c3c, 0.85);
const SHOPS = ['CAFÉ DU PORT', 'BOULANGERIE', 'ÉPICERIE', 'TABAC PRESSE', 'LA CRIQUE', 'CHEZ ROSINE', 'GLACES', 'POISSONNERIE'];

type Quad = (x0: number, x1: number, z0: number, z1: number, out: number, c: Paint) => void;

/** Un toit de tuiles à deux pentes, son rang de tuiles en saillie. */
function tiles(d: Decor, l: number, w: number, h: number, rise: number, color: number, wall: Paint): void {
  d.gable(-l / 2, -w / 2, l / 2, w / 2, h, rise, paint(color, 0.9), wall, 0.32);
  // La génoise : deux filets sous l'avant-toit.
  for (const q of [-1, 1]) {
    const y = q * (w / 2 + 0.1);
    d.box(-l / 2, Math.min(y - 0.1, y + 0.1), h - 0.32, l / 2, Math.max(y - 0.1, y + 0.1), h - 0.06, paint(0xcfae8c, 0.9), '');
  }
}

/** Une façade de village : la rue est du côté de −y. */
export function townhouse(d: Decor, at: V3, b: Block, o: { sink?: number; shop?: string } = {}): void {
  const rng = new Rng(b.seed * 131 + 7);
  const { l, w, h } = b;
  const wall = paint(rng.pick(PLASTER), 0.93), shut = paint(rng.pick(SHUTTER), 0.75), roof = rng.pick(TILE);
  const trim = paint(0xeee4d0, 0.9);
  d.frame(at, b.heading);
  d.box(-l / 2, -w / 2, -(o.sink ?? 5), l / 2, w / 2, h, wall, 'zZ');
  tiles(d, l, w, h, w * 0.22, roof, wall);
  d.box(-l / 2 - 0.02, -w / 2 - 0.05, -(o.sink ?? 5), l / 2 + 0.02, -w / 2, 0.55 + 0.2 * rng.next(), STONE[rng.int(5)], 'zxXY');
  const cx = rng.range(-l * 0.3, l * 0.3);
  d.box(cx - 0.3, 0.6, h, cx + 0.3, 1.15, h + w * 0.22 + 0.7, wall, 'z', paint(roof, 0.9));
  const floors = Math.max(1, Math.round(h / 3)), bays = Math.max(2, Math.round(l / 2.9));
  const face = (side: -1 | 1): Quad => (x0, x1, z0, z1, out, c) => {
    const y = side * (w / 2 + out);
    d.face(side < 0 ? [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]] : [[x1, y, z0], [x0, y, z0], [x0, y, z1], [x1, y, z1]], c);
  };
  for (const side of [-1, 1] as const) {
    const q = face(side);
    const door = side < 0 ? rng.int(bays) : -1;
    for (let f = 0; f < floors; f++) for (let k = 0; k < bays; k++) {
      const x = -l / 2 + (l * (k + 0.5)) / bays, z = f * 3 + (f === 0 ? 1.0 : 0.95);
      if (side > 0 && rng.next() < 0.35) continue;
      if (f === 0 && side < 0 && o.shop) {
        if (k > 0) continue;
        // La devanture : une vitrine, son bandeau, un store.
        q(-l / 2 + 0.5, l / 2 - 0.5, 0.35, 2.6, 0.03, GLASS);
        q(-l / 2 + 0.5, l / 2 - 0.5, 0.0, 0.5, 0.05, shut);
        q(-l / 2 + 0.4, l / 2 - 0.4, 2.6, 3.15, 0.06, shut);
        const A = -w / 2 - 0.08, B = -w / 2 - 1.15, n = 8;
        for (let i = 0; i < n; i++) {
          const xa = -l / 2 + 0.5 + ((l - 1) * i) / n, xb = -l / 2 + 0.5 + ((l - 1) * (i + 1)) / n;
          d.face([[xa, B, 2.25], [xb, B, 2.25], [xb, A, 2.72], [xa, A, 2.72]], paint(i % 2 ? 0xefe6d4 : rng.pick([0xc05a44, 0x3f6f8f, 0xc7973f]), 0.9), { double: true });
        }
        d.fine = true;
        d.text(o.shop, 0, -w / 2 - 0.08, 2.72, 0.3, paint(0xf4ecda, 0.7), { align: 'center' });
        for (const xx of [-l / 2 + 0.5, -l / 6, l / 6, l / 2 - 0.5]) d.box(xx - 0.05, -w / 2 - 0.07, 0.35, xx + 0.05, -w / 2 - 0.02, 2.6, shut, '');
        d.fine = false;
        continue;
      }
      const isDoor = f === 0 && k === door;
      const hw = isDoor ? 0.55 : 0.46, z0 = isDoor ? 0 : z, z1 = isDoor ? 2.25 : z + (f === 0 ? 1.15 : 1.5);
      if (z1 > h - 0.45) continue;
      q(x - hw - 0.12, x + hw + 0.12, z0, z1 + 0.12, 0.012, trim);
      q(x - hw, x + hw, z0, z1, 0.022, isDoor ? shut : GLASS);
      if (isDoor) continue;
      const closed = rng.next() < 0.18;
      if (closed) q(x - hw, x + hw, z0, z1, 0.04, shut);
      else {
        q(x - 2 * hw - 0.02, x - hw - 0.06, z0, z1, 0.05, shut);
        q(x + hw + 0.06, x + 2 * hw + 0.02, z0, z1, 0.05, shut);
      }
      d.fine = true;
      if (!closed) {
        q(x - 0.025, x + 0.025, z0, z1, 0.03, trim);
        q(x - hw, x + hw, z0 + 0.62 * (z1 - z0) - 0.02, z0 + 0.62 * (z1 - z0) + 0.02, 0.03, trim);
      }
      const y = side * (w / 2);
      d.box(x - hw - 0.15, Math.min(y, y + side * 0.14), z0 - 0.1, x + hw + 0.15, Math.max(y, y + side * 0.14), z0, trim, '');
      // Un balcon, des pots de fleurs.
      if (side < 0 && f > 0 && rng.next() < 0.22) {
        d.box(x - 0.95, y - 0.75, z0 - 0.75, x + 0.95, y, z0 - 0.62, trim, '');
        for (let i = 0; i <= 8; i++) d.box(x - 0.93 + (i * 1.86) / 8 - 0.012, y - 0.74, z0 - 0.62, x - 0.93 + (i * 1.86) / 8 + 0.012, y - 0.716, z0 + 0.28, IRON, 'zZ');
        d.box(x - 0.95, y - 0.76, z0 + 0.28, x + 0.95, y - 0.7, z0 + 0.33, IRON, '');
      } else if (side < 0 && rng.next() < 0.3) {
        for (let i = 0; i < 4; i++) d.box(x - 0.36 + i * 0.2, y - 0.16, z0, x - 0.2 + i * 0.2, y - 0.02, z0 + 0.2 + 0.1 * rng.next(), paint(rng.pick([0xc0453f, 0xd67a94, 0x4f7a3c, 0xd9a13a]), 0.9), 'z');
      }
      d.fine = false;
    }
  }
  // Les pignons : un soubassement, des chaînes d'angle, une fenêtre ou deux, le crépi qui s'écaille, une souche de cheminée.
  for (const e of [-1, 1] as const) {
    const X = e * (l / 2);
    // Un rectangle sur le pignon : `y` de part et d'autre du faîtage, `out` en saillie.
    const g = (y0: number, y1: number, z0: number, z1: number, out: number, c: Paint): void => {
      const x = X + e * out;
      d.face(e > 0 ? [[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]] : [[x, y1, z0], [x, y0, z0], [x, y0, z1], [x, y1, z1]], c);
    };
    g(-w / 2, w / 2, -(o.sink ?? 5), 0.75, 0.03, STONE[(b.seed + 1) % 5]);
    for (let k = 0; k * 0.5 < h - 0.9; k++) for (const q of [-1, 1]) {
      const deep = k % 2 ? 0.34 : 0.56, y = q * (w / 2);
      g(Math.min(y, y - q * deep), Math.max(y, y - q * deep), 0.75 + k * 0.5, 1.2 + k * 0.5, 0.025, STONE[(k * 3 + b.seed) % 5]);
    }
    // Le crépi : de larges plaques passées, plus claires ou plus sombres ; par endroits, la pierre dessous.
    const age = (f: number): Paint => paint(new THREE.Color(wall.color).multiplyScalar(f).getHex(), 0.95);
    for (let k = 0; k < 9; k++) {
      const hw = rng.range(0.5, 1.5), hh = rng.range(0.25, 0.8), y = rng.range(-w / 2 + 1, w / 2 - 1), z = rng.range(1.2, h - 0.6);
      const n = 9, tone = age(rng.pick([0.86, 0.91, 1.07, 1.12]));
      const blob = Array.from({ length: n }, (_, i) => { const t = (2 * Math.PI * i) / n, r = rng.range(0.72, 1.1); return [X + e * 0.012, Math.max(-w / 2 + 0.6, Math.min(w / 2 - 0.6, y + hw * r * Math.cos(t))), z + hh * r * Math.sin(t)]; });
      d.face(e > 0 ? blob : blob.reverse(), tone);
    }
    // Par endroits, l'enduit tombé : un fond de mortier, des moellons de toutes tailles, plus près du ton du mur que de celui des chaînes.
    for (let k = 0; k < 2; k++) {
      const y = rng.range(-w / 2 + 1.4, w / 2 - 1.4), z = rng.range(1.0, 2.4), hw = rng.range(0.4, 0.7), hh = rng.range(0.3, 0.5);
      const ring = Array.from({ length: 10 }, (_, i) => { const t = (2 * Math.PI * i) / 10, r = rng.range(0.8, 1.15); return [X + e * 0.015, Math.max(-w / 2 + 0.6, Math.min(w / 2 - 0.6, y + hw * r * Math.cos(t))), Math.max(0.8, z + hh * r * Math.sin(t))]; });
      d.face(e > 0 ? ring : ring.reverse(), age(0.72));
      for (let row = 0, zr = z - hh * 0.75; zr < z + hh * 0.6; row++) {
        const tall = rng.range(0.1, 0.17), span = hw * Math.sqrt(Math.max(0, 1 - ((zr + tall / 2 - z) / hh) ** 2)) * 0.9;
        for (let yy = y - span + rng.range(0, 0.1); yy < y + span - 0.08;) {
          const long = Math.min(rng.range(0.14, 0.34), y + span - yy);
          const tone = STONE[rng.next() < 0.5 ? 0 : (k + row) % 5].color;
          g(yy, yy + long - 0.025, zr, zr + tall - 0.02, 0.022, paint(new THREE.Color(tone).lerp(new THREE.Color(wall.color), 0.45).multiplyScalar(rng.range(0.88, 1.02)).getHex(), 0.95));
          yy += long;
        }
        zr += tall;
      }
    }
    // Les fenêtres : une par étage, pas toujours à la même place.
    const side = rng.next() < 0.5 ? -1 : 1;
    for (let f = h > 5 ? 1 : 0; f < floors; f++) {
      const y = side * w * 0.2 * (f % 2 ? 1 : -1), z0 = f * 3 + 1, z1 = z0 + 1.3, hw = 0.42;
      if (z1 > h - 0.3) continue;
      g(y - hw - 0.1, y + hw + 0.1, z0 - 0.02, z1 + 0.1, 0.03, trim);
      g(y - hw, y + hw, z0, z1, 0.04, GLASS);
      g(y - 2 * hw - 0.04, y - hw - 0.04, z0, z1, 0.06, shut);
      g(y + hw + 0.04, y + 2 * hw + 0.04, z0, z1, 0.06, shut);
      // Ce que la pluie laisse sous l'appui.
      g(y - hw, y - hw + 0.22, z0 - 1.1, z0 - 0.08, 0.016, age(0.8));
      g(y + hw - 0.2, y + hw, z0 - 0.8, z0 - 0.08, 0.016, age(0.83));
      d.fine = true;
      g(y - 0.025, y + 0.025, z0, z1, 0.05, trim);
      const x = X + e * 0.07;
      d.box(Math.min(X, x), y - hw - 0.14, z0 - 0.1, Math.max(X, x), y + hw + 0.14, z0, trim, '');
      d.fine = false;
    }
    // L'œil du grenier.
    g(-0.28, 0.28, h + 0.2, h + 0.75, 0.03, trim);
    g(-0.2, 0.2, h + 0.27, h + 0.68, 0.04, GLASS);
    // Une souche de cheminée sur le rampant, une descente d'eau à l'angle.
    const yc = -side * w * 0.22, zc = h + w * 0.22 * (1 - Math.abs(yc) / (w / 2));
    d.box(X - e * 0.75 - 0.28, yc - 0.42, zc - 0.7, X - e * 0.75 + 0.28, yc + 0.42, zc + 0.85, wall, 'z', paint(roof, 0.9));
    for (const t of [-0.2, 0.2]) d.cylinder(X - e * 0.75, yc + t, zc + 0.85, zc + 1.15, 0.11, 0.09, 7, paint(0xa8603f, 0.9));
    d.fine = true;
    const xd = X + e * 0.07, yd = -w / 2 + 0.75;
    d.box(Math.min(xd - 0.05, xd + 0.05), yd - 0.05, -1, Math.max(xd - 0.05, xd + 0.05), yd + 0.05, h - 0.1, paint(0x9c6f4e, 0.6, 0.2), 'zZ');
    for (let z = 0.8; z < h - 0.4; z += 1.9) d.box(Math.min(X, xd + e * 0.07), yd - 0.08, z, Math.max(X, xd + e * 0.07), yd + 0.08, z + 0.06, IRON, '');
    d.fine = false;
  }
  // Une lanterne, une descente d'eau.
  d.fine = true;
  d.box(-l / 2 + 0.08, -w / 2 - 0.1, 0, -l / 2 + 0.18, -w / 2, h - 0.2, paint(0x9c6f4e, 0.6, 0.2), 'zZ');
  if (rng.next() < 0.4) {
    d.bar([l / 2 - 0.4, -w / 2, 3.2], [l / 2 - 0.4, -w / 2 - 0.6, 3.35], 0.05, IRON);
    d.box(l / 2 - 0.53, -w / 2 - 0.75, 2.85, l / 2 - 0.27, -w / 2 - 0.49, 3.25, paint(0xf0e6c8, 0.3, 0, 0.12), '', IRON);
  }
  d.fine = false;
  d.world();
}

/** Un mas ou un cabanon : plus bas, plus simple, une treille. */
export function cottage(d: Decor, at: V3, b: Block): void {
  const rng = new Rng(b.seed * 17 + 3);
  const { l, w, h } = b;
  const small = b.kind === 'cabanon';
  const wall = paint(small ? rng.pick([0xe8dcc4, 0xd9c2a0, 0xb9ab92]) : rng.pick(PLASTER), 0.94), shut = paint(rng.pick(SHUTTER), 0.75);
  d.frame(at, b.heading);
  d.box(-l / 2, -w / 2, -4, l / 2, w / 2, h, wall, 'zZ');
  tiles(d, l, w, h, w * 0.24, rng.pick(TILE), wall);
  const bays = small ? 2 : 4, floors = small ? 1 : 2;
  for (const side of [-1, 1]) for (let f = 0; f < floors; f++) for (let k = 0; k < bays; k++) {
    const x = -l / 2 + (l * (k + 0.5)) / bays, y = side * (w / 2 + 0.02), door = side < 0 && f === 0 && k === 0;
    const z0 = door ? 0 : 0.9 + f * 2.7, z1 = door ? 2.1 : z0 + 1.2, hw = 0.45;
    const q = (x0: number, x1: number, out: number, c: Paint): void => {
      const yy = y + side * out;
      d.face(side < 0 ? [[x0, yy, z0], [x1, yy, z0], [x1, yy, z1], [x0, yy, z1]] : [[x1, yy, z0], [x0, yy, z0], [x0, yy, z1], [x1, yy, z1]], c);
    };
    q(x - hw, x + hw, 0, door ? shut : GLASS);
    if (!door) {
      q(x - 2 * hw, x - hw - 0.04, 0.02, shut);
      q(x + hw + 0.04, x + 2 * hw, 0.02, shut);
    }
  }
  // La treille devant la porte.
  d.fine = true;
  const y0 = -w / 2 - 2.6, y1 = -w / 2;
  for (const x of [-l / 2 + 0.2, 0, l / 2 - 0.2]) {
    d.bar([x, y0, -3], [x, y0, 2.4], 0.12, WOOD);
    d.bar([x, y0, 2.4], [x, y1, 2.6], 0.1, WOOD);
  }
  for (let y = y0; y <= y1; y += 0.5) d.bar([-l / 2, y, 2.48], [l / 2, y, 2.48], 0.06, paint(0xb8a67c, 0.9));
  d.fine = false;
  d.face([[-l / 2, y0, 2.5], [l / 2, y0, 2.5], [l / 2, y1 - 0.2, 2.6], [-l / 2, y1 - 0.2, 2.6]], paint(0x5f7a3a, 0.95), { double: true });
  d.world();
}

/** L'église : une nef trapue, un clocher carré et sa cage de fer. */
function chapel(d: Decor, at: V3, b: Block): void {
  d.frame(at, b.heading);
  const { l, w, h } = b;
  const stone = STONE[2], warm = paint(0xd8b98c, 0.93);
  d.box(-l / 2, -w / 2, -5, l / 2, w / 2, h, warm, 'zZ');
  tiles(d, l, w, h, w * 0.26, TILE[0], warm);
  for (const q of [-1, 1]) for (const x of [-l * 0.3, 0, l * 0.3]) d.box(x - 0.4, q > 0 ? w / 2 : -w / 2 - 0.6, -5, x + 0.4, q > 0 ? w / 2 + 0.6 : -w / 2, h * 0.72, stone, 'z');
  // La façade, vers la place (−x) : un portail, un œil-de-bœuf.
  const X = -l / 2 - 0.03;
  d.box(X - 0.25, -1.4, -5, X, 1.4, 3.6, stone, 'z');
  d.face([[X - 0.27, 0.85, 0], [X - 0.27, -0.85, 0], [X - 0.27, -0.85, 2.4], [X - 0.27, 0, 3.1], [X - 0.27, 0.85, 2.4]], paint(0x5d4631, 0.85));
  const ring = Array.from({ length: 12 }, (_, k) => [X - 0.02, 0.8 * Math.cos((k * Math.PI) / 6), 5.6 + 0.8 * Math.sin((k * Math.PI) / 6)]);
  d.face(ring.reverse(), paint(0x33414a, 0.2));
  // Le clocher.
  const tx = -l / 2 + 2.1, ty = w / 2 + 1.6, T = 17;
  d.box(tx - 1.9, ty - 1.9, -5, tx + 1.9, ty + 1.9, T, stone, 'z', STONE[1]);
  d.box(tx - 2.1, ty - 2.1, T, tx + 2.1, ty + 2.1, T + 0.4, STONE[4], '');
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, c = Math.cos(a), s = Math.sin(a);
    const P = (u: number, z: number): number[] => [tx + c * 1.93 - s * u, ty + s * 1.93 + c * u, z];
    d.face([P(-0.7, 12.2), P(0.7, 12.2), P(0.7, 15), P(0, 15.7), P(-0.7, 15)], paint(0x2c2721, 0.9));
    // L'horloge.
    if (k % 2 === 0) d.face(Array.from({ length: 14 }, (_, i) => { const t = (2 * Math.PI * i) / 14; const p = P(0.85 * Math.cos(t), 10.6 + 0.85 * Math.sin(t)); return [p[0] + c * 0.02, p[1] + s * 0.02, p[2]]; }), paint(0xf3ecdc, 0.6));
  }
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4, b2 = a + Math.PI / 4;
    const P = (t: number, r: number, z: number): number[] => [tx + r * Math.cos(t), ty + r * Math.sin(t), z];
    d.bar(P(a, 1.5, T + 0.4), P(a, 1.35, T + 2.6), 0.08, IRON);
    d.bar(P(a, 1.35, T + 2.6), [tx, ty, T + 4.6], 0.07, IRON);
    d.bar(P(a, 1.4, T + 2.4), P(b2, 1.4, T + 2.4), 0.07, IRON);
  }
  d.cylinder(tx, ty, T + 1.2, T + 2.1, 0.62, 0.34, 10, paint(0x7a6a44, 0.4, 0.5));
  d.world();
}

/** Une barque : la coque, un pont, un petit roof ou un mât. */
export function skiff(d: Decor, at: V3, heading: number, seed: number): void {
  const rng = new Rng(seed * 91 + 5);
  const hull = paint(rng.pick([0x3f7fa5, 0xe9e5da, 0xc0483a, 0x4f8a6a, 0xd9a43a, 0x2f4f7a]), 0.6), trim = paint(rng.pick([0xf2eee4, 0xc0483a, 0x2f4f7a, 0xe0b44a]), 0.6), wood = paint(0xb8905e, 0.8);
  const L = rng.range(5, 7.5), W = L * 0.17;
  d.frame(at, heading);
  const N = 7;
  const at2 = (i: number): { x: number; w: number; z: number } => {
    const t = i / (N - 1), u = 2 * t - 1;
    return { x: -L / 2 + L * t, w: W * Math.pow(1 - Math.abs(u) ** 2.4, 0.6) + 0.02, z: 0.55 + 0.35 * u * u };
  };
  for (let i = 0; i + 1 < N; i++) {
    const a = at2(i), b = at2(i + 1);
    for (const q of [-1, 1]) {
      const f = [[a.x, q * a.w * 0.55, -0.3], [b.x, q * b.w * 0.55, -0.3], [b.x, q * b.w, b.z - 0.14], [a.x, q * a.w, a.z - 0.14]];
      const g = [[a.x, q * a.w, a.z - 0.14], [b.x, q * b.w, b.z - 0.14], [b.x, q * b.w * 1.02, b.z], [a.x, q * a.w * 1.02, a.z]];
      d.face(q < 0 ? f : [f[1], f[0], f[3], f[2]], hull);
      d.face(q < 0 ? g : [g[1], g[0], g[3], g[2]], trim);
    }
    d.face([[a.x, -a.w, a.z - 0.16], [b.x, -b.w, b.z - 0.16], [b.x, b.w, b.z - 0.16], [a.x, a.w, a.z - 0.16]], wood);
  }
  if (rng.next() < 0.5) d.box(-0.5, -W * 0.6, 0.4, 0.9, W * 0.6, 1.35, trim, 'z', paint(0xe9e5da, 0.6));
  else d.bar([0.5, 0, 0.4], [0.5, 0, 4.2], 0.09, WOOD);
  d.world();
}

/** La place, le port : ce qui n'est pas une maison. */
function square(d: Decor, map: CornicheMap): void {
  const ground = map.groundModel;
  const P = (s: number, o: number): V3 => {
    const p = map.main.point(s, o);
    return [p[0], p[1], ground.height(p[0], p[1])];
  };
  // La fontaine.
  {
    const p = P(5378, 13);
    d.frame(p, 0);
    const ring = (r: number, z: number): number[][] => Array.from({ length: 10 }, (_, k) => [r * Math.cos((k * Math.PI) / 5), r * Math.sin((k * Math.PI) / 5), z]);
    const o0 = ring(2.2, -1.2), o1 = ring(2.1, 0.75), i1 = ring(1.75, 0.75), i0 = ring(1.75, 0.5);
    for (let k = 0; k < 10; k++) {
      const j = (k + 1) % 10;
      d.face([o0[k], o0[j], o1[j], o1[k]], STONE[1]);
      d.face([o1[k], o1[j], i1[j], i1[k]], STONE[2]);
      d.face([i1[k], i1[j], i0[j], i0[k]], STONE[3]);
    }
    d.face(i0, paint(0x4f8f96, 0.08));
    d.cylinder(0, 0, 0.3, 2.2, 0.36, 0.26, 8, STONE[0]);
    d.cylinder(0, 0, 2.2, 2.5, 0.5, 0.5, 8, STONE[2]);
    d.cylinder(0, 0, 2.5, 3.0, 0.22, 0.05, 8, STONE[4]);
  }
  // La terrasse du café : tables, chaises, parasols.
  const rng = new Rng(5);
  for (let k = 0; k < 9; k++) {
    const p = P(5357 + (k % 3) * 4.2 + rng.range(-0.4, 0.4), 6.6 + Math.floor(k / 3) * 3.1 + rng.range(-0.3, 0.3));
    d.frame(p, rng.next() * 6);
    if (k % 2 === 0) {
      d.bar([0, 0, 0], [0, 0, 2.5], 0.06, IRON);
      const c = [0xe9e1cf, 0xc9553f, 0x3f7f9a][k % 3];
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4, b = a + Math.PI / 4;
        d.face([[0, 0, 2.65], [1.5 * Math.cos(a), 1.5 * Math.sin(a), 2.1], [1.5 * Math.cos(b), 1.5 * Math.sin(b), 2.1]], paint(i % 2 ? c : 0xf2ecdf, 0.9), { double: true });
      }
    }
    d.fine = true;
    d.cylinder(0, 0, 0.68, 0.72, 0.42, 0.42, 10, paint(0xd9d5ca, 0.5));
    for (let i = 0; i < 3; i++) {
      const a = i * 2.1, x = 0.75 * Math.cos(a), y = 0.75 * Math.sin(a);
      d.box(x - 0.2, y - 0.2, 0.42, x + 0.2, y + 0.2, 0.46, paint([0x3f7f9a, 0xc9b23f, 0x5f7f5a][i], 0.7), '');
      d.box(x - 0.2, y + 0.16, 0.46, x + 0.2, y + 0.2, 0.88, paint([0x3f7f9a, 0xc9b23f, 0x5f7f5a][i], 0.7), '');
      for (const [u, w] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) d.box(x + u - 0.015, y + w - 0.015, 0, x + u + 0.015, y + w + 0.015, 0.42, IRON, 'zZ');
    }
    d.fine = false;
  }
  d.world();
  // Le port : un quai bas, des cabanons de pêcheurs, des barques, une jetée et son feu.
  const Q = (s: number, o: number, z: number): V3 => {
    const p = map.main.point(s, o);
    return [p[0], p[1], z];
  };
  const quay = Array.from({ length: 26 }, (_, k) => Q(5232 + k * 7, -39 - 6 * Math.sin((k / 25) * Math.PI), 0));
  d.sweep(quay, [[-9, -6], [-9, 1.25], [9, 1.3], [11, 3.5]], (_, k) => (k === 1 ? paint(0xbfb29a, 0.95) : STONE[3]), {});
  d.fine = true;
  for (let k = 1; k < 25; k += 2) {
    const [x, y] = quay[k];
    d.frame([x, y, 1.25]);
    d.cylinder(0, 0, 0, 0.45, 0.14, 0.2, 7, IRON);
  }
  d.fine = false;
  for (let k = 0; k < 13; k++) {
    const s = 5238 + k * 13.2, i = Math.min(24, Math.round((s - 5232) / 7));
    const h = Math.atan2(quay[i + 1][1] - quay[i][1], quay[i + 1][0] - quay[i][0]);
    const p = Q(s, -39 - 6 * Math.sin(((s - 5232) / 175) * Math.PI) - 12.5 - 1.5 * hash2(k, 1, 7), 0);
    skiff(d, p, h + Math.PI / 2 + 0.25 * (hash2(k, 2, 7) - 0.5), k + 1);
  }
  for (let k = 0; k < 8; k++) skiff(d, Q(5222 + 26 * k + 9 * hash2(k, 3, 7), -84 - 34 * hash2(k, 4, 7), 0), 0.5 + 0.7 * hash2(k, 5, 7), 40 + k);
  for (let k = 0; k < 6; k++) {
    const s = 5250 + k * 24, i = Math.min(24, Math.round((s - 5232) / 7));
    const h = Math.atan2(quay[i + 1][1] - quay[i][1], quay[i + 1][0] - quay[i][0]);
    cottage(d, Q(s, -33.5 - 6 * Math.sin(((s - 5232) / 175) * Math.PI), 1.3), { kind: 'cabanon', x: 0, y: 0, heading: h, l: 6, w: 4.6, h: 2.8, seed: 70 + k });
  }
  // La jetée.
  const jetty: V3[] = [Q(5424, -56, 0), Q(5428, -84, 0), Q(5420, -106, 0), Q(5400, -122, 0), Q(5376, -131, 0), Q(5352, -135, 0)];
  const fineJetty: V3[] = [];
  for (let k = 0; k + 1 < jetty.length; k++) for (let i = 0; i < 4; i++) fineJetty.push([0, 1].map((j) => jetty[k][j] + ((jetty[k + 1][j] - jetty[k][j]) * i) / 4).concat(0) as V3);
  fineJetty.push(jetty[jetty.length - 1]);
  d.sweep(fineJetty, [[-5.2, -7], [-2.6, 1.6], [-2.6, 2.5], [-2.0, 2.5], [-2.0, 1.7], [2.4, 1.7], [4.4, -7]], (i, k) => STONE[(i * 3 + k) % 5]);
  {
    const e = jetty[jetty.length - 1];
    d.frame([e[0], e[1], 0], 0);
    d.cylinder(0, 0, -7, 1.9, 5.4, 3.4, 12, STONE[3]);
    d.cylinder(0, 0, 1.9, 7.4, 0.95, 0.75, 12, paint(0xf2efe6, 0.6));
    d.cylinder(0, 0, 4.2, 5.4, 0.9, 0.85, 12, paint(0x2f7a4f, 0.6));
    d.cylinder(0, 0, 7.4, 7.6, 1.15, 1.15, 12, paint(0xf2efe6, 0.6));
    d.cylinder(0, 0, 7.6, 8.5, 0.5, 0.5, 8, paint(0x5f9f7a, 0.2, 0, 0.1));
    d.cylinder(0, 0, 8.5, 9.0, 0.7, 0.05, 8, paint(0x2f7a4f, 0.6));
    d.world();
  }
}

export function village(d: Decor, map: CornicheMap): void {
  const ground = map.groundModel;
  let shop = 0;
  for (const b of map.blocks) {
    const at: V3 = [b.x, b.y, ground.height(b.x, b.y)];
    if (b.kind === 'front') {
      // Le seuil est au niveau du trottoir, pas du terrain derrière.
      const c = Math.cos(b.heading), n = Math.sin(b.heading), y = -b.w / 2 - 0.4;
      at[2] = ground.height(b.x - n * y, b.y + c * y);
      const named = b.seed % 3 === 1 && shop < SHOPS.length;
      townhouse(d, at, b, { shop: named ? SHOPS[shop++] : undefined });
    } else if (b.kind === 'house') townhouse(d, at, b, { sink: 4.5 });
    else if (b.kind === 'church') chapel(d, at, b);
    else cottage(d, at, b);
  }
  square(d, map);
}
