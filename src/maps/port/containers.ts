// Les conteneurs : un seul maillage en instances, une boîte dont les nervures, les portes et les coins se calculent au point regardé.
import * as THREE from 'three';
import type { Layer } from '../scene/base.ts';
import { toLight, touches, type CascadeSize, type LightAxes, type Spot } from '../scene/cascades.ts';
import { casterMaterial } from '../scene/decor.ts';
import { SKY_AMBIENT, type AmbientUniforms } from '../scene/groundMaterial.ts';
import { noiseTexture } from '../scene/textures.ts';
import { BOX } from './plan.ts';

export interface Container {
  x: number;
  y: number;
  z: number;
  heading: number;
  color: number;
}

export class ContainerLayer implements Layer {
  readonly object = new THREE.Group();
  /** Les mêmes boîtes, unies, pour le miroir des flaques et de l'eau. */
  readonly twin: THREE.InstancedMesh;
  private readonly caster: THREE.InstancedMesh;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly casterMaterial = casterMaterial();
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };
  private readonly center: [number, number, number, number];
  constructor(list: readonly Container[], ambient: AmbientUniforms) {
    const g = new THREE.BoxGeometry(BOX.l, BOX.w, BOX.h);
    g.translate(0, 0, BOX.h / 2);
    const m = (this.material = new THREE.MeshLambertMaterial());
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, ambient, { uNoise: { value: noiseTexture() } });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vBox;\nvarying vec3 vFace;\nvarying vec3 vAlong;\nvarying float vId;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBox = position;\nvFace = normal;\nvAlong = normalMatrix * (mat3(instanceMatrix) * vec3(1.0, 0.0, 0.0));\nvId = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].y * 0.311 + instanceMatrix[3].z * 0.73);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D uNoise;
uniform vec3 uSkyUp;
uniform vec3 uSkyDown;
uniform vec3 uSkyRim;
varying vec3 vBox;
varying vec3 vFace;
varying vec3 vAlong;
varying float vId;
float boxLine(float x, float h) { float w = max(fwidth(x), 1e-5), f = abs(fract(x + 0.5) - 0.5); return mix(clamp((h - f) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w), 2.0 * h, smoothstep(0.3, 0.7, w)); }
float boxBar(float x, float h) { float w = max(fwidth(x), 1e-5); return clamp((h - abs(x)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w); }
float gRib;`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 a = abs(vFace);
  float l = ${(BOX.l / 2).toFixed(3)}, w = ${(BOX.w / 2).toFixed(3)}, h = ${BOX.h.toFixed(3)};
  // Des coulures, de la rouille aux arêtes.
  vec4 n = texture2D(uNoise, vec2(vBox.x + vBox.y, vBox.z) / 5.0 + vId), n2 = texture2D(uNoise, vec2(vBox.x + vBox.y * 1.7, vBox.z * 0.2) / 2.1 + vId * 3.0);
  vec3 c = diffuseColor.rgb * (0.78 + 0.44 * n.g) * (0.86 + 0.28 * n2.a);
  gRib = 0.0;
  float rim;
  if (a.y > 0.5) {
    float k = vBox.x / 0.278, px = fwidth(k);
    gRib = clamp(sin(k * 6.2832) * 2.2, -1.0, 1.0) * smoothstep(0.7, 0.25, px);
    c *= 1.0 - 0.3 * boxLine(k, 0.07);
    rim = max(boxBar(abs(vBox.x) - l, 0.16), max(boxBar(vBox.z, 0.16), boxBar(vBox.z - h, 0.12)));
  } else if (a.x > 0.5) {
    // Les portes : deux battants, quatre barres ; l'autre bout est nervuré.
    if (vFace.x > 0.0) c *= 1.0 - 0.5 * boxBar(vBox.y, 0.02) - 0.4 * (boxBar(abs(vBox.y) - 0.35, 0.03) + boxBar(abs(vBox.y) - 0.85, 0.03));
    else c *= 1.0 - 0.3 * boxLine(vBox.y / 0.278, 0.07);
    rim = max(boxBar(abs(vBox.y) - w, 0.14), max(boxBar(vBox.z, 0.16), boxBar(vBox.z - h, 0.12)));
  } else {
    c *= 0.8 * (1.0 - 0.25 * boxLine(vBox.x / 0.22, 0.1));
    rim = max(boxBar(abs(vBox.x) - l, 0.14), boxBar(abs(vBox.y) - w, 0.14));
  }
  gRib *= 1.0 - rim;
  c = mix(c, vec3(0.16, 0.075, 0.035), 0.55 * smoothstep(0.58, 0.82, n.r * 0.6 + n2.r * 0.5 + 0.18 * rim));
  c *= 1.0 - 0.22 * rim;
  // Dans une pile, le pied est plus sombre.
  diffuseColor.rgb = c * (0.78 + 0.22 * smoothstep(0.0, 0.7, vBox.z));
}`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + normalize(vAlong) * gRib * 0.55);')
        .replace('#include <lights_fragment_maps>', SKY_AMBIENT)
        .replace('#include <envmap_fragment>', '');
    };
    m.customProgramCacheKey = () => 'revforge-conteneur';
    const mesh = new THREE.InstancedMesh(g, m, list.length);
    const at = new THREE.Matrix4(), color = new THREE.Color();
    let cx = 0, cy = 0, r = 0;
    for (const c of list) {
      cx += c.x / list.length;
      cy += c.y / list.length;
    }
    list.forEach((c, i) => {
      at.makeRotationZ(c.heading).setPosition(c.x, c.y, c.z);
      mesh.setMatrixAt(i, at);
      mesh.setColorAt(i, color.setHex(c.color, THREE.SRGBColorSpace));
      r = Math.max(r, Math.hypot(c.x - cx, c.y - cy));
    });
    this.center = [cx, cy, 4, r + 12];
    mesh.receiveShadow = true;
    mesh.name = 'conteneurs';
    mesh.computeBoundingSphere();
    this.object.add(mesh);
    this.twin = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0x8a7a86, fog: false, toneMapped: false }), list.length);
    this.twin.instanceMatrix.copy(mesh.instanceMatrix);
    this.twin.instanceColor = mesh.instanceColor!.clone() as THREE.InstancedBufferAttribute;
    this.twin.frustumCulled = false;
    const caster = (this.caster = new THREE.InstancedMesh(g, this.casterMaterial, list.length));
    caster.instanceMatrix.copy(mesh.instanceMatrix);
    caster.frustumCulled = false;
    caster.matrixAutoUpdate = caster.matrixWorldAutoUpdate = false;
    caster.matrixWorld.makeRotationX(-Math.PI / 2);
  }
  collect(_k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void {
    const [x, y, z, r] = this.center;
    toLight(axes, x, y, z, this.spot);
    if (touches(size, box, this.spot.u, this.spot.v, r)) out.push(this.caster);
  }
  dispose(): void {
    this.material.dispose();
    this.casterMaterial.dispose();
    this.caster.dispose();
  }
}
