// Des aires revêtues, décrites par des formes simples (rectangles arrondis, disques, anneaux) réunies par des congés. La physique les lit, et
// le nuanceur du sol aussi : son code est écrit d'après les mêmes formes, si bien que le bord dessiné est le bord réel, au pixel.
import type { GroundName } from '#revforge';
import { clamp } from './num.ts';
import type { Pad, PadState } from './ground.ts';
import type { Look } from './road.ts';

export type Shape =
  | { kind: 'rect'; x: number; y: number; hx: number; hy: number; a?: number; r?: number }
  | { kind: 'disc'; x: number; y: number; r: number }
  | { kind: 'ring'; x: number; y: number; r: number; half: number };

export interface AreaSpec {
  shapes: readonly Shape[];
  /** Le rayon des congés entre ses formes. */
  fillet?: number;
  surface: GroundName;
  look: Look;
  grip?: number;
  /** Mouillée, à l'écran. */
  wet?: boolean;
}

/** Les formes d'une aire, prêtes à lire : sinus et cosinus compris. */
const compiled = new WeakMap<AreaSpec, Float64Array>();
function compile(a: AreaSpec): Float64Array {
  const known = compiled.get(a);
  if (known) return known;
  // [sorte, x, y, hx ou r, hy ou demi-largeur, arrondi, cos, sin]
  const t = new Float64Array(8 * a.shapes.length);
  a.shapes.forEach((s, i) => {
    const o = 8 * i;
    t[o] = s.kind === 'rect' ? 0 : s.kind === 'disc' ? 1 : 2;
    t[o + 1] = s.x;
    t[o + 2] = s.y;
    if (s.kind === 'rect') {
      t[o + 3] = s.hx;
      t[o + 4] = s.hy;
      t[o + 5] = s.r ?? 0;
      t[o + 6] = Math.cos(s.a ?? 0);
      t[o + 7] = Math.sin(s.a ?? 0);
    } else {
      t[o + 3] = s.r;
      if (s.kind === 'ring') t[o + 4] = s.half;
    }
  });
  compiled.set(a, t);
  return t;
}

/** La distance signée au bord d'une aire, réunion de ses formes (négative dedans). */
export function areaDistance(a: AreaSpec, x: number, y: number): number {
  return distanceIn(compile(a), a.fillet ?? 0, x, y);
}

function distanceIn(t: Float64Array, k: number, x: number, y: number): number {
  let d = 1e9;
  for (let o = 0; o < t.length; o += 8) {
    const dx = x - t[o + 1], dy = y - t[o + 2];
    let e: number;
    if (t[o] === 0) {
      const r = t[o + 5];
      const p = dx * t[o + 6] + dy * t[o + 7], q = dy * t[o + 6] - dx * t[o + 7];
      const u = (p < 0 ? -p : p) - t[o + 3] + r, v = (q < 0 ? -q : q) - t[o + 4] + r;
      if (u > 0 && v > 0) e = Math.sqrt(u * u + v * v) - r;
      else e = (u > v ? u : v) - r;
    } else {
      const l = Math.sqrt(dx * dx + dy * dy) - t[o + 3];
      e = t[o] === 1 ? l : (l < 0 ? -l : l) - t[o + 4];
    }
    if (k > 0 && d < 1e8) {
      if (e - d >= k) continue;
      const h = clamp(0.5 + (0.5 * (d - e)) / k, 0, 1);
      d = d + (e - d) * h - k * h * (1 - h);
    } else if (e < d) d = e;
  }
  return d;
}

const boxOf = (a: AreaSpec, margin: number): Pad['box'] => {
  const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
  for (const s of a.shapes) {
    const hx = s.kind === 'rect' ? Math.abs(Math.cos(s.a ?? 0)) * s.hx + Math.abs(Math.sin(s.a ?? 0)) * s.hy : s.kind === 'disc' ? s.r : s.r + s.half;
    const hy = s.kind === 'rect' ? Math.abs(Math.sin(s.a ?? 0)) * s.hx + Math.abs(Math.cos(s.a ?? 0)) * s.hy : hx;
    b.x0 = Math.min(b.x0, s.x - hx - margin);
    b.x1 = Math.max(b.x1, s.x + hx + margin);
    b.y0 = Math.min(b.y0, s.y - hy - margin);
    b.y1 = Math.max(b.y1, s.y + hy + margin);
  }
  return b;
};

