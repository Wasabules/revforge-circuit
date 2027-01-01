// Les réglages : un seul écran, le même depuis l'accueil et depuis la pause. Cinq volets : la conduite, les aides, le son, l'image, les commandes.
import type { PlayerSettings } from '../sim/protocol.ts';
import { GAME_TYRES, HANDLINGS, tyreFor } from '../sim/handling.ts';
import type { MapKey } from '../maps.ts';
import { audioSettings, type AudioDeps } from './audio.ts';
import { SOURCES } from '../../links.ts';
import { add, button } from './dom.ts';
import { field, picker, segments, toggle } from './fields.ts';
import { imageSettings, type ImageDeps } from './image.ts';
import { t, type TextKey } from './i18n.ts';
import { keyName } from './keys.ts';

export const TABS = ['drive', 'aids', 'sound', 'image', 'keys'] as const;
export type Tab = (typeof TABS)[number];
export const RIVALS = [0, 1, 2, 3, 7] as const;
export const POPS = ['preset', 'off', 'light', 'strong'] as const;

export interface SettingsDeps {
  image: ImageDeps;
  audio: AudioDeps;
  settings: () => PlayerSettings;
  /** Les réglages ont changé : ils se gardent, et la partie en cours les prend. */
  apply: () => void;
  /** Ce qui se choisit avant de partir, et ne change plus en route. */
  before: () => { opponents: number; pops: (typeof POPS)[number] };
  playing: () => boolean;
  map: () => MapKey;
  rumble: () => boolean;
  setRumble: (v: boolean) => void;
}

/** Les pneus que « selon la carte » monte sur celle-ci. */
export const mountedOn = (map: MapKey): string => t(`tyre.${tyreFor('auto', map)}`);

