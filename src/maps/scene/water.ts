// De l'eau calme la nuit : un plan sombre, quelques rides qui avancent, et ce que montre le miroir de la carte (mirror.ts), à sa hauteur près.
import * as THREE from 'three';
import type { Layer } from './base.ts';
import type { AmbientUniforms } from './groundMaterial.ts';
import { noiseTexture } from './textures.ts';
import type { MirrorUniforms } from './urban.ts';

export interface WaterOptions {
  /** Les plans d'eau : des rectangles, à leur hauteur. */
  pools: readonly { x0: number; y0: number; x1: number; y1: number; z: number }[];
  ambient: AmbientUniforms;
  mirror: MirrorUniforms;
  deep: number;
  /** La brume de la carte. */
  fog: { color: number; density: number };
  waves?: number;
}

export function waterLayer(o: WaterOptions): Layer {
  const g = new THREE.BufferGeometry();
  const pos: number[] = [], idx: number[] = [];
  for (const p of o.pools) {
    const b = pos.length / 3;
    pos.push(p.x0, p.y0, p.z, p.x1, p.y0, p.z, p.x1, p.y1, p.z, p.x0, p.y1, p.z);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  const uniforms: Record<string, THREE.IUniform> = {
    ...o.ambient, ...o.mirror,
    uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uWaves: { value: o.waves ?? 1 },
    uDeep: { value: new THREE.Color().setHex(o.deep, THREE.SRGBColorSpace) },
    uFog: { value: new THREE.Vector4(...new THREE.Color().setHex(o.fog.color, THREE.SRGBColorSpace).toArray(), o.fog.density) },
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: 'varying vec3 vP; void main() { vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
uniform sampler2D uNoise;
uniform sampler2D uMirror;
uniform sampler2D uMirrorLong;
uniform mat4 uMirrorMatrix;
uniform float uMirrorOn;
uniform float uTime;
uniform float uWaves;
uniform vec3 uDeep;
uniform vec4 uFog;
uniform vec3 uSkyUp;
uniform vec3 uSkyRim;
varying vec3 vP;
vec2 slopeAt(vec2 p) {
  vec2 a = texture2D(uNoise, p / 9.0 + uTime * vec2(0.012, 0.007)).rg - 0.5;
  vec2 b = texture2D(uNoise, p / 3.7 - uTime * vec2(0.017, 0.011) + 0.4).gb - 0.5;
  vec2 c = texture2D(uNoise, p / 31.0 + uTime * vec2(-0.004, 0.005) + 0.7).rb - 0.5;
  return 0.10 * a + 0.07 * b + 0.06 * c;
}
void main() {
  vec3 eye = vec3(cameraPosition.x, -cameraPosition.z, cameraPosition.y);
  vec3 to = vP - eye;
  float dist = length(to);
  vec3 v = to / dist;
  // Au loin, des rides plus fines que le pixel : leur pente moyenne est nulle, leur étalement reste.
  float calm = exp(-dist / 90.0);
  vec2 sl = slopeAt(vP.xy) * uWaves * (0.25 + 0.75 * calm);
  vec3 n = normalize(vec3(-sl, 1.0));
  vec3 r = reflect(v, n);
  r.z = abs(r.z);
  float ndv = max(-dot(v, n), 0.02);
  float fres = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);
  vec3 seen = mix(uSkyRim * 0.45, uSkyUp * 0.6, smoothstep(0.0, 0.4, r.z));
  if (uMirrorOn > 0.5) {
    vec4 q = uMirrorMatrix * vec4(vP.x + r.x * 45.0, vP.z + r.z * 45.0, -(vP.y + r.y * 45.0), 1.0);
    vec2 uv = q.xy / q.w;
    float inside = q.w > 0.0 ? smoothstep(-0.06, 0.02, uv.x) * smoothstep(1.06, 0.98, uv.x) * smoothstep(-0.35, 0.0, uv.y) * smoothstep(1.3, 1.0, uv.y) : 0.0;
    vec4 a = 0.5 * texture2D(uMirror, uv) + 0.5 * texture2D(uMirrorLong, uv);
    seen = mix(seen, seen * (1.0 - a.a) + a.rgb, inside);
  }
  vec3 c = mix(uDeep * (0.6 + uSkyUp * 4.0), seen, fres);
  float f = dist * uFog.w;
  gl_FragColor = vec4(mix(uFog.rgb, c, exp(-f * f)), 1.0);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 6;
  mesh.name = 'eau';
  return {
    object: mesh,
    update: (_eye, _camera, seconds) => {
      uniforms.uTime.value = seconds;
    },
    dispose: () => m.dispose(),
  };
}
