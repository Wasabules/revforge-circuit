// La roue dessinée : pneu sculpté, jante, disque ou tambour, moyeu. Dans son repère : l'axe est y, vers le dehors ; l'origine, le centre.
import { mix } from '../kit/curve.ts';
import { appendGeo, creased, cylinder, earClip, emptyGeo, loft, revolve, type Geo } from '../kit/geo.ts';
import { LOOK, Soup, type Look, type SoupOptions } from '../kit/soup.ts';
import type { V3 } from '../kit/vec.ts';
import { drape, flange, keep, toGeo } from '../body/panel.ts';
import type { Lod } from '../body/kit.ts';
import { tyreProfile } from './tyre.ts';

export type RimStyle = 'cover' | 'doubleSpoke' | 'flow' | 'turbineY' | 'steel' | 'slots' | 'star' | 'moon';

export interface WheelSpec {
  radius: number;
  width: number;
  rim: number;
  style: RimStyle;
  face: Look;
  body: Look;
  lip?: Look;
  bolts: number;
  /** Le déport de la face d'appui (m, vers le dehors), et la concavité de la face. */
  et: number;
  dish: number;
  /** Bande de roulement : sculptures par tour, rainures. */
  tread: 'road' | 'sport' | 'van';
  disc: { radius: number; thickness: number; drilled: boolean; slotted: boolean; vented: boolean; drum?: boolean; hat?: Look };
  centerLock?: boolean;
  cap?: Look;
}

/** Les mesures dont la fusée et l'étrier ont besoin. */
export interface WheelFit {
  /** La face d'appui (y), le plan médian du disque (y). */
  mountY: number;
  discY: number;
}
export const fitOf = (w: WheelSpec): WheelFit => ({ mountY: w.et, discY: w.et - 0.032 - w.disc.thickness / 2 });

const polar = (r: number, a: number, y: number): V3 => [r * Math.sin(a), y, r * Math.cos(a)];

