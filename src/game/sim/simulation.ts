// Une partie : le monde physique, le joueur, ses adversaires et le chronomètre, avancés à pas fixe ; et l'instantané qu'en lit l'affichage.
// Rien ici ne sait s'il tourne dans un worker ou dans la page.
import { STATE_FLAGS, type Revforge } from '#revforge';
import type { GameMap, Pose } from '../../maps/types.ts';
import { bodyCamber, unrotate, type V3 } from './visual.ts';
import { vehicleOptions, type CarHost, type CarSetup } from '../physics/carHost.ts';
import { clamp } from '../physics/linear.ts';
import { groundSample } from '../physics/wheelGround.ts';
import { STEP, World } from '../physics/world.ts';
import { Chrono } from './chrono.ts';
import { RouteDriver } from './driver.ts';
import { DRIFT, HANDLING, baseTyre, brakeLimit, driveShare, gripFactor, keyStick, tyreFor, type RealTyre } from './handling.ts';
import { racingLine, type RacingLine } from './line.ts';
import { Slide } from './slide.ts';
import { CAR, HEAD, MAX_CARS, MAX_PROPS, MAX_SPARKS, PROPS_AT, PROP_SIZE, SNAPSHOT_SIZE, SPARKS_AT, SPARK_SIZE, WHEEL, carAt, wheelAt, type BestLap, type Command, type PlayerInput, type PlayerSettings } from './protocol.ts';

export { DEFAULT_SETTINGS } from './settings.ts';

/** Une pédale de clavier se dose (1/s) : le pied descend en 0,2 s, se lève en 0,12 s. */
const PEDAL_UP = 5, PEDAL_DOWN = 8;
/** Une voiture sur le toit ou sur le flanc, arrêtée : reposée au bout de ce temps (s). */
const ROOF_SECONDS = 3;
/** Une moto tombée, une fois arrêtée : son pilote la relève au bout de ce temps (s) ; et de celui-là quoi qu'il arrive. */
const REMOUNT_SECONDS = 1.6;
const REMOUNT_LATEST = 9;
/** Retombée à moins de cette distance (m) d'où on vient de la relever, elle n'en sortira pas seule (un trottoir en travers) : elle revient sur le tracé. */
const REMOUNT_AGAIN = 15;
/** Un deux-roues planté (un bourrelet de neige, un fossé) : gaz ouverts tout ce temps (s) sans quitter ce cercle (m), il revient sur le tracé. */
const STUCK_SECONDS = 6;
const STUCK_M = 3;
/** Ce que les adversaires prennent de l'adhérence qu'ajoute le style de conduite. */
const PACE = 0.6;
/** Au-delà de ce glissement, une roue qui tire patine : le pied du jeu se lève. */
const SPIN = 0.12;
/** Dans une glisse voulue, elle peut patiner jusque-là : au-delà, le moteur tape au rupteur et ne pousse plus rien. */
const FREE_SPIN = 0.4;
/** Un rapport demandé à la main tient ce temps (s) sur une boîte automatique, puis elle reprend la sienne. */
const PADDLES_S = 5;
/** Un rétrogradage refusé (le moteur dépasserait sa zone rouge) attend ce temps (s) que la voiture ralentisse assez. */
const PATIENCE_S = 1.6;
/** Le levier d'une grille en H est au point mort s'il y reste (s) : d'un rapport à l'autre, il le traverse. */
const NEUTRAL_S = 0.15;
/** La marche arrière d'un levier ne s'engage qu'au pas (m/s). */
const BACK_MS = 1.5;
/** Un volant se lit à chaque image, et la physique avance quatre fois plus vite : la voiture suit en une image (1/s). */
const WHEEL_PER_S = 60;
/** La vitesse (m/s) jusqu'à laquelle la boîte accepte un rapport contre la marche : la marche arrière en avançant, et l'inverse. */
const COUNTER = 60;

interface Seat {
  car: CarHost;
  /** Le côté « visuel » d'un coup : le plus fort depuis le dernier instantané. */
  impact: number;
  roof: number;
  /** Depuis combien de temps une moto tombée ne bouge plus (s). */
  still: number;
  /** Où l'on a relevé la moto la dernière fois. */
  raised: readonly [number, number] | null;
  rescues: number;
  driver: RouteDriver | null;
  reversing: boolean;
  /** La marche arrière demandée par sa touche : les pédales gardent leur sens. */
  forced: boolean;
  hold: number;
  /** On tient la clé du démarreur depuis ce temps (s). */
  cranking: number;
}

