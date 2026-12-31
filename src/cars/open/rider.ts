// Le pilote d'une moto : un squelette posé à chaque image sur ce que la physique dit de lui (où est son buste, s'il est couché sur le réservoir, quel
// pied touche terre, l'angle du guidon), et une combinaison que ses os portent. Ses mains suivent le guidon et ses pieds les repose-pieds : les coudes et
// les genoux se calculent. Un pantin (render/ragdoll.ts) peut donner ses articulations à sa place, après une chute.
import type { Lod } from '../body/kit.ts';
import type { Rig } from '../chassis/rig.ts';
import { ellipsoid, loft, roundBox, transformed, tube, type Geo } from '../kit/geo.ts';
import { LOOK, type Look, type Soup, type SoupOptions } from '../kit/soup.ts';
import { add, aim, basis, chain, cross, dist, dot, invertRigid, len, lerp3, mul, norm, point, rotX, rotY, rotZ, scale, sub, translation, type M4, type V3 } from '../kit/vec.ts';
import { fixWinding } from '../body/details.ts';
import { cut, raised, sheet } from './shape.ts';

/** Ce que le dessin lit du pilote (repère de la moto, positif à gauche et vers l'avant). */
export interface RiderVisual {
  /** L'inclinaison de la moto (rad), et son assiette (rad, le nez en l'air). */
  lean: number;
  pitch: number;
  lateral: number;
  forward: number;
  /** Couché sur le réservoir (0 à 1). */
  tuck: number;
  /** Combien chaque pied a quitté son repose-pied pour la terre (0 à 1) : gauche, droit. */
  feet: [number, number];
  /** Son poids en arrière (1) ou en avant (−1). */
  shift: number;
  /** Ses articulations données telles quelles, dans le repère de la moto : il ne tient plus rien. */
  joints: Joints | null;
}
export const restRider = (): RiderVisual => ({ lean: 0, pitch: 0, lateral: 0, forward: 0, tuck: 0, feet: [0, 0], shift: 0, joints: null });

/** Les articulations, dans l'ordre de `JOINTS`. */
export const JOINTS = ['pelvis', 'neck', 'head', 'shoulderL', 'elbowL', 'wristL', 'shoulderR', 'elbowR', 'wristR', 'hipL', 'kneeL', 'ankleL', 'toeL', 'hipR', 'kneeR', 'ankleR', 'toeR'] as const;
export type JointName = (typeof JOINTS)[number];
export type Joints = Record<JointName, V3>;

/** Un adulte de 1,77 m (m) : buste, bras, avant-bras jusqu'au poignet, cuisse, jambe jusqu'à la cheville. */
export const BODY = { torso: 0.5, upperArm: 0.3, forearm: 0.285, thigh: 0.445, shin: 0.44, shoulder: 0.185, hip: 0.095, neck: 0.175, foot: 0.17 } as const;

/** Où la moto le reçoit : la selle (le milieu des hanches), les poignées guidon droit, l'axe de direction, les repose-pieds. */
export interface Perch {
  hip: V3;
  /** Le milieu de la poignée gauche, guidon droit. */
  grip: V3;
  /** Un point de l'axe de direction, et sa direction. */
  pivot: V3;
  axis: V3;
  /** Le repose-pied gauche, sous la plante. */
  peg: V3;
  /** Où le pied gauche se pose à terre (x, y). */
  ground: readonly [number, number];
  /** L'inclinaison du buste et celle de la nuque (rad au-dessus de l'horizontale), assis puis couché ; sans elles, celles d'une sportive. */
  torso?: readonly [number, number];
  nod?: readonly [number, number];
  /** Faux : les genoux restent serrés dans un virage (un tablier devant, un plancher dessous). */
  knees?: boolean;
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, a: number, b: number): number => Math.min(Math.max(v, a), b);
const smooth = (t: number): number => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

/** Tourne p autour d'une droite. */
export function around(p: V3, on: V3, axis: V3, angle: number): V3 {
  const r = sub(p, on), c = Math.cos(angle), s = Math.sin(angle);
  return add(on, add(add(scale(r, c), scale(cross(axis, r), s)), scale(axis, dot(axis, r) * (1 - c))));
}