/** Les touches, par leur place : la lettre que porte le clavier de qui joue. */
const KEYS: readonly (readonly [TextKey, readonly (readonly [TextKey, readonly string[]])[]])[] = [
  ['keys.drive', [
    ['key.throttle', ['ArrowUp', 'KeyW']], ['key.brake', ['ArrowDown', 'KeyS']], ['key.steer', ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD']], ['key.handbrake', ['Space']], ['key.shift', ['KeyQ', 'KeyE']],
    ['key.reverse', ['KeyX']], ['key.gearbox', ['KeyG']], ['key.mode', ['KeyM']], ['key.weight', ['ShiftLeft', 'KeyZ']], ['key.auto', ['KeyY']],
  ]],
  ['keys.see', [['key.camera', ['KeyC', 'KeyV']], ['key.display', ['KeyH']], ['key.physics', ['KeyF']], ['key.lights', ['KeyL']], ['key.ghost', ['KeyB']], ['key.slow', ['KeyT']]]],
  ['keys.help', [['key.rescue', ['KeyR']], ['key.restart', ['Backspace']], ['key.crank', ['KeyI']], ['key.mute', ['KeyN']], ['key.pause', ['Escape', 'KeyP']]]],
];
/** La manette standard, par le nom de ses boutons. */
const PAD: readonly (readonly [TextKey, readonly string[]])[] = [['pad.pedals', ['RT', 'LT']], ['pad.steer', ['L']], ['pad.look', ['R']], ['pad.shift', ['LB', 'RB']], ['pad.handbrake', ['A']], ['pad.camera', ['Y']], ['pad.rescue', ['X']], ['pad.reverse', ['B']]];

export class SettingsPanel {
  tab: Tab = 'drive';
  private root: HTMLElement | null = null;

  constructor(private readonly d: SettingsDeps) {}

  /** Construit les volets dans `parent` ; celui qu'on regardait reste ouvert. */
  build(parent: HTMLElement): void {
    const panel = this.root = add('div', 'panel', parent);
    const tabs = add('div', 'tabs', panel);
    tabs.setAttribute('role', 'group');
    tabs.setAttribute('aria-label', t('settings'));
    for (const tab of TABS) button('', tabs, t(`settings.${tab}`), () => this.show(tab)).dataset.tab = tab;
    add('div', 'pane', panel);
    const code = add('p', 'sources', panel, `${t('source')}${t('colon')}`);
    for (const s of SOURCES) Object.assign(add('a', '', code, t(s.short)), { href: s.href, target: '_blank', rel: 'noopener', title: t(s.title) }).dataset.source = s.id;
    this.show(this.tab);
  }

  show(tab: Tab): void {
    const { root } = this;
    if (!root) return;
    this.tab = tab;
    root.dataset.tab = tab;
    root.querySelectorAll<HTMLElement>('.tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
    const pane = root.querySelector<HTMLElement>('.pane')!;
    pane.scrollTop = 0;
    this.fill(pane);
  }

  private fill(pane: HTMLElement): void {
    pane.replaceChildren();
    switch (this.tab) {
      case 'drive': this.drive(pane); break;
      case 'aids': this.aids(pane); break;
      case 'sound': audioSettings(pane, this.d.audio); break;
      case 'image': imageSettings(pane, this.d.image); break;
      case 'keys': this.keys(pane); break;
    }
  }

  private drive(pane: HTMLElement): void {
    const { d } = this, s = d.settings(), before = d.before();
    const again = (focus: string): void => {
      d.apply();
      this.fill(pane);
      pane.querySelector<HTMLElement>(`${focus} [aria-pressed="true"]`)?.focus({ preventScroll: true });
    };
    const cards = add('div', 'styles', pane);
    cards.setAttribute('role', 'group');
    cards.setAttribute('aria-label', t('handling'));
    for (const h of HANDLINGS) {
      const b = button('plate', cards, '', () => {
        s.handling = h;
        again('.styles');
      }, s.handling === h);
      b.dataset.value = h;
      add('strong', '', b, t(`handling.${h}`));
      add('span', '', b, t(`handling.${h}.note`));
    }
    field(pane, 'gearbox', t('gearbox'), segments([[false, t('gearbox.auto')], [true, t('gearbox.manual')]], s.manual, (v) => {
      s.manual = v;
      again('[data-field="gearbox"]');
    }));
    // En manuelle, c'est vous qui choisissez : le mode n'y change rien.
    if (!s.manual) field(pane, 'mode', t('mode'), segments((['normal', 'eco', 'sport', 'track', 'paddles'] as const).map((m) => [m, t(`mode.${m}`)] as const), s.shiftMode as 'normal', (v) => {
      s.shiftMode = v;
      d.apply();
    }));
    field(pane, 'tyres', t('tyres'), picker(GAME_TYRES.map((m) => [m, t(`tyre.${m}`)] as const), s.tyre, (v) => {
      s.tyre = v;
      d.apply();
    }), t('tyres.note').replace('{tyre}', mountedOn(d.map()).toLowerCase()));
    if (d.playing()) return;
    field(pane, 'opponents', t('opponents'), segments(RIVALS.map((n) => [n, String(n)] as const), before.opponents, (v) => {
      before.opponents = v;
      d.apply();
    }));
    field(pane, 'pops', t('pops'), segments(POPS.map((p) => [p, t(`pops.${p}`)] as const), before.pops, (v) => {
      before.pops = v;
      d.apply();
    }));
  }

  private aids(pane: HTMLElement): void {
    const s = this.d.settings();
    const line = (id: 'abs' | 'traction' | 'stability' | 'steer' | 'slide' | 'reverse', get: () => boolean, put: (v: boolean) => void): void => {
      field(pane, id, t(`aid.${id}`), toggle(get, (v) => {
        put(v);
        this.d.apply();
      }), t(`aid.${id}.note`), true);
    };
    line('abs', () => s.aids.abs, (v) => { s.aids.abs = v; });
    line('traction', () => s.aids.traction, (v) => { s.aids.traction = v; });
    line('stability', () => s.aids.stability, (v) => { s.aids.stability = v; });
    line('steer', () => s.steeringAssist, (v) => { s.steeringAssist = v; });
    line('slide', () => s.slides, (v) => { s.slides = v; });
    line('reverse', () => s.autoReverse, (v) => { s.autoReverse = v; });
  }

  private keys(pane: HTMLElement): void {
    const sheet = add('div', 'keysheet', pane);
    const group = (title: string, lines: readonly (readonly [TextKey, readonly string[]])[]): HTMLElement => {
      const s = add('section', '', sheet);
      add('h3', '', s, title);
      const dl = add('dl', '', s);
      for (const [label, names] of lines) {
        const dt = add('dt', '', dl);
        for (const n of names) add('kbd', '', dt, n);
        add('dd', '', dl, t(label));
      }
      return s;
    };
    for (const [title, lines] of KEYS) group(t(title), lines.map(([label, codes]) => [label, codes.map(keyName)] as const));
    field(group(t('keys.pad'), PAD), 'rumble', t('rumble'), toggle(this.d.rumble, this.d.setRumble), '', true);
    const touch = add('section', '', sheet);
    add('h3', '', touch, t('keys.touch'));
    add('p', 'note', touch, t('touch.note'));
  }
}
