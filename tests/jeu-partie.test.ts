// Une partie entière, sans navigateur : le joueur, les adversaires, le chronomètre, l'instantané, le retour sur la piste.
import { expect, test } from 'vitest';
import { Chrono } from '../src/game/sim/chrono.ts';
import { racingLine } from '../src/game/sim/line.ts';
import { CAR, HEAD, SNAPSHOT_SIZE, WHEEL, carAt, wheelAt } from '../src/game/sim/protocol.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { STEP } from '../src/game/physics/world.ts';
import { createTestMap } from '../src/game/testMap.ts';
import { library } from './jeu-outils.ts';

const game = async (cars: ('compact' | 'coupe' | 'city' | 'supercar' | 'van' | 'retro')[]): Promise<Simulation> => new Simulation(await library(), createTestMap(), { cars: cars.map((body) => ({ body })), settings: { ...DEFAULT_SETTINGS } });
const steps = (s: Simulation, seconds: number, each?: (t: number) => void): void => {
  for (let k = 0; k < Math.round(seconds / STEP); k++) {
    s.step();
    each?.(k * STEP);
  }
};

test('les adversaires font des tours de la carte de secours sans en sortir', async () => {
  const s = await game(['compact', 'supercar', 'coupe', 'van']);
  const far = [0, 0, 0, 0], moved = [0, 0, 0, 0];
  const route = s.map.routes[0];
  // Le joueur se gare hors de la piste.
  s.player.place(0, 35, 0);
  s.input.handbrake = 1;
  steps(s, 60, () => {
    for (let k = 1; k < 4; k++) {
      const c = s.seats[k].car;
      moved[k] += Math.abs(c.forwardSpeed) * STEP;
      let d2 = Infinity;
      for (let q = 0; q < route.line.length; q += 2) d2 = Math.min(d2, (route.line[q][0] - c.body.position[0]) ** 2 + (route.line[q][1] - c.body.position[1]) ** 2);
      far[k] = Math.max(far[k], Math.sqrt(d2));
    }
  });
  for (let k = 1; k < 4; k++) {
    expect(moved[k], `voiture ${k}`).toBeGreaterThan(780);
    expect(far[k], `voiture ${k}`).toBeLessThan(8);
    expect(s.seats[k].rescues).toBe(0);
  }
  s.destroy();
});

test('au clavier : accélérer, freiner, la marche arrière en gardant le frein, et repartir', async () => {
  const s = await game(['compact']);
  s.input.throttle = 1;
  steps(s, 4);
  expect(s.player.forwardSpeed).toBeGreaterThan(8);
  Object.assign(s.input, { throttle: 0, brake: 1 });
  steps(s, 3);
  let back = 0;
  steps(s, 3, () => { back = Math.min(back, s.player.forwardSpeed); });
  expect(back).toBeLessThan(-1.5);
  Object.assign(s.input, { throttle: 1, brake: 0 });
  steps(s, 5);
  expect(s.player.forwardSpeed).toBeGreaterThan(4);
  s.destroy();
});

test('retournée, elle est reposée sur le tracé ; hors de la carte aussi', async () => {
  const s = await game(['city']);
  const b = s.player.body;
  b.position[2] = 1.6;
  b.orientation.splice(0, 4, 0, 1, 0, 0);
  b.refresh();
  steps(s, 8);
  expect(s.seats[0].rescues).toBe(1);
  expect(b.axes[8]).toBeGreaterThan(0.99);
  b.position[0] = 5000;
  steps(s, 0.5);
  expect(s.seats[0].rescues).toBe(2);
  expect(Math.abs(b.position[0])).toBeLessThan(300);
  // Même un état qui n'en est plus un se relève.
  b.velocity[1] = NaN;
  steps(s, 0.5);
  expect(Number.isFinite(b.position[0] + b.velocity[1])).toBe(true);
  s.destroy();
});

test('un pilote automatique perdu revient sur son tracé, une fois, même si le retour de la carte en vise un autre', async () => {
  const map = createTestMap();
  // Un second tracé, à l'écart : l'anneau, décalé de 300 m ; le retour de la carte ne connaît que le premier.
  const far = { ...map.routes[0], line: map.routes[0].line.map(([x, y, z]): [number, number, number] => [x + 300, y, z]) };
  const s = new Simulation(await library(), { ...map, bounds: { ...map.bounds, x1: map.bounds.x1 + 600 }, routes: [map.routes[0], far] }, { cars: [{ body: 'compact' }], settings: { ...DEFAULT_SETTINGS } });
  s.route = 1;
  s.command({ name: 'auto', on: true });
  steps(s, 2);
  expect(s.seats[0].rescues).toBe(1);
  const [x, y] = s.player.body.position;
  expect(Math.min(...far.line.map((p) => Math.hypot(p[0] - x, p[1] - y)))).toBeLessThan(6);
  s.destroy();
});

