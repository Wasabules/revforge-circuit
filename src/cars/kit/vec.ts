// Vecteurs et matrices (colonnes d'abord, comme three.js), sans dépendance. Le repère des voitures est celui de Revforge (ISO 8855) :
// x vers l'avant, y vers la gauche, z vers le haut, en mètres.

export type V3 = [number, number, number];
export type M4 = Float64Array;

export const v3 = (x: number, y: number, z: number): V3 => [x, y, z];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const mirrorY = (a: V3): V3 => [a[0], -a[1], a[2]];

export function identity(): M4 {
  const m = new Float64Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}
/** Une matrice de ses axes (colonnes) et de son origine. */
export function basis(x: V3, y: V3, z: V3, o: V3): M4 {
  return Float64Array.of(x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1);
}
export function translation(o: V3): M4 {
  const m = identity();
  m[12] = o[0]; m[13] = o[1]; m[14] = o[2];
  return m;
}
export function rotX(a: number): M4 {
  const c = Math.cos(a), s = Math.sin(a);
  return basis([1, 0, 0], [0, c, s], [0, -s, c], [0, 0, 0]);
}
export function rotY(a: number): M4 {
  const c = Math.cos(a), s = Math.sin(a);
  return basis([c, 0, -s], [0, 1, 0], [s, 0, c], [0, 0, 0]);
}
export function rotZ(a: number): M4 {
  const c = Math.cos(a), s = Math.sin(a);
  return basis([c, s, 0], [-s, c, 0], [0, 0, 1], [0, 0, 0]);
}
export function scaling(x: number, y: number, z: number): M4 {
  const m = identity();
  m[0] = x; m[5] = y; m[10] = z;
  return m;
}
export function mul(a: M4, b: M4, out: M4 = new Float64Array(16)): M4 {
  const r = out === a || out === b ? new Float64Array(16) : out;
  for (let c = 0; c < 4; c++) {
    const b0 = b[4 * c], b1 = b[4 * c + 1], b2 = b[4 * c + 2], b3 = b[4 * c + 3];
    r[4 * c] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    r[4 * c + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    r[4 * c + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    r[4 * c + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  if (r !== out) out.set(r);
  return out;
}
export const chain = (...m: M4[]): M4 => m.reduce((a, b) => mul(a, b));
export const point = (m: M4, p: V3): V3 => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
export const direction = (m: M4, p: V3): V3 => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2],
];
/** L'inverse d'une matrice rigide (rotation et translation). */
export function invertRigid(m: M4): M4 {
  const o: V3 = [m[12], m[13], m[14]];
  const x: V3 = [m[0], m[4], m[8]], y: V3 = [m[1], m[5], m[9]], z: V3 = [m[2], m[6], m[10]];
  const r = basis(x, y, z, [0, 0, 0]);
  const t = direction(r, o);
  r[12] = -t[0]; r[13] = -t[1]; r[14] = -t[2];
  return r;
}
/** Une matrice rigide dont l'axe z va de a vers b, l'origine en a, et dont x est au plus près de `hint`. */
export function aim(a: V3, b: V3, hint: V3 = [1, 0, 0]): M4 {
  const z = norm(sub(b, a));
  let y = cross(z, hint);
  if (len(y) < 1e-6) y = cross(z, Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  y = norm(y);
  return basis(cross(y, z), y, z, a);
}
