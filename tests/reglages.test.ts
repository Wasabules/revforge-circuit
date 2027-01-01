// Les réglages d'une voiture (src/cars/tuning.ts) : les mêmes que ceux du site et du lecteur de la bibliothèque, chacun entendu par la physique et par le
// son, ramenés à une voiture qui existe, gardés sans jamais casser le démarrage.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { BODY_IDS, CAR_ENGINES, readPhysics } from '../src/cars/index.ts';
import { carSource, presetOf } from '../src/cars/library.ts';
import {
  BOXES, BOX_KEYS, CHOICES, CONFIG_KEYS, CYLINDERS, DEFAULTS, NUMBERS, RATIO, ROTORS, SECTIONS, SECTION_IDS, SINGLE, STROKE, SWITCHES, PULLEYS, baseOf, boundsOf, boxOf, carJson, carKey, changedIn, changesOf, cleaned, coherent, configOf, cylindersOf, gearRatios,
  isChanged, isTuned, put, putBack, putRatio, ratioBounds, ratiosOf, settingsOf, startOf, strokeBounds, strokeNotch, strokeOf, valuesOf, withStroke,
  type Bounds, type CarConfig, type Changes, type ChoiceKey, type NumberKey, type SettingKey, type SwitchKey,
} from '../src/cars/tuning.ts';
import { NAME_MOST, SAVED_MOST, readTunings, save, writeTunings, type Tunings } from '../src/game/garage/store.ts';
import { finalDriveOf, measure } from '../src/game/garage/measure.ts';
import { CarHost, vehicleOptions } from '../src/game/physics/carHost.ts';
import { TEXTS } from '../src/game/ui/i18n.ts';
import type { RevforgeVehicle, VehicleOptions } from '#revforge';
import { bareMap, library } from './jeu-outils.ts';

const rf = await library();
const terrain = rf.createFlatTerrain();
const ENGINES = BODY_IDS.flatMap((b) => CAR_ENGINES[b]);
const KNOWN = { gears: 6, torqueNm: 250, finalDrive: 3.9 };

// ── Face à Revforge ──

const repo = process.env.REVFORGE ?? fileURLToPath(new URL('../../revforge', import.meta.url));
const source = (f: string): string => readFileSync(`${repo}/${f}`, 'utf8');
const near = existsSync(`${repo}/core/src/preset_reader.cpp`);

