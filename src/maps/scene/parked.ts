// Les voitures garées : les six modèles du jeu, en cinq finesses instanciées. Seules celles que l'œil voit sont dessinées ; d'une finesse à l'autre, elles
// se relaient pixel par pixel (fade.ts). Leur ombre de contact est lue par le sol dans une petite carte (`parkedShade`).
import * as THREE from 'three';
import { DESIGNS } from '../../cars/designs/index.ts';
import { CLOSED_BODIES, type ClosedBodyId } from '../../cars/physics.ts';
import { FOOTPRINTS, type ParkedCar } from '../kit/parked.ts';
import type { Layer } from './base.ts';
import { toLight, touches, type CascadeSize, type LightAxes, type Spot } from './cascades.ts';
import { DITHER, KEPT, relay } from './fade.ts';
import { litByLamps, type LampUniforms } from './lamps.ts';
import { LEVELS, type PackedCar } from './parkedBuild.ts';
import type { ParkedAnswer } from './parked.worker.ts';

/** Les finesses d'une carrosserie ; la première arrive après les autres. */
type Models = Record<ClosedBodyId, (PackedCar | null)[]>;
interface Stock {
  models: Models;
  /** Toutes les voitures ont de quoi se montrer. */
  plain: Promise<void>;
}
let stock: Stock | null = null;

/** Les modèles, construits hors de la page une fois pour toutes. */
export function parkedModels(): Stock {
  if (stock) return stock;
  const models = Object.fromEntries(CLOSED_BODIES.map((b) => [b, Array<PackedCar | null>(LEVELS).fill(null)])) as Models;
  const halves = [CLOSED_BODIES.filter((_, i) => i % 2 === 0), CLOSED_BODIES.filter((_, i) => i % 2 === 1)];
  const plain = Promise.all(halves.map((bodies) => new Promise<void>((done, fail) => {
    const worker = new Worker(new URL('./parked.worker.ts', import.meta.url), { type: 'module' });
    let left = bodies.length, fine = bodies.length;
    const stop = (e: Error): void => {
      worker.terminate();
      fail(e);
    };
    worker.onerror = (e) => stop(new Error(e.message));
    worker.onmessage = ({ data }: MessageEvent<ParkedAnswer>) => {
      if (data.error || !data.body) return stop(new Error(data.error));
      const levels = models[data.body];
      if (data.levels) {
        data.levels.forEach((l, k) => (levels[k + 1] = l));
        if (--left === 0) done();
      }
      if (data.fine) {
        levels[0] = data.fine;
        if (--fine === 0) worker.terminate();
      }
    };
    worker.postMessage(bodies);
  }))).then(() => undefined);
  stock = { models, plain };
  // Un échec ne condamne pas la page entière : la prochaine carte réessaie.
  plain.catch(() => (stock = null));
  return stock;
}

/** Ce que le sol lit des voitures garées : dans chaque case, la plus proche. Au large, aucune. */
export interface ParkedShade {
  uParked: { value: THREE.DataTexture };
  uParkedBox: { value: THREE.Vector4 };
}
const SHADE_CELL = 2;
export function parkedShade(cars: readonly ParkedCar[], box: { x0: number; y0: number; x1: number; y1: number }): ParkedShade {
  const w = Math.ceil((box.x1 - box.x0) / SHADE_CELL), h = Math.ceil((box.y1 - box.y0) / SHADE_CELL);
  const data = new Uint16Array(4 * w * h), best = new Float32Array(w * h).fill(4);
  const half = THREE.DataUtils.toHalfFloat;
  for (let i = 0; i < w * h; i++) data[4 * i] = half(60);
  for (const c of cars) {
    const f = FOOTPRINTS[c.body], cs = Math.cos(c.heading), sn = Math.sin(c.heading);
    const i0 = Math.floor((c.x - box.x0) / SHADE_CELL), j0 = Math.floor((c.y - box.y0) / SHADE_CELL);
    for (let j = Math.max(0, j0 - 4); j <= Math.min(h - 1, j0 + 4); j++) for (let i = Math.max(0, i0 - 4); i <= Math.min(w - 1, i0 + 4); i++) {
      const dx = box.x0 + (i + 0.5) * SHADE_CELL - c.x, dy = box.y0 + (j + 0.5) * SHADE_CELL - c.y;
      const qx = Math.abs(dx * cs + dy * sn) - f.length / 2, qy = Math.abs(dy * cs - dx * sn) - f.width / 2;
      const e = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0), at = j * w + i;
      if (e >= best[at]) continue;
      best[at] = e;
      // Le milieu de la case dans le repère de la voiture, la direction de celle-ci, sa demi-longueur.
      data.set([half(dx * cs + dy * sn), half(dy * cs - dx * sn), half(Math.atan2(sn, cs)), half(f.length / 2)], 4 * at);
    }
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return { uParked: { value: t }, uParkedBox: { value: new THREE.Vector4(box.x0, box.y0, 1 / (w * SHADE_CELL), 1 / (h * SHADE_CELL)) } };
}

