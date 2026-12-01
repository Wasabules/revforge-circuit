// Le studio : des boîtes à lumière tout autour (elles font les reflets de la carrosserie), un sol qui se fond dans le fond, une lumière
// principale avec son ombre, et l'ombre de contact sous la voiture.
import * as THREE from 'three';

/** L'environnement : un long plafonnier, deux bandes latérales, des panneaux aux bouts, et le sol sombre qui remonte dans les bas de caisse. */
export function studioEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const scene = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 48, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec3 d;
void main(){
  float h = normalize(d).y;
  vec3 c = mix(vec3(.055,.06,.07), vec3(.17,.185,.21), smoothstep(-.02,.5,h));
  c = mix(c, vec3(.28,.30,.33), smoothstep(.10,.0,abs(h-.03)));
  c = mix(c, vec3(.035,.036,.04), smoothstep(.0,-.12,h));
  gl_FragColor = vec4(c,1.);
}`,
    }),
  );
  scene.add(dome);
  // Un panneau dont les bords se fondent : des reflets doux, sans arête.
  const panel = (p: [number, number, number], w: number, h: number, power: number, look: [number, number, number], edge = 0.18, tint = new THREE.Color(1, 1, 1)): void => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        transparent: true,
        uniforms: { k: { value: power }, e: { value: new THREE.Vector2(edge * Math.min(1, h / w), edge) }, t: { value: tint } },
        vertexShader: 'varying vec2 u; void main(){ u = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
        fragmentShader: 'varying vec2 u; uniform float k; uniform vec2 e; uniform vec3 t; void main(){ vec2 a = smoothstep(vec2(0.), e, u) * smoothstep(vec2(0.), e, 1.-u); gl_FragColor = vec4(t*k, a.x*a.y); }',
      }),
    );
    m.position.set(...p);
    m.lookAt(...look);
    scene.add(m);
  };
  panel([0, 5.2, 0], 9, 2.0, 7, [0, 0, 0.01], 0.16);
  panel([0, 3.1, 6.4], 11, 1.1, 7.5, [0, 0.8, 0], 0.25);
  panel([0, 2.5, -6.6], 11, 0.8, 6, [0, 0.8, 0], 0.25);
  panel([8.2, 2.9, 1.2], 4.2, 1.5, 6, [0, 0.8, 0], 0.22, new THREE.Color(1, 0.985, 0.96));
  panel([-8.2, 2.9, -1.2], 4.2, 1.3, 5, [0, 0.8, 0], 0.22, new THREE.Color(0.95, 0.975, 1));
  panel([6.2, 1.2, 6.2], 1.1, 2.6, 4, [0, 0.8, 0], 0.3);
  panel([-6.4, 1.2, 6.0], 1.1, 2.6, 3.2, [0, 0.8, 0], 0.3);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const t = pmrem.fromScene(scene, 0.006, 0.1, 60, { size: 512 }).texture;
  pmrem.dispose();
  return t;
}

/** La couleur de l'horizon (sRVB, telle qu'affichée) : le sol s'y fond, le fond en part. */
const HORIZON = new THREE.Vector3(0.152, 0.162, 0.178);
export const BACKDROP = new THREE.Color().setRGB(0.152, 0.162, 0.178, THREE.SRGBColorSpace);

/** Le fond : clair à l'horizon, il s'assombrit vers le haut. */
export function studioBackdrop(): THREE.Mesh {
  const m = new THREE.Mesh(
    new THREE.SphereGeometry(34, 32, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { h: { value: HORIZON } },
      vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      // Un grain d'un pas de quantification : pas de bandes dans le dégradé.
      fragmentShader: 'varying vec3 d; uniform vec3 h; void main(){ float y = normalize(d).y; vec3 c = mix(h, vec3(.038,.041,.047), smoothstep(-.02,.42,y)); float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453); gl_FragColor = vec4(c + (n-.5)/255., 1.); }',
    }),
  );
  m.renderOrder = -10;
  return m;
}

/** Le sol : mat, clair sous la voiture, il se fond dans l'horizon ; la voiture s'y reflète un peu, en flou. */
export class StudioFloor {
  readonly mesh: THREE.Mesh;
  mirror = true;
  private readonly target = new THREE.WebGLRenderTarget(1024, 1024, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private readonly camera = new THREE.PerspectiveCamera();
  private readonly matrix = new THREE.Matrix4();
  private readonly uniforms: Record<string, THREE.IUniform>;

  constructor() {
    this.uniforms = { uHorizon: { value: HORIZON }, uMirror: { value: this.target.texture }, uMirrorMatrix: { value: this.matrix }, uMirrorPower: { value: 1 } };
    const m = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5, metalness: 0, envMapIntensity: 0.55 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vFloor;\nvarying vec4 vMirror;\nuniform mat4 uMirrorMatrix;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = position.xy;\nvMirror = uMirrorMatrix * modelMatrix * vec4(position, 1.0);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vFloor;\nvarying vec4 vMirror;\nuniform vec3 uHorizon;\nuniform sampler2D uMirror;\nuniform float uMirrorPower;')
        .replace('#include <opaque_fragment>', `
