// L'habitacle : sièges, planche de bord, volant, panneaux de portes, pavillon, plancher, conducteur. Placé par la tête du conducteur
// (mount.seat) et par la peau de la voiture.
import { constant, mix, type Fn } from '../kit/curve.ts';
import { smin, type Field } from '../kit/field.ts';
import { appendGeo, cylinder, ellipsoid, emptyGeo, loft, prism, revolve, roundBox, transformed, tube, type Geo } from '../kit/geo.ts';
import { GLOW, LOOK, Soup, type Look } from '../kit/soup.ts';
import { add, chain, lerp3, point, rotX, rotY, rotZ, scale, translation, type M4, type V3 } from '../kit/vec.ts';
import type { BodyKit } from '../body/kit.ts';
import { fixWinding } from '../body/details.ts';
import { drape, gradient, keep, offset, split as splitPanel, toGeo } from '../body/panel.ts';
import { sideSheet, topSheet } from '../body/sheets.ts';

export interface CabinSpec {
  seats: 'comfort' | 'sport' | 'bucket' | 'bench';
  rear: 'bench' | 'plus2' | 'none' | 'cargo';
  /** La hanche des places arrière (x), et leur hauteur par rapport à l'avant. */
  rearX?: number;
  rearZ?: number;
  main: Look;
  second: Look;
  headliner: Look;
  accent: Look;
  /** Le pied du pare-brise sur la ligne médiane, et l'arrière de l'habitacle (x). */
  cowlX: number;
  /** La ligne du pied de pare-brise, x selon |y|. */
  cowl: Fn;
  backX: number;
  /** La ligne de ceinture, et l'ouverture des vitres (couteau). */
  belt: Fn;
  dlo: Field;
  floorZ: number;
  dashTop: number;
  dashStyle: 'modern' | 'cockpit' | 'retro' | 'van';
  wheel: 'round' | 'flat' | 'thin';
  wheelRadius: number;
  columnTilt: number;
  wheelCenter: V3;
  /** Où le pavillon commence et finit (x sur la ligne médiane) ; rien : pas de pavillon (toit vitré). */
  roof?: [Fn, Fn];
  driver: { suit: number; helmet: number };
}

/** La place du volant devant la tête du conducteur. */
export const wheelCenterOf = (seat: V3, ahead: number, below: number): V3 => [seat[0] + ahead, seat[1], seat[2] - below];

