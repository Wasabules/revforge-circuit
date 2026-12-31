// La plateforme : ce qui est sous la caisse et ne bouge pas avec les roues. Plancher, longerons, moteur, boîte, radiateur, réservoir, ligne
// d'échappement jusqu'aux sorties que donne la physique.
import { cylinder, emptyGeo, appendGeo, loft, revolve, roundBox, transformed, tube, type Geo } from '../kit/geo.ts';
import { LOOK, Soup, type Look } from '../kit/soup.ts';
import { chain, rotX, rotY, rotZ, translation, type M4, type V3 } from '../kit/vec.ts';
import type { CarPhysics } from '../physics.ts';
import type { Lod } from '../body/kit.ts';
import { fixWinding } from '../body/details.ts';
import { beam, pipe } from './parts.ts';

export interface PlatformSpec {
  floorZ: number;
  cowlX: number;
  /** Le haut du capot au-dessus du moteur (z). */
  bonnetZ: number;
  /** `transverse` : un moteur en ligne se pose en travers. Son architecture est celle du préréglage (`DRAWN`). */
  engine: { transverse: boolean; cover: Look; intake: Look };
  tips: Look;
  tipShape: 'round' | 'slash' | 'small';
  tipLength?: number;
  /** Ce que le nez laisse de hauteur (z) ; un nez bas n'a pas de radiateur devant. */
  noseZ?: number;
  /** Fond plat et extracteur d'une voiture basse. */
  flat?: boolean;
}

