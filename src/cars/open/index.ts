// Les engins à ciel ouvert : ce que rend leur dessin, et lequel pour chacun.
import type { Lod } from '../body/kit.ts';
import type { Chassis } from '../chassis/build.ts';
import type { Soup } from '../kit/soup.ts';
import type { PaintSpec } from '../materials.ts';
import type { CarPhysics, OpenBodyId } from '../physics.ts';
import { BIKE_PAINTS, buildBike } from './bike.ts';
import { FORMULA_PAINTS, buildFormula } from './formula.ts';

export interface OpenDesign {
  name: string;
  paints: PaintSpec[];
  build: (p: CarPhysics, lod: Lod) => { soups: Partial<Record<'paint' | 'accent' | 'trim' | 'glass' | 'lens' | 'rig' | 'blur', Soup>>; chassis: Chassis };
}
export const OPEN_DESIGNS: Readonly<Record<OpenBodyId, OpenDesign>> = {
  motorcycle: { name: 'moto', paints: BIKE_PAINTS, build: buildBike },
  formula: { name: 'monoplace', paints: FORMULA_PAINTS, build: buildFormula },
};
