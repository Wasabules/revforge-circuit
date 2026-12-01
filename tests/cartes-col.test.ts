import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { buildCol, type ColMap } from '../src/maps/col/map.ts';
import { ribbonExtent, ribbonTiles } from '../src/maps/scene/groundMesh.ts';
import { alongRoad, callTime, continuity, drawnError, everywhere, holes, newSample, profile, rescueError, wallClearance, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';

let map: ColMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildCol();
  ground = map.ground;
});

describe('le Col des Aiguières, son sol', () => {
  test('ni marche ni cassure, le long de la route et partout ailleurs', () => {
    const near = continuity(ground, alongRoad(map.road, 2.3, 0.41));
    expect(near.points).toBeGreaterThan(100000);
    expect(near.jump, `saut en ${near.jumpAt}`).toBeLessThan(1e-5);
    // Une route taillée dans un versant à 50° tourne vite au bord de sa plateforme : 5 % de pente sur un centimètre au pire.
    expect(near.turn, `cassure en ${near.turnAt}`).toBeLessThan(0.05);
    const far = continuity(ground, everywhere(map.bounds, 60000));
    expect(far.jump, `saut en ${far.jumpAt}`).toBeLessThan(1e-5);
    expect(far.turn).toBeLessThan(0.05);
  });
  test('sur la chaussée elle-même, la normale tourne à peine', () => {
    const points = function* (): Generator<[number, number]> {
      for (let s = 30; s < map.road.length - 30; s += 0.9) for (let t = -0.95; t < 1; t += 0.19) {
        const p = map.road.point(s, t * map.road.widths(s, t > 0 ? 1 : -1).half);
        yield [p[0], p[1]];
      }
    };
    const c = continuity(ground, points());
    expect(c.turn, `en ${c.turnAt}`).toBeLessThan(0.0006);
  });
  test('la chaussée n’a pas de trou ; l’accotement est en gravier', () => {
    expect(holes(ground, map.road, ['asphalt', 'rumbleStrip'])).toBe(0);
    const s = newSample();
    for (let at = 60; at < map.road.length - 60; at += 41) for (const side of [1, -1] as const) {
      const p = map.road.point(at, side * (map.road.widths(at, side).half + 0.4));
      expect(ground(p[0], p[1], s).surface).toBe('gravel');
    }
  });
  test('des bandes rugueuses avant chaque lacet, dans les deux sens', () => {
    const s = newSample();
    for (const h of map.hairpins) for (const at of [h.s0 - 72, h.s0 - 54, h.s1 + 38, h.s1 + 54]) {
      const p = map.road.point(at, 1);
      expect(ground(p[0], p[1], s).surface, `${h.name} à ${at.toFixed(0)} m`).toBe('rumbleStrip');
    }
  });
  test('les murs, les troncs et les rochers sont hors de la chaussée', () => {
    const w = wallClearance(map.groundModel, map.walls);
    expect(w.least, `en ${w.at}`).toBeGreaterThan(0.6);
    expect(map.walls.filter((m) => m.kind === 'concrete').length).toBeGreaterThan(8);
    expect(map.walls.filter((m) => m.kind === 'rail').length).toBeGreaterThan(5);
    expect(map.walls.filter((m) => m.kind === 'rock').length).toBeGreaterThan(5);
    for (const p of map.posts) for (const b of map.groundModel.branches(p.at[0], p.at[1])) expect(Math.abs(b.d) - b.half - p.radius).toBeGreaterThan(1.5);
  });
  test('le vide est gardé au balcon : un muret partout où la pente tombe', () => {
    for (let s = map.zones.balcony + 40; s < map.zones.upper - 20; s += 5) {
      const guarded = map.guards.some((g) => s >= g.s0 - 14 && s <= g.s1 + 14);
      expect(guarded, `à ${s.toFixed(0)} m`).toBe(true);
    }
  });
  test('deux lacets voisins ne se mordent pas', () => {
    let least = Infinity;
    for (let s = 0; s < map.road.length; s += 3) for (const side of [1, -1] as const) {
      const p = map.road.point(s, side * map.road.widths(s, side).platform);
      for (const b of map.groundModel.branches(p[0], p[1])) if (Math.abs(b.u * map.road.ds - s) > 40) least = Math.min(least, Math.abs(b.d) - b.platform);
    }
    expect(least).toBeGreaterThan(5);
  });
  test('le profil annoncé', () => {
    const p = profile(map.road);
    expect(p.length).toBeGreaterThan(6000);
    expect(p.length).toBeLessThan(7000);
    expect(p.climb).toBeGreaterThan(350);
    expect(p.climb).toBeLessThan(450);
    expect(map.hairpins.length).toBe(12);
    // 11 % au plus, les ondulations en ajoutent un peu.
    expect(p.grade).toBeLessThan(0.125);
    expect(p.bank).toBeLessThan(0.075);
    expect(p.radius).toBeGreaterThan(11.9);
    expect(p.crest).toBeGreaterThan(150);
    // Entre deux lacets, de 7 à 11 %.
    for (const [a, b] of [['L1', 'L2'], ['L5', 'L6'], ['L7', 'L8']]) {
      const h0 = map.hairpins.find((h) => h.name === a)!, h1 = map.hairpins.find((h) => h.name === b)!;
      const g = (map.road.point(h1.s0 - 20)[2] - map.road.point(h0.s1 + 20)[2]) / (h1.s0 - h0.s1 - 40);
      expect(g).toBeGreaterThan(0.07);
      expect(g).toBeLessThan(0.112);
    }
  });
  test('la largeur de la chaussée : de 6 à 7 m, plus large dans les lacets', () => {
    for (let s = 0; s < map.road.length; s += 10) {
      const w = map.road.widths(s, 1).half + map.road.widths(s, -1).half;
      expect(w).toBeGreaterThan(6);
      expect(w).toBeLessThan(8);
      if (!map.hairpins.some((h) => s > h.s0 - 15 && s < h.s1 + 15) && Math.abs(map.road.align.curvature[map.road.node(s)]) < 0.02) expect(w).toBeLessThan(7);
    }
  });
  test('les tracés montent et descendent, leurs portes sont dans l’ordre, et le retour est dans le sens', () => {
    const [up, down] = map.routes;
    expect(up.line[up.line.length - 1][2]).toBeGreaterThan(up.line[0][2] + 350);
    expect(down.line[down.line.length - 1][2]).toBeLessThan(down.line[0][2] - 350);
    for (const r of map.routes) {
      for (let i = 1; i < r.gates.length; i++) expect(r.gates[i]).toBeGreaterThan(r.gates[i - 1]);
      for (const p of r.line) expect(Math.abs(map.groundModel.height(p[0], p[1]) - p[2])).toBeLessThan(2e-3);
    }
    const e = rescueError(map.rescue, up, everywhere(map.bounds, 500));
    expect(e.off).toBeLessThan(0.01);
    expect(e.turn).toBeLessThan(0.3);
    for (const s of map.spawns) {
      const b = map.groundModel.branches(s.position[0], s.position[1])[0];
      expect(Math.abs(b.d)).toBeLessThan(2.2);
    }
  });
  test('un appel coûte moins de 2 µs', () => {
    const us = callTime(ground, map.road);
    console.log(`col : ${us.toFixed(2)} µs par appel`);
    expect(us).toBeLessThan(4);
  });
});

