// Les gestes communs aux engins à ciel ouvert : feuilles tendues sur une fonction, coques à sections, barres coudées, roues ajourées. Sans three.js.
import { fixWinding } from '../body/details.ts';
import { flipped, type Lod } from '../body/kit.ts';
import { appendGeo, emptyGeo, loft, revolve, transformed, type Geo } from '../kit/geo.ts';
import type { Look, Soup, SoupOptions } from '../kit/soup.ts';
import { add, cross, dot, norm, rotY, scale, sub, type V3 } from '../kit/vec.ts';

/** Une surface donnée par ses deux paramètres, de 0 à 1. */
export type Surf = (u: number, v: number) => V3;
export type Side = V3 | ((p: V3) => V3);

/** Combien de mailles à ce niveau de détail, sur `n` au plus fin. */
export const cut = (lod: Lod, n: number, least = 3): number => Math.max(least, Math.round(n * [1, 0.6, 0.34, 0.2][lod]));

/** Retourne un maillage dont les normales ne vont pas, dans l'ensemble, du côté demandé. */
export function facing(g: Geo, out: Side): Geo {
  let s = 0;
  for (let k = 0; k < g.p.length; k += 3) {
    const o = typeof out === 'function' ? out([g.p[k], g.p[k + 1], g.p[k + 2]]) : out;
    s += g.n[k] * o[0] + g.n[k + 1] * o[1] + g.n[k + 2] * o[2];
  }
  return s < 0 ? flipped(g) : g;
}

/** Une feuille : la surface échantillonnée, tournée du côté `out`. */
export function sheet(f: Surf, nu: number, nv: number, out: Side, crease = 0.7): Geo {
  const rings: V3[][] = [];
  for (let i = 0; i <= nu; i++) rings.push(Array.from({ length: nv + 1 }, (_, j) => f(i / nu, j / nv)));
  return facing(loft(rings, { closed: false, crease }), out);
}

/** La même surface décalée de `h` le long de sa normale (vers `out` si h > 0) : une doublure, un autocollant, une optique posée dessus. */
export function raised(f: Surf, h: number, out: Side): Surf {
  const e = 0.004;
  return (u, v) => {
    const p = f(u, v);
    const a = sub(f(Math.min(1, u + e), v), f(Math.max(0, u - e), v)), b = sub(f(u, Math.min(1, v + e)), f(u, Math.max(0, v - e)));
    let n = cross(a, b);
    const l = Math.hypot(n[0], n[1], n[2]);
    if (l < 1e-12) return p;
    n = scale(n, 1 / l);
    const o = typeof out === 'function' ? out(p) : out;
    return add(p, scale(n, dot(n, o) < 0 ? -h : h));
  };
}

/** Un morceau de surface, de (u0, v0) à (u1, v1). */
export const patch = (f: Surf, u0: number, u1: number, v0: number, v1: number): Surf => (u, v) => f(u0 + (u1 - u0) * u, v0 + (v1 - v0) * v);

/** Une tôle à deux faces : la peau et son dos, plus sombre, `t` en dedans. */
export function skin(outer: Soup, inner: Soup, f: Surf, nu: number, nv: number, out: Side, look: Look, back: Look, o: SoupOptions & { t?: number; both?: boolean } = {}): void {
  const { t = 0.003, both = false, ...rest } = o;
  const against: Side = typeof out === 'function' ? (p) => scale(out(p), -1) : scale(out, -1);
  const face = sheet(f, nu, nv, out), behind = sheet(raised(f, -t, out), Math.max(2, Math.round(nu * 0.6)), Math.max(2, Math.round(nv * 0.6)), against);
  if (both) {
    outer.addBoth(face, look, rest);
    inner.addBoth(behind, back, rest);
  } else {
    outer.add(face, look, rest);
    inner.add(behind, back, rest);
  }
}