describe.runIf(near)('comme dans le dépôt de Revforge', () => {
  const reader = near ? source('core/src/preset_reader.cpp') : '', site = near ? source('web/src/lib/config.ts') : '';
  const names = (text: string): string[] => [...text.matchAll(/"(\w+)"/g)].map((m) => m[1]);
  /** La table du lecteur et le tableau du site de chaque choix. */
  const TABLES: Record<ChoiceKey, [string, string]> = {
    layout: ['kLayouts', 'LAYOUTS'], cycle: ['kCycles', 'ENGINE_CYCLES'], fuel: ['kFuels', 'FUELS'], fuelGrade: ['kFuelGrades', 'FUEL_GRADES'], prechamber: ['kPrechambers', 'PRECHAMBERS'], camshaft: ['kCamshafts', 'CAMSHAFTS'], valveTiming: ['kValveTimings', 'VALVE_TIMINGS'],
    valveSprings: ['kValveSprings', 'VALVE_SPRINGS'], fuelSystem: ['kFuelSystems', 'FUEL_SYSTEMS'], dieselInjection: ['kDieselInjections', 'DIESEL_INJECTIONS'], airFilter: ['kAirFilters', 'AIR_FILTERS'], aspiration: ['kAspirations', 'ASPIRATIONS'],
    turboSize: ['kTurboSizes', 'TURBO_SIZES'], turboRelease: ['kReleases', 'RELEASES'], antiLag: ['kAntiLags', 'ANTI_LAGS'], turboLayout: ['kTurboLayouts', 'TURBO_LAYOUTS'], superchargerKind: ['kSuperchargers', 'SUPERCHARGER_KINDS'],
    boostControl: ['kBoostControls', 'BOOST_CONTROLS'], intercooler: ['kIntercoolers', 'INTERCOOLERS'], revLimiter: ['kRevLimiters', 'REV_LIMITERS'], tractionControl: ['kTractions', 'TRACTION_CONTROLS'], exhaust: ['kExhausts', 'EXHAUSTS'],
    headers: ['kHeaders', 'HEADERS'], routing: ['kRoutings', 'ROUTINGS'], pops: ['kPops', 'POPS'], boxKind: ['kGearboxes', 'BOX_KINDS'], boxFamily: ['kFamilies', 'BOX_FAMILIES'], boxTeeth: ['kTeeth', 'BOX_TEETH'], boxFlywheel: ['kFlywheels', 'BOX_FLYWHEELS'],
    drive: ['kDrives', 'DRIVES'], placement: ['kPlacements', 'PLACEMENTS'], insulation: ['kInsulations', 'INSULATIONS'], tyre: ['kTyres', 'TYRES'], startTemp: ['kStartTemps', 'START_TEMPS'], oilGrade: ['kOilGrades', 'OIL_GRADES'],
  };
  /** Ce que la bibliothèque lit et que le jeu ne montre pas : le réducteur d'une électrique. */
  const APART: Partial<Record<ChoiceKey, string[]>> = { boxKind: ['reducer'] };
  /** Ce que le jeu ajoute : les pneus de la carrosserie, qu'un fichier dit en n'en disant rien. */
  const ADDED: Partial<Record<ChoiceKey, string[]>> = { tyre: ['body'] };

  test.each(Object.keys(CHOICES) as ChoiceKey[])('%s a toutes ses valeurs', (key) => {
    const [cpp, ts] = TABLES[key];
    const read = names(new RegExp(`constexpr Choice<\\w+> ${cpp}\\[\\] = \\{([\\s\\S]*?)\\};`).exec(reader)![1]);
    const values = CHOICES[key].filter((v) => !ADDED[key]?.includes(v));
    expect([...values].sort()).toEqual(read.filter((v) => !APART[key]?.includes(v)).sort());
    const table = new RegExp(`export const ${ts}:[^\\n]*= \\[\\n([\\s\\S]*?)\\n\\];`).exec(site)![1];
    const shown = [...table.matchAll(/value: '(\w+)'/g)].map((m) => m[1]);
    // Le départ se montre du plus chaud au plus froid ; le reste, dans l'ordre du site.
    if (key === 'startTemp') expect([...values].sort()).toEqual(shown.sort());
    else expect(values).toEqual(shown);
  });

  test('les bornes, les cylindres et les boîtes sont ceux du site', () => {
    const at = (key: string): Bounds => {
      const m = new RegExp(`\\b${key}: \\{ min: (-?[\\d.]+), max: ([\\d.]+), step: ([\\d.]+) \\}`).exec(site)!;
      return { min: Number(m[1]), max: Number(m[2]), step: Number(m[3]) };
    };
    const stroke = source('web/src/lib/stroke.ts');
    const limits = (name: string): Bounds => {
      const m = new RegExp(`\\b${name} = \\{ min: ([\\d.]+), max: ([\\d.]+), step: ([\\d.]+) \\}`).exec(stroke)!;
      return { min: Number(m[1]), max: Number(m[2]), step: Number(m[3]) };
    };
    for (const key of Object.keys(NUMBERS) as NumberKey[]) {
      if (key === 'cylinders') continue;
      const { min, max, step }: Bounds = NUMBERS[key];
      expect({ min, max, step }, key).toEqual(key === 'displacementCc' ? limits('DISPLACEMENT_LIMITS') : at(key));
    }
    expect(RATIO).toEqual(at('boxRatio'));
    expect(STROKE).toEqual(limits('STROKE_LIMITS'));
    for (const key of Object.keys(PULLEYS) as (keyof typeof PULLEYS)[]) {
      const { min, max, step } = PULLEYS[key];
      expect({ min, max, step }, key).toEqual(at(key));
    }
    // Un monocylindre a ses propres bornes ; les autres, un alésage d'au moins 60 mm.
    for (const [key, name] of [['displacementCc', 'SINGLE_DISPLACEMENT'], ['boreMm', 'SINGLE_BORE'], ['stroke', 'SINGLE_STROKE']] as const) {
      const { min, max, step } = SINGLE[key];
      expect({ min, max, step }, key).toEqual(limits(name));
    }
    const { min, max, step } = boundsOf('boreMm', DEFAULTS);
    expect({ min, max, step }).toEqual(limits('BORE_LIMITS'));
    expect(`[${CYLINDERS.join(', ')}]`).toBe(/export const CYLINDERS = (\[.*\]);/.exec(site)![1]);
    expect(`[${ROTORS.join(', ')}]`).toBe(/ROTOR_COUNTS[^=]*= (\[.*\]);/.exec(source('web/src/lib/rotary.ts'))![1]);
    const models = [...site.matchAll(/settings: \{ (boxKind: .*) \} \},/g)].map((m) => Object.fromEntries(m[1].split(/, (?=box)/).map((f) => {
      const [k, v] = f.split(': ');
      return [k, v.startsWith("'") ? v.slice(1, -1) : Number(v)];
    })));
    // Une boîte à pignons montée à la place d'un variateur remet ses galets d'origine : le jeu l'écrit, le site s'en passe.
    expect(Object.values(BOXES)).toEqual(models.map((m) => ({ boxRollerG: 0, boxClutchIn: 0, boxContraSpring: 0, ...m })));
  });

  test('un champ absent prend le défaut de la bibliothèque', () => {
    const enums = Object.fromEntries((Object.keys(CHOICES) as ChoiceKey[]).flatMap((key) => {
      const body = new RegExp(`constexpr Choice<\\w+> ${TABLES[key][0]}\\[\\] = \\{([\\s\\S]*?)\\};`).exec(reader)![1];
      return [...body.matchAll(/\{"(\w+)",\s*([\w:]+)\}/g)].map((m) => [m[2], m[1]]);
    }));
    const value = (text: string): unknown => (text in enums ? enums[text] : text === 'true' ? true : text === 'false' ? false : text === '{}' ? '' : Number(text.replace('f', '')));
    const block = (name: string): string => reader.slice(reader.indexOf(`${name}() {`), reader.indexOf('\n}', reader.indexOf(`${name}() {`)));
    const engine = Object.fromEntries([...block('scriptEngineDefaults').matchAll(/ e\.(\w+) = ([^;]+);/g)].map((m) => [m[1], value(m[2])]));
    const BOX: Record<string, keyof CarConfig> = { kind: 'boxKind', gears: 'boxGears', family: 'boxFamily', ratios: 'boxRatios', finalDrive: 'boxFinal', form: 'boxTeeth', helixDeg: 'boxHelix', moduleMm: 'boxModule', limitNm: 'boxLimit', flywheel: 'boxFlywheel', rollerG: 'boxRollerG', clutchInRpm: 'boxClutchIn', contraSpring: 'boxContraSpring' };
    const box = Object.fromEntries([...block('scriptGearboxDefaults').matchAll(/ g\.(\w+) = ([^;]+);/g)].map((m) => [BOX[m[1]], value(m[2])]));
    expect(Object.keys(engine).length).toBeGreaterThan(50);
    const { revMultiplier, ...known } = engine;
    expect(revMultiplier).toBe(0);
    // La voiture est toujours écrite en entier dans un préréglage : elle n'a pas de défaut à tenir.
    const { drive, placement, insulation, massKg, rimInch, tyre, dragArea, downforceArea, ...rest } = DEFAULTS;
    void [drive, placement, insulation, massKg, rimInch, tyre, dragArea, downforceArea];
    expect({ ...known, ...box }).toEqual(rest);
  });

  test('les rapports d’une boîte sont ceux de gearbox.cpp', () => {
    const cpp = source('core/src/gearbox.cpp');
    for (const n of [5, 6, 7, 8]) {
      const table = new RegExp(`kRoad${n}\\{([^}]*)\\}`).exec(cpp)![1].split(',').map((v) => parseFloat(v));
      expect(gearRatios({ boxFamily: 'matched', boxRatios: '' }, n)).toEqual(table);
    }
    for (const [family, name] of [['matched', 'kMatchedShape'], ['short', 'kShortShape'], ['close', 'kCloseShape'], ['long', 'kLongShape']] as const) {
      const [first, top] = new RegExp(`${name}[^{]*\\{([^}]*)\\}`).exec(cpp)![1].split(',').map((v) => parseFloat(v));
      const r = gearRatios({ boxFamily: family, boxRatios: '' }, 4);
      expect(r[0], family).toBeCloseTo(first, 6);
      expect(r[3], family).toBeCloseTo(top, 6);
    }
  });
});

