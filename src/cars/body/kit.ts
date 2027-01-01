// L'atelier de tôlerie : les nappes d'une carrosserie, les découpes, les retours de tôle, et les soupes où tout finit.
import type { Fn } from '../kit/curve.ts';
import { clamp } from '../kit/curve.ts';
import type { Field } from '../kit/field.ts';
import { appendGeo, creased, emptyGeo, mirrored, tube, type Geo } from '../kit/geo.ts';
import { GLOW, LOOK, Soup, type Look } from '../kit/soup.ts';
import type { CarPhysics } from '../physics.ts';
import type { V3 } from '../kit/vec.ts';
import { archDistance, archOf, type Arch } from './arch.ts';
import { borders, flange, gradient, hit, keep, mirrorPanel, offset, refine, slab, split, toGeo, type Panel } from './panel.ts';
import { buildField, type ShapeSpec } from './shape.ts';
import { corner, endSheet, sideSheet, topAt, topSheet, type SheetLines } from './sheets.ts';

/** Le niveau de détail : 0 de près, 3 au loin. */
export type Lod = 0 | 1 | 2 | 3;
export const STEPS: readonly number[] = [0.03, 0.075, 0.15, 0.3];

/** Les soupes d'une carrosserie, une par matériau et par groupe qui bouge ensemble. */
export interface BodySoups {
  paint: Soup;
  /** La seconde teinte (toit contrastant, capot noir…). */
  accent: Soup;
  /** Ce qui n'est pas peint et tient à la coque : joints, plastiques, optiques, calandre, passages de roue. */
  trim: Soup;
  glass: Soup;
  /** Les glaces d'optiques. */
  lens: Soup;
  cabin: Soup;
}

export interface Spot {
  p: V3;
  n: V3;
}

export interface LampOptions {
  /** Profondeur de la poche (m). */
  depth: number;
  /** Ce qui remplit la poche, posé sur la peau décalée vers l'intérieur. */
  bezel: Look;
  lens: 'clear' | 'red' | 'smoke';
}

export const GLASS_LOOK: Look = { color: 0x0b0f10, rough: 0.03, metal: 0 };
export const PRIVACY_LOOK: Look = { color: 0x050607, rough: 0.04, metal: 0, ao: 0.4 };

export class BodyKit {
  readonly F: Field;
  readonly lines: SheetLines;
  readonly arches: [Arch, Arch];
  readonly archDist: [(x: number, z: number) => number, (x: number, z: number) => number];
  /** La hauteur du bord du dessus (montant, bord de toit, bord de capot), selon x. */
  readonly edgeZ: Fn;
  readonly out: BodySoups = { paint: new Soup(), accent: new Soup(), trim: new Soup(), glass: new Soup(), lens: new Soup(), cabin: new Soup() };
  readonly fine: boolean;

  constructor(
    readonly physics: CarPhysics,
    readonly shape: ShapeSpec,
    lines: Omit<SheetLines, 'step' | 'frontCorner' | 'rearCorner'>,
    readonly lod: Lod,
    /** Une grande carrosserie plate se contente d'un pas plus large. */
    stepScale = 1,
    /** Le jeu de plus au-dessus des roues avant et arrière (m). */
    archRoom: readonly [number, number] = [0, 0],
  ) {
    // L'aile couvre le pneu : sa tôle reste dehors du flanc, d'un peu plus que le retour.
    for (const f of shape.lower.flares ?? []) f.target = physics.width / 2 - 0.0015;
    this.F = buildField(shape);
    const step = STEPS[lod] * (lod <= 1 ? stepScale : 1);
    // De loin, les rangées n'ont plus à suivre les arêtes : les normales suffisent.
    const thin = (r: Fn[]): Fn[] => (lod <= 0 ? r : lod === 1 ? r.filter((_, k) => k % 2 === 0) : lod === 2 ? r.filter((_, k) => k % 4 === 0) : []);
    const inset = lines.cornerInset ?? 0;
    this.lines = {
      ...lines, rows: thin(lines.rows), frontRows: thin(lines.frontRows), rearRows: thin(lines.rearRows), step,
      frontCorner: corner(lines.edge, lines.frontEdge, physics.axleX[0] + 0.5) - inset, rearCorner: corner(lines.edge, lines.rearEdge, physics.axleX[1] - 0.2) + inset,
    };
    this.arches = [archOf(physics, 0, archRoom[0]), archOf(physics, 1, archRoom[1])];
    this.archDist = [archDistance(this.arches[0]), archDistance(this.arches[1])];
    this.fine = lod <= 1;
    // Le bord, tabulé une fois.
    const N = lod <= 1 ? 560 : 200, x0 = physics.rear, x1 = physics.front;
    const table: number[] = [];
    for (let k = 0; k <= N; k++) {
      const x = x0 + ((x1 - x0) * k) / N;
      const inside = x > this.lines.rearCorner - 0.4 && x < this.lines.frontCorner + 0.4;
      table.push(inside ? topAt(this.F, x, lines.edge(x)) : NaN);
    }
    for (let k = 0; k <= N; k++) if (Number.isNaN(table[k]) || table[k] < 0.4) table[k] = NaN;
    const first = table.findIndex((v) => !Number.isNaN(v)), last = table.length - 1 - [...table].reverse().findIndex((v) => !Number.isNaN(v));
    this.edgeZ = (x) => {
      const s = clamp(((x - x0) / (x1 - x0)) * N, first, last - 1e-6);
      const i = Math.floor(s);
      const a = table[i], b = table[Math.min(i + 1, last)];
      return a + (b - a) * (s - i);
    };
  }

