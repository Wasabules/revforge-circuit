// Les pistes d'épreuve : des bandes droites, parallèles à x, dont le relief est une petite fonction analytique (pavés, tôle ondulée, bosses, dos
// d'âne). Chacune s'efface en douceur à ses bords : on n'y entre pas d'une marche.
import { hash2 } from './num.ts';
import type { Pad, PadState } from './ground.ts';

export interface Relief {
  /** Après `at` : la hauteur (m, jamais négative) et sa pente selon u (le long) et v (en travers). */
  h: number;
  hu: number;
  hv: number;
  at(u: number, v: number): void;
}

const step5 = (t: number): number => t * t * t * (t * (6 * t - 15) + 10);
const step5d = (t: number): number => 30 * t * t * (t - 1) * (t - 1);

/** Des pavés : un bruit de valeur au pas de 0,3 m, sur des affaissements longs. La roue voit les pierres sur la longueur de son aire de contact. */
export class Cobbles implements Relief {
  h = 0;
  hu = 0;
  hv = 0;
  private readonly amplitude: number;
  private readonly pitch: number;
  constructor(amplitude: number, pitch: number) {
    this.amplitude = amplitude;
    this.pitch = pitch;
  }
  at(u: number, v: number): void {
    const p = this.pitch;
    const x = u / p, y = v / p;
    const i = Math.floor(x), j = Math.floor(y);
    const fx = x - i, fy = y - j;
    const sx = step5(fx), sy = step5(fy), dx = step5d(fx), dy = step5d(fy);
    const a = hash2(i, j, 5), b = hash2(i + 1, j, 5), c = hash2(i, j + 1, 5), d = hash2(i + 1, j + 1, 5);
    const n = a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    this.h = this.amplitude * n;
    this.hu = (this.amplitude * dx * (b - a + (a - b - c + d) * sy)) / p;
    this.hv = (this.amplitude * dy * (c - a + (a - b - c + d) * sx)) / p;
    // Les affaissements : 2,7 m et 4,1 m.
    const k1 = 2.327, k2 = 1.532, A = 0.011;
    const p1 = k1 * u + 0.4 * v, p2 = k2 * u - 0.7 * v + 1;
    this.h += A * (2 + Math.sin(p1) + Math.sin(p2)) * 0.5;
    this.hu += 0.5 * A * (k1 * Math.cos(p1) + k2 * Math.cos(p2));
    this.hv += 0.5 * A * (0.4 * Math.cos(p1) - 0.7 * Math.cos(p2));
  }
}

/** Une tôle ondulée. */
export class Corrugation implements Relief {
  h = 0;
  hu = 0;
  hv = 0;
  private readonly a: number;
  private readonly k: number;
  constructor(height: number, pitch: number) {
    this.a = height / 2;
    this.k = (2 * Math.PI) / pitch;
  }
  at(u: number): void {
    this.h = this.a * (1 - Math.cos(this.k * u));
    this.hu = this.a * this.k * Math.sin(this.k * u);
  }
}

/** Des bosses déphasées : le côté gauche monte quand le droit descend. `half` : la demi-voie (m). */
export class Twist implements Relief {
  h = 0;
  hu = 0;
  hv = 0;
  private readonly a: number;
  private readonly k: number;
  private readonly q: number;
  constructor(height: number, pitch: number, half: number) {
    this.a = height / 2;
    this.k = (2 * Math.PI) / pitch;
    this.q = Math.PI / (4 * half);
  }
  at(u: number, v: number): void {
    const c = Math.cos(this.k * u), w = Math.sin(this.q * v * 2);
    this.h = this.a * (1 - c * w);
    this.hu = this.a * this.k * Math.sin(this.k * u) * w;
    this.hv = -this.a * c * 2 * this.q * Math.cos(this.q * v * 2);
  }
}

export interface Hump {
  u: number;
  length: number;
  height: number;
  /** La longueur de chaque rampe ; la moitié de la longueur : un dos d'âne arrondi. */
  ramp: number;
}
/** Des dos d'âne. */
export class Humps implements Relief {
  h = 0;
  hu = 0;
  hv = 0;
  readonly humps: readonly Hump[];
  constructor(humps: readonly Hump[]) {
    this.humps = humps;
  }
  at(u: number): void {
    this.h = 0;
    this.hu = 0;
    for (let i = 0; i < this.humps.length; i++) {
      const b = this.humps[i];
      const t = u - b.u;
      if (t <= 0 || t >= b.length) continue;
      const r = b.ramp;
      if (t < r) {
        this.h = b.height * step5(t / r);
        this.hu = (b.height * step5d(t / r)) / r;
      } else if (t > b.length - r) {
        const q = (b.length - t) / r;
        this.h = b.height * step5(q);
        this.hu = (-b.height * step5d(q)) / r;
      } else this.h = b.height;
    }
  }
}

export interface LaneSpec {
  x0: number;
  x1: number;
  y: number;
  /** Demi-largeur ; le relief s'efface sur `fade` au bord, et sur `lead` à chaque bout. */
  half: number;
  fade: number;
  lead: number;
  relief: Relief;
}

export class Lane implements Pad {
  readonly box: Pad['box'];
  readonly spec: LaneSpec;
  constructor(spec: LaneSpec) {
    this.spec = spec;
    this.box = { x0: spec.x0, x1: spec.x1, y0: spec.y - spec.half, y1: spec.y + spec.half };
  }
  apply(x: number, y: number, s: PadState): void {
    const { x0, x1, y: yc, half, fade, lead, relief } = this.spec;
    const v = y - yc, a = v < 0 ? -v : v;
    let w = 1, wx = 0, wy = 0;
    if (a > half - fade) {
      const t = (half - a) / fade;
      if (t <= 0) return;
      w = step5(t);
      wy = ((v < 0 ? 1 : -1) * step5d(t)) / fade;
    }
    const m = x - x0 < x1 - x ? x - x0 : x1 - x;
    if (m < lead) {
      const t = m / lead;
      const e = step5(t), d = (step5d(t) / lead) * (x - x0 < x1 - x ? 1 : -1);
      wx = w * d;
      wy *= e;
      w *= e;
    }
    relief.at(x - x0, v);
    s.z += w * relief.h;
    s.gx += w * relief.hu + wx * relief.h;
    s.gy += w * relief.hv + wy * relief.h;
  }
}
