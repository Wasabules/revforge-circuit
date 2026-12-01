// Le plateau : huit voitures en course, niveaux de détail choisis à l'écran, pour mesurer ce qu'elles coûtent au rendu. Aucun son.
// ?voitures=8, ?vue=poursuite (une voiture de près, les autres devant) ou ?vue=tribune.
import * as THREE from 'three';
import wasmUrl from '#revforge/revforge.wasm?url';
import { BODY_IDS, CarModel, DESIGNS, Garage, loadLibrary, physicsFor, CAR_PRESETS, type CarPhysics } from '../cars/index.ts';
import { poseState } from '../cars/index.ts';
import { studioBackdrop, studioEnvironment } from './studio.ts';

const q = new URLSearchParams(location.search);
const count = Number(q.get('voitures') ?? 8);
const chase = q.get('vue') !== 'tribune';
const canvas = document.getElementById('stage') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: q.has('shot') });
renderer.setPixelRatio(Number(q.get('ratio') ?? 1));
renderer.setSize(innerWidth, innerHeight, false);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.info.autoReset = false;
const scene = new THREE.Scene();
scene.environment = studioEnvironment(renderer);
scene.add(studioBackdrop());
const road = new THREE.Mesh(new THREE.PlaneGeometry(80, 400), new THREE.MeshStandardMaterial({ color: 0x2a2c2f, roughness: 0.85 }));
road.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
road.receiveShadow = true;
scene.add(road);
const sun = new THREE.DirectionalLight(0xfff3e0, 2.2);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 80 });
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 300);

const library = await loadLibrary(wasmUrl);
const garage = new Garage();
const cars: { model: CarModel; physics: CarPhysics; x: number; y: number; phase: number }[] = [];
for (let i = 0; i < count; i++) {
  const id = BODY_IDS[[3, 2, 1, 5, 0, 3, 2, 4][i % 8]];
  const vehicle = library.createVehicle({ preset: CAR_PRESETS[id] });
  const physics = physicsFor(library, vehicle, CAR_PRESETS[id]);
  vehicle.destroy();
  const paints = DESIGNS[id].paints;
  const model = new CarModel(physics, garage, { paint: paints[(i * 2) % paints.length], lod: 2 });
  // Tous les niveaux sont construits d'avance : la mesure ne compte que le rendu.
  for (const l of [0, 1, 2, 3] as const) model.setLod(l);
  scene.add(model.root);
  cars.push({ model, physics, x: i === 0 ? 0 : 4 + 7.5 * Math.ceil(i / 2), y: i === 0 ? 0 : i % 2 ? 2.4 : -2.2, phase: i * 1.3 });
}
let time = 0;
const frames: number[] = [];
const cpu: number[] = [];
const full: number[] = [];
const gl = renderer.getContext() as WebGL2RenderingContext;
const pixel = new Uint8Array(4);
let last = performance.now();
const stats = document.getElementById('stats')!;
let calls = 0, triangles = 0;
renderer.setAnimationLoop((now) => {
  const dt = Math.min((now - last) / 1000, 0.1);
  frames.push(now - last);
  last = now;
  time += dt;
  const t0 = performance.now();
  for (const c of cars) {
    const s = c.model.state;
    const pose = poseState(c.physics, s, { heave: 0.015 * Math.sin(9 * time + c.phase), roll: 0.02 * Math.sin(1.7 * time + c.phase), pitch: 0.008 * Math.sin(3.1 * time + c.phase), steer: 0.12 * Math.sin(1.1 * time + c.phase) });
    for (const w of s.wheels) {
      w.omega = 90;
      w.spin += w.omega * dt;
    }
    s.brake = Math.sin(0.7 * time + c.phase) > 0.8 ? 1 : 0;
    const sway = 0.5 * Math.sin(0.5 * time + c.phase);
    c.model.setPose([pose.position[0] + c.x + sway, c.y + 0.3 * sway, pose.position[2]], pose.orientation);
    c.model.selectLod(camera, innerHeight);
    c.model.update(s);
  }
  if (chase) {
    camera.position.set(-6.2, 2.1, 0);
    camera.lookAt(6, 0.7, 0);
  } else {
    camera.position.set(14, 4.5, 16);
    camera.lookAt(16, 0.6, 0);
  }
  sun.position.set(22, 24, 12);
  sun.target.position.set(14, 0, 0);
  renderer.info.reset();
  renderer.render(scene, camera);
  // Attendre la carte graphique : le temps mesuré est celui d'une image finie, pas d'une image commandée.
  if (q.has('sync')) {
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    full.push(performance.now() - t0);
  }
  calls = renderer.info.render.calls;
  triangles = renderer.info.render.triangles;
  if (!q.has('sync')) cpu.push(performance.now() - t0);
  if (frames.length % 30 === 0) {
    const m = (a: number[]): number => a.slice(-60).reduce((s, v) => s + v, 0) / Math.min(60, a.length);
    stats.textContent = `${count} voitures  ${(1000 / m(frames)).toFixed(0)} images/s  ${m(cpu).toFixed(1)} ms de calcul  ${calls} appels  ${(triangles / 1000).toFixed(0)} k triangles\nniveaux ${cars.map((c) => c.model.lod).join(' ')}`;
  }
});
(globalThis as unknown as { plateau: unknown }).plateau = {
  get frames() { return frames; },
  get cpu() { return cpu; },
  get full() { return full; },
  get calls() { return calls; },
  get triangles() { return triangles; },
  get lods() { return cars.map((c) => c.model.lod); },
};
