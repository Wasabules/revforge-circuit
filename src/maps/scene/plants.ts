// Les arbres d'une carte : semés une fois pour toutes par la carte, rangés à chaque image par finesse (de près, la ramure ; plus loin, moins de
// panneaux ; au loin, une image tournée vers l'œil), qui se fondent l'une dans l'autre (fade.ts). Un appel de dessin par essence et par finesse.
// Leur ombre est à part : des listes propres à chaque cascade, que le regard ne change pas.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Layer } from './base.ts';
import { lightAxes, toLight, touches, type CascadeSize, type LightAxes, type Spot } from './cascades.ts';
import { DITHER, GROWN, KEPT, band, relay } from './fade.ts';
import { SKY_AMBIENT, type AmbientUniforms } from './groundMaterial.ts';
import { IMPOSTOR_FILL, SPECIES, buildPlant, foliageAtlas, impostors, type ImpostorAtlas, type Species } from './foliage.ts';
import type { ShadowSource } from './sunShadows.ts';

/** Un arbre : où, quelle essence, sa taille (1 : celle de l'essence), son cap, sa teinte. */
export interface Plant {
  x: number;
  y: number;
  z: number;
  species: Species;
  scale: number;
  yaw: number;
  tint: number;
}

export interface PlantOptions {
  /** Jusqu'où la ramure fine, puis la moyenne, puis l'image (m). */
  near: number;
  middle: number;
  far: number;
  /** Le soleil (repère de la carte), pour la lumière à travers les feuilles. */
  sun: V3;
  sunColor: number;
  translucency?: number;
  ambient: AmbientUniforms;
  wind?: number;
  /** Teinte d'ensemble par essence. */
  tints?: Partial<Record<Species, number>>;
}

const WIND = /* glsl */ `
#ifdef USE_INSTANCING
  vec3 root = instanceMatrix[3].xyz;
#else
  vec3 root = vec3(0.0);
#endif
  float gust = sin(uTime * 1.1 + root.x * 0.06 + root.y * 0.05) * 0.5 + sin(uTime * 2.3 + root.x * 0.21) * 0.25;
  transformed.x += aShade.a * uWind * (gust * 0.12 + 0.03 * sin(uTime * 5.1 + position.z * 1.7 + position.y * 2.0));
  transformed.y += aShade.a * uWind * 0.06 * sin(uTime * 1.7 + root.y * 0.1 + position.x);
`;

export interface LeafUniforms extends AmbientUniforms {
  uTime: { value: number };
  uWind: { value: number };
  uSunDir: { value: THREE.Vector3 };
  uSunTone: { value: THREE.Color };
}

export interface LeafOptions {
  alphaTest?: number;
  map?: THREE.Texture;
  toCoverage?: boolean;
  /** Où (m, de l'œil au pied) les panneaux se déploient et se rétractent : voir fade.ts. */
  band?: THREE.Vector4;
  /** De où à où (m) l'ombre reçue s'efface : au-delà, la feuille est à sa lumière de loin. */
  receive?: readonly [number, number];
  /** De où à où (m) la feuille prend l'éclairage de l'image qui la remplacera. */
  flatten?: readonly [number, number];
}

/** L'éclairage d'une image de loin : sa part du ciel, la lumière qui la traverse (partout, et vers le soleil). */
const IMAGE_SKY = '0.85', IMAGE_PASS = '0.12, 0.22';
/** La normale d'un point d'une image de loin : bombée, le côté du soleil s'éclaire. `side` : −1 à 1 d'un bord à l'autre, `rise` : 0 à 1 du pied à la cime. */
const IMAGE_NORMAL = /* glsl */ `
vec3 imageNormal(vec2 flatEye, float side, float rise) {
  return normalize(vec3(-flatEye.y, flatEye.x, 0.0) * side * 0.75 + vec3(flatEye * 0.55, 0.0) + vec3(0.0, 0.0, 0.25 + 0.55 * rise));
}
`;

