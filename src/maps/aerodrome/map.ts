// L'Aérodrome de Basse-Lande : une piste de 2,2 km, ses voies, son tarmac et ses hangars, sur une lande plate. Le 400 m départ arrêté, l'essai de
// plateau circulaire (30 m de rayon), l'aire de glisse arrosée, les slaloms de cônes, les joints des dalles, et un tour qui relie le tout.
// Le terrain est un plan à peine incliné : rien n'y dépasse que ce qu'on y a mis.
import { align, cornersToPieces, type Corner } from '../kit/align.ts';
import { areaDistance, areaPad, type AreaSpec } from '../kit/areas.ts';
import { finishMap, propAt, rescueOn, wallThrough, type BuiltMap } from '../kit/build.ts';
import { Ground, type Pad, type PadState } from '../kit/ground.ts';
import { fbm, hash2, smooth } from '../kit/num.ts';
import { scatter } from '../kit/scatter.ts';
import { Terrain, bakeHeights } from '../kit/terrain.ts';
import type { Plant } from '../scene/plants.ts';
import type { Pose, Prop, Route, Wall } from '../types.ts';

export const FIELD = { x0: -1560, x1: 1512, y0: -880, y1: 1040 };

/** Le plan de l'aérodrome : 0,3 % vers l'est, 0,12 % vers le sud. */
export const SLOPE: readonly [number, number] = [0.003, -0.0012];
export const plane = (x: number, y: number): number => SLOPE[0] * x + SLOPE[1] * y;

/** Les aires, dans l'ordre où elles se recouvrent : la dernière l'emporte. */
export const AREAS: readonly AreaSpec[] = [
  // Les pistes et les voies.
  {
    surface: 'asphalt', look: 'asphalt', fillet: 34,
    shapes: [
      { kind: 'rect', x: 0, y: 0, hx: 1100, hy: 22.5 },
      { kind: 'rect', x: 0, y: 150, hx: 1010, hy: 9 },
      { kind: 'rect', x: -1000, y: 75, hx: 11, hy: 78 },
      { kind: 'rect', x: -380, y: 75, hx: 11, hy: 78 },
      { kind: 'rect', x: 360, y: 75, hx: 11, hy: 78 },
      { kind: 'rect', x: 1000, y: 75, hx: 11, hy: 78 },
      { kind: 'rect', x: 690, y: 76, hx: 118, hy: 8, a: 0.82 },
      { kind: 'rect', x: -640, y: 205, hx: 7, hy: 62 },
      { kind: 'rect', x: -250, y: 195, hx: 7, hy: 50 },
    ],
  },
  // Les seuils, en dalles de béton.
  { surface: 'asphalt', look: 'concrete', shapes: [{ kind: 'rect', x: -980, y: 0, hx: 120, hy: 22.5 }, { kind: 'rect', x: 980, y: 0, hx: 120, hy: 22.5 }] },
  // Le tarmac, lisse.
  { surface: 'smoothFloor', look: 'smooth', shapes: [{ kind: 'rect', x: 200, y: 249, hx: 290, hy: 97, r: 10 }], fillet: 0 },
  // Le plateau circulaire.
  { surface: 'asphalt', look: 'asphalt', shapes: [{ kind: 'disc', x: -640, y: 322, r: 66 }] },
  // L'aire de glisse, arrosée : 0,6 du sec (supposé).
  { surface: 'smoothFloor', look: 'smooth', grip: 0.6, wet: true, shapes: [{ kind: 'rect', x: -250, y: 310, hx: 112, hy: 72, r: 34 }] },
];
export const PAVED = { runway: 0, threshold: 1, apron: 2, skidpad: 3, drift: 4 } as const;
export const SKIDPAD = { x: -640, y: 322, r: 30 };
export const DRAG = { x: -700, length: 400, lanes: [-13.5, -4.5] as const };
export const SLALOMS = [{ x: 480, y: 14, pitch: 18, cones: 10 }, { x: 420, y: -10, pitch: 30, cones: 9 }] as const;

