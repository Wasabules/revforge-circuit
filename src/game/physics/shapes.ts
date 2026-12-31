// Les formes des chocs : la voiture est faite de deux boîtes à coins arrondis (la caisse et l'habitacle), un objet de quelques boules. Ce qui
// touche le sol et les murs est toujours une boule (un coin arrondi, un point du soubassement) ; deux boîtes se rencontrent par axe séparateur.
import type { GameMap, GroundSample, Prop } from '../../maps/types.ts';
import type { CarPhysics } from '../../cars/physics.ts';
import { GROUND } from '#revforge';
import type { Body } from './body.ts';
import { NO_BODY } from './body.ts';
import { clamp } from './linear.ts';
import type { Solver } from './solver.ts';
import type { Statics } from './statics.ts';

/** Une boîte arrondie, repère de la caisse : centre, demi-dimensions (arrondi compris), arrondi. */
export interface RoundBox {
  c: [number, number, number];
  h: [number, number, number];
  r: number;
}
export interface Shape {
  boxes: RoundBox[];
  /** x, y, z, rayon : ce qui touche le sol et les murs. */
  balls: Float64Array;
  count: number;
  /** Les boules du dessous d'abord : les seules lues tant que la voiture est sur ses roues. */
  lower: number;
}

/** Le frottement de la tôle sur chaque revêtement. */
const SCRAPE = [0.4, 0.4, 0.4, 0.5, 0.55, 0.7, 0.4];

/** Ce que la caisse a de plus bas (m au-dessus du sol) : jamais atteint sur un sol plat, butées comprimées. */
export const clearance = (p: CarPhysics): number => Math.max(0.1, p.bump[0] + 0.04, p.bump[1] + 0.04);

/**
 * Une moto et son pilote : deux boîtes étroites, et les points qui raclent quand elle est couchée (repose-pieds, guidon, selle, coque), ceux de
 * Revforge (`hull`, core/src/motorcycle.cpp). Debout, seul le bas du carénage est lu.
 */
function bikeShape(p: CarPhysics): Shape {
  const off = p.offset;
  const box = (x0: number, x1: number, y: number, z0: number, z1: number, r: number): RoundBox => ({ c: [0.5 * (x0 + x1) - off[0], 0, 0.5 * (z0 + z1) - off[2]], h: [0.5 * (x1 - x0), y, 0.5 * (z1 - z0)], r });
  const at = (x: number, y: number, z: number, r: number): number[] => [x - off[0], y, z - off[2], r];
  const low = [...at(0.2, 0, 0.2, 0.05), ...at(-0.15, 0, 0.2, 0.05)];
  const high: number[] = [];
  for (const y of [-1, 1]) high.push(...at(-0.05, y * 0.24, 0.4, 0.04), ...at(0.45, y * 0.31, 0.86, 0.05), ...at(-0.75, y * 0.09, 0.84, 0.05), ...at(-0.1, y * 0.2, 1.24, 0.1));
  // Les roues par leurs bouts, pour les murs ; la coque, le dosseret et le casque.
  high.push(...at(p.axleX[0] + p.tyreRadius[0] - 0.06, 0, p.wheelZ[0], 0.06), ...at(p.axleX[1] - p.tyreRadius[1] + 0.09, 0, p.wheelZ[1], 0.09));
  high.push(...at(0.68, 0, 0.92, 0.08), ...at(-0.98, 0, 0.8, 0.05), ...at(0.12, 0, 1.42, 0.13));
  const balls = Float64Array.from([...low, ...high]);
  return { boxes: [box(-1.02, 1.02, 0.17, 0.22, 0.98, 0.12), box(-0.45, 0.25, 0.26, 0.8, 1.52, 0.16)], balls, count: balls.length / 4, lower: low.length / 4 };
}

