// Les réglages d'une voiture, ceux du site de Revforge : leurs valeurs, leurs bornes, ce qui les fait exister, ce qui va ensemble. Tout part d'un
// préréglage, et l'on ne garde que les écarts à lui. Sans DOM. Les champs et leurs valeurs sont ceux que lit la bibliothèque
// (core/src/preset_reader.cpp) ; tests/reglages.test.ts les compare au dépôt de Revforge quand il est à côté.

/** Les choix, dans l'ordre où le site les montre. */
export const CHOICES = {
  layout: ['inline', 'v', 'cross_plane', 'boxer', 'rotary', 'vr', 'w'],
  cycle: ['four_stroke', 'two_stroke'],
  fuel: ['petrol', 'diesel'],
  fuelGrade: ['ron95', 'ron98', 'race102', 'e85', 'methanol'],
  prechamber: ['none', 'passive', 'active'],
  camshaft: ['dohc', 'sohc', 'ohv'],
  valveTiming: ['fixed', 'phased', 'two_step', 'phased_two_step'],
  valveSprings: ['stock', 'stiff', 'pneumatic'],
  fuelSystem: ['injection', 'single', 'multi', 'direct'],
  dieselInjection: ['mechanical', 'common_rail'],
  airFilter: ['stock', 'panel', 'cone', 'stacks'],
  aspiration: ['natural', 'turbo', 'supercharger'],
  turboSize: ['small', 'medium', 'large'],
  turboRelease: ['dump_valve', 'flutter'],
  antiLag: ['off', 'retard', 'air', 'cut'],
  turboLayout: ['single', 'twin_parallel', 'twin_sequential', 'twincharger'],
  superchargerKind: ['roots', 'twin_screw', 'centrifugal'],
  boostControl: ['spring', 'electronic', 'by_gear'],
  intercooler: ['air_to_air', 'air_to_water', 'none'],
  revLimiter: ['stock', 'soft', 'ignition_cut'],
  tractionControl: ['off', 'sport', 'full'],
  exhaust: ['stock', 'sport', 'straight', 'no_muffler', 'no_resonator', 'quiet', 'expansion', 'short', 'valved'],
  headers: ['stock', 'equal', 'long', 'cast', 'cast_center'],
  routing: ['single', 'dual', 'h', 'x'],
  pops: ['off', 'light', 'strong'],
  boxKind: ['synchro', 'dog', 'sequential', 'dual_clutch', 'converter', 'cvt', 'rollers'],
  boxFamily: ['matched', 'short', 'close', 'long', 'custom'],
  boxTeeth: ['helical', 'spur'],
  boxFlywheel: ['single', 'dual_mass'],
  drive: ['front', 'rear', 'all'],
  placement: ['front', 'mid', 'rear'],
  insulation: ['stripped', 'light', 'standard', 'comfort', 'luxury'],
  // `body` : ceux de la carrosserie, quand le préréglage n'en dit rien. Le réglage « pneus » du jeu (src/game/sim/handling.ts) les remplace s'il en choisit.
  tyre: ['body', 'touring', 'summer', 'sport', 'semislick', 'drag', 'slick'],
  // Du moins arrêté au plus arrêté.
  startTemp: ['warm', 'half_hour', 'two_hours', 'cold'],
  oilGrade: ['5w30', '0w20', '10w40', '15w40', '20w50', 'sae30'],
} as const;

export const SWITCHES = ['sharedPins', 'crossPins', 'egr', 'particulateFilter', 'variableGeometry', 'twinScroll', 'openWastegate', 'waterInjection', 'flatShift', 'reedValves'] as const;

