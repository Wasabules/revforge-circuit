// L'écran de réglages : la voiture choisie, réglée pièce par pièce comme sur le site de Revforge. Les réglages, leurs bornes et ce qui va ensemble sont
// dans src/cars/tuning.ts ; ici, seulement la page. La voiture se voit à côté, et sa fiche se mesure à chaque réglage posé.
import { isOpen, type BodyId, type CarPhysics } from '../../cars/physics.ts';
import { presetOf } from '../../cars/library.ts';
import {
  BOXES, BOX_KEYS, CHOICES, GEARS, NUMBERS, PISTON_LIMIT, SECTIONS, SECTION_IDS, SWITCHES, baseOf, boundsOf, boxOf, changedIn, changesOf, configOf, cylindersOf, gearRatios, hasPulleys, isChanged, isDiesel, isRotary, isTuned, isTwin, isTwoStroke,
  pistonSpeed, put, putBack, putRatio, ratioBounds, ratiosOf, settingsOf, startOf, strokeBounds, strokeNotch, strokeOf, valuesOf, withStroke,
  type Bounds, type CarConfig, type Changes, type ChoiceKey, type Known, type NumberKey, type SectionId, type SettingKey, type SwitchKey,
} from '../../cars/tuning.ts';
import { readLink, type Refused } from '../../cars/link.ts';
import { vehicleName } from '../garage/fleet.ts';
import { finalDriveOf, type Figures } from '../garage/measure.ts';
import { NAME_MOST, cleanName, save, type SavedCar } from '../garage/store.ts';
import { TEXTS, currentLang, fixed, t, type TextKey } from './i18n.ts';

export interface TunerDeps {
  body: () => BodyId;
  engine: () => string;
  changes: () => Changes;
  /** La voiture change : elle se garde, se dessine et se mesure. */
  put: (changes: Changes) => void;
  /** Une voiture enregistrée, ou venue d'un lien, remplace celle qu'on regarde ; rend de quoi tout remettre. */
  wear: (car: Omit<SavedCar, 'name'>) => () => void;
  saved: () => SavedCar[];
  keep: () => void;
  physics: () => CarPhysics;
  /** La fiche mesurée ; `failed` si la voiture n'a pas pu être construite, rien tant qu'elle se mesure. */
  figures: () => Figures | 'failed' | undefined;
  /** Le choix de l'accueil pour les détonations. */
  pops: () => 'preset' | 'off' | 'light' | 'strong';
  close: () => void;
  go: () => void;
}

type Page = SectionId | 'mine';
/** Un texte à trous : « {n} modifiés ». */
export const fill = (key: TextKey, values: Record<string, string | number>): string => t(key).replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));
const word = (key: string): string | null => (Object.hasOwn(TEXTS.en, key) ? t(key as TextKey) : null);
const isChoice = (key: SettingKey): key is ChoiceKey => Object.hasOwn(CHOICES, key);
const isSwitch = (key: SettingKey): key is SwitchKey => (SWITCHES as readonly string[]).includes(key);

/** Un cheval-vapeur (fr) ou un horsepower (en), en kilowatts. */
const HORSE = { en: 0.7457, fr: 0.7355 };
export const horses = (kw: number, lang: 'en' | 'fr'): string => `${fixed(kw / HORSE[lang], 0)} ${t('unit.hp')}`;

