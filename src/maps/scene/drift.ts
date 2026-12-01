// Ce que le vent soulève au ras du sol : des voiles de poudreuse ou de poussière, semés autour de l'œil et qui filent dans le vent. Ils naissent et
// meurent en fondu, au bord de leur boîte comme au ras de l'œil ; tout se calcule dans le nuanceur.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Layer } from './base.ts';

export interface DriftOptions {
  count: number;
  /** La demi-boîte semée autour de l'œil (m), et la part de son rayon où les voiles commencent à s'effacer. */
  reach: number;
  /** Le vent : direction et vitesse (m/s, repère de la carte). */
  wind: readonly [number, number];
  color: number;
  alpha: number;
  /** La longueur et la hauteur d'un voile (m). */
  size: readonly [number, number];
  /** La hauteur de son milieu au-dessus du sol (m). */
  rise: number;
  /** Du GLSL : `vec2 driftAt(vec2 p)`, la hauteur du sol et la part de voile (0 à 1) en ce point. */
  glsl: string;
  /** Le soleil (repère de la carte), et combien un voile s'éclaire quand on regarde vers lui. */
  sun: V3;
  shine: number;
  /** Jusqu'où l'œil ne les voit pas de près (m). */
  near?: number;
}

export class DriftLayer implements Layer {
  readonly object: THREE.Mesh;
  private readonly time = { value: 0 };
  private readonly eye = { value: new THREE.Vector3() };

  constructor(o: DriftOptions) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const seed = new Float32Array(4 * o.count);
    for (let k = 0; k < o.count; k++) seed.set([(k * 0.7548776662) % 1, (k * 0.5698402910) % 1, (k * 0.6180339887) % 1, (k * 0.3819660113 + 0.13) % 1], 4 * k);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4));
    g.instanceCount = o.count;
    const color = new THREE.Color().setHex(o.color, THREE.SRGBColorSpace);
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uReach: { value: o.reach }, uWindAt: { value: new THREE.Vector2(...o.wind) }, uSize: { value: new THREE.Vector2(...o.size) }, uRise: { value: o.rise }, uColor: { value: color }, uAlpha: { value: o.alpha },
        uSunAt: { value: new THREE.Vector3(o.sun[0], o.sun[2], -o.sun[1]) }, uShine: { value: o.shine }, uNear: { value: o.near ?? 6 },
      }]),
      vertexShader: `
attribute vec4 aSeed;
uniform float uDriftTime; uniform vec3 uEyeAt; uniform float uReach; uniform vec2 uWindAt; uniform vec2 uSize; uniform float uRise; uniform vec3 uSunAt; uniform float uNear;
varying vec2 vUv; varying float vAlpha; varying float vSeed; varying float vToSun;
#include <common>
#include <fog_pars_vertex>
${o.glsl}
void main() {
  vUv = position.xy * 2.0;
  vSeed = aSeed.z * 61.0;
  // La place dans une boîte qui se répète : elle suit l'œil, le voile non.
  vec2 p = aSeed.xy * 2.0 * uReach + uWindAt * uDriftTime * (0.65 + 0.7 * aSeed.w);
  p = mod(p - uEyeAt.xy + uReach, 2.0 * uReach) - uReach + uEyeAt.xy;
  vec2 ground = driftAt(p);
  // Une bouffée de temps en temps, pas un tapis.
  float gust = smoothstep(0.25, 0.9, 0.5 + 0.5 * sin(dot(p, vec2(0.043, 0.061)) - uDriftTime * 0.55 + aSeed.w * 3.0));
  vec3 at = vec3(p.x, ground.x + uRise * (0.5 + aSeed.z), -p.y);
  vec4 mvPosition = viewMatrix * vec4(at, 1.0);
  float away = length(mvPosition.xyz);
  vAlpha = ground.y * gust * smoothstep(uReach, 0.6 * uReach, distance(p, uEyeAt.xy)) * smoothstep(uNear, 2.5 * uNear, away);
  vToSun = pow(max(dot(normalize(at - cameraPosition), uSunAt), 0.0), 6.0);
  vec2 size = uSize * (0.6 + 0.8 * aSeed.w);
  mvPosition.xy += position.xy * size;
  gl_Position = projectionMatrix * mvPosition;
  // La profondeur de sa face avant : le sol ne le coupe pas net.
  vec4 front = projectionMatrix * vec4(mvPosition.xy, mvPosition.z + 0.8 * size.y + 0.6, 1.0);
  if (mvPosition.z + 0.8 * size.y + 0.6 < -0.3) gl_Position.z = front.z / front.w * gl_Position.w;
  if (vAlpha < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  #include <fog_vertex>
}`,
      fragmentShader: `
varying vec2 vUv; varying float vAlpha; varying float vSeed; varying float vToSun;
uniform vec3 uColor; uniform float uAlpha; uniform float uDriftTime; uniform float uShine;
#include <common>
#include <fog_pars_fragment>
float driftHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + vSeed) * 43758.5453); }
float driftNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(driftHash(i), driftHash(i + vec2(1.0, 0.0)), f.x), mix(driftHash(i + vec2(0.0, 1.0)), driftHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float n = 0.6 * driftNoise(vUv * vec2(3.0, 1.4) + vec2(uDriftTime * 0.7, 0.0)) + 0.4 * driftNoise(vUv * vec2(8.0, 2.6) + vec2(uDriftTime * 1.3, 3.0));
  float edge = smoothstep(1.0, 0.2, length(vUv * vec2(1.0, 1.0)));
  float a = edge * smoothstep(0.25, 0.85, n) * vAlpha * uAlpha;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor * (1.0 + uShine * vToSun), a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`,
    });
    m.uniforms.uDriftTime = this.time;
    m.uniforms.uEyeAt = this.eye;
    this.object = new THREE.Mesh(g, m);
    this.object.frustumCulled = false;
    this.object.matrixAutoUpdate = false;
    this.object.renderOrder = 8;
    this.object.name = 'voiles';
  }

  update(eye: THREE.Vector3, _camera: THREE.PerspectiveCamera, seconds: number): void {
    this.time.value = seconds;
    this.eye.value.copy(eye);
  }

  dispose(): void {
    (this.object.material as THREE.Material).dispose();
  }
}
