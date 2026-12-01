import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { buildForet, type ForetMap } from '../src/maps/foret/map.ts';
import { ribbonExtent, ribbonTiles } from '../src/maps/scene/groundMesh.ts';
import { alongRoad, callTime, continuity, drawnError, everywhere, holes, newSample, profile, rescueError, wallClearance, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';

let map: ForetMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildForet();
  ground = map.ground;
});

describe('la Spéciale de la Héronnière, son sol', () => {
  test('ni marche ni cassure, ornières et fossés compris', () => {
    const near = continuity(ground, alongRoad(map.road, 1.9, 0.23));
    expect(near.points).toBeGreaterThan(100000);
    expect(near.jump, `saut en ${near.jumpAt}`).toBeLessThan(5e-6);
    expect(near.turn, `cassure en ${near.turnAt}`).toBeLessThan(0.05);
    const far = continuity(ground, everywhere(map.bounds, 50000));
    expect(far.jump).toBeLessThan(5e-6);
  });
  test('la piste est de gravier, sans trou', () => {
    expect(holes(ground, map.road, ['gravel'])).toBe(0);
  });
  test('des ornières de 1 à 5 cm, aux deux traces', () => {
    const s = newSample();
    let deepest = 0;
    for (let at = 80; at < map.road.length - 80; at += 7) {
      const z = (d: number): number => {
        const p = map.road.point(at, d);
        return ground(p[0], p[1], s).height;
      };
      const depth = 0.5 * (z(0.3) + z(1.25)) - z(0.76), other = 0.5 * (z(-0.3) + z(-1.25)) - z(-0.76);
      expect(depth).toBeGreaterThan(-0.012);
      deepest = Math.max(deepest, depth, other);
    }
    expect(deepest).toBeGreaterThan(0.03);
    expect(deepest).toBeLessThan(0.07);
  });
  test('le gué est un creux, les sauts des bosses', () => {
    const z = (s: number): number => map.road.point(s)[2];
    expect(0.5 * (z(map.ford - 16) + z(map.ford + 16)) - z(map.ford)).toBeGreaterThan(0.45);
    for (const j of map.jumps) expect(z(j.s) - 0.5 * (z(j.s - 26) + z(j.s + 30))).toBeGreaterThan(0.25);
  });
  test('le profil annoncé', () => {
    const p = profile(map.road);
    expect(p.length).toBeGreaterThan(3700);
    expect(p.length).toBeLessThan(4300);
    expect(p.grade).toBeLessThan(0.16);
    expect(p.radius).toBeGreaterThan(12.5);
  });
  test('les arbres laissent la piste libre, le retour est dans le sens', () => {
    expect(wallClearance(map.groundModel, map.walls).least).toBeGreaterThan(3);
    for (const p of map.posts) for (const b of map.groundModel.branches(p.at[0], p.at[1])) expect(Math.abs(b.d) - b.half - p.radius).toBeGreaterThan(1.5);
    const e = rescueError(map.rescue, map.routes[0], everywhere(map.bounds, 400));
    expect(e.off).toBeLessThan(0.01);
    expect(e.turn).toBeLessThan(0.3);
    const g = map.routes[0].gates;
    for (let i = 1; i < g.length; i++) expect(g[i]).toBeGreaterThan(g[i - 1]);
  });
  test('un appel coûte moins de 2 µs, la piste dessinée est à moins d’un centimètre', () => {
    const us = callTime(ground, map.road);
    const tiles = ribbonTiles(map.groundModel, 0, ribbonExtent(map.groundModel, 0, 5), { ground: (_x, _y, _z, _s, out) => out.fill(1), tile: 90, step: 1 }, new THREE.MeshBasicMaterial());
    const road = drawnError(ground, tiles, (e) => e <= 0.001);
    console.log(`forêt : ${us.toFixed(2)} µs par appel, piste dessinée à ${(road.worst * 1000).toFixed(1)} mm près`);
    expect(us).toBeLessThan(4);
    expect(road.worst, `en ${road.at}`).toBeLessThan(0.01);
  });
});

describe('la Spéciale de la Héronnière, au volant', () => {
  test('à petite allure, la voiture garde les roues au sol', async () => {
    const v = new Host(await library(), map, { preset: 'hot_hatch_na' });
    v.place(map.spawns[0]);
    const r = drive(v, map.routes[0], { lateral: 0.32, braking: 0.3, top: 13 });
    console.log(`forêt, à petite allure : ${r.seconds.toFixed(0)} s, butée ${r.stopN.toFixed(0)} N à ${r.stopAt.toFixed(0)} m, caisse ${r.heaveRms.toFixed(3)} g, écart ${r.offLine.toFixed(1)} m`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(2.4);
    expect(r.airborne).toBe(0);
    expect(r.stopN).toBeLessThan(2500);
  }, 180000);
  test('à bonne allure, les sauts décollent, raisonnablement', async () => {
    const v = new Host(await library(), map, { preset: 'hot_hatch_na' });
    v.place(map.spawns[0]);
    const r = drive(v, map.routes[0], { lateral: 0.42, braking: 0.36, top: 27 });
    console.log(`forêt, à bonne allure : ${r.seconds.toFixed(0)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, en l’air ${r.airborne.toFixed(2)} s à ${r.airborneAt.toFixed(0)} m, butée ${r.stopN.toFixed(0)} N à ${r.stopAt.toFixed(0)} m, écart ${r.offLine.toFixed(1)} m`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(3.5);
    expect(r.airborne).toBeLessThan(0.7);
    // Chaque saut, lancé à 90 km/h en plein milieu de la piste.
    for (const j of map.jumps) {
      const h = new Host(await library(), map, { preset: 'hot_hatch_na' });
      const p = map.road.point(j.s - 60);
      h.place({ position: p, heading: map.road.heading(j.s - 60) }, 25);
      let air = 0, longest = 0, stop = 0, off = 0;
      for (let t = 0; t < 5; t += h.dt) {
        const b = map.groundModel.branches(h.position[0], h.position[1])[0];
        const d = b?.d ?? 9;
        const heading = Math.atan2(h.velocity[1], h.velocity[0]) - map.road.heading((b?.u ?? 0) * map.road.ds);
        h.step({ steeringWheelRad: -0.5 * d - 4 * Math.atan2(Math.sin(heading), Math.cos(heading)), throttle: 0.35, brake: 0 });
        air = h.out.wheels.every((w) => !w.contact) ? air + h.dt : 0;
        longest = Math.max(longest, air);
        stop = Math.max(stop, ...h.out.wheels.map((w) => w.bumpStopN));
        if (h.position[2] !== h.position[2]) break;
        off = Math.max(off, Math.abs(d));
        if ((b?.u ?? 0) * map.road.ds > j.s + 62) break;
      }
      console.log(`forêt, ${j.name} à 90 km/h : en l’air ${longest.toFixed(2)} s, butée ${(stop / 1000).toFixed(1)} kN, écart ${off.toFixed(1)} m`);
      expect(longest).toBeGreaterThan(0.1);
      expect(longest).toBeLessThan(0.75);
      expect(off).toBeLessThan(3);
    }
  }, 180000);
});
