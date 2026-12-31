// Le banc : la physique du dessin d'une voiture réglée, puis sa fiche, hors de la page. Une demande à la fois, la dernière seule.
import { Revforge } from '#revforge';
import { carSource, engineFor, readPhysics } from '../../cars/library.ts';
import type { BenchAnswer, BenchRequest } from './bench.ts';
import { measure } from './measure.ts';

let library: Revforge | null = null, terrain: ReturnType<Revforge['createFlatTerrain']> | null = null;
let next: BenchRequest | null = null;
const send = (a: BenchAnswer): void => postMessage(a);

function work(): void {
  const r = next;
  next = null;
  if (!r || !library) return;
  try {
    const engine = engineFor(r.body, r.engine);
    const { physics, vehicle } = readPhysics(library, r.body, engine, r.tuning);
    vehicle.destroy();
    send({ key: r.key, physics });
    terrain ??= library.createFlatTerrain();
    send({ key: r.key, figures: measure(library, carSource(engine, r.tuning), terrain) });
  } catch (error) {
    send({ key: r.key, error: error instanceof Error ? error.message : String(error) });
  }
}

onmessage = ({ data }: MessageEvent<{ module: WebAssembly.Module } | BenchRequest>) => {
  if ('module' in data) {
    library = new Revforge(data.module);
    return;
  }
  next = data;
  // Après les messages déjà arrivés : une demande plus récente prend la place.
  setTimeout(work, 0);
};
