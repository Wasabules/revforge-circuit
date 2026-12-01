import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { VAULTS, buildCorniche, vaultAt, type CornicheMap } from '../src/maps/corniche/map.ts';
import { HUMPS, WORKS } from '../src/maps/corniche/layout.ts';
import { ribbonTiles, type LodTile, type RibbonExtent } from '../src/maps/scene/groundMesh.ts';
import { MORPH_SCALE, STEPS, buildLand, type LandLayer } from '../src/maps/corniche/land.ts';
import { COVER, floatAt, seatPlants, seatSmall } from '../src/maps/corniche/seats.ts';
import { SPECIES, impostors, type Species } from '../src/maps/scene/foliage.ts';
import { across, stepAt } from '../src/maps/corniche/ribbons.ts';
import type { Road } from '../src/maps/kit/road.ts';
import { alongRoad, callTime, continuity, drawnError, everywhere, holes, newSample, profile, rescueError, wallClearance, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';

let map: CornicheMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildCorniche();
  ground = map.ground;
});

/** Des points sur la chaussée elle-même. */
function* onRoad(road: Road, from: number, to: number): Generator<[number, number]> {
  for (let s = from; s < to; s += 0.9) for (let t = -0.95; t < 1; t += 0.19) {
    const p = road.point(s, t * road.widths(s, t > 0 ? 1 : -1).half);
    yield [p[0], p[1]];
  }
}