test('le chronomètre : départ, portes dans l’ordre, tour, écart au meilleur', () => {
  const route = createTestMap().routes[0];
  const c = new Chrono(route, null);
  const n = route.line.length;
  let t = 0;
  const lap = (speed: number): void => {
    const start = route.gates[0] - 4;
    for (let k = 0; k <= n + 8; k++) {
      const a = route.line[(start + k) % n], b = route.line[(start + k + 1) % n];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const m = Math.max(2, Math.round(l / (speed * STEP)));
      for (let i = 0; i < m; i++) {
        t += STEP;
        c.step(a[0] + ((b[0] - a[0]) * i) / m, a[1] + ((b[1] - a[1]) * i) / m, ((b[0] - a[0]) / l) * speed, ((b[1] - a[1]) / l) * speed, t, STEP);
      }
    }
  };
  c.reset(route.line[route.gates[0] - 4][0], route.line[route.gates[0] - 4][1]);
  lap(20);
  expect(c.laps).toBe(1);
  const first = c.last;
  expect(first).toBeGreaterThan(0.9 * ((n * 3) / 20));
  expect(c.best?.gates.length).toBe(route.gates.length);
  c.reset(route.line[route.gates[0] - 4][0], route.line[route.gates[0] - 4][1]);
  lap(25);
  expect(c.last).toBeLessThan(first);
  expect(c.sectorDelta).toBeLessThan(-1);
  // Une remise en place de l'autre côté de la ligne n'est pas un passage.
  const laps = c.laps;
  c.jump(route.line[(route.gates[0] + n - 2) % n][0], route.line[(route.gates[0] + n - 2) % n][1]);
  c.step(route.line[route.gates[0] + 2][0], route.line[route.gates[0] + 2][1], 1, 0, (t += STEP), STEP);
  expect(c.laps).toBe(laps);
});

test('la trajectoire reste dans la piste et ralentit aux virages', () => {
  const map = createTestMap();
  const l = racingLine(map, map.routes[0]);
  let slow = Infinity, fast = 0;
  for (let k = 0; k < l.n; k++) {
    const p = map.routes[0].line[k];
    expect(Math.hypot(l.x[k] - p[0], l.y[k] - p[1])).toBeLessThan(6);
    slow = Math.min(slow, l.speed[k]);
    fast = Math.max(fast, l.speed[k]);
  }
  expect(slow).toBeGreaterThan(14);
  expect(slow).toBeLessThan(26);
  expect(fast).toBeGreaterThan(34);
});

test('l’instantané dit la voiture : pose, régime, roues', async () => {
  const s = await game(['compact', 'city']);
  s.input.throttle = 1;
  steps(s, 3);
  const a = s.snapshot();
  expect(a.length).toBe(SNAPSHOT_SIZE);
  expect(a[HEAD.cars]).toBe(2);
  const o = carAt(0);
  for (let i = 0; i < 3; i++) expect(a[o + i]).toBe(s.player.body.position[i]);
  expect(a[o + CAR.rpm]).toBeGreaterThan(1000);
  expect(a[o + CAR.gear]).toBeGreaterThan(0);
  const loads = [0, 1, 2, 3].map((i) => a[wheelAt(0, i) + WHEEL.load]);
  expect(loads.reduce((x, y) => x + y, 0) / (s.player.vehicle.mount.massKg * 9.81)).toBeCloseTo(1, 1);
  expect(a[wheelAt(0, 0) + WHEEL.omega]).toBeGreaterThan(5);
  s.destroy();
});

test('arrêtée net par un mur, pied au plancher : le moteur ne cale pas, et l’on repart en arrière', async () => {
  for (const body of ['supercar', 'van', 'retro', 'city'] as const) {
    const map = createTestMap();
    map.walls.length = 0;
    map.walls.push({ points: [[60, -100, 0], [60, 100, 0]], closed: false, height: 1, thickness: 0.3, kind: 'concrete' });
    const s = new Simulation(await library(), map, { cars: [{ body }], settings: { ...DEFAULT_SETTINGS } });
    s.player.place(20, -55, 0, 15);
    s.input.throttle = 1;
    for (let k = 0; k < 100; k++) {
      if (k === 60) s.input.throttle = 0;
      steps(s, 0.1);
      expect(s.player.vehicle.carState().stalled, `${body}, ${k}`).toBe(false);
    }
    expect(s.player.vehicle.carState().running, body).toBe(true);
    Object.assign(s.input, { throttle: 0, brake: 1 });
    steps(s, 4);
    expect(s.player.forwardSpeed, body).toBeLessThan(-1);
    s.destroy();
  }
});
