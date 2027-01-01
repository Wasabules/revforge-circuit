// Le volet des commandes : un jeu de touches tout fait, puis chaque commande à changer d'un clic. On clique sa touche, on presse la nouvelle ; une touche ne
// fait qu'une chose, et l'on dit à qui elle a été prise. Le même à l'accueil et dans la pause. Un volant n'a rien d'office, chaque modèle numérotant ses axes à sa
// façon : on le règle pas à pas, en faisant chaque geste, sur tous les appareils branchés à la fois.
import { DEGREES, GEARS, PRESETS, SLOTS, bind, changed, clash, opposite, partsOf, reset, sourcesOf, unbind, type Bindings, type Command, type Device } from '../bindings.ts';
import type { Controls } from '../input.ts';
import { PadCatcher, catchingOf, deviceKey, deviceName, type PadLike } from '../pads.ts';
import { add, button } from './dom.ts';
import { field, picker, segments, toggle } from './fields.ts';
import { t } from './i18n.ts';
import { SHEET, keyName, padName, see } from './keys.ts';

export interface ControlsDeps {
  controls: Controls;
  set: (b: Bindings) => void;
  setRumble: (v: boolean) => void;
}

/** Ce que le navigateur ou le système gardent pour eux. */
const KEPT = /^(Meta|OS|Fn|ContextMenu|PrintScreen|CapsLock|NumLock|ScrollLock|F5$|F11$|F12$)/;

/** Les gestes demandés un à un. */
const GUIDES = { wheel: ['left', 'throttle', 'brake', 'clutch', 'shiftUp', 'shiftDown', 'handbrake'], lever: GEARS } as const satisfies Record<string, readonly Command[]>;
/** Un réglage guidé en cours : ses gestes, où il en est, et ce qu'il a déjà pris. */
interface Guide { steps: readonly Command[]; at: number; taken: string[] }

const nameOf = (command: Command): string => t(`key.${command}`);

export class ControlsPanel {
  private device: Device | 'touch' | null = null;
  /** Arrête d'attendre une touche. */
  private stop: (() => void) | null = null;
  private pane!: HTMLElement;
  private says!: HTMLElement;

  constructor(private readonly d: ControlsDeps) {
    // Un appareil qu'on branche se montre tout de suite, sauf si l'on attend justement un geste.
    for (const e of ['gamepadconnected', 'gamepaddisconnected']) addEventListener(e, () => {
      if (this.says?.isConnected && !this.stop && (this.device === 'pad' || this.device === 'wheel')) this.again('');
    });
  }

  /** Le volet se ferme : on n'attend plus rien. */
  close(): void {
    this.stop?.();
  }

  build(pane: HTMLElement): void {
    this.close();
    this.pane = pane;
    const { controls } = this.d, b = controls.bindings;
    this.device ??= controls.source === 'keys' && matchMedia('(hover: none)').matches ? 'touch' : controls.source;
    const device = this.device, n = device === 'touch' ? 0 : changed(b, device);
    field(pane, 'controls-device', t('controls.device'), segments((['keys', 'pad', 'wheel', 'touch'] as const).map((v) => [v, t(`controls.device.${v}`)] as const), device, (v) => {
      this.device = v;
      this.again('[data-field="controls-device"] [aria-pressed="true"]');
    }));
    if (device === 'keys' || device === 'pad') field(pane, 'controls-preset', t('controls.preset'), segments(PRESETS.map((p) => [p, t(`controls.${p}`)] as const), b.preset, (preset) => {
      this.d.set({ ...controls.bindings, preset });
      this.again('[data-field="controls-preset"] [aria-pressed="true"]');
    }), t(`controls.${b.preset}.note`));
    if (device === 'touch') {
      add('p', 'note', pane, t('touch.note'));
      return;
    }
    if (device === 'pad') {
      field(pane, 'rumble', t('rumble'), toggle(() => controls.rumble, this.d.setRumble), '', true);
      add('p', 'note pad', pane, controls.padName === null ? t('controls.noPad') : controls.padStandard ? controls.padName : `${controls.padName}. ${t('controls.oddPad')}`);
    }
    if (device === 'wheel') this.wheel(pane);
    // Ce qui se passe, et de quoi revenir en arrière : toujours à la même place, sans pousser la liste.
    const bar = add('div', 'keybar', pane);
    this.says = add('p', 'says', bar);
    this.says.setAttribute('role', 'status');
    if (n > 0) {
      button('reset', bar, t(device === 'wheel' ? 'controls.resetWheel' : n > 1 ? 'controls.reset' : 'controls.resetOne').replace('{n}', String(n)), () => {
        this.d.set(reset(controls.bindings, device));
        this.again('[data-field="controls-device"] [aria-pressed="true"]');
      });
    }
    this.say(t(device === 'keys' ? 'controls.help' : device === 'pad' ? 'controls.helpPad' : 'controls.helpWheel'));
    const sheet = add('div', 'keysheet', pane);
    for (const [title, commands] of SHEET) {
      // Une manette n'a pas assez de boutons pour une grille ; et un vrai levier est au point mort quand il n'est nulle part.
      if (title === 'keys.lever' && device === 'pad') continue;
      const section = add('section', '', sheet);
      add('h3', '', section, t(title));
      const list = add('dl', '', section);
      for (const command of commands) if (command !== 'gearN' || device === 'keys') this.row(list, device, command);
    }
  }