// ── Du préréglage à la voiture ──

/**
 * Tout ce qu'on sait d'une voiture : son montage, puis, sur un trajet où chaque pièce a son mot à dire, ses jauges et le son de l'habitacle, fait comme dans
 * le jeu (sim/runner.ts, le worklet) des octets que donne le véhicule. Une somme, pour comparer.
 */
function traceOf(v: RevforgeVehicle, most = Infinity): string {
  const hash = createHash('sha1').update(JSON.stringify(v.mount));
  const voice = rf.createSound({ preset: 'city_14', sampleRate: 48000 });
  voice.setListener('cabin');
  voice.pushSetup(v.soundSetup());
  // Au ralenti, un départ lancé frein et gaz, pied au plancher jusqu'au rupteur, un lever de pied, un filet de gaz ; et ce qu'on écoute de chacun, à la fin.
  const legs: [seconds: number, throttle: number, brake: number, heard: number][] = [[0.6, 0, 1, 0.1], [0.8, 1, 1, 0.1], [6, 1, 0, 0.1], [0.6, 0, 0, 0.6], [1, 0.3, 0, 0.1]];
  for (const [seconds, throttle, brake, heard] of legs.slice(0, most)) {
    const n = Math.round(seconds / 0.005);
    for (let k = 0; k < n; k++) {
      v.stepAlone(0.005, { steeringWheelRad: 0, throttle, brake }, terrain);
      if (n - k > heard / 0.005) continue;
      voice.pushFrame(v.soundFrame());
      for (const side of voice.render(240)) hash.update(new Uint8Array(side.buffer, side.byteOffset, side.byteLength));
    }
    hash.update(JSON.stringify(v.carState()));
  }
  voice.destroy();
  return hash.digest('hex');
}
function trace(options: VehicleOptions, most?: number): string {
  const v = rf.createVehicle(options);
  try {
    return traceOf(v, most);
  } finally {
    v.destroy();
  }
}

