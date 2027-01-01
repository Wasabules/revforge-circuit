// Les maillages de base : révolution, tubes, lofts, prismes, boîtes arrondies, hélices. Aucun n'a besoin de three.js.
import { add, aim, cross, direction, dot, norm, point, scale, sub, type M4, type V3 } from './vec.ts';

/** Un maillage : positions, normales (unitaires), triangles (sens direct vu du dehors). */
export interface Geo {
  p: number[];
  n: number[];
  i: number[];
}

export const emptyGeo = (): Geo => ({ p: [], n: [], i: [] });

let hollow = false;
/** Joue `build` sans calculer une seule surface : les maillages de ce fichier y sont vides. Il en reste les os d'une mécanique (chassis/rig.ts), qui ne
 *  dépendent que des points d'attache ; la page les refait ainsi en quelques millisecondes, les surfaces venant d'un worker. */
export function withoutSurfaces<T>(build: () => T): T {
  hollow = true;
  try {
    return build();
  } finally {
    hollow = false;
  }
}

export function appendGeo(into: Geo, g: Geo, m?: M4): Geo {
  const base = into.p.length / 3;
  for (let k = 0; k < g.p.length; k += 3) {
    let p: V3 = [g.p[k], g.p[k + 1], g.p[k + 2]];
    let n: V3 = [g.n[k], g.n[k + 1], g.n[k + 2]];
    if (m) {
      p = point(m, p);
      n = norm(direction(m, n));
    }
    into.p.push(p[0], p[1], p[2]);
    into.n.push(n[0], n[1], n[2]);
  }
  const flip = m !== undefined && dot(cross([m[0], m[1], m[2]], [m[4], m[5], m[6]]), [m[8], m[9], m[10]]) < 0;
  for (let k = 0; k < g.i.length; k += 3) into.i.push(base + g.i[k], base + g.i[k + (flip ? 2 : 1)], base + g.i[k + (flip ? 1 : 2)]);
  return into;
}
export const transformed = (g: Geo, m: M4): Geo => appendGeo(emptyGeo(), g, m);
/** Le symétrique par rapport au plan médian de la voiture (y → −y). */
export function mirrored(g: Geo): Geo {
  const out = emptyGeo();
  for (let k = 0; k < g.p.length; k += 3) {
    out.p.push(g.p[k], -g.p[k + 1], g.p[k + 2]);
    out.n.push(g.n[k], -g.n[k + 1], g.n[k + 2]);
  }
  for (let k = 0; k < g.i.length; k += 3) out.i.push(g.i[k], g.i[k + 2], g.i[k + 1]);
  return out;
}

/**
 * Les normales d'un maillage donné par ses seuls triangles : lissées entre faces voisines, sauf au-delà de `crease` radians, où l'arête
 * reste vive. Les faces dégénérées sont retirées.
 */
export function creased(p: number[], tri: number[], crease = 0.6): Geo {
  if (hollow) return emptyGeo();
  const nf = tri.length / 3;
  const fn = new Float64Array(nf * 3);
  const area = new Float64Array(nf);
  for (let f = 0; f < nf; f++) {
    const a = tri[3 * f] * 3, b = tri[3 * f + 1] * 3, c = tri[3 * f + 2] * 3;
    const e1: V3 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const e2: V3 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const x = cross(e1, e2);
    const l = Math.hypot(x[0], x[1], x[2]);
    area[f] = l;
    if (l > 1e-12) { fn[3 * f] = x[0] / l; fn[3 * f + 1] = x[1] / l; fn[3 * f + 2] = x[2] / l; }
  }
  const around: number[][] = Array.from({ length: p.length / 3 }, () => []);
  for (let f = 0; f < nf; f++) if (area[f] > 1e-12) for (let k = 0; k < 3; k++) around[tri[3 * f + k]].push(f);
  const cosc = Math.cos(crease);
  const out = emptyGeo();
  const made = new Map<string, number>();
  for (let f = 0; f < nf; f++) {
    if (area[f] <= 1e-12) continue;
    const face: number[] = [];
    for (let k = 0; k < 3; k++) {
      const v = tri[3 * f + k];
      let nx = 0, ny = 0, nz = 0;
      for (const g of around[v]) {
        const d = fn[3 * f] * fn[3 * g] + fn[3 * f + 1] * fn[3 * g + 1] + fn[3 * f + 2] * fn[3 * g + 2];
        if (d >= cosc) { nx += fn[3 * g] * area[g]; ny += fn[3 * g + 1] * area[g]; nz += fn[3 * g + 2] * area[g]; }
      }
      const l = Math.hypot(nx, ny, nz) || 1;
      const key = `${v}|${Math.round((nx / l) * 500)}|${Math.round((ny / l) * 500)}|${Math.round((nz / l) * 500)}`;
      let id = made.get(key);
      if (id === undefined) {
        id = out.p.length / 3;
        out.p.push(p[3 * v], p[3 * v + 1], p[3 * v + 2]);
        out.n.push(nx / l, ny / l, nz / l);
        made.set(key, id);
      }
      face.push(id);
    }
    out.i.push(face[0], face[1], face[2]);
  }
  return out;
}

