// La glace et la rive du lac : la physique les lit, et le décor en cuit l'image (snowTexture.ts). Ce qui brille est ce qui glisse.
import { smooth } from '../kit/num.ts';

/** Le lac : un ovale aux bords sinueux. */
export const LAKE = { x: 10, y: -60, ax: 570, ay: 236 } as const;

/** Positif sur le lac, en mètres de la rive à peu près ; négatif à terre. */
export function lakeAt(x: number, y: number): number {
  const u = (x - LAKE.x) / LAKE.ax, v = (y - LAKE.y) / LAKE.ay;
  const r = Math.sqrt(u * u + v * v);
  return (1 - r) * LAKE.ay + 11 * Math.sin(x / 63 + 0.8) + 7 * Math.sin(y / 37 - 0.4 + x / 120) + 4 * Math.sin(x / 23 + y / 29);
}

/** Une plaque de glace vive : où, sur quel rayon, de combien (négatif : de la neige partout). */
export interface Sheet {
  x: number;
  y: number;
  r: number;
  k: number;
}
/** Les vagues du champ : direction (rad/m), phase, part. */
const WAVES: readonly (readonly [number, number, number, number])[] = [
  [0.081, 0.047, 0.4, 0.34], [-0.052, 0.103, 2.1, 0.3], [0.139, -0.091, 4.2, 0.22], [0.231, 0.187, 1.3, 0.15], [-0.293, 0.341, 5.1, 0.11], [0.611, -0.447, 0.9, 0.06], [0.887, 1.013, 3.3, 0.04],
];
/** Où la neige finit et où la glace est nue, dans le champ. */
const FROM = 0.46, TO = 0.6;

/** La part de glace vive en un point (0 : la neige, 1 : la glace nue), avant la piste. */
export function iceAt(x: number, y: number, sheets: readonly Sheet[]): number {
  let f = 0;
  const bx = x, by = y;
  x += 19 * Math.sin(by / 43 + 0.7) + 8 * Math.sin(by / 17 + bx / 29);
  y += 23 * Math.sin(bx / 51 + 2.1) + 7 * Math.sin(bx / 19 - by / 33);
  for (let i = 0; i < WAVES.length; i++) {
    const w = WAVES[i];
    f += w[3] * Math.sin(w[0] * x + w[1] * y + w[2]);
  }
  for (let i = 0; i < sheets.length; i++) {
    const s = sheets[i];
    const dx = (bx - s.x) / s.r, dy = (by - s.y) / s.r;
    const q = dx * dx + dy * dy;
    if (q < 9) f += s.k * Math.exp(-q * q);
  }
  return smooth(FROM, TO, f) * smooth(4, 16, lakeAt(bx, by));
}

/** Le poli de la piste : ce que les roues ont tassé, autour de la trajectoire. `gum` : sa force le long de s ; `d` : l'écart à elle. */
export const polish = (gum: number, d: number): number => gum * Math.exp(-(d / 1.9) * (d / 1.9));

/** La rive, pour un nuanceur : `lakeAt`. */
export const lakeGlsl = (): string => `
float lakeAt(vec2 p) {
  float r = length((p - vec2(${LAKE.x.toFixed(1)}, ${LAKE.y.toFixed(1)})) / vec2(${LAKE.ax.toFixed(1)}, ${LAKE.ay.toFixed(1)}));
  return (1.0 - r) * ${LAKE.ay.toFixed(1)} + 11.0 * sin(p.x / 63.0 + 0.8) + 7.0 * sin(p.y / 37.0 - 0.4 + p.x / 120.0) + 4.0 * sin(p.x / 23.0 + p.y / 29.0);
}
`;
