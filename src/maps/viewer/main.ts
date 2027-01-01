// Le visualiseur des cartes : vol libre, vue d'avion, tour de caméra le long du tracé, carte des revêtements. Aucun son.
// cartes.html?carte=circuit&qualite=medium&bare=1&voiture=coupe&teinte=0&detail=1 ; `globalThis.cartes` sert aux captures et aux mesures.
import * as THREE from 'three';
import { GROUNDS, type GroundName } from '#revforge';
import wasmUrl from '#revforge/revforge.wasm?url';
import { BODY_IDS, CAR_PRESETS, CarModel, Garage, loadLibrary, paintsOf, physicsFor, poseState, styled, type BodyId } from '../../cars/index.ts';
import type { Lod } from '../../cars/body/kit.ts';
import type { V3 } from '../../cars/kit/vec.ts';
import { MAPS, MAP_NAMES, mapEntry, type GameMap, type GroundSample, type MapScene, type MapSceneOptions, type ShadowLevel } from '../index.ts';

const q = new URLSearchParams(location.search);
document.body.classList.toggle('bare', q.has('bare'));
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: q.has('bare') });
renderer.setPixelRatio(Number(q.get('ratio') ?? Math.min(devicePixelRatio, 1.5)));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.info.autoReset = false;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, 1, 0.15, 9000);
const resize = (): void => {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
};
addEventListener('resize', resize);
resize();

type Mode = 'free' | 'lap' | 'plane' | 'surfaces';
let mode: Mode = 'lap';
let map: GameMap | null = null;
let decor: MapScene | null = null;
let ready = false;
let frozen = q.has('bare');
let lapS = 0;
let speed = 20;
let yaw = 0, pitch = -0.1;
let at: V3 = [0, 0, 20];
const sample: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'asphalt', grip: 1 };
const keys = new Set<string>();

/** Pose l'œil : position et point regardé, repère de Revforge. */
function look(eye: V3, target: V3): void {
  camera.position.set(eye[0], eye[2], -eye[1]);
  camera.lookAt(target[0], target[2], -target[1]);
  camera.updateMatrixWorld();
  at = [...eye];
  const dx = target[0] - eye[0], dy = target[1] - eye[1], dz = target[2] - eye[2];
  yaw = Math.atan2(dy, dx);
  pitch = Math.atan2(dz, Math.hypot(dx, dy));
}

const lineLength = (): number => {
  const l = map!.routes[0].line;
  let s = 0;
  for (let i = 1; i < l.length; i++) s += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
  return s;
};
/** Un point du tracé à cette abscisse. */
function onLine(s: number): { p: V3; heading: number } {
  const r = map!.routes[0], l = r.line;
  const total = lineLength() + (r.closed ? Math.hypot(l[0][0] - l[l.length - 1][0], l[0][1] - l[l.length - 1][1]) : 0);
  let t = r.closed ? ((s % total) + total) % total : Math.min(Math.max(0, s), total - 1);
  for (let i = 0; i < l.length; i++) {
    const a = l[i], b = l[(i + 1) % l.length];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (t <= d) {
      const f = t / d;
      return { p: [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])], heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    }
    t -= d;
  }
  return { p: l[l.length - 1], heading: 0 };
}

