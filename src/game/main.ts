// Le jeu : l'accueil, le chargement, la partie, la pause. La physique est dans un worker (`?worker=0` la garde dans la page, pour comparer).
import * as THREE from 'three';
import wasmUrl from '#revforge/revforge.wasm?url';
import simdUrl from '#revforge/revforge-simd.wasm?url';
import { Revforge, compileRevforge, supportsSimd, wasmBytes } from '#revforge';
import { engineFor } from '../cars/library.ts';
import { carries, readLink, type Refused } from '../cars/link.ts';
import { BODY_IDS, type BodyId } from '../cars/physics.ts';
import { DEFAULT_BINDINGS, readBindings, type Bindings } from './bindings.ts';
import { mixOf, type GameMix } from './audio/mix.ts';
import { SOUND_MODES, type SoundMode } from './audio/quality.ts';
import { BREATH, RACE, SONG, type Scene as Place } from './audio/score.ts';
import { GameSound } from './audio/sound.ts';
import { readTunings, tune, writeTunings, type Swap } from './garage/store.ts';
import { Controls, type Action } from './input.ts';
import { MapCache } from './mapCache.ts';
import { prepareTextures } from '../maps/scene/textures.ts';
import { MAPS, SPARE, type MapKey } from './maps.ts';
import { CAMERAS, type CameraMode } from './render/cameras.ts';
import { GameGarage } from './render/garage.ts';
import { graphicsOf, modestGpu, sanitized, type Graphics, type Scenery } from './render/graphics.ts';
import { Pipeline } from './render/pipeline.ts';
import { DynamicScale, GpuTimes } from './render/pacer.ts';
import { Session, type Quality, type RaceOptions } from './session.ts';
import { SimClient } from './sim/client.ts';
import type { PlayerInput } from './sim/protocol.ts';
import { GAME_TYRES, HANDLINGS } from './sim/handling.ts';
import { DEFAULT_SETTINGS } from './sim/settings.ts';
import type { AudioDeps, MusicSettings } from './ui/audio.ts';
import { Gate, steady, tasks } from './ui/gate.ts';
import { Home, type Screen } from './ui/home.ts';
import { LEVELS } from './ui/hud.ts';
import { fixed, initialLang, onLang, setLang, t } from './ui/i18n.ts';
import { watchKeys } from './ui/keys.ts';
import { mapTitle } from './ui/routes.ts';
import { Pause } from './ui/pause.ts';
import type { SettingsDeps } from './ui/settings.ts';

const params = new URLSearchParams(location.search);
setLang(initialLang());
watchKeys();
const $ = (id: string): HTMLElement => document.getElementById(id)!;

// ── Le dessin ──
const canvas = $('stage') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: params.has('shot') });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const pipeline = new Pipeline(renderer);
const gpu = gpuName(renderer.getContext());

// ── Ce qu'on garde d'une visite à l'autre ──
const STORE = 'revforge-circuit.game';
interface Kept { options: RaceOptions; volume: number; mix: GameMix; music: MusicSettings; sound: SoundMode; graphics: Graphics; rumble: boolean; controls: Bindings }
/** La carte graphique, telle que le navigateur la nomme (Firefox n'en donne que la famille). */
function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  let name = String(gl.getParameter(gl.RENDERER) ?? '');
  // Chromium ne le dit que par cette extension, que Firefox juge dépassée.
  if (!name || name === 'WebKit WebGL') {
    const e = gl.getExtension('WEBGL_debug_renderer_info');
    if (e) name = String(gl.getParameter(e.UNMASKED_RENDERER_WEBGL) ?? '');
  }
  // « ANGLE (Intel, Mesa Intel(R) UHD Graphics 630 (CFL GT2), OpenGL ES 3.2) » : le milieu suffit.
  return /^ANGLE \([^,]*, (.*), [^,]*\)$/.exec(name)?.[1] ?? name;
}
const maps: MapKey[] = [...MAPS.map((m) => m.key), ...(MAPS.length === 0 || params.has('secours') ? [SPARE.key] : [])];

