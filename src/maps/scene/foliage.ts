// Les feuillages : un atlas dessiné par le code (touffes de feuilles, rameaux, écorces, herbes), les essences montées à partir de lui en deux
// finesses, et leur image de loin, peinte depuis le même arbre par un petit tracé logiciel. Aucune image n'est chargée.
import * as THREE from 'three';
import { Rng, clamp, mix } from '../kit/num.ts';
import { TileNoise, cutoutTexture } from './textures.ts';

// ── L'atlas ──
const TILE = 256, GRID = 4, SIZE = TILE * GRID;
export const CELL = { broad: 0, broadB: 1, small: 2, spruce: 3, larch: 4, pine: 5, bush: 6, bark: 7, birch: 8, grass: 9, tall: 10, flowers: 11, fern: 12, reed: 13, heather: 14, dead: 15 } as const;

class Painter {
  readonly data: Uint8Array;
  private readonly ox: number;
  private readonly oy: number;
  constructor(data: Uint8Array, cell: number) {
    this.data = data;
    this.ox = (cell % GRID) * TILE;
    this.oy = Math.floor(cell / GRID) * TILE;
  }
  put(x: number, y: number, r: number, g: number, b: number, a: number): void {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 2 || iy < 2 || ix >= TILE - 2 || iy >= TILE - 2) return;
    const o = 4 * ((this.oy + iy) * SIZE + this.ox + ix);
    const d = this.data, k = a / 255;
    if (d[o + 3] === 0) {
      d[o] = r;
      d[o + 1] = g;
      d[o + 2] = b;
    } else {
      d[o] += (r - d[o]) * k;
      d[o + 1] += (g - d[o + 1]) * k;
      d[o + 2] += (b - d[o + 2]) * k;
    }
    d[o + 3] = Math.max(d[o + 3], a);
  }
  /** Une feuille : une amande de longueur l, large de w, vers l'angle a ; la moitié éclairée. */
  leaf(x: number, y: number, a: number, l: number, w: number, c: readonly [number, number, number], lit: number): void {
    const ca = Math.cos(a), sa = Math.sin(a);
    const n = Math.ceil(l * 1.5), m = Math.ceil(w * 1.6) + 1;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const half = w * Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.92 + 0.04)), 0.8);
      for (let j = -m; j <= m; j++) {
        const v = j / m;
        const k = (v > 0 ? 1.08 : 0.92) * lit * (0.92 + 0.16 * t) * (Math.abs(v) < 0.1 ? 1.1 : 1);
        this.put(x + ca * t * l - sa * v * half, y + sa * t * l + ca * v * half, clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255), 255);
      }
    }
  }
  line(x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, c: readonly [number, number, number]): void {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.6);
    for (let i = 0; i <= n; i++) {
      const t = i / n, w = mix(w0, w1, t);
      const x = mix(x0, x1, t), y = mix(y0, y1, t);
      for (let j = -w; j <= w; j += 0.6) for (let k = -w; k <= w; k += 0.6) if (j * j + k * k <= w * w + 0.3) this.put(x + j, y + k, c[0], c[1], c[2], 255);
    }
  }
}

type C3 = readonly [number, number, number];
const vary = (c: C3, rng: Rng, v: number): [number, number, number] => {
  const k = 1 + rng.range(-v, v), h = rng.range(-v, v) * 0.5;
  return [clamp(c[0] * (k + h), 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * (k - h), 0, 255)];
};

