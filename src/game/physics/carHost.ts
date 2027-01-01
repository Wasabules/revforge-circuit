// La caisse d'une voiture, tenue par le jeu : un solide à six degrés de liberté, masse et inertie du montage, intégré en Euler semi-implicite.
// À chaque pas, la brique véhicule de Revforge reçoit l'état de la caisse et le sol sous chaque roue, et rend la force et le couple à
// appliquer dans ce même pas. Les chocs s'ajoutent entre les vitesses et les positions (world.ts).
import type { Revforge, RevforgeVehicle, TyreName, VehicleInput, VehicleOutput } from '#revforge';
import { engineFor, physicsFor, presetOf } from '../../cars/library.ts';
import { hasPedal, isTwoWheeler, type BodyId, type CarPhysics } from '../../cars/physics.ts';
import { carJson, isTuned, type Changes } from '../../cars/tuning.ts';
import type { GameMap } from '../../maps/types.ts';
import { Body } from './body.ts';
import { clamp, cross, orientationOn, rotate, spinBody, unrotate, type Vec } from './linear.ts';
import { DRIFT, HANDLING, baseTyre, gripFactor, speedShare, type Handling, type RealTyre } from '../sim/handling.ts';
import { carShape, type Shape } from './shapes.ts';
import { WheelProbe, groundSample, wheelContact, type WheelContact } from './wheelGround.ts';

export const GRAVITY = 9.81;
/** L'amortissement à l'arrêt (1/s) : environ le quart de l'amortissement critique d'une caisse sur quatre carcasses (4 Hz). */

export interface CarSetup {
  body: BodyId;
  /** Le moteur, donc le préréglage (`CAR_ENGINES`) ; absent, celui d'origine. */
  engine?: string;
  /** Ce que le joueur a changé à ce préréglage (src/cars/tuning.ts). */
  tuning?: Changes;
  /** Les pneus du jeu (handling.ts) ; absents, ceux de la voiture. */
  tyre?: RealTyre;
  /** Les détonations à la coupure : celles du préréglage, ou un réglage de Revforge. */
  pops?: 'off' | 'light' | 'strong';
  paint?: number;
  /** Sa carrosserie, quand le dessin en a plusieurs : la physique n'en sait rien. */
  style?: number;
}

/** La voiture demandée, au format de la bibliothèque : le préréglage tel quel, ou lui avec les réglages choisis. */
export function vehicleOptions(setup: CarSetup): { preset: string; tyre?: TyreName } | { json: Record<string, unknown>; tyre?: TyreName } {
  const preset = engineFor(setup.body, setup.engine);
  const tyre = baseTyre(setup.tyre ?? 'body');
  if (setup.pops === undefined && !isTuned(setup.tuning)) return { preset, tyre };
  const json = isTuned(setup.tuning) ? carJson(presetOf(preset), setup.tuning) : { ...presetOf(preset) };
  return { json: setup.pops === undefined ? json : { ...json, pops: setup.pops }, tyre };
}

export interface HostControls {
  steeringWheelRad: number;
  throttle: number;
  brake: number;
  handbrake: number;
  ignitionOff: boolean;
}

/** La bande que touche un pneu de moto (m). */
const BIKE_PATCH = 0.08;

/** Reculer un scooter avec les pieds : au pas (m/s), d'une poussée (N) que tient un adulte assis. Des ordres de grandeur supposés. */
const WALK_MS = 1.1, WALK_N = 350, WALK_GAIN = 500;