export interface Bounds {
  min: number;
  max: number;
  step: number;
  /** La bibliothèque ne lit qu'un entier. */
  whole?: boolean;
  /** 0 a un sens hors des bornes : la valeur que calcule la bibliothèque, ou « sans ». */
  zero?: 'auto' | 'none';
}
export const NUMBERS = {
  cylinders: { min: 1, max: 16, step: 1, whole: true },
  displacementCc: { min: 600, max: 8000, step: 50, whole: true },
  boreMm: { min: 36, max: 110, step: 1, whole: true },
  redlineRpm: { min: 3000, max: 20000, step: 100, whole: true },
  idleRpm: { min: 500, max: 5000, step: 50, whole: true, zero: 'auto' },
  flywheelPercent: { min: 15, max: 200, step: 5, whole: true },
  compressionRatio: { min: 4, max: 24, step: 0.1, zero: 'auto' },
  camDurationDeg: { min: 180, max: 320, step: 2, whole: true, zero: 'auto' },
  camLiftMm: { min: 5, max: 16, step: 0.1, zero: 'auto' },
  lobeSeparationDeg: { min: 100, max: 120, step: 1, whole: true, zero: 'auto' },
  intakeClosingDeg: { min: -110, max: 80, step: 5, whole: true },
  boostBar: { min: 0.3, max: 3.6, step: 0.1 },
  turboPipeMm: { min: 150, max: 3000, step: 50, whole: true },
  electricTurboKw: { min: 0, max: 100, step: 5, whole: true },
  nitrousKw: { min: 0, max: 150, step: 5, whole: true },
  ignitionOffsetDeg: { min: -10, max: 10, step: 1, whole: true },
  fullLoadLambda: { min: 0.7, max: 2.3, step: 0.01, zero: 'auto' },
  leanLambda: { min: 1.05, max: 2.3, step: 0.01, zero: 'none' },
  fuelFlowKgH: { min: 5, max: 300, step: 1, whole: true, zero: 'none' },
  fuelFlowRpm: { min: 1000, max: 19000, step: 100, whole: true, zero: 'none' },
  launchRpm: { min: 2000, max: 12000, step: 100, whole: true, zero: 'none' },
  mufflerPercent: { min: 30, max: 200, step: 5, whole: true },
  boxGears: { min: 2, max: 8, step: 1, whole: true, zero: 'auto' },
  boxFinal: { min: 1.5, max: 7, step: 0.01, zero: 'auto' },
  boxHelix: { min: 5, max: 40, step: 1, zero: 'auto' },
  boxModule: { min: 1.25, max: 5, step: 0.05, zero: 'auto' },
  boxLimit: { min: 100, max: 1200, step: 10, zero: 'auto' },
  boxRollerG: { min: 2, max: 60, step: 0.1, zero: 'auto' },
  boxClutchIn: { min: 1500, max: 9000, step: 50, whole: true, zero: 'auto' },
  boxContraSpring: { min: 50, max: 250, step: 5, zero: 'auto' },
  massKg: { min: 100, max: 3000, step: 25, whole: true },
  rimInch: { min: 14, max: 22, step: 1, whole: true },
  dragArea: { min: 0.2, max: 2, step: 0.01, zero: 'auto' },
  downforceArea: { min: 0.05, max: 5, step: 0.05, zero: 'auto' },
  ambientC: { min: -30, max: 50, step: 1 },
  altitudeM: { min: 0, max: 4500, step: 100, whole: true },
} as const satisfies Record<string, Bounds>;
/** Un rapport de boîte, sur mesure. */
export const RATIO: Bounds = { min: 0.4, max: 6, step: 0.01 };
/** La course (mm) : elle se déduit de la cylindrée et de l'alésage, et n'est jamais gardée. */
export const STROKE: Bounds = { min: 40, max: 130, step: 0.5 };
/** Un monocylindre, d'un 50 à un gros mono de 800 cm³ ; les autres moteurs gardent un alésage d'au moins 60 mm. */
export const SINGLE = { displacementCc: { min: 49, max: 800, step: 1, whole: true }, boreMm: { min: 36, max: 110, step: 1, whole: true }, stroke: { min: 30, max: 130, step: 0.5 } } as const satisfies Record<string, Bounds>;
const SEVERAL_BORE: Bounds = { min: 60, max: 110, step: 1, whole: true };
/** Deux poulies et une courroie : le rapport le plus court et le plus long d'une CVT, d'un variateur à galets, sa réduction et ce que passe sa courroie. */
export const PULLEYS = {
  cvtLow: { min: 1, max: 3.2, step: 0.01 }, cvtHigh: { min: 0.31, max: 1, step: 0.01 },
  rollerHigh: { min: 0.5, max: 1, step: 0.01 }, rollerFinal: { min: 3, max: 16, step: 0.01, zero: 'auto' }, rollerLimit: { min: 3, max: 400, step: 0.5, zero: 'auto' },
} as const satisfies Record<string, Bounds>;

export type ChoiceKey = keyof typeof CHOICES;
export type SwitchKey = (typeof SWITCHES)[number];
export type NumberKey = keyof typeof NUMBERS;
export type CarConfig = { [K in ChoiceKey]: (typeof CHOICES)[K][number] } & Record<SwitchKey, boolean> & Record<NumberKey, number> & {
  /** Les rapports sur mesure, de la première à la dernière : « 3.4,1.8,1.3 ». */
  boxRatios: string;
};
export type ConfigKey = keyof CarConfig;
/** Ce qui est changé à un préréglage. */
export type Changes = Partial<CarConfig>;

/** Ce que prend un champ absent d'un préréglage : les défauts du lecteur de la bibliothèque. */
export const DEFAULTS: CarConfig = {
  cylinders: 4, layout: 'inline', displacementCc: 2000, boreMm: 84, redlineRpm: 6800, cycle: 'four_stroke', reedValves: false, sharedPins: false, crossPins: false, idleRpm: 0, flywheelPercent: 100,
  fuel: 'petrol', compressionRatio: 0, fuelGrade: 'ron95', prechamber: 'none',
  camshaft: 'dohc', camDurationDeg: 0, camLiftMm: 0, lobeSeparationDeg: 0, intakeClosingDeg: 0, valveTiming: 'fixed', valveSprings: 'stock',
  fuelSystem: 'injection', dieselInjection: 'mechanical', egr: false, particulateFilter: false, airFilter: 'stock',
  aspiration: 'natural', boostBar: 1, turboSize: 'medium', turboRelease: 'dump_valve', turboPipeMm: 400, antiLag: 'off', turboLayout: 'single', superchargerKind: 'roots',
  variableGeometry: false, twinScroll: false, openWastegate: false, boostControl: 'spring', intercooler: 'air_to_air', waterInjection: false, nitrousKw: 0, electricTurboKw: 0,
  ignitionOffsetDeg: 0, fullLoadLambda: 0, leanLambda: 0, fuelFlowKgH: 0, fuelFlowRpm: 0, revLimiter: 'stock', launchRpm: 0, flatShift: false, tractionControl: 'off',
  exhaust: 'stock', mufflerPercent: 100, headers: 'stock', routing: 'single', pops: 'off',
  boxKind: 'synchro', boxGears: 0, boxFamily: 'matched', boxRatios: '', boxFinal: 0, boxTeeth: 'helical', boxHelix: 0, boxModule: 0, boxLimit: 0, boxFlywheel: 'single', boxRollerG: 0, boxClutchIn: 0, boxContraSpring: 0,
  drive: 'front', placement: 'front', insulation: 'standard', massKg: 1300, rimInch: 16, tyre: 'body', dragArea: 0, downforceArea: 0,
  ambientC: 20, altitudeM: 0, startTemp: 'warm', oilGrade: '5w30',
};
export const CONFIG_KEYS = Object.keys(DEFAULTS) as ConfigKey[];

// ── Ce qui existe ──

export const CYLINDERS: readonly number[] = [1, 2, 3, 4, 5, 6, 8, 10, 12, 14, 16];
export const ROTORS: readonly number[] = [2, 3, 4];
const VR: readonly number[] = [5, 6], W: readonly number[] = [8, 12, 16];
const TWO_STROKE_MOST = 6;

