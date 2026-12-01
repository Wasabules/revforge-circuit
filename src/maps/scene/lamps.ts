// La lumière d'une ville de nuit, sans lumières three : une carte en plan de ce que les réverbères versent au sol (et la hauteur du sol), que chaque
// matière lit à sa place. Une face debout y lit ce qui tombe devant elle ; une carrosserie y voit passer les lampes au-dessus d'elle.
import * as THREE from 'three';
import type { Lamp } from '../kit/lights.ts';
import { clamp, mix } from '../kit/num.ts';

export interface LampBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export interface LampUniforms {
  uLampMap: { value: THREE.Texture };
  /** Le coin de la carte et l'inverse de ses côtés. */
  uLampBox: { value: THREE.Vector4 };
  /** Les ampoules en plan : un point lumineux là où il y en a une. */
  uLampHeads: { value: THREE.Texture };
  [name: string]: THREE.IUniform;
}

/** Une lumière du ciel, cuite avec les autres : le sol n'a pas d'ombre à lire. Vers elle (unitaire), sa couleur linéaire, la hauteur du bâti. */
export interface Moon {
  toward: readonly [number, number, number];
  color: THREE.Color;
  height: number;
}

/** L'éclairement au pied d'un mât de puissance 1 (unités du jeu) : règle tout le reste. */
const PEAK = 4;

/**
 * Cuit la carte : `cell` mètres par point. `ground` : la hauteur du sol ; `solid` : ce qui arrête la lumière (le bâti).
 */
