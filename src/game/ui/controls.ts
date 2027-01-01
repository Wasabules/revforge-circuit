// Le volet des commandes : un jeu de touches tout fait, puis chaque commande à changer d'un clic. On clique sa touche, on presse la nouvelle ; une touche ne
// fait qu'une chose, et l'on dit à qui elle a été prise. Le même à l'accueil et dans la pause.
import { PRESETS, PadCatcher, SLOTS, bind, changed, isCentred, reset, sourcesOf, unbind, type Bindings, type Command, type Device } from '../bindings.ts';
import type { Controls } from '../input.ts';
import { add, button } from './dom.ts';
import { field, segments, toggle } from './fields.ts';
import { t } from './i18n.ts';
import { SHEET, keyName, padName, see } from './keys.ts';

export interface ControlsDeps {
  controls: Controls;
  set: (b: Bindings) => void;
  setRumble: (v: boolean) => void;
}

/** Ce que le navigateur ou le système gardent pour eux. */
const KEPT = /^(Meta|OS|Fn|ContextMenu|PrintScreen|CapsLock|NumLock|ScrollLock|F5$|F11$|F12$)/;

const nameOf = (command: Command): string => t(`key.${command}`);

export class ControlsPanel {
  private device: Device | 'touch' | null = null;
  /** Arrête d'attendre une touche. */
  private stop: (() => void) | null = null;
  private pane!: HTMLElement;
  private says!: HTMLElement;

  constructor(private readonly d: ControlsDeps) {}

  /** Le volet se ferme : on n'attend plus rien. */
  close(): void {
    this.stop?.();
  }

  build(pane: HTMLElement): void {
    this.close();
    this.pane = pane;
    const { controls } = this.d, b = controls.bindings;
    this.device ??= controls.source === 'keys' && matchMedia('(hover: none)').matches ? 'touch' : controls.source;
    const device = this.device, n = changed(b);
    field(pane, 'controls-preset', t('controls.preset'), segments(PRESETS.map((p) => [p, t(`controls.${p}`)] as const), b.preset, (preset) => {
      this.d.set({ ...controls.bindings, preset });
      this.again('[data-field="controls-preset"] [aria-pressed="true"]');
    }), t(`controls.${b.preset}.note`));
    field(pane, 'controls-device', t('controls.device'), segments((['keys', 'pad', 'touch'] as const).map((v) => [v, t(`controls.device.${v}`)] as const), device, (v) => {
      this.device = v;
      this.again('[data-field="controls-device"] [aria-pressed="true"]');
    }));
    if (device === 'touch') {
      add('p', 'note', pane, t('touch.note'));
      return;
    }
    if (device === 'pad') {
      field(pane, 'rumble', t('rumble'), toggle(() => controls.rumble, this.d.setRumble), '', true);
      add('p', 'note pad', pane, controls.padName === null ? t('controls.noPad') : controls.padStandard ? controls.padName : `${controls.padName}. ${t('controls.oddPad')}`);
    }
    // Ce qui se passe, et de quoi revenir en arrière : toujours à la même place, sans pousser la liste.
    const bar = add('div', 'keybar', pane);
    this.says = add('p', 'says', bar);
    this.says.setAttribute('role', 'status');
    if (n > 0) {
      button('reset', bar, t(n > 1 ? 'controls.reset' : 'controls.resetOne').replace('{n}', String(n)), () => {
        this.d.set(reset(controls.bindings));
        this.again('[data-field="controls-preset"] [aria-pressed="true"]');
      });
    }
    this.say(t(device === 'keys' ? 'controls.help' : 'controls.helpPad'));
    const sheet = add('div', 'keysheet', pane);
    for (const [title, commands] of SHEET) {
      const section = add('section', '', sheet);
      add('h3', '', section, t(title));
      const list = add('dl', '', section);
      for (const command of commands) this.row(list, device, command);
    }
  }

  /** Redessine, et rend le clavier à ce qu'on venait de toucher. */
  private again(focus: string): void {
    this.pane.replaceChildren();
    this.build(this.pane);
    this.pane.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }

