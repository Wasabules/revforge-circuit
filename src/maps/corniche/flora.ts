// La garrigue de près : agaves, figuiers de Barbarie, genêts et coussins gris, semés par la carte, instanciés. Au bout de leur portée, ils rentrent en
// terre (la même règle que les rochers) : rien ne surgit.
import * as THREE from 'three';
import { Rng, hash2 } from '../kit/num.ts';
import type { Layer } from '../scene/base.ts';
import { toLight, touches, type CascadeSize, type LightAxes, type Spot } from '../scene/cascades.ts';
import { casterMaterial, decorMaterial } from '../scene/decor.ts';
import type { ShadowSource } from '../scene/sunShadows.ts';

export interface Shrub {
  x: number;
  y: number;
  z: number;
  /** 0 agave, 1 genêt, 2 coussin, 3 figuier de Barbarie. */
  kind: 0 | 1 | 2 | 3;
  size: number;
  yaw: number;
}

class Mesh {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  srf: number[] = [];
  idx: number[] = [];
  private readonly c = new THREE.Color();
  vertex(p: readonly number[], n: readonly number[], color: number, light: number, ao = 1): number {
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    this.c.setHex(color, THREE.SRGBColorSpace).multiplyScalar(light);
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0] / l, n[1] / l, n[2] / l);
    this.col.push(this.c.r, this.c.g, this.c.b);
    this.srf.push(0.9, 0, ao, 0);
    return this.pos.length / 3 - 1;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('surf', new THREE.BufferAttribute(Uint8Array.from(this.srf, (v) => Math.round(255 * Math.min(1, v))), 4, true));
    g.setIndex(this.idx);
    return g;
  }
}

/** Une feuille d'agave : une gouttière charnue, qui s'arque. */
function agave(): THREE.BufferGeometry {
  const m = new Mesh(), rng = new Rng(11);
  for (let k = 0; k < 19; k++) {
    const a = k * 2.39996, lift = 0.35 + 0.95 * (k / 19), len = 0.95 + 0.25 * rng.next(), w = 0.085;
    const ca = Math.cos(a), sa = Math.sin(a), tone = rng.range(0.85, 1.1);
    const at = (t: number): [number, number] => { const bend = lift - 0.5 * t * t; return [len * t * Math.cos(Math.min(1.35, lift)) + 0.12 * t, len * t * Math.sin(bend * 0.9) + 0.05]; };
    let last: number[] | null = null;
    for (let i = 0; i <= 4; i++) {
      const t = i / 4, [r, z] = at(t), half = w * (1 - Math.pow(t, 2.2)) * (0.7 + 0.6 * Math.sin(Math.PI * Math.min(1, t + 0.2)));
      const P = (v: number, dz: number): number[] => [ca * r - sa * v, sa * r + ca * v, z + dz];
      const ao = 0.45 + 0.55 * t;
      const row = [m.vertex(P(-half, 0.03), [sa, -ca, 0.6], 0x8fa58f, tone, ao), m.vertex(P(0, -0.02), [-ca * 0.5, -sa * 0.5, 1], 0x7c957e, tone, ao), m.vertex(P(half, 0.03), [-sa, ca, 0.6], 0x8fa58f, tone, ao)];
      if (last) for (const [p, q] of [[0, 1], [1, 2]]) {
        m.idx.push(last[p], last[q], row[q], last[p], row[q], row[p]);
        // L'envers.
        m.idx.push(last[p], row[q], last[q], last[p], row[p], row[q]);
      }
      last = row;
    }
  }
  return m.build();
}