/** Le coude ou le genou : entre deux bouts, à `a` du premier et `b` du second, du côté de `pole`. Trop loin, le membre se tend vers sa cible. */
export function bend(from: V3, to: V3, a: number, b: number, pole: V3): { mid: V3; end: V3 } {
  const d = sub(to, from), l = Math.max(len(d), 1e-4), reach = Math.min(l, (a + b) * 0.999);
  const u = scale(d, 1 / l), end = add(from, scale(u, reach));
  const along = (a * a - b * b + reach * reach) / (2 * reach);
  const off = Math.sqrt(Math.max(a * a - along * along, 0));
  const side = sub(pole, scale(u, dot(pole, u)));
  return { mid: add(add(from, scale(u, along)), scale(norm(side), off)), end };
}

const SPORT_TORSO = [0.66, 0.15] as const, SPORT_NOD = [1.12, 0.42] as const;
/** Les articulations d'un pilote qui conduit. `steer` : l'angle du guidon. */
export function seated(k: Perch, r: RiderVisual, steer: number): Joints {
  const back = Math.max(-r.forward, 0) + 0.05 * Math.max(r.shift, 0), hang = r.lateral;
  const tuck = clamp(r.tuck, 0, 1) * (1 - Math.max(r.feet[0], r.feet[1]));
  const pelvis: V3 = [k.hip[0] + 0.55 * r.forward - 0.07 * tuck - 0.04 * Math.max(r.shift, 0), 0.85 * hang, k.hip[2] - 0.3 * Math.abs(hang) - 0.02 * tuck];
  const angle = mix(...(k.torso ?? SPORT_TORSO), tuck) + 1.6 * back + 0.32 * Math.max(r.feet[0], r.feet[1]) - 0.35 * Math.max(r.forward, 0);
  const sway = clamp(0.55 * hang + 0.03 * r.lean, -0.13, 0.13);
  const along = norm([Math.cos(angle), sway / BODY.torso, Math.sin(angle)]);
  const neck = add(pelvis, scale(along, BODY.torso));
  const nod = mix(...(k.nod ?? SPORT_NOD), tuck) + 0.4 * back;
  // La tête reste plus droite que la moto, et regarde vers l'intérieur du virage.
  const head = add(neck, scale(norm([Math.cos(nod), 0.42 * clamp(r.lean, -1, 1), Math.sin(nod)]), BODY.neck));
  const across = norm(sub([0, 1, 0.22 * clamp(-r.lean, -1, 1) * 0.5], scale(along, along[1])));
  const j = { pelvis, neck, head } as Joints;
  const open = k.knees === false ? 0 : clamp((Math.abs(r.lean) - 0.42) / 0.45, 0, 1);
  for (const [s, side] of [[1, 'L'], [-1, 'R']] as const) {
    const shoulder = add(add(neck, scale(across, s * BODY.shoulder)), add(scale(along, -0.045), [0, 0, -0.012]));
    const grip = around([k.grip[0], s * k.grip[1], k.grip[2]], k.pivot, k.axis, steer);
    const wrist = add(grip, around([-0.062, -s * 0.004, 0.03], [0, 0, 0], k.axis, steer));
    const arm = bend(shoulder, wrist, BODY.upperArm, BODY.forearm, [-0.35, s * mix(0.75, 0.35, tuck), -0.75]);
    j[`shoulder${side}`] = shoulder;
    j[`elbow${side}`] = arm.mid;
    j[`wrist${side}`] = arm.end;
    const hip = add(pelvis, [0.02, s * BODY.hip, -0.01]);
    const peg: V3 = [k.peg[0] - 0.075, s * k.peg[1], k.peg[2] + 0.092], down = r.feet[s > 0 ? 0 : 1];
    // Le sol sous ce pied, dans le repère de la moto qui penche et qui pique.
    const y = s * k.ground[1], floor = y * Math.tan(clamp(r.lean, -0.35, 0.35)) - (k.ground[0] - 0) * Math.tan(clamp(r.pitch, -0.3, 0.3));
    const ground: V3 = [k.ground[0], y, floor + 0.092];
    const t = smooth(down), target = add(lerp3(peg, ground, t), [0.05 * Math.sin(Math.PI * t), s * 0.06 * Math.sin(Math.PI * t), 0]);
    // Le genou du côté du virage s'ouvre ; l'autre serre le réservoir.
    const inside = s * r.lean > 0 ? open : 0;
    const leg = bend(hip, target, BODY.thigh, BODY.shin, [1, s * mix(0.2 + 0.1 * tuck, 1.15, inside), mix(0.3, 0.05, inside)]);
    j[`hip${side}`] = hip;
    j[`knee${side}`] = leg.mid;
    j[`ankle${side}`] = leg.end;
    const flat = norm([1, s * mix(0.1, 0.5, inside), mix(-0.1, 0, t)]);
    j[`toe${side}`] = add(leg.end, add(scale(flat, BODY.foot), [0, 0, -0.055]));
  }
  return j;
}

