// Le seul point de branchement des cartes : le registre (`src/maps/index.ts`, un tableau de `MapEntry`) s'il existe, et la carte de secours.
// Sans DOM : la physique le lit aussi dans son worker.
import type { MapEntry } from '../maps/types.ts';
import { TEST_ENTRY } from './testMap.ts';

const registry = import.meta.glob<Record<string, unknown>>('../maps/index.ts', { eager: true });
const listed = Object.values(registry).flatMap((m) => Object.values(m)).find((v): v is MapEntry[] => Array.isArray(v) && v.length > 0 && typeof (v[0] as MapEntry).load === 'function') ?? [];

export type MapKey = MapEntry['id'] | 'secours';
/** Les cartes offertes : celles du registre ; sans lui, la carte de secours seule (`?secours` l'ajoute toujours). */
export const MAPS: readonly { key: MapKey; entry: MapEntry }[] = listed.map((entry) => ({ key: entry.id as MapKey, entry }));
export const SPARE: { key: MapKey; entry: MapEntry } = { key: 'secours', entry: TEST_ENTRY };

export function mapEntry(key: MapKey): MapEntry {
  if (key === 'secours') return TEST_ENTRY;
  const found = MAPS.find((m) => m.key === key);
  if (!found) throw new Error(`carte inconnue : ${key}`);
  return found.entry;
}

const named = Object.values(registry).map((m) => m.MAP_NAMES as Partial<Record<string, { fr: string; en: string }>> | undefined).find(Boolean) ?? {};
/** Le nom que la carte se donne, s'il existe. */
export const mapName = (key: MapKey, lang: 'fr' | 'en'): string | null => named[key]?.[lang] ?? null;

const grounds = Object.values(registry).map((m) => m.MAP_GROUNDS as Partial<Record<string, Partial<Record<string, { fr: string; en: string }>>>> | undefined).find(Boolean) ?? {};
/** Le nom que la carte donne à ce revêtement, s'il existe. */
export const groundName = (key: MapKey, ground: string, lang: 'fr' | 'en'): string | null => grounds[key]?.[ground]?.[lang] ?? null;
