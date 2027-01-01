import { constant, mix, ramp, soft, spline, type Fn } from '../kit/curve.ts';
import { polygon, smax, type Field } from '../kit/field.ts';
import { GLOW, LOOK, type Look } from '../kit/soup.ts';
import type { CarPhysics } from '../physics.ts';
import { BodyKit, type Lod } from '../body/kit.ts';
import { buildField, type ShapeSpec } from '../body/shape.ts';
import { topAt } from '../body/sheets.ts';
import { blade, doorMirror, fixWinding, frame, grille, lamp, lightPanel, plate, reflector, rowsOf, wiper, wipers, type LampSpec } from '../body/details.ts';
import { cylinder, loft, mirrored, prism, tube } from '../kit/geo.ts';
import type { V3 } from '../kit/vec.ts';
import { offset, slab, type Panel } from '../body/panel.ts';
import { wheelCenterOf } from '../cabin/cabin.ts';
import { box2, dense, doorCut, evenGap, screen, sideWindows } from './common.ts';
import { discRadius, type BuiltDesign, type Design } from './design.ts';
import { bonnetVents, bulge, recordParts } from './sedan-record.ts';

/** Un rectangle aux coins ronds, en polygone, dans le sens direct. */
const rounded = (hx: number, hy: number, r: number, cx = 0, cy = 0, n = 5): [number, number][] =>
  ([[1, 1], [-1, 1], [-1, -1], [1, -1]] as const).flatMap(([sx, sy], q) => Array.from({ length: n + 1 }, (_, k): [number, number] => {
    const a = (Math.PI / 2) * (q + k / n);
    return [cx + sx * (hx - r) + r * Math.cos(a), cy + sy * (hy - r) + r * Math.sin(a)];
  }));

/**
 * L'aileron du coffre : une pièce rapportée, qui ne touche la carrosserie que par deux cales. Une lame droite enjambe le hayon, le jour passe dessous ;
 * vers les bords elle s'incline, s'épaissit en un pied au ras de l'aile, puis finit en arrondi, sans la toucher.
 */
function spoiler(kit: BodyKit): void {
  const { lod } = kit, tip = 0.806, rest = 0.722, gap = 0.008, chord = 0.15, rake = 0.075;
  const white: Look = { color: 0xffffff, rough: 0.4, metal: 0 };
  const back = (y: number): number => kit.lines.rearEdge(Math.min(y, 0.7)) - 0.024;
  // Le coffre sous la pièce ; au-delà des cales, l'aile s'arrondit et le jour s'ouvre.
  const skin = (x: number, y: number): number => kit.onTop(Math.max(x, kit.lines.rearEdge(Math.min(y, rest)) + 0.012), Math.min(y, rest)).p[2];
  const high = kit.onTop(kit.lines.rearEdge(0.45) + 0.02, 0.45).p[2] + 0.074, low = skin(back(rest) + 0.08, rest) + gap;
  const ys = lod === 0 ? [0, 0.15, 0.3, 0.45, 0.55, 0.6, 0.625, 0.645, 0.66, 0.675, 0.69, 0.705, 0.72, 0.735, 0.75, 0.763, 0.775, 0.784, 0.791, 0.797, 0.801, 0.804, tip]
    : lod === 1 ? [0, 0.3, 0.55, 0.62, 0.66, 0.69, 0.72, 0.75, 0.775, 0.79, 0.8, tip] : [0, 0.55, 0.66, 0.72, 0.78, tip];
  const rings = ys.map((y): V3[] => {
    // Le bout se referme en rond, vu de derrière comme de dessus, où son coin avant est le plus ample.
    const close = (r: number): number => 1 - Math.sqrt(Math.max(0, 1 - Math.max(0, (y - tip + r) / r) ** 2));
    const shut = 1 - close(0.02);
    const fall = Math.max(0, (y - 0.585) / (tip - 0.585)) ** 1.6, foot = ramp(0.65, 0.712, y);
    const top = mix(high, low + 0.036, fall) + 0.005 * (1 - Math.min(y / 0.6, 1) ** 2), x0 = back(y) + 0.03 * close(0.035);
    // Le bord d'attaque est couché : plus la lame descend, plus elle avance.
    const nose = (z: number): number => back(y) + chord + (rake * (high - z)) / (high - low) - 0.075 * close(0.07);
    const under = (x: number): number => mix(top - 0.027, skin(x, y) + gap, foot);
    const x1 = nose(top), x2 = nose(under(back(y) + chord + rake * foot)), mid = (top + under((x0 + x2) / 2)) / 2;
    const at = (x: number, z: number): V3 => [x, y, mid + (z - mid) * (0.12 + 0.88 * shut)];
    const over = (u: number): V3 => at(mix(x0, x1, u), top + 0.005 * Math.sin(Math.PI * u) - 0.006 * u);
    const below = (u: number, lift = 0): V3 => at(mix(x0, x2, u), under(mix(x0, x2, u)) + lift);
    const lead = under(x2);
    return [
      at(x0, top - 0.006), over(0.035), over(0.3), over(0.62), over(0.9), at(mix(x1, x2, 0.12) + 0.004, mix(top - 0.006, lead, 0.14)),
      at(mix(x1, x2, 0.86) + 0.003, mix(top - 0.006, lead, 0.84)), below(0.975), below(0.66), below(0.33), below(0.04), below(0, 0.006),
    ];
  });
  kit.out.paint.addBoth(fixWinding(loft(rings, { caps: true, crease: 0.7 })), white);
  // Les cales, dans l'ombre des pieds.
  if (lod >= 2) return;
  const pad = [0.045, 0.1, 0.16, 0.2].map((d): V3[] => {
    const x = back(rest) + d, z = skin(x, rest);
    return [[x, 0.692, z - 0.008], [x, 0.692, z + gap + 0.004], [x, 0.738, z + gap + 0.004], [x, 0.738, z - 0.02]];
  });
  kit.out.trim.addBoth(fixWinding(loft(pad, { caps: true, crease: 0.5 })), LOOK.cavity);
}