let atlasCache: THREE.DataTexture | null = null;
export let atlasData: Uint8Array | null = null;
export function foliageAtlas(): THREE.DataTexture {
  if (atlasCache) return atlasCache;
  const data = new Uint8Array(4 * SIZE * SIZE);
  const rng = new Rng(4242);
  const P = (cell: number): Painter => new Painter(data, cell);
  // Une touffe ronde : des feuilles du fond sombre vers l'avant clair.
  const clump = (cell: number, count: number, len: number, wid: number, c: C3, spread = 0.43, hole = 0): void => {
    const p = P(cell);
    for (let i = 0; i < 9; i++) {
      const a = rng.next() * 6.283;
      p.line(128, 128, 128 + Math.cos(a) * 86, 128 + Math.sin(a) * 86, 1.8, 0.8, [70, 58, 42]);
    }
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const r = Math.sqrt(rng.next()) * TILE * spread, a = rng.next() * 6.283;
      if (hole > 0 && rng.next() < hole * (r / (TILE * spread))) continue;
      const lit = 0.58 + 0.5 * t;
      p.leaf(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, a + rng.range(-1.1, 1.1), len * rng.range(0.7, 1.2), wid * rng.range(0.8, 1.15), vary(c, rng, 0.12), lit);
    }
  };
  clump(CELL.broad, 330, 25, 7.5, [98, 124, 52]);
  clump(CELL.broadB, 210, 27, 8, [104, 132, 56], 0.44, 0.35);
  clump(CELL.small, 520, 15, 5, [118, 142, 66], 0.44, 0.2);
  clump(CELL.bush, 420, 18, 6, [92, 114, 54], 0.45, 0.15);
  // Les rameaux de conifères, pointe à droite : un axe, des ramilles, des aiguilles.
  const branch = (cell: number, c: C3, o: { droop: number; needles: number; len: number; spread: number; twigs: number }): void => {
    const p = P(cell);
    const axis = (t: number): [number, number] => [8 + 240 * t, 96 + o.droop * t * t * 84];
    for (let i = 0; i < 30; i++) {
      const [x, y] = axis(i / 30), [u, v] = axis((i + 1) / 30);
      p.line(x, y, u, v, 2.6 * (1 - i / 30) + 0.8, 2.6 * (1 - (i + 1) / 30) + 0.8, [74, 58, 44]);
    }
    for (let k = 0; k < o.twigs; k++) {
      const t = 0.04 + (0.95 * k) / o.twigs + rng.range(-0.01, 0.01);
      const [x, y] = axis(t);
      const side = k % 2 === 0 ? 1 : -1;
      const l = o.spread * Math.sin(Math.PI * Math.min(0.97, 0.2 + 0.72 * t)) * rng.range(0.8, 1.15);
      const a = side * rng.range(0.75, 1.05) + (side > 0 ? 0.18 : 0.1);
      const ex = x + Math.cos(a) * l, ey = y + Math.sin(a) * l + (side > 0 ? 0.12 * l : 0.2 * l);
      p.line(x, y, ex, ey, 1.2, 0.6, [80, 66, 48]);
      for (let i = 0; i < o.needles; i++) {
        const f = rng.next();
        const nx = mix(x, ex, f), ny = mix(y, ey, f);
        const na = a + (rng.next() < 0.5 ? 1 : -1) * rng.range(0.3, 0.95);
        const lit = 0.62 + 0.5 * rng.next();
        p.leaf(nx, ny, na, o.len * rng.range(0.7, 1.2), 1.5, vary(c, rng, 0.14), lit);
      }
    }
  };
  branch(CELL.spruce, [66, 92, 58], { droop: 0.55, needles: 34, len: 14, spread: 92, twigs: 44 });
  branch(CELL.larch, [128, 132, 58], { droop: 0.35, needles: 22, len: 13, spread: 88, twigs: 32 });
  // Le pin : des touffes d'aiguilles.
  clump(CELL.pine, 900, 24, 1.7, [82, 104, 62], 0.43, 0.15);
  // Les écorces, pleines : une texture qui se répète en hauteur.
  for (const [cell, base, dark] of [[CELL.bark, [104, 90, 74], [52, 44, 36]], [CELL.birch, [206, 202, 192], [64, 58, 54]]] as [number, C3, C3][]) {
    const ox = (cell % GRID) * TILE, oy = Math.floor(cell / GRID) * TILE;
    const n = new TileNoise(cell === CELL.bark ? 24 : 12, 9), f = new TileNoise(64, 10);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const o = 4 * ((oy + y) * SIZE + ox + x);
      const ridge = cell === CELL.bark ? Math.abs(n.at((x * 24) / TILE, (y * 4) / TILE)) : clamp(1.4 * Math.abs(n.at((x * 2) / TILE, (y * 12) / TILE)) - 0.1, 0, 1);
      const t = clamp((cell === CELL.bark ? 0.25 + 1.2 * ridge : 0.35 + 1.4 * ridge) + 0.25 * f.at((x * 64) / TILE, (y * 64) / TILE), 0, 1);
      for (let k = 0; k < 3; k++) data[o + k] = mix(dark[k], base[k], t);
      data[o + 3] = 255;
    }
  }
  // Les herbes : des brins qui partent du bas.
  const blades = (cell: number, count: number, h0: number, h1: number, w: number, c: C3, tip: C3, extra?: (p: Painter, x: number, y: number) => void): void => {
    const p = P(cell);
    for (let i = 0; i < count; i++) {
      const x0 = rng.range(52, 204), h = rng.range(h0, h1), lean = rng.range(-0.55, 0.55) + (x0 - 128) / 260;
      const col = vary(c, rng, 0.16), lit = 0.65 + 0.5 * (i / count);
      let px = x0, py = 250;
      const n = Math.ceil(h);
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const x = x0 + lean * h * 0.55 * t * t, y = 250 - h * t * (1 - 0.12 * Math.abs(lean) * t);
        const ww = w * (1 - t * 0.9) + 0.5;
        for (let j = -ww; j <= ww; j += 0.6) p.put(x + j, y, clamp(mix(col[0] * 0.55, mix(col[0], tip[0], t), 0.25 + 0.75 * t) * lit, 0, 255), clamp(mix(col[1] * 0.55, mix(col[1], tip[1], t), 0.25 + 0.75 * t) * lit, 0, 255), clamp(mix(col[2] * 0.55, mix(col[2], tip[2], t), 0.25 + 0.75 * t) * lit, 0, 255), 255);
        px = x;
        py = y;
      }
      extra?.(p, px, py);
    }
  };
  blades(CELL.grass, 120, 70, 170, 3.2, [104, 132, 56], [150, 160, 84]);
  blades(CELL.tall, 90, 120, 236, 2.4, [108, 130, 62], [158, 160, 92], (p, x, y) => {
    for (let i = 0; i < 8; i++) p.leaf(x + rng.range(-2, 2), y + i * 3.5, -1.57 + rng.range(-0.6, 0.6), 8, 1.7, vary([168, 156, 96], rng, 0.12), 1);
  });
  blades(CELL.flowers, 70, 80, 190, 2.4, [100, 128, 56], [130, 150, 74], (p, x, y) => {
    if (rng.next() < 0.5) return;
    const c: C3 = rng.next() < 0.5 ? [240, 236, 226] : rng.next() < 0.6 ? [236, 200, 60] : [196, 90, 120];
    for (let i = 0; i < 7; i++) p.leaf(x, y, (i * 6.283) / 7, 7, 2.6, c, 1);
  });
  blades(CELL.reed, 60, 150, 244, 3, [120, 134, 70], [176, 166, 104]);
  blades(CELL.heather, 130, 60, 130, 2, [88, 96, 58], [130, 98, 128]);
  blades(CELL.dead, 70, 60, 150, 1.8, [150, 138, 92], [190, 176, 122]);
  {
    const p = P(CELL.fern);
    for (let k = 0; k < 9; k++) {
      const a = -1.57 + (k - 4) * 0.27 + rng.range(-0.08, 0.08), l = rng.range(150, 215);
      for (let i = 0; i < 34; i++) {
        const t = i / 34;
        const x = 128 + Math.cos(a) * l * t, y = 248 + Math.sin(a) * l * t + 46 * t * t * Math.abs(Math.cos(a) + 0.2);
        for (const s of [1, -1]) p.leaf(x, y, a + s * 1.1, 26 * (1 - t) + 4, 2.6, vary([92, 122, 52], rng, 0.1), 0.7 + 0.4 * t);
      }
    }
  }
  atlasData = data;
  atlasCache = cutoutTexture(data, SIZE, SIZE, 0.5);
  atlasCache.wrapS = atlasCache.wrapT = THREE.ClampToEdgeWrapping;
  return atlasCache;
}