export class CarHost {
  readonly body = new Body();
  readonly vehicle: RevforgeVehicle;
  readonly physics: CarPhysics;
  readonly shape: Shape;
  /** Une moto : deux roues (0 et 2 ; 1 et 3 en sont les jumelles), un pilote, et rien de ce que le jeu ajoute à une voiture. */
  readonly bike: boolean;
  /** Un variateur à galets n'a pas de marche arrière : son pilote recule en poussant des pieds, de 0 à 1 (monté sur une voiture, à la main). */
  readonly footed: boolean;
  /** Sa boîte a une pédale d'embrayage, ou sa poignée. */
  readonly pedal: boolean;
  walk = 0;
  readonly controls: HostControls = { steeringWheelRad: 0, throttle: 0, brake: 0, handbrake: 0, ignitionOff: false };
  out: VehicleOutput;
  /** Le style de conduite et les pneus : ce qu'ils ajoutent à l'adhérence de chaque sol. */
  handling: Handling = 'real';
  /** Le contrôle de stabilité : le rappel en lacet du style n'agit qu'avec lui. */
  stability = true;
  /** La glisse voulue (slide.ts) : sa part, et le glissement de l'arrière à tenir (rad). */
  slide = 0;
  slideTarget = 0;
  tyre: RealTyre;
  readonly contacts: WheelContact[] = [wheelContact(), wheelContact(), wheelContact(), wheelContact()];
  private readonly probes: WheelProbe[];
  private readonly input: VehicleInput;
  private readonly invSprung: number;
  private readonly inertia: [number, number, number];
  private readonly w: Vec = [0, 0, 0];
  private readonly center: Vec = [0, 0, 0];
  private readonly forward: Vec = [0, 0, 0];
  private readonly up: Vec = [0, 0, 0];
  private readonly axle: Vec = [0, 0, 0];
  private readonly tmp: Vec = [0, 0, 0];
  private readonly sample = groundSample();

  constructor(
    readonly library: Revforge,
    readonly setup: CarSetup,
    private map: GameMap,
  ) {
    this.vehicle = library.createVehicle(vehicleOptions(setup));
    this.tyre = setup.tyre ?? 'body';
    this.physics = physicsFor(library, this.vehicle, engineFor(setup.body, setup.engine), setup.tuning);
    this.shape = carShape(this.physics);
    this.bike = isTwoWheeler(this.physics.body);
    this.footed = this.physics.preset.boxKind === 'rollers';
    this.pedal = hasPedal(this.physics.preset);
    const m = this.vehicle.mount;
    this.invSprung = 1 / m.sprungMassKg;
    this.inertia = [...m.inertia];
    // Aux chocs, les roues comptent : la voiture entière, ses masses non suspendues à leurs places.
    const b = this.body;
    b.invMass = 1 / m.massKg;
    const unsprung = (m.massKg - m.sprungMassKg) / 4;
    const total = [...m.inertia];
    for (let i = 0; i < 4; i++) {
      const [x, y, z] = m.attachment[i];
      total[0] += unsprung * (y * y + z * z);
      total[1] += unsprung * (x * x + z * z);
      total[2] += unsprung * (x * x + y * y);
    }
    for (let i = 0; i < 3; i++) b.invInertia[i] = 1 / total[i];
    b.radius = 0.5 * Math.hypot(m.bodyLengthM, m.bodyWidthM, m.bodyHeightM) + 0.4;
    this.probes = [0, 1, 2, 3].map((i) => new WheelProbe(map, m.tyreRadiusM[i < 2 ? 0 : 1], this.bike ? BIKE_PATCH : this.physics.tyreWidth[i < 2 ? 0 : 1]));
    this.input = { dt: 0, body: { position: [0, 0, 0], orientation: [1, 0, 0, 0], velocity: [0, 0, 0], angularVelocity: [0, 0, 0] }, gravity: [0, 0, -GRAVITY], controls: this.controls, ground: this.contacts };
    this.out = this.vehicle.output();
  }

  setMap(map: GameMap): void {
    this.map = map;
    for (const p of this.probes) p.setMap(map);
  }