/** L'aire, pour le sol : dedans, son revêtement et son adhérence. */
export function areaPad(a: AreaSpec): Pad {
  const t = compile(a), k = a.fillet ?? 0;
  return {
    box: boxOf(a, (a.fillet ?? 0) * 0.5),
    apply(x: number, y: number, s: PadState): void {
      if (distanceIn(t, k, x, y) > 0) return;
      s.surface = a.surface;
      s.grip = a.grip ?? 1;
    },
  };
}

const f = (v: number): string => {
  const t = v.toFixed(4);
  return t.includes('.') ? t : `${t}.0`;
};

/** Le code du nuanceur : `float areaN(vec2 p)`, la distance signée au bord de chaque aire. */
export function areasGlsl(areas: readonly AreaSpec[]): string {
  const out: string[] = [
    'float sdRect(vec2 p, vec2 c, vec2 h, vec2 cs, float r) { p -= c; p = vec2(dot(p, cs), dot(p, vec2(-cs.y, cs.x))); vec2 q = abs(p) - h + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }',
    'float sMin(float d, float e, float k) { float h = clamp(0.5 + 0.5 * (d - e) / k, 0.0, 1.0); return mix(d, e, h) - k * h * (1.0 - h); }',
  ];
  areas.forEach((a, i) => {
    const lines: string[] = [];
    a.shapes.forEach((s, j) => {
      const d = s.kind === 'rect' ? `sdRect(p, vec2(${f(s.x)}, ${f(s.y)}), vec2(${f(s.hx)}, ${f(s.hy)}), vec2(${f(Math.cos(s.a ?? 0))}, ${f(Math.sin(s.a ?? 0))}), ${f(s.r ?? 0)})` : s.kind === 'disc' ? `length(p - vec2(${f(s.x)}, ${f(s.y)})) - ${f(s.r)}` : `abs(length(p - vec2(${f(s.x)}, ${f(s.y)})) - ${f(s.r)}) - ${f(s.half)}`;
      lines.push(j === 0 ? `  float d = ${d};` : (a.fillet ?? 0) > 0 ? `  d = sMin(d, ${d}, ${f(a.fillet!)});` : `  d = min(d, ${d});`);
    });
    out.push(`float area${i}(vec2 p) {\n${lines.join('\n')}\n  return d;\n}`);
  });
  return out.join('\n');
}

/** Un texte peint au sol : le code d'une fonction `float name(vec2 p)`, la part de peinture. */
export function textGlsl(name: string, strokes: readonly (readonly [number, number, number, number])[], o: { x: number; y: number; heading: number; weight: number }): string {
  let hx = 0, y0 = 1e9, y1 = -1e9;
  for (const s of strokes) {
    hx = Math.max(hx, Math.abs(s[0]), Math.abs(s[2]));
    y0 = Math.min(y0, s[1], s[3]);
    y1 = Math.max(y1, s[1], s[3]);
  }
  const m = o.weight;
  // Le texte se lit en roulant vers `heading` : le haut des lettres est devant.
  const c = Math.cos(o.heading), q = Math.sin(o.heading);
  return `float seg(vec2 p, vec2 a, vec2 b) { vec2 e = b - a, w = p - a; return length(w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0)); }
float ${name}(vec2 g) {
  vec2 w = g - vec2(${f(o.x)}, ${f(o.y)});
  vec2 p = vec2(dot(w, vec2(${f(q)}, ${f(-c)})), dot(w, vec2(${f(c)}, ${f(q)})));
  if (abs(p.x) > ${f(hx + m)} || p.y < ${f(y0 - m)} || p.y > ${f(y1 + m)}) return 0.0;
  float d = 1e3;
${strokes.map((s) => `  d = min(d, seg(p, vec2(${f(s[0])}, ${f(s[1])}), vec2(${f(s[2])}, ${f(s[3])})));`).join('\n')}
  float fw = max(fwidth(g.x) + fwidth(g.y), 1e-4) * 0.6;
  return clamp((${f(o.weight / 2)} - d) / fw + 0.5, 0.0, 1.0);
}`;
}
