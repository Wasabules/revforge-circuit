// La matière du sol, une seule pour le terrain et les routes : chaque sommet dit de quoi il est fait, et le dessin (granulats, brins, cailloux,
// gomme, peinture, vibreurs) se calcule au point regardé, dans les mêmes coordonnées que la physique. Les lignes peintes et les vibreurs
// sont filtrés à la taille du pixel : ils pâlissent au loin au lieu de scintiller.
import * as THREE from 'three';
import type { Look } from '../kit/road.ts';
import { detailTexture, noiseTexture } from './textures.ts';

/** Ce que le contre-jour ajoute à l'herbe (GLSL), au sol comme dans les touffes : un vert qui a traversé les brins. */
export const GLOW = 'vec3(0.26, 0.31, 0.14)';

/** L'ordre des poids d'un sommet. */
export const LOOKS = ['asphalt', 'concrete', 'gravel', 'dirt', 'grass', 'meadow', 'rock', 'kerb'] as const;
export const lookIndex = (l: Look): number => (l === 'smooth' ? 1 : l === 'paint' ? 0 : LOOKS.indexOf(l as (typeof LOOKS)[number]));

/** Deux teintes par matière (sRVB), entre lesquelles le sol varie par taches, et sa rugosité. */
export type Palette = Record<(typeof LOOKS)[number], readonly [number, number, number]>;

/** L'ambiance du ciel, sans carte d'environnement : deux teintes, selon ce que la normale regarde. */
export interface AmbientUniforms {
  uSkyUp: { value: THREE.Color };
  uSkyDown: { value: THREE.Color };
  uSkyRim: { value: THREE.Color };
}
export const SKY_AMBIENT = `{
  vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  reflectedLight.indirectDiffuse += mix(uSkyDown, uSkyUp, dot(normal, upV) * 0.5 + 0.5) * diffuseColor.rgb;
}`;

export interface GroundStyle {
  ambient: AmbientUniforms;
  palette: Palette;
  /** Du GLSL : `float paint(float s, float d, float e)`, la part de peinture blanche ; et `vec3 paintColor(...)` s'il faut une autre couleur. */
  paint?: string;
  /** Du GLSL hors de la boucle : des fonctions de plus (avant `paint`). */
  glsl?: string;
  /** Du GLSL exécuté sur les poids : il lit `gp` (le point au sol) et change `wMat[8]`, `s`, `d`, `e`, `line`, `wet` (0 à 1), `rubber` (0 à 1). */
  areas?: string;
  /** Les deux couleurs d'un vibreur (sRVB). */
  kerb?: readonly [number, number];
  /** La longueur d'un pavé de couleur du vibreur (m). */
  kerbStep?: number;
  /** Des bandes de tonte le long de la route. */
  mow?: number;
  /** L'ombre cuite du décor : 1 au soleil. */
  shade?: THREE.Texture | null;
  shadeBox?: { x0: number; y0: number; x1: number; y1: number };
  /** Une couleur propre à l'enrobé usé (0 : neuf, 1 : vieux, fissuré, rapiécé). */
  wear?: number;
  /** Un sol humide : rugosité baissée par taches. */
  damp?: number;
}

const linear = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

export interface GroundMaterial {
  /** Les rubans. */
  material: THREE.MeshLambertMaterial;
  /** Le terrain : la même, reculée en profondeur au loin, pour que ses grandes mailles ne passent jamais devant une route. */
  terrain: THREE.MeshLambertMaterial;
  /** Les bandes fines posées sur le terrain : elles passent devant lui. */
  fine: THREE.MeshLambertMaterial;
  /** La couleur seule de ce qui porte l'herbe, vue de haut : la racine carrée de l'albédo, et la part d'herbe (groundTint.ts). */
  tint: THREE.MeshLambertMaterial;
  /** L'ombre cuite, pour ce qui y pousse. */
  shade: { uShade: THREE.IUniform; uShadeBox: THREE.IUniform };
  dispose(): void;
}

