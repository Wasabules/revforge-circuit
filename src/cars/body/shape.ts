// La forme d'une carrosserie : une caisse basse (flancs, capot, coffre, boucliers) et un habitacle posé dessus, chacun l'intersection
// fondue de surfaces données par des lignes lisses, réunis par un raccord. C'est le champ F dont toutes les tôles sont tirées.
import { bump, softPlus, type Fn } from '../kit/curve.ts';
import { smax, smin, type Field } from '../kit/field.ts';

/** Une ligne de caractère sur le flanc : une arête à la hauteur z(x), et un creux sous elle (ou au-dessus, `over`). */
export interface Crease {
  z: Fn;
  /** Profondeur du creux (m), selon x. */
  depth: Fn;
  /** Largeur du creux (m), et de l'arrondi de l'arête. */
  width: number;
  soft: number;
  over?: boolean;
}

/** Une aile : la tôle qui s'élargit autour d'un passage de roue. */
export interface Flare {
  x: number;
  z: number;
  r: number;
  /** La largeur sur laquelle elle s'éteint (m) ; la demi-largeur qu'elle atteint au bord (posée par l'atelier : celle de la voiture). */
  width: number;
  target?: number;
  /** Écrase l'aile vers le haut (1 : ronde). */
  tall?: number;
  /** La part de l'aile qui reste à la hauteur z : un bas de caisse qui rentre ne la suit pas jusqu'au sol. */
  foot?: Fn;
}

export interface LowerSpec {
  plan: Fn;
  shoulder: Fn;
  tuck: Fn;
  sill: number;
  tuckPow?: number;
  lean: Fn;
  leanPow?: number;
  creases?: Crease[];
  flares?: Flare[];
  /** Le bas de caisse : sous z(x), le flanc rentre de `slope` par mètre. */
  rocker?: { z: Fn; slope: number; soft: number };
  deck: Fn;
  /** La chute du capot et du coffre vers le bord (m, à la demi-largeur). */
  crown: Fn;
  crests?: { y: Fn; h: Fn; w: Fn }[];
  nose: Fn;
  noseBow: Fn;
  noseBowPow: number;
  tail: Fn;
  tailBow: Fn;
  tailBowPow: number;
  bottom: Fn;
  rTop: Fn;
  rNose: Fn;
  rTail: Fn;
  rNoseTop: number;
  rTailTop: number;
  rBottom: number;
}

export interface Slope {
  /** Le pied et le haut de la vitre sur la ligne médiane (x, z). */
  base: readonly [number, number];
  top: readonly [number, number];
  /** Le recul du bord par rapport au milieu, à la demi-largeur `half` (m) ; le bombé de profil (m). */
  bow: number;
  half: number;
  sag: number;
}

export interface HouseSpec {
  half: Fn;
  belt: Fn;
  tumble: Fn;
  curve: number;
  roof: Fn;
  roofCrown: number;
  front: Slope;
  back: Slope;
  rCant: number | Fn;
  rFront: number;
  rBack: number;
  /** Le raccord avec la caisse, selon x et z. */
  blend: (x: number, z: number) => number;
  /** Ce que l'habitacle descend sous la ceinture (m). */
  skirt?: number;
}

export interface ShapeSpec {
  width: number;
  lower: LowerSpec;
  house: HouseSpec;
  /** La retouche propre à la voiture (prises d'air, ailerons…). */
  sculpt?: (x: number, y: number, z: number, f: number) => number;
}

/** Le plan d'une vitre, bombé en plan et de profil : la distance signée (positive devant). */
export function slopeField(s: Slope, sign: 1 | -1): Field {
  const dx = s.top[0] - s.base[0], dz = s.top[1] - s.base[1];
  const l = Math.hypot(dx, dz);
  // La normale sortante : vers l'avant (sign = 1) ou l'arrière, et vers le haut.
  const nx = (sign * dz) / l, nz = (-sign * dx) / l;
  const tx = dx / l, tz = dz / l;
  return (x, y, z) => {
    const q = y / s.half;
    const px = x - s.base[0] + sign * s.bow * q * q, pz = z - s.base[1];
    const t = (px * tx + pz * tz) / l;
    return px * nx + pz * nz - 4 * s.sag * t * (1 - t);
  };
}