test.each(ENGINES)('%s : écrite en entier, la voiture d’origine reste la même', (id) => {
  const preset = presetOf(id), base = baseOf(preset);
  expect(coherent(base)).toEqual(base);
  expect(configOf(preset)).toEqual(base);
  expect(changesOf(base, configOf(preset))).toEqual({});
  expect(trace({ json: carJson(preset) }, 3)).toBe(trace({ preset: id }, 3));
  // Chaque réglage montré a sa valeur parmi celles qu'on propose, sauf ce qu'un préréglage pousse plus loin que le site.
  for (const s of SECTION_IDS) for (const key of settingsOf(s, base)) if (Object.hasOwn(CHOICES, key)) expect(valuesOf(key as ChoiceKey, base), key).toContain(base[key as ChoiceKey]);
  expect(cylindersOf(base)).toContain(base.cylinders);
});

/** Une voiture où ce réglage a un objet. */
function carWith(key: SettingKey): { id: string; changes: Changes } {
  // Une huile ne se distingue que moteur froid ; un carburant, que près du cliquetis ; une pression par rapport, qu'au-delà de ce que passent les pneus ; un pont,
  // qu'entre deux lignes ; un débitmètre, que sur un moteur qui brûle davantage ; une préchambre, que sur un mélange pauvre ; et des galets, que dans leur variateur.
  const changes: Changes = key === 'oilGrade' ? { startTemp: 'cold', ambientC: -5 } : key === 'fuelGrade' ? { compressionRatio: 13 } : key === 'boostControl' ? { boostBar: 2.4 } : key === 'routing' ? { layout: 'boxer', turboLayout: 'twin_parallel' } : key === 'prechamber' ? { prechamber: 'active', leanLambda: 2.2 } : key.startsWith('fuelFlow') ? { displacementCc: 6000, boostBar: 3, fuelFlowKgH: 100 } : {};
  const tries: Changes[] = [changes, { layout: 'v', cylinders: 6 }, { aspiration: 'supercharger' }, { boxTeeth: 'helical' }];
  for (const c of tries) for (const id of ['hot_hatch_turbo', 'hot_hatch_na', 'diesel_four', 'v6_gt', 'v8_supercharged', 'two_stroke_triple', 'scooter_50']) if (SECTION_IDS.some((s) => settingsOf(s, configOf(presetOf(id), c)).includes(key))) return { id, changes: c };
  throw new Error(`aucune voiture n'a ${key}`);
}

describe('chaque réglage arrive dans la voiture', () => {
  const settings = SECTION_IDS.flatMap((s) => SECTIONS[s].map(([key]) => key)).filter((key) => key !== 'box' && key !== 'stroke');
  test.each(settings)('%s', (key) => {
    const { id, changes } = carWith(key), c = configOf(presetOf(id), changes);
    let values: (string | number | boolean)[];
    if (Object.hasOwn(CHOICES, key)) values = [...valuesOf(key as ChoiceKey, c)];
    else if ((SWITCHES as readonly string[]).includes(key)) values = [false, true];
    else if (key === 'cylinders') values = [...cylindersOf(c)];
    else {
      const b = boundsOf(key as NumberKey, c);
      values = [b.min, startOf(key as NumberKey, c, KNOWN), b.max].filter((v, k, all) => all.indexOf(v) === k);
      if (values.length === 2) values.push(b.min + b.step * Math.round((b.max - b.min) / b.step / 2));
    }
    const traces = values.map((v) => trace(carSource(id, changesOf(baseOf(presetOf(id)), put(c, key, v, KNOWN)))));
    const twins = values.filter((_, k) => traces.indexOf(traces[k]) !== k);
    // Sur mesure, on part des rapports qu'on avait : la même voiture, jusqu'à ce qu'on en touche un. Et cette carrosserie est livrée sur des pneus toutes saisons.
    expect(twins, `${id} : sans effet`).toEqual(key === 'boxFamily' ? ['custom'] : key === 'tyre' ? ['touring'] : []);
  });
});

test('la voiture réglée est celle qu’on conduit et qu’on entend', () => {
  const tuning: Changes = { cylinders: 6, layout: 'boxer', exhaust: 'straight', routing: 'dual', massKg: 1000, rimInch: 20 };
  const car = new CarHost(rf, { body: 'compact', tuning }, bareMap()), stock = new CarHost(rf, { body: 'compact' }, bareMap());
  // Le véhicule du jeu est la voiture écrite en entier, à l'oreille comme aux jauges : c'est de ses octets que se fait le son.
  const heard = [traceOf(car.vehicle, 3), traceOf(stock.vehicle, 3)];
  expect(heard).toEqual([trace({ json: carJson(presetOf('hot_hatch_na'), tuning), tyre: 'body' }, 3), trace({ preset: 'hot_hatch_na', tyre: 'body' }, 3)]);
  expect(heard[0]).not.toBe(heard[1]);
  expect(car.vehicle.mount.massKg).toBe(1000);
  // Et le dessin : la jante, deux sorties au lieu d'une, le bloc.
  expect(car.physics.rimRadius[0] * 2).toBeCloseTo(20 * 0.0254, 6);
  expect([stock.physics.outlets.length, car.physics.outlets.length]).toEqual([1, 2]);
  expect(car.physics.preset).toMatchObject({ id: 'hot_hatch_na', cylinders: 6, layout: 'boxer', rimInch: 20 });
  expect(car.physics).toEqual(((): unknown => {
    const { physics, vehicle } = readPhysics(rf, 'compact', undefined, tuning);
    vehicle.destroy();
    return physics;
  })());
  // Les détonations choisies à l'accueil passent par-dessus ; sans réglage, rien ne change à ce qu'on demandait avant.
  expect((vehicleOptions({ body: 'compact', tuning: { pops: 'light' }, pops: 'strong' }) as { json: { pops: string } }).json.pops).toBe('strong');
  expect(vehicleOptions({ body: 'compact', tuning: {} })).toMatchObject({ preset: 'hot_hatch_na' });
  car.vehicle.destroy();
  stock.vehicle.destroy();
});