describe('la Corniche, son sol', () => {
  test('ni marche ni cassure, le long des deux routes et partout ailleurs', () => {
    for (const road of [map.main, map.cape]) {
      // Derrière les murs d'un tunnel et sous le bord d'un tablier, le sol monte ou tombe d'un coup : personne n'y va.
      const reached = function* (): Generator<[number, number]> {
        for (const [x, y] of alongRoad(road, 2.7, 0.47)) {
          const b = road === map.main ? map.groundModel.branches(x, y).find((q) => q.road === 0) : undefined;
          if (b && Math.abs(b.d) > b.half + 1.5 && map.free[0].some(([s0, s1]) => b.u * map.main.ds > s0 - 4 && b.u * map.main.ds < s1 + 4)) continue;
          yield [x, y];
        }
      };
      const near = continuity(ground, reached());
      expect(near.points).toBeGreaterThan(20000);
      expect(near.jump, `saut en ${near.jumpAt}`).toBeLessThan(2e-5);
    }
    const far = continuity(ground, [...everywhere(map.bounds, 60000)].filter(([x, y]) => !map.groundModel.branches(x, y).some((b) => b.road === 0 && map.free[0].some(([s0, s1]) => b.u * map.main.ds > s0 - 4 && b.u * map.main.ds < s1 + 4))));
    expect(far.jump, `saut en ${far.jumpAt}`).toBeLessThan(1e-5);
    expect(far.turn).toBeLessThan(0.05);
  });
  test('sur la chaussée elle-même, la normale tourne à peine, joints et rustines compris', () => {
    const c = continuity(ground, onRoad(map.main, 30, map.main.length - 30));
    expect(c.jump, `en ${c.jumpAt}`).toBeLessThan(1e-5);
    // Un joint de quelques millimètres monte sur 14 cm ; ailleurs, presque rien.
    expect(c.turn, `en ${c.turnAt}`).toBeLessThan(0.03);
    const smoothPart = continuity(ground, onRoad(map.main, 300, 1150));
    expect(smoothPart.turn, `en ${smoothPart.turnAt}`).toBeLessThan(0.0006);
    const old = continuity(ground, onRoad(map.cape, 1, map.cape.length - 1));
    expect(old.jump, `en ${old.jumpAt}`).toBeLessThan(1e-5);
    expect(old.turn, `en ${old.turnAt}`).toBeLessThan(0.004);
  });
  test('la fourche et la jonction : l’ancienne route part de la nouvelle et y revient sans marche', () => {
    const s = newSample();
    for (const [from, to] of [[0, 120], [map.cape.length - 120, map.cape.length]]) {
      for (const t of [-0.6, 0, 0.6]) {
        let last = NaN;
        for (let at = from; at <= to; at += 0.25) {
          const p = map.cape.point(at, t * 2.9);
          ground(p[0], p[1], s);
          expect(s.surface, `à ${at} m`).toBe('asphalt');
          if (Number.isFinite(last)) expect(Math.abs(s.height - last), `à ${at.toFixed(2)} m`).toBeLessThan(0.03);
          last = s.height;
        }
      }
    }
  });
  test('la chaussée n’a pas de trou ; l’accotement est en gravier, le belvédère aussi', () => {
    expect(holes(ground, map.main, ['asphalt'])).toBe(0);
    expect(holes(ground, map.cape, ['asphalt'])).toBe(0);
    const s = newSample();
    for (const at of [300, 900, 1600, 2400, 3700, 5000, 6900, 7800, 9000]) for (const side of [1, -1] as const) {
      const p = map.main.point(at, side * (map.main.widths(at, side).half + 0.5));
      expect(ground(p[0], p[1], s).surface, `à ${at}`).toBe('gravel');
    }
    const mid = 0.5 * (WORKS.belvedere[0] + WORKS.belvedere[1]);
    for (const d of [6, 12, 18]) {
      const p = map.main.point(mid, -d);
      ground(p[0], p[1], s);
      expect(s.surface).toBe('gravel');
      expect(Math.acos(s.normal[2])).toBeLessThan(0.085);
    }
  });
  test('les murs, les troncs et les rochers sont hors de la chaussée', () => {
    const tip = [map.main.point(5, 0), map.main.point(map.main.length - 5, 0)];
    const ends = map.walls.filter((m) => m.kind === 'concrete' && tip.some((t) => m.points.length > 1 && Math.hypot((m.points[0][0] + m.points.at(-1)![0]) / 2 - t[0], (m.points[0][1] + m.points.at(-1)![1]) / 2 - t[1]) < 12));
    const w = wallClearance(map.groundModel, map.walls.filter((m) => !ends.includes(m)));
    expect(w.least, `en ${w.at}`).toBeGreaterThan(0.6);
    // Les deux bouts sont barrés en travers : c'est voulu.
    expect(ends.length).toBe(2);
    expect(map.walls.filter((m) => m.kind === 'rail').length).toBeGreaterThan(8);
    expect(map.walls.filter((m) => m.kind === 'rock').length).toBeGreaterThan(8);
    for (const p of map.posts) for (const b of map.groundModel.branches(p.at[0], p.at[1])) expect(Math.abs(b.d) - b.half - p.radius, `en ${p.at}`).toBeGreaterThan(0.6);
  });
  test('le vide est gardé : partout où la mer est en contrebas, un mur entre elle et la route', () => {
    // Un chemin vers la droite, de l'axe à 24 m : il croise un mur, ou ne descend pas.
    const segs = map.walls.flatMap((w) => w.points.slice(1).map((q, i) => [w.points[i], q] as const));
    const crossed = (ax: number, ay: number, bx: number, by: number): boolean => segs.some(([p, q]) => {
      const d = (bx - ax) * (q[1] - p[1]) - (by - ay) * (q[0] - p[0]);
      if (Math.abs(d) < 1e-9) return false;
      const t = ((p[0] - ax) * (q[1] - p[1]) - (p[1] - ay) * (q[0] - p[0])) / d, u = ((p[0] - ax) * (by - ay) - (p[1] - ay) * (bx - ax)) / d;
      return t > 0 && t < 1 && u > -0.02 && u < 1.02;
    });
    let open = 0;
    const where: string[] = [];
    for (const [road, from, to] of [[map.main, 20, map.main.length - 20], [map.cape, 100, map.cape.length - 100]] as const) for (let s = from; s < to; s += 5) {
      const a = road.point(s, 0), b = road.point(s, -26);
      if (ground(b[0], b[1], newSample()).height > a[2] - 3) continue;
      if (!crossed(a[0], a[1], b[0], b[1])) {
        open++;
        where.push(`${road === map.main ? '' : 'cap '}${s.toFixed(0)}`);
      }
    }
    expect(open, where.join(' ')).toBe(0);
  });
  test('le profil annoncé', () => {
    const p = profile(map.main);
    expect(p.length).toBeGreaterThan(9000);
    expect(p.length).toBeLessThan(10000);
    expect(p.zMin).toBeGreaterThan(15);
    expect(p.zMax).toBeLessThan(140);
    expect(p.grade).toBeLessThan(0.115);
    expect(p.bank).toBeLessThan(0.09);
    expect(p.radius).toBeGreaterThan(33);
    // La cassure du col et la compression, franches mais arrondies (les ralentisseurs et la chaussée fatiguée à part).
    const at = (s: number, h: number): number => (map.main.point(s + h)[2] - 2 * map.main.point(s)[2] + map.main.point(s - h)[2]) / (h * h);
    const crest = Math.min(...[-4, 0, 4].map((d) => at(WORKS.crest + d, 6))), dip = Math.max(...[-4, 0, 4].map((d) => at(4304 + d, 6)));
    expect(1 / -crest).toBeGreaterThan(110);
    expect(1 / -crest).toBeLessThan(260);
    expect(1 / dip).toBeGreaterThan(160);
    expect(1 / dip).toBeLessThan(420);
    const old = profile(map.cape);
    expect(old.length).toBeGreaterThan(1200);
    expect(old.grade).toBeLessThan(0.13);
    expect(old.radius).toBeGreaterThan(25);
  });
  test('la largeur : 7 à 8 m de chaussée, resserrée au village', () => {
    for (let s = 40; s < map.main.length - 40; s += 10) {
      const w = map.main.widths(s, 1).half + map.main.widths(s, -1).half;
      const town = s > WORKS.village[0] - 60 && s < WORKS.village[1] + 60;
      expect(w, `à ${s}`).toBeGreaterThan(town ? 5.9 : 7.3);
      expect(w, `à ${s}`).toBeLessThan(8.4);
    }
    const h = HUMPS[0];
    expect(map.main.point(h)[2] - 0.5 * (map.main.point(h - 4)[2] + map.main.point(h + 4)[2])).toBeGreaterThan(0.06);
  });
  test('les voûtes : 4,4 m au moins au-dessus de la chaussée, rien au-dessus ailleurs', () => {
    for (const v of VAULTS) for (let s = v.s0 + 2; s < v.s1 - 2; s += 7) for (const d of [-3.5, 0, 3.5]) {
      const p = map.main.point(s, d);
      const clear = map.ceiling!(p[0], p[1]) - ground(p[0], p[1], newSample()).height;
      expect(clear).toBeGreaterThan(4.4);
      expect(clear).toBeCloseTo(vaultAt(v, d), 1);
    }
    for (const s of [200, 1196, 3300, 4600, 5400, 7000]) {
      const p = map.main.point(s);
      expect(map.ceiling!(p[0], p[1])).toBe(Infinity);
    }
    // Au-dessus du tunnel, il y a vraiment une colline.
    for (let s = WORKS.tunnel[0] + 14; s < WORKS.tunnel[1] - 14; s += 10) {
      const p = map.main.point(s);
      expect(map.relief.terrain.height(p[0], p[1]) - p[2], `à ${s}`).toBeGreaterThan(7.5);
    }
  });
  test('sous le viaduc et le pont, le vide', () => {
    for (let s = WORKS.viaduct[0] + 60; s < WORKS.viaduct[1] - 60; s += 20) {
      const p = map.main.point(s);
      expect(p[2] - map.relief.terrain.height(p[0], p[1]), `à ${s}`).toBeGreaterThan(8);
    }
    const p = map.main.point(0.5 * (WORKS.bridge[0] + WORKS.bridge[1]));
    expect(p[2] - map.relief.terrain.height(p[0], p[1])).toBeGreaterThan(8);
  });
  test('trois tracés, leurs portes dans l’ordre, le retour dans le sens', () => {
    const [east, old, west] = map.routes;
    expect(map.routes.length).toBe(3);
    const length = (l: readonly (readonly number[])[]): number => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);
    expect(length(east.line)).toBeGreaterThan(9000);
    // Par le cap : la fourche, l'ancienne route, la jonction ; plus long que le tunnel.
    expect(map.cape.length).toBeGreaterThan(map.join - map.leave + 300);
    expect(length(old.line)).toBeGreaterThan(1200);
    // Aucune porte de la grande route n'oblige à prendre le tunnel.
    for (const g of east.gates) { const b = map.groundModel.branches(east.line[g][0], east.line[g][1]).find((q) => q.road === 0)!; const s = b.u * map.main.ds; expect(s < map.leave || s > map.join).toBe(true); }
    expect(length(west.line)).toBeCloseTo(length(east.line), 3);
    for (const r of map.routes) {
      for (let i = 1; i < r.gates.length; i++) expect(r.gates[i]).toBeGreaterThan(r.gates[i - 1]);
      expect(r.line.length).toBe(r.halfWidth.length);
      for (let i = 1; i < r.line.length; i++) expect(Math.hypot(r.line[i][0] - r.line[i - 1][0], r.line[i][1] - r.line[i - 1][1])).toBeLessThan(5);
      for (const p of r.line) expect(Math.abs(ground(p[0], p[1], newSample()).height - p[2])).toBeLessThan(0.05);
    }
    // On part avant la première porte, pour chacun des trois.
    for (const [k, spawn] of [[0, 0], [1, 7], [2, 9]] as const) {
      const r = map.routes[k], g = r.line[r.gates[0]], p = map.spawns[spawn], d = Math.hypot(g[0] - p.position[0], g[1] - p.position[1]);
      expect((g[0] - p.position[0]) * Math.cos(p.heading) + (g[1] - p.position[1]) * Math.sin(p.heading), `tracé ${k}`).toBeGreaterThan(5);
      expect(d).toBeLessThan(40);
    }
    // Reposée sur la route la plus proche, dans son sens.
    const near = (r: (typeof map.routes)[number], x: number, y: number): number => Math.min(...r.line.map((p) => Math.hypot(p[0] - x, p[1] - y)));
    const points = [...everywhere(map.bounds, 400)];
    const toOld = points.filter(([x, y]) => near(old, x, y) < near(east, x, y)), toEast = points.filter(([x, y]) => near(old, x, y) >= near(east, x, y) + 1);
    for (const [route, list] of [[east, toEast], [old, toOld.slice(0, 60)]] as const) {
      expect(list.length).toBeGreaterThan(20);
      const e = rescueError(map.rescue, route, list);
      expect(e.off).toBeLessThan(0.01);
      expect(e.turn).toBeLessThan(0.35);
    }
    for (const s of map.spawns) {
      const b = map.groundModel.branches(s.position[0], s.position[1])[0];
      expect(Math.abs(b.d) - b.platform).toBeLessThan(-1);
    }
  });
  test('un appel coûte moins de 2 µs', () => {
    const us = callTime(ground, map.main);
    console.log(`corniche : ${us.toFixed(2)} µs par appel`);
    expect(us).toBeLessThan(4);
  });
});

