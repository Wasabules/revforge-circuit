// La finesse du terrain, réglée sur son relief : une tuile ne prend de grandes mailles que si elles le suivent. Une arête ne s'arrondit pas au loin, et ce
// qui y pousse ne flotte pas.
import type * as THREE from 'three';
import type { LodTile } from './groundMesh.ts';

/** Ce que des mailles de `cell` mètres manquent du relief, au pire (m). */
export function roughness(height: (x: number, y: number) => number, box: THREE.Box3, cell: number): number {
  let worst = 0;
  const nx = Math.round((box.max.x - box.min.x) / cell), ny = Math.round((box.max.y - box.min.y) / cell);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = box.min.x + i * cell, y = box.min.y + j * cell;
    const a = height(x, y), b = height(x + cell, y), c = height(x, y + cell), e = height(x + cell, y + cell);
    for (let v = 0; v <= cell; v += 2) for (let u = 0; u <= cell; u += 2) {
      const p = u / cell, q = v / cell;
      worst = Math.max(worst, Math.abs((1 - p) * (1 - q) * a + p * (1 - q) * b + (1 - p) * q * c + p * q * e - height(x + u, y + v)));
    }
  }
  return worst;
}

/** Borne la finesse de ces tuiles (mailles de `cell` mètres, puis 2, 4 et 8 fois plus) ; `near` : ce qu'il faut de la première distance. */
export function fitLod(tiles: readonly LodTile[], height: (x: number, y: number) => number, cell: number, near = 1): void {
  for (const t of tiles) {
    const box = t.mesh.geometry.boundingBox!;
    const wide = roughness(height, box, 4 * cell) < 0.4, wider = wide && roughness(height, box, 8 * cell) < 0.75;
    const select = t.select.bind(t);
    t.select = (distance, steps) => select(distance, [near * steps[0], wide ? steps[1] : 1e9, wider ? steps[2] : 1e9]);
  }
}
