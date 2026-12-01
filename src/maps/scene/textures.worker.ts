// Calcule hors de la page les pixels que toutes les cartes partagent : deux secondes de travail.
import { detailPixels, noisePixels } from './texturePixels.ts';

const detail = detailPixels(), noise = noisePixels();
postMessage({ detail, noise }, { transfer: [detail.buffer, noise.buffer] });
