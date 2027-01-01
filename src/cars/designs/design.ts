// Ce que rend le dessin d'une voiture : sa carrosserie, et ce qu'il faut pour son habitacle, sa liaison au sol et sa plateforme.
import type { BodyKit, Lod } from '../body/kit.ts';
import type { CabinSpec } from '../cabin/cabin.ts';
import type { ChassisSpec } from '../chassis/build.ts';
import type { PlatformSpec } from '../chassis/platform.ts';
import type { PaintSpec } from '../materials.ts';
import type { CarPhysics } from '../physics.ts';

export interface BuiltDesign {
  kit: BodyKit;
  cabin: CabinSpec;
  chassis: ChassisSpec;
  platform: PlatformSpec;
}
/** Les carrosseries d'un dessin qui en a plusieurs. */
export type StyleId = 'plain' | 'sport' | 'record';
export interface Design {
  /** Le nom du dessin, propre à la démo. */
  name: string;
  /** `style` : la place de la carrosserie dans `styles`. */
  build: (p: CarPhysics, lod: Lod, style?: number) => BuiltDesign;
  styles?: readonly StyleId[];
  paints: PaintSpec[];
  /** Les teintes d'une carrosserie qui a les siennes. */
  ownPaints?: Partial<Record<StyleId, PaintSpec[]>>;
}

/** Le diamètre de disque que la jante laisse loger avec son étrier (m, rayon). */
export const discRadius = (rim: number, share = 0.8): number => Math.min(rim * share, rim - 0.042);
