// Le banc : la voiture posée sur quatre vérins par la brique véhicule (RevforgeVehicle). Le banc est l'hôte : il tient la caisse (un solide),
// lui applique la force et le couple que rend la brique, et donne à chaque roue un sol qui monte et descend, sur un tapis qui peut défiler.
import type { GroundContact, Revforge, RevforgeVehicle, VehicleInput, VehicleOutput } from '#revforge';
import { CAR_PRESETS, stateFromOutput, type BodyId, type CarPhysics, type CarVisualState } from '../cars/index.ts';

export const BENCH_MODES = ['heave', 'roll', 'pitch', 'warp', 'bumps', 'random'] as const;
export type BenchMode = (typeof BENCH_MODES)[number];

export interface BenchInput {
  mode: BenchMode;
  /** Amplitude (m) et fréquence (Hz) des vérins ; vitesse du tapis (m/s). */
  amplitude: number;
  frequency: number;
  belt: number;
  steer: number;
  brake: number;
}

const STEP = 1 / 240;
const G = 9.81;

export class Bench {
  readonly vehicle: RevforgeVehicle;
  readonly heights = [0, 0, 0, 0];
  out: VehicleOutput | undefined;
  private readonly body = { position: [0, 0, 0] as [number, number, number], orientation: [1, 0, 0, 0] as [number, number, number, number], velocity: [0, 0, 0] as [number, number, number], angularVelocity: [0, 0, 0] as [number, number, number] };
  private time = 0;
  private late = 0;
  private gain = 0;
  private readonly noise = [0, 0, 0, 0].map(() => ({ a: 0, b: 0 }));
  private seed = 1;
  private readonly input: VehicleInput;

  constructor(library: Revforge, readonly id: BodyId, readonly physics: CarPhysics) {
    this.vehicle = library.createVehicle({ preset: CAR_PRESETS[id] });
    const m = this.vehicle.mount;
    this.body.position = [physics.offset[0], 0, m.rideHeightM];
    this.vehicle.place(this.body);
    this.input = {
      dt: STEP,
      body: this.body,
      gravity: [0, 0, -G],
      controls: { steeringWheelRad: 0, throttle: 0, brake: 0, ignitionOff: true },
      ground: [0, 1, 2, 3].map((): GroundContact => ({ hit: true, surface: 'asphalt', distanceM: 0, point: [0, 0, 0], normal: [0, 0, 1], velocity: [0, 0, 0], grip: 1 })),
    };
    this.vehicle.setSelector('neutral');
  }

  private random(): number {
    // Un tirage reproductible : le banc se rejoue.
    this.seed = (this.seed * 16807) % 2147483647;
    return (this.seed / 2147483647) * 2 - 1;
  }

  private posts(b: BenchInput, dt: number): void {
    this.time += dt;
    // Le banc se lève doucement : pas de choc au départ.
    this.gain += (1 - this.gain) * Math.min(1, dt * 2);
    const w = 2 * Math.PI * b.frequency, A = b.amplitude * this.gain;
    for (let i = 0; i < 4; i++) {
      const left = i % 2 === 0 ? 1 : -1, front = i < 2 ? 1 : -1;
      let z = 0, v = 0;
      const sine = (s: number): void => {
        z = s * A * Math.sin(w * this.time);
        v = s * A * w * Math.cos(w * this.time);
      };
      if (b.mode === 'heave') sine(1);
      else if (b.mode === 'roll') sine(left);
      else if (b.mode === 'pitch') sine(front);
      else if (b.mode === 'warp') sine(left * front);
      else if (b.mode === 'bumps') {
        // Une bosse en cosinus, qui passe sous les roues avant puis arrière à la vitesse du tapis.
        const speed = Math.max(b.belt, 3);
        const length = 0.9, gap = Math.max(1.5, speed / Math.max(b.frequency, 0.2));
        const at = (this.time * speed + (front > 0 ? 0 : -this.physics.wheelbase) + (left > 0 ? 0 : -0.35)) % gap;
        const s = at < 0 ? at + gap : at;
        if (s < length) {
          const u = (2 * Math.PI * s) / length;
          z = 0.5 * 2 * A * (1 - Math.cos(u));
          v = A * Math.sin(u) * ((2 * Math.PI) / length) * speed;
        }
      } else {
        const n = this.noise[i];
        const k = 2 * Math.PI * b.frequency * 0.8;
        const target = this.random() * 5.5 * A;
        n.a += (target - n.a) * Math.min(1, k * dt * 3);
        const before = n.b;
        n.b += (n.a - n.b) * Math.min(1, k * dt * 3);
        z = n.b;
        v = (n.b - before) / dt;
      }
      this.heights[i] = z;
      const g = this.input.ground[i];
      g.point![2] = z;
      g.velocity![0] = -b.belt;
      g.velocity![2] = v;
    }
  }

  /** Avance le banc de `seconds` par pas de 1/240 s. */
  advance(seconds: number, b: BenchInput): void {
    this.late = Math.min(this.late + seconds, 0.1);
    const m = this.vehicle.mount;
    while (this.late >= STEP) {
      this.late -= STEP;
      this.posts(b, STEP);
      const c = this.input.controls!;
      c.steeringWheelRad = b.steer * this.physics.steeringRatio;
      c.brake = b.brake;
      const out = (this.out = this.vehicle.step(this.input, this.out));
      const { position: p, orientation: q, velocity: v, angularVelocity: w } = this.body;
      // La caisse : Euler semi-implicite. Les cales la tiennent en long, en travers et en lacet.
      v[2] += (out.force[2] / m.sprungMassKg - G) * STEP;
      v[0] = v[1] = 0;
      const tb = toBody(q, out.torque), wb = toBody(q, w);
      const I = m.inertia;
      const dw = [0, 1, 2].map((k) => (tb[k] - (wb[(k + 1) % 3] * I[(k + 2) % 3] * wb[(k + 2) % 3] - wb[(k + 2) % 3] * I[(k + 1) % 3] * wb[(k + 1) % 3])) / I[k]);
      for (let k = 0; k < 3; k++) wb[k] += dw[k] * STEP;
      const ww = toWorld(q, wb);
      w[0] = ww[0];
      w[1] = ww[1];
      w[2] = 0;
      p[2] += v[2] * STEP;
      const [qw, qx, qy, qz] = q;
      q[0] += 0.5 * STEP * (-w[0] * qx - w[1] * qy - w[2] * qz);
      q[1] += 0.5 * STEP * (w[0] * qw + w[1] * qz - w[2] * qy);
      q[2] += 0.5 * STEP * (-w[0] * qz + w[1] * qw + w[2] * qx);
      q[3] += 0.5 * STEP * (w[0] * qy - w[1] * qx + w[2] * qw);
      const l = Math.hypot(q[0], q[1], q[2], q[3]);
      for (let k = 0; k < 4; k++) q[k] /= l;
    }
  }

  get pose(): { position: readonly number[]; orientation: readonly number[] } {
    return this.body;
  }

  read(into: CarVisualState): void {
    if (this.out) stateFromOutput(this.physics, this.out, into, { orientation: this.body.orientation, position: this.body.position });
  }

  dispose(): void {
    this.vehicle.destroy();
  }
}

type Q = readonly number[];
function turn(w: number, x: number, y: number, z: number, v: readonly number[]): [number, number, number] {
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
}
const toWorld = (q: Q, v: readonly number[]): [number, number, number] => turn(q[0], q[1], q[2], q[3], v);
const toBody = (q: Q, v: readonly number[]): [number, number, number] => turn(q[0], -q[1], -q[2], -q[3], v);