/** Le coin d'une case de l'atlas, en uv : [u0, v0, u1, v1] ; v1 est le bas de l'image (les textures de données ne sont pas retournées). */
export const cellUv = (cell: number): [number, number, number, number] => {
  const m = 1.5 / SIZE;
  const x = (cell % GRID) / GRID, y = Math.floor(cell / GRID) / GRID;
  return [x + m, y + m, x + 1 / GRID - m, y + 1 / GRID - m];
};

// ── La géométrie d'un arbre ──
export class PlantSoup {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  /** Teinte (occlusion, jeune pousse), et la prise au vent. */
  col: number[] = [];
  /** Où chaque point se rétracte (le milieu de son panneau, l'axe de sa branche), et son tour (0 à 1). */
  card4: number[] = [];
  idx: number[] = [];
  private turn = 0;
  vertex(p: readonly number[], n: readonly number[], u: number, v: number, shade: number, sway: number): number {
    const at = this.pos.length / 3;
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.col.push(shade, shade, shade, sway);
    this.card4.push(p[0], p[1], p[2], 0);
    return at;
  }
  /** Un point d'un tube, autour de son axe. */
  private ring(axis: readonly number[], ...v: Parameters<PlantSoup['vertex']>): number {
    const at = this.vertex(...v);
    this.card4.splice(4 * at, 4, axis[0], axis[1], axis[2], 0);
    return at;
  }
  /** Un panneau : centre, deux demi-axes, la case, la normale de ses coins. */
  card(c: readonly number[], ax: readonly number[], ay: readonly number[], cell: number, normal: (p: readonly number[]) => readonly number[], shade: (p: readonly number[]) => number, sway: number): void {
    const [u0, v0, u1, v1] = cellUv(cell);
    const P = (s: number, t: number): number[] => [c[0] + s * ax[0] + t * ay[0], c[1] + s * ax[1] + t * ay[1], c[2] + s * ax[2] + t * ay[2]];
    const q = [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)];
    const t = [[u0, v1], [u1, v1], [u1, v0], [u0, v0]];
    const i = q.map((p, k) => this.vertex(p, normal(p), t[k][0], t[k][1], shade(p), sway));
    // Le nombre d'or : des tours répartis, jamais deux voisins ensemble.
    const turn = (this.turn = (this.turn + 0.6180339887) % 1);
    for (const v of i) this.card4.splice(4 * v, 4, c[0], c[1], c[2], turn);
    this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  }
  /** Un tronc ou une branche : un tube effilé. */
  tube(path: readonly (readonly number[])[], radii: readonly number[], sides: number, cell: number, shade = 1, repeat = 1): void {
    const [u0, v0, u1, v1] = cellUv(cell);
    const rows: number[][] = [];
    path.forEach((p, k) => {
      const a = path[Math.max(0, k - 1)], b = path[Math.min(path.length - 1, k + 1)];
      const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const l = Math.hypot(...d) || 1;
      let ux = -d[1] / l, uy = d[0] / l, uz = 0;
      let m = Math.hypot(ux, uy);
      if (m < 0.05) {
        ux = 1;
        uy = 0;
        m = 1;
      }
      ux /= m;
      uy /= m;
      const vx = (d[1] * uz - d[2] * uy) / l, vy = (d[2] * ux - d[0] * uz) / l, vz = (d[0] * uy - d[1] * ux) / l;
      const row: number[] = [];
      for (let s = 0; s <= sides; s++) {
        const t = (2 * Math.PI * s) / sides, c = Math.cos(t), e = Math.sin(t);
        const n = [ux * c + vx * e, uy * c + vy * e, uz * c + vz * e];
        row.push(this.ring(p, [p[0] + n[0] * radii[k], p[1] + n[1] * radii[k], p[2] + n[2] * radii[k]], n, mix(u0, u1, s / sides), mix(v1, v0, ((k / (path.length - 1)) * repeat) % 1.0001), shade * (k === 0 ? 0.72 : 1), 0));
      }
      rows.push(row);
    });
    for (let k = 0; k + 1 < rows.length; k++) for (let s = 0; s < sides; s++) this.idx.push(rows[k][s], rows[k][s + 1], rows[k + 1][s + 1], rows[k][s], rows[k + 1][s + 1], rows[k + 1][s]);
  }
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setAttribute('aCard', new THREE.BufferAttribute(new Float32Array(this.card4), 4));
    g.setAttribute('aShade', new THREE.BufferAttribute(Uint8Array.from(this.col, (v) => Math.round(255 * clamp(v, 0, 1))), 4, true));
    g.setIndex(this.idx);
    return g;
  }
  get triangles(): number {
    return this.idx.length / 3;
  }
}

