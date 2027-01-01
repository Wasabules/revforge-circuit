// Ce que la berline de record ajoute à la familiale : les roues arrière carénées, la lame et les jupes, le long couteau de la poupe entre ses deux
// dérives, le parachute, l'arceau. Tout se pose sur la même coque que les autres carrosseries.
import { mix, ramp } from '../kit/curve.ts';
import { smax, type Field } from '../kit/field.ts';
import { cylinder, loft, revolve, tube, type Geo } from '../kit/geo.ts';
import type { Look } from '../kit/soup.ts';
import { basis, type V3 } from '../kit/vec.ts';
import type { BodyKit } from '../body/kit.ts';
import { blade, contour, disc, fixWinding, grille, rowsOf } from '../body/details.ts';
import { offset, slab, type Panel } from '../body/panel.ts';
import { sideSheet } from '../body/sheets.ts';
import { box2 } from './common.ts';

const CARBON: Look = { color: 0x16181a, rough: 0.42, metal: 0.1 };
const WHITE: Look = { color: 0xffffff, rough: 0.4, metal: 0 };
const ALLOY: Look = { color: 0xb9bdc0, rough: 0.34, metal: 0.7 };

/** Un contour plan (x, z), épais de `t` en travers, à l'écart `y` de l'axe. */
const plank = (outline: readonly (readonly [number, number])[], y: number, t: number): Geo =>
  fixWinding(loft([outline.map(([x, z]): V3 => [x, y - t / 2, z]), outline.map(([x, z]): V3 => [x, y + t / 2, z])], { caps: true, crease: 0.3 }));

/** Les carénages des roues arrière : la tôle du flanc continue devant la roue, rapportée et vissée, et ne laisse voir que le bas du pneu. */
function spats(kit: BodyKit): void {
  const { lod } = kit, inside = kit.archDist[1], low = 0.158, out = 0.013;
  const cover: Field = (x, _y, z) => smax(inside(x, z) - 0.016, low - z, 0.02);
  const g: Panel = kit.keep(kit.refine(sideSheet(kit.F, kit.lines), cover), cover);
  if (lod === 0) kit.out.accent.addBoth(slab(g, out, 0.005), WHITE);
  else kit.paint(offset(g, out), { accent: true });
  if (lod > 0) return;
  const a = kit.arches[1], zc = a.wheelZ + a.raise;
  for (const t of [0.08, 0.28, 0.5, 0.72, 0.92]) {
    const s = kit.onSide(a.x + (a.radius - 0.02) * Math.cos(Math.PI * t), zc + (a.radius - 0.02) * Math.sin(Math.PI * t));
    disc(kit, { p: [s.p[0] + s.n[0] * out, s.p[1] + s.n[1] * out, s.p[2] + s.n[2] * out], n: s.n }, 0.008, 0.003, ALLOY, 12);
  }
}

/** La lame sous le nez et les jupes entre les roues, au ras du sol. */
function ground(kit: BodyKit): void {
  const [fa, ra] = kit.physics.axleX, [front, rear] = kit.arches;
  const n = kit.lod === 0 ? 24 : kit.lod === 1 ? 12 : 6;
  const lip: [number, number][] = [[-0.05, -0.022], [0.05, -0.022], [0.058, -0.016], [0.05, -0.01], [-0.05, 0]];
  kit.out.trim.addBoth(blade(contour(kit, 0.155, 1, fa + front.radius + 0.02, n), lip, 0.15), CARBON);
  const x0 = fa - front.radius - 0.015, x1 = ra + rear.radius + 0.015, m = kit.lod === 0 ? 24 : 8;
  const along = Array.from({ length: m + 1 }, (_, k) => kit.onSide(mix(x0, x1, k / m), 0.15));
  kit.out.trim.addBoth(blade(along, [[-0.03, -0.045], [0.008, -0.045], [0.014, -0.038], [0.01, 0.004], [-0.03, 0.006]]), CARBON);
}

/** Le couteau : une tablette qui prolonge le coffre, tenue entre deux dérives ; l'air quitte la voiture d'un seul trait, et elle reste droite. */
function longTail(kit: BodyKit): void {
  const { lod } = kit, xr = kit.physics.rear, end = xr - 0.2, half = 0.655;
  const deck = (x: number, y: number): number => kit.onTop(Math.max(x, kit.lines.rearEdge(Math.min(y, 0.7)) + 0.012), y).p[2];
  const edge = deck(xr, 0), thick = 0.016;
  const ys = lod <= 1 ? [0, 0.15, 0.3, 0.45, 0.58, half] : [0, half];
  const rings = ys.map((y): V3[] => {
    const x0 = kit.lines.rearEdge(y) + 0.05, z0 = deck(x0, y) + 0.005, zm = mix(z0, edge + 0.006, 0.6), ze = edge + 0.018;
    const top: V3[] = [[x0, y, z0], [mix(x0, end, 0.3), y, zm], [mix(x0, end, 0.72), y, mix(zm, ze, 0.6)], [end, y, ze]];
    return [...top, ...[...top].reverse().map(([x, , z], k): V3 => [x, y, z - (k === 3 ? 0.006 : thick)])];
  });
  kit.out.paint.addBoth(fixWinding(loft(rings, { caps: true, crease: 0.5 })), WHITE);
  // Les dérives : elles naissent sur l'aile au droit de la lunette, montent d'une courbe vers l'arrière, et finissent au bout de la tablette.
  const n = lod === 0 ? 16 : lod === 1 ? 8 : 4, x0 = -1.38, tall = 0.168;
  const foot = Array.from({ length: n + 1 }, (_, k): [number, number] => {
    const x = mix(x0, xr + 0.1, k / n);
    return [x, deck(x, half) - 0.006];
  });
  const crest = Array.from({ length: n + 1 }, (_, k): [number, number] => {
    const t = 1 - k / n, x = mix(x0, end + 0.055, t);
    return [x, mix(deck(x0, half), edge, Math.min(1, t * 1.6)) + tall * t ** 1.7];
  });
  const fin: [number, number][] = [...foot, [xr + 0.05, edge - 0.022], [end + 0.01, edge - 0.012], [end, edge - 0.002], [end + 0.028, edge + tall - 0.014], [end + 0.036, edge + tall - 0.004], ...crest.slice(0, -1)];
  kit.out.accent.addBoth(plank(fin, half + 0.004, 0.011), WHITE);
  if (lod >= 2) return;
  kit.out.trim.addBoth(cylinder([xr + 0.09, 0.3, 0.84], [end + 0.05, 0.3, edge - 0.004], 0.0065, 8), ALLOY);
}

