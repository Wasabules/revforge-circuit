// Une partie : le monde physique, le joueur, ses adversaires et le chronomètre, avancés à pas fixe ; et l'instantané qu'en lit l'affichage.
// Rien ici ne sait s'il tourne dans un worker ou dans la page.
import { STATE_FLAGS, type Revforge } from '#revforge';
import type { GameMap, Pose } from '../../maps/types.ts';
import { bodyCamber, unrotate, type V3 } from './visual.ts';
import { vehicleOptions, type CarHost, type CarSetup } from '../physics/carHost.ts';
import { clamp } from '../physics/linear.ts';
import { STEP, World } from '../physics/world.ts';
import { Chrono } from './chrono.ts';
import { RouteDriver } from './driver.ts';
import { racingLine } from './line.ts';
import { CAR, HEAD, MAX_CARS, MAX_PROPS, MAX_SPARKS, PROPS_AT, PROP_SIZE, SNAPSHOT_SIZE, SPARKS_AT, SPARK_SIZE, WHEEL, carAt, wheelAt, type BestLap, type Command, type PlayerInput, type PlayerSettings } from './protocol.ts';

export { DEFAULT_SETTINGS } from './settings.ts';

/** Une pédale de clavier se dose (1/s) : le pied descend en 0,2 s, se lève en 0,12 s. */
const PEDAL_UP = 5, PEDAL_DOWN = 8;
/** Une voiture sur le toit ou sur le flanc, arrêtée : reposée au bout de ce temps (s). */
const ROOF_SECONDS = 3;

interface Seat {
  car: CarHost;
  /** Le côté « visuel » d'un coup : le plus fort depuis le dernier instantané. */
  impact: number;
  roof: number;
  rescues: number;
  driver: RouteDriver | null;
  reversing: boolean;
  hold: number;
  /** Le moteur est calé depuis ce temps (s), ou on le redémarre. */
  stalled: number;
  cranking: number;
}

export interface SimulationOptions {
  cars: CarSetup[];
  settings: PlayerSettings;
  best?: BestLap | null;
  /** Combien des voitures, à partir de la deuxième, ont un pilote. */
  skill?: number;
}

export class Simulation {
  readonly world: World;
  readonly seats: Seat[] = [];
  readonly chrono: Chrono | null;
  readonly input: PlayerInput = { keys: true, steer: 0, throttle: 0, brake: 0, handbrake: 0 };
  settings: PlayerSettings;
  private throttle = 0;
  private brake = 0;
  private keySteer = 0;
  private sparks = 0;
  private readonly spark = new Float64Array(MAX_SPARKS * SPARK_SIZE);
  private propCursor = 0;
  /** Le temps de calcul d'un pas (ms) : moyenne glissante et pire depuis le dernier instantané. */
  stepMs = 0;
  stepWorst = 0;
  steps = 0;

  constructor(
    library: Revforge,
    readonly map: GameMap,
    options: SimulationOptions,
  ) {
    this.world = new World(library, map);
    this.settings = options.settings;
    const route = map.routes[0];
    const skill = options.skill ?? 0.92;
    const line = route && options.cars.length > 1 ? racingLine(map, route, 1) : null;
    options.cars.slice(0, MAX_CARS).forEach((setup, k) => {
      const car = this.world.add(k === 0 ? { ...setup, tyre: options.settings.tyre } : setup);
      const driver = k > 0 && line ? new RouteDriver(line, skill * (1 - 0.025 * ((k * 2) % 5))) : null;
      this.seats.push({ car, impact: 0, roof: 0, rescues: 0, driver, reversing: false, hold: 0, stalled: 0, cranking: 0 });
    });
    this.chrono = route && route.line.length > 2 && route.gates.length ? new Chrono(route, options.best ?? null) : null;
    this.restart();
    this.applySettings(options.settings);
  }

  get player(): CarHost {
    return this.seats[0].car;
  }

