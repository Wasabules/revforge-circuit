// Les voitures garées : les six modèles du jeu, chacun fondu en une seule géométrie à couleurs de sommets, en cinq finesses (les niveaux 2 et 3 des
// voitures, puis trois réductions), sans ce que nul ne voit du dehors. Sans three ni DOM : un worker les construit, les essais aussi.
import { buildSoups } from '../../cars/car.ts';
import type { Soup } from '../../cars/kit/soup.ts';
import type { V3 } from '../../cars/kit/vec.ts';
import type { CarPhysics } from '../../cars/physics.ts';

/** Ce que porte un sommet : sa couleur (en racine) ; sa rugosité, son métal, son occlusion ; et d'où vient sa teinte (0 de lui-même, 1 la peinture, 2 l'accent). */
export interface PackedCar {
  position: Float32Array;
  normal: Int8Array;
  color: Uint8Array;
  surf: Uint8Array;
  index: Uint16Array | Uint32Array;
  triangles: number;
}
/** Les finesses, de la plus proche à la plus lointaine : la première vient à part, elle coûte autant que les autres ensemble. */
export const LEVELS = 5;

/** Les mailles des réductions (m). */
export const CLUSTERS = [0.085, 0.2, 0.4] as const;
const NAMES = ['paint', 'accent', 'trim', 'rig', 'glass', 'lens'] as const;
const FLAG: Record<(typeof NAMES)[number], number> = { paint: 1, accent: 2, trim: 0, rig: 0, glass: 3, lens: 4 };

interface Loose {
  pos: number[];
  nor: number[];
  col: number[];
  srf: number[];
  idx: number[];
}

function melt(soups: Partial<Record<string, Soup | undefined>>): Loose {
  const o: Loose = { pos: [], nor: [], col: [], srf: [], idx: [] };
  for (const name of NAMES) {
    const s = soups[name];
    if (!s || !s.triangles) continue;
    const base = o.pos.length / 3, flag = FLAG[name];
    for (let i = 0; i < s.vertices; i++) {
      o.pos.push(s.pos[3 * i], s.pos[3 * i + 1], s.pos[3 * i + 2]);
      o.nor.push(s.nor[3 * i], s.nor[3 * i + 1], s.nor[3 * i + 2]);
      // Vitres éteintes : sombres et lisses.
      const k = flag === 3 ? 0.25 : flag === 4 ? 0.6 : 1;
      o.col.push(s.col[3 * i] * k, s.col[3 * i + 1] * k, s.col[3 * i + 2] * k);
      if (flag === 1 || flag === 2) o.srf.push(0.34, 0.2, s.srf[4 * i + 2], flag);
      else if (flag === 3) o.srf.push(0.06, 0, 1, 0);
      else if (flag === 4) o.srf.push(0.12, 0, 1, 0);
      else o.srf.push(s.srf[4 * i], s.srf[4 * i + 1], s.srf[4 * i + 2], 0);
    }
    for (const i of s.idx) o.idx.push(base + i);
  }
  return o;
}

function join(a: Loose, b: Loose): Loose {
  const base = a.pos.length / 3;
  return { pos: [...a.pos, ...b.pos], nor: [...a.nor, ...b.nor], col: [...a.col, ...b.col], srf: [...a.srf, ...b.srf], idx: [...a.idx, ...b.idx.map((i) => base + i)] };
}

/** Au niveau 3 des voitures, le voile des jantes tourne sa face vers l'intérieur : on le remet à l'endroit, sans quoi l'on voit le sol à travers la roue. */
function dress(m: Loose, p: CarPhysics): void {
  const turned = new Set<number>();
  for (let t = 0; t < m.idx.length; t += 3) {
    const i = [m.idx[t], m.idx[t + 1], m.idx[t + 2]], at = (k: number, c: number): number => m.pos[3 * i[k] + c];
    const x = (at(0, 0) + at(1, 0) + at(2, 0)) / 3, y = (at(0, 1) + at(1, 1) + at(2, 1)) / 3, z = (at(0, 2) + at(1, 2) + at(2, 2)) / 3;
    const a = x > 0 ? 0 : 1, side = Math.sign(y);
    if (side * y < p.halfTrack[a] || Math.hypot(x - p.axleX[a], z - p.wheelZ[a]) > 0.8 * p.wheelZ[a]) continue;
    const ny = (at(1, 2) - at(0, 2)) * (at(2, 0) - at(0, 0)) - (at(1, 0) - at(0, 0)) * (at(2, 2) - at(0, 2));
    if (ny * side >= 0) continue;
    [m.idx[t + 1], m.idx[t + 2]] = [i[2], i[1]];
    for (const v of i) turned.add(v);
  }
  for (const v of turned) for (let c = 0; c < 3; c++) m.nor[3 * v + c] *= -1;
}

