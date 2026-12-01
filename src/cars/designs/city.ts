import { constant, mix, ramp, soft, spline, type Fn } from '../kit/curve.ts';
import { polygon, smax, smin, type Field } from '../kit/field.ts';
import { GLOW, LOOK, type Look } from '../kit/soup.ts';
import type { V3 } from '../kit/vec.ts';
import type { CarPhysics } from '../physics.ts';
import { BodyKit, type Lod } from '../body/kit.ts';
import { blade, contour, disc, doorMirror, frame, grille, handle, lamp, LENS, lightPanel, plate, projector, rowsOf, sharkFin, wiper } from '../body/details.ts';
import { revolve } from '../kit/geo.ts';
import { chain, rotX } from '../kit/vec.ts';
import { wheelCenterOf } from '../cabin/cabin.ts';
import { box2, CLADDING, doorCut, pane, screen, sideWindows } from './common.ts';
import { discRadius, type BuiltDesign, type Design } from './design.ts';

/**
 * La citadine : un volume et demi, haute et ronde, presque un galet. Phares ronds à anneau, calandre pleine, ceinture de plastique noir
 * tout autour des roues, toit contrastant qui semble flotter, hayon droit.
 */
function build(p: CarPhysics, lod: Lod): BuiltDesign {
  const xf = p.front, xr = p.rear, hw = p.width / 2, H = p.height;
  const [fa, ra] = p.axleX;
  const belt: Fn = spline([[fa, 0.965], [0.3, 0.965], [-0.6, 0.985], [ra, 1.04], [xr, 1.1]]);
  const edge: Fn = soft([[xf, 0.46], [xf - 0.2, 0.6], [fa + 0.1, 0.675], [fa - 0.15, 0.675], [0.75, 0.63], [0.36, 0.575], [-0.4, 0.565], [-1.1, 0.555], [xr, 0.52]], 0.07);
  const roof: Fn = spline([[0.45, H - 0.055], [0.1, H - 0.012], [-0.35, H], [-1.0, H - 0.02], [-1.6, H - 0.065], [xr, H - 0.12]]);
  const line: Fn = spline([[fa, 0.8], [0, 0.81], [ra, 0.86], [xr, 0.88]]);
  const kit = new BodyKit(
    p,
    {
      width: p.width,
      lower: {
        plan: spline([[xf, 0.72], [fa + 0.4, 0.8], [fa, 0.812], [0.3, 0.806], [-0.6, 0.81], [ra, 0.818], [ra - 0.35, 0.806], [xr, 0.75]]),
        shoulder: spline([[xf, 0.68], [fa, 0.77], [0, 0.79], [ra, 0.86], [xr, 0.88]]),
        tuck: constant(0.032),
        sill: 0.2,
        lean: constant(0.055),
        creases: [{ z: line, depth: soft([[fa, 0], [0.5, 0.008], [-0.7, 0.016], [ra + 0.05, 0.012], [xr, 0]], 0.1), width: 0.08, soft: 0.006 }],
        flares: [
          { x: fa, z: p.wheelZ[0] + 0.03, r: 0.37, amp: hw - 0.815, width: 0.22 },
          { x: ra, z: p.wheelZ[1] + 0.03, r: 0.35, amp: hw - 0.82, width: 0.24 },
        ],
        rocker: { z: constant(0.3), slope: 0.12, soft: 0.02 },
        deck: spline([[xf, 0.76], [xf - 0.2, 0.86], [fa + 0.1, 0.945], [fa - 0.15, 0.99], [0, 1.0], [ra, 1.05], [xr, 1.06]]),
        crown: spline([[xf, 0.1], [fa, 0.07], [0, 0.03], [xr, 0.05]]),
        crests: [{ y: spline([[xf, 0.5], [fa, 0.64], [0.7, 0.68]]), h: soft([[xf, 0], [fa + 0.3, 0.02], [fa, 0.024], [0.5, 0]], 0.08), w: constant(0.12) }],
        nose: spline([[0.12, xf - 0.1], [0.24, xf - 0.02], [0.4, xf], [0.55, xf - 0.004], [0.7, xf - 0.035], [0.82, xf - 0.09], [0.95, xf - 0.2]]),
        noseBow: spline([[0.15, 0.32], [0.5, 0.34], [0.8, 0.4]]),
        noseBowPow: 2.4,
        tail: spline([[0.15, xr + 0.08], [0.3, xr + 0.015], [0.46, xr], [0.62, xr + 0.02], [0.85, xr + 0.04], [1.1, xr + 0.065]]),
        tailBow: spline([[0.15, 0.2], [0.5, 0.18], [1, 0.22]]),
        tailBowPow: 2.8,
        bottom: soft([[xf, 0.22], [xf - 0.3, 0.19], [fa, 0.19], [ra, 0.19], [xr + 0.3, 0.2], [xr, 0.24]], 0.1),
        rTop: spline([[xf, 0.14], [fa, 0.16], [0.4, 0.1], [xr, 0.12]]),
        rNose: spline([[0.2, 0.16], [0.5, 0.16], [0.75, 0.12]]),
        rTail: constant(0.16),
        rNoseTop: 0.1,
        rTailTop: 0.1,
        rBottom: 0.06,
      },
      house: {
        half: spline([[fa, 0.71], [0.3, 0.745], [-0.6, 0.75], [ra, 0.735], [xr, 0.68]]),
        belt,
        tumble: constant(0.27),
        curve: 0.12,
        roof,
        roofCrown: 0.07,
        front: { base: [fa - 0.14, 0.985], top: [0.38, H - 0.05], bow: 0.2, half: 0.66, sag: 0.04 },
        back: { base: [xr + 0.055, 1.02], top: [xr + 0.25, H - 0.09], bow: 0.17, half: 0.66, sag: 0.025 },
        rCant: 0.11,
        rFront: 0.1,
        rBack: 0.1,
        blend: (x) => mix(0.14, 0.02, ramp(-1.0, 0.3, x)),
      },
    },
    {
      edge,
      belt,
      cabin: (x) => ramp(1.05, 0.7, x),
      frontEdge: (y) => xf - 0.135 - 0.34 * (y / 0.6) ** 2,
      rearEdge: (y) => xr + 0.22 + 0.1 * (y / 0.55) ** 2,
      bottom: soft([[xf, 0.22], [xf - 0.3, 0.195], [fa, 0.195], [ra, 0.195], [xr + 0.3, 0.2], [xr, 0.24]], 0.1),
      rows: [constant(0.3), constant(0.31), (x) => line(x) - 0.05, (x) => line(x) - 0.01, line, (x) => line(x) + 0.012],
      frontRows: [constant(0.3), constant(0.5), constant(0.7)],
      rearRows: [constant(0.36), constant(0.6), constant(0.9), constant(1.05)],
    },
    lod,
  );
  const glossBlack: Look = { color: 0x08090a, rough: 0.16, metal: 0 };

  // ── Le flanc : une longue porte, une petite vitre arrière, la ceinture noire ──
  let side = kit.side();
  const dloPoly = polygon([[1.0, -0.1], [-1.44, -0.1], [-1.46, 0.12], [-1.26, 0.7], [1.0, 0.7]], 0.02);
  const dlo: Field = (x, _y, z) => smax(smax(belt(x) + 0.014 - z, z - (kit.edgeZ(x) - 0.048), 0.06), dloPoly(x, z - 0.98), 0.06);
  side = sideWindows(kit, side, dlo, { frame: 0.018, posts: [(x, z) => Math.abs(x + 0.56 + 0.1 * (z - 1.1)) - 0.05, (x, z) => Math.abs(x - 0.62 - 0.5 * (z - 1.1)) - 0.012] });
  // La ceinture de plastique : le bas de caisse et le tour des roues.
  const clad: Field = (x, _y, z) => smin(z - 0.305, smin(kit.archDist[0](x, z), kit.archDist[1](x, z), 0.02) - 0.052, 0.05);
  const [plastic, above] = kit.split(side, clad, 0.0008);
  kit.trim(plastic, CLADDING, 0.006, 0.004);
  side = above;
  const door = doorCut(kit, (z) => 0.76 + 0.1 * (z - 0.6), (z) => -0.565 - 0.04 * (z - 0.6), 0.325, { r: 0.07, arch: 0, gap: 0.07 });
  const [d1, r1] = kit.split(side, door, 0.002);
  const flap: Field = (x, _y, z) => Math.hypot(x - (ra + 0.02), z - 0.84) - 0.066;
  const [cap, r2] = kit.split(r1, flap, 0.0012);
  const roofCut: Field = (x, _y, z) => kit.edgeZ(x) - 0.034 - z;
  // Le bord du toit prend la teinte du toit, les montants sont noirs : il flotte.
  const [rail, r3] = kit.split(r2, (x, y, z) => smax(roofCut(x, y, z), x - 0.35, 0.02), 0);
  const [pillar, r4] = kit.split(r3, (x, _y, z) => smax(smax(belt(x) + 0.02 - z, x + 1.2, 0.04), -(x + 3), 0), 0);
  kit.paint(rail, { accent: true });
  kit.trim(pillar, glossBlack);
  for (const g of [d1, cap, r4]) kit.paint(g);
  handle(kit, -0.42, line(-0.42) + 0.075, { length: 0.17, height: 0.034, look: LOOK.piano, painted: false });

  // ── L'avant : deux ronds, une face pleine, une bouche basse ──
  const E = (y: number, z: number) => kit.onEnd(y, z, 1);
  let nose = kit.nose();
  const cy = 0.505, cz = 0.665, R = 0.118;
  const eye: Field = (_x, y, z) => Math.hypot(y - cy, z - cz) - R;
  nose = lamp(kit, nose, eye, { depth: 0.075, rim: 0.006, bezel: { color: 0x0b0c0e, rough: 0.35, metal: 0.3 } });
  const es = E(cy, cz);
  projector(kit, es, 0.035, 0.058, { dir: [1, 0.12, -0.02] });
  if (lod <= 1) {
    // L'anneau du feu de jour.
    const m = chain(frame(es, [0, 0, 1], -0.018), rotX(Math.PI / 2));
    kit.out.trim.addBoth(revolve([[0.088, 0.004], [0.098, 0.007], [0.102, 0.0], [0.096, -0.006], [0.088, -0.004], [0.088, 0.004]], lod === 0 ? 48 : 24, { crease: 2 }), { color: 0xf7faff, rough: 0.3, metal: 0, glow: GLOW.drl }, { m });
  }
  const mouth = box2(0, 0.385, 0.47, 0.075, 0.06);
  nose = grille(kit, nose, (_x, y, z) => mouth(y, z), { depth: 0.06, lines: rowsOf(0, 0.48, 0.335, 0.44, 0.033), spot: E, look: LOOK.piano, bar: [0.012, 0.012], recess: 0.012, frame: { look: glossBlack, width: 0.02, h: 0.004 } });
  const visor = box2(0, 0.69, 0.36, 0.032, 0.03);
  const [band, n1] = kit.split(nose, (_x, y, z) => visor(y, z), 0.0008);
  kit.trim(band, glossBlack, 0.001);
  const [low, n2] = kit.split(n1, (x, _y, z) => smin(z - 0.285, kit.archDist[0](x, z) - 0.052, 0.04), 0.0008);
  kit.trim(low, CLADDING, 0.006, 0.004);
  const fog = kit.keep(low, (_x, y, z) => Math.hypot(y - 0.6, (z - 0.255) * 2) - 0.0);
  void fog;
  const bumper: Field = (x, y, z) => smin(z - 0.515, Math.hypot(y - cy, z - cz) - 0.0 + 9 * (x < 0 ? 1 : 0), 0.0);
  const [bump, wing] = kit.split(n2, (_x, _y, z) => z - 0.53, 0.0015);
  void bumper;
  kit.paint(bump);
  kit.paint(wing);
  plate(kit, [E(0, 0.545).p[0] + 0.004, 0, 0.545], [1, 0, 0.04]);
  const chin = contour(kit, 0.225, 1, fa + p.tyreRadius[0] + 0.12);
  kit.out.trim.addBoth(blade(chin, [[-0.05, -0.008], [0.012, -0.008], [0.016, 0], [0.012, 0.01], [-0.05, 0.012]]), CLADDING);

  // ── L'arrière ──
  const roofZ = kit.edgeZ(kit.lines.rearCorner) - 0.034, beltZ = belt(kit.lines.rearCorner) + 0.02;
  const T = (y: number, z: number) => kit.onEnd(y, z, -1);
  let tail = kit.tail();
  const glassPoly = polygon([[0, 1.075], [0.55, 1.09], [0.47, 1.385], [0, 1.4], [-0.47, 1.385], [-0.55, 1.09]], 0.07);
  const gate = polygon([[0, 0.56], [0.48, 0.56], [0.56, 0.64], [0.6, 1.0], [0.52, 1.5], [-0.52, 1.5], [-0.6, 1.0], [-0.56, 0.64], [-0.48, 0.56]], 0.06);
  const lampShape: Field = (_x, y, z) => box2(0.655, 0.88, 0.052, 0.14, 0.045)(y + 0.1 * (z - 0.88), z);
  const inLamp = kit.keep(tail, (x, y, z) => lampShape(x, y, z) + 0.01);
  tail = lamp(kit, tail, lampShape, { depth: 0.04, lens: LENS.red, rim: 0.005, far: { color: 0x7a0912, rough: 0.1, metal: 0.1 }, bezel: { color: 0x1a0406, rough: 0.35, metal: 0.2 } });
  const seg = (z0: number, h: number): Field => (_x, y, z) => box2(0.655, z0, 0.03, h, 0.022)(y + 0.1 * (z - 0.88), z);
  lightPanel(kit, kit.keep(inLamp, seg(0.945, 0.045)), 0.014, 0xff2416, GLOW.tail);
  lightPanel(kit, kit.keep(inLamp, seg(0.86, 0.03)), 0.014, 0xff2a1a, GLOW.stop);
  lightPanel(kit, kit.keep(inLamp, seg(0.788, 0.028)), 0.014, 0xf4f6f8, GLOW.reverse);
  const [hatch, t1] = kit.split(tail, (_x, y, z) => gate(y, z), 0.002);
  const h1 = pane(kit, hatch, (_x, y, z) => glassPoly(y, z), 0.025);
  const niche = box2(0, 0.7, 0.3, 0.075, 0.03);
  const [inNiche, h2] = kit.split(h1, (_x, y, z) => niche(y, z), 0.0006);
  kit.trim(inNiche, glossBlack, -0.008);
  kit.pocket(h1, (_x, y, z) => niche(y, z), 0.01, glossBlack);
  plate(kit, [T(0, 0.7).p[0] - 0.002, 0, 0.7], [-1, 0, 0.03]);
  const [hTop, hLow] = kit.split(h2, (_x, _y, z) => roofZ - z, 0);
  kit.paint(hTop, { accent: true });
  const [hBlack, hPaint] = kit.split(hLow, (_x, y, z) => smax(beltZ - z, -y - 1, 0), 0);
  kit.trim(hBlack, glossBlack);
  kit.paint(hPaint);
  const [tTop, t2] = kit.split(t1, (_x, _y, z) => roofZ - z, 0);
  kit.paint(tTop, { accent: true });
  const [tBlack, t3] = kit.split(t2, (_x, _y, z) => beltZ - z, 0);
  kit.trim(tBlack, glossBlack);
  const [lowR, t4] = kit.split(t3, (x, _y, z) => smin(z - 0.4, kit.archDist[1](x, z) - 0.052, 0.04), 0.0008);
  kit.pierced(lowR, CLADDING, 0.005, 0.018, 0.05);
  const [bumpR, rest] = kit.split(t4, (_x, _y, z) => z - 0.56, 0.0015);
  kit.paint(bumpR);
  kit.paint(rest);
  disc(kit, T(0.6, 0.35), 0.03, 0.008, { color: 0x8c0a12, rough: 0.15, metal: 0.1 });

  // ── Le dessus ──
  const cowl: Fn = (y) => fa - 0.125 - 0.2 * (y / 0.66) ** 2;
  const header: Fn = (y) => 0.37 - 0.09 * (y / 0.58) ** 2;
  kit.paint(kit.top(kit.lines.frontEdge, (y) => cowl(y) + 0.04, 0.002));
  kit.trim(kit.top((y) => cowl(y) + 0.04, (y) => cowl(y) - 0.008, 0.002), LOOK.blackPlastic, -0.005);
  screen(kit, (y) => cowl(y) - 0.008, header, 0.03);
  kit.paint(kit.top((y) => header(y) - 0.003, kit.lines.rearEdge, 0.0035), { accent: true });
  wiper(kit, [cowl(0.5) + 0.01, 0.5], [cowl(0) - 0.28, 0.3], [[cowl(0) - 0.03, 0.06], [cowl(0.5) - 0.36, 0.5]]);
  wiper(kit, [cowl(0.1) + 0.01, -0.06], [cowl(0) - 0.26, -0.24], [[cowl(0.3) - 0.02, -0.48], [cowl(0.2) - 0.3, -0.02]]);
  sharkFin(kit, -1.1);
  doorMirror(kit, { x: 0.72, z: 1.0, out: 0.12, up: 0.05, back: 0.03, cap: 'accent', size: [0.07, 0.092, 0.075], square: 0.9 });
  kit.wheelhouses(CLADDING);

  const wheelCenter = wheelCenterOf(p.seat, 0.47, 0.42);
  const wheel = (a: 0 | 1) => ({
    radius: p.tyreRadius[a], width: p.tyreWidth[a], rim: p.rimRadius[a], style: 'cover' as const, face: { color: 0xaeb3b8, rough: 0.3, metal: 0.7 }, body: { color: 0x131417, rough: 0.5, metal: 0.2 },
    bolts: 4, et: 0.03, dish: 0.0, tread: 'road' as const, disc: { radius: discRadius(p.rimRadius[a], a === 0 ? 0.7 : 0.62), thickness: a === 0 ? 0.02 : 0.01, drilled: false, slotted: false, vented: a === 0, drum: a === 1 },
  });
  return {
    kit,
    cabin: {
      seats: 'comfort', rear: 'bench', main: { color: 0x3a3d42, rough: 0.95, metal: 0, ao: 0.8 }, second: { color: 0x26292d, rough: 0.85, metal: 0, ao: 0.8 }, headliner: { color: 0xb9b5aa, rough: 0.95, metal: 0, ao: 0.7 },
      accent: { color: 0x59b7a5, rough: 0.6, metal: 0 }, cowlX: cowl(0), cowl, backX: xr + 0.3, belt, dlo, floorZ: 0.24, dashTop: 0.975, dashStyle: 'modern', wheel: 'round', wheelRadius: 0.18, columnTilt: 0.5, wheelCenter,
      roof: [header, kit.lines.rearEdge], driver: { suit: 0x2b3f52, helmet: 0xe9e6dd },
    },
    chassis: {
      wheels: [wheel(0), wheel(1)], look: { caliper: LOOK.iron, spring: { color: 0x1f2a38, rough: 0.4, metal: 0.2 }, arm: LOOK.darkSteel, damper: { color: 0x1b1c1f, rough: 0.5, metal: 0.3 } },
      towerZ: [0.84, 0.62], wheelCenter, columnTilt: 0.5, caliperSpan: [0.85, 0.7],
    },
    platform: { floorZ: 0.24, cowlX: cowl(0), bonnetZ: 0.9, engine: { layout: 'inline', transverse: true, cover: { color: 0x1c1d20, rough: 0.6, metal: 0.1 }, intake: LOOK.blackPlastic }, tips: LOOK.steel, tipShape: 'small' },
  };
}

export const city: Design = {
  name: 'Citadine',
  build,
  paints: [
    { name: 'menthe', color: 0x6fb7a2, metal: 0, flake: 0, accent: 0xeceae2 },
    { name: 'creme', color: 0xe6dcc0, metal: 0, flake: 0, accent: 0x15161a },
    { name: 'ciel', color: 0x4f8fc0, metal: 0.3, flake: 0.6, accent: 0xf0f0ee },
    { name: 'corail', color: 0xd9502f, metal: 0, flake: 0, accent: 0x15161a },
    { name: 'jaune', color: 0xe8b91a, metal: 0, flake: 0, accent: 0x15161a },
  ],
};
export type { V3 };
