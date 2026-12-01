// Le bâti d'une carte : rails, murets, pneus, grillages, tribunes, panneaux. Tout est une soupe de triangles colorés, rangée par cases et en deux
// portées (ce qui se voit de loin ; le détail, dessiné de près seulement), qui se fondent l'une dans l'autre à la distance de chaque point. Les textes
// sont des traits, sans police.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Layer } from './base.ts';
import { toLight, touches, type CascadeSize, type LightAxes, type Spot } from './cascades.ts';
import { DITHER, KEPT, band } from './fade.ts';
import type { ShadowSource } from './sunShadows.ts';
import { GLYPHS } from '../kit/glyphs.ts';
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
/** Le côté d'une case de détail (m) : petite, pour ne pas dessiner ce que le fondu efface. */
const FINE_CELL = 64;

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
  /** Ce qui se dessine sous `stand` : voir Decor.stand. */
  aside: number[] = [];
}

export class Decor {
  private readonly cell: number;
  private readonly buckets = new Map<string, Bucket>();
  /** Ce qui suit se dessine : toujours, de près seulement (le détail), ou de loin seulement (ce qui le remplace). */
  tier: 'all' | 'near' | 'far' = 'all';
  /**
   * Ce qui suit laisse son ombre à son remplaçant : le détail n'en porte pas, le dessin de loin la porte à sa place, de près aussi. Pour ce qui a
   * beaucoup de triangles et une silhouette simple.
   */
  stand = false;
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
    const cell = this.tier === 'near' ? FINE_CELL : this.cell;
    const k = `${this.tier[0]},${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`;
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
      const idx = this.stand ? b.aside : b.idx;
      for (let i = 1; i + 1 < w.length; i++) {
        if (sign > 0) idx.push(base, base + i, base + i + 1);
        else idx.push(base, base + i + 1, base + i);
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
    const u = h / 6, stood = this.stand;
    // Des lettres peintes ne portent pas d'ombre.
    this.stand = true;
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
    this.stand = stood;
    return width;
  }

  /** Un numéro centré, d'une couleur. */
  frameText(color: number, str: string, x: number, y: number, z: number, h: number): void {
    this.text(str, x, y, z, h, paint(color, 0.6), { align: 'center' });
  }

  /** Les maillages : un par case et par portée. */
  build(o: { far: number; near: number }): DecorLayer {
    return new DecorLayer(this.buckets, o);
  }
  get triangles(): number {
    let t = 0;
    for (const b of this.buckets.values()) t += (b.idx.length + b.aside.length) / 3;
    return t;
  }
}

/**
 * La matière du bâti : couleur, rugosité, métal, occlusion et lueur à chaque sommet. `fades` : la bande où elle se dessine (fade.ts), à la distance
 * de chaque point. `vertex` : ce qu'un sommet fait de plus, avant d'être placé (avec ses uniformes).
 */
