// La peinture au sol de Ville-Basse : lignes, passages, flèches, ralentisseurs, d'après le plan.
import type { Mark } from '../scene/urban.ts';
import type { Streets } from '../kit/blocks.ts';
import { CROSSINGS, JUNCTIONS, ROUNDABOUT, STREETS, TABLES, junctionDistance, onStreet, street } from './plan.ts';

export function villeMarks(streets: Streets, start: { x: number; y: number; heading: number }): Mark[] {
  const out: Mark[] = [];
  const inStreet = (x: number, y: number, gap: number): boolean => streets.distance(x, y) > gap;
  for (const s of STREETS) {
    if (s.surface === 'cobble') continue;
    const along = s.axis === 'x' ? 0 : Math.PI / 2;
    const lanes = s.id === 'boulevard' ? [5.2, -5.2] : [0];
    for (const d of lanes) for (let t = s.a + 4; t < s.b - 2; t += 6.5) {
      const [x, y] = onStreet(s, t, d);
      if (junctionDistance(s, t) < 12 || !inStreet(x, y, 1.5)) continue;
      if (TABLES.some((q) => Math.hypot(q.x - x, q.y - y) < q.length / 2 + 2)) continue;
      out.push({ x, y, heading: along, length: 2.6, width: 0.13 });
    }
    // Près d'un carrefour, la ligne est continue.
    if (s.id !== 'boulevard') for (const j of JUNCTIONS) if (j.v === s || j.h === s) for (const sign of [1, -1] as const) {
      const other = s.axis === 'x' ? j.v : j.h, at = (s.axis === 'x' ? j.x : j.y) + sign * (other.half + 16.5);
      if (at < s.a + 4 || at > s.b - 4 || (j.x === ROUNDABOUT.x && j.y === 0)) continue;
      const [x, y] = onStreet(s, at, 0);
      if (junctionDistance(s, at) > 11) out.push({ x, y, heading: along, length: 9, width: 0.13 });
    }
    if (s.id === 'boulevard') for (let t = 60; t < 800; t += 1) {
      // Les flèches, avant chaque carrefour.
      const d = junctionDistance(s, t);
      if (Math.abs(d - 24) > 0.5) continue;
      for (const sign of [1, -1] as const) {
        // Vers le carrefour : à droite de l'axe en allant vers l'est.
        const j = JUNCTIONS.find((q) => q.h === s && Math.abs(Math.abs(q.x - t) - 24 - q.v.half) < 2);
        if (!j || Math.sign(j.x - t) !== sign) continue;
        for (const lane of [3.4, 7]) {
          const y = -sign * lane, h = sign > 0 ? 0 : Math.PI;
          out.push({ x: t - sign * 0.9, y, heading: h, length: 2.6, width: 0.16 }, { x: t + sign * 1.1, y, heading: h, length: 1.4, width: 0.62, tip: true });
        }
      }
    }
  }
  for (const c of CROSSINGS) {
    const s = street(c.street);
    const heading = Math.atan2(c.ey, c.ex);
    for (let d = -c.half + 0.55; d <= c.half - 0.5; d += 1) {
      const x = c.x - c.ey * d, y = c.y + c.ex * d;
      if (inStreet(x, y, 0.25)) out.push({ x, y, heading, length: c.width, width: 0.5 });
    }
    // La ligne d'arrêt, dans la voie qui arrive.
    const j = JUNCTIONS.reduce((a, b) => (Math.hypot(a.x - c.x, a.y - c.y) < Math.hypot(b.x - c.x, b.y - c.y) ? a : b));
    const toward = Math.sign((j.x - c.x) * c.ex + (j.y - c.y) * c.ey) || 1;
    const hx = c.ex * toward, hy = c.ey * toward;
    if (s.surface === 'cobble') continue;
    const w = s.id === 'boulevard' ? 7 : c.half - 0.5, mid = s.id === 'boulevard' ? 5.2 : c.half / 2 + 0.1;
    const x = c.x - hx * 2.6 + hy * mid, y = c.y - hy * 2.6 - hx * mid;
    if (j.x === ROUNDABOUT.x && j.y === 0) {
      for (let k = -3; k <= 3; k++) out.push({ x: ROUNDABOUT.x - (ROUNDABOUT.outer - 0.4) * hx + hy * (mid + k), y: ROUNDABOUT.y - (ROUNDABOUT.outer - 0.4) * hy - hx * (mid + k), heading, length: 0.45, width: 0.5 });
    } else out.push({ x, y, heading, length: 0.45, width: w - 0.3 });
  }
  // Les triangles des ralentisseurs, sur chaque rampe.
  for (const q of TABLES) for (const sign of [1, -1] as const) for (let k = 0; k < 3; k++) {
    const d = (k - 1) * (q.half * 0.55), u = -sign * (q.length / 2 - q.ramp / 2 + 0.05);
    out.push({ x: q.x + q.ex * u - q.ey * d, y: q.y + q.ey * u + q.ex * d, heading: Math.atan2(q.ey * sign, q.ex * sign), length: q.ramp + 0.1, width: 1, tip: true });
  }
  // Le départ : un damier en travers de la voie.
  const c = Math.cos(start.heading), n = Math.sin(start.heading);
  for (let i = 0; i < 2; i++) for (let k = 0; k < 14; k++) if ((i + k) % 2 === 0) {
    const u = 0.5 * (i - 0.5), v = -3.25 + 0.5 * k;
    out.push({ x: start.x + c * u - n * v, y: start.y + n * u + c * v, heading: start.heading, length: 0.5, width: 0.5 });
  }
  return out;
}
