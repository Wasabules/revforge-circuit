// Les commandes : le clavier (la touche brute, que `assistKeys` change en virage), la manette (gâchettes et stick tels quels, vibration si elle
// en a une), le volant avec son pédalier et son levier, et l'écran tactile (deux pouces). Elles rendent une intention ; rien de la physique n'est ici. Quelle
// touche fait quoi : bindings.ts ; ce que disent les appareils branchés : pads.ts.
import { ACTIONS, COMMANDS, DEFAULT_BINDINGS, GEARS, HELD, axisOf, gearOf, partsOf, sourcesOf, type Action, type Bindings, type Command, type Held } from './bindings.ts';
import { Pads, type PadLike } from './pads.ts';
import type { PlayerInput } from './sim/protocol.ts';

export type { Action };

const isHeld = (c: Command): c is Held => (HELD as readonly Command[]).includes(c);
const isGear = (c: Command): c is (typeof GEARS)[number] => (GEARS as readonly Command[]).includes(c);
type Sources = Readonly<Record<Command, readonly string[]>>;
const tableOf = (b: Bindings, device: 'pad' | 'wheel'): Sources => Object.fromEntries(COMMANDS.map((c) => [c, sourcesOf(b, device, c)])) as unknown as Sources;

/** Une touche ou un bouton lâche l'embrayage en un peu plus d'une seconde, comme un pied qui dose ; une pédale, elle, se suit. */
const CLUTCH_RELEASE_S = 1.2;

