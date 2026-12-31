// Les objets renversables : chacun dort là où la carte l'a posé, jusqu'à ce qu'une voiture ou un autre objet le touche.
import type { GameMap } from '../../maps/types.ts';
import { Body } from './body.ts';
import { GRAVITY } from './carHost.ts';
import { PROP_SHAPES, ballsOnBalls, ballsOnBoxes, ballsOnGround, bodyOnStatics, type PropShape } from './shapes.ts';
import { spinWorld, type Vec } from './linear.ts';
import type { CarHost } from './carHost.ts';
import type { Solver } from './solver.ts';
import type { Statics } from './statics.ts';

export class PropBody {
  readonly body = new Body();
  readonly home: Vec;
  readonly homeQ: number[];
  quiet = 0;
  /** A bougé depuis le dernier envoi à l'affichage. */
  moved = false;

  constructor(
    readonly shape: PropShape,
    position: ArrayLike<number>,
    heading: number,
  ) {
    this.home = [position[0], position[1], position[2] + shape.base];
    this.homeQ = [Math.cos(heading / 2), 0, 0, Math.sin(heading / 2)];
    const b = this.body;
    b.invMass = 1 / shape.mass;
    for (let i = 0; i < 3; i++) b.invInertia[i] = 1 / shape.inertia[i];
    let r = 0;
    for (let k = 0; k < shape.count; k++) r = Math.max(r, Math.hypot(shape.balls[4 * k], shape.balls[4 * k + 1], shape.balls[4 * k + 2]) + shape.balls[4 * k + 3]);
    b.radius = r;
    this.reset();
  }

  reset(): void {
    const b = this.body;
    for (let i = 0; i < 3; i++) {
      b.position[i] = this.home[i];
      b.velocity[i] = b.angular[i] = b.push[i] = b.turn[i] = 0;
    }
    for (let i = 0; i < 4; i++) b.orientation[i] = this.homeQ[i];
    b.asleep = true;
    b.refresh();
    this.quiet = 0;
    this.moved = true;
  }

  wake(): void {
    this.body.asleep = false;
    this.quiet = 0;
  }
}

export class Props {
  readonly list: PropBody[] = [];
  readonly awake: PropBody[] = [];
  /** Une grille à un objet par case suffit à trouver ceux d'à côté : les objets par case de 4 m. */
  private readonly cells = new Map<number, number[]>();

  constructor(map: GameMap) {
    for (const p of map.props) this.list.push(new PropBody(PROP_SHAPES[p.kind], p.pose.position, p.pose.heading));
    this.index();
  }

  private key(x: number, y: number): number {
    return Math.floor(x / 4) * 65536 + Math.floor(y / 4);
  }
  private index(): void {
    this.cells.clear();
    this.list.forEach((p, i) => this.put(p, i));
  }
  private put(p: PropBody, i: number): void {
    const k = this.key(p.body.position[0], p.body.position[1]);
    const cell = this.cells.get(k);
    if (cell) cell.push(i);
    else this.cells.set(k, [i]);
  }

  reset(): void {
    for (const p of this.list) if (!p.body.asleep || p.moved || p.body.position[0] !== p.home[0]) p.reset();
    this.awake.length = 0;
    this.index();
  }

  /** Réveille ce qui est à portée d'un solide rapide. */
  private rouse(x: number, y: number, z: number, reach: number): void {
    for (let i = Math.floor((x - reach) / 4); i <= Math.floor((x + reach) / 4); i++) {
      for (let j = Math.floor((y - reach) / 4); j <= Math.floor((y + reach) / 4); j++) {
        const cell = this.cells.get(i * 65536 + j);
        if (!cell) continue;
        for (let c = cell.length - 1; c >= 0; c--) {
          const p = this.list[cell[c]], b = p.body;
          if (!b.asleep) continue;
          const dx = b.position[0] - x, dy = b.position[1] - y, dz = b.position[2] - z;
          const far = reach + b.radius;
          if (dx * dx + dy * dy + dz * dz > far * far) continue;
          p.wake();
          this.awake.push(p);
          cell.splice(c, 1);
        }
      }
    }
  }

