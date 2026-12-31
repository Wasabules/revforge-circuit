// Les voitures garées de la ville et du port : leur encombrement est celui des modèles du jeu, elles se posent sur leurs quatre roues, leurs murs les
// entourent, et ce qu'on en dessine reste la voiture, à toutes les finesses.
import { beforeAll, describe, expect, test } from 'vitest';
import type { CarPhysics } from '../src/cars/physics.ts';
import { CLOSED_BODIES, type BodyId } from '../src/cars/physics.ts';
import { readAllPhysics } from '../src/cars/library.ts';
import { DESIGNS } from '../src/cars/designs/index.ts';
import { FOOTPRINTS, settle, wheelsOf, type ParkedCar } from '../src/maps/kit/parked.ts';
import { CLUSTERS, LEVELS, buildFine, buildPlain, type PackedCar } from '../src/maps/scene/parkedBuild.ts';
import { buildPort } from '../src/maps/port/map.ts';
import { buildVille } from '../src/maps/ville/map.ts';
import type { GameMap, Wall } from '../src/maps/types.ts';
import { library as gameLibrary } from './jeu-outils.ts';

let physics: Record<BodyId, CarPhysics>;
const ville = buildVille(), port = buildPort();
beforeAll(async () => {
  physics = readAllPhysics(await gameLibrary());
});

/** Les quatre coins d'une voiture. */
function corners(c: ParkedCar, grow = 0): [number, number][] {
  const f = FOOTPRINTS[c.body], a = Math.cos(c.heading), b = Math.sin(c.heading), l = f.length / 2 + grow, w = f.width / 2 + grow;
  return [[-l, -w], [l, -w], [l, w], [-l, w]].map(([u, v]): [number, number] => [c.x + a * u - b * v, c.y + b * u + a * v]);
}
/** Le mur fermé qui entoure une voiture, s'il existe. */
function wallOf(map: GameMap, c: ParkedCar): Wall | undefined {
  return map.walls.find((w) => {
    if (!w.closed || w.points.length < 4) return false;
    const n = w.points.length, x = w.points.reduce((s, p) => s + p[0], 0) / n, y = w.points.reduce((s, p) => s + p[1], 0) / n;
    return Math.hypot(x - c.x, y - c.y) < 0.05;
  });
}

