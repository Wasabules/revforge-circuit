// Le son : un worklet de la bibliothèque par voiture écoutée (la jouée, et jusqu'à trois autres, les plus proches), nourri droit par la physique ;
// l'auditeur est la caméra. Rien d'autre ne sonne.
import { createRevforgeNode, type RenderStats, type RevforgeNode } from '#revforge';
import extendUrl from './extend.js?url';
import workletUrl from '#revforge/worklet.js?url';
import * as THREE from 'three';
import type { CarPhysics } from '../../cars/physics.ts';
import { engineMix, mixOf, type GameMix } from './mix.ts';
import type { SimClient } from '../sim/client.ts';
import { CAR, HEAD, carAt } from '../sim/protocol.ts';

/** La fréquence à laquelle Revforge est réglé : le simulateur n'est pas invariant en fréquence d'échantillonnage. */
const RATE = 48000;
/** Ce que le son met au plus à partir : une enceinte sans fil qui se réveille prend quelques secondes. Sans sortie, Firefox n'aboutit jamais. */
const START_MS = 8000;
/** Les autres voitures qu'on entend, et jusqu'où (m). */
const OTHERS = 3;
const FAR = 160;
/**
 * La part de la place d'écoute que garde la sortie (`setPerspective`) : passer au drone, s'éloigner ou voir filer une autre voiture s'entend. Un peu
 * moins que tout : une voiture à cent mètres reste audible.
 */
const PERSPECTIVE = 0.85;
/**
 * L'oreille rejoint la caméra en trois images au lieu d'une : elles n'arrivent pas à intervalle régulier, et une oreille qui s'arrête entre deux fait
 * trembler la note du Doppler. À vitesse constante, elle suit à la bonne vitesse, 35 ms derrière.
 */
const GLIDE = 3;

export type SoundState = 'off' | 'starting' | 'on' | 'failed';

class NoOutput extends Error {}

function inTime<T>(step: Promise<T>): Promise<T> {
  let timer = 0;
  const late = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new NoOutput('audio')), START_MS);
  });
  return Promise.race([step, late]).finally(() => clearTimeout(timer));
}

interface Slot {
  node: RevforgeNode;
  gain: GainNode;
  /** La voiture écoutée ; −1, aucune. */
  car: number;
  jump: boolean;
}

export class GameSound {
  state: SoundState = 'off';
  onstate: ((state: SoundState) => void) | null = null;
  onpop: ((car: number, force: number) => void) | null = null;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private readonly slots: Slot[] = [];
  private volume = 0.8;
  private mix: GameMix = mixOf(null);
  private quiet = true;
  private cars = 0;
  private physics: CarPhysics[] = [];
  private readonly rel = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly look = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(private readonly client: SimClient, private readonly wasm: ArrayBuffer) {}

  private set(state: SoundState): void {
    this.state = state;
    this.onstate?.(state);
  }

  /** Au premier geste. Un échec se dit, et un nouveau geste peut réessayer. */
  async start(): Promise<void> {
    if (this.state === 'starting' || this.state === 'on') return;
    this.set('starting');
    try {
      if (!this.context) {
        try {
          this.context = new AudioContext({ latencyHint: 'interactive', sampleRate: RATE });
        } catch {
          this.context = new AudioContext({ latencyHint: 'interactive' });
        }
        this.master = this.context.createGain();
        this.master.gain.value = 0;
        this.analyser = this.context.createAnalyser();
        this.analyser.fftSize = 2048;
        this.master.connect(this.analyser);
        this.analyser.connect(this.context.destination);
      }
      const { context } = this;
      await inTime(context.resume());
      if (this.slots.length === 0) {
        await inTime(context.audioWorklet.addModule(extendUrl));
        await this.add();
      }
      this.set('on');
      this.follow();
      this.applyGain();
      // Les autres voix ensuite : chacune compile son module dans le fil du son, une par une, avant qu'il ne joue fort.
      for (let k = 1; k <= Math.min(OTHERS, this.cars - 1) && this.slots.length <= k; k++) await this.add();
    } catch (error) {
      console.warn('audio', error instanceof Error ? error.message : error);
      this.set('failed');
    }
  }

  private async add(): Promise<void> {
    const context = this.context!;
    const node = await inTime(createRevforgeNode(context, { mode: 'sound', wasm: this.wasm, worklet: workletUrl, measure: true }));
    const gain = context.createGain();
    gain.gain.value = this.slots.length === 0 ? 1 : this.mix.others;
    node.setMix(engineMix(this.mix));
    node.setPerspective(PERSPECTIVE);
    node.connect(gain);
    gain.connect(this.master!);
    const index = this.slots.length;
    const slot: Slot = { node, gain, car: -1, jump: true };
    node.onpop = (force) => {
      if (slot.car >= 0) this.onpop?.(slot.car, force);
    };
    const channel = new MessageChannel();
    node.node.port.postMessage({ type: 'port', port: channel.port2 }, [channel.port2]);
    this.client.send({ type: 'sound', slot: index, car: -1, port: channel.port1 }, [channel.port1]);
    this.slots.push(slot);
    if (index === 0) this.assign(slot, 0, 0);
    else this.assign(slot, index, -1);
  }