/** La grille d'anneaux (chacun de même nombre de points), reliée en surface. `closed` : l'anneau se referme. */
export function loft(rings: V3[][], opts: { closed?: boolean; caps?: boolean; crease?: number; flip?: boolean } = {}): Geo {
  if (hollow) return emptyGeo();
  const { closed = true, caps = false, crease = 0.6, flip = false } = opts;
  const m = rings[0].length;
  const p: number[] = [];
  const t: number[] = [];
  for (const r of rings) for (const q of r) p.push(q[0], q[1], q[2]);
  const quad = (a: number, b: number, c: number, d: number): void => {
    if (flip) t.push(a, c, b, a, d, c);
    else t.push(a, b, c, a, c, d);
  };
  const seg = closed ? m : m - 1;
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let k = 0; k < seg; k++) {
      const k1 = (k + 1) % m;
      quad(r * m + k, r * m + k1, (r + 1) * m + k1, (r + 1) * m + k);
    }
  }
  if (caps) {
    for (const end of [0, rings.length - 1]) {
      const ring = rings[end];
      const c = scale(ring.reduce((a, q) => add(a, q), [0, 0, 0] as V3), 1 / m);
      const ci = p.length / 3;
      p.push(c[0], c[1], c[2]);
      for (let k = 0; k < seg; k++) {
        const a = end * m + k, b = end * m + ((k + 1) % m);
        if ((end === 0) !== flip) t.push(ci, b, a);
        else t.push(ci, a, b);
      }
    }
  }
  return creased(p, t, crease);
}

/** Une révolution autour de l'axe y : le profil est une suite de (rayon, y) ; parcouru vers les y croissants, il tourne le dos à l'axe (une jante, un pneu). `flip` le retourne. */
export function revolve(profile: readonly (readonly [number, number])[], segs: number, opts: { crease?: number; flip?: boolean; arc?: [number, number]; caps?: boolean } = {}): Geo {
  if (hollow) return emptyGeo();
  const { crease = 0.6, flip = false, arc } = opts;
  const a0 = arc ? arc[0] : 0, a1 = arc ? arc[1] : 2 * Math.PI;
  const full = !arc;
  const rings: V3[][] = [];
  const n = full ? segs : segs + 1;
  for (const [r, y] of profile) {
    const ring: V3[] = [];
    for (let k = 0; k < n; k++) {
      const a = a0 + ((a1 - a0) * k) / segs;
      ring.push([r * Math.sin(a), y, r * Math.cos(a)]);
    }
    rings.push(ring);
  }
  return loft(rings, { closed: full, crease, flip });
}

