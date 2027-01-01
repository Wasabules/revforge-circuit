// La flamme d'une détonation, et l'éclat qu'elle jette autour d'elle : en course (effects.ts) et dans le tunnel de l'accueil (parade.ts).
import * as THREE from 'three';

const FLAME_FRAGMENT = `
varying vec2 vUv;
uniform float uAge;
uniform float uPower;
uniform float uSeed;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1)) + uSeed) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float x = vUv.x; // le long du jet
  float y = abs(vUv.y - 0.5) * 2.0;
  float n = noise(vec2(x * 4.0 - uAge * 9.0, vUv.y * 5.0)) * 0.6 + noise(vec2(x * 9.0 - uAge * 16.0, vUv.y * 11.0)) * 0.4;
  float width = mix(0.28, 0.95, smoothstep(0.0, 0.35, x)) * (1.0 - smoothstep(0.35, 1.0, x));
  float body = smoothstep(width, width * 0.15, y + (n - 0.5) * 0.7 * smoothstep(0.05, 0.6, x));
  float fade = smoothstep(1.0, 0.25, x + (n - 0.5) * 0.4) * (1.0 - smoothstep(0.35, 1.0, uAge));
  float a = body * fade * uPower;
  vec3 hot = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.86, 0.5), smoothstep(0.35, 0.95, body * (1.0 - x * 0.8)));
  hot = mix(hot, vec3(0.28, 0.42, 1.0), smoothstep(0.14, 0.0, x) * 0.6);
  gl_FragColor = vec4(hot * a * 4.0, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** La flamme d'une sortie d'échappement : on l'accroche à la bouche, +x dans le sens du jet, et chaque détonation l'allume. */
export class Flame {
  readonly group = new THREE.Group();
  age = 1;
  private readonly uniforms = { uAge: { value: 1 }, uPower: { value: 0 }, uSeed: { value: 0 } };
  constructor(radius: number) {
    const m = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: FLAME_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const l = 0.38 + 5 * radius, w = 0.13 + 2.6 * radius;
    for (let k = 0; k < 3; k++) {
      const g = new THREE.PlaneGeometry(l, w);
      g.translate(l / 2 - 0.02, 0, 0);
      const mesh = new THREE.Mesh(g, m);
      mesh.rotation.x = (k * Math.PI) / 3;
      mesh.renderOrder = 7;
      this.group.add(mesh);
    }
    this.group.visible = false;
  }
  fire(power: number): void {
    this.age = 0;
    this.uniforms.uPower.value = power;
    this.uniforms.uSeed.value = Math.random() * 100;
    const s = 0.65 + 0.6 * power;
    this.group.scale.set(s, 0.8 + 0.3 * power, 0.8 + 0.3 * power);
    this.group.visible = true;
  }
  step(dt: number): void {
    if (!this.group.visible) return;
    // Une bouffée brève : un dixième de seconde et un peu plus.
    this.age += dt / 0.13;
    this.uniforms.uAge.value = this.age;
    if (this.age >= 1) this.group.visible = false;
  }
  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.group.children as THREE.Mesh[]) m.geometry.dispose();
    ((this.group.children[0] as THREE.Mesh).material as THREE.Material).dispose();
  }
}

/** Le halo d'une flamme dans l'air du tunnel : il déborde de la caisse qui la cache quand on la regarde de face. */
export class Glow {
  readonly mesh: THREE.Mesh;
  private readonly power = { value: 0 };
  constructor() {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      premultipliedAlpha: true,
      uniforms: { uPower: this.power },
      vertexShader: 'varying vec2 p; varying float high; void main() { p = position.xy; vec4 c = modelViewMatrix * vec4(0., 0., 0., 1.); c.xy += p * 2.8; high = modelMatrix[3].y + p.y * 2.8; gl_Position = projectionMatrix * c; }',
      fragmentShader: `varying vec2 p; varying float high; uniform float uPower;
void main() {
  float r = length(p);
  float a = (.80 * exp(-r * r * 55.) + .42 * exp(-r * 5.2)) * smoothstep(1., .6, r);
  // Il s'efface avant la route, au lieu d'y être coupé net.
  a *= smoothstep(-.02, .34, high);
  gl_FragColor = vec4(mix(vec3(1., .34, .07), vec3(1., .66, .30), exp(-r * r * 30.)) * a * uPower, 0.);
}`,
    }));
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }
  set(power: number): void {
    this.power.value = power;
    this.mesh.visible = power > 0.01;
  }
}
