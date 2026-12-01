// Les textures du décor, calculées à l'ouverture d'une carte : aucune image n'est chargée. Tout est répétable sans couture ; le détail du sol
// est un tableau de couches (variation de teinte, hauteur, normale), que la carte graphique moyenne au loin : rien ne scintille.
import * as THREE from 'three';
import { clamp } from '../kit/num.ts';
import { DETAIL_LAYERS, DETAIL_SIZE, NOISE_SIZE, detailPixels, noisePixels } from './texturePixels.ts';

export { DETAIL, TileNoise, tileFbm } from './texturePixels.ts';

interface Pixels {
  detail: Uint8Array<ArrayBuffer>;
  noise: Uint8Array<ArrayBuffer>;
}
let pixels: Pixels | null = null;
let preparing: Promise<void> | null = null;
/** Calcule d'avance, dans un worker, les pixels communs à toutes les cartes : la page ne s'arrête pas. Sans worker, ils se calculeront au premier usage. */
export function prepareTextures(): Promise<void> {
  if (typeof Worker === 'undefined' || detailCache) return Promise.resolve();
  return (preparing ??= new Promise((resolve) => {
    const worker = new Worker(new URL('./textures.worker.ts', import.meta.url), { type: 'module' });
    const end = (): void => {
      worker.terminate();
      resolve();
    };
    worker.onmessage = ({ data }: MessageEvent<Pixels>) => {
      pixels = data;
      end();
    };
    worker.onerror = end;
  }));
}

let detailCache: THREE.DataArrayTexture | null = null;
/** Le détail du sol ; partagé entre les cartes, jamais libéré (4 Mo). */
export function detailTexture(anisotropy = 3): THREE.DataArrayTexture {
  if (detailCache) return detailCache;
  const t = new THREE.DataArrayTexture(pixels?.detail ?? detailPixels(), DETAIL_SIZE, DETAIL_SIZE, DETAIL_LAYERS);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
  detailCache = t;
  return t;
}

let noiseCache: THREE.DataTexture | null = null;
/** Quatre bruits répétables : de grandes taches, des moyennes, des fines, et des traînées (étirées selon x). */
export function noiseTexture(): THREE.DataTexture {
  if (noiseCache) return noiseCache;
  const t = new THREE.DataTexture(pixels?.noise ?? noisePixels(), NOISE_SIZE, NOISE_SIZE, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  noiseCache = t;
  return t;
}

/**
 * Une texture à transparence dont les niveaux réduits gardent la part pleine de l'image (sans quoi les feuillages fondent au loin).
 * `levels` : s'arrêter là (un atlas, dont les cases se mêleraient).
 */
export function cutoutTexture(data: Uint8Array, width: number, height: number, cut = 0.5, levels = 99): THREE.DataTexture {
  const share = (d: Uint8Array, k: number): number => {
    let c = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] * k > cut * 255) c++;
    return c / (d.length / 4);
  };
  const want = share(data, 1);
  const mipmaps: { data: Uint8Array; width: number; height: number }[] = [{ data, width, height }];
  let w = width, h = height, src = data;
  while ((w > 1 || h > 1) && mipmaps.length < levels) {
    const w2 = Math.max(1, w >> 1), h2 = Math.max(1, h >> 1);
    const d = new Uint8Array(4 * w2 * h2);
    for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
      let r = 0, g = 0, b = 0, a = 0, m = 0;
      for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
        const o = 4 * (Math.min(h - 1, 2 * y + j) * w + Math.min(w - 1, 2 * x + i));
        const k = src[o + 3] + 2;
        r += src[o] * k;
        g += src[o + 1] * k;
        b += src[o + 2] * k;
        a += src[o + 3];
        m += k;
      }
      const o = 4 * (y * w2 + x);
      d[o] = r / m;
      d[o + 1] = g / m;
      d[o + 2] = b / m;
      d[o + 3] = a / 4;
    }
    src = Uint8Array.from(d);
    // Le gain qui rend la même part pleine.
    if (w2 * h2 >= 16) {
      let lo = 0.2, hi = 6;
      for (let it = 0; it < 14; it++) {
        const mid = 0.5 * (lo + hi);
        if (share(d, mid) > want) hi = mid;
        else lo = mid;
      }
      for (let i = 3; i < d.length; i += 4) d[i] = clamp(Math.round(d[i] * 0.5 * (lo + hi)), 0, 255);
    }
    mipmaps.push({ data: d, width: w2, height: h2 });
    w = w2;
    h = h2;
  }
  const t = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  t.mipmaps = mipmaps as unknown as THREE.DataTexture['mipmaps'];
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
