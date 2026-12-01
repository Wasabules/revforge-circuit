// Le Centre d'essais : un anneau de vitesse relevé, et dans son creux des pistes d'épreuve. Pavés, tôle ondulée, bosses déphasées, dos d'âne,
// demi-chaussée mouillée, rampes de 12, 20 et 30 %, et l'évitement ISO 3888-2 à sa géométrie. Le creux est un plan exact.
import { align, cornersToPieces, type Corner } from '../kit/align.ts';
import { areaDistance, areaPad, type AreaSpec } from '../kit/areas.ts';
import { finishMap, poseOn, propAt, rescueOn, routeOf, wallAlong, wallThrough, type BuiltMap } from '../kit/build.ts';
import { Ground, type Pad } from '../kit/ground.ts';
import { Cobbles, Corrugation, Humps, Lane, Twist } from '../kit/lanes.ts';
import { clamp, fbm, plateau, smooth } from '../kit/num.ts';
import { Road } from '../kit/road.ts';
import { scatter, clearance } from '../kit/scatter.ts';
import { Terrain, bakeHeights } from '../kit/terrain.ts';
import type { Plant } from '../scene/plants.ts';
import type { Prop, Route, Wall } from '../types.ts';

export const GROUNDS_BOX = { x0: -896, x1: 896, y0: -704, y1: 704 };
/** L'anneau : deux droites, deux virages relevés. */
export const RING = { straight: 260, radius: 170, half: 6, bank: 0.5, ease: 110 };

export const LANES = {
  plain: 130, comfort: 100, twist: 70, iso: 22, split: -26, ramp12: -62, ramp20: -90, ramp30: -118,
} as const;
export const RAMPS = [{ y: LANES.ramp12, grade: 0.12 }, { y: LANES.ramp20, grade: 0.2 }, { y: LANES.ramp30, grade: 0.3 }] as const;
export const RAMP_HEIGHT = 4.5;

export const COBBLES = { x0: -215, x1: -5 };
export const WASHBOARD = { x0: 30, x1: 150, height: 0.024, pitch: 0.7 };
export const TWIST = { x0: -210, x1: -30, height: 0.05, pitch: 7 };
export const HUMPS = [{ u: 12, length: 3.6, height: 0.08, ramp: 1.8 }, { u: 58, length: 4.4, height: 0.1, ramp: 1.3 }, { u: 112, length: 6.5, height: 0.12, ramp: 2.2 }] as const;
export const HUMPS_X = 30;

/** L'évitement ISO 3888-2 (docs/modele.md) pour une largeur de voiture W : [longueur, largeur, bord droit], le repère au bord droit du premier. */
export const ISO_W = 1.8;
export function isoLanes(w: number): { x: number; length: number; right: number; width: number }[] {
  const b1 = 1.1 * w + 0.25, b3 = w + 1, b5 = Math.max(3, 1.3 * w + 0.25);
  return [
    { x: 0, length: 12, right: 0, width: b1 },
    { x: 25.5, length: 11, right: b1 + 1, width: b3 },
    // Le cinquième couloir est aligné à gauche sur le premier.
    { x: 49, length: 12, right: b1 - b5, width: b5 },
  ];
}
export const ISO_AT = { x: -30, y: LANES.iso - 1.1 };

export const AREAS: readonly AreaSpec[] = [
  {
    surface: 'asphalt', look: 'asphalt', fillet: 12,
    shapes: [
      { kind: 'rect', x: -250, y: 6, hx: 11, hy: 136, r: 8 },
      { kind: 'rect', x: 250, y: 6, hx: 11, hy: 136, r: 8 },
      { kind: 'rect', x: 0, y: LANES.plain, hx: 250, hy: 5 },
      { kind: 'rect', x: 0, y: LANES.comfort, hx: 250, hy: 4 },
      { kind: 'rect', x: 0, y: LANES.twist, hx: 250, hy: 4 },
      { kind: 'rect', x: 0, y: LANES.iso, hx: 250, hy: 18 },
      { kind: 'rect', x: 0, y: LANES.split, hx: 250, hy: 6 },
      { kind: 'rect', x: 0, y: LANES.ramp12, hx: 250, hy: 3.5 },
      { kind: 'rect', x: 0, y: LANES.ramp20, hx: 250, hy: 3.5 },
      { kind: 'rect', x: 0, y: LANES.ramp30, hx: 250, hy: 3.5 },
      // L'accès à l'anneau.
      { kind: 'rect', x: -110, y: 148, hx: 6, hy: 20 },
    ],
  },
  { surface: 'asphalt', look: 'concrete', shapes: [{ kind: 'rect', x: (COBBLES.x0 + COBBLES.x1) / 2, y: LANES.comfort, hx: (COBBLES.x1 - COBBLES.x0) / 2, hy: 2.6 }] },
  { surface: 'asphalt', look: 'concrete', shapes: [{ kind: 'rect', x: (WASHBOARD.x0 + WASHBOARD.x1) / 2, y: LANES.comfort, hx: (WASHBOARD.x1 - WASHBOARD.x0) / 2, hy: 2.4 }] },
  // La moitié mouillée : 0,65 du sec (supposé) ; l'autre moitié reste sèche.
  { surface: 'asphalt', look: 'asphalt', grip: 0.65, wet: true, shapes: [{ kind: 'rect', x: -10, y: LANES.split + 2.5, hx: 160, hy: 2.5 }] },
];

