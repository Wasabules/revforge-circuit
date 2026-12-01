import { constant, mix, ramp, soft, spline, type Fn } from '../kit/curve.ts';
import { polygon, smax, smin, type Field } from '../kit/field.ts';
import { loft } from '../kit/geo.ts';
import { GLOW, LOOK, type Look } from '../kit/soup.ts';
import type { V3 } from '../kit/vec.ts';
import type { CarPhysics } from '../physics.ts';
import { BodyKit, type Lod } from '../body/kit.ts';
import { wheelCenterOf } from '../cabin/cabin.ts';
import { dense, fin } from './common.ts';
import { discRadius, type BuiltDesign, type Design } from './design.ts';
import { blade, contour, doorMirror, fixWinding, grille, handle, honeycomb, lamp, LENS, lightGuide, lightPanel, plate, projector, sharkFin, wiper } from '../body/details.ts';

/**
 * La compacte sportive : deux volumes tendus, épaules marquées, ailes larges, phares en lame, grande bouche à nid d'abeilles, becquet de
 * toit et diffuseur.
 */
function build(p: CarPhysics, lod: Lod): BuiltDesign {
  const xf = p.front, xr = p.rear, hw = p.width / 2;
  const [fa, ra] = p.axleX;
  const belt: Fn = spline([[fa - 0.2, 0.945], [0.2, 0.965], [-0.5, 1.0], [ra + 0.2, 1.05], [xr + 0.2, 1.1]]);
  const edge: Fn = soft([[xf, 0.5], [xf - 0.25, 0.66], [fa + 0.1, 0.715], [fa - 0.35, 0.715], [0.55, 0.655], [0.12, 0.605], [-0.5, 0.59], [-1.2, 0.575], [xr, 0.53]], 0.07);
  const roof: Fn = spline([[0.3, p.height - 0.06], [-0.1, p.height - 0.012], [-0.42, p.height], [-1.0, p.height - 0.03], [-1.6, p.height - 0.095], [-1.9, p.height - 0.15]]);
  const shoulder: Fn = spline([[xf, 0.69], [fa, 0.79], [0, 0.825], [ra, 0.885], [xr, 0.9]]);
  const line: Fn = spline([[fa + 0.3, 0.79], [0.2, 0.825], [-0.6, 0.855], [ra, 0.885], [xr, 0.9]]);
  const low: Fn = spline([[fa, 0.3], [0.2, 0.325], [ra, 0.39]]);
  const kit = new BodyKit(
    p,
    {
      width: p.width,
      lower: {
        plan: spline([[xf, 0.8], [fa + 0.45, 0.852], [fa, 0.868], [0.5, 0.858], [-0.5, 0.862], [ra, 0.872], [ra - 0.45, 0.858], [xr, 0.82]]),
        shoulder,
        tuck: constant(0.04),
        sill: 0.18,
        tuckPow: 2,
        lean: spline([[xf, 0.06], [0, 0.06], [ra, 0.05], [xr, 0.05]]),
        creases: [
          { z: line, depth: soft([[fa + 0.3, 0], [fa - 0.2, 0.0], [0.5, 0.022], [-0.9, 0.024], [ra - 0.1, 0.012], [xr, 0.004]], 0.1), width: 0.06, soft: 0.0025 },
          { z: low, depth: soft([[fa - 0.3, 0], [0.45, 0.014], [-0.8, 0.02], [ra + 0.3, 0]], 0.08), width: 0.055, soft: 0.004, over: true },
        ],
        flares: [
          { x: fa, z: p.wheelZ[0] + 0.02, r: 0.385, amp: hw - 0.87, width: 0.23, lip: 0.003 },
          { x: ra, z: p.wheelZ[1] + 0.02, r: 0.37, amp: hw - 0.874, width: 0.26, lip: 0.003 },
        ],
        rocker: { z: constant(0.255), slope: 0.4, soft: 0.02 },
        deck: spline([[xf, 0.75], [xf - 0.2, 0.83], [fa + 0.3, 0.9], [fa, 0.94], [fa - 0.35, 0.985], [0, 1.0], [ra, 1.06], [xr, 1.06]]),
        crown: spline([[xf, 0.07], [fa, 0.06], [0, 0.03], [xr, 0.05]]),
        // Deux nervures de capot, et la crête de l'aile.
        crests: [
          { y: spline([[xf - 0.1, 0.4], [fa, 0.5], [0.8, 0.56]]), h: soft([[xf, 0], [xf - 0.25, 0.012], [fa, 0.018], [fa - 0.3, 0.012], [0.5, 0]], 0.06), w: constant(0.06) },
          { y: spline([[xf, 0.6], [fa, 0.73], [0.6, 0.74]]), h: soft([[xf, 0], [fa + 0.4, 0.012], [fa, 0.02], [fa - 0.4, 0.012], [0.3, 0]], 0.08), w: constant(0.09) },
        ],
        nose: spline([[0.1, xf - 0.16], [0.2, xf - 0.06], [0.3, xf - 0.015], [0.42, xf], [0.56, xf - 0.004], [0.68, xf - 0.028], [0.78, xf - 0.07], [0.9, xf - 0.15]]),
        noseBow: spline([[0.15, 0.26], [0.45, 0.28], [0.66, 0.34], [0.8, 0.4]]),
        noseBowPow: 2.5,
        tail: spline([[0.15, xr + 0.12], [0.3, xr + 0.035], [0.46, xr], [0.58, xr + 0.004], [0.66, xr + 0.035], [0.8, xr + 0.04], [0.95, xr + 0.045], [1.1, xr + 0.09]]),
        tailBow: spline([[0.15, 0.15], [0.5, 0.13], [0.7, 0.16], [1, 0.19]]),
        tailBowPow: 3,
        bottom: soft([[xf, 0.2], [xf - 0.3, 0.17], [fa, 0.17], [ra, 0.17], [xr + 0.3, 0.2], [xr, 0.24]], 0.1),
        rTop: spline([[xf, 0.08], [fa, 0.12], [0.4, 0.09], [xr, 0.09]]),
        rNose: spline([[0.2, 0.14], [0.5, 0.12], [0.66, 0.06], [0.82, 0.05]]),
        rTail: spline([[0.2, 0.12], [0.5, 0.12], [0.7, 0.1], [1, 0.1]]),
        rNoseTop: 0.1,
        rTailTop: 0.1,
        rBottom: 0.05,
      },
      house: {
        half: spline([[fa - 0.2, 0.765], [0.2, 0.795], [-0.6, 0.8], [ra, 0.775], [xr, 0.72]]),
        belt,
        tumble: constant(0.36),
        curve: 0.1,
        roof,
        roofCrown: 0.06,
        front: { base: [fa - 0.27, 0.985], top: [0.16, p.height - 0.052], bow: 0.18, half: 0.7, sag: 0.028 },
        back: { base: [xr + 0.07, 1.06], top: [xr + 0.52, p.height - 0.11], bow: 0.15, half: 0.7, sag: 0.02 },
        rCant: 0.085,
        rFront: 0.07,
        rBack: 0.06,
        blend: (x) => mix(0.09, 0.02, ramp(-1.3, 0.2, x)),
      },
      // Le bouclier : deux creux qui cernent la bouche, et un pli sous les phares.
      sculpt: (x, yy, z, f) => {
        if (x > fa + 0.5) {
          const y = Math.abs(yy);
          const w = y + 0.55 * (xf - x);
          const cheek = Math.exp(-(((w - 0.66) / 0.1) ** 2)) * ramp(0.2, 0.32, z) * ramp(0.6, 0.5, z);
          return f + 0.018 * cheek;
        }
        return f;
      },
    },
    {
      edge,
      belt,
      cabin: (x) => ramp(1.0, 0.6, x),
      frontEdge: (y) => xf - 0.115 - 0.3 * (y / 0.62) ** 2,
      rearEdge: (y) => xr + 0.47 + 0.07 * (y / 0.55) ** 2,
      bottom: soft([[xf, 0.2], [xf - 0.3, 0.175], [fa, 0.175], [ra, 0.175], [xr + 0.3, 0.2], [xr, 0.25]], 0.1),
      rows: [constant(0.215), (x) => low(x) - 0.004, (x) => low(x) + 0.004, (x) => line(x) - 0.05, (x) => line(x) - 0.012, (x) => line(x) - 0.003, line, (x) => line(x) + 0.012],
      frontRows: [constant(0.26), constant(0.4), constant(0.6), constant(0.68)],
      rearRows: [constant(0.3), constant(0.46), constant(0.58), constant(0.66), constant(0.95), constant(1.04)],
    },
    lod,
  );
  const { F } = kit;
  void F;
  const black: Look = { color: 0x0d0e10, rough: 0.42, metal: 0 };

  // ── Le flanc ──
  let side = kit.side();
  const dloPoly = polygon([[0.75, 0], [-1.5, 0.02], [-1.54, 0.1], [-1.22, 0.7], [0.75, 0.7]], 0.02);
  const dlo: Field = (x, _y, z) => smax(smax(belt(x) + 0.012 - z, z - (kit.edgeZ(x) - 0.052), 0.05), dloPoly(x, z - 0.95), 0.05);
  const [win, shell] = kit.split(side, dlo, 0.0015);
  const pillarB = (x: number, z: number): number => Math.abs(x + 0.315 + 0.06 * (z - 1.0)) - 0.045;
  const pillarQ = (x: number, z: number): number => Math.abs(x + 1.13 + 0.1 * (z - 1.0)) - 0.026;
  kit.trim(kit.band(win, dlo, -0.018, 0.1), LOOK.piano, 0.001);
  let pane = kit.keep(win, (x, y, z) => dlo(x, y, z) + 0.018);
  for (const pillar of [pillarB, pillarQ]) {
    const [post, rest] = kit.split(pane, (x, _y, z) => pillar(x, z), 0.0008);
    kit.trim(post, LOOK.piano, 0.001);
    pane = rest;
  }
  kit.glass(pane, 0.004);
  side = shell;
  // Le bas de caisse noir.
  const [skirt, above] = kit.split(side, (_x, _y, z) => z - 0.228, 0.001);
  kit.trim(skirt, black, 0.006, 0.003);
  side = above;
  const top = (x: number): number => kit.edgeZ(x) - 0.022;
  const door1: Field = (x, _y, z) => smax(smax(x - (0.64 + 0.1 * (z - 0.6)), -0.318 - x, 0.03), smax(0.25 - z, z - top(x), 0.03), 0.06);
  const door2: Field = (x, _y, z) => smax(smax(x + 0.324, -(x + 1.27) + 0.12 * (z - 0.8), 0.03), smax(smax(0.25 - z, z - top(x), 0.03), 0.045 - kit.archDist[1](x, z), 0.06), 0.06);
  const [d1, r1] = kit.split(side, door1, 0.002);
  const [d2, r2] = kit.split(r1, door2, 0.002);
  const flap: Field = (x, _y, z) => Math.hypot(x - (ra - 0.24), z - 0.8) - 0.07;
  const [cap, r3] = kit.split(r2, flap, 0.0012);
  const bumperR: Field = (x, _y, z) => smax(x - (ra - 0.2), z - 0.64, 0.02);
  const [bumpR, r4] = kit.split(r3, bumperR, 0.0015);
  for (const g of [d1, d2, cap, bumpR, r4]) kit.paint(g);
  handle(kit, -0.14, line(-0.14) + 0.055);
  handle(kit, -0.98, line(-0.98) + 0.05);

  // ── L'avant ──
  const wrap = (x: number, y: number): number => y + 0.62 * (xf - x);
  let nose = kit.nose();
  const bumper: Field = (x, y, z) => smin(z - 0.645, wrap(x, y) - 0.4, 0.03);
  const headPoly = polygon([[0.42, 0.69], [0.43, 0.712], [0.62, 0.745], [0.86, 0.77], [1.06, 0.79], [1.02, 0.745], [0.9, 0.702], [0.72, 0.666], [0.56, 0.66]], 0.012);
  const head: Field = (x, y, z) => headPoly(wrap(x, y), z);
  nose = lamp(kit, nose, head, { depth: 0.07, rim: 0.005 });
  const spotE = (a: number, b: number) => kit.onEnd(a, b, 1);
  for (const [w, z, r] of [[0.52, 0.697, 0.021], [0.6, 0.706, 0.021], [0.68, 0.715, 0.021]] as const) projector(kit, spotE(w - 0.03, z), 0.03, r);
  lightGuide(kit, Array.from({ length: 16 }, (_, k) => spotE(0.42 + (0.38 * k) / 15, 0.688 - 0.016 * Math.sin((Math.PI * k) / 15) + 0.022 * (k / 15))), 0.012, 0.0045, 0xf6f9ff, GLOW.drl);
  const slot: Field = (x, y, z) => smax(Math.abs(z - 0.705 - 0.0 * x) - 0.018, y - 0.39, 0.02);
  nose = grille(kit, nose, slot, { depth: 0.05, lines: honeycomb(0, 0.42, 0.67, 0.74, 0.016), spot: spotE, look: LOOK.piano, bar: [0.004, 0.01], recess: 0.012 });
  const mouthPoly = polygon([[0, 0.25], [0.36, 0.25], [0.48, 0.36], [0.41, 0.53], [0, 0.545], [-0.41, 0.53], [-0.48, 0.36], [-0.36, 0.25]], 0.03);
  const mouth: Field = (_x, y, z) => mouthPoly(y, z);
  nose = grille(kit, nose, mouth, { depth: 0.07, lines: honeycomb(0, 0.5, 0.23, 0.56, 0.029), spot: spotE, look: LOOK.piano, bar: [0.006, 0.016], recess: 0.02, frame: { look: LOOK.piano, width: 0.012, h: 0.004 } });
  const ductPoly = polygon([[0.6, 0.27], [0.78, 0.29], [0.84, 0.48], [0.73, 0.46], [0.62, 0.37]], 0.02);
  const duct: Field = (x, y, z) => ductPoly(y + 0.2 * (xf - x - 0.1), z);
  nose = grille(kit, nose, duct, { depth: 0.035, lines: [[[0.55, 0.335], [0.65, 0.34], [0.75, 0.35], [0.85, 0.365]], [[0.6, 0.4], [0.7, 0.405], [0.8, 0.415], [0.86, 0.425]]].map((l) => dense(l as [number, number][], 5)), spot: spotE, look: LOOK.piano, bar: [0.014, 0.008], recess: 0.016 });
  const [lip, n2] = kit.split(nose, (_x, _y, z) => z - 0.222, 0.001);
  kit.trim(lip, black, 0.004);
  const [bump, wing] = kit.split(n2, bumper, 0.0016);
  kit.paint(bump);
  kit.paint(wing);
  const chin = contour(kit, 0.2, 1, fa + p.tyreRadius[0] + 0.1);
  kit.out.trim.addBoth(blade(chin, [[-0.06, -0.012], [0.03, -0.012], [0.036, -0.006], [0.03, 0.002], [-0.06, 0.006]]), LOOK.piano);
  plate(kit, spotE(0, 0.615).p.map((v, k) => v + (k === 0 ? 0.004 : 0)) as V3, [1, 0, 0.06]);

  // ── L'arrière ──
  let tail = kit.tail();
  const spotR = (a: number, b: number) => kit.onEnd(a, b, -1);
  const rearGlass = polygon([[0, 1.085], [0.57, 1.1], [0.46, 1.335], [0, 1.345], [-0.46, 1.335], [-0.57, 1.1]], 0.05);
  const [bl, t1] = kit.split(tail, (_x, y, z) => rearGlass(y, z), 0.0015);
  kit.trim(kit.band(bl, (_x, y, z) => rearGlass(y, z), -0.022, 0.1), LOOK.piano);
  kit.glass(kit.keep(bl, (_x, y, z) => rearGlass(y, z) + 0.022), 0.002);
  const wrapR = (x: number, y: number): number => y + 0.7 * (x - xr);
  const tailPoly = polygon([[0.32, 0.9], [0.32, 0.935], [0.62, 0.975], [0.88, 1.0], [1.08, 0.995], [1.06, 0.95], [0.94, 0.885], [0.74, 0.855], [0.6, 0.878]], 0.014);
  const tl: Field = (x, y, z) => tailPoly(wrapR(x, y), z);
  const inTail = kit.keep(t1, (x, y, z) => tl(x, y, z) + 0.012);
  tail = lamp(kit, t1, tl, { depth: 0.05, lens: LENS.darkRed, far: { color: 0x6a0710, rough: 0.1, metal: 0.1 }, rim: 0.004, bezel: { color: 0x100304, rough: 0.3, metal: 0.3 } });
  lightPanel(kit, kit.band(inTail, (x, y, z) => Math.abs(z - (0.932 + 0.05 * (wrapR(x, y) - 0.3))) - 0.006, -1, 0), 0.014, 0xff2416, GLOW.tail);
  lightPanel(kit, kit.keep(inTail, (x, y, z) => smax(Math.abs(z - (0.9 + 0.03 * (wrapR(x, y) - 0.6))) - 0.013, Math.abs(wrapR(x, y) - 0.78) - 0.14, 0.005)), 0.02, 0xff2a1a, GLOW.stop);
  lightPanel(kit, kit.keep(inTail, (x, y, z) => smax(Math.abs(z - 0.975) - 0.009, Math.abs(wrapR(x, y) - 0.8) - 0.1, 0.005)), 0.018, 0xf4f6f8, GLOW.reverse);
  const gatePoly = polygon([[0, 0.64], [0.5, 0.64], [0.6, 0.72], [0.625, 0.95], [0.6, 1.04], [0.5, 1.44], [-0.5, 1.44], [-0.6, 1.04], [-0.625, 0.95], [-0.6, 0.72], [-0.5, 0.64]], 0.04);
  const [gate, t2] = kit.split(tail, (_x, y, z) => gatePoly(y, z), 0.002);
  const [gate2, niche] = kit.split(gate, (_x, y, z) => -smax(Math.abs(y) - 0.3, Math.abs(z - 0.755) - 0.075, 0.03), 0.0008);
  kit.paint(gate2);
  kit.pocket(gate, (_x, y, z) => smax(Math.abs(y) - 0.3, Math.abs(z - 0.755) - 0.075, 0.03), 0.036, black);
  kit.trim(niche, black, -0.034);
  plate(kit, [spotR(0, 0.755).p[0] + 0.006, 0, 0.755], [-1, 0, 0.02]);
  const [diff, t3] = kit.split(t2, (_x, y, z) => smax(z - (0.4 - 0.06 * ramp(0.45, 0.7, Math.abs(y))), -1, 0.01), 0.001);
  const [bump2, rest] = kit.split(t3, (_x, _y, z) => z - 0.64, 0.0015);
  kit.paint(bump2);
  kit.paint(rest);
  kit.pierced(diff, black, 0.003, 0.02, 0.06);
  for (const y of [0.1, 0.22]) {
    const s = spotR(y, 0.25);
    kit.out.trim.addBoth(fin([s.p[0] + 0.1, y, 0.2], 0.16, 0.1), black);
  }
  const reflector = spotR(0.68, 0.47);
  kit.out.trim.addBoth(blade([spotR(0.6, 0.47), spotR(0.64, 0.47), reflector, spotR(0.72, 0.47), spotR(0.75, 0.47)], [[0, -0.011], [0.003, -0.011], [0.003, 0.011], [0, 0.011]]), { color: 0x8c0a12, rough: 0.15, metal: 0.1 });

  // ── Le dessus ──
  const cowl: Fn = (y) => fa - 0.285 - 0.17 * (y / 0.7) ** 2;
  const header: Fn = (y) => 0.16 - 0.07 * (y / 0.6) ** 2;
  kit.paint(kit.top(kit.lines.frontEdge, (y) => cowl(y) + 0.045, 0.002));
  kit.trim(kit.top((y) => cowl(y) + 0.045, (y) => cowl(y) - 0.008, 0.002), LOOK.blackPlastic, -0.006);
  const ws = kit.top((y) => cowl(y) - 0.008, header, 0.004);
  const frit: Field = (x, y) => -Math.min(edge(x) - 0.004 - y, x - header(y), cowl(y) - 0.008 - x);
  kit.trim(kit.keep(ws, (x, y, z) => -0.032 - frit(x, y, z)), LOOK.piano, -0.001);
  kit.glass(kit.keep(ws, (x, y, z) => frit(x, y, z) + 0.032), 0.001);
  kit.paint(kit.top((y) => header(y) - 0.003, kit.lines.rearEdge, 0.0035));
  wiper(kit, [cowl(0.62) + 0.0, 0.58], [cowl(0) - 0.32, 0.36], [[cowl(0) - 0.04, 0.12], [cowl(0.5) - 0.42, 0.58]]);
  wiper(kit, [cowl(0.1) + 0.02, -0.02], [cowl(0) - 0.3, -0.25], [[cowl(0) - 0.04, -0.5], [cowl(0.3) - 0.36, -0.02]]);
  sharkFin(kit, -1.3);
  doorMirror(kit, { x: 0.6, z: 0.985, out: 0.135, up: 0.045, back: 0.03, cap: 'black' });
  // Le becquet.
  const sp: V3[][] = [];
  const N = lod === 0 ? 24 : 10;
  for (let k = 0; k <= N; k++) {
    const y = -0.53 + (1.06 * k) / N;
    const x0 = kit.lines.rearEdge(Math.abs(y));
    const a = kit.onTop(x0 + 0.05, Math.abs(y) < 0.52 ? y : 0.52 * Math.sign(y)).p;
    const b = kit.onTop(x0 + 0.004, Math.abs(y) < 0.52 ? y : 0.52 * Math.sign(y)).p;
    const t = 1 - Math.pow(Math.abs(y) / 0.53, 6) * 0.55;
    sp.push([[a[0], y, a[2] - 0.004], [b[0], y, b[2] + 0.004 * t], [b[0] - 0.1 * t, y, b[2] - 0.006 * t], [b[0] - 0.155 * t, y, b[2] - 0.016 * t], [b[0] - 0.158 * t, y, b[2] - 0.024 * t], [b[0] - 0.1 * t, y, b[2] - 0.034 * t], [b[0] - 0.02, y, b[2] - 0.045]]);
  }
  kit.out.accent.add(fixWinding(loft(sp, { caps: true, crease: 0.55 })), { color: 0xffffff, rough: 0.3, metal: 0 });
  kit.wheelhouses();
  const wheelCenter = wheelCenterOf(p.seat, 0.49, 0.4);
  const disc = { thickness: 0.024, drilled: false, slotted: true, vented: true };
  const wheel = (a: 0 | 1) => ({
    radius: p.tyreRadius[a], width: p.tyreWidth[a], rim: p.rimRadius[a], style: 'doubleSpoke' as const,
    face: { color: 0xc2c6cb, rough: 0.24, metal: 1 }, body: { color: 0x15161a, rough: 0.32, metal: 0.5 }, bolts: 5, et: 0.03, dish: 0.004, tread: 'sport' as const,
    disc: { ...disc, radius: discRadius(p.rimRadius[a], a === 0 ? 0.78 : 0.68), thickness: a === 0 ? 0.024 : 0.012, vented: a === 0 },
  });
  return {
    kit,
    cabin: {
      seats: 'sport', rear: 'bench', main: { color: 0x1a1b1e, rough: 0.9, metal: 0, ao: 0.8 }, second: { color: 0x202226, rough: 0.8, metal: 0, ao: 0.75 }, headliner: { color: 0x2c2d30, rough: 0.95, metal: 0, ao: 0.7 },
      accent: { color: 0xb3121d, rough: 0.6, metal: 0 }, cowlX: cowl(0), cowl, backX: xr + 0.5, belt, dlo, floorZ: 0.215, dashTop: 0.985, dashStyle: 'modern', wheel: 'flat', wheelRadius: 0.18, columnTilt: 0.42, wheelCenter,
      roof: [header, kit.lines.rearEdge], driver: { suit: 0x1d2430, helmet: 0xd8d8d6 },
    },
    chassis: {
      wheels: [wheel(0), wheel(1)], look: { caliper: { color: 0xb3121d, rough: 0.3, metal: 0.1 }, spring: { color: 0xb3121d, rough: 0.4, metal: 0.1 }, arm: LOOK.darkSteel, damper: { color: 0x1b1c1f, rough: 0.4, metal: 0.4 } },
      towerZ: [0.82, 0.62], wheelCenter, columnTilt: 0.42, caliperSpan: [0.95, 0.72],
    },
    platform: { floorZ: 0.215, cowlX: cowl(0), bonnetZ: 0.9, engine: { layout: 'inline', transverse: true, cover: { color: 0xb3121d, rough: 0.5, metal: 0.1 }, intake: LOOK.blackPlastic }, tips: LOOK.chrome, tipShape: 'round' },
  };
}

export const compact: Design = {
  name: 'Compacte',
  build,
  paints: [
    { name: 'rouge', color: 0xa90d18, metal: 0.15, flake: 0.5 },
    { name: 'blanc', color: 0xe4e6e8, metal: 0, flake: 0 },
    { name: 'gris', color: 0x4b5157, metal: 0.75, flake: 1 },
    { name: 'bleu', color: 0x0d3f8f, metal: 0.55, flake: 1 },
    { name: 'jaune', color: 0xe0a800, metal: 0, flake: 0, accent: 0x0a0a0b },
  ],
};