  side(): Panel {
    return this.cutArches(sideSheet(this.F, this.lines));
  }
  nose(): Panel {
    return this.cutArches(endSheet(this.F, this.lines, 1));
  }
  tail(): Panel {
    return this.cutArches(endSheet(this.F, this.lines, -1));
  }
  top(front: Fn, rear: Fn, inset = 0, inside?: number): Panel {
    return topSheet(this.F, this.lines.edge, front, rear, this.lines.step, { inset: this.lod >= 2 ? 0 : inset + (inset > 0.0018 ? 0.0008 : 0), inside });
  }
  cutArches(g: Panel): Panel {
    let r = g;
    for (const d of this.archDist) r = keep(r, this.F, (x, _y, z) => -d(x, z));
    return r;
  }
  split(g: Panel, knife: Field, gap = 0): [Panel, Panel] {
    // Les découpes fines n'ont plus de sens de loin : le jour se ferme.
    return split(g, this.F, knife, this.lod >= 2 ? 0 : gap > 0.0018 ? gap + 0.0012 : gap);
  }
  /** Resserre le maillage le long de ces découpes, pour que leurs coins restent nets. */
  refine(g: Panel, ...knives: Field[]): Panel {
    // De loin aussi : une découpe plus petite qu'une maille, sans aucun point dedans, passerait inaperçue, et la voiture perdrait ses feux.
    const size = [0.009, 0.02, 0.05, 0.08][this.lod], reach = size * 1.3;
    return refine(g, this.F, (x, y, z) => knives.some((k) => Math.abs(k(x, y, z)) < reach), size);
  }
  keep(g: Panel, knife: Field): Panel {
    return keep(g, this.F, knife);
  }

  /** Une tôle peinte des deux côtés de la voiture (`half` : la moitié gauche d'un panneau central compte aussi pour deux). */
  paint(g: Panel, o: { accent?: boolean; depth?: number; round?: number } = {}): void {
    const into = o.accent ? this.out.accent : this.out.paint;
    const base: Look = { color: 0xffffff, rough: 0.4, metal: 0 };
    into.add(toGeo(g), base).add(toGeo(mirrorPanel(g)), base);
    if (this.lod <= 1) {
      const { lip, wall } = flange(g, { depth: o.depth ?? 0.009, round: this.lod === 0 ? (o.round ?? 0.0014) : 0, where: (x, y, z) => y > 0.004 && !this.nearArch(x, z) });
      into.addBoth(lip, base);
      this.out.trim.addBoth(wall, LOOK.cavity);
    }
  }
  private nearArch(x: number, z: number): boolean {
    return Math.abs(this.archDist[0](x, z)) < 0.002 || Math.abs(this.archDist[1](x, z)) < 0.002;
  }

  /** Une pièce de plastique, de caoutchouc ou de chrome posée sur la peau, épaisse de h. */
  trim(g: Panel, look: Look, h = 0, round = 0.002, side: 0 | 1 | -1 = 0): void {
    const geo = h > 0 && this.lod === 0 ? slab(g, h, round) : toGeo(h !== 0 ? offset(g, h) : g);
    if (side === 0) this.out.trim.addBoth(geo, look);
    else this.out.trim.add(side > 0 ? geo : mirrored(geo), look);
  }
  /** Une pièce percée par les sorties d'échappement : seulement du côté où la physique en met une. */
  pierced(g: Panel, look: Look, h: number, clear: number, depth: number, round = 0.004): void {
    for (const side of [1, -1] as const) {
      const here = this.physics.outlets.filter((o) => Math.sign(o.at[1]) === side);
      if (here.length === 0) {
        this.trim(g, look, h, round, side);
        continue;
      }
      const hole: Field = (_x, y, z) => Math.min(...here.map((o) => Math.hypot(y - Math.abs(o.at[1]), z - o.at[2]) - o.radius * 1.3 - clear));
      const [inside, rest] = split(g, this.F, hole, 0);
      this.trim(rest, look, h, round, side);
      const { wall } = flange(inside, { depth });
      const geo = flipped(wall);
      this.out.trim.add(side > 0 ? geo : mirrored(geo), LOOK.cavity);
    }
  }

