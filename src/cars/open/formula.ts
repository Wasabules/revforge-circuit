// La monoplace : une coque ouverte sur son pilote, un museau, des pontons, un capot moteur qui part de la prise d'air, deux ailerons, un fond plat et son
// diffuseur, quatre roues découvertes au bout de leurs triangles. Tout est placé d'après le montage que rend la bibliothèque. Deux époques, que dit le
// moteur : un V6 a l'arceau de tête, des flasques de roue et un aileron avant à quatre volets ; un V10, un museau haut, deux volets et des rayons.
import type { Lod } from '../body/kit.ts';
import { fixWinding } from '../body/details.ts';
import type { Chassis } from '../chassis/build.ts';
import { smoothPath } from '../chassis/parts.ts';
import { Rig, type Anchor } from '../chassis/rig.ts';
import { bar, cylinder, loft, prism, revolve, roundBox, transformed, tube, type Geo } from '../kit/geo.ts';
import { GLOW, LOOK, Soup, type Look, type SoupOptions } from '../kit/soup.ts';
import { add, aim, basis, chain, cross, identity, invertRigid, lerp3, mul, norm, rotX, rotY, rotZ, scale, sub, translation, type M4, type V3 } from '../kit/vec.ts';
import type { PaintSpec } from '../materials.ts';
import type { CarPhysics } from '../physics.ts';
import type { CarVisualState } from '../state.ts';
import { tyreProfile } from '../wheel/tyre.ts';
import { addHelmet, bend, hide } from './rider.ts';
import { cut, disc, facing, hull, onSection, raised, sectionRing, sectionsAt, sheet, spokes, strap, type Section, type Surf } from './shape.ts';

const CARBON: Look = { color: 0x101113, rough: 0.34, metal: 0.25 };
const MATT: Look = { color: 0x141517, rough: 0.7, metal: 0.05 };
const LINING: Look = { color: 0x0a0b0c, rough: 0.9, metal: 0, ao: 0.45 };
const PAD: Look = { color: 0x23262b, rough: 0.92, metal: 0, ao: 0.8 };
const RIM: Look = { color: 0x1a1b1e, rough: 0.35, metal: 0.8 };
const TITANIUM: Look = { color: 0x8d8a86, rough: 0.32, metal: 1 };
const INCONEL: Look = { color: 0x6d5a4b, rough: 0.36, metal: 1 };
const SUIT: Look = { color: 0xd9dcdf, rough: 0.85, metal: 0 };
const GLOVE: Look = { color: 0x16181b, rough: 0.7, metal: 0 };
const PLANK: Look = { color: 0x4a3a2a, rough: 0.85, metal: 0, ao: 0.5 };

const MIRROR: M4 = (() => {
  const m = identity();
  m[5] = -1;
  return m;
})();
const both = (f: (side: 1 | -1) => void): void => {
  f(1);
  f(-1);
};

/** Où sont les choses d'une monoplace, tirées du montage. */
interface Frame {
  modern: boolean;
  /** Le centre du casque, le volant (son centre, l'inclinaison de sa colonne). */
  head: V3;
  wheel: V3;
  tilt: number;
}
function frameOf(p: CarPhysics): Frame {
  return { modern: (p.preset.cylinders ?? 6) <= 6, head: [p.seat[0] - 0.09, 0, p.seat[2] - 0.028], wheel: [p.seat[0] + 0.4, 0, p.seat[2] - 0.2], tilt: 0.32 };
}

// ── Les profils d'aile ──

/** Une aile de course, retournée : le bord d'attaque à l'origine, la corde vers l'arrière, le ventre bombé vers le sol. */
function foil(chord: number, thick: number, camber: number, n: number): [number, number][] {
  const out: [number, number][] = [];
  const at = (t: number): [number, number] => {
    const y = 5 * thick * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1015 * t ** 4);
    return [y, -4 * camber * t * (1 - t)];
  };
  for (let k = 0; k <= n; k++) {
    const t = 0.5 * (1 + Math.cos((Math.PI * k) / n)), [h, c] = at(t);
    out.push([-t * chord, (c + h) * chord]);
  }
  for (let k = 1; k < n; k++) {
    const t = 0.5 * (1 - Math.cos((Math.PI * k) / n)), [h, c] = at(t);
    out.push([-t * chord, (c - h) * chord]);
  }
  return out;
}
interface Blade {
  y: number;
  x: number;
  z: number;
  chord: number;
  /** L'incidence (rad) : le bord de fuite monte. */
  angle: number;
}
function wing(stations: readonly Blade[], lod: Lod, thick = 0.09, camber = 0.07): Geo {
  const n = cut(lod, 9, 3);
  return fixWinding(loft(stations.map((s) => foil(s.chord, thick, camber, n).map(([x, z]): V3 => {
    const c = Math.cos(s.angle), k = Math.sin(s.angle);
    return [s.x + x * c + z * k, s.y, s.z - x * k + z * c];
  })), { caps: true, crease: 0.9 }));
}
/** Une plaque découpée dans le plan de côté (x, z), d'épaisseur t, à l'écart y. */
const plate = (poly: readonly (readonly [number, number])[], y: number, t: number): Geo => transformed(prism(poly, t, Math.min(0.002, t / 3)), basis([1, 0, 0], [0, 0, 1], [0, -1, 0], [0, y + t / 2, 0]));
/** Une lame de suspension : profilée, sa corde vers l'avant. */
const LENS: readonly (readonly [number, number])[] = [[-0.5, 0], [-0.3, 0.38], [0, 0.5], [0.32, 0.36], [0.5, 0], [0.32, -0.36], [0, -0.5], [-0.3, -0.38]];
const strut = (a: V3, b: V3, chord: number, thick: number): Geo => bar(a, b, LENS.map(([x, y]) => [x * chord, y * thick] as const), [1, 0, 0]);

