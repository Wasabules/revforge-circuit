// Le miroir d'un sol mouillé : une petite image de ce qui brille (lampes, vitrines, fenêtres, feux), prise de sous le plan de la route. Pas un second
// rendu de la scène : quelques halos et les façades nues, dans 512 points de large ; puis une copie étirée en hauteur, pour l'enrobé.
import * as THREE from 'three';
import { noMirror, type MirrorUniforms } from './urban.ts';

const BLUR_VERTEX = 'in vec3 position; out vec2 vUv; void main() { vUv = 0.5 * position.xy + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const BLUR_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uFrom;
uniform float uStep;
in vec2 vUv;
out vec4 color;
void main() {
  vec4 c = vec4(0.0);
  float t = 0.0;
  for (int k = -5; k <= 5; k++) {
    float w = exp(-float(k * k) * 0.09);
    c += w * texture(uFrom, vUv + vec2(0.0, float(k) * uStep));
    t += w;
  }
  color = c / t;
}`;

export class Mirror {
  readonly uniforms: MirrorUniforms = noMirror();
  /** Ce qui s'y voit, dans le repère de la carte. */
  readonly group = new THREE.Group();
  /** À chaque image, avant le dessin : la hauteur de l'image, la demi-ouverture. */
  onrender: ((height: number, tanHalf: number) => void) | null = null;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly sharp: THREE.WebGLRenderTarget;
  private readonly long: THREE.WebGLRenderTarget;
  private readonly blur: THREE.Mesh;
  private readonly blurScene = new THREE.Scene();
  private readonly blurCamera = new THREE.Camera();
  private readonly view = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();
  private readonly turn = new THREE.Matrix4();
  private readonly clear = new THREE.Color();

  constructor(width: number, height: number) {
    const target = (w: number, h: number, depth: boolean): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: depth, generateMipmaps: false });
    this.sharp = target(width, height, true);
    this.long = target(width, Math.round(height / 4), false);
    this.group.rotation.x = -Math.PI / 2;
    this.scene.add(this.group);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: BLUR_VERTEX, fragmentShader: BLUR_FRAGMENT, uniforms: { uFrom: { value: this.sharp.texture }, uStep: { value: 2 / height } }, depthTest: false, depthWrite: false, toneMapped: false });
    this.blur = new THREE.Mesh(g, m);
    this.blur.frustumCulled = false;
    this.blurScene.add(this.blur);
    this.uniforms.uMirror.value = this.sharp.texture;
    this.uniforms.uMirrorLong.value = this.long.texture;
  }

  /** L'image du sol pour cette caméra ; `at`, `normal` : le plan de la route (monde). */
  render(r: THREE.WebGLRenderer, from: THREE.PerspectiveCamera, at: THREE.Vector3, normal: THREE.Vector3): void {
    const { camera, view, look, eye } = this;
    eye.setFromMatrixPosition(from.matrixWorld);
    view.subVectors(at, eye);
    if (view.dot(normal) > -0.05) {
      this.uniforms.uMirrorOn.value = 0;
      return;
    }
    view.reflect(normal).negate().add(at);
    camera.position.copy(view);
    this.turn.extractRotation(from.matrixWorld);
    look.set(0, 0, -1).applyMatrix4(this.turn).add(eye);
    look.subVectors(at, look).reflect(normal).negate().add(at);
    camera.up.set(0, 1, 0).applyMatrix4(this.turn).reflect(normal);
    camera.lookAt(look);
    camera.near = 0.3;
    camera.far = 900;
    camera.fov = from.fov;
    camera.aspect = from.aspect;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.uniforms.uMirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
    this.uniforms.uMirrorOn.value = 1;
    this.onrender?.(this.sharp.height, Math.tan((camera.fov * Math.PI) / 360));
    const was = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel(), auto = r.autoClear, alpha = r.getClearAlpha();
    const shadows = r.shadowMap.autoUpdate;
    r.getClearColor(this.clear);
    r.shadowMap.autoUpdate = false;
    r.autoClear = false;
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.sharp);
    r.clear(true, true, false);
    r.render(this.scene, camera);
    r.setRenderTarget(this.long);
    r.render(this.blurScene, this.blurCamera);
    r.setRenderTarget(was, face, mip);
    r.setClearColor(this.clear, alpha);
    r.autoClear = auto;
    r.shadowMap.autoUpdate = shadows;
  }

  dispose(): void {
    this.sharp.dispose();
    this.long.dispose();
    this.blur.geometry.dispose();
    (this.blur.material as THREE.Material).dispose();
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose();
    });
  }
}
