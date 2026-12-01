// Les montagnes autour du lac : un maillage en anneaux, plus serré qu'un lointain ordinaire, par secteurs (on n'en dessine que ce qu'on regarde). Les
// arêtes et les couloirs sont dans le relief ; ce qui est plus fin qu'une maille est dans le nuanceur : barres de roche, langues de neige, éclats. La neige
// tient selon la pente et l'exposition, et le soleil bas, dont l'ombre des crêtes est cuite, fait le reste.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import { clamp, fbm, noise2, ridged, smooth } from '../kit/num.ts';
import { SKY_AMBIENT, type AmbientUniforms } from '../scene/groundMaterial.ts';
import { TileNoise, noiseTexture, tileFbm } from '../scene/textures.ts';

/** Jusqu'où elles vont (m, du milieu du lac) ; elles partent du bord du terrain. */
const FAR = 9000;
const CENTER = [0, 40] as const;
/** Les couloirs, en tours : ils courent vers le lac. Des nombres pairs, pour que la texture se referme. */
const LANES = 30;

/** Le relief au loin : des collines, puis les sommets ; une trouée à l'est, où le soleil se lève. */
export function farHeight(x: number, y: number, shore: number): number {
  const dx = x - CENTER[0], dy = y - CENTER[1], r = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
  const t = smooth(900, 3000, r);
  const hills = shore * (1 - t) + 24 * smooth(700, 1100, r) * (1 + fbm(x / 400, y / 400, 3, 823));
  if (t <= 0) return hills;
  const gap = smooth(0.15, 0.75, Math.abs(Math.atan2(Math.sin(a + 0.42), Math.cos(a + 0.42))));
  // Le relief se tord un peu, pour que les crêtes ne soient pas celles d'un bruit.
  const wx = x + 260 * noise2(x / 980, y / 980, 827), wy = y + 260 * noise2(x / 980 + 7, y / 980, 828);
  const base = ridged(wx / 2050 + 0.7, wy / 2050 + 2.3, 7, 821, 0.54);
  const peaks = 70 + 900 * Math.pow(base, 1.12) + 200 * fbm(x / 3100, y / 3100, 2, 822);
  // Les couloirs : des arêtes secondaires, dans le sens de la pente qui descend au lac.
  const lane = (a * 2600) / 340 + 1.3 * noise2(x / 620, y / 620, 829), run = r / 1100;
  const ribs = (ridged(lane, run, 3, 830, 0.55) - 0.45) * 190 * smooth(180, 520, peaks);
  return hills + t * (peaks + ribs) * (0.2 + 0.8 * gap);
}

/** Le grain d'une paroi, répétable : sa pente (R, V), sa hauteur (B), les bancs et les taches (A). */
function cragTexture(size: number): THREE.DataTexture {
  const n = size * size, h = new Float32Array(n);
  let amp = 1, norm = 0;
  for (let o = 0, p = 6; o < 5; o++, p *= 2) {
    const a = new TileNoise(p, 841 + o), b = new TileNoise(3, 851 + o);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size, w = 0.16 * b.at(3 * u, 3 * v);
      const c = 1 - Math.abs(a.at(p * (u + w / 3), p * (v - w / 3)));
      h[y * size + x] += amp * c * c;
    }
    norm += amp;
    amp *= 0.56;
  }
  const spots = tileFbm(size, 5, 5, 861, 0.6);
  const d = new Uint8Array(4 * n);
  const q = (v: number): number => Math.round(255 * clamp(v, 0, 1));
  const at = (x: number, y: number): number => h[((y + size) % size) * size + ((x + size) % size)] / norm;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = 4 * (y * size + x), k = size / 13;
    d[o] = q(0.5 + 0.5 * k * 0.5 * (at(x + 1, y) - at(x - 1, y)));
    d[o + 1] = q(0.5 + 0.5 * k * 0.5 * (at(x, y + 1) - at(x, y - 1)));
    d[o + 2] = q(1.5 * (at(x, y) - 0.2));
    d[o + 3] = q(0.5 + 0.9 * spots[y * size + x]);
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export interface MountainOptions {
  /** Le terrain : son bord, et sa hauteur là. */
  box: { x0: number; x1: number; y0: number; y1: number };
  edge: (x: number, y: number) => number;
  /** La hauteur de la berge, prolongée au-delà de la carte. */
  shore: (x: number, y: number) => number;
  sun: V3;
  ambient: AmbientUniforms;
  /** Le nombre de mailles autour, et d'anneaux. */
  around: number;
  rings: number;
  /** Le détail fin (une lecture de plus par pixel). */
  fine: boolean;
}

