// La voiture dans three.js : les maillages de chaque niveau de détail, partagés entre les voitures d'un même garage, et une voiture qui
// prend la pose de la caisse et l'état de ses roues. Sans DOM : le showroom et le futur jeu s'en servent pareil.
import * as THREE from 'three';
import type { VehicleMount } from '#revforge';
import type { Lod } from './body/kit.ts';
import { buildCabin } from './cabin/cabin.ts';
import { buildChassis, columnFrame, type Chassis } from './chassis/build.ts';
import { buildPlatform } from './chassis/platform.ts';
import { CLOSED_DESIGNS, paintsOf } from './designs/index.ts';
import { GLOW, GLOWS, Soup } from './kit/soup.ts';
import { blurMaterial, glassMaterial, lensMaterial, paintMaterial, universalMaterial, type PaintSpec } from './materials.ts';
import { OPEN_DESIGNS } from './open/index.ts';
import { isOpen, isTwoWheeler, type CarPhysics } from './physics.ts';
import { restState, type CarVisualState } from './state.ts';

export const LODS: readonly Lod[] = [0, 1, 2, 3];

type MeshName = 'paint' | 'accent' | 'trim' | 'glass' | 'lens' | 'cabin' | 'platform' | 'rig' | 'blur';
/** Le groupe qui porte chaque maillage : la coque se soulève, la plateforme reste. */
const GROUP: Record<MeshName, 'shell' | 'cabin' | 'floor'> = { paint: 'shell', accent: 'shell', trim: 'shell', glass: 'shell', lens: 'shell', cabin: 'cabin', platform: 'floor', rig: 'floor', blur: 'floor' };

/** Ce qu'un niveau de détail a en commun entre les voitures de même carrosserie. */
export interface LodSet {
  lod: Lod;
  geometry: Partial<Record<MeshName, THREE.BufferGeometry>>;
  /** Les mêmes, doublés, pour l'ombre : construits à la première demande (`shadowOf`). */
  shadow?: Partial<Record<MeshName, THREE.BufferGeometry>>;
  chassis: Chassis;
  triangles: Partial<Record<MeshName, number>>;
  /** Le calcul (ms). */
  buildMs: number;
}

function toGeometry(s: Soup, skinned = false): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const n = s.vertices;
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(s.pos), 3));
  const nor = new Int16Array(n * 4), col = new Uint16Array(n * 4), srf = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      nor[4 * i + k] = Math.round(Math.max(-1, Math.min(1, s.nor[3 * i + k])) * 32767);
      col[4 * i + k] = Math.round(Math.max(0, Math.min(1, s.col[3 * i + k])) * 65535);
    }
    col[4 * i + 3] = 65535;
    for (let k = 0; k < 3; k++) srf[4 * i + k] = Math.round(Math.max(0, Math.min(1, s.srf[4 * i + k])) * 255);
    srf[4 * i + 3] = s.srf[4 * i + 3];
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(col, 4, true));
  g.setAttribute('surf', new THREE.BufferAttribute(srf, 4, true));
  if (skinned) {
    const idx = new Uint8Array(n * 4), w = new Uint16Array(n * 4);
    for (let i = 0; i < n; i++) {
      idx[4 * i] = s.skinI[2 * i];
      idx[4 * i + 1] = s.skinI[2 * i + 1];
      w[4 * i] = Math.round(s.skinW[2 * i] * 65535);
      w[4 * i + 1] = 65535 - w[4 * i];
    }
    g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4, true));
  }
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(s.idx) : new Uint16Array(s.idx), 1));
  g.computeBoundingSphere();
  return g;
}

/** Les soupes d'un niveau de détail, sans three.js : ce que les essais examinent. */
export function buildSoups(p: CarPhysics, lod: Lod): { soups: Partial<Record<MeshName, Soup>>; chassis: Chassis } {
  if (isOpen(p.body)) return OPEN_DESIGNS[p.body].build(p, lod);
  const d = CLOSED_DESIGNS[p.body].build(p, lod, p.style);
  const chassis = buildChassis(p, d.chassis, lod);
  buildCabin(d.kit, d.cabin, chassis.rig.soup, chassis.steeringWheel, chassis.driver, columnFrame(d.chassis));
  const platform = buildPlatform(p, d.platform, lod);
  const out = d.kit.out;
  const soups: Partial<Record<MeshName, Soup>> = { paint: out.paint, accent: out.accent, trim: out.trim, glass: out.glass, lens: out.lens, rig: chassis.rig.soup };
  if (lod >= 2) out.trim.merge(out.cabin).merge(platform);
  else {
    soups.cabin = out.cabin;
    soups.platform = platform;
  }
  if (lod <= 2) soups.blur = blurSoup(p, chassis, d.chassis.wheels.map((w) => ({ rim: w.rim, y: w.width * 0.46 - 0.006, color: w.face.color })));
  return { soups, chassis };
}

