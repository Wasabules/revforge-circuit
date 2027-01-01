// Quelle touche, quel bouton fait quoi : des données et des fonctions pures, sans page ni manette. `input.ts` les lit à chaque image, le volet des
// commandes les montre et les change. Une touche se retient par sa place sur le clavier (`KeyboardEvent.code`) ; une commande de manette, par son bouton
// (« b7 ») ou par un axe, de son repos à son bout (« a0:0:-1 », ou « a5:-1:1 » pour une pédale de volant).

/** Ce qui se tient ou se dose. */
export const HELD = ['throttle', 'brake', 'left', 'right', 'handbrake', 'leanBack', 'leanForward', 'lookLeft', 'lookRight', 'lookUp', 'lookDown'] as const;
/** Ce qui se presse. */
export const ACTIONS = ['shiftUp', 'shiftDown', 'reverse', 'gearbox', 'mode', 'auto', 'camera', 'cameraBack', 'display', 'physics', 'lights', 'ghost', 'slow', 'rescue', 'restart', 'crank', 'mute', 'pause'] as const;
export type Held = (typeof HELD)[number];
export type Action = (typeof ACTIONS)[number];
export type Command = Held | Action;
export const COMMANDS: readonly Command[] = [...HELD, ...ACTIONS];

export type Device = 'keys' | 'pad';
/** Ce que chaque commande a comme touches, ou comme boutons : deux au plus. */
export type Table = Readonly<Partial<Record<Command, readonly string[]>>>;
export const SLOTS = 2;

const STICKS: Table = {
  left: ['a0:0:-1'], right: ['a0:0:1'], leanBack: ['a1:0:1'], leanForward: ['a1:0:-1'],
  lookLeft: ['a2:0:-1'], lookRight: ['a2:0:1'], lookUp: ['a3:0:-1'], lookDown: ['a3:0:1'], throttle: ['b7'], brake: ['b6'],
};

/**
 * Les commandes d'office, et celles d'autres jeux pour qui en a l'habitude : celles de leurs réglages d'usine, sur les fonctions que ce jeu a aussi. Ce qu'ils
 * n'ont pas garde une touche d'ici, sur une place qu'ils laissent libre. « Rembobiner » y devient le retour sur la piste.
 */