function seatGeo(kind: CabinSpec['seats'], fine: boolean): { main: Geo; second: Geo; shell: Geo } {
  // Repère : l'origine au point H (la hanche), x avant, y gauche, z haut.
  const main = emptyGeo(), second = emptyGeo(), shell = emptyGeo();
  const bolster = kind === 'bucket' ? 0.085 : kind === 'sport' ? 0.06 : 0.03;
  const n = fine ? 12 : 6;
  const cross = (w: number, t: number, b: number): [number, number][] => {
    const q: [number, number][] = [];
    for (let k = 0; k <= n; k++) {
      const u = -1 + (2 * k) / n;
      q.push([u * w, b * Math.pow(Math.abs(u), 2.6)]);
    }
    for (let k = n; k >= 0; k--) {
      const u = -1 + (2 * k) / n;
      q.push([u * w * 0.97, -t + (b + t) * 0.35 * Math.pow(Math.abs(u), 4)]);
    }
    return q;
  };
  // L'assise : de l'avant à l'arrière.
  const seatRings: V3[][] = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8;
    const x = mix(0.36, -0.12, t), z = mix(-0.055, -0.1, t) - 0.035 * Math.pow(1 - t, 6);
    const w = mix(0.235, 0.25, t) * (1 - 0.15 * Math.pow(1 - t, 8));
    seatRings.push(cross(w, 0.1 * (1 - 0.5 * Math.pow(1 - t, 5)), bolster * (0.35 + 0.65 * t)).map(([u, v]) => [x, u, z + v] as V3));
  }
  appendGeo(main, fixWinding(loft(seatRings, { caps: true, crease: 1 })));
  // Le dossier, incliné.
  const lean = kind === 'bucket' ? 0.42 : kind === 'sport' ? 0.38 : 0.33;
  const height = 0.6;
  const backRings: V3[][] = [];
  for (let k = 0; k <= 12; k++) {
    const t = k / 12;
    const h = -0.08 + (height + 0.08) * t;
    const w = (0.225 + 0.03 * Math.sin(Math.PI * Math.min(t * 1.3, 1)) - 0.07 * Math.pow(t, 3)) * (1 - 0.35 * Math.pow(Math.max(t - 0.85, 0) / 0.15, 3));
    const b = bolster * (0.5 + 0.5 * Math.sin(Math.PI * t)) * (kind === 'comfort' ? 0.8 : 1);
    const c = Math.cos(lean), s = Math.sin(lean);
    const bow = 0.025 * Math.sin(Math.PI * t);
    backRings.push(cross(w, 0.085 - 0.03 * t, b).map(([u, v]) => {
      const f = v + bow;
      return [-0.13 - h * s + f * c, u, h * c + f * s] as V3;
    }));
  }
  appendGeo(main, fixWinding(loft(backRings, { caps: true, crease: 1 })));
  // L'appuie-tête.
  const top: V3 = [-0.13 - (height + 0.1) * Math.sin(lean) + 0.02, 0, (height + 0.1) * Math.cos(lean)];
  if (kind === 'bucket') {
    appendGeo(main, transformed(roundBox(0.07, 0.24, 0.2, 0.034, fine ? 3 : 1), chain(translation([top[0] + 0.0, 0, top[2] - 0.03]), rotY(-lean))));
  } else {
    appendGeo(main, transformed(roundBox(0.09, 0.25, 0.14, 0.04, fine ? 3 : 1), chain(translation(top), rotY(-lean * 0.7))));
    if (fine) for (const y of [0.06, -0.06]) appendGeo(shell, cylinder([top[0] - 0.005, y, top[2] - 0.06], [top[0] + 0.03, y, top[2] - 0.13], 0.006, 6));
  }
  // Un empiècement central.
  const strip: V3[][] = backRings.slice(1, 11).map((r) => {
    const a = r[Math.round(n * 0.28)], b = r[Math.round(n * 0.72)];
    return [[a[0] + 0.004, a[1], a[2] + 0.002], [(a[0] + b[0]) / 2 + 0.0035, 0, (a[2] + b[2]) / 2 + 0.002], [b[0] + 0.004, b[1], b[2] + 0.002]] as V3[];
  });
  appendGeo(second, towardX(loft(strip, { closed: false, crease: 1 })));
  appendGeo(shell, transformed(roundBox(0.46, 0.44, 0.07, 0.02, 1), translation([0.1, 0, -0.2])));
  return { main, second, shell };
}
function towardX(g: Geo): Geo {
  let s = 0;
  for (let k = 0; k < g.n.length; k += 3) s += g.n[k];
  if (s >= 0) return g;
  const i: number[] = [];
  for (let k = 0; k < g.i.length; k += 3) i.push(g.i[k], g.i[k + 2], g.i[k + 1]);
  return { p: g.p, n: g.n.map((v) => -v), i };
}

