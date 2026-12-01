// Les arbres d'une carte : semés une fois pour toutes par la carte, rangés à chaque image par finesse (de près, la ramure ; plus loin, moins de
// panneaux ; au loin, une image tournée vers l'œil). Un appel de dessin par essence et par finesse.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Layer } from './base.ts';
import { SKY_AMBIENT, type AmbientUniforms } from './groundMaterial.ts';
import { IMPOSTOR_FILL, SPECIES, buildPlant, foliageAtlas, impostors, type Species } from './foliage.ts';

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
  shadows: boolean;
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

/** La matière des feuilles : normales douces non retournées, lumière à travers, vent. */
export function leafMaterial(u: LeafUniforms, o: { alphaTest?: number; map?: THREE.Texture; toCoverage?: boolean } = {}): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ map: o.map ?? foliageAtlas(), side: THREE.DoubleSide, alphaTest: o.alphaTest ?? 0.45 });
  m.alphaToCoverage = o.toCoverage ?? true;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aShade;\nvarying vec4 vShade;\nvarying vec3 vSunView;\nuniform float uTime;\nuniform float uWind;\nuniform vec3 uSunDir;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvShade = aShade;\nvSunView = normalize((viewMatrix * vec4(uSunDir.x, uSunDir.z, -uSunDir.y, 0.0)).xyz);\n${WIND}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vShade;\nvarying vec3 vSunView;\nuniform vec3 uSunTone;\nuniform vec3 uSkyUp;\nuniform vec3 uSkyDown;')
      .replace('#include <lights_fragment_maps>', SKY_AMBIENT)
      .replace('#include <envmap_fragment>', '')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vShade.rgb;')
      .replace('#include <aomap_fragment>', `{
  float shade = vShade.r;
  reflectedLight.indirectDiffuse *= 0.5 + 0.6 * shade;
  // La lumière qui traverse : quand on regarde vers le soleil.
  float through = pow(clamp(dot(normalize(vViewPosition), -vSunView) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  float wrapped = clamp(0.35 - 0.65 * dot(normal, vSunView), 0.0, 1.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * uSunTone * shade * (0.16 * wrapped + 0.3 * through * wrapped);
}`);
  };
  m.customProgramCacheKey = () => 'revforge-leaf';
  return m;
}

const MAX_STEP = 1.2;

export class PlantLayer implements Layer {
  readonly object = new THREE.Group();
  private readonly o: PlantOptions;
  private readonly groups: { species: Species; list: number[]; meshes: THREE.InstancedMesh[]; matrix: Float32Array; tint: Float32Array; radius: number; height: number }[] = [];
  private readonly far: THREE.InstancedMesh;
  readonly uniforms: LeafUniforms;
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly lastEye = new THREE.Vector3(1e9, 0, 0);
  private readonly lastDir = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly slots: { index: number; half: number; height: number }[] = [];
  private readonly sphere = new THREE.Sphere();
  private lastFov = 0;
  private readonly order: number[] = [];
  private readonly depth: Float64Array;
  private readonly farEye = new THREE.Vector3(1e9, 0, 0);
  private readonly farDir = new THREE.Vector3();

