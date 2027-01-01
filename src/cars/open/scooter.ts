// Le scooter : un tablier, un plancher plat, une coque arrondie sous une selle à deux places, et un bloc moteur qui tourne avec la roue arrière autour de son
// axe. Son pilote est assis droit, les pieds devant lui, en tenue de ville. Tout est placé d'après le montage que rend la bibliothèque.
import type { Lod } from '../body/kit.ts';
import { ball, coilGeo, smoothPath } from '../chassis/parts.ts';
import { Rig } from '../chassis/rig.ts';
import type { Chassis } from '../chassis/build.ts';
import { cylinder, ellipsoid, revolve, roundBox, tube } from '../kit/geo.ts';
import { GLOW, LOOK, Soup, type Look } from '../kit/soup.ts';
import { add, basis, chain, lerp3, norm, rotY, rotZ, scale, sub, translation, type V3 } from '../kit/vec.ts';
import type { PaintSpec } from '../materials.ts';
import type { CarPhysics } from '../physics.ts';
import { bikeBones, type BikeFrame } from './bike.ts';
import { buildRider } from './rider.ts';
import { TREAD, cut, disc, hull, onSection, patch, raised, roundTyre, sectionsAt, sheet, skin, spokes, strap, treads, type Section, type Surf } from './shape.ts';

/** L'angle de chasse (rad) et le déport de l'axe (m) : ceux de core/src/chassis.cpp (`motorcycleSpecOf`, le scooter). */
export const SCOOTER_RAKE = 0.4625;
export const SCOOTER_OFFSET = 0.018;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const CASE: Look = { color: 0x8b8f94, rough: 0.46, metal: 0.8 };
const LID: Look = { color: 0x24262a, rough: 0.5, metal: 0.3 };
const PLASTIC: Look = { color: 0x1a1b1e, rough: 0.62, metal: 0 };
const RIM: Look = { color: 0xa9adb3, rough: 0.34, metal: 0.9 };
const SEAT: Look = { color: 0x2a1d17, rough: 0.7, metal: 0 };
const PIPING: Look = { color: 0xcfc8ba, rough: 0.6, metal: 0 };
const PIPE: Look = { color: 0x6b5f55, rough: 0.42, metal: 0.95 };
const LINING: Look = { color: 0x0b0c0e, rough: 0.85, metal: 0, ao: 0.5 };

/** Le dessus du plancher (m). */
const DECK = 0.3;

export function scooterFrame(p: CarPhysics): BikeFrame {
  const front: V3 = [p.axleX[0], 0, p.wheelZ[0]], rear: V3 = [p.axleX[1], 0, p.wheelZ[1]];
  const axis: V3 = [-Math.sin(SCOOTER_RAKE), 0, Math.cos(SCOOTER_RAKE)], ahead: V3 = [Math.cos(SCOOTER_RAKE), 0, Math.sin(SCOOTER_RAKE)];
  const pivot = add(front, scale(ahead, -SCOOTER_OFFSET));
  // Le bloc entier tourne autour de son berceau, devant le carter.
  const arm: V3 = [rear[0] + 0.41, 0, rear[2] + 0.09];
  return {
    front, rear, pivot, axis, ahead, arm,
    perch: { hip: [-0.31, 0, 0.835], grip: [0.205, 0.255, 1.0], pivot, axis, peg: [0.175, 0.105, DECK], ground: [0.03, 0.31], torso: [1.36, 1.12], nod: [1.5, 1.3], knees: false },
  };
}

function buildWheel(soup: Soup, lod: Lod, at: V3, bone: number, radius: number, width: number, r: number, front: boolean): void {
  const o = { m: translation(at), bone }, w = 0.72 * (width / 2), n = cut(lod, 48, 12);
  soup.add(revolve(roundTyre(radius, width, r, cut(lod, 12, 5)), cut(lod, 60, 14), { crease: 2 }), TREAD.rubber, o);
  if (lod <= 1) {
    const { floor, edges } = treads(radius, width, { count: 11, steps: lod === 0 ? 10 : 6, segments: cut(lod, 60, 14), points: cut(lod, 12, 5), way: front ? 1 : -1 });
    soup.add(floor, TREAD.floor, o).add(edges, TREAD.edges, o);
  }
  // Une jante coulée à cinq branches, et son tambour.
  soup.add(revolve([[r + 0.005, -w - 0.003], [r + 0.007, -w + 0.005], [r - 0.012, -w + 0.01], [r - 0.016, 0], [r - 0.012, w - 0.01], [r + 0.007, w - 0.005], [r + 0.005, w + 0.003]], n, { crease: 0.6, flip: true }), RIM, o);
  soup.add(spokes(5, 0.045, r - 0.01, [0.014, 0.011], [0.017, 0.013], { steps: lod === 0 ? 3 : 1 }), RIM, o);
  soup.add(revolve([[0.012, -0.045], [0.058, -0.042], [0.062, -0.03], [0.062, 0.022], [0.05, 0.03], [0.02, 0.034], [0.012, 0.034]], cut(lod, 28, 8), { crease: 0.5 }), front ? { ...LOOK.iron, glow: GLOW.heat } : RIM, o);
}

