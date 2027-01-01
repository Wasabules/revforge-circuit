// Quelle touche, quel bouton fait quoi : des données et des fonctions pures, sans page ni manette. `input.ts` les lit à chaque image, le volet des
// commandes les montre et les change. Une touche se retient par sa place sur le clavier (`KeyboardEvent.code`) ; une commande de manette, par son bouton
// (« b7 ») ou par un axe, de son repos à son bout (« a0:0:-1 », ou « a5:-1:1 » pour une pédale). Un volant, son pédalier et son levier peuvent être trois
// appareils : là, l'appareil est nommé d'abord (« 046d-c24f/b7 »), et plusieurs servent à la fois. Ce qui les lit est dans pads.ts.

/** Ce qui se tient ou se dose. */
export const HELD = ['throttle', 'brake', 'left', 'right', 'handbrake', 'leanBack', 'leanForward', 'lookLeft', 'lookRight', 'lookUp', 'lookDown', 'clutch', 'gear1', 'gear2', 'gear3', 'gear4', 'gear5', 'gear6', 'gear7', 'gear8', 'gearR', 'gearN'] as const;
/** Les places d'un levier à grille en H : tenu, on y est ; aucune tenue, c'est le point mort. Au clavier, une touche y met le levier, et `gearN` l'en sort. */
export const GEARS = ['gear1', 'gear2', 'gear3', 'gear4', 'gear5', 'gear6', 'gear7', 'gear8', 'gearR'] as const;
export const gearOf = (c: (typeof GEARS)[number]): number => (c === 'gearR' ? -1 : Number(c.slice(4)));
/** Ce qui se presse. */
export const ACTIONS = ['shiftUp', 'shiftDown', 'reverse', 'gearbox', 'mode', 'auto', 'camera', 'cameraBack', 'display', 'physics', 'lights', 'ghost', 'slow', 'rescue', 'restart', 'crank', 'mute', 'pause'] as const;
export type Held = (typeof HELD)[number];
export type Action = (typeof ACTIONS)[number];
export type Command = Held | Action;
export const COMMANDS: readonly Command[] = [...HELD, ...ACTIONS];

export type Device = 'keys' | 'pad' | 'wheel';
/** Ce que chaque commande a comme touches, ou comme boutons : deux au plus. */
export type Table = Readonly<Partial<Record<Command, readonly string[]>>>;
export const SLOTS = 2;

