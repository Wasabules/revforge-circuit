import { constant, mix, ramp, soft, spline, type Fn } from '../kit/curve.ts';
import { polygon, smax, smin, type Field } from '../kit/field.ts';
import { cylinder, roundBox } from '../kit/geo.ts';
import { GLOW, LOOK, type Look } from '../kit/soup.ts';
import { translation } from '../kit/vec.ts';
import type { CarPhysics } from '../physics.ts';
import { BodyKit, type Lod } from '../body/kit.ts';
import { blade, contour, disc, doorMirror, grille, handle, lamp, LENS, lightPanel, plate, projector, rowsOf, wiper } from '../body/details.ts';
import { wheelCenterOf } from '../cabin/cabin.ts';
import { box2, CLADDING, doorCut, pane, screen, sideWindows } from './common.ts';
import { discRadius, type BuiltDesign, type Design } from './design.ts';

/**
 * Le fourgon : un nez court et haut, un pare-brise qui part presque des roues, puis une grande boîte lisse à deux nervures, porte latérale
 * coulissante sur son rail, deux battants derrière, feux verticaux en colonne, boucliers et bas de caisse en plastique brut, jantes tôle.
 */
function build(p: CarPhysics, lod: Lod): BuiltDesign {
  const xf = p.front, xr = p.rear, hw = p.width / 2, H = p.height;
  const [fa, ra] = p.axleX;
  const belt: Fn = spline([[fa + 0.2, 1.06], [1.0, 1.11], [0, 1.16], [ra, 1.18], [xr, 1.18]]);
  const edge: Fn = soft([[xf, 0.5], [xf - 0.15, 0.66], [fa + 0.2, 0.77], [fa, 0.79], [1.45, 0.76], [1.0, 0.71], [0.72, 0.695], [0, 0.705], [-1.6, 0.705], [xr, 0.69]], 0.06);
  const roof: Fn = spline([[1.0, H - 0.12], [0.75, H - 0.045], [0.4, H - 0.008], [-0.2, H], [-1.4, H - 0.004], [xr, H - 0.03]]);
  const rib: Fn = spline([[fa, 0.8], [0, 0.82], [xr, 0.83]]);
  const rib2: Fn = spline([[fa, 0.52], [0, 0.53], [xr, 0.54]]);
  const back = (x: number): number => ramp(-0.1, -0.35, x);
  const kit = new BodyKit(
    p,
    {
      width: p.width,
      lower: {
        plan: spline([[xf, 0.86], [fa + 0.3, 0.905], [fa, 0.918], [0.6, 0.922], [-0.5, 0.925], [ra, 0.926], [xr, 0.91]]),
        shoulder: constant(0.82),
        tuck: constant(0.022),
        sill: 0.24,
        lean: soft([[xf, 0.05], [fa, 0.03], [0.4, 0.012], [xr, 0.008]], 0.2),
        creases: [
          { z: rib, depth: soft([[fa + 0.2, 0], [fa - 0.5, 0.004], [0.6, 0.014], [xr + 0.1, 0.014], [xr, 0.01]], 0.08), width: 0.05, soft: 0.004 },
          { z: rib2, depth: soft([[fa - 0.45, 0], [0.9, 0.01], [xr + 0.2, 0.012]], 0.06), width: 0.045, soft: 0.004, over: true },
        ],
        flares: [
          { x: fa, z: p.wheelZ[0] + 0.03, r: 0.4, amp: hw - 0.92, width: 0.2, lip: 0.003 },
          { x: ra, z: p.wheelZ[1] + 0.03, r: 0.37, amp: hw - 0.928, width: 0.2, lip: 0.003 },
        ],
        rocker: { z: constant(0.33), slope: 0.1, soft: 0.02 },
        deck: spline([[xf, 0.9], [xf - 0.15, 0.99], [fa + 0.2, 1.1], [fa, 1.16], [1.4, 1.2], [0, 1.2], [xr, 1.2]]),
        crown: spline([[xf, 0.06], [fa, 0.06], [0, 0.02]]),
        crests: [{ y: spline([[xf, 0.6], [fa, 0.8], [1.2, 0.82]]), h: soft([[xf, 0], [fa + 0.3, 0.015], [fa, 0.02], [1.3, 0]], 0.06), w: constant(0.1) }],
        nose: spline([[0.15, xf - 0.08], [0.28, xf - 0.015], [0.42, xf], [0.6, xf - 0.008], [0.8, xf - 0.03], [0.95, xf - 0.07], [1.1, xf - 0.16]]),
        noseBow: spline([[0.2, 0.2], [0.6, 0.23], [1.0, 0.3]]),
        noseBowPow: 2.5,
        tail: spline([[0.2, xr + 0.06], [0.34, xr + 0.004], [0.5, xr], [0.6, xr + 0.02], [0.8, xr + 0.03], [1.3, xr + 0.03]]),
        tailBow: constant(0.055),
        tailBowPow: 3,
        bottom: soft([[xf, 0.25], [xf - 0.3, 0.22], [fa, 0.22], [ra, 0.22], [xr + 0.3, 0.25], [xr, 0.28]], 0.1),
        rTop: spline([[xf, 0.12], [fa, 0.12], [1.0, 0.06], [xr, 0.06]]),
        rNose: spline([[0.2, 0.14], [0.6, 0.12], [0.9, 0.09]]),
        rTail: constant(0.07),
        rNoseTop: 0.1,
        rTailTop: 0.1,
        rBottom: 0.05,
      },
      house: {
        half: spline([[fa, 0.85], [1.3, 0.885], [0.6, 0.905], [-0.2, 0.912], [ra, 0.912], [xr, 0.895]]),
        belt,
        tumble: soft([[xr, 0.125], [-0.2, 0.13], [0.6, 0.15], [1.6, 0.2]], 0.15),
        curve: 0.09,
        roof,
        roofCrown: 0.055,
        front: { base: [fa - 0.05, 1.165], top: [0.92, H - 0.1], bow: 0.19, half: 0.84, sag: 0.04 },
        back: { base: [xr + 0.03, 1.0], top: [xr + 0.085, H - 0.05], bow: 0.045, half: 0.85, sag: 0.0 },
        rCant: 0.11,
        rFront: 0.16,
        rBack: 0.09,
        blend: (x) => mix(0.06, 0.02, ramp(0.2, 1.2, x)),
        skirt: 0.3,
      },
    },
    {
      edge,
      belt,
      cabin: (x) => ramp(fa - 0.1, 1.2, x),
      frontEdge: (y) => xf - 0.12 - 0.33 * (y / 0.75) ** 2,
      rearEdge: (y) => xr + 0.085 + 0.05 * (y / 0.7) ** 2,
      bottom: soft([[xf, 0.25], [xf - 0.3, 0.225], [fa, 0.225], [ra, 0.225], [xr + 0.3, 0.25], [xr, 0.28]], 0.1),
      rows: [constant(0.34), (x) => rib2(x) - 0.004, (x) => rib2(x) + 0.004, (x) => rib2(x) + 0.04, (x) => rib(x) - 0.04, (x) => rib(x) - 0.004, (x) => rib(x) + 0.004],
      frontRows: [constant(0.42), constant(0.62), constant(0.85)],
      rearRows: [constant(0.4), constant(0.56), constant(0.8), constant(1.2)],
      fan: 0.2,
    },
    lod,
  );
  const raw: Look = { ...CLADDING, color: 0x232528 };

  // ── Le flanc ──
  let side = kit.side();
  const dloPoly = polygon([[1.75, -0.2], [-0.02, -0.2], [-0.06, 0.1], [0.0, 0.9], [1.0, 0.9]], 0.04);
  const dlo: Field = (x, _y, z) => smax(smax(belt(x) + 0.02 - z, z - (kit.edgeZ(x) - 0.085), 0.07), dloPoly(x, z - 1.15), 0.06);
  side = sideWindows(kit, side, dlo, { frame: 0.022, posts: [(x, z) => Math.abs(x - 1.02 - 0.35 * (z - 1.2)) - 0.022], look: LOOK.blackPlastic, postLook: LOOK.blackPlastic });
  const clad: Field = (x, _y, z) => smin(z - 0.355, smin(kit.archDist[0](x, z), kit.archDist[1](x, z), 0.02) - 0.045, 0.04);
  const [plastic, above] = kit.split(side, clad, 0.0008);
  kit.trim(plastic, raw, 0.008, 0.004);
  side = above;
  // La baguette de protection.
  const strip: Field = (x, _y, z) => smax(Math.abs(z - 0.665) - 0.042, Math.max(x - (fa - 0.5), xr + 0.12 - x), 0.02);
  const [bar, s2] = kit.split(side, strip, 0.0005);
  kit.trim(kit.keep(bar, (x, _y, z) => 0.03 - Math.abs(x - 1.4) * 0 - kit.archDist[0](x, z)), raw, 0.012, 0.005);
  side = s2;
  const door = doorCut(kit, (z) => fa - 0.46 + 0.12 * (z - 0.7) - 0.75 * Math.max(0, z - 1.15), (z) => -0.1 + 0 * z, 0.37, { r: 0.07, arch: 0, gap: 0.06, top: (x) => kit.edgeZ(x) - 0.075 });
  const slide = doorCut(kit, () => -0.135, () => -1.0, 0.37, { r: 0.06, top: () => H - 0.16 });
  const [d1, r1] = kit.split(side, door, 0.0025);
  const [d2, r2] = kit.split(r1, slide, 0.0025);
  // Le rail de la porte coulissante.
  const rail: Field = (x, _y, z) => smax(Math.abs(z - 1.1) - 0.02, Math.max(x + 1.0, -2.08 - x), 0.012);
  const [groove, r3] = kit.split(r2, rail, 0.0005);
  kit.trim(groove, LOOK.cavity, -0.012);
  kit.pocket(r2, rail, 0.016, LOOK.blackPlastic);
  // Les trappes, et l'embouti de la boîte (une vitre aveugle).
  const flap = box2(0.32, 0.92, 0.085, 0.085, 0.03);
  void flap;
  const panelA = box2(-1.62, 1.45, 0.5, 0.21, 0.06), panelB = box2(-0.57, 1.45, 0.34, 0.21, 0.06);
  const [blindA, r4] = kit.split(r3, (x, _y, z) => smax(panelA(x, z), -(x + 2.14), 0.02), 0.0015);
  const [blindB, d2b] = kit.split(d2, (x, _y, z) => panelB(x, z), 0.0015);
  for (const g of [d1, d2b, r4]) kit.paint(g);
  for (const g of [blindA, blindB]) kit.paint(g, { depth: 0.02 });
  handle(kit, 0.02, 1.0, { length: 0.2, height: 0.04, painted: false });
  handle(kit, -0.28, 1.0, { length: 0.2, height: 0.04, painted: false });

  // ── L'avant ──
  const E = (y: number, z: number) => kit.onEnd(y, z, 1);
  const wrap = (x: number, y: number): number => y + 0.55 * (xf - x);
  let nose = kit.nose();
  const headPoly = polygon([[0.52, 0.72], [0.54, 0.86], [0.66, 0.93], [0.88, 1.0], [1.02, 1.03], [1.0, 0.92], [0.94, 0.8], [0.8, 0.71]], 0.03);
  const head: Field = (x, y, z) => headPoly(wrap(x, y), z);
  nose = lamp(kit, nose, head, { depth: 0.09, rim: 0.006, bezel: { color: 0x9aa0a6, rough: 0.2, metal: 0.9 } });
  projector(kit, E(0.61, 0.79), 0.045, 0.055, {});
  projector(kit, E(0.72, 0.85), 0.045, 0.045, { glow: GLOW.drl });
  disc(kit, { ...E(0.74, 0.94), p: E(0.74, 0.94).p.map((v, k) => (k === 0 ? v - 0.04 : v)) as [number, number, number] }, 0.02, 0.004, { color: 0xd9780a, rough: 0.2, metal: 0.2, glow: GLOW.indicator });
  const grill = box2(0, 0.79, 0.47, 0.075, 0.03);
  nose = grille(kit, nose, (_x, y, z) => grill(y, z), { depth: 0.06, lines: rowsOf(0, 0.48, 0.735, 0.85, 0.036), spot: E, look: raw, bar: [0.018, 0.014], recess: 0.012, frame: { look: raw, width: 0.016, h: 0.006 } });
  const mouth = box2(0, 0.42, 0.5, 0.055, 0.03);
  const [low, n1] = kit.split(nose, (x, _y, z) => smin(z - 0.56, kit.archDist[0](x, z) - 0.045, 0.03), 0.001);
  const lowG = grille(kit, low, (_x, y, z) => mouth(y, z), { depth: 0.05, lines: rowsOf(0, 0.52, 0.385, 0.46, 0.034), spot: E, look: LOOK.blackPlastic, bar: [0.014, 0.012], recess: 0.01 });
  const fogAt = box2(0.7, 0.4, 0.07, 0.045, 0.02);
  const lowF = grille(kit, lowG, (x, y, z) => fogAt(y + 0.2 * (xf - x - 0.12), z), { depth: 0.04, lines: [], spot: E, look: LOOK.blackPlastic, bar: [0.01, 0.01], recess: 0.01 });
  projector(kit, E(0.66, 0.4), 0.03, 0.03, { glow: GLOW.none });
  kit.trim(lowF, raw, 0.006, 0.004);
  kit.paint(n1);
  plate(kit, [E(0, 0.62).p[0] + 0.004, 0, 0.625], [1, 0, 0.03]);
  const chin = contour(kit, 0.25, 1, fa + p.tyreRadius[0] + 0.13);
  kit.out.trim.addBoth(blade(chin, [[-0.05, -0.01], [0.01, -0.01], [0.014, 0], [0.01, 0.01], [-0.05, 0.012]]), raw);

  // ── L'arrière : deux battants ──
  const T = (y: number, z: number) => kit.onEnd(y, z, -1);
  let tail = kit.tail();
  const lampShape: Field = (_x, y, z) => box2(0.795, 0.98, 0.05, 0.24, 0.03)(y + 0.12 * Math.max(z - 1.0, 0), z);
  const inLamp = kit.keep(tail, (x, y, z) => lampShape(x, y, z) + 0.01);
  tail = lamp(kit, tail, lampShape, { depth: 0.04, lens: LENS.red, rim: 0.005, far: { color: 0x7a0912, rough: 0.1, metal: 0.1 }, bezel: { color: 0x1a0406, rough: 0.35, metal: 0.2 } });
  const seg = (z0: number, h: number): Field => (_x, y, z) => box2(0.795, z0, 0.034, h, 0.012)(y + 0.12 * Math.max(z - 1.0, 0), z);
  lightPanel(kit, kit.keep(inLamp, seg(1.12, 0.075)), 0.016, 0xff2416, GLOW.tail);
  lightPanel(kit, kit.keep(inLamp, seg(0.98, 0.05)), 0.016, 0xff2a1a, GLOW.stop);
  lightPanel(kit, kit.keep(inLamp, seg(0.885, 0.034)), 0.016, 0xff9010, GLOW.indicator);
  lightPanel(kit, kit.keep(inLamp, seg(0.8, 0.034)), 0.016, 0xf4f6f8, GLOW.reverse);
  const [bump, t1] = kit.split(tail, (x, _y, z) => smin(z - 0.56, kit.archDist[1](x, z) - 0.045, 0.03), 0.0015);
  kit.pierced(bump, raw, 0.01, 0.018, 0.05, 0.005);
  // Le battant gauche (le droit est son symétrique) : un jour au milieu, la vitre, les charnières.
  const leaf: Field = (_x, y, z) => smax(smax(0.003 - y, y - (0.725 - 0.1 * Math.max(z - 1.0, 0)), 0.0), smax(0.6 - z, z - (H - 0.12), 0.02), 0.02);
  const [door2, t2] = kit.split(t1, leaf, 0.0025);
  const win: Field = (_x, y, z) => box2(0.35, 1.45, 0.235, 0.19, 0.06)(y, z);
  let leafRest = pane(kit, door2, win, 0.022);
  const niche: Field = (_x, y, z) => box2(0.0, 0.93, 0.3, 0.075, 0.02)(y, z);
  const [inNiche, leaf2] = kit.split(leafRest, niche, 0.0006);
  kit.trim(inNiche, raw, -0.01);
  leafRest = leaf2;
  kit.paint(leafRest);
  kit.paint(t2);
  plate(kit, [T(0, 0.93).p[0] - 0.001, 0, 0.93], [-1, 0, 0], 0.5, 0.11);
  for (const z of [0.72, 1.28, 1.72]) {
    const s = T(0.735 - 0.1 * Math.max(z - 1, 0), z);
    kit.out.trim.addBoth(cylinder([s.p[0] - 0.012, s.p[1], z - 0.05], [s.p[0] - 0.012, s.p[1], z + 0.05], 0.013, lod === 0 ? 12 : 6, 0.003), LOOK.blackPlastic);
  }
  kit.out.trim.add(roundBox(0.03, 0.05, 0.14, 0.01, 1), LOOK.blackPlastic, { m: translation([T(0.05, 1.12).p[0] - 0.012, 0.06, 1.12]) });
  // Le troisième feu.
  kit.out.trim.add(roundBox(0.02, 0.22, 0.03, 0.006, 1), { color: 0xff2a1a, rough: 0.3, metal: 0, glow: GLOW.stop }, { m: translation([T(0, H - 0.09).p[0] - 0.002, 0, H - 0.088]) });

  // ── Le dessus ──
  const cowl: Fn = (y) => fa - 0.04 - 0.19 * (y / 0.8) ** 2;
  const header: Fn = (y) => 0.9 - 0.09 * (y / 0.7) ** 2;
  kit.paint(kit.top(kit.lines.frontEdge, (y) => cowl(y) + 0.06, 0.002));
  kit.trim(kit.top((y) => cowl(y) + 0.06, (y) => cowl(y) - 0.01, 0.002), LOOK.blackPlastic, -0.006);
  screen(kit, (y) => cowl(y) - 0.01, header, 0.035);
  kit.paint(kit.top((y) => header(y) - 0.003, kit.lines.rearEdge, 0.0035));
  // Les nervures du toit.
  if (lod <= 1) for (const y of [0.2, 0.42, 0.6]) {
    const pts = Array.from({ length: 16 }, (_, k) => kit.onTop(0.3 - (2.45 * k) / 15, y));
    kit.bead(pts, 0.009, { color: 0xffffff, rough: 0.4, metal: 0 }, -0.002);
  }
  wiper(kit, [cowl(0.6) - 0.02, 0.6], [cowl(0) - 0.3, 0.32], [[cowl(0.2) - 0.06, 0.02], [cowl(0.6) - 0.36, 0.56]]);
  wiper(kit, [cowl(0.1) - 0.0, -0.06], [cowl(0) - 0.3, -0.3], [[cowl(0.5) - 0.02, -0.6], [cowl(0.2) - 0.34, -0.06]]);
  doorMirror(kit, { x: 1.28, z: 1.17, out: 0.16, up: 0.1, back: 0.02, cap: 'black', size: [0.075, 0.1, 0.15], square: 0.55, stalk: 0.024 });
  kit.wheelhouses(CLADDING);
  void back;

  const wheelCenter = wheelCenterOf(p.seat, 0.5, 0.46);
  const wheel = (a: 0 | 1) => ({
    radius: p.tyreRadius[a], width: p.tyreWidth[a], rim: p.rimRadius[a], style: 'steel' as const, face: { color: 0x8f9296, rough: 0.42, metal: 0.7 }, body: { color: 0x2c2e31, rough: 0.6, metal: 0.5 }, lip: { color: 0x8f9296, rough: 0.42, metal: 0.7 },
    bolts: 5, et: 0.035, dish: 0.004, tread: 'van' as const, disc: { radius: discRadius(p.rimRadius[a], 0.74), thickness: a === 0 ? 0.026 : 0.014, drilled: false, slotted: false, vented: a === 0 }, cap: LOOK.blackPlastic,
  });
  return {
    kit,
    cabin: {
      seats: 'comfort', rear: 'cargo', main: { color: 0x2f3338, rough: 0.95, metal: 0, ao: 0.8 }, second: { color: 0x1f2124, rough: 0.85, metal: 0, ao: 0.8 }, headliner: { color: 0x8b8d8f, rough: 0.95, metal: 0, ao: 0.6 },
      accent: LOOK.blackPlastic, cowlX: cowl(0), cowl, backX: -0.62, belt, dlo, floorZ: 0.42, dashTop: 1.17, dashStyle: 'van', wheel: 'round', wheelRadius: 0.195, columnTilt: 0.72, wheelCenter,
      roof: [header, () => -0.6], driver: { suit: 0xd06a12, helmet: 0xe8e8e8 },
    },
    chassis: {
      wheels: [wheel(0), wheel(1)], look: { caliper: LOOK.iron, spring: { color: 0x17191c, rough: 0.4, metal: 0.2 }, arm: LOOK.darkSteel, damper: { color: 0x1b1c1f, rough: 0.5, metal: 0.3 } },
      towerZ: [0.92, 0.7], wheelCenter, columnTilt: 0.72, caliperSpan: [0.9, 0.72],
    },
    platform: { floorZ: 0.36, cowlX: cowl(0), bonnetZ: 1.02, fireZ: 1.0, noseZ: 0.85, engine: { layout: 'inline', transverse: true, cover: { color: 0x1c1d20, rough: 0.6, metal: 0.1 }, intake: LOOK.blackPlastic }, tips: LOOK.steel, tipShape: 'small' },
  };
}

export const van: Design = {
  name: 'Fourgon',
  build,
  paints: [
    { name: 'blanc', color: 0xe2e4e5, metal: 0, flake: 0 },
    { name: 'bleu', color: 0x1f4f8c, metal: 0.1, flake: 0.2 },
    { name: 'gris', color: 0x5a6065, metal: 0.5, flake: 0.8 },
    { name: 'rouge', color: 0x9a1a1a, metal: 0, flake: 0 },
    { name: 'sable', color: 0xb59a6a, metal: 0.2, flake: 0.5 },
  ],
};
