// Les volumes : des fonctions de l'espace, négatives dedans, positives dehors, à peu près des distances (m). On les combine par des
// minimums et des maximums fondus (polynôme cubique, C2 : les reflets passent d'une surface à l'autre sans cassure).

export type Field = (x: number, y: number, z: number) => number;

/** L'union fondue : k est la largeur du raccord (un congé de rayon ≈ 0,57·k entre deux plans à angle droit). */
export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return a < b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (h * h * h * k) / 6;
}
/** L'intersection fondue. */
export function smax(a: number, b: number, k: number): number {
  if (k <= 0) return a > b ? a : b;
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * h * k) / 6;
}

/** La distance signée à un polygone convexe ou non (points dans l'ordre), ses coins arrondis de r : négative dedans. */
export function polygon(points: readonly (readonly [number, number])[], r = 0): (a: number, b: number) => number {
  const p = points;
  const n = p.length;
  // Le polygone rétréci de r, puis gonflé : les coins convexes s'arrondissent sans que les bords bougent.
  const shrunk = r > 0 ? inset(p, r) : p;
  return (a, b) => {
    let d = Infinity;
    let inside = false;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [ax, ay] = shrunk[i], [bx, by] = shrunk[j];
      const ex = bx - ax, ey = by - ay;
      const wx = a - ax, wy = b - ay;
      const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1)));
      const dx = wx - ex * t, dy = wy - ey * t;
      d = Math.min(d, dx * dx + dy * dy);
      if (ay > b !== by > b && a < ((bx - ax) * (b - ay)) / (by - ay) + ax) inside = !inside;
    }
    return (inside ? -1 : 1) * Math.sqrt(d) - r;
  };
}

/** Un polygone décalé vers l'intérieur de r, coin par coin. */
export function inset(p: readonly (readonly [number, number])[], r: number): [number, number][] {
  const n = p.length;
  let area = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area += p[j][0] * p[i][1] - p[i][0] * p[j][1];
  const s = area > 0 ? 1 : -1;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    let n1x = -(b[1] - a[1]), n1y = b[0] - a[0], n2x = -(c[1] - b[1]), n2y = c[0] - b[0];
    const l1 = Math.hypot(n1x, n1y) || 1, l2 = Math.hypot(n2x, n2y) || 1;
    n1x *= s / l1; n1y *= s / l1; n2x *= s / l2; n2y *= s / l2;
    let mx = n1x + n2x, my = n1y + n2y;
    const ml = mx * mx + my * my || 1;
    const k = Math.min((2 * r) / ml, 4 * r);
    mx *= k; my *= k;
    out.push([b[0] + mx, b[1] + my]);
  }
  return out;
}