/** Les disques flous qui prennent la place des rayons à grande vitesse. `surf.w` : la roue. */
function blurSoup(p: CarPhysics, chassis: Chassis, wheels: { rim: number; y: number; color: number }[]): Soup {
  const s = new Soup();
  for (let i = 0; i < 4; i++) {
    const a = i < 2 ? 0 : 1, side = i % 2 === 0 ? 1 : -1;
    const w = wheels[a];
    const n = 40;
    const pos: number[] = [], nor: number[] = [], idx: number[] = [];
    const rings = [0.08, 0.35, 0.7, 0.965];
    for (const r of rings) for (let k = 0; k <= n; k++) {
      const t = (2 * Math.PI * k) / n;
      pos.push(p.axleX[a] + r * w.rim * Math.sin(t), side * (p.halfTrack[a] + w.y - 0.012 * (1 - r)), p.wheelZ[a] + r * w.rim * Math.cos(t));
      nor.push(0, side, 0);
    }
    for (let r = 0; r + 1 < rings.length; r++) for (let k = 0; k < n; k++) {
      const q = r * (n + 1) + k;
      if (side > 0) idx.push(q, q + n + 1, q + n + 2, q, q + n + 2, q + 1);
      else idx.push(q, q + n + 2, q + n + 1, q, q + 1, q + n + 2);
    }
    s.add({ p: pos, n: nor, i: idx }, { color: w.color, rough: 0.4, metal: 0.8, glow: i }, { bone: chassis.knuckles[i] });
  }
  return s;
}

/** Ce que la doublure d'une tôle rentre dans la voiture (m) : assez pour que la carrosserie ne se fasse pas d'ombre à elle-même. */
const LINING = 0.03;

/**
 * Le maillage qui porte l'ombre. Une carrosserie est faite de feuilles ouvertes, et une carte d'ombre n'en dessine que l'envers : vus du soleil, un
 * capot ou un toit laissaient passer le jour, au milieu de l'ombre. Chaque feuille reçoit ici sa doublure, un peu en dedans et retournée.
 */
