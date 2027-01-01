// Les nappes : le flanc (de coin à coin), l'avant et l'arrière (en éventail autour des coins), et le dessus (capot, pare-brise, toit,
// lunette, coffre). Leurs lignes suivent celles du dessin (bas de caisse, arêtes, ceinture) : les reflets s'y cassent net.
import type { Fn } from '../kit/curve.ts';
import type { Field } from '../kit/field.ts';
import { drape, hit, type Panel, type Ray } from './panel.ts';

export interface SheetLines {
  /** Le bord du dessus en plan, y(x) : bord du capot, montant du pare-brise, bord du toit, bord du coffre. */
  edge: Fn;
  /** Le bord avant du capot et le bord arrière (coffre, hayon, toit) : x selon y. */
  frontEdge: Fn;
  rearEdge: Fn;
  /** Où le flanc laisse la place à l'avant et à l'arrière (x des coins du dessus). */
  frontCorner: number;
  /**
   * De combien la jonction du flanc et des bouts avance sur le flanc (m). Sous un coin qui tourne court, la tôle est presque parallèle à cette
   * jonction : de grosses mailles ne s'y rejoindraient pas. Plus loin, elle regarde franchement de côté.
   */
  cornerInset?: number;
  rearCorner: number;
  /** Le bas de la tôle. */
  bottom: Fn;
  /** Les lignes du flanc que les rangées suivent, de bas en haut. */
  rows: Fn[];
  frontRows: Fn[];
  rearRows: Fn[];
  /** Le pas du maillage (m). */
  step: number;
  /** La ceinture, et où est l'habitacle (0 à 1 selon x) : l'éventail y part de plus bas. */
  belt?: Fn;
  cabin?: Fn;
  /** L'inclinaison de l'éventail du dessus commence à cette distance sous le bord (m). */
  fan?: number;
}

/** L'abscisse où le bord avant (ou arrière) rencontre le bord latéral. */
export function corner(edge: Fn, cross: Fn, from: number): number {
  let x = from;
  for (let k = 0; k < 60; k++) x = 0.5 * x + 0.5 * cross(edge(x));
  return x;
}

/** La hauteur du dessus à ce point du plan. */
export function topAt(f: Field, x: number, y: number, inside = 0.35): number {
  const s = hit(f, { o: [x, y, inside], d: [0, 0, 1], s1: 2.4 });
  return inside + s;
}

/** Des hauteurs entre `from` et `to`, par les lignes données, au pas voulu ; les lignes trop hautes sont tassées sous `to`. */
function levels(marks: number[], counts: number[]): number[] {
  const out: number[] = [];
  for (let k = 0; k + 1 < marks.length; k++) for (let i = 0; i < counts[k]; i++) out.push(marks[k] + ((marks[k + 1] - marks[k]) * i) / counts[k]);
  out.push(marks[marks.length - 1]);
  return out;
}

function squeeze(values: number[], top: number): number[] {
  const n = values.length;
  const out = values.slice();
  const tight = 0.006;
  for (let k = n - 1, cap = top - tight; k >= 0; k--, cap -= tight) {
    if (out[k] > cap) out[k] = cap;
    else cap = out[k];
  }
  return out;
}

function counts(values: number[][], step: number): number[] {
  // Le nombre de rangées entre deux lignes : le même partout, d'après l'écart moyen.
  const n = values[0].length;
  const out: number[] = [];
  for (let k = 0; k + 1 < n; k++) {
    let gap = 0;
    for (const v of values) gap += v[k + 1] - v[k];
    out.push(Math.max(1, Math.round(gap / values.length / step)));
  }
  return out;
}

/** Un pas d'éventail : d'où partent les rayons du dessus d'une colonne, et jusqu'à quel angle (celui du point du bord). */
interface Fan {
  o: [number, number, number];
  /** La direction horizontale (unitaire) vers le dehors. */
  h: [number, number];
  end: number;
}
const fanRay = (k: Fan, a: number): Ray => ({ o: k.o, d: [k.h[0] * Math.cos(a), k.h[1] * Math.cos(a), Math.sin(a)], s1: 1.1 });