/** La matière des feuilles : normales douces non retournées, lumière à travers, vent. */
export function leafMaterial(u: LeafUniforms, o: LeafOptions = {}): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: o.map ?? foliageAtlas(), side: THREE.DoubleSide, alphaTest: o.alphaTest ?? 0.45 });
  m.alphaToCoverage = o.toCoverage ?? true;
  const fades = !!o.band && !!o.receive && !!o.flatten;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    if (fades) Object.assign(s.uniforms, { uBand: { value: o.band }, uReceive: { value: new THREE.Vector2(...o.receive!) }, uFlatten: { value: new THREE.Vector2(...o.flatten!) } });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aShade;\nvarying vec4 vShade;\nvarying vec3 vSunView;\nuniform float uTime;\nuniform float uWind;\nuniform vec3 uSunDir;${fades ? `\nattribute vec3 aSpan;\nattribute vec4 aCard;\nuniform vec4 uBand;\nuniform vec2 uReceive;\nuniform vec2 uFlatten;\nvarying vec3 vFar;\n${KEPT}\n${GROWN}\n${IMAGE_NORMAL}` : ''}`)
      .replace('#include <beginnormal_vertex>', fades ? `vec3 objectNormal = normal;
#ifdef USE_INSTANCING
// L'œil dans le repère de la carte (le groupe n'est que tourné), depuis le pied.
vec3 eyeFrom = vec3(cameraPosition.x, -cameraPosition.z, cameraPosition.y) - instanceMatrix[3].xyz;
float away = length(eyeFrom);
float flatten_ = smoothstep(uFlatten.x, uFlatten.y, away);
if (flatten_ > 0.0) {
  // Dans le repère de l'arbre : l'œil, et la place du point entre les bords de son image.
  vec3 toEye = eyeFrom * mat3(instanceMatrix);
  vec2 flatEye = normalize(toEye.xy + vec2(1e-5, 0.0));
  objectNormal = normalize(mix(objectNormal, imageNormal(flatEye, dot(position.xy, vec2(-flatEye.y, flatEye.x)) / aSpan.x, position.z / aSpan.y), flatten_));
}
#else
float away = 0.0, flatten_ = 0.0;
#endif` : '#include <beginnormal_vertex>')
      .replace('#include <begin_vertex>', `#include <begin_vertex>${fades ? '\ntransformed = mix(aCard.xyz, transformed, grownAt(keptAt(uBand, away), aCard.w));' : ''}\nvShade = aShade;\nvSunView = normalize((viewMatrix * vec4(uSunDir.x, uSunDir.z, -uSunDir.y, 0.0)).xyz);\n${WIND}${fades ? 'vFar = vec3(1.0 - smoothstep(uReceive.x, uReceive.y, away), flatten_, mix(1.0, aSpan.z, flatten_));' : ''}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec4 vShade;\nvarying vec3 vSunView;\nuniform vec3 uSunTone;\nuniform vec3 uSkyUp;\nuniform vec3 uSkyDown;${fades ? '\nvarying vec3 vFar;\n#define SUN_SHADOW_SHARE vFar.x' : ''}`)
      .replace('#include <lights_fragment_maps>', SKY_AMBIENT)
      .replace('#include <envmap_fragment>', '')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <color_fragment>', `#include <color_fragment>\ndiffuseColor.rgb *= vShade.rgb${fades ? ' * vFar.z' : ''};`)
      .replace('#include <aomap_fragment>', `{
  float shade = vShade.r, sky = 0.5 + 0.6 * shade;
  vec2 pass = vec2(0.16, 0.3) * shade;
  ${fades ? `// En s'éloignant, l'éclairage de l'image.
  sky = mix(sky, ${IMAGE_SKY}, vFar.y);
  pass = mix(pass, vec2(${IMAGE_PASS}), vFar.y);` : ''}
  reflectedLight.indirectDiffuse *= sky;
  // La lumière qui traverse : quand on regarde vers le soleil.
  float through = pow(clamp(dot(normalize(vViewPosition), -vSunView) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  float wrapped = clamp(0.35 - 0.65 * dot(normal, vSunView), 0.0, 1.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * uSunTone * (pass.x * wrapped + pass.y * through * wrapped);
}`);
  };
  m.customProgramCacheKey = () => (fades ? 'revforge-leaf-band' : 'revforge-leaf');
  return m;
}

