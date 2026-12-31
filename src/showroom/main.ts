// Le showroom : choisir une voiture et sa teinte, tourner autour, voir au travers, l'éclater, la débattre à la main ou la secouer au banc.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import wasmUrl from '#revforge/revforge.wasm?url';
import { BODY_IDS, CarModel, DESIGNS, Garage, LODS, heatDiscs, loadLibrary, physicsFor, poseState, CAR_PRESETS, type BodyId, type CarPhysics } from '../cars/index.ts';
import type { Lod } from '../cars/body/kit.ts';
import { Bench, BENCH_MODES, type BenchInput, type BenchMode } from './bench.ts';
import { initialLang, setLang, t, currentLang, type TextKey } from './i18n.ts';
import { ContactShadow, StudioFloor, studioBackdrop, studioEnvironment, studioLights } from './studio.ts';
import { REPOSITORY } from '../links.ts';

const params = new URLSearchParams(location.search);
setLang(params.get('lang') === 'en' ? 'en' : params.get('lang') === 'fr' ? 'fr' : initialLang());

// ── La scène ──
const canvas = document.getElementById('stage') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: params.has('shot'), powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.14;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.environment = studioEnvironment(renderer);
const floor = new StudioFloor();
floor.mirror = params.get('mirror') !== '0';
const backdrop = studioBackdrop();
scene.add(floor.mesh, backdrop);
studioLights(scene);
const contact = new ContactShadow();
scene.add(contact.mesh);
const camera = new THREE.PerspectiveCamera(28, 1, 0.05, 80);
const orbit = new OrbitControls(camera, canvas);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.minDistance = 0.5;
orbit.maxDistance = 14;
orbit.maxPolarAngle = 1.72;
orbit.enablePan = true;
// Les vérins du banc.
const posts = new THREE.Group();
const postMaterial = new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.5, metalness: 0.6 });
const pads = [0, 1, 2, 3].map(() => {
  const g = new THREE.Group();
  const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.31, 0.03, 48), postMaterial);
  pad.position.y = -0.015;
  const ram = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.6, 24), new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 0.2, metalness: 1 }));
  ram.position.y = -0.33;
  pad.castShadow = pad.receiveShadow = true;
  g.add(pad, ram);
  posts.add(g);
  return g;
});
posts.visible = false;
scene.add(posts);

// ── L'état ──
const library = await loadLibrary(wasmUrl);
const garage = new Garage();
const physics = {} as Record<BodyId, CarPhysics>;
for (const id of BODY_IDS) {
  const v = library.createVehicle({ preset: CAR_PRESETS[id] });
  physics[id] = physicsFor(library, v, CAR_PRESETS[id]);
  v.destroy();
}
const wanted = params.get('car') as BodyId | null;
let current: BodyId = wanted && BODY_IDS.includes(wanted) ? wanted : 'coupe';
let paintIndex = Number(params.get('paint') ?? 0);
let car: CarModel;
let bench: Bench | null = null;
let shell: 'solid' | 'ghost' | 'exploded' = 'solid';
let ghost = 0, explode = 0;
const hand = { heave: 0, roll: 0, pitch: 0, steer: 0, brake: 0, spin: 0, reverse: false, lights: true };
const rig: BenchInput = { mode: 'bumps', amplitude: 0.035, frequency: 1.4, belt: 8, steer: 0, brake: 0 };
let turntable = !params.has('shot') && !matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Ce que le banc soulève : la voiture roule au-dessus du sol, sur ses vérins. */
let lift = 0;

type ViewName = 'threeQuarter' | 'rear' | 'side' | 'top' | 'wheel' | 'frontAxle' | 'rearAxle' | 'cabin';
const VIEWS: ViewName[] = ['threeQuarter', 'rear', 'side', 'top', 'wheel', 'frontAxle', 'rearAxle', 'cabin'];

