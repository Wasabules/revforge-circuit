// La glisse voulue, la boîte à la main et la marche arrière en roulant : ce que le joueur demande, la voiture le fait, puis elle se reprend.
import { expect, test } from 'vitest';
import type { BodyId } from '../src/cars/physics.ts';
import { STEP } from '../src/game/physics/world.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import type { PlayerInput, PlayerSettings } from '../src/game/sim/protocol.ts';
import { bareMap, library } from './jeu-outils.ts';

const DEG = 180 / Math.PI;

function play(s: Simulation, seconds: number, drive: (t: number) => Partial<PlayerInput>, each?: (t: number) => void): void {
  for (let k = 0; k * STEP < seconds; k++) {
    Object.assign(s.input, { keys: true, steer: 0, throttle: 0, brake: 0, handbrake: 0, shift: 0 }, drive(k * STEP));
    s.step(STEP);
    each?.((k + 1) * STEP);
  }
}
/** Lancée à cette vitesse, sa boîte sur le rapport qui va avec. */
async function rolling(body: BodyId, kmh: number, over: Partial<PlayerSettings> = {}, engine?: string): Promise<Simulation> {
  const s = new Simulation(await library(), bareMap(), { cars: [{ body, engine }], settings: { ...DEFAULT_SETTINGS, ...over, aids: { ...DEFAULT_SETTINGS.aids, ...over.aids } } });
  s.player.place(0, 0, 0, kmh / 3.6);
  play(s, 1.5, () => ({ throttle: s.player.forwardSpeed < kmh / 3.6 ? 1 : 0 }));
  return s;
}
/** Le glissement de l'arrière tenu par ces gestes (°, le plus grand), le temps passé au-delà de 12°, et ce qui en reste une fois tout lâché. */
function slide(s: Simulation, drive: (t: number) => Partial<PlayerInput>): { angle: number; held: number; left: number } {
  let angle = 0, held = 0;
  play(s, 4, drive, () => {
    const a = Math.abs(s.player.rearSlip) * DEG;
    angle = Math.max(angle, a);
    if (a > 12) held += STEP;
  });
  play(s, 1.5, () => ({}));
  return { angle, held, left: Math.abs(s.player.rearSlip) * DEG };
}

test('un rapport tombé et les gaz, en braquant : une voiture puissante part, tient son angle, et se remet droite quand on lâche', async () => {
  for (const [body, engine] of [['coupe', undefined], ['coupe', 'iron_six_warhorse'], ['retro', undefined]] as const) {
    const s = await rolling(body, 60, {}, engine);
    s.command({ name: 'shift', direction: -1 });
    const r = slide(s, () => ({ throttle: 1, steer: 1 }));
    expect(r.held, `${body} ${engine ?? ''}`).toBeGreaterThan(2);
    expect(r.angle).toBeGreaterThan(20);
    expect(r.angle).toBeLessThan(75);
    expect(r.left).toBeLessThan(5);
    s.destroy();
  }
});

test('sans le geste, ou le réglage coupé, les aides gardent la main', async () => {
  for (const [slides, down] of [[true, false], [false, true]] as const) {
    const s = await rolling('coupe', 60, { slides });
    if (down) s.command({ name: 'shift', direction: -1 });
    expect(slide(s, () => ({ throttle: 1, steer: 1 })).angle).toBeLessThan(10);
    s.destroy();
  }
});

test('le frein à main fait partir l’arrière, d’une traction aussi', async () => {
  for (const body of ['compact', 'coupe'] as const) {
    const s = await rolling(body, 60);
    const r = slide(s, (t) => ({ throttle: 1, steer: 1, handbrake: t > 0.1 && t < 0.6 ? 1 : 0 }));
    expect(r.held, body).toBeGreaterThan(2);
    expect(r.left).toBeLessThan(5);
    s.destroy();
  }
});

test('les touches de rapport marchent sur une automatique, qui reprend la main ensuite', async () => {
  const s = await rolling('coupe', 90), gear = (): number => s.player.vehicle.carState().gear;
  const before = gear();
  s.command({ name: 'shift', direction: -1 });
  play(s, 1.2, () => ({ throttle: 0.2 }));
  expect(gear()).toBe(before - 1);
  // Au bout de quelques secondes sans y toucher, elle remonte d'elle-même.
  play(s, 8, () => ({ throttle: 0.3 }));
  expect(gear()).toBeGreaterThan(before - 1);
  s.destroy();
});

