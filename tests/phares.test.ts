// Les phares d'une voiture, là où le tunnel de l'accueil pose leur éclat : dans ses optiques, jamais sur une roue.
import { expect, test } from 'vitest';
import { BODY_IDS, CarModel, Garage, readAllPhysics } from '../src/cars/index.ts';
import { library } from './jeu-outils.ts';

test('les phares sont à l\'avant, symétriques, et loin des roues', async () => {
  const all = readAllPhysics(await library()), garage = new Garage();
  for (const body of BODY_IDS) {
    const p = all[body];
    for (const lod of [2, 3] as const) {
      const car = new CarModel(p, garage, { lod, castShadow: false }), at = car.headlights.map((h) => h.position), name = `${body} ${lod}`;
      expect(at.length, name).toBeLessThanOrEqual(2);
      if (body !== 'formula') expect(at.length, name).toBeGreaterThan(0);
      for (const h of at) {
        // Une roue est à `halfTrack` du milieu, à la hauteur `wheelZ` : l'optique est au-dessus, et pas dans la jante.
        const toWheel = Math.hypot(h.x - p.axleX[0], h.z - p.wheelZ[0]);
        expect(toWheel, name).toBeGreaterThan(p.rimRadius[0]);
        expect(h.z, name).toBeGreaterThan(p.wheelZ[0] + 0.1);
      }
      if (at.length === 2) {
        expect(Math.abs(at[0].y + at[1].y), name).toBeLessThan(0.02);
        expect(at[0].distanceTo(at[1]) - Math.abs(at[0].y - at[1].y), name).toBeLessThan(0.02);
      } else if (at.length === 1) expect(Math.abs(at[0].y), name).toBeLessThan(0.02);
      car.dispose();
    }
  }
}, 120000);
