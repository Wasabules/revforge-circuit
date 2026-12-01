// Ce qui borde une route : rails, murets, pneus, grillages, panneaux. Chacun se dessine d'après le mur de la carte : ce qui arrête la voiture est
// ce qu'on voit.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Wall } from '../types.ts';
import type { Layer } from './base.ts';
import { Decor, paint, type Paint } from './decor.ts';

const STEEL = paint(0xb9bec0, 0.5, 0.18);
const STEEL_DARK = paint(0x83898c, 0.6, 0.15);
const CONCRETE = paint(0xa9a69e, 0.88);

/** La longueur cumulée d'un mur. */
const lengths = (pts: readonly V3[]): number[] => {
  const out = [0];
  for (let i = 1; i < pts.length; i++) out.push(out[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return out;
};
/** Un point le long d'une ligne, et son cap. */
export function along(pts: readonly V3[], s: number): { p: V3; heading: number } {
  let t = s;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (t <= l || i === pts.length - 2) {
      const f = l > 0 ? t / l : 0;
      return { p: [a[0] + f * (b[0] - a[0]), a[1] + f * (b[1] - a[1]), a[2] + f * (b[2] - a[2])], heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    }
    t -= l;
  }
  return { p: pts[0], heading: 0 };
}

const W_PROFILE: readonly (readonly [number, number])[] = [[0, 0], [0.028, 0.03], [0.066, 0.07], [0.066, 0.1], [0.012, 0.14], [0.012, 0.17], [0.066, 0.21], [0.066, 0.24], [0.028, 0.28], [0, 0.31]];

/** Un rail : `side` +1, la face vers la gauche du mur ; `rows` : lisses superposées ; `z0` : le bas de la première. */
export function rail(d: Decor, w: Wall, o: { side: 1 | -1; rows?: number; z0?: number; post?: number; both?: boolean }): void {
  const z0 = o.z0 ?? 0.44;
  const pts = o.side > 0 ? w.points : [...w.points].reverse();
  d.tier = 'far';
  d.stand = true;
  for (let r = 0; r < (o.rows ?? 1); r++) {
    const z = z0 + r * 0.36;
    d.sweep(pts, [[0.05, z + 0.31], [0.05, z]], STEEL);
    d.sweep(pts, [[0.04, z], [0.04, z + 0.31]], STEEL_DARK);
  }
  d.tier = 'near';
  for (let r = 0; r < (o.rows ?? 1); r++) {
    const z = z0 + r * 0.36;
    d.sweep(pts, W_PROFILE.map(([a, h]) => [a + 0.04, z + h] as const).reverse(), STEEL, { smooth: true });
    d.sweep(pts, W_PROFILE.map(([a, h]) => [a + 0.032, z + h] as const), STEEL_DARK, {});
  }
  d.stand = false;
  d.fine = true;
  const len = lengths(pts);
  const total = len[len.length - 1];
  const step = o.post ?? 2;
  const top = z0 + (o.rows ?? 1) * 0.36;
  for (let s = 0.2; s < total; s += step) {
    const { p, heading } = along(pts, s);
    d.frame(p, heading);
    d.box(-0.05, -0.09, -0.3, 0.05, 0.03, top, STEEL_DARK, 'z');
  }
  d.world();
  d.fine = false;
}

/** Un muret de béton, son couronnement ; `stripe` : une bande peinte. */
export function concreteWall(d: Decor, w: Wall, o: { stripe?: Paint; body?: Paint } = {}): void {
  const t = w.thickness / 2, h = w.height;
  const b = o.body ?? CONCRETE;
  d.fine = false;
  d.sweep(w.points, [[-t, -0.4], [-t, h], [t, h], [t, -0.4]], (_, k) => (k === 1 && o.stripe ? o.stripe : b));
  // Les joints : un trait sombre tous les trois mètres.
  d.fine = true;
  const len = lengths(w.points);
  for (let s = 3; s < len[len.length - 1]; s += 3) {
    const { p, heading } = along(w.points, s);
    d.frame(p, heading);
    for (const y of [-t - 0.004, t + 0.004]) d.face(y < 0 ? [[-0.02, y, -0.2], [0.02, y, -0.2], [0.02, y, h], [-0.02, y, h]] : [[0.02, y, -0.2], [-0.02, y, -0.2], [-0.02, y, h], [0.02, y, h]], paint(0x55534d, 0.95));
  }
  d.world();
  d.fine = false;
}

/** Un muret de pierre : des blocs inégaux, des pierres de couronnement. */
export function stoneWall(d: Decor, w: Wall, seed: number): void {
  const t = w.thickness / 2, h = w.height;
  const tones = [0x8d867a, 0x9a9387, 0x7f796e, 0xa29a8c, 0x88806f].map((c) => paint(c, 0.95));
  d.tier = 'far';
  d.sweep(w.points, [[-t, -0.8], [-t, h], [t, h], [t, -0.8]], (i) => tones[(i * 7 + seed) % 3]);
  d.tier = 'near';
  const len = lengths(w.points);
  const total = len[len.length - 1];
  const rows = [[-0.8, 0.22], [0.22, 0.44], [0.44, h - 0.15]];
  let k = seed;
  for (const [z0, z1] of rows) {
    for (let s = 0; s < total; ) {
      const l = Math.min(total - s, 0.42 + 0.62 * ((k * 0.618) % 1));
      const a = along(w.points, s), b = along(w.points, s + l);
      const bulge = 0.018 * ((k * 0.37) % 1);
      const off = (q: { p: V3; heading: number }, y: number, z: number): number[] => [q.p[0] - Math.sin(q.heading) * y, q.p[1] + Math.cos(q.heading) * y, q.p[2] + z];
      const c = tones[k % tones.length];
      d.world();
      for (const side of [-1, 1]) {
        const y = side * (t + bulge);
        const q = [off(a, y, z0), off(b, y, z0), off(b, y, z1), off(a, y, z1)];
        d.face(side < 0 ? q : [q[1], q[0], q[3], q[2]], c, { ao: z0 < 0 ? [0.5, 0.5, 1, 1] : undefined });
      }
      s += l;
      k++;
    }
  }
  for (let s = 0; s < total; ) {
    const l = Math.min(total - s, 0.6 + 0.5 * ((k * 0.71) % 1));
    const a = along(w.points, s + 0.015), b = along(w.points, s + l - 0.015);
    d.frame(a.p, Math.atan2(b.p[1] - a.p[1], b.p[0] - a.p[0]), Math.atan2(b.p[2] - a.p[2], Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1])));
    const dl = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    d.box(0, -t - 0.05, h - 0.16, dl, t + 0.05, h + 0.02 * ((k * 0.43) % 1), tones[(k * 3) % tones.length], 'z');
    s += l;
    k++;
  }
  d.tier = 'all';
  d.world();
}