export class MountainLayer {
  readonly object = new THREE.Group();
  readonly triangles: number;
  private readonly crag: THREE.DataTexture;
  private readonly material: THREE.MeshLambertMaterial;

  constructor(o: MountainOptions) {
    const { around, rings, sun } = o;
    const row = around + 1, count = (rings + 1) * row;
    const { box } = o;
    /** Le bord du terrain dans cette direction (m, du centre). */
    const rim = (ux: number, uy: number): number => Math.min(ux > 0 ? (box.x1 - CENTER[0]) / ux : ux < 0 ? (box.x0 - CENTER[0]) / ux : 1e9, uy > 0 ? (box.y1 - CENTER[1]) / uy : uy < 0 ? (box.y0 - CENTER[1]) / uy : 1e9);
    const P = new Float32Array(3 * count);
    for (let r = 0; r <= rings; r++) for (let k = 0; k < around; k++) {
      const t = (2 * Math.PI * k) / around, c = Math.cos(t), n = Math.sin(t), from = rim(c, n), d = from * Math.pow(FAR / from, r / rings);
      const x = CENTER[0] + c * d, y = CENTER[1] + n * d, i = 3 * (r * row + k);
      const bx = clamp(x, box.x0 + 0.5, box.x1 - 0.5), by = clamp(y, box.y0 + 0.5, box.y1 - 0.5);
      // Au bord, il passe juste sous le terrain, puis le quitte.
      const inner = o.edge(bx, by);
      P[i] = x;
      P[i + 1] = y;
      P[i + 2] = inner + (farHeight(x, y, o.shore(x, y)) - inner) * smooth(0, 120, d - from) - (r === 0 ? 1.2 : 0);
      if (k === 0) P.set([x, y, P[i + 2]], 3 * (r * row + around));
    }
    const zAt = (r: number, k: number): number => P[3 * (clamp(r, 0, rings) * row + ((k + around) % around)) + 2];
    const heightAt = (x: number, y: number): number => {
      const dx = x - CENTER[0], dy = y - CENTER[1], d = Math.hypot(dx, dy), from = rim(dx / d, dy / d);
      const u = (rings * Math.log(d / from)) / Math.log(FAR / from), v = (Math.atan2(dy, dx) / (2 * Math.PI)) * around + around;
      if (u < 0 || u >= rings) return -1e3;
      const r = Math.floor(u), k = Math.floor(v), p = u - r, q = v - k;
      return (1 - p) * ((1 - q) * zAt(r, k) + q * zAt(r, k + 1)) + p * ((1 - q) * zAt(r + 1, k) + q * zAt(r + 1, k + 1));
    };
    const l = Math.hypot(sun[0], sun[1]), ux = sun[0] / l, uy = sun[1] / l, rise = sun[2] / l;
    const N = new Float32Array(3 * count), B = new Float32Array(3 * count);
    for (let r = 0; r <= rings; r++) for (let k = 0; k <= around; k++) {
      const at = (rr: number, kk: number): number => 3 * (clamp(rr, 0, rings) * row + ((kk + around) % around));
      const i = 3 * (r * row + k), a = at(r + 1, k), b = at(r - 1, k), c = at(r, k + 1), d = at(r, k - 1);
      const vx = P[a] - P[b], vy = P[a + 1] - P[b + 1], vz = P[a + 2] - P[b + 2], wx = P[c] - P[d], wy = P[c + 1] - P[d + 1], wz = P[c + 2] - P[d + 2];
      const nx = vy * wz - vz * wy, ny = vz * wx - vx * wz, nz = vx * wy - vy * wx, m = Math.hypot(nx, ny, nz) || 1;
      N[i] = nx / m;
      N[i + 1] = ny / m;
      N[i + 2] = nz / m;
      // L'ombre des crêtes, adoucie par la distance ; le creux d'un vallon.
      let lit = 1;
      for (let s = 45; s < 4200 && lit > 0; s *= 1.17) lit = Math.min(lit, 0.5 + (P[i + 2] + rise * s - heightAt(P[i] + ux * s, P[i + 1] + uy * s)) / (14 + 0.07 * s));
      B[i] = clamp(lit, 0, 1);
      const near = 0.25 * (zAt(r + 2, k) + zAt(r - 2, k) + zAt(r, k + 3) + zAt(r, k - 3)) - P[i + 2];
      B[i + 1] = clamp(0.92 - 0.012 * near, 0.62, 1.12);
      // La forêt du bas des pentes : une teinte de sapins enneigés.
      const slope = Math.hypot(nx, ny) / Math.max(0.05 * m, nz), z = P[i + 2], x = P[i], y = P[i + 1];
      B[i + 2] = smooth(340, 180, z + 100 * fbm(x / 260, y / 260, 3, 825)) * smooth(-0.2, 0.1, fbm(x / 190, y / 190, 4, 826)) * smooth(1.3, 0.8, slope);
    }
    this.crag = cragTexture(o.fine ? 512 : 256);
    this.material = this.build(o);
    let triangles = 0;
    const position = new THREE.BufferAttribute(P, 3), normal = new THREE.BufferAttribute(N, 3), bake = new THREE.BufferAttribute(B, 3);
    const SECTORS = 12, per = around / SECTORS;
    for (let q = 0; q < SECTORS; q++) {
      const idx: number[] = [];
      for (let r = 0; r < rings; r++) for (let k = q * per; k < (q + 1) * per; k++) {
        const a = r * row + k, b = a + 1, c = a + row, d = c + 1;
        // La diagonale suit l'arête : elle joint les deux points les plus proches en hauteur.
        if (Math.abs(P[3 * a + 2] - P[3 * d + 2]) < Math.abs(P[3 * b + 2] - P[3 * c + 2])) idx.push(a, c, d, a, d, b);
        else idx.push(a, c, b, b, c, d);
      }
      triangles += idx.length / 3;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', position);
      g.setAttribute('normal', normal);
      g.setAttribute('aBake', bake);
      g.setIndex(new THREE.BufferAttribute(Uint32Array.from(idx), 1));
      // La boule de ce secteur seul : ses points, pas tous ceux du maillage.
      const box = new THREE.Box3(), v = new THREE.Vector3();
      for (const i of idx) box.expandByPoint(v.set(P[3 * i], P[3 * i + 1], P[3 * i + 2]));
      g.boundingBox = box;
      g.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(g, this.material);
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 6;
      mesh.name = 'montagne';
      this.object.add(mesh);
    }
    this.triangles = triangles;
  }