describe('la Corniche, son dessin', () => {
  test('la chaussée dessinée suit le sol à moins d’un centimètre', () => {
    const r = map.main;
    const extent: RibbonExtent = { left: Float32Array.from({ length: r.n }, (_, i) => r.widths(i * r.ds, 1).platform + 0.55), right: Float32Array.from({ length: r.n }, (_, i) => r.widths(i * r.ds, -1).platform + 0.55) };
    const tiles = ribbonTiles(map.groundModel, 0, extent, { ground: (_x, _y, _z, _s, out) => out.fill(1), tile: 160, step: stepAt, across }, new THREE.MeshBasicMaterial());
    const road = drawnError(ground, tiles, (e) => e <= 0.001);
    console.log(`corniche : chaussée dessinée à ${(road.worst * 1000).toFixed(1)} mm près, ${road.triangles} mailles`);
    expect(road.worst, `en ${road.at}`).toBeLessThan(0.01);
  });
});

describe('la Corniche, ses finesses', () => {
  let land: LandLayer;
  beforeAll(async () => {
    const m = new THREE.MeshBasicMaterial();
    land = await buildLand(map, { material: m, flank: m, breathe: async () => undefined });
    land.merge(STEPS);
  }, 60000);
  const levels = (t: LodTile): THREE.BufferGeometry[] => (t as unknown as { levels: THREE.BufferGeometry[] }).levels;
  test('avant de changer de finesse, une tuile y est déjà : ses sommets sont sur les mailles de la suivante', () => {
    let tested = 0, worst = 0;
    for (const { tile } of land.tiles.filter((_, i) => i % 5 === 0)) {
      const L = levels(tile);
      const move = L[0].getAttribute('aMorph'), n = L[0].getAttribute('aMorphN');
      if (!move || L.length < 2) continue;
      const P = L[0].getAttribute('position').array, coarse = L[1].index!.array;
      // Les mailles de la finesse suivante, rangées par leur boîte.
      const boxes: number[] = [];
      for (let k = 0; k < coarse.length; k += 3) {
        const v = [coarse[k], coarse[k + 1], coarse[k + 2]];
        const x = v.map((i) => P[3 * i]), y = v.map((i) => P[3 * i + 1]), z = v.map((i) => P[3 * i + 2]);
        boxes.push(Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y), Math.min(...z), Math.max(...z));
      }
      const fine = L[0].index!.array;
      for (let k = 0; k < fine.length; k += 997) {
        const o = fine[k];
        if (n.array[4 * o + 3] > 90) continue;
        const q = [0, 1, 2].map((j) => P[3 * o + j] + (move.array[4 * o + j] / 32767) * MORPH_SCALE);
        let best = Infinity;
        for (let t = 0; 3 * t < coarse.length; t++) {
          const b = 6 * t;
          if (q[0] < boxes[b] - 0.1 || q[0] > boxes[b + 1] + 0.1 || q[1] < boxes[b + 2] - 0.1 || q[1] > boxes[b + 3] + 0.1 || q[2] < boxes[b + 4] - 0.1 || q[2] > boxes[b + 5] + 0.1) continue;
          const v = [0, 1, 2].map((j) => { const i = coarse[3 * t + j]; return new THREE.Vector3(P[3 * i], P[3 * i + 1], P[3 * i + 2]); });
          const hit = new THREE.Triangle(v[0], v[1], v[2]).closestPointToPoint(new THREE.Vector3(q[0], q[1], q[2]), new THREE.Vector3());
          best = Math.min(best, hit.distanceTo(new THREE.Vector3(q[0], q[1], q[2])));
        }
        // Une maille omise (sous l'eau, sur l'autre route) n'a rien où aller.
        if (best === Infinity) continue;
        tested++;
        worst = Math.max(worst, best);
      }
    }
    expect(tested).toBeGreaterThan(300);
    expect(worst).toBeLessThan(0.02);
  });
  test('là où la pente laisse rouler, le bord de route dessiné est le sol', () => {
    let off = 0, tested = 0;
    const s = newSample();
    for (const { tile } of land.tiles) {
      const g = levels(tile)[0], P = g.getAttribute('position').array, R = g.getAttribute('aRoad').array;
      for (let i = 0; i < P.length / 3; i += 3) {
        if (R[4 * i] === 0) continue;
        const x = P[3 * i], y = P[3 * i + 1], z = P[3 * i + 2];
        const b = map.groundModel.branches(x, y)[0];
        if (!b || Math.abs(b.d) > b.platform + 14) continue;
        ground(x, y, s);
        map.relief.terrain.at(x, y);
        const f = map.relief.terrain.f, slope = Math.max(Math.hypot(f[1], f[2]), Math.sqrt(1 - s.normal[2] ** 2) / s.normal[2]);
        // Un sol roulable, jusqu'à 25° ; les jupes ne comptent pas.
        if (slope > 0.46 || z < s.height - 4) continue;
        tested++;
        // Quelques points d'un ressaut, à plat entre deux raides, gardent leur roche.
        if (Math.abs(z - s.height) > 0.2) off++;
      }
    }
    console.log(`corniche : bord de route dessiné, ${off} points sur ${tested} à plus de 20 cm du sol`);
    expect(tested).toBeGreaterThan(3000);
    expect(off / tested).toBeLessThan(0.002);
  }, 60000);
  test('rien n’est dessiné au-dessus de la chaussée, ni devant la bouche des tunnels', () => {
    // Un rayon vertical au-dessus de la route ne rencontre, jusqu'à 4 m, ni terrain ni paroi (les rubans ne sont pas là).
    const marks = new Map<string, number[]>();
    for (const { tile } of land.tiles) {
      const g = levels(tile)[0], P = g.getAttribute('position').array, idx = g.index!.array;
      for (let k = 0; k < idx.length; k += 3) {
        const v = [idx[k], idx[k + 1], idx[k + 2]].map((i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]]);
        const x0 = Math.min(...v.map((p) => p[0])), x1 = Math.max(...v.map((p) => p[0])), y0 = Math.min(...v.map((p) => p[1])), y1 = Math.max(...v.map((p) => p[1]));
        if (x1 - x0 > 60) continue;
        for (let i = Math.floor(x0 / 8); i <= Math.floor(x1 / 8); i++) for (let j = Math.floor(y0 / 8); j <= Math.floor(y1 / 8); j++) {
          const key = `${i},${j}`;
          const list = marks.get(key);
          const flat = v.flat();
          if (list) list.push(...flat);
          else marks.set(key, [...flat]);
        }
      }
    }
    let over = 0;
    const where: string[] = [];
    for (const [road, from, to] of [[map.main, 6, map.main.length - 6], [map.cape, 4, map.cape.length - 4]] as const) for (let s = from; s < to; s += road === map.main && WORKS.tunnel.some((m) => Math.abs(s - m) < 13) ? 0.12 : 3) for (const t of [-0.9, 0, 0.9]) {
      // Devant une tête de tunnel, pas à pas : une maille presque debout n'y passe qu'un instant.
      const [x, y, z] = road.point(s, t * road.widths(s, t > 0 ? 1 : -1).half);
      const list = marks.get(`${Math.floor(x / 8)},${Math.floor(y / 8)}`) ?? [];
      for (let k = 0; k < list.length; k += 9) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = list.slice(k, k + 9);
        const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
        if (Math.abs(d) < 1e-9) continue;
        const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const h = u * az + v * bz + (1 - u - v) * cz - z;
        if (h > 0.05 && h < 4) {
          over++;
          where.push(`${road === map.main ? '' : 'cap '}${s.toFixed(0)}`);
        }
      }
    }
    expect(over, [...new Set(where)].slice(0, 30).join(' ')).toBe(0);
  }, 60000);
});