if (uMirrorPower > 0.0) {
  vec2 at = vMirror.xy / vMirror.w;
  vec4 sum = vec4(0.0);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) sum += textureLod(uMirror, at + vec2(float(i), float(j)) * 0.0035, 2.0);
  sum /= 9.0;
  float facing = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
  float k = uMirrorPower * (0.05 + 0.5 * pow(1.0 - facing, 3.0));
  outgoingLight = mix(outgoingLight, sum.rgb, k * clamp(sum.a, 0.0, 1.0));
}
#include <opaque_fragment>`)
        // Après la conversion de couleur : le fond, lui, n'est pas passé par la courbe de tons.
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
float far = smoothstep(1.6, 9.0, length(vFloor * vec2(0.8, 1.0)));
gl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizon, far);`);
    };
    this.mesh = new THREE.Mesh(new THREE.CircleGeometry(30, 96), m);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.receiveShadow = true;
  }

  /** Le reflet : la scène vue de l'autre côté du sol. `hidden` : ce qui ne s'y voit pas. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, hidden: THREE.Object3D[]): void {
    this.uniforms.uMirrorPower.value = this.mirror && camera.position.y > 0.02 ? 1 : 0;
    if (!this.uniforms.uMirrorPower.value) return;
    const c = this.camera;
    camera.updateMatrixWorld();
    const p = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
    const forward = new THREE.Vector3(0, 0, -1).transformDirection(camera.matrixWorld), up = new THREE.Vector3(0, 1, 0).transformDirection(camera.matrixWorld);
    c.position.set(p.x, -p.y, p.z);
    c.up.set(up.x, -up.y, up.z);
    c.lookAt(p.x + forward.x, -(p.y + forward.y), p.z + forward.z);
    c.projectionMatrix.copy(camera.projectionMatrix);
    c.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    c.updateMatrixWorld();
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    const was = hidden.map((o) => o.visible);
    for (const o of hidden) o.visible = false;
    const background = scene.background;
    scene.background = null;
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    const alpha = renderer.getClearAlpha();
    renderer.setClearAlpha(0);
    // Le jeu dessine dans sa propre cible : on y revient, l'écran ou elle.
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, c);
    renderer.setRenderTarget(before);
    renderer.setClearAlpha(alpha);
    renderer.shadowMap.autoUpdate = auto;
    scene.background = background;
    hidden.forEach((o, i) => { o.visible = was[i]; });
  }
}

/** La lumière principale et un contre-jour ; l'ombre couvre une voiture. */
export function studioLights(scene: THREE.Scene): THREE.DirectionalLight {
  const key = new THREE.DirectionalLight(0xfff6ea, 1.5);
  key.position.set(2.6, 6.5, 3.4);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -3.4, right: 3.4, top: 3.4, bottom: -3.4, near: 1, far: 14 });
  key.shadow.bias = -0.0002;
  key.shadow.normalBias = 0.012;
  key.shadow.radius = 5;
  const rim = new THREE.DirectionalLight(0xcfe0ff, 0.5);
  rim.position.set(-4, 3.5, -5);
  scene.add(key, rim);
  return key;
}

/** L'ombre de contact : une ellipse sombre et douce sous la caisse, et une sous chaque roue. */
export class ContactShadow {
  readonly mesh: THREE.Mesh;
  private readonly uniforms: { wheels: { value: THREE.Vector4[] }; half: { value: THREE.Vector2 }; power: { value: number } };
  constructor() {
    this.uniforms = { wheels: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) }, half: { value: new THREE.Vector2(2.1, 0.85) }, power: { value: 0.8 } };
    const m = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: 'varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `varying vec2 p; uniform vec4 wheels[4]; uniform vec2 half_; uniform float power;
void main(){
  vec2 q = abs(p) - half_ + .25;
  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - .25;
  float a = power * .82 * smoothstep(.32, -.45, d);
  for (int i = 0; i < 4; i++) { vec2 w = abs(p - wheels[i].xy) - vec2(.07, .085); float e = length(max(w, 0.)); a = max(a, wheels[i].z * smoothstep(.14, .0, e)); }
  gl_FragColor = vec4(0., 0., 0., a);
}`.replaceAll('half_', 'half0'),
    });
    (m.uniforms as Record<string, unknown>).half0 = this.uniforms.half;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(8, 5), m);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = 0.002;
    this.mesh.renderOrder = -1;
  }
  fit(length: number, width: number, wheels: readonly (readonly [number, number])[], power = 1): void {
    this.uniforms.half.value.set(length / 2 - 0.12, width / 2 - 0.06);
    wheels.forEach((w, i) => this.uniforms.wheels.value[i].set(w[0], w[1], 0.9 * power, 0));
    this.uniforms.power.value = power;
  }
}