export interface EssaisMap extends BuiltMap {
  ring: Road;
  ramps: Road[];
  lanes: Lane[];
  plants: Plant[];
  buildings: { x: number; y: number; heading: number; l: number; w: number; h: number; kind: 'workshop' | 'office' | 'tower' }[];
}

const COURSE: Corner[] = [
  [250, LANES.comfort, 9, 7], [250, LANES.twist, 9, 7], [-250, LANES.twist, 9, 7], [-250, LANES.iso, 9, 7], [250, LANES.iso, 9, 7], [250, LANES.split, 9, 7], [-250, LANES.split, 9, 7],
  [-250, LANES.ramp12, 9, 7], [250, LANES.ramp12, 9, 7], [250, LANES.ramp20, 9, 7], [-250, LANES.ramp20, 9, 7], [-250, LANES.ramp30, 9, 7],
  [246, LANES.ramp30, 9, 7], [254, LANES.plain, 9, 7], [-250, LANES.plain, 9, 7], [-250, LANES.comfort, 9, 7],
];

export function buildEssais(): EssaisMap {
  const { straight, radius, half, bank, ease } = RING;
  // L'anneau, parcouru vers la gauche : les deux virages de 180° tournent autour de (±, 0).
  const al = align([
    { line: straight, name: 'Sud' }, { turn: 180, r: radius, ease, name: 'Est' },
    { line: 2 * straight, name: 'Nord' }, { turn: 180, r: radius, ease, name: 'Ouest' }, { line: straight },
  ], { closed: true, start: [0, 0, 0], step: 1 });
  // Recentré : les virages font plus large que deux rayons, à cause de leurs clothoïdes.
  const span = Math.max(...al.y);
  for (let i = 0; i < al.n; i++) al.y[i] -= span / 2;
  const L = al.length;
  const k = (s: number): number => Math.abs(al.curvature[((Math.round(s / al.ds) % al.n) + al.n) % al.n]) * radius;
  const tilt = (s: number): number => {
    const t = clamp(k(s), 0, 1);
    return bank * t * t * (3 - 2 * t);
  };
  const ring = new Road({
    name: 'anneau',
    align: al,
    // Le bord intérieur reste au niveau du creux ; l'extérieur monte.
    z: (s) => tilt(s) * half,
    bank: (s) => -tilt(s),
    left: () => half,
    right: () => half,
    verge: 2.2,
    blend: 9,
    vergeSurface: 'grass',
  });
  const ramps = RAMPS.map(({ y, grade }) => {
    const climb = RAMP_HEIGHT / grade, top = 14, mid = 0;
    const from = mid - top / 2 - climb, to = mid + top / 2 + climb;
    const x0 = from - 24, x1 = to + 24;
    const a = align([{ line: x1 - x0 }], { closed: false, start: [x0, y, 0], step: 0.5 });
    // Les raccords du profil : une rampe lissée sur ±2,5 m.
    const raw = (x: number): number => clamp(Math.min(x - from, to - x) * grade, 0, RAMP_HEIGHT);
    return new Road({
      name: `rampe ${Math.round(grade * 100)} %`,
      align: a,
      z: (s) => {
        let sum = 0, w = 0;
        const span = 2 + 8 * grade;
        for (let t = -span; t <= span; t += 0.2) {
          const g = 1 - (t / (span + 0.1)) ** 2;
          sum += g * g * raw(x0 + s + t);
          w += g * g;
        }
        return sum / w;
      },
      left: () => 2.6,
      right: () => 2.6,
      verge: 1.4,
      blend: 3.5,
      vergeSurface: 'grass',
      endFade: 8,
    });
  });

  const box = GROUNDS_BOX, cell = 4;
  const nx = Math.round((box.x1 - box.x0) / cell) + 1, ny = Math.round((box.y1 - box.y0) / cell) + 1;
  const spec = { x0: box.x0, y0: box.y0, nx, ny, cell };
  const inner = (x: number, y: number): number => {
    // La distance au stade que forme l'anneau (négative dedans).
    const dx = Math.max(0, Math.abs(x) - straight - 60);
    return Math.hypot(dx, y) - radius - 30;
  };
  const terrain = new Terrain(spec, bakeHeights({
    ...spec,
    roads: [ring, ...ramps],
    cut: 0.5,
    fill: 0.6,
    round: 0.6,
    reach: 60,
    blur: 1,
    base: (x, y) => {
      const out = inner(x, y);
      const t = smooth(10, 190, out);
      return t * (7 * fbm(x / 230, y / 230, 3, 41) + 1.5 * fbm(x / 60, y / 60, 2, 42)) + 22 * smooth(120, 480, out) * (0.5 + 0.7 * fbm(x / 330, y / 330, 2, 43));
    },
  }));
  const lanes = [
    new Lane({ x0: COBBLES.x0, x1: COBBLES.x1, y: LANES.comfort, half: 2.6, fade: 0.5, lead: 3, relief: new Cobbles(0.014, 0.3) }),
    new Lane({ x0: WASHBOARD.x0, x1: WASHBOARD.x1, y: LANES.comfort, half: 2.4, fade: 0.4, lead: 3, relief: new Corrugation(WASHBOARD.height, WASHBOARD.pitch) }),
    new Lane({ x0: TWIST.x0, x1: TWIST.x1, y: LANES.twist, half: 3.4, fade: 0.7, lead: 8, relief: new Twist(TWIST.height, TWIST.pitch, 0.75) }),
    new Lane({ x0: HUMPS_X, x1: HUMPS_X + 130, y: LANES.twist, half: 3.4, fade: 0.5, lead: 4, relief: new Humps(HUMPS) }),
  ];
  const pads: Pad[] = [...AREAS.map(areaPad), ...lanes];
  const ground = new Ground({ terrain, roads: [ring, ...ramps], pads, bounds: box });

  // ── Les murs : le rail au haut des virages relevés, la clôture, les bâtiments ──
  const walls: Wall[] = [];
  const est = al.turns[0], ouest = al.turns[1];
  for (const t of [est, ouest]) walls.push(wallAlong(ground, { road: ring, side: -1, s0: t.s0 - 60, s1: t.s1 + 60, offset: half + 1.2, kind: 'rail', height: 1.05, thickness: 0.16 }));
  for (const r of ramps) for (const side of [1, -1] as const) walls.push(wallAlong(ground, { road: r, side, s0: 26, s1: r.length - 26, offset: 3.1, kind: 'rail', height: 0.75, thickness: 0.12, step: 2 }));
  const buildings: EssaisMap['buildings'] = [
    { x: -20, y: 62 - 26, heading: 0, l: 0, w: 0, h: 0, kind: 'office' },
    { x: 60, y: 156 + 90, heading: Math.PI, l: 64, w: 22, h: 8, kind: 'workshop' },
    { x: -40, y: 156 + 92, heading: Math.PI, l: 46, w: 16, h: 9, kind: 'office' },
    { x: -100, y: 156 + 94, heading: Math.PI, l: 9, w: 9, h: 18, kind: 'tower' },
  ];
  buildings.shift();
  for (const b of buildings) {
    const c = Math.cos(b.heading), s = Math.sin(b.heading);
    const P = (u: number, v: number): [number, number] => [b.x + c * u - s * v, b.y + s * u + c * v];
    walls.push(wallThrough(ground, [P(-b.l / 2, -b.w / 2), P(b.l / 2, -b.w / 2), P(b.l / 2, b.w / 2), P(-b.l / 2, b.w / 2)], { kind: 'building', height: b.h, thickness: 0.3, closed: true }));
  }
  const W = 640, H = 420;
  walls.push(wallThrough(ground, [[-W, -H], [W, -H], [W, H], [-W, H]], { kind: 'fence', height: 2.2, thickness: 0.1, closed: true, step: 10 }));

  // ── Les objets ──
  const props: Prop[] = [];
  const cone = (x: number, y: number): void => {
    props.push(propAt(ground, x, y, 0, 'cone'));
  };
  // L'évitement : cinq paires de plots tangents par couloir (le pied d'un plot fait 18 cm de demi-largeur).
  for (const lane of isoLanes(ISO_W)) for (let i = 0; i < 5; i++) {
    const x = ISO_AT.x + lane.x + (lane.length * i) / 4;
    cone(x, ISO_AT.y + lane.right - 0.18);
    cone(x, ISO_AT.y + lane.right + lane.width + 0.18);
  }
  for (let i = 0; i < 9; i++) cone(120 + 13 * i, LANES.iso + 8);
  for (const x of [-170, 150]) for (const y of [-6.5, 6.5]) cone(x, LANES.split + y);
  for (const y of [-27, 27]) for (const x of [-236, -228]) props.push(propAt(ground, x, 60 + y, Math.PI / 2, 'board'));
  for (let i = 0; i < 4; i++) props.push(propAt(ground, 236, LANES.plain - 4 - 2 * i, 0, 'barrel'));

  // ── Les tracés ──
  const lap = routeOf(ring, { gates: [0, 420, 840, 1260, 1680].map((s) => (s * L) / 2100) });
  const course = cornersToPieces(COURSE, { closed: true, start: 200 });
  const ca = align(course.pieces, { closed: true, start: course.start, step: 1 });
  const n = Math.round(ca.length / 3);
  const trial: Route = { line: [], closed: true, halfWidth: new Float32Array(n).fill(3), gates: [] };
  for (let i = 0; i < n; i++) {
    const j = Math.round((i * ca.n) / n) % ca.n;
    trial.line.push([ca.x[j], ca.y[j], ground.height(ca.x[j], ca.y[j])]);
  }
  trial.gates = Array.from({ length: 8 }, (_, i) => Math.round((i * n) / 8));

  const plants: Plant[] = scatter(ground, {
    box, spacing: 9, seed: 501, clear: 7,
    blocked: (x, y) => (inner(x, y) < 26 && !(inner(x, y) < -24 && Math.abs(x) > 296 && Math.abs(y) < 120)) || (x > -150 && x < 130 && y > 190 && y < 300),
    pick: (x, y, rng) => {
      const w = fbm(x / 190 + 2, y / 190, 3, 502) + 0.62 * smooth(44, 130, inner(x, y)) * (y > 0 ? 0.2 + 0.8 * smooth(130, 300, Math.abs(x) + 70 * fbm(x / 70, y / 70, 2, 507) + 0.35 * (y - 300)) : 1);
      const u = rng.next();
      // Deux bosquets, dans les ronds-points des virages.
      if (inner(x, y) < 0) return fbm(x / 60, y / 60, 2, 505) > 0.12 && u < 0.5 ? { species: u < 0.2 ? 'birch' : u < 0.36 ? 'oak' : 'bush', scale: rng.range(0.6, 1) } : null;
      if (w > 0.2) return u < 0.72 ? { species: u < 0.34 ? 'pine' : u < 0.5 ? 'spruce' : u < 0.62 ? 'birch' : 'oak', scale: rng.range(0.7, 1.15) } : null;
      return u < 0.012 ? { species: 'oak', scale: rng.range(0.7, 1) } : u < 0.04 ? { species: 'bush', scale: rng.range(0.5, 1.1) } : null;
    },
  });
  void clearance;
  void plateau;
  const infield = (x: number, y: number, heading: number) => ({ position: [x, y, ground.height(x, y)] as [number, number, number], heading });
  return {
    ...finishMap('essais', ground, {
      bounds: { x0: -700, x1: 700, y0: -470, y1: 470 },
      walls, posts: [], props,
      spawns: [poseOn(ground, ring, 10, 2), infield(-234, LANES.comfort, 0), infield(234, LANES.twist, Math.PI), infield(-200, LANES.iso, 0), infield(200, LANES.split, Math.PI), infield(-200, LANES.ramp12, 0), infield(60, 190 - 60, Math.PI)],
      routes: [lap, trial],
      rescue: rescueOn(lap),
    }),
    ring, ramps, lanes, plants, buildings,
  };
}

export const paved = (x: number, y: number): number => {
  let d = 1e9;
  for (const a of AREAS) d = Math.min(d, areaDistance(a, x, y));
  return d;
};
