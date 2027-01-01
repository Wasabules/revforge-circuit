// Les détails d'une carrosserie, posés sur sa peau : optiques, calandres, rétroviseurs, poignées, essuie-glaces, lames, plaques.
import type { Field } from '../kit/field.ts';
import { appendGeo, creased, ellipsoid, loft, prism, revolve, roundBox, transformed, tube, type Geo } from '../kit/geo.ts';
import { GLOW, LOOK, type Look } from '../kit/soup.ts';
import { add, aim, basis, chain, cross, dot, norm, point, rotX, rotZ, scale, sub, translation, type M4, type V3 } from '../kit/vec.ts';
import { flipped, type BodyKit, type Spot } from './kit.ts';
import { offset, toGeo, type Panel } from './panel.ts';

export const LENS = {
  clear: { color: 0xffffff, rough: 0.03, metal: 0.16 },
  smoke: { color: 0x15171a, rough: 0.03, metal: 0.4 },
  red: { color: 0x8c0410, rough: 0.04, metal: 0.5 },
  darkRed: { color: 0x3d0206, rough: 0.04, metal: 0.6 },
  amber: { color: 0xd26a08, rough: 0.04, metal: 0.75 },
} satisfies Record<string, Look>;

/** Le repère d'un point de la peau : z sort, x est au plus près de `along` (par défaut l'avant). */
export function frame(s: Spot, along: V3 = [1, 0, 0], h = 0): M4 {
  const z = s.n;
  const y = norm(cross(z, along));
  const x = cross(y, z);
  return basis(x, y, z, [s.p[0] + z[0] * h, s.p[1] + z[1] * h, s.p[2] + z[2] * h]);
}

export interface LampSpec {
  depth: number;
  bezel?: Look;
  lens?: Look;
  /** De loin : la couleur qui reste. */
  far?: Look;
  /** Le liseré noir autour de la glace (m). */
  rim?: number;
  /** Une seconde teinte de glace, là où `where` est négatif. */
  second?: { where: Field; lens: Look; far?: Look };
  /** Deux nappes se recouvrent un peu à leur jointure : la glace de celle-ci s'arrête où `until` est positif. */
  until?: Field;
}

/** Une optique creusée dans la tôle : parois, fond, glace. Rend la tôle qui reste. */
export function lamp(kit: BodyKit, g: Panel, knife: Field, o: LampSpec): Panel {
  const [inside, rest] = kit.split(g, knife, 0.0016);
  if (inside.t.length === 0) return rest;
  const bezel = o.bezel ?? { color: 0x0c0d0f, rough: 0.3, metal: 0.2 };
  if (kit.lod >= 2) {
    const far: Look = o.far ? { ...o.far, glow: GLOW.farTail } : { color: 0xaab2ba, rough: 0.1, metal: 0.4, glow: GLOW.farHead };
    if (o.second?.far) {
      const [low, high] = kit.split(inside, o.second.where);
      kit.trim(low, { ...o.second.far, glow: GLOW.farTail });
      kit.trim(high, far);
    } else kit.trim(inside, far);
    return rest;
  }
  const rim = o.rim ?? 0;
  let pane = inside;
  if (rim > 0) {
    kit.trim(kit.band(inside, knife, -rim, 0), LOOK.piano);
    pane = kit.keep(inside, (x, y, z) => knife(x, y, z) + rim);
  }
  if (o.until) pane = kit.keep(pane, o.until);
  const [low, high] = o.second ? kit.split(pane, o.second.where) : [pane, pane];
  if (o.second) kit.out.lens.addBoth(toGeo(offset(low, -0.0008)), o.second.lens);
  kit.out.lens.addBoth(toGeo(offset(high, -0.0008)), o.lens ?? LENS.clear);
  kit.pocket(inside, knife, o.depth, bezel, undefined);
  kit.out.trim.addBoth(toGeo(offset(inside, -o.depth)), bezel);
  return rest;
}

