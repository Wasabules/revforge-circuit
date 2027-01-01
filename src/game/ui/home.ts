// L'accueil : le véhicule choisi roule dans le tunnel (render/parade.ts) ; autour, choisir un véhicule, une carte, une conduite, et rouler. Les maillages
// se construisent pendant qu'on choisit : le départ est prêt.
import type * as THREE from 'three';
import type { Revforge } from '#revforge';
import { ownStyle, styled, type BodyId, type CarPhysics } from '../../cars/physics.ts';
import { DESIGNS, paintsOf } from '../../cars/designs/index.ts';
import type { PaintSpec } from '../../cars/materials.ts';
import { engineFor, presetOf } from '../../cars/library.ts';
import { SECTION_IDS, baseOf, carKey, changedIn, configOf, isTuned, type CarConfig, type Changes } from '../../cars/tuning.ts';
import { SOURCES } from '../../links.ts';
import type { Refused } from '../../cars/link.ts';
import { Bench } from '../garage/bench.ts';
import { VEHICLES, vehicleName, vehicleOf, type Vehicle } from '../garage/fleet.ts';
import type { Figures } from '../garage/measure.ts';
import { tune, type SavedCar, type Swap, type Tunings } from '../garage/store.ts';
import type { MapKey } from '../maps.ts';
import type { GameGarage } from '../render/garage.ts';
import { Parade, type Entry, type Stage } from '../render/parade.ts';
import { drawPhysics, keepPhysics, knownPhysics, styleOf, type RaceOptions } from '../session.ts';
import type { Scene } from '../audio/score.ts';
import { sourcesOf } from '../bindings.ts';
import type { GameSound } from '../audio/sound.ts';
import type { SimClient } from '../sim/client.ts';
import { pullOf } from '../sim/convoy.ts';
import type { MapInfo } from '../sim/protocol.ts';
import { add, button } from './dom.ts';
import { glyph } from './glyph.ts';
import { currentLang, fixed, onLang, setLang, t } from './i18n.ts';
import { Routes, drawFlat, kindText, lengthText, mapTitle } from './routes.ts';
import { SettingsPanel, mountedOn, type SettingsDeps, type Tab } from './settings.ts';
import { Tuner, fill, horses } from './tuning.ts';
import { Reel, bars, likeText } from './vehicles.ts';

interface HomeDeps {
  settings: SettingsDeps;
  renderer: THREE.WebGLRenderer;
  library: Revforge;
  scout: () => SimClient;
  garage: GameGarage;
  sound: GameSound;
  root: HTMLElement;
  maps: readonly MapKey[];
  options: RaceOptions;
  /** Les voitures réglées qu'on garde, et de quoi les écrire. */
  tunings: Tunings;
  keepTunings: () => void;
  go: () => void;
  changed: () => void;
  /** L'écran a changé : la musique le suit. */
  enter: (scene: Scene) => void;
}

export type Screen = 'home' | 'cars' | 'maps' | 'settings';

/** Un haut-parleur et ses ondes, ou barré. */
/** Les touches qui font marcher la page : elles n'y servent pas à autre chose. */
const PAGE: readonly string[] = ['Space', 'Enter', 'NumpadEnter', 'Tab', 'ArrowLeft', 'ArrowRight'];
const SPEAKER = '<svg viewBox="0 0 20 20" aria-hidden="true"><path class="cone" d="M3 7.5h3L10.5 4v12L6 12.5H3z"/><path class="waves" d="M13 7.2a4 4 0 0 1 0 5.6M15.2 5a7 7 0 0 1 0 10"/><path class="cut" d="m13 7.6 4.8 4.8m0-4.8L13 12.4"/></svg>';

export class Home {
  private readonly parade: Parade;
  private readonly infos = new Map<MapKey, MapInfo>();
  private screen: Screen = 'home';
  visible = true;
  /** Le fond des écrans du tunnel, où l'on tourne autour de la voiture. */
  private readonly stage = add('div', 'stage', null);
  private box: Stage = { left: 0, right: innerWidth, top: 0, bottom: innerHeight };
  /** Ce que donne chaque voiture, mesuré ; et celles qui n'ont pas pu l'être. */
  private readonly bench: Bench;
  private readonly failed = new Set<string>();
  private readonly tuner: Tuner;
  private readonly reel: Reel;
  private readonly routes: Routes;
  private readonly panel: SettingsPanel;

