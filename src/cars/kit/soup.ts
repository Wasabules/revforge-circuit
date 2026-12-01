// La soupe : un seul maillage qui réunit des pièces de toutes matières, chaque sommet portant la sienne (couleur, rugosité, métal, ombre
// propre, voyant) et, pour la mécanique, l'os qui le porte. Un seul matériau la dessine : un appel de dessin pour des dizaines de pièces.
import type { Geo } from './geo.ts';
import { cross, direction, dot, norm, point, type M4, type V3 } from './vec.ts';

/** Une matière : couleur (sRVB), rugosité, métal, part de lumière ambiante reçue, et le voyant qui l'allume (0 : aucun). */
export interface Look {
  color: number;
  rough: number;
  metal: number;
  ao?: number;
  glow?: number;
}

/** Les voyants : ce que la commande allume. L'indice est celui de l'uniforme `uGlow` du matériau. */
export const GLOW = { none: 0, head: 1, drl: 2, tail: 3, stop: 4, reverse: 5, indicator: 6, dash: 7, heat: 8, farTail: 9, farHead: 10 } as const;
export const GLOWS = 11;

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function rgb(hex: number): V3 {
  return [toLinear(((hex >> 16) & 255) / 255), toLinear(((hex >> 8) & 255) / 255), toLinear((hex & 255) / 255)];
}

export interface SoupOptions {
  m?: M4;
  /** Les os qui portent la pièce, et le poids du second (0 à 1), constant ou selon le point. */
  bone?: number;
  bone2?: number;
  weight?: number | ((p: V3) => number);
}

export class Soup {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  srf: number[] = [];
  skinI: number[] = [];
  skinW: number[] = [];
  idx: number[] = [];

  get vertices(): number {
    return this.pos.length / 3;
  }
  get triangles(): number {
    return this.idx.length / 3;
  }

  add(g: Geo, look: Look, o: SoupOptions = {}): this {
    const base = this.vertices;
    const c = rgb(look.color);
    const { m } = o;
    const flip = m !== undefined && dot(cross([m[0], m[1], m[2]], [m[4], m[5], m[6]]), [m[8], m[9], m[10]]) < 0;
    for (let k = 0; k < g.p.length; k += 3) {
      let p: V3 = [g.p[k], g.p[k + 1], g.p[k + 2]];
      let n: V3 = [g.n[k], g.n[k + 1], g.n[k + 2]];
      if (m) {
        p = point(m, p);
        n = norm(direction(m, n));
      }
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(c[0], c[1], c[2]);
      this.srf.push(look.rough, look.metal, look.ao ?? 1, look.glow ?? 0);
      const b0 = o.bone ?? 0, b1 = o.bone2 ?? b0;
      const w = typeof o.weight === 'function' ? o.weight(p) : (o.weight ?? 0);
      const wc = Math.max(0, Math.min(1, w));
      this.skinI.push(b0, b1);
      this.skinW.push(1 - wc, wc);
    }
    for (let k = 0; k < g.i.length; k += 3) this.idx.push(base + g.i[k], base + g.i[k + (flip ? 2 : 1)], base + g.i[k + (flip ? 1 : 2)]);
    return this;
  }

  /** Ajoute une pièce et sa symétrique de l'autre côté de la voiture. */
  addBoth(g: Geo, look: Look, o: SoupOptions = {}): this {
    this.add(g, look, o);
    const s = new Float64Array(16);
    s[0] = 1; s[5] = -1; s[10] = 1; s[15] = 1;
    const m = o.m ? mulMirror(s, o.m) : s;
    return this.add(g, look, { ...o, m });
  }

  merge(other: Soup): this {
    const base = this.vertices;
    const push = (into: number[], from: number[]): void => {
      for (const v of from) into.push(v);
    };
    push(this.pos, other.pos);
    push(this.nor, other.nor);
    push(this.col, other.col);
    push(this.srf, other.srf);
    push(this.skinI, other.skinI);
    push(this.skinW, other.skinW);
    for (const i of other.idx) this.idx.push(base + i);
    return this;
  }
}

function mulMirror(s: M4, m: M4): M4 {
  const r = new Float64Array(m);
  r[1] *= s[5]; r[5] *= s[5]; r[9] *= s[5]; r[13] *= s[5];
  return r;
}

/** Les matières communes. */
export const LOOK = {
  rubber: { color: 0x111112, rough: 0.82, metal: 0 },
  blackPlastic: { color: 0x141517, rough: 0.55, metal: 0 },
  greyPlastic: { color: 0x2b2d30, rough: 0.62, metal: 0 },
  piano: { color: 0x050506, rough: 0.12, metal: 0 },
  chrome: { color: 0xe8eaec, rough: 0.08, metal: 1 },
  satin: { color: 0xb9bdc2, rough: 0.28, metal: 1 },
  alloy: { color: 0xa9adb3, rough: 0.34, metal: 0.95 },
  darkAlloy: { color: 0x36393d, rough: 0.36, metal: 0.9 },
  steel: { color: 0x85888c, rough: 0.42, metal: 1 },
  darkSteel: { color: 0x3a3c3f, rough: 0.5, metal: 0.85 },
  iron: { color: 0x6f7072, rough: 0.38, metal: 1 },
  castIron: { color: 0x2a2b2d, rough: 0.72, metal: 0.5 },
  zinc: { color: 0xb7b090, rough: 0.45, metal: 0.8 },
  cavity: { color: 0x030303, rough: 0.95, metal: 0, ao: 0.25 },
  liner: { color: 0x0b0b0c, rough: 0.9, metal: 0, ao: 0.4 },
  underbody: { color: 0x17181a, rough: 0.8, metal: 0.1, ao: 0.5 },
  fabric: { color: 0x2a2c30, rough: 0.95, metal: 0, ao: 0.8 },
  leather: { color: 0x1b1a1a, rough: 0.6, metal: 0, ao: 0.85 },
  dash: { color: 0x1d1e20, rough: 0.78, metal: 0, ao: 0.75 },
  mirror: { color: 0xc9d2da, rough: 0.04, metal: 1 },
} satisfies Record<string, Look>;
