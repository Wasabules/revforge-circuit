// Les commandes : les dispositions toutes faites, ce qu'on y change, ce qu'on garde, et ce qu'on saisit d'une manette.
import { expect, test } from 'vitest';
import { ACTIONS, COMMANDS, DEFAULT_BINDINGS, PRESETS, TABLES, bind, changed, readBindings, reset, sourcesOf, unbind, type Bindings, type Device, type PresetId } from '../src/game/bindings.ts';
import { PadCatcher, catchingOf, valueOf } from '../src/game/pads.ts';
import { TEXTS } from '../src/game/ui/i18n.ts';
import { SHEET, padName } from '../src/game/ui/keys.ts';

const of = (preset: PresetId): Bindings => ({ ...DEFAULT_BINDINGS, preset });
const pad = (axes: number[], pressed: number[] = []) => ({ axes, buttons: Array.from({ length: 17 }, (_, i) => ({ value: pressed.includes(i) ? 1 : 0 })) });

test('chaque disposition donne une touche à tout, et une touche n’y fait qu’une chose', () => {
  for (const p of PRESETS) for (const device of ['keys', 'pad'] as const) {
    const all = COMMANDS.flatMap((c) => sourcesOf(of(p), device, c));
    expect(new Set(all).size, `${p} ${device}`).toBe(all.length);
    expect(all).not.toContain('Escape');
    // Relue d'un stockage, elle est la même : ses touches et ses boutons ont la forme qu'on y accepte.
    const table = TABLES[p][device];
    expect(readBindings({ preset: p, changes: { [p]: { [device]: table } } }).changes[p]![device]).toEqual(table);
  }
  for (const p of PRESETS) for (const c of COMMANDS) if (!c.startsWith('look')) expect(sourcesOf(of(p), 'keys', c).length, `${p} ${c}`).toBeGreaterThan(0);
  for (const p of PRESETS) for (const c of ['throttle', 'brake', 'left', 'right', 'handbrake', 'shiftUp', 'shiftDown', 'reverse', 'camera', 'rescue', 'pause'] as const) expect(sourcesOf(of(p), 'pad', c).length, `${p} ${c}`).toBeGreaterThan(0);
});

test('les dispositions d’autres jeux gardent leurs touches connues', () => {
  const key = (p: PresetId, d: Device, c: (typeof COMMANDS)[number]) => sourcesOf(of(p), d, c)[0];
  expect(['throttle', 'handbrake', 'shiftUp', 'shiftDown', 'camera', 'rescue'].map((c) => key('forza', 'keys', c as 'camera'))).toEqual(['KeyW', 'Space', 'KeyE', 'KeyQ', 'Tab', 'KeyR']);
  expect(['handbrake', 'shiftUp', 'shiftDown', 'rescue', 'camera'].map((c) => key('forza', 'pad', c as 'camera'))).toEqual(['b0', 'b1', 'b2', 'b3', 'b5']);
  expect(['throttle', 'handbrake', 'shiftUp', 'shiftDown', 'gearbox', 'crank', 'camera', 'lights', 'rescue', 'restart', 'pause'].map((c) => key('beamng', 'keys', c as 'camera'))).toEqual(['ArrowUp', 'Space', 'KeyX', 'KeyZ', 'KeyQ', 'KeyV', 'KeyC', 'KeyN', 'Insert', 'KeyR', 'KeyJ']);
  expect(['shiftUp', 'handbrake', 'shiftDown', 'reverse', 'camera', 'lights'].map((c) => key('granturismo', 'pad', c as 'camera'))).toEqual(['b0', 'b1', 'b2', 'b3', 'b5', 'b10']);
  // Sans commandes d'office connues, on garde les nôtres.
  expect(sourcesOf(of('beamng'), 'pad', 'shiftUp')).toEqual(['b5']);
  expect(sourcesOf(of('granturismo'), 'keys', 'camera')).toEqual(['KeyC']);
});

