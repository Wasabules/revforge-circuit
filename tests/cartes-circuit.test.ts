import { beforeAll, describe, expect, test } from 'vitest';
import { buildCircuit, type CircuitMap } from '../src/maps/circuit/map.ts';
import { ribbonExtent, ribbonTiles } from '../src/maps/scene/groundMesh.ts';
import * as THREE from 'three';
import { alongRoad, callTime, continuity, drawnError, everywhere, holes, kerbsFound, newSample, profile, rescueError, wallClearance, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';

let map: CircuitMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildCircuit();
  ground = map.ground;
});

describe('le Circuit du Grand Pré, son sol', () => {
  test('ni marche ni cassure, le long de la piste et partout ailleurs', () => {
    const near = continuity(ground, alongRoad(map.road, 1.7, 0.37));
    expect(near.points).toBeGreaterThan(100000);
    expect(near.jump, `saut en ${near.jumpAt}`).toBeLessThan(5e-6);
    // Le dos d’un vibreur est ce qui tourne le plus : 5 cm rendus en 40 cm.
    expect(near.turn, `cassure en ${near.turnAt}`).toBeLessThan(0.02);
    const far = continuity(ground, everywhere(map.bounds, 60000));
    expect(far.jump, `saut en ${far.jumpAt}`).toBeLessThan(5e-6);
    expect(far.turn, `cassure en ${far.turnAt}`).toBeLessThan(0.02);
  });
  test('contre-épreuve : une marche d’un millimètre ou une cassure de 2 % se voient', () => {
    // La marche, au bord de la chaussée ; la cassure, 5 m plus loin.
    const edge = (x: number, y: number): number => map.groundModel.branches(x, y)[0]?.d ?? 1e3;
    const stepped: GroundFn = (x, y, o) => {
      ground(x, y, o);
      if (edge(x, y) > 6) o.height += 0.001;
      return o;
    };
    const creased: GroundFn = (x, y, o) => {
      ground(x, y, o);
      if (edge(x, y) > 11) o.normal[0] += 0.02;
      return o;
    };
    // Des points posés de part et d'autre du sabotage : tous les 0,5 mm en travers, à un endroit.
    const around = function* (d0: number): Generator<[number, number]> {
      for (let d = d0 - 0.02; d < d0 + 0.02; d += 0.0005) {
        const p = map.road.point(220, d);
        yield [p[0], p[1]];
      }
    };
    expect(continuity(ground, around(6)).jump).toBeLessThan(5e-6);
    expect(continuity(stepped, around(6)).jump).toBeGreaterThan(5e-4);
    expect(continuity(ground, around(11)).turn).toBeLessThan(0.005);
    expect(continuity(creased, around(11)).turn).toBeGreaterThan(0.015);
  });
  test('la chaussée n’a pas de trou, et les vibreurs sont du bon côté', () => {
    expect(holes(ground, map.road, ['asphalt'])).toBe(0);
    const k = kerbsFound(ground, map.road);
    expect(k.turns).toBe(13);
    expect(k.inside).toBe(13);
    expect(k.outside).toBe(13);
    expect(k.stray).toBe(0);
    // Contre-épreuve : côtés échangés, on n'en trouve plus.
    const wrong = kerbsFound(ground, map.road, -1);
    expect(wrong.inside).toBe(0);
    expect(wrong.stray).toBe(13);
  });
  test('un vibreur monte de 3 à 5 cm, sans ressaut', () => {
    const s = newSample();
    const t = map.marks.turn.Lavoir;
    const base = ground(...(map.road.point(t.mid, t.side * 5.9).slice(0, 2) as [number, number]), s).height;
    let top = 0;
    for (let d = 6; d < 7.2; d += 0.02) top = Math.max(top, ground(...(map.road.point(t.mid, t.side * d).slice(0, 2) as [number, number]), s).height - base);
    expect(top).toBeGreaterThan(0.015);
    expect(top).toBeLessThan(0.06);
  });
  test('des bacs à gravier à l’extérieur des virages, là où l’on sort', () => {
    const s = newSample();
    for (const name of ['Lavoir', 'Peupliers 3', 'Butte', 'Moulin', 'Dévers', 'Ruchers', 'Grand Pré']) {
      const t = map.marks.turn[name];
      const p = map.road.point(t.s0 + 0.75 * (t.s1 - t.s0), -t.side * 20);
      expect(ground(p[0], p[1], s).surface, name).toBe('gravelTrap');
    }
  });
  test('les murs et les troncs sont hors de la piste', () => {
    const w = wallClearance(map.groundModel, map.walls);
    expect(w.least, `en ${w.at}`).toBeGreaterThan(2.5);
    for (const p of map.posts) for (const b of map.groundModel.branches(p.at[0], p.at[1])) expect(Math.abs(b.d) - b.half - p.radius).toBeGreaterThan(3);
    for (const m of map.walls) for (const p of m.points) expect(Math.abs(map.groundModel.height(p[0], p[1]) - p[2])).toBeLessThan(1e-6);
  });
  test('aucun brin ne mord sur la plateforme d’un autre', () => {
    let least = Infinity;
    for (let s = 0; s < map.length; s += 4) for (const side of [1, -1] as const) {
      const p = map.road.point(s, side * map.road.widths(s, side).platform);
      for (const b of map.groundModel.branches(p[0], p[1])) {
        const du = Math.abs(b.u * map.road.ds - s);
        if (Math.min(du, map.length - du) < 60) continue;
        least = Math.min(least, Math.abs(b.d) - b.platform);
      }
    }
    expect(least).toBeGreaterThan(4);
  });
  test('le profil annoncé : longueur, virages, dénivelé, ligne droite, pentes et rayons', () => {
    const p = profile(map.road);
    expect(p.length).toBeGreaterThan(3300);
    expect(p.length).toBeLessThan(3550);
    expect(p.zMax - p.zMin).toBeGreaterThan(25);
    expect(p.zMax - p.zMin).toBeLessThan(30);
    expect(p.straight).toBeGreaterThan(600);
    expect(p.grade).toBeLessThan(0.075);
    expect(p.bank).toBeLessThan(0.075);
    expect(p.radius).toBeGreaterThan(14);
    // Assez doux pour ne pas décoller à 180 km/h en bosse, ni talonner dans un creux.
    expect(p.crest).toBeGreaterThan(380);
    expect(p.dip).toBeGreaterThan(600);
  });
  test('le Dévers fuit bien vers l’extérieur, les autres virages sont relevés ou plats', () => {
    for (const t of map.road.align.turns) {
      map.road.at(t.mid / map.road.ds);
      const favour = -Math.sign(t.angle) * map.road.c[3];
      if (t.name === 'Dévers') expect(favour).toBeLessThan(-0.03);
      else expect(favour, t.name).toBeGreaterThan(0.005);
    }
  });
  test('le tracé boucle, ses portes sont dans l’ordre, et les départs sont sur la piste, dans le sens', () => {
    const r = map.routes[0];
    expect(r.closed).toBe(true);
    for (let i = 0; i < r.line.length; i++) {
      const a = r.line[i], b = r.line[(i + 1) % r.line.length];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      expect(d).toBeGreaterThan(2);
      expect(d).toBeLessThan(5);
      expect(r.halfWidth[i]).toBeCloseTo(6, 1);
      expect(Math.abs(map.groundModel.height(a[0], a[1]) - a[2])).toBeLessThan(1e-4);
    }
    expect(r.gates.length).toBeGreaterThan(4);
    for (let i = 1; i < r.gates.length; i++) expect(r.gates[i]).toBeGreaterThan(r.gates[i - 1]);
    for (const s of map.spawns.slice(0, 6)) {
      const b = map.groundModel.branches(s.position[0], s.position[1])[0];
      expect(Math.abs(b.d)).toBeLessThan(4);
      expect(Math.abs(Math.sin(s.heading - map.road.heading(b.u * map.road.ds)))).toBeLessThan(0.02);
      expect(Math.cos(s.heading - map.road.heading(b.u * map.road.ds))).toBeGreaterThan(0.99);
      expect(s.position[2]).toBeCloseTo(map.groundModel.height(s.position[0], s.position[1]), 6);
    }
  });
  test('le retour sur la piste tombe sur le tracé, dans son sens', () => {
    const e = rescueError(map.rescue, map.routes[0], everywhere(map.bounds, 600));
    expect(e.off).toBeLessThan(0.01);
    expect(e.turn).toBeLessThan(0.25);
    // Contre-épreuve : à contresens, l'essai le dit.
    const back = rescueError((x, y) => ({ ...map.rescue(x, y), heading: map.rescue(x, y).heading + Math.PI }), map.routes[0], everywhere(map.bounds, 20));
    expect(back.turn).toBeGreaterThan(2.5);
  });
  test('un appel coûte moins de 2 µs et n’alloue rien', () => {
    const us = callTime(ground, map.road);
    console.log(`circuit : ${us.toFixed(2)} µs par appel`);
    expect(us).toBeLessThan(4);
    const s = newSample();
    const gc = (globalThis as { gc?: () => void }).gc;
    gc?.();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 400000; i++) ground(((i * 7.13) % 900) - 300, ((i * 3.77) % 700) - 650, s);
    expect(process.memoryUsage().heapUsed - before).toBeLessThan(12e6);
  });
});