export function decorMaterial(fades?: THREE.Vector4, vertex?: { uniforms: Record<string, THREE.IUniform>; head: string; body: string }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    if (fades) s.uniforms.uBand = { value: fades };
    if (vertex) Object.assign(s.uniforms, vertex.uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 surf;\nvarying vec4 vSurf;\nvarying vec3 vAt;${fades ? `\nuniform vec4 uBand;\nvarying vec2 vKeep;\n${KEPT}` : ''}${vertex ? `\n${vertex.head}` : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSurf = surf;\nvAt = position;${vertex ? `\n${vertex.body}` : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>${fades ? '\nvKeep = keptAt(uBand, length(mvPosition.xyz));' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vSurf;
varying vec3 vAt;
${fades ? `varying vec2 vKeep;\n${DITHER}` : ''}
float hash31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float soft3(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y), mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y), f.z);
}`)
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>${fades ? `
{
  float at = ditherAt();
  if (at < vKeep.x || at >= vKeep.y) discard;
}` : ''}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
// Un peu de vie : des taches larges, une patine fine qui s'efface au loin.
float wear = 0.6 * soft3(vAt * vec3(0.45, 0.45, 0.9)) + 0.4 * soft3(vAt * 2.7) ;
diffuseColor.rgb *= 0.88 + 0.24 * wear;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(vSurf.x + 0.12 * (wear - 0.5), 0.04, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * vSurf.w * 4.0;')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vSurf.z;\nreflectedLight.indirectSpecular *= vSurf.z;');
  };
  m.customProgramCacheKey = () => `revforge-decor${fades ? '-band' : ''}${vertex?.body ?? ''}`;
  return m;
}

/** La matière des maillages d'ombre du bâti : la face qui regarde le soleil ne compte pas, son dos porte l'ombre. */
export const casterMaterial = (): THREE.MeshDepthMaterial => new THREE.MeshDepthMaterial({ side: THREE.BackSide, colorWrite: false });

type Tier = 'a' | 'n' | 'f';
interface Part {
  mesh: THREE.Mesh;
  tier: Tier;
  /** Ce qui porte ombre : dans la première cascade, et dans les autres. */
  casters: readonly [THREE.Mesh | null, THREE.Mesh | null];
  x: number;
  y: number;
  z: number;
  radius: number;
}

/** La place d'une case dans sa bande, à cette distance de son milieu : rien à dessiner, entière, ou en fondu. */
export function partState(b: { x: number; y: number; z: number; w: number }, distance: number, radius: number): 'out' | 'solid' | 'fading' {
  const from = Math.max(0, distance - radius), to = distance + radius;
  if (to <= b.x || from >= b.w) return 'out';
  return from >= b.y && to <= b.z ? 'solid' : 'fading';
}

class DecorLayer implements Layer, ShadowSource {
  readonly object = new THREE.Group();
  private readonly parts: Part[] = [];
  private readonly bands: Record<Tier, THREE.Vector4>;
  private readonly solid = decorMaterial();
  private readonly fading: Record<Tier, THREE.MeshStandardMaterial>;
  private readonly casterMaterial = casterMaterial();
  readonly triangles: number;
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };
  constructor(buckets: Map<string, Bucket>, o: { far: number; near: number }) {
    const near: [number, number] = [0.72 * o.near, 1.04 * o.near], far: [number, number] = [0.86 * o.far, o.far];
    this.bands = { a: band(null, far), n: band(null, near), f: band(near, far) };
    this.fading = { a: decorMaterial(this.bands.a), n: decorMaterial(this.bands.n), f: decorMaterial(this.bands.f) };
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
      const idx = [...b.idx, ...b.aside];
      g.setIndex(new THREE.BufferAttribute(n > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx), 1));
      g.computeBoundingSphere();
      const tier = key[0] as Tier;
      const mesh = new THREE.Mesh(g, this.solid);
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.name = `bati_${key}`;
      this.object.add(mesh);
      triangles += idx.length / 3;
      // Les mêmes sommets, une partie des triangles.
      const caster = (from: number, count: number): THREE.Mesh | null => {
        if (!count) return null;
        const part = new THREE.BufferGeometry();
        part.setAttribute('position', g.getAttribute('position'));
        part.setIndex(g.index);
        part.setDrawRange(from, count);
        part.boundingSphere = g.boundingSphere;
        const m = new THREE.Mesh(part, this.casterMaterial);
        m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
        m.matrixWorld.makeRotationX(-Math.PI / 2);
        m.name = `ombre_${key}`;
        m.userData.weight = count / 3;
        return m;
      };
      const own = b.idx.length, aside = b.aside.length;
      const casters = tier === 'f' ? ([caster(own, aside), caster(0, own + aside)] as const) : tier === 'n' ? ([caster(0, own), null] as const) : ([caster(0, own), caster(0, own)] as const);
      const c = g.boundingSphere!;
      this.parts.push({ mesh, tier, casters, x: c.center.x, y: c.center.y, z: c.center.z, radius: c.radius });
    }
    this.triangles = triangles;
    // Les programmes du fondu se préparent avec les autres, avant la première image : un maillage caché par matière.
    const first = this.parts[0];
    if (first) for (const tier of ['a', 'n', 'f'] as const) {
      const m = new THREE.Mesh(first.mesh.geometry, this.fading[tier]);
      m.visible = false;
      m.receiveShadow = true;
      this.object.add(m);
    }
  }
  update(eye: THREE.Vector3): void {
    for (const p of this.parts) {
      const d = Math.sqrt((eye.x - p.x) ** 2 + (eye.y - p.y) ** 2 + (eye.z - p.z) ** 2);
      const state = partState(this.bands[p.tier], d, p.radius);
      p.mesh.visible = state !== 'out';
      p.mesh.material = state === 'solid' ? this.solid : this.fading[p.tier];
    }
  }
  /** De près, le détail porte l'ombre ; plus loin, ce qui le remplace. */
  collect(k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void {
    for (const p of this.parts) {
      const m = p.casters[k === 0 ? 0 : 1];
      if (!m) continue;
      toLight(axes, p.x, p.y, p.z, this.spot);
      if (touches(size, box, this.spot.u, this.spot.v, p.radius)) out.push(m);
    }
  }
  dispose(): void {
    this.solid.dispose();
    this.casterMaterial.dispose();
    for (const p of this.parts) for (const m of p.casters) m?.geometry.dispose();
    for (const m of Object.values(this.fading)) m.dispose();
  }
}