export function buildPlatform(p: CarPhysics, s: PlatformSpec, lod: Lod): Soup {
  const soup = new Soup();
  const fine = lod === 0;
  const [fa, ra] = p.axleX;
  const z = s.floorZ - 0.035;
  const hw = p.width / 2;
  const innerF = p.halfTrack[0] - 0.26, innerR = p.halfTrack[1] - p.tyreWidth[1] / 2 - 0.06;
  // ── Le plancher : un contour en plan qui contourne les roues ──
  const under: Look = LOOK.underbody;
  const plan: [number, number][] = [
    [fa + p.tyreRadius[0] * 0.6, innerF - 0.12], [fa + 0.15, innerF - 0.06], [fa - 0.3, innerF - 0.06], [fa - p.tyreRadius[0] - 0.12, hw - 0.13], [ra + p.tyreRadius[1] + 0.24, hw - 0.13], [ra + p.tyreRadius[1] + 0.12, innerR],
  ];
  const rise = (x: number): number => (x > fa - 0.2 ? 0.02 : 0);
  const rings: V3[][] = [];
  const n = fine ? 48 : 20;
  for (let k = 0; k <= n; k++) {
    const x = plan[0][0] + ((plan[plan.length - 1][0] - plan[0][0]) * k) / n;
    let j = 0;
    while (j < plan.length - 2 && plan[j + 1][0] > x) j++;
    const t = (x - plan[j][0]) / (plan[j + 1][0] - plan[j][0]);
    const y = plan[j][1] + (plan[j + 1][1] - plan[j][1]) * t;
    const zz = z + rise(x);
    const tun = x < fa - 0.3 && x > ra + 0.2 && !s.flat ? 0.1 : 0;
    rings.push([[x, y, zz], [x, 0.14, zz], [x, 0.1, zz + tun], [x, -0.1, zz + tun], [x, -0.14, zz], [x, -y, zz], [x, -y, zz + 0.025], [x, -0.14, zz + 0.025], [x, -0.09, zz + tun + 0.025], [x, 0.09, zz + tun + 0.025], [x, 0.14, zz + 0.025], [x, y, zz + 0.025]]);
  }
  soup.add(fixWinding(loft(rings, { caps: true, crease: 0.5 })), under);
  if (lod >= 2) return soup;
  // ── Longerons et traverses ──
  const g = emptyGeo();
  for (const y of [1, -1]) {
    appendGeo(g, beam([fa - 0.35, y * (innerF - 0.1), z + 0.06], [p.front - 0.3, y * (innerF - 0.1), Math.min(z + 0.24, (s.noseZ ?? 0.62) - 0.12)], 0.07, 0.1));
    appendGeo(g, beam([fa - p.tyreRadius[0] - 0.24, y * (hw - 0.17), z + 0.05], [ra + p.tyreRadius[1] + 0.24, y * (hw - 0.17), z + 0.05], 0.1, 0.09));
    appendGeo(g, beam([ra + p.tyreRadius[1] + 0.2, y * (innerR - 0.06), z + 0.06], [ra + 0.12, y * (innerR - 0.06), z + 0.24], 0.06, 0.08));
    appendGeo(g, beam([ra + 0.12, y * (innerR - 0.06), z + 0.24], [p.rear + 0.2, y * (innerR - 0.06), z + 0.24], 0.06, 0.08));
  }
  appendGeo(g, beam([p.front - 0.3, innerF, Math.min(z + 0.26, (s.noseZ ?? 0.62) - 0.12)], [p.front - 0.3, -innerF, Math.min(z + 0.26, (s.noseZ ?? 0.62) - 0.12)], 0.08, 0.06));
  appendGeo(g, beam([p.rear + 0.2, innerR - 0.04, z + 0.24], [p.rear + 0.2, -innerR + 0.04, z + 0.24], 0.1, 0.06));
  soup.add(g, LOOK.greyPlastic);
  engine(p, s, soup, fine);
  exhaust(p, s, soup, lod);
  // Le radiateur : deux boîtes à eau, le faisceau et ses ailettes, le ventilateur derrière.
  const rx = p.front - 0.24;
  const noseZ = s.noseZ ?? 0.62;
  const tall = Math.min(0.3, noseZ - z - 0.22);
  if (tall > 0.16) {
    const cz = noseZ - 0.06 - tall / 2, wide = 0.56;
    soup.add(roundBox(0.022, wide, tall, 0.004, 1), { color: 0x3a3d40, rough: 0.5, metal: 0.7 }, { m: translation([rx, 0, cz]) });
    for (const y of [1, -1]) soup.add(roundBox(0.045, 0.045, tall + 0.02, 0.012, 1), LOOK.blackPlastic, { m: translation([rx, y * (wide / 2 + 0.02), cz]) });
    if (fine) {
      const rows = Math.floor(tall / 0.018);
      for (let k = 0; k < rows; k++) soup.add(roundBox(0.027, wide, 0.004, 0.001, 1), { color: 0x9a9da0, rough: 0.4, metal: 0.9 }, { m: translation([rx, 0, cz - tall / 2 + 0.009 + 0.018 * k]) });
      const r = Math.min(tall * 0.46, 0.14);
      soup.add(revolve([[r, -0.015], [r, 0.015], [r - 0.008, 0.015], [r - 0.008, -0.015]], 32, { crease: 0.4 }), LOOK.blackPlastic, { m: chain(translation([rx - 0.045, 0, cz]), rotZ(Math.PI / 2)) });
      for (let k = 0; k < 7; k++) soup.add(roundBox(r * 0.95, 0.005, 0.04, 0.002, 1), LOOK.blackPlastic, { m: chain(translation([rx - 0.045, 0, cz]), rotX((2 * Math.PI * k) / 7), rotZ(Math.PI / 2), translation([r * 0.48, 0, 0]), rotX(0.5)) });
    }
  }
  // Le réservoir.
  if (p.placement === 'front') soup.add(roundBox(0.42, 0.72, 0.16, 0.05, 2), LOOK.blackPlastic, { m: translation([ra + 0.52, 0.05, z + 0.1]) });
  return soup;
}

/** L'architecture dessinée, de celle du préréglage : un VR tient sous une seule culasse, un rotatif est une file de carters ronds. */
type Drawn = 'inline' | 'vr' | 'v' | 'boxer' | 'w' | 'rotary';
const DRAWN: Readonly<Record<string, Drawn>> = { inline: 'inline', vr: 'vr', v: 'v', cross_plane: 'v', boxer: 'boxer', w: 'w', rotary: 'rotary' };

