// Des îlots sur un relief lisse : la rue est tout ce qui n'est pas un îlot. Un contour est une suite de droites et d'arcs tangents ; la distance à lui est
// exacte, et d'elle seule viennent le caniveau, la bordure et le trottoir. Les carrefours n'ont donc rien à raccorder : ce sont les mêmes fonctions.
import type { GroundName } from '#revforge';
import type { Pad, PadState } from './ground.ts';
import { clamp } from './num.ts';

/** Un sommet de contour : [x, y, rayon du congé]. Dans l'ordre direct : l'îlot est à gauche. */
export type OutlinePoint = readonly [number, number, number];

/** Une droite ou un arc du contour. `s0` : son abscisse ; un arc `turn` positif tourne à gauche (son centre est dans l'îlot). */
export interface OutlinePiece {
  kind: 'line' | 'arc';
  s0: number;
  length: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Une droite : sa direction. */
  ux: number;
  uy: number;
  /** Un arc : son centre, son rayon, et le sens (1 à gauche, −1 à droite). */
  cx: number;
  cy: number;
  r: number;
  turn: 1 | -1;
}

export class Outline {
  readonly pieces: OutlinePiece[] = [];
  readonly length: number;
  private recent = 0;

  constructor(points: readonly OutlinePoint[]) {
    const n = points.length;
    const at = (i: number): OutlinePoint => points[((i % n) + n) % n];
    // Le congé d'un sommet ne dépasse pas ce que ses deux côtés lui laissent.
    const bend = points.map((_, i) => {
      const [px, py] = at(i - 1), [x, y, r] = at(i), [qx, qy] = at(i + 1);
      const la = Math.hypot(x - px, y - py), lb = Math.hypot(qx - x, qy - y);
      const ux = (x - px) / la, uy = (y - py) / la, vx = (qx - x) / lb, vy = (qy - y) / lb;
      const angle = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
      return { ux, uy, vx, vy, angle, length: lb, r: Math.max(r, 0.05), t: Math.max(r, 0.05) * Math.tan(Math.abs(angle) / 2) };
    });
    const share = bend.map((b, i) => Math.min(1, (0.999 * b.length) / Math.max(1e-9, b.t + bend[(i + 1) % n].t)));
    bend.forEach((b, i) => {
      const k = Math.min(share[i], share[(i + n - 1) % n]);
      b.r *= k;
      b.t *= k;
    });
    const cut = bend.map((b, i) => {
      const [x, y] = at(i);
      if (Math.abs(b.angle) < 1e-6) return { t: 0, ax: x, ay: y, bx: x, by: y, cx: x, cy: y, r: 0, turn: 0 as 1 | -1 | 0, angle: 0 };
      const turn: 1 | -1 | 0 = b.angle > 0 ? 1 : -1;
      const ax = x - b.ux * b.t, ay = y - b.uy * b.t;
      return { t: b.t, ax, ay, bx: x + b.vx * b.t, by: y + b.vy * b.t, cx: ax - b.uy * b.r * turn, cy: ay + b.ux * b.r * turn, r: b.r, turn, angle: b.angle };
    });
    let s = 0;
    for (let i = 0; i < n; i++) {
      const c = cut[i], d = cut[(i + 1) % n];
      if (c.turn !== 0) {
        const length = c.r * Math.abs(c.angle);
        this.pieces.push({ kind: 'arc', s0: s, length, ax: c.ax, ay: c.ay, bx: c.bx, by: c.by, ux: 0, uy: 0, cx: c.cx, cy: c.cy, r: c.r, turn: c.turn });
        s += length;
      }
      const dx = d.ax - c.bx, dy = d.ay - c.by, length = Math.hypot(dx, dy);
      if (length > 1e-6) {
        this.pieces.push({ kind: 'line', s0: s, length, ax: c.bx, ay: c.by, bx: d.ax, by: d.ay, ux: dx / length, uy: dy / length, cx: 0, cy: 0, r: 0, turn: 1 });
        s += length;
      }
    }
    this.length = s;
  }

