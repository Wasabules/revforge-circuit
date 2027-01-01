// Les commandes : le clavier (la touche brute, que `assistKeys` change en virage), la manette (gâchettes et stick tels quels, vibration si elle
// en a une) et l'écran tactile (deux pouces). Elles rendent une intention ; rien de la physique n'est ici. Quelle touche fait quoi : bindings.ts.
import { ACTIONS, DEFAULT_BINDINGS, HELD, sourcesOf, strongest, type Action, type Bindings, type Command, type Held } from './bindings.ts';
import type { PlayerInput } from './sim/protocol.ts';

export type { Action };

const isHeld = (c: Command): c is Held => (HELD as readonly Command[]).includes(c);

export class Controls {
  readonly input: PlayerInput = { keys: true, steer: 0, throttle: 0, brake: 0, handbrake: 0, shift: 0 };
  /** Le stick droit, pour regarder autour. */
  readonly look = { x: 0, y: 0 };
  source: 'keys' | 'pad' | 'touch' = 'keys';
  padName: string | null = null;
  /** La manette a-t-elle la disposition standard ? Sinon ses boutons n'ont que des numéros. */
  padStandard = true;
  rumble = true;
  /** Une commande imposée (essais) : remplace tout. */
  script: ((seconds: number) => Partial<PlayerInput>) | null = null;
  private readonly held = new Set<string>();
  private readonly events: Action[] = [];
  private bound = DEFAULT_BINDINGS;
  /** Ce que fait chaque touche ; ce que chaque commande a sur la manette ; et les actions de la manette tenues à l'image d'avant. */
  private readonly keys = new Map<string, Command>();
  private pad!: Readonly<Record<Command, readonly string[]>>;
  private readonly pressed = new Set<Action>(ACTIONS);
  private padIndex: number | null = null;
  private lastRumble = 0;
  private readonly touches = new Map<number, { kind: 'steer' | 'throttle' | 'brake' | 'handbrake'; x0: number; x: number; y0: number; y: number }>();
  /** Conduire : sinon (menus), les touches servent à la page. */
  driving = false;