// ── Les roues ──

function buildWheel(soup: Soup, lod: Lod, p: CarPhysics, a: 0 | 1, modern: boolean, m: M4, hub: number, knuckle: number): void {
  const radius = p.tyreRadius[a], width = p.tyreWidth[a], r = Math.min(p.rimRadius[a], radius - 0.09), w = 0.44 * width;
  const spin: SoupOptions = { m, bone: hub }, still: SoupOptions = { m, bone: knuckle };
  const profile = tyreProfile(radius, width, r, lod === 0 ? 11 : 5);
  soup.add(revolve(profile, cut(lod, 64, 14), { crease: 0.9 }), LOOK.rubber, spin);
  // Le repère de la gomme, une bande peinte sur le flanc.
  if (lod <= 2) {
    const side = profile.filter(([, y]) => y > 0).sort((u, v) => u[0] - v[0]);
    const at = (q: number): number => {
      for (let k = 1; k < side.length; k++) if (side[k][0] >= q) return side[k - 1][1] + ((side[k][1] - side[k - 1][1]) * (q - side[k - 1][0])) / Math.max(side[k][0] - side[k - 1][0], 1e-6);
      return side[side.length - 1][1];
    };
    const lo = r + 0.42 * (radius - r), hi = lo + 0.014;
    for (const from of [0.35, 0.35 + Math.PI]) soup.add(revolve([[lo, at(lo) + 0.0025], [hi, at(hi) + 0.0025]], cut(lod, 30, 8), { arc: [from, from + 2.3], crease: 1, flip: true }), { color: 0xe6c21f, rough: 0.6, metal: 0 }, spin);
  }
  const n = cut(lod, 52, 12);
  soup.add(revolve([[r + 0.004, -w - 0.004], [r + 0.004, -w + 0.004], [r - 0.012, -w + 0.012], [r - 0.018, 0], [r - 0.012, w - 0.012], [r + 0.004, w - 0.004], [r + 0.004, w + 0.004]], n, { crease: 0.6, flip: true }), RIM, spin);
  soup.add(revolve([[r - 0.004, w + 0.002], [r + 0.012, w + 0.004]], n, { crease: 1, flip: true }), RIM, spin);
  if (modern) {
    // Le flasque : un cône à peine creux, son bord clair.
    soup.add(facing(revolve([[0.04, w - 0.028], [0.6 * r, w - 0.012], [r - 0.006, w]], n, { crease: 1 }), [0, 1, 0]), CARBON, spin);
    if (lod <= 1) soup.add(facing(revolve([[0.8 * r, w - 0.0045], [0.86 * r, w - 0.003]], n, { crease: 1 }), [0, 1, 0]), { color: 0xc9ccd0, rough: 0.4, metal: 0.3 }, spin);
  } else {
    soup.add(spokes(lod === 3 ? 5 : 10, 0.03, r - 0.012, [0.016, 0.011], [0.013, 0.008], { steps: lod === 0 ? 4 : 2 }), { color: 0xb9a06a, rough: 0.34, metal: 0.9 }, { ...spin, m: chain(m, translation([0, w - 0.05, 0])) });
    if (lod <= 2) soup.add(facing(revolve([[0.03, w - 0.1], [r - 0.02, w - 0.1]], n, { crease: 1 }), [0, 1, 0]), LINING, spin);
  }
  // L'écrou central.
  soup.add(revolve([[0.001, w + 0.004], [0.022, w + 0.004], [0.03, w - 0.004], [0.046, w - 0.028], [0.05, w - 0.05]], cut(lod, 18, 6), { crease: 0.5, flip: true }), { color: a === 0 ? 0xb3121a : 0x1f4fa8, rough: 0.3, metal: 0.9 }, spin);
  if (lod === 3) return;
  // Le tambour de carbone qui enferme le frein, son écope, et le disque qu'on devine.
  const inside = -0.5 * width - 0.008;
  soup.add(revolve([[0.03, inside], [0.8 * r, inside], [0.86 * r, inside + 0.02], [0.88 * r, 0.1 * width]], n, { crease: 0.6, flip: true }), CARBON, still);
  if (lod <= 1) {
    soup.add(disc(0, 0.09, 0.14, 0.03, cut(lod, 40, 12)), { ...LOOK.castIron, glow: GLOW.heat }, spin);
    soup.add(roundBox(0.11, 0.05, 0.17, 0.018, 2), CARBON, { ...still, m: chain(m, translation([0.12, inside - 0.012, 0.01])) });
    soup.add(roundBox(0.004, 0.036, 0.145, 0.0015, 1), LOOK.cavity, { ...still, m: chain(m, translation([0.176, inside - 0.012, 0.01])) });
  }
}