  /** Pose la voiture sur le sol, à plat sur sa pente, suspensions à l'équilibre, roulant à `speed`. */
  place(x: number, y: number, heading: number, speed = 0): void {
    const m = this.vehicle.mount;
    const g = this.map.ground(x, y, this.sample);
    // La pente sous la voiture entière, lue sous ses roues : la normale d'un point peut être celle d'un bord.
    const c = Math.cos(heading), s = Math.sin(heading);
    let front = 0, rear = 0, left = 0, right = 0;
    for (let i = 0; i < 4; i++) {
      const lx = m.axleXM[i < 2 ? 0 : 1], ly = (i % 2 === 0 ? 1 : -1) * m.halfTrackM[i < 2 ? 0 : 1];
      const h = this.map.ground(x + c * lx - s * ly, y + s * lx + c * ly, this.sample).height;
      if (i < 2) front += h / 2;
      else rear += h / 2;
      if (i % 2 === 0) left += h / 2;
      else right += h / 2;
    }
    const gx = (front - rear) / m.wheelbaseM, gy = this.bike ? 0 : (left - right) / (m.halfTrackM[0] + m.halfTrackM[1]);
    const n: Vec = [-gx * c + gy * s, -gx * s - gy * c, 1];
    const l = Math.hypot(n[0], n[1], n[2]);
    for (let i = 0; i < 3; i++) n[i] /= l;
    const q = orientationOn(n, heading);
    const share = -m.axleXM[1] / (m.axleXM[0] - m.axleXM[1]);
    const base = share * front + (1 - share) * rear;
    const b = this.body;
    void g;
    b.position[0] = x + n[0] * m.rideHeightM;
    b.position[1] = y + n[1] * m.rideHeightM;
    b.position[2] = base + n[2] * m.rideHeightM;
    for (let i = 0; i < 4; i++) b.orientation[i] = q[i];
    rotate(this.tmp, q, [speed, 0, 0]);
    for (let i = 0; i < 3; i++) {
      b.velocity[i] = this.tmp[i];
      b.angular[i] = 0;
      b.push[i] = 0;
      b.turn[i] = 0;
    }
    b.impact = 0;
    b.refresh();
    this.vehicle.place({ position: b.position as [number, number, number], orientation: b.orientation as [number, number, number, number], velocity: b.velocity as [number, number, number], angularVelocity: [0, 0, 0] });
    this.out = this.vehicle.output(this.out);
  }

  /** Le sol sous chaque roue, au milieu du pas qui vient. */
  private probeWheels(dt: number): void {
    const b = this.body, q = b.orientation;
    const reach = this.vehicle.mount.rayLengthM;
    const fast = 1 + HANDLING[this.handling].fast * speedShare(this.forwardSpeed);
    if (this.bike) {
      this.probeTyres(dt, fast);
      return;
    }
    rotate(this.up, q, UP);
    for (let i = 0; i < 4; i++) {
      const w = this.out.wheels[i];
      rotate(this.center, q, w.center);
      // Le centre de la roue tourne avec la caisse et coulisse le long de son axe ; le plan est pris là où il sera au milieu du pas.
      cross(this.tmp, b.angular, this.center);
      for (let k = 0; k < 3; k++) this.center[k] += b.position[k] + 0.5 * dt * (b.velocity[k] + this.tmp[k] + this.up[k] * w.travelMs);
      const c = Math.cos(w.steer), s = Math.sin(w.steer);
      this.tmp[0] = c;
      this.tmp[1] = s;
      this.tmp[2] = 0;
      rotate(this.forward, q, this.tmp);
      this.tmp[0] = -s;
      this.tmp[1] = c;
      rotate(this.axle, q, this.tmp);
      const probe = this.probes[i];
      probe.probe(this.contacts[i], this.center, this.forward, this.up, this.axle, reach);
      this.contacts[i].grip *= fast * gripFactor(this.tyre, this.handling, probe.ground, probe.snow, probe.ice);
      if (i > 1 && this.slide > 0) this.contacts[i].grip *= 1 - this.slide * (1 - HANDLING[this.handling].slide.rear);
    }
  }