/** Une vue : azimut (0 de face, 90 à gauche), hauteur, distance, et le point visé (repère de la voiture). */
function viewOf(v: ViewName, p: CarPhysics): { az: number; el: number; d: number; at: [number, number, number]; fov: number } {
  const size = p.length / 4.4;
  const mid = p.height * 0.42;
  switch (v) {
    case 'threeQuarter': return { az: 37, el: 10, d: 6.5 * size, at: [0.05, 0, mid], fov: 28 };
    case 'rear': return { az: 146, el: 12, d: 6.5 * size, at: [-0.05, 0, mid], fov: 28 };
    case 'side': return { az: 90, el: 3, d: 9 * size, at: [0, 0, mid], fov: 20 };
    case 'top': return { az: 90, el: 78, d: 9.6 * size, at: [0, 0, mid], fov: 24 };
    case 'wheel': return { az: 66, el: 7, d: 2.1, at: [p.axleX[0], p.halfTrack[0] + 0.05, p.wheelZ[0] + 0.02], fov: 26 };
    case 'frontAxle': return { az: 26, el: 14, d: 2.9, at: [p.axleX[0], 0.35, p.wheelZ[0] + 0.1], fov: 28 };
    case 'rearAxle': return { az: 156, el: 16, d: 2.9, at: [p.axleX[1], 0.3, p.wheelZ[1] + 0.08], fov: 28 };
    case 'cabin': return { az: 60, el: 18, d: 2.4, at: [p.seat[0] + 0.25, p.seat[1] * 0.6, p.seat[2] - 0.28], fov: 34 };
  }
}
let flight: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; fFrom: number; fTo: number; k: number } | null = null;
function goTo(v: ViewName, now = false): void {
  const q = viewOf(v, physics[current]);
  const az = (q.az * Math.PI) / 180, el = (q.el * Math.PI) / 180;
  // Sur un écran étroit, on recule pour que la voiture tienne en largeur.
  const aspect = innerWidth / innerHeight;
  const d = q.d * (aspect > 1.2 ? Math.max(1, 1.6 / aspect) : 0.95 / Math.max(aspect, 0.4));
  const target = new THREE.Vector3(q.at[0], q.at[2] + lift, -q.at[1]);
  const to = new THREE.Vector3(target.x + d * Math.cos(el) * Math.cos(az), target.y + d * Math.sin(el), target.z - d * Math.cos(el) * Math.sin(az));
  if (now) {
    camera.position.copy(to);
    orbit.target.copy(target);
    camera.fov = q.fov;
    camera.updateProjectionMatrix();
    orbit.update();
    flight = null;
  } else flight = { from: camera.position.clone(), to, tFrom: orbit.target.clone(), tTo: target, fFrom: camera.fov, fTo: q.fov, k: 0 };
  if (v !== 'threeQuarter') turntable = false;
  refresh();
}
orbit.addEventListener('start', () => {
  flight = null;
  turntable = false;
  refresh();
});

function setCar(id: BodyId, paint = 0): void {
  current = id;
  paintIndex = paint;
  loading.hidden = false;
  loading.textContent = t('loading');
  // Laisse le texte s'afficher avant le calcul.
  requestAnimationFrame(() => setTimeout(() => {
    car?.dispose();
    bench?.dispose();
    const onRig = bench !== null;
    bench = null;
    car = new CarModel(physics[id], garage, { paint: DESIGNS[id].paints[paintIndex], shadowLod: 0 });
    scene.add(car.root);
    if (onRig) bench = new Bench(library, id, physics[id]);
    Object.assign(hand, { heave: 0, roll: 0, pitch: 0, steer: 0, brake: 0, spin: 0 });
    applyShell();
    loading.hidden = true;
    goTo('threeQuarter', true);
    build();
    ready = true;
  }, 0));
}
function applyShell(): void {
  car.setGhost(ghost);
  car.setExplode(explode);
}

