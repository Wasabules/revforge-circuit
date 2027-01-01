import { constant, mix, ramp, soft, spline, type Fn } from '../kit/curve.ts';
import { polygon, smax, type Field } from '../kit/field.ts';
import { GLOW, LOOK, type Look } from '../kit/soup.ts';
import type { CarPhysics } from '../physics.ts';
import { BodyKit, type Lod } from '../body/kit.ts';
import { blade, doorMirror, frame, grille, lamp, lightPanel, plate, projector, rowsOf, wiper, wipers } from '../body/details.ts';
import { cylinder, mirrored, prism, tube } from '../kit/geo.ts';
import type { Panel } from '../body/panel.ts';
import { wheelCenterOf } from '../cabin/cabin.ts';
import { BLACK, box2, doorCut, evenGap, screen, sideWindows } from './common.ts';
import { discRadius, type BuiltDesign, type Design } from './design.ts';

/** Un rectangle aux coins ronds, en polygone, dans le sens direct. */
const rounded = (hx: number, hy: number, r: number, cx = 0, cy = 0, n = 5): [number, number][] =>
  ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sy], q) => Array.from({ length: n + 1 }, (_, k): [number, number] => {
    const a = (Math.PI / 2) * (q + k / n);
    return [cx + sx * (hx - r) + r * Math.cos(a), cy + sy * (hy - r) + r * Math.sin(a)];
  }));

/**
 * La berline familiale des années 90 : un capot plongeant d'un seul trait avec le pare-brise, un pavillon en arc, une lunette très couchée
 * sur un coffre court, un pied milieu noir et une custode pleine, des pare-chocs gris à jonc chromé, des feux carrés à deux étages.
 */