/** Un tube le long d'un chemin ; `radius` peut varier (part du chemin, 0 à 1). Le repère est transporté sans torsion. */
export function tube(path: V3[], radius: number | ((t: number) => number), sides: number, opts: { caps?: boolean; closed?: boolean; crease?: number } = {}): Geo {
  if (hollow) return emptyGeo();
  const { caps = true, closed = false, crease = 0.9 } = opts;
  const n = path.length;
  const rings: V3[][] = [];
  let u: V3 | null = null;
  for (let i = 0; i < n; i++) {
    const a = path[closed ? (i + n - 1) % n : Math.max(i - 1, 0)], b = path[closed ? (i + 1) % n : Math.min(i + 1, n - 1)];
    const t = norm(sub(b, a));
    if (!u) {
      const h: V3 = Math.abs(t[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      u = norm(cross(h, t));
    } else u = norm(sub(u, scale(t, dot(u, t))));
    const w = cross(t, u);
    const r = typeof radius === 'number' ? radius : radius(i / (n - 1));
    const ring: V3[] = [];
    for (let k = 0; k < sides; k++) {
      const ang = (2 * Math.PI * k) / sides;
      const c = Math.cos(ang) * r, s = Math.sin(ang) * r;
      ring.push([path[i][0] + u[0] * c + w[0] * s, path[i][1] + u[1] * c + w[1] * s, path[i][2] + u[2] * c + w[2] * s]);
    }
    rings.push(ring);
  }
  if (closed) rings.push(rings[0]);
  return loft(rings, { caps: caps && !closed, crease });
}
export const rod = (a: V3, b: V3, r: number, sides = 10, r2 = r): Geo => tube([a, b], (t) => r + (r2 - r) * t, sides);

/** Un cylindre de a vers b, ses bords chanfreinés. */
export function cylinder(a: V3, b: V3, r: number, sides = 16, bevel = 0): Geo {
  if (bevel <= 0) return rod(a, b, r, sides);
  const d = norm(sub(b, a));
  return tube([a, add(a, scale(d, bevel)), sub(b, scale(d, bevel)), b], (t) => (t < 0.01 || t > 0.99 ? r - bevel : r), sides, { crease: 0.5 });
}

/** Une boîte aux arêtes arrondies, centrée. */
export function roundBox(sx: number, sy: number, sz: number, r: number, seg = 2): Geo {
  if (hollow) return emptyGeo();
  const hx = sx / 2, hy = sy / 2, hz = sz / 2;
  r = Math.min(r, hx, hy, hz);
  const out = emptyGeo();
  const coords = (h: number): number[] => {
    const c: number[] = [];
    for (let k = 0; k <= seg; k++) c.push(-h + r * (k / seg));
    for (let k = 0; k <= seg; k++) c.push(h - r + r * (k / seg));
    return c;
  };
  const faces: [number, number, number, number][] = [[0, 1, 2, 1], [0, 2, 1, -1], [1, 2, 0, 1], [1, 0, 2, -1], [2, 0, 1, 1], [2, 1, 0, -1]];
  const h = [hx, hy, hz];
  for (const [ax, u, w, s] of faces) {
    const cu = coords(h[u]), cw = coords(h[w]);
    const base = out.p.length / 3;
    for (const b of cw) for (const a of cu) {
      const q = [0, 0, 0];
      q[ax] = s * h[ax];
      q[u] = a;
      q[w] = b;
      const c = q.map((v, k) => Math.max(-(h[k] - r), Math.min(h[k] - r, v)));
      let d: V3 = [q[0] - c[0], q[1] - c[1], q[2] - c[2]];
      d = norm(d);
      out.p.push(c[0] + d[0] * r, c[1] + d[1] * r, c[2] + d[2] * r);
      out.n.push(d[0], d[1], d[2]);
    }
    const nu = cu.length;
    for (let b = 0; b + 1 < cw.length; b++) for (let a = 0; a + 1 < nu; a++) {
      const i0 = base + b * nu + a;
      out.i.push(i0, i0 + 1, i0 + nu + 1, i0, i0 + nu + 1, i0 + nu);
    }
  }
  return clean(out);
}

export function ellipsoid(rx: number, ry: number, rz: number, seg = 16, rings = 10): Geo {
  const p: number[] = [], t: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const b = (Math.PI * j) / rings;
    for (let k = 0; k < seg; k++) {
      const a = (2 * Math.PI * k) / seg;
      p.push(rx * Math.sin(b) * Math.cos(a), ry * Math.sin(b) * Math.sin(a), rz * Math.cos(b));
    }
  }
  for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) {
    const k1 = (k + 1) % seg;
    const a = j * seg + k, b = j * seg + k1, c = (j + 1) * seg + k1, d = (j + 1) * seg + k;
    if (j > 0) t.push(a, d, b);
    if (j < rings - 1) t.push(b, d, c);
  }
  return creased(p, t, 3);
}

/** Triangule un polygone simple du plan (oreilles). */
export function earClip(poly: readonly (readonly [number, number])[]): number[] {
  const n = poly.length;
  let area = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  const idx = Array.from({ length: n }, (_, i) => (area > 0 ? i : n - 1 - i));
  const out: number[] = [];
  const cr = (a: number, b: number, c: number): number => (poly[b][0] - poly[a][0]) * (poly[c][1] - poly[a][1]) - (poly[b][1] - poly[a][1]) * (poly[c][0] - poly[a][0]);
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let cut = -1, best = -Infinity;
    for (let k = 0; k < idx.length; k++) {
      const a = idx[(k + idx.length - 1) % idx.length], b = idx[k], c = idx[(k + 1) % idx.length];
      if (cr(a, b, c) <= 1e-14) continue;
      let ok = true;
      for (const q of idx) {
        if (q === a || q === b || q === c) continue;
        if (cr(a, b, q) >= -1e-14 && cr(b, c, q) >= -1e-14 && cr(c, a, q) >= -1e-14) { ok = false; break; }
      }
      if (!ok) continue;
      const l = Math.max(Math.hypot(poly[a][0] - poly[c][0], poly[a][1] - poly[c][1]), 1e-9);
      const q = cr(a, b, c) / (l * l);
      if (q > best) { best = q; cut = k; }
    }
    if (cut < 0) cut = 0;
    out.push(idx[(cut + idx.length - 1) % idx.length], idx[cut], idx[(cut + 1) % idx.length]);
    idx.splice(cut, 1);
  }
  if (idx.length === 3) out.push(idx[0], idx[1], idx[2]);
  return out;
}