/** Les angles d'un éventail, à pas égal le long de la peau (elle peut être loin d'un côté et près de l'autre). */
function fanLengths(f: Field, k: Fan): { angle: number[]; len: number[] } {
  // La longueur compte aussi les virages de la peau : les rangées se serrent sur les arêtes et les raccords.
  const M = 80, TURN = 0.05;
  const angle: number[] = [], len: number[] = [0];
  let px = 0, py = 0, pz = 0, s = -1, dx = 0, dy = 0, dz = 0;
  for (let i = 0; i <= M; i++) {
    const a = (k.end * i) / M;
    const r = fanRay(k, a);
    s = hit(f, r, s);
    const x = r.o[0] + r.d[0] * s, y = r.o[1] + r.d[1] * s, z = r.o[2] + r.d[2] * s;
    angle.push(a);
    if (i) {
      const l = Math.hypot(x - px, y - py, z - pz) || 1e-9;
      const ux = (x - px) / l, uy = (y - py) / l, uz = (z - pz) / l;
      const turn = i > 1 ? Math.acos(Math.max(-1, Math.min(1, ux * dx + uy * dy + uz * dz))) : 0;
      len.push(len[i - 1] + l + TURN * Math.min(turn, 0.6));
      dx = ux; dy = uy; dz = uz;
    }
    px = x; py = y; pz = z;
  }
  return { angle, len };
}
function fanAngles(t: { angle: number[]; len: number[] }, n: number): number[] {
  const out: number[] = [];
  const M = t.len.length - 1, total = t.len[M];
  let k = 0;
  for (let i = 1; i <= n; i++) {
    const want = (total * i) / n;
    while (k < M - 1 && t.len[k + 1] < want) k++;
    const d = t.len[k + 1] - t.len[k];
    out.push(t.angle[k] + (t.angle[k + 1] - t.angle[k]) * (d > 1e-9 ? (want - t.len[k]) / d : 0));
  }
  out[n - 1] = t.angle[M];
  return out;
}
/** Le nombre de rangées d'éventail : d'après la colonne la plus longue, sans excès. */
function fanRows(t: { len: number[] }[], step: number): number {
  const l = t.map((q) => q.len[q.len.length - 1]).sort((a, b) => a - b);
  return Math.max(step > 0.2 ? 2 : 3, Math.min(40, Math.round(l[Math.floor(l.length * 0.8)] / step)));
}

export function sideSheet(f: Field, l: SheetLines): Panel {
  // Un léger recouvrement avec l'avant et l'arrière (la même surface) : pas de fente entre les nappes.
  const x0 = l.rearCorner - 0.006, x1 = l.frontCorner + 0.006;
  const nu = Math.max(8, Math.round((x1 - x0) / l.step)) + 1;
  const fan = l.fan ?? 0.15;
  const cols: { x: number; marks: number[]; fan: Fan }[] = [];
  for (let i = 0; i < nu; i++) {
    const x = x0 + ((x1 - x0) * i) / (nu - 1);
    const y = l.edge(x);
    const ze = topAt(f, x, y);
    const b = l.bottom(x);
    // Au droit de l'habitacle, l'éventail part de sous la ceinture : il voit l'épaule, puis la vitre, puis le toit.
    const c = l.cabin ? l.cabin(x) : 0;
    const depth = Math.min(fan, (ze - b) * 0.35);
    const zq = ze - depth - c * Math.max(ze - depth - ((l.belt ? l.belt(x) : ze) - 0.11), 0);
    const yq = y - 0.24 * c;
    const marks = [b, ...squeeze(l.rows.map((r) => r(x)), zq), zq];
    for (let k = 1; k < marks.length; k++) if (marks[k] < marks[k - 1] + 0.003) marks[k] = marks[k - 1] + 0.003;
    const z = marks[marks.length - 1];
    cols.push({ x, marks, fan: { o: [x, yq, z], h: [0, 1], end: Math.atan2(ze - z, y - yq) } });
  }
  const c = counts(cols.map((k) => k.marks), l.step);
  const z = cols.map((k) => levels(k.marks, c));
  const nl = z[0].length;
  const tables = cols.map((k) => fanLengths(f, k.fan));
  const nf = fanRows(tables, l.step);
  const angles = tables.map((t) => fanAngles(t, nf));
  return drape(f, nu, nl + nf, (i, j): Ray => {
    const k = cols[i];
    if (j < nl) return { o: [k.x, Math.min(k.fan.o[1], 0.45), z[i][j]], d: [0, 1, 0], s1: 1.1 };
    return fanRay(k.fan, angles[i][j - nl]);
  });
}