// ── La page ──
const ui = document.getElementById('ui')!;
const loading = document.getElementById('loading')!;
let ready = false;
const outputs = new Map<string, HTMLOutputElement>();
const toggles: { b: HTMLButtonElement; on: () => boolean }[] = [];
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & { class?: string } = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') e.className = String(v);
    else (e as unknown as Record<string, unknown>)[k] = v;
  }
  e.append(...kids);
  return e;
};
const chip = (label: string, on: () => boolean, click: () => void, id?: string): HTMLButtonElement => {
  const b = el('button', { type: 'button', textContent: label, onclick: () => { click(); refresh(); } });
  if (id) b.dataset.testid = id;
  toggles.push({ b, on });
  return b;
};
function slider(id: string, label: string, min: number, max: number, step: number, get: () => number, set: (v: number) => void, show: (v: number) => string, off?: () => boolean): HTMLElement {
  const input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), value: String(get()) });
  const output = el('output', { textContent: show(get()) });
  input.dataset.testid = `slider-${id}`;
  input.setAttribute('aria-label', label);
  input.oninput = () => {
    set(Number(input.value));
    output.textContent = show(get());
  };
  // Un double clic ramène au milieu.
  input.ondblclick = () => {
    set(min < 0 ? 0 : min);
    input.value = String(get());
    output.textContent = show(get());
  };
  outputs.set(id, output);
  const row = el('label', { class: 'row' }, el('span', { textContent: label }), input, output);
  if (off) offs.push({ row, off });
  return row;
}
const offs: { row: HTMLElement; off: () => boolean }[] = [];
const meters: { load: HTMLElement; travel: HTMLElement; loadText: HTMLElement; travelText: HTMLElement }[] = [];
let detail: HTMLElement;
const num = (v: number, d = 0): string => v.toLocaleString(currentLang(), { maximumFractionDigits: d, minimumFractionDigits: d });

