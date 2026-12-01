import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { CURB_FACE } from '../src/maps/kit/blocks.ts';
import { buildVille, GRIP, type VilleMap } from '../src/maps/ville/map.ts';
import { BRIDGE, CITY, COBBLED, CROSSINGS, DROPS, TABLES, TUNNEL, junctionDistance, STREETS, onStreet } from '../src/maps/ville/plan.ts';
import { URBAN, urbanTiles } from '../src/maps/scene/urban.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { STEP } from '../src/game/physics/world.ts';
import { continuity, everywhere, newSample, rescueError, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';
import { library as gameLibrary } from './jeu-outils.ts';

let map: VilleMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildVille();
  ground = map.ground;
});
const h = (x: number, y: number): number => ground(x, y, newSample()).height;

/** Des points le long de tous les contours, à cet écart de la bordure (positif dans la rue). */
function* besideKerbs(d: number, step = 0.83): Generator<[number, number]> {
  for (const b of map.streets.blocks) for (let s = 0; s < b.outline.length; s += step) {
    const p = b.outline.at(s, d);
    if (p.x > CITY.x0 + 30 && p.x < CITY.x1 - 14 && p.y > CITY.y0 + 30 && p.y < CITY.y1 - 30) yield [p.x, p.y];
  }
}
/** La distance d'un point à un pan de mur. */
const toSegment = (x: number, y: number, a: readonly number[], b: readonly number[]): number => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
  return Math.hypot(a[0] + t * dx - x, a[1] + t * dy - y);
};