export function buildCabin(kit: BodyKit, c: CabinSpec, rigSoup: Soup, wheelBone: number, driverBone: number, columnFrame: M4): void {
  const { physics: p, lod } = kit;
  const soup = kit.out.cabin;
  const fine = lod === 0;
  const seat = p.seat;
  const coarse = { ...kit.lines, step: lod === 0 ? 0.07 : lod === 1 ? 0.14 : 0.24 };
  // ── La coque intérieure : panneaux de portes et montants ──
  if (lod <= 2) {
    const side = sideSheet(kit.F, coarse);
    // Ni dans les passages de roue : ils ont leur doublure.
    const within: Field = (x, _y, z) => Math.max(x - (c.cowlX + 0.05), c.backX - x, 0.075 - kit.archDist[0](x, z), 0.075 - kit.archDist[1](x, z));
    const clearOfWheels: Field = (x, _y, z) => Math.max(0.05 - kit.archDist[0](x, z), 0.05 - kit.archDist[1](x, z));
    let inner = keep(keep(side, kit.F, within), kit.F, (_x, _y, z) => c.floorZ - z);
    inner = keep(inner, kit.F, (x, y, z) => 0.012 - c.dlo(x, y, z));
    const low = keep(inner, kit.F, (x, _y, z) => z - c.belt(x) - 0.01), high = keep(inner, kit.F, (x, _y, z) => c.belt(x) + 0.01 - z);
    // Les épaules (la tôle presque à plat, hors de l'habitacle) n'ont pas de garniture.
    const n: number[] = [0, 0, 0];
    const flat: Field = (x, y, z) => {
      gradient(kit.F, x, y, z, n, 0);
      return n[2] - 0.36;
    };
    soup.addBoth(toGeo(offset(keep(low, kit.F, flat), -0.07, true)), c.main);
    soup.addBoth(toGeo(offset(keep(high, kit.F, flat), -0.036, true)), c.headliner);
    if (c.roof && lod <= 1) {
      const roof = topSheet(kit.F, (x) => kit.lines.edge(x) + 0.01, c.roof[0], c.roof[1], 0.12);
      soup.addBoth(toGeo(offset(roof, -0.03, true)), c.headliner);
    }
    // Derrière les jours de portes : une peau noire, pour que rien ne se voie au travers.
    if (lod <= 1) {
      const back = keep(keep(side, kit.F, clearOfWheels), kit.F, (x, y, z) => -0.004 - c.dlo(x, y, z));
      kit.out.trim.addBoth(toGeo(offset(back, -0.032)), LOOK.cavity);
    }
  }
  // ── Le plancher, le tablier, le fond ──
  const half = (x: number): number => Math.max(0.3, kit.onSide(x, c.floorZ + 0.15).p[1] - 0.06);
  const slabAt = (x0: number, x1: number, z0: number, z1: number, look: Look): void => {
    const n = 8;
    const rings: V3[][] = [];
    for (let k = 0; k <= n; k++) {
      const x = mix(x0, x1, k / n), z = mix(z0, z1, k / n);
      // La moins large des sections, en bas comme à sa hauteur.
      const h = Math.max(0.2, Math.min(half(x), kit.onSide(x, z).p[1] - 0.1, p.width / 2 - 0.12));
      rings.push([[x, h, z], [x, -h, z]]);
    }
    soup.add(upward(loft(rings, { closed: false, crease: 1 })), look);
  };
  slabAt(c.cowlX - 0.1, c.backX + 0.02, c.floorZ, c.floorZ, { ...LOOK.fabric, color: 0x161719 });
  // Le tablier, sous le pied du pare-brise.
  if (lod <= 1) {
    const top = c.dashTop - 0.08, w = Math.min(half(c.cowlX - 0.1), kit.onSide(c.cowlX - 0.1, top).p[1] - 0.12);
    soup.add(roundBox(0.02, 2 * w, top - c.floorZ, 0.008, 1), LOOK.cavity, { m: translation([c.cowlX - 0.1, 0, (top + c.floorZ) / 2]) });
  }
  // ── Les sièges ──
  if (lod <= 2) {
    const s = seatGeo(c.seats, fine);
    const hip: V3 = [seat[0] + 0.165, seat[1], seat[2] - 0.6];
    for (const y of [hip[1], -hip[1]]) {
      const m = translation([hip[0], y, Math.max(hip[2], c.floorZ + 0.19)]);
      soup.add(s.main, c.main, { m });
      if (lod <= 1) soup.add(s.second, c.second, { m }).add(s.shell, LOOK.blackPlastic, { m });
    }
    const rearX = c.rearX ?? hip[0] - 0.82;
    if (c.rear === 'bench' || c.rear === 'plus2') {
      const z = Math.max(hip[2], c.floorZ + 0.19) + (c.rearZ ?? 0.03);
      const plus2 = c.rear === 'plus2';
      const x = rearX;
      const g = seatGeo('comfort', false);
      for (const y of plus2 ? [0.33, -0.33] : [0.36, 0, -0.36]) {
        const m = chain(translation([x, y, z]), scaleM(plus2 ? 0.85 : 0.95, plus2 ? 1.05 : 0.8, plus2 ? 0.78 : 0.92));
        soup.add(g.main, c.main, { m });
      }
      // La tablette.
      const shelfZ = c.belt(x - 0.4) - 0.04;
      slabAt(x - 0.28, c.backX - 0.1, shelfZ, shelfZ + 0.01, c.main);
    }
    if (c.rear === 'cargo') {
      // La cloison du fourgon.
      const x = hip[0] - 0.62;
      // Elle épouse la section de la caisse.
      const pts: [number, number][] = [];
      for (let k = 0; k <= 12; k++) {
        const z = mix(c.floorZ, p.height - 0.14, k / 12);
        pts.push([kit.onSide(x, z).p[1] - 0.09, z]);
      }
      const outline = [...pts, ...pts.map(([y, z]) => [-y, z] as [number, number]).reverse()];
      soup.add(prism(outline, 0.03, 0), { color: 0x6b6f74, rough: 0.6, metal: 0.1 }, { m: Float64Array.of(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, x, 0, 0, 1) });
    }
    if (c.rear === 'none') {
      const x = hip[0] - 0.42;
      soup.add(roundBox(0.05, 1.2, Math.max(0.3, c.belt(x) - c.floorZ), 0.02, 1), c.main, { m: translation([x, 0, (c.belt(x) + c.floorZ) / 2]) });
    }
  }
  // ── La planche de bord ──
  if (lod <= 2) dash(kit, c, soup, fine);
  // ── Le volant, sur son os ──
  if (lod <= 1) steeringWheel(c, rigSoup, wheelBone, columnFrame, fine);
  // ── Le conducteur ──
  if (lod <= 2) driver(kit, c, rigSoup, wheelBone, driverBone, columnFrame);
}