  /** Un vitrage, en retrait de `recess` derrière la peau ; son chant se voit dans le jour. */
  glass(g: Panel, recess = 0.004, look: Look = GLASS_LOOK): void {
    const pane = offset(g, -recess);
    this.out.glass.add(toGeo(pane), look).add(toGeo(mirrorPanel(pane)), look);
    if (this.lod === 0) {
      const { wall } = flange(pane, { depth: 0.005, where: (_x, y) => y > 0.004, onlyCut: false });
      this.out.trim.addBoth(wall, { color: 0x1d3b36, rough: 0.15, metal: 0 });
    }
  }

  /** Le bandeau d'une découpe : entre deux décalages du même couteau. */
  band(g: Panel, knife: Field, from: number, to: number): Panel {
    return this.keep(this.keep(g, (x, y, z) => knife(x, y, z) - to), (x, y, z) => from - knife(x, y, z));
  }

  /** Les parois d'une poche (calandre, optique) : des bords de la tôle vers l'intérieur. */
  pocket(g: Panel, knife: Field, depth: number, look: Look, along?: V3): void {
    const inner = this.keep(g, (x, y, z) => knife(x, y, z));
    const { wall } = flange(inner, { depth, along, where: (x, y) => y > 0.003 && !this.nearArch(x, 0) });
    // Les parois regardent l'intérieur de la poche.
    this.out.trim.addBoth(flipped(wall), look);
  }

  /** Le point de la peau sous un rayon, et sa normale. */
  spot(o: V3, d: V3, s1 = 2): Spot {
    const s = hit(this.F, { o, d, s1 });
    const p: V3 = [o[0] + d[0] * s, o[1] + d[1] * s, o[2] + d[2] * s];
    const n: number[] = [0, 0, 0];
    gradient(this.F, p[0], p[1], p[2], n, 0);
    return { p, n: [n[0], n[1], n[2]] };
  }
  /** La peau du flanc gauche à (x, z). */
  onSide(x: number, z: number): Spot {
    return this.spot([x, 0.3, z], [0, 1, 0], 1.2);
  }
  /** La peau de l'avant (sign = 1) ou de l'arrière à (y, z). */
  onEnd(y: number, z: number, sign: 1 | -1): Spot {
    const x = sign > 0 ? this.lines.frontCorner - 0.1 : this.lines.rearCorner + 0.1;
    return this.spot([x, y, z], [sign, 0, 0], 2);
  }
  onTop(x: number, y: number): Spot {
    return this.spot([x, y, 0.4], [0, 0, 1], 2);
  }
  /** Une ligne posée sur la peau, décalée de h. */
  trace(points: Spot[], h: number): V3[] {
    return points.map((s) => [s.p[0] + s.n[0] * h, s.p[1] + s.n[1] * h, s.p[2] + s.n[2] * h]);
  }

