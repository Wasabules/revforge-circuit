// La Grande Droite : ses cotes, son dégagement, sa mémoire, et une voiture qui la prend dans les deux sens, boucle comprise.
import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { areaDistance, areasGlsl } from '../src/maps/kit/areas.ts';
import { buildRecord, paved, spine, type RecordMap } from '../src/maps/record/map.ts';
import { AREAS, BOARDS, BRAKING, CELL, FIELD, GANTRIES, LENGTH, LINE, LOOP, ZONE } from '../src/maps/record/plan.ts';
import { terrainTiles } from '../src/maps/scene/groundMesh.ts';
import { continuity, drawnError, everywhere, newSample, rescueError, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';

let map: RecordMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildRecord();
  ground = map.ground;
});

describe('la Grande Droite, son plan', () => {
  test('six kilomètres d’enrobé, 22 m de large, sans pente ni bosse', () => {
    const s = newSample();
    expect(LENGTH).toBe(6000);
    for (let x = LINE.x0; x <= LINE.x1; x += 2.5) for (const y of [-10.9, -LINE.lane, 0, LINE.lane, 10.9]) {
      ground(x, y, s);
      expect(s.surface).toBe('asphalt');
      expect(s.grip).toBe(1);
      expect(Math.abs(s.height)).toBeLessThan(1e-6);
      expect(s.normal[2]).toBeGreaterThan(1 - 1e-9);
    }
    ground(0, LINE.half + 0.1, s);
    expect(s.surface).toBe('grass');
  });
  test('la plaine n’a ni marche ni cassure, et reste plate loin du bord', () => {
    const c = continuity(ground, everywhere(map.bounds, 120000));
    expect(c.jump, `saut en ${c.jumpAt}`).toBeLessThan(1e-6);
    expect(c.turn).toBeLessThan(0.002);
    const s = newSample();
    for (const [x, y] of everywhere({ x0: LINE.x0, x1: LINE.x1, y0: -200, y1: 200 }, 20000)) expect(Math.abs(ground(x, y, s).height)).toBeLessThan(0.01);
  });
  test('rien de dur à moins de 25 m du bord, boucles comprises', () => {
    let least = Infinity;
    const see = (x: number, y: number, r: number): void => {
      // Autour de l'aire du départ, c'est la piste et ses boucles qui comptent, pas le parking.
      least = Math.min(least, areaDistance(AREAS[0], x, y) - r);
    };
    for (const p of map.posts) see(p.at[0], p.at[1], p.radius);
    for (const w of map.walls) {
      const n = w.points.length;
      for (let k = 0; k < (w.closed ? n : n - 1); k++) {
        const a = w.points[k], b = w.points[(k + 1) % n];
        for (let t = 0; t <= 1; t += 0.05) see(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), w.thickness / 2);
      }
    }
    console.log(`droite : le plus proche obstacle dur est à ${least.toFixed(1)} m du bord`);
    expect(least).toBeGreaterThan(25);
    // Et l'intérieur des boucles est vide.
    for (const p of map.posts) expect(Math.hypot(Math.abs(p.at[0]) - LOOP.x, p.at[1])).toBeGreaterThan(LOOP.r);
    // Ce qui traîne sur l'enrobé s'envole : des cônes, hors des voies.
    for (const p of map.props) expect(p.kind).toBe('cone');
    for (const p of map.props) if (Math.abs(p.pose.position[0]) < LINE.x1) expect(Math.abs(p.pose.position[1])).toBeGreaterThan(LINE.half);
  });
  test('la mémoire est celle d’une petite carte, malgré la longueur', () => {
    const nodes = ((FIELD.x1 - FIELD.x0) / CELL + 1) * ((FIELD.y1 - FIELD.y0) / CELL + 1);
    console.log(`droite : ${nodes} hauteurs, ${((4 * nodes) / 1024).toFixed(0)} Ko, ${map.plants.length} plantes, ${map.posts.length} poteaux`);
    expect(4 * nodes).toBeLessThan(512 * 1024);
    expect(map.posts.length).toBeLessThan(9000);
  });
  test('la zone fait 500 m, à la même place dans les deux sens, avec 1,5 km pour s’arrêter', () => {
    const { line, gates } = map.routes[0], x = gates.map((g) => line[g][0]);
    expect(gates.length).toBe(12);
    expect(ZONE.to - ZONE.from).toBe(500);
    expect(LENGTH - ZONE.to).toBe(1500);
    for (let k = 0; k < 6; k++) expect(x[k + 6]).toBeCloseTo(-x[k], 6);
    for (const r of map.routes.slice(1)) expect(Math.abs(r.line[r.gates[1]][0] - r.line[r.gates[0]][0])).toBeCloseTo(500, 6);
    for (const s of [ZONE.from, ZONE.to]) for (const way of [-1, 1]) expect(GANTRIES.some((g) => g.x === way * (LINE.x0 + s))).toBe(true);
    // Chaque demi-kilomètre a sa borne ou son portique ; les panneaux de freinage sont après la zone.
    for (let s = 500; s < LENGTH; s += 500) expect(BOARDS.includes(s) || GANTRIES.some((g) => g.x === LINE.x0 + s), `${s} m`).toBe(true);
    for (const m of BRAKING) expect(LENGTH - m).toBeGreaterThan(ZONE.to);
  });
  test('le tour reste sur le dur et boucle sans cassure', () => {
    const r = map.routes[0], n = r.line.length, s = newSample();
    let length = 0;
    for (let i = 0; i < n; i++) {
      const a = r.line[i], b = r.line[(i + 1) % n], c = r.line[(i + 2) % n];
      expect(ground(a[0], a[1], s).surface).toBe('asphalt');
      expect(paved(a[0], a[1])).toBeLessThan(-7);
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]), turn = Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]);
      expect(d).toBeLessThan(5.1);
      expect(d).toBeGreaterThan(2);
      expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.07);
      length += d;
    }
    expect(length).toBeGreaterThan(map.lap - 3);
    expect(length).toBeLessThan(map.lap + 3);
    for (let i = 1; i < r.gates.length; i++) expect(r.gates[i]).toBeGreaterThan(r.gates[i - 1]);
  });
  test('reposée, une voiture repart dans le sens qu’elle suivait', () => {
    const e = rescueError(map.rescue, map.routes[0], everywhere(map.bounds, 500));
    expect(e.off).toBeLessThan(0.01);
    expect(e.turn).toBeLessThan(0.25);
    for (const [x, y] of everywhere({ x0: LINE.x0, x1: LINE.x1, y0: -90, y1: 90 }, 200)) for (const heading of [0.4, -0.4, 2.8, -2.8]) {
      const p = map.rescue(x, y, heading), way = Math.cos(heading) > 0 ? 1 : -1;
      expect(Math.cos(p.heading) * way).toBeGreaterThan(0.99);
      expect(p.position[1]).toBeCloseTo(-way * LINE.lane, 6);
      expect(p.position[0]).toBeCloseTo(x, 6);
    }
  });
  test('le sol dessiné suit la piste, et le nuanceur a les mêmes formes', () => {
    const cover = (_x: number, _y: number, _z: number, _s: number, out: Float32Array): Float32Array => out.fill(1);
    const tiles = terrainTiles(map.groundModel, [], { x0: FIELD.x0, x1: FIELD.x1, y0: -256, y1: 256 }, { ground: cover, cell: 8, tile: 32 }, new THREE.MeshBasicMaterial());
    const e = drawnError((x, y, o) => (spine(x, y) > 120 ? Object.assign(o, { height: NaN }) : ground(x, y, o)), tiles, () => true);
    expect(e.worst).toBeLessThan(0.01);
    const code = areasGlsl(AREAS);
    for (const a of AREAS) for (const s of a.shapes) expect(code).toContain(s.x.toFixed(4));
  });
  test('un appel du sol coûte moins de 4 µs', () => {
    const s = newSample(), { line } = map.routes[0];
    let best = Infinity;
    for (let k = 0; k < 5; k++) {
      const t = performance.now();
      for (let i = 0; i < 100000; i++) ground(line[i % line.length][0], line[i % line.length][1] + (i % 7) - 3, s);
      best = Math.min(best, (performance.now() - t) / 100);
    }
    console.log(`droite : ${best.toFixed(2)} µs par appel`);
    expect(best).toBeLessThan(4);
  });
});

