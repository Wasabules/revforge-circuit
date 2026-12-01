// Le lien avec la bibliothèque : de quel préréglage vient chaque voiture, et comment lire sa physique. Sans DOM.
import { loadRevforge, type Revforge, type RevforgeVehicle, type WasmSource } from '#revforge';
import presets from '#revforge/presets.json' with { type: 'json' };
import { BODY_IDS, physicsOf, type BodyId, type CarPhysics, type PresetCar } from './physics.ts';

/** Le préréglage de la voiture de chaque carrosserie (sa transmission, son moteur, sa jante). */
export const CAR_PRESETS: Readonly<Record<BodyId, string>> = {
  city: 'city_14',
  compact: 'hot_hatch_na',
  coupe: 'v8_cross_plane',
  supercar: 'v12',
  van: 'diesel_four',
  retro: 'retro_coupe',
};

export const loadLibrary = (source?: WasmSource): Promise<Revforge> => loadRevforge(source);

export function presetOf(id: string): PresetCar {
  const p = (presets as unknown as PresetCar[]).find((c) => c.id === id);
  if (!p) throw new Error(`préréglage inconnu : ${id}`);
  return p;
}

/** La physique d'une voiture : le montage de la brique véhicule, et les sorties d'échappement de son préréglage. */
export function readPhysics(library: Revforge, body: BodyId): { physics: CarPhysics; vehicle: RevforgeVehicle } {
  const id = CAR_PRESETS[body];
  const vehicle = library.createVehicle({ preset: id });
  return { physics: physicsFor(library, vehicle, id), vehicle };
}

/** La physique d'un véhicule déjà créé (celui du jeu), sous ce préréglage. */
export function physicsFor(library: Revforge, vehicle: RevforgeVehicle, preset: string): CarPhysics {
  // La voix ne sert qu'à lire où sont ses sources : rien n'est rendu.
  const car = library.createSound({ preset, sampleRate: 48000 });
  const exhaust = [car.sourcePosition('exhaustA'), car.sourcePosition('exhaustB')] as const;
  car.destroy();
  return physicsOf(vehicle.mount, exhaust, presetOf(preset));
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
