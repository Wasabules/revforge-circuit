// Le son : un worklet de la bibliothèque par voiture écoutée (la jouée, et jusqu'à trois autres, les plus proches), nourri droit par la physique ;
// l'auditeur est la caméra. À l'accueil, la voiture du tunnel et celle qui s'en va, chacune roulant dans son worker (sim/rolling.ts). Dans un tunnel, ce
// que ses parois renvoient (echo.ts). La musique (music.ts) ne passe par rien de tout cela. Rien d'autre ne sonne.
import { createRevforgeNode, type DetailName, type RenderStats, type RevforgeNode } from '#revforge';
import extendUrl from './extend.js?url';
import workletUrl from '#revforge/worklet.js?url';
import * as THREE from 'three';
import { isOpen, type CarPhysics } from '../../cars/physics.ts';
import { engineMix, mixOf, type GameMix } from './mix.ts';
import type { CarSetup } from '../physics/carHost.ts';
import type { SimClient } from '../sim/client.ts';
import type { FromRolling, ToRolling } from '../sim/rolling.worker.ts';
import type { GameMap } from '../../maps/types.ts';
import { boreOf, sends, type Bore, type EchoPlan } from './echo.ts';
import { Music } from './music.ts';
import { PLANS, Pace, otherDetail, type Plan, type SoundMode, type Tier } from './quality.ts';
import { CAR, HEAD, carAt } from '../sim/protocol.ts';
import { VAULT, arrivalTime } from '../sim/convoy.ts';
import { epoch } from '../sim/runner.ts';

/** La fréquence à laquelle Revforge est réglé : le simulateur n'est pas invariant en fréquence d'échantillonnage. */
const RATE = 48000;
/**
 * L'avance que garde la sortie (s). Au plus court ('interactive', 11 ms), quatorze secondes de course en perdaient 160 à 170 ms sur un bon ordinateur :
 * l'image et la physique lui prennent ses cœurs un instant. À 30 ms, de 0 à 30 ; à 40, rien. Le retard ne s'entend pas ; un trou, si. 'balanced' rend la
 * même chose que 'interactive'.
 */
const RESERVE = { computer: 0.03, phone: 0.05 };
/** Ce que le son met au plus à partir : une enceinte sans fil qui se réveille prend quelques secondes. Sans sortie, Firefox n'aboutit jamais. */
const START_MS = 8000;
/** Jusqu'où on entend les autres voitures (m) ; leur nombre dépend du mode (quality.ts). */
const FAR = 160;
/** Changer le détail d'une voix la calcule deux fois pendant 0,7 s : une seule à la fois (ms). */
const ONE_BY_ONE = 800;
/**
 * La part de la place d'écoute que garde la sortie (`setPerspective`) : passer au drone, s'éloigner ou voir filer une autre voiture s'entend. Un peu
 * moins que tout : une voiture à cent mètres reste audible.
 */
const PERSPECTIVE = 0.85;
/** Ce que la sortie peut recevoir au-dessus de la pleine échelle, et le niveau d'où elle s'arrondit : au-dessous, rien ne change. */
const ROOM = 4, KNEE = 0.85;

/** La courbe de sortie : droite jusqu'au genou, puis elle s'approche de 1 sans l'atteindre. */
export function rounded(points = 8193): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const x = ROOM * ((2 * i) / (points - 1) - 1), a = Math.abs(x);
    curve[i] = a <= KNEE ? x : Math.sign(x) * (KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE)));
  }
  return curve;
}
/**
 * L'oreille rejoint la caméra en trois images au lieu d'une : elles n'arrivent pas à intervalle régulier, et une oreille qui s'arrête entre deux fait
 * trembler la note du Doppler. À vitesse constante, elle suit à la bonne vitesse, 35 ms derrière.
 */
const GLIDE = 3;
/** À l'accueil : trois voix (celle qui est là ou qui vient, celles qui s'en vont), et la part du volume que garde une voiture qui a pris sa place : on
 *  reste longtemps devant elle. */