/** Un scooter et son pilote, assis droit : les mêmes points, à ses cotes (src/cars/open/scooter.ts). */
function scooterShape(p: CarPhysics): Shape {
  const off = p.offset;
  const box = (x0: number, x1: number, y: number, z0: number, z1: number, r: number): RoundBox => ({ c: [0.5 * (x0 + x1) - off[0], 0, 0.5 * (z0 + z1) - off[2]], h: [0.5 * (x1 - x0), y, 0.5 * (z1 - z0)], r });
  const at = (x: number, y: number, z: number, r: number): number[] => [x - off[0], y, z - off[2], r];
  const low = [...at(0.2, 0, 0.23, 0.05), ...at(-0.05, 0, 0.23, 0.05)];
  const high: number[] = [];
  for (const y of [-1, 1]) high.push(...at(0.1, y * 0.15, 0.27, 0.04), ...at(0.21, y * 0.28, 0.99, 0.04), ...at(-0.5, y * 0.13, 0.6, 0.05), ...at(-0.28, y * 0.2, 1.24, 0.1));
  high.push(...at(p.axleX[0] + p.tyreRadius[0] - 0.05, 0, p.wheelZ[0], 0.05), ...at(p.axleX[1] - p.tyreRadius[1] + 0.05, 0, p.wheelZ[1], 0.05));
  high.push(...at(0.38, 0, 0.62, 0.08), ...at(-0.72, 0, 0.7, 0.06), ...at(-0.22, 0, 1.44, 0.13));
  const balls = Float64Array.from([...low, ...high]);
  return { boxes: [box(p.rear + 0.02, p.front - 0.02, 0.17, 0.22, 0.8, 0.12), box(-0.52, 0.3, 0.26, 0.7, 1.55, 0.16)], balls, count: balls.length / 4, lower: low.length / 4 };
}

/** Une monoplace : une coque basse et étroite entre ses roues, un nez, et ses deux ailerons. Son fond passe à trois centimètres de la route. */
function formulaShape(p: CarPhysics): Shape {
  const off = p.offset;
  const box = (x0: number, x1: number, y: number, z0: number, z1: number, r: number): RoundBox => ({ c: [0.5 * (x0 + x1) - off[0], 0, 0.5 * (z0 + z1) - off[2]], h: [0.5 * (x1 - x0), y, 0.5 * (z1 - z0)], r });
  const at = (x: number, y: number, z: number, r: number): number[] => [x - off[0], y, z - off[2], r];
  const low: number[] = [], high: number[] = [];
  for (const x of [-1.5, -0.6, 0.3, 1.1]) for (const y of [-0.45, 0.45]) low.push(...at(x, x > 1 ? 0.3 * Math.sign(y) : y, 0.1, 0.07));
  low.push(...at(p.front - 0.12, 0, 0.16, 0.07));
  for (const y of [-1, 1]) {
    low.push(...at(p.front - 0.2, y * 0.86, 0.17, 0.07));
    high.push(...at(p.rear + 0.15, y * 0.44, 0.86, 0.08), ...at(-0.1, y * 0.62, 0.4, 0.12));
    // Les roues dépassent : ce sont elles qui touchent un mur.
    for (const a of [0, 1] as const) high.push(...at(p.axleX[a] + 0.2, y * (p.width / 2 - 0.1), p.wheelZ[a] + 0.05, 0.1), ...at(p.axleX[a] - 0.2, y * (p.width / 2 - 0.1), p.wheelZ[a] + 0.05, 0.1));
  }
  high.push(...at(-0.3, 0, 0.84, 0.1), ...at(0.45, 0, 0.72, 0.1));
  const balls = Float64Array.from([...low, ...high]);
  return { boxes: [box(p.rear, p.front, 0.5 * p.width, 0.1, 0.55, 0.1), box(-1.4, 0.6, 0.35, 0.4, p.height, 0.12)], balls, count: balls.length / 4, lower: low.length / 4 };
}