/** Un prisme : le polygone (plan a, b) extrudé de 0 à `depth` le long de c, arêtes chanfreinées sur le dessus. */
export function prism(poly: readonly (readonly [number, number])[], depth: number, bevel = 0, crease = 0.5): Geo {
  const n = poly.length;
  let area = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area += poly[j][0] * poly[i][1] - poly[i][0] * poly[j][1];
  const pts = area > 0 ? poly : [...poly].reverse();
  const small = bevel > 0 ? insetPoly(pts, bevel) : pts;
  const p: number[] = [], t: number[] = [];
  const ring = (q: readonly (readonly [number, number])[], c: number): number => {
    const b = p.length / 3;
    for (const [x, y] of q) p.push(x, y, c);
    return b;
  };
  const layers = bevel > 0 ? [ring(pts, 0), ring(pts, depth - bevel), ring(small, depth)] : [ring(pts, 0), ring(pts, depth)];
  for (let l = 0; l + 1 < layers.length; l++) for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n;
    t.push(layers[l] + k, layers[l] + k1, layers[l + 1] + k1, layers[l] + k, layers[l + 1] + k1, layers[l + 1] + k);
  }
  const ears = earClip(pts);
  const top = layers[layers.length - 1];
  for (let k = 0; k < ears.length; k += 3) {
    t.push(top + ears[k], top + ears[k + 1], top + ears[k + 2]);
    t.push(layers[0] + ears[k], layers[0] + ears[k + 2], layers[0] + ears[k + 1]);
  }
  return creased(p, t, crease);
}
function insetPoly(p: readonly (readonly [number, number])[], r: number): [number, number][] {
  const n = p.length;
  return p.map((b, i) => {
    const a = p[(i + n - 1) % n], c = p[(i + 1) % n];
    let n1x = -(b[1] - a[1]), n1y = b[0] - a[0], n2x = -(c[1] - b[1]), n2y = c[0] - b[0];
    const l1 = Math.hypot(n1x, n1y) || 1, l2 = Math.hypot(n2x, n2y) || 1;
    n1x /= l1; n1y /= l1; n2x /= l2; n2y /= l2;
    const mx = n1x + n2x, my = n1y + n2y;
    const k = Math.min((2 * r) / Math.max(mx * mx + my * my, 0.3), 3 * r);
    return [b[0] + mx * k, b[1] + my * k];
  });
}

/** Retire les triangles dégénérés. */
export function clean(g: Geo, eps = 1e-11): Geo {
  const out: number[] = [];
  for (let k = 0; k < g.i.length; k += 3) {
    const a = g.i[k] * 3, b = g.i[k + 1] * 3, c = g.i[k + 2] * 3;
    const x = cross([g.p[b] - g.p[a], g.p[b + 1] - g.p[a + 1], g.p[b + 2] - g.p[a + 2]], [g.p[c] - g.p[a], g.p[c + 1] - g.p[a + 1], g.p[c + 2] - g.p[a + 2]]);
    if (Math.hypot(x[0], x[1], x[2]) > eps) out.push(g.i[k], g.i[k + 1], g.i[k + 2]);
  }
  return { p: g.p, n: g.n, i: out };
}

/** Un cercle de points. */
export function circle(r: number, n: number, z = 0, phase = 0): V3[] {
  return Array.from({ length: n }, (_, k) => [r * Math.cos(phase + (2 * Math.PI * k) / n), r * Math.sin(phase + (2 * Math.PI * k) / n), z] as V3);
}
/** Une barre de section polygonale (plan local) de a vers b, avec un repère choisi par `hint`. */
export function bar(a: V3, b: V3, section: readonly (readonly [number, number])[], hint: V3 = [1, 0, 0], endScale = 1): Geo {
  const ma = aim(a, b, hint);
  const mb = new Float64Array(ma);
  mb[12] = b[0]; mb[13] = b[1]; mb[14] = b[2];
  const ring = (m: M4, s: number): V3[] => section.map(([x, y]) => point(m, [x * s, y * s, 0]));
  return loft([ring(ma, 1), ring(mb, endScale)], { caps: true, crease: 0.5 });
}
/** Une section en rectangle aux coins coupés. */
export function rectSection(w: number, h: number, c: number): [number, number][] {
  const x = w / 2, y = h / 2;
  return [[x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c], [-x + c, -y], [x - c, -y]];
}