  /** Le point d'abscisse s, décalé de `d` vers la rue, et la direction de la rue (la normale). */
  at(s: number, d = 0): { x: number; y: number; nx: number; ny: number } {
    let t = ((s % this.length) + this.length) % this.length;
    // La dernière pièce trouvée est presque toujours la bonne.
    let k = this.recent;
    const q = this.pieces[k];
    if (t < q.s0 || t > q.s0 + q.length) {
      k = 0;
      while (k < this.pieces.length - 1 && t > this.pieces[k].s0 + this.pieces[k].length) k++;
      this.recent = k;
    }
    const p = this.pieces[k];
    t -= p.s0;
    if (p.kind === 'line') return { x: p.ax + p.ux * t + p.uy * d, y: p.ay + p.uy * t - p.ux * d, nx: p.uy, ny: -p.ux };
    const a = Math.atan2(p.ay - p.cy, p.ax - p.cx) + (p.turn * t) / p.r;
    const nx = Math.cos(a) * p.turn, ny = Math.sin(a) * p.turn;
    return { x: p.cx + Math.cos(a) * p.r + nx * d, y: p.cy + Math.sin(a) * p.r + ny * d, nx, ny };
  }

  /** Des abscisses le long du contour : un point à chaque raccord, pas de plus de `step` sur une droite ni de `arcStep` sur un arc. */
  stations(step: number, arcStep: number): number[] {
    const out: number[] = [];
    for (const p of this.pieces) {
      const n = Math.max(1, Math.ceil(p.length / (p.kind === 'line' ? step : arcStep) - 1e-9));
      for (let i = 0; i < n; i++) out.push(p.s0 + (p.length * i) / n);
    }
    return out;
  }
}

/** Ce qu'un îlot porte au-delà de sa bordure. */
export type BlockKind = 'built' | 'plaza' | 'park' | 'median' | 'island' | 'quay' | 'yard';

export interface BlockSpec {
  name: string;
  kind: BlockKind;
  points: readonly OutlinePoint[];
  /** La hauteur du trottoir au-dessus de la chaussée (m), hors caniveau. */
  curb?: number;
  /** La largeur du trottoir (m) ; au-delà, des façades ou un jardin. */
  walk?: number;
}

export interface Block extends BlockSpec {
  curb: number;
  walk: number;
  outline: Outline;
  index: number;
}

/** Un bateau : la bordure s'abaisse à l'endroit d'un passage, d'un garage. `e` : la direction de la rue. */
export interface Drop {
  x: number;
  y: number;
  ex: number;
  ey: number;
  /** La demi-largeur abaissée, et jusqu'où de part et d'autre de la rue (m). */
  half: number;
  reach: number;
}

/** Un relief de chaussée (pavés, plateau, plaque) : sa boîte, et sa hauteur. Il s'efface au caniveau. */
export interface StreetRelief {
  box: { x0: number; x1: number; y0: number; y1: number };
  h: number;
  hx: number;
  hy: number;
  at(x: number, y: number): void;
  /** Change l'adhérence de la chaussée. */
  grip?: number;
}

export const GUTTER = { width: 2.4, depth: 0.045 } as const;
/** La face d'une bordure (m, vers l'îlot), et ce qui reste d'un bateau. */
export const CURB_FACE = 0.045, DROP_LEFT = 0.012, DROP_FADE = 1.1, DROP_DEPTH = 1.5;
const CELL = 8, REACH = 5.2;

const step5 = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (t * (6 * t - 15) + 10));
const step5d = (t: number): number => (t <= 0 || t >= 1 ? 0 : 30 * t * t * (t - 1) * (t - 1));

export interface StreetGrips {
  asphalt: number;
  walk: number;
  park: number;
}

/** La rue et ses îlots, en une aire pour le sol : elle lit la hauteur du relief et y ajoute caniveaux, bordures, trottoirs et reliefs de chaussée. */
export class Streets implements Pad {
  readonly blocks: Block[];
  readonly box: Pad['box'];
  readonly drops: readonly Drop[];
  readonly reliefs: readonly StreetRelief[];
  private readonly grips: StreetGrips;
  private readonly nx: number;
  private readonly ny: number;
  private readonly start: Int32Array;
  private readonly list: Int32Array;
  /** Par case : l'îlot où elle est si aucun contour n'en approche, −1 la rue. */
  private readonly home: Int16Array;
  private readonly dropStart: Int32Array;
  private readonly dropList: Int32Array;
  private readonly reliefStart: Int32Array;
  private readonly reliefList: Int32Array;
  // Les pièces, à plat : [sorte, ax, ay, ux, uy, longueur, cx, cy, r, sens, a·, b·, îlot] (ux, uy servent aussi de départ d'arc relatif au centre).
  private readonly p: Float64Array;
  /** Après `find` : la distance à la bordure (positive dans la rue), la direction de la rue, l'îlot le plus proche (−1 : loin de tout). */
  d = 0;
  gx = 0;
  gy = 0;
  block = -1;