export function carShape(p: CarPhysics): Shape {
  if (p.body === 'motorcycle') return bikeShape(p);
  if (p.body === 'scooter') return scooterShape(p);
  if (p.body === 'formula') return formulaShape(p);
  const bottom = clearance(p);
  const tall = p.body === 'van';
  const belt = tall ? 0.6 * p.height : 0.62 * p.height;
  const off = p.offset;
  const box = (x0: number, x1: number, y: number, z0: number, z1: number, r: number): RoundBox => ({ c: [0.5 * (x0 + x1) - off[0], -off[1], 0.5 * (z0 + z1) - off[2]], h: [0.5 * (x1 - x0), y, 0.5 * (z1 - z0)], r });
  const boxes = [box(p.rear, p.front, 0.5 * p.width, bottom, belt, 0.14)];
  const front = tall ? p.front - 0.7 : p.body === 'supercar' ? p.front - 1.1 : p.front - 1.35;
  boxes.push(box(p.rear + (tall ? 0.05 : 0.45), front, 0.5 * p.width - (tall ? 0.08 : 0.2), belt - 0.25, p.height, 0.12));
  const low: number[] = [], high: number[] = [];
  const [b, c] = boxes;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    low.push(b.c[0] + sx * (b.h[0] - b.r), b.c[1] + sy * (b.h[1] - b.r), b.c[2] - b.h[2] + b.r, b.r);
    high.push(b.c[0] + sx * (b.h[0] - b.r), b.c[1] + sy * (b.h[1] - b.r), b.c[2] + b.h[2] - b.r, b.r);
    high.push(c.c[0] + sx * (c.h[0] - c.r), c.c[1] + sy * (c.h[1] - c.r), c.c[2] + c.h[2] - c.r, c.r);
  }
  // Le soubassement : entre les roues, dans l'axe et sur les bas de caisse.
  for (const x of [-0.45, 0, 0.45]) for (const y of [-0.8, 0, 0.8]) low.push(b.c[0] + x * b.h[0], y * (b.h[1] - 0.1), b.c[2] - b.h[2] + 0.08, 0.08);
  for (const sx of [-1, 1]) low.push(b.c[0] + sx * (b.h[0] - b.r), 0, b.c[2] - b.h[2] + b.r, b.r);
  for (const sy of [-1, 1]) high.push(c.c[0], sy * (c.h[1] - c.r), c.c[2] + c.h[2] - c.r, c.r);
  const balls = Float64Array.from([...low, ...high]);
  return { boxes, balls, count: balls.length / 4, lower: low.length / 4 };
}

/** Un objet renversable : sa masse, son inertie (solide plein), ses boules, depuis sa base (le point que donne la carte). */
export interface PropShape extends Shape {
  mass: number;
  inertia: [number, number, number];
  /** La hauteur du centre de gravité au-dessus de la base. */
  base: number;
  friction: number;
  restitution: number;
  /** Ce qu'il lui faut des petits frottements qui endorment un objet lent (1 : tous) ; un domino en garde peu, sinon il hésite au lieu de tomber. */
  settle: number;
}

function ring(out: number[], n: number, radius: number, z: number, r: number): void {
  for (let k = 0; k < n; k++) out.push(radius * Math.cos((2 * Math.PI * k) / n), radius * Math.sin((2 * Math.PI * k) / n), z, r);
}