export type Species = 'oak' | 'ash' | 'poplar' | 'birch' | 'spruce' | 'larch' | 'pine' | 'bush' | 'young' | 'parasol' | 'cypress' | 'maritime' | 'holm';

interface Shape {
  height: number;
  /** Rayon de la couronne, hauteur de son bas, demi-hauteur. */
  crown: [number, number, number];
  cell: number;
  cell2: number;
  bark: number;
  trunk: number;
  cards: [number, number];
  card: [number, number];
  conifer?: boolean;
  tint: readonly [number, number, number];
  /** Ce que vaut l'image de loin face à l'arbre moyen, mesuré à l'écran à leur passage : l'arbre moyen s'y ramène en s'éloignant. */
  image: number;
  /** Un fût nu sous la couronne : son image de loin le garde, même quand il passe sous le pixel. Sans lui, la couronne flotterait. */
  bare?: boolean;
}

export const SPECIES: Record<Species, Shape> = {
  oak: { height: 13, crown: [5.4, 3.2, 4.8], cell: CELL.broad, cell2: CELL.broadB, bark: CELL.bark, trunk: 0.42, cards: [150, 44], card: [1.75, 3.1], tint: [0.92, 0.95, 0.85], image: 0.92 },
  ash: { height: 15, crown: [4.3, 3.6, 5.7], cell: CELL.broadB, cell2: CELL.small, bark: CELL.bark, trunk: 0.34, cards: [140, 42], card: [1.6, 2.9], tint: [1, 1.02, 0.9], image: 0.92 },
  poplar: { height: 21, crown: [2.1, 1.6, 9.8], cell: CELL.small, cell2: CELL.broadB, bark: CELL.bark, trunk: 0.32, cards: [190, 60], card: [1.75, 3.0], tint: [0.93, 1, 0.86], image: 0.95 },
  birch: { height: 13, crown: [2.9, 3.2, 4.9], cell: CELL.small, cell2: CELL.broadB, bark: CELL.birch, trunk: 0.19, cards: [110, 34], card: [1.2, 2.2], tint: [1.08, 1.08, 0.86], image: 0.96 },
  spruce: { height: 19, crown: [3.3, 1.2, 0], cell: CELL.spruce, cell2: CELL.spruce, bark: CELL.bark, trunk: 0.3, cards: [22, 12], card: [1, 1], conifer: true, tint: [0.88, 0.98, 0.92], image: 0.76 },
  larch: { height: 17, crown: [3.0, 2.0, 0], cell: CELL.larch, cell2: CELL.larch, bark: CELL.bark, trunk: 0.28, cards: [19, 11], card: [1, 1], conifer: true, tint: [1.06, 1, 0.8], image: 0.77 },
  pine: { height: 15, crown: [3.4, 5.0, 4.8], cell: CELL.pine, cell2: CELL.pine, bark: CELL.bark, trunk: 0.3, cards: [130, 40], card: [1.9, 3.2], tint: [0.92, 1, 0.86], image: 0.97 },
  bush: { height: 2.6, crown: [1.6, 0.1, 1.25], cell: CELL.bush, cell2: CELL.broadB, bark: CELL.bark, trunk: 0.05, cards: [34, 10], card: [0.8, 1.35], tint: [0.95, 0.98, 0.9], image: 0.83 },
  // Le pin parasol : un fût nu, une large ombelle ; le pin maritime, plus haut et clair ; le chêne vert, trapu ; le cyprès, une flamme serrée.
  parasol: { height: 10, crown: [4.9, 7.0, 1.2], cell: CELL.pine, cell2: CELL.pine, bark: CELL.bark, trunk: 0.3, cards: [130, 44], card: [1.6, 2.7], tint: [0.9, 1, 0.78], image: 0.97, bare: true },
  maritime: { height: 13.5, crown: [3.0, 6.0, 3.6], cell: CELL.pine, cell2: CELL.pine, bark: CELL.bark, trunk: 0.28, cards: [110, 36], card: [1.8, 3.0], tint: [0.92, 1, 0.84], image: 0.97, bare: true },
  holm: { height: 6.4, crown: [3.1, 1.3, 2.5], cell: CELL.small, cell2: CELL.broadB, bark: CELL.bark, trunk: 0.24, cards: [120, 38], card: [1.3, 2.2], tint: [0.6, 0.68, 0.56], image: 0.95, bare: true },
  cypress: { height: 10, crown: [0.85, 0.3, 4.8], cell: CELL.pine, cell2: CELL.small, bark: CELL.bark, trunk: 0.16, cards: [110, 36], card: [1.05, 1.7], tint: [0.66, 0.8, 0.62], image: 0.95 },
  young: { height: 6.5, crown: [1.7, 1.6, 2.3], cell: CELL.small, cell2: CELL.broadB, bark: CELL.bark, trunk: 0.1, cards: [54, 16], card: [0.9, 1.6], tint: [1.05, 1.06, 0.86], image: 0.95 },
};