export function bakeLamps(lamps: readonly Lamp[], box: LampBox, cell: number, ground: (x: number, y: number) => number, solid: (x: number, y: number) => boolean, o: { moon?: Moon; pale?: number; tight?: number } = {}): LampUniforms {
  const { moon, pale = 0, tight = 0 } = o;
  const nx = Math.ceil((box.x1 - box.x0) / cell), ny = Math.ceil((box.y1 - box.y0) / cell);
  const rgb = new Float32Array(3 * nx * ny);
  const wall = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) wall[j * nx + i] = solid(box.x0 + (i + 0.5) * cell, box.y0 + (j + 0.5) * cell) ? 1 : 0;
  const color = new THREE.Color();
  for (const l of lamps) {
    color.setHex(l.color, THREE.SRGBColorSpace);
    // L'œil s'accoutume à la teinte d'une rue : ce qui tombe d'une lampe est plus pâle que son ampoule.
    const grey = 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
    color.setRGB(mix(color.r, grey, pale), mix(color.g, grey, pale), mix(color.b, grey, pale));
    const [hx, hy, hz] = l.head;
    const g = ground(hx, hy), h = Math.max(1.5, hz - g);
    // Sous la lampe, l'éclairement voulu ; plus loin, celui d'une optique qui ouvre son faisceau.
    const norm = PEAK * l.power * h * h * (l.kind === 'spill' ? 0.5 : h / 7.6 > 0.8 ? 1 : 0.9);
    const i0 = clamp(Math.floor((hx - l.reach - box.x0) / cell), 0, nx - 1), i1 = clamp(Math.ceil((hx + l.reach - box.x0) / cell), 0, nx - 1);
    const j0 = clamp(Math.floor((hy - l.reach - box.y0) / cell), 0, ny - 1), j1 = clamp(Math.ceil((hy + l.reach - box.y0) / cell), 0, ny - 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = box.x0 + (i + 0.5) * cell, y = box.y0 + (j + 0.5) * cell;
      const dx = x - hx, dy = y - hy, r2 = dx * dx + dy * dy;
      if (r2 > l.reach * l.reach) continue;
      const r = Math.sqrt(r2), d2 = r2 + h * h, d = Math.sqrt(d2);
      const c = h / d, s = r / d;
      let e = (norm * c * (1 + 1.3 * (1 - tight) * s * s)) / d2;
      const end = clamp((l.reach - r) / (0.4 * l.reach), 0, 1);
      e *= end * end * (3 - 2 * end);
      if (e < 0.002) continue;
      // Un pan de mur sur le chemin : rien ne passe.
      let free = true;
      const steps = Math.floor(r / (1.6 * cell));
      for (let k = 1; k < steps && free; k++) {
        const t = k / steps;
        const a = Math.floor((hx + dx * t - box.x0) / cell), b = Math.floor((hy + dy * t - box.y0) / cell);
        if (a >= 0 && b >= 0 && a < nx && b < ny && wall[b * nx + a]) free = false;
      }
      if (!free) continue;
      const k = 3 * (j * nx + i);
      rgb[k] += e * color.r;
      rgb[k + 1] += e * color.g;
      rgb[k + 2] += e * color.b;
    }
  }
  if (moon) {
    // Au quart de la finesse : un bord d'ombre doux.
    const k = 4, mx = Math.ceil(nx / k), my = Math.ceil(ny / k), lit = new Float32Array(mx * my);
    const flat = Math.hypot(moon.toward[0], moon.toward[1]) || 1, reach = (moon.height * flat) / Math.max(0.05, moon.toward[2]);
    const ux = moon.toward[0] / flat, uy = moon.toward[1] / flat;
    for (let j = 0; j < my; j++) for (let i = 0; i < mx; i++) {
      let free = 1;
      for (let t = 2; t < reach && free; t += 3) {
        const a = Math.floor(i * k + k / 2 + (ux * t) / cell), b = Math.floor(j * k + k / 2 + (uy * t) / cell);
        if (a >= 0 && b >= 0 && a < nx && b < ny && wall[b * nx + a]) free = 0;
      }
      lit[j * mx + i] = free;
    }
    const at = (i: number, j: number): number => lit[clamp(j, 0, my - 1) * mx + clamp(i, 0, mx - 1)];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const u = (i + 0.5) / k - 0.5, v = (j + 0.5) / k - 0.5, a = Math.floor(u), b = Math.floor(v), f = u - a, g = v - b;
      const w = (at(a, b) * (1 - f) + at(a + 1, b) * f) * (1 - g) + (at(a, b + 1) * (1 - f) + at(a + 1, b + 1) * f) * g;
      const o = 3 * (j * nx + i);
      rgb[o] += w * moon.color.r * moon.toward[2];
      rgb[o + 1] += w * moon.color.g * moon.toward[2];
      rgb[o + 2] += w * moon.color.b * moon.toward[2];
    }
  }
  const data = new Uint16Array(4 * nx * ny), half = THREE.DataUtils.toHalfFloat;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i;
    for (let c = 0; c < 3; c++) data[4 * k + c] = half(rgb[3 * k + c]);
    data[4 * k + 3] = half(ground(box.x0 + (i + 0.5) * cell, box.y0 + (j + 0.5) * cell));
  }
  const t = new THREE.DataTexture(data, nx, ny, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  // Les ampoules, en gouttes d'un mètre ; moyennées au loin, elles ne scintillent pas sur une tôle.
  const heads = new Uint8Array(4 * nx * ny);
  for (const l of lamps) {
    if (l.kind === 'spill') continue;
    color.setHex(l.color, THREE.SRGBColorSpace);
    const ci = (l.head[0] - box.x0) / cell - 0.5, cj = (l.head[1] - box.y0) / cell - 0.5;
    for (let j = Math.floor(cj) - 1; j <= Math.floor(cj) + 2; j++) for (let i = Math.floor(ci) - 1; i <= Math.floor(ci) + 2; i++) {
      if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
      const w = Math.max(0, 1 - Math.hypot(i - ci, j - cj) / 1.5);
      const o = 4 * (j * nx + i), v = 255 * Math.sqrt(w * Math.min(1, 0.35 + 0.65 * l.power));
      heads[o] = Math.max(heads[o], v * Math.sqrt(color.r));
      heads[o + 1] = Math.max(heads[o + 1], v * Math.sqrt(color.g));
      heads[o + 2] = Math.max(heads[o + 2], v * Math.sqrt(color.b));
    }
  }
  const h = new THREE.DataTexture(heads, nx, ny, THREE.RGBAFormat);
  h.minFilter = THREE.LinearMipmapLinearFilter;
  h.magFilter = THREE.LinearFilter;
  h.generateMipmaps = true;
  h.needsUpdate = true;
  return { uLampMap: { value: t }, uLampHeads: { value: h }, uLampBox: { value: new THREE.Vector4(box.x0, box.y0, 1 / (nx * cell), 1 / (ny * cell)) } };
}