/** Les dimensions de chaque objet, celles que dessine `src/maps/scene/props.ts` : la base est au sol, au point de la carte. */
export const PROP_SHAPES: Readonly<Record<Prop['kind'], PropShape>> = (() => {
  const make = (mass: number, half: [number, number, number], base: number, fill: (out: number[]) => void, friction: number, restitution: number, settle = 1): PropShape => {
    const out: number[] = [];
    fill(out);
    const [x, y, z] = half;
    return { mass, inertia: [(mass / 3) * (y * y + z * z), (mass / 3) * (x * x + z * z), (mass / 3) * (x * x + y * y)], base, boxes: [], balls: Float64Array.from(out), count: out.length / 4, lower: out.length / 4, friction, restitution, settle };
  };
  return {
    // Un cône de chantier, 50 cm, lesté en bas.
    cone: make(2.2, [0.15, 0.15, 0.17], 0.14, (o) => {
      ring(o, 4, 0.15, 0.03 - 0.14, 0.03);
      o.push(0, 0, 0.13 - 0.14, 0.12, 0, 0, 0.29 - 0.14, 0.07, 0, 0, 0.46 - 0.14, 0.04);
    }, 0.6, 0.25),
    barrel: make(18, [0.28, 0.28, 0.43], 0.43, (o) => {
      ring(o, 6, 0.26, -0.4, 0.03);
      ring(o, 6, 0.26, 0.4, 0.03);
      o.push(0, 0, -0.14, 0.29, 0, 0, 0.14, 0.29);
    }, 0.45, 0.2),
    // Une poubelle de rue, légère et haute.
    bin: make(7, [0.22, 0.22, 0.45], 0.42, (o) => {
      ring(o, 6, 0.2, -0.39, 0.03);
      ring(o, 6, 0.25, 0.5, 0.03);
      o.push(0, 0, -0.14, 0.24, 0, 0, 0.22, 0.26);
    }, 0.45, 0.25),
    tyre: make(9, [0.3, 0.3, 0.11], 0.11, (o) => ring(o, 8, 0.21, 0, 0.11), 0.8, 0.35),
    board: make(8, [0.06, 0.65, 0.5], 0.5, (o) => {
      for (const y of [-0.66, 0.66]) for (const z of [-0.31, 0.51]) o.push(0, y, z, 0.04);
      for (const x of [-0.17, 0.17]) for (const y of [-0.58, 0.58]) o.push(x, y, -0.47, 0.03);
      o.push(0, 0, 0.1, 0.1);
    }, 0.5, 0.15),
    // Une quille géante en plastique soufflé, 2,2 m, lestée du bas.
    pin: make(9, [0.26, 0.26, 0.8], 0.8, (o) => {
      ring(o, 4, 0.2, 0.06 - 0.8, 0.06);
      o.push(0, 0, 0.72 - 0.8, 0.36, 0, 0, 1.24 - 0.8, 0.24, 0, 0, 1.58 - 0.8, 0.15, 0, 0, 1.98 - 0.8, 0.2);
    }, 0.45, 0.35),
    // Un ballon de 1,8 m : une peau, de l'air (l'inertie d'une sphère creuse, 2/3·m·r², est celle de ce cube plein).
    ball: make(6, [0.9, 0.9, 0.9], 0.9, (o) => o.push(0, 0, 0, 0.9), 0.6, 0.72),
    // Une caisse en carton de 90 cm : huit coins, et le milieu pour que rien n'y entre. Les coins sont au quart d'un pas de 93 cm : en quinconce comme en
    // colonne, ceux d'une caisse tombent sur ceux de dessous.
    crate: make(5, [0.45, 0.45, 0.45], 0.45, (o) => {
      for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) o.push(0.2325 * x, 0.2325 * y, 0.2325 * z, 0.2175);
      o.push(0, 0, 0, 0.43);
    }, 0.55, 0.1),
    // Un domino en mousse : 50 cm d'épaisseur, 1,4 m de large, 2,5 m de haut. Ses boules se touchent : rien ne passe entre elles.
    domino: make(12, [0.25, 0.7, 1.25], 1.25, (o) => {
      for (const x of [-0.15, 0.15]) for (const y of [-0.55, 0.55]) o.push(x, y, -1.15, 0.1);
      for (let k = -1; k <= 2; k++) for (const y of [-0.45, 0.45]) o.push(0, y, 0.5 * k, 0.25);
    }, 0.8, 0.1, 0.3),
  };
})();

const g: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'asphalt', grip: 1 };
const side: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'asphalt', grip: 1 };

