// Un volant, son pédalier et son levier : trois appareils que le navigateur ne reconnaît pas, lus ensemble. Aucun vrai n'a servi ici : ce sont des appareils simulés,
// d'après ce qu'un navigateur en dit (des axes muets jusqu'au premier signe, des pédales au repos à un bout, des boutons sans nom).
import { expect, test } from 'vitest';
import { DEFAULT_BINDINGS, bind, opposite, readBindings, sourcesOf, type Bindings, type Command } from '../src/game/bindings.ts';
import { Controls } from '../src/game/input.ts';
import { PadCatcher, Pads, catchingOf, deviceKey, deviceName, isWheel, type PadLike } from '../src/game/pads.ts';
import { DEFAULT_SETTINGS, Simulation } from '../src/game/sim/simulation.ts';
import type { PlayerInput, PlayerSettings } from '../src/game/sim/protocol.ts';
import { STEP } from '../src/game/physics/world.ts';
import { bareMap, library } from './jeu-outils.ts';

type Fake = { id: string; index: number; mapping: string; axes: number[]; buttons: { value: number }[] };
const device = (id: string, index: number, axes: number[], buttons = 0, mapping = ''): Fake => ({ id, index, mapping, axes, buttons: Array.from({ length: buttons }, () => ({ value: 0 })) });
const WHEEL = 'G29 Driving Force Racing Wheel (Vendor: 046d Product: c24f)', PEDALS = 'Fanatec ClubSport Pedals (Vendor: 0eb7 Product: 1839)', LEVER = 'TH8A shifter (Vendor: 044f Product: b660)';
const rig = (): { wheel: Fake; pedals: Fake; lever: Fake } => ({ wheel: device(WHEEL, 0, [0], 12), pedals: device(PEDALS, 1, [1, 1, 1]), lever: device(LEVER, 2, [], 10) });
const wired = (over: Partial<Bindings> = {}): Bindings => {
  let b: Bindings = { ...DEFAULT_BINDINGS, ...over };
  const put = (c: Command, s: string): void => { b = bind(b, 'wheel', c, 0, s).bindings; };
  put('left', '046d-c24f/a0:0:-1');
  put('right', '046d-c24f/a0:0:1');
  put('shiftUp', '046d-c24f/b4');
  put('throttle', '0eb7-1839/a0:1:-1');
  put('brake', '0eb7-1839/a1:1:-1');
  put('clutch', '0eb7-1839/a2:1:-1');
  for (let g = 1; g <= 6; g++) put(`gear${g}` as Command, `044f-b660/b${g - 1}`);
  put('gearR', '044f-b660/b6');
  return b;
};

test('un appareil garde son nom court d’un navigateur à l’autre', () => {
  expect(deviceKey(WHEEL)).toBe('046d-c24f');
  expect(deviceKey('046d-c24f-G29 Driving Force Racing Wheel')).toBe('046d-c24f');
  expect(deviceKey('46d-c24f-G29')).toBe('046d-c24f');
  expect(deviceKey('Volant maison !')).toBe('volant-maison');
  expect([deviceName(WHEEL), deviceName('046d-c24f-G29 Driving Force Racing Wheel')]).toEqual(['G29 Driving Force Racing Wheel', 'G29 Driving Force Racing Wheel']);
  expect([WHEEL, PEDALS, LEVER].map((id) => isWheel(device(id, 0, [])))).toEqual([true, true, true]);
  expect(isWheel(device('Xbox 360 Controller (STANDARD GAMEPAD Vendor: 045e Product: 028e)', 0, [], 0, 'standard'))).toBe(false);
  expect(isWheel(device('USB Gamepad (Vendor: 0079 Product: 0011)', 0, []))).toBe(false);
});

test('plusieurs appareils servent ensemble, et aucun ne passe pour la manette', () => {
  const pads = new Pads(), { wheel, pedals, lever } = rig(), pad = device('USB Gamepad (Vendor: 0079 Product: 0011)', 3, [0, 0], 8);
  const all = (): PadLike[] => [wheel, pedals, lever, pad];
  pads.update(all(), new Set(), 0);
  expect(pads.main).toBe(pad);
  // Un pédalier au nom inconnu n'est plus une manette dès qu'une commande le nomme.
  const odd = device('Generic USB Joystick (Vendor: 1234 Product: 5678)', 4, [1]);
  pads.update([odd], new Set(), 4);
  expect(pads.main).toBe(odd);
  pads.update([odd], new Set(['1234-5678']), 4);
  expect(pads.main).toBeNull();
  // Une pédale dont le navigateur ne sait rien encore dit 0 : ce n'est pas un pied à mi-course.
  pedals.axes = [0, 0, 0];
  pads.update(all(), new Set(), 0);
  expect(pads.read('0eb7-1839/a0:1:-1')).toBe(0.5);
  const fresh = new Pads();
  fresh.update(all(), new Set(), 0);
  expect(fresh.read('0eb7-1839/a0:1:-1')).toBe(0);
  pedals.axes = [0.5, 1, 1];
  fresh.update(all(), new Set(), 0);
  expect(fresh.read('0eb7-1839/a0:1:-1')).toBe(0.25);
  expect(fresh.read('dead-beef/b0')).toBe(0);
});