/** Un projecteur rond derrière la glace : cuvelage, bague, lentille. `dir` : sa direction. */
export function projector(kit: BodyKit, s: Spot, depth: number, r: number, o: { glow?: number; color?: number; dir?: V3; ring?: Look; lens?: boolean } = {}): void {
  if (kit.lod >= 2) return;
  const dir = norm(o.dir ?? [1, 0.12, 0]);
  const at: V3 = [s.p[0] - dir[0] * depth, s.p[1] - dir[1] * depth, s.p[2] - dir[2] * depth];
  const m = chain(aim(at, add(at, dir), [0, 0, 1]), rotX(Math.PI / 2));
  const seg = kit.lod === 0 ? 24 : 12;
  // Dans ce repère, l'axe y de la révolution devient l'axe du projecteur.
  const bowl = revolve([[r * 1.12, 0.012], [r * 1.12, -0.012], [r * 1.0, -0.016]].map(([a, b]) => [a, -b] as [number, number]).reverse(), seg, { crease: 0.4 });
  kit.out.trim.addBoth(bowl, o.ring ?? LOOK.chrome, { m });
  const cup = revolve([[0.001, -0.035], [r * 0.6, -0.028], [r * 1.0, 0.004]], seg, { crease: 1, flip: true });
  kit.out.trim.addBoth(cup, { color: 0xd7dbe0, rough: 0.12, metal: 1 }, { m });
  const dome = transformed(ellipsoid(r * 0.72, r * 0.72, r * 0.5, seg, kit.lod === 0 ? 10 : 6), rotX(-Math.PI / 2));
  kit.out.trim.addBoth(dome, { color: o.color ?? 0xf4f7ff, rough: 0.05, metal: o.lens === false ? 0 : 0.1, glow: o.glow ?? GLOW.head }, { m });
}

/** Un guide de lumière : un ruban le long de points de la peau, derrière la glace. */
export function lightGuide(kit: BodyKit, spots: Spot[], depth: number, radius: number, color: number, glow: number): void {
  if (kit.lod >= 2) return;
  const path = kit.trace(spots, -depth);
  kit.out.trim.addBoth(tube(path, radius, kit.lod === 0 ? 8 : 5), { color, rough: 0.25, metal: 0, glow });
}

/** Une surface lumineuse : un morceau de la peau, décalé vers l'intérieur. */
export function lightPanel(kit: BodyKit, g: Panel, depth: number, color: number, glow: number): void {
  if (g.t.length === 0) return;
  kit.out.trim.addBoth(toGeo(offset(g, -depth)), { color, rough: 0.3, metal: 0, glow });
}

/** Un réflecteur : un morceau de la peau repoussé vers l'intérieur de `depth(y, z)`, lisse, qui brille quand le feu s'allume. */
export function reflector(kit: BodyKit, g: Panel, depth: (y: number, z: number) => number, look: Look, passes = kit.lod === 0 ? 2 : 1): void {
  if (g.t.length === 0) return;
  // Un creux de quelques centimètres demande un maillage plus fin que la tôle : chaque triangle en donne quatre, deux fois de près (`passes`).
  let p = [...g.p], n = [...g.n], t = [...g.t];
  for (let pass = passes; pass > 0; pass--) {
    const mid = new Map<string, number>(), q: number[] = [];
    const half = (a: number, b: number): number => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      let k = mid.get(key);
      if (k === undefined) {
        k = p.length / 3;
        for (let c = 0; c < 3; c++) {
          p.push((p[3 * a + c] + p[3 * b + c]) / 2);
          n.push((n[3 * a + c] + n[3 * b + c]) / 2);
        }
        mid.set(key, k);
      }
      return k;
    };
    for (let k = 0; k < t.length; k += 3) {
      const [a, b, c] = [t[k], t[k + 1], t[k + 2]], ab = half(a, b), bc = half(b, c), ca = half(c, a);
      q.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    t = q;
  }
  const out: number[] = [];
  for (let k = 0; k < p.length; k += 3) {
    const d = depth(p[k + 1], p[k + 2]);
    out.push(p[k] - n[k] * d, p[k + 1] - n[k + 1] * d, p[k + 2] - n[k + 2] * d);
  }
  kit.out.trim.addBoth(creased(out, t, 1.2), look);
}

export interface GrilleSpec {
  depth: number;
  /** Les lignes du dessin, dans le plan (y, z) (ou (x, z) sur un flanc) ; coupées au bord de l'ouverture. */
  lines: [number, number][][];
  /** Où est la peau pour un point du dessin. */
  spot: (a: number, b: number) => Spot;
  /** La matière des barreaux ; rien : la teinte de la carrosserie. */
  look?: Look;
  /** Largeur et épaisseur des barreaux ; leur retrait sous la peau. */
  bar: [number, number];
  recess: number;
  wall?: Look;
  frame?: { look: Look; width: number; h: number };
}

