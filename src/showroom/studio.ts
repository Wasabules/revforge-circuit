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
  panel([0, 5.2, 0], 9, 2.6, 9, [0, 0, 0.01], 0.12);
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

export const BACKDROP = new THREE.Color(0x1b1d20);

/** Le sol : clair sous la voiture, il se fond dans le fond. */
export function studioFloor(): THREE.Mesh {
  const m = new THREE.MeshStandardMaterial({ color: 0x2b2e32, roughness: 0.55, metalness: 0, envMapIntensity: 0.6 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uBack = { value: BACKDROP.clone().convertLinearToSRGB() };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vFloor;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = position.xy;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFloor;\nuniform vec3 uBack;')
      // Après la conversion de couleur : le fond de la scène, lui, n'est pas passé par la courbe de tons.
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
float far = smoothstep(1.8, 8.5, length(vFloor * vec2(0.8, 1.0)));
gl_FragColor.rgb = mix(gl_FragColor.rgb, uBack, far);`);
  };
  const floor = new THREE.Mesh(new THREE.CircleGeometry(16, 96), m);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  return floor;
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
