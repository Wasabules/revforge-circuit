// Une partie à l'écran : la carte, les voitures, les caméras, les effets, le tableau de bord, à la cadence de l'image ; la physique est ailleurs.
import * as THREE from 'three';
import type { Revforge } from '#revforge';
import { CAR_PRESETS, engineFor, readPhysics } from '../cars/library.ts';
import { DESIGNS, paintsOf } from '../cars/designs/index.ts';
import { hasPedal, isTwoWheeler, ownStyle, styled, type BodyId, type CarPhysics } from '../cars/physics.ts';
import { carKey, isTuned, type Changes } from '../cars/tuning.ts';
import { detailTexture, noiseTexture } from '../maps/scene/textures.ts';
import type { GameMap, GroundSample, MapScene } from '../maps/types.ts';
import type { Drive } from './audio/score.ts';
import type { GameSound } from './audio/sound.ts';
import type { Controls } from './input.ts';
import type { MapCache } from './mapCache.ts';
import type { MapKey } from './maps.ts';
import { Statics } from './physics/statics.ts';
import { clamp } from './physics/linear.ts';
import { CameraRig, type CameraMode } from './render/cameras.ts';
import { Scenery } from './render/scenery.ts';
import { CarView } from './render/carView.ts';
import { Effects } from './render/effects.ts';
import type { GameGarage } from './render/garage.ts';
import type { Graphics } from './render/graphics.ts';
import { DynamicScale, GpuTimes, RateLimit } from './render/pacer.ts';
import type { Pipeline, RigidBox } from './render/pipeline.ts';
import { Ragdoll } from './render/ragdoll.ts';
import { SimClient } from './sim/client.ts';
import type { CarSetup } from './physics/carHost.ts';
import { CAR, HEAD, PROPS_AT, PROP_SIZE, WHEEL, carAt, wheelAt, type BestLap, type PlayerSettings } from './sim/protocol.ts';
import { drawnStock } from './garage/fleet.ts';
import { Hud, type HudLevel } from './ui/hud.ts';
import { t, type TextKey } from './ui/i18n.ts';
import { commandKey } from './ui/keys.ts';

export type Quality = 'low' | 'medium' | 'high';

export interface RaceOptions {
  map: MapKey;
  body: BodyId;
  /** Le moteur choisi pour chaque carrosserie ; absent, celui d'origine. */
  engines: Partial<Record<BodyId, string>>;
  /** Ce qui est changé au préréglage de la voiture du joueur ; absent, rien. */
  tuning?: Changes;
  paint: number;
  /** La teinte choisie de chaque véhicule, par son préréglage ; absente, la sienne. */
  paints: Partial<Record<string, number>>;
  /** La carrosserie choisie, de même, quand le dessin en a plusieurs. */
  styles: Partial<Record<string, number>>;
  opponents: number;
  pops: 'preset' | 'off' | 'light' | 'strong';
  settings: PlayerSettings;
  quality: Quality;
  /** Ce que montre l'affichage en course. */
  hud: HudLevel;
  skill?: number;
}

/** La carrosserie de la voiture du joueur, parmi celles de son dessin. */
export const styleOf = (o: RaceOptions, body = o.body, engine = engineFor(body, o.engines[body])): number => {
  const k = ownStyle(engine) ?? o.styles[engine] ?? 0;
  return DESIGNS[body].styles?.[k] ? k : 0;
};

/** Ce que montre la caméra du capot, sur ce qui n'a pas de capot. */
const VIEW_LABEL: Partial<Record<BodyId, Partial<Record<CameraMode, TextKey>>>> = { motorcycle: { hood: 'cam.bars', cabin: 'cam.rider' }, scooter: { hood: 'cam.bars', cabin: 'cam.rider' }, formula: { hood: 'cam.airbox' } };
const OTHERS: readonly BodyId[] = ['supercar', 'coupe', 'compact', 'retro', 'sedan', 'city', 'van'];
/** `?fixe` : la résolution ne bouge pas (captures). */
const FIXED = new URLSearchParams(location.search).has('fixe');
/** L'échelle automatique ne descend pas sous cette part des pixels de l'écran, en long et en large. */
const LEAST_SCALE = 0.5;