export function buildFormula(p: CarPhysics, lod: Lod): { soups: Record<'paint' | 'accent' | 'trim' | 'glass' | 'lens' | 'rig' | 'blur', Soup>; chassis: Chassis } {
  const f = frameOf(p), { modern } = f, rig = new Rig(), rs = rig.soup;
  const paint = new Soup(), accent = new Soup(), trim = new Soup(), glass = new Soup(), lens = new Soup(), blur = new Soup();
  const full = lod <= 1;

  // ── Les roues et leurs trains ──
  const knuckles: number[] = [], hubs: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = i < 2 ? 0 : 1, s = i % 2 === 0 ? 1 : -1;
    const c: V3 = [p.axleX[a], s * p.halfTrack[a], p.wheelZ[a]], name = ['AVG', 'AVD', 'ARG', 'ARD'][i];
    const k = rig.knuckle(`fusée ${name}`, i, c, [a === 0 ? 0.35 : -0.35, s * 0.45, 0]), h = rig.hub(`roue ${name}`, i, c, [a === 0 ? 0.35 : -0.35, s * 0.9, 0]);
    knuckles.push(k);
    hubs.push(h);
    const m = s > 0 ? translation(c) : mul(translation(c), MIRROR);
    buildWheel(rs, lod, p, a, modern, m, h, k);
    const w = 0.44 * p.tyreWidth[a] + 0.004, r = Math.min(p.rimRadius[a], p.tyreRadius[a] - 0.09);
    if (lod <= 2) blur.add(facing(revolve([[0.05, w - 0.02], [0.6 * r, w - 0.008], [r - 0.006, w]], 36, { crease: 1 }), [0, 1, 0]), { color: modern ? 0x15161a : 0x6d5f42, rough: 0.4, metal: 0.7, glow: i }, { m, bone: k });
    const inner = p.halfTrack[a] - 0.5 * p.tyreWidth[a] + 0.03;
    const on = (x: number, y: number, z: number): V3 => [c[0] + x, s * y, c[2] + z];
    const outerUp: Anchor = { bone: k, p: on(-0.015, inner - 0.01, 0.125) }, outerLow: Anchor = { bone: k, p: on(0.01, inner + 0.01, -0.14) };
    // Les points d'attache sont sous la peau : la coque devant, la boîte derrière.
    const [upF, upR, lowF, lowR]: V3[] = a === 0
      ? [on(0.16, 0.1, 0.05), on(-0.36, 0.12, 0.1), on(0.22, 0.07, -0.04), on(-0.4, 0.12, -0.075)]
      : [on(0.4, 0.1, 0.11), on(-0.16, 0.05, 0.11), on(0.46, 0.1, -0.14), on(-0.18, 0.05, -0.14)];
    const lift: V3 = [0, s * 0.22, 0.05];
    const up = rig.arm(`triangle haut ${name}`, upF, upR, outerUp, lift, { tolerance: 0.2 }), low = rig.arm(`triangle bas ${name}`, lowF, lowR, outerLow, scale(lift, 0.8), { tolerance: 0.2 });
    const chord = full ? 0.055 : 0.05, t = 0.015;
    rs.add(strut(upF, outerUp.p, chord, t), CARBON, { bone: up }).add(strut(upR, outerUp.p, chord, t), CARBON, { bone: up });
    rs.add(strut(lowF, outerLow.p, chord, t), CARBON, { bone: low }).add(strut(lowR, outerLow.p, chord, t), CARBON, { bone: low });
    if (lod === 3) continue;
    // La poussée devant, le tirant derrière : son bout glisse sous la peau, vers le basculeur.
    const from: Anchor = a === 0 ? { bone: k, p: on(0.005, inner - 0.03, -0.1) } : { bone: k, p: on(0, inner - 0.03, 0.09) };
    const to: Anchor = { bone: 0, p: a === 0 ? on(-0.1, 0.05, 0.1) : on(0.22, 0.05, -0.12) };
    const push = rig.link(`${a === 0 ? 'poussoir' : 'tirant'} ${name}`, from, to, [0, s * 0.3, 0.08], { stretch: false });
    rs.add(strut(from.p, to.p, 0.036, 0.014), CARBON, { bone: push });
    // La biellette de direction, ou de pince.
    const rack: Anchor = { bone: 0, p: a === 0 ? on(0.2, 0.1, 0.06) : on(-0.24, 0.05, -0.02) }, eye: Anchor = { bone: k, p: a === 0 ? on(0.13, inner - 0.02, 0.055) : on(-0.14, inner - 0.02, -0.02) };
    const tie = rig.link(`biellette ${name}`, rack, eye, [0.1, s * 0.3, 0], { tolerance: 0.2 });
    rs.add(strut(rack.p, eye.p, 0.034, 0.013), CARBON, { bone: tie });
    if (a === 1) {
      const box: Anchor = { bone: 0, p: on(0.02, 0.08, 0) }, wheel: Anchor = { bone: k, p: on(0, inner + 0.02, 0) };
      const shaft = rig.link(`arbre ${name}`, box, wheel, [0, s * 0.35, 0], { tolerance: 0.2, spin: (q) => s * q.wheels[i].spin });
      rs.add(cylinder(box.p, wheel.p, 0.021, cut(lod, 14, 6)), LOOK.darkSteel, { bone: shaft });
    }
  }

  // ── Le museau et la coque ──
  const tip = p.front - 0.09, nose = modern ? 0.25 : 0.36;
  const satin = LOOK.satin, around = cut(lod, 34, 10);
  const body: Section[] = [
    { x: tip + 0.004, z: nose, w: 0.012, up: 0.005, down: 0.005, e: 2.2 }, { x: tip, z: nose, w: 0.05, up: 0.02, down: 0.022, e: 2.4 }, { x: tip - 0.035, z: nose + 0.004, w: 0.085, up: 0.036, down: 0.036, e: 2.5 }, { x: tip - 0.26, z: nose + 0.03, w: 0.11, up: 0.058, down: 0.055, e: 2.7 },
    { x: 2.0, z: 0.36 + 0.4 * (nose - 0.25), w: 0.145, up: 0.09, down: 0.09, e: 2.9 }, { x: 1.55, z: 0.405, w: 0.19, up: 0.13, down: 0.15, e: 3 }, { x: 1.2, z: 0.43, w: 0.228, up: 0.155, down: 0.23, e: 3 },
    { x: 0.95, z: 0.44, w: 0.262, up: 0.17, down: 0.3, e: 3 }, { x: 0.7, z: 0.45, w: 0.3, up: 0.18, down: 0.35, e: 3 }, { x: 0.4, z: 0.46, w: 0.325, up: 0.2, down: 0.38, e: 3.1 },
    { x: 0.05, z: 0.47, w: 0.33, up: 0.215, down: 0.39, e: 3 }, { x: -0.2, z: 0.48, w: 0.31, up: 0.215, down: 0.4, e: 2.8 }, { x: -0.45, z: 0.48, w: 0.265, up: 0.17, down: 0.4, e: 2.6 }, { x: -0.75, z: 0.46, w: 0.19, up: 0.1, down: 0.36, e: 2.4 },
  ];
  // La coque : une seule peau du museau au baquet, ouverte sur le pilote entre `mouth.front` et `mouth.rear`.
  const slices = sectionsAt(body, 240), mouth = { front: 0.8, rear: -0.17, half: 0.232 };
  const at = (x: number): Section => {
    let j = 1;
    while (j < slices.length - 1 && slices[j].x > x) j++;
    const a = slices[j - 1], b = slices[j], g = Math.min(1, Math.max(0, (a.x - x) / Math.max(a.x - b.x, 1e-9))), m = (u: number, v: number): number => u + (v - u) * g;
    return { x, z: m(a.z, b.z), w: m(a.w, b.w), up: m(a.up, b.up), down: m(a.down, b.down), e: m(a.e ?? 2.4, b.e ?? 2.4) };
  };
  const tub = (x: number, v: number): V3 => {
    const s = at(x), t = (2 * x - mouth.front - mouth.rear) / (mouth.front - mouth.rear), e = s.e ?? 2.4;
    const half = Math.abs(t) < 1 ? Math.min(0.98, (mouth.half * (1 - Math.abs(t) ** 2.6) ** (1 / 2.6)) / s.w) : 0;
    const open = Math.atan2(half, (1 - half ** e) ** (1 / e));
    return onSection(s, Math.PI / 2 + open + v * (2 * Math.PI - 2 * open));
  };
  const outward = (q: V3): V3 => [q[0] > tip - 0.02 ? 1 : 0, q[1], q[2] - 0.42];
  // Des pas courts autour de l'ouverture et au bout du museau, longs entre les deux.
  const stops: number[] = [], pave = (a: number, b: number, n: number): void => {
    for (let k = 0; k < n; k++) stops.push(a + ((b - a) * k) / n);
  };
  pave(tip + 0.004, tip - 0.05, cut(lod, 6, 2));
  pave(tip - 0.05, mouth.front + 0.02, cut(lod, 30, 7));
  pave(mouth.front + 0.02, mouth.rear - 0.02, cut(lod, 46, 8));
  pave(mouth.rear - 0.02, -0.75, cut(lod, 8, 3));
  stops.push(-0.75);
  const skinAt = (x: number, n: number): V3[] => Array.from({ length: n + 1 }, (_, k) => tub(x, k / n));
  paint.add(facing(loft(stops.map((x) => skinAt(x, around)), { closed: false, crease: 0.9 }), outward), satin);
  trim.add(sheet((u, v) => {
    const q = tub(0.9 - 1.15 * u, v);
    return lerp3([q[0], 0, 0.42], q, 0.9);
  }, cut(lod, 30, 6), cut(lod, 22, 8), (q) => scale(outward(q), -1), 0.9), LINING);
  // Une bande de l'autre teinte, du bout du museau au baquet.
  const band: Surf = (u, v) => onSection(at(tip - 0.03 - (tip - 0.03 - 1.02) * u), Math.PI / 2 + (v - 0.5) * (1.1 - 0.55 * u));
  accent.add(sheet(raised(band, 0.0018, [0, 0, 1]), cut(lod, 26, 7), cut(lod, 8, 3), [0, 0, 1], 0.9), satin);
  // Le bourrelet autour de l'ouverture, et l'appui de tête.
  const rim: V3[] = [];
  for (const side of [0, 1]) for (let k = 0; k <= 40; k++) {
    const x = mouth.front - 0.002 + (mouth.rear - mouth.front + 0.004) * (0.5 - 0.5 * Math.cos((Math.PI * (side === 0 ? k : 40 - k)) / 40));
    rim.push(tub(x, side));
  }
  if (lod <= 2) trim.add(tube(rim.filter((_, k) => k % (lod === 0 ? 1 : 3) === 0), 0.011, cut(lod, 10, 5), { closed: true }), CARBON);
  if (lod <= 2) {
    const [hx, , hz] = f.head, pad = smoothPath([[hx + 0.24, 0.205, hz - 0.12], [hx + 0.08, 0.2, hz - 0.075], [hx - 0.09, 0.185, hz - 0.055], [hx - 0.19, 0.1, hz - 0.045], [hx - 0.21, 0, hz - 0.04]], 4);
    trim.addBoth(tube(pad, (t) => 0.034 + 0.02 * t, cut(lod, 12, 5)), PAD);
  }

  // ── Le capot moteur, de la prise d'air à la boîte ──
  const top = p.height - 0.004;
  const cover: Section[] = [
    { x: -0.135, z: top - 0.1, w: 0.092, up: 0.092, down: 0.074, e: 2.3 }, { x: -0.2, z: top - 0.13, w: 0.112, up: 0.128, down: 0.12, e: 2.2 }, { x: -0.42, z: 0.62, w: 0.2, up: top - 0.62, down: 0.4, e: 2 }, { x: -0.8, z: 0.56, w: 0.25, up: top - 0.6, down: 0.4, e: 1.9 },
    { x: -1.2, z: 0.49, w: 0.215, up: modern ? 0.3 : 0.34, down: 0.36, e: 1.9 }, { x: -1.6, z: 0.42, w: 0.15, up: modern ? 0.23 : 0.27, down: 0.28, e: 2 }, { x: -1.95, z: 0.38, w: 0.105, up: 0.17, down: 0.19, e: 2.2 }, { x: -2.13, z: 0.37, w: 0.085, up: 0.12, down: 0.14, e: 2.4 },
  ];
  paint.add(hull(cover, cut(lod, 40, 10), around), satin);
  const disk = (s: Section, k: number, dx: number): Geo => {
    const ring = (q: number): V3[] => sectionRing({ ...s, x: s.x + dx, w: s.w * q, up: s.up * q, down: s.down * q }, cut(lod, 24, 8));
    return facing(loft([ring(k), ring(0.02)], { crease: 1 }), [Math.sign(dx), 0, 0]);
  };
  trim.add(disk(cover[0], 0.84, 0.002), LOOK.cavity);
  // La caméra au-dessus de la prise d'air.
  if (lod <= 2) trim.add(roundBox(0.13, 0.2, 0.035, 0.012, 2), { color: 0xe0b018, rough: 0.4, metal: 0 }, { m: translation([-0.27, 0, top - 0.018]) });
  if (modern && lod <= 2) paint.add(plate([[-0.95, 0.82], [-1.75, 0.58], [-1.98, 0.5], [-2.02, 0.72], [-1.86, 0.765], [-1.25, 0.85]], 0, 0.008), satin);

  // ── Les pontons ──
  const pod: Section[] = modern
    ? [{ x: 0.5, y: 0.5, z: 0.5, w: 0.2, up: 0.1, down: 0.09, e: 4 }, { x: 0.42, y: 0.505, z: 0.48, w: 0.232, up: 0.135, down: 0.14, e: 3.8 }, { x: 0.1, y: 0.48, z: 0.43, w: 0.27, up: 0.185, down: 0.22, e: 3.2 }, { x: -0.4, y: 0.42, z: 0.38, w: 0.29, up: 0.19, down: 0.27, e: 2.8 }, { x: -0.9, y: 0.32, z: 0.33, w: 0.25, up: 0.16, down: 0.25, e: 2.6 }, { x: -1.35, y: 0.2, z: 0.28, w: 0.17, up: 0.12, down: 0.2, e: 2.6 }, { x: -1.7, y: 0.12, z: 0.26, w: 0.1, up: 0.08, down: 0.18, e: 2.6 }]
    : [{ x: 0.42, y: 0.48, z: 0.42, w: 0.2, up: 0.15, down: 0.2, e: 4 }, { x: 0.34, y: 0.49, z: 0.4, w: 0.232, up: 0.185, down: 0.26, e: 3.8 }, { x: 0, y: 0.47, z: 0.37, w: 0.25, up: 0.2, down: 0.28, e: 3.4 }, { x: -0.5, y: 0.42, z: 0.34, w: 0.25, up: 0.2, down: 0.27, e: 3.2 }, { x: -1, y: 0.33, z: 0.3, w: 0.21, up: 0.17, down: 0.23, e: 3 }, { x: -1.4, y: 0.2, z: 0.27, w: 0.15, up: 0.12, down: 0.2, e: 2.8 }, { x: -1.7, y: 0.12, z: 0.25, w: 0.09, up: 0.08, down: 0.17, e: 2.6 }];
  const side = hull(pod, cut(lod, 32, 9), cut(lod, 26, 9));
  accent.addBoth(side, satin);
  trim.addBoth(disk(pod[0], 0.88, 0.003), LOOK.cavity);
  if (full) {
    // Les ouïes, et le radiateur derrière les entrées.
    for (let k = 0; k < 5; k++) trim.addBoth(roundBox(0.018, 0.17, 0.006, 0.0025, 1), LOOK.cavity, { m: chain(translation([-0.36 - 0.075 * k, 0.4 - 0.014 * k, 0.571 - 0.012 * k]), rotX(-0.1), rotY(0.22)) });
    if (!modern) trim.addBoth(tube([[-0.05, 0.6, 0.5], [-0.09, 0.61, 0.62], [-0.13, 0.62, 0.69]], 0.036, 12), CARBON);
  }
  // Les déflecteurs devant les pontons.
  if (lod <= 2) for (let k = 0; k < (modern ? 4 : 2); k++) {
    const x = modern ? 0.98 - 0.11 * k : 1.15 - 0.4 * k, h = modern ? 0.3 - 0.03 * k : 0.34 - 0.06 * k, y = modern ? 0.4 + 0.075 * k : 0.38 + 0.2 * k;
    const blade: Surf = (u, v) => [x - (modern ? 0.1 : 0.3) * u - 0.03 * v, y + 0.1 * u * u + 0.02 * v, 0.06 + h * v * (1 - 0.25 * u)];
    trim.addBoth(sheet(raised(blade, 0.002, [0, 1, 0]), 6, 5, [0, 1, 0]), CARBON);
    trim.addBoth(sheet(raised(blade, 0.002, [0, -1, 0]), 6, 5, [0, -1, 0]), CARBON);
  }

  // ── Le fond plat, sa planche, le diffuseur ──
  const edge: [number, number][] = [[1.08, 0.2], [0.92, 0.46], [0.62, 0.72], [0.4, 0.755], [-1.18, 0.755], [-1.36, 0.66], [-1.46, 0.5], [-2.1, 0.5]];
  const deck: [number, number][] = [...edge.map(([x, y]) => [x, -y] as [number, number]).reverse(), ...edge];
  trim.add(transformed(fixWinding(prism(deck, 0.014, 0.003)), translation([0, 0, 0.045])), MATT);
  if (lod <= 1) trim.add(roundBox(2.7, 0.3, 0.01, 0.004, 1), PLANK, { m: translation([-0.3, 0, 0.036]) });
  const ramp: Surf = (u, v) => [-1.5 - 0.88 * u, -0.5 + v, 0.05 + 0.2 * u ** 1.5];
  trim.add(sheet(ramp, 8, 2, [0, 0, -1]), MATT).add(sheet(raised(ramp, 0.006, [0, 0, 1]), 8, 2, [0, 0, 1]), CARBON);
  for (const y of lod <= 1 ? [0.498, 0.33, 0.16] : [0.498]) trim.addBoth(plate([[-1.5, 0.046], [-2.38, 0.075], [-2.38, 0.25], [-2.1, 0.15], [-1.8, 0.09]], y, 0.006), CARBON);

  // ── L'aileron avant ──
  const tipY = 0.94, flaps = modern ? 4 : 2, lead = p.front - 0.012;
  const main = (y: number): Blade => {
    const q = Math.abs(y) / tipY, mid = Math.max(0, 1 - Math.abs(y) / 0.24);
    return { y, x: lead - 0.05 * q - (modern ? 0 : 0.03) * mid, z: 0.082 + (modern ? 0.012 : 0.05) * mid * (2 - mid), chord: modern ? 0.17 : 0.26, angle: 0.05 * (1 - mid) + 0.02 };
  };
  const span = cut(lod, 24, 6);
  accent.add(wing(Array.from({ length: 2 * span + 1 }, (_, k) => main(-tipY + (tipY * k) / span)), lod), satin);
  for (let k = 1; k < flaps; k++) {
    const root = modern ? 0.15 : 0.22, steps = cut(lod, 12, 3);
    const blade = (y: number): Blade => {
      const q = (y - root) / (tipY - root), x = lead - 0.05 * (y / tipY) - (modern ? 0.13 : 0.215) * k;
      return { y, x: x - 0.02 * q, z: 0.088 + (modern ? 0.03 : 0.045) * k + 0.004 * k * k, chord: modern ? 0.15 - 0.008 * k : 0.15, angle: (modern ? 0.13 + 0.13 * k : 0.42) * (0.45 + 0.55 * Math.min(1, q * 2.5)) };
    };
    (k === flaps - 1 ? paint : trim).addBoth(wing(Array.from({ length: steps + 1 }, (_, i) => blade(root + ((tipY - root) * i) / steps)), lod), k === flaps - 1 ? satin : CARBON);
  }
  accent.addBoth(plate(modern ? [[lead, 0.05], [lead - 0.02, 0.13], [lead - 0.3, 0.25], [lead - 0.53, 0.255], [lead - 0.55, 0.05]] : [[lead - 0.02, 0.045], [lead - 0.03, 0.2], [lead - 0.4, 0.24], [lead - 0.5, 0.23], [lead - 0.52, 0.045]], tipY + 0.004, 0.009), satin);
  // Les deux mâts qui le tiennent sous le museau.
  trim.addBoth(plate([[lead - 0.06, 0.1], [lead - 0.11, nose - 0.01], [lead - 0.33, nose + 0.02], [lead - 0.21, 0.1]], modern ? 0.075 : 0.085, 0.01), CARBON);

  // ── L'aileron arrière ──
  const half = 0.47, back = p.rear + 0.012;
  const plane = (x: number, z: number, chord: number, angle: number): Geo => wing([-half, -0.24, 0, 0.24, half].map((y): Blade => ({ y, x, z, chord, angle })), lod, 0.1, 0.09);
  accent.add(plane(back + 0.44, 0.805, 0.27, 0.1), satin);
  paint.add(plane(back + 0.2, 0.845, 0.2, 0.5), satin);
  trim.add(plane(back + 0.42, 0.44, 0.17, 0.3), CARBON);
  accent.addBoth(plate([[back + 0.5, 0.42], [back + 0.55, 0.62], [back + 0.55, p.height - 0.02], [back + 0.5, p.height], [back + 0.01, p.height], [back, p.height - 0.03], [back + 0.03, 0.66], [back + 0.14, 0.42]], half + 0.006, 0.01), satin);
  if (lod <= 2) {
    // Le col de cygne, de la boîte au plan principal.
    trim.addBoth(strap(smoothPath([[-2.0, 0.06, 0.46], [-2.1, 0.06, 0.66], [-2.17, 0.06, 0.86], [-2.26, 0.06, 0.885], [-2.36, 0.06, 0.825]], 3), 0.012, 0.05), CARBON);
    if (full) for (let k = 0; k < 4; k++) trim.addBoth(roundBox(0.12, 0.004, 0.007, 0.0015, 1), LOOK.cavity, { m: translation([back + 0.42, half + 0.0125, 0.9 - 0.022 * k]) });
  }
  // La structure d'absorption, et le feu de pluie.
  trim.add(hull([{ x: -2.05, z: 0.35, w: 0.075, up: 0.07, down: 0.08, e: 3 }, { x: -2.35, z: 0.345, w: 0.055, up: 0.05, down: 0.055, e: 3 }, { x: back + 0.17, z: 0.345, w: 0.045, up: 0.04, down: 0.045, e: 3 }], cut(lod, 8, 3), cut(lod, 18, 8)), CARBON);
  const lamp: Look = { color: 0xff1a10, rough: 0.3, metal: 0, glow: lod === 3 ? GLOW.farTail : GLOW.tail }, stop: Look = { ...lamp, glow: lod === 3 ? GLOW.farTail : GLOW.stop };
  trim.add(roundBox(0.012, 0.06, 0.06, 0.004, 1), stop, { m: translation([back + 0.163, 0, 0.345]) });
  if (lod <= 2) for (const s of [1, -1]) trim.add(roundBox(0.01, 0.006, 0.13, 0.002, 1), lamp, { m: translation([back + 0.02, s * (half + 0.006), 0.77]) });

  // ── L'échappement : du capot à la bouche que place la physique ──
  for (const o of p.outlets) {
    const [x, y, z] = o.at, r = o.radius, n = cut(lod, 22, 8);
    const path = smoothPath([[x + 0.75, 0.6 * y, z - 0.06], [x + 0.35, y, z - 0.015], [x, y, z]], 4);
    trim.add(tube(path, r, n, { caps: false }), INCONEL).add(facing(tube(path.slice(-5), r - 0.004, n, { caps: false }), (q) => [0, y - q[1], z - q[2]]), LINING);
    trim.add(facing(revolve([[r - 0.004, 0], [r, 0]], n, { crease: 1 }), [0, 1, 0]), TITANIUM, { m: chain(translation([x, y, z]), rotZ(Math.PI / 2)) });
    trim.add(facing(revolve([[0.001, 0], [r - 0.004, 0]], n, { crease: 1 }), [0, 1, 0]), LOOK.cavity, { m: chain(translation([x + 0.14, y, z - 0.004]), rotZ(Math.PI / 2)) });
  }

  // ── Les rétroviseurs, le saute-vent ──
  if (lod <= 2) both((s) => {
    trim.add(tube(smoothPath([[0.66, s * 0.27, 0.6], [0.67, s * 0.4, 0.66], [0.67, s * 0.48, 0.685]], 3), 0.007, 8), CARBON);
    accent.add(roundBox(0.05, 0.19, 0.062, 0.018, 2), satin, { m: translation([0.67, s * 0.52, 0.695]) });
    trim.add(roundBox(0.003, 0.165, 0.045, 0.001, 1), LOOK.mirror, { m: translation([0.6435, s * 0.52, 0.695]) });
  });
  if (!modern) {
    const screen: Surf = (u, v) => {
      const a = (v - 0.5) * 2.5, r = 0.225;
      return [0.6 + 0.2 * Math.cos(a) - 0.1 * u, r * Math.sin(a), 0.615 + 0.075 * u * Math.cos(0.7 * a)];
    };
    glass.addBoth(sheet(screen, 4, cut(lod, 14, 6), [1, 0, 0.3]), { color: 0x14181b, rough: 0.05, metal: 0 });
  }

  // ── L'arceau de tête ──
  if (modern) {
    const hoop = smoothPath([[-0.33, 0.215, 0.61], [-0.16, 0.255, 0.71], [0.06, 0.262, 0.775], [0.34, 0.245, 0.835], [0.6, 0.165, 0.868], [0.725, 0.06, 0.872], [0.74, 0, 0.872]], lod === 0 ? 5 : 2);
    trim.addBoth(tube(hoop, 0.024, cut(lod, 14, 6)), MATT);
    trim.add(strap([[0.74, 0, 0.866], [0.8, 0, 0.79], [0.88, 0, 0.7], [0.94, 0, 0.6]], (t) => 0.026 + 0.016 * t, 0.06), MATT);
  }

  // ── Le pilote et son volant ──
  buildDriver(rig, lod, f, modern);
  const steeringWheel = rig.bones.findIndex((b) => b.name === 'volant');
  return { soups: { paint, accent, trim, glass, lens, rig: rs, blur }, chassis: { rig, knuckles, hubs, steeringWheel, driver: 0 } };
}

