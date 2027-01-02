// Le cadreur du bord de piste : deux passages ne se ressemblent pas, la voiture reste dans l'image sans y être clouée au milieu, et la main est douce.
import * as THREE from 'three';
import { beforeAll, describe, expect, test } from 'vitest';
import { readPhysics } from '../src/cars/library.ts';
import type { CarPhysics } from '../src/cars/physics.ts';
import { MAPS } from '../src/maps/index.ts';
import type { GameMap } from '../src/maps/types.ts';
import { Statics } from '../src/game/physics/statics.ts';
import { groundSample } from '../src/game/physics/wheelGround.ts';
import { CameraRig } from '../src/game/render/cameras.ts';
import { Scenery } from '../src/game/render/scenery.ts';
import { CAR, SNAPSHOT_SIZE, carAt } from '../src/game/sim/protocol.ts';
import { createTestMap } from '../src/game/testMap.ts';
import { library } from './jeu-outils.ts';

let physics: CarPhysics;
beforeAll(async () => {
  const car = readPhysics(await library(), 'coupe');
  car.vehicle.destroy();
  physics = car.physics;
});

interface Frame { cut: boolean; x: number; y: number; size: number; fov: number; yaw: number; at: THREE.Vector3; low: number }
/** Une voiture qui suit le milieu de la route, à vitesse constante, filmée à 60 images par seconde. */
function film(map: GameMap, speed: number, seconds: number, seed = 1): { frames: Frame[]; placed: number } {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 2000);
  const began = performance.now();
  const rig = new CameraRig(camera, map, new Statics(map), physics);
  const placed = performance.now() - began;
  rig.seed = seed;
  rig.setMode('trackside');
  const view = new Float64Array(SNAPSHOT_SIZE), o = carAt(0), { line, closed } = map.routes[0], n = line.length, frames: Frame[] = [];
  const look = new THREE.Vector3(), on = new THREE.Vector3(), side = new THREE.Vector3();
  let k = 0, along = 0;
  for (let i = 0; i < seconds * 60; i++) {
    along += speed / 60;
    for (;;) {
      const p = line[k % n], q = line[(k + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (along < l) break;
      along -= l;
      k++;
      if (!closed && k >= n - 2) return { frames, placed };
    }
    const p = line[k % n], q = line[(k + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), u = along / Math.max(l, 1e-6);
    const d = [0, 1, 2].map((a) => (q[a] - p[a]) / l);
    for (let a = 0; a < 3; a++) {
      view[o + a] = p[a] + (q[a] - p[a]) * u + (a === 2 ? physics.offset[2] : 0);
      view[o + CAR.velocity + a] = d[a] * speed;
    }
    const h = Math.atan2(d[1], d[0]);
    view[o + CAR.orientation] = Math.cos(h / 2);
    view[o + CAR.orientation + 3] = Math.sin(h / 2);
    const cut = rig.update(view, 0, 1 / 60, { x: 0, y: 0 });
    on.set(view[o], view[o + 2], -view[o + 1]);
    side.set(physics.length * 0.5 * d[0], physics.length * 0.5 * d[2], -physics.length * 0.5 * d[1]).add(on).project(camera);
    on.project(camera);
    camera.getWorldDirection(look);
    frames.push({
      cut, x: on.z < 1 ? on.x : 9, y: on.y, size: 2 * Math.abs(side.x - on.x), fov: camera.fov, yaw: Math.atan2(-look.x, -look.z), at: camera.position.clone(),
      low: camera.position.y - map.ground(camera.position.x, -camera.position.z, groundSample()).height,
    });
  }
  return { frames, placed };
}

/** Les prises d'un film, une par saut. */
function shotsOf(frames: Frame[]): Frame[][] {
  const shots: Frame[][] = [];
  for (const f of frames) {
    if (f.cut) shots.push([]);
    shots[shots.length - 1].push(f);
  }
  return shots;
}
const mean = (a: number[]): number => a.reduce((s, x) => s + x, 0) / Math.max(a.length, 1);
const spread = (a: number[]): number => Math.sqrt(mean(a.map((x) => (x - mean(a)) ** 2)));

describe.each([['circuit', 50], ['corniche', 25], ['foret', 22], ['col', 20], ['ville', 20], ['port', 25], ['essais', 139], ['record', 139], ['bac', 15], ['test', 30]] as const)('%s à %d m/s', (id, speed) => {
  test('des prises différentes, une voiture dans le cadre, une main douce', async () => {
    const map = id === 'test' ? createTestMap() : await MAPS.find((m) => m.id === id)!.load();
    const { frames, placed } = film(map, speed, 90);
    const shots = shotsOf(frames).slice(0, -1);
    const inside = frames.filter((f) => Math.abs(f.x) < 1 && Math.abs(f.y) < 1).length / frames.length;
    const off = mean(frames.filter((f) => Math.abs(f.x) < 1).map((f) => Math.abs(f.x)));
    const zoom = shots.map((s) => Math.max(...s.map((f) => f.fov)) / Math.min(...s.map((f) => f.fov)));
    // La secousse : de combien la vitesse du regard change d'une image à l'autre, en largeurs d'image par seconde.
    let jerk = 0;
    for (const s of shots) for (let i = 2; i < s.length; i++) {
      const a = Math.atan2(Math.sin(s[i].yaw - s[i - 1].yaw), Math.cos(s[i].yaw - s[i - 1].yaw)), b = Math.atan2(Math.sin(s[i - 1].yaw - s[i - 2].yaw), Math.cos(s[i - 1].yaw - s[i - 2].yaw));
      jerk = Math.max(jerk, (Math.abs(a - b) * 60) / ((s[i].fov * Math.PI) / 180));
    }
    const lasts = shots.map((s) => s.length / 60);
    console.log(`${id} à ${speed} m/s : ${shots.length} prises de ${mean(lasts).toFixed(1)} s (${Math.min(...lasts).toFixed(1)} à ${Math.max(...lasts).toFixed(1)}), dans le cadre ${(100 * inside).toFixed(0)} %, écart au centre ${off.toFixed(2)}, zoom ×${mean(zoom).toFixed(1)}, taille ${mean(frames.map((f) => Math.min(f.size, 3))).toFixed(2)}, à-coup ${jerk.toFixed(2)}, préparé en ${placed.toFixed(0)} ms`);
    if (process.env.PRISES) for (const s of shots) console.log(`   ${(s.length / 60).toFixed(1)} s, champ ${[0, 0.25, 0.5, 0.75, 0.99].map((u) => s[Math.floor(u * s.length)].fov.toFixed(0)).join(' ')}, x ${[0, 0.25, 0.5, 0.75, 0.99].map((u) => s[Math.floor(u * s.length)].x.toFixed(2)).join(' ')}, taille ${[0, 0.25, 0.5, 0.75, 0.99].map((u) => s[Math.floor(u * s.length)].size.toFixed(2)).join(' ')}, haut ${s[0].low.toFixed(1)}`);
    expect(shots.length).toBeGreaterThan(5);
    expect(inside).toBeGreaterThan(0.85);
    // Elle ne sort jamais par le haut ni par le bas.
    expect(frames.filter((f) => Math.abs(f.y) < 0.98).length / frames.length).toBeGreaterThan(0.985);
    expect(off).toBeGreaterThan(0.12);
    expect(off).toBeLessThan(0.5);
    expect(mean(zoom)).toBeGreaterThan(1.3);
    expect(Math.min(...frames.map((f) => f.low))).toBeGreaterThan(0.3);
    // Deux prises de suite ne commencent ni au même endroit, ni avec le même cadre.
    for (let i = 1; i < shots.length; i++) {
      const a = shots[i - 1][0], b = shots[i][0];
      expect(a.at.distanceTo(b.at)).toBeGreaterThan(1);
    }
    expect(spread(shots.map((s) => s[0].fov))).toBeGreaterThan(1);
    expect(spread(shots.map((s) => mean(s.map((f) => f.x))))).toBeGreaterThan(0.1);
  });
});

test('au tour suivant, le même endroit se filme autrement ; la même graine redonne les mêmes images', () => {
  const map = createTestMap(), once = film(map, 30, 60).frames, again = film(map, 30, 60).frames, other = film(map, 30, 60, 2).frames;
  expect(again.map((f) => [f.x, f.fov])).toEqual(once.map((f) => [f.x, f.fov]));
  expect(other.map((f) => [f.x, f.fov])).not.toEqual(once.map((f) => [f.x, f.fov]));
  const starts = shotsOf(once).map((s) => s[0]);
  for (let i = 0; i < starts.length; i++) for (let j = 0; j < i; j++) {
    const same = starts[i].at.distanceTo(starts[j].at) < 0.01 && Math.abs(starts[i].fov - starts[j].fov) < 0.1;
    expect(same).toBe(false);
  }
});

test('ne se plante pas dans la roche dessinée, et rien de dessiné ne lui cache la voiture', () => {
  // Une butte de 4 m, pleine, et un pont au-dessus d'un autre endroit ; le décor est tourné et décalé, comme celui d'une carte.
  const root = new THREE.Group(), box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial());
    m.position.set(x, y, z);
    root.add(m);
    return m;
  };
  box(200, 0.2, 200, 0, -0.1, 0);
  box(10, 4, 10, 20, 2, 0);
  box(10, 0.5, 10, -20, 6, 0);
  box(4, 3, 0.2, 0, 1.5, 30).material = new THREE.MeshBasicMaterial({ transparent: true });
  box(3, 2, 3, -20, 1, 30).scale.x = -1;
  root.rotation.y = 0.4;
  root.position.set(100, 7, -50);
  const scenery = new Scenery(root), at = (x: number, y: number, z: number): [number, number, number] => new THREE.Vector3(x, y, z).applyMatrix4(root.matrixWorld).toArray();
  root.updateMatrixWorld(true);
  expect(scenery.inside(...at(0, 1, 0)), 'à l’air libre').toBe(false);
  expect(scenery.inside(...at(20, 1, 0)), 'dans la butte').toBe(true);
  expect(scenery.inside(...at(20, 4.2, 0)), 'au ras de la butte').toBe(true);
  expect(scenery.inside(...at(20, 5, 0)), 'sur la butte').toBe(false);
  expect(scenery.inside(...at(-20, 1, 0)), 'sous le pont').toBe(false);
  expect(scenery.inside(...at(-20, 1, 30)), 'dans un volume en miroir').toBe(true);
  expect(scenery.between(...at(0, 1, 0), ...at(40, 1, 0)), 'derrière la butte').toBe(true);
  expect(scenery.between(...at(0, 1, 0), ...at(0, 1, 50)), 'à travers une vitre').toBe(false);
});
