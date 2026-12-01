// Le bâti d'une carte : rails, murets, pneus, grillages, tribunes, panneaux. Tout est une soupe de triangles colorés, rangée par cases et en deux
// portées (ce qui se voit de loin ; le détail, dessiné de près seulement). Les textes sont des traits, sans police.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Layer } from './base.ts';
import { clamp } from '../kit/num.ts';

export interface Paint {
  color: number;
  rough?: number;
  metal?: number;
  /** Lueur propre (0 à 1). */
  glow?: number;
}
export const paint = (color: number, rough = 0.75, metal = 0, glow = 0): Paint => ({ color, rough, metal, glow });

const lin = new THREE.Color();

/** Un repère au sol : une place, un cap. */
export interface Frame {
  at: V3;
  heading: number;
}

class Bucket {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  srf: number[] = [];
  idx: number[] = [];
}

export class Decor {
  private readonly cell: number;
  private readonly buckets = new Map<string, Bucket>();
  /** Ce qui suit se dessine : toujours, de près seulement (le détail), ou de loin seulement (ce qui le remplace). */
  tier: 'all' | 'near' | 'far' = 'all';
  get fine(): boolean {
    return this.tier === 'near';
  }
  set fine(v: boolean) {
    this.tier = v ? 'near' : 'all';
  }
  private ox: V3 = [1, 0, 0];
  private oy: V3 = [0, 1, 0];
  private oz: V3 = [0, 0, 1];
  private oo: V3 = [0, 0, 0];

  constructor(cell = 160) {
    this.cell = cell;
  }

  /** Les coordonnées qui suivent sont dans ce repère (x vers le cap, y à gauche, z vers le haut). */
  frame(at: readonly number[], heading = 0, pitch = 0): this {
    const c = Math.cos(heading), s = Math.sin(heading), p = Math.cos(pitch), q = Math.sin(pitch);
    this.ox = [c * p, s * p, q];
    this.oy = [-s, c, 0];
    this.oz = [-c * q, -s * q, p];
    this.oo = [at[0], at[1], at[2]];
    return this;
  }
  world(): this {
    return this.frame([0, 0, 0], 0);
  }
  toWorld(p: readonly number[]): V3 {
    const { ox, oy, oz, oo } = this;
    return [oo[0] + ox[0] * p[0] + oy[0] * p[1] + oz[0] * p[2], oo[1] + ox[1] * p[0] + oy[1] * p[1] + oz[1] * p[2], oo[2] + ox[2] * p[0] + oy[2] * p[1] + oz[2] * p[2]];
  }
  private turn(n: readonly number[]): V3 {
    const { ox, oy, oz } = this;
    return [ox[0] * n[0] + oy[0] * n[1] + oz[0] * n[2], ox[1] * n[0] + oy[1] * n[1] + oz[1] * n[2], ox[2] * n[0] + oy[2] * n[1] + oz[2] * n[2]];
  }

  private bucket(p: V3): Bucket {
    const k = `${this.tier[0]},${Math.floor(p[0] / this.cell)},${Math.floor(p[1] / this.cell)}`;
    let b = this.buckets.get(k);
    if (!b) this.buckets.set(k, (b = new Bucket()));
    return b;
  }

