// L'écran d'accueil : choisir la carte et la voiture, régler, rouler. La voiture choisie tourne au milieu ; les cinq autres tournent en bas. Les
// maillages se construisent pendant qu'on choisit : le départ est prêt.
import * as THREE from 'three';
import type { Revforge } from '#revforge';
import { BODY_IDS, type BodyId, type CarPhysics } from '../../cars/physics.ts';
import { CarModel } from '../../cars/car.ts';
import { DESIGNS } from '../../cars/designs/index.ts';
import { CAR_ENGINES, engineFor } from '../../cars/library.ts';
import { StudioFloor, studioBackdrop, studioEnvironment, studioLights, ContactShadow } from '../../showroom/studio.ts';
import { groundName, mapName, type MapKey } from '../maps.ts';
import type { GameGarage } from '../render/garage.ts';
import { drawPhysics, type RaceOptions } from '../session.ts';
import type { SimClient } from '../sim/client.ts';
import type { MapInfo } from '../sim/protocol.ts';
import { GAME_TYRES, HANDLINGS, tyreFor } from '../sim/handling.ts';
import { audioSettings, type AudioDeps } from './audio.ts';
import { imageSettings, type ImageDeps } from './image.ts';
import { currentLang, fixed, onLang, setLang, t, type TextKey } from './i18n.ts';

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
  /** Le préréglage montré : une carrosserie change avec son moteur (jantes, sorties d'échappement). */
  private shown: string | null = null;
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

  constructor(private readonly d: HomeDeps) {
    const env = studioEnvironment(d.renderer);
    this.scene.environment = env;
    this.scene.add(this.floor.mesh, this.backdrop, this.shadow.mesh, this.turn);
    studioLights(this.scene);
    this.floor.mirror = true;
    this.physics = Object.fromEntries(BODY_IDS.map((b) => [b, drawPhysics(d.library, b, this.o.engines[b])])) as Record<BodyId, CarPhysics>;
    for (const body of BODY_IDS) {
      const scene = new THREE.Scene();
      scene.environment = env;
      scene.environmentIntensity = 1.15;
      const camera = new THREE.PerspectiveCamera(22, 1.6, 0.1, 40);
      this.thumbs.push({ scene, model: null, camera, slot: document.createElement('span'), body });
    }
    this.build();
    onLang(() => this.build());
    void this.describe();
    void this.prepare();
  }

  private get o(): RaceOptions {
    return this.d.options;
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
    this.asked[body] = p.preset.id;
    await garage.load(p, 2, priority);
    if (this.asked[body] !== p.preset.id) return;
    const thumb = this.thumbs.find((s) => s.body === body)!;
    const paints = DESIGNS[body].paints;
    thumb.model?.dispose();
    thumb.model = new CarModel(p, garage, { paint: paints[body === this.o.body ? this.o.paint % paints.length : 0], lod: 2, castShadow: false });
    thumb.scene.add(thumb.model.root);
  }

  /** Un autre moteur sous le même capot : sa physique, son dessin, sa fiche. */
  private fit(engine: string): void {
    const { body } = this.o;
    this.o.engines[body] = engine;
    const p = this.physics[body] = drawPhysics(this.d.library, body, engine);
    void this.thumb(body, 18);
    void this.show();
    this.spec();
    void this.d.garage.load(p, 0, 8).then(() => this.refresh(p));
    this.d.changed();
  }

  /** La grande voiture, au meilleur niveau déjà là. */
  private async show(): Promise<void> {
    const { garage } = this.d, p = this.physics[this.o.body];
    if (!garage.has(p, 2)) await garage.load(p, 2, 20);
    // On a choisi autre chose pendant la construction.
    if (this.physics[this.o.body] !== p) return;
    if (this.shown !== p.preset.id) {
      this.model?.dispose();
      const paints = DESIGNS[this.o.body].paints;
      this.model = new CarModel(p, garage, { paint: paints[this.o.paint % paints.length], lod: 2 });
      this.turn.add(this.model.root);
      this.shown = p.preset.id;
    }
    const m = this.model!;
    m.setPaint(DESIGNS[this.o.body].paints[this.o.paint % DESIGNS[this.o.body].paints.length]);
    m.root.position.set(p.offset[0], p.offset[2], 0);
    const lod = garage.has(p, 0) ? 0 : garage.has(p, 1) ? 1 : 2;
    if (m.lod !== lod) m.setLod(lod);
    m.state.lights = true;
    m.update(m.state);
    this.shadow.fit(p.length, p.width, [0, 1, 2, 3].map((i) => [p.axleX[i < 2 ? 0 : 1], (i % 2 ? -1 : 1) * p.halfTrack[i < 2 ? 0 : 1]] as [number, number]));
    if (lod === 2) void garage.load(p, 1, 15).then(() => this.refresh(p));
  }

  /** Un niveau plus fin vient d'arriver : la voiture montrée le prend. */
  private refresh(p: CarPhysics): void {
    if (this.shown === p.preset.id && this.visible) void this.show();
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
    const lang = add('button', 'lang', root, t('language'));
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
        this.o.body = s.body;
        this.o.paint = 0;
        list.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        void this.show();
        this.sheet();
        // La voiture qu'on regarde est celle dont on aura besoin.
        void this.d.garage.load(this.physics[s.body], 0, 8).then(() => this.refresh(this.physics[s.body]));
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
  }

  /** Les pneus que « selon la carte » monte sur celle-ci. */
  private mounted(): void {
    if (this.el.auto) this.el.auto.textContent = `${t('tyre.auto')} (${t(`tyre.${tyreFor('auto', this.o.map)}`).toLowerCase()})`;
  }

  /** Ce que le moteur change à la fiche : la transmission et la masse, de la physique. */
  private spec(): void {
    const p = this.physics[this.o.body];
    const v = this.d.library.createVehicle({ preset: p.preset.id });
    const mass = v.mount.massKg;
    v.destroy();
    this.el.spec.textContent = [t(`drive.${p.drive}` as TextKey), `${fixed(mass, 0)} kg`].join(' · ');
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
