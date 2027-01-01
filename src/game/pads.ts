// Ce que disent les manettes, les volants, les pédaliers et les leviers branchés : lire une commande, et reconnaître celle que le joueur vient d'actionner. Rien de
// la page ici ; `input.ts` donne la liste que rend le navigateur.
import { axisOf, buttonOf, partsOf, type Command } from './bindings.ts';

/** Ce qu'on lit d'un appareil. */
export interface PadState { readonly axes: readonly number[]; readonly buttons: readonly { readonly value: number }[] }
export interface PadLike extends PadState { readonly id: string; readonly index: number; readonly mapping: string }

/**
 * Le nom court d'un appareil, le même d'un navigateur à l'autre et d'une prise à l'autre : ses numéros de marque et de modèle, que Firefox écrit devant
 * (« 046d-c24f-G29 ») et Chrome entre parenthèses (« G29 (Vendor: 046d Product: c24f) ») ; à défaut, son nom.
 */
export function deviceKey(id: string): string {
  const m = /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i.exec(id) ?? /vendor: *([0-9a-f]{4}).*product: *([0-9a-f]{4})/i.exec(id);
  if (m) return `${m[1].padStart(4, '0')}-${m[2].padStart(4, '0')}`.toLowerCase();
  return id.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'appareil';
}
/** Le nom à lire : sans les numéros. */
export const deviceName = (id: string): string => id.replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, '').replace(/ *\((standard gamepad *)?vendor:.*$/i, '').trim() || id;
/** Un volant, un pédalier ou un levier, à son nom : lu comme une manette, ses pédales au repos feraient tourner la caméra. */
export const isWheel = (pad: PadLike): boolean => pad.mapping !== 'standard' && /wheel|racing|driving|\bG(25|27|29|923|920)\b|momo|T(80|128|150|248|300|500|818)\b|TMX|TH8|TSS|pedal|shifter|fanatec|clubsport|csl|moza|simagic|simucube|cammus|heusinkveld|volant/i.test(deviceName(pad.id));

/** Ce que donne un bouton ou un axe (0 à 1). */
export function valueOf(pad: PadState, control: string): number {
  const button = buttonOf(control);
  if (button !== null) return pad.buttons[button]?.value ?? 0;
  const axis = axisOf(control);
  if (!axis) return 0;
  return Math.max(0, Math.min(1, ((pad.axes[axis.index] ?? axis.from) - axis.from) / (axis.to - axis.from)));
}

/** Tous les appareils branchés : la manette, et ceux qu'une commande nomme. */
export class Pads {
  /** La manette : la dernière touchée qui n'est ni un volant, ni réglée comme tel. */
  main: PadLike | null = null;
  all: readonly PadLike[] = [];
  private readonly named = new Map<string, PadLike>();
  /** Les axes qui ont déjà bougé : avant, un navigateur dit 0 d'une pédale qui est à un bout, et la voiture partirait à mi-gaz. */
  private readonly awake = new Map<string, boolean[]>();

  /** À chaque image. `wheels` : les appareils que nomment les commandes du volant ; `last` : la dernière manette branchée. */
  update(list: readonly (PadLike | null)[], wheels: ReadonlySet<string>, last: number | null): void {
    this.named.clear();
    this.all = list.filter((p) => p !== null);
    let main: PadLike | null = null;
    for (const p of this.all) {
      const key = deviceKey(p.id);
      this.named.set(key, p);
      let woken = this.awake.get(key);
      if (!woken) this.awake.set(key, (woken = []));
      for (let i = 0; i < p.axes.length; i++) woken[i] ||= p.axes[i] !== 0;
      if (wheels.has(key) || isWheel(p)) continue;
      if (!main || p.index === last || (main.index !== last && main.mapping !== 'standard' && p.mapping === 'standard')) main = p;
    }
    this.main = main;
  }

  /** Cet appareil est-il branché ? */
  has(key: string): boolean {
    return this.named.has(key);
  }

  /** Une commande (0 à 1) ; rien si son appareil n'est pas là. */
  read(source: string): number {
    const [device, control] = partsOf(source), pad = device === null ? this.main : this.named.get(device);
    if (!pad) return 0;
    const axis = axisOf(control);
    if (axis && axis.from !== 0 && !this.awake.get(deviceKey(pad.id))?.[axis.index]) return 0;
    return valueOf(pad, control);
  }
  /** La plus tenue des commandes d'une fonction. */
  strongest(sources: readonly string[]): number {
    let most = 0;
    for (const s of sources) most = Math.max(most, this.read(s));
    return most;
  }
}

/** Ce qui va par deux, de part et d'autre d'un milieu : tourner, se pencher, regarder. */
const PAIRED = /^(left|right|lean|look)/;
export interface Catching {
  /** L'axe part de son milieu : un stick agité ne doit pas passer pour une pédale, la voiture tournerait toute seule. */
  centred: boolean;
  /** Une manette standard : ses gâchettes sont des boutons, et ses axes disent vrai dès le début. */
  standard: boolean;
  /** De combien l'axe doit bouger. Un volant fait deux tours et demi : on ne demande pas d'aller au bout. */
  reach: number;
}
export const catchingOf = (command: Command, standard: boolean, wheel = false): Catching => ({ centred: standard || PAIRED.test(command), standard, reach: wheel && PAIRED.test(command) ? 0.2 : 0.6 });

/** Ce que le joueur vient d'actionner sur un appareil : un bouton, ou un axe poussé puis tenu, avec son repos. */
export class PadCatcher {
  private readonly rest: number[];
  private readonly low: number[];
  private readonly high: number[];
  private readonly last: number[];
  private readonly still: number[];
  /** Le côté où un axe muet a sauté d'un coup : le vrai repos d'une pédale, ou une croix. */
  private readonly jumped: number[];
  /** Un bouton déjà tenu en entrant ne compte qu'une fois relâché. */
  private readonly free: boolean[];

  constructor(pad: PadState, private readonly how: Catching = { centred: false, standard: false, reach: 0.6 }) {
    this.rest = [...pad.axes];
    this.low = [...pad.axes];
    this.high = [...pad.axes];
    this.last = [...pad.axes];
    this.still = pad.axes.map(() => 0);
    this.jumped = pad.axes.map(() => 0);
    this.free = pad.buttons.map((b) => b.value < 0.3);
  }

  /** À chaque image, `dt` secondes après la précédente ; nul tant que rien n'est sûr. `skip` écarte ce qui sert déjà à autre chose. */
  poll(pad: PadState, dt: number, skip: (control: string) => boolean = () => false): string | null {
    const { centred, standard, reach } = this.how;
    for (let i = 0; i < pad.buttons.length; i++) {
      const { value } = pad.buttons[i];
      if (value < 0.3) this.free[i] = true;
      else if (value > 0.6 && this.free[i] && !skip(`b${i}`)) return `b${i}`;
    }
    for (let i = 0; i < this.rest.length; i++) {
      const v = pad.axes[i] ?? 0, before = this.last[i];
      this.still[i] = Math.abs(v - before) < 0.03 ? this.still[i] + dt : 0;
      this.last[i] = v;
      // Un axe dont le navigateur ne savait rien (0) dit soudain ±1 : au premier signe de l'appareil, toutes les pédales font ce saut, sans qu'on y ait touché.
      if (!standard && before === 0 && this.rest[i] === 0 && this.low[i] === 0 && this.high[i] === 0 && Math.abs(v) > 0.9) {
        this.jumped[i] = Math.sign(v);
        this.rest[i] = this.low[i] = this.high[i] = v;
        continue;
      }
      // Revenu au milieu et resté là, ce n'était pas une pédale : une croix, ou un stick poussé d'un coup.
      if (this.jumped[i] !== 0 && Math.abs(v) < 0.1 && this.still[i] > 0.12) {
        const control = `a${i}:0:${this.jumped[i]}`;
        this.jumped[i] = 0;
        if (!skip(control)) return control;
      }
      this.low[i] = Math.min(this.low[i], v);
      this.high[i] = Math.max(this.high[i], v);
      if (Math.abs(v - this.rest[i]) < reach || Math.abs(v) < 0.8 * reach || this.still[i] < 0.12) continue;
      const to = Math.sign(v), far = to > 0 ? this.low[i] : this.high[i];
      const control = `a${i}:${!centred && Math.abs(far) > 0.6 && Math.sign(far) !== to ? -to : 0}:${to}`;
      if (!skip(control)) return control;
    }
    return null;
  }
}
