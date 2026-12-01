// La neige sur les arbres d'une plantation : les mêmes arbres (plants.ts), dont chaque matière blanchit ce qui regarde le ciel et le bout des rameaux.
// Rien ne change pour les autres cartes : ce sont les matières de cette plantation-là, sous un autre nom de programme.
import * as THREE from 'three';
import { SPECIES, type Species } from './foliage.ts';
import type { PlantLayer } from './plants.ts';

export interface SnowOnTrees {
  /** La neige (sRVB), et ce qu'elle couvre (0 à 1). */
  color: number;
  amount: number;
  /** Le grain de la neige sur les rameaux, de près. */
  grain: boolean;
}

const HEAD = /* glsl */ `
uniform vec3 uSnowTone;
uniform float uSnow;
float snowHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float snowNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(snowHash(i), snowHash(i + vec2(1.0, 0.0)), f.x), mix(snowHash(i + vec2(0.0, 1.0)), snowHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/**
 * Les rameaux : la neige tient sur le dessus, plus au bout qu'au tronc, et sur les aiguilles claires (le dehors) plus que dans les creux ; dessous, on
 * voit le vert. Au loin, la moyenne de la texture donne la moyenne de neige : rien ne saute d'une finesse à l'autre.
 */
const near = (grain: boolean): string => /* glsl */ `
{
  // La case de l'atlas (quatre par quatre) : l'écorce ne prend qu'un peu de neige.
  vec2 cell = floor(vMapUv * 4.0);
  float bark = step(abs(cell.x + 4.0 * cell.y - 7.5), 0.6);
  vec3 raw = texture2D(map, vMapUv).rgb;
  float lit = smoothstep(0.045, 0.125, dot(raw, vec3(0.25, 0.65, 0.1)));
  float clump = 0.5;
${grain ? `  // De près, le bruit éclaircit autant qu'il creuse : la part de neige reste celle d'un peu plus loin.
  float fine = smoothstep(0.03, 0.008, fwidth(vMapUv.x) + fwidth(vMapUv.y));
  if (fine > 0.0) clump = mix(0.5, 0.12 + 0.6 * snowNoise(vMapUv * 90.0) + 0.4 * snowNoise(vMapUv * 210.0 + 7.0), fine);` : ''}
  float s = smoothstep(0.48, 0.92, 0.44 * vShade.r + 0.42 * lit + 0.44 * clump) * (gl_FrontFacing ? 1.0 : 0.55);
  s = min(s * uSnow, 1.0) * mix(1.0, 0.1, bark);
  diffuseColor.rgb = mix(diffuseColor.rgb, uSnowTone * (0.45 + 0.4 * vShade.r + 0.15 * lit), s);
}
`;
/** L'image de loin : le même arbre, vu de côté ; ce qui y est clair est le dehors des rameaux. */
const FAR = /* glsl */ `
{
  float lum = dot(texture2D(map, vMapUv).rgb, vec3(0.25, 0.65, 0.1));
  float out_ = smoothstep(0.012, 0.1, lum);
  diffuseColor.rgb = mix(diffuseColor.rgb, uSnowTone * (0.52 + 0.34 * out_), min(0.9 * out_ * uSnow, 1.0));
}
`;

/**
 * Les conifères d'une plantation gardent leur ramure entière à mi-distance. Le conifère moyen a moitié moins d'étages, posés presque à plat : de loin, des
 * disques minces sur un mât, qu'un fond sombre cache et que la neige, avec le ciel derrière, montre. L'image de loin est peinte sur l'arbre fin : les
 * trois finesses ont alors la même silhouette, et plus rien à rattraper de leurs couleurs.
 */
export function fullConifers(layer: PlantLayer): PlantLayer {
  const of = (name: string): THREE.Mesh | undefined => layer.object.children.find((m) => m.name === name) as THREE.Mesh | undefined;
  const { groups, slots } = layer as unknown as { groups: { species: Species }[]; slots: { match: [number, number, number] }[] };
  groups.forEach(({ species }, k) => {
    const fine = of(`arbre_${species}_0`), middle = of(`arbre_${species}_1`);
    if (!SPECIES[species].conifer || !fine || !middle) return;
    middle.geometry = fine.geometry;
    slots[k].match = [1, 1, 1];
  });
  return layer;
}

export function snowOnPlants(layer: PlantLayer, o: SnowOnTrees): PlantLayer {
  const uniforms = { uSnowTone: { value: new THREE.Color().setHex(o.color, THREE.SRGBColorSpace) }, uSnow: { value: o.amount } };
  const done = new Set<THREE.Material>();
  layer.object.traverse((m) => {
    if (!(m instanceof THREE.Mesh)) return;
    const material = m.material as THREE.MeshLambertMaterial;
    if (done.has(material)) return;
    done.add(material);
    const far = m.name === 'arbres_loin';
    const before = material.onBeforeCompile, key = material.customProgramCacheKey;
    material.onBeforeCompile = (s, r) => {
      before.call(material, s, r);
      Object.assign(s.uniforms, uniforms);
      s.fragmentShader = s.fragmentShader
        .replace('void main() {', `${HEAD}\nvoid main() {`)
        .replace('#include <alphatest_fragment>', `#include <alphatest_fragment>${far ? FAR : near(o.grain)}`);
    };
    material.customProgramCacheKey = () => `${key.call(material)}-neige${o.grain ? '-grain' : ''}`;
  });
  return layer;
}