/** Une ouverture grillagée. Rend la tôle qui reste. */
export function grille(kit: BodyKit, g: Panel, knife: Field, o: GrilleSpec): Panel {
  const [inside, rest] = kit.split(g, knife, 0.001);
  if (inside.t.length === 0) return rest;
  if (o.frame && kit.lod <= 1) kit.trim(kit.band(g, knife, -0.002, o.frame.width), o.frame.look, o.frame.h, 0.003);
  if (kit.lod >= 2) {
    kit.trim(inside, { color: 0x08090a, rough: 0.6, metal: 0.1, ao: 0.6 });
    return rest;
  }
  kit.pocket(inside, knife, o.depth, o.wall ?? { color: 0x0a0b0c, rough: 0.6, metal: 0, ao: 0.6 });
  kit.out.trim.addBoth(toGeo(offset(inside, -o.depth)), LOOK.cavity);
  const [w, t] = o.bar;
  for (const [index, line] of o.lines.entries()) {
    // À distance moyenne, un barreau sur deux.
    if (kit.lod === 1 && index % 2 === 1) continue;
    // Les morceaux de la ligne qui sont dans l'ouverture.
    let run: Spot[] = [];
    const flush = (): void => {
      if (run.length >= 2) {
        const g = ribbon(kit.trace(run, -o.recess), run.map((s) => s.n), w, t);
        if (o.look) kit.out.trim.addBoth(g, o.look);
        else kit.out.paint.addBoth(g, { color: 0xffffff, rough: 0.4, metal: 0 });
      }
      run = [];
    };
    for (const [a, b] of line) {
      const s = o.spot(a, b);
      if (knife(s.p[0], s.p[1], s.p[2]) < 0.004) run.push(s);
      else flush();
    }
    flush();
  }
  return rest;
}

/** Un barreau de section rectangulaire le long d'un chemin, son épaisseur selon les normales données. */
export function ribbon(path: V3[], normals: V3[], w: number, t: number): Geo {
  const rings: V3[][] = [];
  for (let k = 0; k < path.length; k++) {
    const a = path[Math.max(k - 1, 0)], b = path[Math.min(k + 1, path.length - 1)];
    const d = norm(sub(b, a));
    let n = normals[k];
    n = norm(sub(n, scale(d, dot(n, d))));
    const s = cross(d, n);
    const p = path[k];
    const c = (u: number, v: number): V3 => [p[0] + s[0] * u + n[0] * v, p[1] + s[1] * u + n[1] * v, p[2] + s[2] * u + n[2] * v];
    rings.push([c(-w / 2, -t / 2), c(w / 2, -t / 2), c(w / 2 * 0.7, t / 2), c(-w / 2 * 0.7, t / 2)].reverse());
  }
  return fixWinding(loft(rings, { caps: true, crease: 0.5 }));
}

/** Retourne un maillage fermé dont le volume signé est négatif. */
export function fixWinding(g: Geo): Geo {
  let vol = 0;
  for (let k = 0; k < g.i.length; k += 3) {
    const a = g.i[k] * 3, b = g.i[k + 1] * 3, c = g.i[k + 2] * 3;
    vol += dot([g.p[a], g.p[a + 1], g.p[a + 2]], cross([g.p[b], g.p[b + 1], g.p[b + 2]], [g.p[c], g.p[c + 1], g.p[c + 2]]));
  }
  return vol < 0 ? flipped(g) : g;
}

