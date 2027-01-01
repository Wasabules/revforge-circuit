// Le lien avec la bibliothèque : de quel préréglage vient chaque voiture, et comment lire sa physique. Sans DOM.
import { loadRevforge, type Revforge, type RevforgeVehicle, type WasmSource } from '#revforge';
import presets from '#revforge/presets.json' with { type: 'json' };
import { BODY_IDS, physicsOf, type BodyId, type CarPhysics, type PresetCar } from './physics.ts';
import { carJson, isTuned, type Changes } from './tuning.ts';

/** Le préréglage de la voiture de chaque carrosserie (sa transmission, son moteur, sa jante). */
export const CAR_PRESETS: Readonly<Record<BodyId, string>> = {
  city: 'city_14',
  compact: 'hot_hatch_na',
  coupe: 'v8_cross_plane',
  supercar: 'v12',
  van: 'diesel_four',
  retro: 'retro_coupe',
  sedan: 'sedan_16v',
  motorcycle: 'bike_four',
  formula: 'formula_v6',
  scooter: 'scooter_50',
};

const ALL = presets as unknown as PresetCar[];

/**
 * Les moteurs de chaque carrosserie : les préréglages de Revforge qui la portent, celui d'origine d'abord. Un préréglage est une voiture entière : sa
 * masse, ses jantes, ses pneus, sa transmission et ses sorties d'échappement viennent avec son moteur. L'électrique manque : le dessin met à toutes les
 * voitures un moteur et une ligne d'échappement.
 */
export const CAR_ENGINES = Object.fromEntries(BODY_IDS.map((body) => {
  const own = ALL.filter((p) => p.body === body && !p.electric && p.id !== CAR_PRESETS[body]).map((p) => p.id);
  return [body, [CAR_PRESETS[body], ...own]];
})) as unknown as Readonly<Record<BodyId, readonly string[]>>;

/** Le préréglage d'une voiture : le moteur demandé s'il va à sa carrosserie, sinon celui d'origine. */
export const engineFor = (body: BodyId, engine?: string): string => (engine !== undefined && CAR_ENGINES[body].includes(engine) ? engine : CAR_PRESETS[body]);

export const loadLibrary = (source?: WasmSource): Promise<Revforge> => loadRevforge(source);

export function presetOf(id: string): PresetCar {
  const p = ALL.find((c) => c.id === id);
  if (!p) throw new Error(`préréglage inconnu : ${id}`);
  return p;
}

/** Une voiture au format de la bibliothèque : son préréglage par son nom, ou en entier s'il est réglé. */
export const carSource = (preset: string, tuning?: Changes): { preset: string } | { json: Record<string, unknown> } =>
  (isTuned(tuning) ? { json: carJson(presetOf(preset), tuning) } : { preset });

/** La physique d'une voiture : le montage de la brique véhicule, et les sorties d'échappement de son préréglage, réglé ou non. */
export function readPhysics(library: Revforge, body: BodyId, engine?: string, tuning?: Changes): { physics: CarPhysics; vehicle: RevforgeVehicle } {
  const id = engineFor(body, engine);
  const vehicle = library.createVehicle(carSource(id, tuning));
  return { physics: physicsFor(library, vehicle, id, tuning), vehicle };
}

/** La physique d'un véhicule déjà créé (celui du jeu), sous ce préréglage, réglé ou non. */
export function physicsFor(library: Revforge, vehicle: RevforgeVehicle, preset: string, tuning?: Changes): CarPhysics {
  // La voix ne sert qu'à lire où sont ses sources : rien n'est rendu.
  const car = library.createSound({ ...carSource(preset, tuning), sampleRate: 48000 });
  const exhaust = [car.sourcePosition('exhaustA'), car.sourcePosition('exhaustB')] as const;
  car.destroy();
  return physicsOf(vehicle.mount, exhaust, isTuned(tuning) ? tunedPreset(preset, tuning) : presetOf(preset));
}

/** Le préréglage qu'une voiture réglée donne au dessin et au tableau de bord : les mêmes champs, à ses valeurs. */
function tunedPreset(preset: string, tuning: Changes): PresetCar {
  const { body, drive, placement, cylinders, layout, displacementCc, rimInch, aspiration, routing, boxKind, launchRpm } = carJson(presetOf(preset), tuning) as unknown as PresetCar;
  return { id: preset, body, drive, placement, cylinders, layout, displacementCc, rimInch, aspiration, routing, boxKind, ...(launchRpm ? { launchRpm } : {}) };
}

export function readAllPhysics(library: Revforge): Record<BodyId, CarPhysics> {
  const out = {} as Record<BodyId, CarPhysics>;
  for (const body of BODY_IDS) {
    const { physics, vehicle } = readPhysics(library, body);
    vehicle.destroy();
    out[body] = physics;
  }
  return out;
}
