// L'herbe d'un terre-plein, la nuit : des brins autour de l'œil, par tronçons qui répètent un même semis, en un seul appel de dessin. Les réverbères
// l'éclairent comme le reste (lamps.ts) : claire sous eux, sombre entre eux.
import * as THREE from 'three';
import { Rng } from '../kit/num.ts';
import type { Layer } from './base.ts';

/** Un tronçon : son début, son pas le long de x, son milieu en travers, sa hauteur. */
export interface LawnPiece {
  x: number;
  y: number;
  z: number;
}
export interface LawnOptions {
  /** La longueur et la demi-largeur d'un tronçon, et les touffes qu'il porte. */
  length: number;
  half: number;
  tufts: number;
  /** Au-delà, plus d'herbe : chaque touffe s'abaisse à son tour avant. */
  reach: number;
}
const BLADES = 4;
const MOST = 12;

export class LawnLayer implements Layer {
  readonly object: THREE.Mesh;
  private readonly pieces: readonly LawnPiece[];
  private readonly o: LawnOptions;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly at: Float32Array;
  private readonly slots: THREE.InstancedBufferAttribute;
  private readonly near: { d: number; p: LawnPiece }[] = [];
  private shown: LawnPiece[] = [];

  constructor(pieces: readonly LawnPiece[], o: LawnOptions) {
    this.pieces = pieces;
    this.o = o;
    const rng = new Rng(41);
    // Une touffe : quelques brins, chacun un triangle courbé en deux.
    const pos: number[] = [], nor: number[] = [], tip: number[] = [], idx: number[] = [];
    const put = (x: number, y: number, z: number, n: readonly number[], t: number): number => {
      pos.push(x, y, z);
      nor.push(...n);
      tip.push(t);
      return pos.length / 3 - 1;
    };
    for (let b = 0; b < BLADES; b++) {
      const a = (2 * Math.PI * (b + rng.next())) / BLADES, l = rng.range(0.7, 1), lean = rng.range(0.25, 0.7), w = rng.range(0.011, 0.018);
      const c = Math.cos(a), s = Math.sin(a), bx = 0.05 * c, by = 0.05 * s;
      const n = [0.25 * c, 0.25 * s, 0.94];
      const p0 = put(bx - s * w, by + c * w, 0, n, 0), p1 = put(bx + s * w, by - c * w, 0, n, 0);
      const p2 = put(bx + 0.1 * lean * c + s * 0.6 * w, by + 0.1 * lean * s - c * 0.6 * w, 0.6 * l, n, 0.6), p3 = put(bx + 0.1 * lean * c - s * 0.6 * w, by + 0.1 * lean * s + c * 0.6 * w, 0.6 * l, n, 0.6);
      const p4 = put(bx + 0.3 * lean * c, by + 0.3 * lean * s, l, n, 1);
      idx.push(p0, p1, p2, p0, p2, p3, p3, p2, p4);
    }
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
    g.setAttribute('aTip', new THREE.BufferAttribute(new Float32Array(tip), 1));
    g.setIndex(idx);
    // Le semis d'un tronçon, recopié pour chacun ; l'ordre y est tiré au sort, la place d'une touffe dit sa distance de naissance.
    const n = o.tufts * MOST;
    this.at = new Float32Array(4 * n);
    const seed: number[][] = Array.from({ length: o.tufts }, () => [rng.next() * o.length, (2 * rng.next() - 1) * o.half, rng.range(0.055, 0.15), rng.next()]);
    const own = new Float32Array(4 * n);
    for (let k = 0; k < n; k++) own.set(seed[k % o.tufts], 4 * k);
    g.setAttribute('aOwn', new THREE.InstancedBufferAttribute(own, 4));
    this.slots = new THREE.InstancedBufferAttribute(this.at, 4);
    g.setAttribute('aAt', this.slots);
    g.instanceCount = 0;
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      s.uniforms.uReach = { value: o.reach };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aTip;\nattribute vec4 aOwn;\nattribute vec4 aAt;\nuniform float uReach;\nvarying vec3 vBlade;')
        .replace('#include <begin_vertex>', `
vec3 root = aAt.xyz + vec3(aOwn.xy, 0.0);
float far = distance((modelMatrix * vec4(root, 1.0)).xyz, cameraPosition) / (uReach * (0.45 + 0.55 * aOwn.w));
float up = 1.0 - smoothstep(0.55, 1.0, far);
float turn = aOwn.w * 6.283 + aOwn.x * 3.0;
mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
vec3 transformed = root + vec3(spin * position.xy * (0.8 + 2.5 * aOwn.z), position.z * aOwn.z * up);
float dry = step(0.8, fract(aOwn.w * 7.7));
vBlade = mix(mix(vec3(0.012, 0.018, 0.007), vec3(0.05, 0.075, 0.022), aTip), vec3(0.1, 0.085, 0.04) * (0.4 + 0.6 * aTip), dry * 0.7) * (0.7 + 0.6 * fract(aOwn.w * 3.1));`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBlade;')
        .replace('#include <color_fragment>', 'diffuseColor.rgb = vBlade;')
        // Un brin n'a pas d'envers : il reçoit la lumière du dessus des deux côtés.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    };
    m.customProgramCacheKey = () => 'revforge-terre-plein';
    this.object = new THREE.Mesh(g, m);
    this.object.name = 'terre-plein';
    this.object.frustumCulled = false;
    this.object.receiveShadow = true;
    this.object.matrixAutoUpdate = false;
  }

  update(eye: THREE.Vector3): void {
    const { near, o } = this;
    near.length = 0;
    for (const p of this.pieces) {
      const dx = Math.max(p.x - eye.x, 0, eye.x - p.x - o.length), dy = p.y - eye.y, d = Math.hypot(dx, dy, p.z - eye.z);
      if (d < o.reach) near.push({ d, p });
    }
    near.sort((a, b) => a.d - b.d);
    if (near.length > MOST) near.length = MOST;
    if (near.length === this.shown.length && near.every((q) => this.shown.includes(q.p))) return;
    this.shown = near.map((q) => q.p);
    this.shown.forEach((p, k) => {
      for (let i = k * o.tufts; i < (k + 1) * o.tufts; i++) this.at.set([p.x, p.y, p.z, 0], 4 * i);
    });
    this.slots.needsUpdate = true;
    this.geometry.instanceCount = this.shown.length * o.tufts;
  }
  dispose(): void {
    (this.object.material as THREE.Material).dispose();
    this.geometry.dispose();
  }
}
