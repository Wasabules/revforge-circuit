// Les buissons d'une garrigue : des touffes qui partent du sol. Une seule finesse, la même de près et de loin ; à leur portée, ils rentrent en terre. Un
// appel de dessin par sorte et par case du plan.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import { Rng } from '../kit/num.ts';
import type { Layer } from './base.ts';
import { toLight, touches, type CascadeSize, type LightAxes, type Spot } from './cascades.ts';
import { CELL, PlantSoup, cellUv, foliageAtlas } from './foliage.ts';
import type { AmbientUniforms } from './groundMaterial.ts';
import { leafMaterial, type LeafUniforms } from './plants.ts';
import type { ShadowSource } from './sunShadows.ts';

/** Un buisson : son pied, sa hauteur (m), son cap, sa teinte (0 à 1), sa sorte. */
export interface Scrub {
  x: number;
  y: number;
  z: number;
  size: number;
  yaw: number;
  tint: number;
  kind: 0 | 1 | 2;
}

/** Le côté d'une case (m). */
const CELL_M = 210;

/** Ce qu'un buisson a sous le sol, en part de sa hauteur : son pied ne se voit jamais. */
export const SUNK = 0.08;

/**
 * Une sorte, haute de 1 : une boule serrée, une touffe basse et large, un arbrisseau à plusieurs tiges. Les panneaux du pied descendent sous terre, et
 * leur feuillage (une touffe pleine au milieu de sa case) y descend aussi.
 */
export function buildScrub(kind: 0 | 1 | 2): PlantSoup {
  const rng = new Rng(4100 + 17 * kind);
  const soup = new PlantSoup();
  /** Un panneau debout qui part du sol : des brins, la case remplie jusqu'en bas. */
  const blades = (a: number, half: number, high: number, cell: number, lean = 0): void => {
    const [u0, v0, u1, v1] = cellUv(cell);
    // Les brins partent à 250 pixels sur 256 : leur pied est sous terre.
    const foot = -SUNK - 0.03 * high;
    const c = Math.cos(a) * half, s = Math.sin(a) * half, lx = -Math.sin(a) * lean, ly = Math.cos(a) * lean;
    const n = [0, 0, 1];
    const i = [
      soup.vertex([-c, -s, foot], n, u0, v1, 0.55, 0), soup.vertex([c, s, foot], n, u1, v1, 0.55, 0),
      soup.vertex([c * 1.1 + lx, s * 1.1 + ly, high], n, u1, v0, 1, 0.6), soup.vertex([-c * 1.1 + lx, -s * 1.1 + ly, high], n, u0, v0, 1, 0.6),
    ];
    soup.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  };
  /** Une touffe : un panneau tourné au hasard, de demi-côté `h`, centré là. */
  const clump = (x: number, y: number, z: number, h: number, cell: number, mid: number): void => {
    const a = rng.next() * 6.283, t = rng.range(-0.5, 0.5);
    const ax = [Math.cos(a) * h, Math.sin(a) * h, 0], ay = [-Math.sin(a) * Math.sin(t) * h, Math.cos(a) * Math.sin(t) * h, Math.cos(t) * h];
    const normal = (p: readonly number[]): number[] => {
      const n = [p[0] * 1.1, p[1] * 1.1, p[2] - mid + 0.45], l = Math.hypot(...n) || 1;
      return n.map((v) => v / l);
    };
    soup.card([x, y, z], ax, ay, cell, normal, (p) => Math.min(1, 0.42 + 0.62 * Math.max(0, p[2])), 0.25 + 0.4 * z);
  };
  if (kind === 1) {
    for (let k = 0; k < 4; k++) blades((k * Math.PI) / 4 + rng.range(-0.2, 0.2), 0.95, rng.range(0.85, 1.05), k % 2 ? CELL.heather : CELL.dead, rng.range(-0.15, 0.15));
    for (let k = 0; k < 4; k++) {
      const a = k * 1.571 + 0.4;
      clump(Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0.22, 0.46, CELL.bush, 0.2);
    }
    return soup;
  }
  // Le pied : une jupe de touffes à ras de terre, des brins entre elles.
  const round = kind === 0 ? 0.62 : 0.5, skirt = kind === 0 ? 7 : 5;
  for (let k = 0; k < 3; k++) blades((k * Math.PI) / 3 + 0.3, round * 0.9, kind === 0 ? 0.5 : 0.42, CELL.heather, 0);
  for (let k = 0; k < skirt; k++) {
    const a = (k * 6.283) / skirt + rng.range(-0.2, 0.2), r = round * rng.range(0.5, 0.7);
    clump(Math.cos(a) * r, Math.sin(a) * r, 0.17, 0.32, CELL.bush, 0.35);
  }
  if (kind === 2) for (let k = 0; k < 4; k++) {
    const a = k * 1.571 + rng.range(-0.3, 0.3), r = rng.range(0.16, 0.3);
    soup.tube([[0.06 * Math.cos(a), 0.06 * Math.sin(a), -SUNK - 0.04], [r * 0.6 * Math.cos(a), r * 0.6 * Math.sin(a), 0.35], [r * Math.cos(a), r * Math.sin(a), 0.75]], [0.035, 0.026, 0.01], 4, CELL.bark, 0.8, 1);
  }
  const bodies = kind === 0 ? 8 : 10;
  for (let k = 0; k < bodies; k++) {
    const t = (k + 0.5) / bodies, a = k * 2.399963, z = kind === 0 ? 0.3 + 0.42 * t : 0.36 + 0.42 * t, r = round * 0.62 * Math.sqrt(1 - t * t * 0.8);
    clump(Math.cos(a) * r, Math.sin(a) * r, z, kind === 0 ? 0.3 : 0.27, k % 3 ? CELL.bush : CELL.small, 0.4);
  }
  return soup;
}

