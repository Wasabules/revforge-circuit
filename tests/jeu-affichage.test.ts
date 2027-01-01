// Entre la physique et l'image : l'état interpolé avance sans reculer ni sauter, et reste entre deux états calculés.
import { expect, test } from 'vitest';
import { SimClient } from '../src/game/sim/client.ts';
import { DEFAULT_SETTINGS } from '../src/game/sim/settings.ts';
import { CAR, HEAD, carAt, wheelAt, WHEEL } from '../src/game/sim/protocol.ts';

test('l’état montré suit la physique d’assez près, sans reculer', async () => {
  const client = new SimClient(false);
  const times: number[] = [];
  client.onsnapshot = (a) => times.push(a[HEAD.time]);
  await client.init({ type: 'init', wasm: null, map: 'secours', cars: [{ body: 'compact' }], settings: { ...DEFAULT_SETTINGS }, best: [], opponents: 0, skill: 0.9 });
  client.send({ type: 'pause', paused: false });
  client.send({ type: 'input', input: { keys: true, steer: 0, wheel: 0, throttle: 1, brake: 0, handbrake: 0, clutch: 0, lever: null, shift: 0 } });
  let last = -1, x = -Infinity, spin = -Infinity, jump = 0;
  const started = performance.now();
  while (performance.now() - started < 1500) {
    await new Promise((r) => setTimeout(r, 7));
    expect(client.sample()).toBe(true);
    const v = client.view, o = carAt(0);
    expect(v[HEAD.time]).toBeGreaterThanOrEqual(last - 1e-9);
    if (v[HEAD.time] > 0.3) {
      expect(v[o + CAR.position]).toBeGreaterThanOrEqual(x - 1e-4);
      expect(v[wheelAt(0, 0) + WHEEL.spin]).toBeGreaterThanOrEqual(spin - 1e-3);
      if (x > -Infinity) jump = Math.max(jump, v[o + CAR.position] - x - v[o + CAR.velocity] * Math.max(v[HEAD.time] - last, 0));
      spin = v[wheelAt(0, 0) + WHEEL.spin];
      x = v[o + CAR.position];
    }
    last = v[HEAD.time];
    expect(last).toBeLessThanOrEqual(times[times.length - 1] + 1e-9);
  }
  expect(last).toBeGreaterThan(1);
  // Ce que la voiture avance d'une image à l'autre est sa vitesse fois le temps, au centimètre.
  expect(jump).toBeLessThan(0.02);
  client.close();
});