  constructor(plants: readonly Plant[], o: PlantOptions) {
    this.o = o;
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
    const material = leafMaterial(this.uniforms);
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
        const cap = Math.min(list.length, lod === 0 ? 260 : 900);
        const m = new THREE.InstancedMesh(soup.geometry(), material, cap);
        m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3 * cap), 3);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.instanceColor.setUsage(THREE.DynamicDrawUsage);
        m.frustumCulled = false;
        m.castShadow = o.shadows;
        m.receiveShadow = lod === 0;
        m.count = 0;
        m.name = `arbre_${species}_${lod}`;
        this.object.add(m);
        return m;
      });
      this.groups.push({ species, list, meshes, matrix, tint, radius: shape.crown[0] * 1.3, height: shape.height });
      this.slots.push(atlas.slots.get(species)!);
    }
    // L'image de loin : un panneau debout, tourné vers l'œil dans le nuanceur.
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 0, 1, -1, 0, 1]), 3));
    quad.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    quad.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]), 2));
    quad.setIndex([0, 1, 2, 0, 2, 3]);
    const farMaterial = new THREE.MeshLambertMaterial({ map: atlas.texture, alphaTest: 0.4, side: THREE.DoubleSide });
    farMaterial.alphaToCoverage = true;
    farMaterial.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms, { uGrid: { value: new THREE.Vector2(1 / atlas.columns, 1 / atlas.rows) } });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform vec2 uGrid;\nuniform vec3 uSunDir;\nvarying vec3 vSunView;')
        .replace('#include <uv_vertex>', `#include <uv_vertex>
// instanceMatrix : colonne 0 = demi-largeur, hauteur, case ; colonne 1 = cap ; colonne 3 = pied.
vMapUv = ((uv - 0.5) * vec2(${IMPOSTOR_FILL[0]}, ${IMPOSTOR_FILL[1]}) + 0.5 + vec2(instanceMatrix[0].z, instanceMatrix[1].x > 0.5 ? 1.0 : 0.0)) * uGrid;`)
        .replace('#include <beginnormal_vertex>', `
vec3 eyeLocal = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
vec3 toEye = eyeLocal - instanceMatrix[3].xyz;
vec2 flatEye = normalize(toEye.xy + vec2(1e-5, 0.0));
vec3 rightAxis = vec3(-flatEye.y, flatEye.x, 0.0);
// Une normale bombée : le côté du soleil s'éclaire.
vec3 objectNormal = normalize(rightAxis * position.x * 0.75 + vec3(flatEye * 0.55, 0.0) + vec3(0.0, 0.0, 0.25 + 0.55 * position.z));`)
        .replace('#include <defaultnormal_vertex>', 'vec3 transformedNormal = normalMatrix * objectNormal;')
        .replace('#include <begin_vertex>', `vec3 transformed = instanceMatrix[3].xyz + rightAxis * position.x * instanceMatrix[0].x + vec3(0.0, 0.0, position.z * instanceMatrix[0].y - 0.15);
vSunView = normalize((viewMatrix * vec4(uSunDir.x, uSunDir.z, -uSunDir.y, 0.0)).xyz);`)
        .replace('#include <project_vertex>', 'vec4 mvPosition = modelViewMatrix * vec4(transformed, 1.0);\ngl_Position = projectionMatrix * mvPosition;')
        .replace('#include <worldpos_vertex>', '#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0\nvec4 worldPosition = modelMatrix * vec4(transformed, 1.0);\n#endif');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSunView;\nuniform vec3 uSunTone;\nuniform vec3 uSkyUp;\nuniform vec3 uSkyDown;')
        .replace('#include <lights_fragment_maps>', SKY_AMBIENT)
        .replace('#include <envmap_fragment>', '')
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
        .replace('#include <aomap_fragment>', `{
  reflectedLight.indirectDiffuse *= 0.85;
  float through = pow(clamp(dot(normalize(vViewPosition), -vSunView) * 0.5 + 0.5, 0.0, 1.0), 3.0);
  float wrapped = clamp(0.35 - 0.65 * dot(normal, vSunView), 0.0, 1.0);
  reflectedLight.directDiffuse += diffuseColor.rgb * uSunTone * (0.12 * wrapped + 0.22 * through * wrapped);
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
    if (eye.distanceTo(this.lastEye) < MAX_STEP && this.dir.dot(this.lastDir) > 0.9995 && camera.fov === this.lastFov) return;
    this.lastEye.copy(eye);
    this.lastDir.copy(this.dir);
    this.lastFov = camera.fov;
    // Les images de loin se rangent moins souvent : leur liste déborde du champ et de leur distance, pour rester juste entre-temps.
    const farToo = eye.distanceTo(this.farEye) > 9 || this.dir.dot(this.farDir) < 0.9965;
    if (farToo) {
      this.farEye.copy(eye);
      this.farDir.copy(this.dir);
    }
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse.copy(camera.matrixWorld).invert());
    this.frustum.setFromProjectionMatrix(this.matrix);
    const { near, middle, far } = this.o;
    const n2 = near * near, m2 = middle * middle, f2 = far * far, o2 = (middle - 11) * (middle - 11);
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
        if (d2 > f2) continue;
        const scale = g.matrix[o + 10];
        if (d2 > m2 && !farToo) continue;
        // Tout près, un arbre hors du champ peut y porter son ombre.
        if (d2 > 1600) {
          sphere.center.set(x, z + 0.5 * g.height * scale, -y);
          sphere.radius = 0.62 * g.height * scale + g.radius + (d2 > o2 ? 0.1 * Math.sqrt(d2) : 0);
          if (!this.frustum.intersectsSphere(sphere)) continue;
        }
        if (d2 < m2) {
          this.depth[k] = d2;
          order.push(k);
        }
        if (farToo && d2 > o2) {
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
        if (depth[k] < n2 && na < capA) {
          for (let i = 0; i < 16; i++) am[16 * na + i] = g.matrix[o + i];
          for (let i = 0; i < 3; i++) ac[3 * na + i] = g.tint[3 * k + i];
          na++;
        } else if (nb < capB) {
          for (let i = 0; i < 16; i++) bm[16 * nb + i] = g.matrix[o + i];
          for (let i = 0; i < 3; i++) bc[3 * nb + i] = g.tint[3 * k + i];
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

  dispose(): void {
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