  constructor(specs: readonly BlockSpec[], o: { drops: readonly Drop[]; reliefs: readonly StreetRelief[]; box: Pad['box']; grips: StreetGrips }) {
    this.blocks = specs.map((b, index) => ({ ...b, curb: b.curb ?? 0.09, walk: b.walk ?? 3, outline: new Outline(b.points), index }));
    this.box = o.box;
    this.drops = o.drops;
    this.reliefs = o.reliefs;
    this.grips = o.grips;
    const { box } = o;
    const nx = (this.nx = Math.ceil((box.x1 - box.x0) / CELL)), ny = (this.ny = Math.ceil((box.y1 - box.y0) / CELL));
    const flat: number[] = [];
    const cells: number[][] = Array.from({ length: nx * ny }, () => []);
    let k = 0;
    for (const b of this.blocks) for (const q of b.outline.pieces) {
      if (q.kind === 'line') flat.push(0, q.ax, q.ay, q.ux, q.uy, q.length, 0, 0, 0, 1, 0, 0, b.index);
      else flat.push(1, q.ax, q.ay, q.ax - q.cx, q.ay - q.cy, q.length, q.cx, q.cy, q.r, q.turn, q.bx - q.cx, q.by - q.cy, b.index);
      // Les cases à portée : un pas fin le long de la pièce.
      const n = Math.max(1, Math.ceil(q.length / 2));
      const seen = new Set<number>();
      for (let i = 0; i <= n; i++) {
        const a = b.outline.at(q.s0 + Math.min(q.length * 0.999999, (q.length * i) / n) + 1e-9);
        const r = REACH + 1.2;
        const i0 = clamp(Math.floor((a.x - r - box.x0) / CELL), 0, nx - 1), i1 = clamp(Math.floor((a.x + r - box.x0) / CELL), 0, nx - 1);
        const j0 = clamp(Math.floor((a.y - r - box.y0) / CELL), 0, ny - 1), j1 = clamp(Math.floor((a.y + r - box.y0) / CELL), 0, ny - 1);
        for (let y = j0; y <= j1; y++) for (let x = i0; x <= i1; x++) seen.add(y * nx + x);
      }
      for (const c of seen) cells[c].push(k);
      k++;
    }
    this.p = Float64Array.from(flat);
    this.start = new Int32Array(nx * ny + 1);
    const list: number[] = [];
    cells.forEach((c, i) => {
      this.start[i] = list.length;
      for (const v of c) list.push(v);
    });
    this.start[nx * ny] = list.length;
    this.list = Int32Array.from(list);
    // Où sont les cases que rien ne borde : un rayon vers l'est compte les contours traversés, en partant de leurs polygones.
    this.home = new Int16Array(nx * ny).fill(-1);
    const polys = this.blocks.map((b) => b.outline.stations(40, 0.5).map((s) => b.outline.at(s)));
    const boxes = polys.map((q) => ({ x0: Math.min(...q.map((v) => v.x)), x1: Math.max(...q.map((v) => v.x)), y0: Math.min(...q.map((v) => v.y)), y1: Math.max(...q.map((v) => v.y)) }));
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      if (cells[c].length) continue;
      const x = box.x0 + (i + 0.5) * CELL, y = box.y0 + (j + 0.5) * CELL;
      for (let b = 0; b < polys.length && this.home[c] < 0; b++) {
        const e = boxes[b];
        if (x < e.x0 || x > e.x1 || y < e.y0 || y > e.y1) continue;
        let odd = false;
        const q = polys[b];
        for (let m = 0, l = q.length - 1; m < q.length; l = m++) if (q[m].y > y !== q[l].y > y && x < ((q[l].x - q[m].x) * (y - q[m].y)) / (q[l].y - q[m].y) + q[m].x) odd = !odd;
        if (odd) this.home[c] = b;
      }
    }
    const bin = (boxes2: readonly Pad['box'][]): [Int32Array, Int32Array] => {
      const at: number[][] = Array.from({ length: nx * ny }, () => []);
      boxes2.forEach((b, m) => {
        const i0 = clamp(Math.floor((b.x0 - box.x0) / CELL), 0, nx - 1), i1 = clamp(Math.floor((b.x1 - box.x0) / CELL), 0, nx - 1);
        const j0 = clamp(Math.floor((b.y0 - box.y0) / CELL), 0, ny - 1), j1 = clamp(Math.floor((b.y1 - box.y0) / CELL), 0, ny - 1);
        for (let y = j0; y <= j1; y++) for (let x = i0; x <= i1; x++) at[y * nx + x].push(m);
      });
      const start = new Int32Array(nx * ny + 1), all: number[] = [];
      at.forEach((c, i) => {
        start[i] = all.length;
        for (const v of c) all.push(v);
      });
      start[nx * ny] = all.length;
      return [start, Int32Array.from(all)];
    };
    [this.dropStart, this.dropList] = bin(o.drops.map((q) => {
      const l = q.half + DROP_FADE, r = q.reach;
      const hx = Math.abs(q.ex) * l + Math.abs(q.ey) * r, hy = Math.abs(q.ey) * l + Math.abs(q.ex) * r;
      return { x0: q.x - hx, x1: q.x + hx, y0: q.y - hy, y1: q.y + hy };
    }));
    [this.reliefStart, this.reliefList] = bin(o.reliefs.map((q) => q.box));
  }

  private cell(x: number, y: number): number {
    const i = Math.floor((x - this.box.x0) / CELL), j = Math.floor((y - this.box.y0) / CELL);
    return i < 0 || j < 0 || i >= this.nx || j >= this.ny ? -1 : j * this.nx + i;
  }

  /** La bordure la plus proche d'un point : remplit `d`, `gx`, `gy`, `block`. */
  find(x: number, y: number): void {
    const c = this.cell(x, y);
    this.gx = this.gy = 0;
    if (c < 0) {
      this.d = 99;
      this.block = -1;
      return;
    }
    const { p, list } = this;
    let best = 1e9, at = -1, bd = 0, gx = 0, gy = 0;
    for (let k = this.start[c], e = this.start[c + 1]; k < e; k++) {
      const o = 13 * list[k];
      if (p[o] === 0) {
        const dx = x - p[o + 1], dy = y - p[o + 2];
        const t = dx * p[o + 3] + dy * p[o + 4];
        if (t < -1e-9 || t > p[o + 5] + 1e-9) continue;
        const d = dx * p[o + 4] - dy * p[o + 3];
        const a = d < 0 ? -d : d;
        if (a < best) {
          best = a;
          at = p[o + 12];
          bd = d;
          gx = p[o + 4];
          gy = -p[o + 3];
        }
      } else {
        const dx = x - p[o + 6], dy = y - p[o + 7], turn = p[o + 9];
        if (turn * (p[o + 3] * dy - p[o + 4] * dx) < -1e-9 || turn * (dx * p[o + 11] - dy * p[o + 10]) < -1e-9) continue;
        const l = Math.sqrt(dx * dx + dy * dy);
        const d = turn * (l - p[o + 8]);
        const a = d < 0 ? -d : d;
        if (a < best && l > 1e-6) {
          best = a;
          at = p[o + 12];
          bd = d;
          gx = (turn * dx) / l;
          gy = (turn * dy) / l;
        }
      }
    }
    if (at < 0 || best > REACH) {
      // Loin de toute bordure, ou au-delà du centre d'un arrondi : le bout de pièce le plus proche dit de quel côté l'on est.
      let inside = at < 0 ? this.home[c] >= 0 : bd < 0, b = at < 0 ? this.home[c] : at;
      if (at < 0 && this.start[c + 1] > this.start[c]) {
        let near = 1e18;
        for (let k = this.start[c], e = this.start[c + 1]; k < e; k++) {
          const o = 13 * list[k];
          const dx = x - p[o + 1], dy = y - p[o + 2], q = dx * dx + dy * dy;
          if (q >= near) continue;
          near = q;
          b = p[o + 12];
          inside = (p[o] === 0 ? dx * p[o + 4] - dy * p[o + 3] : p[o + 9] * (dx * p[o + 3] + dy * p[o + 4])) < 0;
        }
      }
      this.block = inside ? b : -1;
      this.d = inside ? -99 : 99;
      return;
    }
    this.d = bd;
    this.gx = gx;
    this.gy = gy;
    this.block = at;
  }

  /** La distance à la bordure, positive dans la rue, bornée à la portée de l'index. */
  distance(x: number, y: number): number {
    this.find(x, y);
    return this.d;
  }

  apply(x: number, y: number, s: PadState): void {
    const c = this.cell(x, y);
    if (c < 0) return;
    this.find(x, y);
    const d = this.d;
    if (d > 0) {
      // La chaussée.
      let w = 1, wd = 0;
      if (d < 0.7) {
        const t = (d - 0.1) / 0.6;
        w = step5(t);
        wd = step5d(t) / 0.6;
      }
      let grip = this.grips.asphalt;
      if (w > 0) for (let k = this.reliefStart[c], e = this.reliefStart[c + 1]; k < e; k++) {
        const r = this.reliefs[this.reliefList[k]], b = r.box;
        if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) continue;
        r.at(x, y);
        s.z += w * r.h;
        s.gx += w * r.hx + wd * this.gx * r.h;
        s.gy += w * r.hy + wd * this.gy * r.h;
        if (r.grip !== undefined) grip = r.grip;
      }
      if (d < GUTTER.width) {
        const t = d / GUTTER.width;
        const q = step5(t), qd = step5d(t) / GUTTER.width;
        s.z -= GUTTER.depth * (1 - q);
        s.gx += GUTTER.depth * qd * this.gx;
        s.gy += GUTTER.depth * qd * this.gy;
      }
      s.surface = 'asphalt';
      s.grip = grip;
      return;
    }
    const b = this.blocks[this.block];
    const h = b.curb;
    // Le dessus, abaissé par les bateaux.
    let top = h, tx = 0, ty = 0;
    if (d > -DROP_DEPTH) for (let k = this.dropStart[c], e = this.dropStart[c + 1]; k < e; k++) {
      const q = this.drops[this.dropList[k]];
      const dx = x - q.x, dy = y - q.y;
      const l = dx * q.ex + dy * q.ey, a = l < 0 ? -l : l;
      const across = dx * -q.ey + dy * q.ex;
      if (a >= q.half + DROP_FADE || across > q.reach || across < -q.reach) continue;
      const t = (q.half + DROP_FADE - a) / DROP_FADE;
      const f = step5(t), fd = (-step5d(t) / DROP_FADE) * (l < 0 ? -1 : 1);
      const u = -d / DROP_DEPTH;
      const g = 1 - step5(u), gd = step5d(u) / DROP_DEPTH;
      const low = (h - DROP_LEFT + GUTTER.depth) * 1;
      const z = h - low * f * g;
      if (z < top) {
        top = z;
        tx = -low * (fd * q.ex * g + f * gd * this.gx);
        ty = -low * (fd * q.ey * g + f * gd * this.gy);
      }
    }
    // La face de la bordure : du fond du caniveau au dessus.
    let z = top, zx = tx, zy = ty;
    if (d > -CURB_FACE) {
      const t = -d / CURB_FACE;
      const f = step5(t), fd = -step5d(t) / CURB_FACE;
      z = -GUTTER.depth + (top + GUTTER.depth) * f;
      zx = tx * f + (top + GUTTER.depth) * fd * this.gx;
      zy = ty * f + (top + GUTTER.depth) * fd * this.gy;
    }
    s.z += z;
    s.gx += zx;
    s.gy += zy;
    const garden = b.kind === 'park' && d < -b.walk;
    s.surface = (garden ? 'grass' : 'asphalt') as GroundName;
    s.grip = garden ? this.grips.park : this.grips.walk;
  }
}

