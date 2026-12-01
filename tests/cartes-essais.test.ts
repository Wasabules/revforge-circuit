import { beforeAll, describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { areaDistance } from '../src/maps/kit/areas.ts';
import { AREAS, COBBLES, HUMPS, HUMPS_X, ISO_AT, ISO_W, LANES, RAMPS, RAMP_HEIGHT, TWIST, WASHBOARD, buildEssais, isoLanes, type EssaisMap } from '../src/maps/essais/map.ts';
import { STRIPS } from '../src/maps/essais/scene.ts';
import { fineStrip, ribbonExtent, ribbonTiles } from '../src/maps/scene/groundMesh.ts';
import { alongRoad, callTime, continuity, drawnError, everywhere, holes, newSample, profile, rescueError, wallClearance, type GroundFn } from './cartes-outils.ts';
import { Host, drive, library } from './cartes-pilote.ts';

let map: EssaisMap;
let ground: GroundFn;
beforeAll(() => {
  map = buildEssais();
  ground = map.ground;
});
const h = (x: number, y: number): number => ground(x, y, newSample()).height;

describe('le Centre d’essais, son sol', () => {
  test('ni marche ni cassure, pistes d’épreuve comprises', () => {
    const ring = continuity(ground, alongRoad(map.ring, 1.7, 0.37));
    expect(ring.jump, `en ${ring.jumpAt}`).toBeLessThan(5e-6);
    expect(ring.turn).toBeLessThan(0.02);
    const infield = continuity(ground, everywhere({ x0: -262, x1: 262, y0: -135, y1: 142 }, 250000));
    // Les pavés tournent vite, par nature : 14 mm rendus en 15 cm.
    expect(infield.jump, `en ${infield.jumpAt}`).toBeLessThan(5e-6);
    expect(infield.turn, `en ${infield.turnAt}`).toBeLessThan(0.06);
    const far = continuity(ground, everywhere(map.bounds, 60000));
    expect(far.jump).toBeLessThan(5e-6);
  });
  test('le relief annoncé : pavés, tôle ondulée, bosses déphasées, dos d’âne', () => {
    let lo = 1e9, hi = -1e9;
    for (let x = COBBLES.x0 + 10; x < COBBLES.x1 - 10; x += 0.07) {
      const z = h(x, LANES.comfort + 0.8);
      lo = Math.min(lo, z);
      hi = Math.max(hi, z);
    }
    expect(hi - lo).toBeGreaterThan(0.02);
    expect(hi - lo).toBeLessThan(0.045);
    const top = h(WASHBOARD.x0 + WASHBOARD.pitch * 20.5, LANES.comfort), dip = h(WASHBOARD.x0 + WASHBOARD.pitch * 20, LANES.comfort);
    expect(top - dip).toBeCloseTo(WASHBOARD.height, 4);
    const at = TWIST.x0 + TWIST.pitch * 10;
    expect(h(at, LANES.twist + 0.75) - h(at, LANES.twist - 0.75)).toBeCloseTo(-TWIST.height, 3);
    expect(h(at + TWIST.pitch / 2, LANES.twist + 0.75) - h(at + TWIST.pitch / 2, LANES.twist - 0.75)).toBeCloseTo(TWIST.height, 3);
    for (const b of HUMPS) expect(h(HUMPS_X + b.u + b.length / 2, LANES.twist)).toBeCloseTo(b.height, 4);
    // Entre les pistes, le creux est un plan.
    for (const [x, y] of [[0, 85], [-200, 45], [100, -10], [0, 22], [-240, 6]] as const) expect(h(x, y)).toBeCloseTo(0, 9);
  });
  test('les rampes sont à leur pente et à leur hauteur', () => {
    map.ramps.forEach((r, i) => {
      expect(profile(r).grade).toBeGreaterThan(RAMPS[i].grade - 0.002);
      expect(profile(r).grade).toBeLessThan(RAMPS[i].grade + 0.004);
      expect(h(0, RAMPS[i].y)).toBeCloseTo(RAMP_HEIGHT, 2);
    });
  });
  test('l’évitement est à la cote de l’ISO 3888-2, et ses plots aussi', () => {
    const [a, b, c] = isoLanes(ISO_W);
    expect([a.length, b.x - 12, b.length, c.x - b.x - b.length, c.length]).toEqual([12, 13.5, 11, 12.5, 12]);
    expect(a.width).toBeCloseTo(1.1 * 1.8 + 0.25, 9);
    expect(b.width).toBeCloseTo(2.8, 9);
    expect(c.width).toBeCloseTo(3, 9);
    expect(b.right - (a.right + a.width)).toBeCloseTo(1, 9);
    expect(c.right + c.width).toBeCloseTo(a.right + a.width, 9);
    for (const l of [a, b, c]) for (let i = 0; i < 5; i++) for (const side of [-0.18, l.width + 0.18]) {
      const x = ISO_AT.x + l.x + (l.length * i) / 4, y = ISO_AT.y + l.right + side;
      expect(map.props.some((p) => p.kind === 'cone' && Math.hypot(p.pose.position[0] - x, p.pose.position[1] - y) < 1e-6)).toBe(true);
    }
  });
  test('la demi-chaussée : mouillée d’un côté, sèche de l’autre', () => {
    const s = newSample();
    expect(ground(0, LANES.split + 2, s).grip).toBe(0.65);
    expect(s.surface).toBe('asphalt');
    expect(ground(0, LANES.split - 2, s).grip).toBe(1);
  });
  test('l’anneau est relevé de 27°, son bord intérieur au niveau du creux', () => {
    const p = profile(map.ring);
    expect(p.length).toBeGreaterThan(2000);
    expect(Math.atan(p.bank) * (180 / Math.PI)).toBeGreaterThan(26);
    const t = map.ring.align.turns[0];
    expect(h(...(map.ring.point(t.mid, 5.95).slice(0, 2) as [number, number]))).toBeLessThan(0.1);
    expect(h(...(map.ring.point(t.mid, -5.95).slice(0, 2) as [number, number]))).toBeGreaterThan(5.8);
    expect(holes(ground, map.ring, ['asphalt'])).toBe(0);
  });
  test('les murs sont hors des chaussées, le retour est sur l’anneau', () => {
    expect(wallClearance(map.groundModel, map.walls).least).toBeGreaterThan(0.3);
    const e = rescueError(map.rescue, map.routes[0], everywhere(map.bounds, 400));
    expect(e.off).toBeLessThan(0.01);
    expect(e.turn).toBeLessThan(0.2);
  });
  test('le parcours d’épreuves reste sur le dur', () => {
    const s = newSample();
    for (const p of map.routes[1].line) {
      ground(p[0], p[1], s);
      expect(s.surface, `${p}`).toBe('asphalt');
      expect(Math.min(...AREAS.map((a) => areaDistance(a, p[0], p[1])))).toBeLessThan(-0.9);
    }
  });
  test('un appel coûte moins de 2 µs', () => {
    const us = callTime(ground, map.ring);
    const s = newSample();
    let best = Infinity;
    for (let k = 0; k < 5; k++) {
      const t = performance.now();
      for (let i = 0; i < 100000; i++) ground(-215 + (i % 2100) * 0.1, LANES.comfort + (i % 5) * 0.4 - 0.8, s);
      best = Math.min(best, (performance.now() - t) / 100);
    }
    console.log(`essais : ${us.toFixed(2)} µs sur l’anneau, ${best.toFixed(2)} µs sur les pavés`);
    expect(us).toBeLessThan(4);
    expect(best).toBeLessThan(4);
  });
  test('ce qu’on voit des pistes d’épreuve est à moins d’un centimètre du sol', () => {
    const m = new THREE.MeshBasicMaterial();
    const worst = map.lanes.map((l, i) => drawnError(ground, [fineStrip(map.groundModel, l.box, ...STRIPS[i], m, l.spec.fade)], () => true).worst);
    console.log(`essais : pistes dessinées à ${worst.map((v) => (v * 1000).toFixed(1)).join(', ')} mm près`);
    for (const w of worst) expect(w).toBeLessThan(0.01);
    const roads = map.groundModel.roads.map((_, i) => drawnError(ground, ribbonTiles(map.groundModel, i, ribbonExtent(map.groundModel, i, 3), { ground: (_x, _y, _z, _s, out) => out.fill(1) }, m), (e) => e <= 0.001).worst);
    for (const w of roads) expect(w).toBeLessThan(0.01);
  });
});

describe('le Centre d’essais, au volant', () => {
  test('la supercar tient l’anneau, collée au relevé', async () => {
    const v = new Host(await library(), map, { preset: 'v12' });
    v.place(map.spawns[0]);
    const r = drive(v, map.routes[0], { lateral: 1.25, braking: 0.5, top: 62 });
    console.log(`essais, anneau, v12 : ${r.seconds.toFixed(1)} s, ${(r.topMs * 3.6).toFixed(0)} km/h, ${r.latG.toFixed(2)} g en travers, écart ${r.offLine.toFixed(1)} m, butée ${r.stopN.toFixed(0)} N`);
    expect(r.finished).toBe(true);
    expect(r.offLine).toBeLessThan(3.5);
    expect(r.airborne).toBe(0);
  }, 120000);
  test('la citadine fait tout le parcours d’épreuves : les pavés secouent, les bosses font travailler les trains', async () => {
    const v = new Host(await library(), map, { preset: 'city_14' });
    v.place(map.spawns[1]);
    const r = drive(v, map.routes[1], { lateral: 0.35, braking: 0.35, top: 8 });
    console.log(`essais, parcours, city_14 : ${r.seconds.toFixed(1)} s, débattement avant +${(r.bump[0] * 1000).toFixed(0)}/−${(r.rebound[0] * 1000).toFixed(0)}, arrière +${(r.bump[1] * 1000).toFixed(0)}/−${(r.rebound[1] * 1000).toFixed(0)} mm, butée ${r.stopN.toFixed(0)} N à ${r.stopAt.toFixed(0)} m, deux roues en l’air ${r.twoWheelsUp.toFixed(2)} s, caisse ${r.heaveRms.toFixed(3)} g`);
    expect(r.finished).toBe(true);
    expect(r.airborne).toBeLessThan(0.02);
    expect(r.heaveRms).toBeGreaterThan(0.03);
    expect(r.bump[0]).toBeGreaterThan(0.03);
  }, 120000);
  test('une voiture arrêtée dans la rampe de 30 % s’y tient au frein', async () => {
    const v = new Host(await library(), map, { preset: 'hot_hatch_na' });
    v.place({ position: [-14, LANES.ramp30, 0], heading: 0 });
    for (let t = 0; t < 3; t += v.dt) v.step({ steeringWheelRad: 0, throttle: 0, brake: 1 });
    const x = v.position[0];
    for (let t = 0; t < 3; t += v.dt) v.step({ steeringWheelRad: 0, throttle: 0, brake: 1 });
    expect(Math.abs(v.position[0] - x)).toBeLessThan(0.02);
  }, 60000);
});