  /** Les passages de roue : le retour de l'aile, et la doublure noire. */
  wheelhouses(lipLook?: Look): void {
    for (const a of this.arches) {
      const N = this.lod === 0 ? 40 : this.lod === 1 ? 20 : this.lod === 2 ? 10 : 7;
      const zc = a.wheelZ + a.raise;
      const bottom = this.lines.bottom(a.x) + 0.035;
      // Le tour de l'ouverture, du bas avant au bas arrière.
      const outline = (r: number, z0: number): [number, number][] => {
        const q: [number, number][] = [];
        q.push([a.x + r, bottom]);
        for (let k = 0; k <= N; k++) {
          const t = (Math.PI * k) / N;
          q.push([a.x + r * Math.cos(t), z0 + r * Math.sin(t)]);
        }
        q.push([a.x - r, bottom]);
        return q;
      };
      const open = outline(a.radius, zc);
      // La doublure, partout au-delà de l'ouverture : on ne voit pas derrière elle.
      const beyond = outline(a.radius + 0.01, zc);
      const wide = outline(a.linerRadius, a.wheelZ + a.linerRaise).map((q, k) => (Math.hypot(q[0] - a.x, q[1] - a.wheelZ) > Math.hypot(beyond[k][0] - a.x, beyond[k][1] - a.wheelZ) ? q : beyond[k]));
      const skin = open.map(([x, z]) => this.onSide(x, Math.max(z, bottom)).p[1]);
      const at = (o: [number, number][], y: (k: number) => number): V3[] => o.map(([x, z], k) => [x, y(k), z]);
      // Le retour, sans jamais atteindre le flanc du pneu.
      const face = this.physics.halfTrack[a.axle] + this.physics.tyreWidth[a.axle] / 2 + 0.003;
      const depth = skin.map((y) => Math.max(0.001, Math.min(a.lip, y - face)));
      const lipIn = at(open, (k) => skin[k] - depth[k]);
      const turn = (k: number): number => (k === 0 ? 0 : k === N + 2 ? Math.PI : (Math.PI * (k - 1)) / N);
      const rings = [lipIn, at(wide, (k) => skin[k] - depth[k] - 0.001), at(wide, (k) => a.inner(turn(k)))];
      const p: number[] = [], t: number[] = [];
      for (const r of rings) for (const v of r) p.push(v[0], v[1], v[2]);
      const m = open.length;
      for (let r = 0; r + 1 < rings.length; r++) for (let k = 0; k + 1 < m; k++) {
        const i0 = r * m + k;
        t.push(i0, i0 + 1, i0 + m + 1, i0, i0 + m + 1, i0 + m);
      }
      // Le fond de la doublure.
      const c = p.length / 3;
      p.push(a.x, a.innerY, bottom);
      for (let k = 0; k + 1 < m; k++) t.push(c, 2 * m + k, 2 * m + k + 1);
      this.out.trim.addBoth(facing(creased(p, t, 0.5), [a.x, a.innerY + 0.12, a.wheelZ]), LOOK.liner);
      // Le retour de l'aile : de la peau vers l'intérieur.
      const lp: number[] = [], lt: number[] = [];
      for (const [k, [x, z]] of open.entries()) lp.push(x, skin[k], z, x, skin[k] - depth[k], z);
      for (let k = 0; k + 1 < m; k++) lt.push(2 * k, 2 * k + 1, 2 * k + 3, 2 * k, 2 * k + 3, 2 * k + 2);
      const lipGeo = facing(creased(lp, lt, 0.6), [a.x, skin[0], a.wheelZ]);
      if (lipLook) this.out.trim.addBoth(lipGeo, lipLook);
      else this.out.paint.addBoth(lipGeo, { color: 0xffffff, rough: 0.4, metal: 0 });
    }
  }

  /** Un joint ou un jonc qui suit une suite de points de la peau. */
  bead(points: Spot[], radius: number, look: Look, h = 0, sides = 6): void {
    if (this.lod > 1) return;
    this.out.trim.addBoth(tube(this.trace(points, h), radius, this.lod === 0 ? sides : 4), look);
  }

  /** La bordure d'une découpe, en bande fine posée dessus (joint de vitre, jonc chromé). */
  borderOf(g: Panel): [number, number][] {
    return borders(g);
  }
}

export function flipped(g: Geo): Geo {
  const out: Geo = { p: [...g.p], n: g.n.map((v) => -v), i: [] };
  for (let k = 0; k < g.i.length; k += 3) out.i.push(g.i[k], g.i[k + 2], g.i[k + 1]);
  return out;
}

/** Retourne les triangles pour qu'ils regardent le point. */
export function facing(g: Geo, eye: V3): Geo {
  const out = emptyGeo();
  for (let k = 0; k < g.i.length; k += 3) {
    const [a, b, c] = [g.i[k] * 3, g.i[k + 1] * 3, g.i[k + 2] * 3];
    const ux = g.p[b] - g.p[a], uy = g.p[b + 1] - g.p[a + 1], uz = g.p[b + 2] - g.p[a + 2];
    const vx = g.p[c] - g.p[a], vy = g.p[c + 1] - g.p[a + 1], vz = g.p[c + 2] - g.p[a + 2];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const s = n[0] * (eye[0] - g.p[a]) + n[1] * (eye[1] - g.p[a + 1]) + n[2] * (eye[2] - g.p[a + 2]);
    const order = s >= 0 ? [a, b, c] : [a, c, b];
    const base = out.p.length / 3;
    for (const v of order) {
      out.p.push(g.p[v], g.p[v + 1], g.p[v + 2]);
      const d = g.n[v] * n[0] + g.n[v + 1] * n[1] + g.n[v + 2] * n[2];
      const flip = (d >= 0) === s >= 0 ? 1 : -1;
      out.n.push(flip * g.n[v], flip * g.n[v + 1], flip * g.n[v + 2]);
    }
    out.i.push(base, base + 1, base + 2);
  }
  return out;
}

export { appendGeo, mirrored, GLOW };
