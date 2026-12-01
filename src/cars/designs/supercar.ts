import { constant, mix, ramp, soft, spline, type Fn } from '../kit/curve.ts';
import { polygon, smax, smin, type Field } from '../kit/field.ts';
import { loft } from '../kit/geo.ts';
import { GLOW, LOOK, type Look } from '../kit/soup.ts';
import type { V3 } from '../kit/vec.ts';
import type { CarPhysics } from '../physics.ts';
import { BodyKit, PRIVACY_LOOK, type Lod } from '../body/kit.ts';
import { blade, columnsOf, contour, doorMirror, fixWinding, grille, handle, honeycomb, lamp, LENS, lightGuide, lightPanel, projector, rowsOf, wiper } from '../body/details.ts';
import { wheelCenterOf } from '../cabin/cabin.ts';
import { BLACK, dense, doorCut, fin, finFoot, screen, sideWindows } from './common.ts';
import { discRadius, type BuiltDesign, type Design } from './design.ts';

/**
 * La supercar à moteur central : un coin. Nez au ras du sol, cabine avancée en bulle, flanc creusé d'une grande prise d'air, hanches hautes,
 * capot moteur à persiennes, poupe tronquée toute grillagée, sorties hautes, extracteur et aileron sur mâts.
 */
function build(p: CarPhysics, lod: Lod): BuiltDesign {
  const xf = p.front, xr = p.rear, hw = p.width / 2, H = p.height;
  const [fa, ra] = p.axleX;
  const belt: Fn = spline([[1.2, 0.72], [0.6, 0.745], [0, 0.78], [-0.5, 0.805], [-1.0, 0.82], [xr, 0.83]]);
  const edge: Fn = soft([[xf, 0.42], [xf - 0.25, 0.56], [fa + 0.1, 0.62], [1.1, 0.64], [0.85, 0.63], [0.5, 0.58], [0.1, 0.51], [-0.3, 0.485], [-0.8, 0.5], [-1.2, 0.56], [ra - 0.3, 0.62], [xr, 0.66]], 0.08);
  const roof: Fn = spline([[0.3, H - 0.055], [0.05, H - 0.012], [-0.16, H], [-0.5, H - 0.03], [-1.0, H - 0.12]]);
  const line: Fn = spline([[fa, 0.6], [0.6, 0.58], [0, 0.575], [-0.6, 0.61], [ra, 0.69]]);
  const low: Fn = spline([[fa, 0.24], [0.3, 0.25], [-0.6, 0.3], [ra, 0.42]]);
  const kit = new BodyKit(
    p,
    {
      width: p.width,
      lower: {
        plan: spline([[xf, 0.86], [fa + 0.5, 0.915], [fa, 0.94], [0.75, 0.915], [0.2, 0.89], [-0.3, 0.905], [-0.8, 0.945], [ra, 0.958], [ra - 0.5, 0.945], [xr, 0.9]]),
        shoulder: spline([[xf, 0.42], [fa + 0.3, 0.66], [fa, 0.72], [0.7, 0.66], [0, 0.65], [-0.6, 0.7], [ra, 0.74], [xr, 0.72]]),
        tuck: spline([[fa, 0.05], [0.3, 0.085], [-0.4, 0.09], [ra, 0.06]]),
        sill: 0.12,
        tuckPow: 1.5,
        lean: spline([[xf, 0.2], [fa + 0.3, 0.12], [fa, 0.06], [0.4, 0.15], [-0.4, 0.13], [ra, 0.12], [xr, 0.16]]),
        creases: [
          { z: line, depth: soft([[fa - 0.2, 0], [0.75, 0.022], [0.1, 0.038], [-0.35, 0.03], [-0.8, 0.004], [ra + 0.3, 0]], 0.1), width: 0.08, soft: 0.003 },
          { z: low, depth: soft([[fa - 0.4, 0], [0.4, 0.018], [-0.6, 0.03], [ra + 0.4, 0.006], [ra + 0.2, 0]], 0.08), width: 0.06, soft: 0.004, over: true },
        ],
        flares: [
          { x: fa, z: p.wheelZ[0] + 0.02, r: 0.395, width: 0.26 },
          { x: ra, z: p.wheelZ[1] + 0.02, r: 0.395, width: 0.32, tall: 1.1 },
        ],
        rocker: { z: constant(0.2), slope: 0.3, soft: 0.02 },
        deck: spline([[xf, 0.4], [xf - 0.2, 0.465], [xf - 0.5, 0.545], [fa, 0.6], [1.0, 0.675], [0.4, 0.735], [-0.3, 0.775], [-1.0, 0.81], [ra - 0.3, 0.815], [xr + 0.15, 0.825], [xr, 0.84]]),
        crown: spline([[xf, 0.03], [fa, 0.02], [0, 0.03], [ra, 0.03], [xr, 0.03]]),
        crests: [
          // L'aile avant, haute au-dessus de la roue, et le creux du capot entre les deux.
          { y: spline([[xf, 0.7], [fa + 0.3, 0.81], [fa, 0.84], [0.5, 0.8]]), h: soft([[xf, 0.02], [xf - 0.35, 0.12], [fa + 0.3, 0.232], [fa, 0.25], [0.95, 0.155], [0.5, 0.03], [0.2, 0]], 0.1), w: spline([[xf, 0.24], [fa + 0.2, 0.33], [fa, 0.32], [0.4, 0.18]]) },
          { y: spline([[-0.4, 0.8], [ra, 0.8], [xr, 0.78]]), h: soft([[-0.2, 0], [-0.7, 0.05], [ra, 0.08], [ra - 0.5, 0.02], [xr, 0]], 0.12), w: constant(0.2) },
        ],
        nose: spline([[0.06, xf - 0.16], [0.12, xf - 0.04], [0.18, xf], [0.28, xf - 0.015], [0.36, xf - 0.05], [0.46, xf - 0.11], [0.6, xf - 0.24], [0.75, xf - 0.39], [0.9, xf - 0.54]]),
        noseBow: spline([[0.1, 0.3], [0.3, 0.34], [0.5, 0.32], [0.75, 0.25], [0.9, 0.22]]),
        noseBowPow: 2.2,
        tail: spline([[0.1, xr + 0.22], [0.26, xr + 0.12], [0.44, xr + 0.06], [0.6, xr + 0.03], [0.72, xr + 0.012], [0.81, xr], [0.9, xr + 0.01]]),
        tailBow: spline([[0.15, 0.12], [0.5, 0.13], [0.9, 0.16]]),
        tailBowPow: 3,
        bottom: soft([[xf, 0.125], [xf - 0.3, 0.11], [fa, 0.11], [ra, 0.11], [xr + 0.3, 0.14], [xr, 0.22]], 0.1),
        rTop: spline([[xf, 0.1], [fa + 0.25, 0.1], [fa, 0.09], [0.5, 0.11], [-0.6, 0.14], [ra, 0.16], [xr, 0.12]]),
        rNose: spline([[0.1, 0.06], [0.25, 0.08], [0.4, 0.06]]),
        rTail: spline([[0.2, 0.1], [0.5, 0.1], [0.75, 0.07], [0.9, 0.03]]),
        rNoseTop: 0.1,
        rTailTop: 0.1,
        rBottom: 0.04,
      },
      house: {
        half: spline([[1.3, 0.7], [0.6, 0.735], [0, 0.735], [-0.5, 0.7], [-1.0, 0.62], [-1.6, 0.56]]),
        belt,
        tumble: constant(0.5),
        curve: 0.15,
        roof,
        roofCrown: 0.07,
        front: { base: [1.02, 0.685], top: [0.2, H - 0.06], bow: 0.3, half: 0.68, sag: 0.04 },
        back: { base: [ra - 0.28, 0.825], top: [-0.42, H - 0.02], bow: 0.06, half: 0.6, sag: 0.02 },
        rCant: 0.08,
        rFront: 0.08,
        rBack: 0.12,
        blend: (x) => mix(0.09, 0.016, ramp(-0.5, 0.5, x)),
        skirt: 0.2,
      },
      sculpt: (x, yy, z, f) => {
        const y = Math.abs(yy);
        // La prise d'air du flanc : un tunnel qui entre devant la roue arrière.
        if (x < 0.35 && x > ra && y > 0.55) {
          const t = (0.28 - x) / 1.0;
          if (t > 0) {
            const zc = 0.555 + 0.07 * t, hh = 0.03 + 0.11 * Math.min(t * 1.4, 1);
            const dz = (z - zc) / hh;
            const depth = 0.085 * ramp(0, 0.7, t) * ramp(1.25, 0.7, t);
            const s = Math.max(0, 1 - dz * dz);
            f += depth * s * s * ramp(0.6, 0.8, y);
          }
        }
        // Le creux du bouclier avant.
        if (x > fa + 0.45) {
          const w = y + 0.55 * (xf - x);
          f += 0.03 * ramp(fa + 0.45, fa + 0.7, x) * Math.exp(-(((w - 0.62) / 0.17) ** 2)) * ramp(0.1, 0.2, z) * ramp(0.4, 0.28, z);
        }
        return f;
      },
    },
    {
      edge,
      belt,
      cabin: (x) => ramp(1.0, 0.65, x) * ramp(ra - 0.2, -0.7, x),
      frontEdge: (y) => xf - 0.2 - 0.3 * (y / 0.56) ** 2,
      rearEdge: (y) => xr + 0.07 + 0.14 * (y / 0.62) ** 2,
      bottom: soft([[xf, 0.125], [xf - 0.3, 0.115], [fa, 0.115], [ra, 0.115], [xr + 0.3, 0.15], [xr, 0.24]], 0.1),
      rows: [constant(0.16), (x) => low(x) - 0.004, (x) => low(x) + 0.004, (x) => line(x) - 0.06, (x) => line(x) - 0.014, (x) => line(x) - 0.004, line, (x) => line(x) + 0.014],
      frontRows: [constant(0.18), constant(0.28), constant(0.36)],
      rearRows: [constant(0.3), constant(0.5), constant(0.7), constant(0.82)],
      fan: 0.12,
    },
    lod,
  );
  const carbon: Look = { color: 0x101114, rough: 0.34, metal: 0.15 };

  // Les optiques, sur le dessus du nez, vues de dessus : (x, y). Elles passent de l'avant au flanc.
  const headPoly = polygon([[xf - 0.43, 0.5], [xf - 0.3, 0.55], [xf - 0.28, 0.63], [xf - 0.5, 0.78], [xf - 0.76, 0.8], [xf - 0.62, 0.68]], 0.02);
  const head: Field = (x, y, z) => smax(headPoly(x, y), 0.36 - z, 0.01);
  const optics = { depth: 0.05, rim: 0.004, bezel: { color: 0x0a0b0d, rough: 0.2, metal: 0.4 } };

  // ── Le flanc ──
  let side = lamp(kit, kit.side(), head, optics);
  const dloPoly = polygon([[1.1, -0.2], [-0.52, -0.02], [-0.56, 0.03], [-0.36, 0.3], [0.2, 0.6], [1.1, 0.6]], 0.03);
  const dlo: Field = (x, _y, z) => smax(smax(belt(x) + 0.02 - z, z - (kit.edgeZ(x) - 0.034), 0.04), dloPoly(x, z - 0.83), 0.05);
  side = sideWindows(kit, side, dlo, { frame: 0.014, posts: [(x, z) => Math.abs(x + 0.28 - 0.3 * (z - 0.9)) - 0.018] });
  const [skirt, above] = kit.split(side, (x, _y, z) => z - (0.185 + 0.02 * ramp(0.4, -0.8, x)), 0.001);
  kit.trim(skirt, carbon, 0.012, 0.004);
  side = above;
  // La bouche de la prise d'air : noire, avec une lame.
  const intake = polygon([[-0.42, 0.5], [-0.9, 0.5], [-0.97, 0.6], [-0.93, 0.72], [-0.6, 0.7], [-0.45, 0.62]], 0.03);
  side = grille(kit, side, (x, _y, z) => intake(x, z), { depth: 0.05, lines: [...[0.55, 0.6, 0.65].map((z) => dense([[-0.4, z], [-0.98, z + 0.01]], 14)), ...columnsOf(-0.94, -0.5, 0.48, 0.74, 0.11)], spot: (x, z) => kit.onSide(x, z), look: LOOK.piano, bar: [0.008, 0.01], recess: 0.014 });
  const door = doorCut(kit, (z) => 0.78 + 0.2 * (z - 0.5), (z) => -0.36 + 0.14 * (z - 0.6), 0.215, { r: 0.07, arch: 0, gap: 0.06 });
  const [d1, r1] = kit.split(side, door, 0.002);
  const bumpR: Field = (x, _y, z) => smax(x - (ra - 0.2), z - 0.58, 0.02);
  const [b1, r2] = kit.split(r1, bumpR, 0.0015);
  for (const g of [d1, b1, r2]) kit.paint(g);
  handle(kit, -0.2, line(-0.2) + 0.06, { flush: true, length: 0.15, height: 0.022 });

  const E = (y: number, z: number) => kit.onEnd(y, z, 1);
  const wrap = (x: number, y: number): number => y + 0.45 * (xf - x);
  let nose = kit.nose();
  // ── L'avant ──
  nose = lamp(kit, nose, head, optics);
  for (const [x, y, r] of [[xf - 0.38, 0.6, 0.026], [xf - 0.46, 0.665, 0.024]] as const) projector(kit, kit.onTop(x, y), 0.02, r, { dir: [0.85, 0.15, 0.45], ring: LOOK.darkAlloy });
  lightGuide(kit, dense([[xf - 0.43, 0.515], [xf - 0.31, 0.565], [xf - 0.3, 0.62]], 6).map(([x, y]) => kit.onTop(x, y)), 0.008, 0.0045, 0xf7faff, GLOW.drl);
  lightGuide(kit, dense([[xf - 0.33, 0.64], [xf - 0.52, 0.76], [xf - 0.72, 0.785]], 6).map(([x, y]) => kit.onTop(x, y)), 0.008, 0.004, 0xf7faff, GLOW.drl);
  const mouthPoly = polygon([[0, 0.15], [0.3, 0.15], [0.36, 0.2], [0.3, 0.265], [0, 0.275], [-0.3, 0.265], [-0.36, 0.2], [-0.3, 0.15]], 0.02);
  nose = grille(kit, nose, (_x, y, z) => mouthPoly(y, z), { depth: 0.07, lines: honeycomb(0, 0.38, 0.13, 0.29, 0.02), spot: E, look: LOOK.blackPlastic, bar: [0.004, 0.01], recess: 0.014 });
  const ductPoly = polygon([[0.44, 0.15], [0.8, 0.16], [0.9, 0.32], [0.82, 0.335], [0.5, 0.275]], 0.02);
  nose = grille(kit, nose, (x, y, z) => ductPoly(y + 0.15 * (xf - x - 0.1), z), { depth: 0.06, lines: [...rowsOf(0.4, 0.9, 0.2, 0.31, 0.04), dense([[0.64, 0.13], [0.66, 0.34]], 8)], spot: E, look: LOOK.piano, bar: [0.007, 0.012], recess: 0.016 });
  const [lip, n2] = kit.split(nose, (_x, _y, z) => z - 0.132, 0.001);
  kit.trim(lip, carbon, 0.004);
  const [bump, wing] = kit.split(n2, (x, y, z) => smin(z - 0.37, wrap(x, y) - 0.36, 0.02), 0.0016);
  kit.paint(bump);
  kit.paint(wing);
  const chin = contour(kit, 0.125, 1, fa + p.tyreRadius[0] + 0.08);
  kit.out.trim.addBoth(blade(chin, [[-0.1, -0.008], [0.04, -0.008], [0.048, -0.002], [0.04, 0.004], [-0.1, 0.008]], 0.1, 6), carbon);
  const skirtLine = Array.from({ length: 30 }, (_, k) => kit.onSide(fa - 0.5 - ((fa - 0.5 - (ra + 0.5)) * k) / 29, 0.16));
  kit.out.trim.addBoth(blade(skirtLine, [[-0.02, -0.035], [0.03, -0.035], [0.034, -0.03], [0.03, -0.024], [-0.02, -0.015]]), carbon);

  // ── L'arrière ──
  const T = (y: number, z: number) => kit.onEnd(y, z, -1);
  const wrapR = (x: number, y: number): number => y + 0.55 * (x - xr);
  let tail = kit.tail();
  const lampPoly = polygon([[0.5, 0.745], [0.52, 0.72], [0.9, 0.69], [0.99, 0.7], [0.97, 0.745], [0.8, 0.765]], 0.01);
  const tl: Field = (x, y, z) => lampPoly(wrapR(x, y), z);
  const inTail = kit.keep(tail, (x, y, z) => tl(x, y, z) + 0.009);
  tail = lamp(kit, tail, tl, { depth: 0.04, lens: LENS.darkRed, far: { color: 0x6a0710, rough: 0.1, metal: 0.1 }, rim: 0.004, bezel: { color: 0x0a0a0b, rough: 0.35, metal: 0.2 } });
  lightPanel(kit, kit.keep(inTail, (x, y, z) => Math.abs(z - (0.748 - 0.03 * (wrapR(x, y) - 0.5))) - 0.006), 0.01, 0xff0602, GLOW.tail);
  lightPanel(kit, kit.keep(inTail, (x, y, z) => smax(Math.abs(z - (0.725 - 0.06 * (wrapR(x, y) - 0.6))) - 0.009, Math.abs(wrapR(x, y) - 0.78) - 0.14, 0.004)), 0.014, 0xff0804, GLOW.stop);
  lightPanel(kit, kit.keep(inTail, (x, y, z) => smax(Math.abs(z - 0.713) - 0.008, Math.abs(wrapR(x, y) - 0.94) - 0.025, 0.004)), 0.014, 0xf4f6f8, GLOW.reverse);
  // La poupe grillagée, percée par les sorties.
  const meshPoly = polygon([[0, 0.42], [0.74, 0.42], [0.82, 0.5], [0.8, 0.62], [0.5, 0.69], [0, 0.7], [-0.5, 0.69], [-0.8, 0.62], [-0.82, 0.5], [-0.74, 0.42]], 0.03);
  const outlets = p.outlets;
  const hole: Field = (_x, y, z) => {
    let d = 1;
    for (const o of outlets) d = Math.min(d, Math.hypot(y - Math.abs(o.at[1]), z - o.at[2]) - o.radius * 1.3 - 0.03);
    return d;
  };
  const [ring, t0] = kit.split(tail, (x, y, z) => smax(hole(x, y, z), meshPoly(y, z) - 0.05, 0), 0.0008);
  const tip = (x: number, y: number, z: number): number => hole(x, y, z) + 0.022;
  const [, ring2] = kit.split(ring, tip, 0);
  kit.trim(ring2, carbon, 0.004);
  kit.pocket(ring, tip, 0.08, LOOK.cavity);
  tail = grille(kit, t0, (_x, y, z) => meshPoly(y, z), { depth: 0.09, lines: honeycomb(0, 0.84, 0.4, 0.72, 0.026), spot: T, look: LOOK.blackPlastic, bar: [0.0045, 0.012], recess: 0.02 });
  const [diff, t2] = kit.split(tail, (_x, y, z) => z - (0.39 - 0.1 * ramp(0.72, 0.86, Math.abs(y))), 0.001);
  kit.trim(diff, carbon, 0.004);
  for (const y of [0.0, 0.16, 0.32, 0.48, 0.64]) {
    const g = fin([T(y, 0.34).p[0] + 0.26, y, finFoot(kit, T(y, 0.34).p[0] + 0.02, -0.025)], 0.3, 0.16, 0.005);
    if (y === 0) kit.out.trim.add(g, carbon);
    else kit.out.trim.addBoth(g, carbon);
  }
  const [bump2, rest] = kit.split(t2, (_x, _y, z) => z - 0.58, 0.0015);
  kit.paint(bump2);
  kit.paint(rest);

  // ── Le dessus ──
  const cowl: Fn = (y) => 1.02 - 0.3 * (y / 0.66) ** 2;
  const header: Fn = (y) => 0.2 - 0.09 * (y / 0.52) ** 2;
  const roofEnd: Fn = (y) => -0.46 - 0.02 * (y / 0.5) ** 2;
  const coverEnd: Fn = (y) => ra - 0.2 + 0.05 * (y / 0.6) ** 2;
  let hood = kit.top(kit.lines.frontEdge, (y) => cowl(y) + 0.035, 0.002);
  // Les extracteurs du capot.
  const vent = polygon([[fa - 0.02, 0.2], [fa + 0.1, 0.42], [fa - 0.06, 0.5], [fa - 0.2, 0.42], [fa - 0.16, 0.22]], 0.02);
  hood = grille(kit, hood, (x, y) => vent(x, y), { depth: 0.05, lines: [0, 0.06, 0.12, 0.18].map((d) => dense([[fa + 0.1 - d, 0.16], [fa + 0.06 - d, 0.52]], 14)), spot: (x, y) => kit.onTop(x, y), look: LOOK.piano, bar: [0.026, 0.006], recess: 0.012 });
  kit.paint(hood);
  kit.trim(kit.top((y) => cowl(y) + 0.035, (y) => cowl(y) - 0.006, 0.002), BLACK, -0.004);
  screen(kit, (y) => cowl(y) - 0.006, header, 0.028);
  kit.paint(kit.top((y) => header(y) - 0.003, (y) => roofEnd(y) + 0.003, 0.0035), { accent: true });
  // La lunette du moteur, sous des persiennes.
  const cover = kit.top(roofEnd, (y) => coverEnd(y) + 0.003, 0.004);
  const win = polygon([[-0.52, 0], [-0.54, 0.34], [-1.36, 0.36], [-1.4, 0.0], [-1.36, -0.36], [-0.54, -0.34]], 0.05);
  const [glassZone, frame] = kit.split(cover, (x, y) => win(x, y), 0.0015);
  kit.paint(frame);
  kit.glass(glassZone, 0.02, PRIVACY_LOOK);
  kit.pocket(cover, (x, y) => win(x, y), 0.03, BLACK);
  if (lod <= 1) for (let k = 0; k < 6; k++) {
    const x = -0.62 - 0.135 * k;
    const n = lod === 0 ? 20 : 8;
    const slat: V3[][] = [];
    for (let i = 0; i <= n; i++) {
      const y = -0.335 + (0.67 * i) / n;
      const a = kit.onTop(x, y).p, b = kit.onTop(x - 0.085, y).p;
      slat.push([[a[0], y, a[2] - 0.006], [b[0], y, b[2] + 0.018], [b[0] - 0.004, y, b[2] + 0.01], [a[0] - 0.002, y, a[2] - 0.016]]);
    }
    kit.out.trim.add(fixWinding(loft(slat, { caps: true, crease: 0.5 })), LOOK.piano);
  }
  kit.paint(kit.top((y) => coverEnd(y) - 0.002, kit.lines.rearEdge, 0.002));
  wiper(kit, [cowl(0.12) - 0.01, 0.14], [cowl(0) - 0.5, 0.2], [[cowl(0) - 0.1, -0.1], [cowl(0.4) - 0.55, 0.42]]);
  doorMirror(kit, { x: 0.62, z: 0.74, out: 0.17, up: 0.075, back: 0.03, cap: 'black', size: [0.06, 0.1, 0.05], stalk: 0.013 });
  // L'aileron, sur deux mâts.
  const wingZ = Math.min(H - 0.03, kit.onTop(xr + 0.2, 0).p[2] + 0.215), chord = 0.24, span = hw - 0.04;
  const wn = lod === 0 ? 36 : 12;
  const airfoil: [number, number][] = [[0, 0], [0.04, 0.016], [0.16, 0.026], [0.42, 0.03], [0.75, 0.022], [1, 0.012], [1, 0.004], [0.7, -0.006], [0.35, -0.008], [0.1, -0.006], [0.02, -0.005]];
  const rings: V3[][] = [];
  for (let k = 0; k <= wn; k++) {
    const y = -span + (2 * span * k) / wn, q = Math.abs(y) / span;
    const c = chord * (1 - 0.12 * q * q), drop = 0.018 * q * q;
    rings.push(airfoil.map(([u, v]) => [xr + 0.285 - 0.02 * q * q - u * c, y, wingZ - drop + v * 0.9 + 0.1 * u * c * 0.6] as V3));
  }
  kit.out.trim.add(fixWinding(loft(rings, { caps: true, crease: 0.7 })), carbon);
  for (const s of [1, -1]) {
    const e: [number, number][] = [[0.015, -0.055], [0.03, 0.05], [-0.24, 0.058], [-0.265, 0.04], [-0.255, -0.06]];
    const ring1 = e.map(([u, v]) => [xr + 0.285 + u, s * span, wingZ + v] as V3), ring2 = e.map(([u, v]) => [xr + 0.285 + u, s * (span + 0.008), wingZ + v] as V3);
    kit.out.trim.add(fixWinding(loft([ring1, ring2], { caps: true, crease: 0.4 })), carbon);
    const base = kit.onTop(xr + 0.2, s * 0.46).p;
    const mast: V3[][] = [0, 0.5, 1].map((t) => {
      const z = mix(base[2] - 0.02, wingZ + 0.006, t), xx = xr + 0.22 - 0.02 * t, l = mix(0.13, 0.1, t);
      return [[xx + l * 0.5, s * 0.46, z], [xx + l * 0.2, s * 0.46 + 0.007, z], [xx - l * 0.4, s * 0.46 + 0.005, z], [xx - l * 0.5, s * 0.46, z], [xx - l * 0.4, s * 0.46 - 0.005, z], [xx + l * 0.2, s * 0.46 - 0.007, z]] as V3[];
    });
    kit.out.trim.add(fixWinding(loft(mast, { caps: true, crease: 0.6 })), carbon);
  }
  kit.wheelhouses();

  const wheelCenter = wheelCenterOf(p.seat, 0.53, 0.3);
  const wheel = (a: 0 | 1) => ({
    radius: p.tyreRadius[a], width: p.tyreWidth[a], rim: p.rimRadius[a], style: 'turbineY' as const, face: { color: 0x8a6a34, rough: 0.3, metal: 0.95 }, body: { color: 0x6e5530, rough: 0.35, metal: 0.9 },
    bolts: 5, et: a === 0 ? 0.03 : 0.015, dish: a === 0 ? 0.012 : 0.03, tread: 'sport' as const, centerLock: true, cap: { color: 0xb01018, rough: 0.3, metal: 0.6 },
    disc: { radius: discRadius(p.rimRadius[a], a === 0 ? 0.79 : 0.76), thickness: 0.032, drilled: true, slotted: false, vented: true, hat: LOOK.darkAlloy },
  });
  return {
    kit,
    cabin: {
      seats: 'bucket', rear: 'none', main: { color: 0x16171a, rough: 0.85, metal: 0, ao: 0.8 }, second: { color: 0x8a1016, rough: 0.8, metal: 0, ao: 0.85 }, headliner: { color: 0x141517, rough: 0.95, metal: 0, ao: 0.7 },
      accent: { color: 0xd8a013, rough: 0.4, metal: 0.3 }, cowlX: 0.98, cowl, backX: -0.5, belt, dlo, floorZ: 0.16, dashTop: 0.7, dashStyle: 'cockpit', wheel: 'flat', wheelRadius: 0.17, columnTilt: 0.3, wheelCenter,
      roof: [header, roofEnd], driver: { suit: 0x20242c, helmet: 0xd6a312 },
    },
    chassis: {
      wheels: [wheel(0), wheel(1)], look: { caliper: { color: 0x1c7a2e, rough: 0.28, metal: 0.1 }, spring: { color: 0xd8a013, rough: 0.4, metal: 0.1 }, arm: LOOK.alloy, damper: { color: 0xb9924a, rough: 0.3, metal: 0.9 } },
      towerZ: [0.6, 0.74], wheelCenter, columnTilt: 0.3, caliperSpan: [1.2, 1.0],
    },
    platform: { floorZ: 0.16, cowlX: 0.98, bonnetZ: 0.83, noseZ: 0.36, engine: { layout: 'v', transverse: false, cover: { color: 0xa3101a, rough: 0.4, metal: 0.2 }, intake: carbon }, tips: { color: 0x7d6a58, rough: 0.3, metal: 1 }, tipShape: 'round', tipLength: 0.22, flat: true },
  };
}

export const supercar: Design = {
  name: 'Supercar',
  build,
  paints: [
    { name: 'orange', color: 0xd64a06, metal: 0.25, flake: 0.8, accent: 0x08090a },
    { name: 'vert', color: 0x4d9a12, metal: 0.2, flake: 0.8, accent: 0x08090a },
    { name: 'blanc', color: 0xe9eaeb, metal: 0.1, flake: 0.2, accent: 0x08090a },
    { name: 'violet', color: 0x3a1466, metal: 0.6, flake: 1, accent: 0x08090a },
    { name: 'jaune', color: 0xe3b505, metal: 0, flake: 0, accent: 0x08090a },
  ],
};