/** Des dalles carrées : chacune à sa hauteur (quelques millimètres), un peu penchée ; celles du bord sont à ras. */
class SlabPad implements Pad {
  readonly box: Pad['box'];
  private readonly size: number;
  private readonly step: number;
  private readonly tilt: number;
  private readonly seed: number;
  constructor(box: Pad['box'], size: number, step: number, tilt: number, seed: number) {
    this.box = box;
    this.size = size;
    this.step = step;
    this.tilt = tilt;
    this.seed = seed;
  }
  apply(x: number, y: number, s: PadState): void {
    const { box, size } = this;
    const i = Math.floor((x - box.x0) / size), j = Math.floor((y - box.y0) / size);
    const nx = Math.round((box.x1 - box.x0) / size), ny = Math.round((box.y1 - box.y0) / size);
    if (i <= 0 || j <= 0 || i >= nx - 1 || j >= ny - 1) return;
    const u = (x - box.x0) / size - i - 0.5, v = (y - box.y0) / size - j - 0.5;
    const tx = (hash2(i, j, this.seed) - 0.5) * this.tilt, ty = (hash2(i, j, this.seed + 1) - 0.5) * this.tilt;
    s.z += (hash2(i, j, this.seed + 2) - 0.5) * this.step + size * (u * tx + v * ty);
    s.gx += tx;
    s.gy += ty;
  }
}

/** Des ondulations longues : la vieille partie de la piste. */
class WavePad implements Pad {
  readonly box: Pad['box'];
  private readonly amplitude: number;
  constructor(box: Pad['box'], amplitude: number) {
    this.box = box;
    this.amplitude = amplitude;
  }
  apply(x: number, y: number, s: PadState): void {
    const { box } = this;
    // Une fenêtre en cosinus : rien au bord.
    const u = (x - box.x0) / (box.x1 - box.x0), v = (y - box.y0) / (box.y1 - box.y0);
    const wu = Math.sin(Math.PI * u), wv = Math.sin(Math.PI * v);
    const w = wu * wu * wv * wv;
    const wx = ((2 * Math.PI) / (box.x1 - box.x0)) * wu * Math.cos(Math.PI * u) * wv * wv, wy = ((2 * Math.PI) / (box.y1 - box.y0)) * wv * Math.cos(Math.PI * v) * wu * wu;
    const a = x * 0.71 + y * 0.12, b = x * 0.43 - y * 0.31 + 1.3;
    const h = Math.sin(a) + 0.8 * Math.sin(b);
    s.z += this.amplitude * w * h;
    s.gx += this.amplitude * (wx * h + w * (0.71 * Math.cos(a) + 0.8 * 0.43 * Math.cos(b)));
    s.gy += this.amplitude * (wy * h + w * (0.12 * Math.cos(a) - 0.8 * 0.31 * Math.cos(b)));
  }
}

export interface Building {
  kind: 'hangar' | 'tower' | 'block' | 'container' | 'plane';
  x: number;
  y: number;
  heading: number;
  l: number;
  w: number;
  h: number;
}