/** Ce que rend l'attente d'un geste, image après image. */
const caught = (command: Command, frames: number[][]): string | null => {
  const at = (axes: number[]): PadLike => device('x', 0, axes);
  const c = new PadCatcher(at(frames[0]), catchingOf(command, false, true));
  for (const f of frames.slice(1)) {
    const s = c.poll(at(f), 1 / 60);
    if (s) return s;
  }
  return null;
};
const hold = (axes: number[], n = 12): number[][] => Array.from({ length: n }, () => axes);

test('le geste qu’on attend est bien celui qu’on saisit', () => {
  // Chrome dit 0 partout jusqu'au premier signe : les trois pédales sautent alors à leur repos, sans que personne n'y touche.
  expect(caught('throttle', [...hold([0, 0, 0, 0], 4), ...hold([0.01, 1, 1, 1])])).toBeNull();
  expect(caught('throttle', [...hold([0, 0, 0, 0], 4), ...hold([0.01, 1, 1, 1]), ...hold([0.01, 1, -1, 1])])).toBe('a2:1:-1');
  // Un volant d'un quart de tour, sur deux tours et demi ; un tremblement ne suffit pas.
  expect(caught('left', [...hold([0]), ...hold([-0.05])])).toBeNull();
  expect(caught('left', [...hold([0]), ...hold([-0.22])])).toBe('a0:0:-1');
  expect(opposite('046d-c24f/a0:0:-1')).toBe('046d-c24f/a0:0:1');
  // Une croix, qui va d'un coup à 1 puis revient au milieu, n'est pas une pédale.
  expect(caught('shiftUp', [...hold([0]), ...hold([1], 4), ...hold([0])])).toBe('a0:0:1');
  // Accélérateur et frein sur le même axe, de part et d'autre du milieu : deux moitiés.
  expect(caught('throttle', [...hold([0.02]), ...hold([-1])])).toBe('a0:0:-1');
});

test('le réglage d’un volant se garde, à part des dispositions', () => {
  const b = wired({ degrees: 540, full: true });
  expect(readBindings(JSON.parse(JSON.stringify(b)))).toEqual(b);
  expect(sourcesOf({ ...b, preset: 'forza' }, 'wheel', 'throttle')).toEqual(['0eb7-1839/a0:1:-1']);
  // Une manette n'a pas d'appareil nommé, un volant si ; et une rotation inventée est refusée.
  const odd = readBindings({ degrees: 12, wheel: { throttle: ['b3', '046d-c24f/b3', '<i>/b3'] }, changes: { revforge: { pad: { camera: ['046d-c24f/b3', 'b3'] } } } });
  expect([odd.degrees, odd.wheel.throttle, odd.changes.revforge!.pad.camera]).toEqual([900, ['046d-c24f/b3'], ['b3']]);
});

/** Les commandes du jeu, devant des appareils simulés. */
function cockpit(b: Bindings): { c: Controls; parts: ReturnType<typeof rig>; frame: () => PlayerInput; key: (type: 'keydown' | 'keyup', code: string) => void } {
  const parts = rig(), target = new EventTarget();
  Object.defineProperty(globalThis.navigator, 'getGamepads', { configurable: true, value: () => [parts.wheel, parts.pedals, parts.lever] });
  const c = new Controls(target as unknown as Window, () => undefined);
  c.bindings = b;
  c.driving = true;
  let t = 0;
  return { c, parts, frame: () => c.update((t += 1 / 60)), key: (type, code) => void target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code })) };
}

