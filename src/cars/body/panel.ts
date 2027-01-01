// Les tôles : des nappes tendues sur un volume (le champ F de la carrosserie, sa surface en F = 0), puis découpées par des fonctions de
// l'espace (une porte, un passage de roue, un vitrage). Toutes les tôles sont sur la même surface : leurs reflets passent d'une à l'autre.
// Les normales viennent du champ, jamais des triangles : elles restent exactes au bord d'une découpe.
import type { Field } from '../kit/field.ts';
import { creased, type Geo } from '../kit/geo.ts';

export interface Panel {
  p: number[];
  n: number[];
  t: number[];
  /** Le sommet est sur un bord de découpe (d'où partent les retours de tôle). */
  cut: boolean[];
}

const EPS = 2e-4;

/** La normale sortante du champ (gradient par différences tétraédriques). */
export function gradient(f: Field, x: number, y: number, z: number, out: number[], at: number): void {
  const a = f(x + EPS, y - EPS, z - EPS);
  const b = f(x - EPS, y - EPS, z + EPS);
  const c = f(x - EPS, y + EPS, z - EPS);
  const d = f(x + EPS, y + EPS, z + EPS);
  const nx = a - b - c + d, ny = -a - b + c + d, nz = -a + b - c + d;
  const l = Math.hypot(nx, ny, nz) || 1;
  out[at] = nx / l;
  out[at + 1] = ny / l;
  out[at + 2] = nz / l;
}

/** Un rayon : l'origine est dans le volume, `d` unitaire, `s1` assez loin pour être dehors. */
export interface Ray {
  o: [number, number, number];
  d: [number, number, number];
  s1: number;
}

/** Le premier point de la surface en venant du dehors, le long du rayon. `guess` : la distance trouvée par le voisin. */
export function hit(f: Field, r: Ray, guess = -1): number {
  const at = (s: number): number => f(r.o[0] + r.d[0] * s, r.o[1] + r.d[1] * s, r.o[2] + r.d[2] * s);
  let a = -1, b = -1, fa = 0, fb = 0;
  if (guess >= 0) {
    const g0 = Math.max(guess - 0.03, 0), g1 = guess + 0.03;
    fa = at(g0);
    fb = at(g1);
    if (fa < 0 && fb > 0) { a = g0; b = g1; }
  }
  if (a < 0) {
    const N = 48;
    let prev = r.s1, fprev = at(prev);
    for (let k = N - 1; k >= 0; k--) {
      const s = (r.s1 * k) / N;
      const v = at(s);
      if (v < 0 && fprev >= 0) { a = s; fa = v; b = prev; fb = fprev; break; }
      prev = s;
      fprev = v;
    }
    if (a < 0) return 0;
  }
  // Illinois : une sécante qui garde son encadrement.
  let side = 0;
  for (let it = 0; it < 40; it++) {
    const s = (a * fb - b * fa) / (fb - fa);
    const v = at(s);
    if (Math.abs(v) < 1e-6 || b - a < 1e-7) return s;
    if (v < 0) {
      a = s; fa = v;
      if (side === -1) fb *= 0.5;
      side = -1;
    } else {
      b = s; fb = v;
      if (side === 1) fa *= 0.5;
      side = 1;
    }
  }
  return (a + b) / 2;
}

/** Une nappe de nu × nv points, chacun au bout de son rayon. `wind` : retourne les triangles pour que le dehors soit devant. */
export function drape(f: Field, nu: number, nv: number, ray: (i: number, j: number) => Ray): Panel {
  const p: number[] = new Array(nu * nv * 3), n: number[] = new Array(nu * nv * 3);
  const t: number[] = [];
  const s = new Float64Array(nu * nv);
  for (let i = 0; i < nu; i++) {
    for (let j = 0; j < nv; j++) {
      const r = ray(i, j);
      const k = i * nv + j;
      const guess = i > 0 ? s[k - nv] : -1;
      s[k] = hit(f, r, guess);
      const x = r.o[0] + r.d[0] * s[k], y = r.o[1] + r.d[1] * s[k], z = r.o[2] + r.d[2] * s[k];
      p[3 * k] = x; p[3 * k + 1] = y; p[3 * k + 2] = z;
      gradient(f, x, y, z, n, 3 * k);
    }
  }
  for (let i = 0; i + 1 < nu; i++) {
    for (let j = 0; j + 1 < nv; j++) {
      const a = i * nv + j, b = (i + 1) * nv + j, c = (i + 1) * nv + j + 1, d = i * nv + j + 1;
      // La diagonale la plus courte, pour que la surface suive mieux ses plis.
      if (d2(p, a, c) <= d2(p, b, d)) t.push(a, b, c, a, c, d);
      else t.push(a, b, d, b, c, d);
    }
  }
  const panel: Panel = { p, n, t, cut: new Array(nu * nv).fill(false) };
  orient(panel);
  return panel;
}