/** Les boules d'un solide contre le sol. `friction` : 0, celui de la tôle sur ce revêtement. */
export function ballsOnGround(solver: Solver, body: Body, shape: Shape, map: GameMap, dt: number, onlyLower: boolean, friction: number, restitution: number): void {
  const a = body.axes, p = body.position, v = body.velocity, w = body.angular;
  const n = onlyLower ? shape.lower : shape.count;
  const margin = 0.02 + dt * (Math.abs(v[2]) + Math.hypot(w[0], w[1], w[2]) * body.radius + 0.3 * Math.hypot(v[0], v[1]));
  for (let k = 0; k < n; k++) {
    const b = shape.balls;
    const lx = b[4 * k], ly = b[4 * k + 1], lz = b[4 * k + 2], r = b[4 * k + 3];
    const x = p[0] + a[0] * lx + a[3] * ly + a[6] * lz;
    const y = p[1] + a[1] * lx + a[4] * ly + a[7] * lz;
    const z = p[2] + a[2] * lx + a[5] * ly + a[8] * lz;
    map.ground(x, y, g);
    let nx = g.normal[0], ny = g.normal[1], nz = g.normal[2];
    let depth = r - (z - g.height) * nz;
    if (depth < -margin) continue;
    if (depth > 0.3 + r) {
      // Bien trop profond pour un sol : le flanc d'une marche. On en sort par le côté le plus bas.
      let low = Infinity, dx = 0, dy = 0;
      for (let i = 0; i < 8; i++) {
        const c = Math.cos((i * Math.PI) / 4), s = Math.sin((i * Math.PI) / 4);
        const h = map.ground(x + 0.5 * c, y + 0.5 * s, side).height;
        if (h < low) {
          low = h;
          dx = c;
          dy = s;
        }
      }
      if (low < z) {
        nx = dx;
        ny = dy;
        nz = 0;
        depth = 0.1;
      }
    }
    const mu = friction > 0 ? friction : SCRAPE[GROUND[g.surface]];
    const reach = r - Math.max(depth, 0);
    solver.add(body, NO_BODY, x - nx * reach, y - ny * reach, z - nz * reach, nx, ny, nz, depth, mu, restitution);
  }
}

/** De combien un pan de mur dépasse ses sommets (m) : un angle presque plat n'a pas besoin de cylindre. */
const WALL_LAP = 0.1;

/** Les boules d'un solide contre les murs, et ses boîtes (ou ses boules) contre les cylindres. */
export function bodyOnStatics(solver: Solver, body: Body, shape: Shape, statics: Statics, dt: number, friction: number): void {
  const a = body.axes, p = body.position, v = body.velocity;
  const speed = Math.hypot(v[0], v[1], v[2]) + Math.hypot(body.angular[0], body.angular[1], body.angular[2]) * body.radius;
  const margin = 0.02 + dt * speed;
  const reach = body.radius + margin;
  const found = statics.query(p[0] - reach, p[1] - reach, p[0] + reach, p[1] + reach);
  if (found === 0) return;
  for (let f = 0; f < found; f++) {
    const item = statics.found[f];
    if (item < 0) {
      const j = -1 - item, o = 5 * j, c = statics.cyl;
      const dx = p[0] - c[o], dy = p[1] - c[o + 1];
      const far = reach + c[o + 4];
      if (dx * dx + dy * dy > far * far || p[2] - body.radius > c[o + 3] || p[2] + body.radius < c[o + 2] - 1) continue;
      if (statics.hiddenFrom(j, p[0], p[1])) continue;
      const m = statics.cylMaterial[j];
      if (shape.boxes.length) for (const box of shape.boxes) boxOnCylinder(solver, body, box, c[o], c[o + 1], c[o + 2] - 0.5, c[o + 3], c[o + 4], margin, dt, m.friction, m.restitution, m.softHz);
      else for (let k = 0; k < shape.count; k++) ballOnCylinder(solver, body, shape, k, c[o], c[o + 1], c[o + 2] - 0.5, c[o + 3], c[o + 4], margin, friction, m.restitution);
      continue;
    }
    const o = 8 * item, s = statics.seg;
    const ax = s[o], ay = s[o + 1], az = s[o + 2];
    const ux = s[o + 3] - ax, uy = s[o + 4] - ay;
    const l = Math.hypot(ux, uy);
    const tx = ux / l, ty = uy / l;
    // La normale, du côté du centre du solide : on ne sort jamais d'un mur par l'autre face.
    let nx = -ty, ny = tx;
    const cd = (p[0] - ax) * nx + (p[1] - ay) * ny;
    if (cd < 0) {
      nx = -nx;
      ny = -ny;
    }
    const half = s[o + 7];
    if (Math.abs(cd) > reach + half) continue;
    const m = statics.segMaterial[item];
    const b = shape.balls;
    for (let k = 0; k < shape.count; k++) {
      const lx = b[4 * k], ly = b[4 * k + 1], lz = b[4 * k + 2], r = b[4 * k + 3];
      const x = p[0] + a[0] * lx + a[3] * ly + a[6] * lz;
      const y = p[1] + a[1] * lx + a[4] * ly + a[7] * lz;
      const z = p[2] + a[2] * lx + a[5] * ly + a[8] * lz;
      const along = (x - ax) * tx + (y - ay) * ty;
      if (along < -WALL_LAP || along > l + WALL_LAP) continue;
      const base = az + ((s[o + 5] - az) * along) / l;
      const top = base + s[o + 6];
      if (z - r > top || z + r < base - 1) continue;
      const d = (x - ax) * nx + (y - ay) * ny;
      const depth = r + half - d;
      if (depth < -margin || depth > 2 * r + 2 * half + 1.2) continue;
      const over = top - (z - r);
      if (depth > 0.02 && over < depth && over < 0.35) {
        solver.add(body, NO_BODY, x, y, z - r, 0, 0, 1, over, m.friction, 0, 0);
        continue;
      }
      solver.add(body, NO_BODY, x - nx * r, y - ny * r, Math.min(z, top), nx, ny, 0, depth, shape.boxes.length ? m.friction : friction, m.restitution, shape.boxes.length ? m.softHz : 0);
    }
  }
}

