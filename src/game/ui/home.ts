// L'écran d'accueil : choisir la carte et la voiture, régler, rouler. La voiture choisie tourne au milieu ; les cinq autres tournent en bas. Les
// maillages se construisent pendant qu'on choisit : le départ est prêt.
import * as THREE from 'three';
import type { Revforge } from '#revforge';
import { BODY_IDS, type BodyId, type CarPhysics } from '../../cars/physics.ts';
import { CarModel } from '../../cars/car.ts';
import { DESIGNS } from '../../cars/designs/index.ts';
import { CAR_ENGINES, engineFor, presetOf } from '../../cars/library.ts';
import { SECTION_IDS, baseOf, carKey, changedIn, configOf, isTuned, type Changes } from '../../cars/tuning.ts';
import { StudioFloor, studioBackdrop, studioEnvironment, studioLights, ContactShadow } from '../../showroom/studio.ts';
import { groundName, mapName, type MapKey } from '../maps.ts';
import { Bench } from '../garage/bench.ts';
import type { SavedCar, Tunings } from '../garage/store.ts';
import { drawnKey, type GameGarage } from '../render/garage.ts';
import { drawPhysics, keepPhysics, knownPhysics, type RaceOptions } from '../session.ts';
import type { SimClient } from '../sim/client.ts';
import type { MapInfo } from '../sim/protocol.ts';
import { GAME_TYRES, HANDLINGS, tyreFor } from '../sim/handling.ts';
import { REPOSITORY } from '../../links.ts';
import { audioSettings, type AudioDeps } from './audio.ts';
import { imageSettings, type ImageDeps } from './image.ts';
import { currentLang, fixed, onLang, setLang, t, type TextKey } from './i18n.ts';
import { Tuner, fill, horses } from './tuning.ts';

interface HomeDeps {
  image: ImageDeps;
  audio: AudioDeps;
  renderer: THREE.WebGLRenderer;
  library: Revforge;
  scout: () => SimClient;
  garage: GameGarage;
  root: HTMLElement;
  maps: readonly MapKey[];
  options: RaceOptions;
  /** Les voitures réglées qu'on garde, et de quoi les écrire. */
  tunings: Tunings;
  keepTunings: () => void;
  go: () => void;
  changed: () => void;
}

/** Une vignette de carte, sa marge (points d'écran). */
const THUMB = { w: 116, h: 74, pad: 14 };

export class Home {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(26, 1, 0.1, 80);
  private readonly floor = new StudioFloor();
  private readonly backdrop = studioBackdrop();
  private readonly shadow = new ContactShadow();
  private readonly turn = new THREE.Group();
  private readonly thumbs: { scene: THREE.Scene; model: CarModel | null; camera: THREE.PerspectiveCamera; slot: HTMLElement; body: BodyId }[] = [];
  private model: CarModel | null = null;
  /** La voiture montrée : une carrosserie change avec son moteur et ses réglages (jantes, sorties d'échappement). */
  private shown: CarPhysics | null = null;
  private angle = 0.65;
  private readonly infos = new Map<MapKey, MapInfo>();
  private readonly cards = new Map<MapKey, { card: HTMLButtonElement; canvas: HTMLCanvasElement; meta: HTMLElement }>();
  private readonly el: Record<string, HTMLElement> = {};
  visible = true;
  private built = false;
  private imageOpen = false;
  private audioOpen = false;
  /** La voiture choisie est montrée : on peut préparer la carte. */
  settled = false;
  private readonly physics: Record<BodyId, CarPhysics>;
  /** Une demande de vignette plus récente rend l'ancienne inutile. */
  private readonly asked: Partial<Record<BodyId, string>> = {};
  /** Ce que donne chaque voiture, mesuré ; et celles qui n'ont pas pu l'être. */
  private readonly bench: Bench;
  private readonly failed = new Set<string>();
  private readonly tuner: Tuner;

