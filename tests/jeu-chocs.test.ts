// Les chocs : le sol, les murs, les poteaux, les voitures et les objets. Jamais d'interpénétration durable, jamais d'explosion, et l'énergie
// ne croît pas.
import { expect, test } from 'vitest';
import { BODY_IDS } from '../src/cars/index.ts';
import { Body } from '../src/game/physics/body.ts';
import { boxOnBox } from '../src/game/physics/boxes.ts';
import type { CarHost } from '../src/game/physics/carHost.ts';
import { Solver } from '../src/game/physics/solver.ts';
import { STEP, World } from '../src/game/physics/world.ts';
import { createTestMap } from '../src/game/testMap.ts';
import type { Wall } from '../src/maps/types.ts';
import { bareMap, library, run, speedOf, worldWith } from './jeu-outils.ts';

/** L'énergie cinétique de la voiture entière (masse des chocs). */
function kinetic(c: CarHost): number {
  const b = c.body, w = b.angular, a = b.axes;
  let e = (0.5 * (b.velocity[0] ** 2 + b.velocity[1] ** 2 + b.velocity[2] ** 2)) / b.invMass;
  for (let i = 0; i < 3; i++) {
    const wi = a[3 * i] * w[0] + a[3 * i + 1] * w[1] + a[3 * i + 2] * w[2];
    e += (0.5 * wi * wi) / b.invInertia[i];
  }
  return e;
}

/** Jusqu'où les boules de la caisse dépassent le plan d'un mur (m). */
function beyond(c: CarHost, n: [number, number], d: number): number {
  let worst = 0;
  const b = c.body, s = c.shape;
  for (let k = 0; k < s.count; k++) {
    const [x, y, z, r] = s.balls.subarray(4 * k, 4 * k + 4);
    const wx = b.position[0] + b.axes[0] * x + b.axes[3] * y + b.axes[6] * z, wy = b.position[1] + b.axes[1] * x + b.axes[4] * y + b.axes[7] * z;
    worst = Math.max(worst, r - (n[0] * wx + n[1] * wy - d));
  }
  return worst;
}

const wallAt = (x: number, kind: Wall['kind'] = 'concrete'): Wall => ({ points: [[x, -100, 0], [x, -20, 0], [x, 20, 0], [x, 100, 0]], closed: false, height: 1.2, thickness: 0.3, kind });

for (const kmh of [10, 50, 120, 280]) {
  test(`un mur de face à ${kmh} km/h : arrêté, sans le traverser, sans énergie de trop`, async () => {
    const { world, car } = await worldWith(bareMap(undefined, { walls: [wallAt(20)] }), 'compact', 0, 0, 0, kmh / 3.6);
    const before = kinetic(car);
    let worst = 0, back = 0, most = 0, late = 0;
    run(world, 6, undefined, STEP, (t) => {
      const deep = beyond(car, [-1, 0], -(20 - 0.15));
      worst = Math.max(worst, deep);
      if (t > 5) late = Math.max(late, deep);
      back = Math.min(back, car.body.velocity[0]);
      most = Math.max(most, kinetic(car));
      expect(Number.isFinite(car.body.position[0])).toBe(true);
    });
    expect(most).toBeLessThan(before * 1.02 + 2000);
    expect(worst).toBeLessThan(0.06);
    expect(late).toBeLessThan(0.012);
    // Le rebond reste celui d'une tôle, pas d'une balle.
    expect(-back).toBeLessThan(0.28 * (kmh / 3.6) + 0.5);
    expect(speedOf(car)).toBeLessThan(3);
    world.destroy();
  });
}

