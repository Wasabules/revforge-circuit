// Aucun départ de ces cartes ne finit contre un mur : de chaque point de départ, avec toutes les carrosseries pilotées sur la grille.
import { describe, expect, test } from 'vitest';
import { BODY_IDS } from '../src/cars/index.ts';
import { STEP } from '../src/game/physics/world.ts';
import { Statics } from '../src/game/physics/statics.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { buildBac } from '../src/maps/bac/map.ts';
import { buildCarriere } from '../src/maps/carriere/map.ts';
import { buildLac } from '../src/maps/lac/map.ts';
import { buildRecord } from '../src/maps/record/map.ts';
import type { GameMap } from '../src/maps/types.ts';
import { library } from './cartes-pilote.ts';

/** La distance d'un point au mur le plus proche (m, épaisseur comprise), et si ce mur est à hauteur de caisse. */
function wallDistance(map: GameMap, x: number, y: number, z: number): number {
  let best = Infinity;
  for (const w of map.walls) {
    const n = w.points.length, last = w.closed ? n : n - 1;
    for (let k = 0; k < last; k++) {
      const a = w.points[k], b = w.points[(k + 1) % n];
      const ex = b[0] - a[0], ey = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (y - a[1]) * ey) / (ex * ex + ey * ey || 1)));
      if (z + 1 < a[2] + t * (b[2] - a[2]) || z > a[2] + t * (b[2] - a[2]) + w.height) continue;
      best = Math.min(best, Math.hypot(x - a[0] - ex * t, y - a[1] - ey * t) - 0.5 * w.thickness);
    }
  }
  return best;
}

describe.each([['lac', buildLac], ['carriere', buildCarriere], ['bac', buildBac], ['record', buildRecord]] as const)('%s, les départs', (id, build) => {
  const map = build();
  test('devant chaque départ, 25 m sans mur ni tronc', () => {
    const statics = new Statics(map);
    map.spawns.forEach((p, k) => {
      const c = Math.cos(p.heading), n = Math.sin(p.heading);
      for (const side of [-0.9, 0.9]) expect(statics.clearShare(p.position[0] - n * side, p.position[1] + c * side, p.position[2] + 0.6, 25 * c, 25 * n, 0, 0.1), `départ ${k}`).toBeGreaterThan(0.999);
    });
  });
  test('douze secondes après, personne n’est contre un mur, et personne n’en a tapé un fort', async () => {
    const lib = await library();
    for (let k = 0; k < map.spawns.length; k++) {
      const s = new Simulation(lib, map, { cars: [{ body: 'city' }, ...BODY_IDS.map((body) => ({ body }))], settings: { ...DEFAULT_SETTINGS } });
      s.command({ name: 'start', spawn: k });
      s.command({ name: 'auto', on: true });
      const worst = s.seats.map(() => 0), near = s.seats.map(() => Infinity);
      for (let i = 0; i < 12 / STEP; i++) {
        s.step();
        s.seats.forEach((q, j) => {
          const b = q.car.body, p = b.position;
          if (b.impact < 1.5 && i % 48) return;
          const d = wallDistance(map, p[0], p[1], p[2]);
          near[j] = Math.min(near[j], d);
          // Un choc contre un mur, pas contre une autre voiture : le mur est à portée de la caisse.
          if (d < 2.8 && b.impact > worst[j] && !s.seats.some((r) => r !== q && Math.hypot(r.car.body.position[0] - p[0], r.car.body.position[1] - p[1]) < 5.5)) worst[j] = b.impact;
        });
      }
      const still: string[] = [];
      s.seats.forEach((q, j) => {
        const p = q.car.body.position;
        if (Math.abs(q.car.forwardSpeed) < 2 && wallDistance(map, p[0], p[1], p[2]) < 3) still.push(`${q.car.setup.body} ${j} en ${p[0].toFixed(0)}, ${p[1].toFixed(0)}`);
      });
      console.log(`${id}, départ ${k} : choc de mur au pire ${Math.max(...worst).toFixed(1)} m/s, au plus près ${Math.min(...near).toFixed(1)} m d’un mur, ${Math.min(...s.seats.map((q) => q.car.forwardSpeed)).toFixed(1)} m/s pour le plus lent`);
      expect(still, `départ ${k}`).toEqual([]);
      expect(Math.max(...worst), `départ ${k}`).toBeLessThan(3);
      // Personne n'est perdu non plus, sauf la dernière au cercle : sur la glace vive, elle met plus de quatre secondes à passer 1 m/s.
      const lost = s.seats.slice(1).flatMap((q, j) => (q.rescues ? [`${q.car.setup.body} ${j + 1}`] : []));
      if (map.spawns[k] !== map.spawns.at(-1) || id !== 'lac') expect(lost, `départ ${k}, remises en place`).toEqual([]);
      s.destroy();
    }
  }, 240000);
});