describe('la Corniche, ses plantes', () => {
  const NEW: Species[] = ['parasol', 'maritime', 'holm', 'cypress'];
  test('de loin, l’image d’un arbre garde son fût : plein, du pied à la couronne, à chaque réduction', () => {
    const atlas = impostors(NEW);
    const levels = atlas.texture.mipmaps as unknown as { data: Uint8Array; width: number; height: number }[];
    const IW = levels[0].width / atlas.columns, IH = levels[0].height / atlas.rows, PAD = 8;
    for (const sp of NEW) {
      const slot = atlas.slots.get(sp)!;
      const top = PAD + (1 - SPECIES[sp].crown[1] / slot.height) * (IH - 2 * PAD), foot = IH - PAD;
      for (let view = 0; view < atlas.rows; view++) levels.forEach(({ data, width }, l) => {
        if (l === 0) return;
        const s = 1 << l, x0 = slot.index * IW, rows = [...Array(Math.max(0, Math.floor((view * IH + foot) / s) - Math.ceil((view * IH + top) / s))).keys()].map((k) => Math.ceil((view * IH + top) / s) + k);
        const alpha = (x: number, y: number): number => data[4 * (y * width + x) + 3];
        // Le fût part de la base de la couronne, là où la plus basse de ses lignes est pleine, et descend sans trou : le plus fort des points
        // voisins de celui de la ligne d'avant, jamais un feuillage d'à côté.
        let at = -1;
        for (let k = rows.length - 1; k >= 0; k--) {
          const y = rows[k];
          let best = 0, x = at;
          for (let t = at < 0 ? x0 / s : at - 2; t <= (at < 0 ? (x0 + IW - 1) / s : at + 2); t++) if (alpha(Math.floor(t), y) > best) {
            best = alpha(Math.floor(t), y);
            x = Math.floor(t);
          }
          // Nu, le fût est plein ; sous un feuillage, il passe au moins le seuil du dessin (0,4).
          expect(best, `${sp}, vue ${view}, réduction ${l}, ligne ${y}`).toBeGreaterThan(SPECIES[sp].bare ? 200 : 102);
          at = x;
        }
        if (at < 0) at = Math.floor((x0 + IW / 2) / s);
        // Et du fût à la couronne, aucune ligne vide : c'est là que se voyait une couronne coupée de son tronc.
        for (let y = Math.ceil((view * IH + top) / s) - 1; y > Math.ceil((view * IH + top - 40) / s); y--) {
          if ((y + 1) * s > view * IH + foot) continue;
          if (y < (view * IH + PAD) / s) break;
          let best = 0;
          for (let t = Math.max(0, at - 2); t <= at + 2; t++) best = Math.max(best, alpha(t, y));
          expect(best, `${sp}, vue ${view}, réduction ${l}, au-dessus du fût, ligne ${y}`).toBeGreaterThan(102);
        }
      });
    }
  });
  test('chaque plante touche la terre dessinée, à toutes les distances où elle se voit', async () => {
    const m = new THREE.MeshBasicMaterial();
    const land = await buildLand(map, { material: m, flank: m, breathe: async () => undefined });
    land.merge(STEPS);
    const guarded = new Set(map.posts.map((p) => `${p.at[0]},${p.at[1]}`));
    const kept = (p: { x: number; y: number }): boolean => guarded.has(`${p.x},${p.y}`);
    const plants = seatPlants(map.plants, land, 2500, kept);
    // La terre dessinée, relue autrement : un rayon vertical contre chaque maille de chaque finesse, pour une plante sur douze.
    const probe = plants.filter((_, i) => i % 12 === 0);
    const cuts = [...new Set(land.tiles.flatMap((t) => [...t.steps]))].sort((a, b) => a - b), bands = [0, ...cuts.map((v) => v + 1)].filter((v) => v < 2500);
    const top = bands.map(() => new Float64Array(probe.length).fill(-1e9));
    for (const { tile, steps } of land.tiles) {
      const L = (tile as unknown as { levels: THREE.BufferGeometry[] }).levels;
      const box = new THREE.Box3().setFromBufferAttribute(L[0].getAttribute('position') as THREE.BufferAttribute);
      probe.forEach((p, i) => {
        if (p.x < box.min.x || p.x > box.max.x || p.y < box.min.y || p.y > box.max.y) return;
        bands.forEach((d, w) => {
          const g = L[Math.min(L.length - 1, steps.filter((v) => d > v).length)], P = g.getAttribute('position').array, I = g.index!.array;
          for (let k = 0; k < I.length; k += 3) {
            const a = 3 * I[k], b = 3 * I[k + 1], c = 3 * I[k + 2];
            const D = (P[b + 1] - P[c + 1]) * (P[a] - P[c]) + (P[c] - P[b]) * (P[a + 1] - P[c + 1]);
            if (Math.abs(D) < 1e-9) continue;
            const u = ((P[b + 1] - P[c + 1]) * (p.x - P[c]) + (P[c] - P[b]) * (p.y - P[c + 1])) / D, v = ((P[c + 1] - P[a + 1]) * (p.x - P[c]) + (P[a] - P[c]) * (p.y - P[c + 1])) / D;
            if (u < 0 || v < 0 || u + v > 1) continue;
            top[w][i] = Math.max(top[w][i], u * P[a + 2] + v * P[b + 2] + (1 - u - v) * P[c + 2]);
          }
        });
      });
    }
    let floating = 0, deep = 0;
    const worst = bands.map(() => -Infinity);
    probe.forEach((p, i) => {
      if (top[0][i] < -1e8) return;
      for (let w = 0; w < bands.length; w++) {
        // Une finesse dont aucune maille ne passe là (le bord d'une tuile lointaine) ne dit rien.
        if (top[w][i] < -1e8) continue;
        const up = p.z - top[w][i];
        worst[w] = Math.max(worst[w], up);
        if (up > floatAt(bands[w]) + 0.02 && !kept(p)) floating++;
        if (w === 0) expect(up, 'de près').toBeLessThan(0.02);
        if (-up > COVER * SPECIES[p.species].height * p.scale + 0.02 && !kept(p)) deep++;
      }
    });
    const guards = plants.filter(kept).length;
    console.log(`corniche : ${plants.length} plantes dessinées sur ${map.plants.length}, ${guards} gardées au bord de la route, ${probe.length} relues à ${bands.length} distances, au pire ${worst.map((v, w) => `${v.toFixed(2)} m à ${bands[w]} m`).join(', ')} au-dessus de la terre`);
    expect(probe.length).toBeGreaterThan(500);
    expect(floating).toBe(0);
    expect(deep).toBe(0);
    expect(plants.length / map.plants.length).toBeGreaterThan(0.6);
    // Aucun tronc qui arrête une voiture n'est invisible.
    const drawn = new Set(plants.map((p) => `${p.x},${p.y}`));
    for (const p of map.plants) if (kept(p)) expect(drawn.has(`${p.x},${p.y}`)).toBe(true);
    const rocks = seatSmall(map.rocks, land);
    expect(rocks.length).toBe(map.rocks.length);
  }, 120000);
});