describe('les voitures garées', () => {
  test('la table d’encombrement est celle des montages', () => {
    for (const b of CLOSED_BODIES) {
      const p = physics[b], f = FOOTPRINTS[b];
      expect(f.length, b).toBeCloseTo(p.length, 2);
      expect(f.width, b).toBeCloseTo(p.width, 2);
      expect(f.height, b).toBeCloseTo(p.height, 2);
      for (const a of [0, 1] as const) {
        expect(Math.abs(f.axles[a] - p.axleX[a]), `${b}, essieu ${a}`).toBeLessThan(0.011);
        expect(Math.abs(f.track - p.halfTrack[a]), `${b}, voie ${a}`).toBeLessThan(0.02);
      }
      expect(DESIGNS[b].paints.length, b).toBeGreaterThanOrEqual(5);
    }
  });

  test('une voiture se pose sur ses quatre roues, en pente comme en dévers', () => {
    const c = settle('compact', 3, -2, 0.7, 0, (x, y) => 0.06 * x - 0.03 * y + 5);
    // Le plan de la voiture est celui du sol.
    for (const [x, y] of wheelsOf('compact', 3, -2, 0.7)) {
      const u = (x - 3) * Math.cos(0.7) + (y + 2) * Math.sin(0.7), v = (y + 2) * Math.cos(0.7) - (x - 3) * Math.sin(0.7);
      expect(c.z + u * Math.tan(c.pitch) + v * Math.tan(c.roll)).toBeCloseTo(0.06 * x - 0.03 * y + 5, 6);
    }
  });

  for (const [name, map] of [['ville', ville], ['port', port]] as const) {
    test(`${name} : roues au sol, d’un seul côté des bordures, et un mur à la taille de chacune`, () => {
      expect(map.cars.length).toBeGreaterThan(name === 'ville' ? 200 : 5);
      const bodies = new Set(map.cars.map((c) => c.body));
      expect(bodies.size).toBeGreaterThanOrEqual(5);
      const height = (x: number, y: number): number => map.groundModel.height(x, y);
      for (const c of map.cars) {
        const at = `${c.body} en ${c.x.toFixed(1)}, ${c.y.toFixed(1)}`;
        const wheels = wheelsOf(c.body, c.x, c.y, c.heading);
        for (const [x, y] of wheels) {
          const u = (x - c.x) * Math.cos(c.heading) + (y - c.y) * Math.sin(c.heading), v = (y - c.y) * Math.cos(c.heading) - (x - c.x) * Math.sin(c.heading);
          expect(Math.abs(c.z + u * Math.tan(c.pitch) + v * Math.tan(c.roll) - height(x, y)), at).toBeLessThan(0.02);
        }
        expect(Math.abs(c.roll), at).toBeLessThan(0.08);
        if (name === 'ville') {
          const d = wheels.map(([x, y]) => ville.streets.distance(x, y));
          expect(Math.min(...d) > 0.1 || Math.max(...d) < -0.08, `${at} : ${d.map((k) => k.toFixed(2)).join(' ')}`).toBe(true);
        }
        const w = wallOf(map, c);
        expect(w, `${at} : son mur`).toBeDefined();
        const f = FOOTPRINTS[c.body];
        expect(w!.height, at).toBeCloseTo(f.height, 6);
        for (const p of corners(c)) expect(Math.min(...w!.points.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))), at).toBeLessThan(0.01);
      }
      // Aucune n'en touche une autre.
      map.cars.forEach((a, i) => map.cars.forEach((b, j) => {
        if (j <= i || Math.hypot(a.x - b.x, a.y - b.y) > 8) return;
        const inside = (c: ParkedCar, [x, y]: [number, number]): boolean => {
          const f = FOOTPRINTS[c.body], u = (x - c.x) * Math.cos(c.heading) + (y - c.y) * Math.sin(c.heading), v = (y - c.y) * Math.cos(c.heading) - (x - c.x) * Math.sin(c.heading);
          return Math.abs(u) < f.length / 2 && Math.abs(v) < f.width / 2;
        };
        expect(corners(a, 0.1).some((p) => inside(b, p)) || corners(b, 0.1).some((p) => inside(a, p)), `${a.x}, ${a.y} et ${b.x}, ${b.y}`).toBe(false);
      }));
    });
  }
});

/** Ce qu'un regard voit d'un maillage : la part des points couverts d'une grille, faces au regard seulement (comme à l'écran). */
function silhouette(m: PackedCar, w: 'x' | 'y' | 'z', cell = 0.05): Uint8Array {
  const n = 120, grid = new Uint8Array(n * n), [a, b] = w === 'x' ? [1, 2] : w === 'y' ? [0, 2] : [0, 1], c = w === 'x' ? 0 : w === 'y' ? 1 : 2;
  const P = (i: number, k: number): number => m.position[3 * i + k];
  for (let t = 0; t < m.index.length; t += 3) {
    const i = m.index[t], j = m.index[t + 1], k = m.index[t + 2];
    const n_ = (P(j, a) - P(i, a)) * (P(k, b) - P(i, b)) - (P(k, a) - P(i, a)) * (P(j, b) - P(i, b));
    // L'orientation : vers +w.
    const toward = c === 1 ? -n_ : n_;
    if (toward <= 1e-9) continue;
    const x = [i, j, k].map((q) => P(q, a) / cell + n / 2), y = [i, j, k].map((q) => P(q, b) / cell + 10);
    const x0 = Math.max(0, Math.ceil(Math.min(...x))), x1 = Math.min(n - 1, Math.floor(Math.max(...x))), y0 = Math.max(0, Math.ceil(Math.min(...y))), y1 = Math.min(n - 1, Math.floor(Math.max(...y)));
    const area = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
    for (let v = y0; v <= y1; v++) for (let u = x0; u <= x1; u++) {
      const e = ((x[2] - x[1]) * (v - y[1]) - (y[2] - y[1]) * (u - x[1])) / area, f = ((x[0] - x[2]) * (v - y[2]) - (y[0] - y[2]) * (u - x[2])) / area;
      if (e >= -1e-6 && f >= -1e-6 && 1 - e - f >= -1e-6) grid[v * n + u] = 1;
    }
  }
  return grid;
}
const common = (a: Uint8Array, b: Uint8Array): number => {
  let both = 0, any = 0;
  for (let i = 0; i < a.length; i++) {
    both += a[i] & b[i];
    any += a[i] | b[i];
  }
  return both / any;
};

