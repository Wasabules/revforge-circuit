// Le tracé en plan, comme un projet routier : des droites, des arcs et leurs clothoïdes (la courbure, linéaire par morceaux, ne saute jamais).
// Un tracé fermé se referme en calculant la longueur de deux de ses droites.
import { deg } from './num.ts';

export type Piece =
  /** Une droite ; 'auto' : sa longueur se calcule pour fermer le tracé. */
  | { line: number | 'auto'; name?: string }
  /** Un virage : angle en degrés (positif à gauche), rayon (m), longueur des clothoïdes d'entrée et de sortie. */
  | { turn: number; r: number; ease?: number; easeOut?: number; name?: string };

export interface Turn {
  name: string;
  s0: number;
  /** Le milieu de l'arc. */
  mid: number;
  s1: number;
  /** Positif à gauche. */
  angle: number;
  radius: number;
}

export interface Straight {
  name: string;
  s0: number;
  s1: number;
}

/** Le tracé, échantillonné à pas constant `ds` ; un tracé fermé ne répète pas son premier point. */
export interface Alignment {
  closed: boolean;
  length: number;
  ds: number;
  n: number;
  x: Float64Array;
  y: Float64Array;
  heading: Float64Array;
  curvature: Float64Array;
  turns: Turn[];
  straights: Straight[];
}

interface Part {
  len: number;
  k0: number;
  k1: number;
  auto: boolean;
}

const GAUSS_X = [-0.906179845938664, -0.5384693101056831, 0, 0.5384693101056831, 0.906179845938664];
const GAUSS_W = [0.23692688505618908, 0.47862867049936647, 0.5688888888888889, 0.47862867049936647, 0.23692688505618908];

/** Avance le long d'une clothoïde : θ(t) = θ0 + k0·t + (k1−k0)·t²/(2·L). */
function advance(state: { x: number; y: number; th: number }, part: Part, t0: number, t1: number): void {
  const slope = part.len > 0 ? (part.k1 - part.k0) / part.len : 0;
  const steps = Math.max(1, Math.ceil((t1 - t0) / 2));
  // Le cap au début du morceau, pour que les intégrales ne dérivent pas.
  const th0 = state.th - (part.k0 * t0 + 0.5 * slope * t0 * t0);
  for (let i = 0; i < steps; i++) {
    const a = t0 + ((t1 - t0) * i) / steps, b = t0 + ((t1 - t0) * (i + 1)) / steps;
    const half = (b - a) / 2, mid = (a + b) / 2;
    for (let g = 0; g < 5; g++) {
      const t = mid + half * GAUSS_X[g];
      const th = th0 + part.k0 * t + 0.5 * slope * t * t;
      state.x += GAUSS_W[g] * half * Math.cos(th);
      state.y += GAUSS_W[g] * half * Math.sin(th);
    }
  }
  state.th = th0 + part.k0 * t1 + 0.5 * slope * t1 * t1;
}

export interface AlignOptions {
  closed?: boolean;
  /** Le départ : position et cap (degrés). */
  start?: readonly [number, number, number];
  /** Le pas visé (m). */
  step?: number;
}