// Une voiture posée sur le tracé, pour l'échelle et la lumière (`?voiture=coupe`). Elle ne roule pas.
let car: CarModel | null = null;
async function parkCar(body: BodyId): Promise<void> {
  const library = await loadLibrary(wasmUrl);
  const vehicle = library.createVehicle({ preset: CAR_PRESETS[body] });
  const physics = physicsFor(library, vehicle, CAR_PRESETS[body]);
  vehicle.destroy();
  car = new CarModel(styled(physics, Number(q.get('style') ?? 0)), new Garage(), { paint: paintsOf(body, Number(q.get('style') ?? 0))[Number(q.get('teinte') ?? 0)], lod: Number(q.get('detail') ?? 1) as Lod });
}
/** Pose la voiture au sol, dans ce cap, à plat sur la pente. */
function placeCar(x: number, y: number, heading: number): void {
  if (!car || !map) return;
  scene.add(car.root);
  const p = poseState(car.physics, car.state, { heave: 0.01, roll: 0, pitch: 0, steer: 0 });
  const g = map.ground(x, y, sample);
  const n = new THREE.Vector3(g.normal[0], g.normal[1], g.normal[2]);
  const f = new THREE.Vector3(Math.cos(heading), Math.sin(heading), 0);
  f.addScaledVector(n, -f.dot(n)).normalize();
  const l = new THREE.Vector3().crossVectors(n, f);
  const m = new THREE.Matrix4().makeBasis(f, l, n);
  const q = new THREE.Quaternion().setFromRotationMatrix(m);
  const o = new THREE.Vector3(...p.position).applyQuaternion(q);
  car.setPose([x + o.x, y + o.y, g.height + o.z], [q.w, q.x, q.y, q.z]);
  car.update(car.state);
  decor?.adopt?.(scene);
}

/** L'œil d'un joueur : à `back` m derrière la voiture, `up` m au-dessus, `side` m à gauche. */
function player(s: number, o: { back?: number; up?: number; side?: number; ahead?: number; drop?: number } = {}): void {
  const c = onLine(s), e = onLine(s - (o.back ?? 6)), f = onLine(s + (o.ahead ?? 14));
  const side = o.side ?? 0;
  const ex = e.p[0] - Math.sin(e.heading) * side, ey = e.p[1] + Math.cos(e.heading) * side;
  const z = map!.ground(ex, ey, sample).height;
  look([ex, ey, z + (o.up ?? 2)], [f.p[0] - Math.sin(f.heading) * side * 0.4, f.p[1] + Math.cos(f.heading) * side * 0.4, f.p[2] + (o.drop ?? 0.6)]);
  focus = c.p;
  placeCar(c.p[0] - Math.sin(c.heading) * side, c.p[1] + Math.cos(c.heading) * side, c.heading);
}
let focus: V3 = [0, 0, 0];

function plane(): void {
  const b = map!.bounds;
  const cx = 0.5 * (b.x0 + b.x1), cy = 0.5 * (b.y0 + b.y1);
  const size = Math.max((b.x1 - b.x0) / camera.aspect, b.y1 - b.y0);
  const h = (0.5 * size) / Math.tan((camera.fov * Math.PI) / 360);
  look([cx, cy - h * 0.42, h * 0.95 + sampleAt(cx, cy)], [cx, cy - size * 0.02, sampleAt(cx, cy)]);
  focus = [cx, cy, 0];
}
const sampleAt = (x: number, y: number): number => map!.ground(x, y, sample).height;