describe('leurs maillages', () => {
  test('de moins en moins de triangles, et toujours la même voiture', () => {
    for (const b of CLOSED_BODIES) {
      const levels = buildPlain(physics[b]);
      expect(levels.length).toBe(LEVELS - 1);
      expect(CLUSTERS.length).toBe(LEVELS - 2);
      levels.forEach((l, k) => {
        if (k) expect(l.triangles, b).toBeLessThan(0.75 * levels[k - 1].triangles);
        let low = 1e9, high = -1e9, long = 0, wide = 0;
        for (let i = 0; i < l.position.length; i += 3) {
          low = Math.min(low, l.position[i + 2]);
          high = Math.max(high, l.position[i + 2]);
          long = Math.max(long, Math.abs(l.position[i]));
          wide = Math.max(wide, Math.abs(l.position[i + 1]));
        }
        // Les pneus touchent le sol, la voiture tient dans son encombrement (rétroviseurs en plus).
        expect(low, `${b} ${k}`).toBeGreaterThan(-0.03);
        expect(low, `${b} ${k}`).toBeLessThan(0.03);
        // Une antenne dépasse le toit.
        expect(high, `${b} ${k}`).toBeLessThan(FOOTPRINTS[b].height + 0.14);
        expect(high, `${b} ${k}`).toBeGreaterThan(FOOTPRINTS[b].height - 0.12);
        expect(long, `${b} ${k}`).toBeLessThan(FOOTPRINTS[b].length / 2 + 0.06);
        expect(wide, `${b} ${k}`).toBeLessThan(FOOTPRINTS[b].width / 2 + 0.2);
      });
      expect(levels[0].triangles, b).toBeLessThan(6000);
      expect(levels[LEVELS - 2].triangles, b).toBeLessThan(700);
      // De côté et de face, la silhouette de loin reste celle de près.
      for (const w of ['x', 'y', 'z'] as const) {
        const ref = silhouette(levels[0], w);
        expect(common(ref, silhouette(levels[1], w)), `${b}, vue ${w}`).toBeGreaterThan(0.9);
        expect(common(ref, silhouette(levels[2], w)), `${b}, vue ${w}`).toBeGreaterThan(0.78);
      }
    }
  }, 60000);

  test('de près, retirer ce qu’on ne voit pas ne perce pas la voiture, ni ses roues', () => {
    for (const b of ['compact', 'van'] as const) {
      const p = physics[b], fine = buildFine(p), [plain] = buildPlain(p);
      expect(fine.triangles, b).toBeLessThan(17000);
      for (const w of ['x', 'y', 'z'] as const) expect(common(silhouette(fine, w), silhouette(plain, w)), `${b}, vue ${w}`).toBeGreaterThan(0.93);
      // Le voile d'une jante, vu de côté, cache le sol derrière.
      for (const m of [fine, plain]) {
        const g = silhouette(m, 'y', 0.05), n = 120;
        for (const a of p.axleX) for (const [dx, dz] of [[0, 0], [0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]]) {
          const at = Math.round((p.wheelZ[0] + dz) / 0.05 + 10) * n + Math.round((a + dx) / 0.05 + n / 2);
          if (m === plain) expect(g[at], `${b}, roue en ${a.toFixed(2)}`).toBe(1);
        }
      }
    }
  }, 60000);
});