export const isRotary = (c: Pick<CarConfig, 'layout'>): boolean => c.layout === 'rotary';
export const isTwoStroke = (c: Pick<CarConfig, 'layout' | 'cycle'>): boolean => c.cycle === 'two_stroke' && !isRotary(c);
export const isDiesel = (c: Pick<CarConfig, 'layout' | 'cycle' | 'fuel'>): boolean => c.fuel === 'diesel' && !isRotary(c) && !isTwoStroke(c);
/** Deux lignes d'échappement distinctes : deux rangées (`twoBanks`, core/src/engine_config.cpp), ou deux rotors, qu'une seule turbine ne réunit pas. */
const twoLines = (c: CarConfig): boolean =>
  (isRotary(c) || (c.cylinders >= 4 && c.layout !== 'inline' && c.layout !== 'vr')) && (c.aspiration !== 'turbo' || c.turboLayout === 'twin_parallel' || c.turboLayout === 'twin_sequential');
const carburetted = (c: Pick<CarConfig, 'fuelSystem'>): boolean => c.fuelSystem === 'single' || c.fuelSystem === 'multi';
/** Un calculateur dose ce moteur : ni carburateur, ni diesel, ni deux-temps. Lui seul peut l'appauvrir. */
const leanCapable = (c: CarConfig): boolean => !isDiesel(c) && !isTwoStroke(c) && !carburetted(c);
/** Le mélange le plus pauvre que l'allumage enflamme encore : `leanLimitLambda`, dans core/src/lean_burn.cpp. Un rotatif n'a pas de préchambre. */
export const leanLimit = (c: Pick<CarConfig, 'layout' | 'prechamber'>): number => (isRotary(c) || c.prechamber === 'none' ? 1.4 : c.prechamber === 'passive' ? 1.5 : 2.3);
/** Ni pignons ni synchros : une courroie entre deux poulies, d'acier (une CVT) ou de caoutchouc (un variateur à galets). */
export const hasPulleys = (c: Pick<CarConfig, 'boxKind'>): boolean => c.boxKind === 'cvt' || c.boxKind === 'rollers';
/** Deux turbos, un compresseur devant le turbo ou des aubes : ni anti-lag ni tube déporté n'y sont modélisés. */
export const isTwin = (c: CarConfig): boolean => c.aspiration === 'turbo' && (c.turboLayout !== 'single' || c.variableGeometry);
/** Les lignes dont le silencieux a une taille ; celui d'une chambre de détente fait partie de son accord. */
const MUFFLED: readonly CarConfig['exhaust'][] = ['stock', 'sport', 'quiet', 'no_resonator', 'valved'];

/** La valeur la plus proche, la plus grande à égalité. */
const nearest = (list: readonly number[], v: number): number => list.reduce((best, n) => (Math.abs(n - v) <= Math.abs(best - v) ? n : best), list[0]);

/** La disposition qui existe à ce nombre de cylindres : sinon, un V. */
function layoutFor(layout: CarConfig['layout'], cylinders: number): CarConfig['layout'] {
  if (layout === 'rotary') return layout;
  if (cylinders === 1) return 'inline';
  if (layout === 'vr') return VR.includes(cylinders) ? layout : 'v';
  if (layout === 'w') return W.includes(cylinders) ? layout : 'v';
  return cylinders > 12 ? 'v' : layout;
}

/** Les rapports sur mesure, lus de leur écriture. */
export const ratiosOf = (c: Pick<CarConfig, 'boxRatios'>): number[] => (c.boxRatios ? c.boxRatios.split(',').map(Number).filter((v) => Number.isFinite(v) && v > 0) : []);
const written = (ratios: readonly number[]): string => ratios.map((r) => String(Math.round(r * 1000) / 1000)).join(',');

/**
 * Ce qui ne va pas ensemble est ramené à ce qui existe, comme `coherentConfig` du site : un rotatif a 2, 3 ou 4 rotors et brûle de l'essence ; un VR a 5
 * ou 6 cylindres, un W 8, 12 ou 16 ; au-delà de 12, seuls un V et un W existent ; un deux-temps a au plus 6 cylindres, à essence, sans turbo ni compresseur.
 */
export function coherent(from: CarConfig): CarConfig {
  const c = { ...from };
  if (isTwoStroke(c)) {
    c.cylinders = Math.min(c.cylinders, TWO_STROKE_MOST);
    if (c.cylinders === 1) c.layout = 'inline';
    else if (c.layout === 'cross_plane' || c.layout === 'vr' || c.layout === 'w') c.layout = 'v';
    c.fuel = 'petrol';
    c.aspiration = 'natural';
  } else if (isRotary(c)) {
    if (!ROTORS.includes(c.cylinders)) c.cylinders = 2;
    c.fuel = 'petrol';
  } else c.cylinders = nearest(c.layout === 'vr' ? VR : c.layout === 'w' ? W : c.layout === 'v' ? CYLINDERS : CYLINDERS.filter((n) => n <= 12), c.cylinders);
  // Un seul cylindre n'a ni V ni plat ; et un moteur à plusieurs n'a pas les dimensions d'un 50, ni l'inverse.
  if (c.cylinders === 1 && !isRotary(c)) c.layout = 'inline';
  for (const key of ['displacementCc', 'boreMm'] as const) {
    const { min, max } = boundsOf(key, c);
    c[key] = clamp(c[key], min, max);
  }
  // Un mélange que l'allumage n'enflamme plus revient à sa limite.
  c.fullLoadLambda = Math.min(c.fullLoadLambda, leanLimit(c));
  c.leanLambda = Math.min(c.leanLambda, leanLimit(c));
  if (isTwin(c)) {
    c.antiLag = DEFAULTS.antiLag;
    c.turboPipeMm = DEFAULTS.turboPipeMm;
  }
  if (c.compressionRatio !== 0) {
    const { min, max } = boundsOf('compressionRatio', c);
    c.compressionRatio = clamp(c.compressionRatio, min, max);
  }
  // Des rapports sur mesure : autant qu'il y en a d'écrits. Ceux de deux poulies sont le plus court et le plus long, quel que soit le nombre de rapports simulés.
  const ratios = c.boxFamily === 'custom' ? ratiosOf(c) : [];
  if (ratios.length < 2) {
    if (c.boxFamily === 'custom') c.boxFamily = 'matched';
    c.boxRatios = '';
  } else if (!hasPulleys(c)) c.boxGears = Math.min(ratios.length, NUMBERS.boxGears.max);
  return c;
}

