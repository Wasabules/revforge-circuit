// Le garage du jeu : les maillages viennent d'un worker, la page ne fait que les recevoir et refaire le squelette (léger). Rien ne se construit
// pendant qu'on roule ; un niveau qui n'est pas encore là n'est pas choisi.
import * as THREE from 'three';
import type { Lod } from '../../cars/body/kit.ts';
import { Garage, LODS, type LodSet } from '../../cars/car.ts';
import { buildChassis, type Chassis } from '../../cars/chassis/build.ts';
import type { CarPhysics } from '../../cars/physics.ts';
import type { PackedLod, PackedMesh } from './geometry.ts';

/** Deux workers : la voiture choisie d'abord, les autres ensuite. */
const WORKERS = 2;

interface Job {
  physics: CarPhysics;
  lod: Lod;
  key: string;
  priority: number;
  resolve: (set: LodSet) => void;
  reject: (error: Error) => void;
}

function geometryOf(m: PackedMesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.normal, 4, true));
  g.setAttribute('color', new THREE.BufferAttribute(m.color, 4, true));
  g.setAttribute('surf', new THREE.BufferAttribute(m.surf, 4, true));
  if (m.skinIndex && m.skinWeight) {
    g.setAttribute('skinIndex', new THREE.BufferAttribute(m.skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(m.skinWeight, 4, true));
  }
  g.setIndex(new THREE.BufferAttribute(m.index, 1));
  g.computeBoundingSphere();
  return g;
}

/**
 * Ce que le dessin d'une voiture lit de sa physique, au millimètre : deux voitures qui n'en diffèrent pas ont les mêmes maillages. Du préréglage, il ne lit
 * que le bloc (chassis/platform.ts) : changer une boîte ou une pression de turbo ne refait rien.
 */
const drawn = new WeakMap<CarPhysics, string>();
export function drawnKey(p: CarPhysics): string {
  let key = drawn.get(p);
  if (key === undefined) {
    const { cylinders, layout, displacementCc } = p.preset;
    key = JSON.stringify({ ...p, preset: { cylinders, layout, displacementCc } }, (_, v: unknown) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v));
    drawn.set(p, key);
  }
  return key;
}
const keyOf = (p: CarPhysics, lod: Lod): string => `${lod}|${drawnKey(p)}`;
/** Les voitures dont on garde les maillages, au-delà de celles qui sont à l'écran. */
const SPARE = 6;

export class GameGarage extends Garage {
  private readonly ready = new Map<string, LodSet>();
  private readonly pending = new Map<string, Promise<LodSet>>();
  private readonly queue: Job[] = [];
  private readonly workers: { worker: Worker; job: Job | null }[] = [];
  private readonly rigs = new Map<string, Chassis>();
  private next = 0;

  has(p: CarPhysics, lod: Lod): boolean {
    return this.ready.has(keyOf(p, lod));
  }

  override lodSet(p: CarPhysics, lod: Lod): LodSet {
    return this.ready.get(keyOf(p, lod)) ?? super.lodSet(p, lod);
  }

  /** Demande un niveau ; une priorité plus forte passe devant ce qui attend. */
  load(p: CarPhysics, lod: Lod, priority = 0): Promise<LodSet> {
    const key = keyOf(p, lod);
    const known = this.ready.get(key);
    if (known) return Promise.resolve(known);
    const waiting = this.pending.get(key);
    if (waiting) {
      const job = this.queue.find((j) => j.key === key);
      if (job) job.priority = Math.max(job.priority, priority);
      return waiting;
    }
    const promise = new Promise<LodSet>((resolve, reject) => this.queue.push({ physics: p, lod, key, priority, resolve, reject }));
    this.pending.set(key, promise);
    this.pump();
    return promise;
  }

  /** Rend la mémoire des voitures qui ne sont plus à l'écran, les plus anciennes d'abord : sans cela, chaque réglage qui change le dessin en laisserait une. */
  retain(cars: readonly CarPhysics[]): void {
    const used = new Set(cars.map(drawnKey));
    const spare = [...new Set([...this.ready.keys()].map((key) => key.slice(2)))].filter((car) => !used.has(car));
    for (const car of spare.slice(0, Math.max(0, spare.length - SPARE))) {
      for (const lod of LODS) {
        for (const g of Object.values(this.ready.get(`${lod}|${car}`)?.geometry ?? {})) g.dispose();
        this.ready.delete(`${lod}|${car}`);
      }
      for (const full of [true, false]) this.rigs.delete(`${full}|${car}`);
    }
  }

  private pump(): void {
    if (this.queue.length === 0) return;
    let slot = this.workers.find((w) => !w.job);
    if (!slot && this.workers.length < WORKERS) {
      slot = { worker: new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' }), job: null };
      this.workers.push(slot);
    }
    if (!slot) return;
    this.queue.sort((a, b) => b.priority - a.priority);
    const job = this.queue.shift()!;
    slot.job = job;
    const done = slot;
    slot.worker.onmessage = ({ data }: MessageEvent<{ packed?: PackedLod; error?: string }>) => {
      done.job = null;
      this.pending.delete(job.key);
      if (data.packed) {
        const set = this.assemble(job, data.packed);
        this.ready.set(job.key, set);
        job.resolve(set);
      } else job.reject(new Error(data.error));
      this.pump();
    };
    slot.worker.postMessage({ id: this.next++, physics: job.physics, lod: job.lod });
    this.pump();
  }

  private assemble(job: Job, packed: PackedLod): LodSet {
    const geometry: LodSet['geometry'] = {}, triangles: LodSet['triangles'] = {};
    for (const [name, m] of Object.entries(packed.meshes)) {
      geometry[name as keyof LodSet['geometry']] = geometryOf(m);
      triangles[name as keyof LodSet['triangles']] = m.triangles;
    }
    // Le squelette des niveaux 0 et 1 est le même, celui des niveaux 2 et 3 aussi : seuls leurs os servent ici.
    const full = job.lod <= 1;
    const rigKey = `${full}|${drawnKey(job.physics)}`;
    let chassis = this.rigs.get(rigKey);
    if (!chassis) {
      chassis = buildChassis(job.physics, packed.spec, full ? 1 : 3);
      const s = chassis.rig.soup;
      for (const a of [s.pos, s.nor, s.col, s.srf, s.skinI, s.skinW, s.idx]) a.length = 0;
      this.rigs.set(rigKey, chassis);
    }
    return { lod: job.lod, geometry, chassis, triangles, buildMs: packed.ms };
  }

  override dispose(): void {
    for (const w of this.workers) w.worker.terminate();
    for (const s of this.ready.values()) for (const g of Object.values(s.geometry)) g.dispose();
    this.ready.clear();
    super.dispose();
  }
}
