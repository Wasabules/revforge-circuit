// Les caméras : poursuite, capot, habitacle (la tête du conducteur du montage), bord de piste, drone, et une caméra au ras d'une roue. Chacune dit
// quand elle saute : l'écoute fait alors un fondu au lieu de traverser l'espace.
import * as THREE from 'three';
import type { GameMap, Route } from '../../maps/types.ts';
import type { V3 } from '../../cars/kit/vec.ts';
import { isTwoWheeler, type CarPhysics } from '../../cars/physics.ts';
import { clamp } from '../physics/linear.ts';
import type { Statics } from '../physics/statics.ts';
import { groundSample } from '../physics/wheelGround.ts';
import { CAR, WHEEL, carAt, wheelAt } from '../sim/protocol.ts';
import type { Scenery } from './scenery.ts';
import { Operator, seeded, type Spot, type Subject } from './operator.ts';

export const CAMERAS = ['chase', 'hood', 'cabin', 'trackside', 'drone', 'suspension'] as const;
export type CameraMode = (typeof CAMERAS)[number];

const UP = new THREE.Vector3(0, 1, 0);

/** Un ressort critique : rejoint sa cible sans dépasser, quelle que soit la cadence. */
class Smooth {
  private v = 0;
  constructor(public x = 0) {}
  set(x: number): void {
    this.x = x;
    this.v = 0;
  }
  to(target: number, time: number, dt: number): number {
    const w = 2 / time, e = Math.exp(-w * dt);
    const d = this.x - target;
    const k = (this.v + w * d) * dt;
    this.v = (this.v - w * k) * e;
    this.x = target + (d + k) * e;
    return this.x;
  }
}

/** Un endroit de la route d'où l'on filme : plusieurs places possibles, des deux côtés, de près, de loin, accroupi ou perché. */
interface Station {
  /** L'abscisse le long de la route (m). */
  along: number;
  x: number;
  z: number;
  spots: Spot[];
  /** La place du dernier passage. */
  last: number;
}
/** Une prise dure au moins cela (s), sauf si la voiture est sortie du cadre. */
const SHORTEST = 1.5;
const FARTHEST = 240;
/** Ce que vaut une place juste après une autre : du même côté, à la même distance et à la même hauteur, ce serait le même passage. */
const novelty = (w: Spot, last: Spot): number => (w.side !== last.side ? 1 : Math.abs(w.off - last.off) < 4 && Math.abs(w.height - last.height) < 1.2 ? 0.08 : 0.4);

export class CameraRig {
  mode: CameraMode = 'chase';
  /** La roue de la caméra de suspension. */
  wheel = 0;
  /** Le regard autour (rad), par la souris ou le stick droit. */
  yaw = 0;
  pitch = 0;
  private cut = true;
  private readonly heading = new Smooth();
  private readonly height = new Smooth();
  private readonly distance = new Smooth(6);
  private readonly lookUp = new Smooth();
  /** De combien la voiture est couverte (0 : à ciel ouvert, 1 : sous une voûte). */
  private readonly under = new Smooth();
  private readonly fov = new Smooth(58);
  private readonly roll = new Smooth();
  private droneYaw = new Smooth();
  private readonly dronePosition = new THREE.Vector3();
  /** Le bord de piste : où filmer, d'où l'on filme, et qui tient la caméra. Une autre graine, d'autres prises. */
  seed = 1;
  /** Le décor dessiné, où la caméra ne doit ni entrer ni se cacher. Absent, on ne connaît que le sol et les murs de la physique. */
  scenery: Scenery | null = null;
  private readonly stations: Station[] = [];
  private readonly lineAlong: number[] = [];
  private station = -1;
  private spot: Spot | null = null;
  private readonly operator = new Operator();
  private readonly subject: Subject;
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private passes = 0;
  private shotTime = 0;
  private leaving = 0;
  private hidden = 0;
  private looks = 0;
  private shake = 0;
  private shakeTime = 0;
  private turns = 0;
  private lastHeading = 0;
  private readonly bike: boolean;
  /** Les yeux du pilote d'une moto (repère de la voiture) : ils suivent son buste. */
  eye: readonly number[] | null = null;
  private readonly sample = groundSample();
  private readonly p = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly back = new THREE.Quaternion();
  private readonly target = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly a = new THREE.Vector3();
  private readonly head = { x: new Smooth(), y: new Smooth(), z: new Smooth() };

