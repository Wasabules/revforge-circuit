// La mécanique d'une voiture : ses roues, ses trains (ceux de chassis.cpp), sa direction, ses arbres. Tout est dans la soupe du squelette.
import { appendGeo, creased, cylinder, emptyGeo, revolve, rod, roundBox, transformed, tube, type Geo } from '../kit/geo.ts';
import { LOOK, type Look } from '../kit/soup.ts';
import { add, aim, basis, chain, cross, identity, len, lerp3, mul, norm, point, rotX, rotY, rotZ, scale, sub, translation, type M4, type V3 } from '../kit/vec.ts';
import type { CarPhysics } from '../physics.ts';
import type { Lod } from '../body/kit.ts';
import { buildWheel, caliperGeo, fitOf, type WheelSpec } from '../wheel/wheel.ts';
import { ball, beam, bellows, bushing, coilGeo, linkGeo, plateArm, sides, smoothPath, wishbone } from './parts.ts';
import { Rig, type Anchor } from './rig.ts';

export interface ChassisLook {
  caliper: Look;
  spring: Look;
  arm: Look;
  damper: Look;
}
export interface ChassisSpec {
  wheels: [WheelSpec, WheelSpec];
  look: ChassisLook;
  /** Le haut des amortisseurs avant et arrière (z, repère de la voiture) : sous le capot, sous le plancher arrière. */
  towerZ: [number, number];
  /** Le volant : centre, inclinaison de la colonne, rayon (posé par l'habitacle). */
  wheelCenter: V3;
  columnTilt: number;
  caliperSpan: [number, number];
}

export interface Chassis {
  rig: Rig;
  knuckles: number[];
  hubs: number[];
  steeringWheel: number;
  /** L'os qui porte le conducteur : il reste avec le volant dans la vue éclatée. */
  driver: number;
}

const MIRROR: M4 = (() => {
  const m = identity();
  m[5] = -1;
  return m;
})();

export function buildChassis(p: CarPhysics, spec: ChassisSpec, lod: Lod): Chassis {
  const rig = new Rig();
  const { soup } = rig;
  const knuckles: number[] = [], hubs: number[] = [];
  const full = lod <= 1;
  for (let i = 0; i < 4; i++) {
    const a = i < 2 ? 0 : 1, s = i % 2 === 0 ? 1 : -1;
    const c: V3 = [p.axleX[a], s * p.halfTrack[a], p.wheelZ[a]];
    const name = ['AVG', 'AVD', 'ARG', 'ARD'][i];
    const k = rig.knuckle(`fusée ${name}`, i, c, [a === 0 ? 0.25 : -0.25, s * 0.45, 0]);
    const h = rig.hub(`roue ${name}`, i, c, [a === 0 ? 0.25 : -0.25, s * 0.95, 0]);
    knuckles.push(k);
    hubs.push(h);
    const m = s > 0 ? translation(c) : mul(translation(c), MIRROR);
    buildWheel(soup, spec.wheels[a], lod, { m, bone: h });
    if (full) {
      const w = spec.wheels[a];
      const { mountY } = fitOf(w);
      // Le moyeu, et la fusée qui le porte.
      soup.add(revolve([[0.001, mountY - 0.1], [0.028, mountY - 0.1], [0.028, mountY - 0.02], [0.062, mountY - 0.012], [0.062, mountY - 0.004], [0.001, mountY - 0.003]], sides(lod, 24), { crease: 0.5 }), LOOK.steel, { m, bone: h });
      soup.add(revolve([[0.03, mountY - 0.11], [0.05, mountY - 0.105], [0.054, mountY - 0.05], [0.032, mountY - 0.045]], sides(lod, 22), { crease: 0.5 }), LOOK.castIron, { m, bone: k });
      if (!w.disc.drum) {
        // L'étrier derrière l'axe à l'avant, devant à l'arrière (dans le repère de la roue : x vers l'avant, angle depuis le haut).
        const at = a === 0 ? -Math.PI / 2 + 0.12 : Math.PI / 2 - 0.12;
        soup.add(caliperGeo(w, at, spec.caliperSpan[a], lod, { width: 0.03, reach: w.disc.radius * 0.36 }), spec.look.caliper, { m, bone: k });
        const { discY } = fitOf(w);
        const bolt = (ang: number, r: number): V3 => [r * Math.sin(ang), discY - 0.03, r * Math.cos(ang)];
        soup.add(beam(bolt(at - 0.2, w.disc.radius * 0.8), [0, mountY - 0.08, 0.03], 0.022, 0.012), LOOK.castIron, { m, bone: k });
        soup.add(beam(bolt(at + 0.2, w.disc.radius * 0.8), [0, mountY - 0.08, -0.03], 0.022, 0.012), LOOK.castIron, { m, bone: k });
      }
      // La tôle pare-poussière.
      if (lod === 0 && !w.disc.drum) {
        const { discY } = fitOf(w);
        const y = discY - w.disc.thickness / 2 - 0.012;
        const start = a === 0 ? -Math.PI / 2 + 0.75 : Math.PI / 2 + 0.75;
        soup.add(revolve([[0.05, y], [w.disc.radius * 0.97, y], [w.disc.radius * 0.985, y + 0.008]], 30, { arc: [start, start + Math.PI * 2 - 1.5], crease: 0.6 }), LOOK.darkSteel, { m, bone: k });
        soup.add(revolve([[w.disc.radius * 0.97, y - 0.0015], [0.05, y - 0.0015]], 30, { arc: [start, start + Math.PI * 2 - 1.5], crease: 0.6 }), LOOK.darkSteel, { m, bone: k });
      }
    }
  }
  if (full) {
    if (p.suspension[0] === 'macpherson') macpherson(rig, p, spec, knuckles, lod);
    else doubleWishbone(rig, p, spec, knuckles, lod);
    if (p.suspension[1] === 'twistBeam') twistBeam(rig, p, spec, knuckles, lod);
    else if (p.suspension[1] === 'rigidAxle') rigidAxle(rig, p, spec, knuckles, hubs, lod);
    else multiLink(rig, p, spec, knuckles, lod);
    steering(rig, p, spec, knuckles, lod);
    if (p.drive !== 'rear') shafts(rig, p, spec, 0, lod);
    if (p.drive !== 'front' && p.suspension[1] !== 'rigidAxle') shafts(rig, p, spec, 1, lod);
  } else {
    // De loin : un essieu, et rien d'autre ne se voit.
    for (const a of [0, 1] as const) {
      const c: V3 = [p.axleX[a], p.halfTrack[a] - 0.05, p.wheelZ[a]];
      soup.add(rod(c, [c[0], -c[1], c[2]], 0.04, 6), LOOK.darkSteel);
    }
  }
  const steeringWheel = wheelBone(rig, spec);
  const driver = rig.bone('conducteur', [0, 0, 0.9], (_s, out) => {
    out.set(identity());
  });
  return { rig, knuckles, hubs, steeringWheel, driver };
}

