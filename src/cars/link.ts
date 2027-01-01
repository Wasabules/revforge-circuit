// Le lien de partage du simulateur (`…#m=4.inline.1998…~voiture~boîte~réglages`), lu en une voiture du jeu : sa carrosserie, le préréglage qui lui ressemble le
// plus et ce qui en diffère. Son format est celui d'`encodeConfig` (web/src/lib/config.ts du dépôt de Revforge), que les liens déjà partagés figent : on n'y
// change rien ici. Ce qu'on ne reconnaît pas s'ignore, un nombre rentre dans ses bornes (`cleaned`). Sans DOM.
import { CAR_ENGINES, presetOf } from './library.ts';
import { BODY_IDS, isOpen, type BodyId } from './physics.ts';
import { CHOICES, CLOSED_ONLY, DEFAULTS, SWITCHES, baseOf, cleaned, type ConfigKey } from './tuning.ts';

/** Un lien qu'on ne monte pas : illisible, ou celui d'une voiture électrique, que le jeu n'a pas. */
export type Refused = 'unreadable' | 'electric';
export interface Linked {
  body: BodyId;
  engine: string;
  changes: ReturnType<typeof cleaned>;
}

/** Les codes du dernier groupe du lien, écrits `code=valeur` : `TUNING_FIELDS` du site. */
export const CODES: Readonly<Record<string, ConfigKey>> = {
  amb: 'ambientC', alt: 'altitudeM', start: 'startTemp', cr: 'compressionRatio', grade: 'fuelGrade', adv: 'ignitionOffsetDeg', lambda: 'fullLoadLambda', lim: 'revLimiter', launch: 'launchRpm',
  flat: 'flatShift', tc: 'tractionControl', dinj: 'dieselInjection', egr: 'egr', dpf: 'particulateFilter', dur: 'camDurationDeg', lift: 'camLiftMm', lsa: 'lobeSeparationDeg', vvt: 'valveTiming',
  springs: 'valveSprings', turbos: 'turboLayout', vgt: 'variableGeometry', bc: 'boostControl', ic: 'intercooler', water: 'waterInjection', nos: 'nitrousKw', cycle: 'cycle', oil: 'oilGrade',
  dump: 'openWastegate', pins: 'sharedPins', hdr: 'headers', scroll: 'twinScroll', muf: 'mufflerPercent', cross: 'crossPins', idle: 'idleRpm', fly: 'flywheelPercent', eturbo: 'electricTurboKw',
  ivc: 'intakeClosingDeg', reed: 'reedValves', pre: 'prechamber', lean: 'leanLambda', flow: 'fuelFlowKgH', flowrpm: 'fuelFlowRpm',
};
/** Les deux groupes où c'est la place qui dit le réglage ; une place vide, ou qui manque à un vieux lien, laisse le défaut. */
const CAR: readonly ConfigKey[] = ['placement', 'insulation', 'routing', 'turboSize', 'superchargerKind', 'antiLag', 'turboPipeMm', 'camshaft', 'airFilter', 'fuelSystem', 'tyre', 'dragArea', 'downforceArea'];
const BOX: readonly ConfigKey[] = ['boxKind', 'boxGears', 'boxFamily', 'boxFinal', 'boxTeeth', 'boxHelix', 'boxModule', 'boxLimit', 'boxFlywheel', 'boxRatios', 'boxRollerG', 'boxClutchIn', 'boxContraSpring'];

type Fields = Partial<Record<ConfigKey, unknown>>;
/** Pose un réglage écrit dans un lien, du type qu'il a dans le jeu ; une valeur que le jeu n'a pas laisse le défaut. */
function read(out: Fields, key: ConfigKey, text: string | undefined): void {
  if (text === undefined || text === '') return;
  if (key === 'boxRatios') out[key] = text.replaceAll('_', ',');
  else if (Object.hasOwn(CHOICES, key)) {
    if ((CHOICES[key as keyof typeof CHOICES] as readonly string[]).includes(text)) out[key] = text;
  } else if ((SWITCHES as readonly string[]).includes(key)) {
    if (text === '0' || text === '1') out[key] = text === '1';
  } else if (Number.isFinite(Number(text))) out[key] = Number(text);
}

/** Ce que porte ce texte : un lien entier, sa fin (`#m=…`), ou la configuration seule. */
function configIn(text: string): string {
  const at = text.indexOf('#m='), raw = (at < 0 ? text : text.slice(at + 3)).trim();
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}
/** L'adresse d'une page apporte-t-elle une voiture ? */
export const carries = (hash: string): boolean => hash.startsWith('#m=');

export function readLink(text: string): Linked | Refused {
  const [motor, car, box, tuning] = configIn(text).split('~');
  if (motor === 'electric') return 'electric';
  const parts = motor.split('.'), out: Fields = {};
  // Le champ du milieu, un ancien multiplicateur de régime, peut contenir un point : on lit par les deux bouts.
  if (parts.length < 11 || !/^\d+$/.test(parts[0])) return 'unreadable';
  (['cylinders', 'layout', 'displacementCc', 'boreMm', 'redlineRpm', 'exhaust', 'aspiration', 'fuel'] as const).forEach((key, k) => read(out, key, parts[k]));
  read(out, 'pops', parts[parts.length - 2]);
  read(out, 'turboRelease', parts[parts.length - 1]);

  let body: BodyId = 'city';
  // Les premiers liens n'avaient pas de voiture : celle du site est une citadine. « twin_screw » contient le séparateur.
  const [main, ...rest] = (car || 'city.1100.15.front').replace('_twin_screw', '_twin-screw').split('_');
  // La pression de suralimentation peut contenir un point : tout ce qui suit la transmission est à elle.
  const [shell, mass, rim, drive, ...boost] = main.split('.');
  if (!BODY_IDS.includes(shell as BodyId)) return 'unreadable';
  body = shell as BodyId;
  read(out, 'massKg', mass);
  read(out, 'rimInch', rim);
  read(out, 'drive', drive);
  read(out, 'boostBar', boost.join('.'));
  CAR.forEach((key, k) => read(out, key, rest[k]?.replace('twin-screw', 'twin_screw')));
  // Les pneus toutes saisons sont le défaut du site, qui ne les écrit que pour tenir la place : ceux de la carrosserie, comme sur un préréglage.
  if (out.tyre === 'touring') delete out.tyre;
  const gearbox = box ? box.split(',') : [];
  BOX.forEach((key, k) => read(out, key, gearbox[k]));
  for (const pair of tuning ? tuning.split(',') : []) {
    const [code, value] = pair.split('=');
    if (Object.hasOwn(CODES, code)) read(out, CODES[code], value);
  }

  // Le lien ne dit pas de quel préréglage il part : celui de cette carrosserie où il y a le moins à changer. Un préréglage tel quel se retrouve donc tel quel.
  const whole = { ...DEFAULTS, ...out };
  const [nearest] = CAR_ENGINES[body].map((engine) => {
    const preset = presetOf(engine), base = baseOf(preset);
    // Sur une moto ou une monoplace, ces réglages-là ne se choisissent pas : ils restent ceux du préréglage.
    const own = isOpen(body) ? Object.fromEntries([...CLOSED_ONLY].map((key) => [key, base[key as ConfigKey]])) : {};
    return { body, engine, changes: cleaned(preset, { ...whole, ...own }) };
  }).sort((a, b) => Object.keys(a.changes).length - Object.keys(b.changes).length);
  return nearest;
}