const LEATHER: Look = { color: 0x15161a, rough: 0.46, metal: 0, ao: 0.95 };
const PANEL: Look = { color: 0xd8dadc, rough: 0.42, metal: 0, ao: 0.95 };
const GUARD: Look = { color: 0x3b3e44, rough: 0.35, metal: 0.2 };
const GLOVE: Look = { color: 0x0e0f11, rough: 0.6, metal: 0 };
const SLIDER: Look = { color: 0xc8322a, rough: 0.4, metal: 0 };
export interface Outfit {
  helmet: number;
  stripe: number;
  /** En tenue de ville : ni combinaison, ni bosse, ni patins aux genoux. */
  town?: { jacket: Look; trousers: Look; shoes: Look; gloves: Look };
}

/** Le casque intégral, dans le repère de la tête : x devant, z vers le haut, l'origine entre les oreilles. */
export function addHelmet(soup: Soup, lod: Lod, o: SoupOptions, outfit: Outfit): void {
  const shell = (u: number, v: number): V3 => {
    const a = -Math.PI + 2 * Math.PI * u, b = -1.32 + 2.89 * v;
    const front = Math.max(0, Math.cos(a)), low = smooth(-b / 1.2);
    // Un ovale allongé ; devant et en bas, la mentonnière avance ; la nuque se relève.
    const r = 1 / Math.sqrt((Math.cos(b) * Math.cos(a) / 0.142) ** 2 + (Math.cos(b) * Math.sin(a) / 0.122) ** 2 + (Math.sin(b) / 0.135) ** 2);
    const x = r * Math.cos(b) * Math.cos(a) + 0.036 * front * low, y = r * Math.cos(b) * Math.sin(a) * (1 - 0.12 * low), z = r * Math.sin(b);
    return [x, y, Math.max(z, -0.118 + 0.03 * (1 - front))];
  };
  const out = (p: V3): V3 => norm(p);
  soup.add(sheet(shell, cut(lod, 34, 8), cut(lod, 20, 6), out, 2), { color: outfit.helmet, rough: 0.16, metal: 0 }, o);
  if (lod === 3) return;
  // La visière, une bande, le becquet et l'ouverture de menton.
  const visor = (u: number, v: number): V3 => shell(0.5 + (u - 0.5) * (0.46 - 0.05 * Math.abs(v - 0.5)), 0.405 + 0.2 * v);
  soup.add(sheet(raised(visor, 0.003, out), cut(lod, 22, 6), cut(lod, 8, 3), out, 2), { color: 0x06080a, rough: 0.05, metal: 0.4 }, o);
  const band = (u: number, v: number): V3 => shell(0.5 + 0.46 * (v - 0.5) * (0.3 + 0.3 * u), 0.66 + 0.33 * u);
  soup.add(sheet(raised(band, 0.0022, out), cut(lod, 12, 4), cut(lod, 6, 2), out, 2), { color: outfit.stripe, rough: 0.18, metal: 0 }, o);
  if (lod > 1) return;
  if (!outfit.town) soup.add(roundBox(0.085, 0.13, 0.026, 0.012, 2), { color: outfit.helmet, rough: 0.16, metal: 0 }, { ...o, m: chain(o.m ?? translation([0, 0, 0]), translation([-0.112, 0, 0.082]), rotY(-0.42)) });
  const vent = (u: number, v: number): V3 => shell(0.5 + (u - 0.5) * 0.09, 0.14 + 0.05 * v);
  soup.add(sheet(raised(vent, 0.002, out), 6, 2, out, 2), { color: 0x08090a, rough: 0.7, metal: 0 }, o);
}

/** Le repère d'un membre : z le long de lui, x au plus près de `hint`. */
const along = (a: V3, b: V3, hint: V3): M4 => aim(a, b, hint);