/** Un rectangle aux coins arrondis, dans l'ordre direct. `r` : un rayon, ou celui de chaque coin (sud-ouest, sud-est, nord-est, nord-ouest). */
export function rectPoints(x0: number, y0: number, x1: number, y1: number, r: number | readonly [number, number, number, number]): OutlinePoint[] {
  const q = typeof r === 'number' ? ([r, r, r, r] as const) : r;
  return [[x0, y0, q[0]], [x1, y0, q[1]], [x1, y1, q[2]], [x0, y1, q[3]]];
}

/** Le contour rentré de `by` mètres (un nombre, ou un par côté, le côté i menant du sommet i au suivant). */
export function insetPoints(points: readonly OutlinePoint[], by: number | readonly number[]): OutlinePoint[] {
  const n = points.length;
  const side = (i: number): number => (typeof by === 'number' ? by : by[(i + n) % n]);
  return points.map(([x, y, r], i) => {
    const [px, py] = points[(i + n - 1) % n], [qx, qy] = points[(i + 1) % n];
    const la = Math.hypot(x - px, y - py), lb = Math.hypot(qx - x, qy - y);
    const ux = (x - px) / la, uy = (y - py) / la, vx = (qx - x) / lb, vy = (qy - y) / lb;
    const a = side(i - 1), b = side(i);
    const cross = ux * vy - uy * vx;
    // Vers la gauche : dedans.
    if (Math.abs(cross) < 1e-4) return [x - vy * b, y + vx * b, r] as const;
    // Les deux côtés décalés se coupent là.
    const ox = x - uy * a, oy = y + ux * a, wx = x - vy * b - ox, wy = y + vx * b - oy;
    const t = (wx * vy - wy * vx) / cross;
    return [ox + ux * t, oy + uy * t, Math.max(0.6, r - Math.sign(cross) * 0.5 * (a + b))] as const;
  });
}