const scaleM = (x: number, y: number, z: number): M4 => Float64Array.of(x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1);
function upward(g: Geo): Geo {
  let s = 0;
  for (let k = 2; k < g.n.length; k += 3) s += g.n[k];
  if (s >= 0) return g;
  const i: number[] = [];
  for (let k = 0; k < g.i.length; k += 3) i.push(g.i[k], g.i[k + 2], g.i[k + 1]);
  return { p: g.p, n: g.n.map((v) => -v), i };
}

function dash(kit: BodyKit, c: CabinSpec, soup: Soup, fine: boolean): void {
  const wc = c.wheelCenter;
  const rear = wc[0] + 0.17;
  const top = c.dashTop;
  const n = fine ? 28 : 10;
  const rings: V3[][] = [];
  const halfW = (x: number, z: number): number => Math.max(0.4, kit.onSide(Math.min(x, c.cowlX - 0.05), z).p[1] - 0.075);
  const W = Math.min(halfW(rear + 0.1, top - 0.1), kit.physics.width / 2 - 0.1);
  for (let k = 0; k <= n; k++) {
    const y = -W + (2 * W * k) / n;
    const q = y / W;
    // La casquette d'instruments devant le conducteur.
    const hood = Math.exp(-(((y - wc[1]) / 0.17) ** 4));
    const cock = c.dashStyle === 'cockpit' ? 0.06 * Math.max(0, 1 - Math.abs(y) / 0.2) : 0;
    const front = Math.max(c.cowl(Math.abs(y)) - 0.06, rear + 0.1);
    const z = top - 0.012 * q * q + (c.dashStyle === 'retro' ? 0.02 : 0.045) * hood;
    const r = Math.min(rear - 0.04 * hood + 0.05 * q * q - cock, front - 0.08);
    const bottom = c.floorZ + (Math.abs(y) < 0.16 ? 0.12 : 0.34);
    rings.push([
      [front, y, top - 0.06], [mix(front, r, 0.5), y, top - 0.008], [r + 0.07, y, z], [r + 0.015, y, z - 0.012], [r, y, z - 0.035],
      [r + 0.035, y, z - 0.06], [r + 0.03, y, top - 0.16], [r - 0.01, y, top - 0.2], [r + 0.02, y, top - 0.27], [r + 0.14, y, bottom], [front, y, bottom],
    ]);
  }
  soup.add(fixWinding(loft(rings, { caps: true, crease: 0.6 })), c.second);
  // De la planche au pied du pare-brise : sans ce fond, le conducteur verrait le moteur et la route sous le capot.
  const sill = rings.map((r): V3[] => {
    const x = c.cowl(Math.abs(r[0][1])) - 0.008;
    return [r[1], r[0], [x, r[0][1], kit.onTop(x, r[0][1]).p[2] - 0.016]];
  });
  soup.addBoth(loft(sill, { closed: false, crease: 1 }), LOOK.cavity);
  // Les instruments et l'écran.
  const face: V3 = [rear + 0.0, wc[1], top - 0.045];
  if (c.dashStyle === 'retro') {
    for (const y of [-0.075, 0.075, 0]) soup.add(cylinder(add(face, [0.02, y, -0.035]), add(face, [0.0, y, -0.035]), y === 0 ? 0.028 : 0.05, 24), { color: 0xd9903a, rough: 0.3, metal: 0, glow: GLOW.dash });
    soup.add(roundBox(0.02, 0.28, 0.09, 0.006, 1), LOOK.blackPlastic, { m: translation([rear + 0.02, 0, top - 0.11]) });
  } else {
    soup.add(roundBox(0.012, 0.26, 0.1, 0.005, 1), { color: 0x6fc7ff, rough: 0.1, metal: 0, glow: GLOW.dash }, { m: chain(translation(add(face, [0.02, 0, -0.04])), rotY(-0.35)) });
    soup.add(roundBox(0.02, c.dashStyle === 'van' ? 0.22 : 0.27, 0.15, 0.008, 1), LOOK.piano, { m: chain(translation([rear - 0.01, 0, top - (c.dashStyle === 'cockpit' ? 0.1 : 0.02)]), rotY(-0.25)) });
  }
  if (fine) {
    // Les aérateurs.
    for (const y of [W - 0.12, 0.2, -0.2, -W + 0.12]) soup.add(roundBox(0.02, 0.13, 0.05, 0.012, 2), LOOK.piano, { m: translation([rear + 0.02 + 0.05 * (y / W) ** 2, y, top - 0.1]) });
  }
  // La console.
  const hipX = kit.physics.seat[0] + 0.23;
  const cz = c.floorZ + (c.dashStyle === 'cockpit' ? 0.34 : c.dashStyle === 'van' ? 0.1 : 0.24);
  const cons: V3[][] = [];
  for (let k = 0; k <= 6; k++) {
    const t = k / 6;
    const x = mix(rear + 0.06, hipX - 0.28, t), z = mix(Math.min(top - 0.16, cz + 0.16), cz, Math.min(1, t * 2));
    cons.push([[x, 0.1, c.floorZ], [x, 0.095, z - 0.03], [x, 0.07, z], [x, -0.07, z], [x, -0.095, z - 0.03], [x, -0.1, c.floorZ]]);
  }
  soup.add(fixWinding(loft(cons, { caps: true, crease: 0.6 })), c.second);
  if (c.dashStyle !== 'cockpit') {
    const g0: V3 = [hipX + 0.28, 0, cz + (c.dashStyle === 'van' ? 0.3 : 0.0)], g1: V3 = add(g0, [-0.02, 0, 0.13]);
    soup.add(tube([g0, lerp3(g0, g1, 0.6)], (t) => 0.035 - 0.02 * t, 10), LOOK.leather).add(cylinder(lerp3(g0, g1, 0.4), g1, 0.007, 8), LOOK.satin);
    soup.add(ellipsoid(0.022, 0.022, 0.028, 12, 8), c.accent, { m: translation(g1) });
  }
  // Les pédales.
  if (fine) for (const [y, w] of [[-0.12, 0.05], [0, 0.07], [0.12, 0.06]] as const) soup.add(roundBox(0.01, w, 0.08, 0.004, 1), LOOK.steel, { m: chain(translation([wc[0] + 0.36, wc[1] + y, c.floorZ + 0.14]), rotY(0.5)) });
}