function restore(): Kept {
  const options: RaceOptions = { map: maps[0], body: 'compact', engines: {}, paint: 0, paints: {}, styles: {}, opponents: 0, pops: 'preset', quality: 'medium', hud: 'essential', settings: { ...DEFAULT_SETTINGS, aids: { ...DEFAULT_SETTINGS.aids } } };
  let volume = 0.8, mix = mixOf(null), rumble = true, sound: SoundMode = 'auto';
  const music: MusicSettings = { volume: 0.8, race: true };
  let controls = DEFAULT_BINDINGS;
  // Une puce intégrée part du préréglage bas ; les autres, du moyen.
  const first = modestGpu(gpu) ? 'low' : 'medium';
  let graphics = graphicsOf(first);
  options.quality = first;
  try {
    const kept = JSON.parse(localStorage.getItem(STORE) ?? 'null') as Partial<Kept> | null;
    if (kept?.options) {
      const { settings, ...rest } = kept.options;
      Object.assign(options, rest);
      Object.assign(options.settings, settings, { aids: { ...options.settings.aids, ...settings?.aids } });
      // Des réglages d'avant les styles de conduite : leurs pneus étaient ceux d'office, pas un choix pour la neige ou la terre.
      if (settings && !('handling' in settings)) options.settings.tyre = DEFAULT_SETTINGS.tyre;
      if (!HANDLINGS.includes(options.settings.handling)) options.settings.handling = DEFAULT_SETTINGS.handling;
      if (!GAME_TYRES.includes(options.settings.tyre)) options.settings.tyre = DEFAULT_SETTINGS.tyre;
    }
    if (typeof kept?.volume === 'number') volume = kept.volume;
    if (kept?.rumble === false) rumble = false;
    controls = readBindings(kept?.controls);
    mix = mixOf(kept?.mix);
    if (typeof kept?.music?.volume === 'number') music.volume = Math.max(0, Math.min(1, kept.music.volume));
    if (kept?.music?.race === false) music.race = false;
    if (kept?.sound && SOUND_MODES.includes(kept.sound)) sound = kept.sound;
    graphics = sanitized(kept?.graphics, graphics);
  } catch {
    // Rien de gardé : les réglages d'origine.
  }
  const asked = params.get('map') as MapKey | null;
  if (asked && maps.includes(asked)) options.map = asked;
  if (!maps.includes(options.map)) options.map = maps[0];
  const car = params.get('car') as BodyId | null;
  if (car && BODY_IDS.includes(car)) options.body = car;
  if (!BODY_IDS.includes(options.body)) options.body = 'compact';
  // Un moteur gardé d'une autre version, ou une adresse écrite à la main : ce qui n'existe pas s'ignore (`engineFor`).
  if (typeof options.engines !== 'object' || options.engines === null) options.engines = {};
  const engine = params.get('engine');
  if (engine) options.engines[options.body] = engine;
  // Avant les teintes par véhicule, il n'y en avait qu'une : celle de la voiture qu'on avait choisie.
  if (typeof options.paints !== 'object' || options.paints === null) options.paints = {};
  if (typeof options.styles !== 'object' || options.styles === null) options.styles = {};
  if (!LEVELS.includes(options.hud)) options.hud = 'essential';
  const quality = params.get('quality') as Quality | null;
  if (quality && ['low', 'medium', 'high'].includes(quality)) options.quality = quality;
  const mode = params.get('sound') as SoundMode | null;
  if (mode && SOUND_MODES.includes(mode)) sound = mode;
  if (params.has('music')) music.volume = Math.max(0, Math.min(1, Number(params.get('music')) || 0));
  if (params.has('opponents')) options.opponents = Math.max(0, Math.min(7, Number(params.get('opponents')) || 0));
  const set: Partial<Record<keyof Graphics, unknown>> = {};
  for (const key of Object.keys(graphics) as (keyof Graphics)[]) {
    const v = params.get(`image.${key}`);
    if (v !== null) set[key] = /^-?[\d.]+$/.test(v) ? Number(v) : v === 'true' ? true : v === 'false' ? false : v;
  }
  return { options, volume, mix, music, sound, graphics: sanitized({ ...graphics, ...set }, graphics), rumble, controls };
}
const kept = restore();
const keep = (): void => {
  try {
    localStorage.setItem(STORE, JSON.stringify(kept));
  } catch {
    // Sans stockage, les réglages valent pour cette visite.
  }
};

