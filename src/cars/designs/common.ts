// Les gestes communs aux dessins : vitrages latéraux, pare-brise, lunette, portes, plaques.
import { mix, type Fn } from '../kit/curve.ts';
import { smax, type Field } from '../kit/field.ts';
import { loft, type Geo } from '../kit/geo.ts';
import { LOOK, type Look } from '../kit/soup.ts';
import type { V3 } from '../kit/vec.ts';
import type { BodyKit } from '../body/kit.ts';
import { GLASS_LOOK } from '../body/kit.ts';
import { fixWinding } from '../body/details.ts';
import { gradient, type Panel } from '../body/panel.ts';

export const BLACK: Look = { color: 0x0d0e10, rough: 0.42, metal: 0 };
export const CLADDING: Look = { color: 0x191a1c, rough: 0.68, metal: 0 };

/** Une ligne brisée plus fine. */
export function dense(l: [number, number][], n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < l.length; k++) for (let i = 0; i < n; i++) out.push([mix(l[k][0], l[k + 1][0], i / n), mix(l[k][1], l[k + 1][1], i / n)]);
  out.push(l[l.length - 1]);
  return out;
}

/** Une ailette verticale (diffuseur). */
export function fin(at: V3, l: number, h: number, t = 0.006): Geo {
  const prof: [number, number][] = [[0, 0], [l * 0.85, 0], [l, h * 0.5], [l * 0.9, h], [0, h]];
  return fixWinding(loft([prof.map(([u, v]) => [at[0] - u, at[1] - t, at[2] + v] as V3), prof.map(([u, v]) => [at[0] - u, at[1] + t, at[2] + v] as V3)], { caps: true, crease: 0.4 }));
}

/** La hauteur où commence une ailette : au bord du pare-chocs, arrondi dessous ; plus bas, elle pendrait dans le vide. */
export const finFoot = (kit: BodyKit, x: number, below = -0.045): number => kit.lines.bottom(x) - below;

export interface WindowSpec {
  /** Le cadre : largeur du joint noir, sa matière, son épaisseur sur la peau. */
  frame: number;
  look?: Look;
  raise?: number;
  recess?: number;
  /** Les montants entre les vitres : négatifs dedans. */
  posts?: ((x: number, z: number) => number)[];
  postLook?: Look;
  /** Un jonc chromé autour. */
  chrome?: number;
}

/** Les vitres latérales : découpe, joint, montants, glaces. Rend la tôle qui reste. */
export function sideWindows(kit: BodyKit, side: Panel, dlo: Field, o: WindowSpec): Panel {
  const [win, shell] = kit.split(side, dlo, 0.0012);
  const frame = o.frame;
  if (o.chrome && kit.lod <= 1) kit.trim(kit.band(side, dlo, -0.004, o.chrome), LOOK.chrome, 0.0035, 0.0015);
  kit.trim(kit.band(win, dlo, -frame, 0.1), o.look ?? LOOK.piano, o.raise ?? 0.0008);
  let pane = kit.keep(win, (x, y, z) => dlo(x, y, z) + frame);
  for (const post of o.posts ?? []) {
    const [bar, rest] = kit.split(pane, (x, _y, z) => post(x, z), 0.0006);
    kit.trim(bar, o.postLook ?? LOOK.piano, o.raise ?? 0.0008);
    pane = rest;
  }
  kit.glass(pane, o.recess ?? 0.004);
  return shell;
}

/** Le pare-brise (ou une lunette du dessus) entre deux lignes, avec sa sérigraphie noire. */
export function screen(kit: BodyKit, front: Fn, rear: Fn, frit: number, inset = 0.004, look: Look = GLASS_LOOK): void {
  const g = kit.top(front, rear, inset);
  const edge = kit.lines.edge;
  const d: Field = (x, y) => -Math.min(edge(x) - inset - y, x - rear(y), front(y) - x);
  kit.trim(kit.keep(g, (x, y, z) => -frit - d(x, y, z)), LOOK.piano, -0.001);
  kit.glass(kit.keep(g, (x, y, z) => d(x, y, z) + frit), 0.001, look);
}

/** Une vitre dans une tôle : joint sérigraphié et glace. Rend la tôle qui reste. */
export function pane(kit: BodyKit, g: Panel, knife: Field, frit: number, look: Look = GLASS_LOOK): Panel {
  const [inside, rest] = kit.split(g, knife, 0.0014);
  kit.trim(kit.band(inside, knife, -frit, 0.2), LOOK.piano);
  kit.glass(kit.keep(inside, (x, y, z) => knife(x, y, z) + frit), 0.002, look);
  return rest;
}

/** Une porte : entre deux lignes x(z), au-dessus de `sill`, sous le bord du toit ; `arch` : l'essieu dont elle contourne le passage de roue. */
export function doorCut(kit: BodyKit, front: (z: number) => number, rear: (z: number) => number, sill: number, o: { top?: Fn; r?: number; arch?: 0 | 1; gap?: number } = {}): Field {
  const r = o.r ?? 0.05;
  const top = o.top ?? ((x: number) => kit.edgeZ(x) - 0.022);
  return (x, _y, z) => {
    let g = smax(x - front(z), rear(z) - x, 0.02);
    g = smax(g, smax(sill - z, z - top(x), 0.02), r);
    if (o.arch !== undefined) g = smax(g, (o.gap ?? 0.045) - kit.archDist[o.arch](x, z), r);
    return g;
  };
}

/** Le même contour, son jour partout de la même largeur : la distance se compte le long de la tôle, même là où elle se couche. */
export function evenGap(kit: BodyKit, f: Field): Field {
  const n: number[] = [0, 0, 0], h = 0.002;
  return (x, y, z) => {
    const g = f(x, y, z);
    if (Math.abs(g) > 0.1) return g;
    const dx = (f(x + h, y, z) - f(x - h, y, z)) / (2 * h), dy = (f(x, y + h, z) - f(x, y - h, z)) / (2 * h), dz = (f(x, y, z + h) - f(x, y, z - h)) / (2 * h);
    gradient(kit.F, x, y, z, n, 0);
    const across = dx * n[0] + dy * n[1] + dz * n[2];
    return g / Math.max(0.2, Math.hypot(dx - across * n[0], dy - across * n[1], dz - across * n[2]));
  };
}

/** Un rectangle arrondi dans le plan (a, b). */
export function box2(ca: number, cb: number, ha: number, hb: number, r: number): (a: number, b: number) => number {
  return (a, b) => {
    const qa = Math.abs(a - ca) - ha + r, qb = Math.abs(b - cb) - hb + r;
    return Math.hypot(Math.max(qa, 0), Math.max(qb, 0)) + Math.min(Math.max(qa, qb), 0) - r;
  };
}