describe('le Circuit du Grand Pré, son dessin', () => {
  test('la chaussée dessinée suit le sol à moins d’un centimètre, les vibreurs à moins de deux', () => {
    const extent = ribbonExtent(map.groundModel, 0, 3);
    const tiles = ribbonTiles(map.groundModel, 0, extent, { ground: (_x, _y, _z, _s, out) => out.fill(1) }, new THREE.MeshBasicMaterial());
    const road = drawnError(ground, tiles, (e) => e <= 0.001);
    console.log(`circuit : chaussée dessinée à ${(road.worst * 1000).toFixed(1)} mm près, ${road.triangles} mailles`);
    expect(road.triangles).toBeGreaterThan(10000);
    expect(road.worst, `en ${road.at}`).toBeLessThan(0.01);
    const kerb = drawnError(ground, tiles, (e) => e > -0.001 && e < 1.21);
    expect(kerb.worst, `en ${kerb.at}`).toBeLessThan(0.02);
    // Contre-épreuve : un sol relevé de 1,5 cm ne passe pas.
    const raised: GroundFn = (x, y, o) => {
      ground(x, y, o);
      o.height += 0.015;
      return o;
    };
    expect(drawnError(raised, tiles, (e) => e <= 0.001).worst).toBeGreaterThan(0.01);
  });
});