  /**
   * Le sol sous une moto : son pneu est un tore, qui touche par son flanc quand elle se penche. Le point bas du tore est sondé par une roue d'aplomb,
   * au milieu du pas ; le plan rendu passe par lui, quelle que soit l'inclinaison, la cabrade ou la chute.
   */
  private probeTyres(dt: number, fast: number): void {
    const b = this.body, q = b.orientation, m = this.vehicle.mount;
    for (let a = 0; a < 2; a++) {
      const i = 2 * a, w = this.out.wheels[i], R = m.tyreRadiusM[a], crown = this.physics.tyreWidth[a] / 2;
      rotate(this.center, q, w.center);
      cross(this.tmp, b.angular, this.center);
      for (let k = 0; k < 3; k++) this.center[k] += b.position[k] + 0.5 * dt * (b.velocity[k] + this.tmp[k]);
      const c = Math.cos(w.steer), s = Math.sin(w.steer);
      this.tmp[0] = -s;
      this.tmp[1] = c;
      this.tmp[2] = 0;
      rotate(this.axle, q, this.tmp);
      // Le bas de la roue dans son plan : la verticale, privée de ce qu'elle a le long de l'axe.
      const az = this.axle[2], across = Math.sqrt(Math.max(1 - az * az, 1e-4)), core = (R - crown) / across;
      this.center[0] += az * this.axle[0] * core;
      this.center[1] += az * this.axle[1] * core;
      this.center[2] += (az * az - 1) * core - crown + R;
      // L'avant de la roue, à plat ; cabrée à la verticale, il reste celui de l'axe.
      this.forward[0] = this.axle[1] / across;
      this.forward[1] = -this.axle[0] / across;
      this.forward[2] = 0;
      this.axle[0] = -this.forward[1];
      this.axle[1] = this.forward[0];
      this.axle[2] = 0;
      const probe = this.probes[i], contact = this.contacts[i], twin = this.contacts[i + 1];
      probe.probe(contact, this.center, this.forward, UP, this.axle, m.rayLengthM);
      contact.grip *= fast * gripFactor(this.tyre, this.handling, probe.ground, probe.snow, probe.ice);
      twin.hit = contact.hit;
      twin.surface = contact.surface;
      twin.distanceM = contact.distanceM;
      twin.grip = contact.grip;
      for (let k = 0; k < 3; k++) {
        twin.point[k] = contact.point[k];
        twin.normal[k] = contact.normal[k];
      }
    }
  }

  /** Le sol, la brique, puis les vitesses de la caisse à la fin du pas ; les positions attendent les chocs (`move`). */
  accelerate(dt: number): void {
    const b = this.body;
    this.probeWheels(dt);
    const input = this.input;
    input.dt = dt;
    const s = input.body;
    for (let i = 0; i < 3; i++) {
      s.position[i] = b.position[i];
      s.velocity![i] = b.velocity[i];
      s.angularVelocity![i] = b.angular[i];
    }
    for (let i = 0; i < 4; i++) s.orientation[i] = b.orientation[i];
    this.out = this.vehicle.step(input, this.out);
    const f = this.out.force, q = b.orientation;
    b.velocity[0] += f[0] * this.invSprung * dt;
    b.velocity[1] += f[1] * this.invSprung * dt;
    b.velocity[2] += (f[2] * this.invSprung - GRAVITY) * dt;
    // L'appui du jeu : il presse la caisse sur ses roues, tant qu'elles touchent.
    const press = this.bike ? 0 : HANDLING[this.handling].downforce;
    if (press > 0 && this.out.wheels.some((w) => w.contact)) {
      const a = b.axes, k = press * speedShare(this.forwardSpeed) * GRAVITY * dt;
      b.velocity[0] -= a[6] * k;
      b.velocity[1] -= a[7] * k;
      b.velocity[2] -= a[8] * k;
    }
    if (this.walk > 0 && !this.fallen) {
      // Au pas, sans forcer : au-delà d'une certaine pente, il n'y arrive plus.
      const a = b.axes, l = Math.hypot(a[0], a[1]) || 1, k = clamp((-WALK_MS * this.walk - this.forwardSpeed) * WALK_GAIN, -WALK_N, 0) * this.invSprung * dt;
      b.velocity[0] += (a[0] / l) * k;
      b.velocity[1] += (a[1] / l) * k;
    }
    // L'équation d'Euler, dans le repère de la caisse.
    const w = unrotate(this.w, q, b.angular);
    const tau = unrotate(this.tmp, q, this.out.torque);
    this.steady(tau, w, f);
    const [ix, iy, iz] = this.inertia;
    const ax = (tau[0] - (w[1] * iz * w[2] - w[2] * iy * w[1])) / ix;
    const ay = (tau[1] - (w[2] * ix * w[0] - w[0] * iz * w[2])) / iy;
    const az = (tau[2] - (w[0] * iy * w[1] - w[1] * ix * w[0])) / iz;
    w[0] += ax * dt;
    w[1] += ay * dt;
    w[2] += az * dt;
    rotate(b.angular, q, w);
  }