  constructor(private readonly d: HomeDeps) {
    const env = studioEnvironment(d.renderer);
    this.scene.environment = env;
    this.scene.add(this.floor.mesh, this.backdrop, this.shadow.mesh, this.turn);
    studioLights(this.scene);
    this.floor.mirror = true;
    this.physics = Object.fromEntries(BODY_IDS.map((b) => [b, this.read(b)])) as Record<BodyId, CarPhysics>;
    for (const body of BODY_IDS) {
      const scene = new THREE.Scene();
      scene.environment = env;
      scene.environmentIntensity = 1.15;
      const camera = new THREE.PerspectiveCamera(22, 1.6, 0.1, 40);
      this.thumbs.push({ scene, model: null, camera, slot: document.createElement('span'), body });
    }
    this.bench = new Bench(d.library, ({ key, body }, a) => {
      if (a.physics) keepPhysics(key, a.physics);
      if (a.error) {
        console.warn(key, a.error);
        this.failed.add(key);
      }
      if (this.keyOf(body) !== key) return;
      if (a.physics) this.wear(body, a.physics);
      if (body === this.o.body) this.spec();
    });
    this.tuner = new Tuner({
      body: () => this.o.body,
      engine: () => this.engine(),
      changes: () => this.changes(),
      put: (changes) => this.tune(changes),
      wear: (car) => this.load(car),
      saved: () => d.tunings.saved,
      keep: d.keepTunings,
      physics: () => this.physics[this.o.body],
      figures: () => (this.failed.has(this.keyOf(this.o.body)) ? 'failed' : this.bench.figures(this.engine(), this.changes())),
      pops: () => this.o.pops,
      close: () => this.closeTuner(),
      go: d.go,
    });
    this.build();
    onLang(() => this.build());
    void this.describe();
    void this.prepare();
  }

  private get o(): RaceOptions {
    return this.d.options;
  }

  // ── La voiture choisie, ses réglages ──

  private engine(body = this.o.body): string {
    return engineFor(body, this.o.engines[body]);
  }
  private changes(body = this.o.body): Changes {
    return this.d.tunings.changes[this.engine(body)] ?? {};
  }
  private keyOf(body: BodyId): string {
    return carKey(this.engine(body), this.changes(body));
  }
  /** La physique d'une voiture ; des réglages gardés que la bibliothèque refuserait s'oublient, et la voiture reste d'origine. */
  private read(body: BodyId): CarPhysics {
    const engine = this.engine(body);
    try {
      return drawPhysics(this.d.library, body, engine, this.changes(body));
    } catch (error) {
      if (!isTuned(this.changes(body))) throw error;
      console.warn(engine, error);
      delete this.d.tunings.changes[engine];
      return drawPhysics(this.d.library, body, engine);
    }
  }

  /** Les réglages de la voiture choisie changent : ils se gardent, et le banc la construit et la mesure sans figer la page. */
  private tune(changes: Changes): void {
    const { body } = this.o, engine = this.engine();
    if (isTuned(changes)) this.d.tunings.changes[engine] = changes;
    else delete this.d.tunings.changes[engine];
    this.d.keepTunings();
    const known = isTuned(changes) ? knownPhysics(this.keyOf(body)) : this.read(body);
    if (known) this.wear(body, known);
    this.spec();
  }

  /** Une voiture enregistrée prend la place de celle qu'on regarde. */
  private load(car: SavedCar): void {
    this.o.engines[car.body] = car.engine;
    if (car.body !== this.o.body) this.pick(car.body);
    this.tune({ ...car.changes });
    this.sheet();
    this.d.changed();
  }

  private openTuner(): void {
    this.tuner.open(this.d.root);
  }
  private closeTuner(): void {
    this.tuner.close(this.d.root);
    this.sheet();
    this.d.root.querySelector<HTMLElement>('.tune-open')?.focus({ preventScroll: true });
  }

  /** Les maillages, la voiture choisie d'abord. */
  private async prepare(): Promise<void> {
    const { garage } = this.d;
    const order = [this.o.body, ...BODY_IDS.filter((b) => b !== this.o.body)];
    await Promise.all(order.map(async (body, k) => {
      await this.thumb(body, 10 - k);
      if (body === this.o.body) void this.show();
      await garage.load(this.physics[body], 1, body === this.o.body ? 12 : 4 - k * 0.1);
      if (body === this.o.body) void this.show().then(() => {
        this.settled = true;
      });
    }));
    for (const body of BODY_IDS) void garage.load(this.physics[body], 3, 0);
    void garage.load(this.physics[this.o.body], 0, -1).then(() => this.show());
  }