export function align(pieces: readonly Piece[], o: AlignOptions = {}): Alignment {
  const closed = o.closed ?? false;
  const [x0, y0, h0] = o.start ?? [0, 0, 0];
  const parts: Part[] = [];
  const marks: { piece: Piece; from: number; to: number }[] = [];
  let sum = 0;
  for (const p of pieces) {
    const from = parts.length;
    if ('line' in p) parts.push({ len: p.line === 'auto' ? 0 : p.line, k0: 0, k1: 0, auto: p.line === 'auto' });
    else {
      const a = Math.abs(deg(p.turn)), k = Math.sign(p.turn) / p.r;
      let e1 = p.ease ?? Math.min(p.r * 0.5, p.r * a * 0.35), e2 = p.easeOut ?? p.ease ?? e1;
      // Les clothoïdes prennent chacune L/(2R) de l'angle : on les raccourcit si l'arc n'y suffit pas.
      const share = (e1 + e2) / (2 * p.r) / a;
      if (share > 0.98) {
        e1 *= 0.98 / share;
        e2 *= 0.98 / share;
      }
      const arc = p.r * a - (e1 + e2) / 2;
      parts.push({ len: e1, k0: 0, k1: k, auto: false }, { len: arc, k0: k, k1: k, auto: false }, { len: e2, k0: k, k1: 0, auto: false });
      sum += p.turn;
    }
    marks.push({ piece: p, from, to: parts.length });
  }
  const autos = parts.filter((p) => p.auto);
  if (closed) {
    if (Math.abs(Math.abs(sum) - 360) > 1e-6) throw new Error(`tracé fermé : les virages font ${sum}° au lieu de ±360°`);
    if (autos.length !== 0 && autos.length !== 2) throw new Error('tracé fermé : il faut deux droites « auto », ou aucune');
    const st = { x: x0, y: y0, th: deg(h0) };
    const dir: number[] = [];
    for (const p of parts) {
      if (p.auto) dir.push(Math.cos(st.th), Math.sin(st.th));
      advance(st, p, 0, p.len);
    }
    const dx = x0 - st.x, dy = y0 - st.y;
    const det = dir[0] * dir[3] - dir[2] * dir[1];
    if (autos.length === 0) {
      if (Math.hypot(dx, dy) > 1e-3) throw new Error(`tracé fermé : il manque ${Math.hypot(dx, dy).toFixed(3)} m`);
    } else {
      autos[0].len = (dx * dir[3] - dy * dir[2]) / det;
      autos[1].len = (dir[0] * dy - dir[1] * dx) / det;
    }
    if (autos.length && (autos[0].len < 5 || autos[1].len < 5)) throw new Error(`tracé fermé : droites calculées de ${autos.map((a) => a.len.toFixed(1)).join(' et ')} m`);
  }
  const starts: number[] = [];
  let total = 0;
  for (const p of parts) {
    starts.push(total);
    total += p.len;
  }
  const n = closed ? Math.round(total / (o.step ?? 1)) : Math.round(total / (o.step ?? 1)) + 1;
  const ds = closed ? total / n : total / (n - 1);
  const out: Alignment = { closed, length: total, ds, n, x: new Float64Array(n), y: new Float64Array(n), heading: new Float64Array(n), curvature: new Float64Array(n), turns: [], straights: [] };
  const st = { x: x0, y: y0, th: deg(h0) };
  let i = 0;
  let at = 0;
  for (let k = 0; k < n; k++) {
    const s = k * ds;
    while (i < parts.length - 1 && s > starts[i] + parts[i].len) {
      advance(st, parts[i], at, parts[i].len);
      at = 0;
      i++;
    }
    const t = Math.min(s - starts[i], parts[i].len);
    advance(st, parts[i], at, t);
    at = t;
    out.x[k] = st.x;
    out.y[k] = st.y;
    out.heading[k] = st.th;
    out.curvature[k] = parts[i].k0 + (parts[i].len > 0 ? ((parts[i].k1 - parts[i].k0) * t) / parts[i].len : 0);
  }
  for (const m of marks) {
    const s0 = starts[m.from], s1 = m.to < parts.length ? starts[m.to] : total;
    if ('line' in m.piece) out.straights.push({ name: m.piece.name ?? '', s0, s1 });
    else out.turns.push({ name: m.piece.name ?? '', s0, mid: starts[m.from + 1] + parts[m.from + 1].len / 2, s1, angle: m.piece.turn, radius: m.piece.r });
  }
  return out;
}

/** Un sommet de polygone : [x, y, rayon, clothoïde (facultative), nom (facultatif)]. */
export type Corner = readonly [number, number, number, number?, string?];

/** La longueur de tangente d'un virage symétrique (clothoïde, arc, clothoïde). */
function tangentLength(angle: number, r: number, ease: number): number {
  const a = Math.abs(angle);
  const st = { x: 0, y: 0, th: 0 };
  advance(st, { len: ease, k0: 0, k1: 1 / r, auto: false }, 0, ease);
  advance(st, { len: r * a - ease, k0: 1 / r, k1: 1 / r, auto: false }, 0, r * a - ease);
  advance(st, { len: ease, k0: 1 / r, k1: 0, auto: false }, 0, ease);
  return st.y / Math.sin(a);
}

/**
 * Un tracé donné par les sommets de son polygone, arrondis par des virages à clothoïdes. `start` : la longueur de droite entre le départ
 * et le premier virage ; un tracé fermé part sur l'arête qui mène au premier sommet, un tracé ouvert de son premier point.
 */
