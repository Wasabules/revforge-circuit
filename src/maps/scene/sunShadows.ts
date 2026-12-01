// Les ombres du soleil, dessinées : trois cascades (voir cascades.ts), leurs cartes et leurs passes.
//
// Ce qui ne bouge pas (bâti, arbres, rochers) est dessiné ici, par tranches, dans une carte de rechange qui prend la place de l'autre une fois finie.
// Ce qui bouge (voitures, objets renversables : tout ce qui porte ombre dans la scène) est dessiné à chaque image par three, par-dessus une copie de
// cette carte : toujours dans la première cascade, dans la deuxième quand quelque chose y bouge (une autre voiture, un objet renversé), jamais dans la
// troisième, trop loin pour qu'on l'y voie.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { ShadowLevel } from '../types.ts';
import { Follower, LEVELS, between, cascadeSizes, fadeOf, fromLight, lightAxes, slice, toLight, wanted, type CascadeSize, type LightAxes, type Spot } from './cascades.ts';
import { CASCADES, SUN, installSunChunks } from './sunChunks.ts';

/** Ce qui porte ombre sans bouger. */
export interface ShadowSource {
  /** Les maillages à dessiner dans la cascade k pour cette boîte, posés dans le repère du monde. `userData.weight` : leur coût, en triangles. */
  collect(k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void;
  /** Appelle `each` pour chacun de ses objets qui ont quitté leur place (repère de la carte) ; `fresh` : depuis le dernier appel. */
  loose?(each: (p: readonly number[], fresh: boolean) => void): void;
}

/** Une carte d'ombre : seize bits de profondeur, et le moins de couleur possible (three en veut une). */
function depthTarget(c: CascadeSize, reversed: boolean, name: string): THREE.WebGLRenderTarget {
  const t = new THREE.WebGLRenderTarget(c.n, c.m, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, stencilBuffer: false });
  const d = new THREE.DepthTexture(c.n, c.m, THREE.UnsignedShortType);
  d.compareFunction = reversed ? THREE.GreaterEqualCompare : THREE.LessEqualCompare;
  d.minFilter = d.magFilter = THREE.LinearFilter;
  d.name = name;
  t.depthTexture = d;
  return t;
}

/** Copie la profondeur d'une carte dans une autre, qui reste la cible. (copyTextureToTexture interroge l'état de WebGL à chaque copie.) */
function copyDepth(r: THREE.WebGLRenderer, from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget): void {
  const gl = r.getContext() as WebGL2RenderingContext;
  const buffer = (t: THREE.WebGLRenderTarget): WebGLFramebuffer => (r.properties.get(t) as { __webglFramebuffer: WebGLFramebuffer }).__webglFramebuffer;
  r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, buffer(from));
  r.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, buffer(to));
  gl.blitFramebuffer(0, 0, from.width, from.height, 0, 0, to.width, to.height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  r.state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  r.setRenderTarget(to);
}

const triangles = (m: THREE.Mesh): number => {
  const weight = m.userData.weight as number | undefined;
  if (weight !== undefined) return weight;
  const g = m.geometry;
  const n = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  return m instanceof THREE.InstancedMesh ? n * m.count : n;
};

/** La caméra d'une boîte, dans le repère du monde (y vers le haut). */
function placeCamera(cam: THREE.OrthographicCamera, c: CascadeSize, box: Readonly<Spot>, a: LightAxes): void {
  const p = fromLight(a, box), d = a.w;
  cam.left = -c.hu;
  cam.right = c.hu;
  cam.top = c.hv;
  cam.bottom = -c.hv;
  cam.near = 0;
  cam.far = 2 * c.depth;
  cam.position.set(p[0] + d[0] * c.depth, p[2] + d[2] * c.depth, -(p[1] + d[1] * c.depth));
  cam.lookAt(p[0], p[2], -p[1]);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
}

class Cascade {
  readonly follower: Follower;
  readonly want: Spot = { u: 0, v: 0, w: 0 };
  private readonly camera = new THREE.OrthographicCamera();
  private front: THREE.WebGLRenderTarget;
  private back: THREE.WebGLRenderTarget;
  /** La copie où three ajoute ce qui bouge. */
  private readonly live: THREE.WebGLRenderTarget | null;
  private readonly meshes: THREE.Mesh[] = [];
  private at = 0;
  private cleared = false;
  private readonly frustum: () => THREE.Frustum;

  constructor(readonly k: number, readonly size: CascadeSize, readonly light: THREE.DirectionalLight, reversed: boolean, private readonly owner: SunShadows) {
    this.follower = new Follower(size);
    this.front = depthTarget(size, reversed, `ombre_${k}a`);
    this.back = depthTarget(size, reversed, `ombre_${k}b`);
    this.live = k < CASCADES - 1 ? depthTarget(size, reversed, `ombre_${k}`) : null;
    const s = light.shadow;
    s.mapSize.set(size.n, size.m);
    s.normalBias = 0.04;
    this.setLive(k === 0);
    // three vide la carte, demande la boîte de vue, puis dessine : la copie du décor se pose entre les deux.
    this.frustum = s.getFrustum;
    if (this.live) s.getFrustum = () => {
      const r = owner.renderer;
      if (r && this.live && this.follower.front) copyDepth(r, this.front, this.live);
      return this.frustum.call(s);
    };
  }