test('un launch control se dit au tableau de bord, sans lui rien ne s’annonce', () => {
  const at = (tuning: Changes): number | undefined => {
    const { physics, vehicle } = readPhysics(rf, 'coupe', 'inline_six', tuning);
    vehicle.destroy();
    return physics.preset.launchRpm;
  };
  expect(at({ launchRpm: 4500 })).toBe(4500);
  expect(at({ massKg: 1500 })).toBe(presetOf('inline_six').launchRpm);
});

// ── La fiche ──

test('la fiche suit les réglages, et dit un moteur qui ne part pas', () => {
  const fiche = (changes: Changes): ReturnType<typeof measure> => measure(rf, carSource('hot_hatch_na', changes), terrain);
  const stock = fiche({}), big = fiche({ displacementCc: 3000 }), light = fiche({ massKg: 900 });
  expect(stock.powerKw).toBeGreaterThan(90);
  expect(big.powerKw).toBeGreaterThan(stock.powerKw * 1.2);
  expect(big.torqueNm).toBeGreaterThan(stock.torqueNm * 1.2);
  expect(light.hundredS!).toBeLessThan(stock.hundredS! - 0.5);
  expect(light.massKg).toBe(900);
  expect(fiche({ startTemp: 'cold', ambientC: -30, oilGrade: 'sae30' }).dead).toBe(true);
  // Le pont choisi se retrouve dans la mesure : c'est de là que part le curseur quand il est calculé.
  expect(finalDriveOf(fiche({ boxFinal: 5 }), gearRatios(baseOf(presetOf('hot_hatch_na')), stock.gears))).toBeCloseTo(5, 0);
});

// ── Ce qui va ensemble ──

const from = (id: string, changes: Changes = {}): CarConfig => configOf(presetOf(id), changes);

test('ce qui n’existe pas est ramené à ce qui existe', () => {
  const na = from('hot_hatch_na'), turbo = from('hot_hatch_turbo');
  expect(put(na, 'layout', 'vr', KNOWN)).toMatchObject({ layout: 'vr', cylinders: 5 });
  expect(put(na, 'layout', 'w', KNOWN)).toMatchObject({ layout: 'w', cylinders: 8 });
  expect(put(na, 'cylinders', 16, KNOWN)).toMatchObject({ layout: 'v', cylinders: 16 });
  expect(put(put(na, 'layout', 'vr', KNOWN), 'cylinders', 8, KNOWN)).toMatchObject({ layout: 'v', cylinders: 8 });
  expect(put(from('diesel_four'), 'layout', 'rotary', KNOWN)).toMatchObject({ layout: 'rotary', cylinders: 4, fuel: 'petrol' });
  expect(put(put(turbo, 'cylinders', 8, KNOWN), 'cycle', 'two_stroke', KNOWN)).toMatchObject({ cylinders: 6, aspiration: 'natural' });
  expect(put({ ...turbo, antiLag: 'air', turboPipeMm: 1500 }, 'turboLayout', 'twin_parallel', KNOWN)).toMatchObject({ antiLag: 'off', turboPipeMm: 400 });
  // Un seul cylindre n'a ni V ni plat, et la taille d'un cylindre ; revenu à quatre, le moteur retrouve la sienne.
  const one = put(put(na, 'layout', 'v', KNOWN), 'cylinders', 1, KNOWN);
  expect(one).toMatchObject({ layout: 'inline', cylinders: 1, displacementCc: Math.round(na.displacementCc / 4), boreMm: na.boreMm });
  expect(valuesOf('layout', one)).toEqual(['inline', 'rotary']);
  expect(putBack(put(na, 'cylinders', 1, KNOWN), na, 'cylinders')).toEqual(na);
  expect(coherent({ ...one, cylinders: 4, displacementCc: 49, boreMm: 40 })).toMatchObject({ displacementCc: 600, boreMm: 60 });
  // Une bougie n'enflamme pas ce que tient une préchambre alimentée.
  const lean = put(put(na, 'prechamber', 'active', KNOWN), 'leanLambda', 2.2, KNOWN);
  expect(lean).toMatchObject({ prechamber: 'active', leanLambda: 2.2 });
  expect(put(lean, 'prechamber', 'passive', KNOWN).leanLambda).toBe(1.5);
  expect(put(lean, 'prechamber', 'none', KNOWN).leanLambda).toBe(1.4);
  // Un taux d'essence sur un diesel ne s'allumerait pas ; un rotor n'a pas de creux au-delà de 11,9:1.
  expect(put({ ...na, compressionRatio: 10 }, 'fuel', 'diesel', KNOWN).compressionRatio).toBe(14);
  expect(put({ ...na, compressionRatio: 13 }, 'layout', 'rotary', KNOWN).compressionRatio).toBe(11.9);
  // De n'importe où, on arrive à une voiture qui ne bouge plus.
  for (const layout of CHOICES.layout) for (const cycle of CHOICES.cycle) for (const cylinders of CYLINDERS) for (const fuel of CHOICES.fuel) {
    const c = coherent({ ...turbo, layout, cycle, cylinders, fuel, variableGeometry: true });
    expect(coherent(c)).toEqual(c);
    expect(cylindersOf(c)).toContain(c.cylinders);
  }
});

