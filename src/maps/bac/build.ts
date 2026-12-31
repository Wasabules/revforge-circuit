// Les pièces du décor du Bac à sable, en trois dimensions : le dessus des rampes et de la cuvette (les sommets du sol lui-même), leurs flancs, les
// portiques, les panneaux, les mots peints au sol, les ballons captifs.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import { GLYPHS } from '../kit/glyphs.ts';
import { newSample } from '../kit/build.ts';
import type { Ground } from '../kit/ground.ts';
import { Decor, paint, type Paint } from '../scene/decor.ts';
import { lookIndex } from '../scene/groundMaterial.ts';
import { GroundSoup, LodTile } from '../scene/groundMesh.ts';
import { textWidth, signSize, type Arch, type Marker, type Sign } from './signs.ts';
import type { Bowl, Knot, Ramp } from './relief.ts';

/** L'abscisse que porte `line` sur un relief : de quoi le reconnaître dans le nuanceur. */
export const RELIEF_LINE = 1000;

/** Où couper un profil pour que ses cordes le suivent à moins d'un centimètre ; les nœuds en sont tous. */
export function stations(knots: readonly Knot[], most: number): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < knots.length; i++) {
    const [u0, z0, g0] = knots[i], [u1, z1, g1] = knots[i + 1], l = u1 - u0;
    // La plus forte courbure d'une cubique d'Hermite est à l'un de ses bouts.
    const k = Math.max(Math.abs(6 * (z1 - z0) - (4 * g0 + 2 * g1) * l), Math.abs(6 * (z1 - z0) - (2 * g0 + 4 * g1) * l)) / (l * l);
    const step = Math.min(most, Math.sqrt((8 * 0.008) / Math.max(k, 1e-6)));
    const n = isStep(knots[i], knots[i + 1]) ? 1 : Math.max(1, Math.ceil(l / step));
    for (let j = 0; j < n; j++) out.push(u0 + (l * j) / n);
  }
  out.push(knots[knots.length - 1][0]);
  return out;
}
/** Deux nœuds presque à la même distance : une marche, dessinée debout. */
const isStep = (a: Knot, b: Knot): boolean => b[0] - a[0] < 0.2;

/** Le dessus d'une rampe. */
export function rampTile(ground: Ground, r: Ramp, index: number, material: THREE.Material): LodTile {
  const soup = new GroundSoup(), s = newSample(), w = new Float32Array(8);
  w[lookIndex('asphalt')] = 1;
  const us = stations(r.spec.knots, 4), h = r.spec.half;
  const n = Math.max(1, Math.round(h / 6)), vs = Array.from({ length: 2 * n + 1 }, (_, k) => -h + (h * k) / n);
  const steps = r.spec.knots.filter((k, i) => i + 1 < r.spec.knots.length && isStep(k, r.spec.knots[i + 1])).map((k) => k[0]);
  const idx: number[] = [];
  let row = -1;
  const E = 1e-6;
  us.forEach((u, i) => {
    const jumped = i > 0 && steps.some((q) => Math.abs(q - us[i - 1]) < E);
    const first = soup.count;
    for (const v of vs) {
      // Un cheveu en dedans : sur le bord, la rampe n'est plus là.
      const [x, y] = r.world(Math.min(Math.max(u, E), r.profile.length - E), v * (1 - 1e-7));
      ground.sample(x, y, s);
      soup.vertex(x, y, s.height, s.normal, w, u, v, Math.abs(v) - h, RELIEF_LINE + index);
    }
    if (row >= 0 && !jumped) for (let k = 0; k + 1 < vs.length; k++) {
      const a = row + k, b = a + 1, c = first + k, d = c + 1;
      idx.push(a, c, d, a, d, b);
    }
    row = first;
  });
  return new LodTile(soup.attributes(), [idx], material);
}