/** L'avant (sign = 1) ou l'arrière (−1), en éventail autour de l'axe du coin : de la ligne médiane au flanc. */
export function endSheet(f: Field, l: SheetLines, sign: 1 | -1): Panel {
  const xc = sign > 0 ? l.frontCorner : l.rearCorner;
  const cross = sign > 0 ? l.frontEdge : l.rearEdge;
  // Les lignes du flanc continuent sur le bouclier : les arêtes y gardent leurs rangées.
  const own = sign > 0 ? l.frontRows : l.rearRows;
  const rows: Fn[] = [...own];
  for (const r of l.rows) {
    const z = r(xc);
    if (own.every((q) => Math.abs(q(0.3) - z) > 0.012)) rows.push(() => z);
  }
  rows.sort((a, b) => a(0.3) - b(0.3));
  const yc = l.edge(xc);
  // Les colonnes, à pas égal sur le pourtour à mi-hauteur du bouclier.
  const N = 160;
  const at = (a: number, z: number): [number, number] => {
    const d: [number, number, number] = [sign * Math.cos(a), Math.sin(a), 0];
    const s = hit(f, { o: [xc, 0, z], d, s1: 2 });
    return [xc + d[0] * s, d[1] * s];
  };
  const len: number[] = [0];
  let prev = at(0, 0.5);
  for (let k = 1; k <= N; k++) {
    const q = at(((Math.PI / 2) * k) / N, 0.5);
    len.push(len[k - 1] + Math.hypot(q[0] - prev[0], q[1] - prev[1]));
    prev = q;
  }
  const nu = Math.max(6, Math.round(len[N] / l.step)) + 1;
  const turns: number[] = [];
  for (let i = 0, k = 0; i < nu; i++) {
    const want = (len[N] * i) / (nu - 1);
    while (k < N - 1 && len[k + 1] < want) k++;
    turns.push((Math.PI / 2) * ((k + (want - len[k]) / Math.max(len[k + 1] - len[k], 1e-9)) / N));
  }
  turns[0] = 0;
  turns[nu - 1] = Math.PI / 2;
  const fan = l.fan ?? 0.15;
  const cols: { a: number; marks: number[]; fan: Fan }[] = [];
  for (const a of turns) {
    // Le bord du dessus dans ce plan : où le rayon en plan rencontre la ligne de bord.
    let lo = 0, hi = 2.2;
    if (a > Math.PI / 2 - 1e-6) lo = hi = yc;
    else {
      for (let k = 0; k < 50; k++) {
        const r = 0.5 * (lo + hi);
        const x = xc + sign * r * Math.cos(a), y = r * Math.sin(a);
        if (sign * (cross(y) - x) > 0 && y <= (l.cornerInset ? l.edge(x) : yc * 1.0001)) lo = r;
        else hi = r;
      }
    }
    const r = 0.5 * (lo + hi);
    const x = xc + sign * r * Math.cos(a), y = r * Math.sin(a);
    const ze = topAt(f, x, y);
    const b = l.bottom(x);
    const zp = ze - Math.min(fan, (ze - b) * 0.35);
    const marks = [b, ...squeeze(rows.map((q) => q(y)), zp), zp];
    for (let k = 1; k < marks.length; k++) if (marks[k] < marks[k - 1] + 0.003) marks[k] = marks[k - 1] + 0.003;
    const z = marks[marks.length - 1];
    cols.push({ a, marks, fan: { o: [x, y, z], h: [sign * Math.cos(a), Math.sin(a)], end: Math.PI / 2 } });
  }
  const c = counts(cols.map((k) => k.marks), l.step);
  const z = cols.map((k) => levels(k.marks, c));
  const nl = z[0].length;
  const tables = cols.map((k) => fanLengths(f, k.fan));
  const nf = fanRows(tables, l.step);
  const angles = tables.map((t) => fanAngles(t, nf));
  return drape(f, nu, nl + nf, (i, j): Ray => {
    const k = cols[i];
    if (j < nl) return { o: [xc, 0, z[i][j]], d: [k.fan.h[0], k.fan.h[1], 0], s1: 2.2 };
    return fanRay(k.fan, angles[i][j - nl]);
  });
}

/** Un panneau du dessus (moitié gauche) : entre deux lignes x(y), jusqu'au bord y(x). */
export function topSheet(f: Field, edge: Fn, front: Fn, rear: Fn, step: number, o: { inset?: number; rows?: number[]; inside?: number } = {}): Panel {
  const inset = o.inset ?? 0;
  const length = front(0) - rear(0);
  const nu = Math.max(3, Math.round(length / step)) + 1;
  const yMax = Math.max(edge(front(0)), edge(rear(0)));
  const nv = Math.max(4, Math.round(yMax / step)) + 1;
  return drape(f, nu, nv, (i, j): Ray => {
    const s = i / (nu - 1), q = j / (nv - 1);
    let x = rear(0) + s * length, y = 0;
    for (let k = 0; k < 8; k++) {
      y = q * (edge(x) - inset);
      x = rear(y) + s * (front(y) - rear(y));
    }
    return { o: [x, y, o.inside ?? 0.35], d: [0, 0, 1], s1: 2.2 };
  });
}