test('un réglage sans objet disparaît', () => {
  const shown = (c: CarConfig): Set<SettingKey> => new Set(SECTION_IDS.flatMap((s) => settingsOf(s, c)));
  const na = shown(from('hot_hatch_na')), rotary = shown(from('twin_rotor_13')), diesel = shown(from('diesel_four')), two = shown(from('two_stroke_triple'));
  for (const key of ['boostBar', 'turboSize', 'antiLag', 'intercooler', 'dieselInjection', 'sharedPins'] as const) expect(na.has(key), key).toBe(false);
  for (const key of ['boreMm', 'stroke', 'cycle', 'camshaft', 'headers', 'egr'] as const) expect(rotary.has(key), key).toBe(false);
  for (const key of ['fuelSystem', 'fuelGrade', 'pops', 'ignitionOffsetDeg', 'nitrousKw'] as const) expect(diesel.has(key), key).toBe(false);
  for (const key of ['aspiration', 'camshaft', 'fuel'] as const) expect(two.has(key), key).toBe(false);
  expect(diesel.has('dieselInjection') && diesel.has('particulateFilter')).toBe(true);
  expect(valuesOf('routing', from('hot_hatch_na'))).toEqual(['single', 'dual']);
  expect(valuesOf('routing', from('v6_gt'))).toContain('x');
  expect(valuesOf('routing', from('v6_gt', { aspiration: 'turbo', routing: 'dual' }))).not.toContain('x');
  expect(valuesOf('routing', from('v6_gt', { aspiration: 'turbo', turboLayout: 'twin_parallel' }))).toContain('x');
  expect(valuesOf('exhaust', from('hot_hatch_na'))).not.toContain('expansion');
  expect(valuesOf('exhaust', from('two_stroke_triple'))).toContain('expansion');
});

test('la course bouge la cylindrée, et revient exactement à la sienne', () => {
  const base = from('hot_hatch_turbo'), long = put(base, 'stroke', 100, KNOWN, base);
  expect(strokeOf(long)).toBeCloseTo(100, 1);
  expect(long.boreMm).toBe(base.boreMm);
  expect(put(long, 'stroke', strokeNotch(base), KNOWN, base)).toEqual(base);
  for (const id of ENGINES) {
    const c = from(id), b = strokeBounds(c);
    // La cylindrée s'écrit au centimètre cube : sur un 50 cm³, c'est près d'un millimètre de course.
    const notch = Math.max(0.05, 0.51 * (strokeOf({ ...c, displacementCc: c.displacementCc! + 1 }) - strokeOf(c)));
    for (const s of [b.min, b.max]) expect(Math.abs(strokeOf({ ...c, displacementCc: withStroke(c, s) }) - s), id).toBeLessThan(notch);
  }
});

test('sur mesure, la boîte part des rapports qu’elle avait', () => {
  const base = from('hot_hatch_turbo'), own = put(base, 'boxFamily', 'custom', KNOWN);
  expect(ratiosOf(own)).toEqual(gearRatios(base, 6));
  // Rien ne saute : même voiture, à l'arrondi près des rapports écrits.
  const before = measure(rf, carSource('hot_hatch_turbo'), terrain), after = measure(rf, carSource('hot_hatch_turbo', changesOf(base, own)), terrain);
  expect(after.overall[1]).toBeCloseTo(before.overall[1], 1);
  expect(ratiosOf(put(own, 'boxGears', 8, KNOWN))).toHaveLength(8);
  expect(ratiosOf(putRatio(own, 2, 1.6))[2]).toBe(1.6);
  expect(put(own, 'boxGears', 0, KNOWN)).toMatchObject({ boxFamily: 'matched', boxRatios: '', boxGears: 0 });
  expect(putBack(own, base, 'boxFamily')).toEqual(base);
  for (const id of Object.keys(BOXES) as (keyof typeof BOXES)[]) {
    const c = put(base, 'box', id, KNOWN);
    expect(boxOf(c)).toBe(id);
    expect(BOX_KEYS.every((k) => c[k] === (BOXES[id] as Changes)[k])).toBe(true);
    expect(putBack(c, base, 'box')).toEqual(base);
  }
});