  /** Un polygone convexe, dans l'ordre direct vu de devant. `normals` : lissées ; `ao` par sommet. */
  face(pts: readonly (readonly number[])[], c: Paint, o: { normals?: readonly (readonly number[])[]; ao?: readonly number[]; double?: boolean } = {}): void {
    const w = pts.map((p) => this.toWorld(p));
    const b = this.bucket(w[0]);
    const u = [w[1][0] - w[0][0], w[1][1] - w[0][1], w[1][2] - w[0][2]], last = w[w.length - 1], v = [last[0] - w[0][0], last[1] - w[0][1], last[2] - w[0][2]];
    let n: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    n = [n[0] / l, n[1] / l, n[2] / l];
    lin.setHex(c.color, THREE.SRGBColorSpace);
    const put = (sign: number): void => {
      const base = b.pos.length / 3;
      w.forEach((p, i) => {
        const m = o.normals ? this.turn(o.normals[i]) : n;
        b.pos.push(p[0], p[1], p[2]);
        b.nor.push(sign * m[0], sign * m[1], sign * m[2]);
        b.col.push(lin.r, lin.g, lin.b);
        b.srf.push(c.rough ?? 0.75, c.metal ?? 0, o.ao?.[i] ?? 1, c.glow ?? 0);
      });
      for (let i = 1; i + 1 < w.length; i++) {
        if (sign > 0) b.idx.push(base, base + i, base + i + 1);
        else b.idx.push(base, base + i + 1, base + i);
      }
    };
    put(1);
    if (o.double) put(-1);
  }

