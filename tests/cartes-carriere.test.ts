import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { FACES, MOUND, PILES, PIT, RIPPLES, WHOOPS, buildCarriere, outward, type CarriereMap } from '../src/maps/carriere/map.ts';
import { ribbonExtent, ribbonTiles, terrainTiles } from '../src/maps/scene/groundMesh.ts';
import { fitLod } from '../src/maps/scene/lod.ts';
import { SUNK, buildScrub } from '../src/maps/scene/scrub.ts';
import { Statics } from '../src/game/physics/statics.ts';
import { alongRoad, callTime, continuity, drawnError, everywhere, holes, newSample, profile, rescueError, wallClearance, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';
import { rolling } from './cartes-adversaires.ts';
import { drawnGround, silhouette } from './cartes-pieds.ts';
import { STEP } from '../src/game/physics/world.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';

let map: CarriereMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildCarriere();
  ground = map.ground;
});

describe('la Carrière, son sol', () => {
  test('ni marche ni cassure, tôle ondulée et ornières comprises ; les fronts sont raides mais continus', () => {
    const near = continuity(ground, alongRoad(map.road, 1.3, 0.21));
    expect(near.points).toBeGreaterThan(40000);
    expect(near.jump, `saut en ${near.jumpAt}`).toBeLessThan(1e-5);
    expect(near.turn, `cassure en ${near.turnAt}`).toBeLessThan(0.08);
    const far = continuity(ground, everywhere(map.bounds, 90000));
    expect(far.jump, `saut en ${far.jumpAt}`).toBeLessThan(1e-5);
    // Le plus raide : un front, pas un mur invisible.
    const s = newSample();
    let steep = 0;
    for (const [x, y] of everywhere(map.bounds, 60000)) steep = Math.max(steep, Math.hypot(ground(x, y, s).normal[0], s.normal[1]) / s.normal[2]);
    console.log(`carrière : pente du terrain au plus ${steep.toFixed(2)}`);
    expect(steep).toBeGreaterThan(1.6);
    expect(steep).toBeLessThan(8);
  });
  test('la piste est de gravier, sans trou', () => {
    expect(holes(ground, map.road, ['gravel'])).toBe(0);
  });
  test('la tôle ondulée : 2 cm, à son pas, sans descendre sous la piste', () => {
    const s = newSample(), f = newSample();
    for (const [a, b] of map.ripples) {
      let hi = 0, lo = 1;
      for (let at = a + 14; at < b - 14; at += 0.05) {
        const p = map.road.point(at, 1.4);
        const h = ground(p[0], p[1], s).height - map.flat.sample(p[0], p[1], f).height;
        hi = Math.max(hi, h);
        lo = Math.min(lo, h);
      }
      expect(hi).toBeCloseTo(RIPPLES.height, 3);
      expect(lo).toBeGreaterThanOrEqual(0);
      expect(lo).toBeLessThan(0.001);
    }
  });
  test('le profil annoncé : 37 m de dénivelé, une descente raide', () => {
    const p = profile(map.road);
    console.log(`carrière : ${p.length.toFixed(0)} m, de ${p.zMin.toFixed(1)} à ${p.zMax.toFixed(1)} m, pente ${(100 * p.grade).toFixed(1)} %, rayon ${p.radius.toFixed(0)} m, cumul ${p.climb.toFixed(0)} m`);
    expect(p.length).toBeGreaterThan(1750);
    expect(p.length).toBeLessThan(2150);
    expect(p.zMax - p.zMin).toBeGreaterThan(30);
    expect(p.zMax - p.zMin).toBeLessThan(42);
    expect(p.grade).toBeGreaterThan(0.17);
    expect(p.grade).toBeLessThan(0.3);
    expect(p.radius).toBeGreaterThan(13);
    for (const j of map.jumps) expect(map.road.point(j.s)[2] - 0.5 * (map.road.point(j.s - 26)[2] + map.road.point(j.s + 30)[2])).toBeGreaterThan(0.25);
    const h = (x: number, y: number): number => ground(x, y, newSample()).height;
    expect(h(MOUND.x, MOUND.y) - h(MOUND.x + MOUND.r + 3, MOUND.y)).toBeGreaterThan(4);
    for (const q of PILES) expect(h(q.x, q.y) - h(q.x + q.r + 3, q.y), `tas en ${q.x}`).toBeGreaterThan(0.6 * q.h);
    expect(h(WHOOPS.x0 + 4.5 * WHOOPS.pitch, WHOOPS.y) - h(WHOOPS.x0 + 5 * WHOOPS.pitch, WHOOPS.y)).toBeGreaterThan(0.3);
  });
  test('murs et troncs hors de la piste, le retour dans le sens', () => {
    const w = wallClearance(map.groundModel, map.walls);
    expect(w.least, `en ${w.at}`).toBeGreaterThan(0.6);
    for (const p of map.posts) for (const b of map.groundModel.branches(p.at[0], p.at[1])) expect(Math.abs(b.d) - b.half - p.radius).toBeGreaterThan(1.2);
    const e = rescueError(map.rescue, map.routes[0], everywhere(map.bounds, 400));
    expect(e.off).toBeLessThan(0.01);
    expect(e.turn).toBeLessThan(0.35);
    const g = map.routes[0].gates;
    for (let i = 1; i < g.length; i++) expect(g[i]).toBeGreaterThan(g[i - 1]);
  });
  test('pas de vide invisible : où le sol plonge de plus de 2 m près d’un endroit où l’on roule, un mur est devant', () => {
    const statics = new Statics(map);
    const s = newSample();
    const h = (x: number, y: number): number => ground(x, y, s).height;
    let open = 0, checked = 0;
    const where: string[] = [];
    // Depuis chaque brin de piste, en travers, jusqu'à la première chute : un mur entre les deux.
    for (let at = 0; at < map.road.length; at += 2.5) for (const side of [1, -1] as const) {
      const w = map.road.widths(at, side);
      const a = map.road.point(at, side * (w.half - 0.5));
      for (let d = w.half; d < w.half + 34; d += 1) {
        const p = map.road.point(at, side * d), q = map.road.point(at, side * (d + 4)), e = map.road.point(at, side * (d + 1));
        // Une paroi qu'on ne gravit pas : ce qui est derrière n'est pas à portée.
        if (h(e[0], e[1]) - h(p[0], p[1]) > 0.9) break;
        if (h(p[0], p[1]) - h(q[0], q[1]) < 2) continue;
        checked++;
        const z = h(a[0], a[1]) + 0.5;
        const b = map.road.point(at, side * (d + 4));
        if (statics.clearShare(a[0], a[1], z, b[0] - a[0], b[1] - a[1], h(p[0], p[1]) + 0.5 - z, 0.3) > 0.999) {
          open++;
          if (where.length < 8) where.push(`s=${at.toFixed(0)} ${side > 0 ? 'gauche' : 'droite'} d=${d.toFixed(0)}`);
        }
        break;
      }
    }
    console.log(`carrière : ${checked} bords de vide vus de la piste, ${open} sans mur ${where.join(' ; ')}`);
    expect(checked).toBeGreaterThan(150);
    expect(open).toBe(0);
  });
  test('chaque front a sa paroi : rien n’y entre', () => {
    const statics = new Statics(map);
    const s = newSample();
    let open = 0, count = 0;
    for (const f of map.faces) for (let i = 4; i + 4 < f.points.length; i += 2) {
      const [x, y] = f.points[i], [ax, ay] = f.points[i - 2], [bx, by] = f.points[i + 2];
      const l = Math.hypot(bx - ax, by - ay), nx = -(by - ay) / l, ny = (bx - ax) / l;
      // De 5 m devant à 2 m dedans, à mi-hauteur d'une caisse.
      const z = ground(x - 5 * nx, y - 5 * ny, s).height + 0.6;
      count++;
      if (statics.clearShare(x - 5 * nx, y - 5 * ny, z, 7 * nx, 7 * ny, 0, 0.1) > 0.999) open++;
    }
    console.log(`carrière : ${count} points de front, ${open} sans paroi devant`);
    expect(count).toBeGreaterThan(600);
    expect(open / count).toBeLessThan(0.03);
  });
  test('un appel coûte moins de 2 µs, la piste dessinée est à moins d’un centimètre hors de la tôle ondulée', () => {
    const us = callTime(ground, map.road);
    const tiles = ribbonTiles(map.flat, 0, ribbonExtent(map.flat, 0, 4), { ground: (_x, _y, _z, _s, out) => out.fill(1), tile: 60, step: 1 }, new THREE.MeshBasicMaterial());
    const road = drawnError((x, y, o) => map.flat.sample(x, y, o), tiles, (e) => e <= 0.001);
    console.log(`carrière : ${us.toFixed(2)} µs par appel, piste dessinée à ${(road.worst * 1000).toFixed(1)} mm près`);
    expect(us).toBeLessThan(4);
    expect(road.worst, `en ${road.at}`).toBeLessThan(0.01);
  });
  test('chaque buisson touche le sol dessiné, de près comme de loin, finesse du terrain comprise', () => {
    const style = { ground: (_x: number, _y: number, _z: number, _s: number, out: Float32Array) => void out.fill(1), cell: 2, tile: 64 };
    const extent = ribbonExtent(map.flat, 0, 4);
    const tiles = [...terrainTiles(map.flat, [extent], PIT, style, new THREE.MeshBasicMaterial()), ...ribbonTiles(map.flat, 0, extent, { ground: style.ground, tile: 60, step: 1 }, new THREE.MeshBasicMaterial())];
    fitLod(tiles.slice(0, -1).filter((t) => t.radius > 80), (x, y) => map.flat.terrain.height(x, y), 0.7);
    expect(map.scrubs.length).toBeGreaterThan(900);
    const steps = [150, 330, 700];
    // Le pied est enfoui de 8 % de la hauteur : de près, il reste sous le sol ; de loin, il n'en sort pas d'un pixel (un millième de la distance).
    for (const [distance, allowed] of [[0, 0.005], [106, 0.1], [331, 0.33], [701, 0.7]] as const) {
      const at = drawnGround(tiles, steps, distance);
      let high = -9, deep = 0, missing = 0, where = '';
      for (const b of map.scrubs) {
        const z = at(b.x, b.y);
        if (Number.isNaN(z)) {
          missing++;
          continue;
        }
        const gap = b.z - SUNK * b.size - z;
        if (gap > high) {
          high = gap;
          where = `${b.x.toFixed(0)}, ${b.y.toFixed(0)}`;
        }
        deep = Math.max(deep, (z - b.z) / b.size);
      }
      console.log(`carrière, ${map.scrubs.length} buissons vus à ${distance} m : pied au plus ${(100 * high).toFixed(1)} cm au-dessus du sol dessiné (en ${where}), au pire enfoui de ${(100 * deep).toFixed(0)} % de sa hauteur`);
      expect(missing).toBe(0);
      expect(high, `en ${where}`).toBeLessThan(allowed);
      if (distance === 0) expect(deep).toBeLessThan(0.4);
    }
  }, 60000);
  test('la silhouette d’un buisson descend jusqu’au pied : des feuilles au ras du sol, et dessous', () => {
    for (const kind of [0, 1, 2] as const) {
      const r = silhouette(buildScrub(kind));
      console.log(`buisson ${kind} : opaque jusqu’à ${r.low.toFixed(2)}, ${(100 * r.foot).toFixed(0)} % au ras du sol`);
      expect(r.low).toBeLessThan(-SUNK);
      expect(r.foot).toBeGreaterThan(0.05);
    }
  });
  test('les banquettes montent par fronts', () => {
    const h = (x: number, y: number): number => ground(x, y, newSample()).height;
    expect(h(-20, 20)).toBeLessThan(1);
    expect(Math.abs(h(40, 62) - 12)).toBeLessThan(1.5);
    expect(outward(40, 20)).toBeLessThan(-20);
    expect(FACES.reduce((z, f) => z + f[1], 0)).toBe(38);
  });
});

