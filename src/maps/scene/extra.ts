// Ce qu'une carte ajoute au sol commun sans y toucher : ses propres uniformes, pour ce que lit son GLSL (`glsl`, `areas`, `paint`).
import type * as THREE from 'three';
import type { GroundMaterial } from './groundMaterial.ts';

/** Donne ces uniformes aux programmes du sol ; le GLSL de la carte les déclare. */
export function withUniforms(ground: GroundMaterial, uniforms: Record<string, THREE.IUniform>): GroundMaterial {
  for (const m of [ground.material, ground.terrain, ground.fine, ground.tint]) {
    const before = m.onBeforeCompile;
    m.onBeforeCompile = (s, r) => {
      before.call(m, s, r);
      Object.assign(s.uniforms, uniforms);
    };
  }
  return ground;
}
