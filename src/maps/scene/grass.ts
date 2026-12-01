// L'herbe de près : des touffes semées dans des cases autour de l'œil, posées sur la vraie fonction du sol. Une case qui sort laisse sa place à
// une autre ; rien ne se recalcule sur place. Une case se sème avant que sa touffe la plus proche ne soit à portée : elle y lève, elle n'y surgit pas.
import * as THREE from 'three';
import type { GroundSample } from '../types.ts';
import type { Ground } from '../kit/ground.ts';
import { hash2 } from '../kit/num.ts';
import type { Layer } from './base.ts';
import { CELL, PlantSoup, cellUv } from './foliage.ts';
import { leafMaterial, type LeafUniforms } from './plants.ts';

export interface GrassKind {
  cell: number;
  /** Largeur et hauteur d'une touffe (m). */
  width: number;
  height: number;
}

export interface GrassOptions {
  /** Rayon semé (m), côté d'une case, touffes par case. */
  radius: number;
  chunk: number;
  perChunk: number;
  kinds: readonly GrassKind[];
  /** Ce qui pousse ici : la sorte et sa taille ; null : rien. `r` : un nombre propre à la touffe. */
  pick: (x: number, y: number, surface: string, r: number, slope: number) => { kind: number; scale: number } | null;
  uniforms: LeafUniforms;
  tint: number;
}

/** Semé d'avance au-delà de la portée (m), le temps que les cases se sèment ; et gardé encore un peu, pour un œil qui balance au bord d'une case. */
const AHEAD = 3, KEPT_ON = 1.5;
/** La distance de l'œil au point le plus proche d'une case. */
export const chunkDistance = (i: number, j: number, chunk: number, x: number, y: number): number => Math.hypot(Math.max(0, i * chunk - x, x - (i + 1) * chunk), Math.max(0, j * chunk - y, y - (j + 1) * chunk));

