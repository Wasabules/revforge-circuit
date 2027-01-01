// Le passage de roue, tiré de la physique : le plus petit cercle (relevé) qui laisse passer la roue sur tout son débattement et tout son
// braquage, au droit de la tôle ; et la doublure, plus large, sous l'aile.
import type { CarPhysics } from '../physics.ts';
import { tyreRadiusAt } from '../wheel/tyre.ts';

export interface Arch {
  axle: 0 | 1;
  x: number;
  /** Hauteur de la roue à l'équilibre, relèvement du cercle, rayon de l'ouverture. */
  wheelZ: number;
  raise: number;
  radius: number;
  /** Le retour de la tôle vers l'intérieur (m) : il reste dehors du pneu. */
  lip: number;
  /** La doublure : rayon, relèvement, et jusqu'où elle va vers l'intérieur (y). */
  linerRadius: number;
  linerRaise: number;
  innerY: number;
  /** Jusqu'où va la doublure dans la direction `t` (0 : vers l'avant, π/2 : en haut) : la roue braquée balaie moins large vers le haut. */
  inner: (t: number) => number;
}

/** Le jeu entre le pneu et la tôle à la pire position (m), et avec la doublure. */
const CLEAR = 0.005;
const LINER_CLEAR = 0.008;

/** `room` : ce que l'ouverture monte de plus que le débattement ne demande (m). */
export function archOf(p: CarPhysics, axle: 0 | 1, room = 0): Arch {
  const R = p.tyreRadius[axle], w = p.tyreWidth[axle], rim = p.rimRadius[axle];
  const d = p.width / 2 - p.halfTrack[axle];
  const inset = d - w / 2;
  const lip = Math.min(0.018, Math.max(inset - 0.003, 0.004));
  const d0 = Math.max(d - 0.006 - lip, w / 2 + 0.002), d1 = d + 0.004;
  const radiusAt = tyreRadiusAt(R, w, rim);
  const steers = axle === 0 ? Array.from({ length: 15 }, (_, k) => (p.maxSteer * k) / 14) : [0];
  // Les points du pneu au droit de la tôle, roue à la pleine compression : (x, z) depuis le centre à l'équilibre.
  const pts: [number, number][] = [];
  for (const s of steers) {
    const c = Math.cos(s), n = Math.sin(s);
    for (let i = -20; i <= 20; i++) {
      const a = (w / 2) * (i / 20);
      const r = radiusAt(a);
      if (r <= 0) continue;
      for (let k = 0; k <= 90; k++) {
        const ang = (2 * Math.PI * k) / 90;
        const u = r * Math.cos(ang), z = r * Math.sin(ang);
        const x = u * c - a * n, y = u * n + a * c;
        if (y < d0 - 0.003 || y > d1) continue;
        pts.push([Math.abs(x), z]);
      }
    }
  }
  const bump = p.bump[axle];
  // Le cercle relevé : le meilleur compromis entre le jeu du dessus et celui des côtés.
  let best = { cost: Infinity, raise: 0, radius: R };
  for (let k = 0; k <= 24; k++) {
    const raise = (bump * 1.1 * k) / 24;
    let r = R + 0.026;
    for (const [x, z] of pts) {
      const up = z + bump - raise;
      r = Math.max(r, (up > 0 ? Math.hypot(x, up) : x) + CLEAR);
    }
    const cost = raise + r + 0.9 * r;
    if (cost < best.cost) best = { cost, raise, radius: r };
  }
  const reach = Math.hypot(R - 0.012, w / 2) + LINER_CLEAR;
  const lock = axle === 0 ? p.maxSteer : 0;
  const sweep = axle === 0 ? R * Math.sin(p.maxSteer) + (w / 2) * Math.cos(p.maxSteer) : w / 2;
  return {
    axle,
    x: p.axleX[axle],
    wheelZ: p.wheelZ[axle],
    raise: best.raise + room,
    radius: best.radius,
    lip,
    linerRadius: reach,
    linerRaise: bump + room,
    innerY: p.halfTrack[axle] - sweep - 0.02,
    inner: (t) => p.halfTrack[axle] - (R * Math.abs(Math.cos(t)) * Math.sin(lock) + (w / 2) * (Math.abs(Math.cos(t)) * Math.cos(lock) + 1 - Math.abs(Math.cos(t)))) - 0.022,
  };
}

/** La distance signée au bord de l'ouverture dans le plan de la roue : négative dans l'ouverture (qui descend jusqu'au sol). */
export function archDistance(a: Arch): (x: number, z: number) => number {
  const zc = a.wheelZ + a.raise;
  return (x, z) => Math.hypot(x - a.x, Math.max(z - zc, 0)) - a.radius;
}
