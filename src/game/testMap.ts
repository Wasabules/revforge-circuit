// La carte de secours : un plateau d'essai minuscule, pour travailler et pour les essais sans attendre les vraies cartes. Un anneau d'enrobé
// dans l'herbe, un vibreur à ses cordes, une rampe de saut, un trottoir, une pente, un bac à graviers, un mur, des plots et des fûts.
import type { GameMap, GroundSample, MapEntry, Prop, Wall } from '../maps/types.ts';
import type { V3 } from '../cars/kit/vec.ts';
import type { GroundName } from '#revforge';

/** L'anneau : deux droites et deux demi-cercles, parcouru en tournant à gauche. */
const HALF_STRAIGHT = 110;
const RADIUS = 55;
const HALF_WIDTH = 6;
const KERB = 0.9;

/** L'écart à l'axe de l'anneau (positif à l'extérieur), et l'abscisse curviligne. */
function ringDistance(x: number, y: number): number {
  const cx = Math.max(-HALF_STRAIGHT, Math.min(HALF_STRAIGHT, x));
  return Math.hypot(x - cx, y) - RADIUS;
}

const RAMP = { x0: -20, x1: 4, y0: -17, y1: -9, height: 2.2 };
const STEP_BLOCK = { x0: 30, x1: 70, y0: -20, y1: 0, height: 0.13 };
const HILL = { x0: -100, x1: -40, y0: 5, y1: 25 };
const TRAP = { x0: 20, x1: 80, y0: 12, y1: 30 };

function heightAt(x: number, y: number): number {
  if (x > RAMP.x0 && x < RAMP.x1 && y > RAMP.y0 && y < RAMP.y1) {
    const u = (x - RAMP.x0) / (RAMP.x1 - RAMP.x0);
    return RAMP.height * u * u * (3 - 2 * u) * (u < 1 ? 1 : 0);
  }
  if (x > STEP_BLOCK.x0 && x < STEP_BLOCK.x1 && y > STEP_BLOCK.y0 && y < STEP_BLOCK.y1) return STEP_BLOCK.height;
  if (x > HILL.x0 && x < HILL.x1 && y > HILL.y0 && y < HILL.y1) {
    // Une bosse longue : 15 % de pente au plus, raccordée de tous côtés.
    const u = (x - HILL.x0) / (HILL.x1 - HILL.x0), v = (y - HILL.y0) / (HILL.y1 - HILL.y0);
    const a = Math.sin(Math.PI * u), b = Math.sin(Math.PI * v);
    return 3 * a * a * b * b;
  }
  return 0;
}

function surfaceAt(x: number, y: number): GroundName {
  const d = ringDistance(x, y);
  if (Math.abs(d) < HALF_WIDTH) return 'asphalt';
  // Les vibreurs : à la corde des deux virages.
  if (d < 0 && d > -HALF_WIDTH - KERB && Math.abs(x) > HALF_STRAIGHT - 8) return 'kerb';
  if (x > TRAP.x0 && x < TRAP.x1 && y > TRAP.y0 && y < TRAP.y1) return 'gravelTrap';
  if (Math.abs(x) < 112 && Math.abs(y) < 40 && d < -HALF_WIDTH) return y > 30 || y < -30 ? 'grass' : 'asphalt';
  return 'grass';
}

export function testGround(x: number, y: number, out: GroundSample): GroundSample {
  const h = heightAt(x, y);
  out.height = h;
  const e = 0.01;
  // Une marche n'a pas de pente : la normale d'un bord reste celle du plat d'à côté.
  let gx = (heightAt(x + e, y) - heightAt(x - e, y)) / (2 * e), gy = (heightAt(x, y + e) - heightAt(x, y - e)) / (2 * e);
  if (Math.abs(gx) > 1) gx = 0;
  if (Math.abs(gy) > 1) gy = 0;
  const l = Math.sqrt(gx * gx + gy * gy + 1);
  out.normal[0] = -gx / l;
  out.normal[1] = -gy / l;
  out.normal[2] = 1 / l;
  out.surface = surfaceAt(x, y);
  out.grip = 1;
  return out;
}