export const PRESETS = ['revforge', 'forza', 'beamng', 'granturismo'] as const;
export type PresetId = (typeof PRESETS)[number];
export const TABLES: Readonly<Record<PresetId, Readonly<Record<Device, Table>>>> = {
  revforge: {
    keys: {
      throttle: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], handbrake: ['Space'], leanBack: ['ShiftLeft', 'ShiftRight'], leanForward: ['KeyZ', 'IntlBackslash'],
      shiftUp: ['KeyE'], shiftDown: ['KeyQ'], reverse: ['KeyX'], gearbox: ['KeyG'], mode: ['KeyM'], auto: ['KeyY'], camera: ['KeyC'], cameraBack: ['KeyV'], display: ['KeyH'], physics: ['KeyF'], lights: ['KeyL'], ghost: ['KeyB'],
      slow: ['KeyT'], rescue: ['KeyR'], restart: ['Backspace'], crank: ['KeyI'], mute: ['KeyN'], pause: ['KeyP'],
    },
    pad: {
      ...STICKS, handbrake: ['b0'], shiftUp: ['b5'], shiftDown: ['b4'], reverse: ['b1'], camera: ['b3'], rescue: ['b2'], pause: ['b9'], restart: ['b8'], lights: ['b12'], slow: ['b13'], mode: ['b14'], physics: ['b15'],
    },
  },
  // Forza Horizon 5 : WASD, E et Q pour les rapports, Tab la caméra, R rembobiner, les flèches pour regarder ; à la manette, A frein à main, B et X les rapports,
  // Y rembobiner, RB la caméra.
  forza: {
    keys: {
      throttle: ['KeyW'], brake: ['KeyS'], left: ['KeyA'], right: ['KeyD'], handbrake: ['Space'], leanBack: ['ShiftLeft', 'ShiftRight'], leanForward: ['KeyZ', 'IntlBackslash'],
      lookLeft: ['ArrowLeft'], lookRight: ['ArrowRight'], lookUp: ['ArrowUp'], lookDown: ['ArrowDown'],
      shiftUp: ['KeyE'], shiftDown: ['KeyQ'], reverse: ['KeyX'], gearbox: ['KeyG'], mode: ['KeyM'], auto: ['KeyY'], camera: ['Tab'], cameraBack: ['KeyV'], display: ['KeyH'], physics: ['KeyF'], lights: ['KeyL'], ghost: ['KeyB'],
      slow: ['KeyT'], rescue: ['KeyR'], restart: ['Backspace'], crank: ['KeyI'], mute: ['KeyN'], pause: ['KeyP'],
    },
    pad: {
      ...STICKS, handbrake: ['b0'], shiftUp: ['b1'], shiftDown: ['b2'], rescue: ['b3'], camera: ['b5'], reverse: ['b4'], pause: ['b9'], restart: ['b8'], lights: ['b12'], slow: ['b13'], mode: ['b14'], physics: ['b15'],
    },
  },
  // BeamNG.drive : les flèches, X et Z pour les rapports, Q le mode de boîte, V le démarreur, N les phares, le pavé numérique pour regarder, Inser. la remise en
  // place, R recommencer, J la pause. Il ne publie pas de commandes d'office pour une manette : on garde les nôtres.
  beamng: {
    keys: {
      throttle: ['ArrowUp'], brake: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], handbrake: ['Space'], leanBack: ['ShiftLeft', 'KeyS'], leanForward: ['KeyW'],
      lookLeft: ['Numpad4'], lookRight: ['Numpad6'], lookUp: ['Numpad8'], lookDown: ['Numpad2'],
      shiftUp: ['KeyX'], shiftDown: ['KeyZ'], reverse: ['KeyE'], gearbox: ['KeyQ'], mode: ['KeyM'], auto: ['KeyY'], camera: ['KeyC'], cameraBack: ['KeyB'], display: ['KeyU'], physics: ['KeyF'], lights: ['KeyN'], ghost: ['KeyG'],
      slow: ['KeyT'], rescue: ['Insert'], restart: ['KeyR'], crank: ['KeyV'], mute: ['KeyK'], pause: ['KeyJ', 'KeyP'],
    },
    pad: {},
  },
  // Gran Turismo 7 : il ne se joue pas au clavier, on garde le nôtre. Croix et carré pour les rapports, rond le frein à main, triangle la marche arrière, R1 la vue, L3 les phares.
  granturismo: {
    keys: {},
    pad: {
      ...STICKS, handbrake: ['b1'], shiftUp: ['b0'], shiftDown: ['b2'], reverse: ['b3'], camera: ['b5'], rescue: ['b4'], lights: ['b10'], pause: ['b9'], restart: ['b8'], display: ['b12'], slow: ['b13'], mode: ['b14'], physics: ['b15'],
    },
  },
};

/** Ce qui est gardé d'une visite à l'autre : le jeu de commandes choisi, et ce qu'on a changé à chacun ; en essayer un autre ne fait rien perdre. */
export interface Bindings { preset: PresetId; changes: Readonly<Partial<Record<PresetId, Readonly<Record<Device, Table>>>>> }
export const DEFAULT_BINDINGS: Bindings = { preset: 'revforge', changes: {} };