/** Le bord relevé de la cuvette, dedans et dehors, en quatre parts pour que la vue n'en garde que ce qu'elle voit. */
export function bowlTiles(ground: Ground, b: Bowl, index: number, material: THREE.Material): LodTile[] {
  const s = newSample(), road = new Float32Array(8), sand = new Float32Array(8), w = new Float32Array(8);
  road[lookIndex('asphalt')] = 1;
  sand[lookIndex('dirt')] = 1;
  const { spec } = b, out: LodTile[] = [];
  const rs = stations(spec.knots, 3);
  // Une colonne de chaque côté du bord du revêtement : une limite franche.
  rs.push(spec.paved - 0.01, spec.paved + 0.01);
  rs.sort((p, q) => p - q);
  const a0 = spec.open + spec.from, span = 2 * Math.PI - 2 * spec.from, parts = 6, n = 28;
  for (let p = 0; p < parts; p++) {
    const soup = new GroundSoup();
    const fine: number[] = [], wide: number[] = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + (span * (p + i / n)) / parts;
      for (const r of rs) {
        const x = spec.x + r * Math.cos(a), y = spec.y + r * Math.sin(a);
        ground.sample(x, y, s);
        w.set(r < spec.paved ? road : sand);
        soup.vertex(x, y, s.height, s.normal, w, r, a, r < spec.paved ? r - spec.paved : 60, RELIEF_LINE + index);
      }
    }
    const m = rs.length;
    for (const [idx, jump] of [[fine, 1], [wide, 2]] as const) for (let i = 0; i + jump <= n; i += jump) for (let k = 0; k + 1 < m; k++) {
      const q = i * m + k, t = q + 1, u = q + jump * m, v = u + 1;
      idx.push(q, t, v, q, v, u);
    }
    out.push(new LodTile(soup.attributes(), [fine, wide], material));
  }
  return out;
}

/** Les flancs d'une rampe, en panneaux de deux tons, et la face à pic de chaque lèvre, à chevrons. */
export function rampSides(d: Decor, r: Ramp): void {
  const { spec, profile } = r;
  const z = (u: number): number => profile.at(u);
  const tone = paint(spec.tone, 0.65), light = paint(0xeceae2, 0.7), dark = paint(0x2a2d31, 0.8);
  d.frame([spec.x, spec.y, 0], spec.heading);
  const us = stations(spec.knots, 4), panel = profile.top > 4 ? 6 : 3;
  for (let i = 0; i + 1 < us.length; i++) {
    const a = us[i], b = us[i + 1];
    if (b - a < 0.2) continue;
    // La cubique est lue juste avant la marche.
    const za = z(a + 1e-4), zb = z(b - 1e-4);
    if (za < 0.01 && zb < 0.01) continue;
    const c = Math.floor((a + b) / 2 / panel) % 2 ? tone : light;
    for (const v of [-spec.half, spec.half]) {
      const lo = -0.15, q = [[a, v, lo], [b, v, lo], [b, v, zb], [a, v, za]];
      d.face(v < 0 ? q : [q[1], q[0], q[3], q[2]], c, { ao: [0.7, 0.7, 1, 1] });
      // Un liseré sombre sous l'arête.
      const t = Math.min(0.22, 0.4 * Math.max(za, zb)), e = v + Math.sign(v) * 0.012, p = [[a, e, Math.max(0, za - t)], [b, e, Math.max(0, zb - t)], [b, e, zb], [a, e, za]];
      d.face(v < 0 ? p : [p[1], p[0], p[3], p[2]], dark);
    }
  }
  spec.knots.forEach((k, i) => {
    const next = spec.knots[i + 1];
    if (!next || !isStep(k, next)) return;
    const [u, top] = k, foot = next[1] - 0.1, h = spec.half, n = Math.round((2 * h) / 1);
    d.face([[u + 0.012, -h, foot], [u + 0.012, h, foot], [u + 0.012, h, top], [u + 0.012, -h, top]], light, { ao: [0.7, 0.7, 1, 1] });
    for (let j = 0; j < n; j += 2) {
      const v0 = -h + (2 * h * j) / n, v1 = -h + (2 * h * (j + 1)) / n;
      d.face([[u + 0.024, v0, foot], [u + 0.024, v1, foot], [u + 0.024, v1, top], [u + 0.024, v0, top]], tone);
    }
  });
  d.world();
}