  constructor(private readonly d: HomeDeps) {
    this.parade = new Parade(d.renderer, d.garage, d.sound);
    this.bench = new Bench(d.library, ({ key }, a) => {
      if (a.physics) keepPhysics(key, a.physics);
      if (a.error) {
        console.warn(key, a.error);
        this.failed.add(key);
      }
      if (this.key !== key) return;
      if (a.physics) void this.parade.wear(this.entry(a.physics));
      this.spec();
    });
    this.tuner = new Tuner({
      body: () => this.o.body,
      engine: () => this.engine,
      changes: () => this.changes,
      put: (changes) => this.tune(changes),
      wear: (car) => {
        const swap = this.load(car);
        return () => this.unload(swap);
      },
      saved: () => d.tunings.saved,
      keep: d.keepTunings,
      physics: () => this.parade.physics ?? this.read(),
      figures: () => this.figures,
      pops: () => this.o.pops,
      close: () => this.closeTuner(),
      go: d.go,
    });
    this.reel = new Reel({ chosen: () => this.engine, choose: (id) => this.choose(vehicleOf(id)), close: () => this.show('home') });
    this.routes = new Routes({
      maps: d.maps, chosen: () => this.o.map, info: (key) => this.infos.get(key), close: () => this.show('home'),
      choose: (key) => {
        this.o.map = key;
        d.changed();
      },
      tyres: () => (this.o.settings.tyre === 'auto' ? mountedOn(this.o.map) : t(`tyre.${this.o.settings.tyre}`)),
    });
    this.panel = new SettingsPanel(d.settings);
    this.turnable(this.stage);
    addEventListener('keydown', (e) => this.key_(e));
    addEventListener('keyup', (e) => {
      if (this.does('throttle', e)) this.gas(false);
    });
    addEventListener('blur', () => this.gas(false));
    addEventListener('resize', () => this.visible && this.screen !== 'settings' && this.redraw());
    onLang(() => this.build());
    this.o.paint = this.paintOf(vehicleOf(this.engine));
    d.root.dataset.veiled = '';
    d.root.inert = true;
    this.build();
    void this.parade.wear(this.entry(this.read()));
    this.described = this.describe();
  }

  private readonly described: Promise<void>;
  /** Tout ce que montre l'accueil est là : la voiture au plus fin, sa fiche, et le tracé de chaque carte. */
  async ready(): Promise<void> {
    await Promise.all([this.parade.complete(), this.described]);
    // Une voiture réglée se mesure dans un worker : sa fiche, sans attendre sans fin.
    for (const end = performance.now() + 12_000; !this.figures && performance.now() < end;) await new Promise((r) => setTimeout(r, 40));
  }
  /** Les programmes de dessin du tunnel et de sa voiture, compilés d'avance. */
  warm(): Promise<void> {
    return this.parade.warm();
  }
  /** Le rideau se lève : la route au temps `beat` de la musique, la voiture au loin, et ce qu'on choisit un instant après. */
  reveal(beat: number): void {
    this.parade.open(this.entry(this.read()), beat);
    delete this.d.root.dataset.veiled;
    this.d.root.inert = false;
  }
  /** La route se cale sur la musique, avant qu'on la revoie. */
  align(beat: number): void {
    this.parade.align(beat);
  }

  private get o(): RaceOptions {
    return this.d.options;
  }
  /** La voiture choisie est là : on peut préparer la carte. */
  get settled(): boolean {
    return this.parade.still;
  }
  /** La voiture se voit : les cartes et les réglages ont leur propre fond. */
  get staged(): boolean {
    return this.visible && (this.screen === 'home' || this.screen === 'cars');
  }

  // ── Le véhicule choisi, ses réglages ──