/** Les bâtiments : la carte en fait des murs, le décor les dessine. */
export const BUILDINGS: readonly Building[] = [
  { kind: 'hangar', x: 30, y: 378, heading: Math.PI / 2, l: 42, w: 52, h: 15 },
  { kind: 'hangar', x: 104, y: 378, heading: Math.PI / 2, l: 42, w: 52, h: 15 },
  { kind: 'hangar', x: 178, y: 378, heading: Math.PI / 2, l: 42, w: 52, h: 15 },
  { kind: 'hangar', x: 268, y: 372, heading: Math.PI / 2, l: 30, w: 36, h: 10.5 },
  { kind: 'hangar', x: 322, y: 372, heading: Math.PI / 2, l: 30, w: 36, h: 10.5 },
  { kind: 'tower', x: 420, y: 378, heading: -Math.PI / 2, l: 16, w: 12, h: 17 },
  { kind: 'block', x: 466, y: 374, heading: -Math.PI / 2, l: 12, w: 34, h: 4.5 },
  { kind: 'container', x: -60, y: 246, heading: 0, l: 12.2, w: 2.5, h: 2.6 },
  { kind: 'container', x: -60, y: 258, heading: 0.05, l: 12.2, w: 2.5, h: 2.6 },
  { kind: 'container', x: -530, y: 214, heading: 0.9, l: 6.1, w: 2.5, h: 2.6 },
  { kind: 'plane', x: 62, y: 330, heading: -1.2, l: 8, w: 10, h: 2.6 },
  { kind: 'plane', x: 148, y: 326, heading: -1.75, l: 8, w: 10, h: 2.6 },
  { kind: 'plane', x: 300, y: 330, heading: -1.5, l: 8, w: 10, h: 2.6 },
];

export interface AerodromeMap extends BuiltMap {
  plants: Plant[];
  /** Le tour : sa longueur. */
  lap: number;
}

const CORNERS: Corner[] = [
  [30, 11, 70, 20], [150, -10, 46, 18], [226, 14, 46, 20], [302, -12, 46, 20], [372, 4, 60, 18],
  [1000, 3, 17, 10], [1000, 150, 15, 9],
  [430, 150, 16, 10], [430, 252, 24, 14], [330, 290, 30, 16], [250, 214, 30, 16], [120, 292, 30, 16], [10, 222, 22, 14], [10, 150, 16, 10],
  [-1000, 150, 15, 9], [-1000, 11, 17, 10],
];