// ── La boîte ──

/** Les rapports d'une boîte de route, et ceux des autres familles : `nominalRatios` et ses tables, dans core/src/gearbox.cpp. */
const ROAD: Readonly<Record<number, readonly number[]>> = {
  5: [3.42, 1.81, 1.28, 0.98, 0.77],
  6: [3.55, 2.05, 1.45, 1.12, 0.89, 0.73],
  7: [3.6, 2.4, 1.8, 1.4, 1.12, 0.92, 0.76],
  8: [4.71, 3.14, 2.11, 1.67, 1.29, 1.0, 0.84, 0.67],
};
const SHAPES: Readonly<Record<string, { first: number; top: number; progression: number }>> = {
  matched: { first: 3.6, top: 0.76, progression: 1.1 },
  short: { first: 3.25, top: 0.95, progression: 1.06 },
  close: { first: 2.92, top: 0.85, progression: 1.04 },
  long: { first: 3.8, top: 0.68, progression: 1.1 },
};
/** Les deux bouts d'une paire de poulies de série : `kCvtLow`, `kRollerLow`… de core/src/gearbox.cpp. */
const PULLEY_ENDS = { cvt: [2.65, 0.38], rollers: [2.493, 0.789] } as const;
/** Le rapport le plus court et le plus long de ces poulies. */
export function pulleyEnds(c: Pick<CarConfig, 'boxKind' | 'boxFamily' | 'boxRatios'>): [number, number] {
  const own = c.boxFamily === 'custom' ? ratiosOf(c) : [];
  return own.length > 1 ? [own[0], own[own.length - 1]] : [...PULLEY_ENDS[c.boxKind === 'rollers' ? 'rollers' : 'cvt']];
}
/** Les rapports voulus de cette boîte, qui en a `gears`. Deux poulies : ceux qu'une CVT imite, à pas réguliers, ou les deux bouts d'un variateur. */
export function gearRatios(c: Pick<CarConfig, 'boxFamily' | 'boxRatios'> & Partial<Pick<CarConfig, 'boxKind'>>, gears: number): number[] {
  if (c.boxKind === 'cvt' || c.boxKind === 'rollers') {
    const ends = pulleyEnds({ ...c, boxKind: c.boxKind });
    return c.boxKind === 'rollers' ? ends : cvtSteps(ends, gears);
  }
  if (c.boxFamily === 'custom') return ratiosOf(c);
  if (c.boxFamily === 'matched' && ROAD[gears]) return [...ROAD[gears]];
  const { first, top, progression } = SHAPES[c.boxFamily];
  if (gears < 2) return [top];
  const n = gears - 1;
  let grow = (first / top / progression ** ((n * (n - 1)) / 2)) ** (1 / n), value = top;
  const out = [top];
  for (let k = 0; k < n; k++) {
    value *= grow;
    grow *= progression;
    out.unshift(value);
  }
  return out;
}

/** Les rapports qu'une CVT imite, du plus court au plus long, chacun dans la même proportion du précédent (`cvtStepRatio`, core/src/cvt.cpp). */
function cvtSteps([low, high]: readonly [number, number], gears: number): number[] {
  const n = gears > 1 ? gears : CVT_STEPS;
  return Array.from({ length: n }, (_, k) => low * (high / low) ** (k / (n - 1)));
}
const CVT_STEPS = 7;
/** Des boîtes toutes faites, aux chiffres de vraies boîtes : à monter telles quelles, même sur le mauvais moteur. */
const box = (kind: CarConfig['boxKind'], ratios: string, final: number, teeth: CarConfig['boxTeeth'], limit: number, flywheel: CarConfig['boxFlywheel']): Changes =>
  ({ boxKind: kind, boxGears: ratios.split(',').length, boxFamily: 'custom', boxRatios: ratios, boxFinal: final, boxTeeth: teeth, boxHelix: 0, boxModule: 0, boxLimit: limit, boxFlywheel: flywheel, boxRollerG: 0, boxClutchIn: 0, boxContraSpring: 0 });
export const BOXES = {
  small5: box('synchro', '3.417,1.81,1.276,0.975,0.767', 3.94, 'helical', 170, 'single'),
  close6: box('synchro', '3.133,2.045,1.481,1.161,0.971,0.811', 4.76, 'helical', 300, 'single'),
  dual7: box('dual_clutch', '3.75,2.38,1.72,1.34,1.11,0.96,0.84', 3.97, 'helical', 650, 'dual_mass'),
  auto8: box('converter', '4.71,3.14,2.11,1.67,1.29,1,0.84,0.67', 3.15, 'helical', 800, 'dual_mass'),
  cvt: { ...box('cvt', '2.65,0.379', 4.83, 'helical', 550, 'single'), boxGears: 7 },
  scooter: { ...box('rollers', '2.493,0.789', 11.93, 'helical', 0, 'single'), boxGears: 0 },
  race5: box('sequential', '2.538,1.611,1.263,1,0.87', 3.526, 'spur', 450, 'single'),
  formula6: box('sequential', '2.75,2,1.625,1.333,1.13,1', 3.444, 'spur', 325, 'single'),
} as const satisfies Record<string, Changes>;
export type BoxId = keyof typeof BOXES;
export const BOX_KEYS = Object.keys(BOXES.small5) as ConfigKey[];
/** La boîte toute faite que cette voiture a, si ses réglages n'ont pas bougé. */
export const boxOf = (c: CarConfig): BoxId | null => (Object.keys(BOXES) as BoxId[]).find((id) => BOX_KEYS.every((k) => c[k] === (BOXES[id] as Changes)[k])) ?? null;