  /** Une boîte : coin bas (x0, y0, z0) et coin haut. `skip` : faces à ne pas dessiner parmi 'xXyYzZ' (bas, haut). */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, c: Paint, skip = 'z', top?: Paint): void {
    const P = (x: number, y: number, z: number): number[] => [x, y, z];
    const foot = z1 - z0 > 0.6 ? 0.72 : 1;
    const ao = [foot, foot, 1, 1];
    if (!skip.includes('x')) this.face([P(x0, y1, z0), P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1)], c, { ao });
    if (!skip.includes('X')) this.face([P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)], c, { ao });
    if (!skip.includes('y')) this.face([P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)], c, { ao });
    if (!skip.includes('Y')) this.face([P(x1, y1, z0), P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1)], c, { ao });
    if (!skip.includes('Z')) this.face([P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)], top ?? c);
    if (!skip.includes('z')) this.face([P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0), P(x0, y0, z0)], c);
  }

  /** Un cylindre debout (ou effilé). */
  cylinder(x: number, y: number, z0: number, z1: number, r0: number, r1: number, sides: number, c: Paint, o: { top?: Paint | null } = {}): void {
    const ring = (r: number, z: number): number[][] => Array.from({ length: sides }, (_, k) => [x + r * Math.cos((2 * Math.PI * k) / sides), y + r * Math.sin((2 * Math.PI * k) / sides), z]);
    const a = ring(r0, z0), b = ring(r1, z1);
    const nz = (r0 - r1) / Math.max(0.001, z1 - z0);
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      const N = (i: number): number[] => {
        const t = (2 * Math.PI * i) / sides, l = Math.hypot(1, nz);
        return [Math.cos(t) / l, Math.sin(t) / l, nz / l];
      };
      this.face([a[k], a[j], b[j], b[k]], c, { normals: [N(k), N(j), N(j), N(k)] });
    }
    if (o.top !== null && r1 > 0.01) this.face(b, o.top ?? c);
  }

  /** Une barre entre deux points, de section carrée (ou ronde, si `sides` > 4). */
  bar(p: readonly number[], q: readonly number[], w: number, c: Paint, sides = 4): void {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const l = Math.hypot(...d) || 1;
    const t = d.map((v) => v / l);
    const h = Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    let u = [t[1] * h[2] - t[2] * h[1], t[2] * h[0] - t[0] * h[2], t[0] * h[1] - t[1] * h[0]];
    const m = Math.hypot(...u) || 1;
    u = u.map((v) => v / m);
    const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    const r = sides === 4 ? w * 0.7071 : w / 2;
    const at = (base: readonly number[], k: number): number[] => {
      const a = (2 * Math.PI * (k + (sides === 4 ? 0.5 : 0))) / sides;
      const cs = Math.cos(a) * r, sn = Math.sin(a) * r;
      return [base[0] + u[0] * cs + v[0] * sn, base[1] + u[1] * cs + v[1] * sn, base[2] + u[2] * cs + v[2] * sn];
    };
    for (let k = 0; k < sides; k++) this.face([at(p, k), at(p, k + 1), at(q, k + 1), at(q, k)], c);
  }

  /** Un profil (écart, hauteur) tiré le long d'un chemin (monde) ; le côté positif du profil est à gauche du chemin. */
  sweep(path: readonly (readonly number[])[], profile: readonly (readonly [number, number])[], c: Paint | ((segment: number, strip: number) => Paint), o: { closed?: boolean; smooth?: boolean; caps?: boolean; ao?: readonly number[] } = {}): void {
    const n = path.length;
    const dirs = path.map((_, i) => {
      const a = path[o.closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = path[o.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return [-dy / l, dx / l];
    });
    const at = (i: number, k: number): number[] => {
      const j = i % n;
      return [path[j][0] + dirs[j][0] * profile[k][0], path[j][1] + dirs[j][1] * profile[k][0], path[j][2] + profile[k][1]];
    };
    const normals = profile.map((_, k) => {
      const a = profile[Math.max(0, k - 1)], b = profile[Math.min(profile.length - 1, k + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      return [-dz / l, dx / l];
    });
    this.world();
    for (let i = 0; i < (o.closed ? n : n - 1); i++) for (let k = 0; k + 1 < profile.length; k++) {
      const col = typeof c === 'function' ? c(i, k) : c;
      const N = (ii: number, kk: number): number[] => [dirs[ii % n][0] * normals[kk][0], dirs[ii % n][1] * normals[kk][0], normals[kk][1]];
      this.face([at(i, k + 1), at(i, k), at(i + 1, k), at(i + 1, k + 1)], col, {
        normals: o.smooth ? [N(i, k + 1), N(i, k), N(i + 1, k), N(i + 1, k + 1)].map((v) => [-v[0], -v[1], -v[2]]) : undefined,
        ao: o.ao ? [o.ao[k + 1], o.ao[k], o.ao[k], o.ao[k + 1]] : undefined,
      });
    }
  }

  /** Un toit à deux pentes, faîtage selon x. */
  gable(x0: number, y0: number, x1: number, y1: number, z: number, rise: number, c: Paint, wall: Paint, over = 0.4): void {
    const ym = 0.5 * (y0 + y1);
    const k = rise / (ym - y0);
    const e = over;
    const a = [x0 - e, y0 - e, z - k * e], b = [x1 + e, y0 - e, z - k * e], r0 = [x0 - e, ym, z + rise], r1 = [x1 + e, ym, z + rise], d = [x0 - e, y1 + e, z - k * e], f = [x1 + e, y1 + e, z - k * e];
    this.face([a, b, r1, r0], c);
    this.face([f, d, r0, r1], c);
    this.face([r0, r1, b, a], paint(0x4a4038));
    this.face([r1, r0, d, f], paint(0x4a4038));
    this.face([[x0, y1, z], [x0, y0, z], [x0, ym, z + rise]], wall);
    this.face([[x1, y0, z], [x1, y1, z], [x1, ym, z + rise]], wall);
  }

  /** Un texte en traits, dans le plan (x vers la droite, z vers le haut) du repère, face à −y. Rend sa largeur. `h` : hauteur des lettres. */
  text(str: string, x: number, y: number, z: number, h: number, c: Paint, o: { weight?: number; align?: 'left' | 'center'; spacing?: number } = {}): number {
    const u = h / 6;
    const weight = (o.weight ?? 0.17) * h;
    const adv = (o.spacing ?? 1.15) * u;
    let width = 0;
    for (const ch of str) width += (GLYPHS[ch] ? GLYPHS[ch].w : 2.4) * u + adv;
    width -= adv;
    let px = o.align === 'center' ? x - width / 2 : x;
    for (const ch of str) {
      const g = GLYPHS[ch];
      if (g) {
        for (const line of g.p) for (let i = 0; i + 3 < line.length; i += 2) {
          const ax = px + line[i] * u, az = z + line[i + 1] * u, bx = px + line[i + 2] * u, bz = z + line[i + 3] * u;
          const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
          // Les bouts débordent d'une demi-épaisseur : les angles se ferment.
          const ex = (dx / l) * weight * 0.42, ez = (dz / l) * weight * 0.42, nx = (-dz / l) * weight * 0.5, nz = (dx / l) * weight * 0.5;
          this.face([[ax - ex - nx, y, az - ez - nz], [bx + ex - nx, y, bz + ez - nz], [bx + ex + nx, y, bz + ez + nz], [ax - ex + nx, y, az - ez + nz]].map((p) => p), c, { double: false });
        }
        px += g.w * u + adv;
      } else px += 2.4 * u + adv;
    }
    return width;
  }

  /** Un numéro centré, d'une couleur. */
  frameText(color: number, str: string, x: number, y: number, z: number, h: number): void {
    this.text(str, x, y, z, h, paint(color, 0.6), { align: 'center' });
  }

  /** Les maillages : un par case et par portée. */
  build(o: { far: number; near: number; shadows: boolean }): DecorLayer {
    return new DecorLayer(this.buckets, this.cell, o);
  }
  get triangles(): number {
    let t = 0;
    for (const b of this.buckets.values()) t += b.idx.length / 3;
    return t;
  }
}

/** La matière du bâti : couleur, rugosité, métal, occlusion et lueur à chaque sommet. */
export function decorMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 surf;\nvarying vec4 vSurf;\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = surf;\nvAt = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vSurf;
varying vec3 vAt;
float hash31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float soft3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
// Un peu de vie : des taches larges, une patine fine qui s'efface au loin.
float wear = 0.6 * soft3(vAt * vec3(0.45, 0.45, 0.9)) + 0.4 * soft3(vAt * 2.7) ;
diffuseColor.rgb *= 0.88 + 0.24 * wear;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.x + 0.12 * (wear - 0.5), 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vSurf.w * 4.0;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vSurf.z;\nreflectedLight.indirectSpecular *= vSurf.z;');
  };
  m.customProgramCacheKey = () => 'revforge-decor';
  return m;
}

class DecorLayer implements Layer {
  readonly object = new THREE.Group();
  private readonly parts: { mesh: THREE.Mesh; cx: number; cy: number; radius: number; from: number; to: number }[] = [];
  private readonly material = decorMaterial();
  readonly triangles: number;
  constructor(buckets: Map<string, Bucket>, cell: number, o: { far: number; near: number; shadows: boolean }) {
    let triangles = 0;
    for (const [key, b] of buckets) {
      const g = new THREE.BufferGeometry();
      const n = b.pos.length / 3;
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.pos), 3));
      const nor = new Int8Array(4 * n), col = new Uint16Array(4 * n), srf = new Uint8Array(4 * n);
      for (let i = 0; i < n; i++) {
        for (let k = 0; k < 3; k++) {
          nor[4 * i + k] = Math.round(127 * clamp(b.nor[3 * i + k], -1, 1));
          col[4 * i + k] = Math.round(65535 * clamp(b.col[3 * i + k], 0, 1));
        }
        col[4 * i + 3] = 65535;
        for (let k = 0; k < 4; k++) srf[4 * i + k] = Math.round(255 * clamp(b.srf[4 * i + k], 0, 1));
      }
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
      g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
      g.setAttribute('surf', new THREE.BufferAttribute(srf, 4, true));
      g.setIndex(new THREE.BufferAttribute(n > 65535 ? Uint32Array.from(b.idx) : Uint16Array.from(b.idx), 1));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.material);
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = o.shadows && key[0] !== 'f';
      mesh.receiveShadow = true;
      mesh.name = `bati_${key}`;
      this.object.add(mesh);
      triangles += b.idx.length / 3;
      const [, i, j] = key.split(',').map(Number);
      this.parts.push({ mesh, cx: (i + 0.5) * cell, cy: (j + 0.5) * cell, radius: g.boundingSphere!.radius, from: key[0] === 'f' ? o.near : 0, to: key[0] === 'n' ? o.near : o.far });
    }
    this.triangles = triangles;
  }
  update(eye: THREE.Vector3): void {
    // Le détail et ce qui le remplace se relaient à la même distance : celle du milieu de leur case.
    for (const p of this.parts) {
      const dx = eye.x - p.cx, dy = eye.y - p.cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      p.mesh.visible = d >= p.from && d < p.to + (p.from === 0 && p.to > 1000 ? p.radius : 0);
    }
  }
  dispose(): void {
    this.material.dispose();
  }
}