  /** La petite voiture d'une case, sur la physique du moteur choisi. */
  private async thumb(body: BodyId, priority: number): Promise<void> {
    const { garage } = this.d, p = this.physics[body];
    const key = this.asked[body] = drawnKey(p);
    await garage.load(p, 2, priority);
    if (this.asked[body] !== key) return;
    const thumb = this.thumbs.find((s) => s.body === body)!;
    const paints = DESIGNS[body].paints;
    thumb.model?.dispose();
    thumb.model = new CarModel(p, garage, { paint: paints[body === this.o.body ? this.o.paint % paints.length : 0], lod: 2, castShadow: false });
    thumb.scene.add(thumb.model.root);
  }

  /** Un autre moteur sous le même capot : sa physique, son dessin, sa fiche. */
  private fit(engine: string): void {
    this.o.engines[this.o.body] = engine;
    this.wear(this.o.body, this.read(this.o.body));
    this.sheet();
    this.d.changed();
  }

  /** Cette carrosserie prend cette physique ; elle ne se redessine que si quelque chose s'y voit. */
  private wear(body: BodyId, p: CarPhysics): void {
    const same = drawnKey(this.physics[body]) === drawnKey(p);
    this.physics[body] = p;
    if (same) return;
    void this.thumb(body, 18);
    if (body === this.o.body) void this.show();
  }

  /** La grande voiture, au meilleur niveau déjà là. */
  private async show(): Promise<void> {
    const { garage } = this.d, p = this.physics[this.o.body];
    // Sous la même carrosserie, l'ancienne reste à l'écran le temps que la nouvelle ait ses détails.
    const least = this.shown?.body === p.body ? 1 : 2;
    if (!garage.has(p, 0) && !garage.has(p, least)) await garage.load(p, least, 20);
    // On a choisi autre chose pendant la construction.
    if (!this.same(p)) return;
    if (!this.shown || drawnKey(this.shown) !== drawnKey(p)) {
      this.model?.dispose();
      const paints = DESIGNS[this.o.body].paints;
      this.model = new CarModel(p, garage, { paint: paints[this.o.paint % paints.length], lod: 2 });
      this.turn.add(this.model.root);
      this.shown = p;
    }
    const m = this.model!;
    m.setPaint(DESIGNS[this.o.body].paints[this.o.paint % DESIGNS[this.o.body].paints.length]);
    m.root.position.set(p.offset[0], p.offset[2], 0);
    const lod = garage.has(p, 0) ? 0 : garage.has(p, 1) ? 1 : 2;
    if (m.lod !== lod) m.setLod(lod);
    m.state.lights = true;
    m.update(m.state);
    this.shadow.fit(p.length, p.width, [0, 1, 2, 3].map((i) => [p.axleX[i < 2 ? 0 : 1], (i % 2 ? -1 : 1) * p.halfTrack[i < 2 ? 0 : 1]] as [number, number]));
    // Un niveau après l'autre : ce qui n'est plus la voiture choisie ne se construit pas.
    if (lod > 0) void garage.load(p, lod === 2 ? 1 : 0, lod === 2 ? 15 : 8).then(() => this.refresh(p));
    if (this.visible) garage.retain(Object.values(this.physics));
  }

  private same(p: CarPhysics): boolean {
    return drawnKey(this.physics[this.o.body]) === drawnKey(p);
  }

  /** Un niveau plus fin vient d'arriver : la voiture montrée le prend. */
  private refresh(p: CarPhysics): void {
    if (this.same(p) && this.visible) void this.show();
  }

  private async describe(): Promise<void> {
    // Une carte après l'autre, dans un worker à part : l'accueil ne se fige pas, et la physique reste libre pour un départ.
    const scout = this.d.scout();
    for (const key of [this.o.map, ...this.d.maps.filter((m) => m !== this.o.map)]) {
      try {
        this.infos.set(key, await scout.describe(key));
      } catch (error) {
        console.warn(key, error);
      }
      this.drawCard(key);
    }
    scout.close();
  }