// ── La course ──

const sweptCc = (boreMm: number, cylinders: number, strokeMm: number): number => ((Math.PI / 4) * boreMm * boreMm * strokeMm * cylinders) / 1000;
type Shape = Pick<CarConfig, 'displacementCc' | 'boreMm' | 'cylinders'>;
export const strokeOf = (c: Shape): number => (c.displacementCc / c.cylinders / ((Math.PI / 4) * c.boreMm * c.boreMm)) * 1000;
/** Les courses possibles pour cet alésage et ces cylindres, sur la grille du pas : la cylindrée n'en sort pas de ses bornes. */
export function strokeBounds(c: Shape): Bounds {
  const perMm = sweptCc(c.boreMm, c.cylinders, 1), cc = ccBounds(c), limits: Bounds = c.cylinders === 1 ? SINGLE.stroke : STROKE;
  // Sous 2,2 cm³ par millimètre, une cylindrée entière ne distingue plus deux crans d'un demi-millimètre.
  const step = perMm < 2.2 ? 1 : limits.step;
  return {
    min: Math.max(limits.min, Math.ceil((cc.min - 0.5) / perMm / step) * step),
    max: Math.min(limits.max, Math.floor(cc.max / perMm / step) * step),
    step,
  };
}
const ccBounds = (c: Pick<CarConfig, 'cylinders'>): Bounds => (c.cylinders === 1 ? SINGLE.displacementCc : NUMBERS.displacementCc);
/** Le cran du curseur le plus proche de cette course. */
export function strokeNotch(c: Shape): number {
  const b = strokeBounds(c);
  return clamp(Math.round(strokeOf(c) / b.step) * b.step, b.min, b.max);
}
/** Régler la course garde l'alésage : la cylindrée suit. */
export const withStroke = (c: Shape, strokeMm: number): number => clamp(Math.round(sweptCc(c.boreMm, c.cylinders, strokeMm)), ccBounds(c).min, ccBounds(c).max);
/** La vitesse moyenne du piston au régime maximal (m/s) ; au-delà de `PISTON_LIMIT`, le moteur respire moins bien. */
export const pistonSpeed = (c: CarConfig): number => ((2 * strokeOf(c)) / 1000) * (c.redlineRpm / 60);
export const PISTON_LIMIT = 24;

// ── Les sections, et ce qui fait exister chaque réglage ──

export type SettingKey = Exclude<ConfigKey, 'boxRatios'> | 'stroke' | 'box';
export type SectionId = 'block' | 'combustion' | 'valvetrain' | 'fueling' | 'charging' | 'ecu' | 'exhaust' | 'gearbox' | 'car' | 'conditions';
const always = (): boolean => true;
const piston = (c: CarConfig): boolean => !isRotary(c);
const spark = (c: CarConfig): boolean => !isDiesel(c);
const turbo = (c: CarConfig): boolean => c.aspiration === 'turbo';
const charged = (c: CarConfig): boolean => c.aspiration !== 'natural';
/** Une injection qu'un débitmètre peut brider. */
const metered = (c: CarConfig): boolean => !carburetted(c) && !isTwoStroke(c);
const gears = (c: CarConfig): boolean => !hasPulleys(c);
const rollers = (c: CarConfig): boolean => c.boxKind === 'rollers';
/** Ce qui a des soupapes. */
const valves = (c: CarConfig): boolean => piston(c) && !isTwoStroke(c);

/** Les réglages de chaque section, dans l'ordre du site, et quand ils ont un objet. */
export const SECTIONS: Readonly<Record<SectionId, readonly (readonly [SettingKey, (c: CarConfig) => boolean])[]>> = {
  block: [
    ['cylinders', always], ['layout', always],
    ['sharedPins', (c) => c.layout === 'v' && !isTwoStroke(c) && [2, 6, 10].includes(c.cylinders)],
    ['crossPins', (c) => c.layout === 'inline' && !isTwoStroke(c) && (c.cylinders === 2 || c.cylinders === 4)],
    ['displacementCc', always], ['boreMm', piston], ['stroke', piston], ['redlineRpm', always], ['cycle', piston], ['reedValves', isTwoStroke], ['idleRpm', always], ['flywheelPercent', always],
  ],
  combustion: [['fuel', valves], ['compressionRatio', always], ['fuelGrade', spark], ['prechamber', (c) => piston(c) && leanCapable(c)]],
  valvetrain: [['camshaft', valves], ['camDurationDeg', valves], ['camLiftMm', valves], ['lobeSeparationDeg', valves], ['intakeClosingDeg', valves], ['valveTiming', valves], ['valveSprings', valves]],
  fueling: [
    ['fuelSystem', spark], ['dieselInjection', isDiesel], ['egr', piston],
    ['particulateFilter', (c) => isDiesel(c) || c.fuelSystem === 'direct'], ['airFilter', always],
  ],
  charging: [
    ['aspiration', (c) => !isTwoStroke(c)], ['boostBar', charged], ['turboSize', turbo], ['turboRelease', turbo],
    ['turboPipeMm', (c) => turbo(c) && !isTwin(c)], ['antiLag', (c) => turbo(c) && !isTwin(c) && spark(c)], ['turboLayout', turbo],
    ['superchargerKind', (c) => c.aspiration === 'supercharger' || (turbo(c) && c.turboLayout === 'twincharger')], ['variableGeometry', turbo],
    // Il faut deux cylindres par turbine pour remplir deux entrées.
    ['twinScroll', (c) => turbo(c) && c.cylinders >= (c.turboLayout === 'twin_parallel' || c.turboLayout === 'twin_sequential' ? 4 : 2)],
    ['electricTurboKw', (c) => turbo(c) && !isTwin(c)],
    ['openWastegate', (c) => turbo(c) && !c.variableGeometry], ['boostControl', turbo],
    ['intercooler', charged], ['waterInjection', spark], ['nitrousKw', spark],
  ],
  ecu: [
    ['ignitionOffsetDeg', spark], ['fullLoadLambda', (c) => spark(c) && !carburetted(c)], ['leanLambda', leanCapable],
    ['fuelFlowKgH', metered], ['fuelFlowRpm', (c) => metered(c) && c.fuelFlowKgH !== 0],
    ['revLimiter', always], ['launchRpm', always], ['flatShift', always], ['tractionControl', always],
  ],
  exhaust: [['exhaust', always], ['mufflerPercent', (c) => MUFFLED.includes(c.exhaust)], ['headers', valves], ['routing', always], ['pops', spark]],
  gearbox: [
    ['box', always], ['boxKind', always], ['boxGears', (c) => !rollers(c)], ['boxFamily', always], ['boxFinal', always],
    ['boxRollerG', rollers], ['boxClutchIn', rollers], ['boxContraSpring', rollers],
    ['boxTeeth', gears], ['boxHelix', (c) => gears(c) && c.boxTeeth === 'helical'], ['boxModule', gears], ['boxLimit', always], ['boxFlywheel', gears],
  ],
  car: [['drive', always], ['placement', always], ['insulation', always], ['massKg', always], ['rimInch', always], ['tyre', always], ['dragArea', always], ['downforceArea', always]],
  conditions: [['ambientC', always], ['altitudeM', always], ['startTemp', always], ['oilGrade', always]],
};
export const SECTION_IDS = Object.keys(SECTIONS) as SectionId[];
/** Sur une moto ou une monoplace, il n'y a qu'une place pour le moteur, la roue arrière pousse, la tête est dehors, et les jantes sont les siennes. */
export const CLOSED_ONLY: ReadonlySet<SettingKey> = new Set<SettingKey>(['drive', 'placement', 'insulation', 'rimInch']);
/** Les réglages d'une section qui ont un objet sur cette voiture ; `open`, une carrosserie à ciel ouvert. */
export const settingsOf = (section: SectionId, c: CarConfig, open = false): SettingKey[] => SECTIONS[section].filter(([key, when]) => when(c) && !(open && CLOSED_ONLY.has(key))).map(([key]) => key);

