// La moto : un cadre à deux longerons, un quatre-cylindres en travers qui reste à l'air, une fourche inversée, un bras oscillant, un demi-carénage, et son
// pilote. Tout est placé d'après le montage que rend la bibliothèque (empattement, roues, chasse, sortie d'échappement). Le modèle de la physique fait
// coulisser la roue le long de l'axe de la moto : ici la fourche glisse dans son axe et le bras tourne autour du sien, à la même hauteur de roue.
import type { Lod } from '../body/kit.ts';
import { ball, coilGeo, smoothPath } from '../chassis/parts.ts';
import { Rig } from '../chassis/rig.ts';
import type { Chassis } from '../chassis/build.ts';
import { cylinder, ellipsoid, revolve, roundBox, tube, type Geo } from '../kit/geo.ts';
import { GLOW, LOOK, Soup, type Look, type SoupOptions } from '../kit/soup.ts';
import { add, basis, chain, lerp3, mul, norm, rotY, rotZ, scale, sub, translation, type M4, type V3 } from '../kit/vec.ts';
import type { PaintSpec } from '../materials.ts';
import type { CarPhysics } from '../physics.ts';
import type { CarVisualState } from '../state.ts';
import { around, buildRider, type Perch } from './rider.ts';
import { TREAD, cut, disc, hull, patch, raised, roundTyre, sheet, skin, spokes, strap, treads, type Surf } from './shape.ts';

/** L'angle de chasse (rad) et le déport des tés (m) : ceux de core/src/motorcycle.cpp (`motorcycleSpecOf`). */
export const RAKE = 0.4189;
export const FORK_OFFSET = 0.03;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const FRAME: Look = { color: 0x8f9398, rough: 0.4, metal: 0.9 };
const CASE: Look = { color: 0x63676c, rough: 0.52, metal: 0.8 };
const HEAD: Look = { color: 0x7d8186, rough: 0.46, metal: 0.88 };
const COVER: Look = { color: 0x1c1d20, rough: 0.35, metal: 0.6 };
const GOLD: Look = { color: 0xb8892f, rough: 0.25, metal: 1 };
const TITANIUM: Look = { color: 0x9a948c, rough: 0.3, metal: 1 };
const BURNT: Look = { color: 0x7a6a5c, rough: 0.34, metal: 1 };
const RIM: Look = { color: 0x1b1c1f, rough: 0.32, metal: 0.7 };
const CARBON: Look = { color: 0x101114, rough: 0.28, metal: 0.25 };
const SEAT: Look = { color: 0x121214, rough: 0.78, metal: 0 };
const LINING: Look = { color: 0x08090a, rough: 0.85, metal: 0, ao: 0.5 };
const SPRING: Look = { color: 0xc23a2c, rough: 0.4, metal: 0.2 };

export interface BikeFrame {
  /** Les axes de roue au repos, l'axe de direction (un point, sa direction, l'avant qui lui est perpendiculaire), l'axe du bras. */
  front: V3;
  rear: V3;
  pivot: V3;
  axis: V3;
  ahead: V3;
  arm: V3;
  perch: Perch;
}
export function bikeFrame(p: CarPhysics): BikeFrame {
  const front: V3 = [p.axleX[0], 0, p.wheelZ[0]], rear: V3 = [p.axleX[1], 0, p.wheelZ[1]];
  const axis: V3 = [-Math.sin(RAKE), 0, Math.cos(RAKE)], ahead: V3 = [Math.cos(RAKE), 0, Math.sin(RAKE)];
  const pivot = add(front, scale(ahead, -FORK_OFFSET));
  const arm: V3 = [rear[0] + 0.58, 0, rear[2] + 0.086];
  const grip = add(add(add(front, scale(axis, 0.575)), scale(ahead, -0.012)), [-0.05, 0.27, -0.022]);
  return { front, rear, pivot, axis, ahead, arm, perch: { hip: [rear[0] + 0.3, 0, 0.925], grip, pivot, axis, peg: [rear[0] + 0.415, 0.25, 0.385], ground: [rear[0] + 0.5, 0.36] } };
}

/** L'angle dont le bras oscillant tourne pour que l'axe de la roue monte de `rise` (m). */
export function armTurn(arm: V3, axle: V3, rise: number): number {
  const dx = axle[0] - arm[0], dz = axle[2] - arm[2], l = Math.hypot(dx, dz);
  const from = Math.asin(dz / l), to = Math.asin(Math.max(-1, Math.min(1, (dz + rise) / l)));
  return to - from;
}