function engine(p: CarPhysics, s: PlatformSpec, soup: Soup, fine: boolean): void {
  const n = p.preset.cylinders ?? 4;
  const [fa, ra] = p.axleX;
  const cc = p.preset.displacementCc ?? 1800;
  const bore = 0.085 * Math.cbrt(cc / n / 500);
  const layout = DRAWN[p.preset.layout ?? 'inline'] ?? 'inline';
  // Une seule culasse, au milieu ; les autres en ont deux, de part et d'autre.
  const single = layout === 'inline' || layout === 'vr';
  const transverse = s.engine.transverse && single;
  // En quinconce, les cylindres d'un VR, et ceux de chaque banc d'un W, se logent dans la moitié de la longueur ; un rotor en prend deux.
  const pitch = layout === 'rotary' ? 0.15 : bore * (layout === 'vr' || layout === 'w' ? 0.62 : 1.12);
  const perBank = single || layout === 'rotary' ? n : Math.ceil(n / 2);
  const L = perBank * pitch + 0.08;
  const mid = p.placement !== 'front';
  // Le repère du moteur : x le long du vilebrequin, z vers le haut, l'origine sur l'axe du vilebrequin.
  const crankZ = p.wheelZ[0] + (mid ? 0.03 : 0.06);
  const at: V3 = mid ? [ra + 0.28 + L / 2, 0, crankZ] : transverse ? [fa + 0.06, 0.13, crankZ + 0.03] : [fa - 0.1 - 0.02 * n, 0, crankZ];
  const m: M4 = chain(translation(at), transverse ? rotZ(Math.PI / 2) : rotZ(0));
  const put = (g: Geo, look: Look, local: M4 = translation([0, 0, 0])): void => {
    soup.add(g, look, { m: chain(m, local) });
  };
  const room = s.bonnetZ - at[2] - 0.06;
  const deck = Math.min(0.24, room * 0.62), head = Math.min(0.12, room * 0.3);
  put(roundBox(L, 0.24, 0.16, 0.03, 2), LOOK.alloy, translation([0, 0, 0]));
  put(roundBox(L * 0.86, 0.2, 0.1, 0.03, 2), LOOK.darkAlloy, translation([0, 0, -0.1]));
  if (layout === 'rotary') {
    // Un rotatif n'a ni culasse ni couvercle : des carters ronds enfilés sur l'arbre, la pipe d'un côté, les lumières d'échappement de l'autre.
    put(cylinder([-L / 2, 0, 0.06], [L / 2, 0, 0.06], 0.165, fine ? 40 : 20, 0.012), LOOK.alloy);
    for (let k = 0; k < n; k++) {
      const x = (k - (n - 1) / 2) * pitch;
      put(cylinder([x - 0.036, 0, 0.06], [x + 0.036, 0, 0.06], 0.178, fine ? 40 : 20, 0.008), LOOK.satin);
      if (!fine) continue;
      put(tube([[x, 0.15, 0.1], [x, 0.21, 0.16], [x, 0.17, 0.26]], 0.024, 10), s.engine.intake);
      put(tube([[x, -0.16, 0.04], [x, -0.22, 0.02], [x * 0.5, -0.23, -0.06], [0, -0.2, -0.1]], 0.024, 10), { color: 0x8a7a66, rough: 0.5, metal: 0.9 });
    }
    put(roundBox(L * 0.9, 0.16, 0.08, 0.03, 2), s.engine.cover, translation([0, 0.12, Math.min(0.3, room - 0.06)]));
  }
  const banks = layout === 'rotary' ? [] : single ? [transverse ? -0.2 : 0.12] : layout === 'boxer' ? [Math.PI / 2 - 0.02, -Math.PI / 2 + 0.02] : layout === 'w' ? [0.62, -0.62] : [0.72, -0.72];
  for (const a of banks) {
    const tilt = rotX(a);
    const h = single ? deck : layout === 'boxer' ? 0.2 : deck * 0.95;
    const w = bore * (layout === 'w' || layout === 'vr' ? 2.6 : 1.75);
    put(roundBox(L, w, h, 0.016, 1), LOOK.alloy, chain(tilt, translation([0, 0, 0.04 + h / 2])));
    put(roundBox(L * 1.02, w * 1.08, head, 0.016, 1), LOOK.satin, chain(tilt, translation([0, 0, 0.04 + h + head / 2])));
    put(roundBox(L * 0.98, w * 0.95, 0.055, 0.022, 2), s.engine.cover, chain(tilt, translation([0, 0, 0.04 + h + head + 0.018])));
    if (fine) {
      for (let k = 0; k < perBank; k++) {
        const x = (k - (perBank - 1) / 2) * pitch;
        put(cylinder([x, 0, 0.04 + h + head + 0.03], [x, 0, 0.04 + h + head + 0.062], 0.016, 10, 0.004), LOOK.blackPlastic, tilt);
        // Les tubulures d'échappement, du côté extérieur.
        const out = single || a > 0 ? -1 : 1;
        const q = (u: V3): V3 => u;
        put(tube([q([x, out * w * 0.5, 0.04 + h + head * 0.45]), q([x, out * (w * 0.5 + 0.06), 0.04 + h + head * 0.2]), q([x * 0.7, out * (w * 0.5 + 0.08), h * 0.6]), q([x * 0.25, out * (w * 0.5 + 0.06), 0.02])], 0.017, 8), { color: 0x8a7a66, rough: 0.5, metal: 0.9 }, tilt);
        const inn = -out;
        if (single) put(tube([[x, inn * w * 0.5, 0.04 + h + head * 0.5], [x, inn * (w * 0.5 + 0.08), 0.04 + h + head * 0.7], [x, inn * (w * 0.5 + 0.13), 0.04 + h * 0.75]], 0.02, 8), s.engine.intake, tilt);
      }
      if (single) put(cylinder([-L * 0.45, w * 0.5 + 0.14, 0.04 + h * 0.75], [L * 0.45, w * 0.5 + 0.14, 0.04 + h * 0.75], 0.042, 14, 0.01), s.engine.intake, tilt);
    }
  }
  const flat = layout === 'boxer';
  if (!single && layout !== 'rotary') put(roundBox(L * 0.85, 0.19, 0.1, 0.035, 3), s.engine.intake, translation([0, 0, flat ? 0.2 : Math.min(deck + head * 0.9, room - 0.04)]));
  // À plat, les culasses sont loin de la pipe : ses conduits descendent jusqu'à elles.
  if (flat && fine) for (const y of [1, -1]) for (let k = 0; k < perBank; k++) {
    const x = (k - (perBank - 1) / 2) * pitch;
    put(tube([[x, y * 0.07, 0.2], [x, y * 0.19, 0.21], [x, y * 0.29, 0.07]], 0.02, 8), s.engine.intake);
  }
  // La distribution et l'accessoire, la cloche, la boîte.
  if (layout !== 'rotary') put(roundBox(0.05, flat ? 0.44 : 0.26, flat ? 0.2 : deck + 0.18, 0.02, 1), LOOK.darkAlloy, translation([L / 2 + 0.015, 0, flat ? 0.02 : deck * 0.4]));
  if (fine) {
    put(cylinder([L / 2 + 0.04, 0, 0], [L / 2 + 0.075, 0, 0], 0.07, 24, 0.006), LOOK.darkSteel);
    put(cylinder([L / 2 + 0.04, 0.15, 0.1], [L / 2 + 0.075, 0.15, 0.1], 0.042, 18, 0.006), LOOK.darkSteel);
    put(cylinder([L / 2 - 0.12, 0.17, 0.1], [L / 2 + 0.04, 0.17, 0.1], 0.06, 16, 0.01), LOOK.alloy);
  }
  const b = -L / 2;
  if (transverse) {
    put(tube([[b, 0, 0], [b - 0.1, 0, 0], [b - 0.3, 0, 0], [b - 0.36, 0, 0]], (t) => (t < 0.3 ? 0.17 - 0.1 * t : 0.125 - 0.03 * t), fine ? 22 : 12), LOOK.alloy);
    put(revolve([[0.06, -0.12], [0.11, -0.08], [0.125, 0], [0.11, 0.08], [0.06, 0.12]], fine ? 22 : 12, { crease: 0.8 }), LOOK.alloy, chain(translation([b - 0.1, 0.11, -0.04]), rotZ(Math.PI / 2)));
  } else {
    const back = mid ? -1 : 1;
    put(tube([[b, 0, 0], [b - 0.12, 0, 0.005], [b - 0.2, 0, 0.01], [b - (mid ? 0.36 : 0.6), 0, 0.02]], (t) => 0.165 - 0.1 * Math.min(1, t * 1.3), fine ? 22 : 12), LOOK.alloy);
    if (p.drive !== 'front' && !mid && p.suspension[1] !== 'rigidAxle') {
      const g0: V3 = [at[0] + b - 0.6, 0, at[2] + 0.02];
      soup.add(tube([g0, [ra + 0.2, 0, p.wheelZ[1] + 0.02]], 0.033, 14), LOOK.steel);
    }
    void back;
  }
  void rotY;
}

