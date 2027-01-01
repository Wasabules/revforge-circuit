// Les voitures garées d'une carte : laquelle, où, et comment ses roues se posent. Sans la bibliothèque : l'encombrement de chaque carrosserie est recopié
// de son montage, et un essai compare les deux.
import type { ClosedBodyId } from '../../cars/physics.ts';
import type { Rng } from './num.ts';

export interface ParkedCar {
  body: ClosedBodyId;
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Positif : le nez monte. */
  pitch: number;
  /** Positif : le flanc gauche monte. */
  roll: number;
  /** Le rang de sa teinte parmi celles de son dessin. */
  paint: number;
}

export interface Footprint {
  length: number;
  width: number;
  height: number;
  /** Les essieux (m vers l'avant), et la demi-voie. */
  axles: readonly [number, number];
  track: number;
}
export const FOOTPRINTS: Readonly<Record<ClosedBodyId, Footprint>> = {
  city: { length: 3.75, width: 1.68, height: 1.5, axles: [1.18, -1.27], track: 0.71 },
  compact: { length: 4.3, width: 1.8, height: 1.45, axles: [1.22, -1.4], track: 0.78 },
  coupe: { length: 4.6, width: 1.85, height: 1.3, axles: [1.27, -1.45], track: 0.8 },
  supercar: { length: 4.55, width: 1.95, height: 1.15, axles: [1.32, -1.33], track: 0.85 },
  van: { length: 4.9, width: 1.9, height: 1.95, axles: [1.75, -1.45], track: 0.82 },
  retro: { length: 4.25, width: 1.65, height: 1.36, axles: [1.32, -1.18], track: 0.7 },
  sedan: { length: 4.444, width: 1.755, height: 1.38, axles: [1.278, -1.462], track: 0.7425 },
};

/** Ce qu'on croise dans une rue, de la plus commune à la plus rare. */
const STREET: readonly (readonly [ClosedBodyId, number])[] = [['compact', 0.27], ['city', 0.27], ['van', 0.15], ['sedan', 0.12], ['retro', 0.09], ['coupe', 0.085], ['supercar', 0.015]];
export function pickBody(rng: Rng): ClosedBodyId {
  let u = rng.next();
  for (const [b, w] of STREET) if ((u -= w) < 0) return b;
  return 'compact';
}

/** Les quatre roues d'une voiture, dans l'ordre avant gauche, avant droite, arrière gauche, arrière droite. */
export function wheelsOf(body: ClosedBodyId, x: number, y: number, heading: number): [number, number][] {
  const f = FOOTPRINTS[body], c = Math.cos(heading), s = Math.sin(heading);
  return f.axles.flatMap((a) => [1, -1].map((k): [number, number] => [x + c * a - s * k * f.track, y + s * a + c * k * f.track]));
}

/** Pose une voiture : le plan qui passe au mieux par ses quatre roues. */
export function settle(body: ClosedBodyId, x: number, y: number, heading: number, paint: number, height: (x: number, y: number) => number): ParkedCar {
  const f = FOOTPRINTS[body], [fl, fr, rl, rr] = wheelsOf(body, x, y, heading).map((w) => height(w[0], w[1]));
  const front = (fl + fr) / 2, rear = (rl + rr) / 2, base = f.axles[0] - f.axles[1];
  const pitch = Math.atan2(front - rear, base), roll = Math.atan2((fl + rl - fr - rr) / 2, 2 * f.track);
  return { body, x, y, z: rear + ((front - rear) * -f.axles[1]) / base, heading, pitch, roll, paint };
}
