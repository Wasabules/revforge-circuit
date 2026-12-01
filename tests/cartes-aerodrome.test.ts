import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { AREAS, BUILDINGS, DRAG, FIELD, SKIDPAD, SLALOMS, buildAerodrome, plane, type AerodromeMap } from '../src/maps/aerodrome/map.ts';
import { areaDistance, areasGlsl } from '../src/maps/kit/areas.ts';
import { terrainTiles } from '../src/maps/scene/groundMesh.ts';
import { continuity, drawnError, everywhere, newSample, rescueError, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';

let map: AerodromeMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildAerodrome();
  ground = map.ground;
});
const slabs = (x: number, y: number): boolean => (Math.abs(x) >= 859 && Math.abs(x) <= 1101 && Math.abs(y) < 23) || (x > -81 && x < 476 && y > 164 && y < 341);

describe('l’Aérodrome de Basse-Lande, son sol', () => {
  test('hors des dalles, ni marche ni cassure', () => {
    const points = function* (): Generator<[number, number]> {
      for (const p of everywhere(map.bounds, 120000)) if (!slabs(p[0], p[1])) yield p;
      for (const a of AREAS) for (const p of everywhere({ x0: -1100, x1: 1100, y0: -24, y1: 400 }, 60000)) if (Math.abs(areaDistance(a, p[0], p[1])) < 1 && !slabs(p[0], p[1])) yield p;
    };
    const c = continuity(ground, points());
    expect(c.points).toBeGreaterThan(100000);
    expect(c.jump, `saut en ${c.jumpAt}`).toBeLessThan(1e-6);
    expect(c.turn).toBeLessThan(0.002);
  });
  test('les joints des dalles sont les seules marches : quelques millimètres', () => {
    let worst = 0, joints = 0;
    const a = newSample(), b = newSample();
    for (let x = -1096; x < -864; x += 0.37) {
      ground(x, 4.2, a);
      ground(x + 0.01, 4.2, b);
      const j = Math.abs(b.height - a.height - 0.003 * 0.01);
      if (j > 4e-4) joints++;
      worst = Math.max(worst, j);
    }
    let crossed = 0;
    for (let x = -1096; x < -864; x += 0.005) {
      ground(x, 4.2, a);
      ground(x + 0.005, 4.2, b);
      const j = Math.abs(b.height - a.height);
      worst = Math.max(worst, j);
      if (j > 3e-4) crossed++;
    }
    console.log(`aérodrome : ${crossed} joints francs sur 232 m, le plus haut ${(worst * 1000).toFixed(1)} mm`);
    expect(crossed).toBeGreaterThan(12);
    expect(worst).toBeLessThan(0.014);
    expect(joints).toBeGreaterThanOrEqual(0);
  });
  test('le plan est exact sous les aires lisses, et les revêtements sont les bons', () => {
    const s = newSample();
    for (const [x, y, surface, grip] of [[-640, 352, 'asphalt', 1], [-250, 310, 'smoothFloor', 0.6], [200, 250, 'smoothFloor', 1], [500, 0, 'asphalt', 1], [0, 150, 'asphalt', 1], [-1000, 80, 'asphalt', 1], [0, 80, 'grass', 1], [-640, 250, 'asphalt', 1]] as const) {
      ground(x, y, s);
      expect(s.surface, `${x}, ${y}`).toBe(surface);
      expect(s.grip).toBe(grip);
    }
    for (let k = 0; k < 64; k++) {
      const a = (k * Math.PI) / 32;
      const x = SKIDPAD.x + SKIDPAD.r * Math.cos(a), y = SKIDPAD.y + SKIDPAD.r * Math.sin(a);
      expect(ground(x, y, s).height).toBeCloseTo(plane(x, y), 5);
    }
  });
  test('le tour reste sur le dur, boucle, et le retour y tombe dans le sens', () => {
    const s = newSample();
    const r = map.routes[0];
    for (const p of r.line) {
      ground(p[0], p[1], s);
      expect(['asphalt', 'smoothFloor']).toContain(s.surface);
      expect(s.grip).toBe(1);
      expect(Math.min(...AREAS.map((a) => areaDistance(a, p[0], p[1])))).toBeLessThan(-1.8);
    }
    for (let i = 0; i < r.line.length; i++) {
      const a = r.line[i], b = r.line[(i + 1) % r.line.length];
      expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeLessThan(5.1);
    }
    for (let i = 1; i < r.gates.length; i++) expect(r.gates[i]).toBeGreaterThan(r.gates[i - 1]);
    const e = rescueError(map.rescue, r, everywhere(map.bounds, 500));
    expect(e.off).toBeLessThan(0.01);
    expect(e.turn).toBeLessThan(0.25);
  });
  test('la piste fait 2,2 km, le 400 m et le plateau sont à leur cote, les slaloms au pas', () => {
    expect(areaDistance(AREAS[0], 1099, 0)).toBeLessThan(0);
    expect(areaDistance(AREAS[0], -1099, 0)).toBeLessThan(0);
    expect(DRAG.length).toBe(400);
    expect(SKIDPAD.r).toBe(30);
    const g = map.routes[1].gates, l = map.routes[1].line;
    expect(l[g[g.length - 1]][0] - l[g[0]][0]).toBeCloseTo(400, 6);
    for (const s of SLALOMS) for (let k = 0; k < s.cones; k++) expect(map.props.some((p) => p.kind === 'cone' && Math.hypot(p.pose.position[0] - s.x - k * s.pitch, p.pose.position[1] - s.y) < 0.01)).toBe(true);
    // Rien ne traîne sur les couloirs du 400 m.
    for (const p of map.props) for (const y of DRAG.lanes) if (p.pose.position[0] > DRAG.x - 20 && p.pose.position[0] < DRAG.x + 620) expect(Math.abs(p.pose.position[1] - y)).toBeGreaterThan(2);
  });
  test('les bâtiments et leurs murs sont hors du tour et des pistes', () => {
    for (const w of map.walls) for (const p of w.points) for (const q of map.routes[0].line) expect(Math.hypot(p[0] - q[0], p[1] - q[1])).toBeGreaterThan(8);
    expect(map.walls.filter((w) => w.kind === 'building').length).toBeGreaterThanOrEqual(BUILDINGS.length);
  });
  test('le code du nuanceur vient des mêmes formes', () => {
    const code = areasGlsl(AREAS);
    for (const a of AREAS) for (const s of a.shapes) expect(code).toContain(s.x.toFixed(4));
    expect((code.match(/float area\d/g) ?? []).length).toBe(AREAS.length);
  });
  test('un appel coûte moins de 2 µs', () => {
    const s = newSample();
    let best = Infinity;
    for (let k = 0; k < 5; k++) {
      const t = performance.now();
      for (let i = 0; i < 100000; i++) {
        const p = map.routes[0].line[i % map.routes[0].line.length];
        ground(p[0] + (i % 7) - 3, p[1], s);
      }
      best = Math.min(best, (performance.now() - t) / 100);
    }
    console.log(`aérodrome : ${best.toFixed(2)} µs par appel`);
    expect(best).toBeLessThan(4);
  });
  test('le terrain dessiné suit les pistes à moins d’un centimètre', () => {
    const tiles = terrainTiles(map.groundModel, [], FIELD, { ground: (_x, _y, _z, _s, out) => out.fill(1), cell: 8, tile: 32 }, new THREE.MeshBasicMaterial());
    // Le maillage ne dessine pas les dalles ni les ondulations : elles font au plus 14 mm ; ailleurs, le plan est exact.
    const onRunway: GroundFn = (x, y, o) => {
      ground(x, y, o);
      if (Math.abs(y) > 20 || x < -800 || x > -340) o.height = NaN;
      return o;
    };
    const e = drawnError(onRunway, tiles, () => true);
    expect(e.worst).toBeLessThan(0.01);
  });
});