  /** Avant le solveur : la gravité, et qui se réveille. Une voiture arrêtée contre un objet endormi le laisse dormir. */
  accelerate(cars: readonly CarHost[], dt: number): void {
    for (const c of cars) {
      const v = c.body.velocity;
      const speed = Math.hypot(v[0], v[1], v[2]);
      if (speed < 0.05) continue;
      this.rouse(c.body.position[0], c.body.position[1], c.body.position[2], c.body.radius + 0.1 + speed * dt * 2);
    }
    for (let k = 0; k < this.awake.length; k++) {
      const b = this.awake[k].body;
      b.velocity[2] -= GRAVITY * dt;
      // L'air et les petits frottements de roulement : un objet finit par s'arrêter.
      const slow = Math.hypot(b.velocity[0], b.velocity[1], b.velocity[2]) < 0.8 ? this.awake[k].shape.settle : 0;
      const drag = Math.exp(-dt * (0.15 + 1.5 * slow)), spin = Math.exp(-dt * (0.8 + 3 * slow));
      for (let i = 0; i < 3; i++) {
        b.velocity[i] *= drag;
        b.angular[i] *= spin;
      }
      if (Math.hypot(b.velocity[0], b.velocity[1], b.velocity[2]) > 1) this.rouse(b.position[0], b.position[1], b.position[2], b.radius + 0.05);
    }
  }

  contacts(solver: Solver, cars: readonly CarHost[], map: GameMap, statics: Statics, dt: number): void {
    const list = this.awake;
    for (let k = 0; k < list.length; k++) {
      const p = list[k], b = p.body;
      ballsOnGround(solver, b, p.shape, map, dt, false, p.shape.friction, p.shape.restitution);
      bodyOnStatics(solver, b, p.shape, statics, dt, p.shape.friction);
      for (const c of cars) {
        const cb = c.body;
        const dx = b.position[0] - cb.position[0], dy = b.position[1] - cb.position[1], dz = b.position[2] - cb.position[2];
        const reach = b.radius + cb.radius;
        if (dx * dx + dy * dy + dz * dz < reach * reach) ballsOnBoxes(solver, b, p.shape, cb, c.shape.boxes, dt, 0.4, 0.2);
      }
      for (let j = k + 1; j < list.length; j++) {
        const q = list[j].body;
        const dx = b.position[0] - q.position[0], dy = b.position[1] - q.position[1], dz = b.position[2] - q.position[2];
        const reach = b.radius + q.radius;
        if (dx * dx + dy * dy + dz * dz < reach * reach) ballsOnBalls(solver, b, p.shape, q, list[j].shape);
      }
    }
  }

  move(dt: number): void {
    const list = this.awake;
    for (let k = list.length - 1; k >= 0; k--) {
      const p = list[k], b = p.body;
      const spin = Math.hypot(b.angular[0], b.angular[1], b.angular[2]);
      if (spin > 40) for (let i = 0; i < 3; i++) b.angular[i] *= 40 / spin;
      const speed = Math.hypot(b.velocity[0], b.velocity[1], b.velocity[2]);
      if (speed > 80) for (let i = 0; i < 3; i++) b.velocity[i] *= 80 / speed;
      for (let i = 0; i < 3; i++) b.position[i] += (b.velocity[i] + b.push[i]) * dt;
      spinWorld(b.orientation, b.angular[0] + b.turn[0], b.angular[1] + b.turn[1], b.angular[2] + b.turn[2], dt);
      for (let i = 0; i < 3; i++) b.push[i] = b.turn[i] = 0;
      b.refresh();
      p.moved = true;
      p.quiet = speed < 0.15 && spin < 0.5 ? p.quiet + dt : 0;
      if (p.quiet > 0.6) {
        b.asleep = true;
        for (let i = 0; i < 3; i++) b.velocity[i] = b.angular[i] = 0;
        list.splice(k, 1);
        this.put(p, this.list.indexOf(p));
      }
    }
  }
}