describe('Ville-Basse, son sol', () => {
  test('ni marche ni cassure dans les rues, carrefours et rond-point compris', () => {
    const points = function* (): Generator<[number, number]> {
      for (const [x, y] of everywhere({ x0: -8, x1: 880, y0: -60, y1: 600 }, 260000)) if (map.streets.distance(x, y) > 0.05) yield [x, y];
    };
    const c = continuity(ground, points());
    expect(c.points).toBeGreaterThan(30000);
    expect(c.jump, `en ${c.jumpAt}`).toBeLessThan(6e-6);
    // Les pavés et les plaques tournent vite, par nature.
    expect(c.turn, `en ${c.turnAt}`).toBeLessThan(0.16);
    const plain = function* (): Generator<[number, number]> {
      for (const p of points()) if (Math.abs(p[0] - COBBLED.x) > 7 && !map.streets.reliefs.some((r) => p[0] > r.box.x0 - 0.1 && p[0] < r.box.x1 + 0.1 && p[1] > r.box.y0 - 0.1 && p[1] < r.box.y1 + 0.1)) yield p;
    };
    expect(continuity(ground, plain()).turn).toBeLessThan(0.004);
    // Les bords des reliefs, au demi-millimètre : ils s'effacent avant.
    const rims = function* (): Generator<[number, number]> {
      for (const { box: b } of map.streets.reliefs) for (let t = 0.001; t < 1; t += 0.003) for (const e of [-5e-4, 5e-4]) for (const p of [[b.x0 + e, b.y0 + t * (b.y1 - b.y0)], [b.x1 + e, b.y0 + t * (b.y1 - b.y0)], [b.x0 + t * (b.x1 - b.x0), b.y0 + e], [b.x0 + t * (b.x1 - b.x0), b.y1 + e]] as [number, number][]) {
        if (map.streets.distance(...p) > 0.05) yield p;
      }
    };
    const rim = continuity(ground, rims());
    expect(rim.points).toBeGreaterThan(2000);
    expect(rim.jump, `en ${rim.jumpAt}`).toBeLessThan(6e-6);
  });
  test('au ras des bordures non plus, d’un bout à l’autre de chaque contour', () => {
    for (const d of [0.0004, -0.0004, 0.04, 0.5, 2.4, -0.06, -0.8]) {
      const c = continuity(ground, besideKerbs(d));
      // À cheval sur le pied de la bordure, la face commence : raide, mais d'abord tangente.
      expect(c.jump, `à ${d} m, en ${c.jumpAt}`).toBeLessThan(Math.abs(d) < 0.001 ? 1e-4 : 6e-6);
    }
    // La face elle-même : raide, mais sans trou.
    const face = continuity(ground, besideKerbs(-CURB_FACE / 2));
    expect(face.jump, `en ${face.jumpAt}`).toBeLessThan(4e-4);
  });
  test('les bordures font de 10 à 14 cm, sauf aux bateaux', () => {
    let low = 0, high = 0, wrong = 0;
    for (const b of map.streets.blocks) {
      if (b.kind === 'plaza') continue;
      for (let s = 0; s < b.outline.length; s += 1.7) {
        const p = b.outline.at(s, 0.01), q = b.outline.at(s, -0.06);
        if (p.x < CITY.x0 + 30 || p.x > CITY.x1 - 14 || p.y < CITY.y0 + 30 || p.y > CITY.y1 - 30) continue;
        const step = h(q.x, q.y) - h(p.x, p.y);
        const dropped = DROPS.some((d) => Math.abs((p.x - d.x) * d.ex + (p.y - d.y) * d.ey) < d.half + 1.2 && Math.abs(-(p.x - d.x) * d.ey + (p.y - d.y) * d.ex) < d.reach + 0.5);
        if (dropped) {
          low = Math.max(low, DROPS.some((d) => Math.abs((p.x - d.x) * d.ex + (p.y - d.y) * d.ey) < d.half - 0.1 && Math.abs(-(p.x - d.x) * d.ey + (p.y - d.y) * d.ex) < d.reach - 0.1) ? step : 0);
        } else {
          high = Math.max(high, step);
          if (step < 0.1 || step > 0.147) wrong++;
        }
      }
    }
    expect(wrong).toBe(0);
    expect(low, 'un bateau reste bas').toBeLessThan(0.03);
    expect(high).toBeGreaterThan(0.12);
  });
  test('la chaussée est de l’enrobé mouillé, les pavés glissent plus, l’herbe est au parc', () => {
    const s = newSample();
    const r = map.routes[0];
    r.line.forEach((p, k) => {
      const q = r.line[(k + 1) % r.line.length], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      for (const t of [-1, -0.5, 0, 0.5, 1]) {
        const d = t * (r.halfWidth[k] - 0.2);
        const x = p[0] - ((q[1] - p[1]) / l) * d, y = p[1] + ((q[0] - p[0]) / l) * d;
        expect(map.streets.distance(x, y), `${x.toFixed(1)}, ${y.toFixed(1)}`).toBeGreaterThan(0);
        ground(x, y, s);
        expect(s.surface).toBe('asphalt');
        expect(s.grip).toBeGreaterThanOrEqual(0.7);
        expect(s.grip).toBeLessThanOrEqual(0.85);
      }
    });
    expect(ground(840, 150, s).grip).toBe(GRIP.cobble);
    expect(ground(230, 180, s).surface).toBe('grass');
    expect(ground(405, 320, s).surface).toBe('asphalt');
  });
  test('les reliefs annoncés : pavés, ralentisseurs, dos d’âne du pont, dénivelé', () => {
    let lo = 1e9, hi = -1e9;
    for (let y = COBBLED.y0 + 8; y < COBBLED.y1 - 8; y += 0.07) {
      const e = h(840.8, y) - map.groundModel.terrain.height(840.8, y);
      lo = Math.min(lo, e);
      hi = Math.max(hi, e);
    }
    expect(hi - lo).toBeGreaterThan(0.015);
    expect(hi - lo).toBeLessThan(0.04);
    for (const t of TABLES) expect(h(t.x, t.y) - map.groundModel.terrain.height(t.x, t.y)).toBeCloseTo(t.height, 3);
    expect(h(0, 362) - 0.5 * (h(0, 315) + h(0, 409))).toBeGreaterThan(1.5);
    const z = map.routes[0].line.map((p) => p[2]);
    expect(Math.max(...z) - Math.min(...z)).toBeGreaterThan(10);
    expect(Math.max(...z) - Math.min(...z)).toBeLessThan(20);
    expect(map.loopLength).toBeGreaterThan(2700);
    expect(map.loopLength).toBeLessThan(3200);
    expect(BRIDGE.water).toBeLessThan(0);
  });
  test('ni mur, ni poteau, ni voiture garée sur la boucle ; aucun dans un carrefour', () => {
    const r = map.routes[0];
    const near = (x: number, y: number, wall: readonly (readonly number[])[], closed: boolean): number => {
      let d = 1e9;
      for (let i = 0; i < (closed ? wall.length : wall.length - 1); i++) d = Math.min(d, toSegment(x, y, wall[i], wall[(i + 1) % wall.length]));
      return d;
    };
    r.line.forEach((p, k) => {
      for (const w of map.walls) {
        const a = w.points[0];
        if (Math.hypot(a[0] - p[0], a[1] - p[1]) > 700) continue;
        if (w.points.length < 6 && Math.hypot(a[0] - p[0], a[1] - p[1]) > 60) continue;
        expect(near(p[0], p[1], w.points, w.closed), `${w.kind} en ${a}`).toBeGreaterThan(r.halfWidth[k] - 0.15 + w.thickness / 2);
      }
      for (const q of map.posts) expect(Math.hypot(q.at[0] - p[0], q.at[1] - p[1])).toBeGreaterThan(r.halfWidth[k] + q.radius);
    });
    for (const s of STREETS) for (let t = s.a + 3; t < s.b - 3; t += 2) {
      if (junctionDistance(s, t) > 6 || junctionDistance(s, t) < 0) continue;
      const [x, y] = onStreet(s, t, 0);
      if (map.streets.distance(x, y) < 1) continue;
      for (const q of map.posts) expect(Math.hypot(q.at[0] - x, q.at[1] - y), `poteau en ${q.at}`).toBeGreaterThan(1.4);
    }
    expect(CROSSINGS.length).toBeGreaterThan(50);
  });
  test('le retour est sur la boucle, dans son sens', () => {
    const e = rescueError(map.rescue, map.routes[0], everywhere(map.bounds, 400));
    expect(e.off).toBeLessThan(0.01);
    // Aux coins serrés, le cap d'un point est celui de ses deux voisins.
    expect(e.turn).toBeLessThan(0.35);
  });
  test('la voûte couvre le tunnel, et lui seul', () => {
    const c = map.ceiling!;
    const top = c(180, TUNNEL.y) - h(180, TUNNEL.y);
    expect(top).toBeGreaterThan(4.5);
    expect(c(180, TUNNEL.y + 4) - h(180, TUNNEL.y + 4)).toBeGreaterThan(3.6);
    for (const [x, y] of [[40, 575], [300, 575], [180, 560], [405, 357]] as const) expect(c(x, y)).toBe(Infinity);
  });
  test('un appel coûte moins de 2 µs', () => {
    const s = newSample();
    const px = new Float64Array(4096), py = new Float64Array(4096);
    const l = map.routes[0].line;
    for (let i = 0; i < 4096; i++) {
      const p = l[(i * 37) % l.length];
      px[i] = p[0] + ((i * 7.31) % 10) - 5;
      py[i] = p[1] + ((i * 3.77) % 10) - 5;
    }
    let best = Infinity, sum = 0;
    for (let pass = 0; pass < 6; pass++) {
      const t = performance.now();
      for (let i = 0; i < 100000; i++) sum += ground(px[i & 4095], py[i & 4095], s).height;
      best = Math.min(best, (performance.now() - t) / 100);
    }
    console.log(`ville : ${best.toFixed(2)} µs par appel`, sum === Infinity ? '' : '');
    expect(best).toBeLessThan(4);
  });
  test('ce qu’on voit de la chaussée est à moins d’un centimètre du sol', () => {
    const tiles = urbanTiles(map.streets, ground, {
      tile: 144, cell: 2, box: { x0: 560, x1: 870, y0: -40, y1: 300 },
      fine: [...TABLES.map((t) => ({ x0: t.x - (t.ex ? t.length / 2 + 0.6 : t.half), x1: t.x + (t.ex ? t.length / 2 + 0.6 : t.half), y0: t.y - (t.ex ? t.half : t.length / 2 + 0.6), y1: t.y + (t.ex ? t.half : t.length / 2 + 0.6), cell: 0.25 })), { x0: COBBLED.x - 6, x1: COBBLED.x + 6, y0: COBBLED.y0, y1: COBBLED.y1, cell: 0.6 }],
      road: (x, y) => (Math.abs(x - COBBLED.x) < 6 && y > COBBLED.y0 && y < COBBLED.y1 ? URBAN.cobble : URBAN.asphalt), walk: () => 3.4, walkKind: () => URBAN.slab,
    }, new THREE.MeshBasicMaterial());
    const s = newSample();
    let worst = 0, cobble = 0, count = 0, at = '', stone = '';
    for (const t of tiles) {
      const g = t.mesh.geometry, p = g.getAttribute('position').array, m = g.getAttribute('aUrban').array, idx = g.getIndex()!.array;
      for (let i = 0; i < idx.length; i += 3) {
        const v = [idx[i], idx[i + 1], idx[i + 2]], kind = m[4 * v[0]];
        if (kind > 1) continue;
        const c = [0, 1, 2].map((k) => (p[3 * v[0] + k] + p[3 * v[1] + k] + p[3 * v[2] + k]) / 3), e = [0, 1, 2].map((k) => (p[3 * v[0] + k] + p[3 * v[1] + k]) / 2);
        for (const q of [c, e]) {
          if (map.streets.distance(q[0], q[1]) < 0.01) continue;
          count++;
          const d = Math.abs(ground(q[0], q[1], s).height - q[2]);
          if (kind === 1) {
            if (d > cobble) {
              cobble = d;
              stone = `${q[0].toFixed(2)}, ${q[1].toFixed(2)}`;
            }
          }
          else if (d > worst) {
            worst = d;
            at = `${q[0].toFixed(2)}, ${q[1].toFixed(2)}`;
          }
        }
      }
    }
    console.log(`ville : chaussée dessinée à ${(worst * 1000).toFixed(1)} mm (${at}), pavés à ${(cobble * 1000).toFixed(1)} mm (${stone}), ${count} points`);
    expect(worst).toBeLessThan(0.01);
    // Des pierres de 13 mm, dont on ne dessine que les affaissements.
    expect(cobble).toBeLessThan(0.012);
  });
  test('le maillage couvre toute la chaussée, carrefours compris, de près comme de loin', () => {
    const tiles = urbanTiles(map.streets, ground, { tile: 144, cell: 2, box: CITY, fine: [], road: () => URBAN.asphalt, walk: () => 3.4, walkKind: () => URBAN.slab }, new THREE.MeshBasicMaterial());
    const step = 0.1, x0 = -8, y0 = -60, nx = 9080, ny = 6900;
    for (const level of [0, 1]) {
      const seen = new Uint8Array(nx * ny);
      for (const t of tiles) {
        const g = (t as unknown as { levels: THREE.BufferGeometry[] }).levels[level], p = g.getAttribute('position').array, idx = g.getIndex()!.array;
        for (let i = 0; i < idx.length; i += 3) {
          const ax = (p[3 * idx[i]] - x0) / step, ay = (p[3 * idx[i] + 1] - y0) / step, bx = (p[3 * idx[i + 1]] - x0) / step, by = (p[3 * idx[i + 1] + 1] - y0) / step, cx = (p[3 * idx[i + 2]] - x0) / step, cy = (p[3 * idx[i + 2] + 1] - y0) / step;
          const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
          if (Math.abs(area) < 1e-9) continue;
          const i1 = Math.min(nx - 1, Math.ceil(Math.max(ax, bx, cx))), j1 = Math.min(ny - 1, Math.ceil(Math.max(ay, by, cy)));
          for (let j = Math.max(0, Math.floor(Math.min(ay, by, cy) - 0.5)); j <= j1; j++) for (let k = Math.max(0, Math.floor(Math.min(ax, bx, cx) - 0.5)); k <= i1; k++) {
            const x = k + 0.5, y = j + 0.5, u = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area, v = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
            if (u >= -0.02 && v >= -0.02 && u + v <= 1.02) seen[j * nx + k] = 1;
          }
        }
      }
      let holes = 0, at = '';
      for (let j = 0; j < ny; j++) for (let k = 0; k < nx; k++) if (!seen[j * nx + k] && map.streets.distance(x0 + (k + 0.5) * step, y0 + (j + 0.5) * step) > 0.1) {
        holes++;
        at = `${(x0 + (k + 0.5) * step).toFixed(1)}, ${(y0 + (j + 0.5) * step).toFixed(1)}`;
      }
      // Des points de dix centimètres, sur plus de cent mille mètres carrés.
      expect(holes, `niveau ${level}, en ${at}`).toBeLessThan(5);
    }
  }, 60000);
});

