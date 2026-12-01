// Les adversaires du jeu sur un tracé, sans navigateur : ce qu'ils parcourent, le temps passé hors de la piste, les remises en place.
import { STEP } from '../src/game/physics/world.ts';
import type { Simulation } from '../src/game/sim/simulation.ts';
import type { Route } from '../src/maps/types.ts';

export interface Rolled {
  body: string;
  /** Parcouru (m). */
  moved: number;
  /** Le temps hors de la largeur roulable (s), et l'écart au bord, au pire (m). */
  out: number;
  worst: number;
  rescues: number;
}

/** Fait rouler les voitures pilotées (toutes sauf la première) ce temps-là (s). */
export function rolling(s: Simulation, route: Route, seconds: number): Rolled[] {
  const { line, halfWidth } = route;
  const cars = s.seats.slice(1).map((q) => ({ seat: q, at: -1, r: { body: q.car.setup.body as string, moved: 0, out: 0, worst: 0, rescues: 0 } }));
  const every = 12;
  for (let k = 0; k < seconds / STEP; k++) {
    s.step();
    if (k % every) continue;
    for (const c of cars) {
      const p = c.seat.car.body.position;
      c.r.moved += Math.abs(c.seat.car.forwardSpeed) * every * STEP;
      let best = Infinity, at = 0;
      for (let i = 0; i < line.length; i++) {
        const d = (line[i][0] - p[0]) ** 2 + (line[i][1] - p[1]) ** 2;
        if (d < best) {
          best = d;
          at = i;
        }
      }
      const off = Math.sqrt(best) - halfWidth[at];
      c.r.worst = Math.max(c.r.worst, off);
      if (off > 0) c.r.out += every * STEP;
    }
  }
  return cars.map((c) => ({ ...c.r, rescues: c.seat.rescues }));
}