  private assign(slot: Slot, index: number, car: number): void {
    if (slot.car === car && car >= 0) return;
    slot.car = car;
    slot.jump = true;
    slot.node.node.port.postMessage({ type: 'active', active: car >= 0 });
    this.client.send({ type: 'sound', slot: index, car, port: null });
  }

  /** Une nouvelle partie : les mêmes voix, sur ses voitures. */
  attach(physics: CarPhysics[]): void {
    this.physics = physics;
    this.cars = physics.length;
    this.follow();
    if (this.state === 'on') void (async () => {
      for (let k = this.slots.length; k <= Math.min(OTHERS, this.cars - 1); k++) await this.add();
    })().catch(() => undefined);
  }

  private follow(): void {
    this.slots.forEach((s, i) => {
      s.car = -2;
      this.assign(s, i, i === 0 && this.cars > 0 ? 0 : -1);
    });
  }

  setVolume(volume: number): void {
    this.volume = volume;
    this.applyGain();
  }
  /** Le mélange du joueur, pour toutes les voix ; les autres voitures ont leur gain en plus. */
  setMix(mix: GameMix): void {
    this.mix = mix;
    this.slots.forEach((s, i) => {
      s.node.setMix(engineMix(mix));
      if (i > 0 && this.context) s.gain.gain.setTargetAtTime(mix.others, this.context.currentTime, 0.05);
    });
  }
  /** Le silence des menus et de la pause : un fondu, pas une coupure. */
  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    this.applyGain();
  }
  private applyGain(): void {
    if (!this.master || !this.context) return;
    this.master.gain.setTargetAtTime(this.quiet ? 0 : this.volume, this.context.currentTime, this.quiet ? 0.06 : 0.12);
  }

  /** Les trois autres voitures les plus proches : une voix n'en change que si une autre est nettement plus près. */
  private choose(view: Float64Array, camera: THREE.Vector3): void {
    const n = view[HEAD.cars];
    const distance = (k: number): number => {
      const o = carAt(k);
      return Math.hypot(view[o] - camera.x, view[o + 2] - camera.y, -view[o + 1] - camera.z);
    };
    for (let i = 1; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.car > 0 && (s.car >= n || distance(s.car) > FAR * 1.15)) this.assign(s, i, -1);
    }
    for (let k = 1; k < n; k++) {
      if (this.slots.some((s) => s.car === k)) continue;
      const d = distance(k);
      if (d > FAR) continue;
      let slot = -1, worst = d * 1.4 + 10;
      for (let i = 1; i < this.slots.length; i++) {
        const s = this.slots[i];
        const ds = s.car < 0 ? Infinity : distance(s.car);
        if (ds > worst) {
          worst = ds;
          slot = i;
        }
      }
      if (slot > 0) this.assign(this.slots[slot], slot, k);
    }
  }

  /** À chaque image : l'auditeur est la caméra, dans le repère de chaque voiture entendue. `seconds` nul : un saut. */
  listen(view: Float64Array, camera: THREE.PerspectiveCamera, seconds: number, cut: boolean): void {
    if (this.state !== 'on') return;
    this.choose(view, camera.position);
    this.look.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    for (const s of this.slots) {
      if (s.car < 0) continue;
      const p = this.physics[s.car];
      if (!p) continue;
      const o = carAt(s.car);
      this.q.set(view[o + CAR.orientation + 1], view[o + CAR.orientation + 3], -view[o + CAR.orientation + 2], view[o + CAR.orientation]).invert();
      const rel = this.rel.set(camera.position.x - view[o], camera.position.y - view[o + 2], camera.position.z + view[o + 1]).applyQuaternion(this.q);
      const look = this.look.clone().applyQuaternion(this.q), up = this.up.clone().applyQuaternion(this.q);
      // three.js (y vers le haut) → repère acoustique de la voiture (z vers le haut, au sol, au milieu de la longueur).
      s.node.setListenerPose({
        position: [rel.x + p.offset[0], -rel.z + p.offset[1], rel.y + p.offset[2]],
        forward: [look.x, -look.z, look.y],
        up: [up.x, -up.z, up.y],
        seconds: cut || s.jump ? 0 : seconds * GLIDE,
      });
      s.jump = false;
    }
  }

  /** Le niveau efficace de ce qui sort (avant le volume du système) : pour les essais. */
  rms(): number {
    if (!this.analyser) return 0;
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    let sum = 0;
    for (const v of data) sum += v * v;
    return Math.sqrt(sum / data.length);
  }
  peak(): number {
    if (!this.analyser) return 0;
    const data = new Float32Array(this.analyser.fftSize);
    this.analyser.getFloatTimeDomainData(data);
    return data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  }
  stats(): (RenderStats | null)[] {
    return this.slots.map((s) => (s.car >= 0 ? s.node.stats : null));
  }
  get voices(): number[] {
    return this.slots.map((s) => s.car);
  }
}