/** Un mur de pneus empilés, une bande de couleur sur trois. `side` : le côté de la piste. */
export function tyreWall(d: Decor, w: Wall, side: 1 | -1): void {
  const len = lengths(w.points);
  const total = len[len.length - 1];
  const step = 0.64, rows = 4, h = w.height / rows;
  const rubber = [paint(0x1b1c1e, 0.9), paint(0x222325, 0.92), paint(0x17181a, 0.88)];
  let k = 0;
  // De loin, un bandeau aux mêmes couleurs ; il porte l'ombre du mur.
  d.stand = true;
  d.tier = 'far';
  for (let b = 0; b * 5 * step < total; b++) {
    const a = along(w.points, Math.min(total, b * 5 * step)), e = along(w.points, Math.min(total, (b + 1) * 5 * step));
    const c = b % 4 === 0 ? paint(0xc9c6bd, 0.8) : b % 4 === 2 ? paint(0xa93b30, 0.8) : rubber[0];
    const off = (p: V3, h: number, z: number): number[] => [p[0] - Math.sin(h) * side * 0.28, p[1] + Math.cos(h) * side * 0.28, p[2] + z];
    const q = [off(a.p, a.heading, 0), off(e.p, e.heading, 0), off(e.p, e.heading, w.height), off(a.p, a.heading, w.height)];
    d.world();
    d.face(side > 0 ? [q[1], q[0], q[3], q[2]] : q, c);
    d.face([q[3], q[2], [2 * e.p[0] - q[2][0], 2 * e.p[1] - q[2][1], q[2][2]], [2 * a.p[0] - q[3][0], 2 * a.p[1] - q[3][1], q[3][2]]], c, { double: true });
  }
  d.tier = 'near';
  for (let s = step / 2; s < total; s += step, k++) {
    const { p, heading } = along(w.points, s);
    d.frame(p, heading);
    const band = Math.floor(k / 5) % 4;
    for (let r = 0; r < rows; r++) {
      const c = band === 0 ? paint(0xc9c6bd, 0.8) : band === 2 ? paint(0xa93b30, 0.8) : rubber[(k + r) % 3];
      const z0 = r * h + 0.012, z1 = (r + 1) * h - 0.012, zm = (z0 + z1) / 2;
      const n = 5;
      for (let q = 0; q < n; q++) {
        const a0 = -Math.PI / 2 + (Math.PI * q) / n, a1 = -Math.PI / 2 + (Math.PI * (q + 1)) / n;
        const P = (a: number, rad: number, z: number): number[] => [Math.sin(a) * rad, side * (Math.cos(a) * rad - 0.02), z];
        const N = (a: number, nz: number): number[] => [Math.sin(a) * 0.9, side * Math.cos(a) * 0.9, nz];
        const quad = (a: number[][], nn: number[][]): void => d.face(side > 0 ? [a[1], a[0], a[3], a[2]] : a, c, { normals: side > 0 ? [nn[1], nn[0], nn[3], nn[2]] : nn });
        quad([P(a0, 0.285, z0), P(a1, 0.285, z0), P(a1, 0.325, zm), P(a0, 0.325, zm)], [N(a0, -0.5), N(a1, -0.5), N(a1, 0), N(a0, 0)]);
        quad([P(a0, 0.325, zm), P(a1, 0.325, zm), P(a1, 0.285, z1), P(a0, 0.285, z1)], [N(a0, 0), N(a1, 0), N(a1, 0.5), N(a0, 0.5)]);
      }
      if (r === rows - 1) d.face(Array.from({ length: 8 }, (_, q) => [0.285 * Math.cos((q * Math.PI) / 4), 0.285 * Math.sin((q * Math.PI) / 4), z1]), c);
    }
  }
  d.stand = false;
  d.tier = 'all';
  d.world();
}