export const PARKED_GLSL = /* glsl */ `
uniform sampler2D uParked;
uniform vec4 uParkedBox;
float underParked(vec2 p) {
  vec2 uv = (p - uParkedBox.xy) * uParkedBox.zw, cell = fract(uv * vec2(textureSize(uParked, 0))) - 0.5;
  vec4 c = textureLod(uParked, uv, 0.0);
  float s = sin(c.z), k = cos(c.z);
  vec2 d = cell * ${SHADE_CELL.toFixed(1)}, q = abs(c.xy + vec2(d.x * k + d.y * s, d.y * k - d.x * s)) - vec2(c.w - 0.3, 0.72);
  float e = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  return mix(0.16, 1.0, smoothstep(-0.45, 0.75, e));
}
`;

/** Les relais (m), d'une finesse à la suivante, et où la dernière s'efface. */
const RELAYS: Readonly<Record<'low' | 'medium' | 'high', readonly (readonly [number, number])[]>> = {
  low: [[4, 6.5], [13, 18], [34, 46], [75, 95], [190, 250]],
  medium: [[6.5, 10], [20, 27], [50, 66], [115, 145], [320, 400]],
  high: [[10, 15], [36, 48], [90, 115], [200, 240], [430, 520]],
};
/** Ce que met la finesse de près à gagner sa place une fois construite (s). */
const ARRIVES = 1.2;

interface Uniforms {
  uBand: { value: THREE.Vector4 };
}