/** Les valeurs qu'un choix propose sur cette voiture. */
export function valuesOf(key: ChoiceKey, c: CarConfig): readonly string[] {
  // La chambre de détente est faite pour un deux-temps : ailleurs, elle ne se propose que si elle y est déjà.
  if (key === 'exhaust') return CHOICES.exhaust.filter((v) => v !== 'expansion' || c.cycle === 'two_stroke' || c.exhaust === 'expansion');
  // Un seul cylindre : ni V, ni plat. Deux poulies : celles de série, ou les siennes.
  if (key === 'layout' && c.cylinders === 1) return ['inline', 'rotary'];
  if (key === 'boxFamily' && hasPulleys(c)) return ['matched', 'custom'];
  // Un pont relie deux lignes : sans elles, il ne change rien.
  if (key === 'routing') return CHOICES.routing.filter((v) => (v !== 'h' && v !== 'x') || twoLines(c) || c.routing === v);
  return CHOICES[key];
}
export const cylindersOf = (c: CarConfig): readonly number[] => (isRotary(c) ? ROTORS : isTwoStroke(c) ? CYLINDERS.filter((n) => n <= TWO_STROKE_MOST) : CYLINDERS);
/** Les nombres de rapports à choisir ; 0, celui de la voiture. */
export const GEARS: readonly number[] = [0, 3, 4, 5, 6, 7, 8];

/**
 * Les bornes d'un nombre sur cette voiture : un diesel ne s'allume plus sous 14:1, un rotor n'a plus de creux au-delà de 11,9:1, une bougie n'enflamme pas un
 * mélange aussi pauvre qu'une préchambre, un monocylindre descend à 49 cm³, et la réduction d'un scooter n'est pas un pont de voiture.
 */
export function boundsOf(key: NumberKey, c: CarConfig): Bounds {
  const b: Bounds = NUMBERS[key];
  switch (key) {
    case 'compressionRatio': return isDiesel(c) ? { ...b, min: 14 } : isRotary(c) ? { ...b, max: 11.9 } : b;
    case 'displacementCc': return ccBounds(c);
    case 'boreMm': return c.cylinders === 1 ? SINGLE.boreMm : SEVERAL_BORE;
    case 'fullLoadLambda': return { ...b, max: leanCapable(c) ? leanLimit(c) : 1.1 };
    case 'leanLambda': return { ...b, max: leanLimit(c) };
    case 'boxFinal': return c.boxKind === 'rollers' ? PULLEYS.rollerFinal : b;
    case 'boxLimit': return c.boxKind === 'rollers' ? PULLEYS.rollerLimit : b;
    default: return b;
  }
}
/** Les bornes d'un rapport sur mesure : celui d'une paire de pignons, ou l'un des deux bouts d'une paire de poulies. */
export const ratioBounds = (c: Pick<CarConfig, 'boxKind'>, k: number): Bounds => (!hasPulleys(c) ? RATIO : k === 0 ? PULLEYS.cvtLow : c.boxKind === 'cvt' ? PULLEYS.cvtHigh : PULLEYS.rollerHigh);

