// Le bardage : des murs et des toits de tôle nervurée, leurs soubassements, leurs bandeaux de vitrage, leurs portes. Tout se calcule au point regardé
// (nervures, recouvrements, fixations, coulures de rouille), filtré au pixel ; une face coûte deux triangles.
import * as THREE from 'three';
import type { Layer } from '../scene/base.ts';
import { toLight, touches, type CascadeSize, type LightAxes, type Spot } from '../scene/cascades.ts';
import { casterMaterial } from '../scene/decor.ts';
import { noiseTexture } from '../scene/textures.ts';

/** Un mur vu du dehors, du dedans ; un toit, son envers ; une porte sectionnelle, une porte coulissante. */
export const SHEET = { wall: 0, inner: 1, roof: 2, ceiling: 3, sectional: 4, sliding: 5 } as const;
export type Sheet = keyof typeof SHEET;

export interface SheetOptions {
  tint: number;
  kind: Sheet;
  /** Le haut du soubassement de béton (m). */
  plinth?: number;
  /** Un bandeau de vitrage : entre quelles hauteurs, et quelle part des vitres est éclairée. */
  band?: readonly [number, number];
  lit?: number;
  warm?: boolean;
  seed?: number;
  /** Où commence u, si la face continue une autre. */
  u0?: number;
}

const color = new THREE.Color();
interface Bin {
  pos: number[];
  nor: number[];
  uv: number[];
  tint: number[];
  look: number[];
  idx: number[];
}

export class CladdingLayer implements Layer {
  readonly object = new THREE.Group();
  private readonly bins = new Map<string, Bin>();
  private readonly cell: number;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly caster = casterMaterial();
  private readonly casters: { mesh: THREE.Mesh; x: number; y: number; z: number; r: number }[] = [];
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };
  private ox = 0;
  private oy = 0;
  private c = 1;
  private s = 0;

  constructor(cell = 220) {
    this.cell = cell;
    this.material = claddingMaterial();
  }
  /** Les faces qui suivent sont dans ce repère. */
  frame(x: number, y: number, heading: number): this {
    this.ox = x;
    this.oy = y;
    this.c = Math.cos(heading);
    this.s = Math.sin(heading);
    return this;
  }

  /** Une face : ses coins dans l'ordre direct vu de devant, les deux premiers en bas. u court le long du bas, v monte. */
  face(pts: readonly (readonly number[])[], o: SheetOptions): void {
    const w = pts.map(([x, y, z]) => [this.ox + this.c * x - this.s * y, this.oy + this.s * x + this.c * y, z]);
    const [a, b] = w, d = w[w.length - 1];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1, len = Math.hypot(...u) || 1;
    n = n.map((k) => k / l);
    const e = u.map((k) => k / len), f = [n[1] * e[2] - n[2] * e[1], n[2] * e[0] - n[0] * e[2], n[0] * e[1] - n[1] * e[0]];
    const key = `${Math.floor(a[0] / this.cell)},${Math.floor(a[1] / this.cell)}`;
    let bin = this.bins.get(key);
    if (!bin) this.bins.set(key, (bin = { pos: [], nor: [], uv: [], tint: [], look: [], idx: [] }));
    const base = bin.pos.length / 3, top = Math.max(...w.map((p) => (p[0] - a[0]) * f[0] + (p[1] - a[1]) * f[1] + (p[2] - a[2]) * f[2]));
    color.setHex(o.tint, THREE.SRGBColorSpace);
    for (const p of w) {
      const q = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
      bin.pos.push(p[0], p[1], p[2]);
      bin.nor.push(...n);
      bin.uv.push((o.u0 ?? 0) + q[0] * e[0] + q[1] * e[1] + q[2] * e[2], q[0] * f[0] + q[1] * f[1] + q[2] * f[2], len, top);
      bin.tint.push(color.r, color.g, color.b, SHEET[o.kind]);
      bin.look.push(o.plinth ?? 0, o.band?.[0] ?? 0, o.band?.[1] ?? 0, (o.lit ?? 0) + (o.warm ? 10 : 0) + 100 * Math.floor(64 * ((o.seed ?? 0) % 1)));
    }
    for (let i = 1; i + 1 < w.length; i++) bin.idx.push(base, base + i, base + i + 1);
  }

  finish(): this {
    for (const [k, b] of this.bins) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.pos), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(b.nor), 3));
      g.setAttribute('aUv', new THREE.BufferAttribute(new Float32Array(b.uv), 4));
      g.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(b.tint), 4));
      g.setAttribute('aLook', new THREE.BufferAttribute(new Float32Array(b.look), 4));
      g.setIndex(b.idx);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.material);
      mesh.name = `bardage_${k}`;
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      this.object.add(mesh);
      const c = new THREE.Mesh(g, this.caster);
      c.matrixAutoUpdate = c.matrixWorldAutoUpdate = false;
      c.matrixWorld.makeRotationX(-Math.PI / 2);
      c.userData.weight = b.idx.length / 3;
      const s = g.boundingSphere!;
      this.casters.push({ mesh: c, x: s.center.x, y: s.center.y, z: s.center.z, r: s.radius });
    }
    this.bins.clear();
    return this;
  }
  collect(_k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void {
    for (const c of this.casters) {
      toLight(axes, c.x, c.y, c.z, this.spot);
      if (touches(size, box, this.spot.u, this.spot.v, c.r)) out.push(c.mesh);
    }
  }
  dispose(): void {
    this.material.dispose();
    this.caster.dispose();
  }
}