function ballOnCylinder(solver: Solver, body: Body, shape: Shape, k: number, cx: number, cy: number, z0: number, z1: number, radius: number, margin: number, friction: number, restitution: number): void {
  const a = body.axes, p = body.position, b = shape.balls;
  const lx = b[4 * k], ly = b[4 * k + 1], lz = b[4 * k + 2], r = b[4 * k + 3];
  const x = p[0] + a[0] * lx + a[3] * ly + a[6] * lz, y = p[1] + a[1] * lx + a[4] * ly + a[7] * lz, z = p[2] + a[2] * lx + a[5] * ly + a[8] * lz;
  if (z - r > z1 || z + r < z0) return;
  const dx = x - cx, dy = y - cy;
  const d = Math.hypot(dx, dy);
  const depth = r + radius - d;
  if (depth < -margin || d < 1e-6) return;
  solver.add(body, NO_BODY, x - (dx / d) * r, y - (dy / d) * r, z, dx / d, dy / d, 0, depth, friction, restitution);
}

/** Une boîte arrondie contre un cylindre vertical : le point de l'axe le plus proche de la boîte, dans le repère de la boîte. */
function boxOnCylinder(solver: Solver, body: Body, box: RoundBox, cx: number, cy: number, z0: number, z1: number, radius: number, margin: number, dt: number, friction: number, restitution: number, softHz: number): void {
  const a = body.axes, p = body.position;
  const local = (x: number, y: number, z: number, i: number): number => {
    const dx = x - p[0], dy = y - p[1], dz = z - p[2];
    return a[3 * i] * dx + a[3 * i + 1] * dy + a[3 * i + 2] * dz - box.c[i];
  };
  const hx = box.h[0] - box.r, hy = box.h[1] - box.r, hz = box.h[2] - box.r;
  // Les deux bouts de l'axe dans la boîte, puis le point de l'axe le plus proche de son cœur (projections alternées).
  const x0 = local(cx, cy, z0, 0), y0 = local(cx, cy, z0, 1), zz0 = local(cx, cy, z0, 2);
  const x1 = local(cx, cy, z1, 0), y1 = local(cx, cy, z1, 1), zz1 = local(cx, cy, z1, 2);
  const ux = x1 - x0, uy = y1 - y0, uz = zz1 - zz0;
  const l2 = ux * ux + uy * uy + uz * uz;
  if (l2 < 1e-9) return;
  let t = clamp(-(x0 * ux + y0 * uy + zz0 * uz) / l2, 0, 1);
  let qx = 0, qy = 0, qz = 0, ex = 0, ey = 0, ez = 0;
  for (let i = 0; i < 6; i++) {
    qx = x0 + ux * t;
    qy = y0 + uy * t;
    qz = zz0 + uz * t;
    ex = clamp(qx, -hx, hx);
    ey = clamp(qy, -hy, hy);
    ez = clamp(qz, -hz, hz);
    t = clamp(((ex - x0) * ux + (ey - y0) * uy + (ez - zz0) * uz) / l2, 0, 1);
  }
  let nx = ex - qx, ny = ey - qy, nz = ez - qz;
  let d = Math.hypot(nx, ny, nz);
  let depth: number;
  if (d > 1e-6) {
    depth = radius + box.r - d;
    if (depth < -margin) return;
    nx /= d;
    ny /= d;
    nz /= d;
    if (depth < 0) {
      // Pas encore touché : le cylindre avance dans le repère de la boîte pendant le pas. S'il passe à côté, rien ne le retient ; sinon, la
      // normale est celle du moment où il touche.
      const w = body.angular, v = body.velocity;
      const lx = ex + box.c[0], ly = ey + box.c[1], lz = ez + box.c[2];
      const rx = a[0] * lx + a[3] * ly + a[6] * lz, ry = a[1] * lx + a[4] * ly + a[7] * lz, rz = a[2] * lx + a[5] * ly + a[8] * lz;
      const ux = v[0] + w[1] * rz - w[2] * ry, uy = v[1] + w[2] * rx - w[0] * rz, uz = v[2] + w[0] * ry - w[1] * rx;
      const vx = a[0] * ux + a[1] * uy + a[2] * uz, vy = a[3] * ux + a[4] * uy + a[5] * uz, vz = a[6] * ux + a[7] * uy + a[8] * uz;
      let hit = false;
      for (let i = 1; i <= 4 && !hit; i++) {
        const s = (dt * i) / 4;
        const sx = qx - vx * s, sy = qy - vy * s, sz = qz - vz * s;
        const fx = clamp(sx, -hx, hx), fy = clamp(sy, -hy, hy), fz = clamp(sz, -hz, hz);
        const mx = fx - sx, my = fy - sy, mz = fz - sz;
        const e = Math.hypot(mx, my, mz);
        if (e > radius + box.r) continue;
        hit = true;
        if (e > 1e-6) {
          nx = mx / e;
          ny = my / e;
          nz = mz / e;
        }
        depth = Math.min(0, (vx * nx + vy * ny + vz * nz) * s * 0.75);
      }
      if (!hit) return;
    }
  } else {
    // L'axe passe dans le cœur : on sort par la face de côté la plus proche.
    const px = hx - Math.abs(qx), py = hy - Math.abs(qy);
    d = 0;
    nz = 0;
    if (px < py) {
      nx = qx > 0 ? -1 : 1;
      ny = 0;
      depth = px + radius + box.r;
    } else {
      nx = 0;
      ny = qy > 0 ? -1 : 1;
      depth = py + radius + box.r;
    }
  }
  // La normale (du cylindre vers la boîte) et le point, au monde.
  const wx = a[0] * nx + a[3] * ny + a[6] * nz, wy = a[1] * nx + a[4] * ny + a[7] * nz, wz = a[2] * nx + a[5] * ny + a[8] * nz;
  const lx = ex + box.c[0] - nx * box.r, ly = ey + box.c[1] - ny * box.r, lz = ez + box.c[2] - nz * box.r;
  solver.add(body, NO_BODY, p[0] + a[0] * lx + a[3] * ly + a[6] * lz, p[1] + a[1] * lx + a[4] * ly + a[7] * lz, p[2] + a[2] * lx + a[5] * ly + a[8] * lz, wx, wy, wz, depth, friction, restitution, softHz);
}

