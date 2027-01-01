// La voiture du tunnel : elle roule vraiment, et c'est elle qu'on entend (src/game/sim/rolling.ts).
import { afterAll, beforeAll, expect, test } from 'vitest';
import type { Revforge, Terrain } from '#revforge';
import { VEHICLES } from '../src/game/garage/fleet.ts';
import { boreOf, sends } from '../src/game/audio/echo.ts';
import { ARRIVAL, CRUISE, FROM, VAULT, arrivalAt, pullOf } from '../src/game/sim/convoy.ts';
import { Rolling } from '../src/game/sim/rolling.ts';
import { library as loaded } from './jeu-outils.ts';

const DT = 1 / 240;
let library: Revforge, terrain: Terrain;
beforeAll(async () => {
  library = await loaded();
  terrain = library.createFlatTerrain();
});
afterAll(() => terrain.destroy());
const run = (r: Rolling, seconds: number, each?: () => void): void => {
  for (let t = 0; t < seconds; t += DT) {
    r.step(DT);
    each?.();
  }
};

test('une arrivée et un départ ont l’allure d’une vraie voiture : ni bond, ni pilage, ni arrêt sec', () => {
  let last = arrivalAt(0), worst = 0;
  for (let t = DT; t < ARRIVAL + 0.5; t += DT) {
    const now = arrivalAt(t);
    expect(now.x).toBeGreaterThanOrEqual(last.x);
    worst = Math.max(worst, (last.v - now.v) / DT);
    last = now;
  }
  expect(arrivalAt(0).x).toBe(-FROM);
  expect(last).toEqual({ x: -0, v: 0 });
  // Au loin, dans la brume, elle se rapproche vite ; là où on la voit, un freinage de route, qui s'efface à la fin.
  expect(worst).toBeLessThan(12);
  for (let t = 0; t < ARRIVAL; t += 0.1) if (arrivalAt(t).x > -45) expect((arrivalAt(t).v - arrivalAt(t + 0.1).v) / 0.1).toBeLessThan(9.2);
  expect((arrivalAt(ARRIVAL - 0.3).v) / 0.3).toBeLessThan(2.5);
  for (const s of [2.4, 9, 30, null]) expect(pullOf(s)).toBeGreaterThanOrEqual(4.5);
  for (const s of [2.4, 9, 30, null]) expect(pullOf(s)).toBeLessThanOrEqual(8.5);
});

test.each(VEHICLES.map((v) => [v.id, v] as const))('%s arrive, tient l’allure du tunnel, et repart', (id, v) => {
  const r = new Rolling(library, terrain, { body: v.body, engine: v.id }, { from: FROM });
  try {
    const from = r.vehicle.carState();
    expect(from.running || id === 'electric').toBe(true);
    run(r, 16);
    let least = Infinity, most = 0, low = Infinity, high = 0, gears = new Set<number>();
    run(r, 4, () => {
      const s = r.vehicle.carState();
      least = Math.min(least, s.speedMs);
      most = Math.max(most, s.speedMs);
      low = Math.min(low, s.rpm);
      high = Math.max(high, s.rpm);
      gears.add(s.gear);
    });
    const held = r.vehicle.carState();
    r.away();
    let peak = 0;
    run(r, 1.5, () => { peak = Math.max(peak, r.vehicle.carState().rpm); });
    const gone = r.vehicle.carState();
    if (process.env.ALLURE) console.log(id.padEnd(20), `${from.speedMs.toFixed(1)} → ${held.speedMs.toFixed(1)} m/s (${least.toFixed(1)} à ${most.toFixed(1)}), ${low.toFixed(0)} à ${high.toFixed(0)} tr/min, rapport ${[...gears]}, pied ${held.throttle.toFixed(2)} ; part à ${peak.toFixed(0)} tr/min, ${gone.speedMs.toFixed(1)} m/s`);
    // Un scooter de 50 cm³ n'y arrive pas : il roule à fond.
    if (held.throttle < 0.98) expect(Math.abs(held.speedMs - CRUISE)).toBeLessThan(0.8);
    expect(most - least).toBeLessThan(0.6);
    // Un régime tenu : une boîte qui hésite, ou un pied qui pompe, s'entendrait pendant tout le menu.
    expect(gears.size).toBe(1);
    expect(high - low).toBeLessThan(0.05 * high);
    expect(peak).toBeGreaterThanOrEqual(high);
  } finally {
    r.destroy();
  }
});