  private get engine(): string {
    return engineFor(this.o.body, this.o.engines[this.o.body]);
  }
  private get changes(): Changes {
    return this.d.tunings.changes[this.engine] ?? {};
  }
  private get key(): string {
    return carKey(this.engine, this.changes);
  }
  private get config(): CarConfig {
    return configOf(presetOf(this.engine), this.changes);
  }
  private get figures(): Figures | 'failed' | undefined {
    return this.failed.has(this.key) ? 'failed' : this.bench.figures(this.engine, this.changes);
  }
  private paints(body: BodyId = this.o.body, engine = this.engine): readonly PaintSpec[] {
    return paintsOf(body, ownStyle(engine));
  }
  private get paint(): PaintSpec {
    return this.paints()[this.o.paint % this.paints().length];
  }
  /** La teinte qu'on a donnée à ce véhicule, ou la sienne. */
  private paintOf(v: Vehicle): number {
    return (this.o.paints[v.id] ?? v.paint) % this.paints(v.body, v.id).length;
  }

  /** La physique d'une voiture ; des réglages gardés que la bibliothèque refuserait s'oublient, et la voiture reste d'origine. */
  private read(body: BodyId = this.o.body, engine = this.engine): CarPhysics {
    const changes = this.d.tunings.changes[engine];
    try {
      return drawPhysics(this.d.library, body, engine, changes);
    } catch (error) {
      if (!isTuned(changes)) throw error;
      console.warn(engine, error);
      delete this.d.tunings.changes[engine];
      return drawPhysics(this.d.library, body, engine);
    }
  }

  /** Ce que le tunnel en montre et en fait entendre : ce moteur, réglé comme il l'est, sur ses pneus de route. */
  private entry(physics: CarPhysics): Entry {
    const { body, pops } = this.o, f = this.figures;
    return { physics: styled(physics, styleOf(this.o)), paint: this.paint, setup: { body, engine: this.engine, tuning: this.changes, pops: pops === 'preset' ? undefined : pops }, pull: pullOf(f && f !== 'failed' ? f.hundredS : 12) };
  }

  /** Un autre véhicule : celui d'avant s'en va, il arrive. */
  private choose(v: Vehicle): void {
    this.o.body = v.body;
    this.o.engines[v.body] = v.id;
    this.o.paint = this.paintOf(v);
    this.about();
    this.d.changed();
    // Après l'image en cours : la fiche change tout de suite, même si cette voiture se lit pour la première fois.
    setTimeout(() => {
      if (this.engine !== v.id) return;
      const p = this.read();
      void this.parade.present(this.entry(p)).then(() => this.ahead());
    }, 0);
  }

  /** Les voisins se préparent pendant qu'on regarde celui-ci ; ce qu'on a quitté depuis longtemps rend sa mémoire. */
  private ahead(): void {
    if (!this.visible) return;
    const near = this.screen === 'cars' ? this.reel.near() : [];
    // Un voisin réglé se construirait ici, et figerait l'image : il attendra qu'on le demande.
    const cars = near.filter((v) => !isTuned(this.d.tunings.changes[v.id]) || knownPhysics(carKey(v.id, this.d.tunings.changes[v.id]))).map((v) => styled(this.read(v.body, v.id), styleOf(this.o, v.body, v.id)));
    for (const p of cars) void this.d.garage.load(p, 2, 2).catch((error: unknown) => console.warn(error));
    this.d.garage.retain([...this.parade.cars, ...cars]);
  }

  /** Les réglages de la voiture choisie changent : ils se gardent, et le banc la construit et la mesure sans figer la page. */
  private tune(changes: Changes): void {
    this.write(this.engine, changes);
    const known = isTuned(changes) ? knownPhysics(this.key) : this.read();
    if (known) void this.parade.wear(this.entry(known));
    this.spec();
  }

  private write(engine: string, changes: Changes): void {
    tune(this.d.tunings, engine, changes);
    this.d.keepTunings();
  }