export function buildAerodrome(): AerodromeMap {
  const box = FIELD, cell = 8;
  const nx = Math.round((box.x1 - box.x0) / cell) + 1, ny = Math.round((box.y1 - box.y0) / cell) + 1;
  const spec = { x0: box.x0, y0: box.y0, nx, ny, cell };
  const heights = bakeHeights({
    ...spec,
    roads: [],
    cut: 1,
    fill: 1,
    blur: 1,
    base: (x, y) => {
      // Le plan, rigoureux, sur tout l'aérodrome ; la lande ondule au-delà.
      const out = Math.max(0, Math.abs(x) - 1160, -60 - y, y - 430);
      const t = smooth(0, 260, out);
      return plane(x, y) + t * (5.5 * fbm(x / 240, y / 240, 3, 21) + 1.2 * fbm(x / 60, y / 60, 2, 22)) + 9 * smooth(260, 700, out) * (0.5 + 0.8 * fbm(x / 420, y / 420, 2, 23));
    },
  });
  const terrain = new Terrain(spec, heights);
  const pads: Pad[] = [
    ...AREAS.map(areaPad),
    new SlabPad({ x0: -1100, x1: -860, y0: -22.5, y1: 22.5 }, 7.5, 0.007, 0.0012, 31),
    new SlabPad({ x0: 860, x1: 1100, y0: -22.5, y1: 22.5 }, 7.5, 0.007, 0.0012, 37),
    new SlabPad({ x0: -80, x1: 475, y0: 165, y1: 340 }, 5, 0.004, 0.0008, 41),
    new WavePad({ x0: -330, x1: 640, y0: -22, y1: 22 }, 0.0055),
  ];
  const ground = new Ground({ terrain, roads: [], pads, bounds: box });

  const walls: Wall[] = [];
  for (const b of BUILDINGS) {
    const c = Math.cos(b.heading), s = Math.sin(b.heading);
    const P = (u: number, v: number): [number, number] => [b.x + c * u - s * v, b.y + s * u + c * v];
    const hl = b.l / 2, hw = b.w / 2;
    if (b.kind === 'hangar') {
      // Ouvert devant : trois côtés, et les vantaux poussés.
      const gap = 0.55 * hw;
      walls.push(wallThrough(ground, [P(-hl, -gap), P(-hl, -hw), P(hl, -hw), P(hl, hw), P(-hl, hw), P(-hl, gap)], { kind: 'building', height: b.h, thickness: 0.3 }));
    } else if (b.kind === 'plane') {
      walls.push(wallThrough(ground, [P(-hl, 0), P(hl * 0.8, 0)], { kind: 'building', height: 1.6, thickness: 1.2 }));
      walls.push(wallThrough(ground, [P(0.9, -hw), P(0.9, hw)], { kind: 'building', height: 1.9, thickness: 1.4 }));
    } else walls.push(wallThrough(ground, [P(-hl, -hw), P(hl, -hw), P(hl, hw), P(-hl, hw)], { kind: 'building', height: b.h, thickness: 0.3, closed: true }));
  }
  // La clôture de l'aérodrome.
  walls.push(wallThrough(ground, [[-1190, -110], [1190, -110], [1190, 440], [-1190, 440]], { kind: 'fence', height: 2.2, thickness: 0.1, closed: true, step: 8 }));

  const props: Prop[] = [];
  const put = (x: number, y: number, kind: Prop['kind'], heading = 0): void => {
    props.push(propAt(ground, x, y, heading, kind));
  };
  for (const s of SLALOMS) for (let k = 0; k < s.cones; k++) put(s.x + k * s.pitch, s.y, 'cone');
  // Les portes du tour : la chicane de la piste, et le tarmac.
  const lapPieces = cornersToPieces(CORNERS, { closed: true, start: 500 });
  const al = align(lapPieces.pieces, { closed: true, start: lapPieces.start, step: 1 });
  const lapAt = (s: number, d: number): [number, number, number] => {
    const i = ((Math.round(s / al.ds) % al.n) + al.n) % al.n;
    return [al.x[i] - Math.sin(al.heading[i]) * d, al.y[i] + Math.cos(al.heading[i]) * d, al.heading[i]];
  };
  al.turns.forEach((t, i) => {
    if (i === 0 || i === 5 || i === 6 || i > 13) return;
    const inner = t.angle > 0 ? 1 : -1;
    for (const u of [-0.25, 0, 0.25]) {
      const p = lapAt(t.mid + u * (t.s1 - t.s0), inner * 4.6);
      put(p[0], p[1], 'cone');
    }
    const o = lapAt(t.mid, -inner * 5.6);
    put(o[0], o[1], i % 2 ? 'barrel' : 'tyre');
  });
  // Le 400 m : des cônes tous les cinquante mètres entre les deux couloirs et au bord.
  for (let k = 1; k <= 8; k++) for (const y of [-19, -9, 1]) put(DRAG.x + k * 50, y, 'cone');
  // L'aire de glisse : deux barils à contourner, et des pneus.
  put(-298, 310, 'barrel');
  put(-202, 310, 'barrel');
  for (let k = 0; k < 10; k++) put(-250 + 100 * Math.cos((k * Math.PI) / 5), 310 + 60 * Math.sin((k * Math.PI) / 5), 'tyre');
  // Le tarmac : un parcours de barils.
  for (const [x, y] of [[160, 200], [185, 225], [160, 250], [135, 225]] as const) put(x, y, 'barrel');

  // ── Les tracés ──
  const n = Math.round(al.length / 4);
  const lap: Route = { line: [], closed: true, halfWidth: new Float32Array(n), gates: [] };
  for (let k = 0; k < n; k++) {
    const [x, y] = lapAt((k * al.length) / n, 0);
    lap.line.push([x, y, ground.height(x, y)]);
    lap.halfWidth[k] = Math.abs(y) < 23 ? 8 : y > 162 ? 7 : 6;
  }
  lap.gates = [0, 520, 1300, 1830, 2380, 2900, 3600, 4200].filter((s) => s < al.length - 60).map((s) => Math.round((s / al.length) * n));
  const drag: Route = { line: [], closed: false, halfWidth: new Float32Array(0), gates: [] };
  for (let x = DRAG.x - 16; x <= DRAG.x + 620; x += 4) drag.line.push([x, DRAG.lanes[0], ground.height(x, DRAG.lanes[0])]);
  drag.halfWidth = new Float32Array(drag.line.length).fill(4.4);
  drag.gates = [4, 29, 54, 79, 104];
  const ring: Route = { line: [], closed: true, halfWidth: new Float32Array(64).fill(4), gates: [0, 16, 32, 48] };
  for (let k = 0; k < 64; k++) {
    const a = (k * Math.PI) / 32;
    const x = SKIDPAD.x + SKIDPAD.r * Math.sin(a), y = SKIDPAD.y - SKIDPAD.r * Math.cos(a);
    ring.line.push([x, y, ground.height(x, y)]);
  }

  // ── La lande : des ajoncs, des pins sur les bords, jamais près des pistes ──
  const paved = (x: number, y: number): number => Math.min(...AREAS.map((a) => areaDistance(a, x, y)));
  const plants: Plant[] = scatter(ground, {
    box, spacing: 10, seed: 301, clear: 0,
    pick: (x, y, rng) => {
      const inside = Math.abs(x) < 1190 && y > -110 && y < 440;
      const far = smooth(20, 260, Math.max(Math.abs(x) - 1190, -110 - y, y - 440));
      // Une pinède serrée borde la piste au sud, et ferme l'horizon derrière les hangars.
      const belt = 0.5 * smooth(-150, -185, y) * smooth(-420, -340, y) + 0.45 * smooth(470, 520, y) * smooth(760, 660, y) + 0.3 * smooth(1230, 1290, Math.abs(x));
      const w = fbm(x / 210 + 2, y / 210, 3, 302) + belt;
      if (inside) return null;
      const u = rng.next();
      if (w > 0.1 - 0.22 * far) return u < 0.68 ? { species: u < 0.46 ? 'pine' : u < 0.6 ? 'birch' : 'young', scale: rng.range(0.7, 1.15) } : null;
      return u < 0.1 ? { species: 'bush', scale: rng.range(0.35, 0.8) } : u < 0.112 ? { species: 'pine', scale: rng.range(0.5, 0.9) } : null;
    },
  });
  plants.push(...scatter(ground, {
    box: { x0: -1180, x1: 1180, y0: -100, y1: 430 }, spacing: 16, seed: 303, clear: 0,
    blocked: (x, y) => paved(x, y) < 26 || BUILDINGS.some((b) => Math.hypot(b.x - x, b.y - y) < 40),
    pick: (x, y, rng) => (fbm(x / 120, y / 120, 2, 304) > 0.1 && rng.next() < 0.3 ? { species: 'bush', scale: rng.range(0.3, 0.6) } : null),
  }));

  const pose = (x: number, y: number, heading: number): Pose => ({ position: [x, y, ground.height(x, y)], heading });
  // Quelques mètres avant la ligne : posée dessus, le premier tour comptait ou non, à un arrondi près.
  const grid = al.n - Math.round(6 / al.ds);
  return {
    ...finishMap('aerodrome', ground, {
      bounds: { x0: -1230, x1: 1230, y0: -160, y1: 480 },
      walls, posts: [], props,
      spawns: [
        pose(al.x[grid], al.y[grid], al.heading[grid]),
        pose(DRAG.x - 4, DRAG.lanes[0], 0),
        pose(DRAG.x - 4, DRAG.lanes[1], 0),
        pose(-640, 236, Math.PI / 2),
        pose(-250, 222, Math.PI / 2),
        pose(440, 14, 0),
        pose(200, 175, Math.PI / 2),
      ],
      routes: [lap, drag, ring],
      rescue: rescueOn(lap),
    }),
    plants,
    lap: al.length,
  };
}