/** Une matière : son dessin, mêlé aux autres. Écrit une fois par matière, l'indice en constante : le compilateur n'en garde que la sienne. */
const LAYER_GLSL = /* glsl */ `
    int l = i == 0 ? 0 : i == 1 ? 1 : i == 2 ? 2 : i == 3 ? 3 : i <= 5 ? 4 : i == 6 ? 5 : 1;
    vec4 t = i == 6 ? layerAt(l, rock * 0.42, rock * 0.171 + 0.3, 0.5) : layerAt(l, i == 5 ? uv2 : uv, i == 5 ? uv : uv2, blend);
    float mixTone, gain;
    vec3 c;
    float r = uRough[i];
    float bump = 1.0;
    if (i == 0) {
      // L'enrobé : les granulats, les bandes de pose, l'usure en long, la gomme.
      float near = e < 30.0 ? 1.0 : 0.0;
      float streak = texture2D(uNoise, vec2(s / 171.0 + 0.1, d / 23.0)).a * 0.6 + n1.r * 0.4;
      float fine = texture2D(uNoise, vec2(s / 13.0, d / 1.9)).a;
      mixTone = clamp(0.5 + 0.9 * (n2.r - 0.5) + 0.5 * (n1.r - 0.5) + near * 0.5 * (streak - 0.5), 0.0, 1.0);
      gain = 0.5 + t.r;
      c = mix(uTone[0], uTone[1], mixTone) * gain;
      float gum = near * vExtra.x * exp(-pow((d - line) / 1.75, 2.0)) * (0.55 + 0.75 * fine);
      float marks = near * vExtra.x * smoothstep(0.5, 0.72, fine) * exp(-pow((abs(d - line) - 0.8) / 0.34, 2.0));
      gum = clamp(gum * 0.75 + marks * 0.6 + rubber * (0.4 + 0.8 * fine), 0.0, 0.92);
      c *= 1.0 - 0.66 * gum;
      r -= 0.16 * gum;
      // Le joint de pose au milieu, et des reprises.
      float seam = near * bar(d + 0.05 * (n1.b - 0.5), 0.012);
      c *= 1.0 - 0.35 * seam;
      if (uWear > 0.0 && texel < 0.045) {
        float crackN = texture2D(uNoise, gp / 3.1).b - texture2D(uNoise, gp / 5.3 + 0.5).g;
        float crack = uWear * near * smoothstep(0.55, 0.85, n2.b + 0.35 * uWear) * clamp(1.0 - abs(crackN) * 34.0, 0.0, 1.0) * smoothstep(0.045, 0.01, texel);
        c *= 1.0 - 0.55 * crack;
      }
      float patchN = smoothstep(0.66, 0.68, texture2D(uNoise, vec2(s / 190.0, floor(d / 3.2 + 0.5) * 0.37)).g);
      c *= 1.0 - 0.22 * uWear * near * patchN;
      float damp = uDamp * smoothstep(0.5, 0.75, n2.g + 0.25 * (n1.r - 0.5));
      c *= 1.0 - 0.38 * damp;
      r = mix(r, 0.28, damp);
      float p = near > 0.0 ? paint(s, d, e) : 0.0;
      p *= 0.94 - 0.35 * smoothstep(0.5, 0.85, fine * 0.6 + t.g * 0.6);
      c = mix(c, paintTone(s, d, e) * (0.8 + 0.4 * t.r), clamp(p, 0.0, 1.0));
      r = mix(r, 0.6, p * 0.6);
      // Les bandes rugueuses : des barres de résine au pas de la physique.
      if (vExtra.z > 0.02 && e < -0.3) {
        float bars = dash(s / 0.305, 0.36) * vExtra.z;
        c = mix(c, vec3(0.72, 0.70, 0.62) * (0.7 + 0.5 * t.r), bars * 0.62);
      }
      bump = 0.55;
    } else if (i == 7) {
      float stripe = dash(s / (2.0 * uKerbStep), 0.5);
      float worn = smoothstep(0.35, 0.9, n1.b * 0.5 + texture2D(uNoise, vec2(s / 9.0, d / 1.2)).a * 0.6);
      c = mix(uKerbB, uKerbA, stripe) * (0.72 + 0.5 * t.r);
      c = mix(c, uTone[14] * (0.5 + t.r), 0.38 * worn);
      c *= 1.0 - 0.45 * vExtra.x * smoothstep(0.35, 0.8, texture2D(uNoise, vec2(s / 11.0, d / 1.6)).a);
      bump = 0.4;
    } else if (i == 1) {
      mixTone = clamp(0.5 + 1.1 * (n2.r - 0.5) + 0.5 * (n1.g - 0.5), 0.0, 1.0);
      c = mix(uTone[2], uTone[3], mixTone) * (0.5 + t.r);
      float damp = uDamp * smoothstep(0.5, 0.75, n2.g + 0.25 * (n1.r - 0.5));
      c *= 1.0 - 0.3 * damp;
      r = mix(r, 0.25, damp);
      c *= 1.0 - 0.6 * clamp(rubber, 0.0, 1.0);
      float p = e < 30.0 ? paint(s, d, e) : 0.0;
      c = mix(c, paintTone(s, d, e) * (0.8 + 0.4 * t.r), clamp(p * 0.92, 0.0, 1.0));
      bump = 0.5;
    } else if (i == 4 || i == 5) {
      float dry = i == 4 ? 0.5 + 1.2 * (n2.r - 0.5) + 0.7 * (n3.r - 0.5) + 0.35 * (n1.r - 0.5) : 0.5 + 1.0 * (n3.g - 0.5) + 1.1 * (n2.g - 0.5) + 0.6 * (n1.g - 0.5);
      mixTone = clamp(dry, 0.0, 1.0);
      // La nappe des touffes : claire en haut, sombre entre elles, son relief au soleil. De moyenne nulle : au loin, il n'en reste que la teinte.
      c = mix(uTone[2 * i], uTone[2 * i + 1], clamp(mixTone + 0.7 * clump, 0.0, 1.0)) * (0.95 + 1.5 * (t.r - 0.451));
      c *= 1.0 + (i == 4 ? 0.7 : 0.8) * (clump + 0.7 * lee);
      if (i == 4 && uMow > 0.0 && e < 15.0) {
        float band = dash((e - 1.2) / 4.4 + 0.12 * (n1.r - 0.5), 0.5);
        c *= 1.0 + uMow * (band - 0.5) * smoothstep(15.0, 9.0, e);
      }
      bump = 0.8;
    } else if (i == 6) {
      mixTone = clamp(0.5 + 0.9 * (n2.g - 0.5) + 0.5 * (n1.r - 0.5), 0.0, 1.0);
      float strata = texture2D(uNoise, vec2(vGround.z / 5.0 + 0.6 * n2.r, 0.3)).g;
      c = mix(uTone[12], uTone[13], mixTone) * (0.35 + 1.1 * t.r + 0.35 * (strata - 0.5));
      bump = 1.3;
    } else {
      mixTone = clamp(0.5 + 0.9 * (n2.r - 0.5) + 0.7 * (n1.g - 0.5), 0.0, 1.0);
      c = mix(uTone[2 * i], uTone[2 * i + 1], mixTone) * (0.5 + t.r);
      if (i == 2 && vRoad.z < 1.0) {
        // Une piste : deux traces tassées, plus sombres et plus lisses, le gravier rejeté au milieu et aux bords.
        float tr = exp(-pow((abs(d) - 0.78) / 0.34, 2.0));
        float loose = texture2D(uNoise, vec2(s / 37.0, d / 2.6)).a;
        c *= mix(1.06 + 0.16 * (loose - 0.5), 0.72, tr * (0.7 + 0.5 * (loose - 0.3)));
        bump = mix(1.0, 0.45, tr);
      }
    }
    // À la lisière de deux matières, la plus haute passe devant.
    float k = w * (0.25 + t.g);
    k = w >= 0.995 ? 1.0 : k * k * k;
    sum += k * c;
    rSum += k * r;
    vec2 sl = (t.ba - 0.5) * 2.0;
    slope += k * bump * sl;
    total += k;
    if (i == 4 || i == 5) sward += k;
`;