/** Le pneu : flancs lisses, rainures circulaires et pavés d'épaule. */
export function tyreGeo(w: WheelSpec, lod: Lod): Geo {
  const base = tyreProfile(w.radius, w.width, w.rim, lod === 0 ? 9 : 5);
  if (lod >= 1) return revolve(base.map(([r, a]) => [r, a]), lod === 1 ? 44 : lod === 2 ? 24 : 12, { crease: 0.9 });
  // Les rainures : des pas dans le profil de la bande.
  const prof: { r: number; a: number; block: number }[] = [];
  const grooves = w.tread === 'van' ? [-0.28, 0, 0.28] : w.tread === 'sport' ? [-0.42, -0.14, 0.14, 0.42] : [-0.36, 0, 0.36];
  const gw = 0.0045, gd = 0.006;
  const hw = w.width / 2;
  for (let k = 0; k < base.length; k++) {
    const [r, a] = base[k];
    prof.push({ r, a, block: Math.abs(a) > 0.6 * hw && r > w.radius - 0.03 ? 1 : 0 });
  }
  const dense: typeof prof = [];
  for (let k = 0; k < prof.length; k++) {
    dense.push(prof[k]);
    if (k + 1 === prof.length) break;
    const p = prof[k], q = prof[k + 1];
    if (p.r < w.radius - 0.012 && q.r < w.radius - 0.012) continue;
    for (const g of grooves) {
      const at = g * hw;
      if (at > p.a && at <= q.a) {
        const r = mix(p.r, q.r, (at - p.a) / (q.a - p.a));
        dense.push({ r, a: at - gw, block: 0 }, { r: r - gd, a: at - gw * 0.7, block: 0 }, { r: r - gd, a: at + gw * 0.7, block: 0 }, { r, a: at + gw, block: 0 });
      }
    }
  }
  dense.sort((x, y) => x.a - y.a || 0);
  // Au-delà de l'épaule le tri par abscisse casserait le talon : on ne trie que la bande.
  const out: typeof prof = [];
  const left = prof.filter((q) => q.a < 0 && q.r < w.radius - 0.02), right = prof.filter((q) => q.a > 0 && q.r < w.radius - 0.02);
  out.push(...left, ...dense.filter((q) => q.r >= w.radius - 0.02), ...right);
  // Les filets du flanc : deux bourrelets fins et le cordon qui protège la jante.
  for (const list of [out]) for (const side of [-1, 1]) for (const [share, up] of [[0.4, 0.0012], [0.58, 0.0012], [0.84, 0.0026]] as const) {
    const r = w.radius - share * (w.radius - w.rim);
    const i = list.findIndex((q, k) => k + 1 < list.length && Math.sign(q.a) === side && Math.sign(list[k + 1].a) === side && (q.r - r) * (list[k + 1].r - r) <= 0);
    if (i < 0) continue;
    const p = list[i], q = list[i + 1];
    const at = (rr: number): number => p.a + ((q.a - p.a) * (rr - p.r)) / (q.r - p.r || 1);
    const dir = Math.sign(q.r - p.r);
    list.splice(i + 1, 0, { r: r - dir * 0.0022, a: at(r - dir * 0.0022), block: 0 }, { r, a: at(r) + side * up, block: 0 }, { r: r + dir * 0.0022, a: at(r + dir * 0.0022), block: 0 });
  }
  // Les pavés d'épaule : des encoches franches, décalées d'un côté à l'autre.
  const blocks = w.tread === 'van' ? 24 : 28;
  const turns: { a: number; cut: boolean }[] = [];
  if (lod === 0) {
    for (let k = 0; k < blocks; k++) for (const [f, cut] of [[0.01, false], [0.76, false], [0.78, true], [0.99, true]] as const) turns.push({ a: (2 * Math.PI * (k + f)) / blocks, cut });
  } else for (let k = 0; k < 44; k++) turns.push({ a: (2 * Math.PI * k) / 44, cut: false });
  const rings: V3[][] = out.map((q) => turns.map((t, k) => {
    const shift = q.a > 0 ? Math.PI / blocks : 0;
    void k;
    return polar(q.r - (q.block && t.cut ? 0.0055 : 0), t.a + (q.block ? shift : 0), q.a);
  }));
  return loft(rings, { crease: 0.5 });
}

function spoke(stations: { r: number; w: number; y: number; t: number; a: number }[], base: number, bevel = 0.004): { side: Geo; face: Geo } {
  const rings: V3[][] = [], face: V3[][] = [];
  for (const s of stations) {
    const a = base + s.a;
    const at = (u: number, y: number): V3 => {
      const c = polar(s.r, a, y);
      return [c[0] + Math.cos(a) * u, c[1], c[2] - Math.sin(a) * u];
    };
    const b = Math.min(bevel, s.w * 0.4);
    rings.push([at(-s.w * 0.8, s.y - s.t), at(-s.w, s.y - b), at(-s.w + b, s.y), at(s.w - b, s.y), at(s.w, s.y - b), at(s.w * 0.8, s.y - s.t)]);
    face.push([at(-s.w + b, s.y + 0.0006), at(s.w - b, s.y + 0.0006)]);
  }
  return { side: outwardY(loft(rings, { caps: true, crease: 0.5 })), face: faceY(loft(face, { closed: false, crease: 0.8 })) };
}
function outwardY(g: Geo): Geo {
  let vol = 0;
  for (let k = 0; k < g.i.length; k += 3) {
    const [a, b, c] = [g.i[k] * 3, g.i[k + 1] * 3, g.i[k + 2] * 3];
    vol += g.p[a] * (g.p[b + 1] * g.p[c + 2] - g.p[b + 2] * g.p[c + 1]) + g.p[a + 1] * (g.p[b + 2] * g.p[c] - g.p[b] * g.p[c + 2]) + g.p[a + 2] * (g.p[b] * g.p[c + 1] - g.p[b + 1] * g.p[c]);
  }
  return vol < 0 ? flip(g) : g;
}
function faceY(g: Geo): Geo {
  let s = 0;
  for (let k = 1; k < g.n.length; k += 3) s += g.n[k];
  return s < 0 ? flip(g) : g;
}
function flip(g: Geo): Geo {
  const i: number[] = [];
  for (let k = 0; k < g.i.length; k += 3) i.push(g.i[k], g.i[k + 2], g.i[k + 1]);
  return { p: g.p, n: g.n.map((v) => -v), i };
}

