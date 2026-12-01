// Des fentes et des bulles, en une texture répétable (la glace d'un lac, l'argile séchée) : R, les grandes fentes ; V, les craquelures ; B, les bulles ; A, des voiles.
import * as THREE from 'three';
import { Rng, clamp, smooth } from '../kit/num.ts';
import { tileFbm } from './textures.ts';

/** Des cellules répétables : la distance au bord de la cellule (la médiatrice des deux germes les plus proches), au germe, et l'identité. */
function cells(size: number, count: number, seed: number, jitter: number): { edge: Float32Array; f1: Float32Array; id: Float32Array } {
  const rng = new Rng(seed);
  const n = count * count;
  const px = new Float32Array(n), py = new Float32Array(n), v = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    px[i] = 0.5 + (rng.next() - 0.5) * jitter;
    py[i] = 0.5 + (rng.next() - 0.5) * jitter;
    v[i] = rng.next();
  }
  const edge = new Float32Array(size * size), f1 = new Float32Array(size * size), id = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = ((x + 0.5) * count) / size, w = ((y + 0.5) * count) / size;
    const iu = Math.floor(u), iw = Math.floor(w);
    let a = 9, b = 9, ax = 0, ay = 0, bx = 0, by = 0, best = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const k = ((iw + j + count) % count) * count + ((iu + i + count) % count);
      const dx = iu + i + px[k] - u, dy = iw + j + py[k] - w;
      const d = dx * dx + dy * dy;
      if (d < a) {
        b = a;
        bx = ax;
        by = ay;
        a = d;
        ax = dx;
        ay = dy;
        best = v[k];
      } else if (d < b) {
        b = d;
        bx = dx;
        by = dy;
      }
    }
    const o = y * size + x;
    edge[o] = (0.5 * (b - a)) / Math.max(1e-4, Math.hypot(bx - ax, by - ay)) / count;
    f1[o] = Math.sqrt(a) / count;
    id[o] = best;
  }
  return { edge, f1, id };
}

export function crackTexture(size = 384): THREE.DataTexture {
  const n = size * size;
  const big = cells(size, 4, 11, 0.95), mid = cells(size, 9, 12, 0.95), fine = cells(size, 23, 13, 0.95), drops = cells(size, 26, 14, 0.8), specks = cells(size, 44, 15, 0.9);
  const warp = tileFbm(size, 6, 4, 21), mask = tileFbm(size, 4, 4, 22), cloud = tileFbm(size, 3, 6, 23), hair = tileFbm(size, 48, 3, 24);
  const d = new Uint8Array(4 * n);
  for (let i = 0; i < n; i++) {
    // Une fente n'a pas partout la même largeur, et s'arrête par endroits.
    const w = 0.0032 * (1 + 0.9 * warp[i]);
    const open = smooth(-0.35, 0.1, mask[i]);
    let r = open * Math.exp(-((big.edge[i] / w) ** 2)) + 0.3 * open * Math.exp(-((big.edge[i] / (5 * w)) ** 2));
    r += 0.7 * smooth(0.02, 0.3, warp[i] + 0.4 * mask[i]) * Math.exp(-((mid.edge[i] / (0.6 * w)) ** 2));
    const g = smooth(0.0, 0.35, 0.8 * mask[i] - 0.5 * warp[i]) * Math.exp(-((fine.edge[i] / 0.0013) ** 2)) * (0.6 + 0.5 * hair[i]);
    // Des bulles rondes, en essaims, et des points.
    const swarm = smooth(0.05, 0.4, cloud[i] + 0.4 * warp[i]);
    const rad = (0.1 + 0.3 * drops.id[i]) / 26, e = drops.f1[i] / rad;
    let b = drops.id[i] > 0.35 ? (0.55 * smooth(1, 0.8, e) + 0.45 * smooth(1.05, 0.95, e) * smooth(0.6, 0.95, e)) * swarm : 0;
    b = Math.max(b, specks.id[i] > 0.6 ? 0.7 * smooth(1, 0.6, specks.f1[i] / (0.16 / 44)) * (0.25 + 0.75 * swarm) : 0);
    const q = 4 * i;
    d[q] = Math.round(255 * clamp(r, 0, 1));
    d[q + 1] = Math.round(255 * clamp(g, 0, 1));
    d[q + 2] = Math.round(255 * clamp(b, 0, 1));
    d[q + 3] = Math.round(255 * clamp(0.5 + 0.8 * cloud[i], 0, 1));
  }
  const t = new THREE.DataTexture(d, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 6;
  t.needsUpdate = true;
  return t;
}