  /** Une voiture enregistrée prend la place de celle qu'on regarde. */
  private load(car: Omit<SavedCar, 'name'>): Swap {
    const engine = engineFor(car.body, car.engine), swap = { engine, was: this.engine, before: this.d.tunings.changes[engine] ?? {} };
    this.put(engine, { ...car.changes });
    return swap;
  }
  /** Tout revient : la voiture qu'on regardait, et ce qui était réglé sur celle qui l'a remplacée. */
  private unload({ engine, was, before }: Swap): void {
    if (engine !== was) this.write(engine, before);
    this.put(was, engine === was ? before : this.d.tunings.changes[was] ?? {});
  }
  private put(engine: string, changes: Changes): void {
    if (engine === this.engine) {
      this.tune(changes);
      return;
    }
    this.write(engine, changes);
    this.choose(vehicleOf(engine));
  }
  /** Ce qu'a donné le lien du simulateur que portait l'adresse : l'écran de réglages s'ouvre, et le dit. */
  arrive(by: Swap | Refused): void {
    this.openTuner();
    this.tuner.arrived(typeof by === 'string' ? by : () => this.unload(by));
  }

  private openTuner(): void {
    this.d.enter('tune');
    this.tuner.open(this.d.root);
  }
  private closeTuner(): void {
    this.d.enter(this.screen);
    this.tuner.close(this.d.root);
    this.build();
    this.d.root.querySelector<HTMLElement>('.tune-open')?.focus({ preventScroll: true });
  }

  /** Une carte après l'autre, dans un worker à part : l'accueil ne se fige pas, et la physique reste libre pour un départ. */
  private async describe(): Promise<void> {
    const scout = this.d.scout();
    for (const key of [this.o.map, ...this.d.maps.filter((m) => m !== this.o.map)]) {
      try {
        this.infos.set(key, await scout.describe(key));
      } catch (error) {
        console.warn(key, error);
      }
      this.routes.refresh();
      if (key === this.o.map) this.dock();
    }
    scout.close();
  }

  // ── La page ──

  /** Passe à cet écran. Le fond reste : la voiture ne s'arrête pas de rouler. */
  show(screen: Screen, tab?: Tab): void {
    if (screen !== this.screen && screen === 'home') this.parade.cut(false);
    this.screen = screen;
    this.d.enter(screen);
    if (tab) this.panel.tab = tab;
    this.build();
    this.d.root.querySelector<HTMLElement>(screen === 'home' ? '.go' : screen === 'settings' ? '.go' : '.back')?.focus({ preventScroll: true });
    if (screen === 'cars') this.ahead();
  }

  private build(): void {
    const { root } = this.d, { screen } = this;
    root.dataset.screen = screen;
    root.replaceChildren(this.stage);
    const page = add('section', `screen ${screen}`, root);
    if (screen === 'home') this.hero(page);
    else if (screen === 'settings') {
      const acts = add('div', 'acts', page);
      add('h1', 'display', acts, t('settings'));
      button('plate go', acts, t('done'), () => this.show('home'));
      add('p', 'where', acts, t('settings.note'));
      this.panel.build(page);
    } else {
      const top = add('header', 'top', page);
      button('back', top, t('back'), () => this.show('home'));
      add('h1', 'display', top, t(screen));
      if (screen === 'maps') this.routes.build(page);
      else this.vehicles(page, top);
    }
    this.place();
    this.about();
    // Une autre langue, ou le retour d'un tour : les réglages ouverts le restent.
    if (this.tuner.isOpen) this.openTuner();
  }