  constructor(target: Window, private readonly changed: () => void) {
    this.bindings = DEFAULT_BINDINGS;
    target.addEventListener('keydown', (e) => {
      if (!this.driving && e.code !== 'Escape') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'SELECT' || el.tagName === 'INPUT') && e.code !== 'Escape') return;
      const command = this.keys.get(e.code);
      if (!command) return;
      // Un raccourci du navigateur reste le sien, sauf si l'on tient déjà la voiture.
      if (isHeld(command)) {
        e.preventDefault();
        this.held.add(e.code);
        this.source = 'keys';
        this.changed();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) this.events.push(command);
      }
    });
    target.addEventListener('keyup', (e) => {
      if (this.held.delete(e.code)) this.changed();
    });
    target.addEventListener('blur', () => this.release());
    target.addEventListener('gamepadconnected', (e) => {
      this.padIndex = e.gamepad.index;
      this.padName = e.gamepad.id;
      this.padStandard = e.gamepad.mapping === 'standard';
    });
    target.addEventListener('gamepaddisconnected', () => {
      this.padIndex = null;
      this.padName = null;
      if (this.source === 'pad') this.source = 'keys';
    });
  }

  get bindings(): Bindings {
    return this.bound;
  }
  set bindings(b: Bindings) {
    this.bound = b;
    this.keys.clear();
    for (const c of [...HELD, ...ACTIONS]) for (const code of sourcesOf(b, 'keys', c)) this.keys.set(code, c);
    // Échap ouvre toujours la pause : c'est de là qu'on change tout le reste.
    this.keys.set('Escape', 'pause');
    this.pad = Object.fromEntries([...HELD, ...ACTIONS].map((c) => [c, sourcesOf(b, 'pad', c)])) as unknown as Record<Command, readonly string[]>;
    this.release();
  }

  /** La manette branchée, telle qu'elle est à cet instant. */
  get gamepad(): Gamepad | null {
    return this.padIndex === null ? null : navigator.getGamepads?.()[this.padIndex] ?? null;
  }

  /** Tout lâcher : un menu s'ouvre, la fenêtre perd le clavier. Un bouton tenu à ce moment ne comptera qu'une fois relâché. */
  release(): void {
    this.held.clear();
    this.touches.clear();
    for (const a of ACTIONS) this.pressed.add(a);
    Object.assign(this.input, { steer: 0, throttle: 0, brake: 0, handbrake: 0, shift: 0 });
    this.changed();
  }

  take(): Action[] {
    return this.events.splice(0);
  }
  push(action: Action): void {
    this.events.push(action);
  }

  /** Les zones tactiles : la moitié gauche dirige (le doigt glisse), la droite accélère, freine vers le bas. */
  bindTouch(el: HTMLElement): void {
    el.addEventListener('touchstart', (e) => {
      if (!this.driving) return;
      for (const t of e.changedTouches) {
        const left = t.clientX < innerWidth / 2;
        const kind = left ? 'steer' : t.clientX > innerWidth * 0.76 ? 'throttle' : 'brake';
        this.touches.set(t.identifier, { kind, x0: t.clientX, x: t.clientX, y0: t.clientY, y: t.clientY });
      }
      this.source = 'touch';
      e.preventDefault();
    }, { passive: false });
    el.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        const k = this.touches.get(t.identifier);
        if (k) {
          k.x = t.clientX;
          k.y = t.clientY;
        }
      }
      if (this.driving) e.preventDefault();
    }, { passive: false });
    const end = (e: TouchEvent): void => {
      for (const t of e.changedTouches) this.touches.delete(t.identifier);
    };
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
  }

  private down(command: Held): 0 | 1 {
    return sourcesOf(this.bound, 'keys', command).some((c) => this.held.has(c)) ? 1 : 0;
  }

  private pollPad(): Gamepad | null {
    const pad = this.gamepad;
    if (!pad) return null;
    for (const a of ACTIONS) {
      const on = strongest(pad, this.pad[a]) > 0.5;
      if (on && !this.pressed.has(a)) this.events.push(a);
      if (on) this.pressed.add(a);
      else this.pressed.delete(a);
    }
    if (strongest(pad, this.pad.left) > 0.2 || strongest(pad, this.pad.right) > 0.2 || strongest(pad, this.pad.throttle) > 0.1 || strongest(pad, this.pad.brake) > 0.1) this.source = 'pad';
    return pad;
  }

  /** La commande de cette image. */
  update(seconds: number): PlayerInput {
    const i = this.input;
    const pad = this.pollPad();
    this.look.x = this.look.y = 0;
    if (this.script) {
      Object.assign(i, { keys: true, steer: 0, throttle: 0, brake: 0, handbrake: 0, shift: 0 }, this.script(seconds));
      return i;
    }
    if (this.source === 'pad' && pad) {
      const at = (c: Held): number => strongest(pad, this.pad[c]);
      i.keys = false;
      i.steer = at('left') - at('right');
      i.throttle = at('throttle');
      i.brake = at('brake');
      i.handbrake = at('handbrake');
      const dead = (v: number): number => (Math.abs(v) < 0.15 ? 0 : v);
      // Le stick tiré vers soi met le poids en arrière ; franchement, pour qu'un virage ne le fasse pas.
      const pull = at('leanBack') - at('leanForward');
      i.shift = Math.abs(pull) < 0.4 ? 0 : (Math.sign(pull) * (Math.abs(pull) - 0.4)) / 0.6;
      this.look.x = dead(at('lookRight') - at('lookLeft'));
      this.look.y = dead(at('lookDown') - at('lookUp'));
      return i;
    }
    if (this.source === 'touch') {
      i.keys = false;
      i.steer = i.throttle = i.brake = i.handbrake = i.shift = 0;
      for (const t of this.touches.values()) {
        if (t.kind === 'steer') i.steer = Math.max(-1, Math.min(1, -(t.x - t.x0) / 90));
        else if (t.kind === 'throttle') i.throttle = 1;
        else i.brake = 1;
      }
      return i;
    }
    i.keys = true;
    i.steer = this.down('left') - this.down('right');
    i.throttle = this.down('throttle');
    i.brake = this.down('brake');
    i.handbrake = this.down('handbrake');
    i.shift = this.down('leanBack') - this.down('leanForward');
    this.look.x = this.down('lookRight') - this.down('lookLeft');
    this.look.y = this.down('lookDown') - this.down('lookUp');
    return i;
  }

  /** Une vibration légère : ce que la route et les pneus font vraiment (0 à 1). */
  vibrate(low: number, high: number, now: number): void {
    if (!this.rumble || this.source !== 'pad' || this.padIndex === null || now - this.lastRumble < 60) return;
    this.lastRumble = now;
    const pad = this.gamepad as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, o: object) => Promise<unknown> } }) | null;
    if (low < 0.02 && high < 0.02) return;
    void pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 90, strongMagnitude: Math.min(low, 0.6), weakMagnitude: Math.min(high, 0.5) })?.catch?.(() => undefined);
  }
}