interface Limb {
  name: string;
  a: JointName;
  b: JointName;
}
const LIMBS: readonly Limb[] = [
  { name: 'bras G', a: 'shoulderL', b: 'elbowL' }, { name: 'avant-bras G', a: 'elbowL', b: 'wristL' }, { name: 'bras D', a: 'shoulderR', b: 'elbowR' }, { name: 'avant-bras D', a: 'elbowR', b: 'wristR' },
  { name: 'cuisse G', a: 'hipL', b: 'kneeL' }, { name: 'jambe G', a: 'kneeL', b: 'ankleL' }, { name: 'cuisse D', a: 'hipR', b: 'kneeR' }, { name: 'jambe D', a: 'kneeR', b: 'ankleR' },
  { name: 'pied G', a: 'ankleL', b: 'toeL' }, { name: 'pied D', a: 'ankleR', b: 'toeR' },
];

/** La gauche du buste : ses épaules, sinon le côté de la moto. */
const leftOf = (j: Joints): V3 => norm(sub(j.shoulderL, j.shoulderR));
function torsoFrame(j: Joints): M4 {
  return along(j.pelvis, j.neck, leftOf(j));
}
function pelvisFrame(j: Joints): M4 {
  return along(j.pelvis, j.neck, norm(sub(j.hipL, j.hipR)));
}
/** La tête regarde devant elle ; lâchée, elle suit le buste. */
function headFrame(j: Joints, r: RiderVisual): M4 {
  const up = norm(sub(j.head, j.neck));
  if (r.joints) {
    const y = leftOf(j), x = norm(cross(y, up));
    return basis(x, norm(cross(up, x)), up, j.head);
  }
  return chain(translation(j.head), rotZ(0.4 * clamp(r.lean, -1, 1)), rotX(0.45 * clamp(r.lean, -1, 1)), rotY(clamp(r.pitch, -0.4, 0.7) * 0.55));
}
/** La main tient la poignée : elle tourne avec le guidon ; lâchée, elle prolonge l'avant-bras. */
function handFrame(j: Joints, r: RiderVisual, side: 'L' | 'R', steer: number, axis: V3): M4 {
  const wrist = j[`wrist${side}`], fore = norm(sub(wrist, j[`elbow${side}`]));
  if (r.joints) return basis(fore, norm(cross([0, 0, 1], fore)), norm(cross(fore, norm(cross([0, 0, 1], fore)))), wrist);
  const x = around([0.93, 0, -0.36], [0, 0, 0], axis, steer), y = around([0, 1, 0], [0, 0, 0], axis, steer);
  return basis(x, y, norm(cross(x, y)), wrist);
}

/** Un os dont rien ne doit se voir : tout y est ramené en un point. */
export function hide(out: M4, at: V3): void {
  for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) out[k] = 0;
  for (const k of [0, 1, 2]) out[12 + k] = at[k];
}

