// Une vraie voiture de la bibliothèque sur une carte, sans navigateur : la caisse intégrée en Euler semi-implicite à 1/240 s comme dans un jeu, le
// sol sondé sous chaque roue, et un pilote simple qui suit le tracé (point visé, vitesse tirée des rayons).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadRevforge, type BodyName, type GroundContact, type Revforge, type RevforgeVehicle, type TyreName, type Vec3, type VehicleOutput } from '#revforge';
import type { GameMap, GroundSample, Pose, Route } from '../src/maps/types.ts';

let cached: Promise<Revforge> | null = null;
export const library = (): Promise<Revforge> => (cached ??= loadRevforge(readFileSync(fileURLToPath(new URL('../vendor/revforge/revforge.wasm', import.meta.url)))));

type Q = [number, number, number, number];
export const rotate = (q: readonly number[], v: readonly number[]): Vec3 => {
  const [w, x, y, z] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)];
};
export const unrotate = (q: readonly number[], v: readonly number[]): Vec3 => rotate([q[0], -q[1], -q[2], -q[3]], v);

export class Host {
  readonly vehicle: RevforgeVehicle;
  readonly map: GameMap;
  readonly dt = 1 / 240;
  position: Vec3 = [0, 0, 0];
  orientation: Q = [1, 0, 0, 0];
  velocity: Vec3 = [0, 0, 0];
  spin: Vec3 = [0, 0, 0];
  time = 0;
  out!: VehicleOutput;
  readonly contacts: Required<GroundContact>[] = [0, 1, 2, 3].map(() => ({ hit: false, surface: 'asphalt', distanceM: 0, point: [0, 0, 0] as Vec3, normal: [0, 0, 1] as Vec3, velocity: [0, 0, 0] as Vec3, grip: 1 }));
  private readonly sample: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'asphalt', grip: 1 };

  constructor(revforge: Revforge, map: GameMap, o: { preset: string; body?: BodyName; tyre?: TyreName }) {
    this.vehicle = revforge.createVehicle(o);
    this.map = map;
  }

  place(p: Pose, speed = 0): void {
    const g = this.map.ground(p.position[0], p.position[1], this.sample);
    const n = g.normal;
    const h = p.heading;
    // x le long de la piste, z selon la normale.
    const t: Vec3 = [Math.cos(h), Math.sin(h), 0];
    const dot = t[0] * n[0] + t[1] * n[1];
    const x: Vec3 = [t[0] - dot * n[0], t[1] - dot * n[1], -dot * n[2]];
    const l = Math.hypot(...x);
    x[0] /= l; x[1] /= l; x[2] /= l;
    const y: Vec3 = [n[1] * x[2] - n[2] * x[1], n[2] * x[0] - n[0] * x[2], n[0] * x[1] - n[1] * x[0]];
    const m = [x, y, n];
    const tr = m[0][0] + m[1][1] + m[2][2];
    const w = 0.5 * Math.sqrt(Math.max(0, 1 + tr));
    this.orientation = [w, (m[1][2] - m[2][1]) / (4 * w), (m[2][0] - m[0][2]) / (4 * w), (m[0][1] - m[1][0]) / (4 * w)];
    const ride = this.vehicle.mount.rideHeightM;
    this.position = [p.position[0] + n[0] * ride, p.position[1] + n[1] * ride, g.height + n[2] * ride];
    this.velocity = [x[0] * speed, x[1] * speed, x[2] * speed];
    this.spin = [0, 0, 0];
    this.vehicle.place({ position: this.position, orientation: this.orientation, velocity: this.velocity, angularVelocity: this.spin });
    this.out = this.vehicle.output();
  }

  /** Le contact d'un rayon qui descend le long de l'axe de la suspension : le plan du sol là où il le traverse. */
  private probe(i: number): void {
    const c = this.contacts[i];
    const { mount } = this.vehicle;
    const o = rotate(this.orientation, mount.attachment[i]);
    o[0] += this.position[0]; o[1] += this.position[1]; o[2] += this.position[2];
    const d = rotate(this.orientation, mount.suspensionAxis);
    let t = mount.rayLengthM;
    for (let k = 0; k < 4; k++) {
      const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
      const g = this.map.ground(x, y, this.sample);
      const n = g.normal;
      const gap = (z - g.height) * n[2];
      const towards = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
      t -= gap / towards;
    }
    const g = this.map.ground(o[0] + d[0] * t, o[1] + d[1] * t, this.sample);
    c.hit = t <= mount.rayLengthM && t > -0.5;
    c.distanceM = t;
    c.point[0] = o[0] + d[0] * t; c.point[1] = o[1] + d[1] * t; c.point[2] = g.height;
    c.normal[0] = g.normal[0]; c.normal[1] = g.normal[1]; c.normal[2] = g.normal[2];
    c.surface = g.surface;
    c.grip = g.grip;
  }

  step(controls: { steeringWheelRad: number; throttle: number; brake: number; handbrake?: number }): void {
    const { vehicle, dt } = this;
    for (let i = 0; i < 4; i++) this.probe(i);
    this.out = vehicle.step({ dt, body: { position: this.position, orientation: this.orientation, velocity: this.velocity, angularVelocity: this.spin }, controls, ground: this.contacts }, this.out);
    const { sprungMassKg: m, inertia } = vehicle.mount;
    const { force, torque } = this.out;
    for (let k = 0; k < 3; k++) this.velocity[k] += (force[k] / m + (k === 2 ? -9.81 : 0)) * dt;
    const w = unrotate(this.orientation, this.spin), tau = unrotate(this.orientation, torque);
    const iw = [inertia[0] * w[0], inertia[1] * w[1], inertia[2] * w[2]];
    const gyro = [w[1] * iw[2] - w[2] * iw[1], w[2] * iw[0] - w[0] * iw[2], w[0] * iw[1] - w[1] * iw[0]];
    for (let k = 0; k < 3; k++) w[k] += ((tau[k] - gyro[k]) / inertia[k]) * dt;
    for (let k = 0; k < 3; k++) this.position[k] += this.velocity[k] * dt;
    const q = this.orientation;
    const dq: Q = [-q[1] * w[0] - q[2] * w[1] - q[3] * w[2], q[0] * w[0] + q[2] * w[2] - q[3] * w[1], q[0] * w[1] - q[1] * w[2] + q[3] * w[0], q[0] * w[2] + q[1] * w[1] - q[2] * w[0]];
    let l = 0;
    for (let k = 0; k < 4; k++) {
      q[k] += 0.5 * dt * dq[k];
      l += q[k] * q[k];
    }
    l = 1 / Math.sqrt(l);
    for (let k = 0; k < 4; k++) q[k] *= l;
    this.spin = rotate(q, w);
    this.time += dt;
  }

  get speed(): number {
    return unrotate(this.orientation, this.velocity)[0];
  }
}