/**
 * La berline familiale des années 90 : un capot plongeant d'un seul trait avec le pare-brise, un pavillon en arc, une lunette très couchée
 * sur un coffre court, un pied milieu noir et une custode pleine, des pare-chocs gris à jonc chromé, des feux carrés à deux étages.
 */
function build(p: CarPhysics, lod: Lod, style = 0): BuiltDesign {
  // La version sport : l'aileron, et les plastiques couleur carrosserie. Celle de record : tout ce qui accroche l'air est lissé, caréné ou retiré.
  const sport = style === 1, record = style === 2;
  /** Sous un pavillon abaissé, les vitres se tassent au-dessus de la ceinture. */
  const squash = (z: number): number => (record && z > 0.9 ? 0.9 + 0.8 * (z - 0.9) : z);
  const xf = p.front, xr = p.rear, H = p.height;
  const [fa, ra] = p.axleX;
  // Le haut des pare-chocs, devant et derrière ; le bas de leur partie grise.
  const topF = 0.603, topR = 0.634, lowF = 0.43, lowR = 0.44;
  const belt: Fn = spline([[0.95, 0.85], [0.3, 0.882], [-0.25, 0.905], [-0.8, 0.931], [-1.27, 0.952], [-1.7, 0.962], [xr, 0.955]]);
  const edge: Fn = soft([[xf, 0.725], [1.92, 0.757], [1.6, 0.785], [1.28, 0.775], [0.95, 0.735], [0.8, 0.695], [0.17, 0.56], [-0.35, 0.548], [-0.85, 0.538], [-1.18, 0.515], [-1.72, 0.628], [-1.8, 0.652], [-2.1, 0.73], [xr, 0.742]], 0.03);
  const roof: Fn = spline([[0.265, H - 0.046], [0, H - 0.015], [-0.33, H], [-0.75, H - 0.016], [-1.18, H - 0.064], [-1.5, H - 0.13]]);
  const shoulder: Fn = spline([[xf, 0.58], [fa, 0.64], [0, 0.65], [ra, 0.68], [xr, 0.64]]);
  // Ce que le pare-chocs ajoute à la caisse, selon la hauteur : plat sous le jonc, plein au milieu, une marche sous le gris.
  const pad = (low: number, top: number): Fn => soft([[0.1, -0.004], [low - 0.012, -0.004], [low + 0.002, 0.015], [low + 0.028, 0.029], [(low + top) / 2 - 0.008, 0.036], [top - 0.052, 0.032], [top - 0.024, 0.021], [top, 0.011], [1.2, 0.011]], 0.006);
  // Sur la version de record, les boudins ne sont plus qu'un galbe, et la tôle descend d'aplomb jusqu'aux jupes.
  const smooth = record ? 0.35 : 1;
  const padF = pad(lowF, topF), padR = pad(lowR, topR);
  const flareFoot: Fn = (z) => (record ? 1 : mix(0.3, 1, ramp(0.2, 0.44, z)));
  /** Le dessus des phares, et le bord du capot. */
  const headTop = (y: number): number => 0.7135 - 0.034 * Math.max(y - 0.36, 0);
  const shape: ShapeSpec = {
      width: p.width,
      lower: {
        plan: spline([[xf, 0.852], [1.9, 0.859], [fa, 0.865], [0.5, 0.864], [-0.5, 0.866], [ra, 0.866], [-1.9, 0.86], [xr, 0.842]]),
        shoulder,
        // Les bouts rentrent sous les pare-chocs, le bas de caisse reste droit.
        tuck: record ? spline([[xf, 0.05], [fa, 0.03], [ra, 0.03], [xr, 0.08]]) : spline([[xf, 0.1], [1.8, 0.095], [fa + 0.35, 0.075], [fa, 0.05], [0, 0.045], [ra, 0.05], [ra - 0.35, 0.08], [xr, 0.1]]),
        sill: record ? 0.1 : 0.18,
        tuckPow: 2.2,
        // Les flancs se couchent vers le haut, moins à la poupe : elle reste large jusqu'aux feux.
        lean: spline([[xf, 0.026], [1.85, 0.03], [fa, 0.05], [-1.2, 0.052], [-1.9, 0.034], [xr, 0.03]]),
        leanPow: 1.9,
        flares: [
          { x: fa, z: p.wheelZ[0] + 0.055, r: 0.365, width: 0.13, foot: flareFoot },
          { x: ra, z: p.wheelZ[1] + 0.02, r: 0.345, width: record ? 0.17 : 0.11, foot: flareFoot },
        ],
        rocker: { z: constant(record ? 0.15 : 0.325), slope: 0.22, soft: 0.006 },
        deck: spline([[xf, 0.655], [2.093, 0.708], [1.972, 0.745], [1.706, 0.815], [1.32, 0.876], [0.968, 0.918], [0.5, 0.94], [-0.5, 0.955], [-1.4, 0.975], [-1.842, 0.994], [-2.0, 0.987], [-2.156, 0.977], [xr, 0.974]]),
        crown: spline([[xf, 0.012], [1.9, 0.028], [fa, 0.055], [0.5, 0.05], [-1.5, 0.045], [xr, 0.022]]),
        // Deux longs plis de capot, qui s'ouvrent vers le pare-brise.
        crests: [{ y: spline([[xf, 0.42], [fa, 0.56], [0.9, 0.62]]), h: soft([[2.05, 0], [1.8, 0.005], [fa, 0.009], [1.0, 0.004], [0.85, 0]], 0.06), w: constant(0.07) }, ...(record ? [{ y: constant(0), h: bulge, w: constant(0.27) }] : [])],
        nose: soft([...(record ? [[0.1, xf - 0.1], [0.25, xf - 0.075], [0.34, xf - 0.058]] as [number, number][] : [[0.16, xf - 0.26], [0.27, xf - 0.16], [0.335, xf - 0.112], [0.37, xf - 0.084]] as [number, number][]), [0.42, xf - 0.048], [0.45, xf - 0.036], [0.58, xf - 0.036], [0.61, xf - 0.04], [0.622, xf - 0.056], [0.715, xf - 0.114], [0.82, xf - 0.24]], 0.009),
        noseBow: constant(0.248),
        noseBowPow: 1.95,
        tail: soft([[0.16, xr + 0.135], [0.26, xr + 0.132], [0.31, xr + 0.126], [0.36, xr + 0.105], [0.4, xr + 0.083], [0.435, xr + 0.052], [0.46, xr + 0.038], [0.52, xr + 0.036], [0.62, xr + 0.038], [0.636, xr + 0.043], [0.65, xr + 0.064], [0.75, xr + 0.07], [0.86, xr + 0.068], [0.95, xr + 0.058], [1.05, xr + 0.056]], 0.01),
        tailBow: constant(0.17),
        tailBowPow: 2.6,
        bottom: record ? soft([[xf, 0.13], [fa, 0.12], [ra, 0.12], [xr + 0.5, 0.14], [xr, 0.22]], 0.06) : soft([[xf, 0.27], [xf - 0.45, 0.25], [fa, 0.18], [ra, 0.18], [xr + 0.4, 0.245], [xr, 0.255]], 0.06),
        rTop: spline([[xf, 0.06], [1.8, 0.08], [fa, 0.1], [0, 0.09], [-1.5, 0.08], [xr, 0.06]]),
        rNose: spline([[0.2, 0.1], [0.55, 0.085], [0.64, 0.05], [0.7, 0.03], [0.8, 0.03]]),
        // L'arête du coffre est vive, les coins sous elle sont ronds.
        rTail: spline([[0.2, 0.1], [0.55, 0.075], [0.75, 0.052], [0.87, 0.045], [0.945, 0.022], [1.05, 0.02]]),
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
        // Sous un pavillon plus bas, les vitres sont plus couchées : aussi bombées, leur prolongement rognerait le toit.
        front: { base: [0.968, 0.92], top: [0.265, H - 0.046], bow: 0.17, half: 0.7, sag: record ? 0.02 : 0.034 },
        back: { base: [-1.842, 0.994], top: [-1.176, H - 0.066], bow: 0.13, half: 0.64, sag: record ? 0.01 : 0.03 },
        rCant: 0.075,
        rFront: 0.06,
        rBack: 0.05,
        // Le montant arrière se fond dans l'aile ; sous les portes vitrées, l'épaule reste nette.
        blend: (x) => mix(0.1, 0.02, ramp(-1.5, -0.95, x)),
      },
      // Les pare-chocs : un boudin qui déborde sous son jonc puis rentre dessous, éteint aux passages de roue.
      sculpt: (x, _y, z, f) => {
        const front = x > fa;
        if (!front && x >= ra) return f;
        const d = front ? Math.hypot(x - fa, Math.max(z - p.wheelZ[0] - 0.055, 0)) : Math.hypot(x - ra, Math.max(z - p.wheelZ[1] - 0.02, 0));
        const near = front ? 0.385 : 0.37, top = front ? topF : topR;
        const out = ramp(near, near + 0.09, d) * mix(0.62, 1, front ? ramp(1.84, 2.08, x) : ramp(-1.86, -2.08, x));
        return f - out * smooth * (front ? padF : padR)(z) * ramp(top + 0.006, top - 0.003, z);
      },
    };
  // Le bord du capot passe au ras des phares : là où la tôle est à la hauteur de leur dessus.
  const skinF = buildField(shape);
  const bonnetEdge: Fn = spline(Array.from({ length: 11 }, (_, k): [number, number] => {
    const y = 0.084 * k;
    let lo = 1.7, hi = xf - 0.06;
    for (let i = 0; i < 26; i++) {
      const x = (lo + hi) / 2;
      if (topAt(skinF, x, Math.min(y, 0.79)) > headTop(y) + 0.0035) lo = x;
      else hi = x;
    }
    return [y, lo];
  }));
  const kit = new BodyKit(
    p,
    shape,
    {
      edge,
      belt,
      cabin: (x) => ramp(1.0, 0.72, x) * ramp(-1.9, -1.5, x),
      // Le bord du coffre suit l'arête de la poupe.
      frontEdge: bonnetEdge,
      rearEdge: (y) => xr + 0.082 + 0.17 * (y / (p.width / 2)) ** 2.6,
      bottom: record ? soft([[xf, 0.142], [fa, 0.132], [ra, 0.132], [xr + 0.5, 0.152], [xr, 0.232]], 0.06) : soft([[xf, 0.282], [xf - 0.45, 0.262], [fa, 0.19], [ra, 0.19], [xr + 0.4, 0.257], [xr, 0.267]], 0.06),
      rows: [constant(0.3), constant(0.332), constant(0.43), constant(0.51), constant(0.6), constant(0.609), constant(0.632), constant(0.641)],
      frontRows: [constant(0.33), constant(lowF - 0.011), constant(lowF + 0.004), constant(0.475), constant(0.545), constant(topF - 0.024), constant(topF - 0.003), constant(topF + 0.006), constant(0.625), constant(0.7)],
      rearRows: [constant(0.33), constant(lowR - 0.011), constant(lowR + 0.004), constant(0.49), constant(0.575), constant(topR - 0.026), constant(topR - 0.003), constant(topR + 0.006), constant(0.656), constant(0.797)],
      fan: 0.1,
      cornerInset: lod <= 2 ? 0.08 : 0.12,
    },
    lod,
    1,
    [record ? 0.012 : 0.035, 0],
  );
  const rubber: Look = { color: 0x0e0f11, rough: 0.82, metal: 0 };
  // Le gris grené des pare-chocs et des baguettes.
  const grained: Look = { color: 0x3a3d43, rough: 0.58, metal: 0 };
  // L'inox brossé des joncs : clair sous tous les ciels, là où un vrai chrome ne montre que ce qui l'entoure.
  const steel: Look = { color: 0xd3d6d8, rough: 0.32, metal: 0.45 };

  // ── Les pare-chocs, d'un passage de roue à l'autre ──
  const greyF: Field = (x, _y, z) => smax(smax(z - topF + 0.002, lowF - z, 0.01), 1.655 + 0.27 * (topF - z) - x, 0.018);
  const greyR: Field = (x, _y, z) => smax(smax(z - topR + 0.002, lowR - z, 0.01), x - (-1.75 - 0.45 * (topR - z)), 0.018);
  /** Un plastique de bas de caisse : gris, ou peint sur la version sport. */
  /** Une tôle peinte ; sur la version de record, le bas est de la seconde teinte, sous une ligne qui monte vers l'arrière. */
  const panel = (g: Panel): void => {
    if (!record) return kit.paint(g);
    const [low, high] = kit.split(g, (x, _y, z) => z - 0.335 - 0.02 * (fa - x), 0);
    if (low.t.length > 0) kit.paint(low, { accent: true });
    kit.paint(high);
  };
  const plastic = (g: Panel, h = 0, round = 0.002): void => {
    if (!sport) kit.trim(g, grained, h, round);
    else if (h > 0 && lod === 0) kit.out.paint.addBoth(slab(g, h, round), { color: 0xffffff, rough: 0.4, metal: 0 });
    else kit.paint(h > 0 ? offset(g, h) : g);
  };
  /** Une nappe du bas : le gris et son jonc, puis la jupe peinte, percée par `dress`. Rend la tôle au-dessus du pare-chocs. */
  const bumper = (g: Panel, front: boolean, dress: (skirt: Panel) => Panel = (k) => k): Panel => {
    const top = front ? topF : topR;
    const [low, above] = kit.split(g, (x, _y, z) => Math.max(z - top - 0.002, front ? fa - x : x - ra), 0.0016);
    if (record) {
      panel(dress(low));
      return above;
    }
    // Le coin où finit le gris, plus petit qu'une maille : resserré, il ne laisse pas de trou.
    const knife = front ? greyF : greyR, xe = front ? 1.66 : -1.757;
    const corner: Field = (x, _y, z) => Math.hypot(x - xe, z - top + 0.012) - 0.03;
    const [grey, skirt] = kit.split(kit.refine(low, (x, y, z) => Math.max(0, corner(x, y, z))), knife, 0.0006);
    // Le jonc, sous l'arête : trois coupes droites, qu'aucune maille ne saute.
    const [pad, high] = kit.split(grey, (_x, _y, z) => z - top + (front ? 0.024 : 0.026), 0.0003);
    const [end, band] = kit.split(high, (x, _y, z) => (front ? x - 1.674 - 0.27 * (topF - z) : -1.772 - 0.45 * (topR - z) - x), 0.0003);
    for (const g of [pad, end]) plastic(g);
    kit.trim(offset(band, 0.0025), steel);
    kit.paint(dress(skirt));
    return above;
  };

  // ── Le flanc ──
  let side = kit.side();
  const dloPoly = polygon(([[0.845, 0.84], [0.575, 1.066], [0.3, 1.235], [0.15, 1.33], [0.0, 1.42], [-0.72, 1.42], [-0.83, 1.29], [-1.275, 0.94], [-1.275, 0.84]] as const).map(([x, z]): [number, number] => [x, squash(z)]), 0.012);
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
  // Rien ne dépasse du flanc de la version de record.
  const [rubAll, s1] = record ? [undefined, side] : kit.split(side, strip, 0.0006);
  if (rubAll) for (const [a, b] of [[gapAt(0.56) - 0.006, -3], [0.868, gapAt(0.56) + 0.006], [3, 0.874]] as const) {
    const rub = kit.keep(rubAll, (x) => Math.max(x - a, b - x));
    const inlay: Field = (x, _y, z) => Math.max(Math.abs(z - 0.592) - 0.0105, x - Math.min(a - 0.02, 0.835), Math.max(b + 0.02, -1.1) - x);
    const [jonc, pad] = kit.split(rub, inlay, 0.0002);
    plastic(pad, 0.011, 0.005);
    if (b < 0.8) kit.trim(jonc, steel, 0.0125, 0.002);
  }
  side = bumper(bumper(s1, true), false);
  // Les portes : l'avant descend droit, l'arrière suit le montant puis le passage de roue.
  const top: Fn = (x) => kit.edgeZ(x) - 0.01;
  const doorF = doorCut(kit, (z) => 0.882 - 0.35 * Math.max(0.5 - z, 0) ** 1.1 - 0.35 * Math.max(z - 0.86, 0), (z) => gapAt(z) + 0.002, 0.337, { r: 0.03, top });
  const rearLine: Fn = spline([[0.3, -1.05], [0.45, -1.095], [0.587, -1.186], [0.655, -1.325], [0.74, -1.352], [0.86, -1.36], [0.986, -1.325], [1.15, -1.105], [1.34, -0.83]].map(([z, x]): [number, number] => [squash(z), x]));
  const doorR = doorCut(kit, (z) => gapAt(z) - 0.002, (z) => rearLine(z), 0.337, { r: 0.03, top, arch: 1, gap: 0.05 });
  const [d1, r1] = kit.split(side, evenGap(kit, doorF), 0.0022);
  const [d2, r2] = kit.split(r1, evenGap(kit, doorR), 0.0022);
  // Les ailes, que les optiques entament encore.
  let wings = r2;
  // Les poignées : une platine noire aux coins ronds, sa niche, et la palette qui la coiffe.
  if (lod <= 2) for (const [x, z] of [[-0.05, 0.765], [-1.19, 0.778]] as const) {
    const m = frame(kit.onSide(x, z));
    if (record) {
      // Affleurantes : il n'en reste que le contour.
      kit.out.trim.addBoth(prism(rounded(0.06, 0.016, 0.012), 0.0012, 0.0006), LOOK.darkAlloy, { m });
      continue;
    }
    kit.out.trim.addBoth(prism(rounded(0.104, 0.038, 0.018), 0.004, 0.0015), rubber, { m });
    if (lod >= 2) continue;
    kit.out.trim.addBoth(prism(rounded(0.078, 0.022, 0.012, 0, -0.01), 0.0046), LOOK.cavity, { m });
    kit.out.trim.addBoth(prism(rounded(0.08, 0.013, 0.008, 0, 0.011), 0.013, 0.004), rubber, { m });
  }
  for (const g of [d1, d2]) panel(g);
  // La trappe à essence, sur l'aile droite seulement : son jour, au ras de la tôle.
  if (lod <= 1) {
    const flap = rounded(0.093, 0.049, 0.022);
    const ring = dense([...flap, flap[0]], 3).map(([a, b]) => kit.onSide(-1.508 + a, 0.91 + b));
    kit.out.trim.add(mirrored(tube(kit.trace(ring, 0.001), 0.0021, 5)), LOOK.cavity);
  }
  // Le répétiteur, sur l'aile.
  if (!record && lod <= 2) {
    const rep = [1.006, 1.02, 1.036, 1.052, 1.066].map((x) => kit.onSide(x, 0.712));
    kit.out.trim.addBoth(blade(rep, [[-0.002, -0.014], [0.005, -0.013], [0.007, 0], [0.005, 0.013], [-0.002, 0.014]]), { color: 0xd8660a, rough: 0.14, metal: 0.2, glow: GLOW.indicator });
  }

  // ── L'avant : deux phares larges qui finissent en clignotant, une calandre à trois lames entre eux ──
  const E = (y: number, z: number) => kit.onEnd(y, z, 1);
  // Le phare : son dessus suit le bord du capot, son bout remonte un peu sur l'aile. La ligne entre capot et aile y descend tout droit : elle
  // sépare le phare du clignotant.
  const headLow = 0.621, parting = (z: number): number => 0.752 - 0.3 * (0.7 - z);
  const beam: Field = (_x, y, z) => smax(smax(z - headTop(y), headLow - z, 0.006), smax(0.383 - 0.06 * (z - headLow) - y, y - parting(z) + 0.0025, 0.006), 0.008);
  const winker: Field = (x, y, z) => smax(smax(z - headTop(y), headLow - z, 0.006), smax(parting(z) + 0.0025 - y, 1.9 + 0.33 * (0.706 - z) - x, 0.006), 0.008);
  const clear: Look = { color: 0x8b9095, rough: 0.28, metal: 0.85 };
  // La jupe : une prise d'air à lames, deux antibrouillards rectangulaires.
  const mouth = polygon([[0, 0.632], [0.338, 0.632], [0.352, 0.688], [-0.352, 0.688], [-0.338, 0.632]], 0.008);
  let nose = bumper(kit.refine(kit.nose(), beam, winker, (_x, y, z) => mouth(y, z)), true, (skirt) => {
    // De loin, rien de tout cela ne se voit sous le pare-chocs.
    if (lod === 3) return skirt;
    const low = box2(0, 0.365, 0.43, 0.033, 0.01), fog = box2(0.605, 0.367, 0.078, 0.032, 0.012);
    const g = grille(kit, kit.refine(skirt, (_x, y, z) => low(y, z), (_x, y, z) => fog(y, z)), (_x, y, z) => low(y, z), { depth: 0.04, lines: rowsOf(-0.003, 0.45, 0.349, 0.385, 0.018), spot: E, look: rubber, bar: [0.006, 0.012], recess: 0.006 });
    // À la place des antibrouillards, l'air des freins.
    if (record) return grille(kit, g, (_x, y, z) => fog(y, z), { depth: 0.06, lines: [], spot: E, look: rubber, bar: [0.006, 0.012], recess: 0.006 });
    return lamp(kit, g, (_x, y, z) => fog(y, z), { depth: 0.03, rim: 0.005, bezel: clear });
  });
  /** Une optique à cheval sur la nappe du bout et celle du flanc. */
  const across = (end: Panel, cut: Field, o: LampSpec, sign: 1 | -1, fill: (inside: Panel) => void): Panel => {
    // Le flanc va d'un bout à l'autre : sans ce côté, un phare entamerait aussi l'aile arrière.
    const knife: Field = (x, y, z) => (x * sign > 0 ? cut(x, y, z) : 1);
    wings = kit.refine(wings, knife);
    const at = sign > 0 ? kit.lines.frontCorner : kit.lines.rearCorner, beyond: Field = (x) => sign * (x - at);
    if (lod <= 1) for (const g of [kit.keep(end, (x, y, z) => knife(x, y, z) + 0.004), kit.keep(kit.keep(wings, (x, y, z) => knife(x, y, z) + 0.004), beyond)]) fill(g);
    wings = lamp(kit, wings, knife, { ...o, until: beyond });
    return lamp(kit, end, knife, o);
  };
  // Derrière la glace striée, deux paraboles côte à côte ; derrière l'autre, un fond clair.
  const bowls: readonly (readonly [number, number])[] = [[0.478, 0.095], [0.668, 0.094]];
  const bowl = (y: number, z: number): number => 0.012 + Math.max(...bowls.map(([c, r]) => 0.05 * Math.max(0, 1 - ((y - c) / r) ** 2 - ((z - 0.667) / 0.047) ** 2)));
  const mirror: Look = { color: 0xd3d8dc, rough: 0.2, metal: 0.9 };
  nose = across(nose, beam, { depth: 0.07, rim: 0.004, bezel: clear }, 1, (g) => {
    for (const [k, [c, r]] of bowls.entries()) {
      // Allumée, c'est le fond de la parabole qui brille ; son tour ne fait que refléter.
      const half = kit.keep(g, (_x, y) => (k === 0 ? y - 0.573 : 0.573 - y));
      const [lit, around] = kit.split(half, (_x, y, z) => Math.hypot((y - c) / r, (z - 0.667) / 0.047) - 0.6);
      // De près, la tôle resserrée autour des découpes est déjà assez fine.
      reflector(kit, lit, bowl, { ...mirror, glow: GLOW.head }, 1);
      reflector(kit, around, bowl, mirror, 1);
    }
  });
  nose = across(nose, winker, { depth: 0.045, rim: 0.004, bezel: clear }, 1, (g) => lightPanel(kit, g, 0.022, 0xe2e3e0, GLOW.indicator));
  // La calandre de la version de record est close : tout l'air entre par le bas.
  if (!record) nose = grille(kit, nose, (_x, y, z) => mouth(y, z), { depth: 0.06, lines: rowsOf(-0.003, 0.37, 0.65, 0.672, 0.02), spot: E, bar: [0.01, 0.03], recess: 0.012 });
  kit.paint(nose);
  if (!record) plate(kit, [E(0, 0.505).p[0] + 0.006, 0, 0.5], [1, 0, 0.02], 0.5, 0.108);

  // ── L'arrière ──
  const T = (y: number, z: number) => kit.onEnd(y, z, -1);
  // Deux blocs de feux : l'un sur le hayon, l'autre sur l'aile, qui tourne le coin et se voit de profil. Le rouge en bas, du verre fumé en haut, où
  // dorment les clignotants et les feux de recul. Le jour du hayon descend du coffre au-dessus d'eux, rentre, puis passe entre les deux.
  const lampTop = 0.862, lampLow = 0.724, floorAt = 0.797, seam = 0.654;
  const tall: Field = (_x, _y, z) => smax(z - lampTop, lampLow - z, 0.005);
  const inner: Field = (x, y, z) => smax(tall(x, y, z), smax(0.383 - y, y - seam + 0.0035, 0.005), 0.007);
  const outer: Field = (x, y, z) => smax(tall(x, y, z), smax(seam + 0.0035 - y, x - (xr + 0.222 + 0.15 * (lampTop - z)), 0.005), 0.012);
  const redGlass: Look = { color: 0xa5101a, rough: 0.06, metal: 0.45 }, redFar: Look = { color: 0x8c0a14, rough: 0.1, metal: 0.1 };
  const tailLamp = (smoke: number): LampSpec => ({
    depth: 0.035, rim: 0.0035, bezel: { color: 0x1d0a0a, rough: 0.35, metal: 0.2 }, lens: { color: smoke, rough: 0.06, metal: 0.35 }, far: { color: smoke, rough: 0.1, metal: 0.1 },
    second: { where: (_x, _y, z) => z - floorAt, lens: redGlass, far: redFar },
  });
  /** Ce qui brille derrière la glace, étage par étage. */
  const floors = (low: number, high: number, tint: number) => (g: Panel): void => {
    lightPanel(kit, kit.keep(g, (_x, _y, z) => z - floorAt), 0.012, 0xc8090f, low);
    lightPanel(kit, kit.keep(g, (_x, _y, z) => floorAt - z), 0.012, tint, high);
  };
  const niche = box2(0, 0.772, 0.378, 0.094, 0.018), sunk = !record && lod <= 2;
  let skin = across(bumper(kit.refine(kit.tail(), inner, outer, ...(sunk ? [(_x: number, y: number, z: number) => niche(y, z)] : [])), false), outer, tailLamp(0x433a37), -1, floors(GLOW.stop, GLOW.indicator, 0x6b5a54));
  skin = across(skin, inner, tailLamp(0x4a4340), -1, floors(GLOW.tail, GLOW.reverse, 0x8a817c));
  const hatch: Field = (_x, y, z) => y - (z > lampTop - 0.004 ? 0.735 + 0.05 * (z - lampTop) : seam);
  if (sunk) {
    const [mid, t1] = kit.split(skin, (_x, y, z) => niche(y, z), 0.0008);
    // Le logement de la plaque, peint comme le reste ; ses bords restent dans l'ombre.
    kit.paint(offset(mid, -0.022));
    kit.pocket(skin, (_x, y, z) => niche(y, z), 0.022, rubber);
    skin = t1;
  }
  if (!record) plate(kit, [T(0, 0.765).p[0] + (sunk ? 0.012 : -0.03), 0, 0.765], [-1, 0, 0.03], 0.5, 0.108);
  const [back, corners] = kit.split(skin, hatch, 0.002);
  // Le troisième feu de stop de la version sport : une barre rouge sur le hayon, sous la lame.
  const bar = box2(0, 0.926, 0.14, 0.0095, 0.006);
  const hatchBack = sport ? kit.refine(back, (_x, y, z) => bar(y, z)) : back;
  const lid = sport ? lamp(kit, hatchBack, (_x, y, z) => bar(y, z), { depth: 0.012, rim: 0.002, bezel: { color: 0x1d0a0a, rough: 0.35, metal: 0.2 }, lens: redGlass, far: redFar }) : hatchBack;
  if (sport && lod <= 1) lightPanel(kit, kit.keep(hatchBack, (_x, y, z) => bar(y, z) + 0.002), 0.008, 0xc8090f, GLOW.stop);
  for (const g of [lid, corners, wings]) panel(g);

  // ── Le dessus ──
  const cowl: Fn = (y) => 0.972 - 0.165 * (y / 0.7) ** 2;
  const header: Fn = (y) => 0.262 - 0.075 * (y / 0.55) ** 2;
  const roofEnd: Fn = (y) => -1.176 + 0.055 * (y / 0.5) ** 2;
  const glassEnd: Fn = (y) => -1.85 + 0.125 * (y / 0.64) ** 2;
  const bonnet: Fn = (y) => kit.lines.frontEdge(y) - (lod <= 1 ? 0.0045 : 0);
  if (lod <= 1) kit.trim(kit.top((y) => kit.lines.frontEdge(y) + 0.012, (y) => bonnet(y) - 0.02), LOOK.cavity, -0.007);
  const lidF = kit.top(bonnet, (y) => cowl(y) + 0.06, 0.0025);
  kit.paint(record ? bonnetVents(kit, lidF) : lidF);
  kit.trim(kit.top((y) => cowl(y) + 0.06, (y) => cowl(y) - 0.006, 0.0025), rubber, -0.005);
  screen(kit, (y) => cowl(y) - 0.006, header, 0.02, 0.006);
  kit.paint(kit.top((y) => header(y) - 0.004, (y) => roofEnd(y) + 0.004, 0.004));
  screen(kit, roofEnd, (y) => glassEnd(y) + 0.003, 0.03, 0.006);
  kit.paint(kit.top((y) => glassEnd(y) - 0.003, kit.lines.rearEdge, 0.0025));
  if (!record) {
    wipers(kit, cowl, 0.6);
    // L'essuie-glace de la lunette, couché à son pied, et l'antenne au bord du toit.
    wiper(kit, [-1.865, 0.2], [-1.79, -0.13], [[-1.795, 0.06], [-1.785, -0.34]]);
    if (lod <= 1) {
      const a = kit.onTop(0.2, 0);
      kit.out.trim.add(cylinder([a.p[0], 0, a.p[2] - 0.004], [a.p[0] - 0.03, 0, a.p[2] + 0.02], 0.011, 10), LOOK.blackPlastic);
      kit.out.trim.add(cylinder([a.p[0] - 0.02, 0, a.p[2] + 0.012], [a.p[0] - 0.36, 0, a.p[2] + 0.27], 0.0028, 6), LOOK.blackPlastic);
    }
    doorMirror(kit, { x: 0.65, z: 0.93, out: 0.125, up: 0.06, back: 0.035, cap: sport ? 'paint' : 'inset', look: LOOK.blackPlastic, size: [0.07, 0.098, 0.068], square: 0.55, stalk: 0.024 });
  }
  if (sport) spoiler(kit);
  if (record) recordParts(kit);
  kit.wheelhouses();

  const wheelCenter = wheelCenterOf(p.seat, 0.5, 0.38);
  const wheel = (a: 0 | 1) => ({
    radius: p.tyreRadius[a], width: p.tyreWidth[a], rim: p.rimRadius[a], style: record ? 'moon' as const : 'star' as const, face: record ? { color: 0xa4a8ab, rough: 0.27, metal: 0.85 } : { color: 0xc3c6c8, rough: 0.34, metal: 0.45 }, body: { color: 0x3a3c40, rough: 0.5, metal: 0.6 },
    bolts: 4, et: 0.025, dish: 0.004, tread: record ? 'sport' as const : 'road' as const, disc: { radius: discRadius(p.rimRadius[a], a === 0 ? 0.74 : 0.62), thickness: a === 0 ? 0.022 : 0.01, drilled: false, slotted: false, vented: a === 0 }, cap: { color: 0xb4b7b9, rough: 0.38, metal: 0.45 },
  });
  return {
    kit,
    cabin: {
      seats: record ? 'bucket' : 'comfort', rear: record ? 'none' : 'bench', rearX: -0.83, rearZ: -0.045, main: { color: 0x3b3f47, rough: 0.95, metal: 0, ao: 0.85 }, second: { color: 0x2b2e34, rough: 0.9, metal: 0, ao: 0.8 }, headliner: { color: 0xa9aaa8, rough: 0.95, metal: 0, ao: 0.7 },
      accent: { color: 0x1f2125, rough: 0.6, metal: 0 }, cowlX: cowl(0), cowl, backX: -1.62, belt, dlo, floorZ: 0.215, dashTop: 0.92, dashStyle: 'modern', wheel: 'round', wheelRadius: 0.19, columnTilt: 0.42, wheelCenter,
      roof: [header, roofEnd], driver: record ? { suit: 0x1b1d20, helmet: 0xd8dadb } : { suit: 0x2b3a55, helmet: 0xe6e4dd },
    },
    chassis: {
      wheels: [wheel(0), wheel(1)], look: { caliper: LOOK.castIron, spring: { color: 0x1c1d20, rough: 0.4, metal: 0.3 }, arm: LOOK.darkSteel, damper: { color: 0x3a3c3f, rough: 0.4, metal: 0.4 } },
      towerZ: [0.78, 0.66], wheelCenter, columnTilt: 0.42, caliperSpan: [0.9, 0.7],
    },
    platform: { floorZ: 0.215, cowlX: cowl(0), bonnetZ: 0.82, noseZ: 0.66, engine: { transverse: true, cover: LOOK.satin, intake: LOOK.alloy }, tips: LOOK.darkSteel, tipShape: 'small', tipLength: 0.07 },
  };
}

