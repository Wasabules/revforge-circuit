// Les engins à ciel ouvert : ce que rend leur dessin, et lequel pour chacun.
import type { Lod } from '../body/kit.ts';
import type { Chassis } from '../chassis/build.ts';
import type { Soup } from '../kit/soup.ts';
import type { PaintSpec } from '../materials.ts';
import type { CarPhysics, OpenBodyId } from '../physics.ts';
import { BIKE_PAINTS, bikeFrame, buildBike } from './bike.ts';
import { FORMULA_PAINTS, buildFormula } from './formula.ts';
import type { Perch } from './rider.ts';
import { SCOOTER_PAINTS, buildScooter, scooterFrame } from './scooter.ts';

export interface OpenDesign {
  name: string;
  paints: PaintSpec[];
  build: (p: CarPhysics, lod: Lod) => { soups: Partial<Record<'paint' | 'accent' | 'trim' | 'glass' | 'lens' | 'rig' | 'blur', Soup>>; chassis: Chassis };
}
export const OPEN_DESIGNS: Readonly<Record<OpenBodyId, OpenDesign>> = {
  motorcycle: { name: 'moto', paints: BIKE_PAINTS, build: buildBike },
  formula: { name: 'monoplace', paints: FORMULA_PAINTS, build: buildFormula },
  scooter: { name: 'scooter', paints: SCOOTER_PAINTS, build: buildScooter },
};
/** Où un deux-roues reçoit son pilote ; les autres n'en montrent pas. */
export const perchOf = (p: CarPhysics): Perch | null => (p.body === 'motorcycle' ? bikeFrame(p).perch : p.body === 'scooter' ? scooterFrame(p).perch : null);