// ── L'ombre des arbres ──
/** Les maillages d'ombre se dessinent dans le repère du monde, hors de la scène. */
const TO_WORLD = new THREE.Matrix4().makeRotationX(-Math.PI / 2);

/** Une essence dans une cascade : des pages d'instances, refaites à chaque boîte. */
class ShadowPages {
  private readonly pages: THREE.InstancedMesh[] = [];
  private used = 0;
  private filled = 0;
  constructor(private readonly geometry: THREE.BufferGeometry, private readonly material: THREE.Material, private readonly size: number) {}
  begin(): void {
    this.used = this.filled = 0;
  }
  push(matrix: Float32Array, at: number): void {
    if (this.used === 0 || this.filled === this.size) {
      if (this.used === this.pages.length) {
        const m = new THREE.InstancedMesh(this.geometry, this.material, this.size);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.frustumCulled = false;
        m.matrixAutoUpdate = m.matrixWorldAutoUpdate = false;
        m.matrixWorld.copy(TO_WORLD);
        m.name = 'ombre_arbres';
        this.pages.push(m);
      }
      this.used++;
      this.filled = 0;
    }
    (this.pages[this.used - 1].instanceMatrix.array as Float32Array).set(matrix.subarray(at, at + 16), 16 * this.filled++);
  }
  end(out: THREE.Mesh[]): void {
    for (let k = 0; k < this.used; k++) {
      const m = this.pages[k];
      m.count = k === this.used - 1 ? this.filled : this.size;
      m.instanceMatrix.clearUpdateRanges();
      m.instanceMatrix.addUpdateRange(0, 16 * m.count);
      m.instanceMatrix.needsUpdate = true;
      out.push(m);
    }
  }
  dispose(): void {
    for (const m of this.pages) m.dispose();
  }
}