/** Le volant tourne autour de sa colonne ; sa soupe est posée par l'habitacle. */
function wheelBone(rig: Rig, spec: ChassisSpec): number {
  const m = columnFrame(spec);
  const back = translation(scale(spec.wheelCenter, -1));
  const r = basis([m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]], [0, 0, 0]);
  const rt = basis([r[0], r[4], r[8]], [r[1], r[5], r[9]], [r[2], r[6], r[10]], [0, 0, 0]);
  return rig.bone('volant', [0, 0, 0.9], (s, out) => {
    mul(chain(translation(spec.wheelCenter), r, rotZ(s.steeringWheel), rt), back, out);
  });
}
/** Le repère du volant : z vers le conducteur (en arrière et vers le haut), y vers la gauche… x vers le haut du volant. */
export function columnFrame(spec: ChassisSpec): M4 {
  const t = spec.columnTilt;
  const z: V3 = [-Math.cos(t), 0, Math.sin(t)];
  const x: V3 = [Math.sin(t), 0, Math.cos(t)];
  return basis(x, cross(z, x), z, spec.wheelCenter);
}

/** Le ressort entre deux os : chaque sommet suit l'un et l'autre selon sa place, et les spires se serrent. */
function spring(rig: Rig, name: string, lower: Anchor, upper: Anchor, radius: number, wire: number, turns: number, look: Look, lod: Lod, taper = 1): void {
  const l = len(sub(upper.p, lower.p)), d = norm(sub(upper.p, lower.p));
  const g = coilGeo(lower.p, upper.p, radius, wire, turns, lod, taper);
  rig.soup.add(g, look, { bone: lower.bone, bone2: upper.bone, weight: (q) => ((q[0] - lower.p[0]) * d[0] + (q[1] - lower.p[1]) * d[1] + (q[2] - lower.p[2]) * d[2]) / l });
  rig.coils.push({ name, lower, upper, solid: 2 * wire * (turns - 0.4) });
}

/** Un combiné : amortisseur (tube en bas), tige, ressort entre une coupelle du tube et le haut. */
function coilover(rig: Rig, name: string, lower: Anchor, upper: Anchor, spec: ChassisSpec, o: { tube: number; rod: number; seat: number; radius: number; wire: number; turns: number; tubeR: number; bump: number; taper?: number }, explode: V3, lod: Lod): void {
  const d = norm(sub(upper.p, lower.p));
  const at = (t: number): V3 => add(lower.p, scale(d, t));
  const { tube: tb, rod: rd } = rig.damper(name, lower, upper, o.tube, o.rod, explode);
  const n = sides(lod, 18);
  rig.soup.add(cylinder(at(0.01), at(o.tube), o.tubeR, n, 0.004), spec.look.damper, { bone: tb });
  rig.soup.add(ball(lower.p, o.tubeR * 0.95, lod), LOOK.darkSteel, { bone: tb });
  rig.soup.add(cylinder(at(o.seat - 0.004), at(o.seat + 0.004), o.radius * 1.12, n, 0.002), LOOK.darkSteel, { bone: tb });
  rig.soup.add(revolve([[o.radius * 0.85, 0], [o.radius * 0.85, 0.012], [o.tubeR, 0.02]], n, { crease: 0.5 }), LOOK.darkSteel, { bone: tb, m: chain(aim(at(o.seat), upper.p), rotX(Math.PI / 2)) });
  const top = len(sub(upper.p, lower.p));
  rig.soup.add(cylinder(at(top - 0.004), at(top - o.rod), 0.011, sides(lod, 12)), LOOK.chrome, { bone: rd });
  rig.soup.add(cylinder(at(top - 0.016), at(top - 0.002), o.radius * 1.15 * (o.taper ?? 1), n, 0.003), LOOK.darkSteel, { bone: rd });
  // La butée de compression sur la tige, et le soufflet jusqu'au tube.
  rig.soup.add(tube([at(top - 0.02), at(top - 0.05), at(top - 0.06)], (t) => (t > 0.9 ? 0.014 : 0.021), sides(lod, 12)), { color: 0xc9b458, rough: 0.8, metal: 0 }, { bone: rd });
  if (lod === 0) {
    const a = at(o.tube - 0.01), b = at(top - 0.055);
    rig.soup.add(bellows(a, b, o.tubeR * 1.02, 0.022, 7, lod), LOOK.rubber, { bone: tb, bone2: rd, weight: (q) => ((q[0] - a[0]) * d[0] + (q[1] - a[1]) * d[1] + (q[2] - a[2]) * d[2]) / len(sub(b, a)) });
  }
  spring(rig, `${name} ressort`, { bone: tb, p: at(o.seat + 0.004) }, { bone: rd, p: at(top - 0.016) }, o.radius, o.wire, o.turns, spec.look.spring, lod, o.taper ?? 1);
}

/** Un amortisseur seul : œil, tube, tige. */
function shock(rig: Rig, name: string, lower: Anchor, upper: Anchor, spec: ChassisSpec, tubeLength: number, rodLength: number, r: number, explode: V3, lod: Lod): void {
  const d = norm(sub(upper.p, lower.p)), L = len(sub(upper.p, lower.p));
  const at = (t: number): V3 => add(lower.p, scale(d, t));
  const { tube: tb, rod: rd } = rig.damper(name, lower, upper, tubeLength, rodLength, explode);
  rig.soup.add(cylinder(at(0.02), at(tubeLength), r, sides(lod, 16), 0.003), spec.look.damper, { bone: tb });
  rig.soup.add(cylinder(at(L - 0.004), at(L - rodLength), 0.009, sides(lod, 10)), LOOK.chrome, { bone: rd });
  rig.soup.add(cylinder(at(L - 0.09), at(L - 0.01), r * 1.18, sides(lod, 16), 0.003), LOOK.blackPlastic, { bone: rd });
  const side: V3 = [0, 1, 0];
  rig.soup.add(bushing(lower.p, side, 0.018, 0.034, lod), LOOK.rubber, { bone: tb });
  rig.soup.add(bushing(upper.p, side, 0.018, 0.034, lod), LOOK.rubber, { bone: rd });
}