  /** La carte lue : la copie où three ajoute ce qui bouge, ou le décor seul. */
  setLive(on: boolean): void {
    const s = this.light.shadow;
    s.autoUpdate = on && this.live !== null;
    s.needsUpdate = false;
    s.map = on && this.live ? this.live : this.front;
  }

  /** Avance d'au plus `budget` triangles ; rend ce qui a été dessiné. */
  advance(r: THREE.WebGLRenderer, dt: number, budget: number): number {
    const step = this.follower.step(this.want, dt);
    if (step === 'rest') return 0;
    const box = this.follower.next!;
    // Une boîte neuve : sa liste, sa caméra.
    if (this.box !== box) {
      this.box = box;
      this.meshes.length = 0;
      for (const s of this.owner.sources) s.collect(this.k, this.size, box, this.owner.axes, this.meshes);
      this.at = 0;
      this.cleared = false;
      placeCamera(this.camera, this.size, box, this.owner.axes);
    }
    const weigh = (i: number): number => triangles(this.meshes[i]);
    // Plus ce qu'on lit approche du bord, plus on se presse : mieux vaut deux tranches un peu plus longues qu'une carte entière d'un coup.
    const hurry = 1 + 3 * Math.min(1, Math.max(0, (this.follower.strain(this.want) - 0.65) / 0.3));
    const end = step === 'now' ? this.meshes.length : slice(this.meshes.length, this.at, budget * hurry, weigh);
    let spent = 0;
    for (let i = this.at; i < end; i++) spent += weigh(i);
    this.owner.draw(r, this.back, this.camera, this.meshes.slice(this.at, end), !this.cleared);
    this.cleared = true;
    this.at = end;
    if (end >= this.meshes.length) {
      [this.front, this.back] = [this.back, this.front];
      this.follower.done();
      this.box = null;
      this.setLive(this.light.shadow.autoUpdate);
      this.place();
    }
    return spent;
  }
  private box: Spot | null = null;

  /** La lumière à la place de la boîte lue : three y dessine ce qui bouge. */
  private place(): void {
    const { axes } = this.owner, p = fromLight(axes, this.follower.front!), d = axes.w, l = this.light;
    l.target.position.set(...p);
    l.position.set(p[0] + d[0] * this.size.depth, p[1] + d[1] * this.size.depth, p[2] + d[2] * this.size.depth);
    const c = l.shadow.camera;
    Object.assign(c, { left: -this.size.hu, right: this.size.hu, top: this.size.hv, bottom: -this.size.hv, near: 0, far: 2 * this.size.depth });
    c.updateProjectionMatrix();
    l.updateWorldMatrix(true, false);
    l.target.updateWorldMatrix(true, false);
  }

  dispose(): void {
    const s = this.light.shadow;
    s.getFrustum = this.frustum as typeof s.getFrustum;
    s.map = null;
    s.autoUpdate = s.needsUpdate = false;
    for (const t of [this.front, this.back, this.live]) {
      t?.depthTexture?.dispose();
      t?.dispose();
    }
  }
}

export interface SunOptions {
  direction: V3;
  color: THREE.Color;
  power: number;
  /** La pénombre voulue de près (m). */
  soft: number;
  /** La densité de la brume (1/m) : au-delà de ce qu'elle laisse voir, pas d'ombre. */
  fog: number;
}

export class SunShadows {
  readonly root = new THREE.Group();
  /** Le soleil ; les deux autres lumières n'éclairent pas (voir sunChunks.ts) : elles portent leur carte. */
  readonly lights: THREE.DirectionalLight[] = [];
  readonly axes: LightAxes;
  readonly sources: ShadowSource[] = [];
  renderer: THREE.WebGLRenderer | null = null;
  level: ShadowLevel = 'off';
  private readonly o: SunOptions;
  private cascades: (Cascade | null)[] = [];
  private stale = true;
  private readonly batch = new THREE.Scene();
  private seconds = -1;
  private readonly look = new THREE.Vector3();

  constructor(o: SunOptions) {
    installSunChunks();
    this.o = o;
    this.axes = lightAxes(o.direction);
    for (let k = 0; k < CASCADES; k++) {
      const l = new THREE.DirectionalLight(o.color, k === 0 ? o.power : 0);
      l.name = k === 0 ? 'soleil' : `ombre_${k}`;
      // Toujours trois lumières à ombre : changer de niveau en jouant ne recompile rien.
      l.castShadow = true;
      l.shadow.autoUpdate = false;
      l.position.set(...o.direction).multiplyScalar(200);
      this.lights.push(l);
      this.root.add(l, l.target);
    }
    this.batch.matrixWorldAutoUpdate = false;
    this.batch.name = 'ombres';
  }

  setLevel(level: ShadowLevel): void {
    if (level === this.level && !this.stale) return;
    this.level = level;
    this.stale = true;
  }