test('deux poulies ont leurs réglages, et des pignons les leurs', () => {
  const base = from('hot_hatch_na', { boxFinal: 4.2 }), gears = put(base, 'boxFamily', 'custom', KNOWN), cvt = put(gears, 'boxKind', 'cvt', KNOWN), rollers = put(cvt, 'boxKind', 'rollers', KNOWN);
  // Des rapports de pignons ne disent rien de deux poulies ; le pont reste d'une boîte de voiture à l'autre, pas jusqu'à un scooter.
  expect(cvt).toMatchObject({ boxKind: 'cvt', boxFamily: 'matched', boxRatios: '', boxGears: 0, boxFinal: 4.2 });
  expect(rollers).toMatchObject({ boxKind: 'rollers', boxFinal: 0, boxLimit: 0 });
  expect(settingsOf('gearbox', cvt)).toEqual(['box', 'boxKind', 'boxGears', 'boxFamily', 'boxFinal', 'boxLimit']);
  expect(settingsOf('gearbox', rollers)).toEqual(['box', 'boxKind', 'boxFamily', 'boxFinal', 'boxRollerG', 'boxClutchIn', 'boxContraSpring', 'boxLimit']);
  // Les poulies choisies partent de celles de série, et leur nombre de rapports simulés ne les change pas.
  const own = put(cvt, 'boxFamily', 'custom', KNOWN);
  expect(ratiosOf(own)).toEqual([2.65, 0.38]);
  expect(put(own, 'boxGears', 8, KNOWN)).toMatchObject({ boxFamily: 'custom', boxGears: 8, boxRatios: '2.65,0.38' });
  expect([0, 1].map((k) => ratioBounds(own, k).max)).toEqual([3.2, 1]);
  const steps = gearRatios(own, 7);
  expect(steps).toHaveLength(7);
  expect([steps[0], steps[6]].map((v) => Math.round(v * 1000) / 1000)).toEqual([2.65, 0.38]);
  expect(putBack(rollers, base, 'boxKind')).toEqual(base);
  // Le scooter qui passe à des pignons, puis revient, retrouve son variateur.
  const scooter = from('scooter_50'), geared = put(scooter, 'boxKind', 'sequential', KNOWN, scooter);
  expect(geared).toMatchObject({ boxKind: 'sequential', boxRatios: '', boxFinal: 0 });
  expect(put(geared, 'boxKind', 'rollers', KNOWN, scooter)).toEqual(scooter);
});

test('chaque réglage revient seul à son origine, et ce qui a changé se dit', () => {
  const base = from('hot_hatch_turbo');
  let c = put(put(put(base, 'boostBar', 2, KNOWN), 'antiLag', 'cut', KNOWN), 'massKg', 1200, KNOWN);
  expect(changedIn('charging', c, base)).toEqual(['boostBar', 'antiLag']);
  expect(isChanged(c, base, 'massKg')).toBe(true);
  expect(changesOf(base, c)).toEqual({ boostBar: 2, antiLag: 'cut', massKg: 1200 });
  c = putBack(c, base, 'antiLag');
  expect(changesOf(base, c)).toEqual({ boostBar: 2, massKg: 1200 });
  // Un changement qui n'a plus d'objet se garde sans se compter : il revient avec le turbo.
  const natural = put(c, 'aspiration', 'natural', KNOWN);
  expect(changedIn('charging', natural, base)).toEqual(['aspiration']);
  expect(put(natural, 'aspiration', 'turbo', KNOWN)).toEqual(c);
  expect(carKey('x', { massKg: 1, boostBar: 2 })).toBe(carKey('x', { boostBar: 2, massKg: 1 }));
  expect(carKey('x', {})).toBe('x');
});

// ── Ce qu'on garde ──

test('un état gardé abîmé, inconnu ou d’une autre version s’ignore', () => {
  const none: Tunings = { changes: {}, saved: [] };
  for (const text of [null, '', '{', 'null', '3', '"x"', '[]', '{}', '{"version":2,"changes":{"hot_hatch_na":{"massKg":900}}}', '{"version":1}', '{"version":1,"changes":[],"saved":{}}', '{"version":1,"changes":{"hot_hatch_na":null,"rien":{"massKg":900}},"saved":[null,3,{"name":"a"},{"name":"b","body":"compact","engine":"v12","changes":{}}]}']) {
    expect(readTunings(text), String(text)).toEqual(none);
  }
  const kept = { version: 1, changes: { hot_hatch_na: { massKg: 1e9, rimInch: 19.4, layout: 'étoile', cylinders: 'six', boostBar: null, camLiftMm: 0, sharedPins: 1, exhaust: 'straight', inconnu: 3, boxFamily: 'custom', boxRatios: 'a,b' }, v12: { cylinders: 7, layout: 'w', electric: true, __proto__: { massKg: 5 } } }, saved: [] };
  const { changes } = readTunings(JSON.stringify(kept));
  expect(changes.hot_hatch_na).toEqual({ massKg: 3000, rimInch: 19, exhaust: 'straight' });
  expect(changes.v12).toEqual({ cylinders: 8, layout: 'w' });
});

