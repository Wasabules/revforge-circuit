// Les passages d'une finesse à l'autre, sur une bande de distance, sans transparence. La forme change : chaque panneau de feuilles se rétracte ou se déploie
// à son tour, l'image d'un arbre s'ouvre depuis son tronc, un rocher rentre en terre. Le bâti, lui, se relaie pixel par pixel ; le motif est fixe à
// l'écran (il ne lit que gl_FragCoord) et le même pour tous : ce que l'un ne dessine pas, l'autre le dessine. Les passes d'ombre n'ont rien de cela :
// leur dessin ne dépend pas de l'œil.
import * as THREE from 'three';

/** Un nombre de 0 à 1 propre au pixel. */
export const DITHER = /* glsl */ `
float ditherAt() { return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
`;

/**
 * Une bande : ce qui paraît de `x` à `y` (m), et disparaît de `z` à `w`. Le complément exact d'une autre, qui disparaît de `x` à `y`.
 * `appears` absent : toujours là de près.
 */
export function band(appears: readonly [number, number] | null, leaves: readonly [number, number]): THREE.Vector4 {
  const [a, b] = appears ?? [-2, -1];
  return new THREE.Vector4(a, b, leaves[0], leaves[1]);
}

/** Les pixels gardés à une distance, dans cette bande : ceux dont le nombre est dans [bas, haut[. La même règle que le nuanceur. */
export function kept(b: { x: number; y: number; z: number; w: number }, distance: number): [number, number] {
  const c = (v: number): number => Math.min(1, Math.max(0, v));
  return [c((b.y - distance) / (b.y - b.x)), c((b.w - distance) / (b.w - b.z))];
}

/** La part d'un passage que prend un seul panneau : ils n'y vont pas tous ensemble. */
const CARD_SHARE = 0.4;
/** Ce qui reste d'un panneau : `k` de `kept`, `phase` de 0 (le dernier à partir, le premier à venir) à 1. La même règle que le nuanceur. */
export function grown(k: readonly [number, number], phase: number): number {
  const c = (v: number): number => Math.min(1, Math.max(0, (v - phase * (1 - CARD_SHARE)) / CARD_SHARE));
  return Math.min(c(1 - k[0]), c(k[1]));
}

/** Deux finesses qui se relaient entre a et b : la suivante est là avant que la première ne parte. Rend où vient l'une et où part l'autre. */
export function relay(a: number, b: number): { comes: [number, number]; goes: [number, number] } {
  const w = 0.62 * (b - a);
  return { comes: [a, a + w], goes: [b - w, b] };
}

/** Le nuanceur de `grown` : `float grownAt(vec2 kept, float phase)`. */
export const GROWN = /* glsl */ `
float grownAt(vec2 k, float phase) {
  float from = phase * ${(1 - CARD_SHARE).toFixed(3)};
  return smoothstep(0.0, 1.0, min((1.0 - k.x - from) / ${CARD_SHARE.toFixed(3)}, (k.y - from) / ${CARD_SHARE.toFixed(3)}));
}
`;

/** Le nuanceur de `kept` : `vec2 keptAt(vec4 band, float distance)`. */
export const KEPT = /* glsl */ `
vec2 keptAt(vec4 b, float d) { return clamp(vec2((b.y - d) / (b.y - b.x), (b.w - d) / (b.w - b.z)), 0.0, 1.0); }
`;