/** Les boules d'un objet contre les boîtes d'une voiture. */
export function ballsOnBoxes(solver: Solver, prop: Body, shape: Shape, car: Body, boxes: RoundBox[], dt: number, friction: number, restitution: number): void {
  const a = car.axes, p = car.position;
  const dvx = prop.velocity[0] - car.velocity[0], dvy = prop.velocity[1] - car.velocity[1], dvz = prop.velocity[2] - car.velocity[2];
  const margin = 0.01 + dt * (Math.hypot(dvx, dvy, dvz) + 1);
  const pa = prop.axes, pp = prop.position;
  for (let k = 0; k < shape.count; k++) {
    const b = shape.balls;
    const lx = b[4 * k], ly = b[4 * k + 1], lz = b[4 * k + 2], r = b[4 * k + 3];
    const x = pp[0] + pa[0] * lx + pa[3] * ly + pa[6] * lz - p[0];
    const y = pp[1] + pa[1] * lx + pa[4] * ly + pa[7] * lz - p[1];
    const z = pp[2] + pa[2] * lx + pa[5] * ly + pa[8] * lz - p[2];
    const cx = a[0] * x + a[1] * y + a[2] * z, cy = a[3] * x + a[4] * y + a[5] * z, cz = a[6] * x + a[7] * y + a[8] * z;
    for (const box of boxes) {
      const qx = cx - box.c[0], qy = cy - box.c[1], qz = cz - box.c[2];
      const hx = box.h[0] - box.r, hy = box.h[1] - box.r, hz = box.h[2] - box.r;
      const ex = clamp(qx, -hx, hx), ey = clamp(qy, -hy, hy), ez = clamp(qz, -hz, hz);
      let nx = qx - ex, ny = qy - ey, nz = qz - ez;
      const d = Math.hypot(nx, ny, nz);
      let depth: number;
      if (d > 1e-6) {
        depth = r + box.r - d;
        if (depth < -margin) continue;
        nx /= d;
        ny /= d;
        nz /= d;
      } else {
        const px = hx - Math.abs(qx), py = hy - Math.abs(qy), pz = hz - Math.abs(qz);
        nx = ny = nz = 0;
        if (px < py && px < pz) nx = qx > 0 ? 1 : -1;
        else if (py < pz) ny = qy > 0 ? 1 : -1;
        else nz = qz > 0 ? 1 : -1;
        depth = Math.min(px, py, pz) + r + box.r;
      }
      const wx = a[0] * nx + a[3] * ny + a[6] * nz, wy = a[1] * nx + a[4] * ny + a[7] * nz, wz = a[2] * nx + a[5] * ny + a[8] * nz;
      solver.add(prop, car, p[0] + x - wx * r, p[1] + y - wy * r, p[2] + z - wz * r, wx, wy, wz, depth, friction, restitution);
    }
  }
}

