// Le mélange du joueur : le gain de chaque famille de sons. À 1, ce que calcule Revforge.
import { MIX, type MixName } from '#revforge';

/** Les familles de Revforge, et les autres voitures, que le jeu règle de son côté. */
export const MIX_PARTS = [...(Object.keys(MIX) as MixName[]), 'others'] as const;
export type GameMix = Record<(typeof MIX_PARTS)[number], number>;

/** Un mélange gardé d'une autre visite, ramené à ce qui existe : une famille absente ou une valeur qui n'a pas de sens vaut 1. */
export function mixOf(kept: unknown): GameMix {
  const from = (typeof kept === 'object' && kept !== null ? kept : {}) as Record<string, unknown>;
  return Object.fromEntries(MIX_PARTS.map((p) => {
    const v = from[p];
    return [p, typeof v === 'number' && v >= 0 && v <= 4 ? v : 1];
  })) as GameMix;
}

/** Ce que reçoit le worklet : les seules familles de Revforge. */
export function engineMix({ others: _, ...mix }: GameMix): Record<MixName, number> {
  return mix;
}