/** `lampLight(p, n)` : l'éclairement d'un point (repère de la carte) de normale n ; `lampMirror` : ce qu'un vernis voit des lampes. */
export const LAMP_GLSL = /* glsl */ `
uniform sampler2D uLampMap;
uniform vec4 uLampBox;
// Une façade lit devant elle ; une carrosserie, tout contre elle.
vec3 lampLight(vec3 p, vec3 n, float ahead) {
  vec4 l = texture2D(uLampMap, (p.xy + n.xy * ahead - uLampBox.xy) * uLampBox.zw);
  float h = p.z - l.a, side = sqrt(max(0.0, 1.0 - n.z * n.z));
  // Au-dessus des lampes, rien ne tombe ; une façade s'éclaire jusqu'un peu plus haut qu'elles.
  return l.rgb * (max(n.z, 0.0) * smoothstep(9.5, 5.0, h) + side * (0.16 + 0.34 * smoothstep(0.0, 4.5, h)) * (0.06 + 0.94 * exp(-max(h - 5.0, 0.0) * 0.24)) * smoothstep(34.0, 12.0, h) + max(-n.z, 0.0) * 0.34 * smoothstep(8.0, 3.5, h));
}
vec3 lampLight(vec3 p, vec3 n) { return lampLight(p, n, 1.6); }
uniform sampler2D uLampHeads;
vec3 lampMirror(vec3 p, vec3 r, float rough) {
  if (r.z < 0.04) return vec3(0.0);
  vec2 uv = (p.xy - uLampBox.xy) * uLampBox.zw;
  float t = (7.2 - clamp(p.z - texture2D(uLampMap, uv).a, 0.0, 6.0)) / r.z;
  vec2 at = uv + r.xy * min(t, 70.0) * uLampBox.zw;
  vec3 c = textureLod(uLampHeads, at, 4.0 * rough).rgb, soft = textureLod(uLampHeads, at, 3.2).rgb;
  return (c * c * mix(3.2, 0.9, rough) + soft * soft * 1.5) * exp(-t * 0.025);
}
`;

/** Ce qu'une matière de three reçoit en plus des réverbères. `mirror` : elle les reflète aussi (une carrosserie) ; `placed` : ses instances le sont déjà. */
export function litByLamps(m: THREE.Material, u: LampUniforms, o: { mirror?: boolean; gain?: number; placed?: boolean } = {}): void {
  if (m.userData.lamps) return;
  m.userData.lamps = true;
  const before = m.onBeforeCompile, key = m.customProgramCacheKey;
  const physical = m instanceof THREE.MeshStandardMaterial;
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLampP;')
      .replace('#include <fog_vertex>', `#include <fog_vertex>
{
  vec4 q = vec4(transformed, 1.0);
#if defined(USE_INSTANCING) && ${o.placed ? 0 : 1}
  q = instanceMatrix * q;
#endif
  q = modelMatrix * q;
  vLampP = vec3(q.x, -q.z, q.y);
}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vLampP;\n${LAMP_GLSL}`)
      .replace('#include <lights_fragment_end>', `{
  vec3 w = inverseTransformDirection(normal, viewMatrix);
  reflectedLight.indirectDiffuse += lampLight(vLampP, vec3(w.x, -w.z, w.y), ${o.mirror ? '0.6' : '1.6'}) * BRDF_Lambert(material.diffuseColor) * ${(o.gain ?? 1).toFixed(3)};
${o.mirror && physical ? `#if defined(RE_IndirectSpecular)
  vec3 lr = inverseTransformDirection(reflect(-geometryViewDir, normal), viewMatrix);
  vec3 seen = lampMirror(vLampP, vec3(lr.x, -lr.z, lr.y), material.roughness);
  radiance += seen;
#ifdef USE_CLEARCOAT
  clearcoatRadiance += seen;
#endif
#endif` : ''}
}
#include <lights_fragment_end>`);
  };
  m.customProgramCacheKey = () => `${key.call(m)}-lampes${o.mirror ? 'm' : ''}${o.gain ?? ''}`;
  m.needsUpdate = true;
}

/** Les halos : un carré face à l'œil, additif, et une lueur plus large dans l'air humide. `size` (m). */
export interface Glow {
  x: number;
  y: number;
  z: number;
  color: number;
  size: number;
  power: number;
  /** Une phase de feu tricolore (0 à 1) et sa place (0 rouge, 1 orange, 2 vert) ; absente : toujours allumé. */
  phase?: number;
  slot?: 0 | 1 | 2;
}