test('une touche prise à une commande la quitte, et l’on sait laquelle', () => {
  const { bindings: b, from } = bind(DEFAULT_BINDINGS, 'keys', 'camera', 0, 'KeyE');
  expect(from).toBe('shiftUp');
  expect(sourcesOf(b, 'keys', 'camera')).toEqual(['KeyE']);
  expect(sourcesOf(b, 'keys', 'shiftUp')).toEqual([]);
  expect(changed(b)).toBe(2);
  expect(changed(DEFAULT_BINDINGS)).toBe(0);
  // Une seconde touche s'ajoute, jamais une troisième ; la même deux fois n'en fait qu'une.
  expect(sourcesOf(bind(b, 'keys', 'camera', 1, 'F2').bindings, 'keys', 'camera')).toEqual(['KeyE', 'F2']);
  expect(sourcesOf(bind(DEFAULT_BINDINGS, 'keys', 'throttle', 5, 'F2').bindings, 'keys', 'throttle')).toEqual(['ArrowUp', 'F2']);
  expect(sourcesOf(bind(DEFAULT_BINDINGS, 'keys', 'throttle', 0, 'KeyW').bindings, 'keys', 'throttle')).toEqual(['KeyW']);
  expect(bind(DEFAULT_BINDINGS, 'keys', 'throttle', 1, 'KeyW')).toEqual({ bindings: { ...DEFAULT_BINDINGS, changes: { revforge: { keys: {}, pad: {} } } }, from: null });
});

test('revenir à la touche d’origine n’est plus un changement, et chaque disposition garde les siens', () => {
  let b = unbind(DEFAULT_BINDINGS, 'keys', 'throttle', 1);
  expect(sourcesOf(b, 'keys', 'throttle')).toEqual(['ArrowUp']);
  expect(changed(bind(b, 'keys', 'throttle', 1, 'KeyW').bindings)).toBe(0);
  b = { ...b, preset: 'forza' };
  expect(changed(b)).toBe(0);
  b = bind(b, 'pad', 'camera', 0, 'b16').bindings;
  expect(changed(b)).toBe(1);
  expect(changed(reset(b))).toBe(0);
  expect(changed({ ...reset(b), preset: 'revforge' })).toBe(1);
  // Gardé puis relu, tout y est.
  expect(readBindings(JSON.parse(JSON.stringify(b)))).toEqual(b);
});

test('un stockage abîmé ne casse rien', () => {
  for (const kept of [undefined, null, 3, 'x', [], { preset: 'autre' }, { changes: 4 }, { changes: { forza: 1 } }]) expect(sourcesOf(readBindings(kept), 'keys', 'throttle')).toEqual(['ArrowUp', 'KeyW']);
  const b = readBindings({ preset: 'revforge', changes: { revforge: { keys: { camera: ['Escape', '<b>', 4, 'KeyO', 'F1', 'F2'], rien: ['KeyA'] }, pad: { camera: ['b400', 'a0:0:0', 'a0:0:1'] } } } });
  expect(b.changes.revforge).toEqual({ keys: { camera: ['KeyO', 'F1'] }, pad: { camera: ['a0:0:1'] } });
});

test('le stick et les gâchettes d’office rendent ce qu’ils donnaient', () => {
  const at = (c: 'left' | 'right' | 'throttle', p: ReturnType<typeof pad>) => valueOf(p, sourcesOf(DEFAULT_BINDINGS, 'pad', c)[0]);
  for (const x of [-1, -0.37, 0, 0.02, 0.8, 1]) expect(at('left', pad([x])) - at('right', pad([x]))).toBeCloseTo(-x, 12);
  expect(at('throttle', pad([0, 0], [7]))).toBe(1);
  // Une pédale de volant, de −1 à 1 ; un axe qui manque ne fait rien.
  expect([-1, 0, 1].map((v) => valueOf(pad([0, 0, v]), 'a2:-1:1'))).toEqual([0, 0.5, 1]);
  expect(valueOf(pad([]), 'a5:-1:1')).toBe(0);
});