/** La barre antiroulis d'un essieu : les deux moitiés, la torsion entre elles, les biellettes. */
function antiRollBar(rig: Rig, name: string, x: number, z: number, half: number, ends: [V3, V3], to: [Anchor, Anchor], r: number, explode: V3, lod: Lod, sag = 0): void {
  const l = rig.antiRoll(`${name} G`, [x, half, z], ends[0], to[0], [explode[0], 0, explode[2]]);
  const d = rig.antiRoll(`${name} D`, [x, -half, z], ends[1], to[1], [explode[0], 0, explode[2]]);
  const corner = (e: V3, s: number): V3[] => [e, [x + (e[0] - x) * 0.35, s * (half + 0.055), z + (e[2] - z) * 0.35], [x, s * (half + 0.02), z], [x, s * half, z]];
  const path: V3[] = [...corner(ends[0], 1), [x + sag, half * 0.4, z], [x + sag, 0, z], [x + sag, -half * 0.4, z], ...corner(ends[1], -1).reverse()];
  rig.soup.add(tube(smoothPath(path, lod === 0 ? 4 : 2), r, sides(lod, 10)), LOOK.darkSteel, { bone: l.bar, bone2: d.bar, weight: (q) => (half - q[1]) / (2 * half) });
  for (const [k, s] of [[l, 1], [d, -1]] as const) {
    rig.soup.add(linkGeo(ends[s > 0 ? 0 : 1], to[s > 0 ? 0 : 1].p, 0.006, lod, { eye: 0.013 }), LOOK.blackPlastic, { bone: k.drop });
    rig.soup.add(bushing([x, s * half, z], [0, 1, 0], r * 2.1, 0.04, lod), LOOK.rubber);
  }
}

/** Le flexible de frein : de la caisse à la fusée. */
function hose(rig: Rig, from: V3, k: number, to: V3, lod: Lod): void {
  if (lod !== 0) return;
  const mid = lerp3(from, to, 0.5);
  const path = smoothPath([from, [mid[0], mid[1], mid[2] - 0.05], to], 8);
  const l = len(sub(to, from));
  rig.soup.add(tube(path, 0.0055, 6), LOOK.rubber, { bone: 0, bone2: k, weight: (q) => {
    const t = len(sub(q, from)) / l;
    return t * t * (3 - 2 * t);
  } });
}

function macpherson(rig: Rig, p: CarPhysics, spec: ChassisSpec, knuckles: number[], lod: Lod): void {
  const x = p.axleX[0], yt = p.halfTrack[0], z = p.wheelZ[0];
  const w = spec.wheels[0];
  const { soup } = rig;
  const ends: V3[] = [], tos: Anchor[] = [];
  const barX = x - 0.24, barZ = z - 0.045, barHalf = 0.3;
  for (const s of [1, -1]) {
    const k = knuckles[s > 0 ? 0 : 1];
    const ex: V3 = [0.1, s * 0.3, 0];
    const P = (dx: number, y: number, zz: number): V3 => [x + dx, s * y, zz];
    const clampY = yt - w.width / 2 - 0.018;
    const clamp = P(-0.008, clampY, z + 0.075);
    const top = P(-0.03, clampY - 0.12, spec.towerZ[0]);
    const L = len(sub(top, clamp));
    const name = `jambe de force ${s > 0 ? 'G' : 'D'}`;
    // Le tube s'arrête pour que la tige garde sa course : pleine compression, il reste 25 mm sous le haut.
    const tubeL = L - p.bump[0] - 0.035;
    const seat = Math.max(0.12, Math.min(tubeL - 0.05, L - p.bump[0] - 0.15));
    coilover(rig, name, { bone: k, p: clamp }, { bone: 0, p: top }, spec, { tube: tubeL, rod: Math.min(p.bump[0] + p.rebound[0] + 0.09, L - 0.04), seat, radius: 0.062, wire: 0.0062, turns: 4.6, tubeR: 0.0255, bump: p.bump[0], taper: 0.92 }, ex, lod);
    soup.add(roundBox(0.03, 0.05, 0.1, 0.006, 1), LOOK.castIron, { m: translation(P(-0.008, clampY + 0.012, z + 0.06)), bone: k });
    // La fusée : du moyeu à la jambe, à la rotule et au levier de direction.
    const { mountY } = fitOf(w);
    const hub = P(0, yt + mountY - 0.078, z);
    const lbj = P(0.0, yt + mountY - 0.078, z - Math.min(w.rim * 0.56, 0.135));
    const tieOut = P(-0.118, yt + mountY - 0.115, z + 0.0);
    soup.add(tube([hub, lerp3(hub, clamp, 0.5), clamp], (t) => 0.036 - 0.014 * t, sides(lod, 12)), LOOK.castIron, { bone: k });
    soup.add(tube([hub, lbj], (t) => 0.036 - 0.018 * t, sides(lod, 12)), LOOK.castIron, { bone: k });
    soup.add(tube([hub, lerp3(hub, tieOut, 0.6), tieOut], (t) => 0.028 - 0.016 * t, sides(lod, 10)), LOOK.castIron, { bone: k });
    // Le bras inférieur, en L.
    const inY = Math.min(0.31, yt - 0.43);
    const p1 = P(0.015, inY, lbj[2] + 0.004), p2 = P(-0.235, inY + 0.04, lbj[2] + 0.008);
    const a = rig.arm(`bras inférieur AV ${s > 0 ? 'G' : 'D'}`, p1, p2, { bone: k, p: lbj }, [0.1, s * 0.22, -0.02], { tolerance: 0.1 });
    soup.add(armPlate(lbj, p1, p2, s, lod), spec.look.arm, { bone: a });
    soup.add(bushing(p1, sub(p2, p1), 0.021, 0.05, lod), LOOK.rubber, { bone: a });
    soup.add(bushing(p2, [0, 0, 1], 0.024, 0.04, lod), LOOK.rubber, { bone: a });
    soup.add(ball(lbj, 0.019, lod), LOOK.darkSteel, { bone: k });
    // La biellette de barre monte droit du bout de la barre à la patte du tube.
    const tab = add(add(clamp, scale(norm(sub(top, clamp)), 0.13)), [0.012, -s * 0.03, 0]);
    tos.push({ bone: rig.bones.findIndex((b) => b.name === `${name} tube`), p: tab });
    ends.push([tab[0] + 0.004, tab[1], z - 0.03]);
    soup.add(beam(add(tab, [-0.012, s * 0.03, 0]), tab, 0.02, 0.012), LOOK.darkSteel, { bone: tos[tos.length - 1].bone });
    hose(rig, P(-0.14, 0.5, z + 0.18), k, P(-0.07, yt + mountY - 0.1, z + 0.08), lod);
    soup.add(roundBox(0.14, 0.14, 0.02, 0.008, 1), LOOK.underbody, { m: translation(add(top, [0, 0, 0.012])) });
  }
  antiRollBar(rig, 'barre AV', barX, barZ, barHalf, [ends[0], ends[1]], [tos[0], tos[1]], 0.011, [0.1, 0, -0.05], lod);
  subframe(rig, p, 0, lod, z - 0.1);
}