test('le long d’un mur fait de pans, la voiture glisse sans accrocher', async () => {
  // Un arc de pans de 4 m, rayon 60 m, longé de l'intérieur.
  const points: [number, number, number][] = [];
  for (let k = 0; k <= 24; k++) {
    const a = -Math.PI / 2 + (k * 4) / 60;
    points.push([60 * Math.cos(a), 60 + 60 * Math.sin(a), 0]);
  }
  const { world, car } = await worldWith(bareMap(undefined, { walls: [{ points, closed: false, height: 1, thickness: 0.2, kind: 'concrete' }] }), 'coupe', 0, 1.06, 0, 25);
  let worstKick = 0, v = speedOf(car), spin = 0;
  run(world, 2, undefined, STEP, () => {
    const now = speedOf(car);
    if (v - now > 0.8) console.log('perte', (v - now).toFixed(2), 'à', car.body.position.map((x) => x.toFixed(2)).join(' '), [...Array(world.solver.count).keys()].filter((k) => world.solver.jn[k] > 50).map((k) => `${world.solver.jn[k].toFixed(0)} n ${[...world.solver.n.slice(3 * k, 3 * k + 3)].map((x) => x.toFixed(2))} p ${[...world.solver.p.slice(3 * k, 3 * k + 3)].map((x) => x.toFixed(2))}`).join(' | '));
    worstKick = Math.max(worstKick, v - now);
    v = now;
    spin = Math.max(spin, Math.abs(car.body.angular[2]));
  });
  // Les 25 m/s de départ sont perdus au frottement, peu à peu : aucun pas n'en prend plus d'un.
  expect(worstKick).toBeLessThan(1.2);
  expect(v).toBeGreaterThan(8);
  expect(spin).toBeLessThan(2.5);
  expect(car.body.axes[8]).toBeGreaterThan(0.9);
  world.destroy();
});

test('un poteau de face et de côté : pas traversé', async () => {
  for (const y of [0, 0.5, 0.85]) {
    const { world, car } = await worldWith(bareMap(undefined, { posts: [{ at: [15, y, 0], radius: 0.15, height: 4 }] }), 'city', 0, 0, 0, 22);
    let inside = 0;
    run(world, 3, undefined, STEP, () => {
      const b = car.body, dx = 15 - b.position[0], dy = y - b.position[1];
      const lx = b.axes[0] * dx + b.axes[1] * dy, ly = b.axes[3] * dx + b.axes[4] * dy;
      const box = car.shape.boxes[0];
      const px = box.h[0] - Math.abs(lx - box.c[0]), py = box.h[1] - Math.abs(ly - box.c[1]);
      inside = Math.max(inside, Math.min(px, py));
    });
    // Le centre du poteau (rayon 15 cm) n'entre pas dans la caisse, l'arrondi des coins (14 cm) à part.
    expect(inside, `y ${y}`).toBeLessThan(0.06);
    world.destroy();
  }
});

test('un saut par la rampe : la voiture vole, retombe, talonne peut-être, et repart droite', async () => {
  const map = createTestMap();
  const { world, car } = await worldWith(map, 'compact', -60, -13, 0, 24);
  let air = 0, top = 0, hard = 0;
  run(world, 5, (_t, c) => { c.controls.throttle = 0.3; }, STEP, () => {
    if (car.out.wheels.every((w) => !w.contact)) air += STEP;
    top = Math.max(top, car.body.position[2]);
    hard = Math.max(hard, car.body.impact);
  });
  expect(air).toBeGreaterThan(0.25);
  expect(top).toBeGreaterThan(2);
  expect(car.body.axes[8]).toBeGreaterThan(0.97);
  expect(speedOf(car)).toBeLessThan(40);
  expect(hard).toBeLessThan(12);
  world.destroy();
});

test('une bosse de 9 cm prise à 60 km/h : l’amortisseur l’absorbe, la caisse ne décolle pas comme un ballon', async () => {
  const bump = (x: number): number => (Math.abs(x - 25) < 0.6 ? 0.09 * (1 - ((x - 25) / 0.6) ** 2) ** 2 : 0);
  for (const body of ['city', 'coupe', 'supercar'] as const) {
    const { world, car } = await worldWith(bareMap((x) => bump(x)), body, 0, 0, 0, 60 / 3.6);
    const ride = car.body.position[2];
    let top = 0, crossings = 0, sign = 0;
    run(world, 5, undefined, STEP, (t) => {
      top = Math.max(top, car.body.position[2] - ride);
      const z = car.body.position[2] - ride;
      if (t > 2 && Math.abs(z) > 0.004 && Math.sign(z) !== sign) {
        sign = Math.sign(z);
        crossings++;
      }
    });
    expect(top, body).toBeLessThan(0.12);
    expect(crossings, `${body} rebondit`).toBeLessThan(4);
    world.destroy();
  }
});

