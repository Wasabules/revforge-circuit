// La pause : reprendre, recommencer, régler les aides et la boîte, revoir les commandes.
import type { PlayerSettings } from '../sim/protocol.ts';
import { onLang, t, type TextKey } from './i18n.ts';
import type { MapKey } from '../maps.ts';
import { GAME_TYRES, HANDLINGS, tyreFor } from '../sim/handling.ts';
import { audioSettings, type AudioDeps } from './audio.ts';
import { imageSettings, type ImageDeps } from './image.ts';

interface PauseDeps {
  image: ImageDeps;
  audio: AudioDeps;
  /** La carte en cours : les pneus « selon la carte » en dépendent. */
  map: () => MapKey;
  settings: () => PlayerSettings;
  apply: (s: PlayerSettings) => void;
  resume: () => void;
  restart: () => void;
  leave: () => void;
  /** Les départs de la carte : combien, et en choisir un. */
  spawns: () => number;
  startFrom: (spawn: number) => void;
  rumble: () => boolean;
  setRumble: (v: boolean) => void;
}

/** Les touches, par leur place : la lettre que porte le clavier de qui joue. */
const KEYS: readonly [TextKey, readonly string[]][] = [
  ['key.throttle', ['ArrowUp', 'KeyW']], ['key.brake', ['ArrowDown', 'KeyS']], ['key.steer', ['ArrowLeft', 'ArrowRight', 'KeyA', 'KeyD']], ['key.handbrake', ['Space']],
  ['key.shift', ['KeyQ', 'KeyE']], ['key.reverse', ['KeyX']], ['key.gearbox', ['KeyG']], ['key.mode', ['KeyM']], ['key.camera', ['KeyC', 'KeyV']], ['key.physics', ['KeyF']],
  ['key.rescue', ['KeyR']], ['key.restart', ['Backspace']], ['key.slow', ['KeyT']], ['key.lights', ['KeyL']], ['key.ghost', ['KeyB']], ['key.mute', ['KeyN']], ['key.crank', ['KeyI']], ['key.auto', ['KeyY']], ['key.pause', ['Escape', 'KeyP']],
];
const NAMES: Readonly<Record<string, string>> = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc' };

export class Pause {
  private layout: { get(code: string): string | undefined } | null = null;
  isOpen = false;
  private tab: 'drive' | 'audio' | 'image' = 'drive';