export class GrassLayer implements Layer {
  readonly object: THREE.InstancedMesh;
  private readonly ground: Ground;
  private readonly o: GrassOptions;
  private readonly kind: THREE.InstancedBufferAttribute;
  private readonly slots = new Map<string, number>();
  private readonly free: number[] = [];
  private readonly queue: [number, number][] = [];
  private readonly material: THREE.MeshLambertMaterial;
  private readonly sample: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 };
  private readonly color = new THREE.Color();
  private readonly base: THREE.Color;
  private readonly reach: number;

  constructor(ground: Ground, o: GrassOptions) {
    this.ground = ground;
    this.o = o;
    this.reach = Math.ceil((o.radius + AHEAD + KEPT_ON) / o.chunk);
    this.base = new THREE.Color().setHex(o.tint, THREE.SRGBColorSpace);
    this.material = leafMaterial(o.uniforms, { alphaTest: 0.4 });
    const before = this.material.onBeforeCompile;
    this.material.onBeforeCompile = (s, r) => {
      before.call(this.material, s, r);
      s.uniforms.uRadius = { value: o.radius };
      s.vertexShader = s.vertexShader
        .replace('uniform float uWind;', 'uniform float uWind;\nuniform float uRadius;\nattribute vec4 aKind;')
        // La sorte de la touffe : sa case de l'atlas, sa largeur et sa hauteur.
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvMapUv = aKind.xy + uv * ${(1 / 4 - 3 / 1024).toFixed(6)};`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  transformed.xy *= aKind.z;
  vec3 rootW = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
  float far = distance(rootW, cameraPosition) / uRadius;
  // Les touffes s'effacent au bord du semis au lieu d'y surgir.
  transformed.z *= aKind.w * (1.0 - smoothstep(0.62, 0.97, far));
}`);
    };
    this.material.customProgramCacheKey = () => 'revforge-grass';
    // Autant de places que de cases à portée, où que soit l'œil dans la sienne.
    let count = 0;
    for (let k = 0; k < 64; k++) {
      let n = 0;
      for (let j = -this.reach; j <= this.reach; j++) for (let i = -this.reach; i <= this.reach; i++) if (chunkDistance(i, j, o.chunk, ((k % 8) / 8) * o.chunk, (Math.floor(k / 8) / 8) * o.chunk) < o.radius + AHEAD + KEPT_ON) n++;
      count = Math.max(count, n);
    }
    const slots = count + 6;
    for (let k = slots - 1; k >= 0; k--) this.free.push(k);
    const soup = new PlantSoup();
    for (const a of [0.3, 1.9]) {
      const ca = Math.cos(a) / 2, sa = Math.sin(a) / 2;
      const i = [[-ca, -sa, 0], [ca, sa, 0], [ca * 1.08, sa * 1.08, 1], [-ca * 1.08, -sa * 1.08, 1]].map((p, k) => soup.vertex(p, [0, 0, 1], k === 0 || k === 3 ? 0 : 1, k < 2 ? 1 : 0, k < 2 ? 0.72 : 1, k < 2 ? 0 : 0.6));
      soup.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]);
    }
    const g = soup.geometry();
    this.kind = new THREE.InstancedBufferAttribute(new Float32Array(4 * slots * o.perChunk), 4);
    g.setAttribute('aKind', this.kind);
    const m = (this.object = new THREE.InstancedMesh(g, this.material, slots * o.perChunk));
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * slots * o.perChunk), 3);
    (m.instanceMatrix.array as Float32Array).fill(0);
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = true;
    m.name = 'herbe';
  }

  update(eye: THREE.Vector3): void {
    const { o, reach, slots } = this;
    const cx = Math.floor(eye.x / o.chunk), cy = Math.floor(eye.y / o.chunk);
    const wanted = (i: number, j: number, more = 0): boolean => chunkDistance(i, j, o.chunk, eye.x, eye.y) < o.radius + AHEAD + more;
    for (const [key, slot] of slots) {
      const [i, j] = key.split(',').map(Number);
      if (!wanted(i, j, KEPT_ON)) {
        slots.delete(key);
        this.free.push(slot);
      }
    }
    this.queue.length = 0;
    for (let j = cy - reach; j <= cy + reach; j++) for (let i = cx - reach; i <= cx + reach; i++) if (wanted(i, j) && !slots.has(`${i},${j}`)) this.queue.push([i, j]);
    if (!this.queue.length) return;
    this.queue.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    // Quelques cases par image ; tout d'un coup au premier passage ou après un saut.
    const burst = this.queue.length > 60 ? this.queue.length : Math.max(4, Math.ceil(this.queue.length / 3));
    for (const [i, j] of this.queue.slice(0, burst)) {
      const slot = this.free.pop();
      if (slot === undefined) break;
      slots.set(`${i},${j}`, slot);
      this.fill(i, j, slot);
    }
  }

  private fill(ci: number, cj: number, slot: number): void {
    const { o, ground, sample, object: m } = this;
    const n = this.o.perChunk;
    const a = m.instanceMatrix.array as Float32Array, col = m.instanceColor!.array as Float32Array, kinds = this.kind.array as Float32Array;
    let used = 0;
    for (let k = 0; k < n; k++) {
      const x = (ci + hash2(ci * 7 + k, cj, 11)) * o.chunk, y = (cj + hash2(ci, cj * 7 + k, 12)) * o.chunk;
      ground.sample(x, y, sample);
      if (sample.surface !== 'grass') continue;
      const r = hash2(ci + k * 13, cj - k, 13);
      const nz = sample.normal[2];
      const p = o.pick(x, y, sample.surface, r, Math.sqrt(1 - nz * nz) / nz);
      if (!p) continue;
      const at = slot * n + used++;
      const yaw = hash2(k, ci ^ cj, 14) * 6.283, c = Math.cos(yaw) * p.scale, s = Math.sin(yaw) * p.scale;
      const q = 16 * at;
      a[q] = c; a[q + 1] = s; a[q + 2] = 0; a[q + 3] = 0;
      a[q + 4] = -s; a[q + 5] = c; a[q + 6] = 0; a[q + 7] = 0;
      a[q + 8] = sample.normal[0] * p.scale * 0.6; a[q + 9] = sample.normal[1] * p.scale * 0.6; a[q + 10] = p.scale * (0.8 + 0.4 * r); a[q + 11] = 0;
      a[q + 12] = x; a[q + 13] = y; a[q + 14] = sample.height - 0.02; a[q + 15] = 1;
      const kind = o.kinds[p.kind], uv = cellUv(kind.cell);
      kinds[4 * at] = uv[0]; kinds[4 * at + 1] = uv[1]; kinds[4 * at + 2] = kind.width; kinds[4 * at + 3] = kind.height;
      const v = 0.86 + 0.28 * hash2(k, ci + cj, 15), h = hash2(k, ci - cj, 16) - 0.5;
      this.color.copy(this.base);
      col[3 * at] = this.color.r * v * (1 + 0.2 * h);
      col[3 * at + 1] = this.color.g * v;
      col[3 * at + 2] = this.color.b * v * (1 - 0.2 * h);
    }
    a.fill(0, 16 * (slot * n + used), 16 * (slot + 1) * n);
    m.instanceMatrix.addUpdateRange(16 * slot * n, 16 * n);
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor!.addUpdateRange(3 * slot * n, 3 * n);
    m.instanceColor!.needsUpdate = true;
    this.kind.addUpdateRange(4 * slot * n, 4 * n);
    this.kind.needsUpdate = true;
  }

  dispose(): void {
    this.object.dispose();
    this.material.dispose();
  }
}

/** Les sortes d'herbe courantes. */
export const GRASS_KINDS: readonly GrassKind[] = [
  { cell: CELL.grass, width: 0.55, height: 0.34 },
  { cell: CELL.tall, width: 0.7, height: 0.75 },
  { cell: CELL.flowers, width: 0.55, height: 0.5 },
];
