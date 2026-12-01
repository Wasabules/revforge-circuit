// Les rochers posés sur un terrain : trois formes, instanciées, celles qui sont près de l'œil seulement ; à leur portée, ils rentrent en terre.
import * as THREE from 'three';
import { Rng, noise2 } from '../kit/num.ts';
import type { Layer } from './base.ts';
import { toLight, touches, type CascadeSize, type LightAxes, type Spot } from './cascades.ts';
import { casterMaterial, decorMaterial } from './decor.ts';
import type { ShadowSource } from './sunShadows.ts';

export interface Rock {
  x: number;
  y: number;
  z: number;
  size: number;
  yaw: number;
  kind: number;
}

/** Un rocher : une sphère grossière taillée par des plans. */
function shape(seed: number, color: number): THREE.BufferGeometry {
  const rng = new Rng(seed);
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.getAttribute('position');
  const planes = Array.from({ length: 9 }, () => {
    const a = rng.next() * 6.283, z = rng.range(-0.4, 1), r = Math.sqrt(1 - z * z);
    return [r * Math.cos(a), r * Math.sin(a), z, rng.range(0.62, 0.92)];
  });
  for (let i = 0; i < p.count; i++) {
    const v = [p.getX(i), p.getY(i), p.getZ(i)];
    for (const [a, b, c, d] of planes) {
      const t = v[0] * a + v[1] * b + v[2] * c - d;
      if (t > 0) {
        v[0] -= a * t;
        v[1] -= b * t;
        v[2] -= c * t;
      }
    }
    const k = 1 + 0.05 * noise2(v[0] * 4 + seed, v[1] * 4 + v[2] * 3, seed);
    p.setXYZ(i, v[0] * k * 1.1, v[1] * k * 0.95, Math.max(-0.5, v[2] * k * 0.82));
  }
  g.computeVertexNormals();
  const n = p.count;
  const c = new THREE.Color();
  const col = new Float32Array(3 * n), srf = new Uint8Array(4 * n);
  for (let i = 0; i < n; i++) {
    c.setHex(color, THREE.SRGBColorSpace).multiplyScalar(0.85 + 0.3 * rng.next());
    col.set([c.r, c.g, c.b], 3 * i);
    srf.set([240, 0, p.getZ(i) < -0.1 ? 130 : 255, 0], 4 * i);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('surf', new THREE.BufferAttribute(srf, 4, true));
  g.deleteAttribute('uv');
  return g;
}

/** Les listes se refont quand l'œil a avancé de tant (m). */
const STEP = 8;
/** La part de la portée d'un rocher où il commence à rapetisser. */
const FADE_FROM = 0.45;
/** La portée d'un rocher : un petit caillou ne se voit pas d'aussi loin qu'un bloc. Le nuanceur a la même règle, la taille étant l'échelle de l'instance. */
const reachOf = (reach: number, size: number): number => reach * Math.min(1, 0.35 + 0.5 * size);

function write(a: Float32Array, at: number, r: Rock): void {
  const o = 16 * at, c = Math.cos(r.yaw) * r.size, s = Math.sin(r.yaw) * r.size;
  a[o] = c; a[o + 1] = s; a[o + 2] = 0; a[o + 3] = 0;
  a[o + 4] = -s; a[o + 5] = c; a[o + 6] = 0; a[o + 7] = 0;
  a[o + 8] = 0; a[o + 9] = 0; a[o + 10] = r.size; a[o + 11] = 0;
  a[o + 12] = r.x; a[o + 13] = r.y; a[o + 14] = r.z + 0.22 * r.size; a[o + 15] = 1;
}

export class RockLayer implements Layer, ShadowSource {
  readonly object = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  /** Par cascade, puis par forme. */
  private readonly casters: THREE.InstancedMesh[][] = [];
  private readonly material: THREE.MeshStandardMaterial;
  private readonly casterMaterial = casterMaterial();
  private readonly rocks: readonly Rock[];
  private readonly reach: number;
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };
  constructor(rocks: readonly Rock[], o: { color: number; reach: number }) {
    this.rocks = rocks;
    this.reach = o.reach;
    this.material = decorMaterial(undefined, {
      uniforms: { uReach: { value: o.reach } },
      head: 'uniform float uReach;',
      body: `{
  float reach = uReach * min(1.0, 0.35 + 0.5 * length(instanceMatrix[2].xyz));
  transformed *= 1.0 - smoothstep(${FADE_FROM.toFixed(2)} * reach, reach, distance((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz, cameraPosition));
}`,
    });
    for (let c = 0; c < 3; c++) this.casters.push([]);
    for (let k = 0; k < 3; k++) {
      const n = rocks.filter((r) => r.kind === k).length;
      const g = shape(31 + 7 * k, o.color);
      const m = new THREE.InstancedMesh(g, this.material, Math.max(1, n));
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.name = `rochers_${k}`;
      m.count = 0;
      this.meshes.push(m);
      this.object.add(m);
      for (let c = 0; c < 3; c++) {
        const s = new THREE.InstancedMesh(g, this.casterMaterial, Math.max(1, n));
        s.frustumCulled = false;
        s.matrixAutoUpdate = s.matrixWorldAutoUpdate = false;
        s.matrixWorld.makeRotationX(-Math.PI / 2);
        s.name = `ombre_rochers_${k}`;
        this.casters[c].push(s);
      }
    }
  }
  update(eye: THREE.Vector3): void {
    if (eye.distanceTo(this.last) < STEP) return;
    this.last.copy(eye);
    const count = [0, 0, 0];
    for (const r of this.rocks) {
      const dx = r.x - eye.x, dy = r.y - eye.y;
      const d = reachOf(this.reach, r.size) + STEP;
      if (dx * dx + dy * dy < d * d) write(this.meshes[r.kind].instanceMatrix.array as Float32Array, count[r.kind]++, r);
    }
    this.meshes.forEach((m, k) => {
      m.count = count[k];
      m.visible = count[k] > 0;
      m.instanceMatrix.needsUpdate = true;
    });
  }
  collect(k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void {
    const count = [0, 0, 0], meshes = this.casters[k];
    // Un caillou plus petit que deux pixels de la carte n'y fait pas d'ombre.
    const least = (4 * size.hu) / size.n;
    for (const r of this.rocks) {
      if (r.size < least) continue;
      toLight(axes, r.x, r.y, r.z, this.spot);
      if (touches(size, box, this.spot.u, this.spot.v, 1.5 * r.size)) write(meshes[r.kind].instanceMatrix.array as Float32Array, count[r.kind]++, r);
    }
    meshes.forEach((m, i) => {
      m.count = count[i];
      m.instanceMatrix.needsUpdate = true;
      if (count[i]) out.push(m);
    });
  }
  dispose(): void {
    for (const m of [...this.meshes, ...this.casters.flat()]) m.dispose();
    this.material.dispose();
    this.casterMaterial.dispose();
  }
}
