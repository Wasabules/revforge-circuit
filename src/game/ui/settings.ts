// Les réglages : un seul écran, le même depuis l'accueil et depuis la pause. Cinq volets : la conduite, les aides, le son, l'image, les commandes.
import type { Command } from '../bindings.ts';
import type { PlayerSettings } from '../sim/protocol.ts';
import { GAME_TYRES, HANDLINGS, tyreFor } from '../sim/handling.ts';
import type { MapKey } from '../maps.ts';
import { audioSettings, type AudioDeps } from './audio.ts';
import { SOURCES } from '../../links.ts';
import { ControlsPanel, type ControlsDeps } from './controls.ts';
import { add, button } from './dom.ts';
import { field, picker, segments, toggle } from './fields.ts';
import { imageSettings, type ImageDeps } from './image.ts';
import { t } from './i18n.ts';
import { commandKey } from './keys.ts';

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
  commands: ControlsDeps;
}

/** Les pneus que « selon la carte » monte sur celle-ci. */
export const mountedOn = (map: MapKey): string => t(`tyre.${tyreFor('auto', map)}`);

export class SettingsPanel {
  tab: Tab = 'drive';
  private root: HTMLElement | null = null;
  private readonly commands: ControlsPanel;

  constructor(private readonly d: SettingsDeps) {
    this.commands = new ControlsPanel(d.commands);
  }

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
    this.commands.close();
    pane.replaceChildren();
    switch (this.tab) {
      case 'drive': this.drive(pane); break;
      case 'aids': this.aids(pane); break;
      case 'sound': audioSettings(pane, this.d.audio); break;
      case 'image': imageSettings(pane, this.d.image); break;
      case 'keys': this.commands.build(pane); break;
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
    }), s.manual ? this.byHand() : '');
    if (s.manual) field(pane, 'clutch', t('clutch'), segments([[false, t('clutch.auto')], [true, t('clutch.foot')]], s.clutchFoot, (v) => {
      s.clutchFoot = v;
      d.apply();
    }), t('clutch.note').replace('{key}', commandKey(d.commands.controls, 'clutch')));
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

  /** Les façons de passer un rapport à la main, avec les touches du joueur. */
  private byHand(): string {
    const key = (c: Command): string => commandKey(this.d.commands.controls, c);
    return t('gearbox.manual.note').replace('{up}', key('shiftUp')).replace('{down}', key('shiftDown')).replace('{first}', key('gear1')).replace('{last}', key('gear8')).replace('{neutral}', key('gearN'));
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
}
