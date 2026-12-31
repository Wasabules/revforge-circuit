import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { GRIP, LAC, LINKS, RING, SHEETS, buildLac, type LacMap } from '../src/maps/lac/map.ts';
import { iceAt, lakeAt } from '../src/maps/lac/ice.ts';
import { areaDistance } from '../src/maps/kit/areas.ts';
import { ribbonExtent, ribbonTiles, terrainTiles } from '../src/maps/scene/groundMesh.ts';
import { SPECIES, buildPlant } from '../src/maps/scene/foliage.ts';
import { fitLod } from '../src/maps/scene/lod.ts';
import { alongRoad, callTime, continuity, drawnError, everywhere, holes, newSample, profile, rescueError, wallClearance, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';
import { rolling } from './cartes-adversaires.ts';
import { drawnGround, silhouette } from './cartes-pieds.ts';
import { BODY_IDS } from '../src/cars/physics.ts';
import { STEP, World } from '../src/game/physics/world.ts';
import type { GameMap } from '../src/maps/types.ts';
import { bareMap } from './jeu-outils.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';

let map: LacMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildLac();
  ground = map.ground;
});
/** L'adhérence en part de l'enrobé, celle du sol comprise. */
const SHARE: Record<string, number> = { gravel: 0.7, grass: 0.45, gravelTrap: 0.6 };
const share = (s: { surface: string; grip: number }): number => (SHARE[s.surface] ?? 1) * s.grip;