  private build(o: MountainOptions): THREE.MeshLambertMaterial {
    const m = new THREE.MeshLambertMaterial();
    const flat = Math.hypot(o.sun[0], o.sun[1]);
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, o.ambient, { uCrag: { value: this.crag }, uNoise: { value: noiseTexture() } });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aBake;\nvarying vec3 vAt;\nvarying vec3 vBake;\nvarying vec3 vFace;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;\nvBake = aBake;\nvFace = normal;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vAt;
varying vec3 vBake;
varying vec3 vFace;
uniform sampler2D uCrag;
uniform sampler2D uNoise;
uniform vec3 uSkyUp;
uniform vec3 uSkyDown;
vec3 gFace;`)
        .replace('#include <map_fragment>', `
{
  vec2 p = vAt.xy - vec2(${CENTER[0].toFixed(1)}, ${CENTER[1].toFixed(1)});
  float far = length(p);
  vec2 out_ = p / far, side = vec2(-out_.y, out_.x);
  // Les couloirs, en coordonnées de tour ; la couture de l'angle passe du côté où il ne saute pas.
  float t0 = atan(p.y, p.x) / 6.2831853, t1 = fract(t0) ;
  float turn = fwidth(t0) < fwidth(t1) + 1e-6 ? t0 : t1;
  vec2 lanes = vec2(turn * ${LANES.toFixed(1)}, far / 1500.0 + 0.1 * texture2D(uNoise, p / 2300.0).r);
  vec4 big = texture2D(uCrag, lanes), mid = texture2D(uCrag, mat2(0.8, 0.6, -0.6, 0.8) * p / 410.0);
  // Les pentes du détail (m par m) : les couloirs dans le sens de la pente, puis les éclats.
  float steep0 = length(vFace.xy) / max(vFace.z, 0.05);
  float power = smoothstep(0.18, 0.75, steep0);
  // Les formes (couloirs, gros éclats) disent où tient la neige ; le grain, lui, n'est que de la lumière.
  vec2 form = (0.2 + 0.8 * power) * 1.1 * ((big.r - 0.5) * 2.0 * side + (big.g - 0.5) * 0.5 * out_);
  vec2 g = (0.2 + 0.8 * power) * (0.75 * (mid.r - 0.5) * 2.0 * vec2(0.8, -0.6) + 0.75 * (mid.g - 0.5) * 2.0 * vec2(0.6, 0.8));
${o.fine ? `  vec4 chip = texture2D(uCrag, p.yx / 133.0 + 0.3);
  g += power * 0.55 * 2.0 * vec2(chip.g - 0.5, chip.r - 0.5);` : '  vec4 chip = mid;'}
  // Les barres : des bancs de roche presque à plat, plus ou moins épais, qui cassent la pente par endroits.
  float z = vAt.z + 26.0 * (texture2D(uNoise, p / 900.0).g - 0.5) + 0.05 * p.x;
  float bed = texture2D(uNoise, vec2(far / 5200.0 + turn * 3.0, z / 210.0)).b;
  float bar = smoothstep(0.5, 0.62, bed) * smoothstep(0.42, 0.7, steep0 + 0.25 * (big.b - 0.5));
  vec2 down = vFace.xy / max(length(vFace.xy), 1e-3);
  form -= down * bar * 0.5;
  // Une paroi se lit de face : son grain est pris dans son plan, pas vu d'en haut.
  float wall = smoothstep(0.8, 1.5, steep0);
  if (wall > 0.0) {
    vec4 face = texture2D(uCrag, vec2(turn * 88.0, z / 165.0)), face2 = texture2D(uCrag, vec2(turn * 246.0, z / 61.0));
    form += wall * steep0 * 1.3 * ((face.r - 0.5) * side - (face.g - 0.5) * down);
    g = mix(g, steep0 * 0.8 * ((face2.r - 0.5) * side - (face2.g - 0.5) * down), wall);
    big.b = mix(big.b, face.b, 0.35 * wall);
    mid.b = mix(mid.b, face2.b, wall);
    chip.a = mix(chip.a, face2.a, wall);
  }
  vec2 lean = vFace.xy / max(vFace.z, 0.05) - form;
  gFace = normalize(vec3(lean - g, 1.0));
  // La neige : où la pente la garde ; moins au soleil, plus dans les couloirs et à l'ombre.
  float steep = length(lean - 0.25 * g);
  float sunny = dot(lean / (1.0 + steep), vec2(${(o.sun[0] / flat).toFixed(4)}, ${(o.sun[1] / flat).toFixed(4)}));
  float hold = 1.2 - 0.2 * sunny + 1.1 * (0.5 - big.b) + 0.1 * (0.5 - mid.b) + 0.2 * (chip.a - 0.5) - 0.42 * bar + 0.15 * smoothstep(450.0, 850.0, vAt.z);
  float rock = smoothstep(hold - 0.1, hold + 0.16, steep);
  vec3 stone = mix(vec3(0.115, 0.12, 0.135), vec3(0.265, 0.255, 0.25), clamp(0.5 + 1.1 * (bed - 0.5) + 0.8 * (chip.a - 0.5) + 0.5 * (mid.b - 0.5), 0.0, 1.0));
  vec3 snow = mix(vec3(0.80, 0.85, 0.915), vec3(0.905, 0.915, 0.925), mid.a);
  vec3 c = mix(snow, stone, rock);
  // Les sapins du bas, saupoudrés.
  float tree = vBake.z * (1.0 - 0.7 * rock);
  if (tree > 0.01) {
    float speck = texture2D(uNoise, p / 37.0).r * 0.6 + texture2D(uNoise, p / 11.0).g * 0.4;
    c = mix(c, mix(vec3(0.055, 0.075, 0.062), vec3(0.34, 0.38, 0.40), smoothstep(0.5, 0.74, speck)), smoothstep(0.36, 0.6, tree + 0.5 * (speck - 0.5) + 0.55 * (chip.a - 0.5)));
  }
  diffuseColor.rgb *= c * vBake.y;
}`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize((viewMatrix * vec4(gFace.x, gFace.z, -gFace.y, 0.0)).xyz);\nvec3 nonPerturbedNormal = normal;')
        .replace('#include <lights_fragment_maps>', SKY_AMBIENT)
        .replace('#include <envmap_fragment>', '')
        .replace('#include <aomap_fragment>', 'reflectedLight.directDiffuse *= vBake.x;');
    };
    m.customProgramCacheKey = () => `revforge-montagnes${o.fine ? '-fin' : ''}`;
    return m;
  }

  dispose(): void {
    this.crag.dispose();
    this.material.dispose();
  }
}
