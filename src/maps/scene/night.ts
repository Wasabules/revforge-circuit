// Une carte de nuit : le squelette d'un décor, plus ses réverbères (lamps.ts), le miroir de son sol mouillé (mirror.ts), et les voitures qui les prennent.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapSceneOptions } from '../types.ts';
import { BaseScene, type Layer } from './base.ts';
import { GlowLayer, litByLamps, type Glow, type LampUniforms } from './lamps.ts';
import { Mirror } from './mirror.ts';
import type { Sky } from './sky.ts';
import { CAR_SHADES, type CarUniforms } from './urban.ts';

/** Les voitures dont on montre les feux, quatre halos chacune. */
const LIT_CARS = 8;

export interface NightOptions {
  lamps: LampUniforms;
  /** Ce qui brille à l'écran, et ce qui brille dans le miroir. */
  glows: readonly Glow[];
  mirrored: readonly Glow[];
  fog: number;
  /** La hauteur de la route, sans ses bordures. */
  plane: (x: number, y: number) => number;
  cars: CarUniforms;
  /** Les carrosseries reflètent des façades allumées plutôt que le ciel de la carte. */
  streets?: boolean;
}

export class NightScene extends BaseScene {
  readonly dark = true;
  readonly mirror: Mirror | null;
  private readonly night: NightOptions;
  private readonly glow: GlowLayer;
  private readonly mirrorGlow: GlowLayer;
  private gl: THREE.WebGLRenderer | null = null;
  private host: THREE.Scene | null = null;
  private readonly at = new THREE.Vector3();
  private readonly normal = new THREE.Vector3(0, 1, 0);
  private readonly wanted = new THREE.Vector3();
  private readonly near: V3 = [0, 0, 0];
  private readonly size = new THREE.Vector2();
  private env: THREE.Texture | null = null;
  private clock = 0;
  private turn = 0;
  private cars: THREE.Object3D[] = [];
  /** La boîte de chaque voiture, dans son repère. */
  private readonly boxes = new WeakMap<THREE.Object3D, THREE.Box3>();
  private readonly spot = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();

  constructor(sky: Sky, options: MapSceneOptions, night: NightOptions) {
    super(sky, options);
    this.night = night;
    this.glow = new GlowLayer(night.glows, { fog: night.fog, spare: 4 * LIT_CARS });
    this.mirrorGlow = new GlowLayer(night.mirrored, { fog: night.fog, spare: 4 * LIT_CARS });
    this.root.add(this.glow.object);
    this.root.userData.night = this;
    const q = options.quality;
    this.mirror = q === 'low' ? new Mirror(320, 180) : q === 'high' ? new Mirror(768, 432) : new Mirror(512, 288);
    this.mirror.group.add(this.mirrorGlow.object);
    this.mirror.onrender = (height, tan) => this.mirrorGlow.update(this.clock, height, tan);
  }