  applySettings(settings: PlayerSettings): void {
    const v = this.player.vehicle;
    const tyre = settings.tyre !== this.settings.tyre;
    this.settings = settings;
    if (tyre) {
      // D'autres pneus : la voiture est refaite sous la même poignée, là où elle est, à l'arrêt.
      v.configure(vehicleOptions({ ...this.player.setup, tyre: settings.tyre }));
      const b = this.player.body;
      this.player.place(b.position[0], b.position[1], this.player.heading);
    }
    v.setManual(settings.manual);
    v.setShiftMode(settings.shiftMode);
    v.aids = settings.aids;
    v.setSteeringAssist(settings.steeringAssist);
    if (settings.manual) this.seats[0].reversing = false;
    else this.setReverse(false);
  }

  private setReverse(reverse: boolean): void {
    const s = this.seats[0];
    if (s.reversing !== reverse) {
      s.reversing = reverse;
      s.hold = 0;
    }
    this.player.vehicle.setSelector(reverse ? 'reverse' : 'drive');
  }

  /** Tout le monde au départ : les places de la carte, puis une grille derrière la première. */
  restart(): void {
    const { spawns } = this.map;
    const first = spawns[0];
    this.seats.forEach((s, k) => {
      let p: Pose = spawns[k];
      if (!p) {
        const back = 9 * k;
        const c = Math.cos(first.heading), n = Math.sin(first.heading);
        const lane = k % 2 ? 1.9 : -1.9;
        p = { position: [first.position[0] - c * back - n * lane, first.position[1] - n * back + c * lane, first.position[2]], heading: first.heading };
      }
      s.car.place(p.position[0], p.position[1], p.heading);
      s.driver?.reset(p.position[0], p.position[1]);
      s.roof = 0;
    });
    this.world.props.reset();
    if (!this.settings.manual) this.setReverse(false);
    const b = this.player.body.position;
    this.chrono?.reset(b[0], b[1]);
  }

  /** Remet une voiture sur le tracé, à l'arrêt, hors des autres. */
  rescue(k: number): void {
    const s = this.seats[k];
    const b = s.car.body.position;
    const x = Number.isFinite(b[0]) ? b[0] : this.map.spawns[0].position[0], y = Number.isFinite(b[1]) ? b[1] : this.map.spawns[0].position[1];
    const p = this.map.rescue(x, y);
    const c = Math.cos(p.heading), n = Math.sin(p.heading);
    let px = p.position[0], py = p.position[1];
    const busy = (): boolean => this.seats.some((o) => o !== s && Math.hypot(o.car.body.position[0] - px, o.car.body.position[1] - py) < 5);
    for (const [along, lane] of [[0, 0], [0, 2.6], [0, -2.6], [-8, 0], [-8, 2.6], [8, 0], [-16, 0]]) {
      px = p.position[0] + c * along - n * lane;
      py = p.position[1] + n * along + c * lane;
      if (!busy()) break;
    }
    s.car.place(px, py, p.heading);
    s.driver?.reset(px, py);
    s.roof = 0;
    s.rescues++;
    if (k === 0) {
      if (!this.settings.manual) this.setReverse(false);
      this.chrono?.jump(px, py);
    }
  }

  command(c: Command): void {
    const v = this.player.vehicle;
    switch (c.name) {
      case 'shift': if (this.settings.manual) v.shift(c.direction); break;
      case 'reverse': if (!this.settings.manual) this.setReverse(!this.seats[0].reversing); break;
      case 'crank': this.crank(0); break;
      case 'rescue': this.rescue(0); break;
      case 'restart': this.restart(); break;
      case 'place':
        this.player.place(c.x, c.y, c.heading, c.speed);
        this.seats[0].roof = 0;
        this.chrono?.jump(c.x, c.y);
        break;
    }
  }

  private crank(k: number): void {
    const s = this.seats[k];
    s.car.vehicle.crank();
    s.cranking = 1e-6;
  }

  /** Une boîte automatique arrêtée net par un mur laisse caler son moteur : il redémarre seul, comme le ferait un arrêt-redémarrage. */
  private restartEngines(dt: number): void {
    for (let k = 0; k < this.seats.length; k++) {
      const s = this.seats[k], state = s.car.vehicle.carState();
      if (s.cranking > 0) {
        s.cranking += dt;
        // La clé se lâche quand le moteur tourne, ou au bout de trois secondes.
        if ((state.running && s.cranking > 0.3) || s.cranking > 3) {
          s.car.vehicle.releaseKey();
          s.cranking = 0;
        }
        continue;
      }
      s.stalled = state.stalled ? s.stalled + dt : 0;
      if (s.stalled > 0.5 && (k > 0 || !this.settings.manual)) {
        s.stalled = 0;
        this.crank(k);
      }
    }
  }

