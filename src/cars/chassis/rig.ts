// Le squelette de la mécanique : des os (roues, bras, biellettes, amortisseurs, arbres) calculés à chaque image des états de la physique,
// et une seule soupe de sommets qu'ils portent. Les liaisons sont exactes par construction : une biellette va d'un point d'attache à
// l'autre. La physique fait coulisser la roue le long de l'axe de la caisse, là où un vrai bras lui ferait décrire un arc : l'écart
// (quelques pour cent de la longueur du bras) est pris par le bras, qui s'allonge d'autant ; tests/liaisons.test.ts le borne.
import { Soup } from '../kit/soup.ts';
import { aim, chain, cross, identity, invertRigid, len, mul, norm, point, rotX, rotY, rotZ, scale, scaling, sub, translation, dot, add, basis, type M4, type V3 } from '../kit/vec.ts';
import type { CarVisualState } from '../state.ts';

/** Un point d'attache : sur un os, donné là où il est au repos (repère de la voiture). */
export interface Anchor {
  bone: number;
  p: V3;
}

interface Bone {
  name: string;
  /** Ce que la pièce s'écarte dans la vue éclatée (m, repère de la voiture). */
  explode: V3;
  update: (s: CarVisualState, out: M4) => void;
}

/** Une liaison à vérifier : deux points qui doivent rester ensemble. */
export interface Joint {
  name: string;
  a: Anchor;
  b: Anchor;
}
/** Une pièce dont la longueur ne devrait pas changer : ses deux bouts, et la part tolérée. */
export interface Stick {
  name: string;
  a: Anchor;
  b: Anchor;
  tolerance: number;
}
/** Un amortisseur : sa course, le tube et la tige. */
export interface Slider {
  name: string;
  lower: Anchor;
  upper: Anchor;
  tube: number;
  rod: number;
}

export class Rig {
  readonly soup = new Soup();
  readonly bones: Bone[] = [];
  readonly m: M4[] = [];
  readonly joints: Joint[] = [];
  readonly sticks: Stick[] = [];
  readonly sliders: Slider[] = [];
  readonly coils: { name: string; lower: Anchor; upper: Anchor; solid: number }[] = [];

  constructor() {
    // L'os 0 : la caisse.
    this.bone('body', [0, 0, 0], (_s, out) => {
      out.set(identity());
    });
  }

  bone(name: string, explode: V3, update: (s: CarVisualState, out: M4) => void): number {
    this.bones.push({ name, explode, update });
    this.m.push(identity());
    return this.bones.length - 1;
  }

  at(a: Anchor): V3 {
    return point(this.m[a.bone], a.p);
  }

  update(s: CarVisualState): void {
    for (let k = 0; k < this.bones.length; k++) this.bones[k].update(s, this.m[k]);
  }

  /** Écrit les matrices pour le rendu (colonnes), avec l'éclaté (0 à 1). */
  write(into: Float32Array, explode: number): void {
    for (let k = 0; k < this.bones.length; k++) {
      const m = this.m[k];
      for (let i = 0; i < 16; i++) into[16 * k + i] = m[i];
      if (explode > 0) {
        const e = this.bones[k].explode;
        into[16 * k + 12] += e[0] * explode;
        into[16 * k + 13] += e[1] * explode;
        into[16 * k + 14] += e[2] * explode;
      }
    }
  }

  /** La fusée d'une roue : elle suit le centre, le braquage et le carrossage que donne la physique. */
  knuckle(name: string, wheel: number, rest: V3, explode: V3): number {
    const back = translation(scale(rest, -1));
    return this.bone(name, explode, (s, out) => {
      const w = s.wheels[wheel];
      mul(chain(translation(w.center), rotZ(w.steer), rotX(-w.camber)), back, out);
    });
  }
  /** Ce qui tourne avec la roue. */
  hub(name: string, wheel: number, rest: V3, explode: V3): number {
    const back = translation(scale(rest, -1));
    return this.bone(name, explode, (s, out) => {
      const w = s.wheels[wheel];
      mul(chain(translation(w.center), rotZ(w.steer), rotX(-w.camber), rotY(w.spin)), back, out);
    });
  }

