// Les caméras, sans navigateur : jamais dans le sol ni derrière un mur, et sans à-coup d'une image à l'autre.
import * as THREE from 'three';
import { expect, test } from 'vitest';
import { readPhysics } from '../src/cars/library.ts';
import { Statics } from '../src/game/physics/statics.ts';
import { CAMERAS, CameraRig } from '../src/game/render/cameras.ts';
import { groundSample } from '../src/game/physics/wheelGround.ts';
import { CAR, SNAPSHOT_SIZE, carAt } from '../src/game/sim/protocol.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import { STEP } from '../src/game/physics/world.ts';
import { createTestMap } from '../src/game/testMap.ts';
import { bareMap, library } from './jeu-outils.ts';

const LOOK = { x: 0, y: 0 };

test('la poursuite reste du bon côté d’un mur et au-dessus du sol', async () => {
  const { physics, vehicle } = readPhysics(await library(), 'compact');
  vehicle.destroy();
  // Un mur juste derrière la voiture, puis une crête entre elle et la caméra.
  for (const map of [bareMap(undefined, { walls: [{ points: [[-3, -30, 0], [-3, 30, 0]], closed: false, height: 5, thickness: 0.3, kind: 'building' }] }), bareMap((x) => 2.5 * Math.exp(-((x + 4) ** 2) / 4))]) {
    const camera = new THREE.PerspectiveCamera(58, 1.6, 0.1, 1000);
    const rig = new CameraRig(camera, map, new Statics(map), physics);
    const view = new Float64Array(SNAPSHOT_SIZE);
    const o = carAt(0);
    view[o + 2] = physics.offset[2] + map.ground(0, 0, groundSample()).height;
    view[o + CAR.orientation] = 1;
    for (let k = 0; k < 120; k++) rig.update(view, 0, 1 / 60, LOOK);
    const ground = map.ground(camera.position.x, -camera.position.z, groundSample()).height;
    expect(camera.position.y).toBeGreaterThan(ground + 0.25);
    if (map.walls.length) expect(camera.position.x).toBeGreaterThan(-2.85);
  }
});

test('un tour de l’anneau, toutes les caméras : pas d’à-coup, jamais sous le sol', async () => {
  const map = createTestMap();
  const s = new Simulation(await library(), map, { cars: [{ body: 'coupe' }], settings: { ...DEFAULT_SETTINGS } });
  s.command({ name: 'auto', on: true });
  const camera = new THREE.PerspectiveCamera(58, 1.6, 0.1, 1000);
  const rig = new CameraRig(camera, map, s.world.statics, s.player.physics);
  const view = new Float64Array(SNAPSHOT_SIZE);
  for (let k = 0; k < 240; k++) s.step();
  for (const mode of CAMERAS) {
    rig.setMode(mode);
    const last = new THREE.Vector3(), velocity = new THREE.Vector3(), before = new THREE.Vector3();
    const look = new THREE.Vector3(), lookBefore = new THREE.Vector3();
    let jolt = 0, swing = 0, cuts = 0, low = Infinity;
    for (let k = 0; k < 60 * (mode === 'chase' || mode === 'drone' ? 18 : 6); k++) {
      for (let i = 0; i < 4; i++) s.step();
      s.snapshot(view);
      const cut = rig.update(view, 0, 4 * STEP, LOOK);
      camera.getWorldDirection(look);
      if (cut) cuts++;
      velocity.copy(camera.position).sub(last).divideScalar(4 * STEP);
      if (k > 30 && !cut && mode !== 'trackside') {
        jolt = Math.max(jolt, velocity.distanceTo(before) / (4 * STEP));
        swing = Math.max(swing, look.angleTo(lookBefore) / (4 * STEP));
      }
      low = Math.min(low, camera.position.y - map.ground(camera.position.x, -camera.position.z, groundSample()).height);
      before.copy(velocity);
      last.copy(camera.position);
      lookBefore.copy(look);
    }
    console.log(mode.padEnd(10), `accélération de la caméra ${jolt.toFixed(0)} m/s², rotation ${swing.toFixed(2)} rad/s, sauts ${cuts}, plus bas ${low.toFixed(2)} m`);
    expect(low, mode).toBeGreaterThan(0.15);
    // Portées par la caisse, capot et habitacle vibrent avec elle ; les autres glissent.
    if (mode === 'chase' || mode === 'drone') {
      expect(jolt, mode).toBeLessThan(40);
      expect(swing, mode).toBeLessThan(1.5);
    }
    expect(cuts, mode).toBeLessThan(6);
  }
  s.destroy();
});