test.each(['hot_hatch_na', 'bike_four', 'diesel_four', 'v12'])('%s : un coup de gaz la lance, et elle revient d’elle-même à l’allure du tunnel', (id) => {
  const r = new Rolling(library, terrain, { body: VEHICLES.find((v) => v.id === id)!.body, engine: id });
  try {
    run(r, 2);
    const held = r.vehicle.carState();
    r.surge(true);
    run(r, 2.5);
    const fast = r.vehicle.carState();
    // À cette allure, un vieux diesel n'a plus que la force d'en prendre 2,7 en deux secondes et demie.
    expect(fast.speedMs).toBeGreaterThan(held.speedMs + 2.6);
    r.surge(false);
    let least = Infinity;
    run(r, 16, () => { least = Math.min(least, r.vehicle.carState().speedMs); });
    expect(Math.abs(r.vehicle.carState().speedMs - CRUISE)).toBeLessThan(0.8);
    // Sans piler, ni passer sous l'allure pour y revenir.
    expect(least).toBeGreaterThan(CRUISE - 1.5);
  } finally {
    r.destroy();
  }
});

test.each(['bike_crossplane', 'bike_four'])('%s : gaz rendus sur la roue arrière, le régime retombe d’un trait', (id) => {
  const r = new Rolling(library, terrain, { body: VEHICLES.find((v) => v.id === id)!.body, engine: id });
  try {
    r.surge(true);
    run(r, 1.7);
    const meter = r.vehicle.carState().speedMs;
    expect(r.speed, 'cabrée, le compteur lit moins que la route').toBeGreaterThan(meter + 3);
    r.surge(false);
    run(r, 0.3);
    // Lue au compteur, la vitesse semblait bondir quand l'avant retombait : il freinait, et le régime faisait le yo-yo.
    let last = Infinity;
    for (let k = 0; k < 10; k++) {
      const { rpm } = r.vehicle.carState();
      expect(rpm).toBeLessThan(last * 1.03);
      last = rpm;
      run(r, 0.25);
    }
  } finally {
    r.destroy();
  }
});

// Les vraies retombées d'un échappement libre donnent des coups de 10 à 20 dB au-dessus du moteur, à la sortie. Contre-épreuve : `SHARE` à 0,6 dans echo.ts.
test.each(['hot_hatch_na', 'v8_cross_plane', 'bike_four'])('%s : de face, dans le tunnel, une pétarade franche se détache du moteur et de son écho', (id) => {
  const BLOCK = 800, LIFT = 48, BLOCKS = 126, share = Math.hypot(...sends(boreOf(VAULT.half, VAULT.rise), 6.7)) ** 2;
  const levels = (['off', 'strong'] as const).map((pops) => {
    const r = new Rolling(library, terrain, { body: VEHICLES.find((v) => v.id === id)!.body, engine: id, pops });
    const sound = library.createSound({ sampleRate: 48000 });
    try {
      r.surge(true);
      run(r, 1.2);
      sound.pushSetup(r.vehicle.soundSetup());
      sound.pushFrame(r.vehicle.soundFrame());
      sound.setPerspective(0.85);
      sound.setListenerPose({ position: [6, 3, 1.1], forward: [-0.89, -0.45, 0], up: [0, 0, 1], seconds: 0 });
      const ear: number[] = [], around: number[] = [], power = (x: Float32Array): number => x.reduce((e, v) => e + v * v, 0) / x.length;
      for (let b = 0; b < BLOCKS; b++) {
        if (b === LIFT) r.surge(false);
        for (let k = 0; k < 4; k++) r.step(DT);
        sound.pushFrame(r.vehicle.soundFrame());
        const [left, , all] = sound.renderAround(BLOCK);
        ear.push(power(left));
        around.push(power(all));
      }
      return { ear, around, count: sound.pops.count };
    } finally {
      sound.destroy();
      r.destroy();
    }
  });
  const [off, on] = levels;
  expect(on.count).toBeGreaterThan(2);
  // Ce qui couvre un coup : le moteur, et ce que les parois en rendent encore de la dernière seconde.
  const over = on.ear.map((e, b) => {
    if (b <= LIFT) return -Infinity;
    const before = off.around.slice(Math.max(0, b - 60), b + 1);
    return 10 * Math.log10(e / (off.ear[b] + (share * before.reduce((x, y) => x + y, 0)) / before.length));
  });
  if (process.env.ALLURE) console.info(id, over.reduce((a, b) => Math.max(a, b)).toFixed(1), 'dB');
  expect(Math.max(...over)).toBeGreaterThan(4);
}, 20000);