/** Adoucit la tôle : la normale et l'occlusion d'un point de peinture se moyennent avec celles de ses voisins qui regardent presque du même côté. */
const SOFT = 0.17, ALIKE = 0.84;
export function smooth(m: Loose): Loose {
  const n = m.pos.length / 3, cells = new Map<string, number[]>(), key = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  const cell = (v: number): number => Math.floor(v / SOFT);
  for (let i = 0; i < n; i++) {
    const f = m.srf[4 * i + 3];
    if (f !== 1 && f !== 2) continue;
    const k = key(cell(m.pos[3 * i]), cell(m.pos[3 * i + 1]), cell(m.pos[3 * i + 2])), c = cells.get(k);
    if (c) c.push(i);
    else cells.set(k, [i]);
  }
  const nor = [...m.nor], srf = [...m.srf];
  for (const [k, mine] of cells) {
    const [cx, cy, cz] = k.split(',').map(Number), near: number[] = [];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) near.push(...(cells.get(key(cx + a, cy + b, cz + c)) ?? []));
    for (const i of mine) {
      let x = 0, y = 0, z = 0, ao = 0, sum = 0;
      for (const j of near) {
        const d = Math.hypot(m.pos[3 * i] - m.pos[3 * j], m.pos[3 * i + 1] - m.pos[3 * j + 1], m.pos[3 * i + 2] - m.pos[3 * j + 2]);
        if (d >= SOFT || m.nor[3 * i] * m.nor[3 * j] + m.nor[3 * i + 1] * m.nor[3 * j + 1] + m.nor[3 * i + 2] * m.nor[3 * j + 2] < ALIKE) continue;
        const w = 1 - d / SOFT;
        x += w * m.nor[3 * j];
        y += w * m.nor[3 * j + 1];
        z += w * m.nor[3 * j + 2];
        ao += w * m.srf[4 * j + 2];
        sum += w;
      }
      const l = Math.hypot(x, y, z) || 1;
      nor[3 * i] = x / l;
      nor[3 * i + 1] = y / l;
      nor[3 * i + 2] = z / l;
      srf[4 * i + 2] = ao / sum;
    }
  }
  return { ...m, nor, srf };
}

/** Réduit un maillage : les sommets d'une même maille (et d'une même teinte) n'en font plus qu'un. */
export function cluster(m: Loose, size: number): Loose {
  const keys = new Map<string, number>(), to = new Int32Array(m.pos.length / 3);
  const o: Loose = { pos: [], nor: [], col: [], srf: [], idx: [] }, n: number[] = [];
  for (let i = 0; i < to.length; i++) {
    const flag = m.srf[4 * i + 3];
    // Deux faces dos à dos d'une tôle mince ne se confondent pas.
    const a = [0, 1, 2].map((k) => Math.abs(m.nor[3 * i + k])), main = a[0] > a[1] && a[0] > a[2] ? 0 : a[1] > a[2] ? 1 : 2;
    const k = `${Math.round(m.pos[3 * i] / size)},${Math.round(m.pos[3 * i + 1] / size)},${Math.round(m.pos[3 * i + 2] / size)},${flag},${main}${m.nor[3 * i + main] > 0 ? '+' : '-'}`;
    let at = keys.get(k);
    if (at === undefined) {
      at = n.length;
      keys.set(k, at);
      n.push(0);
      o.pos.push(0, 0, 0);
      o.nor.push(0, 0, 0);
      o.col.push(0, 0, 0);
      o.srf.push(0, 0, 0, flag);
    }
    to[i] = at;
    n[at]++;
    for (let c = 0; c < 3; c++) {
      o.pos[3 * at + c] += m.pos[3 * i + c];
      o.nor[3 * at + c] += m.nor[3 * i + c];
      o.col[3 * at + c] += m.col[3 * i + c];
      o.srf[4 * at + c] += m.srf[4 * i + c];
    }
  }
  for (let i = 0; i < n.length; i++) {
    const l = Math.hypot(o.nor[3 * i], o.nor[3 * i + 1], o.nor[3 * i + 2]) || 1;
    for (let c = 0; c < 3; c++) {
      o.pos[3 * i + c] /= n[i];
      o.col[3 * i + c] /= n[i];
      o.nor[3 * i + c] /= l;
      o.srf[4 * i + c] /= n[i];
    }
  }
  const seen = new Set<string>();
  for (let i = 0; i < m.idx.length; i += 3) {
    const a = to[m.idx[i]], b = to[m.idx[i + 1]], c = to[m.idx[i + 2]];
    if (a === b || b === c || a === c) continue;
    const k = [a, b, c].sort((x, y) => x - y).join();
    if (seen.has(k)) continue;
    seen.add(k);
    o.idx.push(a, b, c);
  }
  return o;
}