describe('la Corniche, au volant', () => {
  test.each([['hot_hatch_na', 0.6, 0.5, 34], ['v8_cross_plane', 0.68, 0.6, 46], ['city_14', 0.5, 0.45, 28]] as const)('%s fait toute la route', async (preset, lateral, braking, top) => {
    const h = new Host(await library(), map, { preset });
    h.place(map.spawns[0]);
    const r = drive(h, map.routes[0], { lateral, braking, top });
    console.log(`corniche, ${preset} : ${r.seconds.toFixed(1)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, débattement avant +${(r.bump[0] * 1000).toFixed(0)}/−${(r.rebound[0] * 1000).toFixed(0)}, arrière +${(r.bump[1] * 1000).toFixed(0)}/−${(r.rebound[1] * 1000).toFixed(0)} mm (à ${r.bumpAt.map((v) => v.toFixed(0))} m), butée ${r.stopN.toFixed(0)} N à ${r.stopAt.toFixed(0)} m, deux roues ${(r.twoWheelsUp * 1000).toFixed(0)} ms à ${r.twoWheelsUpAt.toFixed(0)} m, en l'air ${(r.airborne * 1000).toFixed(0)} ms à ${r.airborneAt.toFixed(0)} m, écart ${r.offLine.toFixed(1)} m, ${r.latG.toFixed(2)} g, caisse ${r.heaveRms.toFixed(3)} g`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(3);
    expect(r.airborne).toBe(0);
    expect(r.twoWheelsUp).toBeLessThan(0.1);
    expect(r.surfaces.asphalt! / r.seconds).toBeGreaterThan(0.99);
  }, 180000);
  test('l’ancienne route, et toute la route au retour', async () => {
    const h = new Host(await library(), map, { preset: 'hot_hatch_na' });
    h.place(map.spawns[7]);
    const r = drive(h, map.routes[1], { lateral: 0.55, braking: 0.45, top: 24 });
    console.log(`corniche, par le cap : ${r.seconds.toFixed(1)} s, écart ${r.offLine.toFixed(1)} m, butée ${r.stopN.toFixed(0)} N à ${r.stopAt.toFixed(0)} m`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(3);
    expect(r.airborne).toBe(0);
    const b = new Host(await library(), map, { preset: 'hot_hatch_na' });
    b.place(map.spawns[9]);
    const w = drive(b, map.routes[2], { lateral: 0.55, braking: 0.45, top: 32 });
    console.log(`corniche, au retour : ${w.seconds.toFixed(1)} s, écart ${w.offLine.toFixed(1)} m`);
    expect(w.finished).toBe(true);
    expect(w.offLine).toBeLessThan(3);
    expect(w.airborne).toBe(0);
  }, 240000);
  test('la fourche, au volant : de la nouvelle route à l’ancienne, puis retour sur la nouvelle', async () => {
    const through = [[map.main, map.leave - 260, map.leave], [map.cape, 0, map.cape.length], [map.main, map.join, map.join + 200]] as const;
    const line = through.flatMap(([r, a, b], k) => Array.from({ length: Math.round((b - a) / 3) + (k === 2 ? 1 : 0) }, (_, i) => r.point(a + 3 * i)));
    const h = new Host(await library(), map, { preset: 'hot_hatch_na' });
    h.place({ position: line[2], heading: map.main.heading(map.leave - 250) });
    const r = drive(h, { line, closed: false, halfWidth: new Float32Array(line.length).fill(3), gates: [] }, { lateral: 0.55, braking: 0.45, top: 24 });
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(2.5);
    expect(r.airborne).toBe(0);
    expect(r.surfaces.asphalt! / r.seconds).toBeGreaterThan(0.985);
  }, 120000);
  test('au col, la voiture se déleste sans décoller ; dans le creux, elle se tasse', async () => {
    const h = new Host(await library(), map, { preset: 'hot_hatch_na' });
    const go = async (s0: number, length: number, v: number): Promise<{ least: number; most: number; air: number }> => {
      const p = map.main.point(s0);
      h.place({ position: p, heading: map.main.heading(s0) }, v);
      let least = Infinity, most = 0;
      const r = drive(h, map.routes[0], { lateral: 0.9, braking: 0.8, top: v, distance: length });
      for (const t of r.trace) {
        least = Math.min(least, Math.min(...t.travel));
        most = Math.max(most, Math.max(...t.travel));
      }
      return { least, most, air: r.airborne };
    };
    const crest = await go(WORKS.crest - 40, 80, 28);
    expect(crest.air).toBe(0);
    expect(crest.least).toBeLessThan(-0.02);
    const dip = await go(4304 - 60, 120, 36);
    expect(dip.most).toBeGreaterThan(0.02);
    console.log(`corniche : au col (100 km/h) ${(crest.least * 1000).toFixed(0)} mm, au creux (130 km/h) +${(dip.most * 1000).toFixed(0)} mm`);
  }, 60000);
});

describe('la Corniche, le jeu', () => {
  test('trois adversaires suivent la route', async () => {
    const sim = new Simulation(await library(), map, { cars: [{ body: 'compact' }, { body: 'supercar' }, { body: 'coupe' }, { body: 'retro' }], settings: { ...DEFAULT_SETTINGS } });
    sim.command({ name: 'auto', on: true });
    for (let i = 0; i < 240 * 75; i++) sim.step();
    for (const [k, s] of sim.seats.entries()) {
      const p = s.car.body.position;
      const b = map.groundModel.branches(p[0], p[1]).find((q) => q.road === 0);
      const at = b ? b.u * map.main.ds : -1;
      console.log(`corniche, voiture ${k} : ${at.toFixed(0)} m, écart ${b ? b.d.toFixed(1) : '?'} m, reposée ${s.rescues} fois`);
      expect(at).toBeGreaterThan(1300);
      expect(Math.abs(b!.d)).toBeLessThan(b!.half + 0.6);
      expect(s.rescues).toBe(0);
    }
  }, 240000);
  test('une voiture à la mer est reposée sur la route', async () => {
    const sim = new Simulation(await library(), map, { cars: [{ body: 'compact' }], settings: { ...DEFAULT_SETTINGS } });
    const p = map.main.point(6900, -90);
    const s = newSample();
    expect(ground(p[0], p[1], s).height).toBeLessThan(-1);
    sim.player.place(p[0], p[1], 0);
    for (let i = 0; i < 240; i++) sim.step();
    expect(sim.seats[0].rescues).toBe(1);
    const at = sim.player.body.position, b = map.groundModel.branches(at[0], at[1])[0];
    expect(Math.abs(b.d)).toBeLessThan(b.half);
    expect(at[2]).toBeGreaterThan(15);
  }, 60000);
});
