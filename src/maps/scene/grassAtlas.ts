// Les touffes d'herbe, dessinées par le code. Une touffe n'a pas de couleur à elle : l'atlas dit ce qui varie autour de la couleur du sol (clarté,
// nuance, pétales), de moyenne nulle. Un brin qui sort de terre a donc la teinte de ce qui l'entoure.
import * as THREE from 'three';
import { Rng, clamp, mix } from '../kit/num.ts';
import { CELL, atlasData, foliageAtlas } from './foliage.ts';
import { cutoutTexture } from './textures.ts';

/** Une case : large et haute de tant de pixels ; une touffe y tient d'un bord à l'autre, le pied en bas. */
const W = 256, H = 128, COLUMNS = 4, ROWS = 3, SUPER = 2;
/** Les niveaux réduits s'arrêtent avant que les cases ne se mêlent. */
const LEVELS = 5;

interface Look {
  /** La couleur propre (sRVB), et la part de la couleur du sol que la touffe adulte garde. */
  own: readonly [number, number, number];
  keep: number;
}
/** Les sortes dessinées ici ; le buisson est recopié de l'atlas des feuillages, une autre case se dessine comme l'herbe. */
const LOOKS: ReadonlyMap<number, Look> = new Map([
  [CELL.grass, { own: [96, 118, 54], keep: 0.92 }],
  [CELL.tall, { own: [138, 140, 78], keep: 0.72 }],
  [CELL.flowers, { own: [104, 124, 60], keep: 0.9 }],
  [CELL.fern, { own: [88, 116, 50], keep: 0.3 }],
  [CELL.reed, { own: [132, 136, 80], keep: 0.45 }],
  [CELL.heather, { own: [120, 110, 88], keep: 0.35 }],
  [CELL.dead, { own: [158, 146, 98], keep: 0.4 }],
]);
/** La place d'une sorte dans l'atlas. */
export const GRASS_SLOT = [CELL.grass, CELL.tall, CELL.flowers, CELL.fern, CELL.reed, CELL.heather, CELL.dead] as const;
/** Le gazon du tapis : une case à lui, sans bosse. */
export const LAWN = -1;
export const GRASS_GRID: readonly [number, number] = [COLUMNS, ROWS];
/** La marge d'une case, en part de sa largeur et de sa hauteur. */
export const GRASS_MARGIN: readonly [number, number] = [0.5 / W, 0.5 / H];
export const GRASS_CUT = 0.42;

class Sheet {
  readonly w = W * SUPER;
  readonly h = H * SUPER;
  /** Clarté (1 : celle du sol), nuance (−1 vert, 1 jaune), pétale (0 : aucun), couverture. */
  readonly lum = new Float32Array(this.w * this.h);
  readonly hue = new Float32Array(this.w * this.h);
  readonly petal = new Float32Array(this.w * this.h);
  readonly full = new Uint8Array(this.w * this.h);
  dot(x: number, y: number, r: number, lum: number, hue: number, petal = 0): void {
    const x0 = Math.max(0, Math.ceil(x - r)), x1 = Math.min(this.w - 1, Math.floor(x + r)), y0 = Math.max(0, Math.ceil(y - r)), y1 = Math.min(this.h - 1, Math.floor(y + r));
    for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
      if ((i - x) ** 2 + (j - y) ** 2 > r * r + 0.2) continue;
      const o = j * this.w + i;
      this.lum[o] = lum;
      this.hue[o] = hue;
      this.petal[o] = petal;
      this.full[o] = 1;
    }
  }
  /** Un brin : du pied, de telle hauteur (part de la case), penché, effilé. Rend sa pointe. */
  blade(x: number, height: number, lean: number, width: number, lum: number, hue: number, foot = 0.5, tip = 1.18): [number, number] {
    const n = Math.ceil(height * this.h * 1.3);
    let px = x, py = this.h;
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      px = x + lean * height * this.h * 0.8 * t * t;
      py = this.h - height * this.h * t * (1 - 0.14 * Math.abs(lean) * t);
      this.dot(px, py, Math.max(0.5, width * (1 - 0.85 * t * t)), lum * mix(foot, tip, t ** 0.75), hue * (0.4 + 0.6 * t));
    }
    return [px, py];
  }
}

/** La hauteur du bord d'une touffe : elle retombe aux deux bouts, sans mur. */
const skirt = (u: number): number => clamp(3.4 * Math.min(u, 1 - u) + 0.22, 0, 1) ** 0.6;