export class GlowLayer {
  readonly object: THREE.Mesh;
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly fixed: number;
  private readonly at: Float32Array;
  private readonly tint: Float32Array;
  /** `spare` : des places pour ce qui bouge (`move`). */
  constructor(glows: readonly Glow[], o: { fog: number; spare?: number }) {
    const count = glows.length + (o.spare ?? 0);
    this.fixed = glows.length;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const at = (this.at = new Float32Array(4 * count)), tint = (this.tint = new Float32Array(4 * count));
    const c = new THREE.Color();
    glows.forEach((q, i) => {
      at.set([q.x, q.y, q.z, q.size], 4 * i);
      c.setHex(q.color, THREE.SRGBColorSpace).multiplyScalar(q.power);
      tint.set([c.r, c.g, c.b, q.phase === undefined ? -1 : (q.slot ?? 0) + Math.min(0.999, q.phase)], 4 * i);
    });
    for (let i = glows.length; i < count; i++) tint[4 * i + 3] = -1;
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(at, 4));
    g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 4));
    g.instanceCount = count;
    this.uniforms = { uTime: { value: 0 }, uFog: { value: o.fog }, uPixel: { value: 1 / 1080 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      // Une lueur s'ajoute sans rien couvrir : dans le miroir, sa part de ciel reste.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: /* glsl */ `
attribute vec4 aAt;
attribute vec4 aTint;
uniform float uTime;
uniform float uFog;
uniform float uPixel;
varying vec2 vAt;
varying vec3 vTint;
${SIGNAL_GLSL}
void main() {
  vAt = position.xy;
  vec4 mv = modelViewMatrix * vec4(aAt.xyz, 1.0);
  float d = length(mv.xyz);
  float on = aTint.w < 0.0 ? 1.0 : signalOn(aTint.w, uTime);
  // Jamais plus petit que deux pixels : au loin, il pâlit au lieu de scintiller.
  float least = 2.2 * uPixel * d, size = max(aAt.w, least);
  float keep = (aAt.w / size) * (aAt.w / size);
  vTint = aTint.rgb * on * keep * exp(-d * uFog);
  // Devant ce qui le porte, pour ne pas s'y enfoncer.
  mv.xyz *= 1.0 - min(0.4, 0.35 / max(d, 0.5));
  gl_Position = projectionMatrix * (mv + vec4(position.xy * size, 0.0, 0.0));
  if (on < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`,
      fragmentShader: /* glsl */ `
varying vec2 vAt;
varying vec3 vTint;
void main() {
  float r = length(vAt);
  if (r > 1.0) discard;
  float k = 1.0 - r;
  gl_FragColor = vec4(vTint * k * k * (0.08 + 0.34 * exp(-r * 5.0) + 1.7 * exp(-r * r * 170.0)), 1.0);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
    });
    this.object = new THREE.Mesh(g, m);
    this.object.frustumCulled = false;
    this.object.matrixAutoUpdate = false;
    this.object.renderOrder = 70;
    this.object.name = 'halos';
  }
  /** Un halo qui bouge : sa place parmi celles gardées, et sa couleur linéaire. */
  move(k: number, x: number, y: number, z: number, size: number, r: number, g: number, b: number): void {
    const o = 4 * (this.fixed + k);
    if (o >= this.at.length) return;
    this.at[o] = x;
    this.at[o + 1] = y;
    this.at[o + 2] = z;
    this.at[o + 3] = size;
    this.tint[o] = r;
    this.tint[o + 1] = g;
    this.tint[o + 2] = b;
  }
  /** Après les `move` d'une image. */
  moved(): void {
    const g = this.object.geometry;
    for (const name of ['aAt', 'aTint']) {
      const a = g.getAttribute(name) as THREE.InstancedBufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(4 * this.fixed, this.at.length - 4 * this.fixed);
      a.needsUpdate = true;
    }
  }
  update(seconds: number, height: number, tanHalf: number): void {
    this.uniforms.uTime.value = seconds;
    this.uniforms.uPixel.value = (2 * tanHalf) / Math.max(1, height);
  }
  dispose(): void {
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
  }
}

/** Le cycle d'un feu : 26 s, la moitié au vert, l'orange 3 s. `code` : la place (partie entière) et la phase. */
export const SIGNAL_GLSL = /* glsl */ `
float signalOn(float code, float time) {
  float slot = floor(code), t = fract(time / 26.0 + fract(code));
  float now = t < 0.42 ? 2.0 : t < 0.5 ? 1.0 : 0.0;
  return abs(now - slot) < 0.5 ? 1.0 : 0.0;
}
`;