  /** Une biellette de a à b, qui s'allonge de ce qu'il faut. `spin` : elle tourne aussi sur elle-même. */
  link(name: string, a: Anchor, b: Anchor, explode: V3, o: { hint?: V3; tolerance?: number; spin?: (s: CarVisualState) => number; stretch?: boolean } = {}): number {
    const hint = o.hint ?? [1, 0, 0];
    const back = invertRigid(aim(a.p, b.p, hint));
    const l0 = len(sub(b.p, a.p));
    const id = this.bone(name, explode, (s, out) => {
      const pa = this.at(a), pb = this.at(b);
      const k = o.stretch === false ? 1 : len(sub(pb, pa)) / l0;
      let m = aim(pa, pb, hint);
      if (o.spin) m = mul(m, rotZ(o.spin(s)));
      if (k !== 1) m = mul(m, scaling(1, 1, k));
      mul(m, back, out);
    });
    if (o.stretch !== false) {
      this.joints.push({ name: `${name} a`, a: { bone: id, p: a.p }, b: a }, { name: `${name} b`, a: { bone: id, p: b.p }, b });
      this.sticks.push({ name, a, b, tolerance: o.tolerance ?? 0.06 });
    } else this.joints.push({ name: `${name} a`, a: { bone: id, p: a.p }, b: a });
    return id;
  }

  /** Un bras qui pivote sur l'axe p1 p2 (fixe sur `base`) et porte une rotule en b. */
  arm(name: string, p1: V3, p2: V3, b: Anchor, explode: V3, o: { tolerance?: number; base?: number } = {}): number {
    const u = norm(sub(p2, p1));
    const foot = add(p1, scale(u, dot(sub(b.p, p1), u)));
    const r0 = sub(b.p, foot);
    const rest = basis(u, r0, norm(cross(u, r0)), foot);
    const back = invertAffine(rest);
    const id = this.bone(name, explode, (_s, out) => {
      const pb = this.at(b);
      const r = sub(pb, foot);
      mul(basis(u, r, norm(cross(u, r)), foot), back, out);
    });
    this.joints.push({ name: `${name} rotule`, a: { bone: id, p: b.p }, b });
    this.joints.push({ name: `${name} axe 1`, a: { bone: id, p: p1 }, b: { bone: 0, p: p1 } }, { name: `${name} axe 2`, a: { bone: id, p: p2 }, b: { bone: 0, p: p2 } });
    this.sticks.push({ name, a: { bone: 0, p: foot }, b, tolerance: o.tolerance ?? 0.08 });
    return id;
  }

  /** Un amortisseur : le tube tenu en bas, la tige tenue en haut, tous deux sur la ligne qui les joint. */
  damper(name: string, lower: Anchor, upper: Anchor, tubeLength: number, rodLength: number, explode: V3): { tube: number; rod: number } {
    const tube = this.link(`${name} tube`, lower, upper, explode, { stretch: false, hint: [1, 0, 0] });
    const rod = this.link(`${name} tige`, upper, lower, [explode[0] * 0.6, explode[1] * 0.6, explode[2] + 0.1], { stretch: false, hint: [1, 0, 0] });
    this.sliders.push({ name, lower, upper, tube: tubeLength, rod: rodLength });
    return { tube, rod };
  }

  /** Une moitié de barre antiroulis : elle tourne autour de y au droit de son palier, tenue par sa biellette. */
  antiRoll(name: string, bearing: V3, end: V3, to: Anchor, explode: V3): { bar: number; drop: number } {
    const e = sub(end, bearing);
    const l0 = len(sub(to.p, end));
    const t1 = translation(bearing), t0 = translation(scale(bearing, -1));
    const bar = this.bone(name, explode, (_s, out) => {
      const d = sub(this.at(to), bearing);
      const A = e[0] * d[0] + e[2] * d[2], B = e[2] * d[0] - e[0] * d[2];
      const C = (dot(e, e) + dot(d, d) - l0 * l0) / 2 - e[1] * d[1];
      const r = Math.hypot(A, B) || 1;
      const base = Math.atan2(B, A), open = Math.acos(Math.max(-1, Math.min(1, C / r)));
      const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
      const x = wrap(base + open), y = wrap(base - open);
      mul(chain(t1, rotY(Math.abs(x) < Math.abs(y) ? x : y)), t0, out);
    });
    const drop = this.link(`${name} biellette`, { bone: bar, p: end }, to, [explode[0], explode[1] * 1.3, explode[2]], { tolerance: 0.002 });
    return { bar, drop };
  }
}

/** L'inverse d'une matrice affine (colonnes quelconques). */
export function invertAffine(m: M4): M4 {
  const [a, b, c] = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]] as [V3, V3, V3];
  const bc = cross(b, c), ca = cross(c, a), ab = cross(a, b);
  const d = 1 / dot(a, bc);
  const r = basis([bc[0] * d, ca[0] * d, ab[0] * d], [bc[1] * d, ca[1] * d, ab[1] * d], [bc[2] * d, ca[2] * d, ab[2] * d], [0, 0, 0]);
  const t = point(r, [m[12], m[13], m[14]]);
  r[12] = -t[0]; r[13] = -t[1]; r[14] = -t[2];
  return r;
}