// ── Le grillage ──

/** Un grillage : des panneaux translucides à maille dessinée, qui pâlit au loin au lieu de scintiller. */
export class FenceLayer implements Layer {
  readonly object: THREE.Mesh;
  private readonly pos: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];
  constructor() {
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTone: { value: new THREE.Color(0x9aa0a3) } }]),
      vertexShader: 'varying vec2 vUv;\n#include <fog_pars_vertex>\nvoid main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;\n#include <fog_vertex>\n}',
      fragmentShader: `varying vec2 vUv; uniform vec3 uTone;
#include <common>
#include <fog_pars_fragment>
float wire(float x) { float w = fwidth(x); float f = abs(fract(x) - 0.5); return clamp((0.045 - (0.5 - f)) / max(w, 1e-4) + 0.5, 0.0, 1.0) * min(1.0, 0.09 / max(w, 1e-4)); }
void main(){
  vec2 q = vec2(vUv.x + vUv.y, vUv.x - vUv.y) / 0.085;
  float a = max(wire(q.x), wire(q.y));
  float cable = 0.0;
  float far = clamp(fwidth(vUv.x) / 0.06, 0.0, 1.0);
  a = mix(a, 0.13, far);
  gl_FragColor = vec4(uTone * 0.62, a * 0.85);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`,
    });
    this.object = new THREE.Mesh(new THREE.BufferGeometry(), m);
    this.object.renderOrder = 3;
    this.object.matrixAutoUpdate = false;
    this.object.name = 'grillage';
  }
  /** Le long d'une ligne, de z0 à z1 au-dessus d'elle ; `lean` : le haut penche de tant vers la gauche. */
  add(pts: readonly V3[], z0: number, z1: number, lean = 0): void {
    const len = lengths(pts);
    const base = this.pos.length / 3;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
      this.pos.push(p[0], p[1], p[2] + z0, p[0] + nx * lean, p[1] + ny * lean, p[2] + z1);
      this.uv.push(len[i], 0, len[i], z1 - z0);
      if (i) {
        const k = base + 2 * i;
        this.idx.push(k - 2, k, k - 1, k - 1, k, k + 1);
      }
    });
  }
  /** Des poteaux pour ce grillage. */
  posts(d: Decor, pts: readonly V3[], z0: number, z1: number, step: number, lean = 0): void {
    const len = lengths(pts);
    d.fine = true;
    for (let s = 0.1; s < len[len.length - 1]; s += step) {
      const { p, heading } = along(pts, s);
      d.frame(p, heading);
      d.bar([0, 0, z0 - 0.3], [0, lean, z1], 0.07, STEEL_DARK);
    }
    d.world();
    d.fine = false;
  }
  finish(): this {
    const g = this.object.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(this.uv), 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return this;
  }
  dispose(): void {
    (this.object.material as THREE.Material).dispose();
  }
}

// ── Les panneaux ──

/** Un panneau plat sur deux pieds, face à −x de son repère (on l'aborde en roulant vers +x) : largeur, hauteur, bas. */
export function board(d: Decor, at: V3, heading: number, o: { w: number; h: number; z: number; face: Paint; back?: Paint; legs?: boolean; draw?: (d: Decor) => void }): void {
  // Le texte se lit face à −y : on tourne d'un quart de tour.
  d.frame(at, heading - Math.PI / 2);
  d.fine = false;
  d.box(-o.w / 2, 0, o.z, o.w / 2, 0.05, o.z + o.h, o.back ?? paint(0x6c7276, 0.6, 0.3), 'y');
  d.face([[-o.w / 2, 0, o.z], [o.w / 2, 0, o.z], [o.w / 2, 0, o.z + o.h], [-o.w / 2, 0, o.z + o.h]], o.face);
  if (o.legs !== false) for (const x of [-o.w * 0.35, o.w * 0.35]) d.bar([x, 0.06, -0.3], [x, 0.06, o.z + o.h * 0.9], 0.06, STEEL_DARK);
  d.fine = true;
  o.draw?.(d);
  d.fine = false;
  d.world();
}

/** Les couleurs des chevrons et des panneaux routiers. */
export const SIGN = { white: paint(0xeeede6, 0.55), black: paint(0x17181b, 0.7), red: paint(0xb5261f, 0.6), blue: paint(0x1f4f93, 0.6), yellow: paint(0xe6b93a, 0.6), green: paint(0x2d6a3f, 0.6) };