  private hero(page: HTMLElement): void {
    const top = add('header', 'top', page);
    const brand = add('div', 'brand', top, 'Rev');
    add('i', '', brand, 'forge');
    const nav = add('nav', '', top);
    button('', nav, t('settings'), () => this.show('settings', 'drive')).dataset.open = 'settings';
    button('', nav, t('controls'), () => this.show('settings', 'keys')).dataset.open = 'keys';
    // Sur un téléphone, ces deux liens sont au pied des réglages.
    for (const s of SOURCES) Object.assign(add('a', 'source', nav, t(s.name)), { href: s.href, target: '_blank', rel: 'noopener', title: t(s.title) }).dataset.source = s.id;
    button('lang', nav, t('language'), () => setLang(currentLang() === 'fr' ? 'en' : 'fr'));
    this.speaker(nav);
    this.pedal(add('div', 'clear', page));
    const sheet = add('div', 'sheet', page);
    add('h1', 'display name', sheet);
    add('p', 'like', sheet);
    add('dl', 'facts num', sheet);
    add('p', 'warn', sheet);
    add('div', 'paints', sheet);
    const dock = add('div', 'dock', page);
    const plate = (cls: string, title: string, click: () => void): HTMLButtonElement => {
      const b = button(`plate ${cls}`, dock, '', click), words = add('span', '', b);
      add('small', '', words, title);
      add('strong', '', words);
      add('span', 'more num', words);
      return b;
    };
    add('span', 'art glyph', plate('to-cars', t('car'), () => this.show('cars')));
    add('canvas', 'art', plate('to-maps', t('map'), () => this.show('maps')));
    plate('to-setup', t('handling'), () => this.show('settings', 'drive'));
    button('plate go', dock, t('drive'), () => this.d.go());
    this.dock();
  }

  /** Le haut-parleur : ouvrir le son, le couper, le remettre. Un navigateur n'en donne aucun avant un premier geste, et le bouton le dit. */
  private speaker(nav: HTMLElement): void {
    button('speaker', nav, '', () => this.mute());
    this.hearing();
  }
  private mute(): void {
    const { sound } = this.d;
    // Le premier geste ouvre le son, où qu'il soit : il ne le coupe pas dans la foulée.
    if (sound.state !== 'on') void sound.start();
    else if (sound.muted || performance.now() - this.opened > 700) sound.mute(!sound.muted);
  }
  /** Quand le son s'est ouvert. */
  private opened = 0;
  /** L'état du son a changé. */
  hearing(): void {
    const { state, muted } = this.d.sound;
    if (state === 'starting') this.opened = Infinity;
    else if (state === 'on' && this.opened === Infinity) this.opened = performance.now();
    const b = this.d.root.querySelector<HTMLElement>('.speaker');
    if (!b) return;
    const on = state === 'on' && !muted, title = t(on ? 'sound.mute' : 'sound.unmute');
    b.innerHTML = SPEAKER;
    b.dataset.on = String(on);
    b.title = title;
    b.setAttribute('aria-label', title);
    if (!on) add('span', '', b, title);
  }