function steeringWheel(c: CabinSpec, soup: Soup, bone: number, m: M4, fine: boolean): void {
  const r = c.wheelRadius;
  const thick = c.wheel === 'thin' ? 0.0115 : 0.0155;
  const N = fine ? 48 : 24;
  const path: V3[] = [];
  for (let k = 0; k < N; k++) {
    const a = (2 * Math.PI * k) / N;
    let x = r * Math.cos(a);
    const y = r * Math.sin(a);
    if (c.wheel === 'flat') x = Math.max(x, -r * 0.78);
    path.push([x, y, 0]);
  }
  const o = { m, bone };
  soup.add(tube(path, thick, fine ? 10 : 6, { closed: true }), c.wheel === 'thin' ? LOOK.leather : { color: 0x121212, rough: 0.7, metal: 0 }, o);
  // Le repère du haut, les branches, le moyeu.
  if (fine && c.wheel !== 'thin') soup.add(tube([-0.06, 0, 0.06].map((a) => [r * Math.cos(a), r * Math.sin(a), 0] as V3), thick * 1.06, 10), c.accent, o);
  const spokes = c.wheel === 'thin' ? [0, Math.PI] : [Math.PI / 2, -Math.PI / 2, Math.PI];
  for (const a0 of c.wheel === 'thin' ? [Math.PI * 0.72, -Math.PI * 0.72, 0.0 + Math.PI / 3, -Math.PI / 3] : spokes) {
    const e: V3 = [r * 0.98 * Math.cos(a0) * (c.wheel === 'flat' && Math.abs(a0) > 3 ? 0.78 : 1), r * 0.98 * Math.sin(a0), 0];
    soup.add(transformed(roundBox(Math.hypot(e[0], e[1]), c.wheel === 'thin' ? 0.018 : 0.034, 0.012, 0.004, 1), chain(translation(scale(e, 0.5)), rotZ(Math.atan2(e[1], e[0])))), c.wheel === 'thin' ? LOOK.satin : LOOK.blackPlastic, o);
  }
  soup.add(revolve([[0.001, -0.06], [0.045, -0.055], [0.075, -0.01], [0.078, 0.006], [0.06, 0.017], [0.001, 0.02]], fine ? 24 : 12, { crease: 0.7 }), c.wheel === 'thin' ? LOOK.leather : LOOK.blackPlastic, { m: chain(m, rotX(Math.PI / 2)), bone });
}