/** Des lignes horizontales (b constant) entre a0 et a1, tous les `pitch`. */
export function rowsOf(a0: number, a1: number, b0: number, b1: number, pitch: number, samples = 28): [number, number][][] {
  const out: [number, number][][] = [];
  for (let b = b0; b <= b1 + 1e-6; b += pitch) out.push(Array.from({ length: samples + 1 }, (_, k) => [a0 + ((a1 - a0) * k) / samples, b] as [number, number]));
  return out;
}
/** Des lignes verticales. */
export function columnsOf(a0: number, a1: number, b0: number, b1: number, pitch: number, samples = 14): [number, number][][] {
  const out: [number, number][][] = [];
  for (let a = a0; a <= a1 + 1e-6; a += pitch) out.push(Array.from({ length: samples + 1 }, (_, k) => [a, b0 + ((b1 - b0) * k) / samples] as [number, number]));
  return out;
}
/** Un nid d'abeilles : les zigzags verticaux et les traverses (seulement du côté gauche, l'autre est son symétrique). */
export function honeycomb(a0: number, a1: number, b0: number, b1: number, size: number): [number, number][][] {
  const out: [number, number][][] = [];
  const dx = size * Math.sqrt(3), dy = size * 1.5;
  for (let row = 0, b = b0 - size; b <= b1 + size; b += dy, row++) {
    const zig: [number, number][] = [];
    for (let k = 0; a0 + (k * dx) / 2 <= a1 + dx; k++) zig.push([a0 + (k * dx) / 2, b + (((k + row) % 2 === 0 ? -1 : 1) * size) / 4]);
    // Un point au milieu de chaque côté, pour que la coupe au bord soit fine.
    const dense: [number, number][] = [];
    zig.forEach((q, i) => {
      if (i) dense.push([(zig[i - 1][0] + q[0]) / 2, (zig[i - 1][1] + q[1]) / 2]);
      dense.push(q);
    });
    out.push(dense);
    for (let k = row % 2 === 0 ? 1 : 0; a0 + (k * dx) / 2 <= a1 + dx; k += 2) {
      const a = a0 + (k * dx) / 2, b1c = b + size / 4;
      out.push([[a, b1c], [a, b1c + (dy - size / 2) / 2], [a, b1c + dy - size / 2]]);
    }
  }
  return out;
}

/** Une poignée de porte : une barrette sur la peau, dans une empreinte sombre. */
export function handle(kit: BodyKit, x: number, z: number, o: { length?: number; height?: number; look?: Look; painted?: boolean; flush?: boolean; tilt?: number } = {}): void {
  if (kit.lod >= 2) return;
  const L = o.length ?? 0.2, H = o.height ?? 0.03;
  const s = kit.onSide(x, z);
  const along: V3 = [Math.cos(o.tilt ?? 0), 0, -Math.sin(o.tilt ?? 0)];
  const m = frame(s, along, 0);
  const cup = transformed(ellipsoid(L * 0.34, H * 0.95, 0.006, 18, 6), m);
  if (!o.flush) kit.out.trim.addBoth(cup, LOOK.blackPlastic);
  const rings: V3[][] = [];
  const N = kit.lod === 0 ? 12 : 6;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const u = (t - 0.5) * L;
    const arc = o.flush ? 0.004 : 0.004 + 0.022 * Math.pow(Math.sin(Math.PI * Math.min(Math.max(t * 1.25 - 0.125, 0), 1)), 0.5);
    const hh = (H / 2) * (0.75 + 0.25 * Math.sin(Math.PI * t));
    const th = 0.0065;
    const ring: V3[] = [];
    for (const [a, b] of [[-1, -0.4], [-0.6, -1], [0.6, -1], [1, -0.4], [1, 0.4], [0.6, 1], [-0.6, 1], [-1, 0.4]] as const) ring.push([u, a * hh, arc + b * th]);
    rings.push(ring.reverse());
  }
  const g = fixWinding(loft(rings, { caps: true, crease: 0.7 }));
  if (o.painted ?? true) kit.out.paint.addBoth(g, { color: 0xffffff, rough: 0.4, metal: 0 }, { m });
  else kit.out.trim.addBoth(g, o.look ?? LOOK.blackPlastic, { m });
}

export interface MirrorSpec {
  /** Le pied, sur la peau du flanc (x, z) ; le centre de la coque par rapport à lui. */
  x: number;
  z: number;
  out: number;
  up: number;
  back?: number;
  size?: V3;
  /** La coque : peinte, noire, ou noire avec un dos peint (`inset`). */
  cap?: 'paint' | 'black' | 'accent' | 'inset';
  /** La matière d'une coque noire ; rien : un noir laqué. */
  look?: Look;
  stalk?: number;
  square?: number;
}