/** Au loin, l'ombre d'un arbre est celle de son image, debout face au soleil : deux triangles. Des pages fixes, voisines au sol. */
class ShadowBoards {
  private readonly pages: { mesh: THREE.Mesh; u0: number; u1: number; v0: number; v1: number }[] = [];
  private readonly material: THREE.ShaderMaterial;
  constructor(plants: readonly Plant[], atlas: ImpostorAtlas, sun: V3, places: { u: Float32Array; v: Float32Array; r: Float32Array }, quad: THREE.BufferGeometry) {
    const l = Math.hypot(sun[0], sun[1]) || 1;
    this.material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      colorWrite: false,
      uniforms: { map: { value: atlas.texture }, uGrid: { value: new THREE.Vector2(1 / atlas.columns, 1 / atlas.rows) }, uSide: { value: new THREE.Vector3(-sun[1] / l, sun[0] / l, 0) } },
      vertexShader: `attribute vec4 aFoot; attribute vec3 aSize; uniform vec2 uGrid; uniform vec3 uSide; varying vec2 vAt;
void main() {
  vAt = ((uv - 0.5) * vec2(${IMPOSTOR_FILL[0]}, ${IMPOSTOR_FILL[1]}) + 0.5 + vec2(aFoot.w, aSize.z)) * uGrid;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(aFoot.xyz + uSide * position.x * aSize.x + vec3(0.0, 0.0, position.z * aSize.y - 0.15), 1.0);
}`,
      fragmentShader: 'uniform sampler2D map; varying vec2 vAt; void main() { if (texture2D(map, vAt).a < 0.4) discard; gl_FragColor = vec4(1.0); }',
    });
    const cell = (p: Plant): number => Math.floor(p.x / 96) * 4096 + Math.floor(p.y / 96);
    const order = plants.map((_, i) => i).sort((i, j) => cell(plants[i]) - cell(plants[j]) || i - j);
    const SIZE = 512;
    for (let from = 0; from < order.length; from += SIZE) {
      const list = order.slice(from, from + SIZE);
      const foot = new Float32Array(4 * list.length), size = new Float32Array(3 * list.length);
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      list.forEach((i, k) => {
        const p = plants[i], slot = atlas.slots.get(p.species)!;
        foot.set([p.x, p.y, p.z, slot.index], 4 * k);
        size.set([slot.half * p.scale, slot.height * p.scale * (0.92 + 0.16 * p.tint), Math.cos(p.yaw) > 0 ? 1 : 0], 3 * k);
        u0 = Math.min(u0, places.u[i] - places.r[i]);
        u1 = Math.max(u1, places.u[i] + places.r[i]);
        v0 = Math.min(v0, places.v[i] - places.r[i]);
        v1 = Math.max(v1, places.v[i] + places.r[i]);
      });
      const g = new THREE.InstancedBufferGeometry();
      for (const name of ['position', 'uv']) g.setAttribute(name, quad.getAttribute(name));
      g.setIndex(quad.index);
      g.setAttribute('aFoot', new THREE.InstancedBufferAttribute(foot, 4));
      g.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 3));
      g.instanceCount = list.length;
      const mesh = new THREE.Mesh(g, this.material);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
      mesh.matrixWorld.copy(TO_WORLD);
      mesh.name = 'ombre_images';
      // Peu de triangles, mais des pixels : une image pèse comme une dizaine de triangles.
      mesh.userData.weight = 10 * list.length;
      this.pages.push({ mesh, u0, u1, v0, v1 });
    }
  }
  collect(c: CascadeSize, box: Readonly<Spot>, out: THREE.Mesh[]): void {
    for (const p of this.pages) if (p.u1 > box.u - c.hu && p.u0 < box.u + c.hu && p.v1 > box.v - c.hv && p.v0 < box.v + c.hv) out.push(p.mesh);
  }
  dispose(): void {
    for (const p of this.pages) p.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** Combien d'arbres tiennent dans une page d'ombre, de près et de moyen : une page fait une tranche. */
const PAGE: readonly [number, number] = [32, 128];

/** Les arbres dont l'ombre tombe dans cette boîte : leurs places dans la lumière suffisent, l'œil n'y est pour rien. */
export function inBox(places: { u: Float32Array; v: Float32Array; r: Float32Array }, list: readonly number[], c: CascadeSize, box: Readonly<Spot>, each: (k: number) => void): void {
  for (let k = 0; k < list.length; k++) {
    const i = list[k];
    if (touches(c, box, places.u[i], places.v[i], places.r[i])) each(k);
  }
}

export interface PlantBands {
  /** Où le fin laisse la place au moyen, le moyen à l'image, l'image à rien (m). */
  near: [number, number];
  middle: [number, number];
  far: [number, number];
  /** Où l'ombre reçue s'efface, et où le moyen prend l'éclairage de l'image. */
  receive: [number, number];
  flatten: [number, number];
}
/** Les bandes d'une plantation. Les deux dernières finissent avant que l'image ne paraisse : elle remplace alors un arbre qui a sa couleur. */
export function plantBands(o: { near: number; middle: number; far: number }): PlantBands {
  const middle: [number, number] = [0.9 * o.middle, 1.02 * o.middle];
  return { near: [0.86 * o.near, 1.06 * o.near], middle, far: [0.88 * o.far, o.far], receive: [0.6 * o.near, Math.min(1.8 * o.near, middle[0])], flatten: [1.1 * o.near, middle[0]] };
}

/**
 * Les listes se refont quand l'œil a avancé de tant (m), tourné de tant (cosinus) ou changé de champ (degrés) ; celle des images, plus rarement. Elles
 * débordent d'autant : de tant de mètres, et de la tangente de ces angles.
 */
const MAX_STEP = 1.2, MAX_TURN = 0.9995, MAX_FOV = 0.4, SLACK = 0.04, FAR_STEP = 9, FAR_TURN = 0.9965, FAR_FOV = 2, FAR_SLACK = 0.115;

export class PlantLayer implements Layer, ShadowSource {
  readonly object = new THREE.Group();
  private readonly groups: { species: Species; list: number[]; meshes: THREE.InstancedMesh[]; matrix: Float32Array; tint: Float32Array; radius: number; height: number }[] = [];
  private readonly far: THREE.InstancedMesh;
  readonly uniforms: LeafUniforms;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly lastEye = new THREE.Vector3(1e9, 0, 0);
  private readonly lastDir = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly slots: { index: number; half: number; height: number; match: [number, number, number] }[] = [];
  private readonly sphere = new THREE.Sphere();
  private lastFov = 0;
  private farFov = 0;
  private readonly order: number[] = [];
  private readonly depth: Float64Array;
  private readonly farEye = new THREE.Vector3(1e9, 0, 0);
  private readonly farDir = new THREE.Vector3();
  private readonly bands: PlantBands;
  /** Chaque arbre dans la lumière : où, et le rayon de son ombre. */
  private readonly places: { u: Float32Array; v: Float32Array; r: Float32Array };
  private readonly casters: [ShadowPages, ShadowPages][] = [];
  private readonly boards: ShadowBoards;
  private readonly casterMaterial: THREE.MeshDepthMaterial;

  constructor(plants: readonly Plant[], o: PlantOptions) {
    const bands = (this.bands = plantBands(o));
    this.uniforms = {
      ...o.ambient,
      uTime: { value: 0 },
      uWind: { value: o.wind ?? 1 },
      uSunDir: { value: new THREE.Vector3(...o.sun) },
      uSunTone: { value: new THREE.Color().setHex(o.sunColor, THREE.SRGBColorSpace).multiplyScalar((o.translucency ?? 1) * 2.2) },
    };
    this.depth = new Float64Array(plants.length + 1);
    const kinds = [...new Set(plants.map((p) => p.species))];
    const atlas = impostors(kinds);
    const near = relay(...bands.near), middle = relay(...bands.middle);
    const materials = [
      leafMaterial(this.uniforms, { band: band(null, near.goes), receive: bands.receive, flatten: bands.flatten }),
      leafMaterial(this.uniforms, { band: band(near.comes, middle.goes), receive: bands.receive, flatten: bands.flatten }),
    ];
    this.casterMaterial = new THREE.MeshDepthMaterial({ map: foliageAtlas(), alphaTest: 0.5, side: THREE.DoubleSide, colorWrite: false });
    const axes = lightAxes(o.sun), spot: Spot = { u: 0, v: 0, w: 0 };
    const places = (this.places = { u: new Float32Array(plants.length), v: new Float32Array(plants.length), r: new Float32Array(plants.length) });
    plants.forEach((p, i) => {
      const h = SPECIES[p.species].height * p.scale, crown = SPECIES[p.species].crown[0] * p.scale;
      toLight(axes, p.x, p.y, p.z + 0.5 * h, spot);
      places.u[i] = spot.u;
      places.v[i] = spot.v;
      places.r[i] = 1.2 * Math.max(0.55 * h, crown) + 0.5;
    });
    const color = new THREE.Color();
    for (const species of kinds) {
      const list: number[] = [];
      plants.forEach((p, i) => p.species === species && list.push(i));
      const matrix = new Float32Array(16 * list.length), tint = new Float32Array(3 * list.length);
      const shape = SPECIES[species];
      const over = o.tints?.[species];
      const base = new THREE.Color(...shape.tint);
      if (over !== undefined) base.multiply(new THREE.Color().setHex(over, THREE.SRGBColorSpace));
      list.forEach((i, k) => {
        const p = plants[i];
        const c = Math.cos(p.yaw) * p.scale, s = Math.sin(p.yaw) * p.scale;
        matrix.set([c, s, 0, 0, -s, c, 0, 0, 0, 0, p.scale * (0.92 + 0.16 * p.tint), 0, p.x, p.y, p.z, 1], 16 * k);
        // Chaque arbre a sa nuance : plus jaune ou plus bleutée, plus claire ou plus sombre.
        color.copy(base);
        const h = p.tint * 2 - 1, v = ((p.tint * 7.31) % 1) * 2 - 1;
        color.r *= 1 + 0.16 * h + 0.1 * v;
        color.g *= 1 + 0.03 * h + 0.1 * v;
        color.b *= 1 - 0.12 * h + 0.1 * v;
        tint.set([color.r, color.g, color.b], 3 * k);
      });
      const meshes = ([0, 1] as const).map((lod) => {
        const soup = buildPlant(species, lod, 1);
        const cap = Math.min(list.length, lod === 0 ? 400 : 1200);
        const slot = atlas.slots.get(species)!, geometry = soup.geometry();
        geometry.setAttribute('aSpan', new THREE.BufferAttribute(new Float32Array(soup.pos.length).map((_, i) => [slot.half, slot.height, shape.image][i % 3]), 3));
        const m = new THREE.InstancedMesh(geometry, materials[lod], cap);
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * cap), 3);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.instanceColor.setUsage(THREE.DynamicDrawUsage);
        m.frustumCulled = false;
        m.castShadow = false;
        m.receiveShadow = true;
        m.count = 0;
        m.name = `arbre_${species}_${lod}`;
        this.object.add(m);
        return m;
      });
      this.groups.push({ species, list, meshes, matrix, tint, radius: shape.crown[0] * 1.3, height: shape.height });
      this.slots.push(atlas.slots.get(species)!);
      this.casters.push([new ShadowPages(meshes[0].geometry, this.casterMaterial, PAGE[0]), new ShadowPages(meshes[1].geometry, this.casterMaterial, PAGE[1])]);
    }
    // L'image de loin : un panneau debout, tourné vers l'œil dans le nuanceur.
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 0, 1, -1, 0, 1]), 3));
    quad.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    quad.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), 2));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    this.boards = new ShadowBoards(plants, atlas, o.sun, places, quad);
    const farMaterial = new THREE.MeshLambertMaterial({ map: atlas.texture, alphaTest: 0.4, side: THREE.DoubleSide });
    farMaterial.alphaToCoverage = true;
    farMaterial.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms, { uGrid: { value: new THREE.Vector2(1 / atlas.columns, 1 / atlas.rows) }, uBand: { value: band(middle.comes, bands.far) } });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\nuniform vec2 uGrid;\nuniform vec3 uSunDir;\nvarying vec3 vSunView;\nuniform vec4 uBand;\nvarying vec2 vKeep;\n${KEPT}\n${IMAGE_NORMAL}`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
// instanceMatrix : colonne 0 = demi-largeur, hauteur, case ; colonne 1 = cap ; colonne 3 = pied.
vMapUv = ((uv - 0.5) * vec2(${IMPOSTOR_FILL[0]}, ${IMPOSTOR_FILL[1]}) + 0.5 + vec2(instanceMatrix[0].z, instanceMatrix[1].x > 0.5 ? 1.0 : 0.0)) * uGrid;`)
        .replace('#include <beginnormal_vertex>', `
vec3 toEye = vec3(cameraPosition.x, -cameraPosition.z, cameraPosition.y) - instanceMatrix[3].xyz;
vec2 flatEye = normalize(toEye.xy + vec2(1e-5, 0.0));
vec3 rightAxis = vec3(-flatEye.y, flatEye.x, 0.0);
vec3 objectNormal = imageNormal(flatEye, position.x, position.z);`)
        .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalMatrix * objectNormal;')
        .replace('#include <begin_vertex>', `vec3 transformed = instanceMatrix[3].xyz + rightAxis * position.x * instanceMatrix[0].x + vec3(0.0, 0.0, position.z * instanceMatrix[0].y - 0.15);
vSunView = normalize((viewMatrix * vec4(uSunDir.x, uSunDir.z, -uSunDir.y, 0.0)).xyz);`)
        .replace('#include <project_vertex>', 'vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);\ngl_Position = projectionMatrix * mvPosition;\nvKeep = keptAt(uBand, length(toEye));\nif (vKeep.x >= vKeep.y) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);')
        .replace('#include <worldpos_vertex>', '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\nvec4 worldPosition = modelMatrix * vec4(transformed, 1.0);\n#endif');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vSunView;\nuniform vec3 uSunTone;\nuniform vec3 uSkyUp;\nuniform vec3 uSkyDown;\nvarying vec2 vKeep;\n${DITHER}`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
{
  float at = ditherAt();
  if (at < vKeep.x || at >= vKeep.y) discard;
}`)
        .replace('#include <lights_fragment_maps>', SKY_AMBIENT)
        .replace('#include <envmap_fragment>', '')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
        .replace('#include <aomap_fragment>', `{
  reflectedLight.indirectDiffuse *= ${IMAGE_SKY};
  float through = pow(clamp(dot(normalize(vViewPosition), -vSunView) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  float wrapped = clamp(0.35 - 0.65 * dot(normal, vSunView), 0.0, 1.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * uSunTone * dot(vec2(${IMAGE_PASS}), vec2(wrapped, through * wrapped));
}`);
    };
    farMaterial.customProgramCacheKey = () => 'revforge-impostor';
    this.far = new THREE.InstancedMesh(quad, farMaterial, Math.max(1, plants.length));
    this.far.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * Math.max(1, plants.length)), 3);
    this.far.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.far.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.far.frustumCulled = false;
    this.far.count = 0;
    this.far.name = 'arbres_loin';
    this.object.add(this.far);
  }

  update(eye: THREE.Vector3, camera: THREE.PerspectiveCamera, seconds: number): void {
    this.uniforms.uTime.value = seconds;
    camera.getWorldDirection(this.dir);
    if (eye.distanceTo(this.lastEye) < MAX_STEP && this.dir.dot(this.lastDir) > MAX_TURN && Math.abs(camera.fov - this.lastFov) < MAX_FOV) return;
    this.lastEye.copy(eye);
    this.lastDir.copy(this.dir);
    this.lastFov = camera.fov;
    // Les images de loin se rangent moins souvent : leur liste déborde du champ et de leur distance, pour rester juste entre-temps.
    const farToo = eye.distanceTo(this.farEye) > FAR_STEP || this.dir.dot(this.farDir) < FAR_TURN || Math.abs(camera.fov - this.farFov) > FAR_FOV;
    if (farToo) {
      this.farEye.copy(eye);
      this.farDir.copy(this.dir);
      this.farFov = camera.fov;
    }
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert());
    this.frustum.setFromProjectionMatrix(this.matrix);
    const { bands } = this;
    // Chaque liste déborde de ce qu'on peut avancer avant la suivante : le fondu, lui, se calcule à chaque image, dans le nuanceur.
    const near0 = Math.max(0, bands.near[0] - MAX_STEP) ** 2, near1 = (bands.near[1] + MAX_STEP) ** 2, mid1 = (bands.middle[1] + MAX_STEP) ** 2;
    const far0 = Math.max(0, bands.middle[0] - FAR_STEP - MAX_STEP) ** 2, far1 = (bands.far[1] + FAR_STEP + MAX_STEP) ** 2;
    const fm = this.far.instanceMatrix.array as Float32Array, fc = this.far.instanceColor!.array as Float32Array;
    let f = 0;
    const sphere = this.sphere;
    this.groups.forEach((g, gi) => {
      const [a, b] = g.meshes;
      const am = a.instanceMatrix.array as Float32Array, ac = a.instanceColor!.array as Float32Array, bm = b.instanceMatrix.array as Float32Array, bc = b.instanceColor!.array as Float32Array;
      const capA = am.length / 16, capB = bm.length / 16;
      let na = 0, nb = 0;
      const slot = this.slots[gi];
      const order = this.order;
      order.length = 0;
      for (let k = 0; k < g.list.length; k++) {
        const o = 16 * k;
        const x = g.matrix[o + 12], y = g.matrix[o + 13], z = g.matrix[o + 14];
        const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > far1) continue;
        if (d2 > mid1 && !farToo) continue;
        const scale = g.matrix[o + 10];
        if (d2 > 144) {
          // La sphère déborde de ce que le regard peut tourner avant la prochaine liste.
          sphere.center.set(x, z + 0.5 * g.height * scale, -y);
          sphere.radius = 0.62 * g.height * scale + g.radius + MAX_STEP + (d2 > far0 ? FAR_STEP + FAR_SLACK * Math.sqrt(d2) : SLACK * Math.sqrt(d2));
          if (!this.frustum.intersectsSphere(sphere)) continue;
        }
        if (d2 < mid1) {
          this.depth[k] = d2;
          order.push(k);
        }
        if (farToo && d2 > far0) {
          const q = 16 * f;
          const s = Math.hypot(g.matrix[o], g.matrix[o + 1]);
          fm[q] = slot.half * s;
          fm[q + 1] = slot.height * scale;
          fm[q + 2] = slot.index;
          fm[q + 3] = 0;
          fm[q + 4] = g.matrix[o] > 0 ? 1 : 0;
          fm[q + 5] = 0;
          fm[q + 6] = 0;
          fm[q + 7] = 0;
          fm[q + 8] = 0;
          fm[q + 9] = 0;
          fm[q + 10] = 1;
          fm[q + 11] = 0;
          fm[q + 12] = x;
          fm[q + 13] = y;
          fm[q + 14] = z;
          fm[q + 15] = 1;
          for (let i = 0; i < 3; i++) fc[3 * f + i] = g.tint[3 * k + i];
          f++;
        }
      }
      // De l'avant vers l'arrière : les feuillages proches cachent les autres avant qu'ils ne se calculent.
      const { depth } = this;
      order.sort((i, j) => depth[i] - depth[j]);
      for (const k of order) {
        const o = 16 * k;
        if (depth[k] < near1 && na < capA) {
          for (let i = 0; i < 16; i++) am[16 * na + i] = g.matrix[o + i];
          for (let i = 0; i < 3; i++) ac[3 * na + i] = g.tint[3 * k + i];
          na++;
        }
        // Dans la bande, les deux finesses se dessinent.
        if (depth[k] > near0 && nb < capB) {
          for (let i = 0; i < 16; i++) bm[16 * nb + i] = g.matrix[o + i];
          for (let i = 0; i < 3; i++) bc[3 * nb + i] = g.tint[3 * k + i] * slot.match[i];
          nb++;
        }
      }
      for (const [m, n] of [[a, na], [b, nb]] as const) {
        m.count = n;
        m.visible = n > 0;
        m.instanceMatrix.clearUpdateRanges();
        m.instanceMatrix.addUpdateRange(0, 16 * n);
        m.instanceMatrix.needsUpdate = true;
        m.instanceColor!.clearUpdateRanges();
        m.instanceColor!.addUpdateRange(0, 3 * n);
        m.instanceColor!.needsUpdate = true;
      }
    });
    if (!farToo) return;
    this.far.count = f;
    this.far.visible = f > 0;
    this.far.instanceMatrix.clearUpdateRanges();
    this.far.instanceMatrix.addUpdateRange(0, 16 * f);
    this.far.instanceMatrix.needsUpdate = true;
    this.far.instanceColor!.clearUpdateRanges();
    this.far.instanceColor!.addUpdateRange(0, 3 * f);
    this.far.instanceColor!.needsUpdate = true;
  }

  collect(k: number, size: CascadeSize, box: Readonly<Spot>, _axes: LightAxes, out: THREE.Mesh[]): void {
    if (k === 2) {
      this.boards.collect(size, box, out);
      return;
    }
    this.groups.forEach((g, i) => {
      const pages = this.casters[i][k];
      pages.begin();
      inBox(this.places, g.list, size, box, (at) => pages.push(g.matrix, 16 * at));
      pages.end(out);
    });
  }

  dispose(): void {
    for (const c of this.casters) for (const p of c) p.dispose();
    this.boards.dispose();
    this.casterMaterial.dispose();
    for (const g of this.groups) for (const m of g.meshes) {
      m.dispose();
      (m.material as THREE.Material).dispose();
    }
    const far = this.far.material as THREE.MeshLambertMaterial;
    far.map?.dispose();
    far.dispose();
    this.far.dispose();
  }
}
