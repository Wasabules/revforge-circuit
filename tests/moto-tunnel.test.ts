// La moto du tunnel sur sa roue arrière : un pendule à l'envers, un pilote qui dose, une fourche qui encaisse.
import { expect, test } from 'vitest';
import { Ride } from '../src/game/sim/ride.ts';

const SPORT = { wheelbase: 1.42, ahead: 0.72, height: 0.66, bump: [0.07, 0.07], rebound: [0.05, 0.06] } as const;
const DT = 1 / 240;

interface Moment { t: number; angle: number; rate: number; a: number; fork: number }
function film(held: number, seconds: number, dt = DT): Moment[] {
  const ride = new Ride(SPORT), out: Moment[] = [];
  let v = 0;
  for (let t = 0; t < seconds; t += dt) {
    const a = ride.lift(dt, t < held, v, v > 0 ? -2 : 0);
    v = Math.max(0, v + a * dt);
    ride.settle(dt, a);
    out.push({ t, angle: ride.angle, rate: ride.rate, a, fork: ride.travel[0] });
  }
  return out;
}

test('la roue ne quitte le sol que sous une poussée qui la soulève, doucement, et le pilote tient l’angle', () => {
  const up = film(3, 3), off = up.find((m) => m.angle > 0)!;
  expect(off.a, 'la poussée qui annule la charge de l’avant').toBeGreaterThan((9.81 * SPORT.ahead) / SPORT.height - 0.3);
  // La fourche s'est détendue avant que la roue parte.
  expect(off.fork).toBeLessThan(-0.01);
  const soon = up.find((m) => m.t > off.t + 0.1)!;
  expect(soon.angle, 'elle ne bondit pas').toBeLessThan(0.05);
  const top = Math.max(...up.map((m) => m.angle)), held = up.filter((m) => m.t > 1.8).map((m) => m.angle);
  expect(top).toBeLessThan(0.6);
  expect(Math.min(...held)).toBeGreaterThan(0.28);
  // Il la tient, mais jamais figée.
  expect(Math.max(...held) - Math.min(...held)).toBeGreaterThan(0.02);
});

test('gaz rendus, elle redescend en prenant de la vitesse, se pose, et la fourche encaisse puis se calme', () => {
  const all = film(2, 5), down = all.filter((m) => m.t >= 2), land = down.find((m) => m.angle === 0)!;
  expect(land.t - 2, 'le temps de retomber').toBeGreaterThan(0.45);
  expect(land.t - 2).toBeLessThan(1.3);
  for (const m of down) expect(m.rate, 'le pilote la retient').toBeGreaterThan(-1.6);
  const after = down.filter((m) => m.t >= land.t && m.t < land.t + 1), dip = Math.max(...after.map((m) => m.fork));
  expect(dip, 'la fourche s’enfonce').toBeGreaterThan(0.015);
  const back = after.slice(after.findIndex((m) => m.fork === dip));
  expect(Math.min(...back.map((m) => m.fork)), 'puis remonte plus haut qu’au repos').toBeLessThan(dip - 0.02);
  expect(Math.abs(all[all.length - 1].fork - all[all.length - 60].fork), 'et s’arrête').toBeLessThan(0.003);
  // Posée, elle ne rebondit pas en l'air.
  for (const m of down) if (m.t > land.t) expect(m.angle).toBe(0);
});

test('une petite poussée ne soulève rien, et l’image lente donne le même mouvement', () => {
  const ride = new Ride(SPORT);
  for (let t = 0; t < 2; t += DT) ride.lift(DT, false, 5, 3);
  expect(ride.angle).toBe(0);
  const a = film(2, 3), b = film(2, 3, 1 / 500), at = (m: Moment[], t: number): number => m.find((q) => q.t >= t)!.angle;
  for (const t of [0.6, 1.2, 1.8, 2.4]) expect(Math.abs(at(a, t) - at(b, t))).toBeLessThan(0.03);
});
