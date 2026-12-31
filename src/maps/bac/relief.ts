// Les reliefs du bac à sable, posés sur un sol plat : des rampes (un profil en long, tiré droit en travers, ses flancs à pic) et une cuvette (un profil
// du centre vers le bord, ouvert d'un côté). Un profil est une suite de nœuds [distance, hauteur, pente], raccordés par des cubiques : ce que lit la
// physique est ce que dessine le décor. Deux nœuds à la même distance font une marche : la lèvre d'un tremplin.
import type { Pad, PadState } from '../kit/ground.ts';

export type Knot = readonly [number, number, number];

/** La hauteur et la pente d'un profil, à cette distance ; nulles hors de lui. */
export class Profile {
  readonly length: number;
  readonly top: number;
  private readonly k: Float64Array;
  private readonly n: number;
  /** Après `at` : la pente. */
  slope = 0;
  constructor(readonly knots: readonly Knot[]) {
    this.k = Float64Array.from(knots.flat());
    this.n = knots.length;
    this.length = knots[knots.length - 1][0];
    this.top = Math.max(...knots.map((q) => q[1]));
  }
  at(u: number): number {
    const { k, n } = this;
    this.slope = 0;
    if (u <= k[0] || u >= k[3 * n - 3]) return 0;
    let o = 0;
    while (u >= k[o + 3]) o += 3;
    const l = k[o + 3] - k[o], t = (u - k[o]) / l, z0 = k[o + 1], z1 = k[o + 4], m0 = k[o + 2] * l, m1 = k[o + 5] * l;
    const a = 2 * (z0 - z1) + m0 + m1, b = 3 * (z1 - z0) - 2 * m0 - m1;
    this.slope = (m0 + t * (2 * b + 3 * a * t)) / l;
    return z0 + t * (m0 + t * (b + a * t));
  }
}

export interface RampSpec {
  id: string;
  /** Le pied, au milieu ; le sens où l'on monte (radians). */
  x: number;
  y: number;
  heading: number;
  /** La demi-largeur. */
  half: number;
  knots: readonly Knot[];
  /** La couleur de ses bandes (sRVB). */
  tone: number;
}

const FLAT_GRIP = 1;

/** Une rampe : son profil le long de son cap, ses flancs à pic. */
export class Ramp implements Pad {
  readonly box: Pad['box'];
  readonly profile: Profile;
  private readonly c: number;
  private readonly s: number;
  constructor(readonly spec: RampSpec) {
    this.profile = new Profile(spec.knots);
    // Exacts sur les quatre points cardinaux : un cosinus de 6e-17 suffirait à pencher le sol.
    const tidy = (v: number): number => (Math.abs(v) < 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) < 1e-12 ? Math.sign(v) : v);
    this.c = tidy(Math.cos(spec.heading));
    this.s = tidy(Math.sin(spec.heading));
    const at = [0, this.profile.length].flatMap((u) => [-spec.half, spec.half].map((v) => this.world(u, v)));
    this.box = { x0: Math.min(...at.map((p) => p[0])), x1: Math.max(...at.map((p) => p[0])), y0: Math.min(...at.map((p) => p[1])), y1: Math.max(...at.map((p) => p[1])) };
  }
  /** Du repère de la rampe (le long, vers la gauche) à la carte. */
  world(u: number, v: number): [number, number] {
    return [this.spec.x + this.c * u - this.s * v, this.spec.y + this.s * u + this.c * v];
  }
  apply(x: number, y: number, o: PadState): void {
    const dx = x - this.spec.x, dy = y - this.spec.y;
    const v = this.c * dy - this.s * dx;
    if (v > this.spec.half || v < -this.spec.half) return;
    const u = this.c * dx + this.s * dy;
    if (u <= 0 || u >= this.profile.length) return;
    o.z += this.profile.at(u);
    o.gx += this.profile.slope * this.c;
    o.gy += this.profile.slope * this.s;
    o.surface = 'asphalt';
    o.grip = FLAT_GRIP;
  }
}

export interface BowlSpec {
  x: number;
  y: number;
  /** Le profil, du centre vers le bord. */
  knots: readonly Knot[];
  /** L'écart au cap 0 (radians) où le bord commence à s'effacer, et où il a disparu : l'ouverture regarde vers −x si `open` vaut π. */
  open: number;
  from: number;
  to: number;
  /** Jusqu'où le revêtement monte (m du centre) ; au-delà, le talus garde celui du sol. */
  paved: number;
}

/** Une cuvette ronde : un fond plat, un bord relevé, une ouverture. */
export class Bowl implements Pad {
  readonly box: Pad['box'];
  readonly profile: Profile;
  constructor(readonly spec: BowlSpec) {
    this.profile = new Profile(spec.knots);
    const r = this.profile.length;
    this.box = { x0: spec.x - r, x1: spec.x + r, y0: spec.y - r, y1: spec.y + r };
  }
  apply(x: number, y: number, o: PadState): void {
    const { spec } = this;
    const dx = x - spec.x, dy = y - spec.y, r2 = dx * dx + dy * dy, r0 = spec.knots[0][0];
    if (r2 <= r0 * r0 || r2 >= this.profile.length * this.profile.length) return;
    const r = Math.sqrt(r2);
    // L'angle au milieu de l'ouverture : 0 dedans, π au fond.
    let a = Math.atan2(dy, dx) - spec.open;
    if (a > Math.PI) a -= 2 * Math.PI;
    else if (a < -Math.PI) a += 2 * Math.PI;
    const t = ((a < 0 ? -a : a) - spec.from) / (spec.to - spec.from);
    if (t <= 0) return;
    let w = 1, wd = 0;
    if (t < 1) {
      w = t * t * t * (t * (6 * t - 15) + 10);
      wd = ((30 * t * t * (t - 1) * (t - 1)) / (spec.to - spec.from)) * (a < 0 ? -1 : 1);
    }
    const h = this.profile.at(r), k = this.profile.slope * w, q = (h * wd) / r;
    o.z += h * w;
    o.gx += (k * dx - q * dy) / r;
    o.gy += (k * dy + q * dx) / r;
    if (r > spec.paved) return;
    o.surface = 'asphalt';
    o.grip = FLAT_GRIP;
  }
}
