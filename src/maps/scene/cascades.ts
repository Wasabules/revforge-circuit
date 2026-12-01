// Les ombres du soleil, sans WebGL : trois boîtes emboîtées dans le plan de la lumière, ce qu'elles couvrent, quand les redessiner.
//
// Le décor ne bouge pas : chaque boîte se dessine une fois, un peu plus grande que ce qu'on en lit, et se redessine ailleurs quand ce qu'on lit
// approche de son bord, par tranches, dans une carte de rechange. Toujours calée sur ses propres pixels : un même point de l'ombre est échantillonné
// au même endroit d'une carte à la suivante. Ce qu'on lit, lui, suit l'œil sans à-coup : la bande où une cascade se fond dans la suivante aussi.
import type { V3 } from '../../cars/kit/vec.ts';
import type { ShadowLevel } from '../types.ts';

/** Les axes de la lumière : u et v dans le plan de la carte d'ombre, w vers le soleil. Ceux de la caméra d'ombre de three. */
export interface LightAxes {
  u: V3;
  v: V3;
  w: V3;
}
export function lightAxes(sun: V3): LightAxes {
  const l = Math.hypot(sun[0], sun[1]) || 1;
  const u: V3 = [-sun[1] / l, sun[0] / l, 0];
  const v: V3 = [-sun[2] * u[1], sun[2] * u[0], sun[0] * u[1] - sun[1] * u[0]];
  return { u, v, w: [sun[0], sun[1], sun[2]] };
}
const dot = (a: V3, x: number, y: number, z: number): number => a[0] * x + a[1] * y + a[2] * z;

/** Un point de la lumière. */
export interface Spot {
  u: number;
  v: number;
  w: number;
}
export const toLight = (a: LightAxes, x: number, y: number, z: number, out: Spot): Spot => {
  out.u = dot(a.u, x, y, z);
  out.v = dot(a.v, x, y, z);
  out.w = dot(a.w, x, y, z);
  return out;
};
export const fromLight = (a: LightAxes, s: Readonly<Spot>): V3 => [
  a.u[0] * s.u + a.v[0] * s.v + a.w[0] * s.w,
  a.u[1] * s.u + a.v[1] * s.v + a.w[1] * s.w,
  a.u[2] * s.u + a.v[2] * s.v + a.w[2] * s.w,
];

/** Une cascade : ce qu'on en lit (demi-axes `ru`, `rv`), sa boîte (demi-côtés `hu`, `hv`), sa carte (n × m), sa demi-profondeur. */
export interface CascadeSize {
  ru: number;
  rv: number;
  hu: number;
  hv: number;
  n: number;
  m: number;
  depth: number;
  /** Où son milieu se tient devant l'œil (m). */
  ahead: number;
  /** Le biais, en mètres le long de la lumière. */
  bias: number;
}

/** La part d'un rayon où une cascade commence à se fondre dans la suivante (au carré), et où il n'en reste rien. Le nuanceur lit ces mêmes nombres. */
export const FADE: readonly [number, number] = [0.5, 0.96];

export interface LevelSpec {
  /** Rayon (m) et carte de chaque cascade ; null : pas de cascade moyenne. */
  near: readonly [number, number];
  mid: readonly [number, number] | null;
  far: readonly [number, number];
  /** Le filtre : une lecture, 3 × 3 pixels de carte, ou 5 × 5 de près et 3 × 3 au-delà. */
  kernel: 1 | 3 | 5;
  /** La part de la pénombre voulue que garde ce niveau : plus fin, plus net. */
  soft: number;
  /** Triangles d'ombre redessinés par image, au plus (une carte se refait en plusieurs images). */
  budget: number;
}
export const LEVELS: Readonly<Record<Exclude<ShadowLevel, 'off'>, LevelSpec>> = {
  low: { near: [19, 1024], mid: null, far: [210, 1024], kernel: 1, soft: 1, budget: 14000 },
  medium: { near: [24, 1024], mid: [84, 1280], far: [400, 2048], kernel: 5, soft: 1, budget: 26000 },
  high: { near: [27, 2048], mid: [120, 2048], far: [600, 3072], kernel: 5, soft: 0.65, budget: 60000 },
};

/** Ce que la boîte de près a de plus que ce qu'on en lit (m). */
const NEAR_MARGIN = 7;