/** La physique du dessin d'une carrosserie avec ce moteur et ses réglages, lue une fois. */
const physicsCache = new Map<string, CarPhysics>();
export function drawPhysics(library: Revforge, body: BodyId, engine?: string, tuning?: Changes): CarPhysics {
  const preset = engineFor(body, engine), key = carKey(preset, tuning);
  let p = physicsCache.get(key);
  if (!p) {
    p = key === carKey(preset) ? drawnStock(preset) : undefined;
    if (!p) {
      const read = readPhysics(library, body, preset, tuning);
      read.vehicle.destroy();
      p = read.physics;
    }
    physicsCache.set(key, p);
  }
  return p;
}
/** Celle qu'un autre a lue (le banc, dans son worker) ; et celle qu'on a déjà. */
export const keepPhysics = (key: string, p: CarPhysics): unknown => physicsCache.set(key, p);
export const knownPhysics = (key: string): CarPhysics | undefined => physicsCache.get(key);

export class Frames {
  private readonly ms = new Float32Array(240);
  private n = 0;
  add(v: number): void {
    this.ms[this.n++ % 240] = v;
  }
  /** La moyenne des dernières valeurs. */
  mean(last: number): number {
    const n = Math.min(this.n, last, 240);
    let sum = 0;
    for (let k = 1; k <= n; k++) sum += this.ms[(this.n - k) % 240];
    return n ? sum / n : 0;
  }
  stats(): { median: number; p95: number; worst: number; count: number } {
    const a = Array.from(this.ms.subarray(0, Math.min(this.n, 240))).sort((x, y) => x - y);
    const at = (q: number): number => a[Math.min(a.length - 1, Math.floor(q * a.length))] ?? 0;
    return { median: at(0.5), p95: at(0.95), worst: a[a.length - 1] ?? 0, count: this.n };
  }
}

/**
 * Un meilleur tour vaut pour une carte, une voiture et son moteur ; celui d'origine garde la clé d'avant qu'on puisse en changer. Une voiture réglée a le
 * sien, commun à tous ses réglages.
 */
const bestKey = (o: RaceOptions, route: number): string => {
  const engine = engineFor(o.body, o.engines[o.body]);
  return `revforge-circuit.best.${o.map}.${engine === CAR_PRESETS[o.body] ? o.body : `${o.body}.${engine}`}${isTuned(o.tuning) ? '.tuned' : ''}.${route}`;
};
/** Les tracés dont on garde un meilleur tour. */
const ROUTES = 4;

function loadBest(o: RaceOptions): (BestLap | null)[] {
  return Array.from({ length: ROUTES }, (_, route) => {
    try {
      const kept = JSON.parse(localStorage.getItem(bestKey(o, route)) ?? 'null') as { seconds: number; gates: number[]; trace: (number | null)[] } | null;
      return kept ? { seconds: kept.seconds, gates: kept.gates, trace: Float32Array.from(kept.trace, (v) => v ?? NaN) } : null;
    } catch {
      return null;
    }
  });
}
function saveBest(o: RaceOptions, route: number, best: BestLap): void {
  try {
    localStorage.setItem(bestKey(o, route), JSON.stringify({ seconds: best.seconds, gates: best.gates, trace: Array.from(best.trace, (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null)) }));
  } catch {
    // Un stockage plein ou refusé : le meilleur tour vaut pour cette visite.
  }
}

export class Session {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(58, 1, 0.12, 4500);
  readonly cars: CarView[] = [];
  readonly physics: CarPhysics[] = [];
  readonly effects = new Effects();
  readonly hud: Hud;
  readonly work = new Frames();
  readonly interval = new Frames();
  rig!: CameraRig;
  map!: GameMap;
  mapScene!: MapScene;
  settings: PlayerSettings;
  forces = false;
  slow = false;
  /** La voiture se conduit seule : pour la regarder. */
  auto = false;
  paused = false;
  /** Les phares : d'eux-mêmes sur une carte sombre, ou à la main. */
  lights = false;
  dark = false;
  /** L'ordre de grandeur de la lumière mesurée, pour les essais. */
  brightness = 0;
  ghost = false;
  private readonly spots: THREE.SpotLight[] = [];
  private ghostAmount = 0;
  /** Les boîtes des voitures, pour l'anticrénelage temporel. */
  private readonly boxes: RigidBox[] = [];
  readonly gpu: GpuTimes;
  private readonly rate = new RateLimit();
  private readonly dynamic = new DynamicScale();
  private last = 0;
  private tick = 0;
  private time = 0;
  private rescues = -1;
  private readonly stood = [0, 0];
  private readonly focus: [number, number, number] = [0, 0, 0];
  private readonly pose: [number, number, number] = [0, 0, 0];
  private readonly quat: [number, number, number, number] = [1, 0, 0, 0];
  private disposed = false;