/** Une section fermée, dans le plan x : demi-largeur, hauteurs au-dessus et au-dessous de son centre, et son exposant (2 : une ellipse ; au-delà, plus carrée). */
export interface Section {
  x: number;
  z: number;
  w: number;
  up: number;
  down: number;
  e?: number;
  y?: number;
}
/** Un point de son contour, à l'angle `a` depuis la gauche ; les points s'y répartissent sans se serrer aux coins. */
export function onSection(s: Section, a: number): V3 {
  const c = Math.cos(a), t = Math.sin(a), e = s.e ?? 2.4, r = (Math.abs(c) ** e + Math.abs(t) ** e) ** (-1 / e);
  return [s.x, (s.y ?? 0) + s.w * c * r, s.z + (t > 0 ? s.up : s.down) * t * r];
}
export const sectionRing = (s: Section, n: number): V3[] => Array.from({ length: n }, (_, i) => onSection(s, (2 * Math.PI * i) / n));
/** Entre deux sections, une cubique qui passe par toutes (Catmull-Rom, à pas inégaux). */
export function sectionsAt(list: readonly Section[], n: number): Section[] {
  const keys = ['x', 'z', 'w', 'up', 'down', 'e', 'y'] as const;
  const value = (s: Section, k: (typeof keys)[number]): number => s[k] ?? (k === 'e' ? 2.4 : 0);
  const out: Section[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * (list.length - 1), j = Math.min(Math.floor(t), list.length - 2), f = t - j;
    const a = list[Math.max(j - 1, 0)], b = list[j], c = list[j + 1], d = list[Math.min(j + 2, list.length - 1)];
    const s = {} as Record<string, number>;
    for (const k of keys) {
      const [p, q, r, o] = [value(a, k), value(b, k), value(c, k), value(d, k)];
      const h = value(c, 'x') - value(b, 'x');
      const before = value(c, 'x') - value(a, 'x') || h, after = value(d, 'x') - value(b, 'x') || h;
      const m0 = ((r - p) / before) * h, m1 = ((o - q) / after) * h;
      s[k] = (2 * f ** 3 - 3 * f ** 2 + 1) * q + (f ** 3 - 2 * f ** 2 + f) * m0 + (3 * f ** 2 - 2 * f ** 3) * r + (f ** 3 - f ** 2) * m1;
    }
    for (const k of ['w', 'up', 'down']) s[k] = Math.max(s[k], 0.0005);
    out.push(s as unknown as Section);
  }
  return out;
}
/** Une coque pleine : les sections, reliées et bouchées. */
export const hull = (list: readonly Section[], along: number, around: number, crease = 0.9): Geo => fixWinding(loft(sectionsAt(list, along).map((s) => sectionRing(s, around)), { caps: true, crease }));

/** Une barre à section rectangulaire chanfreinée le long d'un chemin : `w` en travers (au plus près de y), `h` dans le plan du chemin. */
export function strap(path: V3[], w: number | ((t: number) => number), h: number | ((t: number) => number), lateral: V3 = [0, 1, 0]): Geo {
  const at = (v: number | ((t: number) => number), t: number): number => (typeof v === 'number' ? v : v(t));
  const rings = path.map((p, i) => {
    const t = norm(sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]));
    const l = norm(sub(lateral, scale(t, dot(lateral, t)))), up = cross(t, l);
    const f = i / (path.length - 1), a = at(w, f) / 2, b = at(h, f) / 2, c = Math.min(a, b) * 0.35;
    return ([[a, -b + c], [a, b - c], [a - c, b], [-a + c, b], [-a, b - c], [-a, -b + c], [-a + c, -b], [a - c, -b]] as const).map(([x, y]) => add(p, add(scale(l, x), scale(up, y))));
  });
  return fixWinding(loft(rings, { caps: true, crease: 0.5 }));
}

/** Des branches de roue, d'un moyeu à une jante : `half` la demi-épaisseur au moyeu et à la jante, `wide` la demi-largeur. */
export function spokes(count: number, hub: number, rim: number, half: readonly [number, number], wide: readonly [number, number], o: { fork?: number; sweep?: number; steps?: number } = {}): Geo {
  const g = emptyGeo(), { fork = 0, sweep = 0, steps = 4 } = o;
  for (let k = 0; k < count; k++) for (const side of fork > 0 ? [1, -1] : [0]) {
    const path: V3[] = Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps, r = hub + (rim - hub) * t, a = side * fork * t + sweep * t * t;
      return [r * Math.sin(a), 0, r * Math.cos(a)];
    });
    const one = strap(path, (t) => 2 * (half[0] + (half[1] - half[0]) * t), (t) => 2 * (wide[0] + (wide[1] - wide[0]) * t));
    appendGeo(g, transformed(one, rotY((2 * Math.PI * k) / count)));
  }
  return g;
}

/** Un pneu rond, de moto : un arc de cercle d'épaule à épaule, puis le flanc jusqu'au talon. Profil (rayon, abscisse), d'un talon à l'autre. */
export function roundTyre(radius: number, width: number, rim: number, points: number): [number, number][] {
  const c = width / 2, half: [number, number][] = [];
  for (let k = 0; k <= points; k++) {
    const a = (1.65 * k) / points;
    half.push([radius - c + c * Math.cos(a), c * Math.sin(a)]);
  }
  const [r, y] = half[half.length - 1];
  half.push([rim + 0.35 * (r - rim), 0.55 * y + 0.45 * 0.72 * c], [rim, 0.72 * c]);
  return [...half.slice(1).reverse().map(([a, b]) => [a, -b] as [number, number]), ...half];
}

/** Un disque de frein : ses deux faces, sa tranche, et son alésage. */
export function disc(y: number, inner: number, outer: number, t: number, n: number): Geo {
  const h = t / 2;
  return revolve([[inner, y - h], [outer, y - h], [outer, y + h], [inner, y + h], [inner, y - h]], n, { crease: 0.4 });
}