test('retournée sur le toit, puis sur le côté : elle glisse, s’arrête, ne s’enfonce pas et ne s’agite pas', async () => {
  for (const body of BODY_IDS) {
    for (const roll of [Math.PI, Math.PI / 2, 2.2]) {
      const { world, car } = await worldWith(bareMap(), body);
      const b = car.body;
      b.position[2] = 2.2;
      b.orientation.splice(0, 4, Math.cos(roll / 2), Math.sin(roll / 2), 0, 0);
      b.velocity[0] = 18;
      b.refresh();
      let low = Infinity;
      run(world, 9, (_t, c) => { c.controls.brake = 1; });
      const still = [...b.position];
      let shake = 0;
      run(world, 1, undefined, STEP, () => {
        shake = Math.max(shake, speedOf(car));
        for (let k = 0; k < car.shape.count; k++) {
          const [x, y, z, r] = car.shape.balls.subarray(4 * k, 4 * k + 4);
          low = Math.min(low, b.position[2] + b.axes[2] * x + b.axes[5] * y + b.axes[8] * z - r);
        }
      });
      expect(low, `${body} ${roll}`).toBeGreaterThan(-0.03);
      expect(shake, `${body} ${roll}`).toBeLessThan(0.6);
      expect(Math.hypot(b.position[0] - still[0], b.position[1] - still[1])).toBeLessThan(0.3);
      world.destroy();
    }
  }
});

test('deux voitures se heurtent de face, de côté et par l’arrière : quantité de mouvement tenue, énergie décroissante, pas d’interpénétration', async () => {
  const lib = await library();
  const cases: [number, number, number, number, number, number][] = [
    // x, y, cap de la seconde ; vitesses.
    [14, 0.2, Math.PI, 20, 20, 0],
    [12, -9, Math.PI / 2, 20, 15, 0],
    [9, 0.3, 0, 30, 10, 0],
    [12, 0.9, Math.PI, 12, 12, 0],
  ];
  for (const [x, y, heading, va, vb] of cases) {
    const world = new World(lib, bareMap(undefined, { grip: 0.05 }));
    const a = world.add({ body: 'compact' }), b = world.add({ body: 'van' });
    a.place(0, 0, 0, va);
    b.place(x, y, heading, vb);
    const ma = 1 / a.body.invMass, mb = 1 / b.body.invMass;
    const p0 = ma * a.body.velocity[0] + mb * b.body.velocity[0];
    const e0 = kinetic(a) + kinetic(b);
    let most = 0, deep = 0, touched = false, dropped = 0;
    run(world, 2, undefined, STEP, () => {
      most = Math.max(most, kinetic(a) + kinetic(b));
      for (let k = 0; k < world.solver.count; k++) if (world.solver.bodyB(k) === b.body || world.solver.bodyA(k) === b.body) {
        if (world.solver.jn[k] > 100) touched = true;
        if (world.solver.bodyB(k).invMass > 0) deep = Math.max(deep, world.solver.depth[k]);
      }
      dropped = world.solver.dropped;
    });
    expect(touched).toBe(true);
    expect(most).toBeLessThan(e0 * 1.01 + 1500);
    expect(deep).toBeLessThan(0.08);
    expect(dropped).toBe(0);
    // Presque pas de prise au sol (grip 0,05) : ce qui reste de quantité de mouvement en x est celui d'avant, aux 12 % près.
    const p1 = ma * a.body.velocity[0] + mb * b.body.velocity[0];
    expect(Math.abs(p1 - p0)).toBeLessThan(0.12 * (ma * va + mb * vb));
    for (const c of [a, b]) expect(Number.isFinite(c.body.position[0]) && Math.abs(c.body.position[2]) < 4).toBe(true);
    world.destroy();
  }
});

test('deux boîtes quelconques : la normale les écarte, quelle que soit leur orientation', () => {
  let seed = 7;
  const random = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const solver = new Solver();
  let found = 0;
  for (let k = 0; k < 4000; k++) {
    const a = new Body(), b = new Body();
    for (const body of [a, b]) {
      const q = [random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5];
      const l = Math.hypot(...q);
      for (let i = 0; i < 4; i++) body.orientation[i] = q[i] / l;
      body.invMass = 1;
      body.invInertia[0] = body.invInertia[1] = body.invInertia[2] = 1;
    }
    b.position[0] = (random() - 0.5) * 4;
    b.position[1] = (random() - 0.5) * 4;
    b.position[2] = (random() - 0.5) * 4;
    a.refresh();
    b.refresh();
    const box = { c: [0, 0, 0] as [number, number, number], h: [1, 0.5, 0.4] as [number, number, number], r: 0.1 };
    solver.clear();
    boxOnBox(solver, a, box, b, box, 0, 0.3, 0);
    if (solver.count === 0) continue;
    found++;
    // Écarter b de la profondeur trouvée le long de la normale : plus rien ne se touche, ou à peine.
    let deep = 0;
    for (let i = 0; i < solver.count; i++) deep = Math.max(deep, solver.depth[i]);
    const n = [solver.n[0], solver.n[1], solver.n[2]];
    for (let i = 0; i < 3; i++) b.position[i] -= n[i] * (deep + 0.002);
    b.refresh();
    solver.clear();
    boxOnBox(solver, a, box, b, box, 0, 0.3, 0);
    for (let i = 0; i < solver.count; i++) expect(solver.depth[i], `tirage ${k}`).toBeLessThan(0.06);
  }
  expect(found).toBeGreaterThan(500);
});

