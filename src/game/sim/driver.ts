// Le pilote des adversaires : il vise un point de la trajectoire devant lui (pure pursuit), tient la vitesse que permettent les virages, s'écarte
// de ce qui roule moins vite devant, et demande à être reposé s'il reste planté.
import { GRAVITY, type CarHost } from '../physics/carHost.ts';
import { clamp } from '../physics/linear.ts';
import type { RacingLine } from './line.ts';

/** Sous cette adhérence du tracé, on ne conduit plus comme sur un sol qui tient. */
const SLIPPERY = 0.5;

export class RouteDriver {
  index = 0;
  private side = 0;
  private stuck = 0;
  /** Le pilote veut être remis sur la piste. */
  lost = false;

  /** Arrivé au bout d'une route ouverte. */
  done = false;

  constructor(
    public line: RacingLine,
    readonly skill: number,
  ) {}

  reset(x: number, y: number): void {
    let d2 = Infinity;
    for (let k = 0; k < this.line.n; k++) {
      const d = (this.line.x[k] - x) ** 2 + (this.line.y[k] - y) ** 2;
      if (d < d2) {
        d2 = d;
        this.index = k;
      }
    }
    this.side = 0;
    this.stuck = 0;
    this.lost = false;
    this.done = false;
  }

  /** Où reposer une voiture perdue : sur sa ligne à lui, le point le plus proche. */
  home(x: number, y: number): { x: number; y: number; heading: number } {
    const l = this.line;
    let d2 = Infinity, at = 0;
    for (let k = 0; k < l.n; k++) {
      const d = (l.x[k] - x) ** 2 + (l.y[k] - y) ** 2;
      if (d < d2) {
        d2 = d;
        at = k;
      }
    }
    // Pas tout au bout d'une ligne ouverte : il faut de quoi repartir.
    if (!l.closed) at = Math.min(at, l.n - 12);
    const a = l.closed ? (at + l.n - 1) % l.n : Math.max(0, at - 1), b = (at + 1) % l.n;
    return { x: l.x[at], y: l.y[at], heading: Math.atan2(l.y[b] - l.y[a], l.x[b] - l.x[a]) };
  }

  drive(car: CarHost, cars: readonly CarHost[], dt: number): void {
    const l = this.line, b = car.body, a = b.axes;
    const c = car.controls;
    const m = car.vehicle.mount;
    const at = (k: number): number => (l.closed ? ((k % l.n) + l.n) % l.n : clamp(k, 0, l.n - 1));
    const px = b.position[0] + a[0] * m.axleXM[1], py = b.position[1] + a[1] * m.axleXM[1];
    let d2 = Infinity, near = this.index;
    for (let o = -3; o < 14; o++) {
      const k = at(this.index + o);
      const d = (l.x[k] - px) ** 2 + (l.y[k] - py) ** 2;
      if (d < d2) {
        d2 = d;
        near = k;
      }
    }
    this.index = near;
    this.done = !l.closed && near > l.n - 8;
    if (d2 > 60 * 60) this.lost = true;
    const v = car.forwardSpeed;
    // Qui roule devant : on s'écarte du côté où il y a de la place, et on lève si l'on ne passe pas.
    let want = 0, cap = Infinity;
    for (const o of cars) {
      if (o === car) continue;
      const dx = o.body.position[0] - b.position[0], dy = o.body.position[1] - b.position[1];
      const ahead = dx * a[0] + dy * a[1], side = dx * a[3] + dy * a[4];
      const close = v - (o.body.velocity[0] * a[0] + o.body.velocity[1] * a[1]);
      if (ahead < -3 || ahead > 10 + Math.max(0, 2.2 * close) || Math.abs(side) > 3) continue;
      const room = l.half[near] - 1.4;
      const offset = (b.position[0] - l.x[near]) * l.nx[near] + (b.position[1] - l.y[near]) * l.ny[near];
      const go = side > 0 || offset > room - 0.5 ? -1 : 1;
      want = go * 2.6;
      if (ahead > 2 && ahead < 5.5 + 0.9 * Math.max(close, 0) && Math.abs(side) < 1.9) cap = Math.min(cap, Math.max(0, v - close - 0.5));
    }
    this.side += clamp(want - this.side, -2.2 * dt, 2.2 * dt);
    // Le point visé.
    let ahead = Math.max(5, (car.bike ? 0.85 : 0.62) * Math.abs(v) + 1.5), k = near;
    while (ahead > 0) {
      ahead -= l.ds[k] || 1;
      k = at(k + 1);
      if (!l.closed && k === l.n - 1) break;
    }
    const lim = Math.max(l.half[k] - 1.5, 0.2);
    const base = this.side;
    const tx = l.x[k] + l.nx[k] * clamp(base, -lim, lim), ty = l.y[k] + l.ny[k] * clamp(base, -lim, lim);
    const dx = tx - px, dy = ty - py;
    // À plat : une moto penche, et son côté ne montre plus la gauche de la route.
    const flat = car.bike ? Math.hypot(a[0], a[1]) || 1 : 1;
    const fx = (dx * a[0] + dy * a[1]) / flat, fy = car.bike ? (dy * a[0] - dx * a[1]) / flat : dx * a[3] + dy * a[4];
    const curvature = (2 * fy) / Math.max(fx * fx + fy * fy, 1);
    if (car.bike) {
      // Une moto ne se braque pas, elle se penche : la part de son virage le plus serré, celui du guidon au pas, celui de son inclinaison ensuite.
      const lean = car.out.rider!.leanLimit;
      const tightest = Math.min((0.85 * Math.tan(m.maxSteerRad)) / m.wheelbaseM, (GRAVITY * Math.tan(lean)) / Math.max(v * v, 0.01));
      c.steeringWheelRad = Math.atan(clamp(curvature / tightest, -1, 1) * Math.tan(lean));
    } else {
      const limit = m.maxSteerRad * 0.95;
      const understeer = 1 + (v * v) / 900;
      const road = clamp(Math.atan(m.wheelbaseM * curvature * understeer), -limit, limit);
      const target = road * m.steeringRatio;
      c.steeringWheelRad += clamp(target - c.steeringWheelRad, -11 * dt, 11 * dt);
    }
    const speed = Math.min(l.speed[near], l.speed[at(near + 1)], cap) * this.skill;
    const e = speed - v;
    c.throttle = clamp(0.35 * e + 0.12, 0, 1);
    c.brake = e < -0.6 ? clamp(-0.16 * e, 0, 1) : 0;
    if (c.brake > 0) c.throttle = 0;
    // Sur la neige ou la glace, le pied se dose, et se lève quand la voiture part en travers.
    if (l.grip[near] < SLIPPERY) {
      const slide = Math.abs(b.velocity[0] * a[3] + b.velocity[1] * a[4]) / Math.max(Math.abs(v), 4);
      c.throttle = Math.min(c.throttle, 0.12 + 0.75 * l.grip[near] + 0.1 * Math.max(0, 1 - Math.abs(v) / 4)) * clamp(1.4 - 5 * slide, 0.1, 1);
    }
    c.handbrake = 0;
    this.stuck = Math.abs(v) < 1 ? this.stuck + dt : 0;
    if (this.stuck > 4) this.lost = true;
  }
}