/** Le volant d'une monoplace ne fait pas un tour : les mains n'y lâchent rien. */
export const turnOf = (steeringWheel: number): number => 1.9 * Math.tanh(steeringWheel / 1.9);

function buildDriver(rig: Rig, lod: Lod, f: Frame, modern: boolean): void {
  const rs = rig.soup, t = f.tilt;
  const z: V3 = [-Math.cos(t), 0, Math.sin(t)], x: V3 = [Math.sin(t), 0, Math.cos(t)];
  // Le repère du volant : x vers son haut, y vers la gauche, z vers le pilote.
  const face = basis(x, [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]], z, f.wheel), unface = invertRigid(face);
  const turned = (s: CarVisualState): M4 => chain(face, rotZ(turnOf(s.steeringWheel)));
  const wheel = rig.bone('volant', [0, 0, 0.5], (s, out) => {
    mul(turned(s), unface, out);
  });
  const o: SoupOptions = { m: face, bone: wheel };
  // La planche, ses poignées, son écran, ses boutons.
  rs.add(roundBox(0.115, 0.2, 0.026, 0.012, lod === 0 ? 3 : 1), CARBON, o);
  for (const s of [1, -1]) rs.add(tube(smoothPath([[0.055, s * 0.09, 0.002], [0.05, s * 0.128, 0.008], [0, s * 0.138, 0.012], [-0.055, s * 0.12, 0.008], [-0.06, s * 0.085, 0.002]], 3), 0.0155, cut(lod, 12, 5)), GLOVE, o);
  if (lod <= 1) {
    rs.add(roundBox(0.05, 0.095, 0.004, 0.0015, 1), { color: 0x9fd0ff, rough: 0.1, metal: 0, glow: GLOW.dash }, { ...o, m: chain(face, translation([0.018, 0, 0.014])) });
    const colors = [0xd23b2a, 0x2f9b4a, 0x2b62c4, 0xe0b018, 0xe8eaec, 0xe07a18];
    for (let k = 0; k < 6; k++) rs.add(cylinder([0.03 - 0.034 * (k % 3), (k < 3 ? 1 : -1) * 0.074, 0.012], [0.03 - 0.034 * (k % 3), (k < 3 ? 1 : -1) * 0.074, 0.021], 0.0085, 12, 0.002), { color: colors[k], rough: 0.5, metal: 0 }, o);
    for (const k of [-1, 0, 1]) rs.add(cylinder([-0.035, 0.034 * k, 0.012], [-0.035, 0.034 * k, 0.022], 0.011, 14, 0.002), { color: colors[k + 2], rough: 0.5, metal: 0.2 }, o);
  }
  rs.add(cylinder(f.wheel, add(f.wheel, scale(z, -0.3)), 0.02, 10), LOOK.darkSteel);
  // Le tableau, dans l'ombre de la coque.
  if (lod <= 1) rs.add(roundBox(0.03, 0.3, 0.1, 0.012, 1), MATT, { m: translation([f.wheel[0] + 0.16, 0, f.wheel[2] - 0.04]) });

  // Le buste, dans son baquet.
  const [hx, , hz] = f.head;
  rs.add(hull([{ x: hx + 0.3, z: hz - 0.47, w: 0.14, up: 0.07, down: 0.1 }, { x: hx + 0.16, z: hz - 0.38, w: 0.17, up: 0.1, down: 0.12 }, { x: hx + 0.03, z: hz - 0.27, w: 0.2, up: 0.1, down: 0.14 }, { x: hx - 0.06, z: hz - 0.22, w: 0.17, up: 0.08, down: 0.14 }, { x: hx - 0.1, z: hz - 0.22, w: 0.09, up: 0.05, down: 0.1 }], cut(lod, 14, 5), cut(lod, 18, 8)), SUIT);
  if (lod <= 1) for (const s of [1, -1]) rs.add(strap(smoothPath([[hx - 0.08, s * 0.075, hz - 0.13], [hx + 0.04, s * 0.085, hz - 0.155], [hx + 0.15, s * 0.07, hz - 0.255], [hx + 0.28, s * 0.03, hz - 0.36]], 3), 0.05, 0.006), GLOVE);
  // Le cou et le casque : la tête penche dans les virages, et le freinage la pousse.
  const neck: V3 = [hx - 0.01, 0, hz - 0.15], lean = { side: 0 };
  const head = rig.bone('tête', [0, 0, 0.6], (s, out) => {
    lean.side = Math.max(-0.3, Math.min(0.3, turnOf(s.steeringWheel) * 0.2));
    mul(chain(translation(neck), rotZ(0.6 * lean.side), rotX(-0.5 * lean.side)), translation(scale(neck, -1)), out);
    if (s.inside) hide(out, neck);
  });
  rs.add(tube([[hx - 0.02, 0, hz - 0.2], [hx, 0, hz - 0.06]], 0.062, cut(lod, 14, 6)), SUIT, { bone: head });
  addHelmet(rs, lod, { m: translation(f.head), bone: head }, { helmet: modern ? 0xe8b81c : 0xeceded, stripe: modern ? 0x14161a : 0x1f4fa8 });

  // Les bras : des mains qui tiennent les poignées, des coudes qui suivent.
  const upper = 0.29, fore = 0.27;
  both((s) => {
    const shoulder: V3 = [hx + 0.01, s * 0.185, hz - 0.21], pole: V3 = [-0.1, s * 0.75, -0.65];
    const grip = (q: M4): V3 => {
      const g: V3 = [0.0, s * 0.136, 0.03];
      return [q[0] * g[0] + q[4] * g[1] + q[8] * g[2] + q[12], q[1] * g[0] + q[5] * g[1] + q[9] * g[2] + q[13], q[2] * g[0] + q[6] * g[1] + q[10] * g[2] + q[14]];
    };
    const rest = bend(shoulder, grip(face), upper, fore, pole), side: V3 = [0, s, 0];
    const now = { ...rest };
    const a0 = invertRigid(aim(shoulder, rest.mid, side)), b0 = invertRigid(aim(rest.mid, rest.end, side));
    const arm = rig.bone(`bras ${s > 0 ? 'G' : 'D'}`, [0, 0, 0.5], (q, out) => {
      Object.assign(now, bend(shoulder, grip(turned(q)), upper, fore, pole));
      mul(aim(shoulder, now.mid, side), a0, out);
    });
    const low = rig.bone(`avant-bras ${s > 0 ? 'G' : 'D'}`, [0, 0, 0.5], (_q, out) => {
      mul(aim(now.mid, now.end, side), b0, out);
    });
    const n = cut(lod, 14, 6);
    rs.add(tube([shoulder, lerp3(shoulder, rest.mid, 0.5), rest.mid], (k) => 0.058 - 0.014 * k, n), SUIT, { bone: arm });
    rs.add(tube([rest.mid, lerp3(rest.mid, rest.end, 0.4), rest.end], (k) => 0.044 - 0.012 * k, n), SUIT, { bone: low });
    const d = norm(sub(rest.end, rest.mid)), across = norm(sub([0, 1, 0], scale(d, d[1])));
    rs.add(hull([{ x: 0, z: 0, w: 0.026, up: 0.02, down: 0.02 }, { x: 0.03, z: 0, w: 0.036, up: 0.026, down: 0.026 }, { x: 0.07, z: -0.004, w: 0.038, up: 0.026, down: 0.028 }, { x: 0.1, z: -0.012, w: 0.026, up: 0.016, down: 0.02 }], cut(lod, 8, 4), n), GLOVE, { bone: low, m: basis(d, across, cross(d, across), add(rest.end, scale(d, -0.045))) });
  });
}

export const FORMULA_PAINTS: PaintSpec[] = [
  { name: 'rouge', color: 0xb00f17, metal: 0.05, flake: 0.2, accent: 0xe6e8ea },
  { name: 'nuit', color: 0x101a3c, metal: 0.3, flake: 0.6, accent: 0xd8a51c },
  { name: 'argent', color: 0xa9afb5, metal: 0.8, flake: 1, accent: 0x0e1f1d },
  { name: 'orange', color: 0xe26a10, metal: 0.05, flake: 0.3, accent: 0x16181b },
  { name: 'vert', color: 0x0c4a38, metal: 0.4, flake: 0.8, accent: 0xc7d93a },
  { name: 'blanc', color: 0xe6e8ea, metal: 0.05, flake: 0.2, accent: 0x1c4fb0 },
];