/** Un bandeau écrit des deux côtés, sur deux pieds. */
export function arch(d: Decor, ground: Ground, a: Arch): void {
  const steel = paint(0x3c4248, 0.55, 0.3), tone = paint(a.tone, 0.6), white = paint(0xf6f4ec, 0.6);
  const at: V3 = [a.x, a.y, ground.height(a.x, a.y)];
  // Le texte se lit face à −y : on tourne d'un quart de tour.
  const h = a.en ? 2.3 * a.size : 1.7 * a.size, z1 = a.z + h;
  d.frame(at, a.heading - Math.PI / 2);
  for (const x of [-a.half, a.half]) {
    d.cylinder(x, 0, -0.4, z1 + 0.3, 0.26, 0.2, 10, steel);
    d.box(x - 0.45, -0.45, -0.2, x + 0.45, 0.45, 0.5, paint(0xf2b61f, 0.7), 'z');
  }
  d.bar([-a.half, 0, a.z], [a.half, 0, a.z], 0.22, steel);
  d.bar([-a.half, 0, z1], [a.half, 0, z1], 0.22, steel);
  const words = (w: number): number => Math.max(w, 4) + 1.4 * a.size;
  const face = (fr: string, en: string): void => {
    const w = Math.min(a.half - 0.4, words(Math.max(textWidth(fr, a.size), textWidth(en, 0.55 * a.size))) / 2);
    d.box(-w, -0.14, a.z + 0.06, w, 0, z1 - 0.06, tone, 'Y');
    d.fine = true;
    d.text(fr, 0, -0.155, en ? a.z + 1.02 * a.size : a.z + 0.35 * a.size, a.size, white, { align: 'center' });
    if (en) d.text(en, 0, -0.155, a.z + 0.3 * a.size, 0.55 * a.size, white, { align: 'center' });
    d.fine = false;
  };
  face(a.fr, a.en);
  d.frame(at, a.heading + Math.PI / 2);
  face(a.back?.[0] ?? a.fr, a.back?.[1] ?? a.en);
  d.world();
}

/** Un panneau sur deux pieds, écrit de ses deux côtés. */
export function sign(d: Decor, ground: Ground, s: Sign): void {
  const { w, h, z } = signSize(s), at: V3 = [s.x, s.y, ground.height(s.x, s.y)];
  const steel = paint(0x6d7478, 0.55, 0.3), tone = paint(s.tone, 0.6), white = paint(0xf6f4ec, 0.6);
  d.frame(at, s.heading - Math.PI / 2);
  for (const x of [-0.35 * w, 0.35 * w]) d.bar([x, 0, -0.3], [x, 0, z + h], 0.12, steel);
  for (const turn of [-1, 1]) {
    d.frame(at, s.heading + (turn * Math.PI) / 2);
    d.box(-w / 2, -0.1, z, w / 2, 0, z + h, tone, 'Y');
    d.fine = true;
    d.text(s.fr, 0, -0.112, z + 1.12 * s.size, s.size, white, { align: 'center' });
    d.text(s.en, 0, -0.112, z + 0.28 * s.size, 0.62 * s.size, white, { align: 'center' });
    d.fine = false;
  }
  d.world();
}

/** Un repère de freinage : le nombre de centaines en barres, et sa distance. En mousse : la voiture passe au travers. */
export function marker(d: Decor, m: Marker): void {
  d.frame([m.x, m.y, 0], m.heading - Math.PI / 2);
  const white = paint(0xf2f0e8, 0.65), red = paint(0xc4262b, 0.6), n = m.metres / 100;
  d.box(-1.5, -0.12, 0, 1.5, 0.12, 4.2, white, 'z');
  for (let k = 0; k < n; k++) {
    const z = 0.45 + 0.42 * k;
    d.face([[-1.35, -0.13, z], [1.35, -0.13, z + 0.3], [1.35, -0.13, z + 0.52], [-1.35, -0.13, z + 0.22]], red);
  }
  d.fine = true;
  d.text(String(m.metres), 0, -0.132, 3.05, 0.85, paint(0x22262a, 0.6), { align: 'center' });
  d.fine = false;
  d.world();
}