/** Les boules de deux objets. */
export function ballsOnBalls(solver: Solver, a: Body, sa: Shape, b: Body, sb: Shape): void {
  for (let i = 0; i < sa.count; i++) {
    const A = a.axes, la = sa.balls;
    const x = a.position[0] + A[0] * la[4 * i] + A[3] * la[4 * i + 1] + A[6] * la[4 * i + 2];
    const y = a.position[1] + A[1] * la[4 * i] + A[4] * la[4 * i + 1] + A[7] * la[4 * i + 2];
    const z = a.position[2] + A[2] * la[4 * i] + A[5] * la[4 * i + 1] + A[8] * la[4 * i + 2];
    for (let j = 0; j < sb.count; j++) {
      const B = b.axes, lb = sb.balls;
      const dx = x - (b.position[0] + B[0] * lb[4 * j] + B[3] * lb[4 * j + 1] + B[6] * lb[4 * j + 2]);
      const dy = y - (b.position[1] + B[1] * lb[4 * j] + B[4] * lb[4 * j + 1] + B[7] * lb[4 * j + 2]);
      const dz = z - (b.position[2] + B[2] * lb[4 * j] + B[5] * lb[4 * j + 1] + B[8] * lb[4 * j + 2]);
      const sum = la[4 * i + 3] + lb[4 * j + 3];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > (sum + 0.01) * (sum + 0.01) || d2 < 1e-9) continue;
      const d = Math.sqrt(d2);
      const r = la[4 * i + 3];
      solver.add(a, b, x - (dx / d) * r, y - (dy / d) * r, z - (dz / d) * r, dx / d, dy / d, dz / d, sum - d, 0.5, 0.2);
    }
  }
}