export interface SimulationOptions {
  cars: CarSetup[];
  settings: PlayerSettings;
  /** Le meilleur tour gardé de chaque tracé de la carte. */
  best?: readonly (BestLap | null)[];
  /** Combien des voitures, à partir de la deuxième, ont un pilote. */
  skill?: number;
}

export class Simulation {
  readonly world: World;
  readonly seats: Seat[] = [];
  /** Un chronomètre par tracé ; celui qui compte est le tracé du départ choisi. */
  readonly chronos: (Chrono | null)[];
  chrono: Chrono | null = null;
  route = 0;
  /** D'où l'on part : un indice dans `spawns`. */
  start = 0;
  readonly input: PlayerInput = { keys: true, steer: 0, wheel: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0, lever: null, shift: 0 };
  settings: PlayerSettings;
  private lines: (RacingLine | null)[] = [];
  /** Le pilote automatique du joueur : pour regarder rouler sa voiture. */
  private auto: RouteDriver | null = null;
  private throttle = 0;
  private brake = 0;
  private keySteer = 0;
  /** Le corps du pilote d'une moto, qui se déplace en un tiers de seconde. */
  private riderShift = 0;
  /** Où le deux-roues du joueur piétine (x, y), et depuis combien de temps il y pousse (s). */
  private readonly mired = { x: 0, y: 0, seconds: 0 };
  /** Ce que le virage laisse au frein et au moteur (0 à 1) : le pied du jeu, sur la pédale du joueur. */
  private brakeCap = 1;
  private driveCap = 1;
  readonly slide = new Slide();
  /** Les aides sont écartées, pour l'instant. */
  private freed = false;
  /** La boîte tire contre la marche. */
  private against = false;
  /** Ce qu'il reste au rapport choisi à la main sur une automatique (s). */
  private paddles = 0;
  /** Le rapport où l'on veut tomber, et combien de temps on y croit encore (s). */
  private wantedGear = 0;
  private patience = 0;
  /** La place du levier d'une grille en H, depuis combien de temps il est au point mort (s), et si c'est lui qui commande : des palettes le font taire. */
  private slot: number | null = null;
  private neutral = 0;
  private levered = false;
  /** Embrayage au pied : la voiture vient d'être posée, ou le moteur d'être relancé. Le jeu tient la pédale jusqu'à ce que le joueur la prenne. */
  private held = true;
  private readonly under = groundSample();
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
    const skill = options.skill ?? 0.92;
    this.lines = map.routes.map((r) => (options.cars.length > 1 ? this.line(r) : null));
    const line = this.lines[0] ?? null;
    options.cars.slice(0, MAX_CARS).forEach((setup, k) => {
      // Les adversaires ont le style du joueur, et les pneus de la carte.
      const car = this.world.add({ ...setup, tyre: k === 0 ? this.tyreOf(options.settings) : tyreFor('auto', map.id) });
      car.handling = options.settings.handling;
      const driver = k > 0 && line ? new RouteDriver(line, skill * (1 - 0.025 * ((k * 2) % 5))) : null;
      this.seats.push({ car, impact: 0, roof: 0, still: 0, raised: null, rescues: 0, driver, reversing: false, forced: false, hold: 0, cranking: 0 });
    });
    this.chronos = map.routes.map((r, k) => (r.line.length > 2 && r.gates.length ? new Chrono(r, options.best?.[k] ?? null) : null));
    this.restart();
    this.applySettings(options.settings);
  }

  get player(): CarHost {
    return this.seats[0].car;
  }

  private tyreOf(settings: PlayerSettings): RealTyre {
    return tyreFor(settings.tyre, this.map.id);
  }

  /** La trajectoire d'un pilote, au rythme que permettent le style et les pneus de la carte. */
  private line(r: GameMap['routes'][number]): RacingLine {
    const { handling } = this.settings, tyre = tyreFor('auto', this.map.id);
    return racingLine(this.map, r, 1, (g) => 1 + PACE * (gripFactor(tyre, handling, g.surface, g.snow, g.ice) - 1));
  }

  applySettings(settings: PlayerSettings): void {
    const v = this.player.vehicle;
    const mounted = this.tyreOf(settings), tyre = baseTyre(mounted) !== baseTyre(this.player.tyre);
    const style = settings.handling !== this.settings.handling;
    const { manual, clutchFoot } = this.settings;
    if ((settings.manual && !manual) || (settings.clutchFoot && !clutchFoot)) this.held = true;
    this.settings = settings;
    this.player.tyre = mounted;
    this.player.stability = settings.aids.stability;
    for (const s of this.seats) s.car.handling = settings.handling;
    if (style) {
      this.lines = this.lines.map((l, k) => (l ? this.line(this.map.routes[k]) : null));
      for (const s of this.seats) if (s.driver && this.lines[this.route]) s.driver.line = this.lines[this.route]!;
      if (this.auto && this.lines[this.route]) this.auto.line = this.lines[this.route]!;
    }
    if (tyre) {
      // D'autres pneus : la voiture est refaite sous la même poignée, là où elle est, à l'arrêt.
      v.configure(vehicleOptions({ ...this.player.setup, tyre: mounted }));
      const b = this.player.body;
      this.player.place(b.position[0], b.position[1], this.player.heading);
    }
    v.setManual(settings.manual);
    v.setClutchFoot(settings.clutchFoot);
    v.setShiftMode(settings.shiftMode);
    v.setCounterEngage(COUNTER);
    v.setClutch(0);
    this.paddles = this.patience = 0;
    this.slide.reset();
    this.freed = false;
    v.aids = settings.aids;
    v.setSteeringAssist(settings.steeringAssist);
    this.setReverse(false);
  }

  private setReverse(reverse: boolean, forced = false): void {
    const s = this.seats[0];
    if (s.reversing !== reverse) {
      s.reversing = reverse;
      s.hold = 0;
    }
    s.forced = reverse && forced;
    this.player.walk = 0;
    if (!this.player.footed) this.player.vehicle.setSelector(reverse ? 'reverse' : 'drive');
  }

  /** Le tracé qui passe au plus près d'une pose, dans son sens. */
  private routeAt(p: Pose): number {
    let best = 0, score = Infinity;
    this.map.routes.forEach((r, k) => {
      const c = Math.cos(p.heading), s = Math.sin(p.heading);
      r.line.forEach((a, i) => {
        const b = r.line[(i + 1) % r.line.length];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const along = ((b[0] - a[0]) * c + (b[1] - a[1]) * s) / l;
        const d = Math.hypot(a[0] - p.position[0], a[1] - p.position[1]) + (along < 0 ? 400 : 0);
        if (d < score - 1e-6) {
          score = d;
          best = k;
        }
      });
    });
    return best;
  }

  /** La place d'une voiture sur la grille : sur le tracé, derrière la première (ou devant, si la route ne commence qu'ici), de part et d'autre. */
  private grid(first: Pose, k: number): Pose {
    const near = this.map.spawns.filter((s) => Math.hypot(s.position[0] - first.position[0], s.position[1] - first.position[1]) < 60);
    if (near.length > k && near[0] === first) return near[k];
    const lane = k % 2 ? 1 : -1;
    const r = this.map.routes[this.route];
    if (!r) {
      const c = Math.cos(first.heading), n = Math.sin(first.heading);
      return { position: [first.position[0] - c * 9 * k - n * lane * 1.9, first.position[1] - n * 9 * k + c * lane * 1.9, first.position[2]], heading: first.heading };
    }
    const n = r.line.length;
    let at = 0, d2 = Infinity;
    r.line.forEach((a, i) => {
      const d = (a[0] - first.position[0]) ** 2 + (a[1] - first.position[1]) ** 2;
      if (d < d2) {
        d2 = d;
        at = i;
      }
    });
    const step = r.closed || at > 25 ? -1 : 1;
    let left = 10 * k, i = at;
    for (let guard = 0; guard < n && left > 0; guard++) {
      const j = r.closed ? (i + step + n) % n : Math.max(0, Math.min(n - 1, i + step));
      if (j === i) break;
      left -= Math.hypot(r.line[j][0] - r.line[i][0], r.line[j][1] - r.line[i][1]);
      i = j;
    }
    const a = r.line[i], b = r.line[(i + 1) % n];
    const heading = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const side = lane * Math.min(1.9, Math.max(r.halfWidth[i] - 1.4, 0));
    return { position: [a[0] - Math.sin(heading) * side, a[1] + Math.cos(heading) * side, a[2]], heading };
  }

  private placeSeat(k: number, p: Pose): void {
    const s = this.seats[k];
    s.car.place(p.position[0], p.position[1], p.heading);
    s.driver?.reset(p.position[0], p.position[1]);
    s.roof = 0;
  }

  /** Tout le monde au départ choisi. */
  restart(): void {
    const first = this.map.spawns[Math.min(this.start, this.map.spawns.length - 1)];
    this.route = this.routeAt(first);
    this.chrono = this.chronos[this.route] ?? null;
    this.seats.forEach((s, k) => {
      if (s.driver && this.lines[this.route]) s.driver.line = this.lines[this.route]!;
      this.placeSeat(k, k === 0 ? first : this.grid(first, k));
    });
    this.world.props.reset();
    this.held = true;
    if (!this.settings.manual) this.setReverse(false);
    const b = this.player.body.position;
    this.auto?.reset(b[0], b[1]);
    this.chrono?.reset(b[0], b[1]);
  }

  /** Remet une voiture sur le tracé, à l'arrêt, hors des autres. */
  rescue(k: number): void {
    const s = this.seats[k];
    const b = s.car.body.position;
    const x = Number.isFinite(b[0]) ? b[0] : this.map.spawns[0].position[0], y = Number.isFinite(b[1]) ? b[1] : this.map.spawns[0].position[1];
    // Un pilote revient sur son tracé à lui : le retour de la carte peut en viser un autre, trop loin, où il serait aussitôt perdu de nouveau.
    const driver = k === 0 ? this.auto : s.driver;
    const back = this.map.rescue(x, y, s.car.heading);
    const p = driver ? driver.home(x, y) : { x: back.position[0], y: back.position[1], heading: back.heading };
    const c = Math.cos(p.heading), n = Math.sin(p.heading);
    let px = p.x, py = p.y;
    const busy = (): boolean => this.seats.some((o) => o !== s && Math.hypot(o.car.body.position[0] - px, o.car.body.position[1] - py) < 5);
    for (const [along, lane] of [[0, 0], [0, 2.6], [0, -2.6], [-8, 0], [-8, 2.6], [8, 0], [-16, 0]]) {
      px = p.x + c * along - n * lane;
      py = p.y + n * along + c * lane;
      if (!busy()) break;
    }
    s.car.place(px, py, p.heading);
    s.driver?.reset(px, py);
    s.roof = 0;
    s.raised = null;
    s.rescues++;
    if (k === 0) {
      this.held = true;
      this.auto?.reset(px, py);
      if (!this.settings.manual) this.setReverse(false);
      this.chrono?.jump(px, py);
    }
  }

  private unstick(s: Seat, dt: number): void {
    const m = this.mired, p = s.car.body.position, c = s.car.controls;
    if (Math.hypot(p[0] - m.x, p[1] - m.y) > STUCK_M || s.car.fallen) {
      m.x = p[0];
      m.y = p[1];
      m.seconds = 0;
      return;
    }
    // Les deux freins serrés, gaz ouverts, c'est voulu.
    if (Math.max(c.throttle, s.car.walk) > 0.3 && c.brake < 0.3 && c.handbrake < 0.3) m.seconds += dt;
    if (m.seconds < STUCK_SECONDS) return;
    m.seconds = 0;
    // Au point mort, le moteur tourne pour rien : personne n'est planté.
    if (this.map.routes.length > 0 && s.car.vehicle.carState().gear !== 0) this.rescue(0);
  }

  /** Le pilote relève sa moto là où elle est couchée, dans le sens de la piste s'il est encore dessus ; ailleurs, le jeu le ramène. */
  private remount(k: number): void {
    const s = this.seats[k], b = s.car.body, p = b.position;
    s.roof = s.still = 0;
    const back = this.map.rescue(p[0], p[1], s.car.heading);
    const far = Math.hypot(back.position[0] - p[0], back.position[1] - p[1]);
    const g = this.map.ground(p[0], p[1], this.under);
    const again = s.raised !== null && Math.hypot(s.raised[0] - p[0], s.raised[1] - p[1]) < REMOUNT_AGAIN;
    if (this.map.routes.length > 0 && (far > 14 || again) || g.normal[2] < 0.9) {
      this.rescue(k);
      return;
    }
    // Couchée, l'axe de la caisse garde son cap ; sur le nez ou à l'envers, c'est celui du retour.
    const a = b.axes, flat = Math.hypot(a[0], a[1]);
    let heading = flat > 0.4 ? Math.atan2(a[1], a[0]) : back.heading;
    const off = Math.atan2(Math.sin(back.heading - heading), Math.cos(back.heading - heading));
    if (this.map.routes.length > 0 && Math.abs(off) > 1) heading = back.heading;
    s.raised = [p[0], p[1]];
    s.car.place(p[0], p[1], heading);
    s.rescues++;
    if (k === 0) this.held = true;
    if (k === 0 && !this.settings.manual) this.setReverse(false);
  }

  command(c: Command): void {
    switch (c.name) {
      case 'shift': this.shift(c.direction); break;
      case 'reverse': this.reverse(); break;
      case 'crank': this.crank(0); break;
      case 'rescue': this.rescue(0); break;
      case 'restart': this.restart(); break;
      case 'auto': {
        const r = this.map.routes[this.route];
        if (!c.on || !r) this.auto = null;
        else {
          this.auto = new RouteDriver((this.lines[this.route] ??= this.line(r)), 0.9);
          this.auto.reset(this.player.body.position[0], this.player.body.position[1]);
          this.setReverse(false);
        }
        break;
      }
      case 'start':
        this.start = c.spawn;
        this.restart();
        break;
      case 'place':
        this.player.place(c.x, c.y, c.heading, c.speed);
        this.seats[0].roof = 0;
        this.chrono?.jump(c.x, c.y);
        break;
    }
  }

  /** Un rapport à la main. Sur une automatique, il tient quelques secondes ; trop tôt pour descendre, il attend. */
  private shift(direction: 1 | -1): void {
    const v = this.player.vehicle, { manual, shiftMode } = this.settings, gear = v.carState().gear;
    if (this.seats[0].reversing) {
      if (direction > 0) this.reverse();
      return;
    }
    if (!manual) {
      if (this.paddles <= 0 && shiftMode !== 'paddles') v.setShiftMode('paddles');
      this.paddles = PADDLES_S;
    }
    const waiting = this.patience > 0 && direction < 0;
    this.levered = false;
    v.shift(direction);
    this.patience = 0;
    if (direction < 0) this.slide.arm();
    // Une seconde pression arrive souvent pendant le passage, la boîte entre deux rapports : elle compte aussi.
    if (direction < 0 && (gear > 1 || (waiting && gear === 0 && this.wantedGear > 1))) {
      this.wantedGear = Math.max((waiting ? this.wantedGear : gear) - 1, 1);
      this.patience = PATIENCE_S;
    }
  }
  /** La marche arrière, en roulant s'il le faut : les roues motrices tirent alors à contresens. Une manuelle y passe comme une automatique. */
  private reverse(): void {
    const s = this.seats[0], on = !s.reversing;
    // Des pieds ne retiennent pas un scooter lancé.
    if (this.player.footed && on && Math.abs(this.player.forwardSpeed) > 0.7) return;
    if (this.settings.manual) this.player.vehicle.setManual(false);
    this.setReverse(on, on && Math.abs(this.player.forwardSpeed) > 0.7);
  }
  /** Ce qui attend dans la boîte : un rétrogradage que la vitesse refusait, une automatique qui reprend la main, une manuelle qui sort de marche arrière. */
  private tendGearbox(dt: number): void {
    if (this.patience <= 0 && this.paddles <= 0 && !this.settings.manual) return;
    const v = this.player.vehicle, { gear, rpm, idleRpm } = v.carState();
    if (this.patience > 0) {
      this.patience -= dt;
      if (gear > 0 && gear <= this.wantedGear) {
        this.patience = 0;
        this.slide.arm();
      } else if (gear > this.wantedGear) v.selectGear(this.wantedGear); // le rapport voulu, pas « un de moins » : demandé pendant le passage, il en ferait tomber deux
    }
    if (this.paddles > 0 && !this.settings.manual) {
      if (this.slide.share === 0) this.paddles -= dt;
      if (this.paddles <= 0) v.setShiftMode(this.settings.shiftMode);
    }
    if (!this.settings.manual) return;
    // Sortie de marche arrière, le robot garde l'embrayage tant que la voiture recule encore : serré à la main, il calerait le moteur.
    if (!this.seats[0].reversing && gear > 0 && this.player.forwardSpeed > 1) v.setManual(true);
    const { throttle, brake, handbrake, clutch } = this.input, foot = this.settings.clutchFoot && this.player.pedal;
    if (clutch > 0.6) this.held = false;
    this.tendLever(dt, gear, !foot || this.held || clutch > 0.5);
    if (foot) {
      v.setClutch(this.held ? 1 : clutch);
      return;
    }
    // Sans ce réglage, c'est le pied gauche du jeu : il presse la pédale quand on freine jusqu'à l'arrêt ou qu'on tire le frein à main ; celle du joueur s'y ajoute.
    // Plus on freine fort, plus il la presse tôt : les roues entraîneraient le moteur sous son ralenti avant que l'embrayage ne s'ouvre.
    v.setClutch(handbrake > 0.4 || (throttle < 0.05 && rpm < (1.25 + 0.75 * brake) * idleRpm) ? 1 : clutch);
  }

  /** Le levier d'une grille en H : la boîte va où il est. Un rapport refusé (trop court, embrayage fermé) attend que ce soit possible, tant que le levier y reste. */
  private tendLever(dt: number, gear: number, open: boolean): void {
    const { lever } = this.input;
    if (lever === null) {
      this.slot = null;
      this.levered = false;
      return;
    }
    // D'un rapport à l'autre, il traverse le point mort : ce n'en est un que s'il y reste.
    this.neutral = lever === 0 ? this.neutral + dt : 0;
    const at = lever !== 0 ? lever : this.neutral > NEUTRAL_S ? 0 : this.slot, moved = at !== this.slot;
    this.slot = at;
    if (at === null) return;
    if (moved) {
      const v = this.player.vehicle;
      this.levered = true;
      this.patience = 0;
      if (this.seats[0].reversing) {
        this.setReverse(false);
        v.setManual(true);
      }
      if (at > 0 && at < gear) this.slide.arm();
    }
    // En marche avant, un vrai levier ne trouve pas la marche arrière : la boîte reste au point mort jusqu'au pas. (La touche, elle, la passe en roulant.)
    const to = at < 0 && this.player.forwardSpeed > BACK_MS ? 0 : at;
    if (moved || (this.levered && open && gear !== to)) this.player.vehicle.selectGear(to);
  }

  private crank(k: number): void {
    const s = this.seats[k];
    s.car.vehicle.crank();
    s.cranking = 1e-6;
    if (k === 0) this.held = true;
  }

  /** La clé se lâche quand le moteur tourne, ou au bout de trois secondes. */
  private releaseKeys(dt: number): void {
    for (let k = 0; k < this.seats.length; k++) {
      const s = this.seats[k];
      if (s.cranking === 0) continue;
      s.cranking += dt;
      if ((s.car.vehicle.carState().running && s.cranking > 0.3) || s.cranking > 3) {
        s.car.vehicle.releaseKey();
        s.cranking = 0;
      }
    }
  }

  private drivePlayer(dt: number): void {
    const s = this.seats[0], car = s.car, c = car.controls, v = car.vehicle, i = this.input;
    if (this.auto) {
      this.auto.drive(car, this.world.cars, dt);
      if (this.auto.lost) this.rescue(0);
      if (this.auto.done) {
        c.throttle = 0;
        c.brake = 1;
      }
      return;
    }
    // Ce que demande la direction, de 0 à 1 : c'est ce que les pédales laissent aux pneus.
    let turn = 0;
    const { handling, steeringAssist } = this.settings;
    if (i.keys) {
      this.throttle += clamp(i.throttle - this.throttle, -PEDAL_DOWN * dt, PEDAL_UP * dt);
      this.brake += clamp(i.brake - this.brake, -PEDAL_DOWN * dt, PEDAL_UP * dt);
      // Sans l'aide, une touche va vers la butée ; avec elle, la touche brute (`assistKeys`).
      const rate = (Math.abs(i.steer) > 0 ? 2.5 : 4) * dt;
      if (steeringAssist && HANDLING[handling].keyS > 0 && !car.bike) {
        // Une touche vive : elle devient un stick qui va à fond, et lâchée, la touche de Revforge ramène la voiture droite.
        this.keySteer = keyStick(this.keySteer, Math.sign(i.steer), car.forwardSpeed, handling, dt);
        c.steeringWheelRad = this.keySteer !== 0 ? v.assistSteering(this.keySteer, dt) : v.assistKeys(0, dt);
        turn = Math.abs(this.keySteer);
      } else {
        this.keySteer += clamp(i.steer - this.keySteer, -rate, rate);
        c.steeringWheelRad = steeringAssist ? v.assistKeys(Math.sign(i.steer), dt) : v.assistSteering(this.keySteer, dt);
        turn = Math.abs(this.keySteer);
      }
    } else {
      this.throttle = i.throttle;
      this.brake = i.brake;
      if (i.wheel > 0 && !car.bike) {
        // Un vrai volant donne son angle, sans aide : la main et le pied du joueur dosent. Ses images arrivent moins souvent que les pas : on les rejoint.
        const lock = car.vehicle.mount.maxSteerRad * car.vehicle.mount.steeringRatio;
        c.steeringWheelRad += (clamp(i.steer * (i.wheel === Infinity ? lock : i.wheel), -lock, lock) - c.steeringWheelRad) * Math.min(1, WHEEL_PER_S * dt);
      } else {
        const stick = i.wheel > 0 ? this.quarter(i) : i.steer;
        c.steeringWheelRad = v.assistSteering(stick, dt);
        turn = Math.abs(stick);
      }
    }
    if (car.bike) {
      this.riderShift += clamp(i.shift - this.riderShift, -3 * dt, 3 * dt);
      v.setRiderShift(this.riderShift);
    }
    let throttle = this.throttle, brake = this.brake;
    if (!this.settings.manual && this.settings.autoReverse) {
      const speed = car.forwardSpeed;
      const stopped = Math.abs(speed) < 0.5;
      // Arrêté, le frein tenu : c'est la marche arrière d'une automatique, son frein devient l'accélérateur.
      if (s.forced && stopped && brake > 0.5 && throttle < 0.05) s.forced = false;
      if (!s.reversing) {
        s.hold = stopped && brake > 0.5 && throttle < 0.05 ? s.hold + dt : 0;
        if (s.hold > 0.45) this.setReverse(true);
      } else if (!s.forced && throttle > 0.3 && brake < 0.05 && speed > -0.7) this.setReverse(false);
    }
    if (s.reversing && !s.forced && this.settings.autoReverse && !this.settings.manual) {
      const swap = throttle;
      throttle = brake;
      brake = swap;
    }
    if (car.footed) {
      car.walk = s.reversing ? throttle : 0;
      if (s.reversing) throttle = 0;
    }
    if (this.steps % 4 === 0) this.tendGearbox(4 * dt);
    if (car.bike) this.brakeCap = this.driveCap = 1;
    else {
      this.release(car, throttle, brake, i, dt);
      this.sharePedals(car, turn, dt);
    }
    c.throttle = Math.min(throttle, this.driveCap);
    c.brake = Math.min(brake, this.brakeCap);
    c.handbrake = i.handbrake;
  }

  /** Les aides s'écartent d'une glisse voulue, et d'une boîte qu'on force contre la marche ; ensuite elles reviennent. */
  private release(car: CarHost, throttle: number, brake: number, i: PlayerInput, dt: number): void {
    const { slides, handling, aids } = this.settings, speed = car.forwardSpeed;
    let push = 0;
    for (let k = 2; k < 4; k++) {
      const w = car.out.wheels[k];
      if (w.driveNm > 0 && w.peakForceX > 0) push = Math.max(push, w.tyreForceX / w.peakForceX, w.slipRatio > SPIN ? 1 : 0);
    }
    if (slides) this.slide.step(handling, { steer: i.keys ? this.keySteer : this.quarter(i), throttle, brake, handbrake: i.handbrake, speed, push, rearSlip: car.rearSlip }, dt);
    car.slide = this.slide.share;
    car.slideTarget = this.slide.target;
    this.against = this.seats[0].reversing ? speed > 1 : speed < -1;
    const free = this.slide.free || this.against;
    if (free === this.freed) return;
    this.freed = free;
    car.stability = aids.stability && !free;
    car.vehicle.aids = free ? { abs: aids.abs, traction: false, stability: false } : aids;
  }

  /** Ce que veut dire la direction, de −1 à 1 : un stick tel quel ; un volant, à fond dès le quart de tour. */
  private quarter(i: PlayerInput): number {
    return i.wheel > 0 ? clamp((i.steer * Math.min(i.wheel, 8)) / (Math.PI / 2), -1, 1) : i.steer;
  }

  /** Le pied du jeu : en virage, il laisse aux pneus de quoi tourner ; une roue qui patine lui fait lever le pied (antipatinage en marche). */
  private sharePedals(car: CarHost, turn: number, dt: number): void {
    const { handling, aids } = this.settings, wheels = car.out.wheels;
    if (HANDLING[handling].keep === 0 || !this.settings.steeringAssist) {
      this.brakeCap = this.driveCap = 1;
      return;
    }
    // Presque arrêtée, une voiture freine tout droit ou tourne : rien à partager.
    const moving = clamp((Math.abs(car.forwardSpeed) - 3) / 5, 0, 1);
    const brake = brakeLimit(handling, turn * moving, wheels, car.vehicle.mount.tyreRadiusM[0]);
    this.brakeCap += clamp(brake - this.brakeCap, -10 * dt, 4 * dt);
    // Contre la marche, les roues tournent à l'envers de la route : ce n'est pas un patinage à retenir.
    if (!aids.traction || this.against) {
      this.driveCap = 1;
      return;
    }
    const free = this.slide.free, share = free ? Infinity : driveShare(handling, turn * moving), limit = free ? FREE_SPIN : SPIN;
    // Presque arrêtée, un excès compte moins ; ce qui reste de marge, lui, compte toujours, sinon le pied levé ne redescendrait jamais.
    const excess = (x: number): number => (x > 0 ? x * moving : x);
    let over = -1;
    for (const w of wheels) {
      if (!w.contact || w.driveNm <= 0) continue;
      over = Math.max(over, w.peakForceX > 0 ? w.tyreForceX / w.peakForceX - share : 0, excess(3 * (w.slipRatio - limit)));
    }
    // L'arrière part : le pied se lève aussi, avant que la puissance ne finisse le travail.
    if (aids.stability && !free) over = Math.max(over, excess(5 * (Math.abs(car.rearSlip) - DRIFT)));
    this.driveCap = clamp(this.driveCap + (over > 0 ? -Math.min(8 * over, 5) : Math.min(-4 * over, 2.5)) * dt, 0.08, 1);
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
        // Au bout d'une route ouverte, un adversaire repart de son début, s'il y a la place.
        if (s.driver.done) {
          const p = this.grid(this.map.spawns[0], k);
          if (!seats.some((o) => o !== s && Math.hypot(o.car.body.position[0] - p.position[0], o.car.body.position[1] - p.position[1]) < 8)) this.placeSeat(k, p);
        }
      } else {
        s.car.controls.throttle = 0;
        s.car.controls.brake = 0.4;
      }
    }
    // Au démarreur, le pied ne sert à rien : il attend le moteur.
    for (const s of seats) if (s.cranking > 0) s.car.controls.throttle = 0;
    world.step(dt);
    if (this.steps % 12 === 0) this.releaseKeys(12 * dt);
    this.collectSparks();
    const { bounds } = this.map;
    for (let k = 0; k < seats.length; k++) {
      const s = seats[k], b = s.car.body, p = b.position;
      if (b.impact > s.impact) s.impact = b.impact;
      const speed = Math.hypot(b.velocity[0], b.velocity[1], b.velocity[2]);
      if (s.car.bike) {
        // Tombée : le compte part de la chute, et le pilote remonte dès qu'elle ne glisse plus.
        s.roof = s.car.fallen ? s.roof + dt : 0;
        s.still = s.car.fallen && speed < 1 ? s.still + dt : 0;
        if (s.still > REMOUNT_SECONDS || s.roof > REMOUNT_LATEST) this.remount(k);
        else if (k === 0) this.unstick(s, dt);
      } else s.roof = b.axes[8] < 0.35 && speed < 2 ? s.roof + dt : 0;
      const out = !(p[0] > bounds.x0 - 20 && p[0] < bounds.x1 + 20 && p[1] > bounds.y0 - 20 && p[1] < bounds.y1 + 20) || !Number.isFinite(p[2] + b.orientation[0] + b.velocity[0] + b.angular[0]);
      if (out) this.recover(k);
      else if ((!s.car.bike && s.roof > ROOF_SECONDS) || (this.map.water !== undefined && p[2] < this.map.water)) this.rescue(k);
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
    into[o + CAR.reversing] = (state.flags & STATE_FLAGS.reversing) !== 0 || state.gear < 0 || (s.car.footed && s.reversing) ? 1 : 0;
    into[o + CAR.roof] = s.roof;
    into[o + CAR.torqueNm] = state.torqueNm;
    into[o + CAR.powerKw] = state.powerKw;
    into[o + CAR.turboRpm] = state.turboRpm;
    into[o + CAR.manual] = k === 0 && this.settings.manual ? 1 : 0;
    into[o + CAR.rescues] = s.rescues;
    const r = out.rider;
    if (r) {
      into[o + CAR.lean] = r.lean;
      into[o + CAR.pitch] = r.pitch;
      into[o + CAR.barAngle] = r.barAngle;
      into[o + CAR.lateral] = r.lateralM;
      into[o + CAR.forward] = r.forwardM;
      into[o + CAR.tuck] = r.tuck;
      into[o + CAR.foot] = r.foot;
      into[o + CAR.fallen] = r.fallen ? 1 : 0;
      into[o + CAR.held] = r.wheelieHeld ? 1 : r.stoppieHeld ? -1 : 0;
      into[o + CAR.leanLimit] = r.leanLimit;
      into[o + CAR.shift] = k === 0 ? this.riderShift : 0;
    } else for (let i = CAR.lean; i <= CAR.shift; i++) into[o + i] = 0;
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