test('le volant prend la main quand il bouge, et ce qu’il n’a pas reste au clavier', () => {
  const { c, parts, frame, key } = cockpit(wired());
  expect(frame()).toMatchObject({ keys: true, steer: 0, throttle: 0, clutch: 0, lever: null, wheel: 0 });
  parts.wheel.axes[0] = -0.1;
  expect(frame()).toMatchObject({ keys: false, wheel: (450 * Math.PI) / 180 });
  expect(c.input.steer).toBeCloseTo(0.1);
  expect(c.source).toBe('wheel');
  // Le frein à main du clavier s'ajoute ; la voiture reste au volant.
  key('keydown', 'Space');
  expect(frame()).toMatchObject({ keys: false, handbrake: 1 });
  key('keyup', 'Space');
  // L'accélérateur du clavier, lui, reprend la voiture ; le volant laissé de travers ne la lui reprend pas, mais bougé, si.
  key('keydown', 'ArrowUp');
  expect(frame()).toMatchObject({ keys: true, throttle: 1, wheel: 0 });
  for (let k = 0; k < 20; k++) frame();
  expect(c.source).toBe('keys');
  key('keyup', 'ArrowUp');
  parts.wheel.axes[0] = -0.2;
  frame();
  expect(c.source).toBe('wheel');
  parts.pedals.axes[0] = -1;
  parts.lever.buttons[2].value = 1;
  parts.pedals.axes[2] = 0;
  expect(frame()).toMatchObject({ throttle: 1, lever: 3, clutch: 0.5 });
  parts.lever.buttons[2].value = 0;
  parts.lever.buttons[6].value = 1;
  expect(frame().lever).toBe(-1);
  // Sorti d'un rapport, c'est le point mort ; avant d'avoir servi, il ne disait rien.
  parts.lever.buttons[6].value = 0;
  expect(frame().lever).toBe(0);
  // Une palette du volant est une action, une fois par pression.
  c.take();
  parts.wheel.buttons[4].value = 1;
  frame();
  frame();
  expect(c.take()).toEqual(['shiftUp']);
});

test('une touche d’embrayage se relâche comme un pied qui dose, et sans levier branché il n’y a pas de point mort', () => {
  const { c, frame, key } = cockpit({ ...DEFAULT_BINDINGS, preset: 'forza' });
  key('keydown', 'ShiftLeft');
  expect(frame()).toMatchObject({ clutch: 1, lever: null });
  key('keyup', 'ShiftLeft');
  const half = Array.from({ length: 36 }, () => frame().clutch).at(-1)!;
  expect(half).toBeCloseTo(0.5, 1);
  for (let k = 0; k < 40; k++) frame();
  expect(c.input.clutch).toBe(0);
});

// ── La voiture ──
async function car(over: Partial<PlayerSettings> = {}, body: 'compact' | 'coupe' | 'motorcycle' = 'compact'): Promise<Simulation> {
  return new Simulation(await library(), bareMap(), { cars: [{ body }], settings: { ...DEFAULT_SETTINGS, manual: true, ...over } });
}
function play(s: Simulation, seconds: number, drive: (t: number) => Partial<PlayerInput>, each?: () => void): void {
  for (let k = 0; k * STEP < seconds; k++) {
    Object.assign(s.input, { keys: false, steer: 0, wheel: 7.85, throttle: 0, brake: 0, handbrake: 0, clutch: 0, lever: null, shift: 0 }, drive(k * STEP));
    s.step(STEP);
    each?.();
  }
}
const gear = (s: Simulation): number => s.player.vehicle.carState().gear;

test('le volant de la voiture tourne comme le vrai : le même angle, ou toute sa course', async () => {
  const s = await car(), lock = s.player.vehicle.mount.maxSteerRad * s.player.vehicle.mount.steeringRatio, at = (): number => s.player.controls.steeringWheelRad;
  const half = (450 * Math.PI) / 180;
  play(s, 0.5, () => ({ steer: 0.2, wheel: half }));
  expect(at()).toBeCloseTo(0.2 * half, 3);
  play(s, 0.5, () => ({ steer: -1, wheel: Math.PI }));
  expect(at()).toBeCloseTo(-Math.PI, 3);
  play(s, 0.5, () => ({ steer: 1, wheel: 100 }));
  expect(at()).toBeCloseTo(lock, 3);
  play(s, 0.5, () => ({ steer: 0.5, wheel: Infinity }));
  expect(at()).toBeCloseTo(lock / 2, 3);
  s.destroy();
});

test('le levier : droit au rapport, le point mort s’il y reste, la marche arrière à l’arrêt, et les palettes le font taire', async () => {
  const s = await car(), seen = new Set<number>();
  play(s, 1, () => ({ lever: 0 }));
  play(s, 2.5, () => ({ lever: 1, throttle: 1 }));
  expect(gear(s)).toBe(1);
  play(s, 0.1, () => ({ lever: 0, throttle: 0.3 }));
  play(s, 1.5, () => ({ lever: 3, throttle: 0.5 }), () => seen.add(gear(s)));
  expect(gear(s)).toBe(3);
  expect(seen.has(2)).toBe(false);
  play(s, 1, () => ({ lever: 0 }));
  expect(gear(s)).toBe(0);
  // En roulant, la marche arrière attend ; à l'arrêt, elle passe, sans qu'on ait à bouger le levier.
  play(s, 0.5, () => ({ lever: -1 }));
  expect(gear(s)).toBe(0);
  play(s, 5, () => ({ lever: -1, brake: 1 }));
  expect(gear(s)).toBe(-1);
  play(s, 2, () => ({ lever: -1, throttle: 0.4 }));
  expect(s.player.forwardSpeed).toBeLessThan(-1);
  play(s, 3, () => ({ lever: -1, brake: 1 }));
  play(s, 2, () => ({ lever: 1, throttle: 1 }));
  expect(gear(s)).toBe(1);
  s.command({ name: 'shift', direction: 1 });
  play(s, 1, () => ({ lever: 1, throttle: 0.6 }));
  expect(gear(s)).toBe(2);
  s.destroy();
});