function toShadow(from: THREE.BufferGeometry): THREE.BufferGeometry {
  const at = from.getAttribute('position'), nor = from.getAttribute('normal'), tri = from.getIndex()!.array;
  const n = at.count, m = tri.length, pos = new Float32Array(6 * n), idx = 2 * n > 65535 ? new Uint32Array(2 * m) : new Uint16Array(2 * m);
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      const v = at.getComponent(i, c);
      pos[3 * i + c] = v;
      pos[3 * (n + i) + c] = v - LINING * nor.getComponent(i, c);
    }
  }
  for (let k = 0; k < m; k += 3) {
    for (let q = 0; q < 3; q++) {
      idx[k + q] = tri[k + q];
      idx[m + k + q] = n + tri[k + 2 - q];
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/** Ce qui porte l'ombre à ce niveau, doublé à la première demande ; les roues, déjà pleines, portent la leur. */
export function shadowOf(set: LodSet): Partial<Record<MeshName, THREE.BufferGeometry>> {
  if (!set.shadow) {
    set.shadow = {};
    for (const name of SHADOW) {
      const g = set.geometry[name];
      if (g) set.shadow[name] = name === 'rig' ? g : toShadow(g);
    }
  }
  return set.shadow;
}

export function disposeSet(s: LodSet): void {
  for (const g of [...Object.values(s.geometry), ...Object.values(s.shadow ?? {})]) g.dispose();
}

/** Le garage : il garde les maillages des carrosseries déjà construites. */
export class Garage {
  private readonly sets = new Map<string, LodSet>();

  lodSet(p: CarPhysics, lod: Lod): LodSet {
    const key = `${lod}|${JSON.stringify(p)}`;
    const known = this.sets.get(key);
    if (known) return known;
    const t0 = performance.now();
    const { soups, chassis } = buildSoups(p, lod);
    const geometry: LodSet['geometry'] = {}, triangles: LodSet['triangles'] = {};
    for (const [name, s] of Object.entries(soups) as [MeshName, Soup][]) {
      if (s.triangles === 0) continue;
      geometry[name] = toGeometry(s, name === 'rig' || name === 'blur');
      triangles[name] = s.triangles;
    }
    const set: LodSet = { lod, geometry, chassis, triangles, buildMs: performance.now() - t0 };
    this.sets.set(key, set);
    return set;
  }

  dispose(): void {
    for (const s of this.sets.values()) disposeSet(s);
    this.sets.clear();
  }
}

/** Un squelette dont les matrices sont écrites par le calcul des liaisons, sans objets three.js. */
class RigSkeleton extends THREE.Skeleton {
  constructor(count: number) {
    super(Array.from({ length: count }, () => new THREE.Bone()));
  }
  override update(): void {
    if (this.boneTexture) this.boneTexture.needsUpdate = true;
  }
}

/** Ce qui porte ombre : la carrosserie fermée par ses vitres et par son plancher, et les roues. */
const SHADOW: ReadonlySet<MeshName> = new Set(['paint', 'accent', 'trim', 'glass', 'platform', 'rig'] as const);

export interface CarOptions {
  paint?: PaintSpec;
  castShadow?: boolean;
  /** Le niveau de détail qui porte l'ombre quand la voiture est vue de plus près (2 par défaut) : l'ombre n'a pas besoin des vis. */
  shadowLod?: Lod;
  /** Le niveau de détail au départ. */
  lod?: Lod;
}

/** L'écart de charge d'une voiture : ce qu'elle demande au rendu. */
export interface CarStats {
  lod: Lod;
  triangles: number;
  drawCalls: number;
  meshes: Partial<Record<MeshName, number>>;
  buildMs: number;
}

interface Level {
  set: LodSet;
  groups: Record<'shell' | 'cabin' | 'floor', THREE.Group>;
  meshes: Partial<Record<MeshName, THREE.Mesh>>;
  skeleton: RigSkeleton;
  shadow?: { rig: Chassis['rig']; skeleton: RigSkeleton };
}

export class CarModel {
  /** La pose de la caisse : l'origine est le centre de gravité suspendu (VehicleOutput.body). */
  readonly root = new THREE.Group();
  /** Le repère de la voiture (x avant, y gauche, z haut ; au sol, au milieu de la longueur) : ce qu'on y accroche suit la caisse. */
  readonly frame = new THREE.Group();
  /** Un point d'ancrage par sortie d'échappement, `exhaust_outlet_0`… : à la bouche, +x vers l'arrière de la voiture (le sens du jet). */
  readonly exhaustOutlets: THREE.Object3D[] = [];
  /** Les phares (`headlight_0`…), un de chaque côté, ou un seul au milieu : au centre de ce qui s'y allume, +x vers l'avant. Une monoplace n'en a pas. */
  readonly headlights: THREE.Object3D[] = [];
  readonly state: CarVisualState;
  private readonly levels = new Map<Lod, Level>();
  private current: Lod;
  private readonly glow = { value: new Float32Array(GLOWS) };
  private readonly blur = { value: new THREE.Vector4() };
  private readonly shadowOnly = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  private readonly materials: { paint: THREE.MeshPhysicalMaterial; accent: THREE.MeshPhysicalMaterial; trim: THREE.MeshStandardMaterial; inner: THREE.MeshStandardMaterial; rig: THREE.MeshStandardMaterial; glass: THREE.MeshPhysicalMaterial; lens: THREE.MeshPhysicalMaterial; blur: THREE.Material };
  private explodeAmount = 0;
  private ghostAmount = 0;

  constructor(
    readonly physics: CarPhysics,
    private readonly garage: Garage,
    private readonly options: CarOptions = {},
  ) {
    this.state = restState(physics);
    const paint = options.paint ?? paintsOf(physics.body, physics.style)[0];
    this.materials = {
      paint: paintMaterial(0xffffff, 0, 0),
      accent: paintMaterial(0xffffff, 0, 0),
      trim: universalMaterial(this.glow),
      inner: universalMaterial(this.glow),
      rig: universalMaterial(this.glow),
      glass: glassMaterial(),
      lens: lensMaterial(),
      blur: blurMaterial(this.blur),
    };
    // De loin, chaque feuille porte ombre des deux côtés : rien n'y reçoit l'ombre, donc rien ne se la fait à soi-même (de près, `toShadow`).
    for (const m of [this.materials.paint, this.materials.accent, this.materials.trim, this.materials.glass]) m.shadowSide = THREE.DoubleSide;
    this.setPaint(paint);
    // Du repère de Revforge (z vers le haut) à celui de three.js (y vers le haut).
    const iso = new THREE.Group();
    iso.rotation.x = -Math.PI / 2;
    this.frame.position.set(-physics.offset[0], -physics.offset[1], -physics.offset[2]);
    iso.add(this.frame);
    this.root.add(iso);
    physics.outlets.forEach((o, k) => {
      const a = new THREE.Object3D();
      a.name = `exhaust_outlet_${k}`;
      a.position.set(...o.at);
      a.rotation.z = Math.PI;
      a.userData.radius = o.radius;
      this.frame.add(a);
      this.exhaustOutlets.push(a);
    });
    this.current = options.lod ?? 0;
    this.setLod(this.current);
    headlightSpots(this.frame, this.materials.blur).forEach((at, k) => {
      const a = new THREE.Object3D();
      a.name = `headlight_${k}`;
      a.position.copy(at);
      this.frame.add(a);
      this.headlights.push(a);
    });
  }

  /** Pose la caisse : position et quaternion (w, x, y, z) du monde de Revforge. */
  setPose(position: readonly number[], orientation: readonly number[]): void {
    this.root.position.set(position[0], position[2], -position[1]);
    this.root.quaternion.set(orientation[1], orientation[3], -orientation[2], orientation[0]);
  }

  get lod(): Lod {
    return this.current;
  }

  setLod(lod: Lod): void {
    if (!this.levels.has(lod)) this.levels.set(lod, this.buildLevel(lod));
    for (const [k, l] of this.levels) for (const g of Object.values(l.groups)) g.visible = k === lod;
    this.current = lod;
    this.update(this.state);
  }

  /** Choisit le niveau d'après la hauteur de la voiture à l'écran (pixels), avec une marge pour ne pas hésiter. */
  selectLod(camera: THREE.PerspectiveCamera, viewportHeight: number): Lod {
    const d = Math.max(0.5, camera.position.distanceTo(this.root.position));
    const pixels = (this.physics.height * viewportHeight) / (2 * d * Math.tan((camera.fov * Math.PI) / 360));
    const bounds = [210, 85, 30];
    let want = bounds.findIndex((b) => pixels > b);
    if (want < 0) want = 3;
    if (want !== this.current) {
      const edge = bounds[Math.min(want, this.current)];
      if (Math.abs(pixels - edge) > edge * 0.08) this.setLod(want as Lod);
    }
    return this.current;
  }

  /** Le rayon où tout ce qui bouge tient (m) : celui de la voiture ; le pilote d'une moto, tombé, peut rouler loin d'elle. */
  private get reach(): number {
    return isTwoWheeler(this.physics.body) ? 40 : this.physics.length * 0.75;
  }

  private buildLevel(lod: Lod): Level {
    const set = this.garage.lodSet(this.physics, lod);
    const groups = { shell: new THREE.Group(), cabin: new THREE.Group(), floor: new THREE.Group() };
    const meshes: Level['meshes'] = {};
    const skeleton = new RigSkeleton(set.chassis.rig.bones.length);
    // De près, la voiture reçoit les ombres : la sienne vient d'un maillage à part. De loin, elle n'en reçoit pas, et porte la sienne elle-même.
    const caster = Math.max(this.options.shadowLod ?? 2, lod) as Lod;
    const proxy = (this.options.castShadow ?? true) && lod <= 1;
    for (const [name, g] of Object.entries(set.geometry) as [MeshName, THREE.BufferGeometry][]) {
      const m = this.materials;
      const material = { paint: m.paint, accent: m.accent, trim: m.trim, glass: m.glass, lens: m.lens, cabin: m.inner, platform: m.rig, rig: m.rig, blur: m.blur }[name];
      let mesh: THREE.Mesh;
      if (name === 'rig' || name === 'blur') {
        const s = new THREE.SkinnedMesh(g, material);
        s.bindMode = THREE.DetachedBindMode;
        s.bind(skeleton, new THREE.Matrix4());
        s.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0.5), this.reach);
        mesh = s;
      } else mesh = new THREE.Mesh(g, material);
      mesh.name = `${this.physics.body}_${name}_lod${lod}`;
      const solid = name !== 'glass' && name !== 'lens' && name !== 'blur';
      // Les vitres portent ombre aussi : la voiture assombrit le sol d'un seul tenant, sans jour par ses fenêtres.
      mesh.castShadow = !proxy && (this.options.castShadow ?? true) && SHADOW.has(name);
      mesh.receiveShadow = solid && lod <= 1;
      if (name === 'glass') mesh.renderOrder = 2;
      if (name === 'lens') mesh.renderOrder = 1;
      groups[GROUP[name]].add(mesh);
      meshes[name] = mesh;
    }
    let shadow: Level['shadow'];
    if (proxy) {
      // L'ombre vient d'un niveau plus simple, invisible à l'image.
      const low = this.garage.lodSet(this.physics, caster);
      const bones = new RigSkeleton(low.chassis.rig.bones.length), casting = shadowOf(low);
      for (const name of SHADOW) {
        const g = casting[name];
        if (!g) continue;
        let m: THREE.Mesh;
        if (name === 'rig') {
          const s = new THREE.SkinnedMesh(g, this.shadowOnly);
          s.bindMode = THREE.DetachedBindMode;
          s.bind(bones, new THREE.Matrix4());
          s.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0.5), this.reach);
          m = s;
        } else m = new THREE.Mesh(g, this.shadowOnly);
        m.name = `${this.physics.body}_${name}_shadow`;
        m.castShadow = true;
        groups[GROUP[name]].add(m);
      }
      shadow = { rig: low.chassis.rig, skeleton: bones };
    }
    for (const g of Object.values(groups)) this.frame.add(g);
    return { set, groups, meshes, skeleton, shadow };
  }

  /** Chaque matériau que la lumière touche : une scène à elle (un tunnel) y ajoute la sienne. `inside` : l'habitacle. */
  eachMaterial(f: (m: THREE.Material, inside: boolean) => void): void {
    for (const [name, m] of Object.entries(this.materials)) f(m, name === 'inner');
  }

  setPaint(p: PaintSpec): void {
    const { paint, accent } = this.materials;
    for (const [m, c, metal, flake] of [[paint, p.color, p.metal, p.flake], [accent, p.accent ?? p.color, p.accent === undefined ? p.metal : 0.1, p.accent === undefined ? p.flake : 0]] as const) {
      m.color.setHex(c);
      m.metalness = metal * 0.85;
      m.roughness = metal > 0.1 ? 0.4 : 0.5;
      (m.userData.uFlake as { value: number }).value = flake;
    }
  }

  /** La voiture prend l'état de ses roues et de ses commandes. À appeler à chaque image. */
  update(state: CarVisualState): void {
    const level = this.levels.get(this.current);
    if (!level) return;
    const { rig } = level.set.chassis;
    rig.update(state);
    rig.write(level.skeleton.boneMatrices as Float32Array, this.explodeAmount);
    if (level.shadow) {
      level.shadow.rig.update(state);
      level.shadow.rig.write(level.shadow.skeleton.boneMatrices as Float32Array, this.explodeAmount);
    }
    const g = this.glow.value;
    g[GLOW.head] = state.lights ? 5 : 0.02;
    g[GLOW.drl] = state.lights ? 3.2 : 0.03;
    g[GLOW.tail] = state.lights ? 0.3 : 0.01;
    g[GLOW.stop] = state.brake > 0.02 ? 1.05 : 0.0;
    // De loin, un feu n'est plus qu'une tache : veilleuse et stop s'y ajoutent.
    g[GLOW.farTail] = g[GLOW.tail] * 0.7 + g[GLOW.stop];
    g[GLOW.farHead] = state.lights ? 2.2 : 0.02;
    g[GLOW.reverse] = state.reverse ? 4 : 0;
    g[GLOW.indicator] = state.indicatorLeft || state.indicatorRight ? 4 : 0;
    g[GLOW.dash] = state.lights ? 0.3 : 0.06;
    // Les disques : une lueur par essieu suffit à l'œil (le plus chaud des deux).
    g[GLOW.heat] = Math.max(...state.wheels.map((w) => w.heat));
    for (let i = 0; i < 4; i++) {
      const perFrame = Math.abs(state.wheels[i].omega) / 60;
      this.blur.value.setComponent(i, Math.min(Math.max((perFrame - 0.3) / 0.5, 0), 1));
    }
    if (level.meshes.blur) level.meshes.blur.visible = this.blur.value.manhattanLength() > 0.01;
  }

  /** La carrosserie s'efface (0 opaque, 1 presque invisible) : on voit la mécanique. */
  setGhost(a: number): void {
    this.ghostAmount = a;
    const { paint, accent, trim, inner, glass, lens } = this.materials;
    const o = 1 - 0.93 * a;
    for (const m of [paint, accent, trim, inner]) {
      const was = m.transparent;
      m.transparent = a > 0.01;
      m.opacity = o;
      m.depthWrite = a <= 0.01;
      if (was !== m.transparent) m.needsUpdate = true;
    }
    glass.opacity = 0.5 * (1 - 0.85 * a);
    lens.opacity = 1 - 0.8 * a;
    for (const l of this.levels.values()) for (const g of [l.groups.shell]) g.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.name.includes('_glass_lod') || o.name.includes('_lens_')) return;
      if (o.userData.casts === undefined) o.userData.casts = o.castShadow;
      o.castShadow = a < 0.5 && (o.userData.casts as boolean);
    });
  }
  get ghost(): number {
    return this.ghostAmount;
  }

  /** La vue éclatée (0 à 1) : la coque se lève, l'habitacle aussi, les trains s'écartent. */
  setExplode(a: number): void {
    this.explodeAmount = a;
    for (const l of this.levels.values()) {
      l.groups.shell.position.z = 1.75 * a * (0.6 + 0.4 * this.physics.height);
      l.groups.cabin.position.z = 0.9 * a;
    }
    this.update(this.state);
  }

  stats(lod: Lod): CarStats {
    const set = this.garage.lodSet(this.physics, lod);
    const meshes = set.triangles;
    const names = Object.keys(meshes) as MeshName[];
    return { lod, triangles: names.reduce((a, n) => a + (n === 'blur' ? 0 : meshes[n]!), 0), drawCalls: names.filter((n) => n !== 'blur').length, meshes, buildMs: set.buildMs };
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const m of Object.values(this.materials)) m.dispose();
    this.shadowOnly.dispose();
    for (const l of this.levels.values()) {
      l.skeleton.dispose();
      l.shadow?.skeleton.dispose();
    }
  }
}