  private drivePlayer(dt: number): void {
    const s = this.seats[0], car = s.car, c = car.controls, v = car.vehicle, i = this.input;
    if (i.keys) {
      this.throttle += clamp(i.throttle - this.throttle, -PEDAL_DOWN * dt, PEDAL_UP * dt);
      this.brake += clamp(i.brake - this.brake, -PEDAL_DOWN * dt, PEDAL_UP * dt);
      // Sans l'aide, une touche va vers la butée ; avec elle, la touche brute (`assistKeys`).
      const rate = (Math.abs(i.steer) > 0 ? 2.5 : 4) * dt;
      this.keySteer += clamp(i.steer - this.keySteer, -rate, rate);
      c.steeringWheelRad = this.settings.steeringAssist ? v.assistKeys(Math.sign(i.steer), dt) : v.assistSteering(this.keySteer, dt);
    } else {
      this.throttle = i.throttle;
      this.brake = i.brake;
      c.steeringWheelRad = v.assistSteering(i.steer, dt);
    }
    let throttle = this.throttle, brake = this.brake;
    if (!this.settings.manual && this.settings.autoReverse) {
      const speed = car.forwardSpeed;
      const stopped = Math.abs(speed) < 0.5;
      if (!s.reversing) {
        s.hold = stopped && brake > 0.5 && throttle < 0.05 ? s.hold + dt : 0;
        if (s.hold > 0.45) this.setReverse(true);
      } else if (throttle > 0.3 && brake < 0.05 && speed > -0.7) this.setReverse(false);
    }
    if (s.reversing && this.settings.autoReverse && !this.settings.manual) {
      const swap = throttle;
      throttle = brake;
      brake = swap;
    }
    c.throttle = throttle;
    c.brake = brake;
    c.handbrake = i.handbrake;
  }

  /** Un pas de la physique (s). */
  step(dt: number = STEP): void {
    const t0 = performance.now();
    const { seats, world } = this;
    this.drivePlayer(dt);
    for (let k = 1; k < seats.length; k++) {
      const s = seats[k];
      if (s.driver) {
        s.driver.drive(s.car, world.cars, dt);
        if (s.driver.lost) this.rescue(k);
      } else {
        s.car.controls.throttle = 0;
        s.car.controls.brake = 0.4;
      }
    }
    // Au démarreur, le pied ne sert à rien : il attend le moteur.
    for (const s of seats) if (s.cranking > 0) s.car.controls.throttle = 0;
    world.step(dt);
    if (this.steps % 12 === 0) this.restartEngines(12 * dt);
    this.collectSparks();
    const { bounds } = this.map;
    for (let k = 0; k < seats.length; k++) {
      const s = seats[k], b = s.car.body, p = b.position;
      if (b.impact > s.impact) s.impact = b.impact;
      const speed = Math.hypot(b.velocity[0], b.velocity[1], b.velocity[2]);
      s.roof = b.axes[8] < 0.35 && speed < 2 ? s.roof + dt : 0;
      const out = !(p[0] > bounds.x0 - 20 && p[0] < bounds.x1 + 20 && p[1] > bounds.y0 - 20 && p[1] < bounds.y1 + 20) || !Number.isFinite(p[2] + b.orientation[0] + b.velocity[0] + b.angular[0]);
      if (out) this.recover(k);
      else if (s.roof > ROOF_SECONDS) this.rescue(k);
    }
    const p = this.player.body.position, v = this.player.body.velocity;
    this.chrono?.step(p[0], p[1], v[0], v[1], world.time, dt);
    const ms = performance.now() - t0;
    this.stepMs += (ms - this.stepMs) * 0.02;
    if (ms > this.stepWorst) this.stepWorst = ms;
    this.steps++;
  }

