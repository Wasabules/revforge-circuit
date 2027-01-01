// Une page d'atelier : une carrosserie nue sous un éclairage simple, pour juger les surfaces.
import * as THREE from 'three';
import { loadLibrary, readPhysics } from '../cars/library.ts';
import { styled, type BodyId } from '../cars/physics.ts';
import { DESIGNS } from '../cars/designs/index.ts';
import { CarModel, Garage } from '../cars/car.ts';
import { ContactShadow, StudioFloor, studioBackdrop, studioEnvironment, studioLights } from './studio.ts';

const q = new URLSearchParams(location.search);
const id = (q.get('car') ?? 'compact') as BodyId;
const W = Number(q.get('w') ?? 1600), H = Number(q.get('h') ?? 900);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.environment = studioEnvironment(renderer);
const lib = await loadLibrary(new URL('../../vendor/revforge/revforge.wasm', import.meta.url));
const { physics } = readPhysics(lib, id, q.get('engine') ?? undefined);
const garage = new Garage();
const car = new CarModel(styled(physics, Number(q.get('style') ?? 0)), garage, { lod: Number(q.get('lod') ?? 0) as 0, shadowLod: 0, paint: { ...DESIGNS[id].paints[Number(q.get('paint') ?? 0)] } });
car.setPose([physics.offset[0], 0, physics.offset[2]], [1, 0, 0, 0]);
scene.add(car.root);
const mode = q.get('mode') ?? 'paint';
if (mode !== 'paint') {
  const zebra = new THREE.ShaderMaterial({
    vertexShader: 'varying vec3 n; varying vec3 v; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); n = normalize(normalMatrix*normal); v = normalize(p.xyz); gl_Position = projectionMatrix*p; }',
    fragmentShader: 'varying vec3 n; varying vec3 v; void main(){ vec3 r = reflect(normalize(v), normalize(n)); float s = step(.5, fract((r.y + .15*r.x)*9.)); gl_FragColor = vec4(vec3(mix(.12,.95,s)),1.); }',
  });
  car.root.traverse((o) => { if (o instanceof THREE.Mesh && /_(paint|accent)_/.test(o.name)) o.material = mode === 'zebra' ? zebra : mode === 'wire' ? new THREE.MeshBasicMaterial({ wireframe: true, color: 0x00ff88 }) : new THREE.MeshStandardMaterial({ color: 0xb0a898, roughness: 0.6 }); });
}
for (const h of (q.get('hide') ?? '').split(',')) if (h) car.root.traverse((o) => { if (o.name.includes('_' + h + '_')) o.visible = false; });
const st = car.state;
const steer = Number(q.get('steer') ?? 0);
for (let i = 0; i < 4; i++) {
  const w = st.wheels[i];
  const tr = Number(q.get('t' + i) ?? q.get('travel') ?? 0);
  w.travel = tr; w.center[2] += tr;
  if (i < 2) w.steer = steer;
  w.spin = Number(q.get('spin') ?? 0.3); w.omega = Number(q.get('omega') ?? 0);
  w.heat = Number(q.get('heat') ?? 0);
}
st.steeringWheel = steer * physics.steeringRatio;
st.brake = Number(q.get('brake') ?? 0);
st.reverse = q.has('reverse');
st.lights = !q.has('off');
// Le pilote d'une moto : son buste, ses pieds, et la moto qu'il penche ou qu'il cabre.
const lean = Number(q.get('lean') ?? 0), nose = Number(q.get('pitch') ?? 0);
if (st.rider) Object.assign(st.rider, { lean, pitch: nose, lateral: Number(q.get('lateral') ?? 0), forward: Number(q.get('forward') ?? 0), tuck: Number(q.get('tuck') ?? 0), shift: Number(q.get('shift') ?? 0), feet: [Number(q.get('footL') ?? 0), Number(q.get('footR') ?? 0)] });
st.inside = q.has('inside');
if (lean || nose) {
  const g = physics.offset[2], cr = Math.cos(-lean / 2), sr = Math.sin(-lean / 2), cp = Math.cos(-nose / 2), sp = Math.sin(-nose / 2);
  // Autour de la ligne de contact, ou de la roue arrière.
  const back = nose > 0 ? physics.axleX[1] - physics.offset[0] : physics.axleX[0] - physics.offset[0], R = physics.tyreRadius[0];
  const lift = nose ? R + (g - R) * Math.cos(nose) - back * Math.sin(nose) - g : 0, along = nose ? back - back * Math.cos(nose) - (g - R) * Math.sin(nose) : 0;
  car.setPose([physics.offset[0] + along, g * Math.sin(-lean) * -1, g * Math.cos(lean) + lift], [cr * cp, sr * cp, cr * sp, -sr * sp]);
}
car.update(st);
if (q.has('ghost')) car.setGhost(Number(q.get('ghost')));
if (q.has('explode')) car.setExplode(Number(q.get('explode')));
const floor = new StudioFloor();
const backdrop = studioBackdrop();
scene.add(floor.mesh, backdrop);
studioLights(scene);
const contact = new ContactShadow();
contact.fit(physics.length, physics.width, [0, 1, 2, 3].map((i) => [st.wheels[i].center[0], st.wheels[i].center[1]] as const));
scene.add(contact.mesh);
const VIEWS: Record<string, [number, number, number, number]> = {
  // azimut (0 : de face), hauteur, distance, visée z
  f34: [38, 14, 6.6, 0.55], r34: [142, 14, 6.6, 0.55], side: [90, 4, 8, 0.6], top: [90, 80, 8.5, 0.5], front: [0, 6, 6.5, 0.6], rear: [180, 6, 6.5, 0.6], hi: [40, 35, 7, 0.5], low: [50, 2, 6, 0.6],
};
const v = VIEWS[q.get('view') ?? 'f34'];
const cam = new THREE.PerspectiveCamera(Number(q.get('fov') ?? 30), W / H, 0.1, 60);
const az = ((Number(q.get('az') ?? v[0])) * Math.PI) / 180, el = (Number(q.get('el') ?? v[1]) * Math.PI) / 180;
const D = Number(q.get('d') ?? v[2]) * 1.05;
const T = new THREE.Vector3(Number(q.get('tx') ?? 0), Number(q.get('tz') ?? v[3]), -Number(q.get('ty') ?? 0));
cam.position.set(T.x + D * Math.cos(el) * Math.cos(az), T.y + D * Math.sin(el), T.z - D * Math.cos(el) * Math.sin(az));
cam.lookAt(T);
renderer.render(scene, cam);
floor.render(renderer, scene, cam, [floor.mesh, backdrop, contact.mesh]);
renderer.render(scene, cam);
(window as unknown as { __ready: unknown }).__ready = car.stats(car.lod);
