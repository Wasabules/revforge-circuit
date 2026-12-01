// Le squelette d'un décor : le sol en tuiles, le ciel, et tout ce qu'on y ajoute, dans un groupe tourné (z vers le haut dedans, y vers le haut dehors).
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapScene, MapSceneOptions } from '../types.ts';
import type { LodTile } from './groundMesh.ts';
import type { GroundMaterial } from './groundMaterial.ts';
import type { Sky } from './sky.ts';

/** Rend la main à la page entre deux étapes d'une construction. */
export const breathe = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

export interface Layer {
  object?: THREE.Object3D;
  /** `eye` : l'œil dans le repère de la carte. */
  update?(eye: THREE.Vector3, camera: THREE.PerspectiveCamera, seconds: number): void;
  aim?(focus: V3): void;
  dispose?(): void;
}

export class BaseScene implements MapScene {
  readonly root = new THREE.Group();
  readonly sky: Sky;
  readonly options: MapSceneOptions;
  private readonly terrain: LodTile[] = [];
  private readonly ribbons: LodTile[] = [];
  private readonly layers: Layer[] = [];
  private readonly eye = new THREE.Vector3();
  private ground: GroundMaterial | null = null;
  private terrainSteps: number[] = [150, 330, 700];
  private ribbonSteps: number[] = [110, 260];
  private propSetter: ((index: number, p: V3, q: readonly [number, number, number, number]) => void) | null = null;

  constructor(sky: Sky, options: MapSceneOptions) {
    this.sky = sky;
    this.options = options;
    this.root.rotation.x = -Math.PI / 2;
    this.root.updateMatrixWorld();
    this.root.add(sky.root);
    const k = options.quality === 'low' ? 0.6 : options.quality === 'high' ? 1.4 : 1;
    this.terrainSteps = this.terrainSteps.map((v) => v * k);
    this.ribbonSteps = this.ribbonSteps.map((v) => v * k);
  }

  addGround(material: GroundMaterial, terrain: LodTile[], ribbons: LodTile[], far?: THREE.Mesh): void {
    this.ground = material;
    for (const t of terrain) {
      this.terrain.push(t);
      this.root.add(t.mesh);
    }
    for (const t of ribbons) {
      this.ribbons.push(t);
      this.root.add(t.mesh);
    }
    if (far) this.root.add(far);
  }

  add(layer: Layer): void {
    this.layers.push(layer);
    if (layer.object) this.root.add(layer.object);
  }

  setProps(f: (index: number, p: V3, q: readonly [number, number, number, number]) => void): void {
    this.propSetter = f;
  }
  setProp(index: number, position: V3, quaternion: readonly [number, number, number, number]): void {
    this.propSetter?.(index, position, quaternion);
  }

  update(camera: THREE.PerspectiveCamera, seconds: number): void {
    const e = this.eye.setFromMatrixPosition(camera.matrixWorld);
    e.set(e.x, -e.z, e.y);
    const pick = (tiles: LodTile[], steps: number[]): void => {
      for (const t of tiles) t.select(Math.max(0, t.center.distanceTo(e) - t.radius * 0.75), steps);
    };
    pick(this.terrain, this.terrainSteps);
    pick(this.ribbons, this.ribbonSteps);
    this.sky.update(e, seconds);
    for (const l of this.layers) l.update?.(e, camera, seconds);
  }

  light(scene: THREE.Scene, renderer: THREE.WebGLRenderer, focus: V3): void {
    this.sky.light(scene, renderer, focus);
    if (this.ground) this.ground.focus.value.set(focus[0], focus[1], this.options.quality === 'low' ? 1 : this.sky.shadowSize / 2);
    for (const l of this.layers) l.aim?.(focus);
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const t of [...this.terrain, ...this.ribbons]) t.dispose();
    for (const l of this.layers) l.dispose?.();
    this.ground?.material.dispose();
    this.ground?.terrain.dispose();
    this.ground?.fine.dispose();
    this.sky.dispose();
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh && o.geometry) o.geometry.dispose();
    });
  }
}