  private drawCard(key: MapKey): void {
    const c = this.cards.get(key), info = this.infos.get(key);
    if (!c || !info) return;
    // Au moins deux fois : sur un écran étroit, la vignette s'affiche plus grande.
    const dpr = Math.max(2, Math.min(devicePixelRatio, 3));
    c.canvas.width = THUMB.w * dpr;
    c.canvas.height = THUMB.h * dpr;
    const g = c.canvas.getContext('2d')!;
    g.scale(dpr, dpr);
    const main = info.routes[0]?.points;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    const grow = (x: number, y: number): void => {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    };
    for (const r of info.routes) for (let k = 0; k < r.points.length; k += 3) grow(r.points[k], r.points[k + 1]);
    if (!main) ({ x0, x1, y0, y1 } = info.bounds);
    if (main) for (let k = 2; k < main.length; k += 3) {
      z0 = Math.min(z0, main[k]);
      z1 = Math.max(z1, main[k]);
    }
    // Le plus long côté à plat : une carte étroite remplit sa vignette.
    const turn = (y1 - y0) / (x1 - x0) > 1.15;
    const w = turn ? y1 - y0 : x1 - x0, h = turn ? x1 - x0 : y1 - y0;
    const scale = Math.min((THUMB.w - THUMB.pad) / w, (THUMB.h - THUMB.pad) / h);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const X = (x: number, y: number): number => THUMB.w / 2 + (turn ? y - cy : x - cx) * scale;
    const Y = (x: number, y: number): number => THUMB.h / 2 - (turn ? -(x - cx) : y - cy) * scale;
    g.lineCap = g.lineJoin = 'round';
    g.strokeStyle = 'rgba(232,233,234,.13)';
    g.lineWidth = 0.6;
    g.beginPath();
    for (let k = 0; k < info.walls.length; k += 4) {
      g.moveTo(X(info.walls[k], info.walls[k + 1]), Y(info.walls[k], info.walls[k + 1]));
      g.lineTo(X(info.walls[k + 2], info.walls[k + 3]), Y(info.walls[k + 2], info.walls[k + 3]));
    }
    g.stroke();
    info.routes.slice(1).forEach((r) => {
      g.strokeStyle = 'rgba(232,233,234,.35)';
      g.lineWidth = 0.9;
      g.beginPath();
      for (let k = 0; k < r.points.length; k += 3) (k ? g.lineTo : g.moveTo).call(g, X(r.points[k], r.points[k + 1]), Y(r.points[k], r.points[k + 1]));
      if (r.closed) g.closePath();
      g.stroke();
    });
    if (main) {
      // Le tracé, teinté de son altitude.
      const n = main.length / 3, last = info.routes[0].closed ? n : n - 1;
      const rise = z1 - z0;
      for (let k = 0; k < last; k++) {
        const a = 3 * k, b = 3 * ((k + 1) % n);
        const s = rise > 4 ? (main[a + 2] - z0) / rise : 0.5;
        g.strokeStyle = `rgb(${Math.round(150 + 92 * s)} ${Math.round(156 + 60 * s)} ${Math.round(165 - 75 * s)})`;
        g.lineWidth = 1.9;
        g.beginPath();
        g.moveTo(X(main[a], main[a + 1]), Y(main[a], main[a + 1]));
        g.lineTo(X(main[b], main[b + 1]), Y(main[b], main[b + 1]));
        g.stroke();
      }
    }
    const parts: string[] = [];
    if (info.length > 0) parts.push(info.length > 950 ? `${fixed(info.length / 1000, 2)} km` : `${fixed(info.length, 0)} m`);
    else parts.push(t('free'));
    if (info.climb > 3) parts.push(`↑ ${fixed(info.climb, 0)} m`);
    if (info.length > 0) parts.push(t(info.routes[0].closed ? 'loop' : 'open'));
    c.meta.replaceChildren();
    const line = document.createElement('span');
    line.textContent = parts.join(' · ');
    const ground = document.createElement('span');
    ground.className = 'grounds';
    ground.textContent = info.surfaces.slice(0, 3).map((s) => groundName(key, s.name, currentLang()) ?? t(`ground.${s.name}` as TextKey)).join(', ');
    c.meta.append(line, ground);
  }

  // ── La page ──

  private build(): void {
    const { root } = this.d;
    const keep = this.built ? root.querySelector('.maps .scroll')?.scrollTop ?? 0 : 0;
    root.replaceChildren();
    this.cards.clear();
    const add = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] => {
      const e = document.createElement(tag);
      e.className = cls;
      if (text) e.textContent = text;
      parent.append(e);
      return e;
    };
    const head = add('header', 'head', root);
    add('h1', '', head, t('title'));
    add('p', '', head, t('tagline'));
    const links = add('div', 'links', root);
    const source = add('a', 'source', links, t('source'));
    source.href = REPOSITORY;
    source.target = '_blank';
    source.rel = 'noopener';
    source.title = t('source.title');
    const lang = add('button', 'lang', links, t('language'));
    lang.addEventListener('click', () => setLang(currentLang() === 'fr' ? 'en' : 'fr'));

