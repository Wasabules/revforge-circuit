// La moto et la monoplace dans le jeu : ce qu'on leur demande au clavier, sur les vraies cartes et sur un parking. Une moto a le droit de tomber (dans
// l'herbe à 45°, contre un trottoir), mais pas parce qu'on appuie sur une touche.
import { describe, expect, test } from 'vitest';
import type { RiderState } from '#revforge';
import { treads } from '../src/cars/open/shape.ts';
import { HANDLINGS, type Handling } from '../src/game/sim/handling.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { STEP } from '../src/game/physics/world.ts';
import { MAPS } from '../src/maps/index.ts';
import type { GameMap } from '../src/maps/types.ts';
import { bareMap, library } from './jeu-outils.ts';

const D = 180 / Math.PI;
interface Keys { steer?: number; throttle?: number; brake?: number; handbrake?: number; shift?: number }
interface Ride { s: Simulation; falls: number; lean: number; up: number; down: number; speed: number; most: number; distance: number }

/** Une moto seule, posée à cette vitesse, que conduisent des touches. */
async function ride(kmh: number, seconds: number, keys: (t: number, v: number) => Keys, o: { handling?: Handling; engine?: string; map?: GameMap; body?: 'motorcycle' | 'formula'; ahead?: number; until?: (s: Simulation, t: number) => boolean } = {}): Promise<Ride> {
  const s = new Simulation(await library(), o.map ?? bareMap(), { cars: [{ body: o.body ?? 'motorcycle', engine: o.engine }], settings: { ...DEFAULT_SETTINGS, handling: o.handling ?? DEFAULT_SETTINGS.handling, tyre: 'body' } });
  const b = s.player.body, q = b.orientation, yaw = Math.atan2(2 * (q[0] * q[3] + q[1] * q[2]), 1 - 2 * (q[2] ** 2 + q[3] ** 2));
  if (kmh || o.ahead) s.player.place(b.position[0] + Math.cos(yaw) * (o.ahead ?? 0), b.position[1] + Math.sin(yaw) * (o.ahead ?? 0), yaw, kmh / 3.6);
  const from = [...b.position];
  const out: Ride = { s, falls: 0, lean: 0, up: 0, down: 0, speed: 0, most: 0, distance: 0 };
  let was = false;
  for (let k = 0; k * STEP < seconds; k++) {
    Object.assign(s.input, { keys: true, steer: 0, throttle: 0, brake: 0, handbrake: 0, shift: 0 }, keys(k * STEP, s.player.forwardSpeed * 3.6));
    s.step(STEP);
    const r: RiderState | null = s.player.out.rider;
    if (r) {
      if (r.fallen && !was) out.falls++;
      was = r.fallen;
      out.lean = Math.max(out.lean, Math.abs(r.lean) * D);
      out.up = Math.max(out.up, r.pitch * D);
      out.down = Math.max(out.down, -r.pitch * D);
    }
    out.speed = s.player.forwardSpeed * 3.6;
    out.most = Math.max(out.most, out.speed);
    if (o.until?.(s, k * STEP)) break;
  }
  out.distance = Math.hypot(b.position[0] - from[0], b.position[1] - from[1]);
  s.destroy();
  return out;
}