function exhaust(p: CarPhysics, s: PlatformSpec, soup: Soup, lod: Lod): void {
  const [fa, ra] = p.axleX;
  const z = s.floorZ - 0.05;
  const mid = p.placement !== 'front';
  const steel: Look = { color: 0x8d8880, rough: 0.42, metal: 1, ao: 0.7 };
  const r = Math.max(0.02, p.outlets[0].radius * 0.95);
  for (const [k, o] of p.outlets.entries()) {
    const y = o.at[1], sy = Math.sign(y) || 1;
    const end: V3 = [o.at[0] + 0.1, y, o.at[2]];
    if (mid) {
      soup.add(pipe([[ra + 0.5, sy * 0.28, p.wheelZ[1]], [ra + 0.1, sy * 0.36, p.wheelZ[1] + 0.12], [ra - 0.25, sy * 0.3, p.wheelZ[1] + 0.12], [ra - 0.4, sy * 0.4, o.at[2]], [end[0] + 0.15, y, o.at[2]], end], r, lod), steel);
      if (k === 0) soup.add(roundBox(0.24, 0.78, 0.2, 0.08, 3), LOOK.satin, { m: translation([ra - 0.42, 0, o.at[2] - 0.02]) });
    } else {
      const dual = p.outlets.length > 1;
      const y0 = dual ? sy * 0.07 : 0.06;
      const start: V3 = [fa - 0.2, y0, z + 0.06];
      const rearZ = p.wheelZ[1] + (p.suspension[1] === 'rigidAxle' ? 0.16 : 0.13);
      const muf: V3 = [Math.max(ra - 0.48, p.rear + 0.34), dual ? sy * 0.44 : y * 0.9, Math.max(o.at[2], z + 0.14)];
      soup.add(pipe([start, [fa - 0.55, y0, z], [0, y0, z], [ra + 0.5, y0 * 1.3, z + 0.01], [ra + 0.15, sy * 0.24, rearZ], [ra - 0.15, sy * 0.26, rearZ], [muf[0] + 0.2, muf[1], muf[2]]], r, lod), steel);
      soup.add(transformed(roundBox(0.34, dual ? 0.22 : 0.3, 0.15, 0.06, lod === 0 ? 4 : 2), translation(muf)), LOOK.satin);
      soup.add(pipe([[muf[0] - 0.14, muf[1], muf[2]], [muf[0] - 0.24, y, o.at[2]], [end[0], y, o.at[2]]], r, lod), steel);
      // Le catalyseur et le silencieux central.
      if (k === 0) {
        soup.add(transformed(roundBox(0.26, dual ? 0.3 : 0.13, 0.1, 0.045, lod === 0 ? 4 : 2), translation([fa - 0.7, dual ? 0 : y0, z])), steel);
        soup.add(transformed(roundBox(0.4, dual ? 0.32 : 0.16, 0.11, 0.05, lod === 0 ? 4 : 2), translation([ra + 0.75, dual ? 0 : y0 * 1.2, z + 0.005])), steel);
      }
    }
    tip(o.at, o.radius, s, soup, lod);
  }
}

/** La sortie : un embout, l'intérieur noir ; sa bouche là où la physique la met. */
function tip(at: V3, radius: number, s: PlatformSpec, soup: Soup, lod: Lod): void {
  const n = lod === 0 ? 32 : 16;
  const big = s.tipShape === 'small' ? radius * 1.08 : radius * 1.22;
  const l = s.tipLength ?? (s.tipShape === 'small' ? 0.16 : 0.2);
  // Repère : l'axe y de la révolution devient −x de la voiture.
  const m = chain(translation(at), rotZ(Math.PI / 2));
  soup.add(revolve([[big * 0.92, -l], [big, -l * 0.5], [big, -0.004], [big * 0.985, 0], [big * 0.93, -0.002], [radius * 1.0, -0.02]], n, { crease: 0.6 }), s.tips, { m });
  soup.add(revolve([[radius * 1.0, -0.02], [radius * 0.98, -l * 0.75]], n, { crease: 1 }), { color: 0x14100c, rough: 0.8, metal: 0.4, ao: 0.5 }, { m });
  soup.add(revolve([[radius, -l * 0.75], [0.001, -l * 0.75]], n, { crease: 1 }), LOOK.cavity, { m });
}