test('n’importe quel état gardé donne une voiture que la bibliothèque construit', () => {
  let seed = 7;
  const random = (): number => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const junk = [NaN, -1, 1e12, 'x', null, true, [], {}];
  for (let k = 0; k < 40; k++) {
    const id = ENGINES[Math.floor(random() * ENGINES.length)];
    const kept = Object.fromEntries(CONFIG_KEYS.filter(() => random() < 0.6).map((key) => {
      if (random() < 0.15) return [key, junk[Math.floor(random() * junk.length)]];
      if (Object.hasOwn(CHOICES, key)) return [key, CHOICES[key as ChoiceKey][Math.floor(random() * CHOICES[key as ChoiceKey].length)]];
      if (SWITCHES.includes(key as SwitchKey)) return [key, random() < 0.5];
      if (key === 'boxRatios') return [key, Array.from({ length: Math.floor(random() * 11) }, () => (random() * 8).toFixed(2)).join(',')];
      const { min, max } = NUMBERS[key as NumberKey];
      return [key, min + random() * (max - min)];
    }));
    const changes = cleaned(presetOf(id), JSON.parse(JSON.stringify(kept)));
    const c = configOf(presetOf(id), changes);
    expect(changesOf(baseOf(presetOf(id)), c), `${id} ${JSON.stringify(changes)}`).toEqual(changes);
    expect(cleaned(presetOf(id), changes)).toEqual(changes);
    const { physics, vehicle } = readPhysics(rf, presetOf(id).body as 'city', id, changes);
    for (let i = 0; i < 200; i++) vehicle.stepAlone(0.005, { steeringWheelRad: 0, throttle: 1, brake: 0 }, terrain);
    expect(Number.isFinite(vehicle.carState().speedMs), `${id} ${JSON.stringify(changes)}`).toBe(true);
    expect(JSON.stringify(physics)).not.toContain('null');
    vehicle.destroy();
  }
});

test('ce qu’on garde revient tel quel, et un nom ne sert qu’une fois', () => {
  const t: Tunings = { changes: { hot_hatch_na: { massKg: 1000 } }, saved: [] };
  expect(save(t, { name: '  Ma   voiture ', body: 'compact', engine: 'hot_hatch_na', changes: { massKg: 1000 } })).toBe(true);
  expect(save(t, { name: 'Ma voiture', body: 'coupe', engine: 'v8_cross_plane', changes: {} })).toBe(true);
  expect(t.saved).toEqual([{ name: 'Ma voiture', body: 'coupe', engine: 'v8_cross_plane', changes: {} }]);
  expect(save(t, { name: '   ', body: 'coupe', engine: 'v8_cross_plane', changes: {} })).toBe(false);
  expect(readTunings(writeTunings(t))).toEqual(t);
  for (let k = 0; k < SAVED_MOST + 3; k++) save(t, { name: `n° ${k}`.padEnd(60, '.'), body: 'city', engine: 'city_14', changes: { massKg: 1125 + 25 * k } });
  expect(t.saved).toHaveLength(SAVED_MOST);
  expect(t.saved[1].name).toHaveLength(NAME_MOST);
  expect(readTunings(writeTunings(t))).toEqual(t);
  expect(isTuned({})).toBe(false);
});

// ── Les textes ──

test('chaque section, chaque réglage et chaque valeur a son nom dans les deux langues', () => {
  const wanted = [
    ...SECTION_IDS.flatMap((s) => [`tune.section.${s}`, ...SECTIONS[s].map(([key]) => `tune.${key}`)]),
    ...(Object.keys(CHOICES) as ChoiceKey[]).flatMap((key) => CHOICES[key].map((v) => `tune.${key}.${v}`)),
    ...Object.keys(BOXES).map((id) => `tune.box.${id}`),
  ];
  for (const lang of ['en', 'fr'] as const) expect(wanted.filter((k) => !Object.hasOwn(TEXTS[lang], k)), lang).toEqual([]);
  // Les trous d'un texte sont les mêmes dans les deux langues, sans quoi un chiffre manquerait à l'une.
  const holes = (s: string): string[] => (s.match(/\{\w+\}/g) ?? []).sort();
  for (const [k, en] of Object.entries(TEXTS.en)) expect(holes(TEXTS.fr[k as keyof typeof TEXTS.fr]), k).toEqual(holes(en));
});