const GUESTS = 3, SETTLED = 0.55;
/** Une voix s'ouvre et se ferme au loin (constantes de temps, s) : on n'entend ni début ni fin. Reprise à une autre, elle a ce temps pour se taire (ms). */
const OPEN = 0.9, CLOSE = 0.6, HANDOVER = 320;
/** Le tunnel de l'accueil. */
const HOME = boreOf(VAULT.half, VAULT.rise);
/** Ce qu'une caisse fermée laisse entrer de l'écho d'un tunnel : sa part, et ses aigus jusqu'à (Hz). */
const CABIN = 0.35, CABIN_HZ = 700, OPEN_HZ = 20000;

export type SoundState = 'off' | 'starting' | 'on' | 'failed';

/** Un écran qu'on touche : un téléphone ou une tablette. */
const touch = (): boolean => matchMedia('(pointer: coarse)').matches;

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
  /** Son volume : celui de ce qu'on entend d'elle, et de ce qu'en reçoivent les parois. */
  level: AudioParam;
  /** Ce qu'elle envoie aux parois du tunnel (tout autour d'elle, et non ce que la caméra en entend), écoutées de près et de loin ; les derniers réglages
   *  posés ; et la caisse, quand on y est. */
  cabin: BiquadFilterNode;
  echo: [GainNode, GainNode];
  sent: [number, number];
  detail: DetailName;
  /** La voiture écoutée ; −1, aucune. */
  car: number;
  jump: boolean;
}

/** Une voiture du tunnel. `from` : elle est entrée tant de mètres derrière ; sans lui, elle était déjà là. `still` : la route est arrêtée. */
export interface Guest {
  setup: CarSetup;
  from?: number;
  still: boolean;
  /** L'instant de son entrée (ms, `epoch`). */
  at: number;
  leaving: boolean;
  /** Son moteur tourne dans le worker, et sa voix l'attend. */
  ready: boolean;
}

export class GameSound {
  state: SoundState = 'off';
  onstate: ((state: SoundState) => void) | null = null;
  onpop: ((car: number, force: number) => void) | null = null;
  /** Une détonation d'une voiture du tunnel de l'accueil. */
  onblast: ((guest: Guest, force: number) => void) | null = null;
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  private readonly slots: Slot[] = [];
  private volume = 0.8;
  private mix: GameMix = mixOf(null);
  private quiet = true;
  private off = false;
  private cars = 0;
  private physics: CarPhysics[] = [];
  private readonly rel = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly look = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  /** Les deux réponses du tunnel, la voûte voulue, et celle qu'elles ont. */
  private echoes: [ConvolverNode, ConvolverNode] | null = null;
  private bore: Bore | null = null;
  private heard: { bore: Bore; plan: EchoPlan } | null = null;
  /** Tout ce que rendent les tunnels : il se tait le temps d'en changer. */
  private wet: GainNode | null = null;
  /** Les voitures et leurs échos ; et la musique, à côté. */
  private cast: GainNode | null = null;
  music: Music | null = null;
  private musicVolume = 1;
  private making: Promise<void> | null = null;
  private tunnel: GameMap['tunnel'];

  private home = false;
  private readonly guests: (Guest | null)[] = Array.from({ length: GUESTS }, () => null);
  private readonly rollers: (Worker | null)[] = Array.from({ length: GUESTS }, () => null);
  private serial = 0;

  /** Le mode du joueur, celui qui est à l'œuvre, et de quoi le choisir. */
  private mode: SoundMode = 'auto';
  private active: Tier;
  private readonly pace: Pace;
  private filling = false;
  private lastDetail = 0;
  /** Les deux horloges, et le son déjà perdu, à la dernière seconde (s). */
  private clock = { page: 0, audio: 0, lost: 0 };
  private readonly lates: number[] = [];