/** Un buisson : des touffes de petites faces en boule. `dots` : des fleurs. */
function bushy(seed: number, leaf: readonly number[], dots: number | null, share: number, flat: number): THREE.BufferGeometry {
  const m = new Mesh(), rng = new Rng(seed);
  const lumps = Array.from({ length: 6 }, (_, k) => [0.42 * Math.cos(k * 2.4) * Math.sqrt(k / 5), 0.42 * Math.sin(k * 2.4) * Math.sqrt(k / 5), (0.34 + 0.22 * rng.next()) * flat, 0.36 + 0.14 * rng.next()]);
  for (let k = 0; k < 150; k++) {
    const l = lumps[k % lumps.length];
    const zz = rng.range(-0.25, 1), a = rng.next() * 6.283, rr = Math.sqrt(Math.max(0, 1 - zz * zz)), n = [Math.cos(a) * rr, Math.sin(a) * rr, zz];
    const rad = l[3] * rng.range(0.8, 1.05);
    const c = [l[0] + n[0] * rad, l[1] + n[1] * rad, Math.max(0.02, l[2] + n[2] * rad * flat)];
    const flower = dots !== null && n[2] > 0.05 && rng.next() < share;
    const color = flower ? dots! : leaf[rng.int(leaf.length)], s = flower ? 0.07 : rng.range(0.1, 0.17);
    const t = [-n[1] + rng.range(-0.4, 0.4), n[0] + rng.range(-0.4, 0.4), rng.range(-0.5, 0.5)], q = Math.hypot(...t) || 1;
    const u = t.map((v) => (v / q) * s), v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const ao = 0.35 + 0.65 * Math.min(1, c[2] / 0.7), light = rng.range(0.82, 1.15);
    const i = [m.vertex([c[0] - u[0], c[1] - u[1], c[2] - u[2]], n, color, light, ao), m.vertex([c[0] + v[0] * 0.8, c[1] + v[1] * 0.8, c[2] + v[2] * 0.8], n, color, light, ao), m.vertex([c[0] + u[0], c[1] + u[1], c[2] + u[2]], n, color, light, ao), m.vertex([c[0] - v[0] * 0.8, c[1] - v[1] * 0.8, c[2] - v[2] * 0.8], n, color, light, ao)];
    m.idx.push(i[0], i[1], i[2], i[0], i[2], i[3], i[0], i[2], i[1], i[0], i[3], i[2]);
  }
  return m.build();
}

/** Un figuier de Barbarie : des raquettes empilées. */
function pricklyPear(): THREE.BufferGeometry {
  const m = new Mesh(), rng = new Rng(29);
  const pad = (c: number[], a: number, tilt: number, r: number): void => {
    const ca = Math.cos(a), sa = Math.sin(a), n = 9, tone = rng.range(0.85, 1.12);
    const up = [Math.sin(tilt) * -sa, Math.sin(tilt) * ca, Math.cos(tilt)], right = [ca, sa, 0], nor = [right[1] * up[2] - right[2] * up[1], right[2] * up[0] - right[0] * up[2], right[0] * up[1] - right[1] * up[0]];
    const P = (u: number, v: number, w: number): number[] => [0, 1, 2].map((k) => c[k] + right[k] * u + up[k] * (v + r) + nor[k] * w);
    for (const s of [1, -1]) {
      const mid = m.vertex(P(0, 0, 0.05 * s), nor.map((v) => v * s), 0x6f8a52, tone);
      const ring = Array.from({ length: n }, (_, k) => { const t = (2 * Math.PI * k) / n; return m.vertex(P(0.72 * r * Math.cos(t), r * Math.sin(t), 0), nor.map((v, j) => v * s + 0.6 * (right[j] * Math.cos(t) + up[j] * Math.sin(t))), 0x7f9a5e, tone, 0.8); });
      for (let k = 0; k < n; k++) s > 0 ? m.idx.push(mid, ring[k], ring[(k + 1) % n]) : m.idx.push(mid, ring[(k + 1) % n], ring[k]);
    }
    if (r < 0.2 && rng.next() < 0.6) for (let k = 0; k < 3; k++) {
      const t = 0.8 + k * 0.75, q = P(0.7 * r * Math.cos(t), r * Math.sin(t) + 0.04, 0), o = [[0.05, 0, 0], [0, 0.05, 0], [-0.05, 0, 0], [0, -0.05, 0]], tip = m.vertex([q[0], q[1], q[2] + 0.1], [0, 0, 1], 0xb0503a, 1);
      const b = o.map((v) => m.vertex([q[0] + v[0], q[1] + v[1], q[2]], v, 0xa8543a, 0.9));
      for (let j = 0; j < 4; j++) m.idx.push(b[j], b[(j + 1) % 4], tip);
    }
  };
  for (let k = 0; k < 7; k++) {
    const a = k * 2.4, x = 0.35 * Math.cos(a) * (k ? 1 : 0), y = 0.35 * Math.sin(a) * (k ? 1 : 0), r = rng.range(0.19, 0.26);
    pad([x, y, -0.05], a, rng.range(-0.4, 0.4), r);
    const top = [x, y, 2 * r - 0.08];
    for (let j = 0; j < 2; j++) {
      const r2 = rng.range(0.14, 0.2), q = [top[0] + rng.range(-0.1, 0.1), top[1] + rng.range(-0.1, 0.1), top[2]];
      pad(q, a + rng.range(-1, 1), rng.range(-0.7, 0.7), r2);
      if (rng.next() < 0.6) pad([q[0], q[1], q[2] + 2 * r2 - 0.06], a + rng.range(-1, 1), rng.range(-0.6, 0.6), 0.14);
    }
  }
  return m.build();
}