    const maps = add('section', 'maps', root);
    add('h2', '', maps, t('maps'));
    const scroll = add('div', 'scroll', maps);
    for (const key of this.d.maps) {
      const card = add('button', 'map', scroll);
      card.dataset.map = key;
      card.setAttribute('aria-pressed', String(this.o.map === key));
      const canvas = add('canvas', '', card);
      add('strong', '', card, mapName(key, currentLang()) ?? t(`map.${key}` as TextKey));
      const meta = add('span', 'meta', card, '…');
      this.cards.set(key, { card, canvas, meta });
      card.addEventListener('click', () => {
        this.o.map = key;
        this.mounted();
        for (const [k, c] of this.cards) c.card.setAttribute('aria-pressed', String(k === key));
        this.d.changed();
      });
      card.addEventListener('dblclick', () => this.d.go());
      this.drawCard(key);
    }
    scroll.scrollTop = keep;

    const cars = add('section', 'garage', root);
    const title = add('div', 'title', cars);
    this.el.name = add('h2', 'name', title);
    this.el.engine = add('p', 'engine', title);
    this.el.spec = add('p', 'spec', title);
    this.el.paints = add('div', 'paints', title);
    const list = add('div', 'list', cars);
    for (const s of this.thumbs) {
      const b = add('button', 'car', list);
      b.dataset.car = s.body;
      b.setAttribute('aria-pressed', String(this.o.body === s.body));
      s.slot = add('span', 'slot', b);
      add('span', 'label', b, t(`car.${s.body}` as TextKey));
      b.addEventListener('click', () => {
        this.pick(s.body);
        this.sheet();
        this.d.changed();
      });
    }

    const panel = add('section', 'setup', root);
    add('h2', '', panel, t('setup'));
    const choice = <T extends string | number | boolean>(label: string, values: readonly [T, string][], get: () => T, put: (v: T) => void): void => {
      const row = add('div', 'choice', panel);
      add('span', 'what', row, label);
      const chips = add('div', 'chips', row);
      values.forEach(([v, text]) => {
        const b = add('button', '', chips, text);
        b.setAttribute('aria-pressed', String(get() === v));
        b.addEventListener('click', () => {
          put(v);
          chips.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          this.d.changed();
        });
      });
    };
    const s = this.o.settings;
    choice(t('handling'), HANDLINGS.map((h) => [h, t(`handling.${h}`)] as const), () => s.handling, (v) => { s.handling = v; });
    choice(t('opponents'), [[0, '0'], [1, '1'], [2, '2'], [3, '3'], [7, '7']] as const, () => this.o.opponents, (v) => { this.o.opponents = v; });
    choice(t('gearbox'), [[false, t('gearbox.auto')], [true, t('gearbox.manual')]] as const, () => s.manual, (v) => { s.manual = v; });
    choice(t('mode'), (['normal', 'eco', 'sport', 'track', 'paddles'] as const).map((m) => [m, t(`mode.${m}`)] as [typeof m, string]), () => s.shiftMode as 'normal', (v) => { s.shiftMode = v; });
    choice(t('tyres'), GAME_TYRES.map((m) => [m, t(`tyre.${m}`)] as const), () => s.tyre, (v) => { s.tyre = v; });
    this.el.auto = panel.querySelector<HTMLElement>('.choice:last-child button')!;
    this.mounted();
    choice(t('pops'), (['preset', 'off', 'light', 'strong'] as const).map((m) => [m, t(`pops.${m}`)] as [typeof m, string]), () => this.o.pops, (v) => { this.o.pops = v; });
    const aids = add('div', 'choice', panel);
    add('span', 'what', aids, t('aids'));
    const chips = add('div', 'chips', aids);
    const toggle = (text: string, get: () => boolean, put: (v: boolean) => void): void => {
      const b = add('button', '', chips, text);
      b.setAttribute('aria-pressed', String(get()));
      b.addEventListener('click', () => {
        put(!get());
        b.setAttribute('aria-pressed', String(get()));
        this.d.changed();
      });
    };
    toggle('ABS', () => s.aids.abs, (v) => { s.aids.abs = v; });
    toggle(t('aid.traction'), () => s.aids.traction, (v) => { s.aids.traction = v; });
    toggle(t('aid.stability'), () => s.aids.stability, (v) => { s.aids.stability = v; });
    toggle(t('aid.steer'), () => s.steeringAssist, (v) => { s.steeringAssist = v; });
    toggle(t('aid.slide'), () => s.slides, (v) => { s.slides = v; });
    // Le son et l'image : repliés, ils ont beaucoup de réglages.
    const audio = add('details', 'image', panel);
    audio.open = this.audioOpen;
    audio.addEventListener('toggle', () => {
      this.audioOpen = audio.open;
    });
    add('summary', '', audio, t('audio'));
    audioSettings(add('div', '', audio), this.d.audio);
    const image = add('details', 'image', panel);
    image.open = this.imageOpen;
    image.addEventListener('toggle', () => {
      this.imageOpen = image.open;
    });
    add('summary', '', image, t('image'));
    imageSettings(add('div', '', image), this.d.image);