/** Un mot peint au sol, qu'on lit en roulant vers `heading` : `h`, la largeur d'une lettre à l'échelle, `stretch`, son étirement en long. */
export function groundText(d: Decor, text: string, x: number, y: number, heading: number, h: number, c: Paint, stretch = 1.8, z = 0.02): void {
  const u = h / 6, weight = 0.16 * h, wide = textWidth(text, h);
  const fx = Math.cos(heading), fy = Math.sin(heading);
  const P = (a: number, b: number): number[] => [x + fy * a + fx * b * stretch, y - fx * a + fy * b * stretch, z];
  d.world();
  const stood = d.stand;
  d.stand = true;
  let px = -wide / 2;
  for (const ch of text) {
    const g = GLYPHS[ch];
    for (const line of g?.p ?? []) for (let i = 0; i + 3 < line.length; i += 2) {
      const ax = px + line[i] * u, ay = (line[i + 1] - 3) * u, bx = px + line[i + 2] * u, by = (line[i + 3] - 3) * u;
      const l = Math.hypot(bx - ax, by - ay) || 1, ex = ((bx - ax) / l) * weight * 0.42, ey = ((by - ay) / l) * weight * 0.42, nx = (-(by - ay) / l) * weight * 0.5, ny = ((bx - ax) / l) * weight * 0.5;
      d.face([P(ax - ex - nx, ay - ey - ny), P(bx + ex - nx, by + ey - ny), P(bx + ex + nx, by + ey + ny), P(ax - ex + nx, ay - ey + ny)], c, { normals: [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]] });
    }
    px += (g?.w ?? 2.4) * u + 1.15 * u;
  }
  d.stand = stood;
}

const LOBE: readonly (readonly [number, number])[] = [[0.12, -1.42], [0.2, -1.3], [0.45, -0.95], [0.72, -0.6], [0.92, -0.25], [1, 0.1], [0.97, 0.42], [0.82, 0.7], [0.55, 0.9], [0.25, 0.99], [0.001, 1.01]];
/** Un ballon captif : des fuseaux de couleur, une nacelle, sa corde. */
export function balloon(d: Decor, x: number, y: number, z: number, r: number, colors: readonly number[], foot: number): void {
  d.frame([x, y, z], (x * 0.013) % 6.28);
  const n = 16, tones = colors.map((c) => paint(c, 0.75));
  const P = (k: number, j: number): number[] => {
    const a = (2 * Math.PI * k) / n;
    return [r * LOBE[j][0] * Math.cos(a), r * LOBE[j][0] * Math.sin(a), r * LOBE[j][1]];
  };
  const N = (k: number, j: number): number[] => {
    const a = (2 * Math.PI * k) / n, p = LOBE[Math.max(0, j - 1)], q = LOBE[Math.min(LOBE.length - 1, j + 1)], dz = q[1] - p[1], dr = q[0] - p[0], l = Math.hypot(dz, dr) || 1;
    return [(dz / l) * Math.cos(a), (dz / l) * Math.sin(a), -dr / l];
  };
  for (let k = 0; k < n; k++) for (let j = 0; j + 1 < LOBE.length; j++) {
    const band = j === 4 || j === 5 ? (k + 1) % tones.length : k % tones.length;
    d.face([P(k, j), P(k + 1, j), P(k + 1, j + 1), P(k, j + 1)], tones[band], { normals: [N(k, j), N(k + 1, j), N(k + 1, j + 1), N(k, j + 1)] });
  }
  const b = -1.95 * r, w = 0.16 * r, basket = paint(0x8a5f36, 0.9);
  d.box(-w, -w, b, w, w, b + 0.24 * r, basket, '');
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) d.bar([u * w, v * w, b + 0.2 * r], [u * 0.11 * r, v * 0.11 * r, -1.4 * r], 0.05, paint(0x3a3d40, 0.7));
  d.world();
  d.fine = true;
  d.bar([x, y, foot], [x, y, z + b], 0.07, paint(0x3a3d40, 0.8));
  d.fine = false;
}
