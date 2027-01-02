// Le défilé de l'accueil : la voiture choisie roule dans le tunnel. On en choisit une autre : elle accélère et s'en va, la nouvelle allume ses phares
// derrière, la rejoint et prend sa place (les allures : sim/convoy.ts). Rien n'attend : un nouveau choix coupe l'arrivée en cours.
import * as THREE from 'three';
import { CarModel } from '../../cars/car.ts';
import type { PaintSpec } from '../../cars/materials.ts';
import { isTwoWheeler, type CarPhysics } from '../../cars/physics.ts';
import { poseState } from '../../cars/state.ts';
import { SONG, hit, lag } from '../audio/score.ts';
import { SWEEPS } from '../audio/music.ts';
import type { GameSound, Guest } from '../audio/sound.ts';
import type { CarSetup } from '../physics/carHost.ts';
import { ARCH, CRUISE, FAR, FROM, GAP, TAP, arrivalAt, arrivalTime, behind, clear, coasting, departure, partWays } from '../sim/convoy.ts';
import { Ride } from '../sim/ride.ts';
import { Flame, Glow } from './flame.ts';
import { drawnKey, type GameGarage } from './garage.ts';
import { HeadlightFlare, Tunnel, tunnelEnvironment } from './tunnel.ts';

/** Où celle qui part s'est perdue (m) : dans la brume et hors de portée d'oreille. Et d'où une autre peut venir, au plus. */
const GONE = 130, MOST = 165;
/** On l'entend encore bien après l'avoir perdue de vue : les parois portent le son. Là, il n'en reste rien (m). */
const SILENT = 440;
/** Le temps que mettent ses phares à percer la brume (s). */
const DAWN = 1.4;
/** Un coup de gaz : ce que la voiture prend d'avance sur la caméra par m/s² (m), et au plus. */
const LEAD = 0.2, LEAD_MAX = 1.5;
/** Les voitures à la fois sur la route : celle qui arrive, et celles qui partent. */
const SLOTS = 4;

/** Le plus long pas de la scène (s). */
const STEP_MAX = 0.05;
/** La place laissée à la voiture, en pixels de la page. */
export interface Stage { left: number; right: number; top: number; bottom: number }

/** Ce qu'on présente : le véhicule à dessiner, sa teinte, celui qu'on entend, et son accélération quand il s'en va (m/s²). */
export interface Entry { physics: CarPhysics; paint: PaintSpec; setup: CarSetup; pull: number }

interface Actor {
  physics: CarPhysics;
  setup: CarSetup;
  pull: number;
  /** Sa voix ; nulle pendant une partie. */
  voice: Guest | null;
  /** D'où elle est entrée (m derrière) ; 0, elle était déjà là. */
  from: number;
  model: CarModel;
  holder: THREE.Group;
  flares: HeadlightFlare[];
  flames: Flame[];
  slot: number;
  /** Un deux-roues : sa roue avant qui se lève, sa fourche, et l'élan de son pilote (m). */
  ride: Ride | null;
  sway: number;
  leaving: boolean;
  /** Elle doit s'en aller, mais une autre est encore devant : elle finit d'arriver en attendant que la voie se libère. */
  waiting: boolean;
  /** Depuis l'arrivée ou le départ (s) ; où elle en est le long de la route (m), sa vitesse face à la caméra (m/s), son accélération. */
  age: number;
  x: number;
  v: number;
  a: number;
  phase: number;
}