export interface ScrubOptions {
  sun: V3;
  sunColor: number;
  ambient: AmbientUniforms;
  /** Leurs teintes, par sorte (multipliées au vert de l'atlas). */
  tints: readonly [number, number, number];
  /** La portée d'un buisson d'un mètre (m) ; elle croît avec la taille. */
  reach: number;
  wind?: number;
}

export class ScrubLayer implements Layer, ShadowSource {
  readonly object = new THREE.Group();
  readonly uniforms: LeafUniforms;
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly casters: THREE.InstancedMesh[][] = [];
  private readonly lists: Scrub[][];
  private readonly material: THREE.MeshLambertMaterial;
  private readonly casterMaterial: THREE.MeshDepthMaterial;
  private readonly reaches: number[] = [];
  private readonly matrices: Float32Array[] = [];
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };

  constructor(scrubs: readonly Scrub[], o: ScrubOptions) {
    this.uniforms = {
      ...o.ambient,
      uTime: { value: 0 },
      uWind: { value: o.wind ?? 0.5 },
      uSunDir: { value: new THREE.Vector3(...o.sun) },
      uSunTone: { value: new THREE.Color().setHex(o.sunColor, THREE.SRGBColorSpace).multiplyScalar(1.6) },
    };
    this.material = leafMaterial(this.uniforms, { alphaTest: 0.42 });
    const before = this.material.onBeforeCompile;
    this.material.onBeforeCompile = (s, r) => {
      before.call(this.material, s, r);
      s.uniforms.uReach = { value: o.reach };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uReach;').replace('#include <project_vertex>', `
{
  // À sa portée, il rentre en terre : il se rapetisse vers son pied.
  float reach = uReach * (0.35 + 0.65 * length(instanceMatrix[2].xyz));
  transformed *= 1.0 - smoothstep(0.7 * reach, reach, distance((modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz, cameraPosition));
}
#include <project_vertex>`);
    };
    this.material.customProgramCacheKey = () => 'revforge-scrub';
    this.casterMaterial = new THREE.MeshDepthMaterial({ map: foliageAtlas(), alphaTest: 0.5, side: THREE.DoubleSide, colorWrite: false });
    this.lists = [0, 1, 2].map((k) => scrubs.filter((s) => s.kind === k));
    const color = new THREE.Color(), base = new THREE.Color();
    for (let c = 0; c < 2; c++) this.casters.push([]);
    this.lists.forEach((list, kind) => {
      const n = Math.max(1, list.length);
      const geometry = buildScrub(kind as 0 | 1 | 2).geometry();
      const tone = new Float32Array(3 * n), a = new Float32Array(16 * n);
      base.setHex(o.tints[kind], THREE.SRGBColorSpace);
      list.forEach((s, i) => {
        const w = s.size * (0.9 + 0.35 * ((s.tint * 5.7) % 1)), cs = Math.cos(s.yaw) * w, sn = Math.sin(s.yaw) * w;
        a.set([cs, sn, 0, 0, -sn, cs, 0, 0, 0, 0, s.size, 0, s.x, s.y, s.z, 1], 16 * i);
        const v = 0.8 + 0.4 * s.tint, h = ((s.tint * 7.31) % 1) - 0.5;
        color.setRGB(base.r * v * (1 + 0.3 * h), base.g * v, base.b * v * (1 - 0.25 * h));
        tone.set([color.r, color.g, color.b], 3 * i);
      });
      this.matrices.push(a);
      // Par case du plan : ce qu'on ne regarde pas ne se dessine pas.
      const cells = new Map<string, number[]>();
      list.forEach((s, i) => {
        const key = `${Math.floor(s.x / CELL_M)},${Math.floor(s.y / CELL_M)}`;
        const c = cells.get(key);
        if (c) c.push(i);
        else cells.set(key, [i]);
      });
      for (const ids of cells.values()) {
        const mesh = new THREE.InstancedMesh(geometry, this.material, ids.length);
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * ids.length), 3);
        let x = 0, y = 0, z = 0, tall = 0;
        ids.forEach((i, k) => {
          mesh.instanceMatrix.array.set(a.subarray(16 * i, 16 * i + 16), 16 * k);
          mesh.instanceColor!.array.set(tone.subarray(3 * i, 3 * i + 3), 3 * k);
          x += list[i].x / ids.length;
          y += list[i].y / ids.length;
          z += list[i].z / ids.length;
          tall = Math.max(tall, list[i].size);
        });
        let radius = 0;
        for (const i of ids) radius = Math.max(radius, Math.hypot(list[i].x - x, list[i].y - y, list[i].z - z) + 2 * list[i].size);
        mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(x, y, z), radius);
        mesh.receiveShadow = true;
        mesh.name = `buissons_${kind}`;
        this.meshes.push(mesh);
        this.reaches.push(o.reach * (0.35 + 0.65 * tall) + radius);
        this.object.add(mesh);
      }
      for (let c = 0; c < 2; c++) {
        const m = new THREE.InstancedMesh(geometry, this.casterMaterial, n);
        m.frustumCulled = false;
        m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
        m.matrixWorld.makeRotationX(-Math.PI / 2);
        m.name = `ombre_buissons_${kind}`;
        this.casters[c].push(m);
      }
    });
  }

  update(eye: THREE.Vector3, _camera: THREE.PerspectiveCamera, seconds: number): void {
    this.uniforms.uTime.value = seconds;
    for (let k = 0; k < this.meshes.length; k++) this.meshes[k].visible = this.meshes[k].boundingSphere!.center.distanceTo(eye) < this.reaches[k];
  }

  collect(k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void {
    // Dans la troisième cascade, un buisson fait moins de deux pixels.
    if (k > 1) return;
    this.lists.forEach((list, kind) => {
      const m = this.casters[k][kind], to = m.instanceMatrix.array as Float32Array, from = this.matrices[kind];
      let n = 0;
      list.forEach((s, i) => {
        toLight(axes, s.x, s.y, s.z + 0.5 * s.size, this.spot);
        if (touches(size, box, this.spot.u, this.spot.v, 1.1 * s.size)) to.set(from.subarray(16 * i, 16 * i + 16), 16 * n++);
      });
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      if (n) out.push(m);
    });
  }

  dispose(): void {
    for (const m of [...this.meshes, ...this.casters.flat()]) m.dispose();
    this.material.dispose();
    this.casterMaterial.dispose();
  }
}