/** Un arbre, l'axe en z, le pied à l'origine ; `lod` 0 ou 1. */
export function buildPlant(species: Species, lod: 0 | 1, seed: number): PlantSoup {
  const s = SPECIES[species];
  const rng = new Rng(seed * 977 + species.length * 31);
  const soup = new PlantSoup();
  const [cr, cz, ch] = s.crown;
  if (s.conifer) {
    const H = s.height;
    const bend = rng.range(-0.25, 0.25);
    soup.tube([[0, 0, -0.4], [0.02, 0, H * 0.3], [bend * 0.4, 0, H * 0.7], [bend, 0.05, H * 0.985]], [s.trunk * 1.25, s.trunk * 0.85, s.trunk * 0.42, 0.03], lod === 0 ? 7 : 4, s.bark, 0.9, 1);
    const whorls = s.cards[lod];
    for (let w = 0; w < whorls; w++) {
      const t = (w + 0.3 * rng.next()) / whorls;
      const z = cz + (H - cz - 0.35) * Math.pow(t, 0.92);
      const reach = cr * (1 - Math.pow(t, species === 'larch' ? 1.3 : 1.12)) * rng.range(0.88, 1.1) + 0.28;
      const arms = lod === 0 ? 7 : 5;
      const turn = rng.next() * 6.283;
      for (let k = 0; k < arms; k++) {
        const a = turn + (k * 6.283) / arms + rng.range(-0.25, 0.25);
        const ca = Math.cos(a), sa = Math.sin(a);
        const l = reach * rng.range(0.85, 1.12);
        const drop = species === 'larch' ? 0.1 + 0.12 * (1 - t) : 0.2 + 0.28 * (1 - t);
        // Un panneau le long de la branche, un peu tombant, et un autre en travers.
        const c = [ca * l * 0.5, sa * l * 0.5, z - drop * l * 0.5];
        const ax = [ca * l * 0.52, sa * l * 0.52, -drop * l * 0.52];
        const width = (lod === 0 ? 0.42 : species === 'larch' ? 0.9 : 0.74) * l + 0.16;
        const nrm = (p: readonly number[]): number[] => {
          const r = Math.hypot(p[0], p[1]) || 1;
          const n = [p[0] / r, p[1] / r, 0.75];
          const m = Math.hypot(...n);
          return n.map((v) => v / m);
        };
        const shade = (p: readonly number[]): number => clamp(0.42 + 0.58 * (Math.hypot(p[0], p[1]) / (reach + 0.1)), 0.35, 1) * (0.82 + 0.18 * t);
        const tilt = rng.range(-0.5, 0.5);
        const ay = [-sa * width * Math.cos(tilt), ca * width * Math.cos(tilt), width * Math.sin(tilt)];
        soup.card(c, ax, ay, s.cell, nrm, shade, 0.25 + 0.5 * t);
        if (lod === 0 && k % 2 === 0) soup.card([c[0], c[1], c[2] - width * 0.25], ax, [0, 0, width * 0.75], s.cell, nrm, (p) => shade(p) * 0.86, 0.25 + 0.5 * t);
      }
    }
    // La flèche.
    for (const a of [0, 1.57]) soup.card([bend, 0, H - 0.4], [0, 0, 0.62], [Math.cos(a) * 0.2, Math.sin(a) * 0.2, 0], s.cell, () => [0.2, 0, 0.98], () => 1, 0.8);
    return soup;
  }
  const H = s.height;
  const lean: [number, number] = [rng.range(-0.04, 0.04) * H, rng.range(-0.04, 0.04) * H];
  if (species !== 'bush') {
    const top = cz + ch * 1.1;
    soup.tube([[0, 0, -0.4], [0, 0, 0.6], [lean[0] * 0.3, lean[1] * 0.3, cz], [lean[0], lean[1], top]], [s.trunk * 1.5, s.trunk, s.trunk * 0.75, s.trunk * 0.2], lod === 0 ? 7 : 4, s.bark, 0.95, 1);
    if (lod === 0) {
      const n = species === 'poplar' ? 5 : 7;
      for (let k = 0; k < n; k++) {
        const a = (k * 6.283) / n + rng.range(-0.3, 0.3), z0 = cz + (species === 'parasol' ? -0.22 * cz * rng.next() : ch * rng.range(-0.1, 0.7)), r = cr * rng.range(0.55, 0.85), up = species === 'parasol' ? cz + 0.7 * ch - z0 : ch * rng.range(0.25, 0.7);
        soup.tube([[lean[0] * 0.4, lean[1] * 0.4, z0], [Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, z0 + up * 0.35], [Math.cos(a) * r, Math.sin(a) * r, z0 + up]], [s.trunk * 0.4, s.trunk * 0.24, 0.02], 4, s.bark, 0.8, 1);
      }
    }
  }
  // La couronne : des bosquets, et dans chacun des panneaux tournés au hasard ; les normales partent du cœur, pour une lumière douce.
  const c0 = [lean[0], lean[1], cz + ch];
  const lumps: [number, number, number, number][] = [];
  const nl = species === 'bush' ? 4 : species === 'poplar' ? 14 : 11;
  for (let k = 0; k < nl; k++) {
    const t = (k + 0.5) / nl;
    if (species === 'poplar') lumps.push([lean[0] + rng.range(-0.35, 0.35), lean[1] + rng.range(-0.35, 0.35), cz + 0.3 + 1.9 * ch * t, cr * (0.5 + 0.55 * Math.sin(Math.PI * Math.min(1, 0.24 + 0.7 * t)))]);
    else {
      const phi = k * 2.399963, zz = 1 - 1.75 * t;
      const rr = Math.sqrt(Math.max(0, 1 - zz * zz));
      const q = rng.range(0.52, 0.72);
      lumps.push([c0[0] + Math.cos(phi) * rr * cr * q, c0[1] + Math.sin(phi) * rr * cr * q, c0[2] + zz * ch * q + 0.1 * ch, (cr + ch) * 0.5 * rng.range(0.34, 0.48)]);
    }
  }
  if (species === 'pine' || species === 'maritime') for (const l of lumps) l[2] = cz + ch + (l[2] - c0[2]) * 0.85 + 0.5;
  // L'ombelle : des bosquets aplatis, en disque un peu bombé.
  const umbel = species === 'parasol';
  if (umbel) lumps.forEach((l, k) => {
    const r = cr * 0.82 * Math.sqrt((k + 0.4) / lumps.length), phi = k * 2.399963;
    l[0] = c0[0] + Math.cos(phi) * r;
    l[1] = c0[1] + Math.sin(phi) * r;
    l[2] = cz + 0.55 * ch + 1.1 * (1 - (r / cr) ** 2) + rng.range(-0.15, 0.15);
    l[3] = rng.range(1.25, 1.6);
  });
  const count = s.cards[lod], size = s.card[lod];
  for (let k = 0; k < count; k++) {
    const l = lumps[k % lumps.length];
    const zz = rng.range(-0.75, 1), phi = rng.next() * 6.283, rr = Math.sqrt(1 - zz * zz);
    const d = [Math.cos(phi) * rr, Math.sin(phi) * rr, zz];
    const rad = l[3] * rng.range(0.62, 1);
    const c = [l[0] + d[0] * rad, l[1] + d[1] * rad, l[2] + d[2] * rad * (umbel ? 0.5 : 0.9)];
    if (c[2] < 0.3) c[2] = 0.3 + 0.3 * rng.next();
    // Le panneau, à peu près tangent au bosquet.
    let ax = [-d[1], d[0], rng.range(-0.5, 0.5)];
    let m = Math.hypot(...ax) || 1;
    ax = ax.map((v) => v / m);
    let ay = [d[1] * ax[2] - d[2] * ax[1], d[2] * ax[0] - d[0] * ax[2], d[0] * ax[1] - d[1] * ax[0]];
    m = Math.hypot(...ay) || 1;
    ay = ay.map((v) => v / m);
    const tilt = rng.range(-0.7, 0.7), spin = rng.next() * 6.283;
    ay = ay.map((v, i) => v * Math.cos(tilt) + d[i] * Math.sin(tilt));
    const cs = Math.cos(spin), sn = Math.sin(spin);
    const sz = size * rng.range(0.8, 1.2);
    const u = ax.map((v, i) => (v * cs + ay[i] * sn) * sz * 0.5), w = ay.map((v, i) => (v * cs - ax[i] * sn) * sz * 0.5);
    const nrm = (p: readonly number[]): number[] => {
      const n = [0.55 * (p[0] - l[0]) / l[3] + 0.6 * (p[0] - c0[0]) / cr, 0.55 * (p[1] - l[1]) / l[3] + 0.6 * (p[1] - c0[1]) / cr, 0.55 * (p[2] - l[2]) / l[3] + 0.6 * (p[2] - c0[2]) / Math.max(1, ch) + 0.28];
      const q = Math.hypot(...n) || 1;
      return n.map((v) => v / q);
    };
    const shade = (p: readonly number[]): number => {
      const e = Math.hypot((p[0] - c0[0]) / cr, (p[1] - c0[1]) / cr, (p[2] - c0[2]) / (ch * 1.1));
      const low = clamp((p[2] - cz) / (2 * ch), 0, 1);
      return clamp(0.34 + 0.5 * Math.min(1, e) + 0.22 * low, 0.3, 1);
    };
    soup.card(c, u, w, k % 3 === 0 ? s.cell2 : s.cell, nrm, shade, 0.3 + 0.6 * clamp(c[2] / H, 0, 1));
  }
  return soup;
}

