// Les matériaux, partagés par toutes les voitures : une peinture vernie à paillettes, un matériau « universel » dont chaque sommet porte la
// matière (couleur, rugosité, métal, ombre propre, voyant), et des verres. Sans DOM ni texture chargée.
import * as THREE from 'three';
import { GLOWS } from './kit/soup.ts';

/** Le matériau universel : il lit `color` et `surf` (rugosité, métal, ombre propre, voyant) à chaque sommet. `glow` : l'intensité des voyants. */
export function universalMaterial(glow: { value: Float32Array }, o: { transparent?: boolean; opacity?: number; side?: THREE.Side } = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1, side: o.side ?? THREE.FrontSide, transparent: o.transparent ?? false, opacity: o.opacity ?? 1 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uGlow = glow;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 surf;\nvarying vec4 vSurf;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSurf = surf;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vSurf;\nuniform float uGlow[${GLOWS}];`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\nint glowIndex = int(vSurf.w * 255.0 + 0.5);\nif (glowIndex == 8) totalEmissiveRadiance += vec3(1.6, 0.22, 0.03) * uGlow[8] * uGlow[8];\nelse if (glowIndex > 0) totalEmissiveRadiance += vColor.rgb * uGlow[glowIndex];`)
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= vSurf.z;\nreflectedLight.indirectSpecular *= vSurf.z;\nreflectedLight.directDiffuse *= mix(1.0, vSurf.z, 0.7);\nreflectedLight.directSpecular *= mix(1.0, vSurf.z, 0.7);`);
  };
  m.customProgramCacheKey = () => 'revforge-universal';
  return m;
}

export interface PaintSpec {
  name: string;
  color: number;
  /** Métallisé (0 : uni) et nacre. */
  metal: number;
  flake: number;
  /** La seconde teinte ; absente : celle de la caisse. */
  accent?: number;
}

/** La peinture : une base, des paillettes (une normale bruitée, fixe sur la voiture) et un vernis. */
export function paintMaterial(color: number, metal: number, flake: number): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color, metalness: metal * 0.85, roughness: metal > 0.1 ? 0.42 : 0.5, clearcoat: 1, clearcoatRoughness: 0.035, envMapIntensity: 1 });
  const uFlake = { value: flake };
  m.userData.uFlake = uFlake;
  m.onBeforeCompile = (s) => {
    s.uniforms.uFlake = uFlake;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFlakeP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFlakeP = position;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vFlakeP;
uniform float uFlake;
vec3 flakeHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (uFlake > 0.0) {
  // Les paillettes se fondent quand elles deviennent plus petites que le pixel.
  vec3 fw = fwidth(vFlakeP);
  float px = max(max(fw.x, fw.y), fw.z);
  float keep = clamp(1.0 - px / 0.0016, 0.0, 1.0);
  vec3 h = flakeHash(floor(vFlakeP / 0.0011));
  normal = normalize(normal + h * uFlake * 0.14 * keep);
}`);
  };
  m.customProgramCacheKey = () => 'revforge-paint';
  return m;
}

export function glassMaterial(): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ color: 0x0a1210, metalness: 0, roughness: 0.02, transparent: true, opacity: 0.42, envMapIntensity: 1.15, specularIntensity: 1, ior: 1.52, side: THREE.DoubleSide, depthWrite: false });
}
/** La glace d'une optique : teinte et opacité à chaque sommet (`surf.y`). */
export function lensMaterial(): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, vertexColors: true, metalness: 0, roughness: 0.03, transparent: true, opacity: 1, envMapIntensity: 1.1, ior: 1.5, depthWrite: false });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 surf;\nvarying float vOpacity;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvOpacity = surf.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vOpacity;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vOpacity;');
  };
  m.customProgramCacheKey = () => 'revforge-lens';
  return m;
}
/** Le flou d'une roue qui tourne vite : un disque dont l'opacité suit sa roue (`surf.w`). */
export function blurMaterial(amount: { value: THREE.Vector4 }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.75, transparent: true, depthWrite: false });
  m.onBeforeCompile = (s) => {
    s.uniforms.uBlur = amount;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 surf;\nuniform vec4 uBlur;\nvarying float vBlur;').replace('#include <begin_vertex>', '#include <begin_vertex>\nint wheelIndex = int(surf.w * 255.0 + 0.5);\nvBlur = uBlur[wheelIndex];');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vBlur;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 0.55;\ndiffuseColor.a *= 0.8 * vBlur;');
  };
  m.customProgramCacheKey = () => 'revforge-blur';
  return m;
}