  /** Un calque dont les matières reçoivent les réverbères. */
  addLit(layer: Layer, gain = 1): void {
    this.add(layer);
    layer.object?.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) this.lit(m as THREE.Material, false, gain);
    });
  }
  private lit(m: THREE.Material, car = false, gain = 1): void {
    if (!(m instanceof THREE.MeshLambertMaterial || m instanceof THREE.MeshStandardMaterial) || m.userData.lamps) return;
    litByLamps(m, this.night.lamps, { mirror: car, gain, placed: m.customProgramCacheKey() === 'revforge-impostor' });
  }

  /** Les voitures (et leurs traces) prennent la lumière de la carte. */
  adopt(scene: THREE.Scene): void {
    this.host = scene;
    this.cars = [];
    for (const o of scene.children) {
      if (o === this.root) continue;
      let car = false;
      o.traverse((m) => {
        car ||= /_lod\d$/.test(m.name);
        if (m instanceof THREE.Mesh) for (const k of Array.isArray(m.material) ? m.material : [m.material]) this.lit(k as THREE.Material, true);
      });
      if (car) {
        this.cars.push(o);
        if (!this.boxes.has(o)) {
          const b = new THREE.Box3(), p = o.position.clone(), q = o.quaternion.clone();
          o.position.set(0, 0, 0);
          o.quaternion.identity();
          o.updateMatrixWorld(true);
          o.traverse((m) => {
            if (m instanceof THREE.Mesh && /_paint_lod\d$/.test(m.name)) b.expandByObject(m);
          });
          o.position.copy(p);
          o.quaternion.copy(q);
          o.updateMatrixWorld(true);
          if (!b.isEmpty()) this.boxes.set(o, b);
        }
      }
    }
  }

  /** Les voitures les plus proches, pour l'ombre qu'elles font sous elles. */
  private shade(e: THREE.Vector3): void {
    const list = this.night.cars.uCars.value;
    if (this.cars.length > CAR_SHADES) this.cars.sort((a, b) => a.position.distanceToSquared(e) - b.position.distanceToSquared(e));
    for (let k = 0; k < CAR_SHADES; k++) {
      const c = this.cars[k];
      if (!c || c.parent !== this.host) {
        list[k].set(1e6, 1e6, 1, 0);
        continue;
      }
      const f = this.axis.set(1, 0, 0).applyQuaternion(c.quaternion), l = Math.hypot(f.x, f.z) || 1;
      list[k].set(c.position.x, -c.position.z, f.x / l, -f.z / l);
    }
  }

  /** Les phares et les feux de position : des halos, et leurs traînées dans la route. */
  private beams(eye: THREE.Vector3): void {
    let n = 0;
    for (const c of this.cars) {
      const b = this.boxes.get(c);
      if (!b || c.parent !== this.host || n >= 4 * LIT_CARS) continue;
      const f = this.axis.set(1, 0, 0).applyQuaternion(c.quaternion);
      const h = b.min.y + 0.46 * (b.max.y - b.min.y), w = 0.36 * (b.max.z - b.min.z);
      for (const front of [true, false]) for (const side of [-1, 1]) {
        const p = this.spot.set(front ? b.max.x - 0.1 : b.min.x + 0.08, h, side * w).applyQuaternion(c.quaternion).add(c.position);
        // Vu de dos, un phare ne brille pas ; du capot ou de l'habitacle non plus.
        const dx = eye.x - p.x, dy = eye.y - p.y, dz = eye.z - p.z, l = Math.hypot(dx, dy, dz) || 1;
        const facing = (f.x * dx + f.y * dy + f.z * dz) / l, near = Math.min(1, Math.max(0, (l - 1.6) / 2));
        const k = Math.max(0, front ? facing : -facing) * near, a = k * k;
        if (front) {
          this.glow.move(n, p.x, -p.z, p.y, 1.1, 1.1 * a, 1.0 * a, 0.82 * a);
          this.mirrorGlow.move(n, p.x, -p.z, p.y, 0.5, 14 * a, 12.5 * a, 10 * a);
        } else {
          this.glow.move(n, p.x, -p.z, p.y, 0.5, 0.3 * k, 0.018 * k, 0.008 * k);
          this.mirrorGlow.move(n, p.x, -p.z, p.y, 0.42, 4.2 * k, 0.22 * k, 0.1 * k);
        }
        n++;
      }
    }
    for (; n < 4 * LIT_CARS; n++) {
      this.glow.move(n, 0, 0, -999, 0.01, 0, 0, 0);
      this.mirrorGlow.move(n, 0, 0, -999, 0.01, 0, 0, 0);
    }
    this.glow.moved();
    this.mirrorGlow.moved();
  }

  override light(scene: THREE.Scene, renderer: THREE.WebGLRenderer, focus: V3): void {
    super.light(scene, renderer, focus);
    this.gl = renderer;
    for (let i = 0; i < 3; i++) this.near[i] = focus[i];
    if (this.night.streets !== false) scene.environment = this.env ??= this.surroundings(renderer);
    // Un niveau de détail ou un objet arrivé depuis : ses matières aussi.
    if (this.host === scene && ++this.turn % 40 === 0) this.adopt(scene);
  }

  override update(camera: THREE.PerspectiveCamera, seconds: number): void {
    super.update(camera, seconds);
    const dt = Math.min(0.1, Math.max(0, seconds - this.clock));
    this.clock = seconds;
    const r = this.gl;
    if (!r) return;
    this.shade(camera.position);
    this.beams(camera.position);
    r.getDrawingBufferSize(this.size);
    this.glow.update(seconds, this.size.y, Math.tan((camera.fov * Math.PI) / 360));
    if (!this.mirror) return;
    // Le plan de la route : sous la voiture et devant elle, lissé.
    const e = camera.matrixWorld.elements, { plane } = this.night;
    const [x, y] = this.near, l = Math.hypot(e[8], e[10]) || 1;
    const ux = -e[8] / l, uy = e[10] / l;
    const a = plane(x - ux * 4, y - uy * 4), b = plane(x + ux * 22, y + uy * 22), c = plane(x - uy * 6, y + ux * 6), d = plane(x + uy * 6, y - ux * 6);
    const gl = (b - a) / 26, gt = (c - d) / 12;
    this.wanted.set(-(gl * ux - gt * uy), 1, gl * uy + gt * ux).normalize();
    this.normal.lerp(this.wanted, 1 - Math.exp(-dt * 6) + (dt === 0 ? 1 : 0)).normalize();
    this.at.set(x, plane(x, y), -y);
    this.mirror.render(r, camera, this.at, this.normal);
  }

  /** Ce que reflète une carrosserie : le ciel, et autour des façades aux fenêtres allumées. */
  private surroundings(renderer: THREE.WebGLRenderer): THREE.Texture {
    const s = this.sky.style, lin = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
    const scene = new THREE.Scene();
    const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      uniforms: { uZ: { value: lin(s.zenith) }, uM: { value: lin(s.mid) }, uH: { value: lin(s.horizon) }, uB: { value: lin(s.bounce) } },
      vertexShader: 'varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uZ; uniform vec3 uM; uniform vec3 uH; uniform vec3 uB; varying vec3 vDir;
float h2(vec2 c) { return fract(sin(dot(c, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 d = normalize(vDir);
  vec3 c = mix(mix(uH, uM, smoothstep(0.0, 0.25, d.y)), uZ, smoothstep(0.2, 0.9, d.y));
  float a = atan(d.z, d.x) * 10.0, e = d.y;
  float roof = 0.2 + 0.12 * h2(vec2(floor(a * 0.7), 3.0));
  if (e < roof) {
    vec2 w = vec2(a * 2.2, e * 26.0);
    vec2 f = abs(fract(w) - 0.5);
    float on = step(0.72, h2(floor(w))) * step(f.x, 0.26) * step(f.y, 0.34) * step(0.02, e);
    c = vec3(0.02, 0.019, 0.021) + on * vec3(1.0, 0.68, 0.38) * 0.4;
    if (e < 0.05 && e > -0.02) c += vec3(0.9, 0.7, 0.45) * 0.28 * step(0.5, h2(vec2(floor(a * 1.1), 8.0)));
  }
  if (e < -0.02) c = uB;
  gl_FragColor = vec4(c, 1.0);
}`,
    }));
    scene.add(dome);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const t = pmrem.fromScene(scene, 0.01, 0.1, 100, { size: 256 }).texture;
    pmrem.dispose();
    dome.geometry.dispose();
    (dome.material as THREE.Material).dispose();
    return t;
  }

  override dispose(): void {
    super.dispose();
    this.glow.dispose();
    this.mirrorGlow.dispose();
    this.mirror?.dispose();
    this.env?.dispose();
  }
}