test('une pression ne change que d’un rapport, et deux, de deux', async () => {
  for (const body of ['compact', 'coupe', 'supercar'] as const) {
    const s = await rolling(body, 60, { manual: true }), gear = (): number => s.player.vehicle.carState().gear;
    for (let k = 0; k < 8 && gear() !== 4; k++) {
      const was = gear();
      s.command({ name: 'shift', direction: was < 4 ? 1 : -1 });
      play(s, 2, () => ({ throttle: 0.4 }));
      // Du point mort, en roulant, la boîte prend le premier rapport qui convient.
      if (was > 0) expect(gear() - was, `${body}, depuis ${was}`).toBe(was < 4 ? 1 : -1);
    }
    expect(gear(), body).toBe(4);
    s.command({ name: 'shift', direction: -1 });
    play(s, 2, () => ({ throttle: 0.2 }));
    expect(gear(), body).toBe(3);
    // Assez lente pour la première ; la seconde pression tombe pendant le passage.
    for (let k = 0; k < 40 && s.player.forwardSpeed > 9; k++) play(s, 0.1, () => ({ brake: 0.5 }));
    expect(gear(), body).toBe(3);
    for (let k = 0; k < 2; k++) {
      s.command({ name: 'shift', direction: -1 });
      play(s, 0.03, () => ({ throttle: 0.2 }));
    }
    play(s, 1.5, () => ({ throttle: 0.2 }));
    expect(gear(), body).toBe(1);
    s.destroy();
  }
});

test('un rétrogradage demandé trop tôt attend que la vitesse le permette', async () => {
  const s = await rolling('coupe', 70, { manual: true }), gear = (): number => s.player.vehicle.carState().gear;
  play(s, 1, () => ({}));
  while (gear() > 2) {
    s.command({ name: 'shift', direction: -1 });
    play(s, 0.7, () => ({}));
  }
  s.player.vehicle.shift(1);
  play(s, 5, () => ({ throttle: 1 }));
  const top = gear();
  s.command({ name: 'shift', direction: -1 });
  play(s, 1.5, () => ({ brake: 1 }));
  expect(gear()).toBeLessThan(top);
  s.destroy();
});

test('la marche arrière s’enclenche en roulant, et la voiture repart dans l’autre sens ; de même vers l’avant', async () => {
  for (const manual of [false, true]) for (const body of ['compact', 'coupe', 'supercar'] as const) {
    const s = await rolling(body, 45, { manual }), what = `${body} ${manual}`;
    if (manual) for (let k = 0; k < 2; k++) {
      s.command({ name: 'shift', direction: 1 });
      play(s, 0.6, () => ({ throttle: 0.3 }));
    }
    s.command({ name: 'reverse' });
    play(s, 0.8, () => ({ throttle: 1 }));
    expect(s.player.forwardSpeed, what).toBeGreaterThan(2);
    expect(s.player.vehicle.carState().gear, what).toBe(-1);
    play(s, 5, () => ({ throttle: 1 }));
    expect(s.player.forwardSpeed, what).toBeLessThan(-3);
    s.command({ name: 'reverse' });
    play(s, 6, () => ({ throttle: 1 }));
    expect(s.player.forwardSpeed, what).toBeGreaterThan(3);
    expect(s.player.vehicle.carState().running, what).toBe(true);
    s.destroy();
  }
});

test('en manuelle, freiner jusqu’à l’arrêt ne cale pas : le jeu presse l’embrayage', async () => {
  for (const body of ['compact', 'retro', 'supercar'] as const) for (const brake of [0.4, 1]) {
    const s = await rolling(body, 50, { manual: true });
    s.command({ name: 'shift', direction: 1 });
    play(s, 1.5, () => ({ throttle: 0.4 }));
    play(s, 6, () => ({ brake }));
    expect(s.player.vehicle.carState().running, `${body} ${brake}`).toBe(true);
    s.destroy();
  }
});