export interface DriveOptions {
  /** L'adhérence que le pilote se permet, en g : en virage, au freinage, à l'accélération. */
  lateral?: number;
  braking?: number;
  top?: number;
  laps?: number;
  /** S'arrête à cette distance parcourue sur le tracé (m). */
  distance?: number;
  maxSeconds?: number;
  /** Un départ lancé (m/s). */
  speed?: number;
}

export interface DriveReport {
  finished: boolean;
  seconds: number;
  meters: number;
  topMs: number;
  /** Écart au tracé (m), au pire. */
  offLine: number;
  /** Le temps le plus long sans aucune roue au sol, et avec au moins deux roues en l'air (s) ; où (m sur le tracé). */
  airborne: number;
  airborneAt: number;
  twoWheelsUp: number;
  twoWheelsUpAt: number;
  /** Le débattement par essieu : compression et détente au pire (m), et où. */
  bump: [number, number];
  rebound: [number, number];
  bumpAt: [number, number];
  reboundAt: [number, number];
  /** La butée : la plus forte force (N), et le temps qu'elle travaille (s). */
  stopN: number;
  stopAt: number;
  stopSeconds: number;
  surfaces: Partial<Record<string, number>>;
  latG: number;
  longG: number;
  /** L'accélération verticale de la caisse (g), gravité retirée : au pire, et efficace. */
  heaveG: number;
  heaveRms: number;
  trace: { s: number; v: number; travel: number[]; contact: boolean[]; z: number }[];
}

