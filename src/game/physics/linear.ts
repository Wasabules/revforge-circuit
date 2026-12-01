// Vecteurs et quaternions de la physique du jeu, écrits en place : un pas n'alloue pas. Repère de Revforge : z vers le haut, quaternion
// (w, x, y, z) de la caisse vers le monde.
export type Vec = number[];

export const vec = (x = 0, y = 0, z = 0): Vec => [x, y, z];

export function set(out: Vec, x: number, y: number, z: number): Vec {
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}
export function copy(out: Vec, a: ArrayLike<number>): Vec {
  out[0] = a[0];
  out[1] = a[1];
  out[2] = a[2];
  return out;
}
export const dot = (a: ArrayLike<number>, b: ArrayLike<number>): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function cross(out: Vec, a: ArrayLike<number>, b: ArrayLike<number>): Vec {
  const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
  return set(out, x, y, z);
}
export const length = (a: ArrayLike<number>): number => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
export function normalize(out: Vec, a: ArrayLike<number>): Vec {
  const l = length(a);
  return l > 1e-12 ? set(out, a[0] / l, a[1] / l, a[2] / l) : set(out, 0, 0, 1);
}

/** Caisse → monde. */
export function rotate(out: Vec, q: ArrayLike<number>, v: ArrayLike<number>): Vec {
  const w = q[0], x = q[1], y = q[2], z = q[3];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  const rx = v[0] + w * tx + (y * tz - z * ty), ry = v[1] + w * ty + (z * tx - x * tz), rz = v[2] + w * tz + (x * ty - y * tx);
  return set(out, rx, ry, rz);
}
/** Monde → caisse. */
export function unrotate(out: Vec, q: ArrayLike<number>, v: ArrayLike<number>): Vec {
  const w = q[0], x = -q[1], y = -q[2], z = -q[3];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  const rx = v[0] + w * tx + (y * tz - z * ty), ry = v[1] + w * ty + (z * tx - x * tz), rz = v[2] + w * tz + (x * ty - y * tx);
  return set(out, rx, ry, rz);
}

export function normalizeQuat(q: number[]): number[] {
  const l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
  if (!(l > 1e-9)) {
    q[0] = 1;
    q[1] = q[2] = q[3] = 0;
    return q;
  }
  q[0] /= l;
  q[1] /= l;
  q[2] /= l;
  q[3] /= l;
  return q;
}

/** q ← q ⊕ ½·dt·q⊗(0, ω), ω dans le repère de la caisse, puis renormalisé : le pas de `RigidHost`. */
export function spinBody(q: number[], wx: number, wy: number, wz: number, dt: number): void {
  const w = q[0], x = q[1], y = q[2], z = q[3];
  const h = 0.5 * dt;
  q[0] = w + h * (-x * wx - y * wy - z * wz);
  q[1] = x + h * (w * wx + y * wz - z * wy);
  q[2] = y + h * (w * wy + z * wx - x * wz);
  q[3] = z + h * (w * wz + x * wy - y * wx);
  normalizeQuat(q);
}
/** Le même, ω dans le repère du monde : q ⊕ ½·dt·(0, ω)⊗q. */
export function spinWorld(q: number[], wx: number, wy: number, wz: number, dt: number): void {
  const w = q[0], x = q[1], y = q[2], z = q[3];
  const h = 0.5 * dt;
  q[0] = w + h * (-wx * x - wy * y - wz * z);
  q[1] = x + h * (wx * w + wy * z - wz * y);
  q[2] = y + h * (wy * w + wz * x - wx * z);
  q[3] = z + h * (wz * w + wx * y - wy * x);
  normalizeQuat(q);
}

/** Les colonnes de la matrice de rotation (axes x, y, z de la caisse dans le monde), l'une après l'autre. */
export function axesOf(out: Float64Array, q: ArrayLike<number>): Float64Array {
  const w = q[0], x = q[1], y = q[2], z = q[3];
  out[0] = 1 - 2 * (y * y + z * z);
  out[1] = 2 * (x * y + w * z);
  out[2] = 2 * (x * z - w * y);
  out[3] = 2 * (x * y - w * z);
  out[4] = 1 - 2 * (x * x + z * z);
  out[5] = 2 * (y * z + w * x);
  out[6] = 2 * (x * z + w * y);
  out[7] = 2 * (y * z - w * x);
  out[8] = 1 - 2 * (x * x + y * y);
  return out;
}

/** L'orientation posée sur un sol de normale `n`, au cap `heading`. */
export function orientationOn(n: ArrayLike<number>, heading: number): number[] {
  const fx = Math.cos(heading), fy = Math.sin(heading);
  // L'avant, ramené dans le plan du sol ; la gauche complète le repère.
  const k = fx * n[0] + fy * n[1];
  let x0 = fx - k * n[0], x1 = fy - k * n[1], x2 = -k * n[2];
  const l = Math.hypot(x0, x1, x2) || 1;
  x0 /= l;
  x1 /= l;
  x2 /= l;
  const y0 = n[1] * x2 - n[2] * x1, y1 = n[2] * x0 - n[0] * x2, y2 = n[0] * x1 - n[1] * x0;
  // La matrice (x, y, n) en quaternion.
  const m00 = x0, m10 = x1, m20 = x2, m01 = y0, m11 = y1, m21 = y2, m02 = n[0], m12 = n[1], m22 = n[2];
  const t = m00 + m11 + m22;
  let q: number[];
  if (t > 0) {
    const s = 2 * Math.sqrt(t + 1);
    q = [0.25 * s, (m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s];
  } else if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    q = [(m21 - m12) / s, 0.25 * s, (m01 + m10) / s, (m02 + m20) / s];
  } else if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    q = [(m02 - m20) / s, (m01 + m10) / s, 0.25 * s, (m12 + m21) / s];
  } else {
    const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
    q = [(m10 - m01) / s, (m02 + m20) / s, (m12 + m21) / s, 0.25 * s];
  }
  return normalizeQuat(q);
}

/** Une interpolation sphérique approchée (normalisée), dans `out` : entre deux pas, l'angle est petit. */
export function nlerp(out: number[], a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number, s: number): number[] {
  const d = a[ai] * b[bi] + a[ai + 1] * b[bi + 1] + a[ai + 2] * b[bi + 2] + a[ai + 3] * b[bi + 3];
  const k = d < 0 ? -s : s;
  for (let i = 0; i < 4; i++) out[i] = (1 - s) * a[ai + i] + k * b[bi + i];
  return normalizeQuat(out);
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const smoothstep = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