describe('la Grande Droite, au volant', () => {
  test('toute la droite, la boucle, le retour et l’autre boucle', async () => {
    const h = new Host(await library(), map, { preset: 'v12' });
    h.place(map.spawns[0]);
    const r = drive(h, map.routes[0], { lateral: 0.7, braking: 0.65, top: 95, maxSeconds: 400 });
    console.log(`droite, v12 : ${r.seconds.toFixed(1)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, écart ${r.offLine.toFixed(1)} m`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(4);
    expect(r.airborne).toBe(0);
    expect(r.surfaces.grass ?? 0).toBe(0);
  }, 120_000);
  test('dans le jeu, le pilote automatique freine, prend la boucle sur l’enrobé et repart dans l’autre sens', async () => {
    const s = new Simulation(await library(), map, { cars: [{ body: 'supercar' }], settings: { ...DEFAULT_SETTINGS } });
    s.command({ name: 'start', spawn: 0 });
    s.player.place(LINE.x1 - 900, -LINE.lane, 0, 80);
    s.command({ name: 'auto', on: true });
    let out = -Infinity, seconds = 0;
    for (; seconds < 90 && !(seconds > 10 && s.player.body.position[0] < LINE.x1 - 300 && s.player.body.position[1] > 0); seconds += 1 / 240) {
      s.step();
      out = Math.max(out, areaDistance(AREAS[0], s.player.body.position[0], s.player.body.position[1]));
    }
    console.log(`droite, demi-tour au pilote automatique : ${seconds.toFixed(1)} s, au plus près à ${(-out).toFixed(1)} m du bord`);
    expect(s.player.body.position[0]).toBeLessThan(LINE.x1 - 300);
    expect(Math.cos(s.player.heading)).toBeLessThan(-0.99);
    expect(out).toBeLessThan(-1);
    s.destroy();
  }, 60_000);
  test('le chronomètre du 500 m lancé part à l’entrée de la zone et s’arrête à la sortie, à 500 km/h', async () => {
    const s = new Simulation(await library(), map, { cars: [{ body: 'supercar' }], settings: { ...DEFAULT_SETTINGS } });
    for (const [spawn, way] of [[1, 1], [2, -1]] as const) {
      s.command({ name: 'start', spawn });
      const { heading, position } = map.spawns[spawn], v = 500 / 3.6;
      expect(s.chrono?.route).toBe(map.routes[spawn]);
      // Lancée juste avant la zone : sa voiture n'irait pas à cette allure toute seule.
      s.player.place(way * (LINE.x0 + ZONE.from - 60), position[1], heading, v);
      s.chrono!.jump(way * (LINE.x0 + ZONE.from - 60), position[1]);
      s.input.throttle = 1;
      for (let t = 0; t < 8 * 240 && s.chrono!.state !== 2; t++) s.step();
      console.log(`droite, 500 m lancé, sens ${way} : ${s.chrono!.last.toFixed(2)} s, soit ${(1800 / s.chrono!.last).toFixed(0)} km/h ; écart ${Math.abs(s.player.body.position[1] - position[1]).toFixed(1)} m`);
      expect(s.chrono!.state).toBe(2);
      expect(s.chrono!.last).toBeGreaterThan(3.5);
      expect(s.chrono!.last).toBeLessThan(5);
      expect(Math.abs(s.player.body.position[1])).toBeLessThan(LINE.half - 1);
    }
    s.destroy();
  }, 60_000);
  test('une sortie à 500 km/h finit dans l’herbe, sans rien toucher de dur sur un kilomètre', async () => {
    const s = new Simulation(await library(), map, { cars: [{ body: 'supercar' }], settings: { ...DEFAULT_SETTINGS } });
    for (const side of [-1, 1]) {
      s.command({ name: 'start', spawn: 0 });
      // Trois degrés d'écart au milieu de la droite, pied au frein.
      s.player.place(-400, side * 8, side * 0.05, 500 / 3.6);
      s.input.throttle = 0;
      s.input.brake = 1;
      let worst = 0, last = s.player.forwardSpeed, seconds = 0;
      for (; seconds < 30 && s.player.forwardSpeed > 2; seconds += 1 / 240) {
        s.step();
        worst = Math.max(worst, last - s.player.forwardSpeed);
        last = s.player.forwardSpeed;
      }
      const [x, y] = s.player.body.position;
      console.log(`droite, sortie à 500 km/h : ${(x + 400).toFixed(0)} m, à ${Math.abs(y).toFixed(0)} m de l'axe, en ${seconds.toFixed(1)} s`);
      expect(s.player.forwardSpeed).toBeLessThan(2);
      // Un choc ôterait des mètres par seconde d'un seul pas.
      expect(worst).toBeLessThan(1);
    }
    s.destroy();
  }, 60_000);
});