// ── Les lettres : des traits sur une grille de 4 par 6 ──
const G = (w: number, ...p: number[][]): { w: number; p: number[][] } => ({ w, p });
const GLYPHS: Record<string, { w: number; p: number[][] }> = {
  A: G(4, [0, 0, 2, 6, 4, 0], [0.8, 2.2, 3.2, 2.2]),
  B: G(4, [0, 0, 0, 6, 2.6, 6, 3.7, 5.3, 3.7, 3.9, 2.6, 3.2, 0, 3.2], [2.6, 3.2, 4, 2.4, 4, 0.9, 2.8, 0, 0, 0]),
  C: G(4, [4, 4.8, 3, 6, 1.2, 6, 0, 4.6, 0, 1.4, 1.2, 0, 3, 0, 4, 1.2]),
  D: G(4, [0, 0, 0, 6, 2.4, 6, 4, 4.4, 4, 1.6, 2.4, 0, 0, 0]),
  E: G(3.6, [3.6, 6, 0, 6, 0, 0, 3.6, 0], [0, 3.1, 3, 3.1]),
  F: G(3.5, [3.5, 6, 0, 6, 0, 0], [0, 3.1, 2.9, 3.1]),
  G: G(4, [4, 4.8, 3, 6, 1.2, 6, 0, 4.6, 0, 1.4, 1.2, 0, 3, 0, 4, 1.2, 4, 2.8, 2.4, 2.8]),
  H: G(4, [0, 0, 0, 6], [4, 0, 4, 6], [0, 3.1, 4, 3.1]),
  I: G(0.2, [0.1, 0, 0.1, 6]),
  J: G(3, [3, 6, 3, 1.3, 2, 0, 1, 0, 0, 1.2]),
  K: G(3.8, [0, 0, 0, 6], [3.7, 6, 0, 2.6], [1.3, 3.8, 3.8, 0]),
  L: G(3.3, [0, 6, 0, 0, 3.3, 0]),
  M: G(4.8, [0, 0, 0, 6, 2.4, 2.4, 4.8, 6, 4.8, 0]),
  N: G(4, [0, 0, 0, 6, 4, 0, 4, 6]),
  O: G(4.2, [1.2, 0, 0, 1.4, 0, 4.6, 1.2, 6, 3, 6, 4.2, 4.6, 4.2, 1.4, 3, 0, 1.2, 0]),
  P: G(3.8, [0, 0, 0, 6, 2.6, 6, 3.8, 5.1, 3.8, 3.8, 2.6, 2.9, 0, 2.9]),
  Q: G(4.2, [1.2, 0, 0, 1.4, 0, 4.6, 1.2, 6, 3, 6, 4.2, 4.6, 4.2, 1.4, 3, 0, 1.2, 0], [2.6, 1.6, 4.4, -0.5]),
  R: G(3.9, [0, 0, 0, 6, 2.6, 6, 3.8, 5.1, 3.8, 3.9, 2.6, 3, 0, 3], [2, 3, 3.9, 0]),
  S: G(3.8, [3.7, 5, 2.8, 6, 1, 6, 0, 5.1, 0, 4, 0.9, 3.3, 2.9, 2.8, 3.8, 2.1, 3.8, 0.9, 2.8, 0, 1, 0, 0, 1]),
  T: G(3.8, [0, 6, 3.8, 6], [1.9, 6, 1.9, 0]),
  U: G(4, [0, 6, 0, 1.4, 1.2, 0, 2.8, 0, 4, 1.4, 4, 6]),
  V: G(4, [0, 6, 2, 0, 4, 6]),
  W: G(5.4, [0, 6, 1.3, 0, 2.7, 4.4, 4.1, 0, 5.4, 6]),
  X: G(3.9, [0, 6, 3.9, 0], [0, 0, 3.9, 6]),
  Y: G(3.9, [0, 6, 1.95, 3, 3.9, 6], [1.95, 3, 1.95, 0]),
  Z: G(3.8, [0, 6, 3.8, 6, 0, 0, 3.8, 0]),
  É: G(3.6, [3.6, 6, 0, 6, 0, 0, 3.6, 0], [0, 3.1, 3, 3.1], [1.4, 6.8, 2.6, 7.8]),
  È: G(3.6, [3.6, 6, 0, 6, 0, 0, 3.6, 0], [0, 3.1, 3, 3.1], [2.6, 6.8, 1.4, 7.8]),
  '0': G(3.8, [1.1, 0, 0, 1.4, 0, 4.6, 1.1, 6, 2.7, 6, 3.8, 4.6, 3.8, 1.4, 2.7, 0, 1.1, 0]),
  '1': G(1.6, [0, 4.8, 1.5, 6, 1.5, 0]),
  '2': G(3.7, [0, 4.8, 1, 6, 2.7, 6, 3.7, 5, 3.7, 4, 0, 0, 3.7, 0]),
  '3': G(3.7, [0, 5.2, 1, 6, 2.7, 6, 3.6, 5.2, 3.6, 4, 2.6, 3.2, 1.4, 3.2], [2.6, 3.2, 3.7, 2.3, 3.7, 0.9, 2.7, 0, 1, 0, 0, 0.9]),
  '4': G(3.9, [2.9, 0, 2.9, 6, 0, 1.8, 3.9, 1.8]),
  '5': G(3.7, [3.5, 6, 0.4, 6, 0.1, 3.2, 2.6, 3.4, 3.7, 2.5, 3.7, 1, 2.7, 0, 1, 0, 0, 0.8]),
  '6': G(3.8, [3.4, 5.4, 2.6, 6, 1.2, 6, 0, 4.4, 0, 1.2, 1.1, 0, 2.7, 0, 3.8, 1.1, 3.8, 2.4, 2.7, 3.4, 1.1, 3.4, 0, 2.4]),
  '7': G(3.6, [0, 6, 3.6, 6, 1.3, 0]),
  '8': G(3.8, [1.1, 3.2, 0.2, 4.1, 0.2, 5.1, 1.1, 6, 2.7, 6, 3.6, 5.1, 3.6, 4.1, 2.7, 3.2, 1.1, 3.2, 0, 2.2, 0, 1, 1.1, 0, 2.7, 0, 3.8, 1, 3.8, 2.2, 2.7, 3.2]),
  '9': G(3.8, [0.4, 0.6, 1.2, 0, 2.6, 0, 3.8, 1.6, 3.8, 4.8, 2.7, 6, 1.1, 6, 0, 4.9, 0, 3.6, 1.1, 2.6, 2.7, 2.6, 3.8, 3.6]),
  '-': G(2.2, [0, 3, 2.2, 3]),
  '%': G(4, [0, 0, 4, 6], [0.2, 5, 0.9, 5.8, 1.5, 5, 0.9, 4.3, 0.2, 5], [2.5, 1, 3.1, 1.7, 3.8, 1, 3.1, 0.2, 2.5, 1]),
  '.': G(0.4, [0.1, 0, 0.3, 0]),
  "'": G(0.4, [0.3, 6, 0.1, 4.8]),
  '>': G(3, [0, 6, 3, 3, 0, 0]),
  '<': G(3, [3, 6, 0, 3, 3, 0]),
  '/': G(2.6, [0, 0, 2.6, 6]),
};