/** Le pilote sur son squelette : ses os s'ajoutent à ceux de la moto. `steer` : l'angle du guidon dans l'état dessiné. */
export function buildRider(rig: Rig, lod: Lod, perch: Perch, outfit: Outfit, steerOf: (s: Parameters<Parameters<Rig['bone']>[2]>[0]) => number): void {
  const { soup } = rig, { town } = outfit;
  const jacket = town?.jacket ?? LEATHER, trousers = town?.trousers ?? LEATHER, gloves = town?.gloves ?? GLOVE, shoes = town?.shoes ?? GLOVE;
  const rest = restRider(), home = seated(perch, rest, 0);
  let now = home;
  let visual = rest, steer = 0, inside = false;
  const lift: V3 = [-0.1, 0, 0.75];
  /** Un os rigide : son repère du moment contre celui du repos. */
  const carry = (name: string, frame: () => M4): number => {
    const back = invertRigid(frame());
    return rig.bone(name, lift, (_s, out) => {
      mul(frame(), back, out);
    });
  };
  const pelvis = (() => {
    const back = invertRigid(pelvisFrame(home));
    return rig.bone('bassin', lift, (s, out) => {
      visual = s.rider ?? rest;
      steer = steerOf(s);
      inside = s.inside === true;
      now = visual.joints ?? seated(perch, visual, steer);
      mul(pelvisFrame(now), back, out);
    });
  })();
  const chest = carry('buste', () => torsoFrame(now));
  const head = (() => {
    const back = invertRigid(headFrame(home, rest));
    return rig.bone('tête', lift, (_s, out) => {
      mul(headFrame(now, visual), back, out);
      // Vu par ses yeux, elle ne se dessine pas : ramenée à un point, au cou.
      if (inside) hide(out, now.neck);
    });
  })();
  const limb = Object.fromEntries(LIMBS.map((l) => [l.name, carry(l.name, () => along(now[l.a], now[l.b], leftOf(now)))])) as Record<string, number>;
  const hands = (['L', 'R'] as const).map((side) => carry(side === 'L' ? 'main G' : 'main D', () => handFrame(now, visual, side, steer, perch.axis)));

  const round = cut(lod, 14, 5);
  // Le buste, de l'entrejambe au cou : des sections en travers de lui.
  const t = torsoFrame(home);
  const profile = [[-0.12, 0.13, 0.1, 0.0], [-0.06, 0.168, 0.128, 0], [0.05, 0.166, 0.122, 0], [0.17, 0.15, 0.108, 0], [0.3, 0.178, 0.125, 0.004], [0.4, 0.196, 0.122, 0.006], [0.455, 0.178, 0.1, 0.006], [0.5, 0.095, 0.08, 0.008], [0.545, 0.066, 0.068, 0.014]] as const;
  const ring = ([z, w, d, y]: readonly [number, number, number, number], n: number, grow = 0): V3[] => Array.from({ length: n }, (_, k) => {
    const a = (2 * Math.PI * k) / n, c = Math.cos(a), s = Math.sin(a), e = 2 / 2.5;
    return point(t, [(w + grow) * Math.sign(c) * Math.abs(c) ** e, y + (d + grow) * Math.sign(s) * Math.abs(s) ** e, z]);
  });
  const onBack = (q: V3): number => smooth((dot(sub(q, home.pelvis), norm(sub(home.neck, home.pelvis))) - 0.02) / 0.16);
  soup.add(fixWinding(loft(profile.map((s) => ring(s, cut(lod, 22, 8))), { caps: true, crease: 2 })), jacket, { bone: pelvis, bone2: chest, weight: onBack });
  // Le dos est vers les y négatifs du repère du buste ou l'inverse : on le lit sur la verticale.
  const up = t[6] > 0 ? 1 : -1;
  const m = (p: V3, ...r: M4[]): M4 => chain(t, translation(p), ...r);
  if (lod <= 2) {
    // La bosse dans le dos, les épaules, une bande claire sur la poitrine et les flancs.
    if (!town) soup.add(ellipsoid(0.072, 0.052, 0.15, cut(lod, 14, 6), cut(lod, 10, 4)), LEATHER, { m: m([0, up * 0.105, 0.43]), bone: chest });
    for (const s of [1, -1]) {
      const at = s > 0 ? home.shoulderL : home.shoulderR;
      // L'arrondi du cuir par-dessus sa coque ; en ville, l'épaule est d'un seul tenant avec la manche.
      if (!town) soup.add(ellipsoid(0.076, 0.074, 0.07, cut(lod, 14, 6), cut(lod, 8, 4)), jacket, { m: translation(at), bone: chest });
      if (lod <= 1 && !town) soup.add(ellipsoid(0.056, 0.03, 0.05, cut(lod, 14, 6), cut(lod, 8, 4)), GUARD, { m: translation(add(at, [0, s * 0.046, 0.016])), bone: chest });
    }
    const stripe = (u: number, v: number): V3 => {
      // Une bande tout autour, plus haute dans le dos que sur le ventre.
      const a = 2 * Math.PI * v, high = 0.04 * Math.sin(a) * up, z = 0.2 + high + 0.075 * u, q = (z - 0.17) / 0.13;
      const w = mix(0.15, 0.178, clamp(q, 0, 1)) + 0.005, d = mix(0.108, 0.125, clamp(q, 0, 1)) + 0.005;
      const c = Math.cos(a), s = Math.sin(a), e = 2 / 2.5;
      return point(t, [w * Math.sign(c) * Math.abs(c) ** e, 0.002 + d * Math.sign(s) * Math.abs(s) ** e, z]);
    };
    const mid = lerp3(home.pelvis, home.neck, 0.45);
    if (!town) soup.add(sheet(stripe, 5, cut(lod, 30, 10), (p) => sub(p, mid), 2), PANEL, { bone: chest });
  }
  if (town && lod <= 1) {
    // La fermeture, l'ourlet et le col d'un blouson.
    const face = (z: number, grow: number): V3 => {
      const k = Math.max(1, profile.findIndex((q) => q[0] >= z)), [a, b] = [profile[k - 1], profile[k]], f = (z - a[0]) / (b[0] - a[0]);
      return point(t, [0, mix(a[3], b[3], f) - up * (mix(a[2], b[2], f) + grow), z]);
    };
    soup.add(tube(Array.from({ length: 12 }, (_, k) => face(mix(-0.03, 0.47, k / 11), 0.001)), 0.0042, 6), LOOK.satin, { bone: pelvis, bone2: chest, weight: onBack });
    for (const [q, thick] of [[profile[1], 0.0065], [profile[7], 0.0075]] as const) {
      const loop = ring(q, cut(lod, 30, 12), 0.002);
      soup.add(tube([...loop, loop[0]], thick, 8, { closed: false, crease: 2 }), { ...jacket, color: 0x33271c }, { bone: q === profile[1] ? pelvis : chest });
    }
  }
  addHelmet(soup, lod, { m: headFrame(home, rest), bone: head }, outfit);
  // Le cou.
  soup.add(tube([lerp3(home.neck, home.head, -0.1), lerp3(home.neck, home.head, 0.6)], 0.058, round, { crease: 2 }), jacket, { bone: chest, bone2: head, weight: 0.4 });

  /** Un membre d'un seul tenant, plié en son milieu : chaque point suit l'os dont il est le plus près, et les deux au pli. */
  const member = (a: V3, b: V3, c: V3, radii: readonly number[], bones: [number, number], look: Look, caps = true): void => {
    const n = lod === 0 ? 7 : lod === 1 ? 5 : 3, path: V3[] = [];
    for (let k = 0; k <= n; k++) path.push(lerp3(a, b, k / n));
    // Le pli s'arrondit : son sommet est un peu en dedans des deux os.
    path[n] = lerp3(path[n], lerp3(path[n - 1], lerp3(b, c, 1 / n), 0.5), 0.25);
    for (let k = 1; k <= n; k++) path.push(lerp3(b, c, k / n));
    const r = (x: number): number => {
      const q = x * (radii.length - 1), i = Math.min(Math.floor(q), radii.length - 2);
      return mix(radii[i], radii[i + 1], smooth(q - i) * 0.5 + (q - i) * 0.5);
    };
    const bisector = norm(add(norm(sub(b, a)), norm(sub(c, b))));
    soup.add(tube(path, r, round, { caps, crease: 2 }), look, { bone: bones[0], bone2: bones[1], weight: (p) => smooth(0.5 + dot(sub(p, b), bisector) / 0.11) });
  };
  for (const side of ['L', 'R'] as const) {
    const s = side === 'L' ? 1 : -1, tag = side === 'L' ? 'G' : 'D';
    const j = (n: string): V3 => home[`${n}${side}` as JointName];
    const ua = limb[`bras ${tag}`], fa = limb[`avant-bras ${tag}`], th = limb[`cuisse ${tag}`], sh = limb[`jambe ${tag}`], ft = limb[`pied ${tag}`];
    if (town) {
      const half = lerp3(j('shoulder'), j('elbow'), 0.5);
      member(lerp3(home.neck, home.pelvis, 0.09), j('shoulder'), half, [0.05, 0.062, 0.071, 0.067, 0.062], [chest, ua], jacket, false);
      member(half, j('elbow'), j('wrist'), [0.062, 0.058, 0.053, 0.053, 0.052, 0.045, 0.036], [ua, fa], jacket, false);
    } else member(j('shoulder'), j('elbow'), j('wrist'), [0.066, 0.06, 0.05, 0.051, 0.052, 0.043, 0.034], [ua, fa], jacket);
    member(j('hip'), j('knee'), j('ankle'), [0.098, 0.096, 0.08, 0.066, 0.066, 0.06, 0.047], [th, sh], trousers);
    const hand = hands[side === 'L' ? 0 : 1], wrist = j('wrist');
    soup.add(ellipsoid(0.056, 0.044, 0.034, cut(lod, 12, 5), cut(lod, 8, 4)), gloves, { m: chain(handFrame(home, rest, side, 0, perch.axis), translation([0.035, 0, 0.004])), bone: hand });
    if (lod <= 1) {
      // Les doigts autour de la poignée, le pouce, la manchette, les coques.
      for (let k = 0; k < 4; k++) {
        const y = -0.032 + 0.021 * k, f = handFrame(home, rest, side, 0, perch.axis);
        soup.add(tube([[0.05, y, 0.022], [0.088, y, 0.012], [0.098, y, -0.018], [0.076, y, -0.04]].map((p) => point(f, p as V3)), 0.0105, cut(lod, 7, 4), { crease: 2 }), gloves, { bone: hand });
      }
      soup.add(tube([lerp3(j('elbow'), wrist, 0.72), lerp3(j('elbow'), wrist, 1.02)], (x) => 0.044 - 0.003 * x, round, { crease: 0.6 }), town ? jacket : GLOVE, { bone: fa });
    }
    if (lod <= 1 && !town) {
      const elbow = add(j('elbow'), scale(norm(sub(j('elbow'), lerp3(j('shoulder'), wrist, 0.5))), 0.034));
      soup.add(ellipsoid(0.03, 0.03, 0.045, 10, 6), GUARD, { m: along(elbow, j('wrist'), [0, 1, 0]), bone: fa });
      // Le genou : sa coque devant, son patin dehors.
      const knee = j('knee'), hip = j('hip'), ankle = j('ankle'), front = norm(sub(knee, lerp3(hip, ankle, 0.5)));
      soup.add(ellipsoid(0.042, 0.05, 0.075, 12, 8), GUARD, { m: basis(front, norm(cross(norm(sub(hip, ankle)), front)), norm(cross(front, norm(cross(norm(sub(hip, ankle)), front)))), add(knee, scale(front, 0.03))), bone: sh });
      soup.add(ellipsoid(0.045, 0.017, 0.05, 12, 6), SLIDER, { m: translation(add(add(knee, scale(front, 0.012)), [0, s * 0.066, -0.02])), bone: sh });
      const out = (q: V3): V3 => sub(q, lerp3(knee, hip, 0.5));
      const flash = (from: V3, to: V3, r0: number, r1: number, u0: number, u1: number, wide: number): ((u: number, v: number) => V3) => {
        const f = along(from, to, [0, 1, 0]), l = dist(from, to);
        return (u, v) => {
          const a = (s > 0 ? 0 : Math.PI) + (v - 0.5) * wide * (0.45 + 0.55 * u), r = mix(r0, r1, u);
          return point(f, [r * Math.cos(a), r * Math.sin(a), l * mix(u0, u1, u)]);
        };
      };
      soup.add(sheet(flash(hip, knee, 0.103, 0.086, 0.16, 0.66, 1.5), 6, 6, out, 2), PANEL, { bone: th });
      const middle = lerp3(j('shoulder'), j('elbow'), 0.5);
      soup.add(sheet(flash(j('shoulder'), j('elbow'), 0.0675, 0.0545, 0.2, 0.8, 1.7), 5, 6, (q) => sub(q, middle), 2), PANEL, { bone: ua });
    }
    // La botte : tige, coque et semelle.
    const ankle = j('ankle'), toe = j('toe');
    soup.add(tube([lerp3(j('knee'), ankle, 0.45), lerp3(j('knee'), ankle, 0.8), ankle], (x) => 0.066 - 0.012 * x, round, { crease: 2 }), town ? trousers : GLOVE, { bone: sh });
    soup.add(bootGeo(ankle, toe, lod), shoes, { bone: ft });
  }
}