/** Le bras inférieur en L, embouti : de la rotule aux deux silentblocs. */
function armPlate(b: V3, p1: V3, p2: V3, s: number, lod: Lod): Geo {
  const o = (p: V3, dx: number, dy: number): V3 => [p[0] + dx, p[1] + s * dy, p[2]];
  const m = lerp3(b, p1, 0.45);
  return plateArm([o(b, 0.022, 0.012), o(m, 0.03, 0), o(p1, 0.024, 0.02), o(p1, 0.024, -0.016), o(p1, -0.026, -0.012), o(p1, -0.05, 0.05), o(p2, 0.05, 0.03), o(p2, 0.024, -0.016), o(p2, -0.022, -0.014), o(p2, -0.024, 0.026), o(lerp3(b, p2, 0.5), -0.026, 0.01), o(b, -0.024, 0.01)], 0.026, lod);
}

function subframe(rig: Rig, p: CarPhysics, axle: 0 | 1, lod: Lod, z: number): void {
  const x = p.axleX[axle];
  const g = emptyGeo();
  const half = 0.38;
  appendGeo(g, beam([x - 0.16, -half, z], [x - 0.16, half, z], 0.14, 0.05));
  for (const s of [1, -1]) {
    appendGeo(g, beam([x + 0.2, s * 0.36, z + 0.02], [x - 0.3, s * 0.37, z], 0.05, 0.05));
  }
  if (axle === 1) appendGeo(g, beam([x + 0.16, -half, z], [x + 0.16, half, z], 0.08, 0.05));
  void lod;
  rig.soup.add(g, LOOK.underbody);
}

function doubleWishbone(rig: Rig, p: CarPhysics, spec: ChassisSpec, knuckles: number[], lod: Lod): void {
  const x = p.axleX[0], yt = p.halfTrack[0], z = p.wheelZ[0];
  const w = spec.wheels[0];
  const { soup } = rig;
  const { mountY } = fitOf(w);
  const ends: V3[] = [], tos: Anchor[] = [];
  for (const s of [1, -1]) {
    const k = knuckles[s > 0 ? 0 : 1];
    const side = s > 0 ? 'G' : 'D';
    const P = (dx: number, y: number, zz: number): V3 => [x + dx, s * y, zz];
    const hub = P(0, yt + mountY - 0.078, z);
    const low = P(0.005, yt + mountY - 0.085, z - w.rim * 0.56), up = P(-0.012, yt + mountY - 0.09, z + w.rim * 0.56);
    const tie = P(0.12, yt + mountY - 0.11, z - 0.06);
    soup.add(tube(smoothPath([low, lerp3(low, hub, 0.6), hub, lerp3(hub, up, 0.5), up], 3), (t) => 0.022 + 0.016 * Math.sin(Math.PI * t), sides(lod, 12)), LOOK.alloy, { bone: k });
    soup.add(tube([hub, tie], (t) => 0.026 - 0.012 * t, sides(lod, 10)), LOOK.alloy, { bone: k });
    const l1 = P(0.17, 0.35, z - w.rim * 0.54), l2 = P(-0.2, 0.35, z - w.rim * 0.53);
    const u1 = P(0.1, 0.42, z + w.rim * 0.52), u2 = P(-0.16, 0.42, z + w.rim * 0.5);
    const la = rig.arm(`triangle inférieur AV ${side}`, l1, l2, { bone: k, p: low }, [0.1, s * 0.24, -0.02]);
    const ua = rig.arm(`triangle supérieur AV ${side}`, u1, u2, { bone: k, p: up }, [0.1, s * 0.24, 0.12]);
    soup.add(wishbone(l1, l2, low, 0.0155, lod), spec.look.arm, { bone: la });
    soup.add(wishbone(u1, u2, up, 0.0125, lod), spec.look.arm, { bone: ua });
    for (const q of [low, up]) soup.add(ball(q, 0.018, lod), LOOK.steel, { bone: k });
    const foot = lerp3(lerp3(l1, l2, 0.45), low, 0.66);
    const top = P(-0.02, 0.5, spec.towerZ[0]);
    const L = len(sub(top, foot));
    coilover(rig, `combiné AV ${side}`, { bone: la, p: add(foot, [0, 0, 0.03]) }, { bone: 0, p: top }, spec, { tube: L - 0.03 - p.bump[0] * 0.75 - 0.03, rod: p.bump[0] + p.rebound[0] + 0.07, seat: 0.11, radius: 0.052, wire: 0.0062, turns: 6, tubeR: 0.024, bump: p.bump[0] }, [0.1, s * 0.2, 0.1], lod);
    soup.add(beam(add(foot, [0, 0, -0.01]), add(foot, [0, 0, 0.04]), 0.04, 0.04), LOOK.alloy, { bone: la });
    const tab = add(lerp3(lerp3(l1, l2, 0.15), low, 0.66), [0.02, 0, 0.01]);
    tos.push({ bone: la, p: tab });
    ends.push(add(tab, [0, 0, 0.12]));
    hose(rig, P(-0.16, 0.52, z + 0.1), k, P(-0.07, yt + mountY - 0.1, z + 0.06), lod);
  }
  antiRollBar(rig, 'barre AV', x + 0.3, z - 0.02, 0.32, [ends[0], ends[1]], [tos[0], tos[1]], 0.0115, [0.1, 0, -0.05], lod);
  subframe(rig, p, 0, lod, z - w.rim * 0.52);
}