// Les voitures réglées, à part : un état abîmé de l'un ne touche pas l'autre.
const CARS = 'revforge-circuit.tuning';
const tunings = readTunings(((): string | null => {
  try {
    return localStorage.getItem(CARS);
  } catch {
    return null;
  }
})());
const keepTunings = (): void => {
  try {
    localStorage.setItem(CARS, writeTunings(tunings));
  } catch {
    // Elles valent pour cette visite.
  }
};

const gate = new Gate($('gate'));

async function main(): Promise<void> {
  gate.show(t('title'));
  // La part de chaque tâche suit le temps qu'elle prend sur un ordinateur ordinaire.
  const load = tasks(100, (text, share) => gate.step(text, share));
  const bytes = await load(t('gate.engine'), 8, wasmBytes(supportsSimd() ? simdUrl : wasmUrl));
  const library = new Revforge(await load(t('gate.engine'), 4, compileRevforge(bytes)));
  const client = new SimClient(params.get('worker') !== '0');
  const garage = new GameGarage();
  const mapCache = new MapCache();
  const sound = new GameSound(client, bytes, library.module);
  sound.setVolume(kept.volume);
  sound.setMix(kept.mix);
  sound.setMode(kept.sound);
  sound.setMusic(kept.music.volume);
  /** L'écran où l'on est, pour la musique. */
  const enter = (place: Place, seconds?: number): void => sound.music?.enter(place, seconds);
  const controls = new Controls(window, () => undefined);
  controls.bindTouch(canvas);
  let session: Session | null = null;
  let loading = false;
  let last = 0;
  /** Où était le levier d'une grille en H. */
  let slot: number | null = null;
  /** Le rideau de l'ouverture est levé. */
  let open = false;

  const setGraphics = (g: Graphics, scenery: Scenery): void => {
    kept.graphics = g;
    kept.options.quality = scenery;
    session?.applyGraphics(g);
    counter.hidden = !g.counter || !session;
    keep();
  };
  const audio: AudioDeps = {
    volume: () => kept.volume,
    setVolume: (v) => {
      kept.volume = v;
      sound.setVolume(v);
      keep();
    },
    mix: () => kept.mix,
    setMix: (m) => {
      kept.mix = m;
      sound.setMix(m);
      keep();
    },
    music: () => kept.music,
    setMusic: (m) => {
      kept.music = m;
      sound.setMusic(m.volume);
      sound.music?.setRacing(m.race);
      keep();
    },
    mode: () => kept.sound,
    setMode: (m) => {
      kept.sound = m;
      sound.setMode(m);
      keep();
    },
    tier: () => sound.tier,
  };
  controls.rumble = kept.rumble;
  controls.bindings = kept.controls;
  /** Les réglages, les mêmes à l'accueil et dans la pause. */
  const settings: SettingsDeps = {
    image: { graphics: () => kept.graphics, scenery: () => kept.options.quality, set: setGraphics, about: () => ({ gpu, inside: session ? [pipeline.resolution.x, pipeline.resolution.y] : null }), playing: () => session !== null },
    audio,
    settings: () => kept.options.settings,
    apply: () => {
      session?.applySettings({ ...kept.options.settings, aids: { ...kept.options.settings.aids } });
      keep();
    },
    before: () => kept.options,
    playing: () => session !== null,
    map: () => kept.options.map,
    commands: {
      controls,
      set: (b) => {
        controls.bindings = kept.controls = b;
        keep();
      },
      setRumble: (v) => {
        controls.rumble = kept.rumble = v;
        keep();
      },
    },
  };
  // Une voiture venue du simulateur, par l'adresse. Le lien s'en efface : recharger la page ne défait pas ce qu'on y a réglé depuis.
  let arrival: Swap | Refused | null = null;
  if (carries(location.hash)) {
    const car = readLink(location.hash), { options } = kept;
    history.replaceState(null, '', location.pathname + location.search);
    if (typeof car === 'string') arrival = car;
    else {
      arrival = { engine: car.engine, was: engineFor(options.body, options.engines[options.body]), before: tunings.changes[car.engine] ?? {} };
      options.body = car.body;
      options.engines[car.body] = car.engine;
      tune(tunings, car.engine, car.changes);
      keepTunings();
      keep();
    }
  }
  // Un autre lien, collé dans l'adresse d'une page déjà ouverte : le navigateur ne la recharge pas de lui-même.
  window.addEventListener('hashchange', () => {
    if (carries(location.hash)) location.reload();
  });
  const home = new Home({
    settings, renderer, library, garage, sound, scout: () => new SimClient(params.get('worker') !== '0'), root: $('home'), maps, options: kept.options, tunings, keepTunings,
    go: () => void start(), changed: keep, enter,
  });
  sound.setQuiet(false);
  const pause = new Pause($('pause'), {
    settings,
    where: () => ({ engine: engineFor(kept.options.body, kept.options.engines[kept.options.body]), map: kept.options.map }),
    resume: () => setPaused(false),
    restart: () => {
      session?.restart();
      setPaused(false);
    },
    leave: (to) => leave(to),
    spawns: () => session?.map.spawns.length ?? 0,
    startFrom: (spawn) => {
      session?.startFrom(spawn);
      setPaused(false);
    },
  });

  // ── Le compteur d'images ──
  const counter = $('counter');
  setInterval(() => {
    if (!session || counter.hidden) return;
    const { fps, gpuMs } = session.pace();
    const { x, y } = pipeline.resolution;
    counter.textContent = `${fixed(fps, 0)} ${t('image.perSecond')} · ${fixed(gpuMs, 1)} ms · ${x} × ${y}`;
  }, 500);

  // ── Le son, au premier geste ──
  const soundBadge = $('sound') as HTMLButtonElement;
  const showSound = (): void => {
    soundBadge.hidden = sound.state === 'on' || (sound.state === 'off' && !session);
    soundBadge.textContent = t(sound.state === 'failed' ? 'sound.failed' : sound.state === 'starting' ? 'sound.starting' : 'sound.start');
    soundBadge.dataset.state = sound.state;
  };
  sound.onstate = () => {
    showSound();
    home.hearing();
  };
  soundBadge.addEventListener('click', () => void sound.start());
  for (const type of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(type, () => {
    if (open && sound.state === 'off') void sound.start();
  }, { capture: true });
  onLang(() => {
    showSound();
    document.title = t('title');
  });

  // ── Les écrans ──
  async function start(): Promise<void> {
    if (loading) return;
    loading = true;
    const t0 = performance.now();
    gate.show(mapTitle(kept.options.map));
    home.setVisible(false);
    sound.setQuiet(true);
    enter('loading', 0.5);
    void sound.music?.hold(RACE).catch((error: unknown) => console.warn(error));
    try {
      session?.dispose();
      session = null;
      session = await Session.create({ ...kept.options, tuning: tunings.changes[engineFor(kept.options.body, kept.options.engines[kept.options.body])], settings: { ...kept.options.settings, aids: { ...kept.options.settings.aids } } }, {
        renderer, pipeline, graphics: kept.graphics, client, controls, sound, garage, library, maps: mapCache, ui: $('ui'),
        step: (key, share) => gate.step(t(key), 0.9 * share),
      });
      // Derrière le rideau, jusqu'à ce que l'image tienne sa cadence.
      const playing = session;
      resize();
      gate.step(t('gate.warm'), 0.92);
      await steady((now) => playing.frame(now));
      gate.step(t('ready'), 1);
      // La partie commence sur une barre de mesure : une montée, et le morceau repart.
      const { music } = sound;
      if (music?.playing && sound.state === 'on') {
        const at = await music.jump(RACE, 0.8);
        if (kept.music.race) music.launch(at);
        await music.until(at);
      }
      enter('race', 0.08);
      // L'Échap qui a fermé un écran de l'accueil ne met pas la partie en pause.
      controls.take();
      controls.driving = true;
      session.begin();
      gate.open();
      counter.hidden = !kept.graphics.counter;
      loadedMs = performance.now() - t0;
      showSound();
    } catch (error) {
      console.error(error);
      gate.fail(`${t('loadError')} : ${error instanceof Error ? error.message : String(error)}`);
      setTimeout(() => {
        gate.open();
        home.setVisible(true);
        sound.setQuiet(false);
      }, 2500);
    } finally {
      loading = false;
      last = 0;
    }
  }
  let loadedMs = 0;

  function leave(to: Screen = 'home'): void {
    pause.close();
    controls.driving = false;
    controls.release();
    $('touch').hidden = true;
    sound.setQuiet(true);
    session?.dispose();
    session = null;
    counter.hidden = true;
    resize();
    // La respiration du morceau : on souffle aussi.
    void sound.music?.jump(BREATH).then(() => home.align(sound.music!.beat)).catch((error: unknown) => console.warn(error));
    home.align(sound.music?.beat ?? 0);
    home.setVisible(true, to);
    sound.setQuiet(false);
    showSound();
  }

  function setPaused(paused: boolean): void {
    if (!session) return;
    session.setPaused(paused);
    enter(paused ? 'pause' : 'race', paused ? 0.12 : 0.2);
    controls.driving = !paused;
    controls.release();
    if (paused) pause.open();
    else pause.close();
  }

  function act(action: Action): void {
    const s = session;
    if (!s) return;
    const o = kept.options.settings;
    const set = (): void => {
      s.applySettings({ ...o, aids: { ...o.aids } });
      keep();
    };
    switch (action) {
      case 'shiftUp': client.send({ type: 'command', command: { name: 'shift', direction: 1 } }); break;
      case 'shiftDown': client.send({ type: 'command', command: { name: 'shift', direction: -1 } }); break;
      case 'reverse': client.send({ type: 'command', command: { name: 'reverse' } }); break;
      case 'crank': client.send({ type: 'command', command: { name: 'crank' } }); break;
      case 'camera': s.nextCamera(1); break;
      case 'cameraBack': s.nextCamera(-1); break;
      case 'physics': s.forces = !s.forces; break;
      case 'rescue': s.rescue(); break;
      case 'restart': s.restart(); break;
      case 'pause': setPaused(!s.paused); break;
      case 'lights': s.setLights(!s.lights); break;
      case 'slow': s.setSlow(!s.slow); break;
      case 'ghost': s.ghost = !s.ghost; break;
      case 'auto':
        s.setAuto(!s.auto);
        s.hud.say(t(s.auto ? 'hud.auto' : 'hud.manual'));
        break;
      case 'mute':
        sound.mute(!sound.muted);
        break;
      case 'gearbox':
        o.manual = !o.manual;
        set();
        s.hud.say(t(o.manual ? 'gearbox.manual' : 'gearbox.auto'));
        break;
      case 'mode': {
        const modes = ['normal', 'eco', 'sport', 'track', 'paddles'] as const;
        o.shiftMode = modes[(modes.indexOf(o.shiftMode) + 1) % modes.length];
        set();
        s.hud.say(t(`mode.${o.shiftMode}`));
        break;
      }
      case 'display':
        kept.options.hud = LEVELS[(LEVELS.indexOf(kept.options.hud) + 1) % LEVELS.length];
        s.hud.show(kept.options.hud);
        keep();
        break;
    }
  }

  // Au doigt : trois boutons, et les deux pouces conduisent (voir Controls.bindTouch).
  const touchBar = $('touch');
  for (const [key, action] of [['key.pause', 'pause'], ['key.camera', 'camera'], ['key.rescue', 'rescue']] as const) {
    const b = document.createElement('button');
    b.addEventListener('click', () => controls.push(action));
    touchBar.append(b);
    const name = (): void => {
      b.textContent = t(key);
    };
    name();
    onLang(name);
  }

  // Le regard autour, à la souris tenue.
  let drag: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (session && e.pointerType === 'mouse') drag = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointermove', (e) => {
    if (!drag || !session?.rig) return;
    session.rig.yaw = Math.max(-2.8, Math.min(2.8, session.rig.yaw - (e.clientX - drag.x) * 0.005));
    session.rig.pitch = Math.max(-0.35, Math.min(0.6, session.rig.pitch + (e.clientY - drag.y) * 0.003));
    drag = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('pointerup', () => {
    drag = null;
  });
  window.addEventListener('blur', () => {
    if (session && !session.paused && !params.has('nopause')) setPaused(true);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && session && !session.paused && !params.has('nopause')) setPaused(true);
    if (!session && !loading) sound.rest(document.hidden);
    else sound.music?.rest(document.hidden);
  });

  function resize(): void {
    if (session) session.resize();
    else pipeline.resize();
  }
  window.addEventListener('resize', resize);
  resize();

  /** Le décor d'une carte, et ses programmes de dessin, compilés d'avance sous la lumière et les lampes qu'aura la partie. */
  async function prepareMap(key: MapKey, quality: Quality): Promise<void> {
    const { map: ground, scene } = await mapCache.scene(key, quality);
    if (session || loading) return;
    const warm = new THREE.Scene();
    warm.add(scene.root, new THREE.PointLight(0xffffff, 0));
    scene.light(warm, renderer, ground.spawns[0].position);
    const eye = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.12, 4500), p = ground.spawns[0].position;
    eye.position.set(p[0], p[2] + 2, -p[1]);
    await renderer.compileAsync(warm, eye);
    if (scene.root.parent === warm) warm.remove(scene.root);
  }

  // Quand on ne touche à rien, la carte choisie se prépare : le départ ne l'attend plus. Son sol, dans le worker ; son décor occupe la page plusieurs
  // secondes, et ne se construit que sous un écran qui cache le tunnel : rien ne fige une voiture qui roule.
  let idleSince = performance.now(), prepared = '';
  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(type, () => {
    idleSince = performance.now();
  }, { passive: true });
  setInterval(() => {
    const { map, quality } = kept.options;
    if (!open || session || loading || document.hidden || mapCache.has(map, quality) || performance.now() - idleSince < 1600 || !home.settled) return;
    idleSince = performance.now() + 2000;
    if (prepared !== map) client.send({ type: 'prepare', map });
    prepared = map;
    if (home.staged) return;
    void prepareMap(map, quality).catch((error: unknown) => console.warn(map, error));
  }, 400);

  // Le tunnel tient sa cadence : une puce modeste le calcule moins fin plutôt que par à-coups.
  const gpuTimes = new GpuTimes(renderer.getContext() as WebGL2RenderingContext), easy = new DynamicScale();
  let owed = 0;
  const tunnel = (dt: number): void => {
    pipeline.page(() => home.draw(dt), easy.share);
    gpuTimes.submitted();
  };
  renderer.setAnimationLoop((now) => {
    if (!open) return;
    const spent = last ? (now - last) / 1000 : 1 / 60, dt = Math.min(spent, 0.1);
    last = now;
    if (session && !loading) {
      for (const a of controls.take()) act(a);
      // Un levier qu'on engage demande une boîte manuelle.
      const { lever } = controls.input;
      if (lever !== slot && lever && !session.paused && !kept.options.settings.manual) act('gearbox');
      slot = lever;
      touchBar.hidden = controls.source !== 'touch' || session.paused;
      session.frame(now);
      sound.music?.follow(session.drive);
      // Le regard revient quand on lâche la souris.
      if (!drag && session.rig) {
        session.rig.yaw *= Math.exp(-dt / 0.35);
        session.rig.pitch *= Math.exp(-dt / 0.35);
      }
    } else if (!loading) {
      home.tick(dt);
      // Les cartes et les réglages couvrent le tunnel : il ne se dessine pas dessous.
      // À moins de quatre images par seconde seulement, il ralentit.
      owed = home.staged ? Math.min(owed + spent, 0.25) : 0;
      if (!home.staged || gpuTimes.waiting > 1) return;
      tunnel(owed);
      if (home.settled && !document.hidden) easy.frame(1000 * Math.min(owed, 0.1), gpuTimes.ms, 1000 / 60, 0.8);
      owed = 0;
    }
  });

  // Pour les essais et les captures.
  (globalThis as unknown as { game: unknown }).game = {
    start, leave, act, setPaused, options: kept.options, tunings, get graphics() { return kept.graphics; }, setGraphics: (g: Partial<Graphics>) => setGraphics({ ...kept.graphics, ...g }, kept.options.quality), home, client, renderer, pipeline,
    get session() { return session; },
    get loadedMs() { return loadedMs; },
    get sound() { return { state: sound.state, rms: sound.rms(), peak: sound.peak(), stats: sound.stats(), voices: sound.voices, details: sound.details, tier: sound.tier, ...sound.pacing }; },
    get music() { return sound.music; },
    startSound: () => sound.start(),
    cameras: CAMERAS,
    setCamera: (m: CameraMode, wheel = 0) => session?.setCamera(m, wheel),
    script: (f: ((seconds: number) => Partial<PlayerInput>) | null) => {
      controls.script = f;
    },
    report: () => session?.report(),
    perf: () => session?.perf(),
    auto: (on: boolean) => session?.setAuto(on),
    place: (x: number, y: number, heading: number, speed: number) => {
      client.send({ type: 'command', command: { name: 'place', x, y, heading, speed } });
      session?.rig.jump();
    },
  };

  // ── Le rideau ──
  // Rien ne se montre ni ne joue avant que tout soit là : la voiture au plus fin, les cartes, le son et le début de la musique ; puis l'image, stable.
  // Ce qui échoue ou ne répond pas ne retient personne : passé son délai (ms), on ouvre sans lui, et il arrive quand il peut.
  const optional = (work: Promise<unknown>, most = 30_000): Promise<unknown> => Promise.race([work.catch((error: unknown) => console.warn(error)), new Promise((r) => setTimeout(r, most))]);
  const { map, quality } = kept.options;
  await Promise.all([
    load(t('gate.car'), 30, optional(home.ready(), 45_000)),
    load(t('gate.look'), 8, Promise.all([optional(prepareTextures()), ...['800 40px "Big Shoulders Display"', '700 21px "Big Shoulders Display"', '400 14px "Inter Tight"', '600 14px "Inter Tight"'].map((font) => optional(document.fonts.load(font)))])),
    load(t('gate.sound'), 20, optional(sound.prepare([0, SONG.slice]))),
    load(t('gate.map'), 20, optional(prepareMap(map, quality), 60_000)),
  ]);
  await load(t('gate.warm'), 10, (async () => {
    await optional(home.warm());
    await steady((_, interval) => {
      tunnel(0);
      easy.frame(interval, gpuTimes.ms, 1000 / 60, 0.8);
    });
  })());
  sound.music?.setRacing(kept.music.race);
  if (params.has('go')) {
    home.reveal(0);
    open = true;
    await start();
    return;
  }
  await gate.ask(t('gate.start'), t('gate.note'));
  // Le geste ouvre le son ; la musique et la route partent ensemble, sur le premier temps.
  const opening = sound.start(), { music } = sound;
  music?.set('home');
  await Promise.race([optional(Promise.all([opening, music?.jump(0)])), new Promise((r) => setTimeout(r, 1500))]);
  home.reveal(music?.beat ?? 0);
  last = 0;
  open = true;
  gate.open();
  showSound();
  if (arrival) home.arrive(arrival);
}

main().catch((error: unknown) => {
  console.error(error);
  gate.fail(`${t('loadError')} : ${error instanceof Error ? error.message : String(error)}`);
});