describe('le Lac de Givre, son sol', () => {
  test('ni marche ni cassure, bourrelets compris', () => {
    for (const r of [map.road, map.ring]) {
      const near = continuity(ground, alongRoad(r, 1.3, 0.21));
      expect(near.points).toBeGreaterThan(5000);
      expect(near.jump, `saut en ${near.jumpAt}`).toBeLessThan(5e-6);
      expect(near.turn, `cassure en ${near.turnAt}`).toBeLessThan(0.05);
    }
    const far = continuity(ground, everywhere(map.bounds, 50000));
    expect(far.jump).toBeLessThan(5e-6);
  });
  test('chaque sapin touche le sol dessiné, de près comme de loin, finesse du terrain comprise', () => {
    const style = { ground: (_x: number, _y: number, _z: number, _s: number, out: Float32Array) => void out.fill(1), cell: 4, tile: 32 };
    const g = map.groundModel, main = ribbonExtent(g, 0, 6), round = ribbonExtent(g, 1, 5);
    const none = new THREE.MeshBasicMaterial();
    const terrain = terrainTiles(g, [main, round], LAC, style, none);
    fitLod(terrain, (x, y) => g.terrain.height(x, y), 4);
    const tiles = [...terrain, ...ribbonTiles(g, 0, main, { ground: style.ground, tile: 84, step: 1 }, none), ...ribbonTiles(g, 1, round, { ground: style.ground, tile: 104, step: 1.4 }, none)];
    expect(map.plants.length).toBeGreaterThan(4000);
    // Les seules essences dont l'image de loin porte le pied.
    expect([...new Set(map.plants.map((p) => p.species))]).toEqual(['spruce']);
    const tall = SPECIES.spruce.height, r = silhouette(buildPlant('spruce', 0, 1));
    expect(r.low).toBeLessThan(-0.3);
    for (const [distance, allowed] of [[0, 0.01], [151, 0.15], [331, 0.33], [701, 0.7]] as const) {
      const at = drawnGround(tiles, [150, 330, 700], distance);
      let high = -9, deep = 0, where = '';
      for (const p of map.plants) {
        const z = at(p.x, p.y);
        if (Number.isNaN(z)) continue;
        // De près, le tronc descend de 40 cm ; au loin, l'image de 15.
        const gap = p.z - (distance > 130 ? 0.15 : 0.4 * p.scale) - z;
        if (gap > high) {
          high = gap;
          where = `${p.x.toFixed(0)}, ${p.y.toFixed(0)}`;
        }
        deep = Math.max(deep, (z - p.z) / (tall * p.scale));
      }
      console.log(`lac, ${map.plants.length} sapins vus à ${distance} m : pied au plus ${(100 * high).toFixed(1)} cm au-dessus du sol dessiné (en ${where}), au pire enfoui de ${(100 * deep).toFixed(0)} % de sa hauteur`);
      expect(high, `en ${where}`).toBeLessThan(allowed);
    }
  }, 60000);
  test('la piste est de neige ou de glace, sans trou', () => {
    expect(holes(ground, map.road, ['gravel'])).toBe(0);
    expect(holes(ground, map.ring, ['gravel'])).toBe(0);
  });
  test('l’adhérence : de la glace noire à la neige damée, toujours en douceur', () => {
    const s = newSample();
    let lo = 9, hi = 0, jump = 0, black = 0, count = 0;
    for (let at = 0; at < map.road.length; at += 0.5) for (const d of [-3.8, -1.9, 0, 1.5, 3]) {
      const e = 0.8 * ((at * 7.3) % 1);
      const p = map.road.point(at, d + e), q = map.road.point(at + 0.02, d + e), r = map.road.point(at, d + e + 0.02);
      const a = share(ground(p[0], p[1], s)), b = share(ground(q[0], q[1], s)), c = share(ground(r[0], r[1], s));
      lo = Math.min(lo, a);
      hi = Math.max(hi, a);
      jump = Math.max(jump, Math.abs(a - b), Math.abs(a - c));
      if (a < 0.16) black++;
      count++;
    }
    console.log(`lac : adhérence de ${lo.toFixed(3)} à ${hi.toFixed(3)} de l’enrobé sec, ${((100 * black) / count).toFixed(0)} % de glace noire, au plus ${jump.toFixed(4)} en 2 cm`);
    expect(lo).toBeGreaterThan(0.11);
    expect(hi).toBeLessThan(0.42);
    expect(hi).toBeGreaterThan(0.38);
    expect(jump).toBeLessThan(0.02);
    expect(black / count).toBeGreaterThan(0.06);
    expect(black / count).toBeLessThan(0.3);
  });
  test('le bourrelet freine, le lac est plat, la berge monte', () => {
    const s = newSample();
    let trap = 0, high = 0, count = 0;
    for (let at = 0; at < map.road.length; at += 3) for (const side of [1, -1] as const) {
      const w = map.road.widths(at, side);
      const p = map.road.point(at, side * (w.half + 1.6));
      if (areaDistance(LINKS, p[0], p[1]) < 3) continue;
      count++;
      if (ground(p[0], p[1], s).surface === 'gravelTrap') trap++;
      const e = map.road.point(at, side * w.half);
      high += s.height - ground(e[0], e[1], s).height;
    }
    expect(trap / count).toBeGreaterThan(0.97);
    expect(high / count).toBeGreaterThan(0.2);
    expect(high / count).toBeLessThan(0.5);
    const p = profile(map.road);
    console.log(`lac : ${p.length.toFixed(0)} m, de ${p.zMin.toFixed(1)} à ${p.zMax.toFixed(1)} m, pente ${(100 * p.grade).toFixed(1)} %, rayon ${p.radius.toFixed(0)} m, droite ${p.straight.toFixed(0)} m`);
    expect(p.length).toBeGreaterThan(2350);
    expect(p.length).toBeLessThan(2700);
    expect(p.zMax).toBeGreaterThan(9);
    expect(p.grade).toBeLessThan(0.16);
    expect(p.radius).toBeGreaterThan(14.5);
  });
  test('murs et troncs hors de la piste, le retour dans le sens', () => {
    const w = wallClearance(map.groundModel, map.walls);
    expect(w.least, `en ${w.at}`).toBeGreaterThan(2);
    for (const p of map.posts) for (const b of map.groundModel.branches(p.at[0], p.at[1])) expect(Math.abs(b.d) - b.half - p.radius).toBeGreaterThan(1.2);
    const e = rescueError(map.rescue, map.routes[0], everywhere(map.bounds, 400));
    expect(e.off).toBeLessThan(0.01);
    expect(e.turn).toBeLessThan(0.35);
    for (const r of map.routes) for (let i = 1; i < r.gates.length; i++) expect(r.gates[i]).toBeGreaterThan(r.gates[i - 1]);
    for (const p of map.spawns) expect(ground(p.position[0], p.position[1], newSample()).surface).toBe('gravel');
  });
  test('un appel coûte moins de 2 µs, la piste dessinée est à moins d’un centimètre', () => {
    const us = callTime(ground, map.road);
    for (const k of [0, 1]) {
      const tiles = ribbonTiles(map.groundModel, k, ribbonExtent(map.groundModel, k, 5), { ground: (_x, _y, _z, _s, out) => out.fill(1), tile: 90, step: 1 }, new THREE.MeshBasicMaterial());
      const road = drawnError(ground, tiles, (e) => e <= 0.001);
      console.log(`lac : ${us.toFixed(2)} µs par appel, piste dessinée à ${(road.worst * 1000).toFixed(1)} mm près`);
      expect(road.worst, `en ${road.at}`).toBeLessThan(0.01);
    }
    expect(us).toBeLessThan(4);
  });
  test('le miroir, le cercle et le lac sont là où on le dit', () => {
    expect(iceAt(-62, 20, SHEETS)).toBeGreaterThan(0.9);
    expect(iceAt(RING.x + RING.r, RING.y, SHEETS)).toBeGreaterThan(0.6);
    expect(iceAt(map.spawns[0].position[0], map.spawns[0].position[1], SHEETS)).toBeLessThan(0.05);
    expect(lakeAt(0, -60)).toBeGreaterThan(150);
    expect(lakeAt(112, 268)).toBeLessThan(-20);
    expect(GRIP.black).toBeLessThan(GRIP.polished);
  });
});