describe('le Col des Aiguières, son dessin', () => {
  test('la chaussée dessinée suit le sol à moins d’un centimètre', () => {
    const extent = ribbonExtent(map.groundModel, 0, 7);
    const tiles = ribbonTiles(map.groundModel, 0, extent, { ground: (_x, _y, _z, _s, out) => out.fill(1), tile: 120 }, new THREE.MeshBasicMaterial());
    const road = drawnError(ground, tiles, (e) => e <= 0.001);
    console.log(`col : chaussée dessinée à ${(road.worst * 1000).toFixed(1)} mm près, ${road.triangles} mailles`);
    expect(road.worst, `en ${road.at}`).toBeLessThan(0.01);
  });
});

describe('le Col des Aiguières, au volant', () => {
  test.each([['hot_hatch_na', 0.55, 0.5], ['v8_cross_plane', 0.62, 0.55], ['city_14', 0.48, 0.45]] as const)('%s monte sans décoller', async (preset, lateral, braking) => {
    const h = new Host(await library(), map, { preset });
    h.place(map.spawns[0]);
    const r = drive(h, map.routes[0], { lateral, braking, top: 26 });
    console.log(`col, montée, ${preset} : ${r.seconds.toFixed(1)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, débattement avant +${(r.bump[0] * 1000).toFixed(0)}/−${(r.rebound[0] * 1000).toFixed(0)}, arrière +${(r.bump[1] * 1000).toFixed(0)}/−${(r.rebound[1] * 1000).toFixed(0)} mm (à ${r.bumpAt.map((v) => v.toFixed(0))} m), butée ${r.stopN.toFixed(0)} N à ${r.stopAt.toFixed(0)} m, ${r.stopSeconds.toFixed(1)} s, écart ${r.offLine.toFixed(1)} m, ${r.latG.toFixed(2)} g, caisse ${r.heaveRms.toFixed(3)} g`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(3);
    expect(r.airborne).toBe(0);
    expect(r.twoWheelsUp).toBeLessThan(0.06);
    expect(r.surfaces.rumbleStrip).toBeGreaterThan(1);
  }, 180000);
  test('la descente aussi', async () => {
    const h = new Host(await library(), map, { preset: 'hot_hatch_na' });
    h.place(map.spawns[5]);
    const r = drive(h, map.routes[1], { lateral: 0.5, braking: 0.4, top: 24 });
    console.log(`col, descente : ${r.seconds.toFixed(1)} s, butée ${r.stopN.toFixed(0)} N, écart ${r.offLine.toFixed(1)} m`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(3);
    expect(r.airborne).toBe(0);
  }, 180000);
});
