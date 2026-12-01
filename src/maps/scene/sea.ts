// La mer : un plan qui va jusqu'à l'horizon, dans un seul maillage en anneaux autour de l'œil. Rien n'y est déplacé : la houle, les vagues et
// les risées sont dans les normales, calculées d'une petite texture de pentes lue à plusieurs échelles et tournée à chaque fois, pour que rien ne
// se répète vu de haut. Ce qui passe sous le pixel n'est pas perdu : sa pente moyenne élargit le reflet, la mer pâlit au lieu de scintiller.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import { clamp } from '../kit/num.ts';
import type { Layer } from './base.ts';
import { DEEP } from './deep.ts';
import type { SkyStyle } from './sky.ts';
import { noiseTexture, tileFbm } from './textures.ts';

/** La hauteur du fond ou de la terre sur la carte, en une texture : de +4 m (0) à −12 m (255). */
export interface SeaFloor {
  texture: THREE.DataTexture;
  box: { x0: number; x1: number; y0: number; y1: number };
}
const LIFT = 4, RANGE = 16;

export function bakeSeaFloor(box: SeaFloor['box'], cell: number, height: (x: number, y: number) => number): SeaFloor {
  const nx = Math.ceil((box.x1 - box.x0) / cell), ny = Math.ceil((box.y1 - box.y0) / cell);
  const d = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const edge = i < 2 || j < 2 || i > nx - 3 || j > ny - 3;
    d[j * nx + i] = edge ? 255 : Math.round(255 * clamp((LIFT - height(box.x0 + (i + 0.5) * cell, box.y0 + (j + 0.5) * cell)) / RANGE, 0, 1));
  }
  const texture = new THREE.DataTexture(d, nx, ny, THREE.RedFormat);
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, box };
}

let slopesCache: THREE.DataTexture | null = null;
/** Une eau ridée, répétable : deux pentes, et la hauteur. Partagée, jamais libérée. */
function slopes(): THREE.DataTexture {
  if (slopesCache) return slopesCache;
  const size = 256, n = size * size;
  // Des crêtes un peu pincées : une eau, pas des dunes.
  const a = tileFbm(size, 7, 5, 401, 0.56), b = tileFbm(size, 11, 4, 402, 0.55);
  const h = Float32Array.from(a, (v, i) => 1 - Math.abs(v * 0.9 + 0.35 * b[i]) * 1.25 + 0.4 * b[i]);
  const d = new Uint8Array(4 * n);
  const k = 13;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = y * size + x;
    const dx = 0.5 * (h[y * size + ((x + 1) % size)] - h[y * size + ((x + size - 1) % size)]), dy = 0.5 * (h[((y + 1) % size) * size + x] - h[((y + size - 1) % size) * size + x]);
    d[4 * o] = clamp(Math.round(127.5 + 127.5 * k * dx), 0, 255);
    d[4 * o + 1] = clamp(Math.round(127.5 + 127.5 * k * dy), 0, 255);
    d[4 * o + 2] = clamp(Math.round(255 * (0.5 + 0.5 * h[o])), 0, 255);
    d[4 * o + 3] = 255;
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return (slopesCache = t);
}

export interface SeaOptions {
  sky: SkyStyle;
  sun: V3;
  floor: SeaFloor;
  /** Les couleurs de l'eau : profonde, claire (sur le sable), et l'écume. */
  deep: number;
  clear: number;
  foam?: number;
  /** La force des vagues (1 : une brise). */
  wind?: number;
  /** Moins de lectures. */
  simple?: boolean;
}

const lin = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

const FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uSlopes; uniform sampler2D uNoise; uniform sampler2D uFloor; uniform vec4 uFloorBox;
uniform vec3 uEye; uniform vec3 uSun; uniform vec3 uSunTone; uniform vec3 uZenith; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uSkyLight;
uniform vec3 uDeep; uniform vec3 uClear; uniform vec3 uFoam; uniform vec3 uFog; uniform float uDensity; uniform float uTime; uniform float uWind;
varying vec2 vAt; varying float vDepth;
vec3 skyAt(float up) {
  vec3 c = mix(uHorizon, uMid, 1.0 - exp(-up * 7.0));
  return mix(c, uZenith, smoothstep(0.02, 0.75, up));
}
/** Une octave : la pente lue à cette échelle (m), tournée, qui dérive. La part qui passe sous le pixel s'ajoute à 'lost'. */
void octave(vec2 p, float size, vec2 turn, vec2 drift, float force, float texel, inout vec2 slope, inout float lost) {
  float keep = 1.0 - smoothstep(0.055, 0.2, texel / size);
  lost += force * force * (1.0 - keep * keep);
  if (keep < 0.01) return;
  vec2 q = vec2(p.x * turn.x - p.y * turn.y, p.x * turn.y + p.y * turn.x);
  vec2 s = (texture2D(uSlopes, (q + drift * uTime) / size).rg - 0.498) * 2.0;
  slope += force * keep * vec2(s.x * turn.x + s.y * turn.y, -s.x * turn.y + s.y * turn.x);
}
void main() {
  vec2 p = vAt;
  vec3 toEye = uEye - vec3(p, 0.0);
  float dist = length(toEye);
  vec3 V = toEye / dist;
  // L'empreinte du pixel dans l'eau : sa longueur, étirée par l'obliquité, ne compte qu'à moitié (le filtre anisotrope en reprend l'autre).
  vec2 dx = dFdx(p), dy = dFdy(p);
  float small = min(length(dx), length(dy)), large = max(length(dx), length(dy));
  float texel = max(small, 0.32 * large);
  // Les risées : de grandes plages plus ou moins ridées, et des traînées lisses.
  vec4 wide = texture2D(uNoise, (p + vec2(2.1, 0.7) * uTime) / 1730.0);
  vec4 mid = texture2D(uNoise, vec2(p.x * 0.82 + p.y * 0.57, p.y * 0.82 - p.x * 0.57) / 613.0 + 0.3 - uTime * vec2(0.0011, 0.0004));
  float breeze = uWind * clamp(0.62 + 1.1 * (wide.r - 0.5) + 0.9 * (mid.g - 0.5), 0.2, 1.3);
  vec2 slope = vec2(0.0);
  float lost = 0.0;
  octave(p, 211.0, vec2(0.93, 0.37), vec2(-2.6, 1.1), 0.030 * uWind, texel, slope, lost);
  octave(p, 67.0, vec2(0.79, -0.61), vec2(1.7, 1.9), 0.052 * breeze, texel, slope, lost);
  octave(p, 23.0, vec2(0.36, 0.93), vec2(-1.1, -1.3), 0.075 * breeze, texel, slope, lost);
#ifndef SIMPLE
  octave(p, 7.3, vec2(-0.53, 0.85), vec2(0.9, -0.7), 0.085 * breeze, texel, slope, lost);
  octave(p, 2.3, vec2(0.98, 0.17), vec2(0.35, 0.4), 0.080 * breeze, texel, slope, lost);
#else
  lost += 0.012 * breeze * breeze;
#endif
  // Le fond.
  vec2 fu = (p - uFloorBox.xy) * uFloorBox.zw;
  float ground = 4.0 - 16.0 * texture2D(uFloor, fu).r;
  float depth = max(0.0, -ground);
  // Près du bord, la houle se couche.
  float calm = smoothstep(0.0, 2.2, depth);
  slope *= 0.35 + 0.65 * calm;
  vec3 N = normalize(vec3(-slope, 1.0));
  float ndv = max(dot(N, V), 0.0);
  float sigma = sqrt(lost) + 0.004;
  // Vue en biais, une face qui se détournerait de l'œil ne se voit pas : la normale moyenne penche vers lui.
  float graze = max(V.z, 0.0);
  float ndvM = max(ndv, 0.0) + 0.42 * sigma * exp(-6.0 * graze);
  float fres = 0.02 + 0.98 * pow(1.0 - clamp(ndvM, 0.0, 1.0), 5.0) / (1.0 + 14.0 * pow(sigma, 1.5));
  vec3 R = reflect(-V, N);
  float up = max(R.z, 0.0) + 0.55 * sigma;
  vec3 sky = skyAt(up);
  // Ce que l'eau renvoie d'en dessous : le bleu du large, le turquoise sur les fonds clairs, sombre sur les herbiers.
  float weed = smoothstep(0.5, 0.68, texture2D(uNoise, p / 143.0 + 0.17).r + 0.35 * (texture2D(uNoise, p / 37.0).g - 0.5));
  float clearness = exp(-depth * 0.17);
  vec3 body = mix(uDeep, uClear, clearness * (1.0 - 0.62 * weed * smoothstep(1.0, 3.0, depth)));
  body *= 0.86 + 0.28 * (mid.r - 0.5) + 1.4 * dot(slope, uSun.xy);
  vec3 c = body * (uSkyLight + 0.32 * uSunTone * uSun.z) * (1.0 - fres) + sky * fres;
  // Le soleil : le lobe des pentes perdues, autour de la normale qu'on voit.
  vec3 H = normalize(V + uSun);
  vec2 hs = H.xy / max(H.z, 0.05) + slope;
  float s2 = sigma * sigma * 0.9 + 0.0009;
  float lobe = exp(-dot(hs, hs) / (2.0 * s2)) / (6.283 * s2);
  float vdh = max(dot(V, H), 0.0);
  float glint = (0.02 + 0.98 * pow(1.0 - vdh, 5.0)) * lobe / (4.0 * max(H.z * H.z * H.z * H.z, 0.1) * max(graze + 0.06, 0.08));
  c += uSunTone * min(glint * uSun.z, 5.0);
  // L'écume : le ressac au bord, qui va et vient, et quelques plaques qui traînent.
  if (depth < 4.5 && texel < 9.0) {
    vec4 f1 = texture2D(uNoise, p / 21.0 + vec2(0.012, -0.007) * uTime), f2 = texture2D(uNoise, vec2(p.y, -p.x) / 8.7 - vec2(0.02, 0.013) * uTime);
    float lap = 0.5 + 0.5 * sin(uTime * 0.55 + 9.0 * texture2D(uNoise, p / 190.0).r * 2.0 + depth * 2.4);
    float near = 1.0 - smoothstep(0.15, 1.1 + 0.55 * lap, depth);
    float lace = smoothstep(0.36, 0.72, f1.r * 0.55 + f2.g * 0.45 + 0.42 * near - 0.2 * (1.0 - near));
    float trail = smoothstep(0.62, 0.8, f1.g * 0.6 + f2.r * 0.4) * (1.0 - smoothstep(1.2, 4.2, depth)) * 0.55;
    float foam = clamp(near * (0.35 + 0.85 * lace) + trail * lace, 0.0, 1.0) * (1.0 - smoothstep(3.0, 9.0, texel) * 0.5);
    c = mix(c, uFoam * (uSkyLight * 0.9 + 0.3 * uSunTone * uSun.z), foam * 0.92);
  }
  // La brume : elle finit par être le bas du ciel lui-même.
  float fog = 1.0 - exp(-uDensity * uDensity * vDepth * vDepth);
  float far = smoothstep(4000.0, 14000.0, dist);
  c = mix(c, mix(uFog, uHorizon, 0.6), max(fog, far));
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  gl_FragColor = vec4(c + (n - 0.5) / 420.0, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class SeaLayer implements Layer {
  readonly object: THREE.Mesh;
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly floor: SeaFloor;
  constructor(o: SeaOptions) {
    const { sky, floor } = o;
    this.floor = floor;
    const b = floor.box;
    // La lumière du ciel sur l'eau : sa part moyenne.
    const light = lin(sky.zenith).multiplyScalar(0.3).add(lin(sky.mid).multiplyScalar(0.4)).add(lin(sky.horizon).multiplyScalar(0.3)).multiplyScalar(sky.ambient);
    this.uniforms = {
      uSlopes: { value: slopes() }, uNoise: { value: noiseTexture() }, uFloor: { value: floor.texture }, uFloorBox: { value: new THREE.Vector4(b.x0, b.y0, 1 / (b.x1 - b.x0), 1 / (b.y1 - b.y0)) },
      uEye: { value: new THREE.Vector3() }, uSun: { value: new THREE.Vector3(...o.sun) }, uSunTone: { value: lin(sky.sun).multiplyScalar(sky.sunPower / Math.PI) },
      uZenith: { value: lin(sky.zenith) }, uMid: { value: lin(sky.mid) }, uHorizon: { value: lin(sky.horizon) }, uSkyLight: { value: light },
      uDeep: { value: lin(o.deep) }, uClear: { value: lin(o.clear) }, uFoam: { value: lin(o.foam ?? 0xf2f6f6) }, uFog: { value: lin(sky.fog.color) }, uDensity: { value: sky.fog.density }, uTime: { value: 0 }, uWind: { value: o.wind ?? 1 },
    };
    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      defines: o.simple ? { SIMPLE: 1 } : {},
      vertexShader: `uniform vec3 uEye; varying vec2 vAt; varying float vDepth;
void main() {
  vec3 at = vec3(position.xy + uEye.xy, 0.0);
  vAt = at.xy;
  vec4 mv = viewMatrix * modelMatrix * vec4(at, 1.0);
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
  ${DEEP}
}`,
      fragmentShader: FRAGMENT,
    });
    // Des anneaux de plus en plus larges : plats, ils ne servent qu'à la profondeur du lointain.
    const rings = 46, around = 72, r0 = 4, r1 = 60000;
    const pos: number[] = [0, 0, 0], idx: number[] = [];
    for (let r = 0; r <= rings; r++) for (let k = 0; k < around; k++) {
      const radius = r0 * Math.pow(r1 / r0, r / rings), a = (2 * Math.PI * k) / around;
      pos.push(radius * Math.cos(a), radius * Math.sin(a), 0);
    }
    for (let k = 0; k < around; k++) idx.push(0, 1 + k, 1 + ((k + 1) % around));
    for (let r = 0; r < rings; r++) for (let k = 0; k < around; k++) {
      const a = 1 + r * around + k, c = 1 + r * around + ((k + 1) % around);
      idx.push(a, a + around, c, c, a + around, c + around);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setIndex(idx);
    this.object = new THREE.Mesh(g, material);
    this.object.frustumCulled = false;
    this.object.matrixAutoUpdate = false;
    // Après la terre, qui la cache.
    this.object.renderOrder = 8;
    this.object.name = 'mer';
  }
  update(eye: THREE.Vector3, _camera: THREE.PerspectiveCamera, seconds: number): void {
    (this.uniforms.uEye.value as THREE.Vector3).copy(eye);
    this.uniforms.uTime.value = seconds;
  }
  dispose(): void {
    (this.object.material as THREE.Material).dispose();
    this.floor.texture.dispose();
  }
}