  /** L'accélérateur de la voiture du tunnel : on le tient, elle bondit ; une simple pression donne un coup de gaz. */
  private pedal(where: HTMLElement): void {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const b = button('gas', where, t('gas'), (e) => {
      // Une aide technique clique sans appuyer.
      if (e.detail === 0) this.gas(true, b), this.gas(false, b);
    });
    b.title = t('gas.title');
    b.addEventListener('pointerdown', (e) => {
      b.setPointerCapture(e.pointerId);
      this.gas(true, b);
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) b.addEventListener(end, () => this.gas(false, b));
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  private gas(on: boolean, b = this.d.root.querySelector<HTMLElement>('.gas')): void {
    this.parade.surge(on);
    if (b) b.dataset.on = String(on);
  }

  private vehicles(page: HTMLElement, top: HTMLElement): void {
    const families = add('div', 'families', top);
    this.pedal(add('div', 'clear', page));
    const side = add('div', 'about', page);
    add('h2', 'display name', side);
    add('p', 'like', side);
    add('dl', 'bars num', side);
    add('p', 'warn', side);
    add('div', 'paints', side);
    button('plate cta', side, t('choose'), () => this.show('home'));
    this.reel.build(families, add('div', 'strip', page));
  }

  /** Les trois plaques de l'accueil : le véhicule, la carte, la conduite. */
  private dock(): void {
    const dock = this.d.root.querySelector<HTMLElement>('.dock');
    if (!dock) return;
    const say = (cls: string, name: string, more: string): HTMLElement => {
      const b = dock.querySelector<HTMLElement>(`.${cls}`)!;
      const strong = b.querySelector('strong')!;
      strong.textContent = name;
      strong.classList.toggle('long', name.length > 24);
      b.querySelector('.more')!.textContent = more;
      return b;
    };
    const v = vehicleOf(this.engine), { map, opponents, settings: s } = this.o, info = this.infos.get(map);
    say('to-cars', vehicleName(v.id, currentLang()), t('cars.count').replace('{n}', String(VEHICLES.length))).querySelector('.art')!.innerHTML = glyph(v.body, this.config.rimInch);
    const plate = say('to-maps', mapTitle(map), info ? [lengthText(info), kindText(info).toLowerCase()].filter(Boolean).join(', ') : '…');
    if (info) drawFlat(plate.querySelector('canvas')!, info, '#c9c0b3');
    const rivals = opponents === 0 ? t('alone') : opponents === 1 ? t('rivals.one') : t('rivals').replace('{n}', String(opponents));
    say('to-setup', t(`handling.${s.handling}`), `${t(s.manual ? 'gearbox.manual.long' : 'gearbox.auto.long')}, ${rivals}`);
  }

  /** Le véhicule choisi : son nom, d'où il vient, ses teintes, sa fiche. */
  private about(): void {
    const { root } = this.d, name = root.querySelector('.name');
    if (!name) return;
    const v = vehicleOf(this.engine);
    name.textContent = vehicleName(v.id, currentLang());
    name.classList.toggle('long', name.textContent.length > 20);
    root.querySelector('.like')!.textContent = likeText(v);
    const row = root.querySelector<HTMLElement>('.paints')!;
    row.replaceChildren();
    const group = add('div', 'colours', row);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', t('paint'));
    const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
    this.paints().forEach((paint, k) => {
      const b = button('', group, '', () => {
        this.o.paint = this.o.paints[v.id] = k;
        for (const x of group.children) x.setAttribute('aria-pressed', String(x === b));
        this.parade.setPaint(paint);
        this.d.changed();
      }, this.o.paint === k);
      b.style.setProperty('--a', hex(paint.color));
      b.style.setProperty('--b', hex(paint.accent ?? paint.color));
      b.setAttribute('aria-label', `${t('paint')} ${k + 1}`);
    });
    const { styles } = DESIGNS[v.body];
    if (styles && ownStyle(v.id) === undefined) {
      const shells = add('div', 'seg', row);
      shells.setAttribute('role', 'group');
      shells.setAttribute('aria-label', t('style'));
      styles.forEach((id, k) => {
        // Une carrosserie réservée à un préréglage ne se choisit pas.
        if (id === 'record') return;
        const b = button('', shells, t(`style.${id}`), () => {
          this.o.styles[v.id] = k;
          for (const x of shells.querySelectorAll('button')) x.setAttribute('aria-pressed', String(x === b));
          void this.parade.wear(this.entry(this.parade.physics ?? this.read()));
          this.d.changed();
        }, styleOf(this.o) === k);
      });
    }
    if (this.screen === 'home') {
      const tune = button('tune-open', row, t('tune.open'), () => this.openTuner());
      const base = baseOf(presetOf(this.engine)), { config } = this;
      const n = SECTION_IDS.reduce((sum, id) => sum + changedIn(id, config, base).length, 0);
      if (n > 0) add('span', 'count', tune, String(n)).title = n === 1 ? t('tune.changed.one') : fill('tune.changed', { n });
    }
    this.dock();
    this.spec();
  }

  /** La fiche : la masse de ses réglages, et ce que mesure le banc. */
  private spec(): void {
    // Une voiture qui n'a pas pu être construite ne se redemande pas.
    if (!this.failed.has(this.key)) this.bench.ask(this.o.body, this.engine, this.changes);
    if (this.tuner.isOpen) {
      this.tuner.refresh();
      return;
    }
    const { root } = this.d, { figures, config } = this, f = figures && figures !== 'failed' && !figures.dead ? figures : null, wait = figures ? '–' : '…';
    const warn = root.querySelector('.warn');
    if (warn) warn.textContent = figures === 'failed' ? t('tune.failed') : figures?.dead ? t('tune.dead') : '';
    const compared = root.querySelector<HTMLElement>('.bars');
    if (compared) bars(compared, vehicleOf(this.engine), config.drive, config.massKg, f);
    const facts = root.querySelector<HTMLElement>('.sheet .facts');
    if (!facts) return;
    facts.replaceChildren();
    for (const [key, title, value] of [
      ['power', t('power'), f ? horses(f.powerKw, currentLang()) : wait], ['torque', t('tune.torque'), f ? `${fixed(f.torqueNm, 0)} Nm` : wait],
      ['zero', t('zero'), f ? (f.hundredS === null ? t('tune.never') : `${fixed(f.hundredS, 1)} s`) : wait], ['mass', t('mass'), `${fixed(config.massKg, 0)} kg`],
    ]) {
      const one = add('div', '', facts);
      one.dataset.figure = key;
      add('dt', '', one, title);
      add('dd', '', one, value);
    }
  }

  // ── Les gestes ──

  /** Les touches de la route valent ici aussi, pour accélérer et couper le son. */
  private does(command: 'throttle' | 'mute', e: KeyboardEvent): boolean {
    return !PAGE.includes(e.code) && sourcesOf(this.d.settings.commands.controls.bindings, 'keys', command).includes(e.code);
  }

  private key_(e: KeyboardEvent): void {
    if (!this.visible || this.tuner.isOpen || e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.does('mute', e) && !e.repeat) this.mute();
    if (this.does('throttle', e) && (this.screen === 'home' || this.screen === 'cars') && !(e.target as HTMLElement | null)?.closest?.('input, select')) {
      e.preventDefault();
      if (!e.repeat) this.gas(true);
    }
    if (e.code === 'Escape' && this.screen !== 'home') this.show('home');
    if (this.screen !== 'cars' || (e.target as HTMLElement | null)?.closest?.('.colours, input, select')) return;
    const by = e.code === 'ArrowRight' ? 1 : e.code === 'ArrowLeft' ? -1 : 0;
    if (!by) return;
    e.preventDefault();
    this.reel.step(by);
  }

  /** Glisser fait tourner la voiture. */
  private turnable(el: HTMLElement): void {
    let from: { x: number; y: number } | null = null;
    el.addEventListener('pointerdown', (e) => {
      from = { x: e.clientX, y: e.clientY };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!from) return;
      this.parade.look((e.clientX - from.x) * -0.006, (e.clientY - from.y) * 0.004);
      from = { x: e.clientX, y: e.clientY };
    });
    for (const end of ['pointerup', 'pointercancel'] as const) el.addEventListener(end, () => {
      from = null;
    });
  }

  private redraw(): void {
    this.place();
    this.routes.refresh();
    this.dock();
  }

  /** La place que la page laisse à la voiture : le vide de l'écran, ou celui des réglages. */
  private place(): void {
    const el = this.tuner.isOpen ? this.tuner.view : this.d.root.querySelector('.clear');
    if (!el) return;
    const { left, right, top, bottom } = el.getBoundingClientRect();
    if (right > left && bottom > top) this.box = { left, right, top, bottom };
  }

  /** Une image du tunnel. */
  draw(dt: number): void {
    if (this.tuner.isOpen) this.place();
    this.parade.frame(dt, this.box);
  }
  /** Ce qui bouge sans lui : la carte en relief. */
  tick(dt: number): void {
    if (this.visible && this.screen === 'maps') this.routes.tick(dt);
  }

  setVisible(visible: boolean, screen: Screen = 'home'): void {
    this.visible = visible;
    this.d.root.hidden = !visible;
    this.gas(false);
    if (!visible) {
      this.parade.listen(false);
      return;
    }
    // On repart de sa place : la voiture n'a pas à refaire son entrée.
    this.parade.cut(true);
    if (this.parade.physics === null) void this.parade.wear(this.entry(this.read()));
    else this.parade.listen(true);
    this.show(screen);
  }
}