export function cornersToPieces(corners: readonly Corner[], o: { closed: boolean; start?: number }): { pieces: Piece[]; start: [number, number, number] } {
  const n = corners.length;
  const at = (i: number): Corner => corners[(i + n) % n];
  const first = o.closed ? 0 : 1, last = o.closed ? n : n - 1;
  const bend: { angle: number; r: number; ease: number; t: number; name: string }[] = [];
  for (let i = 0; i < n; i++) {
    const [px, py] = at(i - 1), [x, y, r, e, name] = at(i), [qx, qy] = at(i + 1);
    const h0 = Math.atan2(y - py, x - px), h1 = Math.atan2(qy - y, qx - x);
    let angle = h1 - h0;
    while (angle > Math.PI) angle -= 2 * Math.PI;
    while (angle < -Math.PI) angle += 2 * Math.PI;
    const ease = Math.min(e ?? r * 0.5, 0.96 * r * Math.abs(angle));
    bend.push({ angle, r, ease, t: i >= first && i < last ? tangentLength(angle, r, ease) : 0, name: name ?? '' });
  }
  const pieces: Piece[] = [];
  const edge = (i: number, j: number): number => Math.hypot(at(j)[0] - at(i)[0], at(j)[1] - at(i)[1]) - bend[(i + n) % n].t - bend[(j + n) % n].t;
  const [bx, by] = o.closed ? at(-1) : at(0), [cx, cy] = o.closed ? at(0) : at(1);
  const h = Math.atan2(cy - by, cx - bx);
  const whole = o.closed ? edge(-1, 0) : edge(0, 1);
  const lead = o.start ?? whole;
  const sx = cx - Math.cos(h) * (bend[o.closed ? 0 : 1].t + lead), sy = cy - Math.sin(h) * (bend[o.closed ? 0 : 1].t + lead);
  pieces.push({ line: lead });
  for (let i = first; i < last; i++) {
    const b = bend[i];
    pieces.push({ turn: (b.angle * 180) / Math.PI, r: b.r, ease: b.ease, name: b.name });
    const len = i + 1 < n || o.closed ? edge(i, i + 1) : 0;
    const l = o.closed && i === last - 1 ? whole - lead : len;
    if (l < -1e-9) throw new Error(`tracé : il manque ${(-l).toFixed(1)} m entre ${b.name || i} et ${at(i + 1)[4] ?? i + 1}`);
    pieces.push({ line: Math.max(0, l) });
  }
  return { pieces, start: [sx, sy, (h * 180) / Math.PI] };
}

/** Fond deux virages de même sens (leurs noms) en un seul, les droites qui l'entourent se recalculant pour fermer le tracé. */
export function mergeTurns(pieces: Piece[], a: string, b: string, o: { r: number; ease: number; name: string }): Piece[] {
  const i = pieces.findIndex((p) => p.name === a), j = pieces.findIndex((p) => p.name === b);
  const p = pieces[i], q = pieces[j];
  if (!('turn' in p) || !('turn' in q) || j !== i + 2) throw new Error(`virages introuvables : ${a}, ${b}`);
  const out = pieces.slice();
  out.splice(i - 1, 5, { line: 'auto' }, { turn: p.turn + q.turn, r: o.r, ease: o.ease, name: o.name }, { line: 'auto' });
  return out;
}

/** Une tortue : on dit les droites et les caps visés, elle fait les virages. `g` : la pente (m/m) de chaque morceau. */
export class Turtle {
  readonly pieces: Piece[] = [];
  readonly grades: number[] = [];
  heading: number;
  constructor(heading: number) {
    this.heading = heading;
  }
  line(length: number, g = 0, name?: string): this {
    this.pieces.push({ line: length, name });
    this.grades.push(g);
    return this;
  }
  /** Vers ce cap (degrés) ; `dir` : 1 à gauche, −1 à droite, 0 au plus court. */
  to(target: number, r: number, g = 0, o: { name?: string; ease?: number; dir?: 1 | 0 | -1 } = {}): this {
    let a = ((((target - this.heading) % 360) + 540) % 360) - 180;
    if (o.dir === 1 && a < 0) a += 360;
    if (o.dir === -1 && a > 0) a -= 360;
    this.pieces.push({ turn: a, r, ease: o.ease, name: o.name });
    this.grades.push(g);
    this.heading += a;
    return this;
  }
  /** Les hauteurs le long du tracé, les pentes raccordées sur ±`blend` m. */
  profile(a: Alignment, z0: number, blend: number): (s: number) => number {
    const at: { s0: number; s1: number; g: number }[] = [];
    let t = 0, l = 0;
    this.pieces.forEach((p, i) => {
      const e = 'line' in p ? a.straights[l++] : a.turns[t++];
      at.push({ s0: e.s0, s1: e.s1, g: this.grades[i] });
    });
    const raw = new Float64Array(a.n);
    let j = 0;
    for (let i = 0; i < a.n; i++) {
      const s = i * a.ds;
      while (j < at.length - 1 && s > at[j].s1) j++;
      raw[i] = at[j].g;
    }
    const r = Math.max(1, Math.round(blend / a.ds));
    let g = raw;
    for (let pass = 0; pass < 3; pass++) {
      const o = new Float64Array(a.n);
      for (let i = 0; i < a.n; i++) {
        let sum = 0;
        for (let k = -r; k <= r; k++) sum += g[Math.max(0, Math.min(a.n - 1, i + k))];
        o[i] = sum / (2 * r + 1);
      }
      g = o;
    }
    const z = new Float64Array(a.n);
    z[0] = z0;
    for (let i = 1; i < a.n; i++) z[i] = z[i - 1] + 0.5 * (g[i] + g[i - 1]) * a.ds;
    return (s) => z[Math.max(0, Math.min(a.n - 1, Math.round(s / a.ds)))];
  }
}
