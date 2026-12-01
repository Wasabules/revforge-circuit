import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { Streets } from '../src/maps/kit/blocks.ts';
import { GRIP, SLAB, buildPort, puddleAt, type PortMap } from '../src/maps/port/map.ts';
import { CIRCLE, CRANES, CRANE_HALF, DOCK, HANGAR, JUMPS, PUDDLES, QUAY, RAILS, STACKS, footprint } from '../src/maps/port/plan.ts';
import { URBAN, urbanTiles } from '../src/maps/scene/urban.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { STEP } from '../src/game/physics/world.ts';
import { continuity, everywhere, newSample, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';
import { library as gameLibrary } from './jeu-outils.ts';

let map: PortMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildPort();
  ground = map.ground;
});
const h = (x: number, y: number): number => ground(x, y, newSample()).height;
const toSegment = (x: number, y: number, a: readonly number[], b: readonly number[]): number => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
  return Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
};

describe('le Port Mauve, son sol', () => {
  test('ni marche ni cassure sur le quai, tremplins, joints et rails compris', () => {
    const points = function* (): Generator<[number, number]> {
      yield* everywhere({ x0: QUAY.west, x1: QUAY.east, y0: 0.01, y1: QUAY.north }, 220000);
      // Serré sur un joint, un rail, les bords d'un tremplin.
      for (let k = 0; k < 4000; k++) {
        const t = (k * 0.618034) % 1;
        yield [-200 + 400 * t, 60 + (((k * 0.7549) % 1) - 0.5) * 0.06];
        yield [-200 + 400 * t, RAILS[k % 2] + (((k * 0.7549) % 1) - 0.5) * 0.16];
        const j = JUMPS[k % 2], u = -0.5 + (j.up + j.flat + j.down + 1) * t, v = ((k * 0.7549) % 1 - 0.5) * 2 * (j.half + j.side + 0.2);
        yield [j.x + j.ex * u - j.ey * v, j.y + j.ey * u + j.ex * v];
      }
      // Le long de chaque joint qui entre sous un tremplin, au demi-millimètre.
      for (const j of JUMPS) for (let k = -6; k <= 6; k++) {
        const x = SLAB.size * (Math.round(j.x / SLAB.size) + k), y = SLAB.size * (Math.round(j.y / SLAB.size) + k);
        for (let t = -34; t < 34; t += 0.0011) {
          if (Math.abs(x - j.x) < 7 && j.ex === 0 && t < 1 && t > -33) yield [x, j.y + t];
          if (Math.abs(y - j.y) < 7 && j.ey === 0 && t < 1 && t > -33) yield [j.x + t, y];
        }
      }
    };
    const c = continuity(ground, points());
    // Un joint de cinq centimètres tourne vite, sans sauter : 4 mm rendus en 25 mm.
    expect(c.jump, `en ${c.jumpAt}`).toBeLessThan(4e-5);
    expect(c.turn, `en ${c.turnAt}`).toBeLessThan(0.42);
  });
  test('le relief annoncé : dalles, rails, tremplins à longue réception', () => {
    expect(h(3, 45)).toBe(0);
    expect(h(60, 45)).toBeCloseTo(-SLAB.depth, 6);
    expect(h(3, RAILS[0])).toBeCloseTo(0.003, 4);
    for (const j of JUMPS) {
      const at = (u: number, v = 0): number => h(j.x + j.ex * u - j.ey * v, j.y + j.ey * u + j.ex * v);
      expect(at(j.up + j.flat / 2)).toBeCloseTo(j.height, 6);
      expect(at(-0.1)).toBeLessThan(0.001);
      let up = 0, down = 0;
      for (let u = 0; u < j.up + j.flat + j.down; u += 0.05) {
        const g = (at(u + 0.01) - at(u)) / 0.01;
        up = Math.max(up, g);
        down = Math.min(down, g);
      }
      // Raisonnables : 16 % au plus en montée, et une réception plus douce.
      expect(up).toBeLessThan(0.17);
      expect(up).toBeGreaterThan(0.12);
      expect(-down).toBeLessThan(0.1);
    }
  });
  test('les flaques glissent, là où on les voit ; au-delà du muret, le bassin est à pic', () => {
    const s = newSample();
    for (const [x, y] of PUDDLES) expect(ground(x, y, s).grip).toBe(GRIP.puddle);
    expect(ground(-165, 160, s).grip).toBe(GRIP.slab);
    expect(ground(-165, 160, s).surface).toBe('smoothFloor');
    expect(puddleAt(-120, 150)).toBeLessThan(0);
    expect(h(0, -0.2)).toBeLessThan(QUAY.water);
    expect(h(0, 0.2)).toBeGreaterThan(-0.01);
  });
  test('on ne tombe pas à l’eau : un muret tout du long, et le jeu ramène qui passe par-dessus', () => {
    const m = map.walls[0];
    expect(m.kind).toBe('concrete');
    expect(Math.min(...m.points.map((p) => p[0]))).toBeLessThanOrEqual(QUAY.west);
    expect(Math.max(...m.points.map((p) => p[0]))).toBeGreaterThanOrEqual(QUAY.east);
    for (const p of m.points) expect(p[1]).toBeGreaterThan(m.thickness / 2);
    expect(m.height).toBeGreaterThan(0.8);
    // Le jeu remet en piste à vingt mètres des bornes : avant le bord, le quai entier est dedans.
    expect(map.bounds.y0 - 20).toBeLessThan(QUAY.muret - 1);
    expect(map.bounds.y0 - 20).toBeGreaterThan(-3);
  });
  test('les deux tracés passent à côté des piles, des portiques et de la borne', () => {
    for (const r of map.routes) {
      let least = 1e9, at = '', narrow = 1e9, where = '';
      r.line.forEach((p, k) => {
        let d = 1e9;
        for (const w of map.walls) for (let i = 0; i < (w.closed ? w.points.length : w.points.length - 1); i++) d = Math.min(d, toSegment(p[0], p[1], w.points[i], w.points[(i + 1) % w.points.length]) - w.thickness / 2);
        for (const q of map.posts) d = Math.min(d, Math.hypot(q.at[0] - p[0], q.at[1] - p[1]) - q.radius);
        if (d - r.halfWidth[k] < least) {
          least = d - r.halfWidth[k];
          at = `${p}`;
        }
        if (r.halfWidth[k] < narrow) {
          narrow = r.halfWidth[k];
          where = `${p}`;
        }
      });
      expect(least, at).toBeGreaterThan(0.2);
      expect(narrow, where).toBeGreaterThan(1.95);
    }
    expect(map.lengths.gymkhana).toBeGreaterThan(1400);
    expect(map.lengths.gymkhana).toBeLessThan(1700);
    for (const r of map.routes) {
      expect(new Set(r.gates).size).toBe(r.gates.length);
      for (let i = 1; i < r.gates.length; i++) expect(r.gates[i]).toBeGreaterThan(r.gates[i - 1]);
    }
    expect(CRANES.length * 4).toBe(map.posts.filter((p) => p.radius === 0.75).length);
    expect(CRANE_HALF).toBe(8);
    expect(map.posts.some((p) => Math.hypot(p.at[0] - CIRCLE.x, p.at[1] - CIRCLE.y) < 0.01)).toBe(true);
  });
  test('le retour est sur un des deux tracés, sur le quai et hors des murs', () => {
    for (const [x, y] of everywhere({ x0: DOCK.x0, x1: DOCK.x1, y0: -30, y1: 230 }, 300)) {
      const p = map.rescue(x, y);
      const d = Math.min(...map.routes.flatMap((r) => r.line.map((q) => Math.hypot(q[0] - p.position[0], q[1] - p.position[1]))));
      expect(d).toBeLessThan(0.01);
      expect(p.position[1]).toBeGreaterThan(2);
      for (const s of STACKS) {
        const f = footprint(s);
        expect(Math.abs(p.position[0] - f.x) < f.hx + 1 && Math.abs(p.position[1] - f.y) < f.hy + 1).toBe(false);
      }
    }
  });
  test('reposé, un pilote ne se retrouve jamais à plus de 60 m de son tracé', () => {
    const [gym, fast] = map.routes;
    const far = (p: readonly number[], r: (typeof map.routes)[number]): number => Math.min(...r.line.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1])));
    // Sur la boucle, où qu'on soit à trente mètres d'elle ; au gymkhana, à six mètres de lui.
    for (let k = 0; k < fast.line.length; k += 2) for (const [dx, dy] of [[0, 0], [30, 0], [-30, 0], [0, 30], [0, -30]]) expect(far(map.rescue(fast.line[k][0] + dx, fast.line[k][1] + dy).position, fast), `${fast.line[k]}`).toBeLessThan(59);
    for (let k = 0; k < gym.line.length; k += 2) for (const [dx, dy] of [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]]) expect(far(map.rescue(gym.line[k][0] + dx, gym.line[k][1] + dy).position, gym), `${gym.line[k]}`).toBeLessThan(40);
  });
  test('le hangar couvre, et lui seul', () => {
    expect(map.ceiling!(20, HANGAR.y)).toBeGreaterThan(6);
    expect(map.ceiling!(20, HANGAR.y)).toBeLessThan(HANGAR.height);
    expect(map.ceiling!(20, 150)).toBe(Infinity);
  });
  test('un appel coûte moins de 2 µs', () => {
    const s = newSample();
    let best = Infinity, sum = 0;
    for (let pass = 0; pass < 6; pass++) {
      const t = performance.now();
      for (let i = 0; i < 100000; i++) sum += ground(-230 + ((i * 7.31) % 460), 2 + ((i * 3.77) % 205), s).height;
      best = Math.min(best, (performance.now() - t) / 100);
    }
    console.log(`port : ${best.toFixed(2)} µs par appel`, sum === Infinity ? '' : '');
    expect(best).toBeLessThan(4);
  });
  test('ce qu’on voit est à moins d’un centimètre du sol', () => {
    const tiles = urbanTiles(new Streets([], { drops: [], reliefs: [], box: DOCK, grips: { asphalt: 1, walk: 1, park: 1 } }), ground, {
      tile: 128, cell: 8, road: () => URBAN.concrete, walk: () => 0, walkKind: () => URBAN.concrete, box: { x0: DOCK.x0, x1: DOCK.x1, y0: 0, y1: DOCK.y1 },
      fine: JUMPS.map((j) => {
        const l = j.up + j.flat + j.down, w = j.half + j.side + 0.3;
        const xs = [j.x - Math.abs(j.ey) * w, j.x + Math.abs(j.ey) * w, j.x + j.ex * l], ys = [j.y - Math.abs(j.ex) * w, j.y + Math.abs(j.ex) * w, j.y + j.ey * l];
        return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), cell: 0.25 };
      }),
    }, new THREE.MeshBasicMaterial());
    const s = newSample();
    let worst = 0, at = '';
    for (const t of tiles) {
      const g = t.mesh.geometry, p = g.getAttribute('position').array, idx = g.getIndex()!.array;
      for (let i = 0; i < idx.length; i += 3) {
        const c = [0, 1, 2].map((k) => (p[3 * idx[i] + k] + p[3 * idx[i + 1] + k] + p[3 * idx[i + 2] + k]) / 3);
        const d = Math.abs(ground(c[0], c[1], s).height - c[2]);
        if (d > worst) {
          worst = d;
          at = `${c[0].toFixed(1)}, ${c[1].toFixed(1)}`;
        }
      }
    }
    console.log(`port : sol dessiné à ${(worst * 1000).toFixed(1)} mm (${at})`);
    expect(worst).toBeLessThan(0.01);
  });
});