  /** Ce qu'un volant a de plus : ce qui est branché, sa rotation, et de quoi le régler geste par geste. */
  private wheel(pane: HTMLElement): void {
    const { controls } = this.d, all = controls.refresh().all, b = controls.bindings;
    add('p', 'note pad', pane, all.length === 0 ? t('controls.noWheel') : t('controls.wheels').replace('{names}', all.map((p) => deviceName(p.id)).join(', ')));
    const guides = add('div', 'guides', pane);
    for (const [id, text] of [['wheel', 'controls.setWheel'], ['lever', 'controls.setLever']] as const) {
      button('act', guides, t(text), () => this.step({ steps: GUIDES[id], at: 0, taken: [] })).dataset.guide = id;
    }
    field(pane, 'wheel-degrees', t('controls.degrees'), picker(DEGREES.map((d) => [d, `${d}°`] as const), b.degrees as (typeof DEGREES)[number], (degrees) => this.d.set({ ...controls.bindings, degrees })), t('controls.degrees.note'));
    field(pane, 'wheel-full', t('controls.full'), segments([[false, t('controls.full.angle')], [true, t('controls.full.lock')]], b.full, (full) => this.d.set({ ...controls.bindings, full })), t('controls.full.note'));
  }

  /** Le geste suivant d'un réglage guidé, ou sa fin. */
  private step(g: Guide): void {
    const command = g.steps[g.at];
    if (command === undefined) {
      this.again('.guides .act');
      this.say(t('controls.guided'));
      return;
    }
    this.pane.replaceChildren();
    this.build(this.pane);
    this.listen('wheel', command, 0, null, g);
  }

  /** Redessine, et rend le clavier à ce qu'on venait de toucher. */
  private again(focus: string): void {
    this.pane.replaceChildren();
    this.build(this.pane);
    if (focus) this.pane.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  }

  private say(text: string): void {
    this.says.replaceChildren(text);
  }