  private say(text: string): void {
    this.says.replaceChildren(text);
  }

  private name(device: Device, source: string): string {
    const { padName: name, padStandard: standard } = this.d.controls;
    return device === 'keys' ? keyName(source) : padName(source, { name, standard });
  }

  private row(list: HTMLElement, device: Device, command: Command): void {
    add('dt', '', list, nameOf(command));
    const keys = add('dd', '', list), sources = sourcesOf(this.d.controls.bindings, device, command);
    keys.dataset.command = command;
    sources.forEach((s, slot) => {
      const text = this.name(device, s);
      button('key', keys, text, () => this.listen(device, command, slot, text)).setAttribute('aria-label', t('controls.change').replace('{command}', nameOf(command)).replace('{key}', text));
    });
    if (sources.length < SLOTS) button('key more', keys, '+', () => this.listen(device, command, sources.length, null)).setAttribute('aria-label', t('controls.add').replace('{command}', nameOf(command)));
  }

  /** Attend la touche ou le bouton que le joueur va presser. Échap, ou un clic ailleurs, n'y change rien. */
  private listen(device: Device, command: Command, slot: number, had: string | null): void {
    this.close();
    const { controls } = this.d, waiting = this.pane.querySelector<HTMLElement>(`[data-command="${command}"]`)!.children[slot] as HTMLElement;
    const back = `[data-command="${command}"] .key`;
    waiting.classList.add('wait');
    waiting.textContent = '…';
    this.say(t(device === 'keys' ? 'controls.press' : controls.gamepad ? 'controls.pressPad' : 'controls.plug').replace('{command}', nameOf(command)));
    if (had !== null) {
      button('reset', this.says, t('controls.remove').replace('{key}', had), () => {
        this.d.set(unbind(controls.bindings, device, command, slot));
        this.again(back);
      });
    }
    let frame = 0;
    const take = (source: string): void => {
      const { bindings, from } = bind(controls.bindings, device, command, slot, source), key = this.name(device, source);
      this.d.set(bindings);
      this.again(back);
      this.say(t(from ? 'controls.taken' : 'controls.done').replace('{key}', key).replace('{command}', nameOf(command)).replace('{from}', from ? nameOf(from) : ''));
    };
    const key = (e: KeyboardEvent): void => {
      const cancel = e.code === 'Escape';
      if (!cancel && device === 'pad') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat || (!cancel && (!e.code || KEPT.test(e.code)))) return;
      if (cancel) {
        this.again(back);
        return;
      }
      see(e);
      // Relâcher Espace sur le bouton qu'on vient de retrouver ne le presse pas.
      addEventListener('keyup', (up) => up.preventDefault(), { capture: true, once: true });
      take(e.code);
    };
    const away = (e: PointerEvent): void => {
      if (!this.says.contains(e.target as Node)) this.again(back);
    };
    // Le repos se lit tout de suite : un bouton pressé avant la prochaine image compte.
    const catching = (pad: Gamepad): PadCatcher => new PadCatcher(pad, isCentred(command, controls.padStandard));
    let catcher = controls.gamepad && catching(controls.gamepad), last = performance.now();
    const look = (now: number): void => {
      // L'écran s'est fermé sans prévenir.
      if (!waiting.isConnected) {
        this.close();
        return;
      }
      frame = requestAnimationFrame(look);
      const pad = controls.gamepad;
      if (!pad) return;
      if (!catcher) this.say(t('controls.pressPad').replace('{command}', nameOf(command)));
      catcher ??= catching(pad);
      const source = catcher.poll(pad, Math.min(0.1, (now - last) / 1000));
      last = now;
      if (source) take(source);
    };
    this.stop = () => {
      this.stop = null;
      removeEventListener('keydown', key, true);
      removeEventListener('pointerdown', away, true);
      cancelAnimationFrame(frame);
    };
    addEventListener('keydown', key, true);
    addEventListener('pointerdown', away, true);
    if (device === 'pad') frame = requestAnimationFrame(look);
  }
}
