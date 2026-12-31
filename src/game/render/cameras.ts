// Les caméras : poursuite, capot, habitacle (la tête du conducteur du montage), bord de piste, drone, et une caméra au ras d'une roue. Chacune dit
// quand elle saute : l'écoute fait alors un fondu au lieu de traverser l'espace.
import * as THREE from 'three';
import type { GameMap, Route } from '../../maps/types.ts';
import { isTwoWheeler, type CarPhysics } from '../../cars/physics.ts';
import { clamp } from '../physics/linear.ts';
import type { Statics } from '../physics/statics.ts';
import { groundSample } from '../physics/wheelGround.ts';
import { CAR, WHEEL, carAt, wheelAt } from '../sim/protocol.ts';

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
  private readonly posts: THREE.Vector3[] = [];
  private post = -1;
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
    if (map.routes[0]) this.placePosts(map.routes[0]);
  }

  /**
   * Les poteaux du bord de piste, tous les 130 m environ : du côté et à la distance d'où l'on voit le plus de route, ni derrière un mur, ni derrière
   * un talus, ni au fond d'un ravin.
   */
  private placePosts(route: Route): void {
    const { line, halfWidth, closed } = route;
    const n = line.length;
    let since = 100, side = 1;
    for (let k = 0; k < n - (closed ? 0 : 1); k++) {
      const p = line[k], q = line[(k + 1) % n];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      since += l;
      if (since < 130 || l < 1e-6) continue;
      since = 0;
      side = -side;
      const nx = -(q[1] - p[1]) / l, ny = (q[0] - p[0]) / l;
      let best = 0.5, at: THREE.Vector3 | null = null;
      // Sous une voûte, le poteau se serre contre le mur.
      for (const s of [side, -side]) for (const off of this.ceilingAt(p[0], p[1]) < Infinity ? [0.55] : [6.5, 4, 2.2]) {
        const d = s * (halfWidth[k] + off);
        const x = p[0] + nx * d, y = p[1] + ny * d;
        const ground = this.map.ground(x, y, this.sample).height;
        const z = Math.max(ground + 1.9, p[2] + 1.7);
        // Trop au-dessus de son sol, la caméra flotterait.
        if (z - ground > 6 || ground - p[2] > 5) continue;
        let seen = 0, total = 0;
        for (let o = -20; o <= 20; o += 4) {
          const r = line[closed ? (k + o + n) % n : Math.max(0, Math.min(n - 1, k + o))];
          total++;
          const dx = r[0] - x, dy = r[1] - y, dz = r[2] + 0.7 - z;
          if (this.statics.clearShare(x, y, z, dx, dy, dz, 0.1) < 0.97) continue;
          let free = true;
          for (let i = 1; i < 8 && free; i++) free = this.map.ground(x + (dx * i) / 8, y + (dy * i) / 8, this.sample).height < z + (dz * i) / 8 + 0.1;
          if (free) seen++;
        }
        const score = seen / total + (s === side ? 0.04 : 0) + off * 0.008;
        if (score > best) {
          best = score;
          at = new THREE.Vector3(x, z, -y);
        }
      }
      if (at) this.posts.push(at);
    }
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
    this.post = -1;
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
    } else if (mode === 'trackside' && this.posts.length) {
      let best = 0, distance = Infinity;
      // On vise un peu devant : le poteau vers lequel la voiture arrive.
      const px = p.x + vx * 0.8, pz = p.z - vy * 0.8;
      this.posts.forEach((w, i) => {
        const d = Math.hypot(w.x - px, w.z - pz);
        if (d < distance) {
          best = i;
          distance = d;
        }
      });
      const current = this.post >= 0 ? Math.hypot(this.posts[this.post].x - p.x, this.posts[this.post].z - p.z) : Infinity;
      if (this.post < 0 || (best !== this.post && (current > 1.35 * distance + 12 || current > 140))) {
        switched = true;
        this.post = best;
      }
      cam.position.copy(this.posts[this.post]);
      this.target.set(p.x, p.y + 0.2, p.z);
      cam.up.copy(UP);
      cam.lookAt(this.target);
      const d = Math.max(cam.position.distanceTo(this.target), 2);
      const fov = clamp((2 * Math.atan((Math.max(ph.length, 2.8) * 1.5) / d) * 180) / Math.PI, 7, 62);
      if (switched) this.fov.set(fov);
      cam.fov = this.fov.to(fov, 0.3, dt);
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
    if (this.shake > 0.002) {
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
