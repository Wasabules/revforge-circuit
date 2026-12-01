// Ce que laissent les pneus, l'échappement et les chocs : fumée, poussière, gravillons, herbe, étincelles, marques au sol, flammes. Chaque grain
// vient d'un état de la simulation : le glissement et la force de la roue, son revêtement, une détonation entendue, un contact qui frotte.
import * as THREE from 'three';
import { GROUNDS } from '#revforge';
import type { CarPhysics } from '../../cars/physics.ts';
import { clamp } from '../physics/linear.ts';
import { CAR, HEAD, MAX_CARS, SPARKS_AT, SPARK_SIZE, WHEEL, carAt, wheelAt } from '../sim/protocol.ts';

// ── Les grains : des carrés face à la caméra, dans un seul appel de dessin ──

const COUNT = 900;
const enum Kind { smoke, dust, chip, spark }

const PARTICLE_VERTEX = `
attribute vec3 at;
attribute vec4 shape; // taille, angle, opacité, étirement
attribute vec4 tint; // couleur, douceur
attribute vec3 along;
varying vec2 vUv;
varying vec4 vTint;
varying float vAlpha;
varying float vSeed;
#include <common>
#include <fog_pars_vertex>
void main() {
  vUv = position.xy * 2.0;
  vTint = tint;
  vAlpha = shape.z;
  vSeed = float(gl_InstanceID) * 7.31;
  vec4 mvPosition = viewMatrix * vec4(at, 1.0);
  vec2 q = position.xy * shape.x;
  float c = cos(shape.y), s = sin(shape.y);
  q = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  if (shape.w > 0.0) {
    // Un trait, étiré le long de sa vitesse à l'écran.
    vec2 d = (viewMatrix * vec4(along, 0.0)).xy;
    float l = length(d);
    d = l > 1e-4 ? d / l : vec2(1.0, 0.0);
    q = d * position.x * (shape.x + shape.w) + vec2(-d.y, d.x) * position.y * shape.x;
  }
  mvPosition.xy += q;
  gl_Position = projectionMatrix * mvPosition;
  // Une bouffée a une épaisseur : sa profondeur est celle de sa face avant, le sol ne la coupe pas net.
  if (tint.w > 0.5) {
    vec4 front = projectionMatrix * vec4(mvPosition.xy, mvPosition.z + 0.45 * shape.x, 1.0);
    gl_Position.z = front.z / front.w * gl_Position.w;
  }
  #include <fog_vertex>
}`;
const PARTICLE_FRAGMENT = `
varying vec2 vUv;
varying vec4 vTint;
varying float vAlpha;
varying float vSeed;
uniform float uLight;
#include <common>
#include <fog_pars_fragment>
float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7)) + vSeed) * 43758.5453); }
float noise2(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  float r = length(vUv);
  // Douceur 1 : une bouffée, dense au milieu ; 0 : un éclat net ; négative : une lumière, qui n'attend pas celle du jour.
  float soft = clamp(vTint.w, 0.0, 1.0);
  float cloud = noise2(vUv * 2.2) * 0.62 + noise2(vUv * 4.9) * 0.38;
  float puff = smoothstep(1.0, 0.05, r + (cloud - 0.5) * 0.75 * soft) * (0.55 + 0.75 * cloud);
  float a = mix(step(r, 0.85), puff * puff, soft) * vAlpha;
  if (a < 0.003) discard;
  // Le bas d'une bouffée est à l'ombre de son haut.
  vec3 color = vTint.w < 0.0 ? vTint.rgb : vTint.rgb * uLight * mix(1.0, 0.78 + 0.3 * cloud, soft);
  gl_FragColor = vec4(color, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

class Particles {
  readonly mesh: THREE.Mesh;
  readonly uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uLight: { value: 1 } }]);
  private readonly at = new Float32Array(3 * COUNT);
  private readonly shape = new Float32Array(4 * COUNT);
  private readonly tint = new Float32Array(4 * COUNT);
  private readonly along = new Float32Array(3 * COUNT);
  private readonly v = new Float32Array(3 * COUNT);
  private readonly age = new Float32Array(COUNT);
  private readonly life = new Float32Array(COUNT);
  private readonly kind = new Uint8Array(COUNT);
  private readonly base = new Float32Array(3 * COUNT); // taille, croissance, opacité
  private readonly floor = new Float32Array(COUNT);
  private next = 0;
  private readonly attributes: THREE.InstancedBufferAttribute[] = [];

  constructor() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const add = (name: string, a: Float32Array, n: number): void => {
      const b = new THREE.InstancedBufferAttribute(a, n);
      b.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, b);
      this.attributes.push(b);
    };
    add('at', this.at, 3);
    add('shape', this.shape, 4);
    add('tint', this.tint, 4);
    add('along', this.along, 3);
    g.instanceCount = COUNT;
    const m = new THREE.ShaderMaterial({ vertexShader: PARTICLE_VERTEX, fragmentShader: PARTICLE_FRAGMENT, uniforms: this.uniforms, transparent: true, depthWrite: false, fog: true });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  spawn(kind: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, alpha: number, life: number, r: number, g: number, b: number, soft: number): void {
    const k = this.next;
    this.next = (k + 1) % COUNT;
    this.at.set([x, y, z], 3 * k);
    this.v[3 * k] = vx;
    this.v[3 * k + 1] = vy;
    this.v[3 * k + 2] = vz;
    this.tint[4 * k] = r;
    this.tint[4 * k + 1] = g;
    this.tint[4 * k + 2] = b;
    this.tint[4 * k + 3] = soft;
    this.shape[4 * k + 1] = Math.random() * 6.28;
    this.base[3 * k] = size;
    this.base[3 * k + 1] = grow;
    this.base[3 * k + 2] = alpha;
    this.age[k] = 0;
    this.life[k] = life;
    this.kind[k] = kind;
    this.floor[k] = y - 0.02;
  }

  step(dt: number): void {
    for (let k = 0; k < COUNT; k++) {
      if (this.life[k] <= 0) continue;
      const t = (this.age[k] += dt) / this.life[k];
      if (t >= 1) {
        this.life[k] = 0;
        this.shape[4 * k] = this.shape[4 * k + 2] = 0;
        continue;
      }
      const kind = this.kind[k], o = 3 * k;
      if (kind <= Kind.dust) {
        const drag = Math.exp(-dt * 2.2);
        this.v[o] *= drag;
        this.v[o + 1] = this.v[o + 1] * drag + (kind === Kind.smoke ? 0.5 : -0.15) * dt;
        this.v[o + 2] *= drag;
      } else {
        this.v[o + 1] -= 9.81 * dt;
        if (this.at[o + 1] < this.floor[k] && this.v[o + 1] < 0) {
          this.v[o + 1] *= -0.3;
          this.v[o] *= 0.6;
          this.v[o + 2] *= 0.6;
        }
      }
      for (let i = 0; i < 3; i++) this.at[o + i] += this.v[o + i] * dt;
      const grow = this.base[o + 1];
      this.shape[4 * k] = this.base[o] + grow * (1 - Math.exp(-2.4 * t));
      this.shape[4 * k + 1] += dt * (k % 2 ? 0.5 : -0.5);
      const fade = kind <= Kind.dust ? Math.min(t * 8, 1) * (1 - t) * (1 - t) : 1 - t * t;
      this.shape[4 * k + 2] = this.base[o + 2] * fade;
      this.shape[4 * k + 3] = kind === Kind.spark ? 0.012 * Math.hypot(this.v[o], this.v[o + 1], this.v[o + 2]) : 0;
      this.along[o] = this.v[o];
      this.along[o + 1] = this.v[o + 1];
      this.along[o + 2] = this.v[o + 2];
    }
    for (const a of this.attributes) a.needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
    this.shape.fill(0);
  }
}

// ── Les marques au sol : un anneau de petits quadrilatères, une bande par roue ──

const QUADS = 3600;

class Marks {
  readonly mesh: THREE.Mesh;
  private readonly position = new Float32Array(12 * QUADS);
  private readonly color = new Float32Array(16 * QUADS);
  private next = 0;
  private from = QUADS;
  private to = -1;
  private readonly bands: { on: boolean; x: number; y: number; z: number; lx: number; ly: number; lz: number; rx: number; ry: number; rz: number; a: number }[] = [];

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.position, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.color, 4).setUsage(THREE.DynamicDrawUsage));
    const normal = new Float32Array(12 * QUADS);
    for (let k = 0; k < 4 * QUADS; k++) normal[3 * k + 1] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    const index = new Uint32Array(6 * QUADS);
    for (let k = 0; k < QUADS; k++) index.set([4 * k, 4 * k + 1, 4 * k + 2, 4 * k + 1, 4 * k + 3, 4 * k + 2], 6 * k);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.receiveShadow = true;
    for (let k = 0; k < 4 * MAX_CARS; k++) this.bands.push({ on: false, x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0, a: 0 });
  }

  /** La roue `id` est en (x, y, z), three.js ; (wx, wz) va vers sa gauche. `alpha` nul : la bande s'arrête. */
  lay(id: number, x: number, y: number, z: number, wx: number, wz: number, half: number, alpha: number, r: number, g: number, b: number): void {
    const s = this.bands[id];
    const gap = Math.hypot(x - s.x, z - s.z);
    if (alpha < 0.02 || gap > 4) {
      if (alpha < 0.02 && !s.on) return;
      s.on = alpha >= 0.02;
      if (!s.on) return;
      this.start(s, x, y, z, wx, wz, half, 0);
      return;
    }
    if (!s.on) {
      s.on = true;
      this.start(s, x, y, z, wx, wz, half, 0);
      return;
    }
    if (gap < 0.16) return;
    const k = this.next;
    this.next = (k + 1) % QUADS;
    const p = this.position, c = this.color;
    p[12 * k] = s.lx;
    p[12 * k + 1] = s.ly;
    p[12 * k + 2] = s.lz;
    p[12 * k + 3] = s.rx;
    p[12 * k + 4] = s.ry;
    p[12 * k + 5] = s.rz;
    const a0 = s.a;
    this.start(s, x, y, z, wx, wz, half, alpha);
    p[12 * k + 6] = s.lx;
    p[12 * k + 7] = s.ly;
    p[12 * k + 8] = s.lz;
    p[12 * k + 9] = s.rx;
    p[12 * k + 10] = s.ry;
    p[12 * k + 11] = s.rz;
    for (let v = 0; v < 4; v++) {
      c[16 * k + 4 * v] = r;
      c[16 * k + 4 * v + 1] = g;
      c[16 * k + 4 * v + 2] = b;
      c[16 * k + 4 * v + 3] = v < 2 ? a0 : alpha;
    }
    this.from = Math.min(this.from, k);
    this.to = Math.max(this.to, k);
  }

  private start(s: (typeof this.bands)[number], x: number, y: number, z: number, wx: number, wz: number, half: number, alpha: number): void {
    s.x = x;
    s.y = y;
    s.z = z;
    s.lx = x + wx * half;
    s.lz = z + wz * half;
    s.rx = x - wx * half;
    s.rz = z - wz * half;
    s.ly = s.ry = y + 0.012;
    s.a = alpha;
  }

  flush(): void {
    if (this.to < this.from) return;
    const g = this.mesh.geometry;
    for (const [name, size] of [['position', 12], ['color', 16]] as const) {
      const a = g.getAttribute(name) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(this.from * size, (this.to - this.from + 1) * size);
      a.needsUpdate = true;
    }
    this.from = QUADS;
    this.to = -1;
  }

  clear(): void {
    this.position.fill(0);
    this.color.fill(0);
    this.from = 0;
    this.to = QUADS - 1;
    for (const b of this.bands) b.on = false;
    this.flush();
  }
}

// ── Les flammes ──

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

class Flame {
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
}

/** La teinte de ce que soulève chaque revêtement, et la trace qu'il garde. */
const DUST: Readonly<Record<string, readonly [number, number, number]>> = { grass: [0.36, 0.34, 0.2], gravel: [0.62, 0.56, 0.47], gravelTrap: [0.66, 0.6, 0.5] };
const TRACK: Readonly<Record<string, readonly [number, number, number]>> = { grass: [0.1, 0.085, 0.045], gravel: [0.2, 0.175, 0.14], gravelTrap: [0.26, 0.23, 0.19] };
const CHIP: Readonly<Record<string, readonly [number, number, number]>> = { grass: [0.12, 0.17, 0.05], gravel: [0.36, 0.33, 0.29], gravelTrap: [0.46, 0.42, 0.36] };

export class Effects {
  readonly root = new THREE.Group();
  private readonly particles = new Particles();
  private readonly marks = new Marks();
  private readonly flames: Flame[][] = [];
  private readonly flash = new THREE.PointLight(0xff8c3a, 0, 7, 2);
  private readonly debt = new Float32Array(4 * MAX_CARS);
  private readonly physics: (CarPhysics | null)[] = [];
  private readonly outlets: THREE.Object3D[][] = [];
  private readonly q = new THREE.Quaternion();
  private readonly left = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor() {
    this.root.add(this.marks.mesh, this.particles.mesh, this.flash);
  }

  /** Une voiture entre : ses sorties d'échappement et ses pneus. */
  addCar(k: number, physics: CarPhysics, outlets: THREE.Object3D[]): void {
    this.physics[k] = physics;
    this.outlets[k] = outlets;
    this.flames[k] = outlets.map((o) => {
      const f = new Flame((o.userData.radius as number) ?? 0.03);
      o.add(f.group);
      return f;
    });
  }

  setLight(light: number): void {
    (this.particles.uniforms as Record<string, THREE.IUniform>).uLight.value = light;
  }

  /** Une détonation de la voiture k, de cette force (0 à 1) : une flamme à ses sorties. */
  pop(k: number, power: number): void {
    const list = this.flames[k];
    if (!list?.length) return;
    list.forEach((f, i) => {
      // D'une ligne double, les deux bouches ne crachent pas toujours ensemble.
      if (list.length > 1 && i !== 0 && Math.random() < 0.35) return;
      f.fire(clamp(power, 0.25, 1));
    });
    const o = this.outlets[k][0];
    o.getWorldPosition(this.flash.position);
    this.flash.intensity = 5 * power;
  }

  clear(): void {
    this.particles.clear();
    this.marks.clear();
    this.debt.fill(0);
  }

  step(view: Float64Array, dt: number): void {
    const cars = view[HEAD.cars];
    if (dt > 0) {
      for (let k = 0; k < cars; k++) {
        const p = this.physics[k];
        if (p) this.wheels(view, k, p, dt);
      }
    }
    for (const list of this.flames) if (list) for (const f of list) f.step(dt);
    this.flash.intensity *= Math.exp(-dt / 0.05);
    this.particles.step(dt);
    this.marks.flush();
  }

  private wheels(view: Float64Array, k: number, p: CarPhysics, dt: number): void {
    const o = carAt(k);
    const q = this.q.set(view[o + CAR.orientation + 1], view[o + CAR.orientation + 3], -view[o + CAR.orientation + 2], view[o + CAR.orientation]);
    const vx = view[o + CAR.velocity], vy = view[o + CAR.velocity + 1];
    const speed = Math.hypot(vx, vy, view[o + CAR.velocity + 2]);
    for (let i = 0; i < 4; i++) {
      const w = wheelAt(k, i), id = 4 * k + i;
      const contact = view[w + WHEEL.contact] > 0, load = view[w + WHEEL.load];
      const x = view[w + WHEEL.point], y = view[w + WHEEL.point + 2], z = -view[w + WHEEL.point + 1];
      const steer = view[w + WHEEL.steer];
      // La gauche de la roue : celle de la caisse, braquée.
      const left = this.left.set(-Math.sin(steer), 0, -Math.cos(steer)).applyQuaternion(q);
      const half = 0.5 * p.tyreWidth[i < 2 ? 0 : 1];
      if (!contact || load < 40) {
        this.marks.lay(id, x, y, z, left.x, left.z, half, 0, 0, 0, 0);
        continue;
      }
      const surface = GROUNDS[view[w + WHEEL.surface]] ?? 'asphalt';
      const sx = view[w + WHEEL.slipX], sy = view[w + WHEEL.slipY];
      const slip = Math.hypot(sx, sy);
      const loose = DUST[surface];
      const loadShare = clamp(load / 3500, 0, 1.6);
      // Les forces du pneu sont dans ses axes : la puissance dissipée au contact (W).
      const power = Math.abs(view[w + WHEEL.fx] * sx) + Math.abs(view[w + WHEEL.fy] * sy);
      if (loose) {
        const t = TRACK[surface];
        this.marks.lay(id, x, y, z, left.x, left.z, half, clamp(0.22 * loadShare + 0.07 * slip, 0, 0.6), t[0], t[1], t[2]);
        const effort = clamp(speed * 0.05 + slip * 0.16, 0, 3.2) * clamp(loadShare, 0.2, 1.2) * (surface === 'grass' ? 0.4 : 1);
        this.debt[id] += effort * 26 * dt;
        while (this.debt[id] > 1) {
          this.debt[id] -= 1;
          const spread = half * 1.6 * (Math.random() * 2 - 1);
          const px = x + left.x * spread, pz = z + left.z * spread;
          // Ce que le pneu jette : vers l'arrière du glissement, un peu au hasard.
          const back = this.v.set(1, 0, 0).applyQuaternion(q);
          const throwing = clamp(sx, -8, 14) * 0.22;
          const c = loose, d = CHIP[surface];
          if (Math.random() < 0.42) {
            const s = 0.01 + Math.random() * 0.016;
            this.particles.spawn(Kind.chip, px, y + 0.06, pz, vx * 0.35 - back.x * throwing * 2 + (Math.random() - 0.5) * 2.4, 1 + Math.random() * (1.4 + 0.08 * speed), -vy * 0.35 - back.z * throwing * 2 + (Math.random() - 0.5) * 2.4, s, 0, 1, 0.7 + Math.random() * 0.4, d[0] * 0.7, d[1] * 0.7, d[2] * 0.7, 0);
          } else {
            const shade = 0.85 + Math.random() * 0.3;
            this.particles.spawn(Kind.dust, px, y + 0.12, pz, vx * 0.22 - back.x * throwing + (Math.random() - 0.5) * 0.9, 0.25 + Math.random() * 0.6, -vy * 0.22 - back.z * throwing + (Math.random() - 0.5) * 0.9, 0.3, 1.1 + 0.03 * speed, clamp(0.1 + effort * 0.12, 0, 0.42), 0.9 + Math.random() * 0.9, c[0] * shade, c[1] * shade, c[2] * shade, 1);
          }
        }
      } else {
        // La gomme marque quand elle glisse et porte ; un roulement ordinaire ne laisse rien.
        const mark = clamp((slip - 0.9) / 5, 0, 1) * clamp(loadShare, 0.15, 1) * clamp(view[w + WHEEL.gripUsed] * 1.4 - 0.7, 0, 1);
        this.marks.lay(id, x, y, z, left.x, left.z, half, 0.7 * Math.sqrt(mark) * (mark > 0.004 ? 1 : 0), 0.012, 0.012, 0.013);
        const burn = clamp((power - 9000) / 45000, 0, 1) * clamp((slip - 1.6) / 2.5, 0, 1);
        this.debt[id] += burn * 52 * dt;
        while (this.debt[id] > 1) {
          this.debt[id] -= 1;
          const spread = half * (Math.random() * 2 - 1);
          const shade = 0.52 + Math.random() * 0.16;
          this.particles.spawn(Kind.smoke, x + left.x * spread, y + 0.1, z + left.z * spread, vx * 0.16 + (Math.random() - 0.5) * 0.8, 0.35 + Math.random() * 0.6, -vy * 0.16 + (Math.random() - 0.5) * 0.8, 0.2 + 0.15 * Math.random(), 1.4 + burn * 1.5, 0.05 + 0.16 * burn, 0.9 + Math.random() * 1.4, shade, shade, shade * 1.02, 1);
        }
      }
    }
  }

  /** Les contacts qui frottent : des étincelles de tôle. */
  sparks(a: Float64Array, view: Float64Array): void {
    const n = a[HEAD.sparks];
    const o = carAt(0);
    for (let k = 0; k < n; k++) {
      const s = SPARKS_AT + k * SPARK_SIZE;
      const slip = a[s + 6];
      if (slip < 5) continue;
      const count = Math.min(3, Math.floor(slip / 7) + 1);
      for (let i = 0; i < count; i++) {
        const heat = 0.6 + Math.random() * 0.4;
        this.particles.spawn(Kind.spark, a[s], a[s + 2], -a[s + 1], view[o + CAR.velocity] * (0.3 + 0.4 * Math.random()) + a[s + 3] * 2 + (Math.random() - 0.5) * 3, 0.8 + Math.random() * 2.2, -view[o + CAR.velocity + 1] * (0.3 + 0.4 * Math.random()) - a[s + 4] * 2 + (Math.random() - 0.5) * 3, 0.014, 0, 1, 0.25 + Math.random() * 0.35, 6 * heat, 3.2 * heat, 0.9 * heat, -1);
      }
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.particles.mesh.geometry.dispose();
    (this.particles.mesh.material as THREE.Material).dispose();
    this.marks.mesh.geometry.dispose();
    (this.marks.mesh.material as THREE.Material).dispose();
  }
}
