import { constant, mix, ramp, soft, spline, type Fn } from '../kit/curve.ts';
import { polygon, smax, smin, type Field } from '../kit/field.ts';
import { loft } from '../kit/geo.ts';
import { GLOW, LOOK } from '../kit/soup.ts';
import type { V3 } from '../kit/vec.ts';
import type { CarPhysics } from '../physics.ts';
import { BodyKit, type Lod } from '../body/kit.ts';
import { blade, contour, doorMirror, fixWinding, grille, handle, honeycomb, lamp, LENS, lightGuide, lightPanel, plate, projector, rowsOf, sharkFin, wipers } from '../body/details.ts';
import { wheelCenterOf } from '../cabin/cabin.ts';
import { BLACK, box2, dense, doorCut, fin, finFoot, screen, sideWindows } from './common.ts';
import { discRadius, type BuiltDesign, type Design } from './design.ts';

/**
 * Le coupé : un long capot à bossage, l'habitacle reculé sur le train arrière, des hanches larges, une chute de toit continue jusqu'à une
 * courte poupe. Le nez penche en avant au-dessus d'une large bouche ; un bandeau de feux d'une aile à l'autre.
 */
function build(p: CarPhysics, lod: Lod): BuiltDesign {
  const xf = p.front, xr = p.rear, H = p.height;
  const [fa, ra] = p.axleX;
  const belt: Fn = spline([[0.9, 0.885], [0.3, 0.895], [-0.5, 0.925], [-1.1, 0.965], [ra, 0.985], [xr, 1.0]]);
  const edge: Fn = soft([[xf, 0.5], [xf - 0.25, 0.64], [fa + 0.1, 0.7], [0.75, 0.705], [0.5, 0.66], [0.05, 0.585], [-0.4, 0.555], [-1.0, 0.53], [-1.5, 0.57], [ra - 0.3, 0.6], [xr, 0.62]], 0.08);
  const roof: Fn = spline([[0.1, H - 0.03], [-0.15, H + 0.004], [-0.42, H + 0.013], [-0.9, H - 0.022], [-1.4, H - 0.11]]);
  const line: Fn = spline([[fa + 0.2, 0.69], [0.4, 0.7], [-0.4, 0.73], [ra, 0.81], [xr, 0.83]]);
  const low: Fn = spline([[fa, 0.28], [0.2, 0.3], [ra + 0.2, 0.4]]);
  const kit = new BodyKit(
    p,
    {
      width: p.width,
      lower: {
        plan: spline([[xf, 0.83], [fa + 0.45, 0.872], [fa, 0.888], [0.6, 0.872], [-0.2, 0.862], [-0.8, 0.872], [ra, 0.9], [ra - 0.45, 0.888], [xr, 0.83]]),
        shoulder: spline([[xf, 0.62], [fa, 0.7], [0, 0.72], [-0.8, 0.765], [ra, 0.82], [xr, 0.83]]),
        tuck: constant(0.05),
        sill: 0.16,
        tuckPow: 1.9,
        lean: spline([[xf, 0.12], [fa, 0.1], [0.2, 0.075], [-0.8, 0.08], [ra, 0.11], [xr, 0.16]]),
        creases: [
          { z: line, depth: soft([[fa + 0.35, 0], [fa - 0.1, 0.004], [0.55, 0.026], [-0.4, 0.024], [ra + 0.45, 0.01], [ra, 0]], 0.12), width: 0.065, soft: 0.0025 },
          { z: low, depth: soft([[fa - 0.35, 0], [0.5, 0.016], [-0.7, 0.026], [ra + 0.4, 0.008], [ra + 0.2, 0]], 0.08), width: 0.06, soft: 0.004, over: true },
        ],
        flares: [
          { x: fa, z: p.wheelZ[0] + 0.02, r: 0.385, width: 0.25 },
          { x: ra, z: p.wheelZ[1] + 0.03, r: 0.375, width: 0.34, tall: 1.1 },
        ],
        rocker: { z: constant(0.235), slope: 0.45, soft: 0.02 },
        deck: spline([[xf, 0.66], [xf - 0.2, 0.735], [fa + 0.25, 0.81], [fa - 0.1, 0.85], [0.7, 0.895], [0, 0.91], [-1.2, 0.965], [ra - 0.35, 0.955], [xr + 0.12, 0.95], [xr, 0.955]]),
        crown: spline([[xf, 0.05], [fa, 0.06], [0, 0.03], [ra, 0.05], [xr, 0.035]]),
        crests: [
          { y: spline([[xf - 0.1, 0.22], [fa, 0.28], [0.7, 0.32]]), h: soft([[xf, 0], [xf - 0.35, 0.014], [fa, 0.026], [0.95, 0.022], [0.6, 0]], 0.08), w: constant(0.1) },
          { y: spline([[xf, 0.62], [fa, 0.76], [0.6, 0.75]]), h: soft([[xf, 0.005], [fa + 0.4, 0.024], [fa, 0.034], [fa - 0.5, 0.016], [0.3, 0]], 0.1), w: constant(0.11) },
          { y: spline([[-0.6, 0.76], [ra, 0.77], [xr, 0.72]]), h: soft([[-0.5, 0], [-1.0, 0.02], [ra, 0.035], [ra - 0.4, 0.015], [xr, 0]], 0.1), w: constant(0.13) },
        ],
        // Le nez penche : plus avancé en haut qu'au milieu.
        nose: spline([[0.08, xf - 0.2], [0.16, xf - 0.07], [0.24, xf - 0.045], [0.4, xf - 0.05], [0.54, xf - 0.02], [0.62, xf], [0.69, xf - 0.03], [0.78, xf - 0.1]]),
        noseBow: spline([[0.15, 0.2], [0.4, 0.22], [0.6, 0.27], [0.75, 0.34]]),
        noseBowPow: 2.6,
        tail: spline([[0.12, xr + 0.17], [0.3, xr + 0.06], [0.5, xr + 0.02], [0.66, xr + 0.035], [0.8, xr + 0.03], [0.92, xr + 0.004], [1.0, xr + 0.02]]),
        tailBow: spline([[0.15, 0.14], [0.5, 0.13], [0.9, 0.17]]),
        tailBowPow: 3,
        bottom: soft([[xf, 0.17], [xf - 0.3, 0.145], [fa, 0.145], [ra, 0.145], [xr + 0.3, 0.18], [xr, 0.24]], 0.1),
        rTop: spline([[xf, 0.12], [fa, 0.15], [0.4, 0.1], [-0.8, 0.12], [ra, 0.16], [xr, 0.14]]),
        rNose: spline([[0.15, 0.12], [0.45, 0.1], [0.58, 0.07], [0.7, 0.045]]),
        rTail: spline([[0.2, 0.12], [0.5, 0.12], [0.75, 0.08], [0.95, 0.035]]),
        rNoseTop: 0.1,
        rTailTop: 0.1,
        rBottom: 0.05,
      },
      house: {
        half: spline([[0.9, 0.76], [0.3, 0.78], [-0.4, 0.775], [-1.0, 0.735], [-1.5, 0.68], [xr, 0.6]]),
        belt,
        tumble: constant(0.42),
        curve: 0.12,
        roof,
        roofCrown: 0.06,
        front: { base: [0.69, 0.9], top: [0.02, H - 0.05], bow: 0.19, half: 0.68, sag: 0.026 },
        back: { base: [ra - 0.42, 0.975], top: [-0.78, H - 0.035], bow: 0.13, half: 0.65, sag: 0.03 },
        rCant: 0.075,
        rFront: 0.07,
        rBack: 0.16,
        blend: (x) => mix(0.12, 0.018, ramp(-0.9, 0.3, x)),
      },
      sculpt: (x, yy, z, f) => {
        const y = Math.abs(yy);
        // L'ouïe derrière la roue avant, et le creux sous les phares.
        if (x > fa + 0.5) {
          const w = y + 0.55 * (xf - x);
          return f + 0.014 * ramp(fa + 0.5, fa + 0.72, x) * Math.exp(-(((w - 0.72) / 0.09) ** 2)) * ramp(0.16, 0.28, z) * ramp(0.52, 0.42, z);
        }
        if (x < 1.0 && x > 0.4 && y > 0.6) {
          const u = (x - 0.78) / 0.17, v = (z - 0.5 - 0.15 * (x - 0.78)) / 0.14;
          return f + 0.02 * Math.exp(-(u * u + v * v) * 1.6) * ramp(0.42, 0.62, x) * ramp(1.0, 0.94, x) * ramp(0.6, 0.68, y);
        }
        return f;
      },
    },
    {
      edge,
      belt,
      cabin: (x) => ramp(0.85, 0.45, x) * ramp(ra - 0.6, ra - 0.35, x),
      frontEdge: (y) => xf - 0.105 - 0.3 * (y / 0.62) ** 2,
      rearEdge: (y) => xr + 0.075 + 0.16 * (y / 0.6) ** 2,
      bottom: soft([[xf, 0.17], [xf - 0.3, 0.15], [fa, 0.15], [ra, 0.15], [xr + 0.3, 0.18], [xr, 0.24]], 0.1),
      rows: [constant(0.2), (x) => low(x) - 0.004, (x) => low(x) + 0.004, (x) => line(x) - 0.055, (x) => line(x) - 0.012, (x) => line(x) - 0.003, line, (x) => line(x) + 0.012, ],
      frontRows: [constant(0.24), constant(0.4), constant(0.54), constant(0.62)],
      rearRows: [constant(0.3), constant(0.5), constant(0.7), constant(0.88)],
      fan: 0.14,
    },
    lod,
  );

  // ── Le flanc ──
  let side = kit.side();
  const dloPoly = polygon([[0.75, -0.1], [-1.2, -0.1], [-1.28, 0.02], [-1.02, 0.14], [-0.6, 0.6], [0.75, 0.6]], 0.03);
  const dlo: Field = (x, _y, z) => smax(smax(belt(x) + 0.012 - z, z - (kit.edgeZ(x) - 0.04), 0.035), dloPoly(x, z - 0.93), 0.05);
  side = sideWindows(kit, side, dlo, { frame: 0.016, posts: [(x, z) => Math.abs(x + 0.66 - 0.1 * (z - 1.0)) - 0.02], chrome: 0.008 });
  const [skirt, above] = kit.split(side, (_x, _y, z) => z - 0.205, 0.001);
  kit.trim(skirt, BLACK, 0.008, 0.004);
  side = above;
  const door = doorCut(kit, (z) => 0.55 + 0.12 * (z - 0.6), (z) => -0.67 + 0.12 * (z - 0.6), 0.235, { r: 0.06 });
  const [d1, r1] = kit.split(side, door, 0.002);
  const bumpR: Field = (x, _y, z) => smax(x - (ra - 0.22), z - 0.6, 0.02);
  const [b1, r2] = kit.split(r1, bumpR, 0.0015);
  // L'ouïe : trois lames dans une fente derrière la roue avant.
  const gill = polygon([[0.9, 0.42], [0.72, 0.44], [0.7, 0.6], [0.86, 0.6], [0.93, 0.5]], 0.02);
  const r3 = grille(kit, r2, (x, _y, z) => gill(x, z), { depth: 0.035, lines: [0.46, 0.505, 0.55].map((z) => dense([[0.66, z], [0.96, z - 0.012]], 8)), spot: (x, z) => kit.onSide(x, z), look: LOOK.piano, bar: [0.014, 0.007], recess: 0.012 });
  for (const g of [d1, b1, r3]) kit.paint(g);
  handle(kit, -0.44, line(-0.44) + 0.09, { flush: true, length: 0.18, height: 0.026 });

  // ── L'avant ──
  const E = (y: number, z: number) => kit.onEnd(y, z, 1);
  const wrap = (x: number, y: number): number => y + 0.55 * (xf - x);
  let nose = kit.nose();
  const headPoly = polygon([[0.56, 0.572], [0.56, 0.618], [0.72, 0.638], [0.9, 0.652], [1.0, 0.654], [0.97, 0.612], [0.86, 0.572], [0.7, 0.556]], 0.014);
  const head: Field = (x, y, z) => headPoly(wrap(x, y), z);
  nose = lamp(kit, nose, head, { depth: 0.08, rim: 0.005, bezel: { color: 0x0a0b0d, rough: 0.25, metal: 0.4 } });
  for (const [y, z, r] of [[0.6, 0.594, 0.026], [0.682, 0.598, 0.026]] as const) projector(kit, E(y, z), 0.034, r, { ring: LOOK.darkAlloy });
  lightGuide(kit, dense([[0.553, 0.58], [0.553, 0.618], [0.66, 0.632], [0.76, 0.641]], 5).map(([y, z]) => E(y, z)), 0.012, 0.0045, 0xf7faff, GLOW.drl);
  // Une fente étroite d'un phare à l'autre, barrée d'une aile chromée, et une large bouche basse.
  const slotPoly = polygon([[0, 0.465], [0.46, 0.47], [0.52, 0.505], [0.49, 0.565], [0, 0.585], [-0.49, 0.565], [-0.52, 0.505], [-0.46, 0.47]], 0.02);
  nose = grille(kit, nose, (_x, y, z) => slotPoly(y, z), { depth: 0.08, lines: honeycomb(0, 0.53, 0.45, 0.6, 0.018), spot: E, look: LOOK.blackPlastic, bar: [0.004, 0.014], recess: 0.028, frame: { look: LOOK.piano, width: 0.012, h: 0.004 } });
  kit.out.trim.addBoth(blade(dense([[0, 0.528], [0.3, 0.527], [0.49, 0.522]], 8).map(([y, z]) => E(y, z)), [[-0.03, -0.009], [-0.008, -0.009], [-0.004, 0], [-0.008, 0.009], [-0.03, 0.009]]), LOOK.satin);
  const lowPoly = polygon([[0, 0.195], [0.44, 0.195], [0.56, 0.3], [0.52, 0.375], [0, 0.38], [-0.52, 0.375], [-0.56, 0.3], [-0.44, 0.195]], 0.025);
  nose = grille(kit, nose, (_x, y, z) => lowPoly(y, z), { depth: 0.06, lines: rowsOf(0, 0.57, 0.225, 0.37, 0.034), spot: E, look: LOOK.piano, bar: [0.008, 0.016], recess: 0.02 });
  const ductPoly = polygon([[0.64, 0.22], [0.78, 0.24], [0.86, 0.43], [0.76, 0.46], [0.66, 0.36]], 0.02);
  nose = grille(kit, nose, (x, y, z) => ductPoly(y + 0.2 * (xf - x - 0.1), z), { depth: 0.04, lines: [dense([[0.7, 0.2], [0.76, 0.34], [0.84, 0.48]], 8)], spot: E, look: LOOK.piano, bar: [0.012, 0.012], recess: 0.012 });
  const [lip, n2] = kit.split(nose, (_x, _y, z) => z - 0.178, 0.001);
  kit.trim(lip, BLACK, 0.004);
  const [bump, wing] = kit.split(n2, (x, y, z) => smin(z - 0.553, wrap(x, y) - 0.53, 0.02), 0.0016);
  kit.paint(bump);
  kit.paint(wing);
  const chin = contour(kit, 0.165, 1, fa + p.tyreRadius[0] + 0.1);
  kit.out.trim.addBoth(blade(chin, [[-0.08, -0.01], [0.042, -0.01], [0.048, -0.004], [0.042, 0.003], [-0.08, 0.008]], 0.12, 6), LOOK.piano);
  plate(kit, [E(0, 0.3).p[0] + 0.012, 0, 0.3], [1, 0, 0.0], 0.46, 0.1);

  // ── L'arrière : un bandeau de feux, un large diffuseur ──
  const T = (y: number, z: number) => kit.onEnd(y, z, -1);
  const wrapR = (x: number, y: number): number => y + 0.6 * (x - xr);
  let tail = kit.tail();
  const bandPoly = polygon([[-0.2, 0.735], [0.5, 0.735], [0.9, 0.745], [1.06, 0.79], [1.04, 0.835], [0.9, 0.845], [-0.2, 0.84]], 0.016);
  const band: Field = (x, y, z) => bandPoly(wrapR(x, y), z);
  const inBand = kit.keep(tail, (x, y, z) => band(x, y, z) + 0.01);
  tail = lamp(kit, tail, band, { depth: 0.05, lens: LENS.smoke, far: { color: 0x4a0810, rough: 0.1, metal: 0.1 }, rim: 0.005, bezel: { color: 0x0a0a0b, rough: 0.35, metal: 0.2 } });
  lightPanel(kit, kit.keep(inBand, (_x, _y, z) => Math.abs(z - 0.808) - 0.007), 0.012, 0xff0602, GLOW.tail);
  for (const c of [0.6, 0.7, 0.8]) lightPanel(kit, kit.keep(inBand, (x, y, z) => box2(c, 0.772, 0.04, 0.016, 0.008)(wrapR(x, y), z)), 0.016, 0xff0804, GLOW.stop);
  lightPanel(kit, kit.keep(inBand, (x, y, z) => box2(0.48, 0.772, 0.05, 0.014, 0.008)(wrapR(x, y), z)), 0.016, 0xf4f6f8, GLOW.reverse);
  const trunk = polygon([[0, 0.845], [0.5, 0.848], [0.56, 0.86], [0.58, 1.2], [-0.58, 1.2], [-0.56, 0.86], [-0.5, 0.848]], 0.02);
  void trunk;
  const niche = box2(0, 0.63, 0.31, 0.07, 0.03);
  const [inNiche, t1] = kit.split(tail, (_x, y, z) => niche(y, z), 0.0006);
  kit.pocket(tail, (_x, y, z) => niche(y, z), 0.04, BLACK);
  kit.trim(inNiche, BLACK, -0.038);
  plate(kit, [T(0, 0.63).p[0] + 0.006, 0, 0.63], [-1, 0, 0.0]);
  const diffTop = (y: number): number => 0.385 + 0.04 * ramp(0.35, 0.6, y) - 0.12 * ramp(0.72, 0.84, y);
  const [diff, t2] = kit.split(t1, (_x, y, z) => z - diffTop(y), 0.001);
  kit.pierced(diff, BLACK, 0.003, 0.018, 0.06);
  for (const y of [0.1, 0.22, 0.34]) kit.out.trim.addBoth(fin([T(y, 0.3).p[0] + 0.14, y, finFoot(kit, T(y, 0.3).p[0] + 0.02)], 0.2, 0.12), BLACK);
  const [bump2, rest] = kit.split(t2, (_x, _y, z) => z - 0.6, 0.0015);
  kit.paint(bump2);
  kit.paint(rest);
  kit.out.trim.addBoth(blade([0.62, 0.66, 0.7, 0.74].map((y) => T(y, 0.46)), [[0, -0.009], [0.003, -0.009], [0.003, 0.009], [0, 0.009]]), { color: 0x8c0a12, rough: 0.15, metal: 0.1 });

  // ── Le dessus ──
  const cowl: Fn = (y) => 0.69 - 0.19 * (y / 0.68) ** 2;
  const header: Fn = (y) => 0.03 - 0.08 * (y / 0.58) ** 2;
  const roofEnd: Fn = (y) => -0.82 - 0.04 * (y / 0.55) ** 2;
  const glassEnd: Fn = (y) => ra - 0.36 + 0.14 * (y / 0.6) ** 2;
  let hood = kit.top(kit.lines.frontEdge, (y) => cowl(y) + 0.045, 0.002);
  // Deux ouïes de capot.
  const vent: Field = (x, y) => box2(1.05, 0.3, 0.15, 0.045, 0.03)(x + 0.35 * (y - 0.3), y);
  hood = grille(kit, hood, vent, { depth: 0.03, lines: [0.96, 1.02, 1.08, 1.14].map((x) => dense([[x, 0.2], [x - 0.04, 0.4]], 10)), spot: (x, y) => kit.onTop(x, y), look: LOOK.piano, bar: [0.026, 0.006], recess: 0.008 });
  kit.paint(hood);
  kit.trim(kit.top((y) => cowl(y) + 0.045, (y) => cowl(y) - 0.008, 0.002), LOOK.blackPlastic, -0.006);
  screen(kit, (y) => cowl(y) - 0.008, header, 0.03);
  kit.paint(kit.top((y) => header(y) - 0.003, (y) => roofEnd(y) + 0.003, 0.0035));
  screen(kit, roofEnd, (y) => glassEnd(y) + 0.003, 0.035, 0.008);
  kit.paint(kit.top((y) => glassEnd(y) - 0.002, kit.lines.rearEdge, 0.002));
  wipers(kit, cowl, 0.6);
  sharkFin(kit, -0.72, 'paint');
  doorMirror(kit, { x: 0.5, z: 0.9, out: 0.13, up: 0.045, back: 0.02, cap: 'paint', size: [0.07, 0.1, 0.06] });
  // Le bec de poupe.
  const ducktail: V3[][] = [];
  const N = lod === 0 ? 28 : 12;
  for (let k = 0; k <= N; k++) {
    const y = -0.66 + (1.32 * k) / N, q = Math.abs(y) / 0.66;
    const x0 = kit.lines.rearEdge(Math.min(Math.abs(y), 0.62)) + 0.03;
    const a = kit.onTop(x0 + 0.05, Math.min(Math.abs(y), 0.62)).p, t = 1 - 0.7 * q ** 8;
    ducktail.push([[a[0] + 0.03, y, a[2] - 0.004], [a[0] - 0.03, y, a[2] + 0.008 * t], [a[0] - 0.075 * t, y, a[2] + 0.024 * t], [a[0] - 0.082 * t, y, a[2] + 0.018 * t], [a[0] - 0.055, y, a[2] - 0.02], [a[0] - 0.02, y, a[2] - 0.02]]);
  }
  kit.out.accent.add(fixWinding(loft(ducktail, { caps: true, crease: 0.5 })), { color: 0xffffff, rough: 0.3, metal: 0 });
  kit.wheelhouses();

  const wheelCenter = wheelCenterOf(p.seat, 0.52, 0.335);
  const wheel = (a: 0 | 1) => ({
    radius: p.tyreRadius[a], width: p.tyreWidth[a], rim: p.rimRadius[a], style: 'flow' as const, face: { color: 0x74797f, rough: 0.28, metal: 0.95 }, body: { color: 0x4a4e53, rough: 0.35, metal: 0.9 }, lip: { color: 0x8b9096, rough: 0.2, metal: 1 },
    bolts: 5, et: a === 0 ? 0.026 : 0.012, dish: a === 0 ? 0.01 : 0.02, tread: 'sport' as const, disc: { radius: discRadius(p.rimRadius[a], a === 0 ? 0.8 : 0.74), thickness: a === 0 ? 0.03 : 0.022, drilled: true, slotted: false, vented: true, hat: LOOK.darkAlloy },
  });
  return {
    kit,
    cabin: {
      seats: 'sport', rear: 'plus2', main: { color: 0x4a1d12, rough: 0.6, metal: 0, ao: 0.85 }, second: { color: 0x17171a, rough: 0.7, metal: 0, ao: 0.8 }, headliner: { color: 0x1d1d20, rough: 0.95, metal: 0, ao: 0.7 },
      accent: { color: 0xc9a25a, rough: 0.4, metal: 0.6 }, cowlX: cowl(0), cowl, backX: ra - 0.1, belt, dlo, floorZ: 0.19, dashTop: 0.885, dashStyle: 'cockpit', wheel: 'flat', wheelRadius: 0.178, columnTilt: 0.36, wheelCenter,
      roof: [header, roofEnd], driver: { suit: 0x7a1016, helmet: 0x14161a },
    },
    chassis: {
      wheels: [wheel(0), wheel(1)], look: { caliper: { color: 0xd8a013, rough: 0.28, metal: 0.1 }, spring: { color: 0xd8a013, rough: 0.4, metal: 0.1 }, arm: LOOK.alloy, damper: { color: 0x8f949a, rough: 0.3, metal: 0.9 } },
      towerZ: [0.74, 0.74], wheelCenter, columnTilt: 0.36, caliperSpan: [1.15, 0.85],
    },
    platform: { floorZ: 0.19, cowlX: cowl(0), bonnetZ: 0.83, engine: { layout: 'v', transverse: false, cover: { color: 0x8c1116, rough: 0.45, metal: 0.2 }, intake: LOOK.darkAlloy }, tips: LOOK.chrome, tipShape: 'round', tipLength: 0.18 },
  };
}

export const coupe: Design = {
  name: 'Coupé',
  build,
  paints: [
    { name: 'bleu', color: 0x0c2f6e, metal: 0.6, flake: 1 },
    { name: 'argent', color: 0x9ba1a6, metal: 0.85, flake: 1 },
    { name: 'noir', color: 0x07080a, metal: 0.4, flake: 0.8 },
    { name: 'orange', color: 0xc9500a, metal: 0.3, flake: 0.8 },
    { name: 'vert', color: 0x0f3b26, metal: 0.5, flake: 1 },
  ],
};
