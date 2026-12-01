// Le registre des cartes : le sol d'abord (sans three.js), le décor à la demande.
import type { GameMap, MapEntry, MapId } from './types.ts';

export type { GameMap, GroundSample, MapEntry, MapId, MapScene, MapSceneOptions, Pose, Post, Prop, Route, ShadowLevel, Wall } from './types.ts';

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
};

export const mapEntry = (id: string): MapEntry => MAPS.find((m) => m.id === id) ?? MAPS[0];