  /** Hors de la carte, ou un état qui n'en est plus un : on repart d'une pose saine. */
  private recover(k: number): void {
    const b = this.seats[k].car.body;
    if (!Number.isFinite(b.position[0] + b.position[1] + b.position[2])) {
      const s = this.map.spawns[0].position;
      for (let i = 0; i < 3; i++) b.position[i] = s[i];
    }
    this.rescue(k);
  }

  private collectSparks(): void {
    const { solver, cars } = this.world;
    for (let k = 0; k < solver.count && this.sparks < MAX_SPARKS; k++) {
      if (solver.jn[k] < 25) continue;
      const a = solver.bodyA(k);
      if (!cars.some((c) => c.body === a)) continue;
      const slip = solver.slip(k);
      if (slip < 3) continue;
      const o = this.sparks++ * SPARK_SIZE;
      for (let i = 0; i < 3; i++) {
        this.spark[o + i] = solver.p[3 * k + i];
        this.spark[o + 3 + i] = solver.n[3 * k + i];
      }
      this.spark[o + 6] = slip;
      this.spark[o + 7] = solver.jn[k];
    }
  }

  /** Écrit l'instantané ; rend ses nombres (le tableau donné, ou un nouveau). */
  snapshot(into: Float64Array = new Float64Array(SNAPSHOT_SIZE)): Float64Array {
    const { world, chrono, seats } = this;
    into[HEAD.time] = world.time;
    into[HEAD.cars] = seats.length;
    into[HEAD.stepMs] = this.stepMs;
    into[HEAD.stepWorstMs] = this.stepWorst;
    into[HEAD.awake] = world.props.awake.length;
    into[HEAD.steps] = this.steps;
    this.stepWorst = 0;
    if (chrono) {
      into[HEAD.lapState] = chrono.state;
      into[HEAD.lapTime] = chrono.elapsed(world.time);
      into[HEAD.lastLap] = chrono.last;
      into[HEAD.bestLap] = chrono.best?.seconds ?? 0;
      into[HEAD.gate] = chrono.next;
      into[HEAD.gates] = chrono.gateCount;
      into[HEAD.delta] = chrono.best ? chrono.delta : NaN;
      into[HEAD.laps] = chrono.laps;
      into[HEAD.routeIndex] = chrono.index;
      into[HEAD.sector] = chrono.sector;
      into[HEAD.sectorDelta] = chrono.sectorDelta;
      into[HEAD.sectorAt] = world.time - chrono.sectorAt;
      into[HEAD.wrongWay] = chrono.wrongWay ? 1 : 0;
    } else into[HEAD.lapState] = -1;
    for (let k = 0; k < seats.length; k++) this.writeCar(into, k);
    into[HEAD.sparks] = this.sparks;
    for (let i = 0; i < this.sparks * SPARK_SIZE; i++) into[SPARKS_AT + i] = this.spark[i];
    this.sparks = 0;
    // Les objets qui ont bougé, au plus MAX_PROPS par envoi, à tour de rôle.
    const list = world.props.list;
    let n = 0;
    for (let k = 0; k < list.length && n < MAX_PROPS; k++) {
      const i = (this.propCursor + k) % list.length;
      const p = list[i];
      if (!p.moved) continue;
      p.moved = false;
      const o = PROPS_AT + n++ * PROP_SIZE, b = p.body;
      // La carte place la base de l'objet : on lui rend la sienne.
      const up = p.shape.base;
      into[o] = i;
      into[o + 1] = b.position[0] - b.axes[6] * up;
      into[o + 2] = b.position[1] - b.axes[7] * up;
      into[o + 3] = b.position[2] - b.axes[8] * up;
      for (let q = 0; q < 4; q++) into[o + 4 + q] = b.orientation[q];
      if (n === MAX_PROPS) this.propCursor = i + 1;
    }
    into[HEAD.props] = n;
    return into;
  }

