// Le pilote d'une moto après une chute : ses articulations, des points liés par des longueurs, lancés à la vitesse qu'avait la moto, qui glissent et
// roulent sur le sol de la carte. Pour l'image seulement : rien ne revient à la physique. Repère de la carte (z vers le haut).
import { JOINTS, type JointName, type Joints } from '../../cars/open/rider.ts';
import type { GameMap } from '../../maps/types.ts';
import type { Statics } from '../physics/statics.ts';
import { clamp } from '../physics/linear.ts';
import { groundSample } from '../physics/wheelGround.ts';

const N = JOINTS.length;
const at = (name: JointName): number => JOINTS.indexOf(name);
/** L'épaisseur du corps à chaque articulation (m) : ce qui touche le sol. */
const RADIUS: Readonly<Record<JointName, number>> = {
  pelvis: 0.125, neck: 0.09, head: 0.135, shoulderL: 0.075, elbowL: 0.05, wristL: 0.045, shoulderR: 0.075, elbowR: 0.05, wristR: 0.045,
  hipL: 0.1, kneeL: 0.07, ankleL: 0.055, toeL: 0.035, hipR: 0.1, kneeR: 0.07, ankleR: 0.055, toeR: 0.035,
};
/** Ce qui garde sa longueur : les os, et de quoi tenir le buste en volume. */
const BONES: readonly (readonly [JointName, JointName])[] = [
  ['pelvis', 'neck'], ['neck', 'head'], ['neck', 'shoulderL'], ['neck', 'shoulderR'], ['shoulderL', 'shoulderR'], ['shoulderL', 'pelvis'], ['shoulderR', 'pelvis'],
  ['pelvis', 'hipL'], ['pelvis', 'hipR'], ['hipL', 'hipR'], ['hipL', 'neck'], ['hipR', 'neck'], ['hipL', 'shoulderR'], ['hipR', 'shoulderL'],
  ['shoulderL', 'elbowL'], ['elbowL', 'wristL'], ['shoulderR', 'elbowR'], ['elbowR', 'wristR'],
  ['hipL', 'kneeL'], ['kneeL', 'ankleL'], ['ankleL', 'toeL'], ['hipR', 'kneeR'], ['kneeR', 'ankleR'], ['ankleR', 'toeR'],
];
/** Ce qui ne se plie pas plus que cela (m) : le cou, les coudes, les genoux, les chevilles, et les membres qui ne se traversent pas. */
const APART: readonly (readonly [JointName, JointName, number])[] = [
  ['head', 'shoulderL', 0.2], ['head', 'shoulderR', 0.2], ['head', 'pelvis', 0.56], ['shoulderL', 'wristL', 0.24], ['shoulderR', 'wristR', 0.24], ['hipL', 'ankleL', 0.36], ['hipR', 'ankleR', 0.36],
  ['kneeL', 'toeL', 0.42], ['kneeR', 'toeR', 0.42], ['kneeL', 'kneeR', 0.16], ['ankleL', 'ankleR', 0.13], ['kneeL', 'neck', 0.34], ['kneeR', 'neck', 0.34], ['wristL', 'pelvis', 0.2], ['wristR', 'pelvis', 0.2], ['elbowL', 'pelvis', 0.2], ['elbowR', 'pelvis', 0.2],
];
/** Le cuir sur la route, et ce que le corps absorbe d'un rebond. */
const FRICTION = 0.62;
const STEP = 1 / 180;
const PASSES = 7;

export class Ragdoll {
  /** Les articulations dans le repère de la voiture : ce que lit le dessin. */
  readonly joints = Object.fromEntries(JOINTS.map((n) => [n, [0, 0, 0]])) as unknown as Joints;
  active = false;
  private readonly p = new Float64Array(3 * N);
  private readonly was = new Float64Array(3 * N);
  private readonly radius = Float64Array.from(JOINTS, (n) => RADIUS[n]);
  private readonly bones: { a: number; b: number; l: number }[] = BONES.map(([a, b]) => ({ a: at(a), b: at(b), l: 0 }));
  private readonly apart = APART.map(([a, b, l]) => ({ a: at(a), b: at(b), l }));
  private readonly sample = groundSample();
  private rest = 0;

  constructor(private readonly map: GameMap, private readonly statics: Statics) {}

  /** Il lâche tout : ses articulations du moment (repère de la voiture), la pose de la moto, et les vitesses qu'elle avait. */
  launch(from: Joints, position: ArrayLike<number>, q: ArrayLike<number>, offset: readonly number[], velocity: readonly number[], angular: readonly number[]): void {
    this.active = true;
    this.rest = 0;
    const { p, was } = this;
    JOINTS.forEach((n, k) => {
      const [x, y, z] = turn(q, from[n][0] - offset[0], from[n][1] - offset[1], from[n][2] - offset[2]);
      const r = [x, y, z];
      // Il part avec elle, un peu poussé par ses bras et ses jambes ; bornée, une moto qui tournoie ne le met pas en pièces.
      const w = angular.map((v) => clamp(v, -5, 5));
      const v = [velocity[0] + w[1] * z - w[2] * y, velocity[1] + w[2] * x - w[0] * z, velocity[2] + w[0] * y - w[1] * x + 0.5];
      for (let i = 0; i < 3; i++) {
        p[3 * k + i] = position[i] + r[i];
        was[3 * k + i] = p[3 * k + i] - v[i] * STEP;
      }
    });
    for (const b of this.bones) b.l = Math.hypot(p[3 * b.a] - p[3 * b.b], p[3 * b.a + 1] - p[3 * b.b + 1], p[3 * b.a + 2] - p[3 * b.b + 2]);
  }