  constructor(
    readonly camera: THREE.PerspectiveCamera,
    private readonly map: GameMap,
    private readonly statics: Statics,
    private readonly physics: CarPhysics,
  ) {
    this.bike = isTwoWheeler(physics.body);
    this.subject = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, length: physics.length, width: physics.width, height: physics.height };
    if (map.routes[0]) this.placeStations(map.routes[0]);
  }

  /**
   * D'où filmer, tous les 60 à 130 m : des places d'où l'on voit la route, ni derrière un mur, ni derrière un talus, ni au fond d'un ravin. On en garde
   * plusieurs par endroit : au passage suivant, la caméra sera ailleurs.
   */
  private placeStations(route: Route): void {
    const { line, closed } = route;
    const n = line.length, random = seeded(n);
    let since = 1e9, gap = 0, along = 0;
    for (let k = 0; k < n; k++) {
      this.lineAlong.push(along);
      const p = line[k], q = line[(k + 1) % n];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      along += l;
      since += l;
      if (since < gap || l < 1e-6 || (!closed && k === n - 1)) continue;
      const spots: Spot[] = [], covered = this.ceilingAt(p[0], p[1]) < Infinity;
      // Sous une voûte, la caméra se serre contre le mur.
      for (const side of [-1, 1]) for (const off of covered ? [0.55] : [1.6 + random(), 4 + 2 * random(), 8 + 7 * random()]) {
        for (const up of covered || off < 3 ? [0.6 + 1.3 * random()] : [0.5 + 0.5 * random(), off < 7 ? 1.6 + 0.5 * random() : 2.2 + 2.2 * random()]) {
          // Jamais tout à fait en face du même point de la route.
          const m = closed ? (k + Math.round(4 * random() - 2) + n) % n : clamp(k + Math.round(4 * random() - 2), 0, n - 2);
          const spot = this.spotAt(route, m, side, off, up);
          if (spot) spots.push(spot);
        }
      }
      if (!spots.length) continue;
      this.stations.push({ along: this.lineAlong[k], x: p[0], z: -p[1], spots, last: -1 });
      since = 0;
      gap = 60 + 70 * random();
    }
    this.lineAlong.push(along);
  }

  /** La place à `off` mètres du bord de la route, si l'on y voit au moins la moitié des cent mètres autour. */
  private spotAt({ line, halfWidth, closed }: Route, k: number, side: number, off: number, up: number): Spot | null {
    const n = line.length, p = line[k], q = line[(k + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 1e-6) return null;
    const d = side * (halfWidth[k] + off), x = p[0] - ((q[1] - p[1]) / l) * d, y = p[1] + ((q[0] - p[0]) / l) * d;
    const ground = this.map.ground(x, y, this.sample).height;
    const z = Math.max(ground + up, p[2] + Math.min(up, 1.2));
    // Trop au-dessus de son sol, la caméra flotterait.
    if (z - ground > 6 || ground - p[2] > 5 || z > this.ceilingAt(x, y) - 0.3) return null;
    let seen = 0, total = 0;
    for (let o = -20; o <= 20; o += 4) {
      const r = line[closed ? (k + o + n) % n : clamp(k + o, 0, n - 1)];
      total++;
      if (this.sees(x, y, z, r[0], r[1], r[2] + 0.7)) seen++;
    }
    return seen / total > 0.5 ? { x, y: z, z: -y, height: z - ground, side, off, seen: seen / total } : null;
  }

  /** Ni mur ni relief entre deux points (repère de la carte). */
  private sees(x: number, y: number, z: number, tx: number, ty: number, tz: number): boolean {
    const dx = tx - x, dy = ty - y, dz = tz - z;
    if (this.statics.clearShare(x, y, z, dx, dy, dz, 0.1) < 0.97) return false;
    for (let i = 1; i < 8; i++) if (this.map.ground(x + (dx * i) / 8, y + (dy * i) / 8, this.sample).height > z + (dz * i) / 8 + 0.1) return false;
    return true;
  }
  private spotSees(s: Spot, c: Subject): boolean {
    return this.sees(s.x, -s.z, s.y, c.x, -c.z, c.y + 0.3);
  }

  private isBuried(w: Spot): boolean {
    return (w.buried ??= this.scenery?.inside(w.x, w.y, w.z) ?? false);
  }
  /** Une place hors de la roche dessinée, d'où rien de dessiné ne cache la voiture, maintenant et dans une seconde. */
  private inTheOpen(w: Spot, c: Subject, soon: V3 | undefined): boolean {
    if (!this.scenery) return true;
    return !this.isBuried(w) && !this.scenery.between(w.x, w.y, w.z, c.x, c.y + 0.7, c.z) && !(soon && this.scenery.between(w.x, w.y, w.z, soon[0], soon[2] + 0.9, -soon[1]));
  }

  /** Le passage suivant : une place devant la voiture, qui la voit arriver, et pas celle du dernier tour. */
  private nextShot(c: Subject): void {
    const random = seeded(Math.imul(this.seed, 0x9e3779b1) + Math.imul(++this.passes, 0x85ebca6b));
    for (let i = 0; i < 3; i++) random();
    const speed = Math.hypot(c.vx, c.vz);
    const ahead = clamp(speed * (1.2 + 1.3 * random()), 26, 205);
    const before = this.station, here = before >= 0 ? this.spot : null;
    const nearest = (far: (s: Station) => number, count: number): { i: number; far: number }[] =>
      this.stations.map((s, i) => ({ i, far: far(s) + (i === before ? 60 : 0) })).sort((a, b) => a.far - b.far).slice(0, count);
    // Devant elle ; à défaut, en ville, n'importe où d'où on la voit.
    const ranked = [...nearest((s) => this.farFrom(s, c, speed, ahead), 4), ...nearest((s) => Math.hypot(s.x - c.x, s.z - c.z), 6)];
    const coming = this.comingUp(c, speed);
    let chosen = ranked[0].i, spot = -1;
    for (const { i } of ranked) {
      const s = this.stations[i];
      let total = 0;
      const weight = s.spots.map((w, j) => {
        if (Math.hypot(w.x - c.x, w.z - c.z) > 0.9 * FARTHEST || (here && Math.hypot(w.x - here.x, w.z - here.z) < 3) || !this.spotSees(w, c)) return 0;
        // Trop près d'une voiture très rapide, personne ne la suit ; et une caméra qui la perdrait derrière un mur aussitôt ne sert à rien.
        const room = clamp(Math.hypot(w.x - s.x, w.z - s.z) / (0.08 * speed + 0.1), 0, 1);
        let kept = 1;
        for (const soon of coming) if (this.sees(w.x, -w.z, w.y, soon[0], soon[1], soon[2] + 0.7)) kept++;
        const v = w.seen * (j === s.last ? 0.02 : 1) * (here ? novelty(w, here) : 1) * room ** 3 * (kept / 3) ** 3;
        total += v;
        return v;
      });
      while (total > 1e-9) {
        let at = random() * total, j = weight.findIndex((v) => v > 0 && (at -= v) <= 0);
        if (j < 0) j = weight.findIndex((v) => v > 0);
        if (this.inTheOpen(s.spots[j], c, coming[0])) {
          spot = j;
          break;
        }
        total -= weight[j];
        weight[j] = 0;
        if (!weight.some((v) => v > 0)) break;
      }
      if (spot < 0) continue;
      chosen = i;
      break;
    }
    if (spot < 0) {
      // Personne ne la voit : au moins, pas la même place.
      const elsewhere = (w: Spot): boolean => !this.isBuried(w) && (!here || Math.hypot(w.x - here.x, w.z - here.z) > 3);
      chosen = (ranked.find(({ i }) => this.stations[i].spots.some(elsewhere)) ?? ranked[0]).i;
      spot = Math.max(this.stations[chosen].spots.findIndex(elsewhere), 0);
    }
    const s = this.stations[chosen];
    s.last = spot;
    this.station = chosen;
    // À un pas près, jamais au même endroit.
    const w = s.spots[spot], room = Math.min(0.35 * w.off, 0.6);
    this.spot = { ...w, x: w.x + room * (random() - 0.5), z: w.z + room * (random() - 0.5), y: w.y + 0.25 * Math.min(w.height, 1) * (random() - 0.5) };
    this.spot.y = Math.max(this.spot.y, this.groundAt(this.spot.x, this.spot.z) + 0.4);
    if (this.scenery?.inside(this.spot.x, this.spot.y, this.spot.z)) Object.assign(this.spot, { x: w.x, y: w.y, z: w.z });
    this.operator.take(random, c, this.spot, this.camera.aspect);
    this.shotTime = this.leaving = this.hidden = 0;
  }

  /** De combien cet endroit s'écarte de celui qu'on cherche, `ahead` mètres devant la voiture, le long de la route si elle y est. */
  private farFrom(s: Station, c: Subject, speed: number, ahead: number): number {
    if (this.lineIndex < 0 || speed < 2) return Math.hypot(s.x - c.x - c.vx * 0.8, s.z - c.z - c.vz * 0.8);
    const { line, closed } = this.map.routes[0], whole = this.lineAlong[line.length];
    let d = this.wayOf(c) * (s.along - this.lineAlong[this.lineIndex]);
    if (closed) d = ((d % whole) + whole) % whole;
    return d < 0 ? 1e4 - d : Math.abs(d - ahead);
  }
  /** Où la route aura mené la voiture dans une seconde, puis deux ; rien si elle n'y est pas. */
  private comingUp(c: Subject, speed: number): V3[] {
    if (this.lineIndex < 0 || speed < 2) return [[c.x, -c.z, c.y], [c.x, -c.z, c.y]];
    const { line, closed } = this.map.routes[0], n = line.length, way = this.wayOf(c), points: V3[] = [];
    let k = this.lineIndex, gone = 0;
    for (const wanted of [speed, 2 * speed]) {
      for (let i = 0; i < n && gone < wanted; i++) {
        const next = k + way;
        if (!closed && (next < 0 || next >= n)) break;
        const to = (next + n) % n;
        gone += Math.hypot(line[to][0] - line[k][0], line[to][1] - line[k][1]);
        k = to;
      }
      points.push(line[k]);
    }
    return points;
  }
  /** Le sens où elle prend la route. */
  private wayOf(c: Subject): 1 | -1 {
    const { line, closed } = this.map.routes[0], n = line.length, k = closed ? this.lineIndex : Math.min(this.lineIndex, n - 2), p = line[k], q = line[(k + 1) % n];
    return (q[0] - p[0]) * c.vx - (q[1] - p[1]) * c.vz >= 0 ? 1 : -1;
  }
  private lineIndex = -1;
  /** Où la voiture en est sur la route ; −1 : elle en est loin. */
  private locate(c: Subject): void {
    const { line } = this.map.routes[0];
    let best = 45 * 45;
    this.lineIndex = -1;
    for (let i = 0; i < line.length; i++) {
      const dx = line[i][0] - c.x, dy = -line[i][1] - c.z, d = dx * dx + dy * dy;
      if (d < best) {
        best = d;
        this.lineIndex = i;
      }
    }
  }

  /** Faut-il passer à la caméra suivante ? */
  private finished(c: Subject, w: Spot, dt: number): boolean {
    this.shotTime += dt;
    const dx = c.x - w.x, dz = c.z - w.z, distance = Math.hypot(dx, dz);
    const away = dx * c.vx + dz * c.vz > 0;
    this.leaving = away ? this.leaving + dt : 0;
    if (this.looks++ % 6 === 0) this.hidden = this.spotSees(w, c) ? 0 : this.hidden + 6 * dt;
    if (this.operator.gone && this.shotTime > 0.8) return true;
    if (this.shotTime < SHORTEST) return false;
    return distance > FARTHEST || this.hidden > 0.7 || (away && distance > 22 && (this.leaving > this.operator.hold || this.operator.share < 0.05));
  }

  setMode(mode: CameraMode): void {
    this.mode = mode;
    this.jump();
  }
  next(step = 1): CameraMode {
    if (this.mode === 'suspension' && step > 0 && this.wheel < (this.bike ? 2 : 3)) {
      this.wheel += this.bike ? 2 : 1;
      this.cut = true;
      return this.mode;
    }
    this.wheel = 0;
    this.setMode(CAMERAS[(CAMERAS.indexOf(this.mode) + step + CAMERAS.length) % CAMERAS.length]);
    return this.mode;
  }
  jump(): void {
    this.cut = true;
    this.station = -1;
  }
  /** Un choc : la caméra le ressent (Δv de la caisse, m/s). */
  hit(impact: number): void {
    this.shake = Math.max(this.shake, clamp((impact - 0.4) * 0.09, 0, 0.7));
  }
  get interior(): boolean {
    return this.mode === 'cabin';
  }

  /** La voûte au-dessus d'un point de la carte ; Infinity à ciel ouvert. */
  private ceilingAt(x: number, y: number): number {
    return this.map.ceiling ? this.map.ceiling(x, y) : Infinity;
  }
  /** La caméra reste sous la voûte. */
  private roofed(margin: number): void {
    const cam = this.camera.position;
    if (this.map.ceiling) cam.y = Math.min(cam.y, this.map.ceiling(cam.x, -cam.z) - margin);
  }

  private groundAt(x: number, z: number): number {
    return this.map.ground(x, -z, this.sample).height;
  }

  /** Place la caméra pour cette image ; rend vrai si elle a sauté. */
  update(view: Float64Array, k: number, dt: number, look: { x: number; y: number }): boolean {
    const cam = this.camera, o = carAt(k);
    const jumped = this.cut;
    this.cut = false;
    let switched = jumped;
    const p = this.p.set(view[o], view[o + 2], -view[o + 1]);
    const q = this.q.set(view[o + CAR.orientation + 1], view[o + CAR.orientation + 3], -view[o + CAR.orientation + 2], view[o + CAR.orientation]);
    const vx = view[o + CAR.velocity], vy = view[o + CAR.velocity + 1], vz = view[o + CAR.velocity + 2];
    const speed = Math.hypot(vx, vy);
    const f = this.forward.set(1, 0, 0).applyQuaternion(q);
    // Le stick droit, ou la souris tenue, regarde autour ; lâché, le regard revient.
    const wantYaw = -look.x * 2.6 + this.yaw, wantPitch = look.y * 0.7 + this.pitch;
    let near = 0.12;
    const ph = this.physics;
    const lean = view[o + CAR.lean], nose = view[o + CAR.pitch], fallen = view[o + CAR.fallen] > 0;
    // Tombé de sa moto, on ne voit plus par ses yeux.
    const mode = fallen && (this.mode === 'cabin' || this.mode === 'hood') ? 'chase' : this.mode;
    if (this.bike && fallen !== this.down) {
      this.down = fallen;
      if (mode !== this.mode || this.mode === 'cabin' || this.mode === 'hood') return this.again(view, k, dt, look);
    }
    if (mode === 'chase') {
      // Le cap suivi : celui de la voiture, ramené vers sa trajectoire quand elle glisse ; en marche arrière, on regarde l'avant.
      let heading = Math.atan2(-f.z, f.x);
      if (speed > 4 && vx * f.x - vy * f.z > 0) {
        const course = Math.atan2(vy, vx);
        let d = course - heading;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        heading += clamp(d, -0.7, 0.7) * 0.55 * clamp((speed - 4) / 8, 0, 1);
      }
      // Une moto qui glisse sur le flanc tourne sur elle-même : la caméra garde son cap.
      heading = fallen && !jumped ? this.lastHeading : this.unwrap(heading, jumped);
      const back = ph.length * 0.5 + (this.bike ? 2.75 : 3.75) + clamp(speed * 0.014, 0, 0.9) + (fallen ? 1.5 : 0);
      // Penchée, une moto s'abaisse ; la caméra reste à la hauteur de la route.
      const low = this.bike ? ph.offset[2] * (1 - Math.cos(fallen ? 1.2 : lean)) : 0;
      if (jumped) {
        this.heading.set(heading);
        this.distance.set(back);
        this.height.set(p.y + low);
        this.lookUp.set(0);
      }
      const h = this.heading.to(heading, 0.28, dt) + wantYaw;
      const dist = this.distance.to(back, 0.5, dt);
      // Le haut suit la route, pas la caisse : bosses et plongée passent dans la voiture, pas dans l'image. Sur une pente, la montée est anticipée :
      // sans cela, un ressort resterait en dessous de toute la vitesse qu'il n'a pas vue.
      const climb = speed > 3 ? clamp(Math.atan2(vz, speed), -0.4, 0.4) : 0;
      const slope = this.lookUp.to(climb, 0.45, dt);
      const lag = speed > 1 ? 0.2 : 0.35;
      const y = this.height.to(p.y + low + Math.tan(slope) * speed * lag, lag, dt);
      const lift = ph.height * 0.55 + 0.86 + Math.max(0, ph.height - 1.5) * 0.9 + wantPitch * 2;
      cam.position.set(p.x - Math.cos(h) * dist * Math.cos(slope * 0.8), y + lift - Math.sin(slope) * dist * 0.75, p.z + Math.sin(h) * dist * Math.cos(slope * 0.8));
      this.target.set(p.x + Math.cos(h) * 3, y + ph.height * 0.42 + Math.sin(slope) * 3, p.z - Math.sin(h) * 3);
      this.clear(p, ph.height * 0.5);
      this.roofed(0.4);
      cam.up.copy(UP);
      cam.lookAt(this.target);
      // Un peu de roulis dans les virages rapides, presque rien : l'horizon reste l'horizon.
      const side = vx * -Math.sin(h) + vy * Math.cos(h);
      // Derrière une moto, elle penche un peu avec elle.
      cam.rotateZ(this.roll.to(this.bike ? (fallen ? 0 : 0.14 * lean) : clamp(side * 0.002, -0.02, 0.02), 0.4, dt));
      cam.fov = this.fov.to(clamp(56 + speed * 0.16, 56, 68), 0.6, dt);
    } else if (mode === 'hood' && this.bike) {
      // Au-dessus du guidon, derrière la bulle ; sur un scooter, plus haut et en retrait : son guidon est relevé.
      if (ph.body === 'scooter') this.attach(p, q, 0.02, 0, 1.24, wantYaw + 0.12 * lean, -0.14 + wantPitch);
      else this.attach(p, q, 0.16, 0, 1.13, wantYaw + 0.12 * lean, -0.1 + wantPitch);
      cam.rotateZ(-0.25 * lean);
      cam.fov = 68;
      near = 0.05;
    } else if (mode === 'hood' && ph.body === 'formula') {
      // Au-dessus de la prise d'air, le casque et les roues avant dans l'image.
      this.attach(p, q, -0.19, 0, ph.height + 0.17, wantYaw, -0.13 + wantPitch);
      cam.fov = 58;
      near = 0.05;
    } else if (mode === 'hood') {
      this.attach(p, q, ph.front - ph.length * 0.27, 0, ph.height * 0.63 + 0.14, wantYaw, -0.04 + wantPitch);
      cam.fov = 62;
      near = 0.08;
    } else if (mode === 'cabin' && this.bike) {
      // Par la visière : sa tête reste plus droite que la moto, tourne vers la sortie du virage, et baisse le menton quand la roue avant monte.
      // Assis droit sur un scooter, on voit de plus haut un guidon plus proche : le regard baisse, pour garder les rétroviseurs et le compteur.
      const e = this.eye ?? ph.seat, upright = ph.body === 'scooter';
      const vertical = this.head.z.to(clamp(-view[o + CAR.acceleration + 2] * 0.0015, -0.025, 0.025), 0.12, dt);
      this.attach(p, q, e[0] + 0.09, e[1], e[2] + 0.03 + vertical, wantYaw + 0.22 * lean, (upright ? -0.27 : -0.1) - 0.55 * nose + wantPitch);
      cam.rotateZ(-0.42 * lean);
      cam.fov = upright ? 78 : 70;
      near = 0.05;
    } else if (mode === 'cabin') {
      // La tête du conducteur, portée par la caisse ; elle suit un peu ses secousses, comme un cou.
      const s = ph.seat;
      const ax = view[o + CAR.acceleration], ay = view[o + CAR.acceleration + 1], az = view[o + CAR.acceleration + 2];
      const local = this.a.set(ax, az, -ay).applyQuaternion(this.back.copy(q).invert());
      if (jumped) for (const c of [this.head.x, this.head.y, this.head.z]) c.set(0);
      const hx = this.head.x.to(clamp(-local.x * 0.0022, -0.035, 0.035), 0.16, dt);
      const hy = this.head.y.to(clamp(local.z * 0.002, -0.03, 0.03), 0.16, dt);
      const hz = this.head.z.to(clamp(-local.y * 0.0015, -0.02, 0.02), 0.12, dt);
      this.attach(p, q, s[0] + hx + 0.09, s[1] + hy, s[2] + hz, wantYaw, -0.06 + wantPitch);
      cam.fov = 64;
      near = 0.04;
    } else if (mode === 'trackside' && this.stations.length) {
      const c = this.subject;
      c.x = p.x;
      c.y = p.y - ph.offset[2];
      c.z = p.z;
      c.vx = vx;
      c.vy = vz;
      c.vz = -vy;
      if (this.station < 0 || !this.spot || this.finished(c, this.spot, dt)) {
        switched = true;
        this.locate(c);
        this.nextShot(c);
      } else this.operator.update(c, this.spot, cam.aspect, dt);
      const w = this.spot!, by = this.operator;
      cam.position.set(w.x, w.y, w.z);
      cam.up.copy(UP);
      cam.quaternion.setFromEuler(this.euler.set(by.pitch + by.shakePitch, by.yaw + by.shakeYaw, by.roll));
      cam.fov = (by.fov * 180) / Math.PI;
    } else if (mode === 'drone' || mode === 'trackside') {
      const heading = this.unwrap(Math.atan2(-f.z, f.x), jumped);
      if (jumped) this.droneYaw.set(heading);
      const h = this.droneYaw.to(heading, 1.6, dt) + wantYaw;
      // Avant une voûte, le drone descend et se rapproche : il passe dessous, derrière la voiture.
      const covered = this.map.ceiling !== undefined && (this.ceilingAt(p.x, -p.z) < Infinity || this.ceilingAt(p.x + 0.7 * vx, -p.z + 0.7 * vy) < Infinity) ? 1 : 0;
      if (jumped) this.under.set(covered);
      const under = this.under.to(covered, covered ? 0.4 : 1.4, dt);
      const away = 15 - 7.5 * under, above = 8.5 - 6 * under;
      const want = this.target.set(p.x - Math.cos(h) * away, p.y + above + wantPitch * 10 * (1 - under), p.z + Math.sin(h) * away);
      if (jumped) this.dronePosition.copy(want);
      // Un vol souple : il rattrape, sans jamais être collé.
      this.dronePosition.lerp(want, 1 - Math.exp(-dt / 0.4));
      this.dronePosition.x += vx * dt * 0.86;
      this.dronePosition.z -= vy * dt * 0.86;
      cam.position.copy(this.dronePosition);
      cam.position.y = Math.max(cam.position.y, this.groundAt(cam.position.x, cam.position.z) + (under > 0.02 ? 2.5 - under : 2.5));
      if (under > 0.02) {
        this.clear(p, ph.height * 0.5);
        this.roofed(0.6);
      }
      this.target.set(p.x + f.x * 3 + vx * 0.12, p.y, p.z + f.z * 3 - vy * 0.12);
      cam.up.copy(UP);
      cam.lookAt(this.target);
      cam.fov = 50;
    } else {
      // La suspension : au ras de la roue, hors de la voiture, accrochée à la caisse en plan (pas à ses mouvements : on les voit).
      const i = this.wheel, side = i % 2 === 0 ? 1 : -1, front = i < 2;
      const w = wheelAt(k, i);
      const heading = Math.atan2(-f.z, f.x);
      const c = Math.cos(heading), s = Math.sin(heading);
      const cx = view[w + WHEEL.center], cy = view[w + WHEEL.center + 1];
      const wx = p.x + c * cx - s * cy, wz = p.z - (s * cx + c * cy);
      // La hauteur est celle de la route sous les roues, adoucie : c'est la voiture qui bouge devant, pas l'image.
      let road = 0, touching = 0;
      for (let j = 0; j < 4; j++) if (view[wheelAt(k, j) + WHEEL.contact] > 0) {
        road += view[wheelAt(k, j) + WHEEL.point + 2];
        touching++;
      }
      const level = touching > 1 ? road / touching + ph.offset[2] : p.y;
      if (jumped) this.height.set(level);
      const climbing = speed > 3 ? clamp(Math.atan2(vz, speed), -0.4, 0.4) : 0;
      if (jumped) this.lookUp.set(climbing);
      const y = this.height.to(level + Math.tan(this.lookUp.to(climbing, 0.4, dt)) * speed * 0.12, 0.12, dt);
      // De trois quarts devant l'essieu (derrière, à l'arrière), à hauteur de moyeu : on voit l'amortisseur, les bras, le pneu qui s'écrase.
      const along = front ? 1.5 : -1.5, out = side * 0.62;
      cam.position.set(wx + c * along - s * out, y - ph.offset[2] + 0.5, wz - (s * along + c * out));
      cam.position.y = Math.max(cam.position.y, this.groundAt(cam.position.x, cam.position.z) + 0.25);
      this.target.set(wx + s * side * 0.2, y - ph.offset[2] + ph.wheelZ[front ? 0 : 1] + 0.1, wz + c * side * 0.2);
      cam.up.copy(UP);
      cam.lookAt(this.target);
      cam.fov = 54;
      near = 0.06;
    }
    // Un choc secoue l'image, et passe en un tiers de seconde.
    // Au bord de la piste, la caméra n'est pas dans la voiture.
    if (this.shake > 0.002 && mode !== 'trackside') {
      this.shakeTime += dt;
      const t = this.shakeTime * 34, s = this.shake * (this.interior ? 0.5 : 1);
      cam.position.x += s * 0.16 * Math.sin(t * 1.1);
      cam.position.y += s * 0.2 * Math.sin(t * 1.37 + 1);
      cam.position.z += s * 0.16 * Math.sin(t * 0.93 + 2);
      cam.rotateZ(s * 0.04 * Math.sin(t));
      this.shake *= Math.exp(-dt / 0.14);
    }
    cam.near = near;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    return switched;
  }

  private down = false;
  /** Le point de vue vient de changer de lui-même : un saut, comme à la main. */
  private again(view: Float64Array, k: number, dt: number, look: { x: number; y: number }): boolean {
    this.jump();
    return this.update(view, k, dt, look);
  }

  /** Le cap sans saut de tour. */
  private unwrap(heading: number, reset: boolean): number {
    if (reset) this.turns = 0;
    else {
      const d = heading + this.turns - this.lastHeading;
      if (d > Math.PI) this.turns -= 2 * Math.PI * Math.round(d / (2 * Math.PI));
      else if (d < -Math.PI) this.turns += 2 * Math.PI * Math.round(-d / (2 * Math.PI));
    }
    this.lastHeading = heading + this.turns;
    return this.lastHeading;
  }

  /** Une caméra portée par la caisse : place dans le repère de la voiture, regard vers l'avant. */
  private attach(p: THREE.Vector3, q: THREE.Quaternion, x: number, y: number, z: number, yaw: number, pitch: number): void {
    const cam = this.camera, off = this.physics.offset;
    cam.position.set(x - off[0], z - off[2], -(y - off[1])).applyQuaternion(q).add(p);
    cam.quaternion.copy(q);
    // three.js regarde vers −z : un quart de tour vers l'avant de la caisse (+x).
    cam.rotateY(-Math.PI / 2 + yaw);
    cam.rotateX(pitch);
  }

  /** La poursuite ne rentre ni dans le sol ni dans un mur. */
  private clear(p: THREE.Vector3, up: number): void {
    const cam = this.camera.position;
    const ox = p.x, oy = p.y + up, oz = p.z;
    const share = this.statics.clearShare(ox, -oz, oy, cam.x - ox, -(cam.z - oz), cam.y - oy, 0.25);
    if (share < 1) {
      const s = Math.max(share, 0.18);
      cam.set(ox + (cam.x - ox) * s, oy + (cam.y - oy) * s + (1 - s) * 0.35, oz + (cam.z - oz) * s);
    }
    // Le sol entre la voiture et la caméra (une crête) et sous elle.
    let lift = 0;
    for (let i = 1; i <= 4; i++) {
      const s = i / 4;
      const x = ox + (cam.x - ox) * s, z = oz + (cam.z - oz) * s, y = oy + (cam.y - oy) * s;
      const g = this.groundAt(x, z) + (i === 4 ? 0.45 : 0.3);
      if (g > y) lift = Math.max(lift, (g - y) / s);
    }
    cam.y += lift;
  }
}