/** Un voile percé : une surface de révolution y(r), percée par `hole(r, angle)` < 0, avec ses retours. */
function holed(y: (r: number) => number, r0: number, r1: number, hole: (r: number, a: number) => number, seg: number, rows: number, depth: number): { face: Geo; wall: Geo } {
  const f = (x: number, yy: number, z: number): number => yy - y(Math.hypot(x, z));
  const g = drape(f, seg + 1, rows + 1, (i, j) => {
    const a = (2 * Math.PI * i) / seg, r = mix(r0, r1, j / rows);
    return { o: [r * Math.sin(a), -0.4, r * Math.cos(a)], d: [0, 1, 0], s1: 0.9 };
  });
  const k = keep(g, f, (x, _y, z) => -hole(Math.hypot(x, z), Math.atan2(x, z)));
  const { lip, wall } = flange(k, { depth, round: 0.0015 });
  return { face: appendGeo(appendGeo(emptyGeo(), toGeo(k)), lip), wall };
}

export function buildWheel(soup: Soup, w: WheelSpec, lod: Lod, spin: SoupOptions): void {
  soup.add(tyreGeo(w, lod), LOOK.rubber, spin);
  const hw = w.width * 0.46, rim = w.rim;
  const seg = lod === 0 ? 72 : lod === 1 ? 32 : 16;
  if (lod === 3) {
    soup.add(revolve([[0.001, hw * 0.55], [rim * 0.9, hw * 0.65], [rim + 0.004, hw * 0.9]], 14, { crease: 1, flip: true }), w.face, spin);
    soup.add(revolve([[0.001, -hw * 0.3], [rim, -hw * 0.6]], 12, { crease: 1 }), LOOK.darkSteel, spin);
    return;
  }
  // La jante : les deux bords et le puits (vu de l'intérieur), puis son dos.
  const lip = w.lip ?? w.face;
  const barrel: [number, number][] = [[rim + 0.011, hw - 0.007], [rim + 0.011, hw], [rim + 0.002, hw + 0.001], [rim - 0.008, hw - 0.006], [rim - 0.014, hw - 0.022], [rim - 0.018, hw - 0.04]];
  soup.add(revolve([...barrel].reverse(), seg, { crease: 0.6, flip: true }), lip, spin);
  soup.add(revolve([[rim - 0.014, -hw + 0.018], [rim - 0.03, -hw + 0.05], [rim - 0.034, 0], [rim - 0.018, hw - 0.04]], seg, { crease: 0.7, flip: true }), w.body, spin);
  soup.add(revolve([[rim + 0.011, -hw + 0.006], [rim + 0.011, -hw], [rim - 0.004, -hw], [rim - 0.014, -hw + 0.018]], seg, { crease: 0.6, flip: true }), w.body, spin);
  soup.add(revolve([[rim - 0.004, -hw], [rim + 0.011, -hw], [rim + 0.011, -hw + 0.006]], seg, { crease: 0.6 }), w.body, spin);
  if (lod === 0) soup.add(revolve([[rim - 0.02, -hw + 0.012], [rim - 0.034, -hw + 0.05], [rim - 0.038, hw - 0.04]], 36, { crease: 0.7 }), w.body, spin);
  // Le voile et les rayons. `yc` : la face au moyeu ; `yr` : la face au bord.
  const yc = w.et + 0.028 - w.dish, yr = hw - 0.016;
  const r1 = rim - 0.012;
  const face = (t: number): number => mix(yc, yr, Math.pow(t, 1.4));
  const N = lod === 0 ? 9 : lod === 1 ? 5 : 3;
  const addSpoke = (st: (t: number) => { w: number; a: number; y?: number; t?: number }, r0: number, base: number, two: boolean): void => {
    const list = Array.from({ length: N }, (_, k) => {
      const t = k / (N - 1);
      const s = st(t);
      return { r: mix(r0, r1, t), w: s.w, y: s.y ?? face(t), t: s.t ?? mix(0.03, 0.022, t), a: s.a };
    });
    const g = spoke(list, base);
    soup.add(g.side, two ? w.body : w.face, spin);
    if (two) soup.add(g.face, w.face, spin);
  };
  const hubR = w.centerLock ? 0.062 : 0.074;
  if (w.style === 'doubleSpoke') {
    for (let k = 0; k < 5; k++) for (const s of [1, -1]) {
      addSpoke((t) => ({ w: mix(0.0135, 0.0105, t), a: s * mix(0.14, 0.235, t) }), hubR * 0.75, (2 * Math.PI * k) / 5, true);
    }
  } else if (w.style === 'flow') {
    for (let k = 0; k < 10; k++) addSpoke((t) => ({ w: mix(0.013, 0.0095, t) + 0.004 * (1 - t) ** 3, a: 0.05 * t * t }), hubR * 0.7, (2 * Math.PI * k) / 10, false);
  } else if (w.style === 'turbineY') {
    for (let k = 0; k < 7; k++) {
      const b = (2 * Math.PI * k) / 7;
      addSpoke((t) => ({ w: mix(0.014, 0.0095, t), a: 0.26 * t * t }), hubR * 0.7, b, false);
      addSpoke((t) => ({ w: mix(0.011, 0.008, t), a: mix(0.03, 0.26 + 0.24 * t, t), t: mix(0.028, 0.02, t) }), mix(hubR, r1, 0.32), b + 0.02, false);
    }
  } else if (w.style === 'cover') {
    const n = 8;
    const h = holed((r) => mix(yr + 0.004, hw + 0.002, 1) - 0.02 * ((r / rim) ** 2) + 0.012 * Math.exp(-((r / 0.05) ** 2)), 0.0, rim - 0.002, (r, a) => {
      const t = (((a + 2 * Math.PI) % ((2 * Math.PI) / n)) - Math.PI / n) * r;
      const u = r - rim * 0.7;
      const half = 0.011 + 0.024 * Math.max(0, Math.min(1, (r - rim * 0.52) / (rim * 0.35)));
      return Math.max(Math.abs(u) - rim * 0.17, Math.abs(t + 0.14 * u) - half) ;
    }, lod === 0 ? 112 : lod === 1 ? 56 : 28, lod === 0 ? 14 : lod === 1 ? 9 : 5, 0.012);
    soup.add(h.face, w.face, spin).add(h.wall, w.body, spin);
    soup.add(revolve([[0.001, yc - 0.01], [hubR * 1.4, yc - 0.01], [rim - 0.03, yc - 0.03]], 24, { crease: 1 }), { color: 0x0c0c0d, rough: 0.6, metal: 0.3 }, spin);
  } else if (w.style === 'moon') {
    // Un disque plein, à peine bombé, vissé au bord : l'air n'y trouve rien à brasser.
    soup.add(revolve([[rim - 0.002, hw - 0.012], [rim - 0.006, hw - 0.003], [rim * 0.8, hw + 0.004], [rim * 0.45, hw + 0.009], [0.001, hw + 0.011]], lod === 0 ? 64 : lod === 1 ? 32 : 16, { crease: 0.8 }), w.face, spin);
    if (lod === 0) for (let k = 0; k < 6; k++) {
      const a = (2 * Math.PI * (k + 0.5)) / 6;
      soup.add(cylinder(polar(rim - 0.022, a, hw - 0.004), polar(rim - 0.022, a, hw + 0.0045), 0.008, 10), LOOK.darkSteel, spin);
    }
  } else if (w.style === 'star') {
    // Cinq larges branches d'un seul voile bombé, percé près du bord de cinq ouvertures qui se ferment vers le moyeu.
    const h = holed((r) => mix(yc + 0.004, yr - 0.002, Math.pow(r / r1, 1.8)) + 0.005 * Math.exp(-(((r / r1 - 0.45) / 0.18) ** 2)), 0.0, r1, (r, a) => {
      const t = (((a + 2 * Math.PI) % ((2 * Math.PI) / 5)) - Math.PI / 5) * r;
      // L'ouverture : un triangle arrondi, sa base vers le bord.
      const u = (r / rim - 0.52) / 0.38, round = 0.011;
      const half = rim * (0.05 + 0.24 * Math.max(0, Math.min(1, u)) ** 0.9) - round;
      const d = (Math.abs(u - 0.5) - 0.5) * 0.38 * rim + round, e = Math.abs(t) - half;
      return Math.hypot(Math.max(d, 0), Math.max(e, 0)) + Math.min(Math.max(d, e), 0) - round;
    }, lod === 0 ? 140 : lod === 1 ? 60 : 32, lod === 0 ? 22 : lod === 1 ? 10 : 6, 0.02);
    soup.add(h.face, w.face, spin).add(h.wall, w.face, spin);
  } else {
    const steel = w.style === 'steel';
    const n = steel ? 12 : 14;
    const h = holed((r) => {
      const t = r / r1;
      return steel ? mix(yc + 0.004, yc - 0.012, Math.min(1, Math.abs(t - 0.35) * 3)) + 0.03 * Math.exp(-(((t - 0.68) / 0.14) ** 2)) - 0.012 * Math.max(0, (t - 0.85) / 0.15) : mix(yc + 0.012, yr - 0.008, Math.pow(t, 1.2)) + 0.01 * Math.exp(-(((t - 0.3) / 0.12) ** 2));
    }, 0.0, r1, (r, a) => {
      const t = (((a + 2 * Math.PI) % ((2 * Math.PI) / n)) - Math.PI / n) * r;
      if (steel) return Math.hypot(t, (r - rim * 0.74) * 0.9) - 0.0165;
      const u = r - rim * 0.64;
      return Math.hypot(Math.max(Math.abs(u) - rim * 0.16, 0), t) - mix(0.006, 0.0125, Math.max(0, Math.min(1, u / (rim * 0.3) + 0.5)));
    }, lod === 0 ? 120 : lod === 1 ? 60 : 32, lod === 0 ? 16 : lod === 1 ? 10 : 6, 0.014);
    soup.add(h.face, w.face, spin).add(h.wall, w.body, spin);
  }
  // Le moyeu de la jante, les écrous, le cache.
  const closed = w.style === 'cover' || w.style === 'moon';
  if (!closed) {
    const hy = w.style === 'steel' || w.style === 'slots' ? yc + 0.006 : w.style === 'star' ? yc + 0.005 : yc;
    soup.add(revolve([[hubR, w.et - 0.004], [hubR, hy - 0.004], [hubR - 0.006, hy + 0.001], [0.034, hy + 0.001], [0.032, hy - 0.004]], lod === 0 ? 40 : 20, { crease: 0.5 }), w.face, spin);
    if (w.centerLock) {
      soup.add(revolve([[0.034, hy], [0.034, hy + 0.02], [0.028, hy + 0.026], [0.012, hy + 0.026], [0.01, hy + 0.018], [0.001, hy + 0.018]], 6, { crease: 0.3 }), w.cap ?? LOOK.darkAlloy, spin);
    } else {
      soup.add(revolve([[0.032, hy - 0.004], [0.031, hy + 0.003], [0.024, hy + 0.006], [0.001, hy + 0.0065]], lod === 0 ? 32 : 16, { crease: 0.6 }), w.cap ?? LOOK.piano, spin);
    }
  } else if (w.style === 'cover') {
    soup.add(revolve([[0.03, hw - 0.002], [0.028, hw + 0.006], [0.001, hw + 0.008]], 24, { crease: 0.6 }), w.cap ?? LOOK.darkAlloy, spin);
  }
  if (lod === 0 && !w.centerLock && !closed) {
    for (let k = 0; k < w.bolts; k++) {
      const a = (2 * Math.PI * (k + 0.5)) / w.bolts;
      soup.add(cylinder(polar(0.053, a, yc - 0.006), polar(0.053, a, yc + 0.011), 0.0095, 6), LOOK.darkSteel, spin);
    }
    const a = 0.31;
    soup.add(cylinder(polar(rim - 0.02, a, hw - 0.03), polar(rim - 0.034, a, hw - 0.002), 0.0035, 6), LOOK.blackPlastic, spin);
  }
  // Le frein.
  const { mountY, discY } = fitOf(w);
  const d = w.disc;
  const hat = d.hat ?? LOOK.castIron;
  if (d.drum) {
    soup.add(revolve([[d.radius, mountY - 0.075], [d.radius, mountY - 0.018], [d.radius - 0.014, mountY - 0.006], [0.06, mountY - 0.002], [0.001, mountY - 0.002]], lod === 0 ? 48 : 20, { crease: 0.6 }), LOOK.castIron, spin);
    if (lod === 0) for (const y of [0.028, 0.042, 0.056]) soup.add(revolve([[d.radius + 0.004, mountY - y - 0.003], [d.radius + 0.004, mountY - y + 0.003]], 48, { crease: 1 }), LOOK.castIron, spin);
    return;
  }
  const h = d.thickness / 2, ri = d.radius * 0.6;
  const bs = lod === 0 ? 64 : lod === 1 ? 28 : 14;
  soup.add(revolve([[ri, discY - h], [d.radius, discY - h]], bs, { crease: 1 }), { ...LOOK.iron, glow: 8 }, spin);
  soup.add(revolve([[d.radius, discY + h], [ri, discY + h]], bs, { crease: 1 }), { ...LOOK.iron, glow: 8 }, spin);
  if (d.vented && lod === 0) {
    soup.add(revolve([[d.radius, discY - h], [d.radius, discY - h * 0.45], [d.radius - 0.012, discY - h * 0.45], [d.radius - 0.012, discY + h * 0.45], [d.radius, discY + h * 0.45], [d.radius, discY + h]], bs, { crease: 0.5 }), LOOK.darkSteel, spin);
    const n = 40;
    const vanes = emptyGeo();
    for (let k = 0; k < n; k++) {
      const a = (2 * Math.PI * k) / n;
      const p: V3[] = [polar(d.radius - 0.001, a - 0.012, discY - h * 0.5), polar(d.radius - 0.001, a + 0.012, discY - h * 0.5), polar(d.radius - 0.001, a + 0.012, discY + h * 0.5), polar(d.radius - 0.001, a - 0.012, discY + h * 0.5)];
      appendGeo(vanes, creased(p.flat(), [0, 1, 2, 0, 2, 3], 1));
    }
    soup.add(radialOut(vanes), LOOK.iron, spin);
  } else soup.add(revolve([[d.radius, discY - h], [d.radius, discY + h]], bs, { crease: 1 }), LOOK.iron, spin);
  soup.add(revolve([[ri, discY + h], [ri, discY + h + 0.004], [ri - 0.012, mountY - 0.006], [0.07, mountY - 0.002], [0.001, mountY - 0.002]], lod === 0 ? 40 : 18, { crease: 0.6 }), hat, spin);
  if (lod === 0 && d.drilled) {
    const holes = emptyGeo();
    const ring = 12;
    for (let k = 0; k < 14; k++) for (let j = 0; j < 4; j++) {
      const t = (j + 0.5) / 4;
      const r = mix(ri + 0.012, d.radius - 0.012, t), a = (2 * Math.PI * k) / 14 + 0.22 * t;
      const p: number[] = [...polar(r, a, discY + h + 0.0004)], tri: number[] = [];
      for (let q = 0; q < ring; q++) {
        const b = (2 * Math.PI * q) / ring;
        const c = polar(r, a, discY + h + 0.0004);
        p.push(c[0] + 0.0038 * Math.cos(b), c[1], c[2] + 0.0038 * Math.sin(b));
        tri.push(0, 1 + ((q + 1) % ring), 1 + q);
      }
      appendGeo(holes, faceY(creased(p, tri, 1)));
    }
    soup.add(holes, { color: 0x060606, rough: 0.8, metal: 0 }, spin);
  }
  if (lod === 0 && d.slotted) {
    const slots = emptyGeo();
    for (let k = 0; k < 8; k++) {
      const strip: V3[][] = [];
      for (let j = 0; j <= 6; j++) {
        const t = j / 6, r = mix(ri + 0.01, d.radius - 0.008, t), a = (2 * Math.PI * k) / 8 + 0.35 * t;
        strip.push([polar(r, a - 0.0016 / r, discY + h + 0.0004), polar(r, a + 0.0016 / r, discY + h + 0.0004)]);
      }
      appendGeo(slots, faceY(loft(strip, { closed: false, crease: 1 })));
    }
    soup.add(slots, { color: 0x101010, rough: 0.7, metal: 0.2 }, spin);
  }
}