const COLORS: Record<GroundName, [number, number, number]> = { asphalt: [74, 78, 86], rumbleStrip: [222, 170, 60], kerb: [206, 60, 52], grass: [92, 142, 72], gravel: [176, 150, 112], gravelTrap: [226, 204, 150], smoothFloor: [120, 138, 168] };
/** La carte des revêtements : chaque pixel lit la fonction du sol. Ombrée par la pente, avec le tracé et les murs. */
function drawSurfaces(): void {
  const c = $<HTMLCanvasElement>('plan');
  const b = map!.bounds;
  const k = Math.min(1700 / (b.x1 - b.x0), 1150 / (b.y1 - b.y0));
  const w = Math.round((b.x1 - b.x0) * k), h = Math.round((b.y1 - b.y0) * k);
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const img = g.createImageData(w, h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const s = map!.ground(b.x0 + (i + 0.5) / k, b.y1 - (j + 0.5) / k, sample);
    const col = COLORS[s.surface];
    const shade = Math.max(0.35, 0.82 + 0.9 * (-0.6 * s.normal[0] + 0.5 * s.normal[1]));
    const o = 4 * (j * w + i);
    for (let t = 0; t < 3; t++) img.data[o + t] = Math.min(255, col[t] * shade * (s.grip < 0.99 && t === 2 ? 1.45 : 1));
    img.data[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const P = (p: readonly number[]): [number, number] => [(p[0] - b.x0) * k, (b.y1 - p[1]) * k];
  g.lineWidth = 1.2;
  for (const m of map!.walls) {
    g.strokeStyle = { concrete: '#f1f1ee', rail: '#dfe7ff', tyres: '#111', building: '#ffb37a', rock: '#8a8378', fence: '#b9c0c9' }[m.kind];
    g.beginPath();
    m.points.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
    if (m.closed) g.closePath();
    g.stroke();
  }
  g.fillStyle = '#163a17';
  for (const p of map!.posts) {
    const [x, y] = P(p.at);
    g.fillRect(x - 1, y - 1, 2, 2);
  }
  g.fillStyle = '#ff7a1a';
  for (const p of map!.props) {
    const [x, y] = P(p.pose.position);
    g.fillRect(x - 1, y - 1, 2, 2);
  }
  for (const r of map!.routes) {
    g.strokeStyle = 'rgba(255,255,255,.5)';
    g.lineWidth = 1;
    g.setLineDash([4, 5]);
    g.beginPath();
    r.line.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
    if (r.closed) g.closePath();
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#fff';
    g.font = '12px system-ui';
    r.gates.forEach((i, n) => {
      const [x, y] = P(r.line[i]);
      g.fillRect(x - 3, y - 3, 6, 6);
      g.fillText(String(n), x + 6, y - 5);
    });
  }
  g.fillStyle = '#39d0ff';
  map!.spawns.forEach((s) => {
    const [x, y] = P(s.position);
    g.beginPath();
    g.moveTo(x + 7 * Math.cos(s.heading), y - 7 * Math.sin(s.heading));
    g.lineTo(x + 4 * Math.cos(s.heading + 2.5), y - 4 * Math.sin(s.heading + 2.5));
    g.lineTo(x + 4 * Math.cos(s.heading - 2.5), y - 4 * Math.sin(s.heading - 2.5));
    g.fill();
  });
  g.font = '13px system-ui';
  GROUNDS.forEach((n, i) => {
    g.fillStyle = `rgb(${COLORS[n].join(',')})`;
    g.fillRect(12, 12 + 20 * i, 14, 14);
    g.fillStyle = '#fff';
    g.fillText(n, 32, 24 + 20 * i);
  });
}

function setMode(m: Mode): void {
  mode = m;
  document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
  $('plan').hidden = m !== 'surfaces';
  if (!map) return;
  if (m === 'plane') plane();
  if (m === 'surfaces') drawSurfaces();
}

const times = { map: 0, scene: 0 };
async function open(id: string, quality: MapSceneOptions['quality']): Promise<void> {
  ready = false;
  const body = q.get('voiture') as BodyId | null;
  if (!car && body && BODY_IDS.includes(body)) await parkCar(body);
  decor?.dispose();
  scene.clear();
  const entry = mapEntry(id);
  let t = performance.now();
  map = await entry.load();
  times.map = performance.now() - t;
  t = performance.now();
  decor = await entry.loadScene(map, { quality, shadows: (q.get('ombres') as ShadowLevel | null) ?? undefined });
  times.scene = performance.now() - t;
  scene.add(decor.root);
  scene.updateMatrixWorld();
  lapS = 0;
  decor.light(scene, renderer, map.spawns[0].position);
  player(0);
  setMode(mode);
  ready = true;
}

const mapSelect = $<HTMLSelectElement>('map'), qualitySelect = $<HTMLSelectElement>('quality');
for (const m of MAPS) mapSelect.add(new Option(MAP_NAMES[m.id]?.fr ?? m.id, m.id));
mapSelect.value = mapEntry(q.get('carte') ?? '').id;
qualitySelect.value = q.get('qualite') ?? 'medium';
const reopen = (): void => void open(mapSelect.value, qualitySelect.value as MapSceneOptions['quality']);
mapSelect.onchange = reopen;
qualitySelect.onchange = reopen;
document.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => (b.onclick = () => setMode(b.dataset.mode as Mode)));
addEventListener('keydown', (e) => keys.add(e.code));
addEventListener('keyup', (e) => keys.delete(e.code));
canvas.addEventListener('pointerdown', (e) => canvas.setPointerCapture(e.pointerId));
canvas.addEventListener('pointermove', (e) => {
  if (!e.buttons) return;
  yaw -= e.movementX * 0.004;
  pitch = Math.max(-1.5, Math.min(1.5, pitch - e.movementY * 0.004));
});
canvas.addEventListener('wheel', (e) => (speed = Math.max(2, Math.min(300, speed * Math.exp(-e.deltaY * 0.001)))), { passive: true });

let last = performance.now(), clock = 0;
const gl = renderer.getContext() as WebGL2RenderingContext;
const pixel = new Uint8Array(4);
const cost: number[] = [];
let calls = 0, triangles = 0;
function frame(seconds: number, sync = false): void {
  if (!ready || !map || !decor) return;
  const t0 = performance.now();
  camera.updateMatrixWorld();
  decor.light(scene, renderer, focus);
  decor.update(camera, seconds);
  // D'avion, la brume cacherait tout.
  if (mode === 'plane' && scene.fog instanceof THREE.FogExp2) scene.fog = new THREE.FogExp2(scene.fog.color.getHex(), 0.00004);
  renderer.info.reset();
  renderer.render(scene, camera);
  if (sync) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  cost.push(performance.now() - t0);
  if (cost.length > 400) cost.shift();
  calls = renderer.info.render.calls;
  triangles = renderer.info.render.triangles;
}
renderer.setAnimationLoop((now) => {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (frozen || !ready || !map) return;
  clock += dt;
  if (mode === 'lap') {
    lapS += dt * (keys.has('ShiftLeft') ? 70 : 28);
    player(lapS);
  } else if (mode === 'free') {
    const f = (keys.has('KeyW') || keys.has('KeyZ') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0), r = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyQ') || keys.has('KeyA') ? 1 : 0), u = (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyC') ? 1 : 0);
    const c = Math.cos(pitch), d: V3 = [Math.cos(yaw) * c, Math.sin(yaw) * c, Math.sin(pitch)];
    const v = speed * dt;
    at = [at[0] + (d[0] * f + Math.sin(yaw) * r) * v, at[1] + (d[1] * f - Math.cos(yaw) * r) * v, at[2] + (d[2] * f + u) * v];
    at[2] = Math.max(at[2], sampleAt(at[0], at[1]) + 0.4);
    look(at, [at[0] + d[0], at[1] + d[1], at[2] + d[2]]);
    focus = [at[0] + d[0] * 25, at[1] + d[1] * 25, sampleAt(at[0] + d[0] * 25, at[1] + d[1] * 25)];
  }
  frame(clock, q.has('sync'));
  const m = cost.slice(-60).reduce((a, b) => a + b, 0) / Math.min(60, cost.length || 1);
  $('stats').textContent = `${m.toFixed(1)} ms   ${calls} appels   ${(triangles / 1000).toFixed(0)} k triangles   sol ${times.map.toFixed(0)} ms, décor ${times.scene.toFixed(0)} ms`;
});

const api = {
  get ready() { return ready; },
  get map() { return map; },
  get times() { return times; },
  get cost() { return cost; },
  get calls() { return calls; },
  get triangles() { return triangles; },
  scene, camera, renderer, placeCar,
  open, setMode, look, player, plane, drawSurfaces,
  focus(p: V3) { focus = p; },
  step(seconds = 1, n = 1) { for (let i = 0; i < n; i++) frame(seconds, true); },
  freeze(v: boolean) { frozen = v; },
};
export type MapsHandle = typeof api;
(globalThis as unknown as { cartes: MapsHandle }).cartes = api;
reopen();