/** Ce qu'on sait de la voiture par la physique, pour partir de ce qu'elle a. */
export interface Known {
  gears: number;
  torqueNm?: number;
  /** Le régime de la puissance maximale. */
  powerRpm?: number;
  finalDrive?: number;
}
/** La valeur d'où part un nombre qu'on choisit à la place du calcul de la bibliothèque : à peu près la sienne. */
export function startOf(key: NumberKey, c: CarConfig, known: Known): number {
  const natural = c.aspiration === 'natural', power = known.powerRpm || 0.9 * c.redlineRpm;
  /** Le couple que la boîte admet : une marge sur celui du moteur (`designGearbox`, core/src/gearbox.cpp). */
  const limit = c.boxLimit || (c.boxKind === 'converter' || c.boxKind === 'cvt' ? 2.4 : c.boxKind === 'rollers' ? 1.3 : 1.7) * (known.torqueNm ?? 250);
  const start: Partial<Record<NumberKey, number>> = {
    compressionRatio: isDiesel(c) ? 18 : isTwoStroke(c) ? 7.5 : isRotary(c) ? (natural ? 9.4 : 8.5) : natural ? 10.5 : 9.5,
    camDurationDeg: 250, camLiftMm: 10, lobeSeparationDeg: 112,
    fullLoadLambda: natural ? 0.88 : 0.82,
    leanLambda: 1.4, fuelFlowKgH: 100, fuelFlowRpm: Math.round((0.8 * c.redlineRpm) / 100) * 100,
    // Un variateur à galets se dimensionne sur le couple et le régime de puissance (core/src/roller_variator.cpp) ; ici, à partir du scooter de série.
    boxRollerG: 6.3 * Math.sqrt((known.torqueNm ?? 4) / 4.1) * (7250 / power) ** 2,
    boxClutchIn: 0.44 * power,
    boxContraSpring: 100,
    idleRpm: c.redlineRpm > 10000 ? 1300 : 800,
    launchRpm: Math.min(4000, Math.round((0.6 * c.redlineRpm) / 100) * 100),
    boxFinal: known.finalDrive ?? (c.boxKind === 'cvt' ? 4.83 : c.boxKind === 'rollers' ? 11.93 : 3.9),
    boxHelix: 28,
    dragArea: 0.5, downforceArea: 0.3,
    boxLimit: limit,
    boxModule: (70 * Math.cbrt(limit / 300)) / (c.boxTeeth === 'spur' ? 22 : 28),
  };
  const b = boundsOf(key, c), v = start[key] ?? c[key];
  return clamp(round(Math.round(v / b.step) * b.step), b.min, b.max);
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));
const round = (v: number): number => Math.round(v * 1e4) / 1e4;

// ── Régler ──

/** Un réglage change : ce qui va avec suit, et le reste ne bouge pas. */
export function put(c: CarConfig, key: SettingKey, value: string | number | boolean, known: Known, base?: CarConfig): CarConfig {
  const next: CarConfig = { ...c };
  // Revenir au cran de la course d'origine rend sa cylindrée exacte, que le pas du curseur n'atteint pas toujours.
  if (key === 'stroke') next.displacementCc = base && base.boreMm === c.boreMm && base.cylinders === c.cylinders && strokeNotch(base) === value ? base.displacementCc : withStroke(c, Number(value));
  else if (key === 'box') Object.assign(next, value ? BOXES[value as BoxId] : Object.fromEntries(BOX_KEYS.map((k) => [k, DEFAULTS[k]])));
  else (next as unknown as Record<string, unknown>)[key] = value;
  // Un nombre de cylindres que la disposition n'a pas (un VR à 8, un six en ligne à 16) : elle devient un V.
  if (key === 'cylinders') Object.assign(next, resized(c, next.cylinders), { layout: layoutFor(c.layout, next.cylinders) });
  // D'un variateur à des pignons, les rapports sur mesure ne veulent plus dire la même chose ; ni le pont, d'un scooter à une voiture.
  if (key === 'boxKind' && pulleysOf(c) !== pulleysOf(next)) {
    const back: ConfigKey[] = ['boxFamily', 'boxRatios', 'boxGears'];
    if (c.boxKind === 'rollers' || next.boxKind === 'rollers') back.push('boxFinal', 'boxLimit', 'boxRollerG', 'boxClutchIn', 'boxContraSpring');
    // Vers le genre de boîte du préréglage, ce sont les siens ; sinon, ceux que calcule la bibliothèque.
    const from = base && pulleysOf(base) === pulleysOf(next) ? base : DEFAULTS;
    Object.assign(next, Object.fromEntries(back.map((k) => [k, from[k]])));
  }
  // Sur mesure, on part des rapports qu'on avait : rien ne saute. Le nombre de rapports et leurs valeurs vont ensemble.
  if (key === 'boxFamily') next.boxRatios = value === 'custom' ? c.boxRatios || written(hasPulleys(c) ? pulleyEnds(c) : gearRatios(c, known.gears)) : '';
  if (key === 'boxGears' && tied(c)) {
    const ratios = ratiosOf(c), last = ratios[ratios.length - 1];
    if (next.boxGears === 0) next.boxFamily = 'matched';
    else next.boxRatios = written(Array.from({ length: next.boxGears }, (_, k) => ratios[k] ?? Math.max(RATIO.min, last * 0.85 ** (k - ratios.length + 1))));
  }
  return coherent(next);
}
const pulleysOf = (c: CarConfig): string => (hasPulleys(c) ? c.boxKind : '');
/** Des pignons sur mesure : leur nombre et leurs valeurs vont ensemble. */
const tied = (c: CarConfig): boolean => c.boxFamily === 'custom' && !hasPulleys(c);
/** D'un monocylindre à plusieurs, ou l'inverse, chaque cylindre garde sa taille, autant que les bornes le permettent ; sinon, la cylindrée reste. */
function resized(c: CarConfig, cylinders: number): Pick<CarConfig, 'cylinders' | 'displacementCc' | 'boreMm'> {
  if (cylinders === c.cylinders || (cylinders !== 1 && c.cylinders !== 1)) return { cylinders, displacementCc: c.displacementCc, boreMm: c.boreMm };
  const { step } = ccBounds({ cylinders });
  return { cylinders, displacementCc: Math.round(((c.displacementCc / c.cylinders) * cylinders) / step) * step, boreMm: c.boreMm };
}
/** Un rapport sur mesure change ; les autres restent. */
export function putRatio(c: CarConfig, gear: number, ratio: number): CarConfig {
  const ratios = ratiosOf(c);
  ratios[gear] = ratio;
  return coherent({ ...c, boxRatios: written(ratios) });
}