function draw(cell: number, rng: Rng): Sheet {
  const s = new Sheet(), w = s.w;
  const at = (): number => rng.range(0.07, 0.93);
  const hue = (): number => rng.range(-0.5, 0.7);
  /** Un tapis de brins, du fond sombre vers l'avant clair. */
  const turf = (count: number, low: number, high: number, width: number, lean = 0.5): void => {
    for (let i = 0; i < count; i++) {
      const u = at(), f = i / count;
      s.blade(u * w, skirt(u) * mix(high, low, f * 0.7 + 0.3 * rng.next()) * rng.range(0.75, 1), rng.range(-lean, lean) + (u - 0.5) * 0.3, width * rng.range(0.8, 1.25), 0.72 + 0.42 * f + rng.range(-0.2, 0.2), hue(), 0.42, 1.25);
    }
  };
  if (cell === LAWN) {
    for (let i = 0; i < 105; i++) {
      const f = i / 105;
      s.blade(rng.range(0.03, 0.97) * w, mix(0.95, 0.5, f) * rng.range(0.55, 1), rng.range(-0.5, 0.5), 2.7 * rng.range(0.8, 1.2), 0.76 + 0.4 * f + rng.range(-0.2, 0.2), hue(), 0.5, 1.22);
    }
  } else if (cell === CELL.grass) turf(150, 0.42, 1, 3);
  else if (cell === CELL.tall) {
    for (let i = 0; i < 120; i++) {
      const u = at(), f = i / 120;
      const [x, y] = s.blade(u * w, skirt(u) * rng.range(0.55, 0.96), rng.range(-0.32, 0.32) + (u - 0.5) * 0.25, 1.9, 0.92 + 0.14 * f + rng.range(-0.08, 0.08), rng.range(0, 0.9), 0.5, 1.1);
      // L'épi.
      if (rng.next() < 0.6) for (let k = 0; k < 9; k++) s.dot(x + rng.range(-2.4, 2.4), y + k * 2.4 - 3, 1.9, rng.range(1.02, 1.28), 0.95);
    }
    turf(110, 0.3, 0.62, 2.6, 0.45);
  } else if (cell === CELL.flowers) {
    turf(130, 0.35, 0.8, 2.6);
    for (let i = 0; i < 26; i++) {
      const u = at();
      const [x, y] = s.blade(u * w, skirt(u) * rng.range(0.5, 0.95), rng.range(-0.3, 0.3), 1.5, 1, 0.2);
      const c = rng.next(), petal = c < 0.5 ? 0.5 : c < 0.8 ? 0.75 : 1;
      for (let k = 0; k < 6; k++) s.dot(x + 4.6 * Math.cos(k * 1.05), y + 3.6 * Math.sin(k * 1.05), 3.1, 1.2, 0, petal);
    }
  } else if (cell === CELL.fern) {
    for (let k = 0; k < 17; k++) {
      const a = -Math.PI / 2 + (k - 8) * 0.17 + rng.range(-0.08, 0.08), l = s.h * rng.range(0.8, 1.15), f = k % 2 ? 1 : 0.8;
      for (let i = 0; i < 46; i++) {
        const t = i / 46;
        const x = w / 2 + (k - 8) * 5 + Math.cos(a) * l * t * 1.25, y = s.h - 2 + Math.sin(a) * l * t * (1 - 0.35 * t);
        for (const side of [1, -1]) for (let q = 0; q < 12; q++) {
          const b = a + side * 1.15, e = (q / 12) * (30 * (1 - t) ** 0.8 + 4);
          s.dot(x + Math.cos(b) * e, y + Math.sin(b) * e, 1.9 * (1 - q / 16), f * (0.72 + 0.42 * t + 0.06 * side), rng.range(-0.3, 0.3));
        }
      }
    }
  } else if (cell === CELL.reed) {
    for (let i = 0; i < 80; i++) {
      const u = at();
      s.blade(u * w, skirt(u) * rng.range(0.65, 1), rng.range(-0.25, 0.25), 3, 0.85 + 0.3 * (i / 80), rng.range(0, 0.7));
    }
  } else if (cell === CELL.heather) {
    turf(150, 0.3, 0.75, 2.2, 0.8);
    for (let i = 0; i < 150; i++) {
      const u = at(), [x, y] = s.blade(u * w, skirt(u) * rng.range(0.4, 0.9), rng.range(-0.6, 0.6), 1.6, 0.9, 0.2);
      for (let k = 0; k < 6; k++) s.dot(x + rng.range(-2, 2), y + 3 * k, 1.9, rng.range(0.9, 1.2), 0.3, rng.next() < 0.5 ? 0.9 : 0);
    }
  } else if (cell === CELL.dead) {
    for (let i = 0; i < 130; i++) {
      const u = at();
      s.blade(u * w, skirt(u) * rng.range(0.3, 0.9), rng.range(-0.9, 0.9), 1.7, 0.85 + 0.3 * (i / 130), rng.range(0.2, 1));
    }
  } else copy(cell, s);
  return s;
}

