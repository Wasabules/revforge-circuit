// Le registre des cartes : le sol d'abord (sans three.js), le décor à la demande.
import type { GroundName } from '#revforge';
import type { GameMap, MapEntry, MapId } from './types.ts';

export type { GameMap, GroundSample, MapEntry, MapId, MapScene, MapSceneOptions, Pose, Post, Prop, Route, ShadowLevel, Trail, Wall } from './types.ts';

const entry = <M extends GameMap>(id: MapId, map: () => Promise<M>, scene: (m: M, o: Parameters<MapEntry['loadScene']>[1]) => ReturnType<MapEntry['loadScene']>): MapEntry => ({
  id,
  load: map,
  loadScene: (m, o) => scene(m as M, o),
});

export const MAPS: readonly MapEntry[] = [
  entry('circuit', async () => (await import('./circuit/map.ts')).buildCircuit(), async (m, o) => (await import('./circuit/scene.ts')).circuitScene(m, o)),
  entry('col', async () => (await import('./col/map.ts')).buildCol(), async (m, o) => (await import('./col/scene.ts')).colScene(m, o)),
  entry('aerodrome', async () => (await import('./aerodrome/map.ts')).buildAerodrome(), async (m, o) => (await import('./aerodrome/scene.ts')).aerodromeScene(m, o)),
  entry('essais', async () => (await import('./essais/map.ts')).buildEssais(), async (m, o) => (await import('./essais/scene.ts')).essaisScene(m, o)),
  entry('foret', async () => (await import('./foret/map.ts')).buildForet(), async (m, o) => (await import('./foret/scene.ts')).foretScene(m, o)),
  entry('ville', async () => (await import('./ville/map.ts')).buildVille(), async (m, o) => (await import('./ville/scene.ts')).villeScene(m, o)),
  entry('port', async () => (await import('./port/map.ts')).buildPort(), async (m, o) => (await import('./port/scene.ts')).portScene(m, o)),
  entry('corniche', async () => (await import('./corniche/map.ts')).buildCorniche(), async (m, o) => (await import('./corniche/scene.ts')).cornicheScene(m, o)),
  entry('lac', async () => (await import('./lac/map.ts')).buildLac(), async (m, o) => (await import('./lac/scene.ts')).lacScene(m, o)),
  entry('carriere', async () => (await import('./carriere/map.ts')).buildCarriere(), async (m, o) => (await import('./carriere/scene.ts')).carriereScene(m, o)),
  entry('bac', async () => (await import('./bac/map.ts')).buildBac(), async (m, o) => (await import('./bac/scene.ts')).bacScene(m, o)),
  entry('record', async () => (await import('./record/map.ts')).buildRecord(), async (m, o) => (await import('./record/scene.ts')).recordScene(m, o)),
];

/** Les noms, dans les deux langues. */
export const MAP_NAMES: Partial<Record<MapId, { fr: string; en: string }>> = {
  circuit: { fr: 'Circuit du Grand Pré', en: 'Grand Pré Circuit' },
  col: { fr: 'Col des Aiguières', en: 'Aiguières Pass' },
  aerodrome: { fr: 'Aérodrome de Basse-Lande', en: 'Basse-Lande Airfield' },
  essais: { fr: 'Centre d’essais', en: 'Proving Ground' },
  foret: { fr: 'Spéciale de la Héronnière', en: 'Héronnière Stage' },
  ville: { fr: 'Ville-Basse', en: 'Lower Town' },
  port: { fr: 'Port Mauve', en: 'Mauve Harbour' },
  corniche: { fr: 'La Corniche', en: 'Corniche Road' },
  lac: { fr: 'Lac de Givre', en: 'Lac de Givre' },
  carriere: { fr: 'La Carrière', en: 'The Quarry' },
  bac: { fr: 'Bac à sable', en: 'Sandbox' },
  record: { fr: 'La Grande Droite', en: 'The Long Straight' },
};

/** Ce que sont les revêtements d'une carte, quand leur nom de physique ne le dit pas. */
export const MAP_GROUNDS: Partial<Record<MapId, Partial<Record<GroundName, { fr: string; en: string }>>>> = {
  carriere: { gravel: { fr: 'piste de terre', en: 'dirt track' }, gravelTrap: { fr: 'éboulis', en: 'loose rock' } },
  lac: { gravel: { fr: 'neige et glace', en: 'snow and ice' }, grass: { fr: 'poudreuse', en: 'powder snow' }, gravelTrap: { fr: 'bourrelets de neige', en: 'snow banks' } },
  bac: { gravel: { fr: 'sol meuble', en: 'loose ground' }, gravelTrap: { fr: 'gravier profond', en: 'deep gravel' } },
};

export const mapEntry = (id: string): MapEntry => MAPS.find((m) => m.id === id) ?? MAPS[0];
