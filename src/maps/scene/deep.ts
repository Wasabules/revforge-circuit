// Le lointain. Le jeu coupe à 4,5 km et pose son ciel à une profondeur qui vaut, selon la caméra, de 2,9 à 3,8 km : un pays ou une mer qui va
// plus loin serait mangé par le ciel, et pas au même endroit d'une caméra à l'autre. Au-delà de `FROM`, la profondeur se resserre donc devant celle
// du ciel, dans le même ordre. En deçà, rien ne change. Ce qui se dessine plus loin que `FROM` doit passer par ici.
import type * as THREE from 'three';

/** D'où la profondeur se resserre (m). */
export const FROM = 2700;

/** Du GLSL de sommet, après que `gl_Position` est posée. */
export const DEEP = /* glsl */ `
if (gl_Position.w > ${FROM.toFixed(1)}) {
  float deepFrom = -projectionMatrix[2][2] + projectionMatrix[3][2] / ${FROM.toFixed(1)};
  gl_Position.z = gl_Position.w * mix(deepFrom, max(deepFrom, 0.9999894), 1.0 - ${FROM.toFixed(1)} / gl_Position.w);
}`;

/** Ajoute la profondeur du lointain à une matière de three. `key` : propre à ce qu'elle change d'autre. */
export function deepen<M extends THREE.Material>(m: M, key: string, also?: (s: THREE.WebGLProgramParametersWithUniforms) => void): M {
  const before = m.onBeforeCompile, named = m.customProgramCacheKey;
  m.onBeforeCompile = (s, r) => {
    before.call(m, s, r);
    also?.(s);
    s.vertexShader = s.vertexShader.replace('#include <fog_vertex>', `#include <fog_vertex>\n${DEEP}`);
  };
  m.customProgramCacheKey = () => `${named.call(m)}-deep-${key}`;
  return m;
}
