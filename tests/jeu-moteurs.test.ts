// Le choix du moteur : quels préréglages vont à une carrosserie, et chacun d'eux dans la physique du jeu.
import { expect, test } from 'vitest';
import { CAR_ENGINES, CAR_PRESETS, engineFor, presetOf } from '../src/cars/library.ts';
import { BODY_IDS } from '../src/cars/physics.ts';
import { vehicleOptions } from '../src/game/physics/carHost.ts';
import { STEP } from '../src/game/physics/world.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { createTestMap } from '../src/game/testMap.ts';
import { TEXTS } from '../src/game/ui/i18n.ts';
import { bareMap, library } from './jeu-outils.ts';

const every = BODY_IDS.flatMap((body) => CAR_ENGINES[body].map((engine) => ({ body, engine })));

test('une carrosserie a les préréglages qui la portent, celui d’origine d’abord, chacun nommé dans les deux langues', () => {
  for (const body of BODY_IDS) {
    expect(CAR_ENGINES[body][0]).toBe(CAR_PRESETS[body]);
    expect(new Set(CAR_ENGINES[body]).size).toBe(CAR_ENGINES[body].length);
  }
  for (const { body, engine } of every) {
    expect(presetOf(engine).body, engine).toBe(body);
    expect(presetOf(engine).electric, engine).toBeFalsy();
    for (const texts of [TEXTS.en, TEXTS.fr]) expect(texts).toHaveProperty([`engine.${engine}`]);
  }
  // Les deux six en ligne en fonte, la voiture homologuée et sa machine de guerre.
  expect(CAR_ENGINES.coupe).toEqual(expect.arrayContaining(['iron_six_biturbo', 'iron_six_warhorse']));
});

test('un moteur inconnu, ou d’une autre carrosserie, rend celui d’origine', () => {
  expect(engineFor('coupe', 'iron_six_warhorse')).toBe('iron_six_warhorse');
  for (const wrong of [undefined, '', 'iron_six_warhorse', 'electric', 'constructor']) expect(engineFor('compact', wrong)).toBe(CAR_PRESETS.compact);
});

test('régler les détonations garde la même voiture : masse, jantes et pneus du préréglage', async () => {
  const rf = await library();
  for (const { body, engine } of every) {
    const [asIs, tuned] = [undefined, 'off' as const].map((pops) => {
      const v = rf.createVehicle(vehicleOptions({ body, engine, pops }));
      const mount = structuredClone(v.mount);
      v.destroy();
      return mount;
    });
    expect(tuned, engine).toEqual(asIs);
  }
});

test.each(every)('$engine fait le tour de l’anneau tout seul, sans en sortir', async ({ body, engine }) => {
  const s = new Simulation(await library(), createTestMap(), { cars: [{ body, engine }], settings: structuredClone(DEFAULT_SETTINGS) });
  s.command({ name: 'auto', on: true });
  const line = s.map.routes[0].line;
  let moved = 0, far = 0, stalled = 0;
  for (let k = 0; k < 45 / STEP; k++) {
    s.step();
    moved += Math.abs(s.player.forwardSpeed) * STEP;
    if (k % 24) continue;
    const [x, y] = s.player.body.position;
    let d2 = Infinity;
    for (let q = 0; q < line.length; q += 2) d2 = Math.min(d2, (line[q][0] - x) ** 2 + (line[q][1] - y) ** 2);
    far = Math.max(far, Math.sqrt(d2));
    if (s.player.vehicle.carState().stalled) stalled++;
  }
  expect(moved).toBeGreaterThan(480);
  expect(far).toBeLessThan(9);
  expect(s.seats[0].rescues).toBe(0);
  expect(stalled).toBe(0);
  s.destroy();
});

test('le launch control : frein et accélérateur tenus, le régime se cale, puis la voiture part au lâcher du frein', async () => {
  const s = new Simulation(await library(), bareMap(), { cars: [{ body: 'coupe', engine: 'iron_six_warhorse' }], settings: structuredClone(DEFAULT_SETTINGS) });
  const target = presetOf('iron_six_warhorse').launchRpm!;
  Object.assign(s.input, { throttle: 1, brake: 1 });
  for (let k = 0; k < 4 / STEP; k++) s.step();
  expect(Math.abs(s.player.forwardSpeed)).toBeLessThan(0.5);
  const { rpm } = s.player.vehicle.carState();
  expect(rpm).toBeGreaterThan(0.85 * target);
  expect(rpm).toBeLessThan(1.12 * target);
  s.input.brake = 0;
  let t = 0;
  while (s.player.forwardSpeed < 100 / 3.6 && t < 10) {
    s.step();
    t += STEP;
  }
  expect(t).toBeLessThan(4);
  s.destroy();
});