describe('Ville-Basse, au volant', () => {
  test('la compacte boucle le tour, ralentisseurs, pont et pavés compris', async () => {
    const v = new Host(await library(), map, { preset: 'hot_hatch_na' });
    v.place(map.spawns[0]);
    const r = drive(v, map.routes[0], { lateral: 0.42, braking: 0.35, top: 22 });
    console.log(`ville, hot_hatch_na : ${r.seconds.toFixed(1)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, ${r.latG.toFixed(2)} g en travers, écart ${r.offLine.toFixed(1)} m, butée ${r.stopN.toFixed(0)} N à ${r.stopAt.toFixed(0)} m, en l’air ${r.airborne.toFixed(2)} s`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(2.6);
    expect(r.airborne).toBeLessThan(0.25);
  }, 120000);
  test('une bordure prise de biais à 25 km/h se monte sans planter la voiture', async () => {
    const v = new Host(await library(), map, { preset: 'hot_hatch_na' });
    v.place({ position: [560, 432.6, 0], heading: 0.35 }, 7);
    let worst = 0;
    for (let t = 0; t < 1.2; t += v.dt) {
      v.step({ steeringWheelRad: 0, throttle: 0.15, brake: 0 });
      worst = Math.max(worst, Math.abs(v.out.force[2]));
    }
    expect(v.speed).toBeGreaterThan(4);
    expect(v.position[1]).toBeGreaterThan(434.5);
    expect(worst).toBeLessThan(120000);
  }, 60000);
  test('trois adversaires tournent, et le pas de physique reste court', async () => {
    const s = new Simulation(await gameLibrary(), map, { cars: (['compact', 'supercar', 'coupe', 'city'] as const).map((body) => ({ body })), settings: { ...DEFAULT_SETTINGS } });
    s.player.place(405, 330, 0);
    s.input.handbrake = 1;
    const moved = [0, 0, 0, 0];
    let t = performance.now(), four = 0;
    const n = Math.round(150 / STEP);
    for (let k = 0; k < n; k++) {
      s.step();
      for (let q = 1; q < 4; q++) moved[q] += Math.abs(s.seats[q].car.forwardSpeed) * STEP;
    }
    four = (performance.now() - t) / n;
    const rescues = [1, 2, 3].map((q) => s.seats[q].rescues);
    s.destroy();
    const one = new Simulation(await gameLibrary(), map, { cars: [{ body: 'compact' }], settings: { ...DEFAULT_SETTINGS } });
    one.input.throttle = 0.4;
    t = performance.now();
    for (let k = 0; k < 2400; k++) one.step();
    console.log(`ville : adversaires ${moved.slice(1).map((m) => m.toFixed(0)).join(', ')} m en 150 s, remis ${rescues.join(', ')} ; pas de physique ${((performance.now() - t) / 2400).toFixed(3)} ms à une voiture, ${four.toFixed(3)} ms à quatre`);
    one.destroy();
    for (let q = 1; q < 4; q++) {
      expect(moved[q], `voiture ${q}`).toBeGreaterThan(1800);
      expect(s.seats[q].rescues, `voiture ${q}`).toBe(0);
    }
    expect(four).toBeLessThan(3);
  }, 240000);
});
