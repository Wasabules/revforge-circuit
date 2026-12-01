// Ce que le nuanceur du lac lit, cuit à l'ouverture. La neige : son relief déjà éclairé par le soleil bas (R, les rides du vent ; V, les mottes), les
// traînées de la lame (B), ses nuances (A). Le masque : la part de glace vive (R) et de berge (V), sur toute la carte.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import { clamp, smooth } from '../kit/num.ts';
import { TileNoise, tileFbm } from '../scene/textures.ts';
import { lakeAt } from './ice.ts';
import { ICE_CELL, ICE_NX, ICE_NY, LAC, type LacMap } from './map.ts';

/** `sun` : sa direction ; la dérivée du relief vers lui, en parts de teinte, 0,5 au plat. */
export function snowTexture(sun: V3, wind: number, size = 256): THREE.DataTexture {
  const n = size * size;
  const l = Math.hypot(sun[0], sun[1]), sx = sun[0] / l, sy = sun[1] / l;
  // Les rides du vent courent selon x de la texture, que le nuanceur tourne dans le vent : le soleil y est tourné d'autant.
  const c = Math.cos(wind), w = Math.sin(wind), rx = sx * c + sy * w, ry = -sx * w + sy * c;
  const ripple = new Float32Array(n), streak = new Float32Array(n);
  const k = 512 / size;
  const a = new TileNoise(40, 31), b = new TileNoise(14, 32), e = new TileNoise(64, 33), g = new TileNoise(20, 34), long = new TileNoise(8, 36);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, o = y * size + x;
    const bend = 0.6 * b.at(14 * u, 14 * v);
    ripple[o] = 0.62 * a.at(10 * u + bend, 40 * v + 0.4 * bend) + 0.3 * b.at(14 * u, 14 * v) + 0.22 * e.at(32 * u, 64 * v);
    streak[o] = 0.55 * e.at(4 * u + 0.4, 64 * v) + 0.4 * g.at(5 * u, 20 * v) + 0.3 * long.at(8 * u, 8 * v);
  }
  const lumps = tileFbm(size, 9, 5, 35, 0.56), tint = tileFbm(size, 3, 4, 37);
  const d = new Uint8Array(4 * n);
  const q = (v: number): number => Math.round(255 * clamp(v, 0, 1));
  const at = (f: Float32Array, x: number, y: number): number => f[((y + size) % size) * size + ((x + size) % size)];
  const toward = (f: Float32Array, x: number, y: number, ux: number, uy: number): number => ux * (at(f, x - 1, y) - at(f, x + 1, y)) + uy * (at(f, x, y - 1) - at(f, x, y + 1));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const o = y * size + x;
    d[4 * o] = q(0.5 + (1.5 / k) * toward(ripple, x, y, rx, ry));
    d[4 * o + 1] = q(0.5 + (2.2 / k) * toward(lumps, x, y, rx, ry));
    d[4 * o + 2] = q(0.5 + 0.62 * streak[o]);
    d[4 * o + 3] = q(0.5 + 0.7 * tint[o]);
  }
  return finish(new THREE.DataTexture(d, size, size, THREE.RGBAFormat), true, 4);
}

function finish(t: THREE.DataTexture, repeat: boolean, anisotropy: number): THREE.DataTexture {
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  return t;
}

export function maskTexture(map: Pick<LacMap, 'ice'>): THREE.DataTexture {
  const d = new Uint8Array(4 * ICE_NX * ICE_NY);
  for (let j = 0; j < ICE_NY; j++) for (let i = 0; i < ICE_NX; i++) {
    const o = 4 * (j * ICE_NX + i);
    d[o] = Math.round(255 * map.ice[o / 4]);
    d[o + 1] = Math.round(255 * (1 - smooth(-6, 6, lakeAt(LAC.x0 + (i + 0.5) * ICE_CELL, LAC.y0 + (j + 0.5) * ICE_CELL))));
    d[o + 3] = 255;
  }
  return finish(new THREE.DataTexture(d, ICE_NX, ICE_NY, THREE.RGBAFormat), false, 1);
}
