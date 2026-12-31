// Le monde physique : les voitures, les objets, le sol et les murs d'une carte, avancés à pas fixe. L'ordre d'un pas : Revforge (le sol sous les
// roues, la brique, les vitesses), les contacts et leurs impulsions, puis les positions.
import type { Revforge } from '#revforge';
import type { GameMap } from '../../maps/types.ts';
import { CarHost, type CarSetup } from './carHost.ts';
import { boxOnBox } from './boxes.ts';
import { Props } from './props.ts';
import { ballsOnGround, bodyOnStatics } from './shapes.ts';
import { Solver } from './solver.ts';
import { Statics } from './statics.ts';

export const STEP = 1 / 240;
const ITERATIONS = 10;
const CAR_FRICTION = 0.35;
const CAR_RESTITUTION = 0.12;

export class World {
  readonly cars: CarHost[] = [];
  readonly statics: Statics;
  readonly props: Props;
  readonly solver = new Solver();
  time = 0;

  constructor(
    readonly library: Revforge,
    readonly map: GameMap,
  ) {
    this.statics = new Statics(map);
    this.props = new Props(map);
  }

  add(setup: CarSetup): CarHost {
    const car = new CarHost(this.library, setup, this.map);
    this.cars.push(car);
    return car;
  }

  step(dt: number): void {
    const { cars, solver, map, statics, props } = this;
    for (let k = 0; k < cars.length; k++) {
      cars[k].body.impact = 0;
      cars[k].accelerate(dt);
    }
    props.accelerate(cars, dt);
    solver.clear();
    for (let k = 0; k < cars.length; k++) {
      const c = cars[k], b = c.body;
      // Le dessous de la caisse seul tant qu'elle est d'aplomb.
      ballsOnGround(solver, b, c.shape, map, dt, c.bike ? !c.fallen && b.axes[2] < 0.6 : b.axes[8] > 0.75, 0, 0.05);
      bodyOnStatics(solver, b, c.shape, statics, dt, 0);
      for (let j = k + 1; j < cars.length; j++) {
        const o = cars[j], q = o.body;
        const dx = b.position[0] - q.position[0], dy = b.position[1] - q.position[1], dz = b.position[2] - q.position[2];
        const rel = Math.hypot(b.velocity[0] - q.velocity[0], b.velocity[1] - q.velocity[1], b.velocity[2] - q.velocity[2]);
        const reach = b.radius + q.radius + rel * dt;
        if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
        for (const p of c.shape.boxes) for (const s of o.shape.boxes) boxOnBox(solver, b, p, q, s, 0.01 + rel * dt, CAR_FRICTION, CAR_RESTITUTION);
      }
    }
    props.contacts(solver, cars, map, statics, dt);
    solver.solve(dt, ITERATIONS);
    for (let k = 0; k < cars.length; k++) cars[k].move(dt);
    props.move(dt);
    this.time += dt;
  }

  destroy(): void {
    for (const c of this.cars) c.destroy();
    this.cars.length = 0;
  }
}