/** Les regards : le tour de la voiture à trois hauteurs, et d'en haut. */
const LOOKS: readonly V3[] = [
  ...[0.04, 0.4, 0.9].flatMap((e) => Array.from({ length: 10 }, (_, k): V3 => {
    const a = (2 * Math.PI * (k + e)) / 10;
    return [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)];
  })),
  [0, 0, 1],
];
/** La finesse d'un regard (m par point), et ce qu'une face affleurante peut avoir de retard (m). */
const PIXEL = 0.016, NEAR = 0.012;

/** Retire ce que nul ne voit du dehors, vitres opaques : l'habitacle, le dessous, l'envers des tôles. */
export function outside(m: Loose): Loose {
  const n = m.pos.length / 3, tris = m.idx.length / 3;
  const seen = new Uint8Array(tris), pu = new Float32Array(n), pv = new Float32Array(n), pw = new Float32Array(n);
  const face = new Float32Array(3 * tris);
  for (let t = 0; t < tris; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => 3 * m.idx[3 * t + k]);
    const ux = m.pos[b] - m.pos[a], uy = m.pos[b + 1] - m.pos[a + 1], uz = m.pos[b + 2] - m.pos[a + 2];
    const vx = m.pos[c] - m.pos[a], vy = m.pos[c + 1] - m.pos[a + 1], vz = m.pos[c + 2] - m.pos[a + 2];
    face[3 * t] = uy * vz - uz * vy;
    face[3 * t + 1] = uz * vx - ux * vz;
    face[3 * t + 2] = ux * vy - uy * vx;
  }
  const size = Math.ceil(5.6 / PIXEL), depth = new Float32Array(size * size), owner = new Int32Array(size * size);
  for (const w of LOOKS) {
    const l = Math.hypot(w[0], w[1]), u: V3 = l > 0.01 ? [-w[1] / l, w[0] / l, 0] : [1, 0, 0];
    const v: V3 = [w[1] * u[2] - w[2] * u[1], w[2] * u[0] - w[0] * u[2], w[0] * u[1] - w[1] * u[0]];
    depth.fill(-1e9);
    owner.fill(-1);
    for (let i = 0; i < n; i++) {
      const x = m.pos[3 * i], y = m.pos[3 * i + 1], z = m.pos[3 * i + 2] - 0.7;
      pu[i] = (u[0] * x + u[1] * y + u[2] * z) / PIXEL + size / 2;
      pv[i] = (v[0] * x + v[1] * y + v[2] * z) / PIXEL + size / 2;
      pw[i] = w[0] * x + w[1] * y + w[2] * z;
    }
    for (let t = 0; t < tris; t++) {
      const a = m.idx[3 * t], b = m.idx[3 * t + 1], c = m.idx[3 * t + 2];
      const area = (pu[b] - pu[a]) * (pv[c] - pv[a]) - (pu[c] - pu[a]) * (pv[b] - pv[a]);
      if (Math.abs(area) < 1e-6) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(pu[a], pu[b], pu[c]))), x1 = Math.min(size - 1, Math.floor(Math.max(pu[a], pu[b], pu[c])));
      const y0 = Math.max(0, Math.ceil(Math.min(pv[a], pv[b], pv[c]))), y1 = Math.min(size - 1, Math.floor(Math.max(pv[a], pv[b], pv[c])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const e = ((pu[c] - pu[b]) * (y - pv[b]) - (pv[c] - pv[b]) * (x - pu[b])) / area, f = ((pu[a] - pu[c]) * (y - pv[c]) - (pv[a] - pv[c]) * (x - pu[c])) / area, g = 1 - e - f;
        if (e < 0 || f < 0 || g < 0) continue;
        const q = e * pw[a] + f * pw[b] + g * pw[c], at = y * size + x;
        if (q > depth[at]) {
          depth[at] = q;
          owner[at] = t;
        }
      }
    }
    const faces = (t: number): boolean => face[3 * t] * w[0] + face[3 * t + 1] * w[1] + face[3 * t + 2] * w[2] > 0;
    for (const t of owner) if (t >= 0 && !seen[t] && faces(t)) seen[t] = 1;
    // Une face trop fine pour qu'un point y tombe : à ses propres points.
    for (let t = 0; t < tris; t++) {
      if (seen[t] || !faces(t)) continue;
      const a = m.idx[3 * t], b = m.idx[3 * t + 1], c = m.idx[3 * t + 2];
      for (const [e, f, g] of [[1 / 3, 1 / 3, 1 / 3], [0.5, 0.5, 0], [0, 0.5, 0.5], [0.5, 0, 0.5]]) {
        const x = Math.round(e * pu[a] + f * pu[b] + g * pu[c]), y = Math.round(e * pv[a] + f * pv[b] + g * pv[c]);
        if (x < 0 || y < 0 || x >= size || y >= size || e * pw[a] + f * pw[b] + g * pw[c] < depth[y * size + x] - NEAR) continue;
        seen[t] = 1;
        break;
      }
    }
  }
  const o: Loose = { pos: [], nor: [], col: [], srf: [], idx: [] }, to = new Int32Array(n).fill(-1);
  for (let t = 0; t < tris; t++) {
    if (!seen[t]) continue;
    for (let k = 0; k < 3; k++) {
      const i = m.idx[3 * t + k];
      if (to[i] < 0) {
        to[i] = o.pos.length / 3;
        for (let c = 0; c < 3; c++) {
          o.pos.push(m.pos[3 * i + c]);
          o.nor.push(m.nor[3 * i + c]);
          o.col.push(m.col[3 * i + c]);
        }
        for (let c = 0; c < 4; c++) o.srf.push(m.srf[4 * i + c]);
      }
      o.idx.push(to[i]);
    }
  }
  return o;
}

