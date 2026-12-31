// Le scooter dans le jeu : un moteur à variateur, sans rapports ni marche arrière, et des roues de dix pouces. Au clavier, rien ne le couche sur du plat.
import { describe, expect, test } from 'vitest';
import { HANDLINGS, type Handling } from '../src/game/sim/handling.ts';
import { CAR, carAt } from '../src/game/sim/protocol.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { STEP } from '../src/game/physics/world.ts';
import { bareMap, library } from './jeu-outils.ts';

const D = 180 / Math.PI;
interface Keys { steer?: number; throttle?: number; brake?: number; handbrake?: number; shift?: number }
interface Ride { falls: number; lean: number; speed: number; most: number; least: number; distance: number; rpm: number; gears: Set<number> }

async function ride(kmh: number, seconds: number, keys: (t: number, v: number) => Keys, o: { handling?: Handling; manual?: boolean; act?: (s: Simulation, k: number) => void; until?: (v: number) => boolean } = {}): Promise<Ride> {
  const s = new Simulation(await library(), bareMap(), { cars: [{ body: 'scooter' }], settings: { ...DEFAULT_SETTINGS, handling: o.handling ?? DEFAULT_SETTINGS.handling, manual: o.manual ?? false, tyre: 'body' } });
  const b = s.player.body;
  if (kmh) s.player.place(b.position[0], b.position[1], 0, kmh / 3.6);
  const from = [...b.position], out: Ride = { falls: 0, lean: 0, speed: 0, most: 0, least: 0, distance: 0, rpm: 0, gears: new Set() };
  let was = false;
  for (let k = 0; k * STEP < seconds; k++) {
    Object.assign(s.input, { keys: true, steer: 0, throttle: 0, brake: 0, handbrake: 0, shift: 0 }, keys(k * STEP, s.player.forwardSpeed * 3.6));
    o.act?.(s, k);
    s.step(STEP);
    const r = s.player.out.rider!, state = s.player.vehicle.carState();
    if (r.fallen && !was) out.falls++;
    was = r.fallen;
    out.lean = Math.max(out.lean, Math.abs(r.lean) * D);
    out.speed = s.player.forwardSpeed * 3.6;
    out.most = Math.max(out.most, out.speed);
    out.least = Math.min(out.least, out.speed);
    out.rpm = state.rpm;
    out.gears.add(state.gear);
    if (o.until?.(out.speed)) break;
  }
  out.distance = Math.hypot(b.position[0] - from[0], b.position[1] - from[1]);
  s.destroy();
  return out;
}

describe.each(HANDLINGS)('le scooter, conduite « %s »', (handling) => {
  test('il part, tourne et freine sans tomber', async () => {
    const start = await ride(0, 14, () => ({ throttle: 1 }), { handling });
    expect(start.falls).toBe(0);
    expect(start.speed).toBeGreaterThan(40);
    expect(start.speed).toBeLessThan(65);
    for (const v of [20, 35, 50]) {
      const turn = await ride(v, 5, (_t, now) => ({ steer: 1, throttle: now < v ? 1 : 0 }), { handling });
      expect(turn.falls, `virage à ${v} km/h`).toBe(0);
      expect(turn.lean, `virage à ${v} km/h`).toBeGreaterThan(20);
    }
    expect((await ride(40, 8, (t, now) => ({ steer: Math.floor(t) % 2 ? 1 : -1, throttle: now < 40 ? 1 : 0 }), { handling })).falls, 'chicane').toBe(0);
    expect((await ride(45, 5, (t) => ({ steer: 1, brake: t > 1 ? 1 : 0 }), { handling })).falls, 'frein dans un virage').toBe(0);
    const stop = await ride(50, 6, () => ({ brake: 1 }), { handling, until: (v) => v < 0.5 });
    expect(stop.falls).toBe(0);
    // Deux petits tambours : de 50 km/h, bien moins court qu'une moto, mais dans la rue.
    expect(stop.distance).toBeLessThan(20);
  });
});

test('le régime se cale, la vitesse le suit : aucun rapport ne passe, même à la main', async () => {
  const from = await ride(0, 5, () => ({ throttle: 1 })), to = await ride(0, 13, () => ({ throttle: 1 }));
  expect(to.speed).toBeGreaterThan(from.speed + 12);
  expect(Math.abs(to.rpm - from.rpm)).toBeLessThan(500);
  const plain = await ride(0, 8, () => ({ throttle: 1 }), { manual: true });
  const shifted = await ride(0, 8, () => ({ throttle: 1 }), { manual: true, act: (s, k) => k * STEP > 3 && k % 200 === 0 && s.command({ name: 'shift', direction: k % 400 ? 1 : -1 }) });
  expect(shifted.speed).toBeCloseTo(plain.speed, 6);
  expect(shifted.gears).toEqual(new Set([1]));
});

test('il n’a pas de marche arrière : son pilote le pousse, au pas, puis repart', async () => {
  const back = await ride(0, 6, () => ({ brake: 1 }));
  expect(back.falls).toBe(0);
  expect(back.most, 'frein tenu, il ne repart pas en avant').toBeLessThan(1);
  expect(back.speed).toBeLessThan(-2);
  expect(back.speed).toBeGreaterThan(-6);
  const again = await ride(0, 9, (t) => (t < 3 ? { brake: 1 } : t > 4 ? { throttle: 1 } : {}));
  expect(again.speed).toBeGreaterThan(12);
  // La touche de marche arrière fait de même, et ne retient pas un scooter lancé.
  const key = await ride(0, 4, () => ({ brake: 1 }), { act: (s, k) => k === 20 && s.command({ name: 'reverse' }) });
  expect(key.least).toBeLessThan(-2);
  const rolling = await ride(40, 1, () => ({ throttle: 1 }), { act: (s, k) => k === 20 && s.command({ name: 'reverse' }) });
  expect(rolling.speed).toBeGreaterThan(35);
  const view = new Simulation(await library(), bareMap(), { cars: [{ body: 'scooter' }], settings: { ...DEFAULT_SETTINGS, tyre: 'body' } });
  view.command({ name: 'reverse' });
  view.step(STEP);
  expect(view.snapshot()[carAt(0) + CAR.reversing]).toBe(1);
  view.destroy();
});
