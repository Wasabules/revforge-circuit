// Les fronts de taille : des bancs de calcaire, les mêmes d'un front à l'autre, fendus en blocs. Chaque bloc a son écart, son biais, son arête cassée ; il en
// manque, il en dépasse : le soleil fait le reste. De la poussière sur le dessus des bancs, un éboulis au pied. Le terrain, derrière, monte aussi, plus rond :
// le front le cache. La matière est celle du sol. Les merlons aussi : un bourrelet de terre bosselé.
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

const STEP = 1.2;
/** Le côté d'une case (m). */
const CELL = 120;
interface Column { x: number; y: number; n: [number, number]; z0: number; z1: number; lean: number; span: number; dz: number; s: number; end: number }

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

  /** `near` : à quelle distance passe la piste (m) ; un bloc qu'elle frôle est taillé fin, un bloc qu'elle ne voit que de loin, non. */
  constructor(ground: Ground, faces: readonly Face[], berms: readonly Wall[], material: THREE.Material, sun: V3, near: (x: number, y: number) => number) {
    const R = lookIndex('rock'), D = lookIndex('dirt'), S = lookIndex('gravel');
    const wall = new Float32Array(8), ledge = new Float32Array(8), cap = new Float32Array(8);
    wall[R] = 1;
    const soft = new Float32Array(8), talus = new Float32Array(8);
    soft[R] = 0.75;
    soft[D] = 0.25;
    talus[D] = 0.4;
    talus[S] = 0.6;
    ledge[D] = 0.85;
    ledge[S] = 0.15;
    cap[D] = 0.7;
    cap[S] = 0.3;
    let triangles = 0;
    faces.forEach((f, number) => {
      let total = 0;
      for (let i = 1; i < f.points.length; i++) total += Math.hypot(f.points[i][0] - f.points[i - 1][0], f.points[i][1] - f.points[i - 1][1]);
      // Le pas tombe juste : un morceau finit où commence le suivant.
      const step = total / Math.max(1, Math.round(total / STEP));
      const line = resample(f.points, step - 1e-7);
      if (line.length < 6) return;
      // Les colonnes du front : leur place, leur normale (vers la roche), le pied et le haut.
      const cols: Column[] = line.map(([x, y], i) => {
        const a = line[Math.max(0, i - 3)], b = line[Math.min(line.length - 1, i + 3)];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const n: [number, number] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        const z0 = Math.min(ground.height(x - 0.7 * n[0], y - 0.7 * n[1]), ground.height(x, y)), z1 = Math.max(z0 + 0.05, ground.height(x + 7.6 * n[0], y + 7.6 * n[1]));
        // Aux bouts d'un front, il se couche dans le terrain.
        const end = Math.min(f.ends[0] ? smooth(-1, 9, i) : 1, f.ends[1] ? smooth(-1, 9, line.length - 1 - i) : 1);
        return { x, y, n, z0: z0 - 0.5, z1: z0 + (z1 - z0) * (0.04 + 0.96 * end), lean: Math.min(4.6, 1.1 + 0.34 * (z1 - z0)), span: z1 - z0 + 0.5, dz: dip(x, y), s: i * step, end };
      });
      const L = (cols.length - 1) * step;
      type P = [number, number, number];
      const C: Column = { x: 0, y: 0, n: [0, 0], z0: 0, z1: 0, lean: 0, span: 1, dz: 0, s: 0, end: 1 };
      /** Une colonne à cette abscisse. */
      const colAt = (u: number): Column => {
        const i = Math.min(cols.length - 2, Math.floor(u / step)), t = u / step - i, p = cols[i], q = cols[i + 1];
        C.x = p.x + t * (q.x - p.x);
        C.y = p.y + t * (q.y - p.y);
        C.n[0] = p.n[0] + t * (q.n[0] - p.n[0]);
        C.n[1] = p.n[1] + t * (q.n[1] - p.n[1]);
        C.z0 = p.z0 + t * (q.z0 - p.z0);
        C.z1 = p.z1 + t * (q.z1 - p.z1);
        C.lean = p.lean + t * (q.lean - p.lean);
        C.span = p.span + t * (q.span - p.span);
        C.dz = p.dz + t * (q.dz - p.dz);
        C.s = u;
        return C;
      };
      const put = (u: number, o: number, z: number): P => {
        const c = colAt(u);
        return [c.x + c.n[0] * o, c.y + c.n[1] * o, z];
      };
      // Le maillage va par tronçons, pour qu'on ne dessine pas ce qu'on ne regarde pas.
      let open = { ...this.cell(cols[0].x, cols[0].y), before: 0, from: -1, nx: 0, ny: 0 };
      const close = (): void => {
        const { idx, cast, before, nx, ny } = open;
        triangles += (idx.length - before) / 3;
        // Un front tourné vers le soleil ne porte pas d'ombre : elle tombe dans la colline.
        const l = Math.hypot(nx, ny) || 1;
        if (open.from >= 0 && (-nx / l) * sun[0] + (-ny / l) * sun[1] < 0.35) for (let i = before; i < idx.length; i++) cast.push(idx[i]);
      };
      const facet = (a: P, b: P, c: P, w: Float32Array, p: number, q: number, r: number): void => {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const N = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const l = Math.hypot(...N);
        if (l < 0.004) return;
        for (let i = 0; i < 3; i++) N[i] /= l;
        const { soup, idx } = open;
        idx.push(soup.vertex(a[0], a[1], a[2], N, w, 0, 0, 60, 0, 0, p), soup.vertex(b[0], b[1], b[2], N, w, 0, 0, 60, 0, 0, q), soup.vertex(c[0], c[1], c[2], N, w, 0, 0, 60, 0, 0, r));
      };
      /** Un quadrilatère gauche : deux facettes, une cassure entre elles. */
      const tri4 = (a: P, b: P, c: P, d: P, w: Float32Array, ao: readonly number[], flip: boolean): void => {
        if (flip) {
          facet(a, b, c, w, ao[0], ao[1], ao[2]);
          facet(a, c, d, w, ao[0], ao[2], ao[3]);
        } else {
          facet(a, b, d, w, ao[0], ao[1], ao[3]);
          facet(b, c, d, w, ao[1], ao[2], ao[3]);
        }
      };
      const quad = (a: P, b: P, c: P, d: P, w: Float32Array, ao: readonly [number, number, number, number]): void => {
        const ux = c[0] - a[0], uy = c[1] - a[1], uz = c[2] - a[2], vx = d[0] - b[0], vy = d[1] - b[1], vz = d[2] - b[2];
        let N = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const l = Math.hypot(...N);
        if (l < 0.006) return;
        N = N.map((v) => v / l);
        const { soup, idx } = open;
        const base = [a, b, c, d].map((p, k) => soup.vertex(p[0], p[1], p[2], N, w, 0, 0, 60, 0, 0, ao[k]));
        idx.push(base[0], base[1], base[2], base[0], base[2], base[3]);
      };
      /** Le flanc d'un bloc, en travers du front : de `a` à `b` vers la roche ; `right` : il regarde vers la suite du front. */
      const flank = (u: number, a: number, b: number, zl: number, zh: number, right: boolean, w: Float32Array, tilt = 0): void => {
        if (zh - zl < 0.05) return;
        const g0 = clamp(u - 0.5 * tilt, 0, L), g1 = clamp(u + 0.5 * tilt, 0, L);
        const p = put(g0, a - 0.05, zl), q = put(g0, b, zl), e = put(g1, b + 0.05, zh), g = put(g1, a, zh);
        if (right) quad(p, q, e, g, w, [0.88, 0.7, 0.72, 0.94]);
        else quad(q, p, g, e, w, [0.7, 0.88, 0.94, 0.72]);
      };
      /** Ce que fait le banc du dessous à chaque pas : rien ne le surplombe. */
      const under = new Float32Array(Math.ceil(L / 0.6) + 2).fill(-9);
      const before = under.slice(), roof = under.slice();
      for (let q = 0; q < roof.length; q++) roof[q] = colAt(Math.min(L, 0.6 * q)).z0;
      const carried = roof.slice();
      /** L'arête du haut de ce qui est déjà posé, à chaque pas. */
      const lip = new Float32Array(under.length).fill(-9), lips = lip.slice();
      const seed = 61 * number;
      for (let j = 0; j < BEDS.length; j++) {
        const bed = BEDS[j], low = j ? BEDS[j - 1].top : -9;
        before.set(under);
        carried.set(roof);
        lips.set(lip);
        let u = -2.6 * hash2(j, seed, 971);
        let prev = null as { o: number; zl: number; zh: number } | null;
        for (let k = 0; u < L - 0.05; k++) {
          // Beaucoup de longs pans, quelques blocs courts : une roche fendue, pas un mur maçonné.
          const len = (bed.soft ? 3.2 : 0.8 + 6.4 * hash2(k, j + seed, 972) ** 1.9) * f.coarse;
          const ua = Math.max(0, u), ub = Math.min(L, u + len);
          const w = bed.soft ? soft : wall;
          u += len;
          if (ub - ua < 0.25) continue;
          const A = colAt(ua), leanA = A.lean, spanA = A.span, footA = A.z0, dipA = A.dz, fullA = bed.top + dipA, highA = A.z1;
          const B = colAt(ub), leanB = B.lean, spanB = B.span, footB = B.z0, dipB = B.dz, fullB = bed.top + dipB, highB = B.z1;
          const away = near(B.x, B.y);
          // De loin, un lit tendre ne se voit pas : le bloc du dessus descend jusqu'à celui du dessous.
          if (bed.soft && away > 60) {
            prev = null;
            continue;
          }
          // En haut, un front finit en marches : un bloc garde son dessus le long du banc, abaissé d'un bout à l'autre, ou il n'est pas là.
          const cut = Math.max(0, fullA - highA, fullB - highB);
          // Il descend jusqu'à ce qui le porte : si le banc du dessous s'arrête là, le bloc est plus haut, et rien ne flotte.
          let holdA = Infinity, holdB = Infinity;
          const qa = Math.floor(ua / 0.6), qb = Math.ceil(ub / 0.6);
          for (let q = qa; q <= qb; q++) {
            if (2 * q <= qa + qb) holdA = Math.min(holdA, carried[q]);
            if (2 * q >= qa + qb) holdB = Math.min(holdB, carried[q]);
          }
          const za0 = Math.max(footA, Math.min(low + dipA, holdA)), zb0 = Math.max(footB, Math.min(low + dipB, holdB));
          const za1 = Math.max(za0, fullA - cut), zb1 = Math.max(zb0, fullB - cut);
          if (Math.min(fullA - footA, fullB - footB) < 0.1 || Math.max(za1 - za0, zb1 - zb0) < 0.25 || (cut > 0 && bed.top - low - cut < 0.3 * Math.min(2, bed.top - low))) {
            if (prev) flank(ua, prev.o, prev.o + 3, prev.zl, prev.zh, true, w);
            prev = null;
            continue;
          }
          if (open.from < 0 || ub - open.from > 48) {
            if (open.from >= 0) close();
            const c = this.cell(B.x, B.y);
            open = { ...c, before: c.idx.length, from: ua, nx: 0, ny: 0 };
          }
          open.nx += B.n[0];
          open.ny += B.n[1];
          const r = hash2(k, j + seed, 973), odd = hash2(k, j + seed, 974);
          // Un bloc a son écart, son petit biais ; quelques-uns manquent, d'autres dépassent.
          const own = bed.soft ? 0.12 * noise2(ua / 1.9, j, 963) : 0.17 * (r - 0.5) + (odd < 0.09 ? 0.22 + 0.5 * r : odd > 0.95 ? -0.24 : 0);
          const yaw = bed.soft ? 0 : 0.045 * (hash2(k, j + seed, 975) - 0.5) * Math.min(len, 4);
          const at = (lean: number, z: number, foot: number, span: number): number => lean * clamp((z - foot) / span, 0, 1) - 0.5 + bed.set + own;
          let oa = at(leanA, 0.5 * (za0 + za1), footA, spanA) - yaw, ob = at(leanB, 0.5 * (zb0 + zb1), footB, spanB) + yaw;
          // Jamais bien plus avant que le banc qui le porte.
          let least = -9;
          for (let q = Math.floor(ua / 0.6); q <= Math.ceil(ub / 0.6); q++) least = Math.max(least, before[q]);
          oa = Math.max(oa, Math.min(least - 0.16, oa + 0.7));
          ob = Math.max(ob, Math.min(least - 0.16, ob + 0.7));
          for (let q = Math.floor(ua / 0.6); q <= Math.ceil(ub / 0.6); q++) {
            const t = clamp((q * 0.6 - ua) / (ub - ua), 0, 1);
            under[q] = oa + (ob - oa) * t;
            roof[q] = za1 + (zb1 - za1) * t;
          }
          // Les joints penchent ; l'arête du haut est cassée, plus ou moins à chaque point.
          const tall = Math.min(za1 - za0, zb1 - zb0);
          const tiltA = k === 0 ? 0 : 0.5 * (hash2(k, j + seed, 979) - 0.5) * (za1 - za0), tiltB = 0.5 * (hash2(k + 1, j + seed, 979) - 0.5) * (zb1 - zb0);
          const fine = away < 27 && !bed.soft, some = away < 60 && !bed.soft;
          const nu = Math.max(1, Math.round((ub - ua) / (fine ? 1.3 : some ? 2.4 : 5))), nv = fine ? Math.max(1, Math.round(tall / 0.95)) : some && tall > 1.7 ? 2 : 1;
          // L'arête cassée a sa rangée, sauf de loin.
          const top = some ? nv + 1 : nv;
          const tone = 0.965 + 0.035 * hash2(k, j + seed, 977);
          const rows: P[][] = [], shades: number[][] = [], tops: number[] = [];
          for (let v = 0; v <= top; v++) {
            const row: P[] = [], ao: number[] = [];
            for (let h = 0; h <= nu; h++) {
              const t = h / nu, zl = za0 + t * (zb0 - za0), zh = za1 + t * (zb1 - za1);
              // L'avant-dernière rangée est sous l'arête, la dernière derrière elle.
              const chip = bed.soft ? 0.02 : Math.min(0.42 * (zh - zl), 0.03 + 0.34 * hash2(h + 7 * k, j + seed, 976) ** 3);
              const e = v === top ? 1 : (v / nv) * (1 - chip / Math.max(0.05, zh - zl));
              const z = zl + e * (zh - zl), lean = tiltA * (1 - t) + tiltB * t;
              const inner = h > 0 && h < nu;
              const g = clamp(ua + t * (ub - ua) + lean * (e - 0.5) + (inner && v > 0 && v <= nv ? 0.3 * (hash2(h + 11 * k, 13 * v + j + seed, 980) - 0.5) : 0), 0, L);
              // Le relief de la cassure : des bosses d'un mètre, des éclats.
              const bump = bed.soft ? 0 : 0.2 * noise2(g / 2.9 + 3.7 * number, z / 2.1, 965) + (fine ? 0.13 * noise2(g / 0.83, z / 0.7 + 5 * number, 981) + 0.07 * (hash2(h + 5 * k, 3 * v + j + seed, 982) - 0.5) : 0);
              let o = oa + t * (ob - oa) + 0.05 * e + bump * (v > nv ? 0.6 : 1) + (v > nv ? 0.75 * chip + 0.02 : 0);
              // Son pied est sur l'arête du dessous : il s'avance au-dessus d'elle, sans fente.
              if (v === 0) {
                const q = clamp(g / 0.6, 0, lips.length - 1.001), i = Math.floor(q);
                o = Math.max(o, lips[i] + (lips[i + 1] - lips[i]) * (q - i) - 0.03);
              }
              if (v === top) tops.push(o);
              row.push(put(g, o, z));
              ao.push(tone * (0.6 + 0.4 * smooth(0.2, 2.6, z - footA - 0.4)) * (v === 0 ? 0.82 : 1) * (1 - 0.5 * clamp(bump, 0, 0.3)));
            }
            rows.push(row);
            shades.push(ao);
          }
          for (let v = 0; v < top; v++) for (let h = 0; h < nu; h++) tri4(rows[v][h], rows[v][h + 1], rows[v + 1][h + 1], rows[v + 1][h], w, [shades[v][h], shades[v][h + 1], shades[v + 1][h + 1], shades[v + 1][h]], ((h + k) & 1) === 0);
          // Le dessus du banc, jusque sous celui d'après : de la poussière.
          for (let h = 0; h < nu; h += some ? 1 : nu) {
            const e = some ? h + 1 : nu, t0 = h / nu, t1 = e / nu, zh0 = za1 + t0 * (zb1 - za1), zh1 = za1 + t1 * (zb1 - za1);
            quad(rows[top][h], rows[top][e], put(ua + t1 * (ub - ua), Math.max(oa, ob) + 3.4, zh1 + 0.02), put(ua + t0 * (ub - ua), Math.max(oa, ob) + 3.4, zh0 + 0.02), ledge, [0.96, 0.96, 0.55, 0.55]);
          }
          for (let q = qa; q <= qb; q++) {
            const t = clamp((0.6 * q - ua) / (ub - ua), 0, 1) * nu, h = Math.min(nu - 1, Math.floor(t));
            lip[q] = tops[h] + (tops[h + 1] - tops[h]) * (t - h);
          }
          // Le joint avec le bloc d'avant : le flanc de celui qui dépasse ; au bout du banc, le flanc entier.
          if (!prev) flank(ua, oa, oa + 3, za0, za1, false, w);
          else if (Math.abs(prev.o - oa) > 0.015) {
            const [front, back] = prev.o < oa ? [prev.o, oa] : [oa, prev.o];
            flank(ua, front, back + 0.28, Math.min(prev.zl, za0), Math.min(prev.zh, za1), prev.o < oa, w, tiltA);
          }
          if (prev && Math.abs(prev.zh - za1) > 0.3) flank(ua, Math.max(prev.o, oa), Math.max(prev.o, oa) + 3, Math.min(prev.zh, za1), Math.max(prev.zh, za1), prev.zh > za1, w);
          prev = { o: ob, zl: zb0, zh: zb1 };
        }
        if (prev) flank(L, prev.o, prev.o + 3, prev.zl, prev.zh, true, bed.soft ? soft : wall);
      }
      // Le dessus rejoint le terrain, un peu dessous ; l'éboulis, au pied : un talus de débris, par tas, jamais tout à fait nul.
      const pile = (c: Column, k: number): { p: P; top: number } => {
        const heap = (0.16 + 0.84 * smooth(-0.35, 0.5, noise2(c.s / 12 + 5.1 * number, 3.3, 966))) * Math.min(1, (c.z1 - c.z0) / 4);
        const out = f.scree * (0.4 + 0.6 * heap), t = [-1.7, -0.5, 0.12, 0.55, 1][k];
        const wob = 1 + 0.22 * noise2(c.s / 1.7, k + 9 * number, 978);
        const x = c.x - c.n[0] * out * t * wob, y = c.y - c.n[1] * out * t * wob;
        const z = ground.height(x, y);
        const rise = k === 4 ? -0.1 : heap * f.scree * [1.0, 0.86, 0.56, 0.22, 0][k] * (1 + 0.4 * noise2(c.s / 2.3, k + 9 * number, 967)) + (k === 0 ? 0 : 0.03);
        return { p: [x, y, k === 0 ? Math.min(z, c.z0 + 0.5) + rise : z + rise], top: heap };
      };
      if (open.from >= 0) close();
      for (let from = 0; from + 1 < cols.length; from += 40) {
        const to = Math.min(cols.length - 1, from + 40), mid = cols[Math.round((from + to) / 2)];
        const c = this.cell(mid.x, mid.y);
        open = { ...c, before: c.idx.length, from, nx: 0, ny: 0 };
        const by = near(mid.x, mid.y) > 70 ? 2 : 1;
        for (let q = from; q < to; q += by) {
          const A = cols[q], B = cols[Math.min(to, q + by)];
          open.nx += A.n[0];
          open.ny += A.n[1];
          // Au bout d'un front, les marches suffisent : pas de chapeau.
          if (Math.max(A.z1 - A.z0, B.z1 - B.z0) > 0.8 && Math.min(A.end, B.end) > 0.97) {
            const oa = Math.max(0, under[Math.min(under.length - 1, Math.round(A.s / 0.6))]) + 0.3, ob = Math.max(0, under[Math.min(under.length - 1, Math.round(B.s / 0.6))]) + 0.3;
            const g = (p: Column, o: number, dz: number): P => {
              const x = p.x + p.n[0] * o, y = p.y + p.n[1] * o;
              return [x, y, ground.height(x, y) + dz];
            };
            const a = g(A, Math.max(7.4, oa + 0.5), 0.04), b = g(B, Math.max(7.4, ob + 0.5), 0.04);
            // Du haut du dernier bloc posé (les lames trop minces n'en sont pas).
            const high = (p: Column): number => Math.max(p.z0, Math.min(p.z1, roof[Math.min(roof.length - 1, Math.round(p.s / 0.6))])) - 0.02;
            quad([A.x + A.n[0] * oa, A.y + A.n[1] * oa, high(A)], [B.x + B.n[0] * ob, B.y + B.n[1] * ob, high(B)], b, a, cap, [1, 1, 1, 1]);
            quad(a, b, g(B, 9.6, -0.16), g(A, 9.6, -0.16), cap, [1, 1, 1, 1]);
          }
          for (let k = 0; k < 4; k++) {
            const a = pile(A, k), b = pile(B, k), e = pile(A, k + 1), h = pile(B, k + 1);
            if (Math.max(a.top, b.top) < 0.04) continue;
            const N = [A, B].map((p, i) => {
              const l = 0.6 + 0.5 * noise2(p.s / 1.9, i + k, 968), m = Math.hypot(l, 1);
              return [(-p.n[0] * l) / m, (-p.n[1] * l) / m, 1 / m];
            });
            const base = [e.p, h.p, b.p, a.p].map((p, i) => c.soup.vertex(p[0], p[1], p[2], N[i === 1 || i === 2 ? 1 : 0], talus, -1, 0, 60, 0, 0, k === 0 && i > 1 ? 0.7 : 1));
            c.idx.push(base[0], base[1], base[2], base[0], base[2], base[3]);
          }
        }
        close();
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