/** Le conducteur : casque, buste, bras jusqu'au volant (les mains suivent le volant), jambes. */
function driver(kit: BodyKit, c: CabinSpec, soup: Soup, wheelBone: number, bone: number, column: M4): void {
  const seat = kit.physics.seat;
  const fine = kit.lod === 0;
  const suit: Look = { color: c.driver.suit, rough: 0.85, metal: 0, ao: 0.9 };
  const dark: Look = { color: 0x17181b, rough: 0.8, metal: 0, ao: 0.9 };
  const head: V3 = [seat[0], seat[1], seat[2] - 0.01];
  // Le casque : coque, visière, spoiler de menton.
  // Une coque et sa mentonnière, d'une seule pièce.
  const ball: Field = (x, y, z) => smin((Math.hypot(x / 0.136, y / 0.12, z / 0.132) - 1) * 0.13, (Math.hypot((x - 0.052) / 0.098, y / 0.094, (z + 0.082) / 0.07) - 1) * 0.085, 0.05);
  const nu = fine ? 37 : 13, nv = fine ? 21 : 9;
  const skin = drape(ball, nu, nv, (i, j) => {
    const a = -Math.PI + (2 * Math.PI * i) / (nu - 1), b = -1.5 + (3 * j) / (nv - 1);
    return { o: [0, 0, 0], d: [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)], s1: 0.3 };
  });
  const [visor, shell] = splitPanel(skin, ball, (x, y, z) => Math.max(Math.abs(z - 0.012) - 0.043 + 0.8 * y * y, 0.02 - x), 0.0008);
  soup.add(toGeo(shell), { color: c.driver.helmet, rough: 0.18, metal: 0 }, { m: translation(head), bone });
  soup.add(toGeo(visor), { color: 0x030405, rough: 0.06, metal: 0.3 }, { m: translation(head), bone });
  const hip: V3 = [seat[0] + 0.21, seat[1], Math.max(seat[2] - 0.6, c.floorZ + 0.19) + 0.02];
  const neck: V3 = add(head, [-0.03, 0, -0.14]);
  // Le buste.
  const torso: V3[][] = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8;
    const o = lerp3(hip, neck, t);
    const w = [0.165, 0.17, 0.165, 0.17, 0.185, 0.2, 0.2, 0.13, 0.065][k], d = [0.12, 0.125, 0.12, 0.125, 0.13, 0.13, 0.115, 0.085, 0.06][k];
    const ring: V3[] = [];
    for (let j = 0; j < 12; j++) {
      const a = (2 * Math.PI * j) / 12;
      ring.push([o[0] + d * Math.cos(a), o[1] + w * Math.sin(a), o[2]]);
    }
    torso.push(ring);
  }
  soup.add(fixWinding(loft(torso, { caps: true, crease: 2 })), suit, { bone });
  // Les jambes.
  for (const s of [1, -1]) {
    const knee: V3 = [c.wheelCenter[0] + 0.02, seat[1] + s * 0.17, Math.min(c.wheelCenter[2] - 0.16, hip[2] + 0.16)];
    const foot: V3 = [c.wheelCenter[0] + 0.34, seat[1] + s * 0.09, c.floorZ + 0.09];
    soup.add(tube([add(hip, [0, s * 0.08, 0]), lerp3(add(hip, [0, s * 0.09, 0]), knee, 0.5), knee, lerp3(knee, foot, 0.5), foot], (t) => 0.085 - 0.035 * t, fine ? 10 : 6, { crease: 2 }), suit, { bone });
    soup.add(ellipsoid(0.11, 0.045, 0.045, 10, 6), dark, { m: translation(add(foot, [0.04, 0, -0.02])), bone });
  }
  // Les bras : de l'épaule au volant ; l'avant-bras suit la main, qui suit le volant.
  for (const s of [1, -1]) {
    const shoulder = add(lerp3(hip, neck, 0.78), [0.01, s * 0.2, 0]);
    const hand = point(column, [0.02, (column[5] * s > 0 ? 1 : -1) * c.wheelRadius, 0.005]);
    const elbow: V3 = add(lerp3(shoulder, hand, 0.48), [-0.02, s * 0.05, -0.12]);
    const path = [shoulder, lerp3(shoulder, elbow, 0.6), elbow, lerp3(elbow, hand, 0.5), hand];
    soup.add(tube(path, (t) => 0.06 - 0.026 * t, fine ? 10 : 6, { crease: 2 }), suit, { bone, bone2: wheelBone, weight: (q) => {
      const d = Math.hypot(q[0] - hand[0], q[1] - hand[1], q[2] - hand[2]);
      const l = Math.hypot(shoulder[0] - hand[0], shoulder[1] - hand[1], shoulder[2] - hand[2]);
      const t = Math.max(0, Math.min(1, 1 - d / l));
      return t * t;
    } });
    soup.add(ellipsoid(0.045, 0.035, 0.05, 10, 8), dark, { m: translation(hand), bone: wheelBone });
  }
}

export { constant };