/** Les tailles d'un niveau, sous un soleil à cette hauteur (sinus), dans un air de cette brume (1/m) ; `soft` : la pénombre voulue de près (m). */
export function cascadeSizes(level: Exclude<ShadowLevel, 'off'>, rise: number, fog: number, soft: number): (CascadeSize | null)[] {
  const spec = LEVELS[level];
  // Au sol, la carte s'étire de 1 / sin(hauteur) dans le sens du soleil : la boîte y est plus courte, pour des pixels plus fins.
  const flat = Math.min(1, Math.max(0.56, 1.25 * rise));
  // Le reste de cet écrasement se prend sur les lignes de la carte : moins à remplir.
  const rows = flat < 0.8 ? 0.75 : 1;
  // Au-delà de ce que la brume laisse voir, rien à dessiner.
  const seen = fog > 0 ? 1.2 / fog : 1e9;
  const make = (r: number, n: number, margin: number, depth: number, bias: number, ahead: number): CascadeSize => ({
    ru: r, rv: r * flat, hu: r + margin, hv: r * flat + margin, n, m: n * rows, depth, ahead: r * ahead, bias,
  });
  const [nr, nn] = spec.near;
  // La carte de près n'a pas plus de pixels que sa pénombre n'en demande (lue d'un coup, elle n'en a pas : la carte reste fine).
  const fine = spec.kernel === 1 ? nn : Math.min(nn, Math.max(384, 128 * Math.ceil(((nr + NEAR_MARGIN) * spec.kernel) / (soft * spec.soft) / 128)));
  const far = Math.min(spec.far[0], Math.max(150, seen));
  // Plus une cascade est grande, moins elle s'avance : tourner le regard la déplacerait sans cesse.
  return [
    make(nr, fine, NEAR_MARGIN, 160, 0.11, 0.55),
    spec.mid ? make(spec.mid[0], spec.mid[1], 16, 420, 0.24, 0.45) : null,
    make(far, spec.far[1], Math.max(30, far * 0.13), 1100, 0.55, 0.25),
  ];
}

/** Le milieu de ce qu'on lit d'une cascade : devant l'œil, sans jamais perdre la voiture (`focus`). Repère de la carte ; `look` : le regard. */
export function wanted(a: LightAxes, c: Pick<CascadeSize, 'ru' | 'rv' | 'ahead'>, eye: V3, look: V3, focus: V3, out: Spot): Spot {
  const flat = Math.hypot(look[0], look[1]);
  // Un regard plongeant n'a pas d'avant : le milieu revient sous l'œil.
  const k = flat > 1e-4 ? (c.ahead * Math.min(1, flat * 1.2)) / flat : 0;
  toLight(a, eye[0] + look[0] * k, eye[1] + look[1] * k, focus[2], out);
  const f = toLight(a, focus[0], focus[1], focus[2], SCRATCH);
  // La voiture reste là où l'ombre est entière (la bande de fondu commence à FADE).
  const lu = c.ru * 0.62, lv = c.rv * 0.62;
  out.u = Math.min(f.u + lu, Math.max(f.u - lu, out.u));
  out.v = Math.min(f.v + lv, Math.max(f.v - lv, out.v));
  out.w = f.w;
  return out;
}
const SCRATCH: Spot = { u: 0, v: 0, w: 0 };

/** Cale un milieu sur les pixels de la carte : d'un milieu à l'autre, les pixels tombent aux mêmes endroits du monde. */
export function snap(c: CascadeSize, s: Readonly<Spot>): Spot {
  const tu = (2 * c.hu) / c.n, tv = (2 * c.hv) / c.m;
  return { u: Math.round(s.u / tu) * tu, v: Math.round(s.v / tv) * tv, w: s.w };
}

/** Ce qu'on lit tient-il dans la boîte centrée là ? */
export const covers = (c: CascadeSize, box: Readonly<Spot>, want: Readonly<Spot>): boolean =>
  Math.abs(want.u - box.u) <= c.hu - c.ru && Math.abs(want.v - box.v) <= c.hv - c.rv && Math.abs(want.w - box.w) <= c.depth * 0.3;

/** Un disque de rayon r autour d'un point projette-t-il dans la boîte ? */
export const touches = (c: CascadeSize, box: Readonly<Spot>, u: number, v: number, r: number): boolean => Math.abs(u - box.u) <= c.hu + r && Math.abs(v - box.v) <= c.hv + r;

/** Ce que fait une cascade à cette image. */
export type Step = 'rest' | 'start' | 'go' | 'now';