  constructor(private readonly root: HTMLElement, private readonly d: PauseDeps) {
    // Le nom des touches suit le clavier quand le navigateur le dit (Chromium) ; sinon, la disposition américaine.
    const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<{ get(code: string): string | undefined }> } }).keyboard;
    kb?.getLayoutMap?.().then((m) => {
      this.layout = m;
    }).catch(() => undefined);
    onLang(() => {
      if (this.isOpen) this.build();
    });
    root.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') return;
      e.stopPropagation();
      e.preventDefault();
      this.d.resume();
    });
  }

  private key(code: string): string {
    if (NAMES[code]) return NAMES[code];
    if (code === 'Space') return t('space');
    if (code === 'Backspace') return t('backspace');
    return (this.layout?.get(code) ?? code.replace('Key', '')).toUpperCase();
  }

  open(): void {
    this.isOpen = true;
    this.build();
    this.root.hidden = false;
    this.root.querySelector<HTMLButtonElement>('button')?.focus();
  }
  close(): void {
    this.isOpen = false;
    this.root.hidden = true;
  }

  private build(): void {
    const add = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent: HTMLElement, text = ''): HTMLElementTagNameMap[K] => {
      const e = document.createElement(tag);
      e.className = cls;
      if (text) e.textContent = text;
      parent.append(e);
      return e;
    };
    this.root.replaceChildren();
    const box = add('div', 'box', this.root);
    const left = add('div', 'acts', box);
    add('h2', '', left, t('paused'));
    for (const [key, act] of [['resume', this.d.resume], ['restart', this.d.restart], ['changeCar', this.d.leave]] as const) add('button', key === 'resume' ? 'go' : 'act', left, t(key)).addEventListener('click', act);
    const spawns = this.d.spawns();
    if (spawns > 1) {
      const from = add('div', 'choice', left);
      add('span', 'what', from, t('startFrom'));
      const chips = add('div', 'chips', from);
      for (let k = 0; k < Math.min(spawns, 8); k++) add('button', '', chips, String(k + 1)).addEventListener('click', () => this.d.startFrom(k));
    }
    const s = this.d.settings();
    // Trois volets à la même place : la conduite, le son et l'image.
    const middle = add('div', 'rows', box);
    const tabs = add('div', 'tabs', middle);
    const rows = add('div', 'pane', middle), audio = add('div', 'pane audio', middle), image = add('div', 'pane image', middle);
    const tab = (key: Pause['tab'], text: string): void => {
      const b = add('button', '', tabs, text);
      b.dataset.tab = key;
      b.addEventListener('click', () => {
        this.tab = key;
        show();
      });
    };
    const show = (): void => {
      this.root.dataset.tab = this.tab;
      rows.hidden = this.tab !== 'drive';
      audio.hidden = this.tab !== 'audio';
      image.hidden = this.tab !== 'image';
      tabs.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tab === this.tab)));
    };
    tab('drive', t('settings'));
    tab('audio', t('audio'));
    tab('image', t('image'));
    audioSettings(audio, this.d.audio);
    imageSettings(image, this.d.image);
    show();
    const choice = <T extends string | boolean>(label: string, values: readonly [T, string][], get: () => T, put: (v: T) => void): void => {
      const row = add('div', 'choice', rows);
      add('span', 'what', row, label);
      const chips = add('div', 'chips', row);
      values.forEach(([v, text]) => {
        const b = add('button', '', chips, text);
        b.setAttribute('aria-pressed', String(get() === v));
        b.addEventListener('click', () => {
          put(v);
          chips.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          this.d.apply({ ...s });
        });
      });
    };
    choice(t('handling'), HANDLINGS.map((h) => [h, t(`handling.${h}`)] as [typeof h, string]), () => s.handling, (v) => { s.handling = v; });
    choice(t('gearbox'), [[false, t('gearbox.auto')], [true, t('gearbox.manual')]] as const, () => s.manual, (v) => { s.manual = v; });
    choice(t('mode'), (['normal', 'eco', 'sport', 'track', 'paddles'] as const).map((m) => [m, t(`mode.${m}`)] as [typeof m, string]), () => s.shiftMode as 'normal', (v) => { s.shiftMode = v; });
    choice(t('tyres'), GAME_TYRES.map((m) => [m, m === 'auto' ? `${t('tyre.auto')} (${t(`tyre.${tyreFor('auto', this.d.map())}`).toLowerCase()})` : t(`tyre.${m}`)] as [typeof m, string]), () => s.tyre, (v) => { s.tyre = v; });
    const yes: readonly [boolean, string][] = [[true, t('on')], [false, t('off')]];
    choice(t('aid.abs'), yes, () => s.aids.abs, (v) => { s.aids.abs = v; });
    choice(t('aid.traction'), yes, () => s.aids.traction, (v) => { s.aids.traction = v; });
    choice(t('aid.stability'), yes, () => s.aids.stability, (v) => { s.aids.stability = v; });
    choice(t('aid.steer'), yes, () => s.steeringAssist, (v) => { s.steeringAssist = v; });
    choice(t('aid.slide'), yes, () => s.slides, (v) => { s.slides = v; });
    choice(t('aid.reverse'), yes, () => s.autoReverse, (v) => { s.autoReverse = v; });
    choice(t('rumble'), yes, () => this.d.rumble(), (v) => this.d.setRumble(v));
    add('p', 'note', rows, t('handling.note'));
    const keys = add('div', 'keys', box);
    add('h3', '', keys, t('controls'));
    const list = add('dl', '', keys);
    for (const [label, codes] of KEYS) {
      const dt = add('dt', '', list);
      for (const c of codes) add('kbd', '', dt, this.key(c));
      add('dd', '', list, t(label));
    }
    add('p', 'note', keys, t('pad.note'));
    add('p', 'note', keys, t('touch.note'));
  }
}