function build(p: CarPhysics, lod: Lod): BuiltDesign {
  const xf = p.front, xr = p.rear, H = p.height;
  const [fa, ra] = p.axleX;
  // Le haut des pare-chocs, devant et derrière ; le bas de leur partie grise.
  const topF = 0.603, topR = 0.634, lowF = 0.43, lowR = 0.44;
  const belt: Fn = spline([[0.95, 0.85], [0.3, 0.882], [-0.25, 0.905], [-0.8, 0.931], [-1.27, 0.952], [-1.7, 0.962], [xr, 0.955]]);
  const edge: Fn = soft([[xf, 0.7], [1.95, 0.775], [1.6, 0.785], [1.28, 0.775], [0.95, 0.735], [0.8, 0.695], [0.17, 0.56], [-0.35, 0.548], [-0.85, 0.538], [-1.18, 0.515], [-1.78, 0.63], [-1.95, 0.665], [xr, 0.665]], 0.05);
  const roof: Fn = spline([[0.265, H - 0.046], [0, H - 0.015], [-0.33, H], [-0.75, H - 0.016], [-1.18, H - 0.064], [-1.5, H - 0.13]]);
  const shoulder: Fn = spline([[xf, 0.58], [fa, 0.64], [0, 0.65], [ra, 0.68], [xr, 0.64]]);
  const kit = new BodyKit(
    p,
    {
      width: p.width,
      lower: {
        plan: spline([[xf, 0.815], [1.85, 0.842], [fa, 0.862], [0.5, 0.864], [-0.5, 0.866], [ra, 0.864], [-1.9, 0.845], [xr, 0.82]]),
        shoulder,
        tuck: constant(0.045),
        sill: 0.18,
        tuckPow: 2.2,
        lean: constant(0.052),
        leanPow: 1.9,
        flares: [
          { x: fa, z: p.wheelZ[0] + 0.055, r: 0.365, width: 0.13 },
          { x: ra, z: p.wheelZ[1] + 0.02, r: 0.345, width: 0.11 },
        ],
        rocker: { z: constant(0.325), slope: 0.22, soft: 0.006 },
        deck: spline([[xf, 0.655], [2.093, 0.708], [1.972, 0.745], [1.706, 0.815], [1.32, 0.876], [0.968, 0.918], [0.5, 0.94], [-0.5, 0.955], [-1.4, 0.975], [-1.842, 0.99], [-2.0, 0.976], [-2.156, 0.953], [xr, 0.942]]),
        crown: spline([[xf, 0.012], [1.9, 0.028], [fa, 0.055], [0.5, 0.05], [-1.5, 0.045], [xr, 0.035]]),
        // Deux longs plis de capot, qui s'ouvrent vers le pare-brise.
        crests: [{ y: spline([[xf, 0.42], [fa, 0.56], [0.9, 0.62]]), h: soft([[2.05, 0], [1.8, 0.005], [fa, 0.009], [1.0, 0.004], [0.85, 0]], 0.06), w: constant(0.07) }],
        nose: soft([[0.16, xf - 0.26], [0.27, xf - 0.16], [0.335, xf - 0.112], [0.42, xf - 0.05], [0.48, xf - 0.028], [0.58, xf - 0.03], [0.62, xf - 0.042], [0.715, xf - 0.112], [0.82, xf - 0.24]], 0.014),
        noseBow: constant(0.265),
        noseBowPow: 2.05,
        tail: soft([[0.16, xr + 0.38], [0.26, xr + 0.235], [0.3, xr + 0.18], [0.36, xr + 0.105], [0.43, xr + 0.05], [0.5, xr + 0.03], [0.62, xr + 0.032], [0.8, xr + 0.056], [0.94, xr + 0.08], [1.05, xr + 0.1]], 0.016),
        tailBow: constant(0.17),
        tailBowPow: 2.6,
        bottom: soft([[xf, 0.27], [xf - 0.45, 0.25], [fa, 0.18], [ra, 0.18], [xr + 0.4, 0.245], [xr, 0.255]], 0.06),
        rTop: spline([[xf, 0.06], [1.8, 0.08], [fa, 0.1], [0, 0.09], [-1.5, 0.08], [xr, 0.06]]),
        rNose: spline([[0.2, 0.1], [0.55, 0.085], [0.64, 0.05], [0.7, 0.03], [0.8, 0.03]]),
        rTail: spline([[0.2, 0.1], [0.55, 0.075], [0.75, 0.055], [0.95, 0.05]]),
        rNoseTop: 0.1,
        rTailTop: 0.1,
        rBottom: 0.045,
      },
      house: {
        half: spline([[1.0, 0.735], [0.3, 0.772], [-0.5, 0.776], [-1.2, 0.752], [-1.85, 0.7], [xr, 0.67]]),
        belt,
        tumble: constant(0.4),
        curve: 0.12,
        roof,
        roofCrown: 0.055,
        front: { base: [0.968, 0.92], top: [0.265, H - 0.046], bow: 0.17, half: 0.7, sag: 0.034 },
        back: { base: [-1.842, 0.994], top: [-1.176, H - 0.066], bow: 0.13, half: 0.64, sag: 0.03 },
        rCant: 0.075,
        rFront: 0.06,
        rBack: 0.05,
        // Le montant arrière se fond dans l'aile ; sous les portes vitrées, l'épaule reste nette.
        blend: (x) => mix(0.1, 0.02, ramp(-1.5, -0.95, x)),
      },
      // Les pare-chocs débordent : une marche au-dessus d'eux, éteinte avant les passages de roue.
      sculpt: (x, _y, z, f) => {
        if (x > fa) return f - ramp(0.39, 0.55, Math.hypot(x - fa, Math.max(z - p.wheelZ[0] - 0.055, 0))) * mix(0.011, 0.028, ramp(1.88, 2.1, x)) * ramp(topF + 0.006, topF - 0.003, z);
        if (x < ra) return f - ramp(0.38, 0.54, Math.hypot(x - ra, Math.max(z - p.wheelZ[1] - 0.02, 0))) * mix(0.011, 0.03, ramp(-1.95, -2.1, x)) * ramp(topR + 0.006, topR - 0.003, z);
        return f;
      },
    },
    {
      edge,
      belt,
      cabin: (x) => ramp(1.0, 0.72, x) * ramp(-1.9, -1.5, x),
      frontEdge: (y) => 2.085 - 0.2 * (y / 0.775) ** 2.05,
      rearEdge: (y) => xr + 0.094 + 0.1 * (y / 0.665) ** 2.6,
      bottom: soft([[xf, 0.282], [xf - 0.45, 0.262], [fa, 0.19], [ra, 0.19], [xr + 0.4, 0.257], [xr, 0.267]], 0.06),
      rows: [constant(0.3), constant(0.332), constant(0.43), constant(0.51), constant(0.6), constant(0.609), constant(0.632), constant(0.641)],
      frontRows: [constant(0.33), constant(lowF), constant(topF - 0.003), constant(topF + 0.006), constant(0.66)],
      rearRows: [constant(0.33), constant(lowR), constant(topR - 0.003), constant(topR + 0.006), constant(0.79)],
      fan: 0.1,
    },
    lod,
    1,
    [0.035, 0],
  );
  const rubber: Look = { color: 0x0e0f11, rough: 0.82, metal: 0 };
  // Le gris grené des pare-chocs et des baguettes.
  const grained: Look = { color: 0x3a3d43, rough: 0.58, metal: 0 };
  // L'inox brossé des joncs : clair sous tous les ciels, là où un vrai chrome ne montre que ce qui l'entoure.
  const steel: Look = { color: 0xd3d6d8, rough: 0.32, metal: 0.45 };

  // ── Les pare-chocs, d'un passage de roue à l'autre ──
  const greyF: Field = (x, _y, z) => smax(smax(z - topF + 0.002, lowF - z, 0.01), 1.655 + 0.27 * (topF - z) - x, 0.018);
  const greyR: Field = (x, _y, z) => smax(smax(z - topR + 0.002, lowR - z, 0.01), x - (-1.75 - 0.45 * (topR - z)), 0.018);
  /** Une nappe du bas : le gris et son jonc, puis la jupe peinte, percée par `dress`. Rend la tôle au-dessus du pare-chocs. */
  const bumper = (g: Panel, front: boolean, dress: (skirt: Panel) => Panel = (k) => k): Panel => {
    const top = front ? topF : topR;
    const [low, above] = kit.split(g, (x, _y, z) => Math.max(z - top - 0.002, front ? fa - x : x - ra), 0.0016);
    const [grey, skirt] = kit.split(low, front ? greyF : greyR, 0.0006);
    // Le jonc, sous l'arête : trois coupes droites, qu'aucune maille ne saute.
    const [pad, high] = kit.split(grey, (_x, _y, z) => z - top + 0.023, 0.0003);
    const [end, band] = kit.split(high, (x) => (front ? x - 1.682 : -1.79 - x), 0.0003);
    for (const g of [pad, end]) kit.trim(g, grained);
    kit.trim(band, steel, 0.004, 0.002);
    kit.paint(dress(skirt));
    return above;
  };

  // ── Le flanc ──
  let side = kit.side();
  const dloPoly = polygon([[0.845, 0.84], [0.575, 1.066], [0.3, 1.235], [0.15, 1.33], [0.0, 1.42], [-0.72, 1.42], [-0.83, 1.29], [-1.275, 0.94], [-1.275, 0.84]], 0.012);
  const dlo: Field = (x, _y, z) => smax(smax(belt(x) - z, z - (kit.edgeZ(x) - 0.034), 0.03), dloPoly(x, z), 0.02);
  side = sideWindows(kit, side, dlo, {
    frame: 0.011, look: rubber, postLook: rubber, recess: 0.006,
    posts: [
      // Le pied milieu, penché ; la platine du rétroviseur ; la custode.
      (x, z) => Math.abs(x + 0.232 + 0.19 * (z - 0.9)) - mix(0.05, 0.041, ramp(0.9, 1.3, z)),
      (x) => 0.585 - x,
      (x) => x + 1.1,
    ],
  });
  // Les baguettes : grises, un jonc dessus, biseautées à leurs bouts.
  const gapAt = (z: number): number => -0.2 - 0.17 * Math.max(z - 0.6, 0) ** 1.15 - 0.09 * Math.max(0.6 - z, 0);
  const strip: Field = (x, _y, z) => smax(Math.abs(z - 0.561) - 0.05, Math.max(x - 0.985 + 0.35 * (0.611 - z), -1.152 + 0.62 * (0.611 - z) - x), 0.008);
  const [rubAll, s1] = kit.split(side, strip, 0.0006);
  for (const [a, b] of [[gapAt(0.56) - 0.006, -3], [0.868, gapAt(0.56) + 0.006], [3, 0.874]] as const) {
    const rub = kit.keep(rubAll, (x) => Math.max(x - a, b - x));
    const inlay: Field = (x, _y, z) => Math.max(Math.abs(z - 0.592) - 0.0105, x - Math.min(a - 0.02, 0.835), Math.max(b + 0.02, -1.1) - x);
    const [jonc, pad] = kit.split(rub, inlay, 0.0002);
    kit.trim(pad, grained, 0.011, 0.005);
    if (b < 0.8) kit.trim(jonc, steel, 0.0125, 0.002);
  }
  side = bumper(bumper(s1, true), false);
  // Les portes : l'avant descend droit, l'arrière suit le montant puis le passage de roue.
  const top: Fn = (x) => kit.edgeZ(x) - 0.01;
  const doorF = doorCut(kit, (z) => 0.882 - 0.35 * Math.max(0.5 - z, 0) ** 1.1 - 0.35 * Math.max(z - 0.86, 0), (z) => gapAt(z) + 0.002, 0.337, { r: 0.03, top });
  const rearLine: Fn = spline([[0.3, -1.05], [0.45, -1.095], [0.587, -1.186], [0.655, -1.325], [0.74, -1.352], [0.86, -1.36], [0.986, -1.325], [1.15, -1.105], [1.34, -0.83]]);
  const doorR = doorCut(kit, (z) => gapAt(z) - 0.002, (z) => rearLine(z), 0.337, { r: 0.03, top, arch: 1, gap: 0.05 });
  const [d1, r1] = kit.split(side, evenGap(kit, doorF), 0.0022);
  const [d2, r2] = kit.split(r1, evenGap(kit, doorR), 0.0022);
  // Les poignées : une platine noire aux coins ronds, sa niche, et la palette qui la coiffe.
  for (const [x, z] of [[-0.05, 0.765], [-1.19, 0.778]] as const) {
    const m = frame(kit.onSide(x, z));
    kit.out.trim.addBoth(prism(rounded(0.104, 0.038, 0.018), 0.004, 0.0015), rubber, { m });
    if (lod >= 2) continue;
    kit.out.trim.addBoth(prism(rounded(0.078, 0.022, 0.012, 0, -0.01), 0.0046), LOOK.cavity, { m });
    kit.out.trim.addBoth(prism(rounded(0.08, 0.013, 0.008, 0, 0.011), 0.013, 0.004), rubber, { m });
  }
  for (const g of [d1, d2, r2]) kit.paint(g);
  // La trappe à essence, sur l'aile droite seulement : son jour, au ras de la tôle.
  if (lod <= 1) {
    const ring = [...rounded(0.093, 0.049, 0.022), rounded(0.093, 0.049, 0.022)[0]].map(([a, b]) => kit.onSide(-1.508 + a, 0.91 + b));
    kit.out.trim.add(mirrored(tube(kit.trace(ring, 0.001), 0.0021, 5)), LOOK.cavity);
  }
  // Le répétiteur, sur l'aile.
  const rep = [1.006, 1.02, 1.036, 1.052, 1.066].map((x) => kit.onSide(x, 0.712));
  kit.out.trim.addBoth(blade(rep, [[-0.002, -0.014], [0.005, -0.013], [0.007, 0], [0.005, 0.013], [-0.002, 0.014]]), { color: 0xd8660a, rough: 0.14, metal: 0.2, glow: GLOW.indicator });

  // ── L'avant : deux phares larges qui finissent en clignotant, une calandre à trois lames entre eux ──
  const E = (y: number, z: number) => kit.onEnd(y, z, 1);
  const wrapF = (x: number, y: number): number => y + 0.75 * Math.max(1.985 - x, 0);
  const headPoly = polygon([[0.383, 0.627], [0.408, 0.72], [0.79, 0.722], [0.9, 0.716], [0.945, 0.706], [0.93, 0.627]], 0.008);
  const head: Field = (x, y, z) => headPoly(wrapF(x, y), z);
  const clear: Look = { color: 0x9da3a8, rough: 0.3, metal: 0.8 };
  // La jupe : une prise d'air à lames, deux antibrouillards rectangulaires.
  let nose = bumper(kit.nose(), true, (skirt) => {
    const low = box2(0, 0.365, 0.43, 0.033, 0.01), fog = box2(0.605, 0.367, 0.078, 0.032, 0.008);
    const g = grille(kit, skirt, (_x, y, z) => low(y, z), { depth: 0.04, lines: rowsOf(0, 0.45, 0.349, 0.385, 0.018), spot: E, look: rubber, bar: [0.006, 0.012], recess: 0.006 });
    return lamp(kit, g, (_x, y, z) => fog(y, z), { depth: 0.03, rim: 0.005, bezel: clear });
  });
  const inHead = kit.keep(nose, (x, y, z) => head(x, y, z) + 0.006);
  nose = lamp(kit, nose, head, { depth: 0.05, rim: 0.004, bezel: clear });
  if (lod <= 1) {
    // Derrière la glace striée, deux paraboles d'un seul bloc ; au-delà d'un filet, le clignotant.
    const cell = (y0: number, y1: number): Field => (x, y, z) => smax(Math.max(y0 - wrapF(x, y), wrapF(x, y) - y1), Math.abs(z - 0.672) - 0.043, 0.008);
    lightPanel(kit, kit.keep(inHead, cell(0.418, 0.578)), 0.03, 0xc9ced2, GLOW.drl);
    lightPanel(kit, kit.keep(inHead, cell(0.59, 0.782)), 0.03, 0xd6dadd, GLOW.head);
    lightPanel(kit, kit.keep(inHead, cell(0.806, 1)), 0.026, 0xd9c6a8, GLOW.indicator);
    kit.trim(kit.keep(inHead, (x, y) => Math.abs(wrapF(x, y) - 0.794) - 0.004), BLACK, -0.0004);
    for (const y of [0.498, 0.69]) projector(kit, E(y, 0.671), 0.026, 0.019, { dir: [1, 0.05, 0], lens: false, glow: y < 0.6 ? GLOW.drl : GLOW.head, color: 0xeef1f3 });
  }
  if (lod === 0) for (let y = 0.426; y < 0.78; y += 0.0165) kit.bead([0.634, 0.65, 0.666, 0.682, 0.698].map((z) => E(y, z)), 0.0009, { color: 0xf0f3f5, rough: 0.12, metal: 0.1 }, 0, 4);
  const mouth = polygon([[0, 0.632], [0.338, 0.632], [0.352, 0.688], [-0.352, 0.688], [-0.338, 0.632]], 0.008);
  nose = grille(kit, nose, (_x, y, z) => mouth(y, z), { depth: 0.06, lines: rowsOf(0, 0.37, 0.65, 0.672, 0.02), spot: E, bar: [0.01, 0.03], recess: 0.012 });
  kit.paint(nose);
  plate(kit, [E(0, 0.505).p[0] + 0.006, 0, 0.5], [1, 0, 0.02], 0.5, 0.108);

  // ── L'arrière ──
  const T = (y: number, z: number) => kit.onEnd(y, z, -1);
  const tail = bumper(kit.tail(), false);
  const wrapR = (x: number, y: number): number => y + 0.9 * Math.max(x - (xr + 0.175), 0);
  const lampR = polygon([[0.405, 0.724], [0.405, 0.862], [0.95, 0.858], [0.95, 0.724]], 0.008);
  const tl: Field = (x, y, z) => lampR(wrapR(x, y), z);
  const seam = 0.672;
  const hatch: Field = (_x, y) => y - seam;
  const inTail = kit.keep(tail, (x, y, z) => tl(x, y, z) + 0.006);
  // Deux étages : le rouge en bas, du verre fumé en haut, où dorment les clignotants et les feux de recul.
  const floorAt = 0.797;
  const ruby: Field = (x, y, z) => Math.max(tl(x, y, z), z - floorAt), smoked: Field = (x, y, z) => Math.max(tl(x, y, z), floorAt - z);
  let skin = lamp(kit, tail, ruby, { depth: 0.035, lens: { color: 0xa5101a, rough: 0.06, metal: 0.45 }, rim: 0.003, far: { color: 0x8c0a14, rough: 0.1, metal: 0.1 }, bezel: { color: 0x2a0508, rough: 0.35, metal: 0.2 } });
  skin = lamp(kit, skin, smoked, { depth: 0.035, lens: { color: 0x2b2826, rough: 0.06, metal: 0.35 }, rim: 0.003, far: { color: 0x2b2826, rough: 0.1, metal: 0.1 }, bezel: { color: 0x141212, rough: 0.35, metal: 0.2 } });
  const cell = (y0: number, y1: number, z0: number, z1: number): Field => (x, y, z) => Math.max(y0 - wrapR(x, y), wrapR(x, y) - y1, z0 - z, z - z1);
  lightPanel(kit, kit.keep(inTail, cell(seam + 0.008, 0.95, 0.732, floorAt - 0.006)), 0.012, 0xc8090f, GLOW.stop);
  lightPanel(kit, kit.keep(inTail, cell(0.415, seam - 0.008, 0.732, floorAt - 0.006)), 0.012, 0xc8090f, GLOW.tail);
  lightPanel(kit, kit.keep(inTail, cell(seam + 0.008, 0.95, floorAt + 0.006, 0.852)), 0.012, 0x3d2c22, GLOW.indicator);
  lightPanel(kit, kit.keep(inTail, cell(0.415, seam - 0.008, floorAt + 0.006, 0.852)), 0.012, 0x575350, GLOW.reverse);
  const niche = box2(0, 0.772, 0.378, 0.094, 0.018);
  const [mid, t1] = kit.split(skin, (_x, y, z) => niche(y, z), 0.0008);
  kit.trim(mid, rubber, -0.022);
  kit.pocket(skin, (_x, y, z) => niche(y, z), 0.022, rubber);
  skin = t1;
  plate(kit, [T(0, 0.775).p[0] + 0.008, 0, 0.775], [-1, 0, 0.03], 0.5, 0.108);
  const [lid, t2] = kit.split(skin, hatch, 0.002);
  kit.paint(lid);
  kit.paint(t2);

  // ── Le dessus ──
  const cowl: Fn = (y) => 0.972 - 0.165 * (y / 0.7) ** 2;
  const header: Fn = (y) => 0.262 - 0.075 * (y / 0.55) ** 2;
  const roofEnd: Fn = (y) => -1.176 + 0.055 * (y / 0.5) ** 2;
  const glassEnd: Fn = (y) => -1.85 + 0.125 * (y / 0.64) ** 2;
  kit.paint(kit.top(kit.lines.frontEdge, (y) => cowl(y) + 0.06, 0.0025));
  kit.trim(kit.top((y) => cowl(y) + 0.06, (y) => cowl(y) - 0.006, 0.0025), rubber, -0.005);
  screen(kit, (y) => cowl(y) - 0.006, header, 0.02, 0.006);
  kit.paint(kit.top((y) => header(y) - 0.004, (y) => roofEnd(y) + 0.004, 0.004));
  screen(kit, roofEnd, (y) => glassEnd(y) + 0.003, 0.03, 0.006);
  kit.paint(kit.top((y) => glassEnd(y) - 0.003, kit.lines.rearEdge, 0.0025));
  wipers(kit, cowl, 0.6);
  // L'essuie-glace de la lunette, couché à son pied, et l'antenne au bord du toit.
  wiper(kit, [-1.865, 0.2], [-1.79, -0.13], [[-1.795, 0.06], [-1.785, -0.34]]);
  if (lod <= 1) {
    const a = kit.onTop(0.2, 0);
    kit.out.trim.add(cylinder([a.p[0], 0, a.p[2] - 0.004], [a.p[0] - 0.03, 0, a.p[2] + 0.02], 0.011, 10), LOOK.blackPlastic);
    kit.out.trim.add(cylinder([a.p[0] - 0.02, 0, a.p[2] + 0.012], [a.p[0] - 0.36, 0, a.p[2] + 0.27], 0.0028, 6), LOOK.blackPlastic);
  }
  doorMirror(kit, { x: 0.65, z: 0.93, out: 0.125, up: 0.06, back: 0.035, cap: 'black', look: LOOK.blackPlastic, size: [0.07, 0.098, 0.068], square: 0.55, stalk: 0.024 });
  kit.wheelhouses();

  const wheelCenter = wheelCenterOf(p.seat, 0.5, 0.38);
  const wheel = (a: 0 | 1) => ({
    radius: p.tyreRadius[a], width: p.tyreWidth[a], rim: p.rimRadius[a], style: 'star' as const, face: { color: 0xb9bdc1, rough: 0.3, metal: 0.9 }, body: { color: 0x3a3c40, rough: 0.5, metal: 0.6 },
    bolts: 4, et: 0.025, dish: 0.004, tread: 'road' as const, disc: { radius: discRadius(p.rimRadius[a], a === 0 ? 0.74 : 0.62), thickness: a === 0 ? 0.022 : 0.01, drilled: false, slotted: false, vented: a === 0 }, cap: { color: 0xa4a8ac, rough: 0.35, metal: 0.9 },
  });
  return {
    kit,
    cabin: {
      seats: 'comfort', rear: 'bench', rearX: -0.83, rearZ: -0.045, main: { color: 0x3b3f47, rough: 0.95, metal: 0, ao: 0.85 }, second: { color: 0x2b2e34, rough: 0.9, metal: 0, ao: 0.8 }, headliner: { color: 0xa9aaa8, rough: 0.95, metal: 0, ao: 0.7 },
      accent: { color: 0x1f2125, rough: 0.6, metal: 0 }, cowlX: cowl(0), cowl, backX: -1.62, belt, dlo, floorZ: 0.215, dashTop: 0.92, dashStyle: 'modern', wheel: 'round', wheelRadius: 0.19, columnTilt: 0.42, wheelCenter,
      roof: [header, roofEnd], driver: { suit: 0x2b3a55, helmet: 0xe6e4dd },
    },
    chassis: {
      wheels: [wheel(0), wheel(1)], look: { caliper: LOOK.castIron, spring: { color: 0x1c1d20, rough: 0.4, metal: 0.3 }, arm: LOOK.darkSteel, damper: { color: 0x3a3c3f, rough: 0.4, metal: 0.4 } },
      towerZ: [0.78, 0.66], wheelCenter, columnTilt: 0.42, caliperSpan: [0.9, 0.7],
    },
    platform: { floorZ: 0.215, cowlX: cowl(0), bonnetZ: 0.82, noseZ: 0.66, engine: { transverse: true, cover: LOOK.satin, intake: LOOK.alloy }, tips: LOOK.darkSteel, tipShape: 'small', tipLength: 0.16 },
  };
}

export const sedan: Design = {
  name: 'Berline',
  build,
  paints: [
    { name: 'bleu-nuit', color: 0x10204e, metal: 0.45, flake: 0.7 },
    { name: 'vert', color: 0x0d3a38, metal: 0.45, flake: 0.8 },
    { name: 'bordeaux', color: 0x470d1c, metal: 0.45, flake: 0.8 },
    { name: 'bleu-gris', color: 0x38628c, metal: 0.6, flake: 1 },
    { name: 'argent', color: 0x9aa0a3, metal: 0.8, flake: 1 },
    { name: 'blanc', color: 0xe2e3e0, metal: 0, flake: 0 },
  ],
};