// ── L'image de loin ──
export const IMPOSTOR_VIEWS = 2;
const IW = 128, IH = 256, PAD = 8;
/** La part de la case que l'arbre occupe. */
export const IMPOSTOR_FILL: readonly [number, number] = [(IW - 2 * PAD) / IW, (IH - 2 * PAD) / IH];

/** Peint un arbre de profil dans un rectangle : projection à plat, profondeur, l'occlusion des sommets. */
function paintImpostor(soup: PlantSoup, yaw: number, out: Uint8Array, stride: number, ox: number, oy: number, half: number, height: number): void {
  const atlas = atlasData!;
  const z = new Float32Array(IW * IH).fill(-1e9);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  for (let t = 0; t < soup.idx.length; t += 3) {
    const P = [0, 1, 2].map((k) => {
      const i = soup.idx[t + k];
      const x = soup.pos[3 * i] * cy - soup.pos[3 * i + 1] * sy, y = soup.pos[3 * i] * sy + soup.pos[3 * i + 1] * cy;
      // Une marge vide autour de l'arbre : les cases voisines ne bavent pas l'une sur l'autre.
      return [PAD + ((x / half) * 0.5 + 0.5) * (IW - 2 * PAD), PAD + (1 - soup.pos[3 * i + 2] / height) * (IH - 2 * PAD), -y, soup.uv[2 * i], soup.uv[2 * i + 1], soup.col[4 * i]];
    });
    const [a, b, c] = P;
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(area) < 0.05) continue;
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(IW - 1, Math.ceil(Math.max(a[0], b[0], c[0])));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(IH - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const wa = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area, wb = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area, wc = 1 - wa - wb;
      if (wa < 0 || wb < 0 || wc < 0) continue;
      const depth = wa * a[2] + wb * b[2] + wc * c[2];
      const o = y * IW + x;
      if (depth <= z[o]) continue;
      const u = wa * a[3] + wb * b[3] + wc * c[3], v = wa * a[4] + wb * b[4] + wc * c[4];
      const q = 4 * (Math.min(SIZE - 1, Math.floor(v * SIZE)) * SIZE + Math.min(SIZE - 1, Math.floor(u * SIZE)));
      if (atlas[q + 3] < 110) continue;
      z[o] = depth;
      const s = wa * a[5] + wb * b[5] + wc * c[5];
      const k = 4 * ((oy + y) * stride + ox + x);
      for (let i = 0; i < 3; i++) out[k + i] = clamp(atlas[q + i] * s, 0, 255);
      out[k + 3] = 255;
    }
  }
}