export function buildScooter(p: CarPhysics, lod: Lod): { soups: Record<'paint' | 'accent' | 'trim' | 'glass' | 'lens' | 'rig' | 'blur', Soup>; chassis: Chassis } {
  const f = scooterFrame(p), rig = new Rig(), rs = rig.soup;
  const paint = new Soup(), accent = new Soup(), trim = new Soup(), glass = new Soup(), lens = new Soup(), blur = new Soup();
  const full = lod <= 1, near = lod <= 2;
  const { steer, lower, frontHub, arm, rearHub, steerOf } = bikeBones(rig, f, SCOOTER_RAKE);

  // ── Les roues ──
  buildWheel(rs, lod, f.front, frontHub, p.tyreRadius[0], p.tyreWidth[0], p.rimRadius[0], true);
  buildWheel(rs, lod, f.rear, rearHub, p.tyreRadius[1], p.tyreWidth[1], p.rimRadius[1], false);

  // ── La fourche, le garde-boue et le flasque du frein ──
  const n = cut(lod, 14, 6), onLeg = (t: number, y: number): V3 => add(add(f.front, scale(f.axis, t)), [0, y, 0]);
  for (const s of [1, -1]) {
    const y = 0.072 * s;
    rs.add(cylinder(onLeg(0.13, y), onLeg(0.35, y), 0.0165, n, 0.002), LOOK.chrome, { bone: steer });
    rs.add(cylinder(onLeg(-0.012, y), onLeg(0.2, y), 0.0215, n, 0.004), LOOK.darkAlloy, { bone: lower });
    rs.add(cylinder(onLeg(0.195, y), onLeg(0.212, y), 0.024, n, 0.003), LOOK.rubber, { bone: lower });
  }
  rs.add(cylinder(add(f.front, [0, -0.092, 0]), add(f.front, [0, 0.092, 0]), 0.0095, cut(lod, 10, 6), 0.002), LOOK.steel, { bone: lower });
  rs.add(disc(f.front[1] - 0.05, 0.01, 0.066, 0.006, cut(lod, 28, 8)), LOOK.darkAlloy, { bone: lower, m: translation([f.front[0], 0, f.front[2]]) });
  const yoke = basis(f.ahead, [0, 1, 0], f.axis, add(f.front, scale(f.axis, 0.335)));
  rs.add(roundBox(0.055, 0.19, 0.036, 0.012, lod === 0 ? 3 : 1), LOOK.darkSteel, { bone: steer, m: yoke });
  rs.add(cylinder(add(f.pivot, scale(f.axis, 0.33)), add(f.pivot, scale(f.axis, 0.86)), 0.019, n, 0.002), LOOK.darkSteel, { bone: steer });
  const fender: Surf = (u, v) => {
    const a = mix(-1.0, 0.86, u), y = mix(1, -1, v), flare = 1 - 0.34 * Math.abs(2 * u - 1) ** 5;
    const r = p.tyreRadius[0] + 0.02 - 0.05 * Math.abs(y) ** 3;
    return [f.front[0] + r * Math.sin(a), y * 0.056 * flare, f.front[2] + r * Math.cos(a)];
  };
  skin(rs, rs, fender, cut(lod, 22, 6), cut(lod, 10, 4), (q) => sub(q, f.front), PLASTIC, LINING, { bone: lower, t: 0.004 });

  // ── Le guidon : un carénage rond, un phare, un petit compteur, deux poignées ──
  const head: Section[] = [
    { x: 0.392, z: 0.955, w: 0.052, up: 0.052, down: 0.052, e: 2 }, { x: 0.38, z: 0.955, w: 0.074, up: 0.074, down: 0.074, e: 2 }, { x: 0.33, z: 0.957, w: 0.094, up: 0.082, down: 0.084, e: 2.1 },
    { x: 0.27, z: 0.962, w: 0.12, up: 0.074, down: 0.084, e: 2.3 }, { x: 0.21, z: 0.97, w: 0.128, up: 0.054, down: 0.07, e: 2.4 }, { x: 0.165, z: 0.975, w: 0.1, up: 0.03, down: 0.045, e: 2.4 }, { x: 0.155, z: 0.975, w: 0.06, up: 0.015, down: 0.02, e: 2.2 },
  ];
  rs.add(hull(head, cut(lod, 22, 7), cut(lod, 26, 9)), PLASTIC, { bone: steer });
  rs.add(revolve([[0.052, 0.0], [0.069, 0.0], [0.072, 0.008], [0.069, 0.018], [0.058, 0.02], [0.054, 0.014]], cut(lod, 32, 10), { crease: 0.7 }), LOOK.chrome, { bone: steer, m: chain(translation([0.383, 0, 0.955]), rotZ(-Math.PI / 2)) });
  const beam: Look = { color: 0xf4f6fb, rough: 0.15, metal: 0, glow: lod === 3 ? GLOW.farHead : GLOW.head };
  rs.add(ellipsoid(0.016, 0.055, 0.055, cut(lod, 20, 8), cut(lod, 12, 5)), beam, { bone: steer, m: translation([0.392, 0, 0.955]) });
  if (near) {
    const dash = chain(translation([0.222, 0, 1.024]), rotY(-1.1));
    rs.add(cylinder([-0.016, 0, 0], [0.008, 0, 0], 0.05, cut(lod, 28, 8), 0.004), LOOK.chrome, { bone: steer, m: chain(dash) });
    rs.add(cylinder([-0.0175, 0, 0], [-0.0155, 0, 0], 0.043, cut(lod, 28, 8)), { color: 0xcfe4ff, rough: 0.12, metal: 0, glow: GLOW.dash }, { bone: steer, m: dash });
  }
  const half = p.width / 2;
  for (const s of [1, -1]) {
    const g = f.perch.grip, grip: V3 = [g[0], s * g[1], g[2]], root: V3 = [0.222, s * 0.09, 0.988], d = norm(sub(grip, root)), at = (t: number): V3 => add(grip, scale(d, t));
    rs.add(cylinder(root, at(0.055), 0.0105, cut(lod, 10, 5)), LOOK.chrome, { bone: steer });
    rs.add(cylinder(at(-0.06), at(0.058), 0.0165, cut(lod, 14, 6), 0.003), LOOK.rubber, { bone: steer });
    if (!near) continue;
    rs.add(cylinder(at(0.056), at(0.066), 0.0185, cut(lod, 12, 6), 0.003), LOOK.satin, { bone: steer });
    if (full) {
      // Le bloc des commandes, le levier, le bocal ; le câble du frein plonge dans le tablier.
      rs.add(roundBox(0.036, 0.04, 0.042, 0.009, 1), LOOK.blackPlastic, { bone: steer, m: translation(at(-0.088)) });
      rs.add(tube(smoothPath([add(at(-0.092), [0.022, 0, 0]), add(at(-0.045), [0.062, 0, -0.006]), add(at(0.02), [0.068, 0, -0.01]), add(at(0.062), [0.06, 0, -0.012])], lod === 0 ? 4 : 2), (t) => 0.0062 - 0.0014 * t, cut(lod, 8, 4)), LOOK.satin, { bone: steer });
      rs.add(ball(add(at(0.064), [0.06, 0, -0.012]), 0.0075, lod), LOOK.satin, { bone: steer });
    }
    // Les rétroviseurs, ronds, au bout de leurs tiges.
    const glassAt: V3 = [0.212, s * (half - 0.05), 1.182];
    rs.add(tube(smoothPath([add(at(-0.088), [0.004, 0, 0.018]), [0.236, s * 0.196, 1.09], [0.222, s * (half - 0.085), 1.165], glassAt], lod === 0 ? 4 : 2), 0.0048, cut(lod, 8, 4)), LOOK.chrome, { bone: steer });
    rs.add(ellipsoid(0.017, 0.047, 0.047, cut(lod, 18, 7), cut(lod, 10, 5)), LOOK.blackPlastic, { bone: steer, m: translation(glassAt) });
    if (full) rs.add(cylinder(add(glassAt, [-0.0188, 0, 0]), add(glassAt, [-0.0125, 0, 0]), 0.0405, cut(lod, 22, 8), 0.001), LOOK.mirror, { bone: steer });
  }

  // ── Le tablier : une peau dehors, une autre côté genoux, jointes au bord ──
  // Du haut en bas : la hauteur, l'avancée au milieu, le recul du bord, la demi-largeur. Le nez couvre la colonne ; dessous, il laisse tourner la roue.
  const front = [[0.868, 0.31, 0.03, 0.115], [0.855, 0.345, 0.06, 0.158], [0.8, 0.392, 0.1, 0.198], [0.72, 0.432, 0.13, 0.215], [0.62, 0.466, 0.155, 0.214], [0.545, 0.478, 0.165, 0.205], [0.49, 0.45, 0.14, 0.196], [0.43, 0.392, 0.085, 0.188], [0.35, 0.355, 0.052, 0.18], [0.262, 0.345, 0.045, 0.172]] as const;
  const shield = (t: number): [number, number, number, number] => {
    // Une cubique qui passe par chaque ligne : rien n'y casse le reflet.
    const q = Math.max(0, Math.min(1, t)) * (front.length - 1), i = Math.min(Math.floor(q), front.length - 2), u = q - i;
    const at = (k: number, c: number): number => front[Math.max(0, Math.min(front.length - 1, k))][c];
    return [0, 1, 2, 3].map((c) => {
      const [a, b, d, e] = [at(i - 1, c), at(i, c), at(i + 1, c), at(i + 2, c)];
      return b + 0.5 * u * (d - a + u * (2 * a - 5 * b + 4 * d - e + u * (3 * (b - d) + e - a)));
    }) as [number, number, number, number];
  };
  const outer: Surf = (u, v) => {
    const [z, x, back, w] = shield(v), s = 1 - 2 * u;
    return [x - back * Math.abs(s) ** 2.3, w * s, z];
  };
  const inner: Surf = (u, v) => {
    const [z, x, back, w] = shield(v), s = 1 - 2 * u, edge = x - back, core = Math.min(edge - 0.012, f.pivot[0] - (z - f.pivot[2]) * Math.tan(SCOOTER_RAKE) - 0.045);
    return [mix(core, edge, Math.abs(s) ** 5), w * s, z];
  };
  const nv = cut(lod, 34, 9), nu = cut(lod, 26, 8), ahead: V3 = [1, 0, 0.1], behind: V3 = [-1, 0, 0.1];
  paint.add(sheet(patch(outer, 0, 1, 0, 0.72), nu, nv, ahead), LOOK.satin);
  trim.add(sheet(patch(outer, 0, 1, 0.72, 1), nu, cut(lod, 10, 4), ahead), PLASTIC);
  trim.add(sheet(inner, nu, nv, behind), PLASTIC);
  // Le joint du bord, et une bande de couleur en travers du nez.
  for (const u of [0, 1]) trim.add(tube(Array.from({ length: cut(lod, 26, 7) + 1 }, (_, k) => outer(u, k / cut(lod, 26, 7))), 0.0052, cut(lod, 8, 4)), LOOK.chrome);
  trim.add(tube(Array.from({ length: cut(lod, 16, 6) + 1 }, (_, k) => outer(k / cut(lod, 16, 6), 0)), 0.0052, cut(lod, 8, 4)), LOOK.chrome);
  if (near) {
    const chevron: Surf = (u, v) => {
      const s = Math.abs(1 - 2 * u);
      return outer(0.5 + (u - 0.5) * 0.94, 0.3 + 0.1 * v - 0.15 * s);
    };
    accent.add(sheet(raised(chevron, 0.0016, ahead), nu, 5, ahead), LOOK.satin);
    // La grille du nez, les clignotants encastrés, le crochet et la serrure côté genoux.
    for (const k of [0, 1, 2]) trim.add(sheet(raised((u, v) => outer(0.5 + (u - 0.5) * (0.24 - 0.035 * k), 0.545 + 0.036 * k + 0.018 * v), 0.0014, ahead), cut(lod, 8, 3), 2, ahead), LOOK.cavity);
    for (const s of [1, -1]) {
      const c = outer(0.5 - 0.36 * s, 0.4), m = chain(translation(c), rotZ(0.72 * s));
      trim.add(ellipsoid(0.015, 0.03, 0.021, cut(lod, 14, 6), cut(lod, 8, 4)), LOOK.chrome, { m });
      trim.add(ellipsoid(0.021, 0.024, 0.016, cut(lod, 14, 6), cut(lod, 8, 4)), { color: 0xd26a08, rough: 0.25, metal: 0, glow: GLOW.indicator }, { m });
    }
    const knee = inner(0.5, 0.42);
    trim.add(roundBox(0.014, 0.2, 0.15, 0.012, 1), LOOK.greyPlastic, { m: chain(translation([knee[0] - 0.003, 0, 0.63]), rotY(-0.2)) });
    if (full) {
      trim.add(tube(smoothPath([[knee[0] - 0.008, 0, 0.755], [knee[0] - 0.05, 0, 0.75], [knee[0] - 0.055, 0, 0.775]], 3), 0.0048, 8), LOOK.chrome);
      trim.add(cylinder([knee[0] - 0.012, 0.075, 0.78], [knee[0] - 0.028, 0.075, 0.782], 0.012, 14, 0.002), LOOK.satin);
    }
  }

  // ── Le plancher ──
  const around = cut(lod, 26, 10);
  accent.add(hull([{ x: 0.335, z: 0.25, w: 0.12, up: 0.02, down: 0.03, e: 3.5 }, { x: 0.31, z: 0.25, w: 0.176, up: 0.03, down: 0.045, e: 4 }, { x: 0.15, z: 0.25, w: 0.182, up: 0.032, down: 0.05, e: 5 }, { x: -0.02, z: 0.25, w: 0.18, up: 0.032, down: 0.05, e: 5 }, { x: -0.1, z: 0.255, w: 0.165, up: 0.03, down: 0.04, e: 4 }, { x: -0.13, z: 0.26, w: 0.1, up: 0.02, down: 0.02, e: 3 }], cut(lod, 16, 6), around), LOOK.satin);
  trim.add(roundBox(0.36, 0.336, 0.022, 0.009, 1), PLASTIC, { m: translation([0.145, 0, DECK - 0.013]) });
  if (full) for (let k = -4; k <= 4; k++) if (k !== 0) trim.add(roundBox(0.3, 0.013, 0.006, 0.0025, 1), LOOK.rubber, { m: translation([0.14, 0.034 * k, DECK - 0.0015]) });
  if (near) {
    // Le berceau, la béquille centrale repliée.
    for (const s of [1, -1]) {
      trim.add(tube(smoothPath([[0.33, s * 0.05, 0.3], [0.27, s * 0.085, 0.2], [0.05, s * 0.1, 0.185], [-0.1, s * 0.1, 0.225], [f.arm[0] + 0.02, s * 0.09, f.arm[2]]], lod === 0 ? 4 : 2), 0.013, cut(lod, 10, 4)), LOOK.darkSteel);
      trim.add(tube([[f.arm[0] + 0.05, s * 0.06, 0.2], [f.arm[0] - 0.14, s * 0.1, 0.135], [f.arm[0] - 0.18, s * 0.125, 0.128]], 0.0095, cut(lod, 8, 4)), LOOK.darkSteel);
    }
  }

  // ── La coque arrière, sous la selle ──
  const tail: Section[] = [
    { x: 0.012, z: 0.47, w: 0.09, up: 0.15, down: 0.17, e: 2.6 }, { x: -0.012, z: 0.475, w: 0.128, up: 0.185, down: 0.19, e: 2.9 }, { x: -0.08, z: 0.485, w: 0.156, up: 0.2, down: 0.195, e: 3 }, { x: -0.2, z: 0.51, w: 0.178, up: 0.19, down: 0.16, e: 2.8 },
    { x: -0.34, z: 0.56, w: 0.188, up: 0.155, down: 0.115, e: 2.5 }, { x: -0.5, z: 0.608, w: 0.18, up: 0.125, down: 0.1, e: 2.4 }, { x: -0.64, z: 0.645, w: 0.152, up: 0.098, down: 0.085, e: 2.3 }, { x: -0.75, z: 0.672, w: 0.108, up: 0.066, down: 0.058, e: 2.3 }, { x: -0.808, z: 0.688, w: 0.06, up: 0.034, down: 0.03, e: 2.2 },
  ];
  paint.add(hull(tail, cut(lod, 34, 9), cut(lod, 34, 11)), LOOK.satin);
  if (near) {
    // Sur chaque flanc, une aile en relief de l'autre couleur, et trois ouïes.
    const lines = sectionsAt(tail, 160);
    // Entre deux coupes voisines, jamais la plus proche : l'aile suivrait des marches.
    const slice = (t: number): Section => {
      const i = Math.min(Math.floor(t * 160), 159), f = t * 160 - i, a = lines[i], b = lines[i + 1];
      return { x: mix(a.x, b.x, f), z: mix(a.z, b.z, f), w: mix(a.w, b.w, f), up: mix(a.up, b.up, f), down: mix(a.down, b.down, f), e: mix(a.e ?? 2.4, b.e ?? 2.4, f) };
    };
    const side = (s: number): Surf => (u, v) => {
      const k = slice(mix(0.2, 0.86, u)), a = mix(0.42, -0.5, v) * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.12 + 0.88 * u)) ** 0.7);
      const q = onSection(k, a);
      return [q[0], s * q[1], q[2]];
    };
    for (const s of [1, -1]) {
      const out: V3 = [0, s, 0];
      accent.add(sheet(raised(side(s), 0.006, out), cut(lod, 44, 12), cut(lod, 18, 6), out), LOOK.satin);
      for (const k of [0, 1, 2]) trim.add(sheet(raised(patch(side(s), 0.1 + 0.045 * k, 0.122 + 0.045 * k, 0.28, 0.72), 0.0085, out), 3, cut(lod, 14, 5), out), LOOK.cavity);
    }
  }
  // La selle : une assise, un léger creux, et son passepoil.
  const seat: Section[] = [
    { x: 0.03, z: 0.69, w: 0.05, up: 0.014, down: 0.016, e: 2.4 }, { x: 0.012, z: 0.69, w: 0.098, up: 0.034, down: 0.026, e: 2.6 }, { x: -0.08, z: 0.695, w: 0.13, up: 0.05, down: 0.03, e: 2.8 }, { x: -0.24, z: 0.7, w: 0.156, up: 0.046, down: 0.032, e: 3 },
    { x: -0.4, z: 0.712, w: 0.158, up: 0.056, down: 0.032, e: 3 }, { x: -0.55, z: 0.73, w: 0.14, up: 0.062, down: 0.03, e: 2.8 }, { x: -0.64, z: 0.742, w: 0.108, up: 0.048, down: 0.026, e: 2.6 }, { x: -0.668, z: 0.744, w: 0.055, up: 0.02, down: 0.014, e: 2.4 },
  ];
  trim.add(hull(seat, cut(lod, 26, 7), cut(lod, 28, 9)), SEAT);
  if (full) {
    const ribs = sectionsAt(seat, 80);
    for (const s of [1, -1]) trim.add(tube(Array.from({ length: 33 }, (_, k) => {
      const q = onSection(ribs[4 + Math.round((k / 32) * 72)], 0.16);
      return [q[0], s * (q[1] + 0.001), q[2]] as V3;
    }), 0.0034, 6), PIPING);
    // Le cache-arrière chromé, où l'on se tient.
    trim.add(tube(smoothPath([[-0.42, 0.172, 0.695], [-0.6, 0.166, 0.735], [-0.735, 0.115, 0.785], [-0.775, 0, 0.797], [-0.735, -0.115, 0.785], [-0.6, -0.166, 0.735], [-0.42, -0.172, 0.695]], lod === 0 ? 6 : 3), 0.0085, cut(lod, 10, 5)), LOOK.chrome);
  }
  // Le feu, les clignotants, la plaque sur sa bavette.
  const red: Look = { color: 0xff1a10, rough: 0.3, metal: 0, glow: lod === 3 ? GLOW.farTail : GLOW.tail }, stop: Look = { ...red, glow: lod === 3 ? GLOW.farTail : GLOW.stop };
  trim.add(ellipsoid(0.02, 0.056, 0.03, cut(lod, 18, 7), cut(lod, 10, 5)), LOOK.chrome, { m: translation([-0.797, 0, 0.69]) });
  trim.add(ellipsoid(0.024, 0.048, 0.022, cut(lod, 18, 7), cut(lod, 10, 5)), red, { m: translation([-0.796, 0, 0.69]) });
  trim.add(ellipsoid(0.027, 0.02, 0.013, cut(lod, 14, 6), cut(lod, 8, 4)), stop, { m: translation([-0.795, 0, 0.69]) });
  if (near) {
    for (const s of [1, -1]) {
      trim.add(ellipsoid(0.02, 0.02, 0.015, cut(lod, 12, 6), cut(lod, 8, 4)), { color: 0xd26a08, rough: 0.25, metal: 0, glow: GLOW.indicator }, { m: translation([-0.757, s * 0.104, 0.672]) });
    }
    trim.add(strap([[-0.7, 0, 0.61], [-0.765, 0, 0.52], [-0.795, 0, 0.4]], 0.1, 0.008), PLASTIC);
    trim.add(roundBox(0.005, 0.14, 0.12, 0.0025, 1), { color: 0xdfe2e4, rough: 0.5, metal: 0 }, { m: chain(translation([-0.789, 0, 0.5]), rotY(0.22)) });
    // Le garde-boue arrière : il va avec la roue, porté par le bloc.
    const arch: Surf = (u, v) => {
      const a = mix(-1.05, 0.95, u), y = mix(1, -1, v), flare = 1 - 0.3 * Math.abs(2 * u - 1) ** 5, r = p.tyreRadius[1] + 0.024 - 0.045 * Math.abs(y) ** 3;
      return [f.rear[0] + r * Math.sin(a), 0.056 * flare * y, f.rear[2] + r * Math.cos(a)];
    };
    skin(rs, rs, arch, cut(lod, 20, 6), cut(lod, 10, 4), (q) => sub(q, f.rear), PLASTIC, LINING, { bone: arm, t: 0.004 });
  }

  // ── Le bloc : le carter de la transmission à gauche, jusqu'à la roue ; le cylindre, la soufflante et la chambre de détente à droite ──
  const casing = (dy: number, w: number, k: number): Section[] => [
    { x: -0.075, y: dy, z: 0.262, w: 0.5 * w, up: 0.03 * k, down: 0.03 * k, e: 2.6 }, { x: -0.095, y: dy, z: 0.262, w, up: 0.068 * k, down: 0.066 * k, e: 3 }, { x: -0.17, y: dy, z: 0.262, w, up: 0.092 * k, down: 0.09 * k, e: 3.4 },
    { x: -0.32, y: dy, z: 0.24, w, up: 0.076 * k, down: 0.068 * k, e: 3.4 }, { x: -0.48, y: dy, z: 0.212, w, up: 0.092 * k, down: 0.082 * k, e: 3.4 }, { x: -0.58, y: dy, z: 0.2, w, up: 0.076 * k, down: 0.072 * k, e: 3 }, { x: -0.625, y: dy, z: 0.198, w: 0.5 * w, up: 0.034 * k, down: 0.034 * k, e: 2.6 },
  ];
  rs.add(hull(casing(0.104, 0.036, 1), cut(lod, 26, 8), cut(lod, 24, 9)), CASE, { bone: arm });
  if (near) rs.add(hull(casing(0.141, 0.012, 0.86), cut(lod, 24, 7), cut(lod, 22, 8)), LID, { bone: arm });
  rs.add(roundBox(0.17, 0.19, 0.15, 0.035, lod === 0 ? 3 : 1), CASE, { bone: arm, m: translation([-0.185, -0.005, 0.272]) });
  rs.add(cylinder(add(f.rear, [0, -0.1, 0]), add(f.rear, [0, 0.1, 0]), 0.0095, 10), LOOK.steel, { bone: arm });
  if (near) {
    // La soufflante et sa grille.
    rs.add(cylinder([-0.185, -0.09, 0.268], [-0.185, -0.142, 0.268], 0.078, cut(lod, 30, 9), 0.012), PLASTIC, { bone: arm });
    if (lod === 0) for (let k = 0; k < 12; k++) {
      const a = (2 * Math.PI * k) / 12;
      rs.add(roundBox(0.034, 0.003, 0.0075, 0.0012, 1), LOOK.cavity, { bone: arm, m: chain(translation([-0.185, -0.1425, 0.268]), rotY(a), translation([0.042, 0, 0])) });
    }
    rs.add(roundBox(0.1, 0.115, 0.14, 0.02, 1), PLASTIC, { bone: arm, m: chain(translation([-0.125, -0.02, 0.36]), rotY(0.35)) });
    // Le boîtier du filtre à air, le kick, l'amortisseur.
    rs.add(roundBox(0.23, 0.066, 0.085, 0.022, lod === 0 ? 3 : 1), PLASTIC, { bone: arm, m: chain(translation([-0.36, 0.112, 0.352]), rotY(-0.08)) });
    if (full) {
      rs.add(tube(smoothPath([[-0.33, 0.152, 0.225], [-0.35, 0.168, 0.222], [-0.485, 0.172, 0.262], [-0.505, 0.172, 0.272]], 3), 0.0068, 8), LOOK.satin, { bone: arm });
      rs.add(cylinder([-0.505, 0.166, 0.272], [-0.505, 0.222, 0.272], 0.0095, 12, 0.002), LOOK.rubber, { bone: arm });
      for (const [x, z] of [[-0.105, 0.305], [-0.105, 0.215], [-0.24, 0.318], [-0.25, 0.185], [-0.4, 0.29], [-0.4, 0.16], [-0.56, 0.255], [-0.56, 0.143]]) rs.add(cylinder([x, 0.148, z], [x, 0.156, z], 0.0062, 6), LOOK.steel, { bone: arm });
    }
    const low: V3 = [-0.585, 0.1, 0.285], top: V3 = [-0.5, 0.1, 0.565];
    if (full) rs.add(coilGeo(low, top, 0.026, 0.0045, 8, lod), LOOK.satin, { bone: arm, bone2: 0, weight: (q) => (q[2] - low[2]) / (top[2] - low[2]) });
    rs.add(cylinder(low, lerp3(low, top, 0.55), 0.016, cut(lod, 12, 6), 0.002), LOOK.blackPlastic, { bone: arm });
    trim.add(cylinder(lerp3(low, top, 0.4), top, 0.0085, cut(lod, 10, 5)), LOOK.chrome);
  }
  // La chambre de détente : un tube qui grossit, un ventre, un cône, puis le petit silencieux, jusqu'à la bouche que place la bibliothèque.
  const mouth = p.outlets[0].at;
  const path = smoothPath([[-0.09, -0.035, 0.335], [-0.045, -0.07, 0.27], [-0.07, -0.108, 0.205], [-0.18, -0.142, 0.182], [-0.34, -0.158, 0.195], [-0.47, -0.17, 0.222], [-0.56, mouth[1] + 0.012, 0.25]], lod === 0 ? 6 : lod === 1 ? 4 : 2);
  const girth = [[0, 0.0135], [0.2, 0.015], [0.32, 0.019], [0.52, 0.042], [0.72, 0.043], [0.92, 0.017], [1, 0.011]] as const;
  const fat = (t: number): number => {
    const i = Math.max(1, girth.findIndex(([at]) => at >= t)), [a, ra] = girth[i - 1], [b, rb] = girth[i];
    return mix(ra, rb, (t - a) / (b - a));
  };
  rs.add(tube(path, fat, cut(lod, 18, 6), { crease: 0.9 }), PIPE, { bone: arm });
  const back = norm(sub(mouth, path[path.length - 1])), can = (t: number): V3 => add(mouth, scale(back, t));
  rs.add(tube([can(-0.215), can(-0.205), can(-0.19), can(-0.03), can(-0.014), can(-0.01)], (t) => [0.016, 0.028, 0.033, 0.033, 0.026, 0.014][Math.round(t * 5)], cut(lod, 20, 7), { crease: 0.6 }), LOOK.satin, { bone: arm });
  rs.add(cylinder(can(-0.03), can(0), p.outlets[0].radius + 0.0025, cut(lod, 12, 6), 0.001), LOOK.darkSteel, { bone: arm });
  rs.add(cylinder(can(-0.02), can(0.0006), p.outlets[0].radius, cut(lod, 12, 6)), LOOK.cavity, { bone: arm });

  // Un petit saute-vent fumé, devant le compteur.
  const screen: Surf = (u, v) => {
    const s = 1 - 2 * v, h = 0.13 * (1 - 0.3 * s * s) * u;
    return [0.335 - 0.62 * h - 0.05 * s * s, 0.105 * s * (1 - 0.18 * u), 1.03 - 0.024 * s * s + h];
  };
  if (near) glass.add(sheet(screen, cut(lod, 10, 4), cut(lod, 18, 6), [1, 0, 0.4]), { color: 0x14181b, rough: 0.05, metal: 0 });

  // ── Le flou des rayons ──
  if (near) for (const [i, at, bone] of [[0, f.front, lower], [2, f.rear, arm]] as const) for (const s of [1, -1]) {
    blur.add(revolve([[0.05, s * 0.018], [0.6 * p.rimRadius[0], s * 0.018], [p.rimRadius[0] - 0.012, s * 0.018]], 32, { crease: 1, flip: s < 0 }), { color: 0x55585c, rough: 0.4, metal: 0.8, glow: i }, { m: translation(at), bone });
  }

  buildRider(rig, lod, f.perch, {
    helmet: 0x2f5d50, stripe: 0xe7dfcc,
    town: { jacket: { color: 0x5a4632, rough: 0.8, metal: 0, ao: 0.95 }, trousers: { color: 0x22304a, rough: 0.88, metal: 0, ao: 0.95 }, shoes: { color: 0xd9d6cf, rough: 0.7, metal: 0 }, gloves: { color: 0x1b1511, rough: 0.65, metal: 0 } },
  }, steerOf);
  return { soups: { paint, accent, trim, glass, lens, rig: rs, blur }, chassis: { rig, knuckles: [lower, lower, arm, arm], hubs: [frontHub, frontHub, rearHub, rearHub], steeringWheel: steer, driver: 0 } };
}

export const SCOOTER_PAINTS: PaintSpec[] = [
  { name: 'menthe', color: 0x7fb8a4, metal: 0.05, flake: 0.15, accent: 0xeee6d4 },
  { name: 'crème', color: 0xe9dfc8, metal: 0.05, flake: 0.15, accent: 0x7c2f22 },
  { name: 'rouge', color: 0xa8201c, metal: 0.1, flake: 0.3, accent: 0xe9e4da },
  { name: 'bleu', color: 0x2c5d8f, metal: 0.2, flake: 0.4, accent: 0xe6e1d6 },
  { name: 'jaune', color: 0xe0a51d, metal: 0.05, flake: 0.2, accent: 0x1c1d20 },
  { name: 'noir', color: 0x111214, metal: 0.4, flake: 0.7, accent: 0x8a8d91 },
];