export const sedan: Design = {
  name: 'Berline',
  build,
  styles: ['plain', 'sport', 'record'],
  paints: [
    { name: 'bleu-nuit', color: 0x10204e, metal: 0.45, flake: 0.7 },
    { name: 'vert', color: 0x0d3a38, metal: 0.45, flake: 0.8 },
    { name: 'bordeaux', color: 0x470d1c, metal: 0.45, flake: 0.8 },
    { name: 'bleu-gris', color: 0x38628c, metal: 0.6, flake: 1 },
    { name: 'argent', color: 0x9aa0a3, metal: 0.8, flake: 1 },
    { name: 'blanc', color: 0xe2e3e0, metal: 0, flake: 0 },
  ],
  ownPaints: {
    record: [
      { name: 'aluminium', color: 0xa6abae, metal: 0.85, flake: 0.6, accent: 0xc23a14 },
      { name: 'sel', color: 0xe6e7e3, metal: 0, flake: 0, accent: 0x1c1f23 },
      { name: 'petrole', color: 0x0e3946, metal: 0.45, flake: 0.8, accent: 0xe2a22c },
      { name: 'graphite', color: 0x23262a, metal: 0.5, flake: 0.8, accent: 0xd8dad8 },
      { name: 'rouge', color: 0x8e1013, metal: 0.2, flake: 0.4, accent: 0xe6e3da },
    ],
  },
};