export class Parade {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.1, 400);
  readonly tunnel = new Tunnel();
  /** Les animations coupées : la route est arrêtée, et une voiture en remplace une autre sur place. */
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly actors: Actor[] = [];
  /** Celles qu'on ne voit plus et qu'on entend encore. */
  private lost: Pick<Actor, 'voice' | 'pull' | 'age' | 'x' | 'v'>[] = [];
  private here: Actor | null = null;
  /** La voiture voulue : une demande plus récente rend l'ancienne inutile. */
  private wanted = 0;
  private time = 0;
  /** Le coup de gaz : tenu, depuis quand il agit (s ; négatif, pas encore), ce qu'on roule de plus que l'allure (m/s) et l'élan (m/s²) ; l'avance de la
   *  voiture sur la caméra (m) et sa vitesse, et l'angle d'une moto sur sa roue arrière (rad). */
  private readonly gas = { held: false, asked: false, age: -1, v: 0, a: 0, lead: 0, leadV: 0, lift: 0 };
  /** La dernière détonation : à quelles sorties, ce que sa flamme donne encore, et la lumière qu'on en voit (une salve fait une lueur qui tremble, pas
   *  un stroboscope). */
  readonly blast = { from: null as Actor | null, heat: 0, light: 0 };
  /** La musique à l'image : ce que le tunnel prend d'allure pour passer un arceau à chaque temps (m/s), et la lumière des lampes. */
  private nudge = 0;
  private lit = 1;
  private readonly glow = new Glow();
  private readonly flash = new THREE.PointLight(0xff8c3a, 0, 9, 2);
  private readonly mouth = new THREE.Vector3();
  private readonly jet = new THREE.Vector3();
  /** Le regard : l'angle autour de la voiture, que la souris ajoute ; il suit un peu celle qui part, et passe d'une taille à l'autre sans saut. */
  private turn = 0;
  private tilt = 0;
  private gaze = 0;
  private readonly size = new THREE.Vector3();
  /** Le regard revient de lui-même devant la voiture : une autre arrive, et c'est de là qu'on la voit venir. */
  private front = false;
  private readonly eye = new THREE.Vector3(9, 1.1, 4);
  private lens = 42;
  private placed = false;
  private finer: Promise<void> | null = null;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly garage: GameGarage, private readonly sound: GameSound) {
    this.scene.environment = tunnelEnvironment(renderer);
    this.scene.add(this.tunnel.root);
    // Une lumière douce, du côté de l'œil : la voiture garde sa couleur entre deux lampes. Un contre-jour découpe son toit.
    const key = new THREE.DirectionalLight(0xfff1e4, 1.5), rim = new THREE.DirectionalLight(0xffc9a0, 1.1);
    key.position.set(6, 5, 7);
    rim.position.set(-7, 5, -5);
    this.scene.add(key, rim, this.flash, this.glow.mesh);
    sound.onblast = (guest, force) => this.pop(guest, force);
  }

  /** La voiture qu'on regarde est là, ou en chemin. */
  get physics(): CarPhysics | null {
    return this.here?.physics ?? null;
  }
  /** Plus rien n'arrive ni ne part. */
  get still(): boolean {
    return this.here !== null && this.here.x > -0.3 && !this.actors.some((a) => a.waiting || (a.leaving && a.x < 20));
  }

  /** Une autre voiture : celle d'avant s'en va, celle-ci arrive dès que son dessin est prêt. */
  async present(e: Entry): Promise<void> {
    const mine = ++this.wanted, was = this.here;
    // Encore au loin : elle continue de venir tant que l'autre n'est pas prête, et lui laisse sa place.
    const far = was !== null && was.x < FAR;
    this.surge(false);
    this.gas.asked = false;
    if (was && !far) {
      this.leave(was);
      this.here = null;
    }
    this.front = true;
    await this.ready(e.physics);
    if (mine !== this.wanted) return;
    if (far && this.here === was && was.x < FAR) {
      const { from, age, x, v } = was;
      this.remove(was);
      this.here = Object.assign(this.enter(e, from), { age, x, v });
    } else {
      if (this.here) this.leave(this.here);
      // Derrière la dernière, à bonne distance.
      this.here = this.enter(e, this.calm.matches ? 0 : Math.min(MOST, Math.max(FROM, GAP - Math.min(0, ...this.actors.map((a) => a.x)))));
    }
    void this.refine();
  }

  /** La même voiture, réglée autrement : elle change sur place. */
  async wear(e: Entry): Promise<void> {
    const mine = ++this.wanted, was = this.here, p = e.physics;
    if (was && drawnKey(was.physics) === drawnKey(p)) {
      // Rien ne se voit, mais un moteur réglé s'entend.
      Object.assign(was, { setup: e.setup, pull: e.pull });
      if (was.voice) this.sound.change(was.voice, e.setup);
      return;
    }
    // L'ancienne reste à l'écran le temps que la nouvelle ait ses détails.
    if (was && !this.garage.has(p, 0)) await this.garage.load(p, 1, 20);
    else await this.ready(p);
    if (mine !== this.wanted) return;
    const now = this.enter(e, 0, was?.voice);
    if (was) {
      if (was.voice) this.sound.change(was.voice, e.setup);
      Object.assign(now, { age: was.age, from: was.from, x: was.x, v: was.v, a: was.a, phase: was.phase });
      was.voice = null;
      for (let i = 0; i < 4; i++) now.model.state.wheels[i].spin = was.model.state.wheels[i].spin;
      this.remove(was);
    }
    this.here = now;
    this.pose(now, 0);
    void this.refine();
  }

  /** Un coup de gaz, tant qu'on le tient : la voiture bondit, la caméra la rattrape. Elle attend d'être à sa place. */
  surge(on: boolean): void {
    if (this.calm.matches) return;
    this.gas.held = on;
    // Une pression plus brève qu'une image compte quand même.
    if (on) this.gas.asked = true;
  }
  get roused(): boolean {
    return this.gas.age >= 0;
  }

  private rush(dt: number): void {
    const g = this.gas, car = this.here, ready = car !== null && (!car.from || car.age >= arrivalTime(car.from));
    if ((g.held || g.asked) && ready && g.age < 0) {
      g.age = 0;
      if (car.voice) this.sound.surge(car.voice, true);
      this.sound.music?.push(true);
    } else if (g.age >= 0) {
      g.age += dt;
      if (!g.held && g.age > TAP) {
        g.age = -1;
        if (car?.voice) this.sound.surge(car.voice, false);
        this.sound.music?.push(false);
      }
    }
    if (ready) g.asked = false;
    const on = g.age >= 0 && car !== null, ride = car?.physics.body === 'motorcycle' ? car.ride : null;
    if (ride && (on || g.v > 0 || ride.angle > 0)) {
      // À petits pas : elle bascule vite.
      const n = Math.max(1, Math.ceil(dt / 0.004));
      for (let k = 0; k < n; k++) g.a = ride.lift(dt / n, on, g.v, coasting(g.v));
    } else g.a = on ? departure(g.age, g.v, car.pull) : coasting(g.v);
    g.lift = ride?.angle ?? 0;
    g.v = Math.max(0, g.v + g.a * dt);
    // Un ressort, sans dépassement.
    const lead = ready ? Math.max(-0.5, Math.min(LEAD_MAX, g.a * LEAD)) : 0;
    g.leadV += (12 * (lead - g.lead) - 6.9 * g.leadV) * dt;
    g.lead += g.leadV * dt;
  }

  setPaint(paint: PaintSpec): void {
    this.here?.model.setPaint(paint);
  }

  /** Tourner autour de la voiture, à la souris ou au doigt (rad). */
  look(turn: number, tilt: number): void {
    this.front = false;
    this.turn += turn;
    this.tilt = Math.max(-0.5, Math.min(1, this.tilt + tilt));
  }

  /** Le regard revient devant ; `hard` : la caméra y va d'un coup, on revient d'une partie. */
  cut(hard: boolean): void {
    this.front = true;
    if (hard) this.placed = false;
  }

  /** On entend la voiture du tunnel, ou plus rien : une partie commence. */
  listen(on: boolean): void {
    if (!on) {
      this.sound.hush();
      this.lost = [];
      for (const a of this.actors) a.voice = null;
    } else if (this.here && !this.here.voice) this.here.voice = this.sound.roll(this.here.setup, { still: this.calm.matches });
  }

  /** Les voitures dont le dessin sert encore. */
  get cars(): CarPhysics[] {
    return this.actors.map((a) => a.physics);
  }

  private async ready(p: CarPhysics): Promise<void> {
    if (!this.garage.has(p, 0) && !this.garage.has(p, 1) && !this.garage.has(p, 2)) await this.garage.load(p, 2, 20);
  }

  private best(p: CarPhysics): 0 | 1 | 2 {
    return this.garage.has(p, 0) ? 0 : this.garage.has(p, 1) ? 1 : 2;
  }

  /** Les détails, un niveau après l'autre, tant que c'est la voiture voulue. */
  private refine(): Promise<void> {
    this.finer ??= (async () => {
      for (;;) {
        const a = this.here;
        if (!a) return;
        const lod = this.best(a.physics);
        if (a.model.lod !== lod) a.model.setLod(lod);
        if (lod === 0) return;
        await this.garage.load(a.physics, lod === 2 ? 1 : 0, lod === 2 ? 15 : 8);
      }
    })().catch((error: unknown) => console.warn(error)).finally(() => {
      this.finer = null;
      if (this.here && this.here.model.lod !== this.best(this.here.physics)) void this.refine();
    });
    return this.finer;
  }

  /** Une voiture entre, `from` mètres derrière (0 : elle est déjà là), avec sa voix ou celle d'avant ses réglages. */
  private enter({ physics: p, paint, setup, pull }: Entry, from: number, voice: Guest | null = null): Actor {
    while (this.actors.length >= SLOTS) this.remove(this.actors[0]);
    const slot = [0, 1, 2, 3].find((s) => !this.actors.some((a) => a.slot === s))!;
    const model = new CarModel(p, this.garage, { paint, lod: this.best(p), castShadow: false });
    model.eachMaterial((m, inside) => this.tunnel.shine(m, inside));
    const holder = new THREE.Group();
    holder.add(model.root);
    const flares = model.headlights.map((h) => {
      const f = new HeadlightFlare();
      h.add(f.mesh);
      return f;
    });
    const flames = model.exhaustOutlets.map((o) => {
      const f = new Flame((o.userData.radius as number) ?? 0.03);
      o.add(f.group);
      return f;
    });
    this.scene.add(holder);
    const a: Actor = { physics: p, setup, pull, voice: voice ?? this.sound.roll(setup, { from: from || undefined, still: this.calm.matches }), from, model, holder, flares, flames, slot, ride: rideOf(p), sway: 0, leaving: false, waiting: false, age: 0, x: -from, v: from ? arrivalAt(0, from).v : 0, a: 0, phase: Math.random() * 20 };
    this.actors.push(a);
    this.pose(a, 0);
    return a;
  }

  private leave(a: Actor): void {
    if (this.calm.matches) {
      this.remove(a);
      return;
    }
    if (!this.free(a)) {
      a.waiting = true;
      return;
    }
    // Le regard garde l'avance qu'elle avait, et la suit un instant.
    this.gaze += 0.65 * this.gas.lead;
    partWays(a, this.gas);
    this.go(a);
  }
  private go(a: Actor): void {
    a.waiting = false;
    a.leaving = true;
    if (a.voice) this.sound.away(a.voice);
  }
  /** Celle de devant, entrée juste avant elle. */
  private ahead(a: Actor): Actor | undefined {
    return this.actors[this.actors.indexOf(a) - 1];
  }
  private free(a: Actor): boolean {
    const b = this.ahead(a);
    return !b || (b.leaving && clear({ x: a.x, v: a.v + this.gas.v }, b));
  }

  private remove(a: Actor): void {
    this.tunnel.setCar(a.slot, false);
    if (a.voice && a.leaving) this.lost.push(a);
    else if (a.voice) this.sound.drop(a.voice);
    for (const f of a.flares) f.dispose();
    for (const f of a.flames) f.dispose();
    if (this.blast.from === a) Object.assign(this.blast, { from: null, heat: 0 });
    a.model.dispose();
    a.holder.removeFromParent();
    this.actors.splice(this.actors.indexOf(a), 1);
  }

  /** Une voiture avance : son élan, ses roues, sa caisse qui s'assoit ou qui plonge. */
  private pose(a: Actor, dt: number): void {
    const before = a.v;
    a.age += dt;
    if (a.leaving) {
      // Une moto sur sa roue arrière s'en va dessus.
      if (a.ride && a.ride.angle > 0) for (let k = 0, n = Math.max(1, Math.ceil(dt / 0.004)); k < n; k++) a.v += (a.ride.lift(dt / n, true, a.v, 0) * dt) / n;
      else {
        const b = this.ahead(a), own = departure(a.age, a.v, a.pull);
        a.v += (b ? Math.min(own, behind(a, b)) : own) * dt;
      }
      a.x += a.v * dt;
    } else if (a.from) Object.assign(a, arrivalAt(a.age, a.from));
    const mine = a === this.here ? this.gas : null;
    // Elles vont à leur allure ; c'est la caméra qui avance plus vite, avec celle qu'elle suit.
    if (a.leaving) a.x -= this.gas.v * dt;
    // La caisse met un instant à s'asseoir ou à plonger : ses ressorts, pas un levier.
    if (dt > 0) a.a += (Math.max(-12, Math.min(12, (a.v - before) / dt + (mine?.a ?? 0))) - a.a) * (1 - Math.exp(-dt * 5));
    const p = a.physics, s = a.model.state, road = this.calm.matches ? 0 : CRUISE, speed = road + a.v + (a.leaving ? 0 : this.gas.v), t = this.time + a.phase;
    const live = road > 0 ? 1 : 0, bike = isTwoWheeler(p.body);
    // Une moto a sa fourche et son bras : ce qu'ils s'enfoncent donne sa hauteur et son assiette.
    let sink = 0, dive = Math.max(-0.04, Math.min(0.04, -a.a * 0.0034));
    if (a.ride) {
      const pushed = a.leaving || !mine ? (a.v - before) / Math.max(dt, 1e-3) : (a.v - before) / Math.max(dt, 1e-3) + mine.a, n = Math.max(1, Math.ceil(dt / 0.004));
      if (dt > 0) for (let k = 0; k < n; k++) a.ride.settle(dt / n, Math.max(-9, Math.min(13, pushed)));
      const [front, rear] = a.ride.travel, xr = p.axleX[1] - p.offset[0];
      dive = (front - rear) / (p.axleX[0] - p.axleX[1]);
      sink = rear - xr * dive;
    }
    const pose = poseState(p, s, {
      heave: sink + live * (0.004 * Math.sin(t * 7.3) + 0.003 * Math.sin(t * 11.9 + 1)),
      roll: live * (bike ? 0.02 * Math.sin(t * 0.9) : 0.004 * Math.sin(t * 2.1)),
      pitch: dive + live * 0.002 * Math.sin(t * 5.1),
      steer: live * 0.006 * Math.sin(t * 0.8),
    });
    const lift = a.ride?.angle ?? 0;
    if (lift > 0) {
      // Autour du moyeu arrière : la roue reste posée.
      const c = Math.cos(lift), n = Math.sin(lift), ch = Math.cos(lift / 2), sh = Math.sin(lift / 2);
      const [x, y, z] = pose.position, dx = x - p.axleX[1], dz = z - p.wheelZ[1], [qw, qx, qy, qz] = pose.orientation;
      a.model.setPose([p.axleX[1] + c * dx - n * dz, y, p.wheelZ[1] + n * dx + c * dz], [ch * qw + sh * qy, ch * qx - sh * qz, ch * qy - sh * qw, ch * qz + sh * qx]);
    } else a.model.setPose(pose.position, pose.orientation);
    for (let i = 0; i < 4; i++) {
      const w = s.wheels[i];
      // En l'air, la roue avant garde son élan ; le sol la relance d'un coup.
      const rolls = speed / Math.max(p.wheelZ[i < 2 ? 0 : 1], 0.15);
      w.omega = lift > 0.004 && i < 2 ? w.omega * Math.exp(-dt * 0.12) : rolls;
      w.spin += w.omega * dt;
    }
    if (s.rider) {
      // Ses bras encaissent : il recule quand elle pousse, avance quand elle freine, et garde les yeux sur la route.
      a.sway += (Math.max(-0.07, Math.min(0.05, -0.0075 * a.a - 0.05 * lift)) - a.sway) * (1 - Math.exp(-dt * 7));
      s.rider.forward = a.sway;
      s.rider.pitch = lift;
    }
    s.lights = true;
    s.brake = !a.leaving && a.a < -2.5 ? 1 : 0;
    const at = a.x + (mine?.lead ?? 0), bend = this.tunnel.at(at);
    a.holder.position.set(at, bend.y, bend.z);
    a.holder.rotation.set(0, bend.heading, bend.slope);
    a.model.update(s);
    // Ses phares percent la brume avant elle : deux lueurs qui montent, puis la voiture s'en dégage (la brume des murs, `shine`).
    const lit = a.from && !a.leaving ? smooth(Math.min(a.age / DAWN, 1)) : 1, away = Math.abs(a.x);
    for (const f of a.flares) f.set(lit * (0.7 + 2 * Math.min(1, Math.max(0, -a.x - 2) / 30)) * Math.exp(-Math.max(0, away - 30) * 0.011));
    this.tunnel.setCar(a.slot, true, at, 0, [p.length / 2, p.width / 2], lit, s.brake);
  }

  /** Une détonation qu'on entend : une flamme à ses sorties, et sa lumière sur la route et les murs. */
  private pop(guest: Guest, force: number): void {
    const a = this.actors.find((o) => o.voice === guest);
    if (!a?.flames.length) return;
    // L'œil compresse : un coup quatre fois plus faible paraît à peine moitié moins lumineux.
    const power = Math.min(1, Math.max(force, 0)) ** 0.6;
    // D'une ligne double, les deux bouches ne crachent pas toujours ensemble.
    a.flames.forEach((f, i) => {
      if (i === 0 || Math.random() > 0.35) f.fire(Math.max(0.3, power));
    });
    this.blast.from = a;
    this.blast.heat = Math.max(this.blast.heat, power);
  }

  private burn(dt: number): void {
    const b = this.blast;
    for (const a of this.actors) for (const f of a.flames) f.step(dt);
    b.heat *= Math.exp(-dt / 0.07);
    if (b.heat < 0.004) b.heat = 0;
    b.light += (b.heat - b.light) * (1 - Math.exp(-dt / (b.heat > b.light ? 0.006 : 0.09)));
    if (b.light < 0.004 && !b.heat) b.light = 0;
    if (b.from) {
      // Entre ses sorties, un peu derrière elles : là où la flamme est la plus grosse.
      const outlets = b.from.model.exhaustOutlets;
      this.mouth.set(0, 0, 0);
      for (const o of outlets) this.mouth.add(o.localToWorld(this.jet.set(0.22, 0, 0)));
      this.mouth.divideScalar(outlets.length);
    }
    this.flash.position.copy(this.mouth);
    this.flash.intensity = 9 * b.light;
    this.glow.mesh.position.copy(this.mouth);
    this.glow.set(b.light);
    this.tunnel.blast(this.mouth, b.light);
  }

  private advance(dt: number): void {
    this.time += dt;
    this.rush(dt);
    this.tunnel.update(dt, this.calm.matches ? 0 : CRUISE + this.gas.v + this.nudge);
    for (const a of [...this.actors]) {
      if (a.waiting && this.free(a)) {
        partWays(a, { age: -1, v: this.gas.v, lead: 0, leadV: 0 });
        this.go(a);
      }
      this.pose(a, dt);
      if (a.leaving && a.x > GONE) this.remove(a);
    }
    for (const o of this.lost) {
      o.age += dt;
      o.v += departure(o.age, o.v, o.pull) * dt;
      o.x += (o.v - this.gas.v) * dt;
    }
  }

  /**
   * La musique mène le tunnel, sans se faire remarquer. À l'allure de croisière il passe un arceau par temps : on y ajoute ou retire quelques km/h jusqu'à ce
   * qu'il passe sur le temps, puis plus rien. Les lampes battent avec la batterie, d'un dixième ; et quand elle entre, une vague de lumière file devant.
   */
  private dance(dt: number): void {
    const heard = this.calm.matches ? null : this.sound.music?.heard() ?? null;
    let level = 1, x = 0, power = 0;
    this.nudge = 0;
    if (heard) {
      if (!this.roused && this.gas.v < 0.3) this.nudge = Math.max(-1.8, Math.min(1.8, lag(heard.beat, this.tunnel.arch) * ARCH * 1.2));
      // Ce que joue la batterie en ce moment, sur une mesure : sans elle, le tunnel se retient.
      let drums = 0;
      for (let k = 0; k < SONG.beats; k++) drums += hit(heard.beat - k) / SONG.beats;
      level = 1 - heard.share * 0.26 * (1 - Math.min(1, drums / 0.5)) + 0.13 * heard.pulse;
      for (const bar of SWEEPS) {
        const q = heard.beat - bar * SONG.beats;
        if (q >= 0 && q < 5) {
          x = -40 + 42 * q;
          power = 1.5 * heard.share * (1 - q / 5);
        }
      }
    }
    // Une lampe monte vite et retombe doucement.
    this.lit += (level - this.lit) * (1 - Math.exp(-dt / (level > this.lit ? 0.02 : 0.1)));
    this.tunnel.beat(this.lit, x, power);
  }

  /** Les programmes de dessin de ce qui est là, compilés d'avance. */
  async warm(): Promise<void> {
    await this.renderer.compileAsync(this.scene, this.camera);
  }
  /** Le rideau se lève : la route reprend au temps `beat` du morceau, vide, et la voiture y entre, tous phares allumés. */
  open(e: Entry, beat: number): void {
    for (const a of [...this.actors]) this.remove(a);
    this.wanted++;
    this.gas.held = this.gas.asked = false;
    if (!this.calm.matches) this.tunnel.arch = beat;
    this.placed = false;
    this.here = this.enter(e, this.calm.matches ? 0 : FROM);
    void this.refine();
  }
  /** Le dessin de la voiture voulue est là, au plus fin. */
  async complete(): Promise<void> {
    while (!this.here) await new Promise((r) => setTimeout(r, 20));
    await this.refine();
  }
  /** La route se cale sur la musique pendant qu'on ne la voit pas. */
  align(beat: number): void {
    if (!this.calm.matches) this.tunnel.arch = beat;
  }

  private aim(dt: number, stage: Stage): void {
    if (this.front) {
      // Par le plus court, même après plusieurs tours.
      this.turn -= 2 * Math.PI * Math.round(this.turn / (2 * Math.PI));
      const back = Math.exp(-dt * 4);
      this.turn *= back;
      this.tilt *= back;
      if (Math.abs(this.turn) + Math.abs(this.tilt) < 0.002) this.front = false;
    }
    const w = innerWidth, h = innerHeight, c = this.camera, p = this.here?.physics ?? this.actors[this.actors.length - 1]?.physics;
    const { size } = this;
    size.lerp(new THREE.Vector3(Math.max(p?.length ?? 4.4, 2.5), Math.max(p?.width ?? 1.8, 1.1), (p?.height ?? 1.4) * (1 + 0.9 * this.gas.lift)), this.placed ? 1 - Math.exp(-dt * 2.4) : 1);
    const { x: length, y: width, z: height } = size;
    // De trois quarts avant, le tunnel qui fuit derrière ; la caméra respire un peu.
    const live = this.calm.matches ? 0 : 1;
    const around = 0.44 + this.turn + live * 0.07 * Math.sin(this.time * 0.21), cos = Math.cos(around), sin = Math.sin(around);
    const wide = length * Math.abs(sin) + width * Math.abs(cos), deep = (length * Math.abs(cos) + width * Math.abs(sin)) / 2;
    const room = Math.max(0.2, (stage.right - stage.left) / h), tall = Math.max(0.2, (stage.bottom - stage.top) / h);
    const fill = 0.84;
    const fit = (tan: number): number => Math.max(wide / (2 * tan * room * fill), (height * 1.15) / (2 * tan * tall * fill)) + deep * 0.8;
    const rest = Math.tan((38 * Math.PI) / 360);
    // Les murs sont à 7,4 m : plus près, l'objectif s'ouvre.
    const far = Math.min(fit(rest), 6.1 / Math.max(Math.abs(sin), 0.05), 17);
    let tan = rest;
    for (let k = 0; k < 6; k++) tan *= 1 + 0.7 * ((fit(tan) - deep * 0.8) / Math.max(far - deep * 0.8, 1) - 1);
    // À pleine charge, l'objectif s'ouvre un peu : la route file plus vite.
    const lens = (2 * Math.atan(Math.min(tan * (1 + 0.15 * smooth(Math.min(this.gas.v / 30, 1))), 0.95)) * 180) / Math.PI;
    const up = 0.92 + 0.22 * height + 1.3 * this.tilt + live * 0.04 * Math.sin(this.time * 0.33);
    const ease = this.placed ? 1 - Math.exp(-dt * 7) : 1;
    this.placed = true;
    this.eye.lerp(new THREE.Vector3(far * cos, Math.max(up, 0.25), far * sin), ease);
    this.lens += (lens - this.lens) * ease;
    const gone = this.actors.find((a) => a.leaving && a.x < 12);
    this.gaze += ((gone ? Math.max(0, Math.min(1.6, gone.x * 0.3)) : 0) - this.gaze) * (1 - Math.exp(-dt * 2.6));
    c.position.copy(this.eye);
    c.fov = this.lens;
    c.aspect = w / h;
    c.lookAt(this.gaze + 0.65 * this.gas.lead, height * 0.46, 0);
    c.setViewOffset(w, h, w / 2 - (stage.left + stage.right) / 2, h / 2 - (stage.top + stage.bottom) / 2, w, h);
  }

  frame(dt: number, stage: Stage): void {
    // Une image lente ne ralentit pas la scène : ce qu'elle doit se joue à petits pas.
    for (let k = 0, n = Math.max(1, Math.ceil(dt / STEP_MAX)); k < n; k++) this.advance(dt / n);
    // Un éclair, lui, dure au moins une image : il ne s'éteint pas entre deux.
    this.burn(Math.min(dt, STEP_MAX));
    this.dance(dt);
    const a = this.here, coming = a?.from ? Math.max(0, 1 - a.age / arrivalTime(a.from)) : 0;
    this.tunnel.wave(a?.x ?? 0, 0.9 * coming);
    this.aim(dt, stage);
    // L'oreille est la caméra.
    for (const o of this.actors) if (o.voice) this.sound.hear(o.voice, o.holder.position.x, o.holder.position.y, o.holder.position.z, this.camera, 1 + this.time);
    for (const o of this.lost) {
      const bend = this.tunnel.at(o.x);
      if (o.x < SILENT) this.sound.hear(o.voice!, o.x, bend.y, bend.z, this.camera, 1 + this.time);
      else this.sound.drop(o.voice!);
    }
    this.lost = this.lost.filter((o) => o.x < SILENT);
    const r = this.renderer;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.15;
    r.render(this.scene, this.camera);
  }
}

/** Le deux-roues que dessine cette physique, son pilote compris. */
const rideOf = (p: CarPhysics): Ride | null => (isTwoWheeler(p.body) ? new Ride({ wheelbase: p.axleX[0] - p.axleX[1], ahead: p.offset[0] - p.axleX[1], height: p.offset[2], bump: p.bump, rebound: p.rebound }) : null);
const smooth = (x: number): number => x * x * (3 - 2 * x);
