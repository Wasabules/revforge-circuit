// Construit les modèles des voitures garées hors de la page : la bibliothèque dit leur physique, les dessins font le reste.
import wasmUrl from '#revforge/revforge.wasm?url';
import { loadLibrary, readPhysics } from '../../cars/library.ts';
import type { BodyId, CarPhysics } from '../../cars/physics.ts';
import { buffersOf, buildFine, buildPlain, type PackedCar } from './parkedBuild.ts';

export interface ParkedAnswer {
  body?: BodyId;
  levels?: PackedCar[];
  fine?: PackedCar;
  error?: string;
}
const answer = (a: ParkedAnswer, transfer: ArrayBuffer[] = []): void => postMessage(a, { transfer });

onmessage = async ({ data }: MessageEvent<BodyId[]>) => {
  try {
    const library = await loadLibrary(wasmUrl);
    const physics: CarPhysics[] = data.map((body) => {
      const r = readPhysics(library, body);
      r.vehicle.destroy();
      return r.physics;
    });
    // De quoi montrer toutes les voitures d'abord ; leur finesse de près ensuite.
    for (const p of physics) {
      const levels = buildPlain(p);
      answer({ body: p.body, levels }, buffersOf(levels));
    }
    for (const p of physics) {
      const fine = buildFine(p);
      answer({ body: p.body, fine }, buffersOf([fine]));
    }
  } catch (error) {
    answer({ error: error instanceof Error ? error.message : String(error) });
  }
};