  stop(): void {
    this.active = false;
  }

  /** Avance de `dt`, puis écrit les articulations dans le repère de la voiture. */
  update(dt: number, position: ArrayLike<number>, q: ArrayLike<number>, offset: readonly number[]): void {
    this.rest += Math.min(dt, 0.1);
    while (this.rest >= STEP) {
      this.rest -= STEP;
      this.step();
    }
    JOINTS.forEach((n, k) => {
      const o = 3 * k, j = this.joints[n];
      const [x, y, z] = turnBack(q, this.p[o] - position[0], this.p[o + 1] - position[1], this.p[o + 2] - position[2]);
      j[0] = x + offset[0];
      j[1] = y + offset[1];
      j[2] = z + offset[2];
    });
  }

  private step(): void {
    const { p, was } = this;
    for (let k = 0; k < N; k++) {
      const o = 3 * k;
      for (let i = 0; i < 3; i++) {
        const now = p[o + i], v = clamp((now - was[o + i]) * 0.9985, -0.6, 0.6);
        was[o + i] = now;
        p[o + i] = now + v - (i === 2 ? 9.81 * STEP * STEP : 0);
      }
    }
    for (let pass = 0; pass < PASSES; pass++) {
      for (const b of this.bones) this.pull(b.a, b.b, b.l, 1, false);
      for (const b of this.apart) this.pull(b.a, b.b, b.l, 0.6, true);
    }
    for (let k = 0; k < N; k++) this.touch(k);
  }

  private pull(a: number, b: number, l: number, share: number, apart: boolean): void {
    const { p } = this, i = 3 * a, j = 3 * b;
    const x = p[j] - p[i], y = p[j + 1] - p[i + 1], z = p[j + 2] - p[i + 2], d = Math.hypot(x, y, z);
    if (d < 1e-6 || (apart && d >= l)) return;
    const s = (0.5 * share * (d - l)) / d;
    p[i] += x * s;
    p[i + 1] += y * s;
    p[i + 2] += z * s;
    p[j] -= x * s;
    p[j + 1] -= y * s;
    p[j + 2] -= z * s;
  }

  /** Le sol, avec son frottement, et les murs. */
  private touch(k: number): void {
    const { p, was } = this, o = 3 * k;
    const dx = p[o] - was[o], dy = p[o + 1] - was[o + 1], dz = p[o + 2] - was[o + 2];
    if (dx * dx + dy * dy > 1e-6) {
      const free = this.statics.clearShare(was[o], was[o + 1], was[o + 2], dx, dy, dz, this.radius[k]);
      if (free < 1) {
        // Le mur l'arrête : il retombe le long.
        p[o] = was[o] + dx * free * 0.9;
        p[o + 1] = was[o + 1] + dy * free * 0.9;
        was[o] = p[o];
        was[o + 1] = p[o + 1];
      }
    }
    const g = this.map.ground(p[o], p[o + 1], this.sample), n = g.normal;
    const depth = this.radius[k] - (p[o + 2] - g.height) * n[2];
    if (depth <= 0) return;
    const lift = Math.min(depth, 0.08);
    for (let i = 0; i < 3; i++) p[o + i] += n[i] * lift;
    const mx = p[o] - was[o], my = p[o + 1] - was[o + 1], mz = p[o + 2] - was[o + 2];
    const along = mx * n[0] + my * n[1] + mz * n[2];
    const sx = mx - along * n[0], sy = my - along * n[1], sz = mz - along * n[2], slide = Math.hypot(sx, sy, sz);
    // Un frottement de position : ce que la poussée du sol permet de retenir. Et ce qui rebondit s'éteint.
    const hold = slide > 1e-9 ? Math.min(1, (FRICTION * lift) / slide) : 0;
    p[o] -= sx * hold;
    p[o + 1] -= sy * hold;
    p[o + 2] -= sz * hold;
    if (along > 0) for (let i = 0; i < 3; i++) was[o + i] += n[i] * along * 0.85;
  }
}

/** Du repère de la caisse au monde (quaternion w, x, y, z), et retour. */
function turn(q: ArrayLike<number>, x: number, y: number, z: number, sign = 1): [number, number, number] {
  const w = q[0], a = sign * q[1], b = sign * q[2], c = sign * q[3];
  const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  return [x + w * tx + (b * tz - c * ty), y + w * ty + (c * tx - a * tz), z + w * tz + (a * ty - b * tx)];
}
const turnBack = (q: ArrayLike<number>, x: number, y: number, z: number): [number, number, number] => turn(q, x, y, z, -1);