function buildWheel(soup: Soup, lod: Lod, at: V3, bone: number, o: { radius: number; width: number; rim: number; front: boolean }): void {
  const m = translation(at), s: SoupOptions = { m, bone };
  soup.add(revolve(roundTyre(o.radius, o.width, o.rim, cut(lod, 14, 5)), cut(lod, 72, 14), { crease: 2 }), TREAD.rubber, s);
  if (lod <= 1) {
    const { floor, edges } = treads(o.radius, o.width, { count: 9, steps: lod === 0 ? 14 : 8, segments: cut(lod, 72, 14), points: cut(lod, 14, 5), way: o.front ? 1 : -1 });
    soup.add(floor, TREAD.floor, s).add(edges, TREAD.edges, s);
  }
  const r = o.rim, w = 0.72 * (o.width / 2), n = cut(lod, 56, 12);
  soup.add(revolve([[r + 0.006, -w - 0.003], [r + 0.007, -w + 0.006], [r - 0.012, -w + 0.012], [r - 0.02, -0.4 * w], [r - 0.02, 0.4 * w], [r - 0.012, w - 0.012], [r + 0.007, w - 0.006], [r + 0.006, w + 0.003]], n, { crease: 0.6, flip: true }), RIM, s);
  soup.add(revolve([[r + 0.005, -w - 0.003], [r + 0.013, -w + 0.002]], n, { crease: 1 }), RIM, s);
  soup.add(revolve([[r + 0.013, w - 0.002], [r + 0.005, w + 0.003]], n, { crease: 1 }), RIM, s);
  soup.add(spokes(o.front ? 5 : 5, 0.03, r - 0.012, [0.022, 0.014], [0.021, 0.0125], { fork: 0.16, steps: lod === 0 ? 5 : lod === 3 ? 1 : 2 }), RIM, s);
  soup.add(revolve([[0.018, -0.062], [0.034, -0.058], [0.036, -0.02], [0.046, 0], [0.036, 0.02], [0.034, 0.058], [0.018, 0.062]], cut(lod, 24, 8), { crease: 0.5 }), RIM, s);
  const d = cut(lod, 48, 12), iron: Look = { ...LOOK.iron, glow: GLOW.heat };
  if (o.front) for (const y of [1, -1]) {
    soup.add(disc(y * 0.08, 0.112, 0.162, 0.005, d), iron, s);
    // De loin, ni le bol d'un disque, ni l'amortisseur de la couronne ne se voient.
    if (lod <= 2) soup.add(disc(y * 0.078, 0.034, 0.116, 0.004, cut(lod, 24, 8)), COVER, s);
    if (lod === 0) for (let k = 0; k < 10; k++) soup.add(cylinder([0.114 * Math.sin(0.628 * k), y * 0.075, 0.114 * Math.cos(0.628 * k)], [0.114 * Math.sin(0.628 * k), y * 0.0855, 0.114 * Math.cos(0.628 * k)], 0.0075, 8), GOLD, s);
  } else {
    soup.add(disc(-0.105, 0.07, 0.11, 0.005, d), iron, s);
    if (lod <= 2) soup.add(disc(-0.102, 0.03, 0.074, 0.005, cut(lod, 24, 8)), COVER, s);
    // La couronne et ses dents.
    const teeth = lod === 0 ? 43 : 0;
    soup.add(disc(0.112, 0.062, 0.096, 0.006, cut(lod, 43, 9)), LOOK.darkAlloy, s);
    if (lod <= 2) soup.add(disc(0.106, 0.03, 0.066, 0.02, cut(lod, 24, 8)), COVER, s);
    for (let k = 0; k < teeth; k++) {
      const a = (2 * Math.PI * k) / teeth;
      soup.add(roundBox(0.007, 0.005, 0.013, 0.0015, 1), LOOK.darkAlloy, { bone, m: chain(m, rotY(a), translation([0, 0.112, 0.099])) });
    }
  }
}

/** Un étrier : un bloc en deux moitiés à cheval sur son disque, à l'angle `at` (depuis le haut, vers l'avant). */
function caliper(soup: Soup, lod: Lod, axle: V3, y: number, r: number, at: number, size: V3, o: SoupOptions): void {
  const m = chain(translation(axle), rotY(at), translation([0, y, r]));
  soup.add(roundBox(size[0], size[1], size[2], 0.012, lod === 0 ? 3 : 1), GOLD, { ...o, m });
  if (lod === 0) for (const k of [-1, 1]) for (const s of [-1, 1]) soup.add(cylinder([k * size[0] * 0.24, s * size[1] * 0.5 - s * 0.004, -0.004], [k * size[0] * 0.24, s * (size[1] * 0.5 + 0.003), -0.004], 0.0135, 14, 0.002), COVER, { ...o, m });
}

/** Les os d'un deux-roues : le guidon et sa fourche, ce qui coulisse, les roues, et le bras qui tourne autour de son axe. */
export function bikeBones(rig: Rig, f: BikeFrame, rake: number): { steer: number; lower: number; frontHub: number; arm: number; rearHub: number; steerOf: (s: CarVisualState) => number } {
  const steerOf = (s: CarVisualState): number => s.wheels[0].steer;
  const turn = (d: number): M4 => {
    const x = around([1, 0, 0], [0, 0, 0], f.axis, d), y = around([0, 1, 0], [0, 0, 0], f.axis, d), z = around([0, 0, 1], [0, 0, 0], f.axis, d);
    return chain(translation(f.pivot), basis(x, y, z, [0, 0, 0]), translation(scale(f.pivot, -1)));
  };
  const steer = rig.bone('fourche', [0.35, 0, 0.1], (s, out) => {
    out.set(turn(steerOf(s)));
  });
  const slide = (s: CarVisualState): V3 => scale(f.axis, s.wheels[0].travel / Math.cos(rake));
  const lower = rig.bone('fourreaux', [0.35, 0, -0.15], (s, out) => {
    mul(turn(steerOf(s)), translation(slide(s)), out);
  });
  const frontHub = rig.bone('roue AV', [0.55, 0, -0.15], (s, out) => {
    mul(chain(turn(steerOf(s)), translation(add(slide(s), f.front)), rotY(s.wheels[0].spin)), translation(scale(f.front, -1)), out);
  });
  const swing = (s: CarVisualState): M4 => chain(translation(f.arm), rotY(armTurn(f.arm, f.rear, s.wheels[2].travel)), translation(scale(f.arm, -1)));
  const arm = rig.bone('bras oscillant', [-0.3, 0, -0.05], (s, out) => {
    out.set(swing(s));
  });
  const rearHub = rig.bone('roue AR', [-0.6, 0, -0.05], (s, out) => {
    mul(chain(swing(s), translation(f.rear), rotY(s.wheels[2].spin)), translation(scale(f.rear, -1)), out);
  });
  return { steer, lower, frontHub, arm, rearHub, steerOf };
}

