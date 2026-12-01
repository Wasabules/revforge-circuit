// Le garage du jeu : les maillages calculés dans le worker, et le squelette refait dans la page, sont ceux de src/cars.
import { expect, test } from 'vitest';
import { BODY_IDS, buildSoups, readAllPhysics, restState } from '../src/cars/index.ts';
import { buildChassis } from '../src/cars/chassis/build.ts';
import { packLod } from '../src/game/render/geometry.ts';
import { library } from './jeu-outils.ts';

test('le squelette refait dans la page a les mêmes os que celui du maillage, à chaque niveau', async () => {
  const all = readAllPhysics(await library());
  for (const body of BODY_IDS) {
    const p = all[body];
    const s = restState(p);
    s.steeringWheel = 0.7;
    s.wheels.forEach((w, i) => {
      w.center[2] += 0.01 * (i - 1.5);
      w.steer = i < 2 ? 0.2 : 0;
      w.camber = 0.02;
      w.spin = i;
      w.travel = 0.01 * (i - 1.5);
    });
    for (const lod of [0, 1, 2, 3] as const) {
      if (lod === 0 && body !== 'compact' && body !== 'supercar') continue;
      const packed = packLod(p, lod);
      const { chassis } = buildSoups(p, lod);
      const mine = buildChassis(p, packed.spec, lod <= 1 ? 1 : 3);
      expect(mine.rig.bones.length, `${body} ${lod}`).toBe(chassis.rig.bones.length);
      chassis.rig.update(s);
      mine.rig.update(s);
      let worst = 0;
      chassis.rig.m.forEach((m, k) => {
        for (let i = 0; i < 16; i++) worst = Math.max(worst, Math.abs(m[i] - mine.rig.m[k][i]));
      });
      expect(worst, `${body} ${lod}`).toBeLessThan(2e-3);
    }
  }
}, 120000);