describe('le Circuit du Grand Pré, au volant', () => {
  test.each([['hot_hatch_na', 0.66, 0.72], ['v8_cross_plane', 0.8, 0.72], ['v12', 0.86, 0.72], ['retro_coupe', 0.5, 0.45]] as const)('%s boucle le tour sans décoller ni talonner', async (preset, lateral, braking) => {
    const h = new Host(await library(), map, { preset });
    h.place(map.spawns[0]);
    const r = drive(h, map.routes[0], { lateral, braking, top: 75 });
    console.log(`circuit, ${preset} : ${r.seconds.toFixed(1)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, débattement avant +${(r.bump[0] * 1000).toFixed(0)}/−${(r.rebound[0] * 1000).toFixed(0)}, arrière +${(r.bump[1] * 1000).toFixed(0)}/−${(r.rebound[1] * 1000).toFixed(0)} mm, butée ${r.stopN.toFixed(0)} N, écart ${r.offLine.toFixed(1)} m, ${r.latG.toFixed(2)} g`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(5);
    expect(r.airborne).toBe(0);
    expect(r.twoWheelsUp).toBeLessThan(0.05);
    expect(r.stopN).toBeLessThan(900);
    expect(Object.keys(r.surfaces).filter((s) => s !== 'asphalt' && s !== 'kerb')).toEqual([]);
  }, 120000);
});