function radialOut(g: Geo): Geo {
  let s = 0;
  for (let k = 0; k < g.p.length; k += 3) s += g.n[k] * g.p[k] + g.n[k + 2] * g.p[k + 2];
  return s < 0 ? flip(g) : g;
}

/** L'étrier, à cheval sur le disque : un secteur autour de l'angle `at` (rad, depuis le haut vers l'avant), dans le repère de la roue. */
export function caliperGeo(w: WheelSpec, at: number, span: number, lod: Lod, o: { width: number; reach: number }): Geo {
  const { discY } = fitOf(w);
  const R = w.disc.radius, h = w.disc.thickness / 2;
  const n = lod === 0 ? 10 : 5;
  const rings: V3[][] = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, a = at + (t - 0.5) * span;
    // Une section en U renversé autour du bord du disque, arrondie aux bouts.
    const taper = 1 - 0.18 * Math.pow(Math.abs(2 * t - 1), 4);
    const r0 = R - o.reach * taper, r1 = R + 0.014;
    const y1 = discY + h + o.width * taper, y0 = discY - h - o.width * 1.15 * taper;
    const b = 0.006;
    rings.push([
      polar(r0, a, discY + h + 0.004), polar(r0, a, y1 - b), polar(r0 + b, a, y1), polar(r1 - b * 1.6, a, y1), polar(r1, a, y1 - b * 1.6),
      polar(r1, a, y0 + b * 1.6), polar(r1 - b * 1.6, a, y0), polar(r0 + b, a, y0), polar(r0, a, y0 + b), polar(r0, a, discY - h - 0.004), polar(R + 0.004, a, discY - h - 0.004), polar(R + 0.004, a, discY + h + 0.004),
    ]);
  }
  // Les deux bouts, en U : triangulés dans le plan (r, y).
  const body = outwardY(loft(rings, { caps: false, crease: 0.5 }));
  for (const [ring, a] of [[rings[0], at - span / 2], [rings[n], at + span / 2]] as const) {
    const flat = ring.map((q) => [Math.hypot(q[0], q[2]), q[1]] as [number, number]);
    const cap = creased(ring.flat(), earClip(flat), 1);
    const t: V3 = [Math.cos(a), 0, -Math.sin(a)];
    const s = cap.n[0] * t[0] + cap.n[2] * t[2];
    appendGeo(body, (s > 0) === a > at ? cap : flip(cap));
  }
  return body;
}