/** Le suivi d'une cascade : la boîte lue, celle qui se prépare. */
export class Follower {
  readonly size: CascadeSize;
  /** La boîte qu'on lit ; null : rien n'est encore dessiné. */
  front: Spot | null = null;
  /** Celle qui se dessine. */
  next: Spot | null = null;
  private last: Spot | null = null;
  private old = false;
  private vu = 0;
  private vv = 0;
  constructor(size: CascadeSize) {
    this.size = size;
  }
  /**
   * Décide, pour ce milieu : rien (`rest`), commencer une boîte (`start`), avancer celle qui se prépare (`go`), ou la finir tout de suite
   * (`now` : celle qu'on lit ne couvre plus). Après `start` et `now`, `next` est la boîte à dessiner.
   */
  step(want: Readonly<Spot>, dt: number): Step {
    const c = this.size;
    if (this.last && dt > 0) {
      const k = Math.min(1, dt * 6), jump = Math.hypot(want.u - this.last.u, want.v - this.last.v) > c.hu;
      // Une téléportation n'est pas une vitesse.
      this.vu = jump ? 0 : this.vu + k * ((want.u - this.last.u) / dt - this.vu);
      this.vv = jump ? 0 : this.vv + k * ((want.v - this.last.v) / dt - this.vv);
    }
    this.last = { u: want.u, v: want.v, w: want.w };
    if (this.next && !covers(c, this.next, want)) this.next = null;
    const bad = !this.front || !covers(c, this.front, want);
    const mu = c.hu - c.ru, mv = c.hv - c.rv;
    let fresh = false;
    if (!this.next) {
      const f = this.front;
      const off = f ? Math.max(Math.abs(want.u - f.u) / mu, Math.abs(want.v - f.v) / mv, Math.abs(want.w - f.w) / (c.depth * 0.3)) : 9;
      if (!bad && off < 0.5 && !this.old) return 'rest';
      this.old = false;
      // En avant du mouvement, pour tenir longtemps ; moins que le seuil, sans quoi elle serait à refaire aussitôt.
      const lead = (v: number, m: number): number => Math.min(0.35 * m, Math.max(-0.35 * m, v * 0.7));
      this.next = snap(c, { u: want.u + lead(this.vu, mu), v: want.v + lead(this.vv, mv), w: want.w });
      fresh = true;
    }
    if (bad) return 'now';
    return fresh ? 'start' : 'go';
  }
  /** La part de la marge déjà prise (0 : au milieu de la boîte ; 1 : au bord). */
  strain(want: Readonly<Spot>): number {
    const c = this.size, f = this.front;
    return f ? Math.max(Math.abs(want.u - f.u) / (c.hu - c.ru), Math.abs(want.v - f.v) / (c.hv - c.rv)) : 1;
  }
  /** Ce qui est dessiné n'est plus vrai : la carte se refait, sans urgence. */
  refresh(): void {
    this.old = true;
    this.next = null;
  }
  /** La boîte préparée est dessinée : on la lit. */
  done(): void {
    this.front = this.next;
    this.next = null;
  }
  reset(): void {
    this.front = this.next = this.last = null;
    this.vu = this.vv = 0;
  }
}

/**
 * Comment passer des coordonnées de la première cascade (x, y, profondeur, de 0 à 1) à celles d'une autre : `[échelle, décalage]`, par axe.
 * `reversed` : le tampon de profondeur est inversé.
 */
export function between(a: CascadeSize, at: Readonly<Spot>, b: CascadeSize, bt: Readonly<Spot>, reversed: boolean): [[number, number, number], [number, number, number]] {
  const su = a.hu / b.hu, sv = a.hv / b.hv, sw = a.depth / b.depth;
  const ou = 0.5 + (at.u - bt.u) / (2 * b.hu) - 0.5 * su, ov = 0.5 + (at.v - bt.v) / (2 * b.hv) - 0.5 * sv;
  const ow = 0.5 + (bt.w - at.w) / (2 * b.depth) - 0.5 * sw;
  return [[su, sv, sw], [ou, ov, reversed ? 1 - sw - ow : ow]];
}

/** Le milieu et l'inverse des demi-axes de ce qu'on lit, dans les coordonnées de la carte (0 à 1). */
export const fadeOf = (c: CascadeSize, box: Readonly<Spot>, want: Readonly<Spot>): [number, number, number, number] => [
  0.5 + (want.u - box.u) / (2 * c.hu),
  0.5 + (want.v - box.v) / (2 * c.hv),
  (2 * c.hu) / c.ru,
  (2 * c.hv) / c.rv,
];

/** Des listes coupées en tranches : `tri(i)` triangles chacune, au plus `budget` par tranche, toujours au moins une. Rend où finit la tranche qui commence à `from`. */
export function slice(count: number, from: number, budget: number, tri: (i: number) => number): number {
  let i = from, sum = 0;
  while (i < count) {
    const t = tri(i);
    if (i > from && sum + t > budget) break;
    sum += t;
    i++;
  }
  return i;
}