const SURFACES = ['asphalt', 'rumbleStrip', 'kerb', 'grass', 'gravel', 'gravelTrap', 'smoothFloor'];

/** Fait rouler une voiture le long d'un tracé ; rend ce qu'elle a vécu. */
export function drive(host: Host, route: Route, o: DriveOptions = {}): DriveReport {
  const line = route.line;
  const n = line.length;
  const at = (i: number): Vec3 => (route.closed ? line[((i % n) + n) % n] : line[Math.max(0, Math.min(n - 1, i))]);
  const lateral = (o.lateral ?? 0.75) * 9.81, braking = (o.braking ?? 0.65) * 9.81, top = o.top ?? 60;
  // L'abscisse, la courbure (cercle par trois points, à ±2), la vitesse permise, puis le freinage remonté.
  const seg = new Float64Array(n), curv = new Float64Array(n), want = new Float64Array(n);
  for (let i = 0; i < n; i++) seg[i] = Math.hypot(at(i + 1)[0] - at(i)[0], at(i + 1)[1] - at(i)[1]);
  for (let i = 0; i < n; i++) {
    const a = at(i - 2), b = at(i), c = at(i + 2);
    const ux = b[0] - a[0], uy = b[1] - a[1], vx = c[0] - b[0], vy = c[1] - b[1];
    const d = Math.hypot(ux, uy) * Math.hypot(vx, vy) * Math.hypot(c[0] - a[0], c[1] - a[1]);
    curv[i] = d > 1e-9 ? (2 * (ux * vy - uy * vx)) / d : 0;
    want[i] = Math.min(top, Math.sqrt(lateral / Math.max(1e-5, Math.abs(curv[i]))));
  }
  for (let pass = 0; pass < 2; pass++) for (let i = n - 1; i >= 0; i--) {
    const j = route.closed ? (i + 1) % n : Math.min(n - 1, i + 1);
    want[i] = Math.min(want[i], Math.sqrt(want[j] * want[j] + 2 * braking * seg[i]));
  }
  const { mount } = host.vehicle;
  const rep: DriveReport = { finished: false, seconds: 0, meters: 0, topMs: 0, offLine: 0, airborne: 0, airborneAt: 0, twoWheelsUp: 0, twoWheelsUpAt: 0, bump: [0, 0], rebound: [0, 0], bumpAt: [0, 0], reboundAt: [0, 0], stopN: 0, stopAt: 0, stopSeconds: 0, surfaces: {}, latG: 0, longG: 0, heaveG: 0, heaveRms: 0, trace: [] };
  // L'indice le plus proche au départ.
  let k = 0, best = Infinity;
  for (let i = 0; i < n; i++) {
    const d = Math.hypot(at(i)[0] - host.position[0], at(i)[1] - host.position[1]);
    if (d < best) {
      best = d;
      k = i;
    }
  }
  let total = 0;
  for (let i = 0; i < n; i++) total += i < n - 1 || route.closed ? seg[i] : 0;
  const goal = o.distance ?? total * (o.laps ?? 1);
  let integral = 0, air = 0, two = 0, heave = 0, steps = 0;
  const t0 = host.time;
  while (host.time - t0 < (o.maxSeconds ?? 600)) {
    const q = host.orientation, p = host.position;
    // Avance le long du tracé.
    for (let guard = 0; guard < 40; guard++) {
      const a = at(k), b = at(k + 1);
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy);
      if (t < 1 || (!route.closed && k >= n - 2)) break;
      rep.meters += seg[((k % n) + n) % n];
      k++;
      if (route.closed && k >= n) k -= n;
    }
    if (rep.meters >= goal || (!route.closed && k >= n - 3)) {
      rep.finished = true;
      break;
    }
    const a = at(k), b = at(k + 1);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const off = ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / l;
    rep.offLine = Math.max(rep.offLine, Math.abs(off));
    const f = rotate(q, [1, 0, 0]);
    const heading = Math.atan2(f[1], f[0]);
    const v = host.speed;
    // Le point visé, devant l'essieu arrière.
    const rear = rotate(q, [mount.axleXM[1], 0, 0]);
    const rx = p[0] + rear[0], ry = p[1] + rear[1];
    let ahead = Math.max(5, Math.abs(v) * 0.42);
    let j = k;
    let target = at(k + 1);
    ahead -= l - ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l;
    while (ahead > 0) {
      j++;
      const c = at(j), d = at(j + 1), sl = Math.hypot(d[0] - c[0], d[1] - c[1]);
      if (sl < 1e-6) break;
      const t = Math.min(1, ahead / sl);
      target = [c[0] + t * (d[0] - c[0]), c[1] + t * (d[1] - c[1]), 0];
      ahead -= sl;
    }
    const tx = target[0] - rx, ty = target[1] - ry, dist = Math.hypot(tx, ty);
    let alpha = Math.atan2(ty, tx) - heading;
    alpha = Math.atan2(Math.sin(alpha), Math.cos(alpha));
    const curvature = (2 * Math.sin(alpha)) / dist;
    // Le sous-virage rattrapé (supposé 2,5° par g, aux roues).
    const road = Math.atan(mount.wheelbaseM * curvature) + (0.045 * v * v * curvature) / 9.81;
    const steer = Math.max(-mount.maxSteerRad, Math.min(mount.maxSteerRad, road)) * mount.steeringRatio;
    const goalV = Math.min(want[((k % n) + n) % n], want[(((k + 1) % n) + n) % n]);
    const e = goalV - v;
    integral = Math.max(-4, Math.min(4, integral + e * host.dt));
    const throttle = Math.max(0, Math.min(1, 0.35 * e + 0.12 * integral));
    const brake = e < -0.4 ? Math.max(0, Math.min(1, 0.22 * (-e - 0.4))) : 0;
    host.step({ steeringWheelRad: steer, throttle: brake > 0 ? 0 : throttle, brake });
    const { wheels } = host.out;
    let up = 0;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i], ax = i < 2 ? 0 : 1;
      if (!w.contact) up++;
      if (w.travelM > rep.bump[ax]) {
        rep.bump[ax] = w.travelM;
        rep.bumpAt[ax] = rep.meters;
      }
      if (-w.travelM > rep.rebound[ax]) {
        rep.rebound[ax] = -w.travelM;
        rep.reboundAt[ax] = rep.meters;
      }
      if (w.bumpStopN > rep.stopN) {
        rep.stopN = w.bumpStopN;
        rep.stopAt = rep.meters;
      }
      const name = SURFACES[w.surface];
      rep.surfaces[name] = (rep.surfaces[name] ?? 0) + host.dt / 4;
    }
    if (wheels.some((w) => w.bumpStopN > 50)) rep.stopSeconds += host.dt;
    air = up === 4 ? air + host.dt : 0;
    two = up >= 2 ? two + host.dt : 0;
    if (air > rep.airborne) {
      rep.airborne = air;
      rep.airborneAt = rep.meters;
    }
    if (two > rep.twoWheelsUp) {
      rep.twoWheelsUp = two;
      rep.twoWheelsUpAt = rep.meters;
    }
    const acc = unrotate(host.orientation, [host.out.force[0] / mount.sprungMassKg, host.out.force[1] / mount.sprungMassKg, host.out.force[2] / mount.sprungMassKg]);
    rep.latG = Math.max(rep.latG, Math.abs(acc[1]) / 9.81);
    rep.longG = Math.max(rep.longG, Math.abs(acc[0]) / 9.81);
    if (host.time - t0 > 1) {
      rep.heaveG = Math.max(rep.heaveG, Math.abs(acc[2] / 9.81 - 1));
      heave += (acc[2] / 9.81 - 1) ** 2;
      steps++;
    }
    rep.topMs = Math.max(rep.topMs, v);
    if (Math.floor((host.time - t0) * 10) !== Math.floor((host.time - t0 - host.dt) * 10)) rep.trace.push({ s: rep.meters, v, travel: wheels.map((w) => w.travelM), contact: wheels.map((w) => w.contact), z: p[2] });
  }
  rep.seconds = host.time - t0;
  rep.heaveRms = Math.sqrt(heave / Math.max(1, steps));
  return rep;
}
