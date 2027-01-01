import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadLibrary, readAllPhysics, type BodyId, type CarPhysics } from '../src/cars/index.ts';

let cache: Record<BodyId, CarPhysics> | null = null;
/** La physique des sept voitures, lue une fois de la bibliothèque. */
export async function allPhysics(): Promise<Record<BodyId, CarPhysics>> {
  if (!cache) cache = readAllPhysics(await loadLibrary(readFileSync(fileURLToPath(new URL('../vendor/revforge/revforge.wasm', import.meta.url)))));
  return cache;
}