/** Les champs qui reviennent ensemble avec un réglage. */
const TOGETHER: Partial<Record<SettingKey, readonly ConfigKey[]>> = { stroke: ['displacementCc'], box: BOX_KEYS, boxFamily: ['boxFamily', 'boxRatios', 'boxGears'] };
const fieldsOf = (key: SettingKey): readonly ConfigKey[] => TOGETHER[key] ?? [key as ConfigKey];
/** Un réglage reprend sa valeur du préréglage. */
export function putBack(c: CarConfig, base: CarConfig, key: SettingKey): CarConfig {
  // Sur mesure, le nombre de rapports revient avec les rapports.
  const single = (v: CarConfig): boolean => v.cylinders === 1;
  const fields = key === 'boxGears' && (tied(c) || tied(base)) ? fieldsOf('boxFamily')
    // Le genre de boîte revient avec ce qui n'a de sens que pour lui, un monocylindre avec sa taille.
    : key === 'boxKind' && pulleysOf(c) !== pulleysOf(base) ? BOX_KEYS
      : key === 'cylinders' && single(c) !== single(base) ? (['cylinders', 'layout', 'displacementCc', 'boreMm'] as const) : fieldsOf(key);
  return coherent({ ...c, ...Object.fromEntries(fields.map((k) => [k, base[k]])) });
}
/** Ce réglage n'est plus celui du préréglage. La course et la boîte toute faite se disent par ce qu'elles changent, et le nombre de rapports sur mesure par eux. */
export function isChanged(c: CarConfig, base: CarConfig, key: SettingKey): boolean {
  if (key === 'stroke' || key === 'box' || (key === 'boxGears' && tied(c))) return false;
  return c[key] !== base[key] || (key === 'boxFamily' && c.boxRatios !== base.boxRatios);
}
/** Les réglages changés qui ont un objet, section par section. */
export const changedIn = (section: SectionId, c: CarConfig, base: CarConfig, open = false): SettingKey[] => settingsOf(section, c, open).filter((key) => isChanged(c, base, key));

// ── Du préréglage à la voiture ──

type Preset = object;
/** La voiture d'un préréglage, tous ses champs écrits. */
export function baseOf(preset: Preset): CarConfig {
  const own = preset as Record<string, unknown>;
  const c: CarConfig = { ...DEFAULTS, ...Object.fromEntries(CONFIG_KEYS.filter((k) => own[k] !== undefined).map((k) => [k, own[k]])) };
  // Une seule écriture des rapports (« 1.0 », « 1 ») : la comparaison en dépend.
  return { ...c, boxRatios: written(ratiosOf(c)) };
}
export const configOf = (preset: Preset, changes: Changes = {}): CarConfig => coherent({ ...baseOf(preset), ...changes });
export const changesOf = (base: CarConfig, c: CarConfig): Changes => Object.fromEntries(CONFIG_KEYS.filter((k) => c[k] !== base[k]).map((k) => [k, c[k]]));
export const isTuned = (changes: Changes | undefined): changes is Changes => changes !== undefined && Object.keys(changes).length > 0;
/** Le nom d'une voiture : son préréglage, et ce qu'on y a changé, dans un ordre fixe. */
export const carKey = (preset: string, changes: Changes = {}): string => (isTuned(changes) ? `${preset}|${JSON.stringify(changes, Object.keys(changes).sort())}` : preset);
/** Le seul endroit qui écrit une voiture réglée au format de la bibliothèque. */
export function carJson(preset: Preset, changes: Changes = {}): Record<string, unknown> {
  const { tyre, ...car } = configOf(preset, changes), { tyre: _, ...rest } = preset as Record<string, unknown>;
  // Sans pneus à elle, la voiture prend ceux de sa carrosserie : la bibliothèque le lit à ce que le champ manque.
  return { ...rest, ...car, ...(tyre === 'body' ? {} : { tyre }) };
}

/**
 * Des écarts gardés, venus d'une autre version, d'une autre main ou d'un stockage abîmé : ce qui n'existe pas s'ignore, un nombre rentre dans ses bornes, et
 * le tout est ramené à une voiture qui existe.
 */
export function cleaned(preset: Preset, kept: unknown): Changes {
  if (typeof kept !== 'object' || kept === null || Array.isArray(kept)) return {};
  const from = kept as Record<string, unknown>, out: Record<string, unknown> = {};
  const has = (k: string): boolean => Object.hasOwn(from, k), base = baseOf(preset);
  for (const k of Object.keys(CHOICES) as ChoiceKey[]) if (has(k) && (CHOICES[k] as readonly unknown[]).includes(from[k])) out[k] = from[k];
  for (const k of SWITCHES) if (has(k) && typeof from[k] === 'boolean') out[k] = from[k];
  for (const k of Object.keys(NUMBERS) as NumberKey[]) {
    const v = has(k) ? from[k] : undefined;
    // Un préréglage va parfois plus loin que les curseurs : ses propres valeurs sont toujours bonnes.
    if (typeof v !== 'number' || !Number.isFinite(v) || v === base[k]) continue;
    // Le nombre de cylindres vient d'abord : la cylindrée et l'alésage en dépendent.
    const b: Bounds = k === 'cylinders' ? NUMBERS.cylinders : boundsOf(k, { ...base, ...out } as CarConfig);
    out[k] = b.zero && v === 0 ? 0 : clamp(b.whole ? Math.round(v) : round(v), b.min, b.max);
  }
  if (has('boxRatios') && typeof from.boxRatios === 'string') {
    const kind = { ...base, ...out } as CarConfig;
    const ratios = ratiosOf({ boxRatios: from.boxRatios }).slice(0, hasPulleys(kind) ? 2 : NUMBERS.boxGears.max).map((r, k) => clamp(r, ratioBounds(kind, k).min, ratioBounds(kind, k).max));
    if (ratios.length >= 2) out.boxRatios = written(ratios);
  }
  return changesOf(base, coherent({ ...base, ...out }));
}