  private writeCar(into: Float64Array, k: number): void {
    const s = this.seats[k], { car } = s, b = car.body, out = car.out, o = carAt(k);
    const state = car.vehicle.carState();
    for (let i = 0; i < 3; i++) {
      into[o + CAR.position + i] = b.position[i];
      into[o + CAR.velocity + i] = b.velocity[i];
      into[o + CAR.angular + i] = b.angular[i];
      into[o + CAR.acceleration + i] = out.acceleration[i];
    }
    for (let i = 0; i < 4; i++) into[o + CAR.orientation + i] = b.orientation[i];
    into[o + CAR.rpm] = state.rpm;
    into[o + CAR.idleRpm] = state.idleRpm;
    into[o + CAR.redlineRpm] = state.redlineRpm;
    into[o + CAR.gear] = state.gear;
    into[o + CAR.gears] = state.gears;
    into[o + CAR.engineThrottle] = state.throttle;
    into[o + CAR.load] = state.load;
    into[o + CAR.boost] = state.boostBar;
    into[o + CAR.clutch] = state.clutch;
    into[o + CAR.flags] = state.flags;
    into[o + CAR.selector] = state.selector;
    into[o + CAR.speed] = car.forwardSpeed;
    into[o + CAR.steeringWheel] = out.steeringWheelRad;
    into[o + CAR.throttle] = car.controls.throttle;
    into[o + CAR.brake] = car.controls.brake;
    into[o + CAR.handbrake] = car.controls.handbrake;
    into[o + CAR.aids] = out.aidsActive;
    into[o + CAR.impact] = s.impact;
    s.impact = 0;
    into[o + CAR.steeringTorque] = out.steeringTorqueNm;
    into[o + CAR.yawTarget] = out.yawTarget;
    into[o + CAR.sideslip] = out.sideslip;
    into[o + CAR.coolantC] = state.coolantC;
    into[o + CAR.oilC] = state.oilC;
    into[o + CAR.fuelLph] = state.fuelLph;
    into[o + CAR.reversing] = (state.flags & STATE_FLAGS.reversing) !== 0 || state.gear < 0 ? 1 : 0;
    into[o + CAR.roof] = s.roof;
    into[o + CAR.torqueNm] = state.torqueNm;
    into[o + CAR.powerKw] = state.powerKw;
    into[o + CAR.turboRpm] = state.turboRpm;
    into[o + CAR.manual] = k === 0 && this.settings.manual ? 1 : 0;
    into[o + CAR.rescues] = s.rescues;
    for (let i = 0; i < 4; i++) {
      const w = out.wheels[i], p = wheelAt(k, i);
      for (let q = 0; q < 3; q++) {
        into[p + WHEEL.center + q] = w.center[q];
        into[p + WHEEL.point + q] = w.point[q];
      }
      into[p + WHEEL.spin] = w.spinAngle;
      into[p + WHEEL.omega] = w.omega;
      into[p + WHEEL.steer] = w.steer;
      into[p + WHEEL.slipRatio] = w.slipRatio;
      into[p + WHEEL.slipAngle] = w.slipAngle;
      into[p + WHEEL.slipX] = w.slipSpeedX;
      into[p + WHEEL.slipY] = w.slipSpeedY;
      into[p + WHEEL.load] = w.loadN;
      into[p + WHEEL.fx] = w.tyreForceX;
      into[p + WHEEL.fy] = w.tyreForceY;
      into[p + WHEEL.peakX] = w.peakForceX;
      into[p + WHEEL.peakY] = w.peakForceY;
      into[p + WHEEL.gripUsed] = w.gripUsed;
      into[p + WHEEL.travel] = w.travelM;
      into[p + WHEEL.travelMs] = w.travelMs;
      into[p + WHEEL.relief] = w.reliefM;
      into[p + WHEEL.driveNm] = w.driveNm;
      into[p + WHEEL.brakeNm] = w.brakeNm;
      into[p + WHEEL.brake] = w.brakePressure;
      into[p + WHEEL.contact] = w.contact ? 1 : 0;
      into[p + WHEEL.surface] = w.surface;
      // Le carrossage par rapport à la caisse : la normale du sol est celle qu'a reçue la brique.
      const n = car.contacts[i].normal;
      const camber = w.contact ? bodyCamber(w.camber, w.steer, unrotate(b.orientation, n) as V3) : 0;
      into[p + WHEEL.camber] = Math.abs(camber) > 0.35 ? 0 : camber;
    }
  }

  destroy(): void {
    this.world.destroy();
  }
}