test('on saisit un bouton, un stick ou une pédale, et rien d’autre', () => {
  const play = (frames: ReturnType<typeof pad>[], centred = false): string | null => {
    const c = new PadCatcher(frames[0], { ...catchingOf('throttle', false), centred });
    for (const f of frames.slice(1)) {
      const s = c.poll(f, 1 / 60);
      if (s) return s;
    }
    return null;
  };
  const hold = (v: number, n = 12) => Array.from({ length: n }, () => pad([0.03, v]));
  expect(play([pad([0, 0]), pad([0, 0], [4])])).toBe('b4');
  // Le bouton qui a ouvert l'attente ne compte qu'une fois relâché.
  expect(play([pad([0], [0]), pad([0], [0]), pad([0], [0])])).toBeNull();
  expect(play([pad([0], [0]), pad([0]), pad([0], [0])])).toBe('b0');
  // Un stick qui tremble ou qu'on effleure : rien ; poussé et tenu : son sens.
  expect(play([...hold(0), ...hold(0.3), ...hold(-0.2)])).toBeNull();
  expect(play([...hold(0), ...hold(-0.5, 2), ...hold(-0.95)])).toBe('a1:0:-1');
  // D'un seul coup, ce peut être une pédale qui dit enfin où elle est : on attend de voir s'il revient au milieu.
  expect(play([...hold(0), ...hold(-0.95)])).toBeNull();
  expect(play([...hold(0), ...hold(-0.95), ...hold(0)])).toBe('a1:0:-1');
  // Une pédale au repos à −1, ou qui dit 0 tant qu'on n'y a pas touché.
  expect(play([...hold(-1), ...hold(1)])).toBe('a1:-1:1');
  expect(play([...hold(0), ...hold(-0.98, 2), ...hold(1)])).toBe('a1:-1:1');
  // Un stick agité, pour tourner ou sur une manette standard, part toujours de son milieu.
  expect(play([...hold(0), ...hold(-1, 3), ...hold(1)], true)).toBe('a1:0:1');
  expect([catchingOf('left', false).centred, catchingOf('throttle', false).centred, catchingOf('throttle', true).centred]).toEqual([true, false, true]);
  // Une pédale et un stick sur le même axe se gênent ; les deux sens d'un stick, non.
  const wheel = bind(DEFAULT_BINDINGS, 'pad', 'throttle', 0, 'a2:-1:1').bindings;
  expect([sourcesOf(wheel, 'pad', 'lookLeft'), sourcesOf(wheel, 'pad', 'lookRight'), sourcesOf(wheel, 'pad', 'lookUp')]).toEqual([[], [], ['a3:0:-1']]);
  expect(sourcesOf(bind(DEFAULT_BINDINGS, 'pad', 'throttle', 0, 'a3:0:-1').bindings, 'pad', 'lookDown')).toEqual(['a3:0:1']);
});

test('le volet montre chaque commande une fois, avec son nom et celui de ses boutons', () => {
  expect(SHEET.flatMap(([, c]) => c).sort()).toEqual([...COMMANDS].sort());
  for (const c of COMMANDS) expect(TEXTS.en).toHaveProperty([`key.${c}`]);
  for (const p of PRESETS) for (const k of [`controls.${p}`, `controls.${p}.note`]) expect(TEXTS.en).toHaveProperty([k]);
  expect(ACTIONS).toContain('pause');
  const xbox = { name: 'Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)', standard: true }, sony = { name: '054c-0ce6-DualSense Wireless Controller', standard: true };
  expect(['b0', 'b5', 'a0:0:-1'].map((s) => padName(s, xbox))).toEqual(['A', 'RB', 'L ←']);
  expect(['b0', 'b5', 'a3:0:1'].map((s) => padName(s, sony))).toEqual(['✕', 'R1', 'R ↓']);
  expect(['b0', 'a2:-1:1'].map((s) => padName(s, { name: 'Volant', standard: false }))).toEqual(['Button 1', 'Axis 3 +']);
});
