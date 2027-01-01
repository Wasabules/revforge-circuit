import { OPEN_DESIGNS } from '../open/index.ts';
import type { BodyId, ClosedBodyId } from '../physics.ts';
import { city } from './city.ts';
import { compact } from './compact.ts';
import { coupe } from './coupe.ts';
import { supercar } from './supercar.ts';
import { retro } from './retro.ts';
import { sedan } from './sedan.ts';
import { van } from './van.ts';
import type { PaintSpec } from '../materials.ts';
import type { Design } from './design.ts';

/** Le dessin de chaque voiture fermée : une coque, un habitacle, un châssis. */
export const CLOSED_DESIGNS: Readonly<Record<ClosedBodyId, Design>> = { compact, city, coupe, supercar, van, retro, sedan };
/** Le nom et les teintes de chaque carrosserie, engins à ciel ouvert compris. */
export const DESIGNS: Readonly<Record<BodyId, Pick<Design, 'name' | 'paints' | 'styles' | 'ownPaints'>>> = { ...CLOSED_DESIGNS, ...OPEN_DESIGNS };
/** Les teintes d'une carrosserie : celles de son dessin, ou les siennes. */
export function paintsOf(body: BodyId, style = 0): readonly PaintSpec[] {
  const { paints, styles, ownPaints } = DESIGNS[body], id = styles?.[style];
  return (id && ownPaints?.[id]) ?? paints;
}
export type { Design, BuiltDesign } from './design.ts';