/** Un pied : du talon à la pointe, posé sur sa semelle. */
function bootGeo(ankle: V3, toe: V3, lod: Lod): Geo {
  const forward = norm(sub(toe, add(ankle, [0, 0, -0.055]))), left = norm(cross([0, 0, 1], forward)), up = cross(forward, left);
  const f = basis(forward, left, up, ankle);
  const stations = [[-0.085, 0.026, 0.0, -0.07], [-0.07, 0.036, 0.03, -0.085], [-0.01, 0.043, 0.055, -0.085], [0.05, 0.045, 0.005, -0.083], [0.11, 0.048, -0.022, -0.08], [0.16, 0.04, -0.035, -0.078], [0.185, 0.02, -0.045, -0.072]] as const;
  const n = cut(lod, 12, 6);
  return transformed(fixWinding(loft(stations.map(([x, w, top, low]) => Array.from({ length: n }, (_, k): V3 => {
    const a = (2 * Math.PI * k) / n, c = Math.cos(a), s = Math.sin(a), e = 2 / 2.8;
    return [x, w * Math.sign(c) * Math.abs(c) ** e, (top + low) / 2 + ((top - low) / 2) * Math.sign(s) * Math.abs(s) ** e];
  })), { caps: true, crease: 1.1 })), f);
}