  /** `module` : la bibliothèque compilée, pour les workers de l'accueil. */
  constructor(private readonly client: SimClient, private readonly wasm: ArrayBuffer, private readonly module: WebAssembly.Module) {
    // Un téléphone commence plus bas : mieux vaut monter que craquer.
    this.pace = new Pace(touch() ? 'balanced' : 'full');
    this.active = this.pace.tier;
    const w = new Worker(new URL('./bench.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<number>) => {
      w.terminate();
      const tier = this.pace.measured(data, this.home ? 1 : this.cars);
      if (this.mode === 'auto') this.settle(tier);
    };
    w.postMessage(module);
  }

  private set(state: SoundState): void {
    this.state = state;
    this.onstate?.(state);
  }

  /** Ouvre la sortie, sans rien jouer : avant un geste, le navigateur la garde arrêtée. */
  private open(): AudioContext {
    if (this.context) return this.context;
    const latencyHint = this.mode === 'light' || (this.mode === 'auto' && touch()) ? RESERVE.phone : RESERVE.computer;
    let context: AudioContext;
    try {
      context = new AudioContext({ latencyHint, sampleRate: RATE });
    } catch {
      context = new AudioContext({ latencyHint });
    }
    this.context = context;
    this.master = context.createGain();
    this.master.gain.value = 0;
    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 2048;
    // Une détonation et son écho s'ajoutent au moteur : la somme peut dépasser la pleine échelle, et s'arrondit au lieu de s'écrêter.
    const half = context.createGain(), round = context.createWaveShaper();
    half.gain.value = 1 / ROOM;
    round.curve = rounded();
    this.master.connect(half).connect(round).connect(this.analyser);
    this.analyser.connect(context.destination);
    // Les voitures se taisent sous un menu ou dans la pause ; la musique, elle, continue.
    this.cast = context.createGain();
    this.cast.gain.value = this.quiet ? 0 : 1;
    this.cast.connect(this.master);
    this.music = new Music(context, this.master);
    this.music.setVolume(this.musicVolume);
    this.wet = context.createGain();
    this.wet.connect(this.cast);
    this.echoes = [context.createConvolver(), context.createConvolver()];
    for (const c of this.echoes) {
      // Le niveau vient du calcul.
      c.normalize = false;
      c.connect(this.wet);
    }
    if (this.bore) this.carve(this.bore);
    return context;
  }

  /**
   * Tout ce qui peut se faire avant le premier geste : la sortie, les voix et leur module, l'écho, les premières tranches de la musique. Le geste n'a plus
   * qu'à la mettre en marche, en moins d'un dixième de seconde.
   */
  async prepare(bars: readonly number[]): Promise<void> {
    const context = this.open();
    this.goHome();
    await Promise.all([this.voicesReady(context), this.music!.hold(...bars)]);
  }
  private voicesReady(context: AudioContext): Promise<void> {
    return this.making ??= (async () => {
      await inTime(context.audioWorklet.addModule(extendUrl));
      // Chacune compile son module dans le fil du son : une par une.
      await this.fill();
    })().catch((error: unknown) => {
      this.making = null;
      throw error;
    });
  }

  /** Au premier geste. Un échec se dit, et un nouveau geste peut réessayer. */
  async start(): Promise<void> {
    if (this.state === 'starting' || this.state === 'on') return;
    this.set('starting');
    try {
      const context = this.open();
      await inTime(context.resume());
      await this.voicesReady(context);
      this.set('on');
      this.applyGain();
      if (!this.home) this.follow();
      this.guests.forEach((_, k) => this.cue(k));
      await this.fill();
    } catch (error) {
      console.warn('audio', error instanceof Error ? error.message : error);
      this.set('failed');
    }
  }

  /** Les voix qu'il faut : la jouée et ses voisines, ou les deux de l'accueil. */
  private async fill(): Promise<void> {
    if (this.filling) return;
    this.filling = true;
    try {
      while (this.slots.length < (this.home ? GUESTS : 1 + Math.min(this.plan.others, Math.max(this.cars - 1, 0)))) {
        await this.add();
        this.cue(this.slots.length - 1);
        this.pace.hold();
      }
    } finally {
      this.filling = false;
    }
  }

  // ── Le détail du calcul ──

  private get plan(): Plan {
    return PLANS[this.active];
  }
  /** Ce qui est à l'œuvre : le mode choisi, ou ce que l'automatique en a fait. */
  get tier(): Tier {
    return this.active;
  }
  setMode(mode: SoundMode): void {
    this.mode = mode;
    this.pace.hold();
    this.settle(mode === 'auto' ? this.pace.tier : mode);
  }
  private settle(tier: Tier): void {
    if (this.active === tier) return;
    this.active = tier;
    if (this.bore) this.carve(this.bore);
    if (this.state === 'on') void this.fill().catch(() => undefined);
  }
  private wanted(s: Slot, distance: number): DetailName {
    const k = this.slots.indexOf(s);
    if (this.home ? !this.guests[k]?.leaving : k === 0) return this.plan.own;
    return otherDetail(this.plan, this.home ? 0 : distance, s.detail);
  }
  /** Le détail qu'il faut à cette voix, à cette distance (m). Une seule en change à la fois. */
  private refine(s: Slot, distance: number): void {
    const detail = this.wanted(s, distance), now = performance.now();
    if (detail === s.detail || now - this.lastDetail < ONE_BY_ONE) return;
    this.lastDetail = now;
    s.detail = detail;
    s.node.setDetail(detail);
  }
  /** Une fois par seconde : ce que l'appareil n'a pas eu à temps. L'horloge du son prend alors du retard ; Chromium compte aussi les trous. */
  private watch(): void {
    const page = performance.now() / 1000, spent = page - this.clock.page;
    if (spent < 1) return;
    const context = this.context as AudioContext & { playbackStats?: { underrunDuration: number } };
    const audio = context.currentTime, lost = context.playbackStats?.underrunDuration ?? 0;
    const late = Math.max(spent - (audio - this.clock.audio), lost - this.clock.lost);
    this.clock = { page, audio, lost };
    if (spent < 3) this.lates.push(late);
    if (this.lates.length > 60) this.lates.shift();
    // Une page cachée, une pause : rien à en dire.
    if (spent > 3 || context.state !== 'running' || this.mode !== 'auto') return;
    this.settle(this.pace.tick(late, this.home ? 1 : this.cars));
  }

  private async add(): Promise<void> {
    const context = this.context!;
    const node = await inTime(createRevforgeNode(context, { mode: 'sound', wasm: this.wasm, worklet: workletUrl, measure: true, around: true }));
    const level = context.createConstantSource(), gain = context.createGain(), walls = context.createGain(), cabin = context.createBiquadFilter();
    level.offset.value = this.home ? 0 : this.slots.length === 0 ? 1 : this.mix.others;
    for (const g of [gain, walls]) {
      g.gain.value = 0;
      level.connect(g.gain);
    }
    level.start();
    cabin.frequency.value = OPEN_HZ;
    // Avant le premier son, il vaut tout de suite.
    const detail: DetailName = this.slots.length === 0 || this.home ? this.plan.own : 'distant';
    node.setDetail(detail);
    node.setMix(engineMix(this.mix));
    node.setPerspective(PERSPECTIVE);
    node.connect(gain);
    gain.connect(this.cast!);
    node.node.connect(walls, 1);
    walls.connect(cabin);
    const echo = this.echoes!.map((c) => {
      const g = context.createGain();
      g.gain.value = 0;
      cabin.connect(g);
      g.connect(c);
      return g;
    }) as Slot['echo'];
    const index = this.slots.length;
    const slot: Slot = { node, level: level.offset, cabin, echo, sent: [0, 0], detail, car: -1, jump: true };
    node.onpop = (force) => {
      if (slot.car >= 0) this.onpop?.(slot.car, force);
      const guest = this.home ? this.guests[index] : null;
      if (guest?.ready) this.onblast?.(guest, force);
    };
    const channel = new MessageChannel();
    node.node.port.postMessage({ type: 'port', port: channel.port2 }, [channel.port2]);
    this.client.send({ type: 'sound', slot: index, car: -1, port: channel.port1 }, [channel.port1]);
    this.slots.push(slot);
    if (index === 0 && !this.home) this.assign(slot, 0, 0);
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
  attach(physics: CarPhysics[], map: GameMap): void {
    this.physics = physics;
    this.cars = physics.length;
    this.home = false;
    if (this.mode === 'auto') this.settle(this.pace.begin(this.cars));
    this.tunnel = map.tunnel;
    for (const s of this.slots) this.reflect(s, 0, 0);
    if (map.tunnel) this.carve(boreOf(map.tunnel.half, map.tunnel.rise));
    this.slots.forEach((s, i) => this.ramp(s, i === 0 ? 1 : this.mix.others, 0.02));
    this.follow();
    if (this.state === 'on') void this.fill().catch(() => undefined);
  }

  // ── Les tunnels ──

  /** Calcule ce que renvoie une voûte, hors de la page ; jusque-là, et pendant une autre, le tunnel se tait. */
  private carve(bore: Bore): void {
    this.bore = bore;
    const { context, echoes, wet } = this, { echo: plan } = this.plan;
    if (!context || !echoes || !wet) return;
    if (this.heard?.plan === plan && this.heard.bore.width === bore.width && this.heard.bore.height === bore.height) {
      this.heard = { bore, plan };
      return;
    }
    const w = new Worker(new URL('./echo.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }: MessageEvent<[Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>][]>) => {
      w.terminate();
      const put = (): void => {
        if (this.bore !== bore || this.plan.echo !== plan) return;
        echoes.forEach((c, k) => {
          const ears = data[k];
          if (!ears) {
            c.buffer = null;
            return;
          }
          const answer = context.createBuffer(2, ears[0].length, context.sampleRate);
          ears.forEach((x, ear) => answer.copyToChannel(x, ear));
          c.buffer = answer;
        });
        this.heard = { bore, plan };
        wet.gain.setTargetAtTime(1, context.currentTime, 0.05);
      };
      if (!this.heard) return put();
      // Une réponse se remplace dans le silence : sa traînée s'arrête net.
      wet.gain.setTargetAtTime(0, context.currentTime, 0.04);
      setTimeout(put, 220);
    };
    w.postMessage({ bore, rate: context.sampleRate, plan });
  }
  /** Ce qu'une voix envoie aux parois, à `distance` mètres ; `share` : de combien elle est dans le tunnel. */
  private reflect(s: Slot, distance: number, share: number): void {
    const { heard } = this;
    const to = share > 0 && heard && heard.bore === this.bore ? sends(heard.bore, distance, heard.plan.at.length === 1) : [0, 0];
    s.echo.forEach((g, k) => {
      const v = to[k] * share;
      if (Math.abs(v - s.sent[k]) <= 0.01 * s.sent[k]) return;
      s.sent[k] = v;
      g.gain.setTargetAtTime(v, this.context!.currentTime, 0.06);
    });
  }

  // ── L'accueil ──

  private goHome(): void {
    if (this.home) return;
    this.home = true;
    this.cars = 0;
    this.physics = [];
    for (const s of this.slots) this.ramp(s, 0, 0.02);
    this.carve(HOME);
    if (this.state === 'on') void this.fill().catch(() => undefined);
  }
  /** Une voiture entre dans le tunnel, ou y est déjà. Sa voix attend le premier geste s'il le faut. */
  roll(setup: CarSetup, entry: { from?: number; still: boolean }): Guest {
    const guest: Guest = { setup, ...entry, at: epoch(), leaving: false, ready: false };
    this.goHome();
    // Une voix libre, sinon celle qui est partie depuis le plus longtemps.
    let k = this.guests.findIndex((g) => !g);
    if (k < 0) k = this.guests.reduce((best, g, i) => {
      const b = this.guests[best]!;
      return (g!.leaving === b.leaving ? g!.at < b.at : g!.leaving) ? i : best;
    }, 0);
    this.guests[k] = guest;
    this.cue(k);
    return guest;
  }
  /** Ses réglages changent : le même véhicule, un autre moteur, sans que la voix se taise. */
  change(guest: Guest, setup: CarSetup): void {
    if (JSON.stringify(guest.setup) === JSON.stringify(setup)) return;
    guest.setup = setup;
    const k = this.guests.indexOf(guest);
    if (k >= 0) this.tell(k, this.order(guest));
  }
  /** Elle accélère et s'en va. */
  away(guest: Guest): void {
    const k = this.guests.indexOf(guest);
    if (k < 0) return;
    guest.leaving = true;
    this.tell(k, { type: 'away' });
    if (guest.ready && this.slots[k] && !this.slots[k].jump) this.ramp(this.slots[k], 1, 0.25);
  }
  /** Un coup de gaz, tant que `on` : elle passe devant tout le reste, puis reprend sa place. */
  surge(guest: Guest, on: boolean): void {
    const k = this.guests.indexOf(guest), s = this.slots[k];
    if (k < 0 || guest.leaving) return;
    this.tell(k, { type: 'surge', on });
    if (!s || !guest.ready || s.jump) return;
    this.ramp(s, 1, 0.12);
    if (!on) s.level.setTargetAtTime(SETTLED, this.context!.currentTime + 2.5, 1.5);
  }
  /** Elle n'est plus là. */
  drop(guest: Guest): void {
    const k = this.guests.indexOf(guest);
    if (k >= 0) this.still(k, CLOSE);
  }
  /** L'accueil se ferme : plus de voiture, plus de worker. */
  hush(): void {
    this.guests.forEach((_, k) => this.still(k, 0.08));
    this.rollers.forEach((w, k) => {
      w?.terminate();
      this.rollers[k] = null;
    });
  }
  /** La page ne se voit plus : les voitures s'arrêtent avec elle. */
  rest(resting: boolean): void {
    this.music?.rest(resting);
    if (!this.home) return;
    this.setQuiet(resting);
    for (const w of this.rollers) w?.postMessage({ type: 'pause', paused: resting } satisfies ToRolling);
  }

  /** Où est l'oreille : la caméra du tunnel, face à une voiture posée en `x`, `y`, `z` (three.js), droit devant elle. */
  hear(guest: Guest, x: number, y: number, z: number, camera: THREE.PerspectiveCamera, seconds: number): void {
    const s = this.slots[this.guests.indexOf(guest)];
    if (!s || !guest.ready || this.state !== 'on') return;
    this.look.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const p = camera.position;
    s.node.setListenerPose({
      position: [p.x - x, z - p.z, p.y - y],
      forward: [this.look.x, -this.look.z, this.look.y],
      up: [this.up.x, -this.up.z, this.up.y],
      seconds: s.jump ? 0 : seconds * GLIDE,
    });
    this.reflect(s, Math.hypot(p.x - x, p.y - y, p.z - z), 1);
    this.refine(s, 0);
    this.watch();
    if (!s.jump) return;
    s.jump = false;
    // L'oreille est à sa place : la voix peut s'ouvrir, puis se faire plus discrète une fois la voiture installée.
    s.node.node.port.postMessage({ type: 'active', active: true });
    this.ramp(s, 1, guest.from ? OPEN : 0.12);
    if (!guest.leaving) s.level.setTargetAtTime(SETTLED, this.context!.currentTime + (guest.from ? Math.max(1, arrivalTime(guest.from) - (epoch() - guest.at) / 1000) : 1), 1.5);
  }

  private order(g: Guest): Extract<ToRolling, { type: 'roll' }> {
    return { type: 'roll', id: this.serial, setup: g.setup, from: g.from, at: g.at, still: g.still };
  }
  /** Fait rouler la voiture de cette voix, dès que le son est ouvert. */
  private cue(k: number): void {
    const guest = this.guests[k], s = this.slots[k];
    if (!this.home || !guest || !s || this.state !== 'on') return;
    guest.ready = false;
    this.ramp(s, 0, 0.07);
    this.serial++;
    if (!this.rollers[k]) {
      const w = new Worker(new URL('../sim/rolling.worker.ts', import.meta.url), { type: 'module' }), channel = new MessageChannel();
      s.node.node.port.postMessage({ type: 'port', port: channel.port2 }, [channel.port2]);
      w.postMessage({ type: 'init', module: this.module, port: channel.port1 } satisfies ToRolling, [channel.port1]);
      this.rollers[k] = w;
    }
    const id = this.serial, w = this.rollers[k]!;
    w.onmessage = ({ data }: MessageEvent<FromRolling>) => {
      if (data.error) console.warn('accueil', data.error);
      if (data.error || data.id !== id || this.guests[k] !== guest || guest.ready) return;
      guest.ready = s.jump = true;
    };
    // La voiture d'avant finit de se taire ; celle-ci est encore loin.
    setTimeout(() => {
      if (this.guests[k] !== guest) return;
      this.tell(k, { ...this.order(guest), id });
      if (guest.leaving) this.tell(k, { type: 'away' });
    }, guest.from ? HANDOVER : 0);
  }
  private tell(k: number, m: ToRolling): void {
    this.rollers[k]?.postMessage(m);
  }
  private still(k: number, seconds: number): void {
    const s = this.slots[k];
    this.guests[k] = null;
    if (!s || !this.home) return;
    this.ramp(s, 0, seconds);
    setTimeout(() => {
      if (!this.guests[k] && this.home) s.node.node.port.postMessage({ type: 'active', active: false });
    }, 6000 * seconds);
  }
  private ramp(s: Slot, to: number, seconds: number): void {
    const g = s.level, now = this.context!.currentTime;
    g.cancelScheduledValues(now);
    g.setTargetAtTime(to, now, seconds);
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
  setMusic(volume: number): void {
    this.musicVolume = volume;
    this.music?.setVolume(volume);
  }
  /** Le mélange du joueur, pour toutes les voix ; les autres voitures ont leur gain en plus. */
  setMix(mix: GameMix): void {
    this.mix = mix;
    this.slots.forEach((s, i) => {
      s.node.setMix(engineMix(mix));
      if (i > 0 && !this.home && this.context) s.level.setTargetAtTime(mix.others, this.context.currentTime, 0.05);
    });
  }
  /** Le silence des voitures, dans les menus et la pause : un fondu, pas une coupure. */
  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    this.applyGain();
  }
  /** Coupé par le joueur (la touche N, le haut-parleur de l'accueil), pour cette visite. */
  get muted(): boolean {
    return this.off;
  }
  mute(off: boolean): void {
    this.off = off;
    this.applyGain();
    this.onstate?.(this.state);
  }
  private applyGain(): void {
    if (!this.master || !this.context) return;
    const now = this.context.currentTime;
    this.master.gain.setTargetAtTime(this.off ? 0 : this.volume, now, 0.12);
    this.cast!.gain.setTargetAtTime(this.quiet ? 0 : 1, now, this.quiet ? 0.06 : 0.12);
  }

  /** Les trois autres voitures les plus proches : une voix n'en change que si une autre est nettement plus près. */
  private choose(view: Float64Array, camera: THREE.Vector3): void {
    const n = view[HEAD.cars];
    const distance = (k: number): number => {
      const o = carAt(k);
      return Math.hypot(view[o] - camera.x, view[o + 2] - camera.y, -view[o + 1] - camera.z);
    };
    const last = Math.min(this.slots.length - 1, this.plan.others);
    for (let i = 1; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (s.car > 0 && (i > last || s.car >= n || distance(s.car) > FAR * 1.15)) this.assign(s, i, -1);
    }
    for (let k = 1; k < n; k++) {
      if (this.slots.some((s) => s.car === k)) continue;
      const d = distance(k);
      if (d > FAR) continue;
      let slot = -1, worst = d * 1.4 + 10;
      for (let i = 1; i <= last; i++) {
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

  /** À chaque image : l'auditeur est la caméra, dans le repère de chaque voiture entendue. `seconds` nul : un saut. `cabin` : elle est au volant. */
  listen(view: Float64Array, camera: THREE.PerspectiveCamera, seconds: number, cut: boolean, cabin = false): void {
    if (this.state !== 'on') return;
    this.choose(view, camera.position);
    this.watch();
    this.look.set(0, 0, -1).applyQuaternion(camera.quaternion);
    this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const t = this.tunnel, ear = t ? t.inside(camera.position.x, -camera.position.z) : 0;
    for (const s of this.slots) {
      if (s.car < 0) {
        this.reflect(s, 0, 0);
        continue;
      }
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
      // Une voiture dans le tunnel y résonne, et s'entend encore, moins, depuis sa sortie.
      const shut = cabin && !isOpen(this.physics[0].body);
      if (t) s.cabin.frequency.setTargetAtTime(shut ? CABIN_HZ : OPEN_HZ, this.context!.currentTime, 0.03);
      this.reflect(s, rel.length(), t ? t.inside(view[o], view[o + 1]) * (0.3 + 0.7 * ear) * (shut ? CABIN : 1) : 0);
      this.refine(s, rel.length());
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
  /** De quoi comprendre le choix automatique : ce que coûte une voix ici, et le son perdu de chaque seconde (s), la dernière minute. */
  get pacing(): { unit: number; late: number[] } {
    return { unit: this.pace.unit, late: this.lates };
  }
  get details(): DetailName[] {
    return this.slots.map((s) => s.detail);
  }
  get voices(): number[] {
    return this.slots.map((s) => s.car);
  }
}