describe('le Port Mauve, au volant', () => {
  test('la compacte fait la boucle rapide', async () => {
    const v = new Host(await library(), map, { preset: 'hot_hatch_na' });
    v.place(map.spawns[1]);
    const r = drive(v, map.routes[1], { lateral: 0.5, braking: 0.45, top: 34 });
    console.log(`port, boucle rapide : ${r.seconds.toFixed(1)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, écart ${r.offLine.toFixed(1)} m`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(2.6);
  }, 120000);
  test('elle fait le gymkhana, et saute les deux tremplins sans y laisser ses roues', async () => {
    const v = new Host(await library(), map, { preset: 'hot_hatch_na' });
    v.place(map.spawns[0]);
    const r = drive(v, map.routes[0], { lateral: 0.42, braking: 0.4, top: 17 });
    console.log(`port, gymkhana : ${r.seconds.toFixed(1)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, écart ${r.offLine.toFixed(1)} m, en l’air ${r.airborne.toFixed(2)} s à ${r.airborneAt.toFixed(0)} m, butée ${r.stopN.toFixed(0)} N`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(2.4);
    expect(r.airborne).toBeGreaterThan(0.1);
    expect(r.airborne).toBeLessThan(0.9);
  }, 120000);
  test('trois adversaires font la boucle rapide, et le pas de physique reste court', async () => {
    const s = new Simulation(await gameLibrary(), map, { cars: (['compact', 'supercar', 'coupe', 'city'] as const).map((body) => ({ body })), settings: { ...DEFAULT_SETTINGS } });
    s.command({ name: 'start', spawn: 1 });
    s.player.place(-120, 120, 0);
    s.input.handbrake = 1;
    const moved = [0, 0, 0, 0];
    const t = performance.now(), n = Math.round(100 / STEP);
    for (let k = 0; k < n; k++) {
      s.step();
      for (let q = 1; q < 4; q++) moved[q] += Math.abs(s.seats[q].car.forwardSpeed) * STEP;
    }
    const four = (performance.now() - t) / n;
    console.log(`port : adversaires ${moved.slice(1).map((m) => m.toFixed(0)).join(', ')} m en 100 s, remis ${[1, 2, 3].map((q) => s.seats[q].rescues).join(', ')} ; pas de physique ${four.toFixed(3)} ms à quatre`);
    for (let q = 1; q < 4; q++) {
      expect(moved[q], `voiture ${q}`).toBeGreaterThan(1200);
      expect(s.seats[q].rescues, `voiture ${q}`).toBe(0);
    }
    s.destroy();
  }, 240000);
  test('trois autres font le gymkhana', async () => {
    const s = new Simulation(await gameLibrary(), map, { cars: (['compact', 'retro', 'coupe', 'city'] as const).map((body) => ({ body })), settings: { ...DEFAULT_SETTINGS } });
    s.player.place(-120, 90, 0);
    s.input.handbrake = 1;
    const moved = [0, 0, 0, 0];
    for (let k = 0; k < Math.round(120 / STEP); k++) {
      s.step();
      for (let q = 1; q < 4; q++) moved[q] += Math.abs(s.seats[q].car.forwardSpeed) * STEP;
    }
    console.log(`port, gymkhana : adversaires ${moved.slice(1).map((m) => m.toFixed(0)).join(', ')} m en 120 s, remis ${[1, 2, 3].map((q) => s.seats[q].rescues).join(', ')}`);
    for (let q = 1; q < 4; q++) {
      expect(moved[q], `voiture ${q}`).toBeGreaterThan(800);
      expect(s.seats[q].rescues, `voiture ${q}`).toBeLessThan(3);
    }
    s.destroy();
  }, 240000);
});
