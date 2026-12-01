// Ce qu'on peut dire d'une carte en lisant son tracé et son sol.
import type { GameMap } from '../../maps/types.ts';
import { groundSample } from '../physics/wheelGround.ts';
import type { MapInfo } from './protocol.ts';

/** Sous cette part des points lus, un revêtement ne compte pas. */
const RARE = 0.015;

export function describe(map: GameMap): MapInfo {
  let length = 0, climb = 0, low = Infinity, high = -Infinity;
  const main = map.routes[0];
  const count = new Map<string, number>();
  let total = 0;
  const g = groundSample();
  const read = (x: number, y: number): void => {
    const { surface } = map.ground(x, y, g);
    count.set(surface, (count.get(surface) ?? 0) + 1);
    total++;
  };
  if (main) {
    const n = main.line.length, last = main.closed ? n : n - 1;
    let z = main.line[0][2];
    for (let k = 0; k < last; k++) {
      const a = main.line[k], b = main.line[(k + 1) % n];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      length += Math.hypot(l, b[2] - a[2]);
      // Un dénivelé de 30 cm au moins compte : le bruit du sol n'est pas une montée.
      if (b[2] - z > 0.3) {
        climb += b[2] - z;
        z = b[2];
      } else if (b[2] < z) z = b[2];
      low = Math.min(low, a[2]);
      high = Math.max(high, a[2]);
      if (k % 3 === 0 && l > 0) {
        const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l, w = main.halfWidth[k];
        for (const side of [-1.15, -0.9, -0.5, 0, 0.5, 0.9, 1.15]) read(a[0] + nx * w * side, a[1] + ny * w * side);
      }
    }
  } else {
    const { x0, x1, y0, y1 } = map.bounds;
    for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) read(x0 + ((i + 0.5) * (x1 - x0)) / 40, y0 + ((j + 0.5) * (y1 - y0)) / 40);
    low = high = 0;
  }
  const surfaces = [...count].map(([name, c]) => ({ name, share: c / total })).filter((s) => s.share > RARE).sort((a, b) => b.share - a.share);
  const walls: number[] = [];
  for (const w of map.walls) for (let k = 0; k + 1 < w.points.length; k++) walls.push(w.points[k][0], w.points[k][1], w.points[k + 1][0], w.points[k + 1][1]);
  return {
    routes: map.routes.map((r) => ({ points: Float32Array.from(r.line.flatMap((p) => [p[0], p[1], p[2]])), closed: r.closed })),
    bounds: map.bounds, walls: Float32Array.from(walls), length, climb, low, high, surfaces, ms: 0,
  };
}
