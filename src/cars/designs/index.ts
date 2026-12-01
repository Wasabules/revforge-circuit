import type { BodyId } from '../physics.ts';
import { city } from './city.ts';
import { compact } from './compact.ts';
import { coupe } from './coupe.ts';
import { supercar } from './supercar.ts';
import { retro } from './retro.ts';
import { van } from './van.ts';
import type { Design } from './design.ts';

/** Le dessin de chaque carrosserie. */
export const DESIGNS: Readonly<Record<BodyId, Design>> = { compact, city, coupe, supercar, van, retro };
export type { Design, BuiltDesign } from './design.ts';
