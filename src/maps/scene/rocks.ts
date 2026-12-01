// Les rochers posés sur un terrain : trois formes, instanciées, celles qui sont près de l'œil seulement.
import * as THREE from 'three';
import { Rng, noise2 } from '../kit/num.ts';
import type { Layer } from './base.ts';
import { decorMaterial } from './decor.ts';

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

export class RockLayer implements Layer {
  readonly object = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly material = decorMaterial();
  private readonly rocks: readonly Rock[];
  private readonly reach: number;
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  constructor(rocks: readonly Rock[], o: { color: number; reach: number; shadows: boolean }) {
    this.rocks = rocks;
    this.reach = o.reach;
    for (let k = 0; k < 3; k++) {
      const n = rocks.filter((r) => r.kind === k).length;
      const m = new THREE.InstancedMesh(shape(31 + 7 * k, o.color), this.material, Math.max(1, n));
      m.frustumCulled = false;
      m.castShadow = o.shadows;
      m.receiveShadow = true;
      m.name = `rochers_${k}`;
      m.count = 0;
      this.meshes.push(m);
      this.object.add(m);
    }
  }
  update(eye: THREE.Vector3): void {
    if (eye.distanceTo(this.last) < 8) return;
    this.last.copy(eye);
    const count = [0, 0, 0];
    for (const r of this.rocks) {
      const dx = r.x - eye.x, dy = r.y - eye.y;
      // Un petit caillou ne se voit pas d'aussi loin qu'un bloc.
      const d = this.reach * Math.min(1, 0.35 + 0.5 * r.size);
      if (dx * dx + dy * dy > d * d) continue;
      const m = this.meshes[r.kind];
      const a = m.instanceMatrix.array as Float32Array, o = 16 * count[r.kind]++;
      const c = Math.cos(r.yaw) * r.size, s = Math.sin(r.yaw) * r.size;
      a[o] = c; a[o + 1] = s; a[o + 2] = 0; a[o + 3] = 0;
      a[o + 4] = -s; a[o + 5] = c; a[o + 6] = 0; a[o + 7] = 0;
      a[o + 8] = 0; a[o + 9] = 0; a[o + 10] = r.size; a[o + 11] = 0;
      a[o + 12] = r.x; a[o + 13] = r.y; a[o + 14] = r.z + 0.22 * r.size; a[o + 15] = 1;
    }
    this.meshes.forEach((m, k) => {
      m.count = count[k];
      m.visible = count[k] > 0;
      m.instanceMatrix.needsUpdate = true;
    });
  }
  dispose(): void {
    for (const m of this.meshes) m.dispose();
    this.material.dispose();
  }
}