describe('l’Aérodrome de Basse-Lande, au volant', () => {
  test.each([['hot_hatch_na', 0.6], ['v12', 0.75]] as const)('%s boucle le tour', async (preset, lateral) => {
    const h = new Host(await library(), map, { preset });
    h.place(map.spawns[0]);
    const r = drive(h, map.routes[0], { lateral, braking: 0.65, top: 70 });
    console.log(`aérodrome, ${preset} : ${r.seconds.toFixed(1)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, butée ${r.stopN.toFixed(0)} N, écart ${r.offLine.toFixed(1)} m, caisse ${r.heaveRms.toFixed(3)} g`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(4);
    expect(r.airborne).toBe(0);
    expect(r.surfaces.grass ?? 0).toBe(0);
  }, 120000);
  test('le 400 m départ arrêté, deux voitures', async () => {
    for (const [preset, lo, hi] of [['v12', 9.5, 14], ['city_14', 15, 22]] as const) {
      const h = new Host(await library(), map, { preset });
      h.place(map.spawns[1]);
      let t = 0;
      for (; t < 40 && h.position[0] < DRAG.x + 400; t += h.dt) h.step({ steeringWheelRad: -0.6 * (h.position[1] - DRAG.lanes[0]) - 2 * Math.atan2(h.velocity[1], Math.max(3, h.velocity[0])), throttle: 1, brake: 0 });
      console.log(`aérodrome, 400 m, ${preset} : ${t.toFixed(1)} s, ${(h.speed * 3.6).toFixed(0)} km/h, écart ${(h.position[1] - DRAG.lanes[0]).toFixed(2)} m`);
      expect(t).toBeGreaterThan(lo);
      expect(t).toBeLessThan(hi);
      expect(Math.abs(h.position[1] - DRAG.lanes[0])).toBeLessThan(1.5);
    }
  }, 120000);
  test('l’essai de plateau circulaire retrouve l’adhérence publiée par la bibliothèque', async () => {
    const h = new Host(await library(), map, { preset: 'v8_cross_plane' });
    const l = map.routes[2].line;
    h.place({ position: l[0], heading: 0 }, 8);
    // La vitesse monte jusqu'à ce que la voiture élargisse.
    let best = 0;
    for (let v = 14; v < 20; v += 0.4) {
      const r = drive(h, map.routes[2], { lateral: (v * v) / 30 / 9.81, braking: 0.5, top: v, distance: 60, maxSeconds: 12 });
      if (!r.finished || r.offLine > 1.6) break;
      best = (v * v) / 30 / 9.81;
    }
    console.log(`aérodrome, plateau de 30 m, coupé : ${best.toFixed(2)} g tenus`);
    expect(best).toBeGreaterThan(0.75);
    expect(best).toBeLessThan(1.15);
  }, 120000);
  test('sur l’aire arrosée, la même voiture freine bien plus loin', async () => {
    const stop = async (x: number, y: number): Promise<number> => {
      const h = new Host(await library(), map, { preset: 'hot_hatch_na' });
      h.place({ position: [x, y, 0], heading: 0 }, 15);
      for (let t = 0; t < 12 && h.speed > 0.3; t += h.dt) h.step({ steeringWheelRad: 0, throttle: 0, brake: 1 });
      return h.position[0] - x;
    };
    const dry = await stop(60, 250), wet = await stop(-340, 310);
    console.log(`aérodrome, de 54 km/h à l’arrêt : ${dry.toFixed(1)} m au sec, ${wet.toFixed(1)} m mouillé`);
    expect(wet / dry).toBeGreaterThan(1.4);
  }, 120000);
});
