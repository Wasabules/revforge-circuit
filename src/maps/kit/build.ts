// Ce que les cartes ont en commun : la route à suivre, le retour sur la piste, les murs qui longent une route, les objets semés.
import type { GameMap, GroundSample, MapId, Pose, Post, Prop, Route, Wall } from '../types.ts';
import type { Ground } from './ground.ts';
import type { Road } from './road.ts';
import { clamp } from './num.ts';

export const newSample = (): GroundSample => ({ height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 });

export interface RouteOptions {
  from?: number;
  to?: number;
  step?: number;
  /** Les portes du chronomètre (abscisses). */
  gates: readonly number[];
  /** Parcourue à rebours. */
  reverse?: boolean;
}

/** Le tracé moyen d'une route, entre deux abscisses. */
export function routeOf(road: Road, o: RouteOptions): Route {
  const from = o.from ?? 0, to = o.to ?? road.length;
  const n = Math.max(2, Math.round((to - from) / (o.step ?? 4)));
  const count = road.closed ? n : n + 1;
  const line: Route['line'] = [];
  const halfWidth = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const s = from + ((to - from) * (o.reverse ? count - 1 - i : i)) / n;
    line.push(road.point(s));
    halfWidth[i] = Math.min(road.widths(s, 1).half, road.widths(s, -1).half);
  }
  const index = (s: number): number => {
    const i = Math.round(((s - from) / (to - from)) * n);
    return road.closed ? ((i % n) + n) % n : clamp(o.reverse ? count - 1 - i : i, 0, count - 1);
  };
  return { line, closed: road.closed, halfWidth, gates: o.gates.map(index) };
}

/** Le retour sur une route : le point le plus proche de son tracé, dans son sens. */
export function rescueOn(route: Route): (x: number, y: number) => Pose {
  const { line, closed } = route;
  return (x, y) => {
    let best = Infinity, at = 0;
    for (let i = 0; i < line.length; i++) {
      const dx = line[i][0] - x, dy = line[i][1] - y;
      const d = dx * dx + dy * dy;
      if (d < best) {
        best = d;
        at = i;
      }
    }
    // Pas tout au bout d'une route ouverte : il faut de quoi repartir.
    if (!closed) at = Math.min(at, line.length - 4);
    const a = line[closed ? (at + line.length - 1) % line.length : Math.max(0, at - 1)], b = line[closed ? (at + 1) % line.length : at + 1];
    return { position: [line[at][0], line[at][1], line[at][2]], heading: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  };
}

export interface WallRun {
  road: Road;
  side: 1 | -1;
  s0: number;
  s1: number;
  /** L'écart à l'axe (m), constant ou le long de s. */
  offset: number | ((s: number) => number);
  kind: Wall['kind'];
  height: number;
  thickness?: number;
  step?: number;
}

/** Un mur qui longe une route, posé sur le sol. */
export function wallAlong(ground: Ground, w: WallRun): Wall {
  const n = Math.max(1, Math.round((w.s1 - w.s0) / (w.step ?? 4)));
  const points: Wall['points'] = [];
  for (let i = 0; i <= n; i++) {
    const s = w.s0 + ((w.s1 - w.s0) * i) / n;
    const d = w.side * (typeof w.offset === 'number' ? w.offset : w.offset(s));
    const [x, y] = w.road.point(s, d);
    points.push([x, y, ground.height(x, y)]);
  }
  return { points, closed: false, height: w.height, thickness: w.thickness ?? 0.2, kind: w.kind };
}

/** Un mur donné par ses points au sol. */
export function wallThrough(ground: Ground, pts: readonly (readonly [number, number])[], o: { kind: Wall['kind']; height: number; thickness?: number; closed?: boolean; step?: number }): Wall {
  const points: Wall['points'] = [];
  const n = o.closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const k = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / (o.step ?? 4)));
    for (let j = 0; j < k; j++) {
      const x = a[0] + ((b[0] - a[0]) * j) / k, y = a[1] + ((b[1] - a[1]) * j) / k;
      points.push([x, y, ground.height(x, y)]);
    }
  }
  if (!o.closed) {
    const e = pts[pts.length - 1];
    points.push([e[0], e[1], ground.height(e[0], e[1])]);
  }
  return { points, closed: o.closed ?? false, height: o.height, thickness: o.thickness ?? 0.2, kind: o.kind };
}

/** Une pose sur une route : l'abscisse, l'écart à l'axe ; `back` : à rebours. */
export function poseOn(ground: Ground, road: Road, s: number, d = 0, back = false): Pose {
  const [x, y] = road.point(s, d);
  return { position: [x, y, ground.height(x, y)], heading: road.heading(s) + (back ? Math.PI : 0) };
}

export const propAt = (ground: Ground, x: number, y: number, heading: number, kind: Prop['kind']): Prop => ({ kind, pose: { position: [x, y, ground.height(x, y)], heading } });
export const postAt = (ground: Ground, x: number, y: number, radius: number, height: number): Post => ({ at: [x, y, ground.height(x, y)], radius, height });

/** La carte complète ; ce que le décor lit en plus du contrat. */
export interface BuiltMap extends GameMap {
  groundModel: Ground;
}

export function finishMap(id: MapId, ground: Ground, o: Omit<GameMap, 'id' | 'ground'>): BuiltMap {
  return { id, ground: (x, y, out) => ground.sample(x, y, out), groundModel: ground, ...o };
}

/** Un bâtiment : son emprise, que la carte change en mur, et de quoi le dessiner. */
export interface Block {
  kind: string;
  x: number;
  y: number;
  heading: number;
  l: number;
  w: number;
  h: number;
  seed: number;
}

/** Le mur fermé d'une emprise. */
export function blockWall(ground: Ground, b: Block): Wall {
  const c = Math.cos(b.heading), s = Math.sin(b.heading);
  const P = (u: number, v: number): [number, number] => [b.x + c * u - s * v, b.y + s * u + c * v];
  return wallThrough(ground, [P(-b.l / 2, -b.w / 2), P(b.l / 2, -b.w / 2), P(b.l / 2, b.w / 2), P(-b.l / 2, b.w / 2)], { kind: 'building', height: b.h, thickness: 0.2, closed: true });
}