  /** Ce que le style ajoute aux moments de la caisse (son repère) : moins de roulis, et le rappel d'un arrière qui part. */
  private steady(tau: Vec, w: Vec, f: readonly number[]): void {
    const h = HANDLING[this.handling], a = this.body.axes, v = this.body.velocity;
    if (this.bike || h.level === 0 || !this.out.wheels.some((o) => o.contact)) return;
    const side = f[0] * a[3] + f[1] * a[4] + f[2] * a[5];
    // La part de la pesanteur en travers (un dévers) ne fait pas rouler la caisse : seule la force des pneus la couche.
    tau[0] -= h.level * this.vehicle.mount.rideHeightM * side;
    const along = v[0] * a[0] + v[1] * a[1] + v[2] * a[2];
    if (this.slide > 0 && along > 2) {
      // Tenue à l'angle voulu, en tournant au rythme de sa trajectoire ; bornée : un tête-à-queue lancé trop fort reste un tête-à-queue.
      const { hold } = h.slide, path = (side * this.invSprung) / along;
      const pull = clamp(hold * (this.rearSlip - this.slideTarget) + 1.4 * Math.sqrt(hold) * (path - w[2]), -5, 5);
      tau[2] += this.slide * Math.min((along - 2) / 4, 1) * this.inertia[2] * pull;
      return;
    }
    if (!this.stability || along < 6) return;
    const drift = this.rearSlip;
    const beyond = Math.abs(drift) - DRIFT;
    if (beyond <= 0) return;
    // Vers le cap où va la voiture, et de moins en moins vite à mesure qu'elle y revient.
    const fade = Math.min((along - 6) / 6, 1);
    tau[2] += fade * this.inertia[2] * (h.catchYaw * Math.min(beyond, 0.5) * Math.sign(drift) - (w[2] * drift < 0 ? 2.5 * w[2] : 0));
  }

  /** Les positions, des vitesses de fin de pas (chocs compris) et des vitesses fantômes. */
  move(dt: number): void {
    const b = this.body;
    const v = b.velocity, p = b.push;
    // Un garde-fou : rien ne dépasse ces vitesses, quoi qu'il arrive dans un choc.
    const speed = Math.hypot(v[0], v[1], v[2]);
    if (speed > 160) for (let i = 0; i < 3; i++) v[i] *= 160 / speed;
    const spin = Math.hypot(b.angular[0], b.angular[1], b.angular[2]);
    if (spin > 20) for (let i = 0; i < 3; i++) b.angular[i] *= 20 / spin;
    for (let i = 0; i < 3; i++) b.position[i] += (v[i] + p[i]) * dt;
    const q = b.orientation;
    for (let i = 0; i < 3; i++) this.tmp[i] = b.angular[i] + b.turn[i];
    const local = unrotate(this.w, q, this.tmp);
    const real = unrotate(this.tmp, q, b.angular);
    const rx = real[0], ry = real[1], rz = real[2];
    spinBody(q, local[0], local[1], local[2], dt);
    this.tmp[0] = rx;
    this.tmp[1] = ry;
    this.tmp[2] = rz;
    rotate(b.angular, q, this.tmp);
    for (let i = 0; i < 3; i++) p[i] = b.turn[i] = 0;
    b.refresh();
  }

  /**
   * Ce que l'arrière glisse (rad) : l'angle entre l'essieu arrière et sa trajectoire. Celui de la caisse ne le dit pas : dans une épingle prise au pas,
   * il fait 15° sans que rien ne glisse.
   */
  get rearSlip(): number {
    const a = this.body.axes, v = this.body.velocity, r = this.body.angular;
    const along = v[0] * a[0] + v[1] * a[1] + v[2] * a[2], across = v[0] * a[3] + v[1] * a[4] + v[2] * a[5];
    return Math.atan2(across + this.physics.axleX[1] * (r[0] * a[6] + r[1] * a[7] + r[2] * a[8]), Math.max(Math.abs(along), 1));
  }
  /** La vitesse en avant de la caisse (m/s). */
  get forwardSpeed(): number {
    const a = this.body.axes, v = this.body.velocity;
    return a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
  }
  /** Tombée : elle glisse sur son flanc, son pilote à terre. */
  get fallen(): boolean {
    return this.out.rider?.fallen ?? false;
  }
  get heading(): number {
    return Math.atan2(this.body.axes[1], this.body.axes[0]);
  }

  destroy(): void {
    this.vehicle.destroy();
  }
}

const UP: Vec = [0, 0, 1];