function multiLink(rig: Rig, p: CarPhysics, spec: ChassisSpec, knuckles: number[], lod: Lod): void {
  const x = p.axleX[1], yt = p.halfTrack[1], z = p.wheelZ[1];
  const w = spec.wheels[1];
  const { soup } = rig;
  const { mountY } = fitOf(w);
  const ends: V3[] = [], tos: Anchor[] = [];
  for (const s of [1, -1]) {
    const k = knuckles[s > 0 ? 2 : 3];
    const side = s > 0 ? 'G' : 'D';
    const P = (dx: number, y: number, zz: number): V3 => [x + dx, s * y, zz];
    const r = w.rim;
    const ky = yt + mountY - 0.1;
    const hub = P(0, yt + mountY - 0.078, z);
    const low = P(-0.01, ky, z - r * 0.58), upF = P(0.07, ky - 0.01, z + r * 0.56), upR = P(-0.085, ky - 0.01, z + r * 0.52), toe = P(-0.15, ky, z - 0.02), trail = P(0.12, ky, z - r * 0.38);
    for (const [q, r0] of [[low, 0.03], [upF, 0.028], [upR, 0.028], [toe, 0.024], [trail, 0.024]] as const) soup.add(tube([hub, q], (t) => r0 * (1.15 - 0.55 * t), sides(lod, 10)), LOOK.alloy, { bone: k });
    const l1 = P(0.12, 0.36, z - r * 0.5), l2 = P(-0.16, 0.35, z - r * 0.48);
    const la = rig.arm(`bras inférieur AR ${side}`, l1, l2, { bone: k, p: low }, [-0.1, s * 0.22, -0.02]);
    soup.add(wishbone(l1, l2, low, 0.017, lod), spec.look.arm, { bone: la });
    const rods: [string, V3, V3, number][] = [
      ['tirant supérieur avant', P(0.16, 0.45, z + r * 0.5), upF, 0.012],
      ['tirant supérieur arrière', P(-0.14, 0.46, z + r * 0.48), upR, 0.012],
      ['biellette de pince', P(-0.25, 0.38, z - 0.03), toe, 0.011],
      ['tirant de chasse', P(0.48, 0.53, z - 0.02), trail, 0.013],
    ];
    for (const [n, a, b, rr] of rods) {
      const id = rig.link(`${n} ${side}`, { bone: 0, p: a }, { bone: k, p: b }, [-0.12, s * 0.22, b[2] > z ? 0.12 : 0], { tolerance: 0.08 });
      soup.add(linkGeo(a, b, rr, lod), spec.look.arm, { bone: id });
    }
    for (const q of [low, upF, upR, toe, trail]) soup.add(ball(q, 0.017, lod), LOOK.steel, { bone: k });
    const foot = lerp3(lerp3(l1, l2, 0.5), low, 0.68);
    const top = P(-0.015, Math.min(0.52, yt - w.width / 2 - 0.14), spec.towerZ[1]);
    const L = len(sub(top, foot)) - 0.03;
    coilover(rig, `combiné AR ${side}`, { bone: la, p: add(foot, [0, 0, 0.03]) }, { bone: 0, p: top }, spec, { tube: L - p.bump[1] * 0.75 - 0.04, rod: p.bump[1] + p.rebound[1] + 0.08, seat: 0.12, radius: 0.054, wire: 0.0066, turns: 6, tubeR: 0.024, bump: p.bump[1] }, [-0.1, s * 0.2, 0.12], lod);
    soup.add(beam(add(foot, [0, 0, -0.01]), add(foot, [0, 0, 0.04]), 0.045, 0.045), LOOK.alloy, { bone: la });
    const tab = add(lerp3(lerp3(l1, l2, 0.85), low, 0.64), [-0.02, 0, 0.01]);
    tos.push({ bone: la, p: tab });
    ends.push(add(tab, [0, 0, 0.12]));
    hose(rig, P(0.16, 0.52, z + 0.12), k, P(0.07, yt + mountY - 0.1, z + 0.06), lod);
  }
  antiRollBar(rig, 'barre AR', x - 0.31, z + 0.01, 0.34, [ends[0], ends[1]], [tos[0], tos[1]], 0.01, [-0.1, 0, -0.05], lod);
  subframe(rig, p, 1, lod, z - w.rim * 0.5);
}

function twistBeam(rig: Rig, p: CarPhysics, spec: ChassisSpec, knuckles: number[], lod: Lod): void {
  const x = p.axleX[1], yt = p.halfTrack[1], z = p.wheelZ[1];
  const w = spec.wheels[1];
  const { soup } = rig;
  const { mountY } = fitOf(w);
  const lead = Math.min(0.5, 0.2 + w.radius * 0.95);
  const arms: number[] = [];
  const armY = yt - w.width / 2 - 0.075;
  for (const s of [1, -1]) {
    const k = knuckles[s > 0 ? 2 : 3];
    const side = s > 0 ? 'G' : 'D';
    const P = (dx: number, y: number, zz: number): V3 => [x + dx, s * y, zz];
    const pivot = P(lead, armY + 0.03, z + 0.02);
    const plate = P(0, yt + mountY - 0.11, z);
    const a = rig.arm(`bras tiré ${side}`, add(pivot, [0, 0.03 * s, 0]), add(pivot, [0, -0.03 * s, 0]), { bone: k, p: plate }, [-0.12, s * 0.14, 0], { tolerance: 0.05 });
    arms.push(a);
    soup.add(tube(smoothPath([pivot, P(lead * 0.6, armY, z - 0.005), P(lead * 0.25, armY, z - 0.02), P(-0.03, armY + 0.01, z - 0.02), P(-0.12, armY, z - 0.03)], 4), (t) => 0.034 - 0.01 * Math.abs(t - 0.5), sides(lod, 12)), spec.look.arm, { bone: a });
    soup.add(bushing(pivot, [0, 1, 0], 0.04, 0.07, lod), LOOK.rubber, { bone: a });
    // La platine de fusée : du bras au moyeu.
    soup.add(beam(P(0, armY - 0.005, z - 0.005), P(0, yt + mountY - 0.08, z), 0.11, 0.1, [1, 0, 0]), spec.look.arm, { bone: a });
    // La coupelle et le ressort, devant l'axe, à l'intérieur du bras.
    const seat = P(0.02, armY - 0.1, z - 0.05), top = P(0.025, armY - 0.1, z - 0.05 + Math.max(0.24, 0.12 + 1.2 * p.bump[1]));
    soup.add(plateArm([P(0.11, armY, z - 0.055), P(0.09, armY - 0.16, z - 0.055), P(-0.06, armY - 0.17, z - 0.055), P(-0.08, armY, z - 0.055)], 0.014, lod), spec.look.arm, { bone: a });
    spring(rig, `ressort AR ${side}`, { bone: a, p: seat }, { bone: 0, p: top }, 0.056, 0.0062, 5, spec.look.spring, lod, 0.9);
    soup.add(cylinder(add(top, [0, 0, -0.002]), add(top, [0, 0, 0.014]), 0.062, sides(lod, 18), 0.003), LOOK.underbody);
    soup.add(tube([add(top, [0, 0, 0]), add(top, [0, 0, -0.05])], 0.02, sides(lod, 12)), { color: 0xc9b458, rough: 0.8, metal: 0 });
    // L'amortisseur, derrière l'axe.
    const lo = P(-0.13, armY + 0.02, z - 0.03), hi = P(-0.06, armY - 0.005, z - 0.03 + 2.9 * p.bump[1] + 1.4 * p.rebound[1] + 0.1);
    const L = len(sub(hi, lo));
    shock(rig, `amortisseur AR ${side}`, { bone: a, p: lo }, { bone: 0, p: hi }, spec, L - p.bump[1] * 1.4 - 0.03, L - p.bump[1] * 1.4 - 0.03, 0.022, [-0.14, s * 0.12, 0.12], lod);
    hose(rig, P(0.22, armY - 0.06, z + 0.06), k, P(0.06, yt + mountY - 0.1, z + 0.05), lod);
  }
  // La traverse : un U retourné qui se vrille entre les deux bras.
  const bx = x + lead * 0.5;
  const n = lod === 0 ? 24 : 10;
  const sect: [number, number][] = [[-0.045, -0.05], [-0.036, 0.02], [-0.02, 0.042], [0.02, 0.042], [0.036, 0.02], [0.045, -0.05], [0.038, -0.05], [0.028, 0.015], [0.014, 0.034], [-0.014, 0.034], [-0.028, 0.015], [-0.038, -0.05]];
  const rings: V3[][] = [];
  for (let k = 0; k <= n; k++) {
    const y = armY - (2 * armY * k) / n;
    rings.push(sect.map(([u, v]) => [bx + u, y, z - 0.01 + v] as V3));
  }
  const m = sect.length;
  const pos: number[] = [], tri: number[] = [];
  for (const r of rings) for (const q of r) pos.push(...q);
  for (let k = 0; k < n; k++) for (let j = 0; j < m; j++) {
    const j1 = (j + 1) % m;
    tri.push(k * m + j, k * m + j1, (k + 1) * m + j1, k * m + j, (k + 1) * m + j1, (k + 1) * m + j);
  }
  soup.add(outward(creased(pos, tri, 0.6)), spec.look.arm, { bone: arms[0], bone2: arms[1], weight: (q) => (armY - q[1]) / (2 * armY) });
}