const STEP = 8, FADE_FROM = 0.7;

export class ShrubLayer implements Layer, ShadowSource {
  readonly object = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly casters: THREE.InstancedMesh[] = [];
  private readonly material: THREE.MeshStandardMaterial;
  private readonly casterMaterial = casterMaterial();
  private readonly last = new THREE.Vector3(1e9, 0, 0);
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };
  constructor(private readonly shrubs: readonly Shrub[], private readonly reach: number) {
    this.material = decorMaterial(undefined, {
      uniforms: { uShrub: { value: reach } },
      head: 'uniform float uShrub;',
      body: `{
  float reach = uShrub * min(1.0, 0.4 + 0.5 * length(instanceMatrix[2].xyz));
  transformed *= 1.0 - smoothstep(${FADE_FROM.toFixed(2)} * reach, reach, distance((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz, cameraPosition));
}`,
    });
    this.casterMaterial.side = THREE.DoubleSide;
    const shapes = [agave(), bushy(3, [0x6d7c38, 0x7f8c42, 0x5f6f34], 0xe9c22c, 0.42, 1), bushy(7, [0x8d9a74, 0x7a8a66, 0x9aa588], 0xb58fb8, 0.12, 0.7), pricklyPear()];
    shapes.forEach((g, k) => {
      const n = Math.max(1, shrubs.filter((s) => s.kind === k).length);
      const m = new THREE.InstancedMesh(g, this.material, n);
      m.frustumCulled = false;
      m.receiveShadow = true;
      m.count = 0;
      m.name = `garrigue_${k}`;
      this.meshes.push(m);
      this.object.add(m);
      const c = new THREE.InstancedMesh(g, this.casterMaterial, n);
      c.frustumCulled = false;
      c.matrixAutoUpdate = c.matrixWorldAutoUpdate = false;
      c.matrixWorld.makeRotationX(-Math.PI / 2);
      c.name = `ombre_garrigue_${k}`;
      this.casters.push(c);
    });
  }
  private write(a: Float32Array, at: number, s: Shrub): void {
    const o = 16 * at, c = Math.cos(s.yaw) * s.size, n = Math.sin(s.yaw) * s.size;
    a[o] = c; a[o + 1] = n; a[o + 2] = 0; a[o + 3] = 0;
    a[o + 4] = -n; a[o + 5] = c; a[o + 6] = 0; a[o + 7] = 0;
    a[o + 8] = 0; a[o + 9] = 0; a[o + 10] = s.size; a[o + 11] = 0;
    a[o + 12] = s.x; a[o + 13] = s.y; a[o + 14] = s.z - 0.05; a[o + 15] = 1;
  }
  update(eye: THREE.Vector3): void {
    if (eye.distanceTo(this.last) < STEP) return;
    this.last.copy(eye);
    const count = [0, 0, 0, 0];
    for (const s of this.shrubs) {
      const dx = s.x - eye.x, dy = s.y - eye.y, d = this.reach * Math.min(1, 0.4 + 0.5 * s.size) + STEP;
      if (dx * dx + dy * dy < d * d) this.write(this.meshes[s.kind].instanceMatrix.array as Float32Array, count[s.kind]++, s);
    }
    this.meshes.forEach((m, k) => {
      m.count = count[k];
      m.visible = count[k] > 0;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, 16 * count[k]);
      m.instanceMatrix.needsUpdate = true;
    });
  }
  /** Leur ombre, de près seulement. */
  collect(k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void {
    if (k !== 0) return;
    const count = [0, 0, 0, 0];
    for (const s of this.shrubs) {
      toLight(axes, s.x, s.y, s.z, this.spot);
      if (touches(size, box, this.spot.u, this.spot.v, 1.4 * s.size)) this.write(this.casters[s.kind].instanceMatrix.array as Float32Array, count[s.kind]++, s);
    }
    this.casters.forEach((m, i) => {
      m.count = count[i];
      m.instanceMatrix.needsUpdate = true;
      if (count[i]) out.push(m);
    });
  }
  dispose(): void {
    for (const m of [...this.meshes, ...this.casters]) {
      m.dispose();
      m.geometry.dispose();
    }
    this.material.dispose();
    this.casterMaterial.dispose();
  }
}
void hash2;