const NONE: Readonly<Record<Device, Table>> = { keys: {}, pad: {} };
const baseOf = (preset: PresetId, device: Device): Table => {
  const t = TABLES[preset][device];
  return Object.keys(t).length ? t : TABLES.revforge[device];
};
const changesOf = (b: Bindings): Readonly<Record<Device, Table>> => b.changes[b.preset] ?? NONE;
/** Les touches d'une commande, ou ses boutons. */
export const sourcesOf = (b: Bindings, device: Device, command: Command): readonly string[] => changesOf(b)[device][command] ?? baseOf(b.preset, device)[command] ?? [];
/** Combien de commandes on y a changées. */
export const changed = (b: Bindings): number => Object.keys(changesOf(b).keys).length + Object.keys(changesOf(b).pad).length;
/** Les commandes du jeu choisi, telles qu'au premier jour. */
export const reset = (b: Bindings): Bindings => ({ ...b, changes: { ...b.changes, [b.preset]: undefined } });

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Change les touches d'une commande ; revenue à celles d'origine, elle n'est plus un changement. */
function put(b: Bindings, device: Device, command: Command, sources: readonly string[]): Bindings {
  const now = changesOf(b), table: Partial<Record<Command, readonly string[]>> = { ...now[device] };
  if (same(sources, baseOf(b.preset, device)[command] ?? [])) delete table[command];
  else table[command] = sources;
  return { ...b, changes: { ...b.changes, [b.preset]: { ...now, [device]: table } } };
}

/** Deux commandes qui se gênent : la même touche, le même bouton, ou le même axe du même côté (une pédale le prend en entier). */
function clash(a: string, b: string): boolean {
  if (a === b) return true;
  const p = axisOf(a), q = axisOf(b);
  return p !== null && q !== null && p.index === q.index && (p.to === q.to || p.from !== 0 || q.from !== 0);
}

/**
 * Donne `source` à une commande, à la place `slot`. Une touche ne fait qu'une chose : celle qui l'avait la perd, et on dit laquelle. Échap n'est jamais pris :
 * il ouvre toujours la pause, d'où l'on revient ici.
 */
export function bind(b: Bindings, device: Device, command: Command, slot: number, source: string): { bindings: Bindings; from: Command | null } {
  let from: Command | null = null, next = b;
  for (const other of COMMANDS) {
    const had = sourcesOf(next, device, other);
    if (other === command || !had.some((s) => clash(s, source))) continue;
    next = put(next, device, other, had.filter((s) => !clash(s, source)));
    from = other;
  }
  const mine = [...sourcesOf(next, device, command)], at = Math.min(slot, mine.length, SLOTS - 1);
  mine[at] = source;
  return { bindings: put(next, device, command, mine.filter((s, i) => i === at || !clash(s, source))), from };
}
/** Retire une touche à une commande. */
export const unbind = (b: Bindings, device: Device, command: Command, slot: number): Bindings => put(b, device, command, sourcesOf(b, device, command).filter((_, i) => i !== slot));

export interface Axis { index: number; from: number; to: number }
export function axisOf(source: string): Axis | null {
  const m = /^a(\d{1,2}):(-1|0|1):(-1|1)$/.exec(source);
  return m && m[2] !== m[3] ? { index: Number(m[1]), from: Number(m[2]), to: Number(m[3]) } : null;
}
export const buttonOf = (source: string): number | null => {
  const m = /^b(\d{1,2})$/.exec(source);
  return m ? Number(m[1]) : null;
};

/** Ce qu'on lit d'une manette. */
export interface PadState { readonly axes: readonly number[]; readonly buttons: readonly { readonly value: number }[] }
/** Ce que donne une commande de manette (0 à 1). */
export function valueOf(pad: PadState, source: string): number {
  const button = buttonOf(source);
  if (button !== null) return pad.buttons[button]?.value ?? 0;
  const axis = axisOf(source);
  if (!axis) return 0;
  return Math.max(0, Math.min(1, ((pad.axes[axis.index] ?? axis.from) - axis.from) / (axis.to - axis.from)));
}
/** La plus tenue des commandes d'une fonction. */
export const strongest = (pad: PadState, sources: readonly string[]): number => sources.reduce((most, s) => Math.max(most, valueOf(pad, s)), 0);