/** Où sont les phares : le centre des sommets qui s'allument devant, côté gauche, côté droit, ou au milieu. Le disque d'une jante qui tourne n'en est
 *  pas : là où les autres maillages ont leur voyant, il a le numéro de sa roue. */
function headlightSpots(frame: THREE.Object3D, blur: THREE.Material): THREE.Vector3[] {
  const sums = [GLOW.head, GLOW.farHead].map(() => [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)]);
  frame.traverse((o) => {
    const surf = o instanceof THREE.Mesh && o.material !== blur && o.geometry.getAttribute('surf');
    if (!surf || surf.itemSize < 4) return;
    const at = (o as THREE.Mesh).geometry.getAttribute('position');
    for (let i = 0; i < at.count; i++) {
      const look = Math.round(surf.getW(i) * 255);
      const sum = look === GLOW.head ? sums[0] : look === GLOW.farHead ? sums[1] : null;
      if (sum && at.getX(i) > 0) sum[at.getY(i) > 0 ? 0 : 1].add(new THREE.Vector4(at.getX(i), at.getY(i), at.getZ(i), 1));
    }
  });
  const [left, right] = sums.find((s) => s.some((v) => v.w > 0)) ?? sums[0];
  const spots = [left, right].filter((v) => v.w > 0).map((v) => new THREE.Vector3(v.x, v.y, v.z).divideScalar(v.w));
  return spots.length === 2 && spots[0].y - spots[1].y < 0.24 ? [spots[0].add(spots[1]).multiplyScalar(0.5)] : spots;
}

/** Le montage d'un véhicule déjà lu : pour le jeu, qui garde sa poignée. */
export type { VehicleMount };