export class Controls {
  readonly input: PlayerInput = { keys: true, steer: 0, wheel: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0, lever: null, shift: 0 };
  /** Le stick droit, pour regarder autour. */
  readonly look = { x: 0, y: 0 };
  source: 'keys' | 'pad' | 'wheel' | 'touch' = 'keys';
  readonly pads = new Pads();
  rumble = true;
  /** Une commande imposée (essais) : remplace tout. */
  script: ((seconds: number) => Partial<PlayerInput>) | null = null;
  private readonly held = new Set<string>();
  private readonly events: Action[] = [];
  private bound = DEFAULT_BINDINGS;
  /** Ce que fait chaque touche ; ce que chaque commande a sur la manette et au volant ; et les actions tenues à l'image d'avant, hors du clavier. */
  private readonly keys = new Map<string, Command>();
  private tables!: Readonly<Record<'pad' | 'wheel', Sources>>;
  private readonly pressed = new Set<Action>(ACTIONS);
  /** Les appareils que nomment les commandes du volant, et ceux de son levier. */
  private wheels: ReadonlySet<string> = new Set();
  private levers: ReadonlySet<string> = new Set();
  /** La dernière manette branchée. */
  private last: number | null = null;
  /** Où étaient le volant et son pédalier quand on a pris autre chose : c'est en bougeant qu'ils reprennent la main. */
  private turned = NaN;
  private feet = 0;
  /** Le levier qu'on déplace au clavier, d'une touche ; et si le vrai a déjà quitté le point mort : avant, il ne dit rien. */
  private latch: number | null = null;
  private engaged = false;
  /** L'embrayage tel qu'une touche le lâche, et l'heure de l'image d'avant. */
  private foot = 0;
  private before = 0;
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
      const gear = command === 'gearN' ? 0 : isGear(command) ? gearOf(command) : null;
      if (gear !== null) {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault();
        this.latch = gear;
        return;
      }
      // Un raccourci du navigateur reste le sien, sauf si l'on tient déjà la voiture.
      if (isHeld(command)) {
        e.preventDefault();
        this.held.add(e.code);
        // Ce que le volant ou la manette n'ont pas se fait au clavier, sans leur reprendre la voiture.
        const { source } = this;
        if (source === 'touch' || source === 'keys' || this.tables[source][command].length > 0) {
          this.source = 'keys';
          this.turned = NaN;
        }
        this.changed();
      } else if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        if (!e.repeat) this.fire(command);
      }
    });
    target.addEventListener('keyup', (e) => {
      if (this.held.delete(e.code)) this.changed();
    });
    target.addEventListener('blur', () => this.release());
    target.addEventListener('gamepadconnected', (e) => {
      this.last = e.gamepad.index;
    });
  }

  get bindings(): Bindings {
    return this.bound;
  }
  set bindings(b: Bindings) {
    this.bound = b;
    this.keys.clear();
    for (const c of COMMANDS) for (const code of sourcesOf(b, 'keys', c)) this.keys.set(code, c);
    // Échap ouvre toujours la pause : c'est de là qu'on change tout le reste.
    this.keys.set('Escape', 'pause');
    this.tables = { pad: tableOf(b, 'pad'), wheel: tableOf(b, 'wheel') };
    const named = (commands: readonly Command[]): Set<string> => new Set(commands.flatMap((c) => this.tables.wheel[c].map((s) => partsOf(s)[0] ?? '')));
    this.wheels = named(COMMANDS);
    this.levers = named(GEARS);
    this.release();
  }

  /** Relit les appareils branchés. */
  refresh(): Pads {
    this.pads.update([...(navigator.getGamepads?.() ?? [])], this.wheels, this.last);
    return this.pads;
  }
  /** La manette : ni un volant, ni ce qui va avec. */
  get gamepad(): PadLike | null {
    return this.refresh().main;
  }
  get padName(): string | null {
    return this.gamepad?.id ?? null;
  }
  /** La manette a-t-elle la disposition standard ? Sinon ses boutons n'ont que des numéros. */
  get padStandard(): boolean {
    return (this.gamepad?.mapping ?? 'standard') === 'standard';
  }

  /** Tout lâcher : un menu s'ouvre, la fenêtre perd le clavier. Un bouton tenu à ce moment ne comptera qu'une fois relâché. */
  release(): void {
    this.held.clear();
    this.touches.clear();
    this.latch = null;
    for (const a of ACTIONS) this.pressed.add(a);
    Object.assign(this.input, { steer: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0, shift: 0 });
    this.changed();
  }

  /** Une action. Une palette, la marche arrière ou l'automatique reprennent la boîte au levier du clavier. */
  private fire(action: Action): void {
    if (action === 'shiftUp' || action === 'shiftDown' || action === 'reverse' || action === 'gearbox') this.latch = null;
    this.events.push(action);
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

  /** Ce qu'on tient d'une commande sur un appareil (0 à 1). */
  private on(device: 'pad' | 'wheel', command: Command): number {
    return this.pads.strongest(this.tables[device][command]);
  }

  /** Lit les appareils : leurs actions, et lequel a la voiture en main. */
  private poll(): void {
    this.refresh();
    for (const a of ACTIONS) {
      const on = this.on('pad', a) > 0.5 || this.on('wheel', a) > 0.5;
      if (on && !this.pressed.has(a)) this.fire(a);
      if (on) this.pressed.add(a);
      else this.pressed.delete(a);
    }
    if (this.on('pad', 'left') > 0.2 || this.on('pad', 'right') > 0.2 || this.on('pad', 'throttle') > 0.1 || this.on('pad', 'brake') > 0.1) this.source = 'pad';
    // Un volant reste où on le laisse : c'est son mouvement qui compte, pas sa place.
    const turn = this.on('wheel', 'left') - this.on('wheel', 'right'), feet = Math.max(this.on('wheel', 'throttle'), this.on('wheel', 'brake'));
    if (this.source === 'wheel' || Number.isNaN(this.turned)) this.turned = turn;
    else if (Math.abs(turn - this.turned) > 0.03 || (feet > 0.1 && this.feet <= 0.1)) this.source = 'wheel';
    this.feet = feet;
    if ((this.source === 'pad' && !this.pads.main) || (this.source === 'wheel' && ![...this.wheels].some((k) => this.pads.has(k)))) this.source = 'keys';
  }

  /** L'embrayage, sur tout ce qui en a un : une pédale telle quelle, une touche ou un bouton avec un pied qui dose. */
  private clutch(dt: number): number {
    let pedal = 0, pressed: number = this.down('clutch');
    for (const device of ['pad', 'wheel'] as const) {
      for (const s of this.tables[device].clutch) {
        if (axisOf(partsOf(s)[1])) pedal = Math.max(pedal, this.pads.read(s));
        else pressed = Math.max(pressed, this.pads.read(s));
      }
    }
    this.foot = Math.max(pressed, this.foot - dt / CLUTCH_RELEASE_S, 0);
    return Math.max(pedal, this.foot);
  }

  /** Où est le levier d'une grille en H : le vrai, ou celui du clavier ; nul sans l'un ni l'autre, ou tant que le vrai n'a pas servi. */
  private lever(): number | null {
    if (![...this.levers].some((k) => this.pads.has(k))) {
      this.engaged = false;
      return this.latch;
    }
    for (const g of GEARS) {
      if (this.on('wheel', g) <= 0.5) continue;
      this.engaged = true;
      this.latch = null;
      return gearOf(g);
    }
    return this.latch ?? (this.engaged ? 0 : null);
  }

  /** La commande de cette image. */
  update(seconds: number): PlayerInput {
    const i = this.input, dt = Math.max(0, Math.min(seconds - this.before, 0.1));
    this.before = seconds;
    this.poll();
    this.look.x = this.look.y = 0;
    if (this.script) {
      Object.assign(i, { keys: true, steer: 0, wheel: 0, throttle: 0, brake: 0, handbrake: 0, clutch: 0, lever: null, shift: 0 }, this.script(seconds));
      return i;
    }
    i.clutch = this.clutch(dt);
    i.lever = this.lever();
    i.wheel = 0;
    const { source } = this;
    if (source === 'pad' || source === 'wheel') {
      const table = this.tables[source], at = (c: Held): number => (table[c].length > 0 ? this.on(source, c) : this.down(c));
      i.keys = false;
      i.steer = at('left') - at('right');
      if (source === 'wheel' && table.left.length + table.right.length > 0) i.wheel = this.bound.full ? Infinity : (this.bound.degrees * Math.PI) / 360;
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
    if (!this.rumble || this.source !== 'pad' || now - this.lastRumble < 60) return;
    this.lastRumble = now;
    const pad = this.pads.main as (PadLike & { vibrationActuator?: { playEffect?: (type: string, o: object) => Promise<unknown> } }) | null;
    if (low < 0.02 && high < 0.02) return;
    void pad?.vibrationActuator?.playEffect?.('dual-rumble', { duration: 90, strongMagnitude: Math.min(low, 0.6), weakMagnitude: Math.min(high, 0.5) })?.catch?.(() => undefined);
  }
}