/** Un rétroviseur : coque en goutte, miroir vers l'arrière, pied. */
export function doorMirror(kit: BodyKit, o: MirrorSpec): void {
  const s = kit.onSide(o.x, o.z);
  const size = o.size ?? [0.075, 0.105, 0.068];
  const c: V3 = [s.p[0] - (o.back ?? 0.01), s.p[1] + o.out, s.p[2] + o.up];
  const seg = kit.lod === 0 ? 28 : kit.lod === 1 ? 16 : 8, rings = kit.lod === 0 ? 18 : kit.lod === 1 ? 10 : 6;
  const pw = o.square ?? 0.75;
  const sq = (v: number): number => Math.sign(v) * Math.pow(Math.abs(v), pw);
  const p: number[] = [], t: number[] = [];
  for (let j = 0; j <= rings; j++) {
    // L'axe de la coque est x : j va de l'avant (le nez) à l'arrière (le bord du miroir).
    const a = (Math.PI * 0.5 * j) / rings;
    const r = Math.pow(Math.sin(a), 0.82), x = Math.cos(a) * size[0];
    for (let k = 0; k < seg; k++) {
      const b = (2 * Math.PI * k) / seg;
      p.push(x, sq(Math.cos(b)) * r * size[1] * (1 - 0.1 * Math.sin(b)), sq(Math.sin(b)) * r * size[2]);
    }
  }
  // Le bas (sous un angle de 12°) est en plastique noir : la coupe suit une ligne du maillage.
  const low: number[] = [], shown: number[] = [];
  const first = Math.round(seg * 0.53), last = Math.round(seg * 0.97);
  for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) {
    const k1 = (k + 1) % seg;
    // Le dos peint s'arrête avant le bord du miroir, qui reste noir tout autour.
    (k >= first && k < last ? low : o.cap === 'inset' && j < Math.round(rings * 0.7) ? shown : t).push(j * seg + k, (j + 1) * seg + k, (j + 1) * seg + k1, j * seg + k, (j + 1) * seg + k1, j * seg + k1);
  }
  const m = chain(translation(c), rotZ(-0.12));
  const look: Look = { color: 0xffffff, rough: 0.4, metal: 0 };
  const dark = o.cap === 'black' || o.cap === 'inset';
  const target = dark ? kit.out.trim : o.cap === 'accent' ? kit.out.accent : kit.out.paint;
  target.addBoth(fixOut(creased(p, t, 2.5), [0, 0, 0]), dark ? (o.look ?? LOOK.piano) : look, { m });
  // Un dos peint est une pièce rapportée : un demi-millimètre au-dessus de la coque.
  if (shown.length) kit.out.paint.addBoth(fixOut(creased(p.map((v) => v * 1.008), shown, 2.5), [0, 0, 0]), look, { m });
  kit.out.trim.addBoth(fixOut(creased(p, low, 2.5), [0, 0, 0]), LOOK.blackPlastic, { m });
  // Le bord et le miroir.
  const rim: V3[] = [];
  for (let k = 0; k < seg; k++) {
    const b = (2 * Math.PI * k) / seg;
    rim.push([0, sq(Math.cos(b)) * size[1] * (1 - 0.1 * Math.sin(b)), sq(Math.sin(b)) * size[2]]);
  }
  const ring2 = rim.map((q) => [-0.012, q[1] * 0.97, q[2] * 0.96] as V3), ring3 = rim.map((q) => [-0.004, q[1] * 0.88, q[2] * 0.86] as V3);
  kit.out.trim.addBoth(fixOutward(loft([rim, ring2, ring3], { crease: 0.4 }), -1), LOOK.blackPlastic, { m });
  kit.out.trim.addBoth(fixOutward(loft([ring3, ring3.map(() => [-0.0035, 0, 0] as V3)], { crease: 0.4 }), -1), LOOK.mirror, { m });
  // Le pied.
  const foot = s.p;
  const a: V3 = [foot[0], foot[1] - 0.02, foot[2]], b: V3 = [c[0] + 0.012, c[1] - size[1] * 0.55, c[2] - size[2] * 0.55];
  const mid: V3 = [(a[0] + b[0]) / 2 + 0.005, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 - 0.004];
  const st = o.stalk ?? 0.02;
  kit.out.trim.addBoth(tube([a, mid, b], (u) => st * (1.25 - 0.5 * u), kit.lod === 0 ? 10 : 6), LOOK.blackPlastic);
}

