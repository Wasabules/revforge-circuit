// Une voix du tunnel : sa voiture roule ici, au temps réel, et l'état de son moteur va droit à son worklet. Un worker par voix : construire la voiture qui
// arrive ne fige pas celle qui s'en va.
import { Revforge, type Terrain } from '#revforge';
import type { CarSetup } from '../physics/carHost.ts';
import { STEP } from '../physics/world.ts';
import { Rolling } from './rolling.ts';

export type ToRolling =
  | { type: 'init'; module: WebAssembly.Module; port: MessagePort }
  /** `at` : l'instant où elle est entrée à l'écran (ms, `epoch`) : sa construction prend un moment, et l'image ne l'attend pas. */
  | { type: 'roll'; id: number; setup: CarSetup; from?: number; at: number; still: boolean }
  | { type: 'away' }
  | { type: 'surge'; on: boolean }
  | { type: 'pause'; paused: boolean };
/** Elle roule, son état part au worklet ; ou elle n'a pas pu être construite. */
export type FromRolling = { id: number; error?: string };

let library: Revforge | null = null, terrain: Terrain | null = null, port: MessagePort | null = null;
let car: Rolling | null = null, next: Extract<ToRolling, { type: 'roll' }> | null = null, left = false;
let generation = -1, paused = false, last = 0, due = 0, count = 0, looping = false;

function frame(): void {
  const { vehicle } = car!;
  if (vehicle.generation !== generation) {
    generation = vehicle.generation;
    const setup = vehicle.soundSetup();
    port!.postMessage({ type: 'setup', bytes: setup.buffer }, [setup.buffer as ArrayBuffer]);
  }
  const state = vehicle.soundFrame();
  port!.postMessage({ type: 'frame', bytes: state.buffer }, [state.buffer as ArrayBuffer]);
}

function build(r: NonNullable<typeof next>): void {
  next = null;
  try {
    const made = new Rolling(library!, terrain ??= library!.createFlatTerrain(), r.setup, { from: r.from, age: (performance.timeOrigin + performance.now() - r.at) / 1000, still: r.still });
    car?.destroy();
    car = made;
    if (left) car.away();
    generation = -1;
    frame();
    postMessage({ id: r.id } satisfies FromRolling);
  } catch (error) {
    postMessage({ id: r.id, error: error instanceof Error ? error.message : String(error) } satisfies FromRolling);
  }
  last = performance.now();
  due = 0;
}

function loop(): void {
  looping = false;
  // La dernière demandée seule : on a pu en passer trois pendant que celle d'avant se construisait.
  if (next) build(next);
  const now = performance.now();
  if (car && !paused) {
    due = Math.min(due + (now - last) / 1000, 0.12);
    for (; due >= STEP; due -= STEP) {
      car.step(STEP);
      if (++count % 2 === 0) frame();
    }
  }
  last = now;
  turn();
}
function turn(): void {
  if (looping || (!next && (!car || paused))) return;
  looping = true;
  setTimeout(loop, 3);
}

onmessage = ({ data: m }: MessageEvent<ToRolling>) => {
  if (m.type === 'init') {
    library = new Revforge(m.module);
    port = m.port;
  } else if (m.type === 'roll') {
    next = m;
    left = false;
  } else if (m.type === 'surge') car?.surge(m.on);
  else if (m.type === 'away') {
    left = true;
    car?.away();
  } else {
    paused = m.paused;
    last = performance.now();
  }
  turn();
};
