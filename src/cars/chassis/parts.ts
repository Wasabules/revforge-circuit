// Les pièces de la liaison au sol, en petites fonctions : bras, rotules, silentblocs, ressorts, soufflets.
import { appendGeo, bar, cylinder, ellipsoid, emptyGeo, loft, prism, rectSection, rod, transformed, tube, type Geo } from '../kit/geo.ts';
import type { Lod } from '../body/kit.ts';
import { add, aim, basis, cross, norm, point, scale, sub, translation, type V3 } from '../kit/vec.ts';

export const sides = (lod: Lod, n: number): number => Math.max(4, Math.round(n * (lod === 0 ? 1 : lod === 1 ? 0.45 : 0.35)));

/** Une biellette : corps, deux œils. */
export function linkGeo(a: V3, b: V3, r: number, lod: Lod, o: { eye?: number; flat?: boolean } = {}): Geo {
  const g = emptyGeo();
  const n = sides(lod, 12);
  if (o.flat) appendGeo(g, bar(a, b, rectSection(r * 2.6, r * 1.5, r * 0.4), [0, 0, 1]));
  else appendGeo(g, tube([a, add(a, scale(sub(b, a), 0.08)), add(a, scale(sub(b, a), 0.92)), b], (t) => (t < 0.05 || t > 0.95 ? r * 1.25 : r), n));
  if (lod <= 1) for (const p of [a, b]) appendGeo(g, transformed(ellipsoid(o.eye ?? r * 1.9, o.eye ?? r * 1.9, o.eye ?? r * 1.9, n, 6), translation(p)));
  return g;
}

/** Un silentbloc : une bague d'axe donné. */
export function bushing(p: V3, axis: V3, r: number, l: number, lod: Lod): Geo {
  const d = norm(axis);
  return cylinder(sub(p, scale(d, l / 2)), add(p, scale(d, l / 2)), r, sides(lod, 14), r * 0.15);
}
export function ball(p: V3, r: number, lod: Lod): Geo {
  return transformed(ellipsoid(r, r, r, sides(lod, 12), lod === 0 ? 8 : 5), translation(p));
}

/** Un bras plat : le polygone (dans le plan de ses points) extrudé, épaisseur t ; les points sont dans l'ordre. */
export function plateArm(points: V3[], t: number, lod: Lod): Geo {
  const o = points[0];
  let n = cross(sub(points[1], o), sub(points[2], o));
  if (n[2] < 0) n = scale(n, -1);
  const z = norm(n);
  const x = norm(sub(points[1], o));
  const y = cross(z, x);
  const m = basis(x, y, z, sub(o, scale(z, t / 2)));
  const poly = points.map((p) => {
    const d = sub(p, o);
    return [d[0] * x[0] + d[1] * x[1] + d[2] * x[2], d[0] * y[0] + d[1] * y[1] + d[2] * y[2]] as [number, number];
  });
  return transformed(prism(poly, t, lod === 0 ? t * 0.3 : 0), m);
}

/** Un bras en triangle (ou en L) : deux branches tubulaires évasées, du pivot à la rotule, et un voile entre elles. */
export function wishbone(p1: V3, p2: V3, b: V3, r: number, lod: Lod): Geo {
  const g = emptyGeo();
  const n = sides(lod, 10);
  for (const p of [p1, p2]) {
    const mid: V3 = [(p[0] * 0.55 + b[0] * 0.45), (p[1] + b[1]) / 2, (p[2] + b[2]) / 2];
    appendGeo(g, tube([p, mid, b], (t) => r * (1.1 - 0.25 * Math.sin(Math.PI * t)), n));
  }
  if (lod <= 1) {
    const w1 = add(p1, scale(sub(b, p1), 0.55)), w2 = add(p2, scale(sub(b, p2), 0.55));
    appendGeo(g, plateArm([b, w1, w2], r * 0.9, lod));
    appendGeo(g, bushing(p1, sub(p2, p1), r * 1.7, r * 3.4, lod));
    appendGeo(g, bushing(p2, sub(p2, p1), r * 1.7, r * 3.4, lod));
  }
  return g;
}

/** Un ressort hélicoïdal de a à b : rayon d'enroulement, fil, spires. Le bas et le haut sont aplatis (spires mortes). */
export function coilGeo(a: V3, b: V3, radius: number, wire: number, turns: number, lod: Lod, taper = 1): Geo {
  const m = aim(a, b, [1, 0, 0]);
  const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const n = Math.round(turns * (lod === 0 ? 20 : lod === 1 ? 9 : 6));
  const path: V3[] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const a1 = 2 * Math.PI * turns * t;
    // Les spires mortes : le pas commence et finit à plat.
    const dead = 0.7 / turns;
    const e = t < dead ? 0.35 * (t / dead) ** 2 * dead : t > 1 - dead ? 1 - 0.35 * ((1 - t) / dead) ** 2 * dead : 0;
    const lin = e || (0.35 * dead + (1 - 0.7 * dead) * ((t - dead) / (1 - 2 * dead)));
    const r = radius * (1 + (taper - 1) * t);
    path.push(point(m, [r * Math.cos(a1), r * Math.sin(a1), wire + (L - 2 * wire) * lin]));
  }
  return tube(path, wire, lod === 0 ? 8 : lod === 1 ? 5 : 4);
}

/** Un soufflet à plis, de a à b, rayon ra à rb. */
export function bellows(a: V3, b: V3, ra: number, rb: number, folds: number, lod: Lod): Geo {
  const n = folds * 2 + 1;
  const path: V3[] = [];
  for (let k = 0; k < n; k++) path.push(add(a, scale(sub(b, a), k / (n - 1))));
  return tube(path, (t) => (ra + (rb - ra) * t) * (Math.round(t * (n - 1)) % 2 === 1 ? 1.18 : 0.92), sides(lod, 16), { crease: 0.4, caps: false });
}

/** Une caisse métallique : une boîte chanfreinée entre deux points, de section w × h. */
export function beam(a: V3, b: V3, w: number, h: number, hint: V3 = [0, 0, 1]): Geo {
  return bar(a, b, rectSection(h, w, Math.min(w, h) * 0.18), hint);
}

export function pipe(path: V3[], r: number, lod: Lod, n = 14): Geo {
  return tube(smoothPath(path, lod === 0 ? 5 : lod === 1 ? 3 : 1), r, sides(lod, n));
}
/** Une ligne brisée adoucie (Catmull-Rom). */
export function smoothPath(p: V3[], n: number): V3[] {
  if (n <= 1 || p.length < 3) return p;
  const out: V3[] = [];
  for (let k = 0; k + 1 < p.length; k++) {
    const a = p[Math.max(k - 1, 0)], b = p[k], c = p[k + 1], d = p[Math.min(k + 2, p.length - 1)];
    for (let i = 0; i < n; i++) {
      const t = i / n;
      out.push([0, 1, 2].map((q) => b[q] + 0.5 * t * (c[q] - a[q] + t * (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q] + t * (3 * (b[q] - c[q]) + d[q] - a[q])))) as V3);
    }
  }
  out.push(p[p.length - 1]);
  return out;
}
export { loft, rod };