const DEFAULT_PAINT = /* glsl */ `
float paint(float s, float d, float e) { return bar(e + 0.35, 0.07); }
vec3 paintTone(float s, float d, float e) { return vec3(0.80, 0.80, 0.78); }
`;

export function groundMaterial(style: GroundStyle): GroundMaterial {
  const tones: THREE.Color[] = [], rough = new Float32Array(8);
  LOOKS.forEach((l, i) => {
    tones.push(linear(style.palette[l][0]), linear(style.palette[l][1]));
    rough[i] = style.palette[l][2];
  });
  const box = style.shadeBox ?? { x0: 0, y0: 0, x1: 1, y1: 1 };
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  const uniforms: Record<string, THREE.IUniform> = {
    uDetail: { value: detailTexture() },
    uNoise: { value: noiseTexture() },
    uTone: { value: tones },
    uRough: { value: rough },
    uKerbA: { value: linear(style.kerb?.[0] ?? 0xb3322a) },
    uKerbB: { value: linear(style.kerb?.[1] ?? 0xe6e4dc) },
    uKerbStep: { value: style.kerbStep ?? 1.4 },
    uMow: { value: style.mow ?? 0 },
    uWear: { value: style.wear ?? 0.2 },
    uDamp: { value: style.damp ?? 0 },
    uShade: { value: style.shade ?? white },
    uShadeBox: { value: new THREE.Vector4(box.x0, box.y0, 1 / (box.x1 - box.x0), 1 / (box.y1 - box.y0)) },
    ...style.ambient,
  };
  const make = (push: number, tint = false): THREE.MeshLambertMaterial => {
  const m = new THREE.MeshLambertMaterial();
  if (tint) m.defines = { GROUND_TINT: 1 };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms, { uPush: { value: push } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 aMatA;
attribute vec4 aMatB;
attribute vec4 aRoad;
attribute vec4 aExtra;
uniform float uPush;
varying vec3 vGround;
varying vec4 vMatA;
varying vec4 vMatB;
varying vec4 vRoad;
varying vec4 vExtra;
varying vec3 vEx;
varying vec3 vEy;
varying vec3 vUp;`)
      .replace('#include <project_vertex>', `#include <project_vertex>
if (uPush > 0.0) {
  // Le long du regard : le point ne bouge pas à l'écran, seule sa profondeur recule.
  float far = length(mvPosition.xyz);
  gl_Position = projectionMatrix * vec4(mvPosition.xyz * (1.0 + uPush * smoothstep(40.0, 500.0, far) + aExtra.z * 1.1 / max(far, 2.0)), 1.0);
}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vGround = position;
vMatA = aMatA;
vMatB = aMatB;
vRoad = aRoad;
vExtra = aExtra;
vEx = normalMatrix * vec3(1.0, 0.0, 0.0);
vEy = normalMatrix * vec3(0.0, 1.0, 0.0);
vUp = normal;`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uDetail;
uniform sampler2D uNoise;
uniform vec3 uTone[16];
uniform float uRough[8];
uniform vec3 uKerbA;
uniform vec3 uKerbB;
uniform float uKerbStep;
uniform float uMow;
uniform float uWear;
uniform float uDamp;
uniform sampler2D uShade;
uniform vec4 uShadeBox;
uniform vec3 uSkyUp;
uniform vec3 uSkyDown;
uniform vec3 uSkyRim;
varying vec3 vGround;
varying vec4 vMatA;
varying vec4 vMatB;
varying vec4 vRoad;
varying vec4 vExtra;
varying vec3 vEx;
varying vec3 vEy;
varying vec3 vUp;
float gRough;
float gSward;
vec2 gSlope;
/** Une barre de demi-largeur h autour de x = 0, filtrée : elle garde son énergie quand elle passe sous le pixel. */
float bar(float x, float h) {
  float w = max(fwidth(x), 1e-5);
  return clamp((h - abs(x)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w);
}
/** Un créneau de période 1 et de part pleine k, filtré. */
float dash(float x, float k) {
  float w = max(fwidth(x), 1e-5);
  if (w > 0.8) return k;
  float f = fract(x);
  float a = clamp(f / w + 0.5, 0.0, 1.0) - clamp((f - k) / w + 0.5, 0.0, 1.0) + clamp((f - 1.0) / w + 0.5, 0.0, 1.0);
  return mix(a, k, smoothstep(0.4, 0.8, w));
}
float inside(float x, float a, float b) {
  float w = max(fwidth(x), 1e-5);
  return clamp((x - a) / w + 0.5, 0.0, 1.0) * clamp((b - x) / w + 0.5, 0.0, 1.0);
}
${style.glsl ?? ''}
${style.paint ?? DEFAULT_PAINT}
vec4 layerAt(int l, vec2 uv, vec2 uv2, float blend) {
  vec4 a = texture(uDetail, vec3(uv, float(l)));
  // La même matière, tournée et à une autre échelle : les répétitions ne s'alignent plus. Au loin, une lecture suffit.
  if (blend <= 0.0) return a;
  return mix(a, texture(uDetail, vec3(uv2, float(l))), blend);
}`)
      .replace('#include <map_fragment>', `
{
  vec2 gp = vGround.xy;
  vec2 gx = dFdx(gp), gy = dFdy(gp);
  vec4 n1 = texture2D(uNoise, gp / 19.0), n2 = texture2D(uNoise, gp / 83.0 + 0.21), n3 = texture2D(uNoise, gp / 471.0 + 0.4);
  float texel = max(length(gx), length(gy));
  float blend = texel > 0.12 ? 0.0 : max(0.001, smoothstep(0.38, 0.62, n1.g * 0.6 + n2.b * 0.4));
  // Une seule échelle pour toutes les matières : leurs lisières n'ont pas de couture.
  vec2 uv = gp / 2.4;
  const mat2 R = mat2(0.8, 0.6, -0.6, 0.8);
  vec2 uv2 = R * gp / 4.4 + 0.37;
  // La roche : projetée sur le plan le plus proche de la pente.
  vec3 an = abs(vUp);
  vec2 rock = (an.z > 0.8 * max(an.x, an.y) ? gp : an.x > an.y ? vGround.yz : vGround.xz) * 0.42;
  float wMat[8];
  wMat[0] = vMatA.x; wMat[1] = vMatA.y; wMat[2] = vMatA.z; wMat[3] = vMatA.w;
  wMat[4] = vMatB.x; wMat[5] = vMatB.y; wMat[6] = vMatB.z; wMat[7] = vMatB.w;
  float s = vRoad.x, d = vRoad.y, e = vRoad.z, line = vRoad.w, wet = 0.0, rubber = 0.0;
  ${style.areas ?? ''}
#ifdef GROUND_TINT
  // L'herbe seule : la couleur de ce qui la borde ne déborde pas sur les touffes ; sa part, aussi franche qu'à l'écran.
  float lush = wMat[4] + wMat[5], bare = wMat[0] + wMat[1] + wMat[2] + wMat[3] + wMat[6] + wMat[7];
  lush = lush * lush * lush / max(lush * lush * lush + bare * bare * bare, 1e-6);
  for (int i = 0; i < 8; i++) if (i != 4 && i != 5) wMat[i] = 0.0;
  if (wMat[4] + wMat[5] < 0.1) wMat[4] = 1.0;
#endif
  float clump = 0.0, lee = 0.0;
  if (wMat[4] + wMat[5] >= 0.04) {
    vec2 cu = R * gp / 5.9 + 0.13;
    float tuft = texture2D(uNoise, cu).b;
    // De tout près, ce sont les brins qui se voient : la nappe s'efface.
    // Sur un talus, vue d'en haut, elle s'étire en traînées : elle y pâlit.
    float seen = mix(0.35, 1.0, smoothstep(0.006, 0.05, texel)) * mix(0.35, 1.0, smoothstep(0.7, 0.95, normalize(vUp).z));
    clump = seen * (0.62 * tuft + 0.38 * texture2D(uNoise, gp / 14.3 + 0.6).g - 0.5);
#if NUM_DIR_LIGHTS > 0
    // Le côté d'une touffe qui regarde le soleil est clair, l'autre sombre : d'autant plus que le soleil est bas.
    vec3 sun = directionalLights[0].direction;
    vec2 across = vec2(dot(sun, normalize(vEx)), dot(sun, normalize(vEy)));
    lee = seen * (tuft - texture2D(uNoise, cu + R * across * (0.2 / 5.9)).b);
#endif
  }
  vec3 sum = vec3(0.0);
  float total = 0.0, rSum = 0.0, sward = 0.0;
  vec2 slope = vec2(0.0);
${[0, 1, 2, 3, 4, 5, 6, 7].map((k) => `{ const int i = ${k}; float w = wMat[${k}]; if (w >= 0.04) {\n${LAYER_GLSL}\n} }`).join('\n')}
  total = max(total, 1e-5);
  sum *= 1.0 - 0.42 * wet;
  rSum = mix(rSum, 0.16 * total, wet);
  slope *= 1.0 - 0.75 * wet;
#ifdef GROUND_TINT
  gl_FragColor = vec4(sqrt(clamp(sum / total * vExtra.y, 0.0, 1.0)), lush);
  return;
#endif
  gSward = sward / total;
  diffuseColor.rgb *= sum / total * vExtra.y;
  gRough = rSum / total;
  gSlope = slope / total;
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = normalize(normal + normalize(vEx) * gSlope.x + normalize(vEy) * gSlope.y);`)
      .replace('#include <lights_fragment_maps>', SKY_AMBIENT)
      .replace('#include <envmap_fragment>', '')
      .replace('#include <aomap_fragment>', `{
  vec2 su = (vGround.xy - uShadeBox.xy) * uShadeBox.zw;
  float baked = texture2D(uShade, su).r;
  // Là où aucune carte d'ombre n'est lue (trop loin, ou sans ombres), l'ombre cuite.
  float far = 1.0;
#ifdef SUN_CASCADES
  far = gSunOut;
#endif
  float occ = mix(1.0, 0.55 + 0.45 * baked, 0.85) * vExtra.y;
#if NUM_DIR_LIGHTS > 0
  // Le soleil dans le grain de l'enrobé, et le ciel à l'horizon dessus : un reflet rasant, pas de carte d'environnement.
  vec3 V = normalize(vViewPosition), L = directionalLights[0].direction;
  vec3 H = normalize(V + L);
  float ndl = max(dot(normal, L), 0.0), ndv = max(dot(normal, V), 0.02), ndh = max(dot(normal, H), 0.0), vdh = max(dot(V, H), 0.0);
  vec3 full = ndl * directionalLights[0].color * diffuseColor.rgb * RECIPROCAL_PI;
  float lit = clamp(dot(reflectedLight.directDiffuse, vec3(1.0)) / max(dot(full, vec3(1.0)), 1e-4), 0.0, 1.0) * mix(1.0, baked, far);
  float a2 = max(gRough * gRough, 0.02);
  a2 *= a2;
  float dd = ndh * ndh * (a2 - 1.0) + 1.0;
  float spec = a2 / (PI * dd * dd) * (0.04 + 0.96 * pow(1.0 - vdh, 5.0)) * 0.25 / max(ndl + ndv * 0.5, 0.15);
  reflectedLight.directDiffuse *= mix(1.0, baked, far);
  // L'herbe à contre-jour : la lumière traverse les brins, comme dans les touffes (grass.ts).
  float through = clamp(0.5 - 0.5 * dot(V, L), 0.0, 1.0);
  reflectedLight.directDiffuse += gSward * ${GLOW} * through * through * through * lit * directionalLights[0].color * diffuseColor.rgb * RECIPROCAL_PI;
  reflectedLight.directDiffuse += spec * ndl * lit * directionalLights[0].color;
  float fres = (0.02 + 0.98 * pow(1.0 - ndv, 5.0)) * (1.0 - gRough) * (1.0 - gRough) * 1.1;
  reflectedLight.indirectDiffuse += uSkyRim * fres;
#endif
  reflectedLight.indirectDiffuse *= occ;
}`);
  };
  m.customProgramCacheKey = () => `revforge-ground-${style.paint ?? ''}${style.glsl ?? ''}${style.areas ?? ''}`;
  return m;
  };
  const material = make(0), terrain = make(0.006), tint = make(0, true), fine = Object.assign(make(0), { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 });
  const dispose = (): void => {
    for (const m of [material, terrain, fine, tint]) m.dispose();
    style.shade?.dispose();
    white.dispose();
  };
  return { material, terrain, fine, tint, shade: { uShade: uniforms.uShade, uShadeBox: uniforms.uShadeBox }, dispose };
}
