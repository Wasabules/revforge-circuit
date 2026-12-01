// Le sol tel qu'on le dessine, à chaque finesse, pour y poser un pied ; ce qu'une plante a d'opaque, hauteur par hauteur.
import type * as THREE from 'three';
import { foliageAtlas, type PlantSoup } from '../src/maps/scene/foliage.ts';
import type { LodTile } from '../src/maps/scene/groundMesh.ts';

/** La hauteur du maillage de ces tuiles en un point, à cette distance de l'œil ; NaN hors d'elles. */
export function drawnGround(tiles: readonly LodTile[], steps: readonly number[], distance: number): (x: number, y: number) => number {
  const CELL = 8, cells = new Map<string, number[]>(), tri: number[] = [];
  for (const t of tiles) {
    t.select(distance, steps);
    const g: THREE.BufferGeometry = t.mesh.geometry, p = g.getAttribute('position'), idx = g.getIndex()!;
    for (let i = 0; i < idx.count; i += 3) {
      const v = [0, 1, 2].map((k) => idx.getX(i + k));
      const x = v.map((k) => p.getX(k)), y = v.map((k) => p.getY(k));
      // Les jupes des tuiles, debout, ne portent rien.
      if (Math.abs((x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0])) < 1e-6) continue;
      const n = tri.length / 9;
      for (const k of [0, 1, 2]) tri.push(x[k], y[k], p.getZ(v[k]));
      for (let a = Math.floor(Math.min(...x) / CELL); a <= Math.floor(Math.max(...x) / CELL); a++) for (let b = Math.floor(Math.min(...y) / CELL); b <= Math.floor(Math.max(...y) / CELL); b++) {
        const key = `${a},${b}`, c = cells.get(key);
        if (c) c.push(n);
        else cells.set(key, [n]);
      }
    }
  }
  return (x, y) => {
    let z = NaN;
    for (const n of cells.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? []) {
      const o = 9 * n, [ax, ay, az, bx, by, bz, cx, cy, cz] = tri.slice(o, o + 9);
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d, v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d, w = 1 - u - v;
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue;
      const h = u * az + v * bz + w * cz;
      z = Number.isNaN(z) ? h : Math.max(z, h);
    }
    return z;
  };
}

/** Le plus bas point opaque d'une plante (part de sa hauteur), et ce qui l'est au ras du sol (de −0,02 à 0,1), en part de tout ce qui l'est. */
export function silhouette(soup: PlantSoup, alpha = 0.42): { low: number; foot: number } {
  const g = soup.geometry(), p = g.getAttribute('position'), uv = g.getAttribute('uv'), idx = g.getIndex()!;
  const { data, width, height } = atlasImage();
  let low = Infinity, foot = 0, all = 0;
  for (let i = 0; i < idx.count; i += 3) {
    const v = [0, 1, 2].map((k) => idx.getX(i + k));
    for (let a = 0; a <= 24; a++) for (let b = 0; a + b <= 24; b++) {
      const w = [a / 24, b / 24, 1 - (a + b) / 24];
      const at = (q: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, c: 'getX' | 'getY' | 'getZ'): number => w[0] * q[c](v[0]) + w[1] * q[c](v[1]) + w[2] * q[c](v[2]);
      const px = Math.min(width - 1, Math.max(0, Math.floor(at(uv, 'getX') * width))), py = Math.min(height - 1, Math.max(0, Math.floor(at(uv, 'getY') * height)));
      if (data[4 * (py * width + px) + 3] < 255 * alpha) continue;
      const z = at(p, 'getZ');
      low = Math.min(low, z);
      all++;
      if (z > -0.02 && z < 0.1) foot++;
    }
  }
  return { low, foot: foot / all };
}

function atlasImage(): { data: Uint8Array; width: number; height: number } {
  const { data, width, height } = foliageAtlas().image;
  return { data: data as unknown as Uint8Array, width, height };
}
