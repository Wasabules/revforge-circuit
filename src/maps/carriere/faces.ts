// Les fronts de taille : des bancs de calcaire, les mêmes d'un front à l'autre, chacun en retrait ou en avant du précédent, fendus en blocs, une banquette
// de débris au bord de chaque banc, un éboulis au pied. Le terrain, derrière, monte aussi, plus rond : le front le cache. La matière est celle du sol.
// Les merlons aussi : un bourrelet de terre bosselé.
import * as THREE from 'three';
import type { Ground } from '../kit/ground.ts';
import { clamp, hash2, noise2, smooth } from '../kit/num.ts';
import { toLight, touches, type CascadeSize, type LightAxes, type Spot } from '../scene/cascades.ts';
import { casterMaterial } from '../scene/decor.ts';
import { lookIndex } from '../scene/groundMaterial.ts';
import { GroundSoup } from '../scene/groundMesh.ts';
import type { Layer } from '../scene/base.ts';
import type { ShadowSource } from '../scene/sunShadows.ts';
import type { V3 } from '../../cars/kit/vec.ts';
import type { Wall } from '../types.ts';
import type { Face } from './map.ts';

/** Les bancs, du fond au plateau : le haut de chacun, son retrait (m), s'il est tendre (en creux, sombre). */
const BEDS: { top: number; set: number; soft: boolean }[] = [];
for (let z = -6, k = 0; z < 62; k++) {
  const soft = hash2(k, 1, 961) < 0.2;
  z += soft ? 0.22 + 0.36 * hash2(k, 2, 961) : 0.7 + 1.5 * hash2(k, 2, 961) ** 1.6;
  BEDS.push({ top: z, set: soft ? 0.34 + 0.2 * hash2(k, 3, 961) : 0.36 * (hash2(k, 3, 961) - 0.5), soft });
}
/** Le pendage : les bancs penchent un peu. */
const dip = (x: number, y: number): number => 0.014 * x - 0.006 * y + 0.5 * noise2(x / 90, y / 90, 962);

const STEP = 1.9;
/** Le côté d'une case (m). */
const CELL = 120;
interface Column { x: number; y: number; n: [number, number]; z0: number; z1: number; lean: number; dz: number; s: number }