describe.each(HANDLINGS)('la moto, conduite « %s »', (handling) => {
  test('elle part, tourne, freine et recule sans tomber', async () => {
    const start = await ride(0, 8, () => ({ throttle: 1 }), { handling });
    expect(start.falls).toBe(0);
    expect(start.speed).toBeGreaterThan(150);
    // L'aide lève un peu la roue avant, sans plus.
    expect(start.up).toBeLessThan(15);
    for (const v of [30, 60, 100, 160]) {
      const turn = await ride(v, 5, (_t, now) => ({ steer: 1, throttle: now < v ? 1 : 0 }), { handling });
      expect(turn.falls, `virage à ${v} km/h`).toBe(0);
      expect(turn.lean, `virage à ${v} km/h`).toBeGreaterThan(v < 50 ? 25 : 40);
    }
    const chicane = await ride(100, 8, (t, now) => ({ steer: Math.floor(t) % 2 ? 1 : -1, throttle: now < 100 ? 1 : 0 }), { handling });
    expect(chicane.falls).toBe(0);
    const stop = await ride(100, 8, () => ({ brake: 1 }), { handling, until: (s) => s.player.forwardSpeed < 0.3 });
    expect(stop.falls).toBe(0);
    // Une sportive s'arrête de 100 km/h en une quarantaine de mètres.
    expect(stop.distance).toBeLessThan(55);
    expect((await ride(120, 5, (t) => ({ steer: 1, brake: t > 1 ? 1 : 0 }), { handling })).falls, 'frein dans un virage').toBe(0);
    expect((await ride(80, 6, (t) => ({ steer: 1, throttle: t > 1 ? 1 : 0 }), { handling })).falls, 'gaz dans un virage').toBe(0);
    const back = await ride(0, 5, () => ({ brake: 1 }), { handling });
    expect(back.falls).toBe(0);
    expect(back.speed).toBeLessThan(-1);
    expect(back.speed).toBeGreaterThan(-12);
  });
});

test('le poids en arrière, elle cabre et tient ; le poids en avant, elle lève la roue arrière', async () => {
  for (const engine of ['bike_four', 'bike_crossplane', 'bike_supercharged']) {
    const wheelie = await ride(40, 4, () => ({ throttle: 1, shift: 1 }), { engine });
    expect(wheelie.falls, engine).toBe(0);
    expect(wheelie.up, engine).toBeGreaterThan(20);
  }
  const stoppie = await ride(120, 3, () => ({ brake: 1, shift: -1 }), { until: (s) => s.player.forwardSpeed < 5 });
  expect(stoppie.falls).toBe(0);
  expect(stoppie.down).toBeGreaterThan(6);
});

test('elle cabre sur les vraies routes, bosses et dévers compris, et repose la roue', async () => {
  for (const id of ['circuit', 'essais', 'aerodrome']) {
    const map = await MAPS.find((m) => m.id === id)!.load();
    let n = 0;
    for (const kmh of [0, 25, 80]) {
      for (const cut of [2.2, 3.7]) {
        const r = await ride(kmh, 5, (t) => ({ throttle: t > 0.6 && t < cut ? 1 : 0, shift: t > 0.6 ? 1 : 0 }), { map, ahead: 7 * (n++ % 5), handling: 'sport' });
        expect(r.falls, `${id}, ${kmh} km/h, gaz coupés à ${cut} s`).toBe(0);
        // La roue avant ne monte qu'une fois lancée : c'est elle qui tient la moto d'aplomb.
        if (r.most > 40) expect(r.up, `${id}, ${kmh} km/h`).toBeGreaterThan(12);
      }
    }
  }
}, 120_000);

test('lâchée dans l’herbe couchée à 45°, elle tombe, puis on la remet debout', async () => {
  // La route s'arrête à x = 60 m.
  const map = bareMap();
  const { ground } = map;
  map.ground = (x, y, out) => {
    ground(x, y, out);
    if (x > 60) out.surface = 'gravelTrap';
    return out;
  };
  const r = await ride(130, 12, (t) => ({ steer: t > 0.2 && t < 4 ? 1 : 0, throttle: t < 3 ? 1 : 0 }), { map });
  expect(r.falls).toBe(1);
});