    const go = add('button', 'go', root, t('drive'));
    go.addEventListener('click', () => this.d.go());
    this.built = true;
    this.sheet();
    // Une autre langue, ou le retour d'un tour : les réglages ouverts le restent.
    if (this.tuner.isOpen) this.openTuner();
  }

  /** Les pneus que « selon la carte » monte sur celle-ci. */
  private mounted(): void {
    if (this.el.auto) this.el.auto.textContent = `${t('tyre.auto')} (${t(`tyre.${tyreFor('auto', this.o.map)}`).toLowerCase()})`;
  }

  /** Une autre carrosserie : la voiture qu'on regarde est celle dont on aura besoin. */
  private pick(body: BodyId): void {
    this.o.body = body;
    this.o.paint = 0;
    this.d.root.querySelectorAll<HTMLElement>('.garage .car').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.car === body)));
    void this.show();
  }

  /** La fiche : la transmission et la masse de ses réglages, puis ce que mesure le banc. */
  private spec(): void {
    const engine = this.engine(), changes = this.changes();
    // Une voiture qui n'a pas pu être construite ne se redemande pas.
    if (!this.failed.has(carKey(engine, changes))) this.bench.ask(this.o.body, engine, changes);
    const c = configOf(presetOf(engine), changes), f = this.bench.figures(engine, changes);
    const facts = [t(`drive.${c.drive}`), `${fixed(c.massKg, 0)} kg`];
    if (f && !f.dead) facts.push(horses(f.powerKw, currentLang()), ...(f.hundredS === null ? [] : [fill('tune.zeroIn', { s: fixed(f.hundredS, 1) })]));
    this.el.spec.textContent = facts.join(' · ');
    if (this.tuner.isOpen) this.tuner.refresh();
  }

  /** La fiche de la voiture choisie : son nom, son moteur, ses teintes. */
  private sheet(): void {
    this.el.name.textContent = t(`car.${this.o.body}` as TextKey);
    const engines = CAR_ENGINES[this.o.body], name = (id: string): string => t(`engine.${id}` as TextKey);
    if (engines.length > 1) {
      const select = document.createElement('select');
      select.setAttribute('aria-label', t('engine'));
      for (const id of engines) select.append(new Option(name(id), id));
      select.value = engineFor(this.o.body, this.o.engines[this.o.body]);
      select.addEventListener('change', () => this.fit(select.value));
      this.el.engine.replaceChildren(select);
    } else this.el.engine.textContent = name(engines[0]);
    const tune = document.createElement('button');
    tune.className = 'tune-open';
    tune.append(t('tune.open'));
    const base = baseOf(presetOf(this.engine())), config = configOf(presetOf(this.engine()), this.changes());
    const changed = SECTION_IDS.reduce((n, id) => n + changedIn(id, config, base).length, 0);
    if (changed > 0) {
      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = String(changed);
      count.title = changed === 1 ? t('tune.changed.one') : fill('tune.changed', { n: changed });
      tune.append(count);
    }
    tune.addEventListener('click', () => this.openTuner());
    this.el.engine.append(' ', tune);
    this.spec();
    this.el.paints.replaceChildren(...DESIGNS[this.o.body].paints.map((paint, k) => {
      const b = document.createElement('button');
      const hex = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;
      b.style.setProperty('--a', hex(paint.color));
      b.style.setProperty('--b', hex(paint.accent ?? paint.color));
      b.setAttribute('aria-label', `${t('paint')} ${k + 1}`);
      b.setAttribute('aria-pressed', String(this.o.paint === k));
      b.addEventListener('click', () => {
        this.o.paint = k;
        this.el.paints.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        void this.show();
        this.thumbs.find((s) => s.body === this.o.body)?.model?.setPaint(paint);
        this.d.changed();
      });
      return b;
    }));
  }

  frame(dt: number): void {
    if (!this.visible) return;
    const r = this.d.renderer;
    const w = innerWidth, h = innerHeight;
    this.angle += dt * 0.32;
    this.turn.rotation.y = this.angle;
    this.shadow.mesh.rotation.z = this.angle;
    // La voiture choisie, dans l'espace libre entre les cartes et les réglages.
    const left = document.querySelector('.maps')?.getBoundingClientRect().right ?? 0;
    const right = document.querySelector('.setup')?.getBoundingClientRect().left ?? w;
    const narrow = w < 900;
    const p = this.physics[this.o.body];
    const cx = narrow ? w / 2 : (left + right) / 2;
    const dist = narrow ? 16 : clampDistance(p.length, (right - left) / w, w / h);
    this.camera.aspect = w / h;
    this.camera.position.set(0, 1.5, dist);
    this.camera.lookAt(0, 0.62, 0);
    this.camera.setViewOffset(w, h, w / 2 - cx, narrow ? h * 0.18 : h * 0.06, w, h);
    if (this.tuner.isOpen) {
      // Ou dans la place que lui laissent les réglages, entière en long comme en haut.
      const box = this.tuner.view.getBoundingClientRect(), tan = Math.tan((26 * Math.PI) / 360);
      this.camera.position.z = Math.max((p.length * 0.6) / tan / Math.max(box.width / h, 0.1), (p.height * 0.85) / tan / Math.max(box.height / h, 0.1)) + p.length * 0.15;
      this.camera.lookAt(0, p.height * 0.45, 0);
      this.camera.setViewOffset(w, h, w / 2 - (box.left + box.right) / 2, h / 2 - (box.top + box.bottom) / 2, w, h);
    }
    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.14;
    this.floor.render(r, this.scene, this.camera, [this.floor.mesh, this.shadow.mesh, this.backdrop]);
    r.render(this.scene, this.camera);
    // Les six petites, chacune dans sa case.
    const auto = r.autoClear;
    r.autoClear = false;
    r.setScissorTest(true);
    for (const s of this.thumbs) {
      if (!s.model) continue;
      const box = s.slot.getBoundingClientRect();
      if (box.width < 4 || box.bottom < 0 || box.top > h) continue;
      const q = this.physics[s.body];
      s.model.root.position.set(q.offset[0], q.offset[2], 0);
      s.scene.rotation.y = -this.angle * 1.1 + 0.6;
      s.camera.aspect = box.width / box.height;
      const half = Math.tan((s.camera.fov * Math.PI) / 360);
      // La voiture entière, qu'elle soit de profil ou de bout : en largeur comme en hauteur.
      const reach = Math.max((Math.max(q.length / 2, 1.9) / half / s.camera.aspect) * 1.12, (q.height * 0.55) / half + q.length * 0.3);
      s.camera.position.set(0, 1.5 + q.height * 0.2, reach);
      s.camera.lookAt(0, q.height * 0.46, 0);
      s.camera.updateProjectionMatrix();
      const x = box.left, y = h - box.bottom;
      r.setViewport(x, y, box.width, box.height);
      r.setScissor(x, y, box.width, box.height);
      r.clearDepth();
      r.render(s.scene, s.camera);
    }
    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
    r.autoClear = auto;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.d.root.hidden = !visible;
    if (visible) {
      this.build();
      void this.show();
    }
  }
}

function clampDistance(length: number, share: number, aspect: number): number {
  const half = length * 0.62;
  return Math.max(7.5, half / Math.tan((26 * Math.PI) / 360) / Math.max(share, 0.25) / aspect);
}
