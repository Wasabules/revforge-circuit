// L'horizon de la Grande Droite : des collines, puis des montagnes, dont la plus haute au bout de la droite. Un anneau autour d'un terrain très allongé :
// il s'écarte du segment de la piste, et non de son milieu, pour que ses mailles soient les mêmes au bout et au milieu. Par secteurs : on n'en dessine que
// ce qu'on regarde.
import * as THREE from 'three';
import { clamp, fbm, noise2, ridged, smooth } from '../kit/num.ts';
import type { Ground } from '../kit/ground.ts';
import { lookIndex } from '../scene/groundMaterial.ts';
import { GroundSoup } from '../scene/groundMesh.ts';
import { spine } from './map.ts';
import { FIELD, LOOP } from './plan.ts';

/** Jusqu'où il va, du segment de la piste (m). */
const FAR = 11000;
const SECTORS = 8;

/** Le relief au loin. */
export function farHeight(x: number, y: number): number {
  const e = spine(x, y);
  const plain = 3.4 * fbm(x / 330, y / 330, 3, 1301) + 1.6 + smooth(1100, 3000, e) * 34 * (0.5 + fbm(x / 900, y / 900, 3, 1340));
  const t = smooth(2700, 6200, e);
  if (t <= 0) return plain;
  // Un massif droit devant, une chaîne au nord, des monts plus bas au sud et derrière.
  const a = Math.atan2(y, x - 2000), peak = Math.exp(-(((x - 10400) / 3600) ** 2) - ((y - 500) / 3300) ** 2);
  const range = 620 * smooth(0.1, 0.9, Math.sin(a)) + 250 + 130 * noise2(x / 2600, y / 2600, 1341);
  const wx = x + 300 * noise2(x / 1100, y / 1100, 1342), wy = y + 300 * noise2(x / 1100 + 9, y / 1100, 1343);
  const crest = Math.pow(ridged(wx / 2900 + 1.3, wy / 2900 + 0.4, 6, 1344, 0.52), 1.1);
  return plain + t * (range * (0.25 + 1.5 * crest) + 1500 * peak * (0.4 + 1.1 * crest));
}

export interface HorizonOptions {
  ground: Ground;
  material: THREE.Material;
  /** Ce que porte la plaine : le même dessin que celui du terrain. */
  plain: (x: number, y: number, z: number, slope: number, out: Float32Array) => void;
  around: number;
  rings: number;
  breathe: () => Promise<void>;
}

/** Un point du segment et la direction qui s'en écarte, à cette part du tour (0 : plein est). */
function ray(t: number, out: { x: number; ux: number; uy: number }): void {
  const cap = Math.PI * 5000, side = 2 * LOOP.x, whole = 2 * (cap + side);
  let s = (t * whole + 0.5 * cap) % whole;
  const west = s >= cap + side;
  if (west) s -= cap + side;
  const turn = Math.min(s, cap) / 5000 - Math.PI / 2, run = Math.max(0, s - cap), way = west ? -1 : 1;
  out.x = way * (LOOP.x - run);
  out.ux = way * Math.cos(turn);
  out.uy = way * Math.sin(turn);
}