/** La couleur moyenne (linéaire) d'un arbre peint. */
function meanColor(data: Uint8Array, stride: number, ox: number, oy: number): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0];
  let n = 0;
  for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
    const o = 4 * ((oy + y) * stride + ox + x);
    if (data[o + 3] === 0) continue;
    n++;
    for (let i = 0; i < 3; i++) sum[i] += Math.pow(data[o + i] / 255, 2.2);
  }
  return [sum[0] / Math.max(1, n), sum[1] / Math.max(1, n), sum[2] / Math.max(1, n)];
}

export interface ImpostorAtlas {
  texture: THREE.DataTexture;
  /** Par essence : la case, la demi-largeur et la hauteur (m) ; ce qui ramène la couleur de l'arbre moyen à celle de l'arbre fin. */
  slots: Map<Species, { index: number; half: number; height: number; match: [number, number, number] }>;
  columns: number;
  rows: number;
}

/** Ce qu'un fût garde au moins de large dans une image réduite (en points de cette image) : il reste plein, quoi qu'en fasse le filtre. */
const TRUNK_TEXELS = 1.6;
/**
 * Dans les images réduites, un fût plus mince qu'un point s'efface et sa couronne flotte : on l'y redessine, à sa place et de sa couleur, jamais plus mince
 * que `TRUNK_TEXELS`. `crown` : où commence la couronne (0 en haut de la case, 1 au pied).
 */