/** Le parachute de freinage : son sac sanglé dans un berceau, au bout d'un bras boulonné au châssis. */
function parachute(kit: BodyKit): void {
  const x = kit.onEnd(0, 0.55, -1).p[0], z = 0.56, r = 0.083, n = kit.lod === 0 ? 28 : kit.lod === 1 ? 16 : 8;
  const cloth: Look = { color: 0x17181b, rough: 0.92, metal: 0 }, strap: Look = { color: 0xb51c12, rough: 0.8, metal: 0 };
  const round = (prof: [number, number][], look: Look): void => void kit.out.trim.add(fixWinding(revolve(prof, n, { crease: 0.6 })), look, { m: basis([0, 1, 0], [-1, 0, 0], [0, 0, 1], [x, 0, z]) });
  round([[r + 0.012, -0.03], [r + 0.012, 0.055], [r + 0.004, 0.06], [r + 0.002, -0.03]], ALLOY);
  round([[r, 0.02], [r, 0.15], [r - 0.012, 0.172], [r - 0.035, 0.184], [0.001, 0.188]], cloth);
  if (kit.lod >= 2) return;
  round([[r + 0.0025, 0.092], [r + 0.0035, 0.096], [r + 0.0035, 0.114], [r + 0.0025, 0.118]], strap);
  kit.out.trim.addBoth(cylinder([x + 0.05, 0.05, z - 0.15], [x - 0.03, 0.05, z - 0.07], 0.012, 8), ALLOY);
}

/** L'arceau : deux cerceaux reliés sous le toit, et leurs jambes vers l'arrière. On le voit par les vitres. */
function cage(kit: BodyKit): void {
  if (kit.lod >= 2) return;
  const look: Look = { color: 0xc4c7c9, rough: 0.5, metal: 0.1 }, r = 0.019, sides = kit.lod === 0 ? 10 : 6;
  const roof = (x: number, y: number, under = 0.05): V3 => [x, y, kit.onTop(x, y).p[2] - under];
  const hoop: V3[] = [[-0.52, 0.64, 0.25], [-0.52, 0.66, 0.6], [-0.52, 0.64, 0.9], [-0.52, 0.56, 1.1], roof(-0.52, 0.47), roof(-0.52, 0.4, 0.045), roof(-0.52, 0.2, 0.045), roof(-0.52, 0, 0.045)];
  const front: V3[] = [[0.72, 0.66, 0.3], [0.72, 0.67, 0.8], [0.6, 0.62, 0.98], roof(0.2, 0.5, 0.055), roof(0, 0.5, 0.05), roof(-0.52, 0.47)];
  const stay: V3[] = [roof(-0.52, 0.45, 0.07), [-1.5, 0.52, 0.72]];
  const cross: V3[] = [roof(-0.52, 0.42, 0.06), [-0.52, 0, 0.72], [-0.52, -0.3, 0.52]];
  for (const path of [hoop, front, stay, cross]) kit.out.trim.addBoth(tube(path, r, sides), look);
}

/** Les ouïes du capot, qui rendent l'air des radiateurs : rend le capot percé. */
export const bonnetVents = (kit: BodyKit, bonnet: Panel): Panel => {
  const hole = box2(1.5, 0.43, 0.13, 0.1, 0.025), knife: Field = (x, y) => hole(x, y);
  return grille(kit, kit.refine(bonnet, knife), knife, { depth: 0.05, lines: rowsOf(0.33, 0.53, 1.39, 1.61, 0.036), spot: (y, x) => kit.onTop(x, y), look: CARBON, bar: [0.014, 0.03], recess: 0.004 });
};

/** Tout ce qui se pose sur la coque finie. */
export function recordParts(kit: BodyKit): void {
  spats(kit);
  ground(kit);
  longTail(kit);
  parachute(kit);
  cage(kit);
}

/** La bosse du capot, au-dessus des deux turbos : sa hauteur selon x. */
export const bulge = (x: number): number => 0.042 * ramp(1.95, 1.45, x) * ramp(0.85, 1.05, x);