test('la Formule 1 : ses ailes la plaquent, ses pneus et ses freins aussi', async () => {
  for (const engine of ['formula_v6', 'formula_v10']) {
    const start = await ride(0, 8, () => ({ throttle: 1 }), { body: 'formula', engine });
    // Le V6 brûle ce que permet son débit d'essence, sans les 120 kW électriques d'une vraie : Revforge n'en a pas.
    expect(start.speed, engine).toBeGreaterThan(engine === 'formula_v6' ? 210 : 220);
    const stop = await ride(250, 6, () => ({ brake: 1 }), { body: 'formula', engine, until: (s) => s.player.forwardSpeed < 1 });
    expect(stop.distance, engine).toBeLessThan(120);
  }
});

test('retombée où on vient de la relever, elle revient sur le tracé', async () => {
  const map = await MAPS.find((m) => m.id === 'circuit')!.load();
  const s = new Simulation(await library(), map, { cars: [{ body: 'motorcycle' }], settings: { ...DEFAULT_SETTINGS } });
  // Couchée à douze mètres de l'axe : assez près pour être relevée sur place.
  const p = s.player.body.position, q = s.player.body.orientation, yaw = Math.atan2(2 * (q[0] * q[3] + q[1] * q[2]), 1 - 2 * (q[2] ** 2 + q[3] ** 2));
  const back = map.rescue(p[0], p[1]).position;
  s.player.place(back[0] - 12 * Math.sin(yaw), back[1] + 12 * Math.cos(yaw), yaw);
  const remount = (): number[] => {
    (s as unknown as { remount(k: number): void }).remount(0);
    return [...s.player.body.position];
  };
  const lying = [...p], first = remount(), second = remount();
  expect(Math.hypot(first[0] - lying[0], first[1] - lying[1]), 'relevée sur place').toBeLessThan(0.1);
  expect(Math.hypot(second[0] - back[0], second[1] - back[1]), 'ramenée').toBeLessThan(4);
  expect(s.seats[0].rescues).toBe(2);
  s.destroy();
});

test('plantée dans un bourrelet de neige, gaz ouverts, elle revient sur le tracé ; à l’arrêt ou au point mort, on la laisse', async () => {
  const map = await MAPS.find((m) => m.id === 'lac')!.load();
  for (const [throttle, neutral] of [[0, false], [1, false], [1, true]] as const) {
    const s = new Simulation(await library(), map, { cars: [{ body: 'motorcycle' }], settings: { ...DEFAULT_SETTINGS } });
    s.player.place(-294, 31, -1.6);
    if (neutral) s.player.vehicle.setSelector('neutral');
    for (let k = 0; k * STEP < 9 && s.seats[0].rescues === 0; k++) {
      Object.assign(s.input, { keys: true, steer: 0, throttle, brake: 0, handbrake: 0, shift: 0 });
      s.step(STEP);
    }
    expect(s.seats[0].rescues).toBe(throttle && !neutral ? 1 : 0);
    s.destroy();
  }
});

test('les rainures d’un pneu rond se voient du dehors, à fleur de gomme', () => {
  const R = 0.3, W = 0.12, c = W / 2;
  for (const way of [1, -1]) for (const [name, g] of Object.entries(treads(R, W, { count: 9, steps: 14, segments: 72, points: 14, way }))) {
    const at = (i: number, from: number[]): number[] => from.slice(3 * i, 3 * i + 3);
    for (let k = 0; k < g.i.length; k += 3) {
      const [a, b, d] = [0, 1, 2].map((q) => at(g.i[k + q], g.p)), u = b.map((v, i) => v - a[i]), w = d.map((v, i) => v - a[i]);
      const out = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], n = at(g.i[k], g.n);
      // Tournée vers l'intérieur, une facette n'est pas dessinée : le pneu paraissait lisse.
      expect(out[0] * n[0] + out[1] * n[1] + out[2] * n[2], name).toBeGreaterThan(0);
    }
    for (let i = 0; i < g.p.length; i += 3) {
      const over = Math.hypot(Math.hypot(g.p[i], g.p[i + 2]) - (R - c), g.p[i + 1]) - c;
      expect(over).toBeGreaterThan(0);
      expect(over).toBeLessThan(0.0015);
    }
  }
});