function keepTrunk(texture: THREE.DataTexture, stride: number, ox: number, oy: number, crown: number): void {
  const levels = texture.mipmaps as unknown as { data: Uint8Array; width: number; height: number }[];
  const base = levels[0].data;
  const top = Math.round(PAD + crown * (IH - 2 * PAD)), foot = IH - PAD;
  // Le fût de l'image entière, ligne à ligne : son milieu, sa largeur, sa couleur.
  const tone = [0, 0, 0];
  let seen = 0, known = IW / 2, width = 4;
  const rows: [number, number, number][] = [];
  for (let y = foot - 1; y >= top + 4; y--) {
    let a = IW, b = -1;
    for (let x = 0; x < IW; x++) {
      const o = 4 * ((oy + y) * stride + ox + x);
      // Le morceau de fût qui prolonge celui du dessous ; une branche qui pend à côté n'en est pas.
      if (base[o + 3] < 128 || Math.abs(x + 0.5 - known) > width) continue;
      a = Math.min(a, x);
      b = Math.max(b, x);
      for (let c = 0; c < 3; c++) tone[c] += base[o + c];
      seen++;
    }
    if (b < a) continue;
    known = (a + b + 1) / 2;
    width = Math.max(2, Math.min(width * 1.15, b - a + 1));
    rows.push([y, known, Math.min(width, 9)]);
  }
  for (let c = 0; c < 3; c++) tone[c] = seen ? tone[c] / seen : 80;
  // Un fût est droit et s'amincit peu à peu : deux droites, et non les hasards de chaque ligne, qui le mouchetteraient une fois réduit.
  const fit = (k: 1 | 2): ((y: number) => number) => {
    const n = rows.length || 1, my = rows.reduce((t, r) => t + r[0], 0) / n, mv = rows.reduce((t, r) => t + r[k], 0) / n;
    const slope = rows.reduce((t, r) => t + (r[0] - my) * (r[k] - mv), 0) / (rows.reduce((t, r) => t + (r[0] - my) ** 2, 0) || 1);
    return rows.length > 4 ? (y) => mv + slope * (y - my) : () => (k === 1 ? IW / 2 : 4);
  };
  const mid = fit(1), wide = fit(2);
  // Il monte jusque dans le feuillage : assez haut pour que la couronne soit pleine autour de lui.
  let up = top, full = 0;
  for (; up > PAD + (top >> 1) && full < 10; up--) {
    const x = clamp(Math.round(mid(up)), 4, IW - 5);
    let solid = true;
    for (let q = -4; q <= 4; q++) solid &&= base[4 * ((oy + up) * stride + ox + x + q) + 3] > 128;
    full = solid ? full + 1 : 0;
  }
  for (let l = 1; l < levels.length; l++) {
    const { data, width: W } = levels[l], s = 1 << l;
    for (let ty = Math.floor((oy + up) / s); ty < Math.floor((oy + foot) / s); ty++) {
      const y = clamp(Math.round((ty + 0.5) * s - oy), up, foot - 1), x0 = ox + mid(y), half = 0.5 * Math.max(wide(y), TRUNK_TEXELS * s);
      for (let tx = Math.floor((x0 - half) / s); tx <= Math.floor((x0 + half) / s); tx++) {
        if (tx < ox / s || tx >= (ox + IW) / s) continue;
        const cover = clamp((Math.min(x0 + half, (tx + 1) * s) - Math.max(x0 - half, tx * s)) / s, 0, 1), o = 4 * (ty * W + tx);
        // Plein, et non à demi : un fût à cheval sur deux points les prend tous les deux.
        const alpha = Math.round(255 * Math.min(1, 1.6 * cover));
        if (alpha <= data[o + 3]) continue;
        // Là où le feuillage commence, le fût garde sa couleur à lui : sans elle, une frange pâle.
        for (let c = 0; c < 3; c++) data[o + c] = Math.round(mix(tone[c], data[o + c], data[o + 3] / 255));
        data[o + 3] = alpha;
      }
    }
  }
}

/** Les images de loin de ces essences, dans une seule texture (une colonne par essence, une ligne par vue). */
export function impostors(species: readonly Species[]): ImpostorAtlas {
  foliageAtlas();
  const columns = species.length, rows = IMPOSTOR_VIEWS;
  const W = columns * IW, H = rows * IH;
  const data = new Uint8Array(4 * W * H);
  const slots: ImpostorAtlas['slots'] = new Map();
  species.forEach((sp, k) => {
    const soup = buildPlant(sp, 0, 1);
    let half = 0, height = 0;
    for (let i = 0; i < soup.pos.length; i += 3) {
      half = Math.max(half, Math.hypot(soup.pos[i], soup.pos[i + 1]));
      height = Math.max(height, soup.pos[i + 2]);
    }
    half *= 1.02;
    height *= 1.02;
    for (let v = 0; v < rows; v++) paintImpostor(soup, v * 1.9 + 0.3, data, W, k * IW, v * IH, half, height);
    // L'arbre moyen, peint pareil : avec moins de panneaux, il n'a pas tout à fait la même couleur, et le passage se verrait.
    const medium = new Uint8Array(4 * IW * IH);
    paintImpostor(buildPlant(sp, 1, 1), 0.3, medium, IW, 0, 0, half, height);
    const fine = meanColor(data, W, k * IW, 0), own = meanColor(medium, IW, 0, 0);
    slots.set(sp, { index: k, half, height, match: fine.map((v, i) => clamp(v / Math.max(1e-4, own[i]), 0.6, 1.4)) as [number, number, number] });
  });
  // Les bords s'étalent sous la transparence : pas de liseré sombre. Chaque passe ne regarde que la frange de la précédente.
  let fringe: number[] = [];
  for (let i = 0; i < W * H; i++) if (data[4 * i + 3] > 0) {
    const x = i % W;
    if ((x > 0 && data[4 * i - 1] === 0) || (x < W - 1 && data[4 * i + 7] === 0) || (i >= W && data[4 * (i - W) + 3] === 0) || (i < W * (H - 1) && data[4 * (i + W) + 3] === 0)) fringe.push(i);
  }
  const done = new Uint8Array(W * H);
  for (let pass = 0; pass < 6; pass++) {
    const next: number[] = [];
    for (const i of fringe) {
      const x = i % W;
      for (const j of [x > 0 ? i - 1 : i, x < W - 1 ? i + 1 : i, i >= W ? i - W : i, i < W * (H - 1) ? i + W : i]) {
        if (done[j] || data[4 * j + 3] > 0 || j === i) continue;
        done[j] = 1;
        data[4 * j] = data[4 * i];
        data[4 * j + 1] = data[4 * i + 1];
        data[4 * j + 2] = data[4 * i + 2];
        next.push(j);
      }
    }
    fringe = next;
  }
  const texture = cutoutTexture(data, W, H, 0.42, 4);
  species.forEach((sp, k) => {
    if (!SPECIES[sp].bare && sp !== 'cypress') return;
    const slot = slots.get(sp)!;
    for (let v = 0; v < rows; v++) keepTrunk(texture, W, k * IW, v * IH, 1 - SPECIES[sp].crown[1] / slot.height);
  });
  return { texture, slots, columns, rows };
}