const d2 = (p: number[], a: number, b: number): number => (p[3 * a] - p[3 * b]) ** 2 + (p[3 * a + 1] - p[3 * b + 1]) ** 2 + (p[3 * a + 2] - p[3 * b + 2]) ** 2;

/** Retourne chaque triangle qui tourne le dos à ses normales, et retire les dégénérés. */
export function orient(g: Panel): void {
  const out: number[] = [];
  const { p, n, t } = g;
  for (let k = 0; k < t.length; k += 3) {
    const a = 3 * t[k], b = 3 * t[k + 1], c = 3 * t[k + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) < 1e-9) continue;
    const s = nx * (n[a] + n[b] + n[c]) + ny * (n[a + 1] + n[b + 1] + n[c + 1]) + nz * (n[a + 2] + n[b + 2] + n[c + 2]);
    if (s >= 0) out.push(t[k], t[k + 1], t[k + 2]);
    else out.push(t[k], t[k + 2], t[k + 1]);
  }
  g.t = out;
}

/**
 * La même tôle, ses arêtes ramenées sous `size` là où `where` le demande (le milieu d'une arête et sa longueur : une découpe qui en passe plus loin ne
 * la coupe pas) : une découpe plus petite que le pas du maillage perdrait ses coins. Une
 * arête se coupe pareil pour ses deux triangles, donc rien ne s'ouvre ; ses nouveaux points sont posés sur la surface.
 */