  private name(device: Device, source: string): string {
    const { padName: name, padStandard: standard } = this.d.controls;
    if (device !== 'wheel') return device === 'keys' ? keyName(source) : padName(source, { name, standard });
    // Deux appareils ont chacun leur axe 1 : on dit duquel il s'agit, par le premier mot de son nom.
    const [key, control] = partsOf(source), own = this.d.controls.pads.all.find((p) => deviceKey(p.id) === key);
    return `${own ? `${deviceName(own.id).split(/\s/)[0].slice(0, 12)} ` : ''}${padName(control, { name: null, standard: false }).toLowerCase()}`;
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
  private listen(device: Device, command: Command, slot: number, had: string | null, guide?: Guide): void {
    this.close();
    const { controls } = this.d, waiting = this.pane.querySelector<HTMLElement>(`[data-command="${command}"]`)!.children[slot] as HTMLElement;
    const back = `[data-command="${command}"] .key`;
    waiting.classList.add('wait');
    waiting.textContent = '…';
    const heard = (): readonly PadLike[] => (device === 'wheel' ? controls.refresh().all : controls.gamepad ? [controls.gamepad] : []);
    const ask = (): void => this.say(t(device === 'keys' ? 'controls.press' : heard().length === 0 ? (device === 'wheel' ? 'controls.noWheel' : 'controls.plug') : command === 'left' && device === 'wheel' ? 'controls.stepLeft' : !guide ? 'controls.pressPad' : guide.steps === GEARS ? 'controls.stepLever' : 'controls.stepWheel').replace('{command}', nameOf(command)));
    ask();
    if (guide) {
      waiting.scrollIntoView({ block: 'nearest' });
      const bar = this.says.parentElement!;
      bar.classList.add('guiding');
      bar.querySelector(':scope > .reset')?.remove();
      const ways = add('span', 'ways', bar);
      button('reset', ways, t('controls.skip'), () => this.step({ ...guide, at: guide.at + 1 }));
      button('reset', ways, t('controls.stop'), () => this.again('.guides .act'));
    }
    if (had !== null) {
      button('reset', this.says, t('controls.remove').replace('{key}', had), () => {
        this.d.set(unbind(controls.bindings, device, command, slot));
        this.again(back);
      });
    }
    let frame = 0;
    const take = (source: string): void => {
      const { bindings, from } = bind(controls.bindings, device, command, slot, source), key = this.name(device, source);
      // Qui tourne à gauche sait tourner à droite : un seul geste règle les deux.
      const both = device === 'wheel' && (command === 'left' || command === 'right') && opposite(source) !== source;
      this.d.set(both ? bind(bindings, device, command === 'left' ? 'right' : 'left', slot, opposite(source)).bindings : bindings);
      if (guide) {
        this.step({ steps: guide.steps, at: guide.at + 1, taken: both ? [...guide.taken, source, opposite(source)] : [...guide.taken, source] });
        return;
      }
      this.again(back);
      this.say(t(from ? 'controls.taken' : 'controls.done').replace('{key}', key).replace('{command}', nameOf(command)).replace('{from}', from ? nameOf(from) : ''));
    };
    const key = (e: KeyboardEvent): void => {
      const cancel = e.code === 'Escape';
      if (!cancel && device !== 'keys') return;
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
      if (!this.says.parentElement!.contains(e.target as Node)) this.again(back);
    };
    // Le repos se lit tout de suite : un bouton pressé avant la prochaine image compte.
    const catchers = new Map<string, PadCatcher>();
    const catcherOf = (pad: PadLike): PadCatcher => {
      const id = `${pad.index} ${pad.id}`, known = catchers.get(id) ?? new PadCatcher(pad, catchingOf(command, device === 'pad' && controls.padStandard, device === 'wheel'));
      catchers.set(id, known);
      return known;
    };
    for (const pad of heard()) catcherOf(pad);
    let seen = heard().length;
    let last = performance.now();
    const look = (now: number): void => {
      // L'écran s'est fermé sans prévenir.
      if (!waiting.isConnected) {
        this.close();
        return;
      }
      frame = requestAnimationFrame(look);
      const pads = heard(), dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (pads.length !== seen) ask();
      seen = pads.length;
      for (const pad of pads) {
        const nameIt = (control: string): string => (device === 'wheel' ? `${deviceKey(pad.id)}/${control}` : control);
        // Ce qu'un geste d'avant a déjà pris ne sert pas deux fois : le volant qui revient, une pédale qui remonte.
        const control = catcherOf(pad).poll(pad, dt, (c) => guide?.taken.some((had) => clash(had, nameIt(c))) ?? false);
        if (!control) continue;
        take(nameIt(control));
        return;
      }
    };
    this.stop = () => {
      this.stop = null;
      removeEventListener('keydown', key, true);
      removeEventListener('pointerdown', away, true);
      cancelAnimationFrame(frame);
    };
    addEventListener('keydown', key, true);
    addEventListener('pointerdown', away, true);
    if (device !== 'keys') frame = requestAnimationFrame(look);
  }
}