  private rebuild(r: THREE.WebGLRenderer): void {
    this.stale = false;
    this.clear();
    if (this.level === 'off') return;
    const reversed = r.state.buffers.depth.getReversed?.() === true;
    this.cascades = cascadeSizes(this.level, this.o.direction[2], this.o.fog, this.o.soft).map((c, k) => (c ? new Cascade(k, c, this.lights[k], reversed, this) : null));
  }

  private clear(): void {
    for (const c of this.cascades) c?.dispose();
    this.cascades = [];
  }

  /** À chaque image, avant le dessin. `focus` : la voiture ; `eye` et le regard : la caméra. Repère de la carte, sauf la caméra. */
  update(r: THREE.WebGLRenderer, camera: THREE.Camera, focus: V3, seconds: number): void {
    this.renderer = r;
    if (this.stale) this.rebuild(r);
    const dt = this.seconds < 0 ? 0 : Math.min(0.1, Math.max(0, seconds - this.seconds));
    this.seconds = seconds;
    if (this.level === 'off') {
      SUN[31] = 0;
      return;
    }
    const e = camera.matrixWorld.elements;
    camera.getWorldDirection(this.look);
    const eye: V3 = [e[12], -e[14], e[13]], look: V3 = [this.look.x, -this.look.z, this.look.y];
    this.watch();
    let budget = LEVELS[this.level].budget;
    for (const c of this.cascades) {
      if (!c) continue;
      wanted(this.axes, c.size, eye, look, focus, c.want);
      budget -= c.advance(r, dt, Math.max(1, budget));
    }
    this.share(r.state.buffers.depth.getReversed?.() === true);
  }

  /** La deuxième cascade n'ajoute ce qui bouge que s'il y a quelque chose : une autre voiture, un objet renversé, au-delà de la première. */
  private watch(): void {
    const near = this.cascades[0], mid = this.cascades[1];
    if (!mid || !near) return;
    let moving = false;
    const inRing = (x: number, y: number, z: number): boolean => {
      const s = toLight(this.axes, x, y, z, this.spot), a = near.want, b = mid.want;
      // Une marge : la taille d'une voiture, et son ombre.
      const du = Math.abs(s.u - b.u), dv = Math.abs(s.v - b.v);
      return du < mid.size.ru + 8 && dv < mid.size.rv + 8 && (Math.abs(s.u - a.u) > 0.5 * near.size.ru || Math.abs(s.v - a.v) > 0.5 * near.size.rv);
    };
    for (const s of this.sources) s.loose?.((p, fresh) => {
      if (fresh) mid.follower.refresh();
      moving ||= inRing(p[0], p[1], p[2]);
    });
    // Les voitures sont posées à même la scène, à côté de la carte.
    let host: THREE.Object3D = this.root;
    while (host.parent && !(host.parent instanceof THREE.Scene)) host = host.parent;
    for (const o of host.parent?.children ?? []) {
      if (moving) break;
      if (o === host || !o.visible || !inRing(o.position.x, -o.position.z, o.position.y)) continue;
      o.traverse((m) => (moving ||= m.castShadow));
    }
    mid.setLive(moving);
  }
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };

  /** Les nombres que lisent les nuanceurs. */
  private share(reversed: boolean): void {
    const near = this.cascades[0]!, a = near.follower.front!;
    SUN.set(fadeOf(near.size, a, near.want), 0);
    for (let k = 1; k < CASCADES; k++) {
      const c = this.cascades[k];
      if (!c) {
        // Pas de cascade ici : on passe à la suivante.
        SUN.set([-9, -9, 9, 9], 4 * k);
        SUN.fill(0, 4 + 8 * k, 12 + 8 * k);
        continue;
      }
      const b = c.follower.front!;
      SUN.set(fadeOf(c.size, b, c.want), 4 * k);
      const [s, o] = between(near.size, a, c.size, b, reversed);
      SUN.set(s, 4 + 8 * k);
      SUN.set(o, 8 + 8 * k);
      SUN[28 + k] = c.size.n;
    }
    SUN[15] = near.size.bias / (2 * near.size.depth);
    for (let k = 1; k < CASCADES; k++) {
      const c = this.cascades[k];
      SUN[15 + 4 * k] = c ? c.size.bias / (2 * c.size.depth) : 0;
    }
    SUN[28] = near.size.n;
    SUN[31] = 1;
    SUN[32] = near.size.m / near.size.n;
    SUN[33] = LEVELS[this.level as Exclude<ShadowLevel, 'off'>].kernel;
  }

  /** Dessine ces maillages dans une carte, sans rien changer au reste du rendu. */
  draw(r: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, camera: THREE.Camera, meshes: THREE.Mesh[], clear: boolean): void {
    const was = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel(), auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(target);
    if (clear) r.clear(true, true, false);
    if (meshes.length) {
      (this.batch as { children: THREE.Object3D[] }).children = meshes;
      r.render(this.batch, camera);
    }
    r.setRenderTarget(was, face, mip);
    r.autoClear = auto;
  }

  dispose(): void {
    this.clear();
    SUN[31] = 0;
    for (const l of this.lights) l.dispose();
  }
}
