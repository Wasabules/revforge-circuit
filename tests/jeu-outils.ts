// Ce que partagent les essais du jeu : la bibliothèque, des sols simples, et une voiture sous la boucle du jeu ou sous le châssis de référence.
import { loadLibrary, type BodyId } from '../src/cars/index.ts';
import { STEP, World } from '../src/game/physics/world.ts';
import type { CarHost } from '../src/game/physics/carHost.ts';
import type { GameMap, GroundSample } from '../src/maps/types.ts';
import type { GroundName, Revforge } from '#revforge';

let shared: Promise<Revforge> | undefined;
export const library = (): Promise<Revforge> => (shared ??= loadLibrary());

/** Une carte nue : une hauteur (et sa pente, par différences), un revêtement partout, rien d'autre que ce qu'on lui donne. */
export function bareMap(height: (x: number, y: number) => number = () => 0, extra: Partial<GameMap> & { surface?: GroundName; grip?: number } = {}): GameMap {
  return {
    id: 'essais',
    ground(x, y, out: GroundSample) {
      out.height = height(x, y);
      const e = 0.005;
      let gx = (height(x + e, y) - height(x - e, y)) / (2 * e), gy = (height(x, y + e) - height(x, y - e)) / (2 * e);
      if (Math.abs(gx) > 2) gx = 0;
      if (Math.abs(gy) > 2) gy = 0;
      const l = Math.sqrt(1 + gx * gx + gy * gy);
      out.normal[0] = -gx / l;
      out.normal[1] = -gy / l;
      out.normal[2] = 1 / l;
      out.surface = extra.surface ?? 'asphalt';
      out.grip = extra.grip ?? 1;
      return out;
    },
    bounds: { x0: -5000, x1: 5000, y0: -5000, y1: 5000 },
    walls: [],
    posts: [],
    props: [],
    spawns: [{ position: [0, 0, 0], heading: 0 }],
    routes: [],
    rescue: (x, y) => ({ position: [x, y, 0], heading: 0 }),
    ...extra,
  };
}

export async function worldWith(map: GameMap, body: BodyId = 'compact', x = 0, y = 0, heading = 0, speed = 0): Promise<{ world: World; car: CarHost }> {
  const world = new World(await library(), map);
  const car = world.add({ body });
  car.place(x, y, heading, speed);
  return { world, car };
}

/** Avance de `seconds`, `drive` donnant les commandes à chaque pas. */
export function run(world: World, seconds: number, drive: (t: number, car: CarHost) => void = () => undefined, dt = STEP, each?: (t: number) => boolean | void): void {
  const n = Math.round(seconds / dt);
  for (let k = 0; k < n; k++) {
    drive(k * dt, world.cars[0]);
    world.step(dt);
    if (each?.((k + 1) * dt)) return;
  }
}

export const speedOf = (c: CarHost): number => Math.hypot(...(c.body.velocity as [number, number, number]));