function outward(g: Geo): Geo {
  let vol = 0;
  for (let k = 0; k < g.i.length; k += 3) {
    const [a, b, c] = [g.i[k] * 3, g.i[k + 1] * 3, g.i[k + 2] * 3];
    const cr = cross([g.p[b], g.p[b + 1], g.p[b + 2]], [g.p[c], g.p[c + 1], g.p[c + 2]]);
    vol += g.p[a] * cr[0] + g.p[a + 1] * cr[1] + g.p[a + 2] * cr[2];
  }
  if (vol >= 0) return g;
  const i: number[] = [];
  for (let k = 0; k < g.i.length; k += 3) i.push(g.i[k], g.i[k + 2], g.i[k + 1]);
  return { p: g.p, n: g.n.map((v) => -v), i };
}

function rigidAxle(rig: Rig, p: CarPhysics, spec: ChassisSpec, knuckles: number[], hubs: number[], lod: Lod): void {
  void hubs;
  const x = p.axleX[1], yt = p.halfTrack[1], z = p.wheelZ[1];
  const { soup } = rig;
  const cl: Anchor = { bone: knuckles[2], p: [x, yt, z] }, cr: Anchor = { bone: knuckles[3], p: [x, -yt, z] };
  // Le pont : il joint les deux centres de roue.
  const back = translation([-x, 0, -z]);
  const axle = rig.bone('pont rigide', [-0.2, 0, 0], (_s, out) => {
    const a = rig.at(cl), b = rig.at(cr);
    const o = lerp3(a, b, 0.5);
    const y = scale(sub(a, b), 1 / (2 * yt));
    const yn = norm(y);
    const xx = norm(cross(yn, [0, 0, 1]));
    mul(basis(xx, y, cross(xx, yn), o), back, out);
  });
  rig.joints.push({ name: 'pont G', a: { bone: axle, p: cl.p }, b: cl }, { name: 'pont D', a: { bone: axle, p: cr.p }, b: cr });
  const n = sides(lod, 16);
  // Les trompettes, le carter et son couvercle.
  soup.add(cylinder([x, yt - 0.09, z], [x, -yt + 0.09, z], 0.036, n), LOOK.castIron, { bone: axle });
  soup.add(revolve([[0.036, -0.2], [0.07, -0.15], [0.118, -0.06], [0.125, 0], [0.118, 0.06], [0.07, 0.15], [0.036, 0.2]], sides(lod, 22), { crease: 0.8 }), LOOK.castIron, { m: translation([x - 0.01, 0, z]), bone: axle });
  soup.add(tube([[x + 0.06, 0, z], [x + 0.16, 0, z + 0.005], [x + 0.24, 0, z + 0.008]], (t) => 0.075 - 0.04 * t, n), LOOK.castIron, { bone: axle });
  for (const s of [1, -1]) soup.add(cylinder([x, s * (yt - 0.12), z], [x, s * (yt - 0.075), z], 0.05, n, 0.004), LOOK.castIron, { bone: axle });
  if (lod === 0) for (let k = 0; k < 10; k++) {
    const a = (2 * Math.PI * k) / 10;
    soup.add(cylinder([x - 0.122, 0.085 * Math.cos(a), z + 0.085 * Math.sin(a)], [x - 0.136, 0.085 * Math.cos(a), z + 0.085 * Math.sin(a)], 0.008, 6), LOOK.darkSteel, { bone: axle });
  }
  soup.add(revolve([[0.1, 0.1], [0.095, 0.125], [0.05, 0.136], [0.001, 0.137]], sides(lod, 20), { crease: 0.6 }), LOOK.darkSteel, { m: chain(translation([x, 0, z]), rotZ(Math.PI / 2)), bone: axle });
  for (const s of [1, -1]) {
    const side = s > 0 ? 'G' : 'D';
    const P = (dx: number, y: number, zz: number): V3 => [x + dx, s * y, zz];
    // Les tirants inférieurs (longs) et supérieurs (en biais, qui tiennent le pont en travers avec la barre Panhard).
    const l0 = P(0.56, 0.45, z - 0.055), l1 = P(0.0, 0.5, z - 0.085);
    const lo = rig.link(`tirant inférieur ${side}`, { bone: 0, p: l0 }, { bone: axle, p: l1 }, [-0.1, s * 0.1, -0.05], { tolerance: 0.04 });
    soup.add(linkGeo(l0, l1, 0.016, lod, { flat: true, eye: 0.024 }), spec.look.arm, { bone: lo });
    soup.add(beam(P(0, 0.5, z - 0.01), P(0, 0.5, z - 0.1), 0.045, 0.03), LOOK.castIron, { bone: axle });
    const u0 = P(0.34, 0.36, z + 0.14), u1 = P(0.0, 0.15, z + 0.13);
    const up = rig.link(`tirant supérieur ${side}`, { bone: 0, p: u0 }, { bone: axle, p: u1 }, [-0.1, s * 0.1, 0.1], { tolerance: 0.06 });
    soup.add(linkGeo(u0, u1, 0.013, lod, { flat: true, eye: 0.02 }), spec.look.arm, { bone: up });
    soup.add(beam(P(0, 0.15, z + 0.05), P(0, 0.15, z + 0.135), 0.04, 0.03), LOOK.castIron, { bone: axle });
    // Le ressort sur le pont, l'amortisseur derrière.
    const seat = P(0.02, 0.44, z + 0.04), top = P(0.02, 0.44, z + 0.3);
    soup.add(cylinder(add(seat, [0, 0, -0.02]), seat, 0.066, sides(lod, 18), 0.003), LOOK.darkSteel, { bone: axle });
    spring(rig, `ressort AR ${side}`, { bone: axle, p: seat }, { bone: 0, p: top }, 0.056, 0.0062, 5.5, spec.look.spring, lod);
    soup.add(cylinder(top, add(top, [0, 0, 0.016]), 0.064, sides(lod, 18), 0.003), LOOK.underbody);
    const dl = P(-0.085, 0.54, z - 0.05), dh = P(-0.14, 0.46, z + 0.36);
    const L = len(sub(dh, dl));
    soup.add(beam(P(0, 0.54, z - 0.02), dl, 0.03, 0.02), LOOK.castIron, { bone: axle });
    shock(rig, `amortisseur AR ${side}`, { bone: axle, p: dl }, { bone: 0, p: dh }, spec, L - p.bump[1] - 0.06, p.bump[1] + p.rebound[1] + 0.1, 0.021, [-0.15, s * 0.1, 0.15], lod);
  }
  // La barre Panhard : de la caisse (à droite) au pont (à gauche).
  const b0: V3 = [x - 0.15, -0.47, z + 0.06], b1: V3 = [x - 0.15, 0.46, z + 0.03];
  const pan = rig.link('barre Panhard', { bone: 0, p: b0 }, { bone: axle, p: b1 }, [-0.25, 0, 0], { tolerance: 0.03 });
  soup.add(linkGeo(b0, b1, 0.012, lod), LOOK.darkSteel, { bone: pan });
  soup.add(beam([x, 0.46, z], b1, 0.04, 0.02), LOOK.castIron, { bone: axle });
  // L'arbre de transmission, de la boîte au pont : deux joints de cardan.
  const g0: V3 = [p.axleX[0] - 1.02, 0, z + 0.11], g1: V3 = [x + 0.26, 0, z + 0.008];
  const prop = rig.link('arbre de transmission', { bone: 0, p: g0 }, { bone: axle, p: g1 }, [0, 0, -0.12], { tolerance: 0.02, spin: (s) => (s.wheels[2].spin + s.wheels[3].spin) * 1.95 });
  soup.add(tube([g0, lerp3(g0, g1, 0.06), lerp3(g0, g1, 0.1), lerp3(g0, g1, 0.9), lerp3(g0, g1, 0.94), g1], (t) => (t < 0.1 || t > 0.9 ? 0.026 : 0.036), n), LOOK.steel, { bone: prop });
  for (const q of [g0, g1]) {
    soup.add(roundBox(0.03, 0.09, 0.026, 0.006, 1), LOOK.darkSteel, { m: translation(q), bone: prop });
    soup.add(roundBox(0.03, 0.026, 0.09, 0.006, 1), LOOK.darkSteel, { m: translation(q), bone: prop });
  }
}