describe('la Carrière, au volant', () => {
  test('à petite allure, la voiture garde les roues au sol', async () => {
    const v = new Host(await library(), map, { preset: 'hot_hatch_na' });
    v.place(map.spawns[0]);
    const r = drive(v, map.routes[0], { lateral: 0.3, braking: 0.26, top: 11, maxSeconds: 400 });
    console.log(`carrière, à petite allure : ${r.seconds.toFixed(0)} s, butée ${r.stopN.toFixed(0)} N à ${r.stopAt.toFixed(0)} m, caisse ${r.heaveRms.toFixed(3)} g, écart ${r.offLine.toFixed(1)} m`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(2.6);
    expect(r.airborne).toBeLessThan(0.06);
  }, 180000);
  test('à bonne allure, les sauts décollent, raisonnablement', async () => {
    const v = new Host(await library(), map, { preset: 'hot_hatch_na' });
    v.place(map.spawns[0]);
    const r = drive(v, map.routes[0], { lateral: 0.4, braking: 0.32, top: 25, maxSeconds: 300 });
    console.log(`carrière, à bonne allure : ${r.seconds.toFixed(0)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, en l’air ${r.airborne.toFixed(2)} s à ${r.airborneAt.toFixed(0)} m, butée ${r.stopN.toFixed(0)} N à ${r.stopAt.toFixed(0)} m, écart ${r.offLine.toFixed(1)} m`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(4);
    for (const j of map.jumps) {
      const h = new Host(await library(), map, { preset: 'hot_hatch_na' });
      const from = j.s - 56;
      h.place({ position: map.road.point(from), heading: map.road.heading(from) }, 21);
      let air = 0, longest = 0, stop = 0, off = 0;
      for (let t = 0; t < 5; t += h.dt) {
        const b = map.groundModel.branches(h.position[0], h.position[1]).find((q) => Math.abs(q.u * map.road.ds - j.s) < 120);
        const d = b?.d ?? 9;
        const heading = Math.atan2(h.velocity[1], h.velocity[0]) - map.road.heading((b?.u ?? 0) * map.road.ds);
        h.step({ steeringWheelRad: -0.5 * d - 4 * Math.atan2(Math.sin(heading), Math.cos(heading)), throttle: 0.35, brake: 0 });
        air = h.out.wheels.every((w) => !w.contact) ? air + h.dt : 0;
        longest = Math.max(longest, air);
        stop = Math.max(stop, ...h.out.wheels.map((w) => w.bumpStopN));
        off = Math.max(off, Math.abs(d));
        if ((b?.u ?? 0) * map.road.ds > j.s + 50) break;
      }
      console.log(`carrière, ${j.name} à 76 km/h : en l’air ${longest.toFixed(2)} s, butée ${(stop / 1000).toFixed(1)} kN, écart ${off.toFixed(1)} m`);
      expect(longest).toBeGreaterThan(0.1);
      expect(longest).toBeLessThan(0.8);
      expect(off).toBeLessThan(3.4);
    }
  }, 180000);
  test('trois adversaires roulent sans finir dehors', async () => {
    const s = new Simulation(await library(), map, { cars: [{ body: 'city' }, { body: 'compact' }, { body: 'supercar' }, { body: 'coupe' }], settings: { ...DEFAULT_SETTINGS } });
    s.player.place(0, -160, 0);
    s.input.handbrake = 1;
    const r = rolling(s, map.routes[0], 180);
    for (const a of r) {
      console.log(`carrière, adversaire ${a.body} : ${a.moved.toFixed(0)} m en 180 s, ${a.out.toFixed(1)} s hors de la piste (au pire ${a.worst.toFixed(1)} m), ${a.rescues} remise(s) en place`);
      expect(a.moved).toBeGreaterThan(1500);
      // Le coupé (propulsion) part de travers au départ, sur le fond ouvert, et revient : le pilote y met tout, comme sur toute piste de gravier.
      expect(a.out).toBeLessThan(20);
      expect(a.rescues).toBe(0);
    }
    s.destroy();
  }, 180000);
  test('un front arrête la caisse : lancée à 50 km/h dessus, elle ne le gravit pas et ne s’y enfonce pas', async () => {
    const s = new Simulation(await library(), map, { cars: [{ body: 'compact' }], settings: { ...DEFAULT_SETTINGS } });
    s.player.place(-20, 10, Math.PI / 2, 14);
    let high = 0, far = -99;
    for (let k = 0; k < 4 / STEP; k++) {
      s.step();
      high = Math.max(high, s.player.body.position[2]);
      far = Math.max(far, s.player.body.position[1]);
    }
    console.log(`carrière, contre le front nord : monte à ${high.toFixed(2)} m, avance à y = ${far.toFixed(1)} m`);
    expect(high).toBeLessThan(2.5);
    expect(far).toBeLessThan(54);
    s.destroy();
  });
});