export function createTestMap(): GameMap {
  const line: V3[] = [];
  const arc = Math.PI * RADIUS;
  const total = 4 * HALF_STRAIGHT + 2 * arc;
  const n = Math.round(total / 3);
  for (let k = 0; k < n; k++) {
    let s = (k / n) * total;
    if (s < 2 * HALF_STRAIGHT) line.push([-HALF_STRAIGHT + s, -RADIUS, 0]);
    else if ((s -= 2 * HALF_STRAIGHT) < arc) line.push([HALF_STRAIGHT + RADIUS * Math.sin(s / RADIUS), -RADIUS * Math.cos(s / RADIUS), 0]);
    else if ((s -= arc) < 2 * HALF_STRAIGHT) line.push([HALF_STRAIGHT - s, RADIUS, 0]);
    else {
      s -= 2 * HALF_STRAIGHT;
      line.push([-HALF_STRAIGHT - RADIUS * Math.sin(s / RADIUS), RADIUS * Math.cos(s / RADIUS), 0]);
    }
  }
  const halfWidth = new Float32Array(n).fill(HALF_WIDTH);
  const start = Math.round((60 / total) * n);
  const gates = [start, start + Math.round(n / 4), start + Math.round(n / 2), start + Math.round((3 * n) / 4)].map((g) => g % n);
  const walls: Wall[] = [
    { points: [[-60, -70, 0], [60, -70, 0], [100, -68, 0], [140, -60, 0], [170, -40, 0]], closed: false, height: 0.9, thickness: 0.3, kind: 'concrete' },
    { points: [[-130, 75, 0], [-60, 70, 0], [60, 70, 0]], closed: false, height: 0.75, thickness: 0.16, kind: 'rail' },
    { points: [[100, 12, 0], [100, -12, 0]], closed: false, height: 1, thickness: 0.8, kind: 'tyres' },
    { points: [[-30, 8, 0], [-20, 8, 0], [-20, 18, 0], [-30, 18, 0]], closed: true, height: 4, thickness: 0.3, kind: 'building' },
  ];
  const props: Prop[] = [];
  for (let k = 0; k < 10; k++) props.push({ pose: { position: [-100 + 18 * k, -35, 0], heading: 0 }, kind: 'cone' });
  for (let k = 0; k < 6; k++) props.push({ pose: { position: [-40 + 1.2 * k, -25, 0], heading: 0 }, kind: 'barrel' });
  for (let k = 0; k < 5; k++) props.push({ pose: { position: [-60, 10 + 0.8 * k, 0], heading: 0 }, kind: 'tyre' });
  for (let k = 0; k < 3; k++) props.push({ pose: { position: [90, -28 + 3 * k, 0], heading: 0 }, kind: 'board' });
  const bounds = { x0: -260, x1: 260, y0: -160, y1: 160 };
  return {
    id: 'essais',
    ground: testGround,
    bounds,
    walls,
    posts: [{ at: [-70, -80, 0], radius: 0.25, height: 5 }, { at: [0, -82, 0], radius: 0.25, height: 5 }, { at: [70, -80, 0], radius: 0.25, height: 5 }],
    props,
    spawns: [
      { position: [-HALF_STRAIGHT + 40, -RADIUS, 0], heading: 0 },
      { position: [-HALF_STRAIGHT + 32, -RADIUS - 3, 0], heading: 0 },
      { position: [-HALF_STRAIGHT + 24, -RADIUS + 3, 0], heading: 0 },
      { position: [-HALF_STRAIGHT + 16, -RADIUS - 3, 0], heading: 0 },
    ],
    routes: [{ line, closed: true, halfWidth, gates }],
    rescue(x, y) {
      let best = 0, d2 = Infinity;
      line.forEach((p, k) => {
        const d = (p[0] - x) ** 2 + (p[1] - y) ** 2;
        if (d < d2) {
          d2 = d;
          best = k;
        }
      });
      const a = line[best], b = line[(best + 1) % n];
      return { position: [a[0], a[1], a[2]], heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    },
  };
}

export const TEST_ENTRY: MapEntry = {
  id: 'essais',
  load: () => Promise.resolve(createTestMap()),
  loadScene: async (map, options) => (await import('./testScene.ts')).createTestScene(map, options),
};
