// Les commandes : le clavier (la touche brute, que `assistKeys` change en virage), la manette (gâchettes et stick tels quels, vibration si elle
// en a une) et l'écran tactile (deux pouces). Elles rendent une intention ; rien de la physique n'est ici.
import type { PlayerInput } from './sim/protocol.ts';

export type Action = 'shiftUp' | 'shiftDown' | 'reverse' | 'camera' | 'cameraBack' | 'physics' | 'rescue' | 'restart' | 'pause' | 'lights' | 'slow' | 'gearbox' | 'mode' | 'crank' | 'display' | 'ghost' | 'mute' | 'auto';

/** Les codes des touches : leur place sur le clavier, pas leur lettre (ZQSD et WASD sont les mêmes touches). */
const HELD = { throttle: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], handbrake: ['Space'], leanBack: ['ShiftLeft', 'ShiftRight'], leanForward: ['KeyZ', 'IntlBackslash', 'Period'] } as const;
const PRESSED: Readonly<Record<string, Action>> = {
  KeyE: 'shiftUp', KeyQ: 'shiftDown', KeyX: 'reverse', KeyC: 'camera', KeyV: 'cameraBack', KeyF: 'physics', KeyR: 'rescue', Backspace: 'restart', Escape: 'pause', KeyP: 'pause',
  KeyL: 'lights', KeyT: 'slow', KeyG: 'gearbox', KeyM: 'mode', KeyI: 'crank', KeyH: 'display', KeyB: 'ghost', KeyN: 'mute', KeyY: 'auto',
};
/** La manette standard : RB, LB, B, Y, X, Start, Back, croix. */
const PAD: Readonly<Record<number, Action>> = { 5: 'shiftUp', 4: 'shiftDown', 1: 'reverse', 3: 'camera', 2: 'rescue', 9: 'pause', 8: 'restart', 12: 'lights', 13: 'slow', 14: 'mode', 15: 'physics' };

export class Controls {
  readonly input: PlayerInput = { keys: true, steer: 0, throttle: 0, brake: 0, handbrake: 0, shift: 0 };
  /** Le stick droit, pour regarder autour. */
  readonly look = { x: 0, y: 0 };
  source: 'keys' | 'pad' | 'touch' = 'keys';
  padName: string | null = null;
  rumble = true;
  /** Une commande imposée (essais) : remplace tout. */
  script: ((seconds: number) => Partial<PlayerInput>) | null = null;
  private readonly held = new Set<string>();
  private readonly events: Action[] = [];
  private buttons: number[] = [];
  private padIndex: number | null = null;
  private lastRumble = 0;
  private readonly touches = new Map<number, { kind: 'steer' | 'throttle' | 'brake' | 'handbrake'; x0: number; x: number; y0: number; y: number }>();
  /** Conduire : sinon (menus), les touches servent à la page. */
  driving = false;

  constructor(target: Window, private readonly changed: () => void) {
    target.addEventListener('keydown', (e) => {
      if (!this.driving && e.code !== 'Escape') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'SELECT' || el.tagName === 'INPUT') && e.code !== 'Escape') return;
      const known = Object.values(HELD).some((c) => (c as readonly string[]).includes(e.code));
      if (known || PRESSED[e.code]) e.preventDefault();
      if (known) {
        this.held.add(e.code);
        this.source = 'keys';
        this.changed();
      }
      if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && PRESSED[e.code]) this.events.push(PRESSED[e.code]);
    });
    target.addEventListener('keyup', (e) => {
      if (this.held.delete(e.code)) this.changed();
    });
    target.addEventListener('blur', () => this.release());
    target.addEventListener('gamepadconnected', (e) => {
      this.padIndex = e.gamepad.index;
      this.padName = e.gamepad.id;
    });
    target.addEventListener('gamepaddisconnected', () => {
      this.padIndex = null;
      this.padName = null;
      if (this.source === 'pad') this.source = 'keys';
    });
  }

  /** Tout lâcher : un menu s'ouvre, la fenêtre perd le clavier. */
  release(): void {
    this.held.clear();
    this.touches.clear();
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

  private down(codes: readonly string[]): boolean {
    return codes.some((c) => this.held.has(c));
  }

  private pollPad(): Gamepad | null {
    if (this.padIndex === null) return null;
    const pad = navigator.getGamepads?.()[this.padIndex] ?? null;
    if (!pad) return null;
    pad.buttons.forEach((b, i) => {
      if (b.value > 0.5 && (this.buttons[i] ?? 0) <= 0.5) {
        const action = PAD[i];
        if (action) this.events.push(action);
      }
      this.buttons[i] = b.value;
    });
    const stick = Math.abs(pad.axes[0] ?? 0);
    if (stick > 0.2 || (pad.buttons[7]?.value ?? 0) > 0.1 || (pad.buttons[6]?.value ?? 0) > 0.1) this.source = 'pad';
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
      i.keys = false;
      i.steer = -(pad.axes[0] ?? 0);
      i.throttle = pad.buttons[7]?.value ?? 0;
      i.brake = pad.buttons[6]?.value ?? 0;
      i.handbrake = pad.buttons[0]?.value ?? 0;
      const dead = (v: number): number => (Math.abs(v) < 0.15 ? 0 : v);
      // Le stick tiré vers soi met le poids en arrière ; franchement, pour qu'un virage ne le fasse pas.
      const pull = pad.axes[1] ?? 0;
      i.shift = Math.abs(pull) < 0.4 ? 0 : (Math.sign(pull) * (Math.abs(pull) - 0.4)) / 0.6;
      this.look.x = dead(pad.axes[2] ?? 0);
      this.look.y = dead(pad.axes[3] ?? 0);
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
    i.steer = (this.down(HELD.left) ? 1 : 0) - (this.down(HELD.right) ? 1 : 0);
    i.throttle = this.down(HELD.throttle) ? 1 : 0;
    i.brake = this.down(HELD.brake) ? 1 : 0;
    i.handbrake = this.down(HELD.handbrake) ? 1 : 0;
    i.shift = (this.down(HELD.leanBack) ? 1 : 0) - (this.down(HELD.leanForward) ? 1 : 0);
    return i;
  }

  /** Une vibration légère : ce que la route et les pneus font vraiment (0 à 1). */
  vibrate(low: number, high: number, now: number): void {
    if (!this.rumble || this.source !== 'pad' || this.padIndex === null || now - this.lastRumble < 60) return;
    this.lastRumble = now;
    const pad = navigator.getGamepads?.()[this.padIndex] as (Gamepad & { vibrationActuator?: { playEffect?: (type: string, o: object) => Promise<unknown> } }) | null;
    if (low < 0.02 && high < 0.02) return;
    void pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 90, strongMagnitude: Math.min(low, 0.6), weakMagnitude: Math.min(high, 0.5) })?.catch?.(() => undefined);
  }
}