function build(): void {
  ui.replaceChildren();
  toggles.length = offs.length = meters.length = 0;
  document.title = t('title');
  const p = physics[current];
  const design = DESIGNS[current];
  ui.append(el('header', { class: 'head' }, el('h1', { textContent: t('title') }), el('p', { textContent: t('tagline') })));
  const lang = el('button', { type: 'button', class: 'lang', textContent: t('language'), onclick: () => { setLang(currentLang() === 'fr' ? 'en' : 'fr'); build(); } });
  lang.dataset.testid = 'lang';
  const source = el('a', { href: REPOSITORY, target: '_blank', rel: 'noopener', class: 'source', title: t('source.title'), textContent: t('source') });
  ui.append(el('div', { class: 'links' }, source, lang));

  const list = el('div', { class: 'list' }, ...BODY_IDS.map((id) => chip(t(`car.${id}`), () => id === current, () => id !== current && setCar(id), `car-${id}`)));
  const paints = el('div', { class: 'paints' }, ...design.paints.map((q, i) => {
    const b = chip('', () => i === paintIndex, () => { paintIndex = i; car.setPaint(q); }, `paint-${i}`);
    const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
    b.style.setProperty('--a', hex(q.color));
    b.style.setProperty('--b', hex(q.accent ?? q.color));
    b.setAttribute('aria-label', `${t('paint')} ${i + 1}`);
    return b;
  }));
  const spec = [
    `${num(p.length, 2)} × ${num(p.width, 2)} × ${num(p.height, 2)} m`,
    [...new Set(p.suspension)].map((s) => t(`susp.${s}`)).join(', '),
    `${p.preset.cylinders} ${t('cylinders')}, ${t(`drive.${p.drive}`)}`,
  ].join('  ·  ');
  ui.append(el('div', { class: 'cars' }, el('div', {}, el('h2', { class: 'name', textContent: t(`car.${current}`) }), el('p', { class: 'spec', textContent: spec }), list), paints));

  const side = el('aside', { class: 'side' });
  const section = (title: TextKey, ...kids: Node[]): void => {
    side.append(el('section', {}, el('h2', { textContent: t(title) }), ...kids));
  };
  section('view', el('div', { class: 'chips' }, ...VIEWS.map((v) => chip(t(`view.${v}`), () => false, () => goTo(v), `view-${v}`)), chip(t('turntable'), () => turntable, () => { turntable = !turntable; }, 'turntable')));
  section('body', el('div', { class: 'chips' }, ...(['solid', 'ghost', 'exploded'] as const).map((s) => chip(t(`body.${s}`), () => shell === s, () => { shell = s; }, `body-${s}`))));
  const onRig = (): boolean => bench !== null;
  const deg = (v: number): string => `${num((v * 180) / Math.PI, 1)}°`;
  const maxSteer = p.maxSteer;
  section('chassis',
    slider('heave', t('heave'), -Math.min(...p.rebound), Math.min(...p.bump), 0.001, () => hand.heave, (v) => { hand.heave = v; }, (v) => `${num(v * 1000)} mm`, onRig),
    slider('roll', t('roll'), -0.1, 0.1, 0.001, () => hand.roll, (v) => { hand.roll = v; }, deg, onRig),
    slider('pitch', t('pitch'), -0.05, 0.05, 0.0005, () => hand.pitch, (v) => { hand.pitch = v; }, deg, onRig),
    slider('steer', t('steer'), -maxSteer, maxSteer, 0.005, () => hand.steer, (v) => { hand.steer = v; }, deg),
    slider('brake', t('brake'), 0, 1, 0.01, () => hand.brake, (v) => { hand.brake = v; }, (v) => `${num(v * 100)} %`),
    slider('spin', t('spin'), 0, 70, 0.5, () => hand.spin, (v) => { hand.spin = v; }, (v) => `${num(v * 3.6)} km/h`),
    el('div', { class: 'chips' }, chip(t('lights'), () => hand.lights, () => { hand.lights = !hand.lights; }, 'lights'), chip(t('reverse'), () => hand.reverse, () => { hand.reverse = !hand.reverse; }, 'reverse')),
  );
  const toggle = chip(t(bench ? 'bench.off' : 'bench.on'), onRig, () => {
    if (bench) {
      bench.dispose();
      bench = null;
    } else bench = new Bench(library, current, physics[current]);
    build();
  }, 'bench');
  toggle.className = 'big';
  const wheels = el('div', { class: 'wheels' });
  for (let i = 0; i < 4; i++) {
    const load = el('i'), travel = el('i'), loadText = el('span'), travelText = el('span');
    wheels.append(el('div', {}, el('b', { textContent: t(`wheel.${i as 0}`) }), loadText, el('div', { class: 'meter' }, load), el('b', { textContent: t('travel') }), travelText, el('div', { class: 'meter bi' }, travel)));
    meters.push({ load, travel, loadText, travelText });
  }
  section('bench', toggle,
    el('div', { class: 'chips' }, ...BENCH_MODES.map((m: BenchMode) => chip(t(`bench.${m}`), () => rig.mode === m, () => { rig.mode = m; }, `mode-${m}`))),
    slider('amplitude', t('amplitude'), 0, 0.08, 0.001, () => rig.amplitude, (v) => { rig.amplitude = v; }, (v) => `${num(v * 1000)} mm`, () => !onRig()),
    slider('frequency', t('frequency'), 0.3, 12, 0.1, () => rig.frequency, (v) => { rig.frequency = v; }, (v) => `${num(v, 1)} Hz`, () => !onRig()),
    wheels,
    el('p', { class: 'note', textContent: t('bench.note') }),
  );
  detail = el('p', { class: 'detail' });
  section('detail', el('div', { class: 'chips' }, ...LODS.map((l) => chip(String(l), () => car.lod === l, () => car.setLod(l), `lod-${l}`))), detail);
  ui.append(side);
  refresh();
}

function refresh(): void {
  for (const { b, on } of toggles) b.setAttribute('aria-pressed', String(on()));
  for (const { row, off } of offs) row.dataset.off = String(off());
  if (detail && car) {
    const s = car.stats(car.lod);
    detail.textContent = `${num(s.triangles)} ${t('triangles')}, ${s.drawCalls} ${t('calls')}`;
  }
}