function pack(m: Loose): PackedCar {
  const n = m.pos.length / 3;
  const normal = new Int8Array(4 * n), color = new Uint8Array(4 * n), surf = new Uint8Array(4 * n);
  const unit = (v: number): number => Math.max(0, Math.min(1, v));
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < 3; c++) {
      normal[4 * i + c] = Math.round(127 * Math.max(-1, Math.min(1, m.nor[3 * i + c])));
      // En racine : les noirs gardent leurs nuances sur huit bits.
      color[4 * i + c] = Math.round(255 * Math.sqrt(unit(m.col[3 * i + c])));
      surf[4 * i + c] = Math.round(255 * unit(m.srf[4 * i + c]));
    }
    surf[4 * i + 3] = m.srf[4 * i + 3];
  }
  return { position: new Float32Array(m.pos), normal, color, surf, index: n > 65535 ? new Uint32Array(m.idx) : new Uint16Array(m.idx), triangles: m.idx.length / 3 };
}

/** La finesse de près. */
export const buildFine = (p: CarPhysics): PackedCar => pack(smooth(outside(melt(buildSoups(p, 2).soups))));
/** Les autres. */
export function buildPlain(p: CarPhysics): PackedCar[] {
  const { soups } = buildSoups(p, 3), wheels = melt({ rig: soups.rig });
  dress(wheels, p);
  const plain = smooth(outside(join(melt({ ...soups, rig: undefined }), wheels)));
  return [pack(plain), ...CLUSTERS.map((c) => pack(cluster(plain, c)))];
}

export const buffersOf = (levels: readonly PackedCar[]): ArrayBuffer[] => levels.flatMap((l) => [l.position, l.normal, l.color, l.surf, l.index].map((a) => a.buffer as ArrayBuffer));