function fixOut(g: Geo, c: V3): Geo {
  let s = 0;
  for (let k = 0; k < g.i.length; k += 3) {
    const a = g.i[k] * 3, b = g.i[k + 1] * 3, d = g.i[k + 2] * 3;
    const n = cross([g.p[b] - g.p[a], g.p[b + 1] - g.p[a + 1], g.p[b + 2] - g.p[a + 2]], [g.p[d] - g.p[a], g.p[d + 1] - g.p[a + 1], g.p[d + 2] - g.p[a + 2]]);
    s += dot(n, [g.p[a] - c[0], g.p[a + 1] - c[1], g.p[a + 2] - c[2]]);
  }
  return s < 0 ? flipped(g) : g;
}
/** Oriente une surface ouverte vers +x (sign = 1) ou −x. */
function fixOutward(g: Geo, sign: number): Geo {
  let s = 0;
  for (let k = 0; k < g.n.length; k += 3) s += g.n[k];
  return s * sign < 0 ? flipped(g) : g;
}
/** Un essuie-glace posé sur le pare-brise : bras et balai. */
export function wiper(kit: BodyKit, pivot: [number, number], tip: [number, number], blade: [[number, number], [number, number]]): void {
  if (kit.lod >= 1) return;
  const arm = [0, 0.25, 0.5, 0.75, 1].map((t) => kit.onTop(pivot[0] + (tip[0] - pivot[0]) * t, pivot[1] + (tip[1] - pivot[1]) * t));
  kit.out.trim.add(tube(arm.map((s, i) => [s.p[0] + s.n[0] * (0.016 + 0.006 * Math.sin((Math.PI * i) / 4)), s.p[1] + s.n[1] * 0.016, s.p[2] + s.n[2] * (0.016 + 0.006 * Math.sin((Math.PI * i) / 4))] as V3), (u) => 0.0075 - 0.003 * u, 6), LOOK.blackPlastic);
  const N = 14;
  const pts = Array.from({ length: N + 1 }, (_, k) => kit.onTop(blade[0][0] + ((blade[1][0] - blade[0][0]) * k) / N, blade[0][1] + ((blade[1][1] - blade[0][1]) * k) / N));
  kit.out.trim.add(ribbon(kit.trace(pts, 0.006), pts.map((s) => s.n), 0.012, 0.009), LOOK.rubber);
  const base = kit.onTop(pivot[0], pivot[1]);
  kit.out.trim.add(transformed(ellipsoid(0.016, 0.016, 0.012, 12, 6), translation(add(base.p, scale(base.n, 0.01)))), LOOK.blackPlastic);
}

/** Les deux essuie-glaces garés au bas du pare-brise ; `cowl` : le pied de la vitre, x selon |y| ; `half` : où finit le balai du conducteur. */
export function wipers(kit: BodyKit, cowl: (y: number) => number, half: number): void {
  const at = (y: number, up: number): [number, number] => [cowl(Math.abs(y)) - up, y];
  wiper(kit, at(half * 0.98, 0.012), at(half * 0.42, 0.075), [at(half * 0.86, 0.1), at(-half * 0.02, 0.06)]);
  wiper(kit, at(half * 0.08, 0.012), at(-half * 0.46, 0.075), [at(-half * 0.06, 0.1), at(-half * 0.86, 0.07)]);
}

/** Une plaque d'immatriculation vierge. */
export function plate(kit: BodyKit, at: V3, facing: V3, w = 0.52, h = 0.11): void {
  const z = norm(facing);
  const y = norm(cross(z, [0, 1, 0]));
  const m = basis([0, 1, 0], norm(cross(z, [0, 1, 0])), z, at);
  void y;
  kit.out.trim.add(roundBox(w, h, 0.006, 0.003, 1), { color: 0xd9dbdc, rough: 0.35, metal: 0 }, { m: rightHanded(m) });
  if (kit.lod === 0) {
    kit.out.trim.add(roundBox(w + 0.012, h + 0.012, 0.004, 0.002, 1), LOOK.blackPlastic, { m: chain(rightHanded(m), translation([0, 0, -0.003])) });
    kit.out.trim.add(roundBox(0.04, h * 0.94, 0.0062, 0.002, 1), { color: 0x1c3f94, rough: 0.4, metal: 0 }, { m: chain(rightHanded(m), translation([-w / 2 + 0.023, 0, 0.0004])) });
  }
}
function rightHanded(m: M4): M4 {
  const x: V3 = [m[0], m[1], m[2]], z: V3 = [m[8], m[9], m[10]];
  return basis(x, cross(z, x), z, [m[12], m[13], m[14]]);
}

