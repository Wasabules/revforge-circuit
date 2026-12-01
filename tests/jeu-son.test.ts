// Le son, sans l'entendre : ce qu'il coûte, qu'il ne sature pas, que le niveau suit la distance et l'habitacle, et que les détonations que
// donne la bibliothèque (pour les flammes) s'entendent à l'échappement. Rien de cela ne dit qu'il sonne juste.
import { expect, test } from 'vitest';
import { STEP, World } from '../src/game/physics/world.ts';
import { bareMap, library } from './jeu-outils.ts';
import type { BodyId } from '../src/cars/physics.ts';
import type { ListenerPose } from '#revforge';

const BLOCK = 128, RATE = 48000;

/** Une conduite : plein gaz 2,6 s, pied levé 1,9 s, en boucle ; deux voix identiques, l'une mélangée, l'autre en pistes sèches. */
async function listen(body: BodyId, pops: 'off' | 'light' | 'strong', seconds: number, pose: ListenerPose, each: (o: { mix: Float32Array[]; dry: Float32Array[]; pops: { count: number; force: number }; t: number }) => void): Promise<void> {
  const lib = await library();
  const world = new World(lib, bareMap());
  const car = world.add({ body, pops });
  car.place(0, 0, 0);
  const a = lib.createSound({ sampleRate: RATE }), b = lib.createSound({ sampleRate: RATE });
  for (const s of [a, b]) s.setListenerPose({ ...pose, seconds: 0 });
  let blocks = 0;
  for (let k = 0; k < seconds / STEP; k++) {
    const t = k * STEP;
    car.controls.throttle = t % 4.5 < 2.6 ? 1 : 0;
    world.step(STEP);
    if (k % 2) continue;
    a.pushVehicle(car.vehicle);
    b.pushVehicle(car.vehicle);
    while (blocks * BLOCK < (t + 2 * STEP) * RATE) {
      blocks++;
      const mix = a.render(BLOCK), dry = b.renderSources(BLOCK);
      each({ mix, dry, pops: b.pops, t });
    }
  }
  a.destroy();
  b.destroy();
  world.destroy();
}

const CHASE: ListenerPose = { position: [-6, 0, 1.7], forward: [1, 0, -0.1] };

test('une détonation de la bibliothèque (une flamme) est un coup à l’échappement, et sans détonation réglée il n’y en a aucune', async () => {
  let total = 0, heard = 0;
  for (const [body, pops] of [['coupe', 'strong'], ['supercar', 'strong'], ['compact', 'strong'], ['city', 'off']] as const) {
    const level: number[] = [], at: number[] = [];
    let before = 0;
    await listen(body, pops, 13.4, CHASE, (o) => {
      const p = o.dry[0].reduce((sum, v) => sum + v * v, 0) / BLOCK;
      level.push(Math.sqrt(p));
      if (o.pops.count !== before) {
        before = o.pops.count;
        at.push(level.length - 1);
        expect(o.pops.force).toBeGreaterThan(0);
        expect(o.pops.force).toBeLessThan(1.5);
      }
    });
    if (pops === 'off') expect(at.length).toBe(0);
    else expect(at.length, body).toBeGreaterThan(3);
    total += at.length;
    // La crête des 30 ms qui suivent, face à la médiane des 100 ms d'avant.
    for (const k of at) {
      const past = level.slice(Math.max(0, k - 38), k).sort((x, y) => x - y);
      if (Math.max(...level.slice(k, k + 12)) > 1.3 * past[past.length >> 1]) heard++;
    }
  }
  console.log(`détonations : ${total}, dont ${heard} dépassent nettement ce qui les précède`);
  expect(heard / total).toBeGreaterThan(0.75);
});

test('le son ne sature pas et ne se tait pas ; plus loin, il est plus faible ; dans l’habitacle aussi', async () => {
  const level = async (body: BodyId, pose: ListenerPose): Promise<{ rms: number; peak: number }> => {
    let sum = 0, n = 0, peak = 0;
    await listen(body, 'off', 4, pose, (o) => {
      if (o.t < 1) return;
      for (let i = 0; i < BLOCK; i++) {
        const v = 0.5 * (o.mix[0][i] + o.mix[1][i]);
        sum += v * v;
        n++;
        peak = Math.max(peak, Math.abs(o.mix[0][i]), Math.abs(o.mix[1][i]));
      }
    });
    return { rms: Math.sqrt(sum / n), peak };
  };
  for (const body of ['compact', 'supercar'] as const) {
    const near = await level(body, CHASE), far = await level(body, { position: [-60, 0, 1.7], forward: [1, 0, 0] });
    const cabin = await level(body, { position: body === 'compact' ? [-0.48, 0.37, 1.23] : [0.125, 0.37, 0.93], forward: [1, 0, 0] });
    console.log(body, 'efficace : poursuite', near.rms.toFixed(3), 'à 60 m', far.rms.toFixed(3), 'habitacle', cabin.rms.toFixed(3), '; crête', near.peak.toFixed(2));
    expect(near.rms).toBeGreaterThan(0.02);
    expect(near.peak).toBeLessThan(1);
    expect(far.rms).toBeLessThan(near.rms);
    expect(cabin.peak).toBeLessThan(1);
  }
});

test('ce que coûte une voix', async () => {
  const lib = await library();
  const world = new World(lib, bareMap());
  const car = world.add({ body: 'supercar' });
  car.place(0, 0, 0);
  car.controls.throttle = 1;
  const s = lib.createSound({ sampleRate: RATE });
  s.setListenerPose({ ...CHASE, seconds: 0 });
  let spent = 0, blocks = 0;
  for (let k = 0; k < 240 * 4; k++) {
    world.step(STEP);
    if (k % 2) continue;
    s.pushVehicle(car.vehicle);
    while (blocks * BLOCK < (k + 2) * STEP * RATE) {
      const t0 = performance.now();
      s.render(BLOCK);
      spent += performance.now() - t0;
      blocks++;
    }
  }
  const share = spent / 1000 / ((blocks * BLOCK) / RATE);
  console.log(`une voix de V12 : ${(100 * share).toFixed(1)} % du temps réel sous node`);
  expect(share).toBeLessThan(0.6);
  s.destroy();
  world.destroy();
});