/** Une case des feuillages, ramenée à ce qui varie. */
function copy(cell: number, s: Sheet): void {
  foliageAtlas();
  const size = 1024, tile = 256, ox = (cell % 4) * tile, oy = Math.floor(cell / 4) * tile;
  let mean = 0, n = 0;
  const lumAt = (o: number): number => 0.3 * atlasData![o] + 0.59 * atlasData![o + 1] + 0.11 * atlasData![o + 2];
  for (let y = 0; y < tile; y++) for (let x = 0; x < tile; x++) {
    const o = 4 * ((oy + y) * size + ox + x);
    if (atlasData![o + 3] < 128) continue;
    mean += lumAt(o);
    n++;
  }
  mean /= Math.max(1, n);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
    const o = 4 * ((oy + Math.floor((y * tile) / s.h)) * size + ox + Math.floor((x * tile) / s.w));
    if (atlasData![o + 3] < 128) continue;
    const q = y * s.w + x;
    s.full[q] = 1;
    s.lum[q] = lumAt(o) / mean;
  }
}

export interface GrassAtlas {
  texture: THREE.DataTexture;
  /** La place d'une case (`CELL`), et sa couleur propre (linéaire) avec la part gardée du sol. */
  slot(cell: number): number;
  own: THREE.Vector4[];
}

let cached: GrassAtlas | null = null;
/** L'atlas ; partagé entre les cartes, jamais libéré (2 Mo). */
export function grassAtlas(): GrassAtlas {
  if (cached) return cached;
  const size = [W * COLUMNS, H * ROWS];
  const data = new Uint8Array(4 * size[0] * size[1]);
  const rng = new Rng(977);
  const own: THREE.Vector4[] = [];
  const slots = new Map<number, number>();
  const color = new THREE.Color();
  // Les sortes dessinées, puis les autres cases, dans l'ordre où elles tiennent.
  const cells: number[] = [...GRASS_SLOT, LAWN, CELL.bush];
  cells.forEach((cell, k) => {
    slots.set(cell, k);
    const s = draw(cell, rng);
    // De moyenne 1 : au loin, où la touffe n'est plus qu'une tache, elle a la couleur du sol.
    let sum = 0, n = 0, hue = 0;
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const o = y * s.w + x;
      if (!s.full[o] || s.petal[o] > 0) continue;
      sum += s.lum[o];
      hue += s.hue[o];
      n++;
    }
    const gain = n / Math.max(1e-6, sum), shift = hue / Math.max(1, n);
    const ox = (k % COLUMNS) * W, oy = Math.floor(k / COLUMNS) * H;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      let lum = 0, hu = 0, petal = 0, c = 0;
      for (let j = 0; j < SUPER; j++) for (let i = 0; i < SUPER; i++) {
        const o = (y * SUPER + j) * s.w + x * SUPER + i;
        if (!s.full[o]) continue;
        lum += s.lum[o];
        hu += s.hue[o];
        petal = Math.max(petal, s.petal[o]);
        c++;
      }
      const o = 4 * ((oy + y) * size[0] + ox + x);
      const f = c ? 1 / c : 0;
      data[o] = c ? clamp(Math.round(127.5 * lum * f * gain), 0, 255) : 127;
      data[o + 1] = c ? clamp(Math.round(127.5 + 127.5 * (hu * f - shift)), 0, 255) : 127;
      data[o + 2] = Math.round(255 * petal);
      data[o + 3] = Math.round((255 * c) / (SUPER * SUPER));
    }
    const look = LOOKS.get(cell) ?? { own: [100, 120, 56], keep: 0.5 };
    color.setRGB(look.own[0] / 255, look.own[1] / 255, look.own[2] / 255, THREE.SRGBColorSpace);
    own.push(new THREE.Vector4(color.r, color.g, color.b, look.keep));
  });
  const texture = cutoutTexture(data, size[0], size[1], GRASS_CUT, LEVELS);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return (cached = { texture, own, slot: (cell) => slots.get(cell) ?? 0 });
}