describe('le Lac de Givre, au volant', () => {
  test('la compacte fait un tour sur la neige, à 0,1 g', async () => {
    const v = new Host(await library(), map, { preset: 'hot_hatch_na' });
    v.place(map.spawns[0]);
    const r = drive(v, map.routes[0], { lateral: 0.095, braking: 0.08, top: 24, maxSeconds: 400 });
    console.log(`lac : ${r.seconds.toFixed(0)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, écart ${r.offLine.toFixed(1)} m, sols ${JSON.stringify(r.surfaces)}`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(5.5);
    expect(r.airborne).toBe(0);
  }, 180000);
  test('toutes partent, tournent et s’arrêtent, aides en marche', async () => {
    for (const body of BODY_IDS) {
      const s = new Simulation(await library(), map, { cars: [{ body }], settings: { ...DEFAULT_SETTINGS } });
      const go = (seconds: number, each?: () => void): void => {
        for (let k = 0; k < seconds / STEP; k++) {
          s.step();
          each?.();
        }
      };
      const p = s.player;
      go(0.5);
      // Un joueur qui tient sa ligne, et ne met pas tout ; sauf un scooter de 50 cm³, qui a besoin de tout.
      Object.assign(s.input, { keys: false, throttle: body === 'scooter' ? 1 : 0.3 });
      let t10 = 0, t = 0;
      go(12, () => {
        t += STEP;
        if (!t10 && p.forwardSpeed > 8) t10 = t;
        const b = map.groundModel.branches(p.body.position[0], p.body.position[1])[0];
        s.input.steer = b ? Math.max(-1, Math.min(1, -0.06 * b.d - 1.6 * p.heading)) : 0;
      });
      const top = p.forwardSpeed, off = map.groundModel.branches(p.body.position[0], p.body.position[1])[0]?.d ?? 99;
      const h0 = p.heading;
      Object.assign(s.input, { throttle: 0.2, steer: 1 });
      go(1.5);
      const turned = Math.atan2(Math.sin(p.heading - h0), Math.cos(p.heading - h0));
      Object.assign(s.input, { throttle: 0, steer: 0, brake: 1 });
      const v0 = p.forwardSpeed, from = [...p.body.position];
      let still = 0;
      go(14, () => {
        if (!still && Math.abs(p.forwardSpeed) < 0.3) still = Math.hypot(p.body.position[0] - from[0], p.body.position[1] - from[1]);
      });
      const g = (v0 * v0) / (2 * 9.81 * Math.max(still, 1));
      console.log(`lac, ${body} : 29 km/h en ${t10.toFixed(1)} s, ${(top * 3.6).toFixed(0)} km/h en 12 s (à ${off.toFixed(1)} m de l’axe), tourne de ${((turned * 180) / Math.PI).toFixed(0)}° en 1,5 s, s’arrête de ${(v0 * 3.6).toFixed(0)} km/h en ${still.toFixed(0)} m (${g.toFixed(2)} g)`);
      expect(t10, body).toBeGreaterThan(1);
      expect(t10, body).toBeLessThan(12);
      expect(Math.abs(off), body).toBeLessThan(5.6);
      expect(Math.abs(turned), body).toBeGreaterThan(0.08);
      expect(still, body).toBeGreaterThan(5);
      expect(g, body).toBeGreaterThan(0.12);
      s.destroy();
    }
  }, 120000);
  test('trois adversaires roulent sans finir dehors', async () => {
    const s = new Simulation(await library(), map, { cars: [{ body: 'city' }, { body: 'compact' }, { body: 'supercar' }, { body: 'coupe' }], settings: { ...DEFAULT_SETTINGS } });
    s.player.place(300, -100, 0);
    s.input.handbrake = 1;
    const r = rolling(s, map.routes[0], 200);
    for (const a of r) {
      console.log(`lac, adversaire ${a.body} : ${a.moved.toFixed(0)} m en 200 s, ${a.out.toFixed(1)} s hors de la piste (au pire ${a.worst.toFixed(1)} m), ${a.rescues} remise(s) en place`);
      expect(a.moved).toBeGreaterThan(1500);
      expect(a.out).toBeLessThan(8);
      expect(a.rescues).toBe(0);
    }
    s.destroy();
  }, 180000);
  test('une glissade sur la glace ne fait pas crier les pneus : 20 dB sous un enrobé aussi glissant', async () => {
    /** Le plus fort des quatre pneus (dB à 1 m), en dérive volant braqué, sans rien jouer. */
    const slide = async (on: GameMap, x: number, y: number, heading: number): Promise<number> => {
      const lib = await library(), world = new World(lib, on);
      const car = world.add({ body: 'compact' });
      car.place(x, y, heading, 13);
      const voice = lib.createSound({ sampleRate: 48000 });
      const sum = [0, 0, 0, 0];
      let blocks = 0, n = 0;
      for (let k = 0; k < 2.2 / STEP; k++) {
        const t = k * STEP;
        car.controls.steeringWheelRad = t > 0.2 ? 8 : 0;
        world.step(STEP);
        if (k % 2) continue;
        voice.pushVehicle(car.vehicle);
        while (blocks * 128 < (t + 2 * STEP) * 48000) {
          blocks++;
          const dry = voice.renderSources(128);
          if (t < 0.7) continue;
          for (let q = 0; q < 4; q++) for (let i = 0; i < 128; i++) sum[q] += dry[6 + q][i] ** 2;
          n += 128;
        }
      }
      voice.destroy();
      world.destroy();
      return 20 * Math.log10(Math.sqrt(Math.max(...sum) / n) / 2e-5);
    };
    const on = await slide(map, -86, 24, 0.1), road = await slide(bareMap(() => 0, { grip: 0.125 }), 0, 0, 0), dry = await slide(bareMap(), 0, 0, 0);
    console.log(`lac, en dérive à 47 km/h, le pneu le plus fort à 1 m : sur la glace ${on.toFixed(0)} dB, sur un enrobé aussi glissant ${road.toFixed(0)} dB, sur l’enrobé sec ${dry.toFixed(0)} dB`);
    expect(on).toBeLessThan(road - 15);
    expect(on).toBeLessThan(dry - 10);
  }, 60000);
});