function claddingMaterial(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uNoise = { value: noiseTexture() };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aUv;\nattribute vec4 aTint;\nattribute vec4 aLook;\nvarying vec4 vUv4;\nvarying vec4 vTint;\nvarying vec4 vLook;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUv4 = aUv;\nvTint = aTint;\nvLook = aLook;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uNoise;
varying vec4 vUv4;
varying vec4 vTint;
varying vec4 vLook;
float gSlope, gRough, gMetal;
vec3 gGlow;
float cHash(vec2 c) { vec3 p = fract(vec3(c.xyx) * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float cBar(float x, float h) { float w = max(fwidth(x), 1e-5); return clamp((h - abs(x)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w); }
float cLine(float x, float h) { float w = max(fwidth(x), 1e-5), f = abs(fract(x + 0.5) - 0.5); return mix(clamp((h - f) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w), 2.0 * h, smoothstep(0.3, 0.7, w)); }`)
      .replace('#include <color_fragment>', `{
  float kind = floor(vTint.a + 0.5), seed = floor(vLook.w / 100.0), rest = vLook.w - 100.0 * seed, warm = step(9.5, rest), share = rest - 10.0 * warm;
  vec2 q = vUv4.xy;
  float px = max(fwidth(q.x), fwidth(q.y)), top = vUv4.w;
  vec4 n1 = texture2D(uNoise, q / 7.3 + seed * 0.37), n2 = texture2D(uNoise, q / 1.9 + seed * 0.71);
  // Ce qui coule : le même bruit, étiré vers le bas.
  float run = texture2D(uNoise, vec2(q.x / 2.6 + seed * 0.13, q.y / 34.0)).a * 0.65 + texture2D(uNoise, vec2(q.x / 0.7 + seed * 0.29, q.y / 21.0)).g * 0.35;
  vec3 c = vTint.rgb;
  gSlope = 0.0;
  gRough = 0.5;
  gMetal = 0.25;
  gGlow = vec3(0.0);
  if (kind < 3.5) {
    // La tôle : un plat, un creux, deux pentes ; un bac d'un mètre a sa propre teinte.
    float k = q.x / 0.25, aa = smoothstep(0.55, 0.2, fwidth(k)), f = fract(k), side = abs(f - 0.5);
    gSlope = aa * smoothstep(0.2, 0.24, side) * smoothstep(0.36, 0.32, side) * (f > 0.5 ? 1.0 : -1.0);
    float sheet = floor(q.x / 1.0), lap = floor(q.y / 4.2);
    c *= 0.9 + 0.2 * mix(0.5, cHash(vec2(sheet, lap + seed)), smoothstep(0.6, 0.15, px));
    c *= 1.0 - aa * 0.28 * smoothstep(0.3, 0.36, side);
    c *= 1.0 - 0.35 * cBar(fract(q.y / 4.2) * 4.2, 0.015) - 0.2 * cLine(q.x / 1.0, 0.008);
    // Les vis, en lignes.
    float screw = smoothstep(0.02, 0.006, px) * cBar(fract(q.y / 1.4) * 1.4 - 0.7, 0.012) * cBar((f - 0.02) * 0.25, 0.012);
    c *= 1.0 - 0.5 * screw;
    c *= (0.84 + 0.32 * n1.g) * (0.92 + 0.16 * n2.r);
    // La crasse sous les égouts, la rouille qui coule, les pieds attaqués.
    float from = smoothstep(1.0, 0.25, (top - q.y) / max(top, 0.1));
    c *= 1.0 - 0.4 * smoothstep(0.46, 0.72, run) * (0.35 + 0.65 * from);
    float rust = 0.8 * smoothstep(0.66, 0.84, run + 0.12 * from + 0.1 * (n2.g - 0.5)) + 0.7 * smoothstep(0.68, 0.86, n1.r * 0.6 + n2.b * 0.4 + 0.22 * smoothstep(1.2, 0.0, q.y - vLook.x));
    if (kind > 0.5 && kind < 1.5) rust *= 0.3;
    c = mix(c, vec3(0.13, 0.06, 0.03) * (0.6 + 0.8 * n2.r), 0.75 * min(rust, 1.0));
    gRough = mix(0.48, 0.85, min(rust, 1.0));
    gMetal = mix(0.3, 0.0, min(rust, 1.0));
    if (kind < 1.5 && q.y < vLook.x) {
      // Le soubassement de béton : ses banches, ses trous, ses auréoles.
      c = vec3(0.24, 0.23, 0.22) * (0.65 + 0.6 * n1.g) * (0.85 + 0.3 * n2.r) * (1.0 - 0.3 * cLine(q.x / 2.4, 0.004));
      c *= 1.0 - 0.45 * smoothstep(0.5, 0.0, q.y) * (0.4 + n1.a);
      c = mix(c, vec3(0.04, 0.05, 0.025), 0.5 * smoothstep(0.5, 0.7, run) * smoothstep(0.0, 0.5, q.y));
      gSlope = 0.0;
      gRough = 0.9;
      gMetal = 0.0;
    }
    c *= 1.0 - 0.6 * cBar(q.y - vLook.x, 0.03) * step(0.1, vLook.x);
    if (kind > 1.5 && vLook.z > 0.5) {
      // Un toit : une bande translucide de loin en loin.
      float strip = step(0.84, fract(q.x / 7.0)) * smoothstep(0.8, 1.4, q.y) * smoothstep(0.8, 1.4, top - q.y);
      if (kind > 2.5) gGlow += strip * vec3(0.5, 0.34, 0.4) * 0.16 * (0.6 + 0.6 * n1.g) * (1.0 - 0.4 * cLine(q.x / 0.25, 0.16));
      else {
        c = mix(c, vec3(0.24, 0.26, 0.28) * (0.6 + 0.6 * n1.g), strip);
        gGlow += strip * share * mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.74, 0.42), warm) * 0.16;
      }
    }
    if (kind < 1.5 && vLook.z > vLook.y) {
      // Le bandeau vitré : des châssis par groupes, chaque carreau sa saleté ; quelques-uns fêlés ou remplacés par une tôle.
      float grp = q.x / 6.4, g = floor(grp), gx = (grp - g) * 6.4;
      float inBand = cBar(q.y - 0.5 * (vLook.y + vLook.z), 0.5 * (vLook.z - vLook.y)) * cBar(gx - 3.2, 2.45) * step(1.2, vUv4.z - q.x) * step(1.2, q.x);
      float h = vLook.z - vLook.y, pane = floor(gx / 0.7), row = floor((q.y - vLook.y) / (0.5 * h));
      vec2 pq = vec2(gx - (pane + 0.5) * 0.7, (q.y - vLook.y) - (row + 0.5) * 0.5 * h);
      float bars = max(cBar(abs(pq.x) - 0.35, 0.025), cBar(abs(pq.y) - 0.25 * h, 0.03)), id = cHash(vec2(pane + 11.0 * g, row) + seed);
      bars = mix(bars, 0.12, smoothstep(0.05, 0.16, px));
      float on = step(cHash(vec2(g, seed + 5.0)), share), dirt = 0.55 + 0.6 * n1.b + 0.3 * (n2.g - 0.5) - 0.25 * smoothstep(0.15, 0.3, abs(pq.y)) ;
      vec3 look = vec3(0.02, 0.022, 0.026);
      float tole = step(0.93, id);
      float shine = 1.0 - tole;
      vec3 e = vec3(0.0);
      if (kind < 0.5) e = on * mix(vec3(0.62, 0.78, 1.0), vec3(1.0, 0.7, 0.38), warm) * (0.28 + 0.3 * id) * dirt * (0.75 + 0.5 * (q.y - vLook.y) / h);
      // Du dedans : le ciel du soir, à travers un verre sale.
      else e = mix(vec3(0.42, 0.24, 0.27), vec3(0.2, 0.17, 0.28), (q.y - vLook.y) / h) * (0.35 + 0.4 * id) * dirt;
      vec3 pane_ = mix(look, c * 0.6, tole);
      c = mix(c, mix(pane_, vec3(0.1, 0.1, 0.1), bars), inBand);
      gGlow += e * inBand * (1.0 - bars) * shine;
      gSlope *= 1.0 - inBand;
      gRough = mix(gRough, 0.12, inBand * (1.0 - bars) * shine);
      gMetal *= 1.0 - inBand;
      // L'appui, et ce qui en coule.
      c *= 1.0 - 0.5 * cBar(q.y - vLook.y + 0.06, 0.05) * cBar(gx - 3.2, 2.55);
    }
  } else if (kind < 4.5) {
    // Une porte sectionnelle : des panneaux de soixante centimètres, une rangée de hublots.
    float row = floor(q.y / 0.6), y = q.y - row * 0.6, f = fract(q.y / 0.15);
    c *= (0.88 + 0.2 * n1.g) * (1.0 - 0.45 * cBar(y, 0.012) - 0.2 * smoothstep(0.06, 0.02, px) * cLine(q.y / 0.15, 0.06));
    gSlope = 0.0;
    float len = vUv4.z, m = max(1.0, floor(len / 1.0)), w = len / m, cx = q.x - (floor(q.x / w) + 0.5) * w;
    vec2 r = abs(vec2(cx, y - 0.3)) - vec2(0.2, 0.08);
    float hub = (1.0 - smoothstep(0.03, 0.05, length(max(r, 0.0)))) * step(2.5, row) * step(row, 3.5);
    float on = step(cHash(vec2(seed, 3.0)), share);
    c = mix(c, vec3(0.02), hub);
    gGlow += hub * on * mix(vec3(0.6, 0.75, 1.0), vec3(1.0, 0.7, 0.38), warm) * 0.35 * (0.7 + 0.5 * n2.r);
    c = mix(c, vec3(0.035), cBar(q.y, 0.05));
    // Des chocs de chariot, de la boue au pied.
    c *= 1.0 - 0.5 * smoothstep(0.55, 0.7, texture2D(uNoise, vec2(q.x / 3.1, q.y / 0.9) + seed).r) * smoothstep(1.5, 0.3, q.y);
    c = mix(c, vec3(0.07, 0.06, 0.05), 0.6 * smoothstep(0.9, 0.0, q.y) * n1.b);
    gRough = mix(0.42, 0.15, hub);
    gMetal = 0.1;
  } else {
    // Une porte coulissante : deux vantaux de planches d'acier, leurs écharpes.
    float half_ = 0.5 * vUv4.z, x = q.x - half_, s_ = abs(x) - 0.5 * half_;
    c *= (0.85 + 0.25 * n1.g) * (1.0 - 0.35 * cLine(q.x / 0.22, 0.05));
    float frame = max(max(cBar(abs(s_) - 0.5 * half_ + 0.07, 0.07), cBar(q.y - 0.1, 0.09)), max(cBar(q.y - top + 0.1, 0.09), cBar(q.y - 0.5 * top, 0.08)));
    float half2 = fract(q.y / (0.5 * top)) - 0.5;
    frame = max(frame, cBar((s_ / half_ - half2 * (q.y < 0.5 * top ? 1.0 : -1.0)) * half_ * 0.8, 0.07));
    c = mix(c, vTint.rgb * 0.62, frame);
    c = mix(c, vec3(0.1, 0.05, 0.03), 0.75 * smoothstep(0.58, 0.78, run * 0.7 + n2.g * 0.3));
    c *= 1.0 - 0.6 * cBar(x, 0.025);
    gRough = 0.62;
    gMetal = 0.15;
  }
  diffuseColor.rgb = c;
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 up_ = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  normal = normalize(normal + normalize(cross(up_, normal)) * gSlope * 0.6);
}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gGlow;');
  };
  m.customProgramCacheKey = () => 'revforge-bardage';
  return m;
}