/** Des points d'un arc de cercle, pour un contour : d'un angle à l'autre (degrés), en `n` pas, chaque sommet arrondi. */
export function arcPoints(cx: number, cy: number, r: number, a0: number, a1: number, n: number): OutlinePoint[] {
  const out: OutlinePoint[] = [];
  const step = ((a1 - a0) / n) * (Math.PI / 180);
  // Les sommets du polygone circonscrit : ses congés, au rayon de l'arc, sont l'arc lui-même.
  const R = r / Math.cos(step / 2);
  for (let i = 0; i < n; i++) {
    const a = (a0 * Math.PI) / 180 + (i + 0.5) * step;
    out.push([cx + R * Math.cos(a), cy + R * Math.sin(a), r]);
  }
  return out;
}

/** Un plateau ou un coussin en travers d'une rue : un relief le long de `e`, sur toute la largeur. */
export class SpeedTable implements StreetRelief {
  readonly box: StreetRelief['box'];
  h = 0;
  hx = 0;
  hy = 0;
  private readonly x: number;
  private readonly y: number;
  private readonly ex: number;
  private readonly ey: number;
  readonly length: number;
  readonly ramp: number;
  readonly height: number;
  readonly half: number;
  constructor(o: { x: number; y: number; ex: number; ey: number; length: number; ramp: number; height: number; half: number }) {
    this.x = o.x;
    this.y = o.y;
    this.ex = o.ex;
    this.ey = o.ey;
    this.length = o.length;
    this.ramp = o.ramp;
    this.height = o.height;
    this.half = o.half;
    const l = o.length / 2;
    const hx = Math.abs(o.ex) * l + Math.abs(o.ey) * o.half, hy = Math.abs(o.ey) * l + Math.abs(o.ex) * o.half;
    this.box = { x0: o.x - hx, x1: o.x + hx, y0: o.y - hy, y1: o.y + hy };
  }
  at(x: number, y: number): void {
    const l = (x - this.x) * this.ex + (y - this.y) * this.ey, a = l < 0 ? -l : l;
    const t = (this.length / 2 - a) / this.ramp;
    this.h = this.height * step5(t);
    const d = ((-this.height * step5d(t)) / this.ramp) * (l < 0 ? -1 : 1);
    this.hx = d * this.ex;
    this.hy = d * this.ey;
  }
}

/** Une plaque d'égout un peu creuse (ou un peu haute). */
export class Cover implements StreetRelief {
  readonly box: StreetRelief['box'];
  h = 0;
  hx = 0;
  hy = 0;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
  static readonly radius = 0.42;
  constructor(x: number, y: number, depth: number) {
    this.x = x;
    this.y = y;
    this.depth = depth;
    const r = Cover.radius;
    this.box = { x0: x - r, x1: x + r, y0: y - r, y1: y + r };
  }
  at(x: number, y: number): void {
    const dx = x - this.x, dy = y - this.y, r = Math.sqrt(dx * dx + dy * dy);
    const t = (Cover.radius - r) / 0.1;
    this.h = -this.depth * step5(t);
    const d = r > 1e-6 ? (this.depth * step5d(t)) / 0.1 / r : 0;
    this.hx = d * dx;
    this.hy = d * dy;
  }
}