test('l’embrayage au pied : il attend le joueur, cale lâché d’un coup, part s’il est dosé ; automatique, il ne cale pas', async () => {
  const s = await car({ clutchFoot: true }), stalled = (): boolean => s.player.vehicle.carState().stalled;
  play(s, 2, () => ({ lever: 1, throttle: 0.3 }));
  expect([stalled(), Math.abs(s.player.forwardSpeed) < 0.3]).toEqual([false, true]);
  play(s, 0.5, () => ({ lever: 1, clutch: 1 }));
  play(s, 1.5, () => ({ lever: 1 }));
  expect(stalled()).toBe(true);
  // Relancé en prise, le jeu tient de nouveau la pédale.
  s.command({ name: 'crank' });
  play(s, 3, () => ({ lever: 1 }));
  expect(stalled()).toBe(false);
  play(s, 0.5, () => ({ lever: 1, clutch: 1, throttle: 0.4 }));
  play(s, 1.5, (t) => ({ lever: 1, clutch: 1 - t / 1.5, throttle: 0.45 }));
  play(s, 1.5, () => ({ lever: 1, throttle: 0.5 }));
  expect(stalled()).toBe(false);
  expect(s.player.forwardSpeed).toBeGreaterThan(4);
  // Le rapport suivant, pédale enfoncée.
  play(s, 0.8, () => ({ lever: 2, clutch: 1 }));
  expect(gear(s)).toBe(2);
  // Reposée sur la piste en prise, elle ne cale pas.
  play(s, 2, (t) => ({ lever: 2, clutch: Math.max(0, 1 - t), throttle: 0.5 }));
  s.command({ name: 'rescue' });
  play(s, 2, () => ({ lever: 2 }));
  expect(stalled()).toBe(false);
  s.destroy();

  const easy = await car();
  play(easy, 0.5, () => ({ lever: 1, clutch: 1 }));
  play(easy, 2, () => ({ lever: 1 }));
  expect(easy.player.vehicle.carState().stalled).toBe(false);
  easy.destroy();
});

test('une moto au volant se penche, et ne reçoit pas un angle brut', async () => {
  const s = await car({ manual: false }, 'motorcycle');
  play(s, 5, (t) => ({ throttle: 0.5, steer: t > 3 ? 0.05 : 0 }));
  expect(s.player.fallen).toBe(false);
  expect(s.player.forwardSpeed).toBeGreaterThan(5);
  s.destroy();
});

test('un geste guidé n’attend pas que le précédent soit fini : le frein compte, l’accélérateur qui remonte non', () => {
  const at = (axes: number[]): PadLike => device('x', 0, axes), c = new PadCatcher(at([-1, 1]), catchingOf('brake', false, true)), skip = (s: string): boolean => s.startsWith('a0');
  let got: string | null = null;
  for (const f of [...hold([-1, 1], 3), ...hold([0.2, 0.3], 2), ...hold([1, -1])]) got ??= c.poll(at(f), 1 / 60, skip);
  expect(got).toBe('a1:1:-1');
});

test('sans levier, les chiffres du clavier vont droit au rapport, et une palette reprend la main', async () => {
  const { c, parts, frame, key } = cockpit(DEFAULT_BINDINGS);
  void parts;
  expect(frame().lever).toBeNull();
  for (const [code, gear] of [['Digit3', 3], ['Digit0', 0], ['Digit9', -1]] as const) {
    key('keydown', code);
    key('keyup', code);
    expect(frame().lever).toBe(gear);
  }
  key('keydown', 'KeyE');
  expect([frame().lever, c.take()]).toEqual([null, ['shiftUp']]);

  const s = await car();
  play(s, 2.5, () => ({ lever: 1, throttle: 1 }));
  play(s, 1, () => ({ lever: 3, throttle: 0.5 }));
  s.command({ name: 'shift', direction: -1 });
  play(s, 1, () => ({ throttle: 0.3 }));
  expect(gear(s)).toBe(2);
  // Le même rapport redemandé après les palettes compte de nouveau ; et le point mort aussi.
  play(s, 1, () => ({ lever: 3, throttle: 0.3 }));
  expect(gear(s)).toBe(3);
  play(s, 1, () => ({ lever: 0 }));
  expect(gear(s)).toBe(0);
  s.destroy();
});
