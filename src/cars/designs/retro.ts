import { constant, mix, ramp, soft, spline, type Fn } from '../kit/curve.ts';
import { polygon, smax, type Field } from '../kit/field.ts';
import { GLOW, LOOK, type Look } from '../kit/soup.ts';
import type { CarPhysics } from '../physics.ts';
import { BodyKit, type Lod } from '../body/kit.ts';
import { blade, columnsOf, contour, doorMirror, grille, handle, lamp, LENS, lightPanel, plate, projector, rowsOf, wiper } from '../body/details.ts';
import { cylinder } from '../kit/geo.ts';
import { wheelCenterOf } from '../cabin/cabin.ts';
import { BLACK, box2, doorCut, screen, sideWindows } from './common.ts';
import { discRadius, type BuiltDesign, type Design } from './design.ts';

/**
 * Le coupé des années 80 : trois volumes au cordeau, capot et coffre plats, pavillon haut et vitré sur des montants minces, nez droit à
 * quatre phares carrés et calandre à lames, pare-chocs rapportés à baguette, joncs chromés, bandeau de feux à côtes, quatre roues à fentes.
 */
function build(p: CarPhysics, lod: Lod): BuiltDesign {
  const xf = p.front, xr = p.rear, hw = p.width / 2, H = p.height;
  const [fa, ra] = p.axleX;
  // Les pare-chocs dépassent la caisse : c'est eux que mesure la longueur.
  const nf = xf - 0.085, nr = xr + 0.085;
  const belt: Fn = spline([[1.0, 0.885], [0, 0.9], [-1.0, 0.915], [xr, 0.925]]);
  const edge: Fn = soft([[xf, 0.62], [fa, 0.655], [0.8, 0.665], [0.6, 0.635], [0.12, 0.545], [-0.3, 0.53], [-0.72, 0.535], [-1.1, 0.61], [-1.35, 0.645], [xr, 0.63]], 0.05);
  const roof: Fn = spline([[0.2, H - 0.045], [0, H - 0.015], [-0.3, H], [-0.65, H - 0.012], [-0.95, H - 0.05]]);
  const line: Fn = spline([[xf, 0.715], [fa, 0.735], [0, 0.755], [ra, 0.775], [xr, 0.785]]);
  const kit = new BodyKit(
    p,
    {
      width: p.width,
      lower: {
        plan: spline([[xf, 0.77], [fa, 0.79], [0.4, 0.796], [-0.6, 0.798], [ra, 0.795], [xr, 0.765]]),
        shoulder: line,
        tuck: constant(0.05),
        sill: 0.19,
        tuckPow: 2.4,
        lean: constant(0.1),
        leanPow: 1.5,
        creases: [{ z: line, depth: soft([[nf, 0.008], [fa, 0.012], [ra, 0.012], [nr, 0.008]], 0.1), width: 0.05, soft: 0.0025 }],
        flares: [
          { x: fa, z: p.wheelZ[0] + 0.02, r: 0.36, amp: hw - 0.797, width: 0.13, lip: 0.004 },
          { x: ra, z: p.wheelZ[1] + 0.02, r: 0.345, amp: hw - 0.8, width: 0.13, lip: 0.004 },
        ],
        rocker: { z: constant(0.27), slope: 0.5, soft: 0.02 },
        deck: spline([[xf, 0.8], [nf - 0.1, 0.815], [fa, 0.865], [0.75, 0.9], [0, 0.915], [-1.1, 0.925], [-1.5, 0.925], [xr, 0.915]]),
        crown: spline([[xf, 0.03], [fa, 0.035], [0, 0.02], [xr, 0.025]]),
        crests: [
          { y: constant(0.655), h: soft([[nf, 0.004], [fa, 0.012], [0.7, 0.006], [0.4, 0]], 0.1), w: constant(0.045) },
          { y: constant(0.3), h: soft([[nf, 0], [nf - 0.2, 0.006], [0.9, 0.012], [0.7, 0]], 0.06), w: constant(0.05) },
        ],
        nose: spline([[0.15, nf - 0.06], [0.28, nf - 0.02], [0.4, nf - 0.008], [0.6, nf], [0.8, nf + 0.004], [0.9, nf]]),
        noseBow: constant(0.1),
        noseBowPow: 2.6,
        tail: spline([[0.15, nr + 0.05], [0.3, nr + 0.012], [0.45, nr + 0.004], [0.7, nr], [0.95, nr + 0.03]]),
        tailBow: constant(0.085),
        tailBowPow: 2.8,
        bottom: soft([[xf, 0.22], [xf - 0.3, 0.19], [fa, 0.18], [ra, 0.18], [xr + 0.3, 0.2], [xr, 0.24]], 0.1),
        rTop: constant(0.055),
        rNose: spline([[0.2, 0.07], [0.7, 0.06], [0.82, 0.03]]),
        rTail: spline([[0.2, 0.07], [0.7, 0.06], [0.9, 0.035]]),
        rNoseTop: 0.1,
        rTailTop: 0.1,
        rBottom: 0.04,
      },
      house: {
        half: spline([[1.0, 0.7], [0.2, 0.715], [-0.6, 0.715], [-1.3, 0.69], [xr, 0.66]]),
        belt,
        tumble: constant(0.36),
        curve: 0.09,
        roof,
        roofCrown: 0.055,
        front: { base: [0.72, 0.905], top: [0.06, H - 0.04], bow: 0.12, half: 0.65, sag: 0.016 },
        back: { base: [-1.28, 0.93], top: [-0.8, H - 0.04], bow: 0.1, half: 0.62, sag: 0.014 },
        rCant: 0.055,
        rFront: 0.045,
        rBack: 0.05,
        blend: (x) => mix(0.05, 0.014, ramp(-0.6, 0.2, x)),
        skirt: 0.16,
      },
    },
    {
      edge,
      belt,
      cabin: (x) => ramp(0.85, 0.6, x) * ramp(-1.4, -1.1, x),
      frontEdge: (y) => nf - 0.04 - 0.09 * (y / 0.65) ** 2,
      rearEdge: (y) => nr + 0.045 + 0.085 * (y / 0.65) ** 2,
      bottom: soft([[xf, 0.22], [xf - 0.3, 0.195], [fa, 0.185], [ra, 0.185], [xr + 0.3, 0.2], [xr, 0.24]], 0.1),
      rows: [constant(0.265), constant(0.275), (x) => line(x) - 0.05, (x) => line(x) - 0.012, (x) => line(x) - 0.003, line, (x) => line(x) + 0.012],
      frontRows: [constant(0.36), constant(0.55), constant(0.7)],
      rearRows: [constant(0.36), constant(0.55), constant(0.72)],
      fan: 0.1,
    },
    lod,
  );
  const rubber: Look = { color: 0x131315, rough: 0.6, metal: 0 };

  // ── Le flanc ──
  let side = kit.side();
  const dloPoly = polygon([[0.72, -0.2], [-1.06, -0.2], [-1.1, -0.02], [-0.8, 0.42], [-0.74, 0.8], [0.72, 0.8]], 0.03);
  const dlo: Field = (x, _y, z) => smax(smax(belt(x) + 0.016 - z, z - (kit.edgeZ(x) - 0.03), 0.02), dloPoly(x, z - 0.92), 0.02);
  side = sideWindows(kit, side, dlo, { frame: 0.011, posts: [(x, z) => Math.abs(x + 0.42 - 0.05 * (z - 1.1)) - 0.028, (x, z) => Math.abs(x - 0.3 - 0.12 * (z - 1.0)) - 0.01], chrome: 0.011, look: rubber, postLook: rubber, recess: 0.008 });
  // La baguette et le bas de caisse.
  const strip: Field = (x, _y, z) => smax(Math.abs(z - 0.505) - 0.024, smax(-(kit.archDist[0](x, z) - 0.03), -(kit.archDist[1](x, z) - 0.03), 0.01), 0.01);
  const [rub, s1] = kit.split(side, strip, 0.0005);
  kit.trim(rub, rubber, 0.011, 0.004);
  if (lod === 0) {
    const pts = (x0: number, x1: number) => Array.from({ length: 24 }, (_, k) => kit.onSide(mix(x0, x1, k / 23), 0.505));
    kit.bead(pts(fa - 0.44, ra + 0.44), 0.0035, LOOK.chrome, 0.011);
  }
  const [skirt, s2] = kit.split(s1, (_x, _y, z) => z - 0.232, 0.0008);
  kit.trim(skirt, rubber, 0.002);
  side = s2;
  const door = doorCut(kit, (z) => 0.66 + 0.0 * z, (z) => -0.415 - 0.02 * (z - 0.6), 0.255, { r: 0.035, top: (x) => kit.edgeZ(x) - 0.014 });
  const [d1, r1] = kit.split(side, door, 0.0026);
  const [d1a, d1b] = [d1, null];
  void d1b;
  const flap = box2(ra - 0.3, 0.63, 0.075, 0.07, 0.015);
  const [cap, r2] = kit.split(r1, (x, _y, z) => flap(x, z), 0.0014);
  for (const g of [d1a, cap, r2]) kit.paint(g);
  handle(kit, -0.28, 0.83, { length: 0.16, height: 0.026, look: LOOK.chrome, painted: false });

  // ── L'avant : quatre phares carrés, une calandre à lames ──
  const E = (y: number, z: number) => kit.onEnd(y, z, 1);
  let nose = kit.nose();
  const band = box2(0, 0.665, 0.735, 0.085, 0.02);
  const [face, n1] = kit.split(nose, (_x, y, z) => band(y, z), 0.0008);
  kit.trim(kit.band(nose, (_x, y, z) => band(y, z), -0.004, 0.008), LOOK.chrome, 0.004, 0.0015);
  // Le bandeau : noir, les phares et la calandre dedans.
  let inner = face;
  for (const y of [0.475, 0.635]) {
    const eye = box2(y, 0.665, 0.073, 0.066, 0.016);
    inner = lamp(kit, inner, (_x, yy, z) => eye(yy, z), { depth: 0.06, rim: 0.003, bezel: { color: 0xaab0b6, rough: 0.16, metal: 1 } });
    const s = E(y, 0.665);
    projector(kit, s, 0.022, 0.056, { dir: [1, 0.03, 0], lens: false, glow: y < 0.5 ? GLOW.head : GLOW.drl, color: 0xe9edf2 });
  }
  const gr = box2(0, 0.665, 0.375, 0.068, 0.01);
  inner = grille(kit, inner, (_x, y, z) => gr(y, z), { depth: 0.05, lines: [...rowsOf(0, 0.38, 0.612, 0.725, 0.0186), ...columnsOf(0.125, 0.3, 0.59, 0.74, 0.125)], spot: E, look: LOOK.satin, bar: [0.005, 0.016], recess: 0.006, frame: { look: LOOK.chrome, width: 0.005, h: 0.004 } });
  kit.trim(inner, BLACK);
  const low = box2(0, 0.315, 0.42, 0.04, 0.012);
  nose = grille(kit, n1, (_x, y, z) => low(y, z), { depth: 0.05, lines: rowsOf(0, 0.44, 0.29, 0.345, 0.018), spot: E, look: rubber, bar: [0.005, 0.01], recess: 0.006 });
  const [apron, n2] = kit.split(nose, (_x, _y, z) => z - 0.232, 0.0008);
  kit.trim(apron, rubber, 0.003);
  kit.paint(n2);
  // Le pare-chocs : une lame sur toute la largeur, à baguette chromée.
  const bumperAt = (sign: 1 | -1, xEnd: number): void => {
    const path = contour(kit, 0.505, sign, xEnd, lod === 0 ? 30 : 14);
    kit.out.trim.addBoth(blade(path, [[-0.01, -0.055], [0.062, -0.055], [0.076, -0.045], [0.082, -0.02], [0.082, 0.02], [0.076, 0.045], [0.062, 0.052], [-0.01, 0.055]]), rubber);
    kit.out.trim.addBoth(blade(path, [[0.08, 0.018], [0.0855, 0.018], [0.0855, 0.034], [0.08, 0.034]]), LOOK.chrome);
  };
  bumperAt(1, fa + kit.arches[0].radius + 0.035);
  plate(kit, [E(0, 0.505).p[0] + 0.09, 0, 0.5], [1, 0, 0.0], 0.5, 0.1);
  for (const y of [0.5]) {
    // Les antibrouillards sous le pare-chocs.
    const s = E(y, 0.385);
    kit.out.trim.addBoth(cylinder([s.p[0] - 0.02, s.p[1], 0.385], [s.p[0] + 0.035, s.p[1], 0.385], 0.052, lod === 0 ? 24 : 10, 0.008), rubber);
    kit.out.trim.addBoth(cylinder([s.p[0] + 0.03, s.p[1], 0.385], [s.p[0] + 0.037, s.p[1], 0.385], 0.044, lod === 0 ? 24 : 10, 0.004), { color: 0xd8b23a, rough: 0.12, metal: 0.4 });
  }
  // Les clignotants dans le pare-chocs.
  const ind = [0.56, 0.6, 0.64, 0.68].map((y) => E(y, 0.505));
  kit.out.trim.addBoth(blade(ind, [[0.08, -0.024], [0.0865, -0.024], [0.0865, 0.012], [0.08, 0.012]]), { color: 0xe07a10, rough: 0.2, metal: 0, glow: GLOW.indicator });

  // ── L'arrière ──
  const T = (y: number, z: number) => kit.onEnd(y, z, -1);
  let tail = kit.tail();
  const tband = box2(0.5, 0.715, 0.235, 0.075, 0.014);
  const tl: Field = (_x, y, z) => tband(y, z);
  const inTail = kit.keep(tail, (x, y, z) => tl(x, y, z) + 0.008);
  tail = lamp(kit, tail, tl, { depth: 0.035, lens: LENS.red, rim: 0.007, far: { color: 0x7a0912, rough: 0.1, metal: 0.1 }, bezel: { color: 0x1a0406, rough: 0.35, metal: 0.2 } });
  const cell = (c: number, w: number): Field => (_x, y, z) => box2(c, 0.715, w, 0.06, 0.006)(y, z);
  lightPanel(kit, kit.keep(inTail, (_x, y, z) => smax(cell(0.645, 0.075)(0, y, z), -(z - 0.715), 0)), 0.012, 0xff2416, GLOW.tail);
  lightPanel(kit, kit.keep(inTail, (_x, y, z) => smax(cell(0.645, 0.075)(0, y, z), z - 0.71, 0)), 0.012, 0xff2a1a, GLOW.stop);
  lightPanel(kit, kit.keep(inTail, cell(0.515, 0.045)), 0.006, 0xff9010, GLOW.indicator);
  lightPanel(kit, kit.keep(inTail, cell(0.39, 0.07)), 0.006, 0xf0f2f4, GLOW.reverse);
  // Les côtes du feu.
  if (lod === 0) for (const z of [0.665, 0.69, 0.715, 0.74, 0.765]) {
    const pts = [0.28, 0.36, 0.44, 0.52, 0.6, 0.68, 0.72].map((y) => T(y, z));
    kit.out.trim.addBoth(blade(pts, [[0, -0.0035], [0.003, -0.0035], [0.003, 0.0035], [0, 0.0035]]), { color: 0x2a0508, rough: 0.2, metal: 0.1 });
  }
  const panel = box2(0, 0.715, 0.258, 0.075, 0.01);
  const [mid, t1] = kit.split(tail, (_x, y, z) => panel(y, z), 0.0006);
  kit.trim(mid, BLACK, -0.006);
  kit.pocket(tail, (_x, y, z) => panel(y, z), 0.01, BLACK);
  plate(kit, [T(0, 0.715).p[0] - 0.002, 0, 0.715], [-1, 0, 0.0], 0.5, 0.11);
  const trunk: Field = (_x, y, z) => smax(Math.abs(y) - 0.625, 0.6 - z, 0.02);
  const [lid, t2] = kit.split(t1, trunk, 0.002);
  kit.paint(lid);
  const outlets = p.outlets;
  void outlets;
  const [apronR, t3] = kit.split(t2, (_x, _y, z) => z - 0.27, 0.0008);
  kit.trim(apronR, rubber, 0.003);
  kit.paint(t3);
  bumperAt(-1, ra - kit.arches[1].radius - 0.035);

  // ── Le dessus ──
  const cowl: Fn = (y) => 0.725 - 0.12 * (y / 0.65) ** 2;
  const header: Fn = (y) => 0.065 - 0.05 * (y / 0.55) ** 2;
  const roofEnd: Fn = (y) => -0.815 + 0.04 * (y / 0.55) ** 2;
  const glassEnd: Fn = (y) => -1.285 + 0.1 * (y / 0.62) ** 2;
  const hood = kit.top(kit.lines.frontEdge, (y) => cowl(y) + 0.05, 0.0025);
  kit.paint(hood);
  kit.trim(kit.top((y) => cowl(y) + 0.05, (y) => cowl(y) - 0.006, 0.0025), rubber, -0.004);
  screen(kit, (y) => cowl(y) - 0.006, header, 0.016, 0.006);
  kit.paint(kit.top((y) => header(y) - 0.004, (y) => roofEnd(y) + 0.004, 0.004));
  screen(kit, roofEnd, (y) => glassEnd(y) + 0.003, 0.016, 0.006);
  kit.paint(kit.top((y) => glassEnd(y) - 0.003, kit.lines.rearEdge, 0.0025));
  // Les joncs du pare-brise et de la lunette.
  for (const [fn, sgn] of [[header, 1], [roofEnd, -1], [(y: number) => glassEnd(y) + 0.004, 1]] as const) {
    void sgn;
    kit.bead(Array.from({ length: 12 }, (_, k) => { const y = (0.5 * k) / 11; return kit.onTop(fn(y), y); }), 0.005, LOOK.chrome, 0.001);
  }
  wiper(kit, [cowl(0.5) + 0.01, 0.46], [cowl(0) - 0.26, 0.28], [[cowl(0) - 0.03, 0.06], [cowl(0.5) - 0.3, 0.46]]);
  wiper(kit, [cowl(0.1) + 0.02, -0.06], [cowl(0) - 0.24, -0.22], [[cowl(0.3) - 0.02, -0.46], [cowl(0.2) - 0.26, -0.04]]);
  // L'antenne, sur l'aile.
  if (lod <= 1) {
    const a = kit.onTop(fa - 0.45, 0.7);
    kit.out.trim.add(cylinder(a.p, [a.p[0] - 0.12, a.p[1], a.p[2] + 0.62], 0.003, 6), LOOK.satin);
  }
  doorMirror(kit, { x: 0.5, z: 0.895, out: 0.1, up: 0.055, back: 0.0, cap: 'black', size: [0.05, 0.085, 0.06], square: 0.45, stalk: 0.022 });
  kit.wheelhouses();

  const wheelCenter = wheelCenterOf(p.seat, 0.48, 0.36);
  const wheel = (a: 0 | 1) => ({
    radius: p.tyreRadius[a], width: p.tyreWidth[a], rim: p.rimRadius[a], style: 'slots' as const, face: { color: 0xb4b8bc, rough: 0.26, metal: 1 }, body: { color: 0x3a3c40, rough: 0.5, metal: 0.6 }, lip: { color: 0xd4d7da, rough: 0.12, metal: 1 },
    bolts: 4, et: 0.02, dish: 0.004, tread: 'road' as const, disc: { radius: discRadius(p.rimRadius[a], a === 0 ? 0.72 : 0.66), thickness: a === 0 ? 0.02 : 0.01, drilled: false, slotted: false, vented: a === 0, drum: a === 1 }, cap: LOOK.chrome,
  });
  return {
    kit,
    cabin: {
      seats: 'comfort', rear: 'plus2', rearX: -0.74, rearZ: -0.02, main: { color: 0x5a4632, rough: 0.95, metal: 0, ao: 0.85 }, second: { color: 0x2a2320, rough: 0.8, metal: 0, ao: 0.8 }, headliner: { color: 0xb8ad98, rough: 0.95, metal: 0, ao: 0.7 },
      accent: { color: 0x3a2416, rough: 0.4, metal: 0 }, cowlX: cowl(0), cowl, backX: -1.1, belt, dlo, floorZ: 0.23, dashTop: 0.9, dashStyle: 'retro', wheel: 'thin', wheelRadius: 0.19, columnTilt: 0.42, wheelCenter,
      roof: [header, roofEnd], driver: { suit: 0x8a7a52, helmet: 0xc23a1c },
    },
    chassis: {
      wheels: [wheel(0), wheel(1)], look: { caliper: LOOK.castIron, spring: { color: 0x1c1d20, rough: 0.4, metal: 0.3 }, arm: LOOK.darkSteel, damper: { color: 0x9c8a1a, rough: 0.4, metal: 0.2 } },
      towerZ: [0.76, 0.7], wheelCenter, columnTilt: 0.42, caliperSpan: [0.9, 0.7],
    },
    platform: { floorZ: 0.23, cowlX: cowl(0), bonnetZ: 0.83, fireZ: 0.78, noseZ: 0.72, engine: { layout: 'inline', transverse: false, cover: LOOK.satin, intake: LOOK.alloy }, tips: LOOK.chrome, tipShape: 'small', tipLength: 0.24 },
  };
}

export const retro: Design = {
  name: 'Rétro',
  build,
  paints: [
    { name: 'bronze', color: 0x6b4a22, metal: 0.65, flake: 1 },
    { name: 'bordeaux', color: 0x4f0c14, metal: 0.3, flake: 0.6 },
    { name: 'creme', color: 0xd8cba6, metal: 0, flake: 0 },
    { name: 'vert', color: 0x14402c, metal: 0.4, flake: 0.8 },
    { name: 'argent', color: 0x9aa0a3, metal: 0.8, flake: 1 },
  ],
};