/** Un nombre, avec son unité. */
function numberText(key: NumberKey | 'stroke', v: number): string {
  const zero = key === 'stroke' ? undefined : (NUMBERS[key] as Bounds).zero;
  if (v === 0 && zero) return t(zero === 'none' ? 'tune.none' : 'tune.auto');
  switch (key) {
    case 'displacementCc': return `${fixed(v, 0)} ${t('unit.cc')}`;
    case 'boreMm': return `${fixed(v, 0)} mm`;
    case 'stroke': case 'camLiftMm': return `${fixed(v, 1)} mm`;
    case 'boxModule': return `${fixed(v, 2)} mm`;
    case 'redlineRpm': case 'launchRpm': case 'idleRpm': case 'fuelFlowRpm': case 'boxClutchIn': return `${fixed(v, 0)} ${t('hud.rpm')}`;
    case 'compressionRatio': return `${fixed(v, 1)}:1`;
    case 'camDurationDeg': case 'lobeSeparationDeg': case 'boxHelix': return `${fixed(v, 0)}°`;
    case 'ignitionOffsetDeg': return `${v > 0 ? '+' : ''}${fixed(v, 0)}°`;
    case 'boostBar': return `${fixed(v, 1)} bar`;
    case 'turboPipeMm': return `${fixed(v / 1000, 2)} m`;
    case 'nitrousKw': case 'electricTurboKw': return v === 0 ? t('tune.none') : `${fixed(v, 0)} kW`;
    case 'mufflerPercent': case 'flywheelPercent': case 'boxContraSpring': return fill('unit.percent', { v: fixed(v, 0) });
    case 'boxLimit': return `${fixed(v, 0)} Nm`;
    case 'massKg': return `${fixed(v, 0)} kg`;
    case 'dragArea': case 'downforceArea': return `${fixed(v, 2)} m²`;
    case 'rimInch': return `${fixed(v, 0)} ${t('unit.inches')}`;
    case 'ambientC': return `${fixed(v, 0)} °C`;
    case 'altitudeM': return `${fixed(v, 0)} m`;
    case 'intakeClosingDeg': return v === 0 ? t('tune.auto') : fill(v > 0 ? 'tune.intakeClosingDeg.later' : 'tune.intakeClosingDeg.earlier', { deg: fixed(Math.abs(v), 0) });
    case 'fuelFlowKgH': return `${fixed(v, 0)} kg/h`;
    case 'boxRollerG': return `${fixed(v, 1)} g`;
    case 'fullLoadLambda': case 'leanLambda': case 'boxFinal': return fixed(v, 2);
    case 'cylinders': case 'boxGears': return String(v);
  }
}

export class Tuner {
  private root: HTMLElement | null = null;
  private page: Page = 'block';
  private last: Known = { gears: 6 };
  /** Ce que montrent les textes des curseurs pendant qu'on en glisse un. */
  private live: ((shown: CarConfig) => void)[] = [];
  /** De quoi revenir sur le dernier geste qui remplace tout. */
  private undo: { text: string; back?: () => void } | null = null;
  private el!: { title: HTMLElement; state: HTMLElement; all: HTMLButtonElement; nav: HTMLElement; body: HTMLElement; view: HTMLElement; sheet: HTMLElement };

  constructor(private readonly d: TunerDeps) {}

  get isOpen(): boolean {
    return this.root !== null;
  }
  /** La place de la voiture à l'écran. */
  get view(): HTMLElement {
    return this.el.view;
  }

  private get base(): CarConfig {
    return baseOf(presetOf(this.d.engine()));
  }
  private get config(): CarConfig {
    return configOf(presetOf(this.d.engine()), this.d.changes());
  }
  private get known(): Known {
    const f = this.d.figures(), c = this.config;
    // Pendant la mesure, la dernière fiche vaut mieux que rien.
    if (!f || f === 'failed') return { ...this.last, gears: c.boxGears || this.last.gears };
    return this.last = { gears: f.gears, torqueNm: f.torqueNm || undefined, powerRpm: f.powerRpm || undefined, finalDrive: hasPulleys(c) ? undefined : finalDriveOf(f, gearRatios(c, f.gears)) };
  }

