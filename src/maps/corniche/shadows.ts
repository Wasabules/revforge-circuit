// L'ombre cuite de la corniche, au-delà de celle des cartes d'ombre : celle que la montagne se fait à elle-même, et la nuit des tunnels.
import type * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import { clamp, smooth } from '../kit/num.ts';
import { VAULTS, type CornicheMap } from './map.ts';

/** Assombrit une texture d'ombre (un octet par maille de `cell` m, 255 : au soleil) posée sur cette boîte. */
export function shadeLand(texture: THREE.DataTexture, map: CornicheMap, box: { x0: number; x1: number; y0: number; y1: number }, cell: number, sun: V3): void {
  const data = texture.image.data as Uint8Array, w = texture.image.width, h = texture.image.height;
  const { terrain } = map.relief;
  // L'horizon vers le soleil, balayé rangée après rangée : ce que la rangée d'avant cache, baissé de la pente des rayons.
  const step = 2 * cell, nx = Math.ceil(w / 2) + 1, ny = Math.ceil(h / 2) + 1;
  const z = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) z[j * nx + i] = Math.max(0, terrain.height(box.x0 + i * step, box.y0 + j * step));
  const alongY = Math.abs(sun[1]) > Math.abs(sun[0]);
  const a = alongY ? sun[1] : sun[0], b = alongY ? sun[0] : sun[1];
  const lean = b / Math.abs(a), fall = (step / Math.abs(a)) * sun[2], dir = a > 0 ? 1 : -1;
  const N = alongY ? ny : nx, M = alongY ? nx : ny;
  const at = (n: number, m: number): number => (alongY ? n * nx + m : m * nx + n);
  const top = new Float32Array(nx * ny).fill(-1e3);
  for (let k = 1; k < N; k++) {
    const n = dir > 0 ? N - 1 - k : k, q = n + dir;
    for (let m = 0; m < M; m++) {
      const u = clamp(m + lean, 0, M - 1.001), i = Math.floor(u), t = u - i;
      const p0 = at(q, i), p1 = at(q, i + 1);
      const A = Math.max(z[p0], top[p0]), B = Math.max(z[p1], top[p1]);
      top[at(n, m)] = A + (B - A) * t - fall;
    }
  }
  for (let j = 2; j < h - 2; j++) for (let i = 2; i < w - 2; i++) {
    const u = (i + 0.5) / 2, v = (j + 0.5) / 2, c = Math.floor(u), e = Math.floor(v), s = u - c, t = v - e, o = e * nx + c;
    const d = (p: number): number => top[p] - z[p];
    const depth = (1 - t) * ((1 - s) * d(o) + s * d(o + 1)) + t * ((1 - s) * d(o + nx) + s * d(o + nx + 1));
    if (depth > -0.5) data[j * w + i] = Math.round(data[j * w + i] * (1 - 0.94 * smooth(-0.5, 3.5, depth)));
  }
  for (const q of VAULTS) for (let s = q.s0; s <= q.s1; s += 1.5) for (let d = -5; d <= 5; d += 1.5) {
    // La galerie est ouverte sur la mer : la moitié du ciel, et le soleil du côté des arches.
    if (q.name === 'gallery' && d < 0) continue;
    const [x, y] = map.main.point(s, d);
    const i = Math.floor((x - box.x0) / cell), j = Math.floor((y - box.y0) / cell);
    if (i >= 0 && j >= 0 && i < w && j < h) data[j * w + i] = Math.min(data[j * w + i], q.name === 'gallery' ? 150 : 14);
  }
}
