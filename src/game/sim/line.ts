// La trajectoire des adversaires : la ligne de moindre courbure dans la largeur roulable, et la vitesse que permettent ses virages.
import type { GameMap, GroundSample, Route } from '../../maps/types.ts';
import { groundSample } from '../physics/wheelGround.ts';

export interface RacingLine {
  n: number;
  closed: boolean;
  x: Float64Array;
  y: Float64Array;
  /** La distance au point suivant, et la vitesse visée (m/s) à chaque point. */
  ds: Float64Array;
  speed: Float64Array;
  /** Vers la gauche du tracé, et la demi-largeur. */
  nx: Float64Array;
  ny: Float64Array;
  half: Float64Array;
  /** L'adhérence à chaque point, celle du revêtement comprise (1 : l'enrobé sec). */
  grip: Float64Array;
}

const LATERAL = 7.2;
const BRAKING = 5.5;
const TOP = 62;
const SIDE_MARGIN = 1.7;
const SURFACE_GRIP: Readonly<Record<string, number>> = { asphalt: 1, rumbleStrip: 0.95, kerb: 0.9, smoothFloor: 0.95, grass: 0.4, gravel: 0.62, gravelTrap: 0.4 };

/** `pace` : ce que les voitures tiennent, face à une bonne routière sur l'enrobé sec (1). `tenue` : ce que le style et les pneus ajoutent à chaque sol. */
export function racingLine(map: GameMap, route: Route, skill = 1, tenue: (g: GroundSample) => number = () => 1): RacingLine {
  const { line, closed, halfWidth } = route;
  const n = line.length;
  const at = (k: number): number => (closed ? (k + n) % n : Math.max(0, Math.min(n - 1, k)));
  const nx = new Float64Array(n), ny = new Float64Array(n), o = new Float64Array(n), half = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const a = line[at(k - 1)], b = line[at(k + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    nx[k] = -(b[1] - a[1]) / l;
    ny[k] = (b[0] - a[0]) / l;
    half[k] = halfWidth[k];
  }
  const x = new Float64Array(n), y = new Float64Array(n);
  const place = (k: number): void => {
    x[k] = line[k][0] + nx[k] * o[k];
    y[k] = line[k][1] + ny[k] * o[k];
  };
  for (let k = 0; k < n; k++) place(k);
  // La ligne qui plie le moins : chaque point va vers la cubique de ses quatre voisins, dans la piste.
  for (let it = 0; it < 400; it++) {
    for (let k = 0; k < n; k++) {
      if (!closed && (k < 2 || k > n - 3)) continue;
      const a = at(k - 2), b = at(k - 1), c = at(k + 1), d = at(k + 2);
      const tx = (-x[a] + 4 * x[b] + 4 * x[c] - x[d]) / 6, ty = (-y[a] + 4 * y[b] + 4 * y[c] - y[d]) / 6;
      const lim = Math.max(half[k] - SIDE_MARGIN, 0);
      const want = o[k] + 1.2 * ((tx - x[k]) * nx[k] + (ty - y[k]) * ny[k]);
      o[k] = Math.max(-lim, Math.min(lim, want));
      place(k);
    }
  }
  const ds = new Float64Array(n), speed = new Float64Array(n).fill(TOP);
  for (let k = 0; k < n; k++) {
    const c = at(k + 1);
    ds[k] = Math.hypot(x[c] - x[k], y[c] - y[k]);
  }
  const g = groundSample();
  const curvature = new Float64Array(n), grips = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const a = at(k - 2), c = at(k + 2);
    const ax = x[k] - x[a], ay = y[k] - y[a], bx = x[c] - x[k], by = y[c] - y[k];
    const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by), lc = Math.hypot(x[c] - x[a], y[c] - y[a]);
    curvature[k] = la * lb * lc > 1e-6 ? (2 * Math.abs(ax * by - ay * bx)) / (la * lb * lc) : 0;
  }
  for (let k = 0; k < n; k++) {
    const kappa = Math.max(curvature[at(k - 1)], curvature[k], curvature[at(k + 1)], 1e-4);
    map.ground(x[k], y[k], g);
    const grip = (grips[k] = (SURFACE_GRIP[g.surface] ?? 1) * g.grip * tenue(g));
    speed[k] = Math.min(TOP, Math.sqrt((LATERAL * skill * grip) / kappa));
  }
  if (!closed) speed[n - 1] = Math.min(speed[n - 1], 12);
  // Assez tôt pour freiner : deux passes à rebours (la boucle).
  for (let pass = 0; pass < 2; pass++) {
    for (let k = n - 1; k >= 0; k--) {
      if (!closed && k === n - 1) continue;
      const c = at(k + 1);
      map.ground(x[k], y[k], g);
      const grip = (SURFACE_GRIP[g.surface] ?? 1) * g.grip * tenue(g);
      speed[k] = Math.min(speed[k], Math.sqrt(speed[c] * speed[c] + 2 * BRAKING * skill * grip * ds[k]));
    }
  }
  return { n, closed, x, y, ds, speed, nx, ny, half, grip: grips };
}
