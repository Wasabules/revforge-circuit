// L'ombre des arbres et des bâtiments, cuite une fois sur toute la carte : au-delà des cartes d'ombre (ou sans elles), elle prend leur place, et elle
// assombrit partout le pied des bois. Une texture d'un octet par maille.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import { clamp } from '../kit/num.ts';
import { SPECIES } from './foliage.ts';
import type { Plant } from './plants.ts';

export interface ShadeBlock {
  x: number;
  y: number;
  heading: number;
  l: number;
  w: number;
  h: number;
}

export function bakeShade(box: { x0: number; x1: number; y0: number; y1: number }, cell: number, plants: readonly Plant[], sun: V3, blocks: readonly ShadeBlock[] = []): THREE.DataTexture {
  const nx = Math.ceil((box.x1 - box.x0) / cell), ny = Math.ceil((box.y1 - box.y0) / cell);
  const a = new Float32Array(nx * ny).fill(1);
  const kx = -sun[0] / sun[2], ky = -sun[1] / sun[2];
  const l = Math.hypot(kx, ky) || 1;
  const ux = kx / l, uy = ky / l;
  const splat = (cx: number, cy: number, rx: number, ry: number, dark: number): void => {
    const r = Math.max(rx, ry) * 1.25 + cell;
    const i0 = clamp(Math.floor((cx - r - box.x0) / cell), 0, nx - 1), i1 = clamp(Math.ceil((cx + r - box.x0) / cell), 0, nx - 1);
    const j0 = clamp(Math.floor((cy - r - box.y0) / cell), 0, ny - 1), j1 = clamp(Math.ceil((cy + r - box.y0) / cell), 0, ny - 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = box.x0 + (i + 0.5) * cell - cx, dy = box.y0 + (j + 0.5) * cell - cy;
      const p = (dx * ux + dy * uy) / rx, q = (-dx * uy + dy * ux) / ry;
      const d = Math.sqrt(p * p + q * q);
      const t = clamp((1.15 - d) / 0.45, 0, 1);
      if (t > 0) a[j * nx + i] = Math.min(a[j * nx + i], 1 - dark * t * t * (3 - 2 * t));
    }
  };
  for (const p of plants) {
    const s = SPECIES[p.species];
    const cr = s.crown[0] * p.scale;
    if (s.conifer) {
      const h = s.height * p.scale;
      splat(p.x + kx * h * 0.38, p.y + ky * h * 0.38, Math.max(cr * 0.8, l * h * 0.4), cr * 0.75, 0.8);
    } else {
      const zc = (s.crown[1] + s.crown[2]) * p.scale, ch = s.crown[2] * p.scale;
      splat(p.x + kx * zc, p.y + ky * zc, cr + l * ch * 0.7, cr, 0.78);
    }
  }
  for (const b of blocks) {
    const c = Math.cos(b.heading), s = Math.sin(b.heading);
    const n = Math.max(1, Math.round(b.l / b.w));
    for (let k = 0; k < n; k++) {
      const t = ((k + 0.5) / n - 0.5) * b.l;
      for (const f of [0, 0.5, 1]) splat(b.x + c * t + kx * b.h * f, b.y + s * t + ky * b.h * f, b.w * 0.62, b.w * 0.62, 0.8);
    }
  }
  const d = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) d[j * nx + i] = i < 2 || j < 2 || i > nx - 3 || j > ny - 3 ? 255 : Math.round(255 * a[j * nx + i]);
  const t = new THREE.DataTexture(d, nx, ny, THREE.RedFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