function steering(rig: Rig, p: CarPhysics, spec: ChassisSpec, knuckles: number[], lod: Lod): void {
  const x = p.axleX[0], yt = p.halfTrack[0], z = p.wheelZ[0];
  const w = spec.wheels[0];
  const { mountY } = fitOf(w);
  const wishboneFront = p.suspension[0] === 'doubleWishbone';
  const dx = wishboneFront ? 0.12 : -0.118;
  const out = (s: number): V3 => (wishboneFront ? [x + dx, s * (yt + mountY - 0.11), z - 0.06] : [x + dx, s * (yt + mountY - 0.115), z]);
  const rackX = x + dx * 1.12, rackZ = wishboneFront ? z - 0.05 : z + 0.005;
  const inner = (s: number): V3 => [rackX, s * 0.28, rackZ];
  const anchors = [1, -1].map((s) => ({ bone: knuckles[s > 0 ? 0 : 1], p: out(s) }));
  const l0 = len(sub(out(1), inner(1)));
  // Chaque bout de la crémaillère se place pour que sa biellette garde sa longueur au braquage que donne la physique (l'épure d'Ackermann
  // sépare un peu les deux bouts : la barre, cachée dans son carter, prend l'écart). Le débattement, lui, ne la bouge pas.
  const racks = ([[0, 1], [1, -1]] as const).map(([k, s]) => rig.bone(`crémaillère ${s > 0 ? 'G' : 'D'}`, [0.18, 0, -0.04], (st, o) => {
    const c: V3 = [x, s * yt, z];
    const r = sub(out(s), c);
    const cs = Math.cos(st.wheels[k].steer), sn = Math.sin(st.wheels[k].steer);
    const b: V3 = [c[0] + r[0] * cs - r[1] * sn, c[1] + r[0] * sn + r[1] * cs, c[2] + r[2]];
    const i = inner(s);
    const d2 = l0 * l0 - (b[0] - i[0]) ** 2 - (b[2] - i[2]) ** 2;
    o.set(translation([0, b[1] - s * Math.sqrt(Math.max(d2, 1e-6)) - i[1], 0]));
  }));
  const n = sides(lod, 14);
  [1, -1].forEach((s, k) => rig.soup.add(cylinder([rackX, s * 0.02, rackZ], inner(s), 0.0125, n), LOOK.steel, { bone: racks[k] }));
  rig.soup.add(cylinder([rackX, 0.2, rackZ], [rackX, -0.2, rackZ], 0.027, n, 0.004), LOOK.alloy);
  rig.soup.add(cylinder([rackX - 0.02, 0.15, rackZ - 0.02], [rackX + 0.012, 0.15, rackZ + 0.06], 0.03, n, 0.004), LOOK.alloy);
  [1, -1].forEach((s, k) => {
    const id = rig.link(`biellette de direction ${s > 0 ? 'G' : 'D'}`, { bone: racks[k], p: inner(s) }, anchors[k], [0.12, s * 0.28, 0], { tolerance: 0.07 });
    rig.soup.add(linkGeo(inner(s), out(s), 0.0085, lod, { eye: 0.016 }), LOOK.steel, { bone: id });
    rig.soup.add(ball(out(s), 0.016, lod), LOOK.darkSteel, { bone: knuckles[k] });
    if (lod === 0) {
      const a: V3 = [rackX, s * 0.2, rackZ], b: V3 = add(inner(s), scale(norm(sub(out(s), inner(s))), 0.02));
      rig.soup.add(bellows(a, b, 0.028, 0.013, 6, lod), LOOK.rubber, { bone: 0, bone2: racks[k], weight: (q) => (Math.abs(q[1]) - 0.2) / 0.1 });
    }
  });
  // La colonne : du volant au pignon, par deux joints.
  const m = columnFrame(spec);
  const c0 = point(m, [0, 0, -0.05]), c1 = point(m, [0, 0, -0.42]);
  const pin: V3 = [rackX + 0.012, 0.15, rackZ + 0.065];
  const turn = (s: { steeringWheel: number }): number => -s.steeringWheel;
  const c = rig.link('colonne', { bone: 0, p: c0 }, { bone: 0, p: c1 }, [0, 0, 0.5], { spin: turn, tolerance: 0.001 });
  rig.soup.add(cylinder(c0, c1, 0.014, sides(lod, 10)), LOOK.darkSteel, { bone: c });
  const i = rig.link('arbre intermédiaire', { bone: 0, p: c1 }, { bone: 0, p: pin }, [0.08, 0, 0.1], { spin: turn, tolerance: 0.001 });
  rig.soup.add(cylinder(c1, pin, 0.011, sides(lod, 10)), LOOK.darkSteel, { bone: i });
  for (const q of [c1, pin]) rig.soup.add(roundBox(0.03, 0.03, 0.03, 0.006, 1), LOOK.darkSteel, { m: translation(q), bone: i });
}

