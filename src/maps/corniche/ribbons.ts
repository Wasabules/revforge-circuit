// Comment se maillent les rubans de la route : des pas longs où elle est lisse, serrés où elle a des bosses à montrer.
import { HUMPS, WORKS } from './layout.ts';

const ROUGH: readonly (readonly [number, number])[] = [WORKS.tired, [HUMPS[0] - 12, HUMPS[1] + 12]];
/** Ce tronçon a-t-il des bosses plus courtes que le pas ordinaire ? */
export const rough = (a: number, b: number): boolean => ROUGH.some(([s0, s1]) => b > s0 && a < s1);
/** Les colonnes sur la chaussée, en parts de sa demi-largeur. */
export const across = (a: number, b: number): readonly number[] => (rough(a, b) ? [0.17, 0.34, 0.48, 0.6, 0.7, 0.79, 0.87, 0.94] : [0.35, 0.7]);
/** Le pas le long de la route (m). */
export const stepAt = (a: number, b: number): number => (rough(a, b) ? 0.8 : 2);