test('cônes et fûts : renversés, ils se posent et s’endorment ; la voiture passe', async () => {
  const props = [0, 1, 2, 3].map((k) => ({ pose: { position: [12 + 4 * k, 0.3 * (k - 1), 0] as [number, number, number], heading: 0 }, kind: (['cone', 'barrel', 'tyre', 'board'] as const)[k] }));
  const { world, car } = await worldWith(bareMap(undefined, { props }), 'compact', 0, 0, 0, 20);
  run(world, 0.2);
  expect(world.props.awake.length).toBe(0);
  let fastest = 0, low = 0;
  run(world, 12, (t, c) => { c.controls.brake = t > 2.5 ? 1 : 0; }, STEP, () => {
    for (const p of world.props.list) {
      fastest = Math.max(fastest, Math.hypot(...(p.body.velocity as [number, number, number])));
      low = Math.min(low, p.body.position[2]);
    }
  });
  expect(car.body.position[0]).toBeGreaterThan(40);
  expect(world.props.list.some((p) => Math.hypot(p.body.position[0] - p.home[0], p.body.position[1] - p.home[1]) > 3)).toBe(true);
  expect(fastest).toBeLessThan(45);
  expect(low).toBeGreaterThan(-0.05);
  expect(world.props.awake.map((p) => [p.shape.mass, ...p.body.velocity, ...p.body.angular]), 'tout dort').toEqual([]);
  world.destroy();
});

test('rien ne s’alloue, ou presque, pendant un pas', async () => {
  if (!globalThis.gc) return;
  const lib = await library();
  const world = new World(lib, createTestMap());
  for (let k = 0; k < 4; k++) world.add({ body: BODY_IDS[k] }).place(-70 - 8 * k, -55, 0, 10);
  run(world, 1);
  // Le plus petit de cinq essais : ce qu'alloue un pas, sans ce que le moteur JavaScript fait à côté.
  let each = Infinity;
  for (let t = 0; t < 5; t++) {
    globalThis.gc!();
    const before = process.memoryUsage().heapUsed;
    const n = 200;
    for (let k = 0; k < n; k++) world.step(STEP);
    const used = process.memoryUsage().heapUsed - before;
    if (used > 0) each = Math.min(each, used / n / 4);
  }
  console.log(`octets alloués par pas et par voiture : ${each.toFixed(0)}`);
  // Rien n'est gardé ni construit par le jeu : ce sont les petits vecteurs que rend l'enveloppe JavaScript de la bibliothèque (1,9 ko) et les
  // nombres à virgule passés au sol de la carte, une centaine d'appels. Huit voitures en font moins de 25 Mo par seconde, dans le worker.
  expect(each).toBeLessThan(14000);
  world.destroy();
});

test('posée dans un mur, la voiture en sort sans être lancée', async () => {
  for (const [heading, x] of [[0, 18.2], [0.6, 18.2], [Math.PI / 2, 19.15]]) {
    const { world, car } = await worldWith(bareMap(undefined, { walls: [wallAt(20)] }), 'coupe', x, 0, heading);
    expect(beyond(car, [-1, 0], -(20 - 0.15))).toBeGreaterThan(0.05);
    let fastest = 0;
    run(world, 2, undefined, STEP, () => {
      fastest = Math.max(fastest, speedOf(car));
    });
    expect(beyond(car, [-1, 0], -(20 - 0.15)), `cap ${heading}`).toBeLessThan(0.012);
    expect(fastest, `cap ${heading}`).toBeLessThan(0.6);
    world.destroy();
  }
});