function shafts(rig: Rig, p: CarPhysics, spec: ChassisSpec, axle: 0 | 1, lod: Lod): void {
  const x = p.axleX[axle], yt = p.halfTrack[axle], z = p.wheelZ[axle];
  const { mountY } = fitOf(spec.wheels[axle]);
  const { soup } = rig;
  const n = sides(lod, 16);
  const inX = axle === 0 && p.placement === 'front' ? x - 0.02 : x;
  for (const s of [1, -1]) {
    const i = axle * 2 + (s > 0 ? 0 : 1);
    const side = `${axle === 0 ? 'AV' : 'AR'} ${s > 0 ? 'G' : 'D'}`;
    const k = rig.bones.findIndex((b) => b.name === `fusée ${['AVG', 'AVD', 'ARG', 'ARD'][i]}`);
    const a: V3 = [inX, s * (axle === 0 ? 0.2 : 0.15), z + 0.012], b: V3 = [x, s * (yt + mountY - 0.135), z];
    // La bague intérieure tourne avec la roue, au bout du différentiel.
    const back = translation(scale(a, -1));
    const cup = rig.bone(`tulipe ${side}`, [axle === 0 ? 0.1 : -0.1, 0, 0], (st, o) => {
      mul(chain(translation(a), rotY(st.wheels[i].spin)), back, o);
    });
    soup.add(cylinder([a[0], a[1] - s * 0.05, a[2]], [a[0], a[1] + s * 0.035, a[2]], 0.043, n, 0.004), LOOK.darkSteel, { bone: cup });
    const sh = rig.link(`arbre de roue ${side}`, { bone: 0, p: a }, { bone: k, p: b }, [axle === 0 ? 0.12 : -0.12, s * 0.28, 0], { tolerance: 0.14, spin: (st) => s * st.wheels[i].spin });
    soup.add(rod(a, b, 0.0135, sides(lod, 10)), LOOK.steel, { bone: sh });
    // Le joint extérieur, sur la roue.
    const h = rig.bones.findIndex((q) => q.name === `roue ${['AVG', 'AVD', 'ARG', 'ARD'][i]}`);
    soup.add(cylinder(add(b, [0, -s * 0.02, 0]), add(b, [0, s * 0.05, 0]), 0.04, n, 0.005), LOOK.darkSteel, { bone: h });
    if (lod === 0) {
      const d = norm(sub(b, a));
      const i0 = add(a, scale(d, 0.035)), i1 = add(a, scale(d, 0.1)), o0 = add(b, scale(d, -0.09)), o1 = add(b, scale(d, -0.02));
      const w = (f: V3, t: V3) => (q: V3): number => ((q[0] - f[0]) * d[0] + (q[1] - f[1]) * d[1] + (q[2] - f[2]) * d[2]) / len(sub(t, f));
      soup.add(bellows(i0, i1, 0.04, 0.018, 4, lod), LOOK.rubber, { bone: 0, bone2: sh, weight: w(i0, i1) });
      soup.add(bellows(o0, o1, 0.018, 0.038, 4, lod), LOOK.rubber, { bone: sh, bone2: k, weight: w(o0, o1) });
    }
  }
  // Le différentiel, quand l'essieu n'a pas la boîte pour le porter.
  if (axle === 1 || p.placement !== 'front') {
    soup.add(transformed(revolve([[0.05, -0.14], [0.1, -0.09], [0.115, 0], [0.1, 0.09], [0.05, 0.14]], sides(lod, 22), { crease: 0.8 }), translation([x, 0, z + 0.012])), LOOK.alloy);
    soup.add(tube([[x, 0, z + 0.012], [x + (axle === 1 ? 0.2 : -0.2), 0, z + 0.02]], (t) => 0.08 - 0.035 * t, sides(lod, 16)), LOOK.alloy);
  }
}
