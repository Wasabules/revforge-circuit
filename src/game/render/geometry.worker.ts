import type { Lod } from '../../cars/body/kit.ts';
import type { CarPhysics } from '../../cars/physics.ts';
import { buffersOf, packLod } from './geometry.ts';

onmessage = ({ data }: MessageEvent<{ id: number; physics: CarPhysics; lod: Lod }>) => {
  try {
    const packed = packLod(data.physics, data.lod);
    postMessage({ id: data.id, packed }, { transfer: buffersOf(packed) });
  } catch (error) {
    postMessage({ id: data.id, error: error instanceof Error ? error.message : String(error) });
  }
};