/** Le contour de la voiture à la hauteur z, de la ligne médiane (avant ou arrière) jusqu'à l'abscisse xEnd : moitié gauche. */
export function contour(kit: BodyKit, z: number, sign: 1 | -1, xEnd: number, n = 24): Spot[] {
  const xc = sign > 0 ? kit.lines.frontCorner : kit.lines.rearCorner;
  const out: Spot[] = [];
  for (let k = 0; k <= n; k++) {
    const a = (Math.PI / 2) * (k / n);
    out.push(kit.spot([xc, 0, z], [sign * Math.cos(a), Math.sin(a), 0], 2.2));
  }
  const m = Math.max(2, Math.round(Math.abs(xc - xEnd) / 0.05));
  for (let k = 1; k <= m; k++) out.push(kit.spot([xc + ((xEnd - xc) * k) / m, 0.3, z], [0, 1, 0], 1.2));
  return out.filter((s) => sign * (s.p[0] - xEnd) >= -1e-6);
}

/** Une lame qui ceinture le bas (avant, arrière ou côté) : une section (débord, hauteur) balayée le long d'un contour. */
export function blade(path: Spot[], section: [number, number][], flank = 1, taper = 0): Geo {
  const rings = path.map((s, i) => {
    // `taper` : les dernières stations rentrent sous la peau, sans bout carré.
    const end = taper > 0 ? Math.min(1, (path.length - 1 - i) / taper) : 1;
    const l = Math.hypot(s.n[0], s.n[1]) || 1;
    const o: V3 = [s.n[0] / l, s.n[1] / l, 0];
    // `flank` : la part du débord qui reste sur les flancs (un pare-chocs dépasse devant, pas sur les côtés).
    const k = flank + (1 - flank) * Math.min(1, Math.abs(o[0]) * 1.2) ** 2;
    return section.map(([u, v]) => [s.p[0] + o[0] * (u > 0 ? u * k * end - 0.012 * (1 - end) : u), s.p[1] + o[1] * (u > 0 ? u * k * end - 0.012 * (1 - end) : u), s.p[2] + v] as V3);
  });
  return fixWinding(loft(rings, { caps: true, crease: 0.5 }));
}

/** Une pastille ronde posée sur la peau (trappe, écrou, capteur). */
export function disc(kit: BodyKit, s: Spot, r: number, h: number, look: Look, seg = 24): void {
  const poly = Array.from({ length: seg }, (_, k) => [r * Math.cos((2 * Math.PI * k) / seg), r * Math.sin((2 * Math.PI * k) / seg)] as [number, number]);
  kit.out.trim.addBoth(prism(poly, h, h * 0.4), look, { m: frame(s) });
}

/** L'antenne : un aileron sur le toit. */
export function sharkFin(kit: BodyKit, x: number, look: 'paint' | Look = LOOK.piano): void {
  if (kit.lod >= 2) return;
  const s = kit.onTop(x, 0);
  const rings: V3[][] = [];
  const N = 10;
  for (let k = 0; k <= N; k++) {
    const t = k / N;
    const h = 0.055 * Math.pow(t, 1.15) * (1 - 0.15 * t);
    const w = 0.028 * Math.sin(Math.PI * (0.12 + 0.6 * t)) * 0.9;
    const u = 0.075 - 0.16 * t;
    rings.push([[u, w, -0.006], [u - 0.004, w * 0.55, h * 0.6], [u - 0.012, 0, h], [u - 0.004, -w * 0.55, h * 0.6], [u, -w, -0.006]]);
  }
  const g = fixWinding(loft(rings, { caps: true, closed: true, crease: 0.9 }));
  if (look === 'paint') kit.out.paint.add(g, { color: 0xffffff, rough: 0.4, metal: 0 }, { m: frame(s) });
  else kit.out.trim.add(g, look, { m: frame(s) });
}

export { appendGeo, point };