export class CliffLayer implements Layer, ShadowSource {
  readonly object = new THREE.Group();
  readonly triangles: number;
  private readonly parts: { mesh: THREE.Mesh; caster: THREE.Mesh | null; x: number; y: number; z: number; radius: number }[] = [];
  private readonly caster = casterMaterial();
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };
  /** Par case du plan : tout ce qui y tient, en un maillage ; `cast` : ce qui porte ombre. */
  private readonly cells = new Map<string, { soup: GroundSoup; idx: number[]; cast: number[] }>();
  private cell(x: number, y: number): { soup: GroundSoup; idx: number[]; cast: number[] } {
    const key = `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;
    let c = this.cells.get(key);
    if (!c) this.cells.set(key, (c = { soup: new GroundSoup(), idx: [], cast: [] }));
    return c;
  }

  constructor(ground: Ground, faces: readonly Face[], berms: readonly Wall[], material: THREE.Material, sun: V3) {
    const R = lookIndex('rock'), D = lookIndex('dirt'), S = lookIndex('gravel');
    const wall = new Float32Array(8), ledge = new Float32Array(8), cap = new Float32Array(8);
    wall[R] = 1;
    const soft = new Float32Array(8), stain = new Float32Array(8), talus = new Float32Array(8);
    soft[R] = 0.45;
    soft[D] = 0.55;
    stain[R] = 0.72;
    stain[S] = 0.28;
    talus[D] = 0.45;
    talus[S] = 0.55;
    ledge[R] = 0.45;
    ledge[D] = 0.55;
    cap[D] = 0.7;
    cap[S] = 0.3;
    let triangles = 0;
    faces.forEach((f, number) => {
      const line = resample(f.points, STEP);
      // Par tronçons d'une quarantaine de pas : ce qu'on ne regarde pas ne se dessine pas.
      for (let from = 0; from + 2 < line.length; from += 44) {
        const to = Math.min(line.length - 1, from + 44 + (line.length - 1 - from - 44 < 8 ? 8 : 0));
        const middle = line[Math.round((from + to) / 2)];
        const { soup, idx, cast } = this.cell(middle[0], middle[1]), before = idx.length;
        let nx = 0, ny = 0;
        const cols: Column[] = [];
        for (let i = from; i <= to; i++) {
          const a = line[Math.max(0, i - 2)], b = line[Math.min(line.length - 1, i + 2)];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          const n: [number, number] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
          nx += n[0];
          ny += n[1];
          const [x, y] = line[i];
          const z0 = Math.min(ground.height(x - 0.7 * n[0], y - 0.7 * n[1]), ground.height(x, y)), z1 = Math.max(z0 + 0.05, ground.height(x + 7.6 * n[0], y + 7.6 * n[1]));
          // Aux bouts d'un front, il se couche dans le terrain.
          const end = Math.min(smooth(-1, 7, i), smooth(-1, 7, line.length - 1 - i));
          cols.push({ x, y, n, z0: z0 - 0.5, z1: z0 + (z1 - z0) * (0.04 + 0.96 * end), lean: Math.min(4.6, 1.1 + 0.34 * (z1 - z0)) + 2.6 * (1 - end), dz: dip(x, y), s: i * STEP });
        }
        const first = BEDS.findIndex((b) => b.top + Math.min(...cols.map((c) => c.dz)) > Math.min(...cols.map((c) => c.z0)));
        const last = BEDS.findIndex((b) => b.top + Math.min(...cols.map((c) => c.dz)) > Math.max(...cols.map((c) => c.z1)));
        type P = [number, number, number];
        /** La paroi du banc j à la colonne c : son bas, son haut, son écart. */
        const at = (c: Column, j: number, z: number): P => {
          const bed = BEDS[j];
          const t = clamp((z - c.z0) / Math.max(0.5, c.z1 - c.z0), 0, 1);
          const size = 2.2 + 3.4 * hash2(j, 4, 961);
          const block = bed.soft ? 0.1 * noise2(c.s / 1.7, j, 963) : 0.95 * (hash2(Math.floor(c.s / size + 7.3 * hash2(j, 5, 961)), j + 61 * number, 964) - 0.5);
          const o = c.lean * t - 0.55 + bed.set + block + 0.55 * noise2(c.s / 11 + 3.7 * number, z / 7, 965) * Math.min(1, 3 * t);
          return [c.x + c.n[0] * o, c.y + c.n[1] * o, z];
        };
        const quad = (a: P, b: P, c: P, d: P, w: Float32Array, ao: readonly [number, number, number, number]): void => {
          const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
          let N = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
          const l = Math.hypot(...N);
          if (l < 0.02) return;
          N = N.map((v) => v / l);
          const base = [a, b, c, d].map((p, k) => soup.vertex(p[0], p[1], p[2], N, w, 0, 0, 60, 0, 0, ao[k]));
          idx.push(base[0], base[1], base[2], base[0], base[2], base[3]);
        };
        for (let q = 0; q + 1 < cols.length; q++) {
          const A = cols[q], B = cols[q + 1];
          if (Math.max(A.z1 - A.z0, B.z1 - B.z0) < 0.8) continue;
          const clampTo = (c: Column, z: number): number => clamp(z, c.z0, c.z1);
          let top: [P, P] | null = null;
          for (let j = Math.max(0, first); j <= (last < 0 ? BEDS.length - 1 : last); j++) {
            const za0 = clampTo(A, j ? BEDS[j - 1].top + A.dz : -9), za1 = clampTo(A, BEDS[j].top + A.dz), zb0 = clampTo(B, j ? BEDS[j - 1].top + B.dz : -9), zb1 = clampTo(B, BEDS[j].top + B.dz);
            if (za1 - za0 < 0.02 && zb1 - zb0 < 0.02) continue;
            const a0 = at(A, j, za0), b0 = at(B, j, zb0), a1 = at(A, j, za1), b1 = at(B, j, zb1);
            // Une paroi presque droite dans son banc : l'écart est celui de son milieu.
            const am = at(A, j, 0.5 * (za0 + za1)), bm = at(B, j, 0.5 * (zb0 + zb1));
            for (const [p, m] of [[a0, am], [a1, am], [b0, bm], [b1, bm]]) {
              p[0] = m[0];
              p[1] = m[1];
            }
            const foot = (c: Column, z: number): number => 0.6 + 0.4 * smooth(0, 2.4, z - c.z0 - 0.4);
            const k = BEDS[j].soft ? 0.74 : 1;
            // Le bord du banc du dessous : sa banquette.
            if (top) quad(top[0], top[1], b0, a0, ledge, [0.95, 0.95, 0.72 * k, 0.72 * k]);
            quad(a0, b0, b1, a1, BEDS[j].soft ? soft : hash2(j, 8, 961) < 0.3 ? stain : wall, [foot(A, za0) * k * 0.9, foot(B, zb0) * k * 0.9, foot(B, zb1) * k, foot(A, za1) * k]);
            top = [a1, b1];
          }
          if (top) {
            // Le dessus rejoint le terrain, un peu dessous.
            const c = (p: Column, out: number, dz: number): P => {
              const x = p.x + p.n[0] * out, y = p.y + p.n[1] * out;
              return [x, y, ground.height(x, y) + dz];
            };
            const a = c(A, 7.4, 0.04), b = c(B, 7.4, 0.04);
            quad(top[0], top[1], b, a, cap, [1, 1, 1, 1]);
            quad(a, b, c(B, 9.2, -0.16), c(A, 9.2, -0.16), cap, [1, 1, 1, 1]);
          }
        }
        // L'éboulis : un talus de débris contre le pied, par tas.
        const pile = (c: Column, k: number): { p: P; top: number } => {
          const heap = smooth(-0.25, 0.5, noise2(c.s / 12 + 5.1 * number, 3.3, 966)) * Math.min(1, (c.z1 - c.z0) / 4);
          const out = f.scree * (0.35 + 0.65 * heap), t = [-1.6, -0.2, 0.45, 1][k];
          const x = c.x - c.n[0] * out * t, y = c.y - c.n[1] * out * t;
          const rise = k === 3 ? -0.12 : heap * f.scree * [0.95, 0.72, 0.3, 0][k] * (1 + 0.35 * noise2(c.s / 2.1, k + 9 * number, 967)) - (k === 0 ? 0 : 0.03);
          const z = ground.height(x, y);
          return { p: [x, y, k === 0 ? Math.min(z, c.z0 + 0.5) + rise : z + rise], top: heap };
        };
        for (let q = 0; q + 1 < cols.length; q++) for (let k = 0; k < 3; k++) {
          const a = pile(cols[q], k), b = pile(cols[q + 1], k), e = pile(cols[q], k + 1), h = pile(cols[q + 1], k + 1);
          if (Math.max(a.top, b.top) < 0.06) continue;
          const N = [cols[q], cols[q + 1]].map((c, i) => {
            const l = 0.62 + 0.3 * noise2(c.s / 2.3, i + k, 968);
            const m = Math.hypot(l, 1);
            return [(-c.n[0] * l) / m, (-c.n[1] * l) / m, 1 / m];
          });
          const base = [e.p, h.p, b.p, a.p].map((p, i) => soup.vertex(p[0], p[1], p[2], N[i === 1 || i === 2 ? 1 : 0], talus, 0, 0, 60, 0, 0, k === 0 && i > 1 ? 0.75 : 1));
          idx.push(base[0], base[1], base[2], base[0], base[2], base[3]);
        }
        triangles += (idx.length - before) / 3;
        // Un front tourné vers le soleil ne porte pas d'ombre : elle tombe dans la colline.
        const l = Math.hypot(nx, ny) || 1;
        if ((-nx / l) * sun[0] + (-ny / l) * sun[1] < 0.35) for (let i = before; i < idx.length; i++) cast.push(idx[i]);
      }
    });
    for (const w of berms) {
      const line = resample(w.points.map((p) => [p[0], p[1]] as [number, number]), 1.3);
      for (let from = 0; from + 1 < line.length; from += 40) {
        const to = Math.min(line.length - 1, from + 40);
        const middle = line[Math.round((from + to) / 2)];
        const { soup, idx, cast } = this.cell(middle[0], middle[1]), base = soup.count, before = idx.length;
        // Le profil : un pied, un flanc, une crête émoussée, bosselée.
        const across = [-1.75, -1.15, -0.62, -0.18, 0.3, 0.75, 1.25, 1.8], up = [-0.15, 0.22, 0.62, 0.84, 0.82, 0.55, 0.2, -0.15];
        const rows: V3[][] = [];
        for (let i = from; i <= to; i++) {
          const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)];
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l, ny = (b[0] - a[0]) / l;
          const end = Math.min(1, smooth(-1, 3, i), smooth(-1, 3, line.length - 1 - i));
          rows.push(across.map((o, k) => {
            const j = 0.24 * noise2(i * 0.9, k * 1.7, 968), x = line[i][0] + nx * (o + j), y = line[i][1] + ny * (o + j);
            const h = up[k] * end * (w.height / 1.05) * (1 + 0.28 * noise2(i / 2.3, 0.6 * k, 969)) + (k > 0 && k < 7 ? 0.1 * noise2(i * 0.8, k + 0.5, 970) : 0);
            return [x, y, ground.height(x, y) + h];
          }));
        }
        const at = (i: number, k: number): V3 => rows[clamp(i, 0, rows.length - 1)][clamp(k, 0, across.length - 1)];
        for (let i = 0; i < rows.length; i++) for (let k = 0; k < across.length; k++) {
          const p = at(i, k), a = at(i + 1, k), b = at(i - 1, k), c = at(i, k + 1), d = at(i, k - 1);
          const ux = a[0] - b[0], uy = a[1] - b[1], uz = a[2] - b[2], vx = c[0] - d[0], vy = c[1] - d[1], vz = c[2] - d[2];
          const N = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
          const l = Math.hypot(...N) || 1;
          soup.vertex(p[0], p[1], p[2], N.map((v) => v / l), k > 1 && k < 6 ? cap : talus, 0, 0, 60, 0, 0, k === 0 || k === 7 ? 0.82 : 1);
        }
        for (let i = 0; i + 1 < rows.length; i++) for (let k = 0; k + 1 < across.length; k++) {
          const a = base + i * across.length + k, b = a + across.length;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
        triangles += (idx.length - before) / 3;
        for (let i = before; i < idx.length; i++) cast.push(idx[i]);
      }
    }
    this.triangles = triangles;
    for (const c of this.cells.values()) this.push(c.soup, c.idx, c.cast, material);
  }

  /** Un maillage de plus, et ce qui porte son ombre. */
  private push(soup: GroundSoup, idx: number[], cast: number[], material: THREE.Material): void {
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(soup.attributes())) g.setAttribute(k, a);
    g.setIndex(new THREE.BufferAttribute(soup.count > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx), 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = 4;
    mesh.name = 'front';
    this.object.add(mesh);
    let caster: THREE.Mesh | null = null;
    if (cast.length) {
      const part = new THREE.BufferGeometry();
      part.setAttribute('position', g.getAttribute('position'));
      part.setIndex(new THREE.BufferAttribute(soup.count > 65535 ? Uint32Array.from(cast) : Uint16Array.from(cast), 1));
      part.boundingSphere = g.boundingSphere;
      caster = new THREE.Mesh(part, this.caster);
      caster.matrixAutoUpdate = caster.matrixWorldAutoUpdate = false;
      caster.matrixWorld.makeRotationX(-Math.PI / 2);
      caster.name = 'ombre_front';
      caster.userData.weight = cast.length / 3;
    }
    const c = g.boundingSphere!;
    this.parts.push({ mesh, caster, x: c.center.x, y: c.center.y, z: c.center.z, radius: c.radius });
  }

  collect(_k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void {
    for (const p of this.parts) {
      if (!p.caster) continue;
      toLight(axes, p.x, p.y, p.z, this.spot);
      if (touches(size, box, this.spot.u, this.spot.v, p.radius)) out.push(p.caster);
    }
  }

  dispose(): void {
    this.caster.dispose();
    for (const p of this.parts) p.caster?.geometry.dispose();
  }
}

/** Une ligne à pas constant. */
function resample(pts: readonly (readonly [number, number])[], step: number): [number, number][] {
  const out: [number, number][] = [[pts[0][0], pts[0][1]]];
  let carry = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
    const l = Math.hypot(bx - ax, by - ay);
    let t = step - carry;
    while (t <= l) {
      out.push([ax + ((bx - ax) * t) / l, ay + ((by - ay) * t) / l]);
      t += step;
    }
    carry = l - (t - step);
  }
  return out;
}