/** La demi-largeur du flanc de la caisse basse. */
export function sideOf(l: LowerSpec): (x: number, z: number) => number {
  const pow = l.tuckPow ?? 2.2;
  const leanPow = l.leanPow ?? 2;
  const creases = l.creases ?? [], flares = l.flares ?? [];
  return (x, z) => {
    const zs = l.shoulder(x);
    let w = l.plan(x);
    if (z < zs) w -= l.tuck(x) * Math.pow((zs - z) / Math.max(zs - l.sill, 0.1), pow);
    else w -= l.lean(x) * Math.pow((z - zs) / 0.25, leanPow);
    for (const c of creases) {
      const d = c.depth(x);
      if (d === 0) continue;
      const t = (c.over ? z - c.z(x) : c.z(x) - z) / c.width;
      // Sous l'arête, un creux qui part d'un coup puis s'éteint ; `soft` arrondit l'arête.
      const u = softPlus(t, c.soft / c.width);
      w -= d * u * Math.exp(1 - u);
    }
    if (l.rocker) w -= l.rocker.slope * softPlus(l.rocker.z(x) - z, l.rocker.soft);
    // Les ailes : au bord du passage de roue, la tôle est à la largeur de la voiture ; elle y va en douceur.
    for (const f of flares) {
      const dz = Math.max(z - f.z, 0) / (f.tall ?? 1), dx = x - f.x;
      const t = (Math.hypot(dx, dz) - f.r) / f.width;
      if (t < 1) w += ((f.target ?? w) - w) * (t < 0 ? 1 : bump(t)) * (f.foot ? f.foot(z) : 1);
    }
    return w;
  };
}

export function buildField(s: ShapeSpec): Field {
  const l = s.lower, h = s.house;
  const side = sideOf(l);
  const front = slopeField(h.front, 1), back = slopeField(h.back, -1);
  const crests = l.crests ?? [];
  const rCant = typeof h.rCant === 'number' ? () => h.rCant as number : h.rCant;
  const skirt = h.skirt ?? 0.22;
  return (x, ySigned, z) => {
    const y = Math.abs(ySigned);
    // La caisse basse.
    const plan = l.plan(x);
    const q = y / Math.max(plan, 0.2);
    let top = l.deck(x) - l.crown(x) * q * q;
    for (const c of crests) {
      const w = c.w(x);
      top += c.h(x) * Math.exp(-(((y - c.y(x)) / w) ** 2));
    }
    const hw = s.width / 2;
    const nb = l.noseBow(z), tb = l.tailBow(z);
    const n = x - l.nose(z) + nb * Math.pow(y / hw, l.noseBowPow);
    const t = l.tail(z) + tb * Math.pow(y / hw, l.tailBowPow) - x;
    let f = y - side(x, z);
    f = smax(f, z - top, l.rTop(x));
    const ends = smax(n, t, 0);
    f = smax(f, ends, x > 0 ? l.rNose(z) : l.rTail(z));
    f = smax(f, l.bottom(x) - z, l.rBottom);
    // L'habitacle.
    const belt = h.belt(x);
    if (z > belt - skirt - 0.3) {
      const up = softPlus(z - belt, 0.03);
      const tu = h.tumble(x);
      let g = (y - (h.half(x) - tu * up - h.curve * up * up)) / Math.sqrt(1 + tu * tu);
      const roof = z - (h.roof(x) - h.roofCrown * (y / hw) * (y / hw));
      let r = smax(roof, front(x, y, z), h.rFront);
      r = smax(r, back(x, y, z), h.rBack);
      // Les vitres se prolongent sous la ceinture, jamais au-delà du nez ni de la poupe.
      r = smax(r, ends, 0.03);
      g = smax(g, r, rCant(x));
      g = smax(g, belt - skirt - z, 0.05);
      f = smin(f, g, h.blend(x, z));
    }
    return s.sculpt ? s.sculpt(x, y, z, f) : f;
  };
}