  open(home: HTMLElement): void {
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] => make_(tag, cls, parent, text);
    const root = make('section', 'tune', home);
    root.setAttribute('aria-label', t('tune.title'));
    const head = make('header', 'tune-head', root);
    const back = make('button', 'back', head, t('tune.back'));
    back.addEventListener('click', () => this.d.close());
    const title = make('div', 'tune-title', head);
    const name = make('h2', '', title);
    const state = make('p', 'tune-state', title);
    const all = make('button', 'tune-all', head, t('tune.all'));
    all.addEventListener('click', () => this.reset());
    const nav = make('nav', 'tune-nav', root);
    nav.setAttribute('aria-label', t('tune.sections'));
    const body = make('div', 'tune-body', root);
    const view = make('div', 'tune-view', root);
    const sheet = make('div', 'tune-sheet', root);
    const go = make('button', 'plate go', root, t('drive'));
    go.addEventListener('click', () => this.d.go());
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      this.d.close();
    });
    this.root = root;
    this.el = { title: name, state, all, nav, body, view, sheet };
    home.dataset.tune = '';
    this.draw();
    back.focus({ preventScroll: true });
  }

  close(home: HTMLElement): void {
    this.root?.remove();
    this.root = null;
    this.undo = null;
    delete home.dataset.tune;
  }

  /** La fiche vient d'arriver, ou la voiture d'être construite. */
  refresh(): void {
    if (!this.root) return;
    this.sheet();
    // Ce qui part des mesures (le nombre de rapports, les vitesses, le couple admissible) se redit.
    for (const f of this.live) f(this.config);
  }

  private apply(c: CarConfig): void {
    this.undo = null;
    this.d.put(changesOf(this.base, c));
    this.draw();
  }

  private reset(): void {
    const was = this.d.changes();
    this.d.put({});
    this.undo = { text: t('tune.mine.reset'), back: () => this.d.put(was) };
    this.draw();
  }

  // ── La page ──

  private draw(): void {
    const { base, config: c } = this, open = isOpen(this.d.body()), { nav, body, state, all } = this.el;
    const pages: [Page, string, number][] = SECTION_IDS.filter((id) => id === 'charging' || settingsOf(id, c, open).length > 0).map((id) => [id, t(`tune.section.${id}`), changedIn(id, c, base, open).length]);
    const total = pages.reduce((sum, [, , n]) => sum + n, 0);
    pages.push(['mine', t('tune.section.mine'), 0]);
    if (!pages.some(([id]) => id === this.page)) this.page = 'block';
    this.el.title.textContent = vehicleName(this.d.engine(), currentLang());
    state.textContent = total === 0 ? t('tune.stock') : count(total);
    all.hidden = !isTuned(this.d.changes());

    // Le clavier garde sa place, et la liste aussi.
    const active = document.activeElement as HTMLElement | null;
    const focus = active && this.root!.contains(active) ? active.dataset.f : undefined;
    const top = body.dataset.page === this.page ? body.scrollTop : 0, along = nav.scrollLeft;

    nav.replaceChildren(...pages.map(([id, name, n]) => {
      const b = document.createElement('button');
      b.dataset.f = `page:${id}`;
      b.dataset.page = id;
      b.append(name);
      if (n > 0) make_('span', 'count', b, String(n)).title = count(n);
      b.setAttribute('aria-pressed', String(id === this.page));
      b.addEventListener('click', () => {
        this.page = id;
        this.draw();
        b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
      return b;
    }));
    this.live = [];
    body.replaceChildren();
    body.dataset.page = this.page;
    if (this.undo) {
      const { text, back } = this.undo;
      const line = make_('p', 'undo', body, text);
      line.setAttribute('role', 'status');
      if (back) {
        const b = make_('button', '', line, t('tune.undo'));
        b.dataset.f = 'undo';
        b.addEventListener('click', () => {
          this.undo = null;
          back();
          this.draw();
        });
      }
    }
    if (this.page === 'mine') this.mine(body, c, base);
    else {
      make_('h3', '', body, t(`tune.section.${this.page}`));
      if (this.page === 'charging' && isTwoStroke(c)) make_('p', 'help', body, t('tune.charging.two_stroke'));
      for (const key of settingsOf(this.page, c, open)) this.row(body, key, c, base);
      if (this.page === 'ecu' && !isDiesel(c) && (c.fuelSystem === 'single' || c.fuelSystem === 'multi')) make_('p', 'help', body, t('tune.fullLoadLambda.carb'));
      if (this.page === 'exhaust' && isDiesel(c)) make_('p', 'help', body, t('tune.pops.diesel'));
    }
    body.scrollTop = top;
    nav.scrollLeft = along;
    if (focus) this.root!.querySelector<HTMLElement>(`[data-f="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
    this.sheet();
  }

  /** La valeur d'un réglage, en mots. */
  private text(key: SettingKey, c: CarConfig): string {
    if (key === 'stroke') return numberText('stroke', strokeOf(c));
    if (key === 'box') return '';
    if (isChoice(key)) {
      if (key === 'fuelSystem' && c.fuelSystem === 'multi' && isRotary(c)) return t('tune.fuelSystem.multi.rotary');
      const name = t(`tune.${key === 'boxFamily' && hasPulleys(c) ? 'pulleys' : key}.${c[key]}` as TextKey);
      return key === 'boxFamily' && c.boxRatios ? `${name} (${ratiosOf(c).map((r) => fixed(r, 2)).join(' · ')})` : name;
    }
    if (isSwitch(key)) return t(c[key] ? 'tune.on' : 'tune.off');
    if (key === 'boxGears' && c.boxGears === 0) return fill('tune.boxGears.auto', { n: this.known.gears });
    return numberText(key, c[key]);
  }
  private label(key: SettingKey, c: CarConfig): string {
    if (key === 'cylinders' && isRotary(c)) return t('tune.rotors');
    if (key === 'boxFamily' && hasPulleys(c)) return t('tune.pulleys');
    if (key === 'boxGears' && c.boxKind === 'cvt') return t('tune.steps');
    if (key === 'boxFinal' && c.boxKind === 'rollers') return t('tune.reduction');
    return t(`tune.${key}` as TextKey);
  }

  private row(parent: HTMLElement, key: SettingKey, c: CarConfig, base: CarConfig): void {
    const row = make_('div', 'row', parent);
    row.dataset.setting = key;
    const head = make_('div', 'row-head', row);
    const what = make_('span', 'what', head, this.label(key, c));
    what.id = `tune-${key}`;
    const changed = isChanged(c, base, key);
    if (changed) {
      row.dataset.changed = '';
      const value = this.text(key, base);
      const b = make_('button', 'origin', head, fill('tune.origin', { value }));
      b.dataset.f = `origin:${key}`;
      b.setAttribute('aria-label', fill('tune.origin.to', { setting: this.label(key, c), value }));
      b.addEventListener('click', () => this.apply(putBack(c, base, key)));
    }
    this.control(row, key, c, base);
    // L'aide de la valeur choisie, ou celle du réglage.
    const help = key === 'boxFamily' && hasPulleys(c) ? t('tune.pulleys.help') : word(`tune.${key}.${isChoice(key) ? c[key] : '-'}.help`) ?? word(`tune.${key}.help`);
    if (help) make_('p', 'help', row, help);
    this.notes(row, key, c);
  }

  private control(row: HTMLElement, key: SettingKey, c: CarConfig, base: CarConfig): void {
    const { known } = this;
    const set = (v: string | number | boolean): void => this.apply(put(c, key, v, known, base));
    if (key === 'box') {
      const stock = BOX_KEYS.every((k) => c[k] === base[k]);
      this.chips(row, key, [['origin', t('tune.box.origin')], ...Object.keys(BOXES).map((id) => [id, t(`tune.box.${id}` as TextKey)] as [string, string])], stock ? 'origin' : boxOf(c), (v) => {
        if (v === 'origin') this.apply(putBack(c, base, 'box'));
        else set(v);
      });
    } else if (key === 'stroke') {
      this.slider(row, key, t('tune.stroke'), strokeBounds(c), strokeNotch(c), () => numberText('stroke', strokeOf(c)), (v) => ({ ...c, displacementCc: withStroke(c, v) }), set, (shown) => numberText('stroke', strokeOf(shown)));
    } else if (isChoice(key)) {
      this.chips(row, key, valuesOf(key, c).map((v) => [v, this.text(key, { ...c, [key]: v, boxRatios: '' })]), c[key], set);
    } else if (isSwitch(key)) {
      this.chips(row, key, [[false, t('tune.off')], [true, t('tune.on')]], c[key], set);
    } else if (key === 'cylinders') {
      this.chips(row, key, cylindersOf(c).map((n) => [n, String(n)]), c.cylinders, set);
    } else if (key === 'boxGears') {
      const gears = GEARS.includes(c.boxGears) ? GEARS : [...GEARS, c.boxGears].sort((a, b) => a - b);
      const auto = (): string => fill('tune.boxGears.auto', { n: this.known.gears });
      this.chips(row, key, gears.map((n) => [n, n === 0 ? auto() : String(n)]), c.boxGears, set);
      this.live.push(() => {
        if (this.config.boxGears === 0) row.querySelector('[data-value="0"]')!.textContent = auto();
      });
    } else {
      const b: Bounds = boundsOf(key, c);
      if (b.zero) this.chips(row, key, [[0, t(b.zero === 'none' ? 'tune.none' : 'tune.auto')], [1, t(b.zero === 'none' ? 'tune.fitted' : 'tune.set')]], c[key] === 0 ? 0 : 1, (v) => set(v === 0 ? 0 : startOf(key, c, known)));
      if (!b.zero || c[key] !== 0) this.slider(row, key, this.label(key, c), b, c[key], (v) => numberText(key, v), (v) => ({ ...c, [key]: v }), set);
    }
    if (key === 'boxFamily' && c.boxFamily === 'custom') ratiosOf(c).forEach((ratio, k) => {
      const line = make_('div', 'ratio', row);
      const name = hasPulleys(c) ? t(k === 0 ? 'tune.pulleys.low' : 'tune.pulleys.high') : fill('tune.ratio', { n: k + 1 });
      this.slider(line, `ratio${k}`, name, ratioBounds(c, k), ratio, (v) => fixed(v, 3), (v) => putRatio(c, k, v), (v) => this.apply(putRatio(c, k, v)), undefined, true);
    });
  }

  private chips<T extends string | number | boolean>(row: HTMLElement, key: string, values: readonly (readonly [T, string])[], now: T | null, set: (v: T) => void): void {
    const group = make_('div', 'chips', row);
    group.setAttribute('role', 'group');
    group.setAttribute('aria-labelledby', `tune-${key}`);
    for (const [v, text] of values) {
      const b = make_('button', '', group, text);
      b.dataset.f = `${key}:${String(v)}`;
      b.dataset.value = String(v);
      b.setAttribute('aria-pressed', String(v === now));
      b.addEventListener('click', () => {
        if (v !== now) set(v);
      });
    }
  }

  /** Un curseur : la valeur suit pendant qu'on glisse, le réglage se pose quand on lâche. */
  private slider(row: HTMLElement, key: string, label: string, b: Bounds, now: number, text: (v: number) => string, shown: (v: number) => CarConfig, set: (v: number) => void, follow?: (shown: CarConfig) => string, named = false): void {
    const line = make_('div', 'slide', row);
    if (named) make_('span', 'gear', line, label);
    const range = make_('input', '', line);
    range.type = 'range';
    range.min = String(b.min);
    range.max = String(b.max);
    range.step = String(b.step);
    range.value = String(now);
    range.dataset.f = key;
    range.setAttribute('aria-label', label);
    const out = make_('output', '', line, text(now));
    range.setAttribute('aria-valuetext', out.textContent);
    const say = (words: string): void => {
      out.textContent = words;
      range.setAttribute('aria-valuetext', words);
    };
    if (follow) this.live.push((c) => say(follow(c)));
    // Au bord de sa plage, un curseur ne rend que ses bornes : on lit le nombre au dixième de millième, sans la poussière du binaire.
    const read = (): number => Math.round(Number(range.value) * 1e4) / 1e4;
    range.addEventListener('input', () => {
      const v = read();
      const c = shown(v);
      for (const f of this.live) f(c);
      if (!follow) say(text(v));
    });
    range.addEventListener('change', () => set(read()));
  }

  /** Ce qui se dit en plus d'un réglage : un chiffre qu'on en tire, ou pourquoi il n'agit pas. */
  private notes(row: HTMLElement, key: SettingKey, c: CarConfig): void {
    const say = (text: string, warn = false): HTMLElement => make_('p', warn ? 'help warn' : 'help', row, text);
    if (key === 'stroke') {
      const line = say(''), fast = say(fill('tune.stroke.fast', { limit: PISTON_LIMIT }), true);
      const tell = (shown: CarConfig): void => {
        line.textContent = fill('tune.stroke.derived', { ratio: fixed(shown.boreMm / strokeOf(shown), 2), speed: fixed(pistonSpeed(shown), 1) });
        fast.hidden = pistonSpeed(shown) <= PISTON_LIMIT;
      };
      tell(c);
      this.live.push(tell);
    }
    if (key === 'fuelSystem' && (c.fuelSystem === 'single' || c.fuelSystem === 'multi') && c.aspiration !== 'natural') say(t('tune.fuelSystem.blown'));
    if (key === 'turboLayout' && isTwin(c)) say(t('tune.turboLayout.twin'));
    const pops = this.d.pops();
    if (key === 'pops' && pops !== 'preset') say(fill('tune.pops.home', { value: t(`pops.${pops}`), stock: t('pops.preset') }), true);
    if (key === 'boxFinal') {
      const line = say('');
      const tell = (shown: CarConfig): void => {
        const { gears, finalDrive } = this.known, final = shown.boxFinal || finalDrive;
        line.hidden = !final;
        if (final) line.textContent = fill('tune.speeds', { rpm: fixed(shown.redlineRpm, 0), speeds: gearRatios(shown, shown.boxGears || gears).map((r) => fixed(this.speed(shown.redlineRpm, r * final), 0)).join(' · ') });
      };
      tell(c);
      this.live.push(tell);
    }
    if (key === 'boxLimit') {
      const line = say('', true);
      const tell = (shown: CarConfig): void => {
        const { torqueNm = 0 } = this.known;
        // Une CVT part derrière un convertisseur, qui double presque le couple.
        line.hidden = shown.boxLimit === 0 || torqueNm * (shown.boxKind === 'cvt' ? 2 : 1) <= shown.boxLimit;
        line.textContent = fill(hasPulleys(shown) ? 'tune.boxLimit.belt' : 'tune.boxLimit.weak', { torque: fixed(torqueNm, 0) });
      };
      tell(c);
      this.live.push(tell);
    }
  }

  /** La vitesse (km/h) à ce régime, sous cette démultiplication totale. */
  private speed(rpm: number, overall: number): number {
    const p = this.d.physics(), k = p.drive === 'front' ? 0 : 1;
    // Le rayon de roulement : le rayon libre moins le tiers de l'écrasement (physics.ts).
    const rolling = p.tyreRadius[k] - (p.tyreRadius[k] - p.wheelZ[k]) / 3;
    return ((rpm / overall) * 2 * Math.PI * rolling * 60) / 1000;
  }

  // ── Ce qui est changé, et les voitures qu'on garde ──

  private mine(body: HTMLElement, c: CarConfig, base: CarConfig): void {
    this.link(body);
    make_('h3', '', body, t('tune.mine.changed'));
    const changed = SECTION_IDS.flatMap((id) => changedIn(id, c, base));
    if (changed.length === 0) make_('p', 'help', body, t('tune.mine.nothing'));
    const list = make_('ul', 'changed', body);
    for (const key of changed) {
      const li = make_('li', '', list);
      li.dataset.changed = key;
      make_('span', 'what', li, this.label(key, c));
      const values = make_('span', 'values', li);
      make_('s', '', values, this.text(key, base));
      make_('strong', '', values, this.text(key, c));
      const b = make_('button', 'origin', li, t('tune.undo'));
      b.dataset.f = `undo:${key}`;
      b.setAttribute('aria-label', fill('tune.origin.to', { setting: this.label(key, c), value: this.text(key, base) }));
      b.addEventListener('click', () => this.apply(putBack(c, base, key)));
    }

    make_('h3', '', body, t('tune.mine.saved'));
    const form = make_('form', 'save', body);
    const name = make_('input', '', form);
    name.type = 'text';
    name.maxLength = NAME_MOST;
    name.dataset.f = 'name';
    name.placeholder = t('tune.mine.name');
    name.setAttribute('aria-label', t('tune.mine.name'));
    const button = make_('button', '', form, t('tune.mine.save'));
    const known = (): boolean => this.d.saved().some((s) => s.name === cleanName(name.value));
    const see = (): void => {
      button.disabled = cleanName(name.value) === '';
      button.textContent = t(known() ? 'tune.mine.replace' : 'tune.mine.save');
    };
    name.addEventListener('input', see);
    see();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const wanted = cleanName(name.value);
      if (!wanted) return;
      const done = save({ changes: {}, saved: this.d.saved() }, { name: wanted, body: this.d.body(), engine: this.d.engine(), changes: this.d.changes() });
      this.d.keep();
      this.draw();
      const line = make_('p', 'help', this.el.body.querySelector<HTMLElement>('.save')!, done ? fill('tune.mine.savedAs', { name: wanted }) : t('tune.mine.full'));
      line.setAttribute('role', 'status');
    });
    const saved = this.d.saved();
    if (saved.length === 0) make_('p', 'help', body, t('tune.mine.none'));
    const cars = make_('ul', 'saved', body);
    saved.forEach((s, k) => {
      const li = make_('li', '', cars);
      li.dataset.saved = s.name;
      const about = make_('div', 'about', li);
      make_('strong', '', about, s.name);
      const n = SECTION_IDS.flatMap((id) => changedIn(id, configOf(presetOf(s.engine), s.changes), baseOf(presetOf(s.engine)))).length;
      make_('span', 'help', about, `${vehicleName(s.engine, currentLang())}, ${n ? count(n) : t('tune.stock').toLowerCase()}`);
      const load = make_('button', 'load', li, t('tune.mine.load'));
      load.dataset.f = `load:${s.name}`;
      load.addEventListener('click', () => {
        this.undo = { back: this.d.wear(s), text: fill('tune.mine.loaded', { name: s.name }) };
        this.draw();
      });
      const drop = make_('button', 'drop', li, t('tune.mine.delete'));
      drop.dataset.f = `delete:${s.name}`;
      drop.addEventListener('click', () => {
        this.d.saved().splice(k, 1);
        this.d.keep();
        this.undo = {
          text: fill('tune.mine.deleted', { name: s.name }), back: () => {
            this.d.saved().splice(k, 0, s);
            this.d.keep();
          },
        };
        this.draw();
      });
    });
  }

  /** Un lien du simulateur, collé ici : la voiture se monte à la place de celle qu'on regarde. */
  private link(body: HTMLElement): void {
    make_('h3', '', body, t('tune.link'));
    const form = make_('form', 'link', body), field = make_('input', '', form);
    field.type = 'text';
    field.inputMode = 'url';
    field.autocomplete = 'off';
    field.spellcheck = false;
    field.dataset.f = 'link';
    field.placeholder = t('tune.link.name');
    field.setAttribute('aria-label', t('tune.link.name'));
    const button = make_('button', '', form, t('tune.mine.load')), help = make_('p', 'help', form, t('tune.link.help'));
    const see = (): void => {
      button.disabled = field.value.trim() === '';
    };
    field.addEventListener('input', see);
    see();
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (button.disabled) return;
      const car = readLink(field.value);
      if (typeof car !== 'string') {
        this.arrived(this.d.wear(car));
        return;
      }
      help.textContent = t(`tune.link.${car}`);
      help.setAttribute('role', 'alert');
    });
  }
  /** Une voiture vient d'un lien, et voici de quoi remettre celle d'avant ; ou bien le lien n'en donne pas, et pourquoi. */
  arrived(by: (() => void) | Refused): void {
    this.page = 'mine';
    this.undo = typeof by === 'string' ? { text: t(`tune.link.${by}`) } : { text: fill('tune.link.loaded', { name: vehicleName(this.d.engine(), currentLang()) }), back: by };
    this.draw();
    this.el.body.scrollTop = 0;
  }

  // ── La fiche ──

  private sheet(): void {
    const { sheet } = this.el, f = this.d.figures(), c = this.config;
    const dl = document.createElement('dl');
    const fact = (key: string, name: string, value: string, more = ''): void => {
      const d = make_('div', '', dl);
      d.dataset.figure = key;
      make_('dt', '', d, name);
      make_('dd', '', d, value);
      if (more) make_('small', '', d, more);
    };
    const ready = f && f !== 'failed' && !f.dead ? f : null;
    const wait = f ? '–' : '…';
    const lang = document.documentElement.lang === 'fr' ? 'fr' : 'en';
    fact('power', t('power'), ready ? horses(ready.powerKw, lang) : wait, ready ? `${fixed(ready.powerKw, 0)} kW ${fill('tune.at', { rpm: fixed(Math.round(ready.powerRpm / 50) * 50, 0) })}` : '');
    fact('torque', t('tune.torque'), ready ? `${fixed(ready.torqueNm, 0)} Nm` : wait, ready ? fill('tune.at', { rpm: fixed(Math.round(ready.torqueRpm / 50) * 50, 0) }) : '');
    fact('zero', t('zero'), ready ? (ready.hundredS === null ? t('tune.never') : `${fixed(ready.hundredS, 1)} s`) : wait);
    fact('mass', t('mass'), `${fixed(c.massKg, 0)} kg`);
    const line = document.createElement('p');
    line.className = f === 'failed' || (f && f.dead) ? 'help warn' : 'help';
    line.setAttribute('role', 'status');
    line.textContent = f === 'failed' ? t('tune.failed') : f?.dead ? t('tune.dead') : f ? t('tune.measured') : t('tune.measuring');
    sheet.replaceChildren(dl, line);
  }
}

const count = (n: number): string => (n === 1 ? t('tune.changed.one') : fill('tune.changed', { n }));

function make_<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  parent.append(e);
  return e;
}

/** Tous les réglages de l'écran, pour les essais. */
export const EVERY_SETTING: readonly SettingKey[] = SECTION_IDS.flatMap((id) => SECTIONS[id].map(([key]) => key));