export function buildBike(p: CarPhysics, lod: Lod): { soups: Record<'paint' | 'accent' | 'trim' | 'glass' | 'lens' | 'rig' | 'blur', Soup>; chassis: Chassis } {
  const f = bikeFrame(p), rig = new Rig(), rs = rig.soup;
  const paint = new Soup(), accent = new Soup(), trim = new Soup(), glass = new Soup(), lens = new Soup(), blur = new Soup();
  const full = lod <= 1;
  const { steer, lower, frontHub, arm, rearHub, steerOf } = bikeBones(rig, f, RAKE);

  // ── Les roues ──
  buildWheel(rs, lod, f.front, frontHub, { radius: p.tyreRadius[0], width: p.tyreWidth[0], rim: p.rimRadius[0], front: true });
  buildWheel(rs, lod, f.rear, rearHub, { radius: p.tyreRadius[1], width: p.tyreWidth[1], rim: p.rimRadius[1], front: false });

  // ── La fourche inversée ──
  const n = cut(lod, 18, 6), legY = 0.108;
  const onLeg = (t: number, y: number): V3 => add(add(f.front, scale(f.axis, t)), [0, y, 0]);
  for (const s of [1, -1]) {
    const y = s * legY;
    rs.add(cylinder(onLeg(0.2, y), onLeg(0.64, y), 0.0265, n, 0.002), GOLD, { bone: steer });
    rs.add(cylinder(onLeg(0.19, y), onLeg(0.225, y), 0.03, n, 0.003), COVER, { bone: steer });
    rs.add(cylinder(onLeg(0.03, y), onLeg(0.34, y), 0.0215, n), LOOK.chrome, { bone: lower });
    // Le pied, qui serre l'axe et porte l'étrier.
    rs.add(strap([onLeg(-0.028, y), onLeg(0.02, y), onLeg(0.075, y)], 0.05, (t) => 0.056 - 0.006 * t), COVER, { bone: lower });
    rs.add(cylinder(onLeg(0.632, y), onLeg(0.648, y), 0.023, n, 0.003), SPRING, { bone: steer });
    if (lod <= 2) caliper(rs, lod, f.front, s * 0.082, 0.148, -1.18, [0.115, 0.066, 0.05], { bone: lower });
    if (full) rs.add(strap([add(onLeg(0.03, y), scale(f.ahead, -0.02)), add(f.front, [0.148 * Math.sin(-1.18) + 0.01, s * 0.1, 0.148 * Math.cos(-1.18)])], 0.02, 0.05), COVER, { bone: lower });
    // Le demi-guidon, sa poignée, son levier.
    const g = f.perch.grip, gl: V3 = [g[0], s * g[1], g[2]], root = add(add(f.front, scale(f.axis, 0.585)), [0.012, y + s * 0.02, 0]);
    const d = norm(sub(gl, root)), at = (t: number): V3 => add(gl, scale(d, t));
    rs.add(cylinder(root, at(0.075), 0.011, cut(lod, 12, 5)), LOOK.darkAlloy, { bone: steer });
    rs.add(cylinder(at(-0.062), at(0.068), 0.0165, cut(lod, 14, 6), 0.002), LOOK.rubber, { bone: steer });
    if (lod <= 2) rs.add(cylinder(at(0.068), at(0.094), 0.017, cut(lod, 12, 6), 0.004), LOOK.satin, { bone: steer });
    if (full) {
      rs.add(roundBox(0.05, 0.045, 0.05, 0.01, 1), LOOK.blackPlastic, { m: translation(at(-0.095)), bone: steer });
      rs.add(tube(smoothPath([add(at(-0.1), [0.03, 0, 0]), add(at(-0.05), [0.075, 0, -0.008]), add(at(0.02), [0.082, 0, -0.012]), add(at(0.07), [0.074, 0, -0.014])], lod === 0 ? 4 : 2), (t) => 0.0068 - 0.002 * t, cut(lod, 8, 4)), LOOK.darkAlloy, { bone: steer });
      rs.add(cylinder(add(at(-0.12), [0.045, 0, 0.02]), add(at(-0.12), [0.045, 0, 0.058]), 0.018, cut(lod, 12, 6), 0.003), s < 0 ? { color: 0x3c2f1c, rough: 0.25, metal: 0.1 } : COVER, { bone: steer });
    }
  }
  rs.add(cylinder(add(f.front, [0, -0.135, 0]), add(f.front, [0, 0.135, 0]), 0.013, cut(lod, 12, 6), 0.003), LOOK.steel, { bone: lower });
  // Les deux tés.
  for (const [t, h] of [[0.425, 0.038], [0.612, 0.024]] as const) {
    const c = add(f.front, scale(f.axis, t));
    const m = basis(f.ahead, [0, 1, 0], f.axis, c);
    rs.add(roundBox(0.07, 0.29, h, 0.012, lod === 0 ? 3 : 1), COVER, { bone: steer, m: chain(m, translation([-0.012, 0, 0])) });
  }
  rs.add(cylinder(add(f.pivot, scale(f.axis, 0.4)), add(f.pivot, scale(f.axis, 0.64)), 0.024, n, 0.003), LOOK.darkAlloy, { bone: steer });
  // Le garde-boue suit la roue.
  const fender: Surf = (u, v) => {
    const a = mix(-0.98, 0.66, u), y = mix(1, -1, v), flare = 1 - 0.3 * (2 * u - 1) ** 4;
    const r = p.tyreRadius[0] + 0.013 - 0.044 * Math.abs(y) ** 2.6;
    return [f.front[0] + r * Math.sin(a), y * 0.074 * flare, f.front[2] + r * Math.cos(a)];
  };
  const up = (q: V3): V3 => sub(q, f.front);
  skin(rs, rs, fender, cut(lod, 22, 5), cut(lod, 10, 4), up, CARBON, LINING, { bone: lower, t: 0.004 });
  if (full) for (const s of [1, -1]) rs.add(strap([onLeg(0.05, s * 0.09), [f.front[0] - 0.02, s * 0.07, f.front[2] + 0.27]], 0.006, 0.05), CARBON, { bone: lower });

  // ── Le bras oscillant, la chaîne, l'amortisseur ──
  for (const s of [1, -1]) {
    const y = s * 0.143;
    rs.add(strap([add(f.arm, [0, y * 0.93, 0]), lerp3(add(f.arm, [0, y, 0.012]), add(f.rear, [0, y, 0.01]), 0.3), lerp3(add(f.arm, [0, y, 0.014]), add(f.rear, [0, y, 0.012]), 0.7), add(f.rear, [0, y, 0]), add(f.rear, [-0.05, y, 0])], 0.03, (t) => 0.082 - 0.03 * t), FRAME, { bone: arm });
    rs.add(cylinder(add(f.rear, [0, s * 0.125, 0]), add(f.rear, [0, s * 0.17, 0]), 0.021, cut(lod, 14, 6), 0.004), COVER, { bone: arm });
  }
  rs.add(roundBox(0.09, 0.27, 0.07, 0.02, 1), FRAME, { bone: arm, m: translation(add(f.arm, [-0.1, 0, 0])) });
  rs.add(cylinder(add(f.rear, [0, -0.17, 0]), add(f.rear, [0, 0.17, 0]), 0.012, 10), LOOK.steel, { bone: arm });
  if (lod <= 2) caliper(rs, lod, f.rear, -0.105, 0.096, 0.9, [0.075, 0.05, 0.036], { bone: arm });
  // Le pignon de sortie, caché sous son carter ; la chaîne passe de l'un à l'autre.
  const sprocket: V3 = add(f.arm, [0.085, 0.112, 0.012]), crown = add(f.rear, [0, 0.112, 0]);
  const chainLook: Look = { color: 0x4c4a45, rough: 0.55, metal: 0.8 };
  for (const [k, r0, r1] of [[1, 0.036, 0.1], [-1, 0.036, 0.1]] as const) rs.add(strap([add(sprocket, [0, 0, k * r0]), add(crown, [0.02, 0, k * r1]), add(crown, [-0.02, 0, k * (r1 - 0.001)])], 0.013, 0.012), chainLook, { bone: arm });
  if (lod <= 2) {
    const links = cut(lod, 18, 6);
    const wrap = Array.from({ length: links + 1 }, (_, k): V3 => {
      const a = -0.18 - (Math.PI - 0.36) * (k / links);
      return add(crown, [0.1 * Math.sin(a), 0, 0.1 * Math.cos(a)]);
    });
    rs.add(strap(wrap, 0.013, 0.012), chainLook, { bone: arm });
    const hugger: Surf = (u, v) => {
      const a = mix(0.05, 1.2, u), y = mix(1, -1, v) * (0.72 + 0.28 * Math.min(1, u * 2.2)), r = p.tyreRadius[1] + 0.015 - 0.05 * Math.abs(y) ** 2.4;
      return [f.rear[0] + r * Math.sin(a), y * 0.108, f.rear[2] + r * Math.cos(a)];
    };
    skin(rs, rs, hugger, cut(lod, 14, 4), cut(lod, 8, 4), (q) => sub(q, f.rear), CARBON, LINING, { bone: arm, t: 0.004 });
  }
  if (full) {
    const a: V3 = add(f.arm, [-0.115, 0, 0.03]), b: V3 = add(f.arm, [-0.07, 0, 0.27]);
    rs.add(coilGeo(a, b, 0.034, 0.0055, 7, lod), SPRING, { bone: arm, bone2: 0, weight: (q) => (q[2] - a[2]) / (b[2] - a[2]) });
    rs.add(cylinder(a, lerp3(a, b, 0.6), 0.021, n, 0.003), COVER, { bone: arm });
    rs.add(cylinder(lerp3(a, b, 0.35), b, 0.011, 10), LOOK.chrome);
  }

  // ── Le moteur : un quatre-cylindres en travers, incliné vers l'avant ──
  const e: V3 = [0.09, 0, 0], tilt = 0.44, slant: V3 = [Math.sin(tilt), 0, Math.cos(tilt)], face: V3 = [Math.cos(tilt), 0, -Math.sin(tilt)];
  const deck: V3 = [e[0] + 0.01, 0, 0.475];
  const barrel = basis(face, [0, 1, 0], slant, deck);
  const block = (size: V3, along: number, look: Look, r = 0.012, fwd = 0): void => {
    trim.add(roundBox(size[0], size[1], size[2], r, lod === 0 ? 2 : 1), look, { m: chain(barrel, translation([fwd, 0, along])) });
  };
  trim.add(roundBox(0.34, 0.33, 0.2, 0.05, lod === 0 ? 4 : 1), CASE, { m: translation([-0.005, 0, 0.405]) });
  trim.add(roundBox(0.19, 0.25, 0.1, 0.03, lod === 0 ? 3 : 1), CASE, { m: translation([0.075, 0, 0.285]) });
  block([0.15, 0.345, 0.11], 0.04, CASE);
  block([0.165, 0.36, 0.085], 0.135, HEAD);
  block([0.15, 0.352, 0.042], 0.196, COVER, 0.018);
  if (lod === 0) {
    // Les lignes de joint, les ailettes du bloc, les vis du couvre-culasse, les puits de bougie.
    for (const z of [0.0, 0.014, 0.028, 0.042, 0.056]) block([0.156, 0.351, 0.0045], z, HEAD, 0.002);
    block([0.171, 0.366, 0.005], 0.0925, LOOK.satin, 0.002);
    block([0.169, 0.364, 0.005], 0.178, LOOK.satin, 0.002);
    for (let k = 0; k < 4; k++) trim.add(cylinder([0, 0, 0.212], [0, 0, 0.232], 0.016, 14, 0.003), LOOK.blackPlastic, { m: chain(barrel, translation([0, 0.127 - 0.0845 * k, 0])) });
  }
  // Les corps de papillon et la boîte à air, entre la culasse et le réservoir.
  if (lod <= 2) {
    for (let k = 0; k < 4; k++) trim.add(cylinder([0.09, 0.127 - 0.0845 * k, 0.66], [-0.01, 0.127 - 0.0845 * k, 0.7], 0.026, cut(lod, 14, 6), 0.003), COVER);
    trim.add(roundBox(0.24, 0.3, 0.09, 0.03, 1), LOOK.blackPlastic, { m: translation([0.0, 0, 0.735]) });
    trim.add(roundBox(0.14, 0.24, 0.16, 0.035, 1), LOOK.blackPlastic, { m: translation([-0.13, 0, 0.6]) });
  }
  // Les carters : l'embrayage à droite, l'alternateur et le pignon à gauche.
  const lid = (x: number, s: number, z: number, r: number, out: number, look: Look): void => {
    trim.add(cylinder([x, s * 0.155, z], [x, s * (0.165 + out), z], r, cut(lod, 30, 8), 0.012), look);
    if (lod === 0) {
      trim.add(cylinder([x, s * (0.165 + out), z], [x, s * (0.169 + out), z], r * 0.62, 28, 0.003), LOOK.darkAlloy);
      for (let k = 0; k < 7; k++) trim.add(cylinder([x + 0.89 * r * Math.sin(0.9 * k), s * (0.16 + out), z + 0.89 * r * Math.cos(0.9 * k)], [x + 0.89 * r * Math.sin(0.9 * k), s * (0.168 + out), z + 0.89 * r * Math.cos(0.9 * k)], 0.006, 6), LOOK.steel);
    }
  };
  lid(-0.075, -1, 0.415, 0.088, 0.03, COVER);
  lid(0.085, -1, 0.385, 0.045, 0.014, CASE);
  lid(0.085, 1, 0.385, 0.066, 0.026, COVER);
  lid(-0.055, 1, f.arm[2] + 0.012, 0.055, -0.012, CASE);

  // ── L'échappement : quatre tubes, un collecteur, un silencieux jusqu'à la bouche que place la bibliothèque ──
  const mouth = p.outlets[0], end: V3 = mouth.at, joint: V3 = [-0.12, -0.075, 0.195];
  for (let k = 0; k < 4; k++) {
    const y = 0.127 - 0.0845 * k, from = add(add(deck, scale(slant, 0.13)), scale(face, 0.082));
    const path: V3[] = [[from[0], y, from[2]], [from[0] + 0.05, y, from[2] - 0.024], [0.322, y * 0.97, 0.47], [0.31, y * 0.86, 0.35], [0.255, y * 0.66 - 0.01, 0.235], [0.15, y * 0.42 - 0.03, 0.193], [joint[0], joint[1] + y * 0.14, joint[2]]];
    rsPipe(trim, path, 0.0195, lod, k % 2 ? BURNT : TITANIUM);
  }
  const back = norm(sub(end, [-0.345, -0.165, 0.3]));
  rsPipe(trim, [add(joint, [0.03, 0, 0]), joint, [-0.23, -0.115, 0.213], [-0.345, -0.165, 0.3]], 0.029, lod, TITANIUM);
  const can = (t: number): V3 => add(end, scale(back, t));
  trim.add(tube([can(-0.44), can(-0.4), can(-0.34), can(-0.06), can(-0.012), can(-0.006)], (t) => [0.03, 0.042, 0.055, 0.056, 0.05, 0.046][Math.round(t * 5)], cut(lod, 26, 8), { crease: 0.5 }), TITANIUM);
  trim.add(tube([can(-0.075), can(-0.012)], 0.0575, cut(lod, 26, 8), { crease: 0.5 }), CARBON);
  trim.add(cylinder(can(-0.03), can(0), mouth.radius + 0.004, cut(lod, 18, 6), 0.002), LOOK.darkSteel);
  trim.add(cylinder(can(-0.02), can(0.0008), mouth.radius, cut(lod, 18, 6)), LOOK.cavity);

  // ── Le radiateur ──
  if (lod <= 2) {
    const m = chain(translation([0.388, 0, 0.565]), rotY(-0.2));
    trim.add(roundBox(0.026, 0.33, 0.25, 0.006, 1), { color: 0x14161a, rough: 0.75, metal: 0.4 }, { m });
    if (lod === 0) for (let k = 0; k < 17; k++) trim.add(roundBox(0.004, 0.31, 0.003, 0.001, 1), LOOK.darkSteel, { m: chain(m, translation([0.014, 0, -0.112 + 0.014 * k])) });
    for (const s of [1, -1]) trim.add(roundBox(0.036, 0.022, 0.26, 0.008, 1), LOOK.darkAlloy, { m: chain(m, translation([0, s * 0.17, 0])) });
  }

  // ── Le cadre : deux longerons, de la colonne à l'axe du bras, et les platines ──
  const head = (t: number): V3 => add(f.pivot, scale(f.axis, t));
  trim.add(cylinder(head(0.44), head(0.595), 0.041, cut(lod, 22, 8), 0.004), FRAME);
  for (const s of [1, -1]) {
    const path = smoothPath([add(head(0.52), [0.0, s * 0.03, 0]), [0.36, s * 0.135, 0.765], [0.21, s * 0.198, 0.735], [0.05, s * 0.206, 0.675], [-0.06, s * 0.186, 0.575], [f.arm[0] + 0.01, s * 0.168, f.arm[2] + 0.07], [f.arm[0] - 0.005, s * 0.165, f.arm[2] - 0.05], [f.arm[0] + 0.01, s * 0.15, f.arm[2] - 0.12]], lod === 0 ? 5 : lod === 1 ? 2 : 1);
    trim.add(strap(path, (t) => 0.028 + 0.012 * Math.sin(Math.PI * Math.min(t * 1.3, 1)), (t) => 0.115 - 0.028 * t), FRAME);
    trim.add(cylinder([f.arm[0], s * 0.15, f.arm[2]], [f.arm[0], s * 0.194, f.arm[2]], 0.026, cut(lod, 18, 6), 0.005), COVER);
    // La boucle arrière, qui tient la selle.
    trim.add(tube(smoothPath([[-0.06, s * 0.15, 0.6], [-0.28, s * 0.105, 0.735], [-0.56, s * 0.07, 0.82], [-0.74, s * 0.05, 0.875]], lod === 0 ? 4 : 1), 0.013, cut(lod, 10, 4)), COVER);
    if (full) trim.add(tube([[f.arm[0] - 0.02, s * 0.16, f.arm[2] + 0.06], [-0.5, s * 0.075, 0.8]], 0.011, cut(lod, 10, 4)), COVER);
    // Le repose-pied, sa platine, le talon et le sélecteur (à gauche) ou le frein (à droite).
    const peg = f.perch.peg, k: V3 = [peg[0], s * peg[1], peg[2]];
    trim.add(strap([[f.arm[0] - 0.01, s * 0.176, f.arm[2] + 0.03], [peg[0] + 0.05, s * 0.18, peg[2] + 0.05], [peg[0], s * 0.176, peg[2]]], 0.011, 0.042), COVER);
    trim.add(cylinder([k[0], s * 0.178, k[2]], [k[0], s * 0.288, k[2]], 0.0115, cut(lod, 12, 5), 0.002), LOOK.darkAlloy);
    if (full) {
      trim.add(strap([[peg[0] - 0.01, s * 0.182, peg[2] + 0.02], [peg[0] - 0.05, s * 0.184, peg[2] + 0.09], [peg[0] - 0.09, s * 0.184, peg[2] + 0.13]], 0.004, 0.075), CARBON);
      trim.add(tube([[k[0], s * 0.196, k[2] - 0.012], [k[0] + 0.13, s * 0.205, k[2] + 0.012], [k[0] + 0.135, s * 0.25, k[2] + 0.014]], 0.006, 8), LOOK.darkAlloy);
    }
  }

  // ── Le réservoir, la selle, la coque ──
  const around_ = cut(lod, 30, 10);
  paint.add(hull([{ x: 0.325, z: 0.83, w: 0.05, up: 0.02, down: 0.05, e: 2.2 }, { x: 0.3, z: 0.83, w: 0.128, up: 0.062, down: 0.09, e: 2.6 }, { x: 0.22, z: 0.83, w: 0.172, up: 0.108, down: 0.11, e: 2.7 }, { x: 0.1, z: 0.825, w: 0.178, up: 0.12, down: 0.115, e: 2.6 }, { x: -0.02, z: 0.81, w: 0.146, up: 0.108, down: 0.11, e: 2.4 }, { x: -0.11, z: 0.795, w: 0.104, up: 0.078, down: 0.1, e: 2.4 }, { x: -0.165, z: 0.785, w: 0.088, up: 0.052, down: 0.09, e: 2.4 }, { x: -0.18, z: 0.78, w: 0.05, up: 0.02, down: 0.05, e: 2.2 }], cut(lod, 32, 9), around_), LOOK.satin);
  trim.add(hull([{ x: -0.13, z: 0.79, w: 0.07, up: 0.036, down: 0.03, e: 2.6 }, { x: -0.18, z: 0.79, w: 0.092, up: 0.034, down: 0.03, e: 2.8 }, { x: -0.3, z: 0.785, w: 0.128, up: 0.034, down: 0.03, e: 3 }, { x: -0.44, z: 0.79, w: 0.142, up: 0.038, down: 0.035, e: 3 }, { x: -0.535, z: 0.815, w: 0.128, up: 0.058, down: 0.05, e: 2.8 }, { x: -0.56, z: 0.825, w: 0.09, up: 0.04, down: 0.04, e: 2.4 }], cut(lod, 18, 6), cut(lod, 22, 8)), SEAT);
  const tail = [{ x: -0.24, z: 0.735, w: 0.07, up: 0.018, down: 0.03, e: 2.4 }, { x: -0.3, z: 0.735, w: 0.112, up: 0.024, down: 0.04, e: 2.6 }, { x: -0.46, z: 0.765, w: 0.142, up: 0.034, down: 0.05, e: 2.6 }, { x: -0.555, z: 0.82, w: 0.134, up: 0.082, down: 0.075, e: 2.4 }, { x: -0.68, z: 0.88, w: 0.108, up: 0.07, down: 0.062, e: 2.3 }, { x: -0.82, z: 0.93, w: 0.072, up: 0.042, down: 0.036, e: 2.4 }, { x: -0.9, z: 0.955, w: 0.046, up: 0.022, down: 0.02, e: 2.8 }];
  paint.add(hull(tail, cut(lod, 26, 7), cut(lod, 24, 8)), LOOK.satin);
  accent.add(hull([{ x: -0.57, z: 0.86, w: 0.05, up: 0.045, down: 0.02 }, { x: -0.6, z: 0.88, w: 0.078, up: 0.066, down: 0.02 }, { x: -0.7, z: 0.918, w: 0.062, up: 0.048, down: 0.02 }, { x: -0.8, z: 0.945, w: 0.034, up: 0.03, down: 0.02 }, { x: -0.84, z: 0.955, w: 0.012, up: 0.016, down: 0.012 }], cut(lod, 14, 5), cut(lod, 18, 7)), LOOK.satin);
  // Le feu, et la bavette qui porte la plaque.
  const tailLook: Look = { color: 0xff1a10, rough: 0.3, metal: 0, glow: lod === 3 ? GLOW.farTail : GLOW.tail }, stop: Look = { ...tailLook, glow: lod === 3 ? GLOW.farTail : GLOW.stop };
  trim.add(roundBox(0.012, 0.076, 0.026, 0.005, 1), stop, { m: translation([-0.899, 0, 0.955]) });
  for (const s of [1, -1]) trim.add(roundBox(0.05, 0.006, 0.01, 0.003, 1), tailLook, { m: chain(translation([-0.872, s * 0.053, 0.957]), rotZ(s * 0.33)) });
  if (lod <= 2) {
    trim.add(strap([[-0.76, 0, 0.87], [-0.85, 0, 0.8], [-0.93, 0, 0.735]], 0.05, 0.012), LOOK.blackPlastic);
    trim.add(roundBox(0.006, 0.17, 0.115, 0.003, 1), { color: 0xdfe2e4, rough: 0.5, metal: 0 }, { m: chain(translation([-0.945, 0, 0.7]), rotY(0.35)) });
    for (const s of [1, -1]) trim.add(ellipsoid(0.026, 0.012, 0.012, 8, 6), { color: 0xd26a08, rough: 0.3, metal: 0, glow: GLOW.indicator }, { m: translation([-0.875, s * 0.098, 0.81]) });
  }

  // ── Le carénage ──
  const T = curve([[0.8, 0, 0.862], [0.742, 0, 0.938], [0.66, 0, 0.99], [0.575, 0.118, 0.985], [0.47, 0.176, 0.955], [0.29, 0.206, 0.87], [0.09, 0.214, 0.775]]);
  const B = curve([[0.798, 0, 0.848], [0.752, 0.03, 0.775], [0.66, 0.118, 0.715], [0.55, 0.184, 0.61], [0.46, 0.206, 0.475], [0.385, 0.206, 0.355], [0.31, 0.19, 0.262]]);
  const flank: Surf = (u, v) => {
    const a = T(u), b = B(u), belly = 4 * v * (1 - v) * Math.min(1, u * 3.2);
    const q = lerp3(a, b, v);
    // Une arête à mi-hauteur, et un flanc qui rentre dessous.
    const edge = 0.02 * Math.exp(-(((v - 0.4) / 0.09) ** 2)) * Math.min(1, u * 2);
    return [q[0] + 0.03 * belly * (1 - u), q[1] + 0.03 * belly + edge, q[2]];
  };
  const outside: V3 = [0.25, 1, 0.12];
  const nu = cut(lod, 34, 8), split = 0.46;
  skin(paint, trim, patch(flank, 0, 1, 0, split), nu, cut(lod, 14, 4), outside, LOOK.satin, LINING, { both: true });
  skin(accent, trim, patch(flank, 0, 1, split, 1), nu, cut(lod, 12, 4), outside, LOOK.satin, LINING, { both: true });
  if (lod <= 2) {
    // Les prises d'air du nez, les phares en fente, les ouïes.
    const inlet = patch(flank, 0.035, 0.15, 0.62, 0.95);
    trim.addBoth(sheet(raised(inlet, 0.0025, outside), 6, 6, outside), LOOK.cavity);
    const slit: Surf = (u, v) => flank(0.1 + 0.27 * u, 0.27 + 0.1 * v + 0.12 * (1 - u) * v - 0.06 * u);
    trim.addBoth(sheet(raised(slit, 0.0018, outside), cut(lod, 14, 5), 4, outside), LOOK.piano);
    const beam: Surf = (u, v) => slit(0.07 + 0.8 * u, 0.24 + 0.5 * v);
    trim.addBoth(sheet(raised(beam, 0.0032, outside), cut(lod, 12, 4), 3, outside), { color: 0xf2f6ff, rough: 0.2, metal: 0, glow: GLOW.head });
    for (const k of [0, 1, 2]) {
      const gill: Surf = (u, v) => flank(0.66 + 0.05 * k + 0.035 * u + 0.05 * v, 0.53 + 0.27 * v);
      trim.addBoth(sheet(raised(gill, 0.002, outside), 2, 5, outside), LOOK.cavity);
    }
  } else trim.addBoth(sheet(raised((u, v) => flank(0.1 + 0.25 * u, 0.24 + 0.14 * v), 0.004, outside), 2, 1, outside), { color: 0xf2f6ff, rough: 0.2, metal: 0, glow: GLOW.farHead });
  // La bulle : de bord à bord du carénage, elle monte jusqu'à la hauteur de la moto.
  const bubble: Surf = (u, v) => {
    const a = T(mix(1 / 3, 0.655, u)), th = (1 - Math.abs(2 * v - 1)) * (Math.PI / 2), s = v < 0.5 ? 1 : -1;
    const top: V3 = [mix(0.66, 0.36, u ** 0.92), 0, 0.99 + (p.height - 0.99) * Math.sin((u * Math.PI) / 2) ** 1.05];
    return [mix(a[0], top[0], Math.sin(th)), s * a[1] * Math.cos(th), mix(a[2], top[2], Math.sin(th))];
  };
  glass.add(sheet(bubble, cut(lod, 18, 5), cut(lod, 22, 6), [0.4, 0, 1]), { color: 0x14181b, rough: 0.05, metal: 0 });
  if (lod === 0) trim.add(tube(Array.from({ length: 25 }, (_, k) => bubble(1, k / 24)), 0.0028, 6), LOOK.blackPlastic);
  // Le tableau de bord, dans l'ombre de la bulle.
  if (lod <= 2) {
    const m = chain(translation([0.515, 0, 0.955]), rotY(-0.75));
    trim.add(roundBox(0.022, 0.165, 0.1, 0.008, 1), LOOK.blackPlastic, { m });
    trim.add(roundBox(0.002, 0.14, 0.078, 0.0008, 1), { color: 0x9fd0ff, rough: 0.1, metal: 0, glow: GLOW.dash }, { m: chain(m, translation([-0.0115, 0, 0])) });
    // Les rétroviseurs.
    const half = p.width / 2;
    for (const s of [1, -1]) {
      trim.add(tube(smoothPath([[0.585, s * 0.13, 0.985], [0.555, s * 0.22, 1.03], [0.515, s * (half - 0.09), 1.045]], 3), 0.007, 8), LOOK.blackPlastic);
      trim.add(ellipsoid(0.028, 0.075, 0.04, cut(lod, 16, 6), cut(lod, 10, 4)), LOOK.piano, { m: chain(translation([0.508, s * (half - 0.076), 1.048]), rotZ(s * 0.16)) });
      if (full) trim.add(ellipsoid(0.004, 0.066, 0.033, 14, 8), LOOK.mirror, { m: chain(translation([0.479, s * (half - 0.072), 1.048]), rotZ(s * 0.16)) });
    }
  }

  // ── Le flou des rayons ──
  if (lod <= 2) for (const [i, at, bone, w] of [[0, f.front, lower, 0.04], [2, f.rear, arm, 0.06]] as const) for (const s of [1, -1]) {
    blur.add(revolve([[0.05, s * w], [0.6 * p.rimRadius[0], s * w], [p.rimRadius[0] - 0.016, s * w]], 36, { crease: 1, flip: s < 0 }), { color: 0x1b1c1f, rough: 0.4, metal: 0.8, glow: i }, { m: translation(at), bone });
  }
  rs.add(ball(add(f.arm, [0, 0, 0]), 0.012, lod), LOOK.steel);

  buildRider(rig, lod, f.perch, { helmet: 0xeceded, stripe: 0xc8322a }, steerOf);
  return { soups: { paint, accent, trim, glass, lens, rig: rs, blur }, chassis: { rig, knuckles: [lower, lower, arm, arm], hubs: [frontHub, frontHub, rearHub, rearHub], steeringWheel: steer, driver: 0 } };
}