export async function horizon(o: HorizonOptions): Promise<THREE.Group> {
  const { around, rings, ground } = o, row = around + 1;
  const P = new Float32Array(3 * (rings + 1) * row), at = { x: 0, ux: 1, uy: 0 };
  for (let k = 0; k <= around; k++) {
    ray(k / around, at);
    const box = Math.min(Math.abs(at.ux) > 1e-6 ? (FIELD.x1 - Math.abs(at.x)) / Math.abs(at.ux) : 1e9, Math.abs(at.uy) > 1e-6 ? FIELD.y1 / Math.abs(at.uy) : 1e9);
    for (let r = 0; r <= rings; r++) {
      const d = box + (FAR - box) * Math.pow(r / rings, 1.25), x = at.x + at.ux * d, y = at.uy * d, i = 3 * (r * row + k);
      // Au bord, il passe juste sous le terrain, puis le quitte.
      const edge = ground.height(clamp(x, FIELD.x0 + 0.5, FIELD.x1 - 0.5), clamp(y, FIELD.y0 + 0.5, FIELD.y1 - 0.5));
      P[i] = x;
      P[i + 1] = y;
      P[i + 2] = edge + (farHeight(x, y) - edge) * smooth(0, 260, d - box) - (r === 0 ? 1.2 : 0);
    }
    if (k % 48 === 47) await o.breathe();
  }
  const group = new THREE.Group(), weights = new Float32Array(8), wide = around / SECTORS;
  const ROCK = lookIndex('rock'), SNOW = lookIndex('concrete'), GRASS = lookIndex('grass');
  for (let q = 0; q < SECTORS; q++) {
    const soup = new GroundSoup(), idx: number[] = [], k0 = q * wide;
    for (let r = 0; r <= rings; r++) for (let j = 0; j <= wide; j++) {
      const k = k0 + j, p = (rr: number, kk: number): number => 3 * (clamp(rr, 0, rings) * row + ((kk + around) % around));
      const i = p(r, k), a = p(r + 1, k), b = p(r - 1, k), c = p(r, k + 1), d = p(r, k - 1);
      const ux = P[a] - P[b], uy = P[a + 1] - P[b + 1], uz = P[a + 2] - P[b + 2], vx = P[c] - P[d], vy = P[c + 1] - P[d + 1], vz = P[c + 2] - P[d + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      const x = P[i], y = P[i + 1], z = P[i + 2], slope = Math.hypot(nx, ny) / Math.max(0.05, nz), e = spine(x, y);
      const n = fbm(x / 420, y / 420, 3, 1345), out = Math.max(Math.abs(x) - FIELD.x1, Math.abs(y) - FIELD.y1, 0);
      // Un creux est plus sombre qu'une arête.
      const hollow = clamp((P[a + 2] + P[b + 2] + P[c + 2] + P[d + 2] - 4 * z) / (1.2 * l / Math.max(1, Math.hypot(vx, vy)) + 40), -0.25, 0.45);
      o.plain(x, y, z, slope, weights);
      // Les bois montent des vallées, la roche perce où c'est raide, la neige tient en haut et sur ce qui est moins raide.
      const wood = smooth(-0.02, 0.16, fbm(x / 520 + 2, y / 520, 3, 1346) + 0.2 * smooth(1400, 3600, e)) * (1 - smooth(560, 760, z + 190 * n)) * smooth(0, 700, out);
      const rock = smooth(0.42, 0.72, slope + 0.25 * n) * smooth(120, 360, z) + (1 - smooth(0.42, 0.72, slope + 0.25 * n)) * smooth(640, 900, z + 160 * n) * 0.7;
      const snow = smooth(840, 1120, z + 300 * n) * (1 - smooth(0.85, 1.25, slope));
      for (let g = 0; g < 8; g++) weights[g] *= (1 - wood) * (1 - rock) * (1 - snow);
      weights[GRASS] += wood * (1 - rock) * (1 - snow);
      weights[ROCK] += rock * (1 - snow);
      weights[SNOW] += snow;
      soup.vertex(x, y, z, [nx / l, ny / l, nz / l], weights, 0, 0, 60, 0, 0, 1 - 0.5 * wood * (1 - rock) * (1 - snow) - 0.6 * hollow);
    }
    for (let r = 0; r < rings; r++) for (let j = 0; j < wide; j++) {
      const a = r * (wide + 1) + j, b = a + 1, c = a + wide + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    for (const [name, v] of Object.entries(soup.attributes())) g.setAttribute(name, v);
    g.setIndex(idx);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, o.material);
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 6;
    mesh.name = 'horizon';
    group.add(mesh);
    await o.breathe();
  }
  return group;
}