  private constructor(
    readonly options: RaceOptions,
    private readonly renderer: THREE.WebGLRenderer,
    private readonly pipeline: Pipeline,
    private graphics: Graphics,
    private readonly client: SimClient,
    private readonly controls: Controls,
    private readonly sound: GameSound,
    private readonly garage: GameGarage,
    ui: HTMLElement,
  ) {
    this.settings = options.settings;
    this.hud = new Hud(ui, options.hud, (command) => commandKey(controls, command));
    this.gpu = new GpuTimes(renderer.getContext() as WebGL2RenderingContext);
  }

  static async create(options: RaceOptions, deps: { renderer: THREE.WebGLRenderer; pipeline: Pipeline; graphics: Graphics; client: SimClient; controls: Controls; sound: GameSound; garage: GameGarage; library: Revforge; maps: MapCache; ui: HTMLElement; step: (key: TextKey, share: number) => void }): Promise<Session> {
    const s = new Session(options, deps.renderer, deps.pipeline, deps.graphics, deps.client, deps.controls, deps.sound, deps.garage, deps.ui);
    try {
      await s.load(deps.library, deps.maps, deps.step);
    } catch (error) {
      s.dispose();
      throw error;
    }
    return s;
  }

  private async load(library: Revforge, maps: MapCache, step: (key: TextKey, share: number) => void): Promise<void> {
    const { options: o, scene, garage } = this;
    step('loadingMap', 0.1);
    const setups: CarSetup[] = [{ body: o.body, engine: engineFor(o.body, o.engines[o.body]), tuning: o.tuning, pops: o.pops === 'preset' ? undefined : o.pops, paint: o.paint, style: styleOf(o) }];
    for (let k = 0; k < o.opponents; k++) setups.push({ body: OTHERS[k % OTHERS.length], paint: k + 1 });
    // La physique se prépare pendant que la page fait le décor.
    const physicsReady = this.client.init({ type: 'init', wasm: null, map: o.map, cars: setups, settings: o.settings, best: loadBest(o), opponents: o.opponents, skill: o.skill ?? 0.92 });
    for (const c of setups) this.physics.push(styled(drawPhysics(library, c.body, c.engine, c.tuning), c.style));
    const models = Promise.all(setups.map((c, k) => CarView.prepare(garage, this.physics[k], k === 0 ? 0 : 1, k === 0 ? 20 : 10 - k)));
    const ground = await maps.ground(o.map);
    step('loadingMap', 0.35);
    await nextFrame();
    ({ map: this.map, scene: this.mapScene } = await maps.scene(o.map, o.quality));
    void ground;
    scene.add(this.mapScene.root);
    this.mapScene.light(scene, this.renderer, this.map.spawns[0].position);
    step('loadingCar', 0.6);
    await models;
    const statics = new Statics(this.map);
    this.rig = new CameraRig(this.camera, this.map, statics, this.physics[0]);
    this.rig.scenery = new Scenery(this.mapScene.root);
    // D'autres prises à chaque partie ; les mêmes pour une capture (`?fixe`).
    if (!FIXED) this.rig.seed = Math.floor(Math.random() * 2 ** 31);
    setups.forEach((c, k) => {
      const paints = paintsOf(c.body, this.physics[k].style);
      const view = new CarView(this.physics[k], garage, paints[(c.paint ?? 0) % paints.length], k === 0 ? 0 : 1, 2);
      scene.add(view.model.root);
      this.cars.push(view);
      if (isTwoWheeler(c.body)) view.ragdoll = new Ragdoll(this.map, statics);
      this.effects.addCar(k, this.physics[k], view.model.exhaustOutlets);
      const p = this.physics[k];
      // Un peu au-dessus du sol, pour que la route sous la voiture garde son propre mouvement.
      this.boxes.push({ matrix: view.model.frame.matrixWorld, min: new THREE.Vector3(-p.length / 2 - 0.2, -p.width / 2 - 0.25, 0.06), max: new THREE.Vector3(p.length / 2 + 0.2, p.width / 2 + 0.25, p.height + 0.25) });
    });
    const under: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'asphalt', grip: 1 };
    this.effects.marks.ground = (x, z) => this.map.ground(x, -z, under).height + (this.mapScene.skin?.(x, -z) ?? 0);
    this.effects.trail = this.mapScene.trail?.bind(this.mapScene) ?? null;
    scene.add(this.effects.root);
    this.mapScene.adopt?.(scene);
    this.dark = this.measureLight() < 0.35;
    this.setLights(this.dark);
    step('loadingPhysics', 0.85);
    await physicsReady;
    this.hud.setMap(this.map);
    this.client.onsnapshot = (a) => this.receive(a);
    this.client.onbest = (best, route) => saveBest(this.options, route, best);
    this.applyGraphics(this.graphics);
    this.sound.attach(this.physics, this.map);
    // Une flamme pour chaque détonation partie dans le son, de sa force.
    this.sound.onpop = (car, force) => this.effects.pop(car, clamp(force, 0.3, 1));
    this.client.sample();
    this.frameCars(0);
    this.rig.update(this.client.view, 0, 0.016, this.controls.look);
    this.resize();
    // Les programmes de dessin, avant la première image : pas de à-coup au départ.
    const mine = this.cars[0], warm: Promise<unknown>[] = [];
    for (const [on, off] of [[() => mine.model.setGhost(0.9), () => mine.model.setGhost(0)], [() => mine.clearGlass(true), () => mine.clearGlass(false)]] as const) {
      // La carrosserie en fantôme et l'intérieur : d'autres programmes, prêts aussi, pour que changer de caméra ne fige rien.
      on();
      warm.push(this.renderer.compileAsync(mine.model.root, this.camera, scene));
      off();
    }
    warm.push(this.renderer.compileAsync(scene, this.camera));
    await Promise.all(warm);
    // La première image envoie tout à la carte graphique : elle se paie avant que le temps ne parte.
    this.renderer.setViewport(0, 0, innerWidth, innerHeight);
    this.mapScene.update(this.camera, 0);
    this.cars.forEach((c) => c.detail(this.camera, innerHeight));
    this.renderer.render(scene, this.camera);
    await nextFrame();
    step('ready', 1);
  }

  /** Le rideau se lève : le temps part, et les voitures s'entendent. */
  begin(): void {
    if (this.physics[0].preset.launchRpm !== undefined) this.hud.say(t('hud.launch'), 7);
    else if (this.physics[0].preset.boxKind === 'rollers') this.hud.say(t('hud.scooter'), 7);
    else if (this.physics[0].body === 'motorcycle' && this.controls.source !== 'touch') this.hud.say(t('hud.rider').replace('{back}', commandKey(this.controls, 'leanBack')).replace('{forward}', commandKey(this.controls, 'leanForward')), 9);
    this.client.send({ type: 'pause', paused: false });
    this.sound.setQuiet(false);
  }

  /** La lumière de la carte, en ordre de grandeur : pour les phares d'office, et pour que fumée et poussière prennent le jour qu'il fait. */
  private measureLight(): number {
    let sum = 0;
    this.scene.updateMatrixWorld(true);
    const from = new THREE.Vector3(), to = new THREE.Vector3();
    this.scene.traverse((o) => {
      if (o instanceof THREE.DirectionalLight && o.intensity > 0) sum += o.intensity * 0.28 * luminance(o.color) * clamp(o.getWorldPosition(from).sub(o.target.getWorldPosition(to)).normalize().y + 0.25, 0, 1);
      else if (o instanceof THREE.HemisphereLight) sum += o.intensity * 0.3 * luminance(o.color);
      else if (o instanceof THREE.AmbientLight) sum += o.intensity * 0.3 * luminance(o.color);
    });
    if (this.scene.environment) sum += 0.3 * this.scene.environmentIntensity;
    const declared = this.mapScene.dark;
    const light = sum * this.renderer.toneMappingExposure;
    this.brightness = light;
    this.effects.setLight(clamp(sum, 0.06, 1.15));
    return declared === undefined ? light : declared ? 0 : 1;
  }

  setLights(on: boolean): void {
    this.lights = on;
    this.cars.forEach((c) => {
      c.lights = on || this.dark;
    });
    if (on && this.spots.length === 0) {
      const p = this.physics[0];
      for (const side of [-1, 1]) {
        // De quoi lire la route à vingt mètres, même mouillée (au ras du sol, il n’en revient presque rien), sans brûler le sol sous la calandre.
        const l = new THREE.SpotLight(0xfff1d8, 280, 120, 0.5, 0.9, 1.25);
        l.position.set(p.front - 0.12, side * 0.34 * p.width, 0.46 * p.height);
        l.target.position.set(p.front + 24, side * 0.9, -0.15);
        this.cars[0].model.frame.add(l, l.target);
        this.spots.push(l);
      }
    }
    for (const l of this.spots) l.visible = on;
  }

  private receive(a: Float64Array): void {
    const n = a[HEAD.props];
    for (let k = 0; k < n; k++) {
      const o = PROPS_AT + k * PROP_SIZE;
      for (let i = 0; i < 3; i++) this.pose[i] = a[o + 1 + i];
      for (let i = 0; i < 4; i++) this.quat[i] = a[o + 4 + i];
      this.mapScene.setProp(a[o], this.pose, this.quat);
    }
    if (a[HEAD.sparks] > 0) this.effects.sparks(a, a);
    const o = carAt(0);
    const impact = a[o + CAR.impact];
    if (impact > 0.4) this.rig?.hit(impact);
    const rescues = a[o + CAR.rescues];
    const moved = Math.hypot(a[o] - this.stood[0], a[o + 1] - this.stood[1]) > 3;
    this.stood[0] = a[o];
    this.stood[1] = a[o + 1];
    // Une moto relevée là où elle est tombée : la caméra n'a pas à sauter.
    if (this.rescues >= 0 && rescues !== this.rescues && moved) {
      this.rig?.jump();
      this.hud.say(t('hud.reset'));
    }
    this.rescues = rescues;
  }

  resize(): void {
    this.pipeline.resize();
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Les réglages de l'image, changés en jouant. */
  applyGraphics(g: Graphics): void {
    const before = this.graphics;
    this.graphics = g;
    if (!g.dynamic || before.scale !== g.scale || before.aa !== g.aa || before.fps !== g.fps) this.dynamic.reset();
    this.pipeline.configure(g, this.dynamic.share);
    this.mapScene.setShadows?.(g.shadows);
    const most = Math.min(g.anisotropy, this.renderer.capabilities.getMaxAnisotropy());
    for (const texture of [detailTexture(), noiseTexture()]) {
      if (texture.anisotropy === most) continue;
      texture.anisotropy = most;
      texture.needsUpdate = true;
    }
    for (const c of this.cars) c.heavy = g.car === 'fine';
  }

  /** L'échelle de rendu suit la cadence. */
  private adapt(interval: number): void {
    const g = this.graphics;
    if (FIXED || !g.dynamic) return;
    const floor = Math.min(1, LEAST_SCALE / g.scale);
    if (this.dynamic.frame(interval, this.gpu.ms, 1000 / (g.fps || 60), floor)) this.pipeline.configure(g, this.dynamic.share);
  }

  setCamera(mode: CameraMode, wheel = 0): void {
    this.rig.wheel = wheel;
    this.rig.setMode(mode);
  }
  nextCamera(step: 1 | -1): void {
    this.rig.next(step);
  }

  private cameraLabel(): TextKey {
    const mode = this.rig.mode;
    return VIEW_LABEL[this.physics[0].body]?.[mode] ?? (`cam.${mode}` as TextKey);
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.client.send({ type: 'pause', paused });
    this.sound.setQuiet(paused);
    this.last = 0;
  }
  setSlow(slow: boolean): void {
    this.slow = slow;
    this.client.send({ type: 'scale', scale: slow ? 0.25 : 1 });
  }
  setAuto(on: boolean): void {
    this.auto = on;
    this.client.send({ type: 'command', command: { name: 'auto', on } });
  }
  applySettings(settings: PlayerSettings): void {
    this.settings = settings;
    this.client.send({ type: 'settings', settings });
  }
  rescue(): void {
    this.client.send({ type: 'command', command: { name: 'rescue' } });
  }
  /** Partir d'un autre endroit de la carte. */
  startFrom(spawn: number): void {
    this.client.send({ type: 'command', command: { name: 'start', spawn } });
    this.effects.clear();
    this.rig.jump();
  }
  restart(): void {
    this.client.send({ type: 'command', command: { name: 'restart' } });
    this.effects.clear();
    this.rig.jump();
  }

  /** Ce que la voiture du joueur donne à la musique : son allure (m/s), et si elle dérive ou ne touche plus le sol (0 à 1). */
  get drive(): Drive {
    const v = this.client.view, o = carAt(0), speed = Math.abs(v[o + CAR.speed]);
    const flying = [0, 1, 2, 3].every((i) => v[wheelAt(0, i) + WHEEL.load] <= 0);
    return { speed, wild: speed < 6 ? 0 : flying ? 1 : clamp((Math.abs(v[o + CAR.sideslip]) - 0.12) / 0.25, 0, 1) };
  }

  /** Les images montrées par seconde, et ce que chacune coûte à la carte graphique (ms). */
  pace(): { fps: number; gpuMs: number } {
    return { fps: 1000 / Math.max(this.interval.mean(60), 1), gpuMs: this.gpu.ms };
  }

  private frameCars(dt: number): void {
    const v = this.client.view;
    this.cars.forEach((c, k) => c.update(v, k, dt));
  }

  /** Une image. */
  frame(now: number): void {
    if (this.disposed) return;
    this.time += this.tick ? Math.min((now - this.tick) / 1000, 0.1) : 1 / 60;
    this.tick = now;
    // Les commandes partent à chaque battement de l'écran, même quand l'image attend.
    if (!this.paused) this.client.send({ type: 'input', input: { ...this.controls.update(this.time) } });
    if (!FIXED && (this.gpu.waiting >= 2 || !this.rate.due(now, this.graphics.fps))) return;
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.1) : 1 / 60;
    if (this.last && !this.paused) {
      this.interval.add(now - this.last);
      this.adapt(now - this.last);
    }
    this.last = now;
    const t0 = performance.now();
    if (!this.client.sample()) return;
    const v = this.client.view;
    const simDt = this.paused ? 0 : dt * (this.slow ? 0.25 : 1);
    this.cars[0].model.state.inside = this.rig.interior && v[carAt(0) + CAR.fallen] === 0;
    this.frameCars(simDt);
    if (this.rig.mode === 'cabin') this.rig.eye = this.cars[0].eye();
    // La caméra avance du temps que montre l'image, pas de celui de l'écran : sans cela, elle et la voiture tremblent l'une par rapport à l'autre.
    const cut = this.rig.update(v, 0, this.paused ? 0 : Math.min(this.client.advanced, 0.1), this.controls.look);
    // La carrosserie en fantôme : la caméra de suspension, ou à la demande.
    const wantGhost = this.rig.mode === 'suspension' ? 0.9 : this.ghost ? 0.85 : 0;
    if (Math.abs(wantGhost - this.ghostAmount) > 0.004) {
      this.ghostAmount += clamp(wantGhost - this.ghostAmount, -dt * 4, dt * 4);
      if (Math.abs(wantGhost - this.ghostAmount) <= 0.004) this.ghostAmount = wantGhost;
      this.cars[0].model.setGhost(this.ghostAmount);
    }
    // De près, le modèle ne change jamais : ni en accélérant, ni quand le champ s'élargit.
    this.cars[0].near = this.rig.mode !== 'trackside' && this.rig.mode !== 'drone';
    this.cars[0].fine = this.rig.mode === 'suspension' || this.rig.mode === 'hood' || this.rig.mode === 'cabin';
    this.cars[0].clearGlass(this.rig.mode === 'cabin');
    for (const c of this.cars) c.detail(this.camera, innerHeight);
    this.effects.step(v, simDt);
    const o = carAt(0);
    this.focus[0] = v[o];
    this.focus[1] = v[o + 1];
    this.focus[2] = v[o + 2];
    this.mapScene.light(this.scene, this.renderer, this.focus);
    this.mapScene.update(this.camera, this.time);
    if (cut) this.pipeline.cut();
    this.pipeline.render(this.scene, this.camera, this.boxes);
    this.gpu.submitted();
    if (!this.paused) this.sound.listen(v, this.camera, this.client.clock, cut, this.rig.interior);
    this.vibrate(v, now);
    this.hud.update(v, this.physics[0], { camera: this.cameraLabel(), wheel: this.rig.mode === 'suspension' ? this.rig.wheel : null, bike: isTwoWheeler(this.physics[0].body), mode: `mode.${this.settings.shiftMode}` as TextKey, slow: this.slow, clutch: this.waitsClutch(v), forces: this.forces, touch: this.controls.source === 'touch' }, now);
    this.work.add(performance.now() - t0);
  }

  /** Embrayage au pied, en prise, du gaz, et rien ne bouge : le jeu tient encore la pédale, que le joueur n'a pas prise. */
  private waitsClutch(v: Float64Array): boolean {
    const { manual, clutchFoot } = this.settings, { throttle, clutch } = this.controls.input, o = carAt(0);
    return manual && clutchFoot && hasPedal(this.physics[0].preset) && throttle > 0.3 && clutch === 0 && v[o + CAR.gear] !== 0 && Math.abs(v[o + CAR.speed]) < 0.5;
  }

  /** Ce que la manette rend : le relief sous les roues, l'ABS, un choc. */
  private vibrate(v: Float64Array, now: number): void {
    if (this.controls.source !== 'pad') return;
    const o = carAt(0);
    let rough = 0, slide = 0;
    for (let i = 0; i < 4; i++) {
      const w = wheelAt(0, i);
      rough = Math.max(rough, Math.abs(v[w + WHEEL.travelMs]));
      slide = Math.max(slide, v[w + WHEEL.gripUsed] - 1);
    }
    const abs = (v[o + CAR.aids] & 1) !== 0 ? 0.3 : 0;
    this.controls.vibrate(clamp(v[o + CAR.impact] * 0.1 + clamp(rough - 0.25, 0, 1) * 0.35, 0, 0.6), clamp(abs + clamp(slide, 0, 1) * 0.12 + clamp(rough - 0.15, 0, 1) * 0.25, 0, 0.5), now);
  }

  /** L'état, pour les essais. */
  report(): Record<string, unknown> {
    const v = this.client.view, o = carAt(0);
    return {
      time: v[HEAD.time], position: [v[o], v[o + 1], v[o + 2]], speedKmh: v[o + CAR.speed] * 3.6, rpm: v[o + CAR.rpm], gear: v[o + CAR.gear],
      camera: this.rig.mode, cars: v[HEAD.cars], lap: v[HEAD.lapTime], gate: v[HEAD.gate], laps: v[HEAD.laps], map: this.options.map, body: this.options.body, engine: this.physics[0].preset.id, tuned: isTuned(this.options.tuning),
      lod: this.cars[0].model.lod, dark: this.dark, brightness: this.brightness, scale: this.graphics.scale * this.dynamic.share, rescues: v[o + CAR.rescues], starved: this.client.starved, frames: this.client.frames,
      cameraAt: this.camera.position.toArray(), graphics: { ...this.graphics, inside: this.pipeline.resolution.toArray(), screen: this.pipeline.screen.toArray(), gpuMs: this.gpu.ms },
    };
  }
  perf(): Record<string, unknown> {
    const v = this.client.view;
    const info = this.pipeline.stats;
    return { work: this.work.stats(), interval: this.interval.stats(), stepMs: v[HEAD.stepMs], stepWorst: v[HEAD.stepWorstMs], behind: v[HEAD.behind], calls: info.calls, triangles: info.triangles, gpuMs: this.gpu.ms, rendered: this.gpu.count, worker: this.client.inWorker, sound: this.sound.stats(), voices: this.sound.voices, pixelRatio: this.renderer.getPixelRatio() };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.client.onsnapshot = null;
    this.client.onbest = null;
    this.sound.onpop = null;
    this.client.send({ type: 'stop' });
    for (const l of this.spots) l.dispose();
    for (const c of this.cars) c.dispose();
    this.effects.dispose();
    this.gpu.clear();
    this.pipeline.forget();
    // Le décor reste en réserve (mapCache) : une autre partie sur la même carte part tout de suite.
    this.mapScene?.root.removeFromParent();
    this.hud.dispose();
    this.scene.clear();
  }
}

const luminance = (c: THREE.Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

const nextFrame = (): Promise<void> => new Promise((done) => {
  // Laisse la page peindre ce qu'elle annonce avant un long calcul ; un onglet caché n'a pas d'image, le délai suffit.
  const timer = setTimeout(done, 60);
  requestAnimationFrame(() => {
    clearTimeout(timer);
    setTimeout(done, 0);
  });
});