function parkedMaterial(u: Uniforms, lamps: LampUniforms): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 tint;
attribute vec4 surf;
attribute vec4 aPaint;
attribute vec4 aAccent;
uniform vec4 uBand;
varying vec2 vKeep;
varying vec3 vTint;
varying vec3 vSurf;
${KEPT}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  float flag = floor(surf.w * 255.0 + 0.5);
  vec4 own = flag > 1.5 ? aAccent : flag > 0.5 ? aPaint : vec4(tint.rgb * tint.rgb, 0.0);
  vTint = flag > 0.5 ? own.rgb * own.rgb : own.rgb;
  vSurf = flag > 0.5 ? vec3(mix(0.2, 0.3, own.w), own.w, surf.z) : surf.xyz;
  vKeep = keptAt(uBand, length((modelViewMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.6, 1.0))).xyz));
}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vKeep;\nvarying vec3 vTint;\nvarying vec3 vSurf;\n${DITHER}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
{
  float at = ditherAt();
  if (at < vKeep.x || at >= vKeep.y) discard;
}`)
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vTint;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.x, 0.05, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vSurf.z;\nreflectedLight.indirectSpecular *= vSurf.z;');
  };
  m.customProgramCacheKey = () => 'revforge-parked';
  litByLamps(m, lamps, { mirror: true });
  return m;
}

/** Une couleur en racine sur huit bits, et une part. */
const pack = (hex: number, w: number): number[] => {
  const c = new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
  return [c.r, c.g, c.b].map((v) => Math.round(255 * Math.sqrt(v))).concat(Math.round(255 * w));
};

interface Drawn {
  mesh: THREE.InstancedMesh;
  paint: THREE.InstancedBufferAttribute;
  accent: THREE.InstancedBufferAttribute;
  /** Les voitures dessinées à la dernière image. */
  list: number[];
  next: number[];
}

export class ParkedLayer implements Layer {
  /** `userData.fine` : la finesse de près a pris sa place. */
  readonly object = new THREE.Group();
  private readonly cars: readonly ParkedCar[];
  private readonly models: Models;
  private readonly geometries = new Map<PackedCar, THREE.BufferGeometry>();
  private readonly uniforms: Uniforms[] = Array.from({ length: LEVELS }, () => ({ uBand: { value: new THREE.Vector4() } }));
  private readonly materials: THREE.MeshStandardMaterial[];
  private readonly drawn = new Map<ClosedBodyId, (Drawn | null)[]>();
  private readonly casters: Partial<Record<ClosedBodyId, THREE.InstancedMesh>>[] = [{}, {}, {}, {}];
  /** La coque n'a pas de dessous : ses faces au soleil portent l'ombre, un peu en retrait pour ne pas se la porter. */
  private readonly casterMaterial = new THREE.MeshDepthMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 8 });
  private readonly matrices: THREE.Matrix4[];
  private readonly tints: { paint: number[]; accent: number[] }[];
  private readonly relays: readonly (readonly [number, number])[];
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 2.9);
  private readonly frustum = new THREE.Frustum();
  private readonly view = new THREE.Matrix4();
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };
  private ready = 0;
  private clock = -1;

  /** Les modèles simples doivent être là (`parkedModels().plain`) ; ceux de près prennent leur place en arrivant. */
  constructor(cars: readonly ParkedCar[], stock: { models: Models }, o: { lamps: LampUniforms; quality: 'low' | 'medium' | 'high' }) {
    this.cars = cars;
    this.models = stock.models;
    this.relays = RELAYS[o.quality];
    this.materials = this.uniforms.map((u) => parkedMaterial(u, o.lamps));
    this.matrices = cars.map((c) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(c.roll, -c.pitch, c.heading, 'ZYX')).setPosition(c.x, c.y, c.z));
    this.tints = cars.map((c) => {
      const all = DESIGNS[c.body].paints, p = all[c.paint % all.length];
      return { paint: pack(p.color, 0.7 * p.metal), accent: pack(p.accent ?? p.color, p.accent === undefined ? 0.7 * p.metal : 0.07) };
    });
    for (const body of CLOSED_BODIES) {
      const count = cars.filter((c) => c.body === body).length;
      if (!count) continue;
      const levels = this.models[body];
      this.drawn.set(body, levels.map((l, k) => (l ? this.make(body, k, l, count) : null)));
      for (const k of [0, 1, 2, 3]) {
        // De près, la silhouette juste ; plus loin, sa réduction.
        const shape = levels[k === 0 ? 2 : 3]!;
        const m = new THREE.InstancedMesh(this.shape(shape), this.casterMaterial, count);
        m.frustumCulled = false;
        m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
        m.matrixWorld.makeRotationX(-Math.PI / 2);
        m.name = `ombre_garees_${body}`;
        this.casters[k][body] = m;
      }
    }
    this.object.name = 'garees';
    this.object.userData.fine = false;
    this.place(0);
  }

  /** Une géométrie de plus sur les mêmes sommets. */
  private shape(p: PackedCar): THREE.BufferGeometry {
    let of = this.geometries.get(p);
    if (!of) {
      of = new THREE.BufferGeometry();
      of.setAttribute('position', new THREE.BufferAttribute(p.position, 3));
      of.setAttribute('normal', new THREE.BufferAttribute(p.normal, 4, true));
      of.setAttribute('tint', new THREE.BufferAttribute(p.color, 4, true));
      of.setAttribute('surf', new THREE.BufferAttribute(p.surf, 4, true));
      of.setIndex(new THREE.BufferAttribute(p.index, 1));
      this.geometries.set(p, of);
    }
    const g = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(of.attributes)) g.setAttribute(name, a);
    return g.setIndex(of.index);
  }
  private make(body: ClosedBodyId, level: number, p: PackedCar, count: number): Drawn {
    const g = this.shape(p);
    const paint = new THREE.InstancedBufferAttribute(new Uint8Array(4 * count), 4, true), accent = new THREE.InstancedBufferAttribute(new Uint8Array(4 * count), 4, true);
    g.setAttribute('aPaint', paint);
    g.setAttribute('aAccent', accent);
    const mesh = new THREE.InstancedMesh(g, this.materials[level], count);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.count = 0;
    mesh.visible = false;
    mesh.name = `garees_${body}_${level}`;
    this.object.add(mesh);
    return { mesh, paint, accent, list: [], next: [] };
  }

  /** Les bandes de chaque finesse ; `ready` : la part de sa place que tient celle de près. */
  private place(ready: number): void {
    this.ready = ready;
    const step = (k: number): { comes: [number, number]; goes: [number, number] } => {
      const [a, b] = this.relays[k], r = k === 0 ? ready : 1;
      return relay(a * r, b * r + 1e-3);
    };
    for (let k = 0; k < LEVELS; k++) {
      const u = this.uniforms[k].uBand.value, goes = step(k).goes, comes = k === 0 || (k === 1 && ready === 0) ? [-2, -1] : step(k - 1).comes;
      u.set(comes[0], comes[1], goes[0], goes[1]);
    }
    if (ready === 0) this.uniforms[0].uBand.value.set(-2, -1, -1, -0.5);
  }

  update(eye: THREE.Vector3, camera: THREE.PerspectiveCamera, seconds: number): void {
    const dt = this.clock < 0 ? 0 : Math.min(0.1, Math.max(0, seconds - this.clock));
    this.clock = seconds;
    // La finesse de près arrive : elle gagne sa place peu à peu, une fois toutes les carrosseries prêtes.
    if (this.ready < 1 && [...this.drawn.keys()].every((body) => this.models[body][0])) {
      const next = [...this.drawn].find(([, list]) => !list[0]);
      if (next) next[1][0] = this.make(next[0], 0, this.models[next[0]][0]!, next[1][1]!.mesh.instanceMatrix.count);
      // Une horloge arrêtée (une capture) ne l'attend pas.
      else this.place(dt > 0 ? Math.min(1, this.ready + dt / ARRIVES) : 1);
      this.object.userData.fine = !next && this.ready === 1;
    }
    this.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.view);
    for (const list of this.drawn.values()) for (const d of list) if (d) d.next.length = 0;
    const far = this.relays[LEVELS - 1][1], { center } = this.sphere;
    for (let i = 0; i < this.cars.length; i++) {
      const c = this.cars[i], dx = c.x - eye.x, dy = c.y - eye.y, dz = c.z + 0.6 - eye.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > far) continue;
      center.set(c.x, c.z + 0.6, -c.y);
      if (!this.frustum.intersectsSphere(this.sphere)) continue;
      const list = this.drawn.get(c.body)!;
      for (let k = 0; k < LEVELS; k++) {
        const b = this.uniforms[k].uBand.value;
        // Un peu large : le nuanceur tranche, au même point de la voiture.
        if (d > b.x - 0.1 && d < b.w + 0.1) list[k]?.next.push(i);
      }
    }
    for (const list of this.drawn.values()) for (const d of list) if (d) this.fill(d);
  }
  private fill(d: Drawn): void {
    let same = d.next.length === d.list.length;
    for (let k = 0; same && k < d.next.length; k++) same = d.next[k] === d.list[k];
    if (same) return;
    const { instanceMatrix } = d.mesh;
    d.next.forEach((i, k) => {
      this.matrices[i].toArray(instanceMatrix.array, 16 * k);
      d.paint.array.set(this.tints[i].paint, 4 * k);
      d.accent.array.set(this.tints[i].accent, 4 * k);
    });
    instanceMatrix.needsUpdate = d.paint.needsUpdate = d.accent.needsUpdate = true;
    d.mesh.count = d.next.length;
    d.mesh.visible = d.next.length > 0;
    [d.list, d.next] = [d.next, d.list];
  }

  collect(k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void {
    const set = this.casters[Math.min(k, this.casters.length - 1)];
    for (const body of CLOSED_BODIES) {
      const m = set[body];
      if (!m) continue;
      let n = 0;
      this.cars.forEach((c, i) => {
        if (c.body !== body) return;
        toLight(axes, c.x, c.y, c.z, this.spot);
        if (touches(size, box, this.spot.u, this.spot.v, 3)) m.setMatrixAt(n++, this.matrices[i]);
      });
      if (!n) continue;
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      m.userData.weight = (n * m.geometry.index!.count) / 3;
      out.push(m);
    }
  }

  dispose(): void {
    for (const list of this.drawn.values()) for (const d of list) if (d) {
      d.mesh.geometry.dispose();
      d.mesh.dispose();
    }
    for (const set of this.casters) for (const m of Object.values(set)) {
      m.geometry.dispose();
      m.dispose();
    }
    for (const g of this.geometries.values()) g.dispose();
    for (const m of this.materials) m.dispose();
    this.casterMaterial.dispose();
  }
}
