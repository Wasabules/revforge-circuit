// Deux boîtes arrondies (deux voitures) : l'axe séparateur le plus mince de leurs cœurs, puis les points de contact, par découpe de la face
// touchée (ou le point le plus proche de deux arêtes). Rien n'alloue.
import type { Body } from './body.ts';
import type { RoundBox } from './shapes.ts';
import type { Solver } from './solver.ts';

const ca = new Float64Array(3), cb = new Float64Array(3);
const t = new Float64Array(3), R = new Float64Array(9), AR = new Float64Array(9);
const ha = new Float64Array(3), hb = new Float64Array(3);
const poly = new Float64Array(3 * 16), next = new Float64Array(3 * 16);

function centre(out: Float64Array, body: Body, box: RoundBox): void {
  const a = body.axes, p = body.position, c = box.c;
  for (let i = 0; i < 3; i++) out[i] = p[i] + a[i] * c[0] + a[3 + i] * c[1] + a[6 + i] * c[2];
}

/** Ajoute les contacts de deux boîtes ; `margin` : l'écart au-dessous duquel un contact est annoncé. */
export function boxOnBox(solver: Solver, A: Body, boxA: RoundBox, B: Body, boxB: RoundBox, margin: number, friction: number, restitution: number): void {
  centre(ca, A, boxA);
  centre(cb, B, boxB);
  const round = boxA.r + boxB.r;
  for (let i = 0; i < 3; i++) {
    ha[i] = boxA.h[i] - boxA.r;
    hb[i] = boxB.h[i] - boxB.r;
  }
  const a = A.axes, b = B.axes;
  const dx = cb[0] - ca[0], dy = cb[1] - ca[1], dz = cb[2] - ca[2];
  for (let i = 0; i < 3; i++) {
    t[i] = dx * a[3 * i] + dy * a[3 * i + 1] + dz * a[3 * i + 2];
    for (let j = 0; j < 3; j++) {
      const r = a[3 * i] * b[3 * j] + a[3 * i + 1] * b[3 * j + 1] + a[3 * i + 2] * b[3 * j + 2];
      R[3 * i + j] = r;
      AR[3 * i + j] = Math.abs(r) + 1e-7;
    }
  }
  const limit = round + margin;
  let best = -Infinity, kind = -1;
  // Les faces de A, puis celles de B.
  for (let i = 0; i < 3; i++) {
    const s = Math.abs(t[i]) - (ha[i] + hb[0] * AR[3 * i] + hb[1] * AR[3 * i + 1] + hb[2] * AR[3 * i + 2]);
    if (s > limit) return;
    if (s > best) {
      best = s;
      kind = i;
    }
  }
  for (let j = 0; j < 3; j++) {
    const d = t[0] * R[j] + t[1] * R[3 + j] + t[2] * R[6 + j];
    const s = Math.abs(d) - (hb[j] + ha[0] * AR[j] + ha[1] * AR[3 + j] + ha[2] * AR[6 + j]);
    if (s > limit) return;
    // Une face de B ne l'emporte que nettement : le choix ne bat pas d'un pas à l'autre.
    if (s > best + 0.01) {
      best = s;
      kind = 3 + j;
    }
  }
  // Les arêtes.
  let edge = -1, ex = 0, ey = 0, ez = 0;
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const l = Math.sqrt(Math.max(1 - R[3 * i + j] * R[3 * i + j], 0));
      if (l < 1e-3) continue;
      const i1 = (i + 1) % 3, i2 = (i + 2) % 3, j1 = (j + 1) % 3, j2 = (j + 2) % 3;
      const d = t[i2] * R[3 * i1 + j] - t[i1] * R[3 * i2 + j];
      const s = (Math.abs(d) - (ha[i1] * AR[3 * i2 + j] + ha[i2] * AR[3 * i1 + j] + hb[j1] * AR[3 * i + j2] + hb[j2] * AR[3 * i + j1])) / l;
      if (s > limit) return;
      if (s > best + 0.02) {
        best = s;
        edge = 3 * i + j;
        // L'axe : a_i × b_j, de A vers B.
        const ox = a[3 * i + 1] * b[3 * j + 2] - a[3 * i + 2] * b[3 * j + 1], oy = a[3 * i + 2] * b[3 * j] - a[3 * i] * b[3 * j + 2], oz = a[3 * i] * b[3 * j + 1] - a[3 * i + 1] * b[3 * j];
        const sign = ox * dx + oy * dy + oz * dz > 0 ? 1 / l : -1 / l;
        ex = ox * sign;
        ey = oy * sign;
        ez = oz * sign;
      }
    }
  }
  if (edge >= 0) {
    const i = Math.floor(edge / 3), j = edge % 3;
    // Le point de chaque arête le plus loin dans la direction de l'autre.
    let px = ca[0], py = ca[1], pz = ca[2], qx = cb[0], qy = cb[1], qz = cb[2];
    for (let k = 0; k < 3; k++) {
      if (k !== i) {
        const s = a[3 * k] * ex + a[3 * k + 1] * ey + a[3 * k + 2] * ez > 0 ? ha[k] : -ha[k];
        px += a[3 * k] * s;
        py += a[3 * k + 1] * s;
        pz += a[3 * k + 2] * s;
      }
      if (k !== j) {
        const s = b[3 * k] * ex + b[3 * k + 1] * ey + b[3 * k + 2] * ez > 0 ? -hb[k] : hb[k];
        qx += b[3 * k] * s;
        qy += b[3 * k + 1] * s;
        qz += b[3 * k + 2] * s;
      }
    }
    const ux = a[3 * i], uy = a[3 * i + 1], uz = a[3 * i + 2], vx = b[3 * j], vy = b[3 * j + 1], vz = b[3 * j + 2];
    const wx = px - qx, wy = py - qy, wz = pz - qz;
    const uv = ux * vx + uy * vy + uz * vz, uw = ux * wx + uy * wy + uz * wz, vw = vx * wx + vy * wy + vz * wz;
    const den = 1 - uv * uv;
    const s = den > 1e-6 ? (uv * vw - uw) / den : 0, r = den > 1e-6 ? (vw - uv * uw) / den : 0;
    const mx = 0.5 * (px + ux * s + qx + vx * r), my = 0.5 * (py + uy * s + qy + vy * r), mz = 0.5 * (pz + uz * s + qz + vz * r);
    // La normale du solveur va de B vers A.
    solver.add(A, B, mx, my, mz, -ex, -ey, -ez, round - best, friction, restitution);
    return;
  }
  // Une face : la boîte de référence, l'autre donne sa face la plus opposée, découpée aux côtés de la première.
  const onA = kind < 3;
  const f = onA ? kind : kind - 3;
  const ref = onA ? a : b, inc = onA ? b : a;
  const rc = onA ? ca : cb, ic = onA ? cb : ca;
  const rh = onA ? ha : hb, ih = onA ? hb : ha;
  let nx = ref[3 * f], ny = ref[3 * f + 1], nz = ref[3 * f + 2];
  const toward = (ic[0] - rc[0]) * nx + (ic[1] - rc[1]) * ny + (ic[2] - rc[2]) * nz;
  if (toward < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  let m = 0, worst = Infinity, sign = 1;
  for (let k = 0; k < 3; k++) {
    const d = inc[3 * k] * nx + inc[3 * k + 1] * ny + inc[3 * k + 2] * nz;
    if (-Math.abs(d) < worst) {
      worst = -Math.abs(d);
      m = k;
      sign = d > 0 ? -1 : 1;
    }
  }
  const m1 = (m + 1) % 3, m2 = (m + 2) % 3;
  let count = 4;
  for (let k = 0; k < 4; k++) {
    const s1 = k === 0 || k === 3 ? 1 : -1, s2 = k < 2 ? 1 : -1;
    for (let i = 0; i < 3; i++) poly[3 * k + i] = ic[i] + inc[3 * m + i] * sign * ih[m] + inc[3 * m1 + i] * s1 * ih[m1] + inc[3 * m2 + i] * s2 * ih[m2];
  }
  let src = poly, dst = next;
  for (let side = 0; side < 4 && count > 0; side++) {
    const axis = (f + 1 + (side >> 1)) % 3, dir = side & 1 ? -1 : 1;
    const px = ref[3 * axis] * dir, py = ref[3 * axis + 1] * dir, pz = ref[3 * axis + 2] * dir;
    const off = rc[0] * px + rc[1] * py + rc[2] * pz + rh[axis] + round;
    let out = 0;
    for (let k = 0; k < count; k++) {
      const j = (k + 1) % count;
      const d0 = src[3 * k] * px + src[3 * k + 1] * py + src[3 * k + 2] * pz - off;
      const d1 = src[3 * j] * px + src[3 * j + 1] * py + src[3 * j + 2] * pz - off;
      if (d0 <= 0 && out < 15) {
        dst[3 * out] = src[3 * k];
        dst[3 * out + 1] = src[3 * k + 1];
        dst[3 * out + 2] = src[3 * k + 2];
        out++;
      }
      if (d0 * d1 < 0 && out < 15) {
        const s = d0 / (d0 - d1);
        for (let i = 0; i < 3; i++) dst[3 * out + i] = src[3 * k + i] + s * (src[3 * j + i] - src[3 * k + i]);
        out++;
      }
    }
    count = out;
    const swap = src;
    src = dst;
    dst = swap;
  }
  const face = rc[0] * nx + rc[1] * ny + rc[2] * nz + rh[f];
  const toA = onA ? -1 : 1;
  for (let k = 0; k < count; k++) {
    const d = src[3 * k] * nx + src[3 * k + 1] * ny + src[3 * k + 2] * nz - face;
    const depth = round - d;
    if (depth < -margin) continue;
    const back = 0.5 * d;
    solver.add(A, B, src[3 * k] - nx * back, src[3 * k + 1] - ny * back, src[3 * k + 2] - nz * back, nx * toA, ny * toA, nz * toA, depth, friction, restitution);
  }
}