/** Ce qui va par deux, de part et d'autre d'un milieu : tourner, se pencher, regarder. */
const PAIRED = /^(left|right|lean|look)/;
/** L'axe de cette commande part-il de son milieu ? Une pédale de volant, elle, va d'un bout à l'autre ; une manette standard n'en a pas. */
export const isCentred = (command: Command, standard: boolean): boolean => standard || PAIRED.test(command);

/**
 * Ce que le joueur vient d'actionner sur sa manette : un bouton, ou un axe poussé puis tenu. Une pédale au repos peut dire 0 tant qu'on n'y a pas touché : c'est
 * l'autre bout, vu en chemin, qui la trahit. Sur un axe `centred`, un stick agité ne doit pas passer pour elle : la voiture tournerait toute seule.
 */
export class PadCatcher {
  private readonly rest: readonly number[];
  private readonly low: number[];
  private readonly high: number[];
  private readonly last: number[];
  private readonly still: number[];
  /** Un bouton déjà tenu en entrant ne compte qu'une fois relâché. */
  private readonly free: boolean[];

  constructor(pad: PadState, private readonly centred = false) {
    this.rest = [...pad.axes];
    this.low = [...pad.axes];
    this.high = [...pad.axes];
    this.last = [...pad.axes];
    this.still = pad.axes.map(() => 0);
    this.free = pad.buttons.map((b) => b.value < 0.3);
  }

  /** À chaque image, `dt` secondes après la précédente ; nul tant que rien n'est sûr. */
  poll(pad: PadState, dt: number): string | null {
    for (let i = 0; i < pad.buttons.length; i++) {
      const { value } = pad.buttons[i];
      if (value < 0.3) this.free[i] = true;
      else if (value > 0.6 && this.free[i]) return `b${i}`;
    }
    for (let i = 0; i < this.rest.length; i++) {
      const v = pad.axes[i] ?? 0;
      this.low[i] = Math.min(this.low[i], v);
      this.high[i] = Math.max(this.high[i], v);
      this.still[i] = Math.abs(v - this.last[i]) < 0.03 ? this.still[i] + dt : 0;
      this.last[i] = v;
      if (Math.abs(v - this.rest[i]) < 0.6 || Math.abs(v) < 0.5 || this.still[i] < 0.12) continue;
      const to = Math.sign(v), far = to > 0 ? this.low[i] : this.high[i];
      return `a${i}:${!this.centred && Math.abs(far) > 0.6 && Math.sign(far) !== to ? -to : 0}:${to}`;
    }
    return null;
  }
}

type Loose = Record<string, unknown>;
const loose = (v: unknown): Loose => (typeof v === 'object' && v !== null ? (v as Loose) : {});
/** Ce qu'un stockage d'une autre version, ou abîmé, a pu laisser : on ne garde que ce qui se comprend. */
export function readBindings(kept: unknown): Bindings {
  const k = loose(kept), all = loose(k.changes);
  const table = (from: Loose, device: Device): Table => {
    const good = (s: unknown): s is string => typeof s === 'string' && (device === 'pad' ? buttonOf(s) !== null || axisOf(s) !== null : /^[A-Za-z][A-Za-z0-9]{1,23}$/.test(s) && s !== 'Escape');
    return Object.fromEntries(COMMANDS.filter((c) => Array.isArray(from[c])).map((c) => [c, (from[c] as unknown[]).filter(good).slice(0, SLOTS)]));
  };
  return {
    preset: PRESETS.find((p) => p === k.preset) ?? DEFAULT_BINDINGS.preset,
    changes: Object.fromEntries(PRESETS.filter((p) => p in all).map((p) => [p, { keys: table(loose(loose(all[p]).keys), 'keys'), pad: table(loose(loose(all[p]).pad), 'pad') }])),
  };
}