export function refine(g: Panel, f: Field, where: (x: number, y: number, z: number, edge: number) => boolean, size: number): Panel {
  const out: Panel = { p: [...g.p], n: [...g.n], t: g.t, cut: [...g.cut] };
  const { p, n } = out;
  for (let pass = 0; pass < 5; pass++) {
    const nv = out.cut.length, split = new Map<number, number>(), t: number[] = [];
    const middle = (i: number, j: number): number => {
      const key = i < j ? i * nv + j : j * nv + i;
      const known = split.get(key);
      if (known !== undefined) return known;
      let x = (p[3 * i] + p[3 * j]) / 2, y = (p[3 * i + 1] + p[3 * j + 1]) / 2, z = (p[3 * i + 2] + p[3 * j + 2]) / 2;
      const edge = Math.sqrt(d2(p, i, j));
      if (edge <= size || !where(x, y, z, edge)) {
        split.set(key, -1);
        return -1;
      }
      const m: number[] = [0, 0, 0];
      for (let it = 0; it < 3; it++) {
        const v = f(x, y, z);
        if (Math.abs(v) < 2e-6) break;
        gradient(f, x, y, z, m, 0);
        const h = 1e-4, slope = (f(x + m[0] * h, y + m[1] * h, z + m[2] * h) - v) / h || 1;
        const s = Math.max(-0.01, Math.min(0.01, -v / slope));
        x += m[0] * s; y += m[1] * s; z += m[2] * s;
      }
      gradient(f, x, y, z, m, 0);
      p.push(x, y, z);
      n.push(m[0], m[1], m[2]);
      out.cut.push(out.cut[i] && out.cut[j]);
      split.set(key, out.cut.length - 1);
      return out.cut.length - 1;
    };
    for (let k = 0; k < out.t.length; k += 3) {
      let [a, b, c] = [out.t[k], out.t[k + 1], out.t[k + 2]];
      let ab = middle(a, b), bc = middle(b, c), ca = middle(c, a);
      const count = (ab >= 0 ? 1 : 0) + (bc >= 0 ? 1 : 0) + (ca >= 0 ? 1 : 0);
      if (count === 0) t.push(a, b, c);
      else if (count === 3) t.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else {
        // Un tour du triangle met l'arête entière (ou la seule coupée) en `ca` (ou en `ab`).
        while (count === 1 ? ab < 0 : ca >= 0) [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
        if (count === 1) t.push(a, ab, c, ab, b, c);
        else if (d2(p, a, bc) <= d2(p, ab, c)) t.push(ab, b, bc, a, ab, bc, a, bc, c);
        else t.push(ab, b, bc, a, ab, c, ab, bc, c);
      }
    }
    const done = out.cut.length === nv;
    out.t = t;
    if (done) break;
  }
  orient(out);
  return out;
}

const copyVertex = (from: Panel, i: number, to: Panel): number => {
  to.p.push(from.p[3 * i], from.p[3 * i + 1], from.p[3 * i + 2]);
  to.n.push(from.n[3 * i], from.n[3 * i + 1], from.n[3 * i + 2]);
  to.cut.push(from.cut[i]);
  return to.cut.length - 1;
};

/** La part de la tôle où g ≤ 0 (le bord exactement sur g = 0 et sur la surface F = 0). */
export function keep(g: Panel, f: Field, knife: Field): Panel {
  const nv = g.cut.length;
  const d = new Float64Array(nv);
  let any = false, all = true;
  for (let i = 0; i < nv; i++) {
    let v = knife(g.p[3 * i], g.p[3 * i + 1], g.p[3 * i + 2]);
    if (Math.abs(v) < 4e-5) v = 0;
    d[i] = v;
    if (v <= 0) any = true;
    else all = false;
  }
  if (all) return g;
  const out: Panel = { p: [], n: [], t: [], cut: [] };
  if (!any) return out;
  const map = new Int32Array(nv).fill(-1);
  const vert = (i: number): number => {
    if (map[i] < 0) {
      map[i] = copyVertex(g, i, out);
      if (d[i] === 0) out.cut[map[i]] = true;
    }
    return map[i];
  };
  const edges = new Map<number, number>();
  const edge = (i: number, j: number): number => {
    const key = i < j ? i * nv + j : j * nv + i;
    const known = edges.get(key);
    if (known !== undefined) return known;
    // Le point où l'arête perce g = 0, par quelques sécantes ; puis ramené sur la surface.
    let ta = 0, tb = 1, va = d[i], vb = d[j];
    let x = 0, y = 0, z = 0;
    let t = va / (va - vb);
    for (let it = 0; it < 6; it++) {
      t = it === 0 ? t : (ta * vb - tb * va) / (vb - va);
      x = g.p[3 * i] + (g.p[3 * j] - g.p[3 * i]) * t;
      y = g.p[3 * i + 1] + (g.p[3 * j + 1] - g.p[3 * i + 1]) * t;
      z = g.p[3 * i + 2] + (g.p[3 * j + 2] - g.p[3 * i + 2]) * t;
      const v = knife(x, y, z);
      if (Math.abs(v) < 1e-5) break;
      if (v * va > 0) { ta = t; va = v; } else { tb = t; vb = v; }
    }
    const m: number[] = [0, 0, 0];
    for (let it = 0; it < 2; it++) {
      const v = f(x, y, z);
      if (Math.abs(v) < 2e-6) break;
      gradient(f, x, y, z, m, 0);
      const h = 1e-4;
      const slope = (f(x + m[0] * h, y + m[1] * h, z + m[2] * h) - v) / h || 1;
      const s = Math.max(-0.01, Math.min(0.01, -v / slope));
      x += m[0] * s; y += m[1] * s; z += m[2] * s;
    }
    gradient(f, x, y, z, m, 0);
    out.p.push(x, y, z);
    out.n.push(m[0], m[1], m[2]);
    out.cut.push(true);
    edges.set(key, out.cut.length - 1);
    return out.cut.length - 1;
  };
  const t = g.t;
  for (let k = 0; k < t.length; k += 3) {
    const v = [t[k], t[k + 1], t[k + 2]];
    const inside = v.map((i) => d[i] <= 0);
    const c = (inside[0] ? 1 : 0) + (inside[1] ? 1 : 0) + (inside[2] ? 1 : 0);
    if (c === 0) continue;
    if (c === 3) {
      out.t.push(vert(v[0]), vert(v[1]), vert(v[2]));
      continue;
    }
    const poly: number[] = [];
    for (let e = 0; e < 3; e++) {
      const i = v[e], j = v[(e + 1) % 3];
      if (inside[e]) poly.push(vert(i));
      if (inside[e] !== inside[(e + 1) % 3] && d[i] !== 0 && d[j] !== 0) poly.push(edge(i, j));
    }
    for (let e = 1; e + 1 < poly.length; e++) out.t.push(poly[0], poly[e], poly[e + 1]);
  }
  orient(out);
  return out;
}

/** Coupe en deux : dedans (couteau ≤ −gap) et dehors (couteau ≥ gap), un jour de 2·gap entre les deux. */
export function split(g: Panel, f: Field, knife: Field, gap = 0): [Panel, Panel] {
  return [keep(g, f, (x, y, z) => knife(x, y, z) + gap), keep(g, f, (x, y, z) => gap - knife(x, y, z))];
}

export function join(...g: Panel[]): Panel {
  const out: Panel = { p: [], n: [], t: [], cut: [] };
  for (const a of g) {
    const base = out.cut.length;
    for (const v of a.p) out.p.push(v);
    for (const v of a.n) out.n.push(v);
    for (const v of a.cut) out.cut.push(v);
    for (const v of a.t) out.t.push(base + v);
  }
  return out;
}

export function mirrorPanel(g: Panel): Panel {
  const out: Panel = { p: [...g.p], n: [...g.n], t: [], cut: [...g.cut] };
  for (let i = 1; i < out.p.length; i += 3) {
    out.p[i] = -out.p[i];
    out.n[i] = -out.n[i];
  }
  for (let k = 0; k < g.t.length; k += 3) out.t.push(g.t[k], g.t[k + 2], g.t[k + 1]);
  return out;
}

/** La même tôle, décalée de `by` (m) le long de ses normales ; `flip` : vue de l'autre côté. */
export function offset(g: Panel, by: number, flip = false): Panel {
  const out: Panel = { p: [], n: [], t: [], cut: [...g.cut] };
  for (let i = 0; i < g.p.length; i++) {
    out.p.push(g.p[i] + g.n[i] * by);
    out.n.push(flip ? -g.n[i] : g.n[i]);
  }
  for (let k = 0; k < g.t.length; k += 3) {
    if (flip) out.t.push(g.t[k], g.t[k + 2], g.t[k + 1]);
    else out.t.push(g.t[k], g.t[k + 1], g.t[k + 2]);
  }
  out.t = unfolded(out.p, out.n, out.t);
  return out;
}

/** Les triangles qui regardent du côté de leurs normales : décalée trop loin d'un pli, une peau se retourne, et ces triangles-là tombent. */
export function unfolded(p: number[], n: number[], t: number[]): number[] {
  const out: number[] = [];
  for (let k = 0; k < t.length; k += 3) {
    const a = 3 * t[k], b = 3 * t[k + 1], c = 3 * t[k + 2];
    const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
    const vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (Math.hypot(nx, ny, nz) < 1e-11) continue;
    if (nx * (n[a] + n[b] + n[c]) + ny * (n[a + 1] + n[b + 1] + n[c + 1]) + nz * (n[a + 2] + n[b + 2] + n[c + 2]) > 0) out.push(t[k], t[k + 1], t[k + 2]);
  }
  return out;
}

/** Les bords de la tôle : arêtes d'un seul triangle, dans le sens du triangle. `onlyCut` : seulement celles d'une découpe. */
export function borders(g: Panel, onlyCut = true): [number, number][] {
  const seen = new Map<number, [number, number] | null>();
  const n = g.cut.length;
  for (let k = 0; k < g.t.length; k += 3) {
    for (let e = 0; e < 3; e++) {
      const a = g.t[k + e], b = g.t[k + ((e + 1) % 3)];
      const key = a < b ? a * n + b : b * n + a;
      if (seen.has(key)) seen.set(key, null);
      else seen.set(key, [a, b]);
    }
  }
  const out: [number, number][] = [];
  for (const e of seen.values()) if (e && (!onlyCut || (g.cut[e[0]] && g.cut[e[1]]))) out.push(e);
  return out;
}

export interface FlangeOptions {
  /** Profondeur du retour (m). */
  depth: number;
  /** Rayon de l'arête (m) : un petit chanfrein qui accroche la lumière. */
  round?: number;
  /** La direction du retour ; par défaut, l'opposé de la normale. */
  along?: [number, number, number];
  /** Garde seulement les arêtes dont le milieu y satisfait. */
  where?: (x: number, y: number, z: number) => boolean;
  onlyCut?: boolean;
}

/** Les retours de tôle : des bords, une bande qui plonge vers l'intérieur. Rendus à part, pour leur donner une autre matière. */
export function flange(g: Panel, o: FlangeOptions): { lip: Geo; wall: Geo } {
  const round = o.round ?? 0;
  const list = borders(g, o.onlyCut ?? true).filter(([a, b]) => !o.where || o.where((g.p[3 * a] + g.p[3 * b]) / 2, (g.p[3 * a + 1] + g.p[3 * b + 1]) / 2, (g.p[3 * a + 2] + g.p[3 * b + 2]) / 2));
  // Vers le dehors de la tôle, à chaque sommet du bord : la moyenne des côtés de ses arêtes.
  const side = new Map<number, [number, number, number]>();
  for (const [a, b] of list) {
    const ex = g.p[3 * b] - g.p[3 * a], ey = g.p[3 * b + 1] - g.p[3 * a + 1], ez = g.p[3 * b + 2] - g.p[3 * a + 2];
    for (const v of [a, b]) {
      const nx = g.n[3 * v], ny = g.n[3 * v + 1], nz = g.n[3 * v + 2];
      const s = side.get(v) ?? [0, 0, 0];
      s[0] += ey * nz - ez * ny;
      s[1] += ez * nx - ex * nz;
      s[2] += ex * ny - ey * nx;
      side.set(v, s);
    }
  }
  const lip: Geo = { p: [], n: [], i: [] };
  const wallP: number[] = [], wallT: number[] = [];
  const ids = new Map<number, number>();
  const rings: { lip: number; wall: number }[] = [];
  const make = (v: number): number => {
    const known = ids.get(v);
    if (known !== undefined) return known;
    const s = side.get(v)!;
    const l = Math.hypot(s[0], s[1], s[2]) || 1;
    const o3 = [s[0] / l, s[1] / l, s[2] / l];
    const p = [g.p[3 * v], g.p[3 * v + 1], g.p[3 * v + 2]], n = [g.n[3 * v], g.n[3 * v + 1], g.n[3 * v + 2]];
    const dir = o.along ?? [-n[0], -n[1], -n[2]];
    const base = lip.p.length / 3;
    const mid = Math.SQRT1_2;
    if (round > 0) {
      lip.p.push(...p, p[0] + (o3[0] * mid - n[0] * (1 - mid)) * round, p[1] + (o3[1] * mid - n[1] * (1 - mid)) * round, p[2] + (o3[2] * mid - n[2] * (1 - mid)) * round);
      lip.n.push(...n, (n[0] + o3[0]) * mid, (n[1] + o3[1]) * mid, (n[2] + o3[2]) * mid);
      lip.p.push(p[0] + (o3[0] - n[0]) * round, p[1] + (o3[1] - n[1]) * round, p[2] + (o3[2] - n[2]) * round);
      lip.n.push(...o3);
    }
    const e = round > 0 ? [p[0] + (o3[0] - n[0]) * round, p[1] + (o3[1] - n[1]) * round, p[2] + (o3[2] - n[2]) * round] : p;
    const wb = wallP.length / 3;
    wallP.push(e[0], e[1], e[2], e[0] + dir[0] * o.depth, e[1] + dir[1] * o.depth, e[2] + dir[2] * o.depth);
    ids.set(v, rings.length);
    rings.push({ lip: base, wall: wb });
    return rings.length - 1;
  };
  for (const [a, b] of list) {
    const ra = rings[make(a)], rb = rings[make(b)];
    if (round > 0) {
      for (let k = 0; k < 2; k++) lip.i.push(ra.lip + k, ra.lip + k + 1, rb.lip + k + 1, ra.lip + k, rb.lip + k + 1, rb.lip + k);
    }
    wallT.push(ra.wall, ra.wall + 1, rb.wall + 1, ra.wall, rb.wall + 1, rb.wall);
  }
  lip.i = unfolded(lip.p, lip.n, lip.i);
  return { lip, wall: creased(wallP, wallT, 0.7) };
}

export const toGeo = (g: Panel): Geo => ({ p: g.p, n: g.n, i: g.t });

/** Une couture qui borde deux morceaux ; l'épaisseur d'une pièce posée sur la tôle : la tôle décalée de h, et ses bords jusqu'à la tôle. */
export function slab(g: Panel, h: number, round = 0.002): Geo {
  const top = offset(g, h);
  const { lip, wall } = flange(top, { depth: h + 0.004, round, onlyCut: false });
  const out: Geo = { p: [...top.p], n: [...top.n], i: [...top.t] };
  for (const part of [lip, wall]) {
    const base = out.p.length / 3;
    for (const v of part.p) out.p.push(v);
    for (const v of part.n) out.n.push(v);
    for (const v of part.i) out.i.push(base + v);
  }
  return out;
}