// ── La boucle ──
function resize(): void {
  const ratio = Math.min(devicePixelRatio, Number(params.get('ratio') ?? 2));
  renderer.setPixelRatio(ratio);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  // La voiture se centre dans la place que laissent le volet et les textes.
  const pad = innerWidth > 820 ? 150 : 0, low = innerWidth > 820 ? 46 : innerHeight * 0.06;
  camera.setViewOffset(innerWidth, innerHeight, params.has('bare') ? 0 : pad, params.has('bare') ? 0 : low, innerWidth, innerHeight);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

let last = performance.now();
let spinAngle = [0, 0, 0, 0];
const hiddenInFloor: THREE.Object3D[] = [floor.mesh, backdrop, contact.mesh];
/** Une machine lente perd d'abord le reflet du sol, puis de la finesse. */
const pace = { slow: 0, count: 0 };
function adapt(dt: number): void {
  if (params.has('shot') || !ready) return;
  pace.count++;
  pace.slow += dt > 0.026 ? 1 : 0;
  if (pace.count < 90) return;
  if (pace.slow > 60) {
    if (floor.mirror) floor.mirror = false;
    else if (renderer.getPixelRatio() > 1) renderer.setPixelRatio(Math.max(1, renderer.getPixelRatio() * 0.75));
  }
  pace.count = pace.slow = 0;
}
function frame(now: number, fixed?: number): void {
  // La date d’une image peut précéder la dernière lue, après un long calcul : jamais de pas négatif.
  const dt = fixed ?? Math.min(Math.max((now - last) / 1000, 0), 0.1);
  last = Math.max(last, now);
  if (car && ready) tick(dt);
  if (flight) {
    flight.k = Math.min(1, flight.k + dt / 0.9);
    const k = flight.k * flight.k * (3 - 2 * flight.k);
    // La caméra tourne autour de la voiture plutôt que de la traverser.
    const a = flight.from.clone().sub(flight.tFrom), b = flight.to.clone().sub(flight.tTo);
    const r = a.length() + (b.length() - a.length()) * k;
    const sa = new THREE.Spherical().setFromVector3(a), sb = new THREE.Spherical().setFromVector3(b);
    const turn = Math.atan2(Math.sin(sb.theta - sa.theta), Math.cos(sb.theta - sa.theta));
    orbit.target.lerpVectors(flight.tFrom, flight.tTo, k);
    camera.position.setFromSpherical(new THREE.Spherical(r, sa.phi + (sb.phi - sa.phi) * k, sa.theta + turn * k)).add(orbit.target);
    camera.fov = flight.fFrom + (flight.fTo - flight.fFrom) * k;
    camera.updateProjectionMatrix();
    if (flight.k >= 1) flight = null;
  }
  orbit.autoRotate = turntable && !flight;
  orbit.autoRotateSpeed = -0.9;
  orbit.update(dt);
  adapt(dt);
  floor.render(renderer, scene, camera, hiddenInFloor);
  renderer.render(scene, camera);
}

function tick(dt: number): void {
  const p = car.physics;
  const s = car.state;
  const ease = (v: number, to: number, rate: number): number => v + (to - v) * Math.min(1, dt * rate);
  const g = shell === 'ghost' ? 1 : 0, e = shell === 'exploded' ? 1 : 0;
  if (Math.abs(g - ghost) > 1e-3 || Math.abs(e - explode) > 1e-3) {
    ghost = Math.abs(g - ghost) < 0.004 ? g : ease(ghost, g, 6);
    explode = Math.abs(e - explode) < 0.004 ? e : ease(explode, e, 5);
    applyShell();
  }
  s.brake = hand.brake;
  s.reverse = hand.reverse;
  s.lights = hand.lights;
  if (bench) {
    rig.steer = hand.steer;
    rig.brake = hand.brake;
    rig.belt = hand.spin;
    bench.advance(dt, rig);
    bench.read(s);
    const q = bench.pose;
    lift = ease(lift, 0.34, 4);
    car.setPose([q.position[0], q.position[1], q.position[2] + lift], q.orientation);
    for (let i = 0; i < 4; i++) pads[i].position.set(p.axleX[i < 2 ? 0 : 1], bench.heights[i] + lift, -(i % 2 === 0 ? 1 : -1) * p.halfTrack[i < 2 ? 0 : 1]);
  } else {
    const pose = poseState(p, s, hand);
    lift = ease(lift, 0, 4);
    if (lift < 0.002) lift = 0;
    car.setPose([pose.position[0], pose.position[1], pose.position[2] + lift], pose.orientation);
    for (let i = 0; i < 4; i++) {
      const w = s.wheels[i];
      // À la main : le frein arrête la roue qu'on a lancée.
      const want = hand.spin / p.tyreRadius[i < 2 ? 0 : 1];
      w.omega = ease(w.omega, hand.brake > 0.02 ? want * Math.max(0, 1 - hand.brake * 1.4) : want, hand.brake > 0.02 ? 3 : 1.6);
      spinAngle[i] += w.omega * dt;
      w.spin = spinAngle[i];
      w.brake = hand.brake;
      w.brakeNm = hand.brake * 1400;
      w.load = 0;
    }
    for (let i = 0; i < 4; i++) pads[i].position.set(p.axleX[i < 2 ? 0 : 1], lift - 0.03, -(i % 2 === 0 ? 1 : -1) * p.halfTrack[i < 2 ? 0 : 1]);
  }
  posts.visible = lift > 0.01;
  heatDiscs(s, dt);
  car.update(s);
  contact.fit(p.length, p.width, s.wheels.map((w) => [w.center[0], w.center[1]] as const), Math.max(0.12, 1 - lift * 2 - explode * 0.6));
  meters.forEach((m, i) => {
    const w = s.wheels[i];
    m.load.style.width = `${Math.min(100, (w.load / 9000) * 100)}%`;
    m.loadText.textContent = w.load > 0 ? `${num(w.load)} N` : '';
    const f = w.travel / (w.travel > 0 ? p.bump[i < 2 ? 0 : 1] : p.rebound[i < 2 ? 0 : 1]);
    m.travel.style.left = `${f < 0 ? 50 + 50 * Math.max(f, -1) : 50}%`;
    m.travel.style.width = `${50 * Math.min(Math.abs(f), 1)}%`;
    m.travelText.textContent = `${num(w.travel * 1000)} mm`;
  });
}

// ── Ce dont se servent les essais et les captures ──
export interface ShowroomHandle {
  readonly ready: boolean;
  readonly car: BodyId;
  setCar: typeof setCar;
  view: (v: ViewName) => void;
  camera: (az: number, elevation: number, d: number, at: [number, number, number], fov: number) => void;
  shell: (s: typeof shell) => void;
  hand: typeof hand;
  rig: typeof rig;
  bench: (on: boolean) => void;
  /** Avance du temps donné, puis dessine, sauf si `draw` est faux. */
  step: (seconds: number, draw?: boolean) => void;
  model: () => CarModel;
  info: () => { triangles: number; calls: number };
}
const handle: ShowroomHandle = {
  get ready() { return ready && loading.hidden === true; },
  get car() { return current; },
  setCar: (id, paint) => { ready = false; setCar(id, paint); },
  view: (v) => goTo(v, true),
  camera: (az, elevation, d, at, fov) => {
    const a = (az * Math.PI) / 180, e = (elevation * Math.PI) / 180;
    orbit.target.set(at[0], at[2], -at[1]);
    camera.position.set(at[0] + d * Math.cos(e) * Math.cos(a), at[2] + d * Math.sin(e), -at[1] - d * Math.cos(e) * Math.sin(a));
    camera.fov = fov;
    camera.updateProjectionMatrix();
    flight = null;
    turntable = false;
    orbit.update();
  },
  shell: (s) => { shell = s; ghost = s === 'ghost' ? 1 : 0; explode = s === 'exploded' ? 1 : 0; applyShell(); },
  hand,
  rig,
  bench: (on) => {
    if (on === (bench !== null)) return;
    if (bench) { bench.dispose(); bench = null; } else bench = new Bench(library, current, physics[current]);
    lift = on ? 0.34 : 0;
    build();
  },
  step: (seconds, draw = true) => {
    for (let k = 0; k < Math.round(seconds * 60); k++) tick(1 / 60);
    if (draw) frame(performance.now(), 0);
  },
  model: () => car,
  info: () => ({ triangles: renderer.info.render.triangles, calls: renderer.info.render.calls }),
};
(globalThis as unknown as { showroom: ShowroomHandle }).showroom = handle;

if (params.has('bare')) ui.hidden = true;
setCar(current, paintIndex);
renderer.setAnimationLoop((now) => frame(now));
export type { Lod };