/** Droit au rapport : sa touche, 9 la marche arrière, 0 le point mort. Aucun des jeux d'ici n'en fait autre chose. */
const LEVER: Table = { gear1: ['Digit1'], gear2: ['Digit2'], gear3: ['Digit3'], gear4: ['Digit4'], gear5: ['Digit5'], gear6: ['Digit6'], gear7: ['Digit7'], gear8: ['Digit8'], gearR: ['Digit9'], gearN: ['Digit0'] };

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
export const TABLES: Readonly<Record<PresetId, Readonly<Record<'keys' | 'pad', Table>>>> = {
  revforge: {
    keys: {
      ...LEVER,
      throttle: ['ArrowUp', 'KeyW'], brake: ['ArrowDown', 'KeyS'], left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], handbrake: ['Space'], leanBack: ['ShiftLeft', 'ShiftRight'], leanForward: ['KeyZ', 'IntlBackslash'],
      shiftUp: ['KeyE'], shiftDown: ['KeyQ'], reverse: ['KeyX'], gearbox: ['KeyG'], mode: ['KeyM'], auto: ['KeyY'], camera: ['KeyC'], cameraBack: ['KeyV'], display: ['KeyH'], physics: ['KeyF'], lights: ['KeyL'], ghost: ['KeyB'],
      slow: ['KeyT'], rescue: ['KeyR'], restart: ['Backspace'], crank: ['KeyI'], mute: ['KeyN'], pause: ['KeyP'], clutch: ['Tab'],
    },
    pad: {
      ...STICKS, handbrake: ['b0'], shiftUp: ['b5'], shiftDown: ['b4'], reverse: ['b1'], camera: ['b3'], rescue: ['b2'], pause: ['b9'], restart: ['b8'], lights: ['b12'], slow: ['b13'], mode: ['b14'], physics: ['b15'],
    },
  },
  // Forza Horizon 5 : WASD, E et Q pour les rapports, Maj l'embrayage, Tab la caméra, R rembobiner, les flèches pour regarder ; à la manette, A frein à main, B et X
  // les rapports, LB l'embrayage, Y rembobiner, RB la caméra.
  forza: {
    keys: {
      ...LEVER,
      throttle: ['KeyW'], brake: ['KeyS'], left: ['KeyA'], right: ['KeyD'], handbrake: ['Space'], clutch: ['ShiftLeft'], leanBack: ['KeyC', 'ShiftRight'], leanForward: ['KeyZ', 'IntlBackslash'],
      lookLeft: ['ArrowLeft'], lookRight: ['ArrowRight'], lookUp: ['ArrowUp'], lookDown: ['ArrowDown'],
      shiftUp: ['KeyE'], shiftDown: ['KeyQ'], reverse: ['KeyX'], gearbox: ['KeyG'], mode: ['KeyM'], auto: ['KeyY'], camera: ['Tab'], cameraBack: ['KeyV'], display: ['KeyH'], physics: ['KeyF'], lights: ['KeyL'], ghost: ['KeyB'],
      slow: ['KeyT'], rescue: ['KeyR'], restart: ['Backspace'], crank: ['KeyI'], mute: ['KeyN'], pause: ['KeyP'],
    },
    pad: {
      ...STICKS, handbrake: ['b0'], shiftUp: ['b1'], shiftDown: ['b2'], rescue: ['b3'], camera: ['b5'], clutch: ['b4'], reverse: ['b11'], pause: ['b9'], restart: ['b8'], lights: ['b12'], slow: ['b13'], mode: ['b14'], physics: ['b15'],
    },
  },
  // BeamNG.drive : les flèches, X et Z pour les rapports, Maj l'embrayage, Q le mode de boîte, V le démarreur, N les phares, le pavé numérique pour regarder, Inser. la remise en
  // place, R recommencer, J la pause. Il ne publie pas de commandes d'office pour une manette : on garde les nôtres.
  beamng: {
    keys: {
      ...LEVER,
      throttle: ['ArrowUp'], brake: ['ArrowDown'], left: ['ArrowLeft'], right: ['ArrowRight'], handbrake: ['Space'], clutch: ['ShiftLeft'], leanBack: ['KeyS'], leanForward: ['KeyW'],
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

/**
 * Ce qui est gardé d'une visite à l'autre : le jeu de commandes choisi, et ce qu'on a changé à chacun ; en essayer un autre ne fait rien perdre. Le volant est à
 * part : il n'a rien d'office, chaque modèle numérotant ses axes à sa façon. `degrees` est sa rotation de butée à butée ; `full`, s'il faut que cette course donne
 * toute celle du volant de la voiture, au lieu du même angle.
 */
export interface Bindings { preset: PresetId; changes: Readonly<Partial<Record<PresetId, Readonly<Record<'keys' | 'pad', Table>>>>>; wheel: Table; degrees: number; full: boolean }
export const DEGREES = [180, 240, 270, 360, 450, 540, 720, 900, 1080] as const;
export const DEFAULT_BINDINGS: Bindings = { preset: 'revforge', changes: {}, wheel: {}, degrees: 900, full: false };

const NONE: Readonly<Record<'keys' | 'pad', Table>> = { keys: {}, pad: {} };
const baseOf = (preset: PresetId, device: Device): Table => {
  if (device === 'wheel') return {};
  const t = TABLES[preset][device];
  return Object.keys(t).length ? t : TABLES.revforge[device];
};
const changesOf = (b: Bindings, device: Device): Table => (device === 'wheel' ? b.wheel : (b.changes[b.preset] ?? NONE)[device]);
/** Les touches d'une commande, ou ses boutons. */
export const sourcesOf = (b: Bindings, device: Device, command: Command): readonly string[] => changesOf(b, device)[command] ?? baseOf(b.preset, device)[command] ?? [];
/** Combien de commandes on a changées : au clavier et à la manette, ou au volant. */
export const changed = (b: Bindings, device: Device = 'keys'): number => (device === 'wheel' ? Object.keys(b.wheel).length : Object.keys(changesOf(b, 'keys')).length + Object.keys(changesOf(b, 'pad')).length);
/** Les commandes du jeu choisi, telles qu'au premier jour ; ou un volant à régler de nouveau. */
export const reset = (b: Bindings, device: Device = 'keys'): Bindings => (device === 'wheel' ? { ...b, wheel: {} } : { ...b, changes: { ...b.changes, [b.preset]: undefined } });

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** Change les touches d'une commande ; revenue à celles d'origine, elle n'est plus un changement. */
function put(b: Bindings, device: Device, command: Command, sources: readonly string[]): Bindings {
  const table: Partial<Record<Command, readonly string[]>> = { ...changesOf(b, device) };
  if (same(sources, baseOf(b.preset, device)[command] ?? [])) delete table[command];
  else table[command] = sources;
  return device === 'wheel' ? { ...b, wheel: table } : { ...b, changes: { ...b.changes, [b.preset]: { ...(b.changes[b.preset] ?? NONE), [device]: table } } };
}

/** L'appareil d'une commande, s'il est nommé, et son bouton ou son axe. */
export function partsOf(source: string): [device: string | null, control: string] {
  const at = source.indexOf('/');
  return at < 0 ? [null, source] : [source.slice(0, at), source.slice(at + 1)];
}

/** Deux commandes qui se gênent : la même touche, le même bouton, ou le même axe du même côté (une pédale le prend en entier). */
export function clash(a: string, b: string): boolean {
  if (a === b) return true;
  const [from, x] = partsOf(a), [with_, y] = partsOf(b), p = axisOf(x), q = axisOf(y);
  return from === with_ && p !== null && q !== null && p.index === q.index && (p.to === q.to || p.from !== 0 || q.from !== 0);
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
/** L'autre côté du même axe : qui tourne à gauche sait tourner à droite. */
export function opposite(source: string): string {
  const [device, control] = partsOf(source), a = axisOf(control);
  return a && a.from === 0 ? `${device === null ? '' : `${device}/`}a${a.index}:0:${-a.to}` : source;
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

type Loose = Record<string, unknown>;
const loose = (v: unknown): Loose => (typeof v === 'object' && v !== null ? (v as Loose) : {});
/** Ce qu'un stockage d'une autre version, ou abîmé, a pu laisser : on ne garde que ce qui se comprend. */
export function readBindings(kept: unknown): Bindings {
  const k = loose(kept), all = loose(k.changes);
  const table = (from: Loose, device: Device): Table => {
    const good = (s: unknown): s is string => {
      if (typeof s !== 'string' || s.length > 60) return false;
      if (device === 'keys') return /^[A-Za-z][A-Za-z0-9]{1,23}$/.test(s) && s !== 'Escape';
      const [name, control] = partsOf(s);
      return (buttonOf(control) !== null || axisOf(control) !== null) && (device === 'wheel' ? name !== null && /^[a-z0-9-]+$/.test(name) : name === null);
    };
    return Object.fromEntries(COMMANDS.filter((c) => Array.isArray(from[c])).map((c) => [c, (from[c] as unknown[]).filter(good).slice(0, SLOTS)]));
  };
  return {
    preset: PRESETS.find((p) => p === k.preset) ?? DEFAULT_BINDINGS.preset,
    changes: Object.fromEntries(PRESETS.filter((p) => p in all).map((p) => [p, { keys: table(loose(loose(all[p]).keys), 'keys'), pad: table(loose(loose(all[p]).pad), 'pad') }])),
    wheel: table(loose(k.wheel), 'wheel'),
    degrees: DEGREES.find((d) => d === k.degrees) ?? DEFAULT_BINDINGS.degrees,
    full: k.full === true,
  };
}