/** Une courbe de l'espace qui passe par ses points, de 0 à 1. */
function curve(points: readonly V3[]): (t: number) => V3 {
  const path = smoothPath([...points], 16), n = path.length - 1;
  return (t) => {
    const x = Math.max(0, Math.min(1, t)) * n, i = Math.min(Math.floor(x), n - 1);
    return lerp3(path[i], path[i + 1], x - i);
  };
}
function rsPipe(soup: Soup, path: V3[], r: number, lod: Lod, look: Look): void {
  soup.add(tube(smoothPath(path, lod === 0 ? 5 : lod === 1 ? 3 : 1), r, cut(lod, 14, 5), { crease: 2 }), look);
}

export const BIKE_PAINTS: PaintSpec[] = [
  { name: 'rouge', color: 0xb3121a, metal: 0.1, flake: 0.3, accent: 0x0b0c0e },
  { name: 'bleu', color: 0x123f9c, metal: 0.35, flake: 0.7, accent: 0xd9dcdf },
  { name: 'vert', color: 0x3f9a1c, metal: 0.2, flake: 0.6, accent: 0x0b0c0e },
  { name: 'blanc', color: 0xe6e8ea, metal: 0.05, flake: 0.2, accent: 0xb3121a },
  { name: 'gris', color: 0x4a4f55, metal: 0.7, flake: 1, accent: 0xe08a12 },
  { name: 'noir', color: 0x0c0d10, metal: 0.5, flake: 0.9, accent: 0xb8892f },
];
export type { Geo };
