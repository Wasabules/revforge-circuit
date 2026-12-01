// Le son, sans l'entendre : ce qu'il coûte, qu'il ne sature pas, que le niveau suit la distance et l'habitacle, et que la détection des détonations
// (pour les flammes) retrouve celles des pistes sèches de l'échappement. Rien de cela ne dit qu'il sonne juste.
import { expect, test } from 'vitest';
import { PopDetector } from '../src/game/audio/extend.js';
import { STEP, World } from '../src/game/physics/world.ts';
import { bareMap, library } from './jeu-outils.ts';
import type { BodyId } from '../src/cars/physics.ts';
import type { ListenerPose } from '#revforge';

const BLOCK = 128, RATE = 48000;

/** Une conduite : plein gaz 2,6 s, pied levé 1,9 s, en boucle ; deux voix identiques, l'une mélangée, l'autre en pistes sèches. */
async function listen(body: BodyId, pops: 'off' | 'light' | 'strong', seconds: number, pose: ListenerPose, each: (o: { mix: Float32Array[]; dry: Float32Array[]; lift: boolean; t: number }) => void): Promise<void> {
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
    const state = car.vehicle.carState();
    const lift = state.throttle < 0.04 && state.rpm > 1700;
    while (blocks * BLOCK < (t + 2 * STEP) * RATE) {
      blocks++;
      const mix = a.render(BLOCK), dry = b.renderSources(BLOCK);
      each({ mix, dry, lift, t });
    }
  }
  a.destroy();
  b.destroy();
  world.destroy();
}

const CHASE: ListenerPose = { position: [-6, 0, 1.7], forward: [1, 0, -0.1] };

test('les détonations détectées dans le son rendu sont celles de la piste sèche de l’échappement', async () => {
  let total = 0, found = 0, wrong = 0;
  for (const [body, pops] of [['coupe', 'strong'], ['supercar', 'strong'], ['compact', 'strong']] as const) {
    const inMix = new PopDetector(), inDry = new PopDetector();
    const mix: number[] = [], dry: number[] = [];
    let k = 0;
    await listen(body, pops, 13.4, CHASE, (o) => {
      inMix.lift = inDry.lift = o.lift;
      if (inMix.block(o.mix[0], o.mix[1], BLOCK) > 0) mix.push(k);
      if (inDry.block(o.dry[0], o.dry[1], BLOCK) > 0) dry.push(k);
      k++;
    });
    total += dry.length;
    // À 50 ms près : l'écoute est à 4 m, et les deux seuils ne tombent pas au même bloc.
    found += dry.filter((d) => mix.some((m) => Math.abs(m - d) < 19)).length;
    wrong += mix.filter((m) => !dry.some((d) => Math.abs(m - d) < 19)).length;
  }
  console.log(`détonations : ${total} dans l'échappement, ${found} retrouvées, ${wrong} de trop`);
  expect(total).toBeGreaterThan(10);
  expect(found / total).toBeGreaterThan(0.75);
  expect(wrong).toBeLessThan(0.25 * total);
});

test('sans détonation réglée, aucune flamme', async () => {
  const d = new PopDetector();
  let hits = 0;
  await listen('city', 'off', 9, CHASE, (o) => {
    d.lift = o.lift;
    if (d.block(o.mix[0], o.mix[1], BLOCK) > 0) hits++;
  });
  expect(hits).toBe(0);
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
