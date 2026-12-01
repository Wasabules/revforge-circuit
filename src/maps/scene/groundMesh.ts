// Le sol dessiné : des rubans le long des routes (leurs colonnes tombent sur les vrais bords : chaussée, vibreur, bac) et des tuiles de terrain
// autour. Tous leurs sommets sont posés sur la fonction du sol ; sous un ruban, le terrain s'enfonce ou disparaît. Trois finesses par tuile.
import * as THREE from 'three';
import type { GroundSample } from '../types.ts';
import type { Ground } from '../kit/ground.ts';
import { DITCH_WIDTH, type Look, type Road } from '../kit/road.ts';
import { clamp, smooth } from '../kit/num.ts';
import { lookIndex } from './groundMaterial.ts';
import { atOnce, sliced } from './slices.ts';

const sample: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 };

/** Les sommets d'un sol : position, normale, huit poids, repère de route, et le reste (gomme, occlusion). */
export class GroundSoup {
  private pos = new Float32Array(3 * 2048);
  private nor = new Int16Array(4 * 2048);
  private matA = new Uint8Array(4 * 2048);
  private matB = new Uint8Array(4 * 2048);
  private road = new Float32Array(4 * 2048);
  private extra = new Uint8Array(4 * 2048);
  count = 0;
  private grow(): void {
    const n = 2 * (this.pos.length / 3);
    const f = (a: Float32Array, k: number): Float32Array<ArrayBuffer> => { const b = new Float32Array(k * n); b.set(a); return b; };
    const u = (a: Uint8Array): Uint8Array<ArrayBuffer> => { const b = new Uint8Array(4 * n); b.set(a); return b; };
    const i = new Int16Array(4 * n);
    i.set(this.nor);
    this.pos = f(this.pos, 3);
    this.nor = i;
    this.matA = u(this.matA);
    this.matB = u(this.matB);
    this.road = f(this.road, 4);
    this.extra = u(this.extra);
  }
  vertex(x: number, y: number, z: number, n: ArrayLike<number>, w: ArrayLike<number>, s: number, d: number, e: number, line: number, gum = 0, ao = 1, mark = 0): number {
    const at = this.count++;
    if (3 * at >= this.pos.length) this.grow();
    const { pos, nor, matA, matB, road, extra } = this;
    const o = 3 * at, q = 4 * at;
    pos[o] = x;
    pos[o + 1] = y;
    pos[o + 2] = z;
    for (let k = 0; k < 3; k++) nor[q + k] = Math.round(32767 * clamp(n[k], -1, 1));
    for (let k = 0; k < 4; k++) {
      matA[q + k] = Math.round(255 * clamp(w[k], 0, 1));
      matB[q + k] = Math.round(255 * clamp(w[k + 4], 0, 1));
    }
    road[q] = s;
    road[q + 1] = d;
    road[q + 2] = e;
    road[q + 3] = line;
    extra[q] = Math.round(255 * clamp(gum, 0, 1));
    extra[q + 1] = Math.round(255 * clamp(ao, 0, 1));
    extra[q + 2] = Math.round(255 * clamp(mark, 0, 1));
    return at;
  }
  /** Recopie un sommet, abaissé. */
  lower(v: number, by: number): number {
    const at = this.count++;
    if (3 * at >= this.pos.length) this.grow();
    this.pos.copyWithin(3 * at, 3 * v, 3 * v + 3);
    this.pos[3 * at + 2] -= by;
    this.nor.copyWithin(4 * at, 4 * v, 4 * v + 4);
    this.matA.copyWithin(4 * at, 4 * v, 4 * v + 4);
    this.matB.copyWithin(4 * at, 4 * v, 4 * v + 4);
    this.road.copyWithin(4 * at, 4 * v, 4 * v + 4);
    this.extra.copyWithin(4 * at, 4 * v, 4 * v + 4);
    return at;
  }
  attributes(): Record<string, THREE.BufferAttribute> {
    const n = this.count;
    return {
      position: new THREE.BufferAttribute(this.pos.slice(0, 3 * n), 3),
      normal: new THREE.BufferAttribute(this.nor.slice(0, 4 * n), 4, true),
      aMatA: new THREE.BufferAttribute(this.matA.slice(0, 4 * n), 4, true),
      aMatB: new THREE.BufferAttribute(this.matB.slice(0, 4 * n), 4, true),
      aRoad: new THREE.BufferAttribute(this.road.slice(0, 4 * n), 4),
      aExtra: new THREE.BufferAttribute(this.extra.slice(0, 4 * n), 4, true),
    };
  }
}

/** Une tuile : plusieurs finesses sur les mêmes sommets. */
export class LodTile {
  readonly mesh: THREE.Mesh;
  readonly center: THREE.Vector3;
  readonly radius: number;
  private readonly levels: THREE.BufferGeometry[] = [];
  readonly triangles: number[];
  private level = 0;
  /** La maille la plus fine. */
  get finest(): THREE.BufferGeometry {
    return this.levels[0];
  }
  constructor(attributes: Record<string, THREE.BufferAttribute>, indices: number[][], material: THREE.Material) {
    const pos = attributes.position;
    const big = pos.count > 65535;
    const box = new THREE.Box3().setFromBufferAttribute(pos);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    for (const idx of indices) {
      const g = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(attributes)) g.setAttribute(k, a);
      g.setIndex(new THREE.BufferAttribute(big ? Uint32Array.from(idx) : Uint16Array.from(idx), 1));
      g.boundingSphere = sphere;
      g.boundingBox = box;
      this.levels.push(g);
    }
    this.triangles = indices.map((i) => i.length / 3);
    this.center = sphere.center.clone();
    this.radius = sphere.radius;
    this.mesh = new THREE.Mesh(this.levels[0], material);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.receiveShadow = true;
    // Le sol se dessine après ce qui le cache (arbres, bâti, voitures) : c'est la matière la plus chère.
    this.mesh.renderOrder = 5;
  }
  /** `distance` : de l'œil au bord de la tuile ; `steps` : où passer à la finesse suivante. */
  select(distance: number, steps: readonly number[]): void {
    let l = 0;
    while (l < this.levels.length - 1 && distance > steps[l]) l++;
    if (l !== this.level) {
      this.level = l;
      this.mesh.geometry = this.levels[l];
    }
  }
  dispose(): void {
    for (const g of this.levels) g.dispose();
  }
}

export interface RibbonStyle {
  /** La trajectoire (écart à l'axe) et la gomme (0 à 1) le long de s. */
  line?: (s: number) => number;
  gum?: (s: number) => number;
  /** Les poids du terrain au-delà de la plateforme. */
  ground: (x: number, y: number, z: number, slope: number, out: Float32Array) => void;
  /** L'occlusion cuite d'un sommet. */
  ao?: (x: number, y: number) => number;
  /** Jusqu'où le ruban déborde son raccord (m). */
  margin?: number;
  tile?: number;
  /** Le plus grand pas le long de la route (m) : plus serré si elle est rugueuse. Une fonction : par tuile, de son début et de sa fin. */
  step?: number | ((s0: number, s1: number) => number);
  /** Les colonnes de plus sur la chaussée, en parts de sa demi-largeur (par tuile) : de quoi dessiner ses bosses. */
  across?: (s0: number, s1: number) => readonly number[];
  /** Là où le ruban ne se dessine pas (une autre route y passe) : une maille dont les quatre coins y sont est omise. */
  skip?: (x: number, y: number) => boolean;
}

/** Les bords d'un ruban, pour que le terrain sache où s'effacer : par nœud, l'écart à l'axe où il s'arrête de chaque côté. */
export interface RibbonExtent {
  left: Float32Array;
  right: Float32Array;
}

const NATURAL: Partial<Record<Look, boolean>> = { grass: true, meadow: true, gravel: true, dirt: true, rock: true };

interface Column {
  d: Float64Array;
  look: Int8Array;
  /** Pas de maille entre cette colonne et la suivante (une limite franche). */
  cut: boolean;
}

/** Jusqu'où s'étend le ruban : sa plateforme, son raccord et une marge, sans passer la mi-distance d'un autre brin. */
export function ribbonExtent(ground: Ground, index: number, margin: number): RibbonExtent {
  const road = ground.roads[index];
  const left = new Float32Array(road.n), right = new Float32Array(road.n);
  for (const side of [1, -1] as const) {
    const out = side > 0 ? left : right;
    for (let i = 0; i < road.n; i++) {
      const s = i * road.ds;
      const w = road.widths(s, side);
      const k = road.align.curvature[i] * side;
      let reach = w.platform + w.blend + margin;
      // Du côté du centre, rester en deçà.
      if (k > 1e-6) reach = Math.min(reach, Math.max(w.platform + 0.6 * w.blend, 0.9 / k));
      if (i % 4 === 0) {
        for (let a = w.platform; a < reach; a += 1.5) {
          const [x, y] = road.point(s, side * a);
          const other = ground.branches(x, y).find((b) => (b.road !== index || Math.abs(wrap(road, b.u - i)) > 30) && Math.abs(b.d) - b.platform < a - w.platform + 1);
          if (other) {
            reach = Math.max(w.platform + 0.5, a - 1.5);
            break;
          }
        }
      }
      out[i] = reach;
    }
    for (let i = 0; i < road.n; i++) if (i % 4 !== 0) {
      const a = i - (i % 4), b = a + 4 < road.n ? a + 4 : road.closed ? 0 : a;
      out[i] = Math.min(out[i], out[a] + ((out[b] - out[a]) * (i - a)) / 4 + 0.01);
    }
    // Les bords ne bougent pas plus vite que la moitié de leur avance.
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 1; i < road.n + 1; i++) out[i % road.n] = road.closed || i < road.n ? Math.min(out[i % road.n], out[i - 1] + 0.6 * road.ds) : out[i % road.n];
      for (let i = road.n - 2; i >= -1; i--) if (i >= 0 || road.closed) {
        const j = (i + road.n) % road.n;
        out[j] = Math.min(out[j], out[(j + 1) % road.n] + 0.6 * road.ds);
      }
    }
  }
  return { left, right };
}

const wrap = (r: Road, du: number): number => (r.closed ? (du > r.n / 2 ? du - r.n : du < -r.n / 2 ? du + r.n : du) : du);

/** Les rubans d'une route, en tuiles. */
function* ribbonSteps(ground: Ground, index: number, extent: RibbonExtent, style: RibbonStyle, material: THREE.Material): Generator<void, LodTile[]> {
  const road = ground.roads[index];
  const len = style.tile ?? 96;
  const count = Math.max(1, Math.round(road.length / len));
  const tiles: LodTile[] = [];
  const weights = new Float32Array(8);
  for (let k = 0; k < count; k++) {
    const s0 = (road.length * k) / count, s1 = (road.length * (k + 1)) / count;
    let kmax = 0;
    for (let s = s0; s <= s1; s += road.ds) kmax = Math.max(kmax, Math.abs(road.align.curvature[road.node(s)]));
    // Au bout d'une route ouverte, elle rejoint le terrain : des pas serrés.
    const most = typeof style.step === 'function' ? style.step(s0, s1) : (style.step ?? 2);
    const step = !road.closed && (k === 0 || k === count - 1) ? 0.6 : clamp(Math.sqrt((8 * 0.007) / Math.max(kmax, 1e-4)), Math.min(1, most), most);
    const n = Math.max(8, Math.ceil((s1 - s0) / step / 8) * 8);
    const st = Float64Array.from({ length: n + 1 }, (_, i) => s0 + ((s1 - s0) * i) / n);
    const across = style.across?.(s0, s1);
    const left = columns(road, 1, st, extent, across), right = columns(road, -1, st, extent, across);
    const all: Column[] = [];
    for (let i = right.length - 1; i >= 1; i--) all.push({ ...right[i], cut: right[i - 1].cut });
    all.push({ ...left[0], cut: false });
    all.push(...left.slice(1));
    // La coupure d'une colonne gauche porte sur la suivante ; à droite, l'ordre est renversé.
    for (let i = 0; i < left.length; i++) all[right.length - 1 + i].cut = left[i].cut;
    const soup = new GroundSoup();
    const cols = all.length;
    const skipped: boolean[] = [];
    for (let i = 0; i <= n; i++) {
      const s = st[i];
      const u = s / road.ds;
      const line = style.line?.(s) ?? 0, gum = style.gum?.(s) ?? 0;
      for (let c = 0; c < cols; c++) {
        const d = all[c].d[i];
        const side = d >= 0 ? 1 : -1;
        const w = road.widths(s, side);
        const [x, y] = road.point(s, d);
        ground.sample(x, y, sample);
        let z = sample.height;
        const a = Math.abs(d);
        const look = all[c].look[i];
        if (look < 0) {
          const nz = sample.normal[2];
          style.ground(x, y, z, Math.sqrt(1 - nz * nz) / nz, weights);
        } else {
          weights.fill(0);
          weights[look] = 1;
        }
        if (c === 0 || c === cols - 1) z -= 0.12;
        if (style.skip) skipped.push(style.skip(x, y));
        soup.vertex(x, y, z, sample.normal, weights, s, d, a - w.half, line, gum, style.ao?.(x, y) ?? 1, road.rumbleAt[road.node(s)]);
        void u;
      }
    }
    const indices: number[][] = [];
    for (const jump of [1, 2, 4]) {
      const idx: number[] = [];
      for (let i = 0; i + jump <= n; i += jump) for (let c = 0; c + 1 < cols; c++) {
        if (all[c].cut) continue;
        const a = i * cols + c, b = a + 1, e = (i + jump) * cols + c, f = e + 1;
        if (skipped[a] && skipped[b] && skipped[e] && skipped[f]) continue;
        // Une maille réduite à rien des deux côtés ne se dessine pas.
        if (Math.abs(all[c].d[i] - all[c + 1].d[i]) < 1e-4 && Math.abs(all[c].d[i + jump] - all[c + 1].d[i + jump]) < 1e-4) continue;
        idx.push(a, e, b, b, e, f);
      }
      indices.push(idx);
    }
    tiles.push(new LodTile(soup.attributes(), indices, material));
    yield;
  }
  return tiles;
}

/** Les tuiles d'une route, d'un coup. */
export const ribbonTiles = (...a: Parameters<typeof ribbonSteps>): LodTile[] => atOnce(ribbonSteps(...a));
/** Les mêmes, en rendant la main à la page entre deux tuiles. */
export const ribbonTilesLater = (...a: Parameters<typeof ribbonSteps>): Promise<LodTile[]> => sliced(ribbonSteps(...a));

/** Les colonnes d'un côté, de l'axe vers le large. */
function columns(road: Road, side: 1 | -1, st: Float64Array, extent: RibbonExtent, across: readonly number[] = [0.35, 0.7]): Column[] {
  const m = st.length;
  const spec = road.spec;
  const w = new Float64Array(m), p = new Float64Array(m), b = new Float64Array(m), ext = new Float64Array(m), sh = new Float64Array(m);
  let anyKerb = false, anyShoulder = false, anyDitch = false;
  const kerbOn = new Uint8Array(m);
  const ex = side > 0 ? extent.left : extent.right;
  const ditch = side > 0 ? spec.ditch?.left : spec.ditch?.right;
  for (let i = 0; i < m; i++) {
    const q = road.widths(st[i], side);
    w[i] = q.half;
    p[i] = q.platform;
    b[i] = q.blend;
    sh[i] = q.shoulder;
    ext[i] = ex[road.node(st[i])];
    if (q.kerb > 0.004) {
      anyKerb = true;
      kerbOn[i] = 1;
    }
    if (q.shoulder > 0.02) anyShoulder = true;
    if (ditch && ditch(st[i]) > 0.02) anyDitch = true;
  }
  const out: Column[] = [];
  const add = (f: (i: number) => number, look: (i: number) => number, cut = false): void => {
    out.push({ d: Float64Array.from({ length: m }, (_, i) => side * f(i)), look: Int8Array.from({ length: m }, (_, i) => look(i)), cut });
  };
  const roadLook = lookIndex(spec.look ?? 'asphalt');
  const vergeLook = spec.vergeLook ? lookIndex(spec.vergeLook) : -1;
  add(() => 0, () => roadLook);
  const natural = NATURAL[spec.look ?? 'asphalt'] ?? false;
  if (spec.ruts) {
    // Les ornières : de quoi en dessiner le creux.
    for (const a of [0.3, 0.46, 0.58, 0.68, 0.76, 0.84, 0.94, 1.06, 1.25]) add(() => a, () => roadLook);
    add((i) => Math.max(1.5, w[i] * 0.75), () => roadLook);
  } else for (const f of across) add((i) => w[i] * f, () => roadLook);
  // Un bord d'enrobé est franc ; celui d'une piste se fond dans l'accotement.
  if (natural) add((i) => w[i] - 0.3, () => roadLook);
  else add((i) => w[i], () => roadLook, true);
  let edge = natural ? Float64Array.from(w, (v) => v + 0.3) : Float64Array.from(w);
  const kerbIdx = lookIndex('kerb');
  const shoulderLook = spec.shoulder ? lookIndex(spec.shoulder.look) : vergeLook;
  if (anyKerb) {
    const kw = road.kerbWidth;
    const look = (i: number): number => (kerbOn[i] ? kerbIdx : sh[i] > 0.02 ? shoulderLook : vergeLook);
    for (const f of [0, 0.17, 0.33, 0.5, 0.66, 0.83]) add((i) => w[i] + f * kw, look);
    add((i) => w[i] + kw, look, true);
    edge = Float64Array.from(w, (v) => v + kw);
  }
  // Les limites suivantes : l'accotement, puis chaque bande.
  interface Strip { a: Float64Array; b: Float64Array; look: Int8Array; soft: boolean }
  const strips: Strip[] = [];
  if (anyShoulder) strips.push({ a: edge, b: Float64Array.from(edge, (v, i) => v + sh[i]), look: Int8Array.from(sh, (v) => (v > 0.02 ? shoulderLook : vergeLook)), soft: true });
  const bands = road.bands.filter((q) => q.side === side).map((q) => ({ q, on: Uint8Array.from(st, (s) => (q.outer[road.node(s)] > q.inner[road.node(s)] ? 1 : 0)) })).filter((x) => x.on.some((v) => v));
  bands.sort((x, y) => {
    const mean = (t: typeof x): number => {
      let sum = 0, c = 0;
      st.forEach((s, i) => {
        if (t.on[i]) {
          sum += t.q.inner[road.node(s)];
          c++;
        }
      });
      return sum / c;
    };
    return mean(x) - mean(y);
  });
  for (const { q, on } of bands) {
    const a = new Float64Array(m), c = new Float64Array(m), look = new Int8Array(m);
    for (let i = 0; i < m; i++) {
      let j = i;
      if (!on[i]) {
        // Hors de la bande : repliée sur le bord de sa station active la plus proche.
        let best = 1e9;
        for (let t = 0; t < m; t++) if (on[t] && Math.abs(t - i) < best) {
          best = Math.abs(t - i);
          j = t;
        }
      }
      const node = road.node(st[j]);
      a[i] = q.inner[node];
      c[i] = on[i] ? q.outer[node] : q.inner[node];
      look[i] = on[i] ? lookIndex(q.look) : vergeLook;
    }
    strips.push({ a, b: c, look, soft: NATURAL[q.look] ?? false });
  }
  let prev = edge;
  let first = true, softBefore = false;
  for (const s of strips) {
    // Le bord intérieur ne recule pas sous le précédent.
    const a = Float64Array.from(s.a, (v, i) => Math.max(v, prev[i])), c = Float64Array.from(s.b, (v, i) => Math.max(v, a[i]));
    const gapTo = a;
    const t = s.soft ? 0.3 : 0;
    const anyGap = gapTo.some((v, i) => v > prev[i] + 0.05);
    // Après une bande au bord fondu, une franche reprend où la première finit : sans cette colonne, un vide de la largeur du fondu.
    if (anyGap || first || (softBefore && !s.soft)) add((i) => prev[i], () => vergeLook);
    if (anyGap) add((i) => Math.max(prev[i], a[i] - t), () => vergeLook, !s.soft);
    else if (!s.soft) out[out.length - 1].cut = true;
    softBefore = s.soft;
    const half = (i: number): number => 0.5 * (a[i] + c[i]);
    const isSmall = (i: number): boolean => c[i] - a[i] < 0.02;
    add((i) => Math.min(half(i), a[i] + (anyGap ? t : 0)), (i) => (isSmall(i) ? vergeLook : s.look[i]));
    add((i) => half(i), (i) => (isSmall(i) ? vergeLook : s.look[i]));
    add((i) => Math.max(half(i), c[i] - t), (i) => (isSmall(i) ? vergeLook : s.look[i]), !s.soft);
    prev = Float64Array.from(c, (v) => v + t);
    first = false;
  }
  add((i) => prev[i], () => vergeLook);
  const start = prev;
  if (anyDitch) {
    for (const f of [0, 0.2, 0.36, 0.5, 0.64, 0.8, 1]) add((i) => Math.max(start[i] + 0.01, p[i] - DITCH_WIDTH * (1 - f)), () => (f >= 1 ? -1 : vergeLook));
  } else add((i) => Math.max(start[i] + 0.01, p[i]), () => (vergeLook >= 0 ? vergeLook : -1));
  for (const f of [0.25, 0.5, 0.75, 1]) add((i) => Math.max(start[i] + 0.02 + 0.001 * f, Math.min(p[i] + b[i] * f, p[i] + f * (ext[i] - p[i]))), () => -1);
  add((i) => Math.max(start[i] + 0.1, ext[i] - 0.4, p[i] + 0.1), () => -1);
  add((i) => Math.max(start[i] + 0.4, ext[i]), () => -1);
  // Croissantes, quoi qu'il arrive.
  for (let c = 1; c < out.length; c++) for (let i = 0; i < m; i++) if (side * out[c].d[i] < side * out[c - 1].d[i]) out[c].d[i] = out[c - 1].d[i];
  return out;
}

export interface TerrainStyle {
  ground: (x: number, y: number, z: number, slope: number, out: Float32Array) => void;
  ao?: (x: number, y: number) => number;
  cell: number;
  /** Mailles par tuile (une puissance de deux). */
  tile: number;
}

/** Les tuiles du terrain ; sous les rubans, elles s'enfoncent. */
function* terrainSteps(ground: Ground, extents: readonly RibbonExtent[], box: { x0: number; x1: number; y0: number; y1: number }, style: TerrainStyle, material: THREE.Material): Generator<void, LodTile[]> {
  const { cell, tile } = style;
  const tx = Math.ceil((box.x1 - box.x0) / (cell * tile)), ty = Math.ceil((box.y1 - box.y0) / (cell * tile));
  const tiles: LodTile[] = [];
  const weights = new Float32Array(8);
  const row = tile + 1;
  for (let j = 0; j < ty; j++) for (let i = 0; i < tx; i++) {
    const ox = box.x0 + i * cell * tile, oy = box.y0 + j * cell * tile;
    const soup = new GroundSoup();
    const under = new Float32Array(row * row);
    for (let b = 0; b < row; b++) for (let a = 0; a < row; a++) {
      const x = ox + a * cell, y = oy + b * cell;
      ground.sample(x, y, sample);
      const z = sample.height;
      const n = [sample.normal[0], sample.normal[1], sample.normal[2]];
      const slope = Math.sqrt(1 - n[2] * n[2]) / n[2];
      style.ground(x, y, z, slope, weights);
      let inside = -1e9;
      for (const q of ground.branches(x, y)) {
        const r = ground.roads[q.road];
        if (!r.closed && (q.u < 0.5 || q.u > r.n - 1.5)) continue;
        const node = ((Math.round(q.u) % r.n) + r.n) % r.n;
        const e = q.d >= 0 ? extents[q.road].left[node] : extents[q.road].right[node];
        inside = Math.max(inside, e - Math.abs(q.d));
      }
      under[b * row + a] = inside;
      // Sous un ruban : le terrain s'enfonce ; à sa lisière, il recule en profondeur (le nuanceur) : le ruban, plus fin, passe toujours devant.
      const sink = (inside > 0.8 ? 0.04 : 0) + (0.6 + 0.8 * Math.min(1.5, slope)) * smooth(1.1 * cell, 2.2 * cell, inside);
      soup.vertex(x, y, z - sink, n, weights, 0, 0, 60, 0, 0, style.ao?.(x, y) ?? 1, smooth(-0.6 * cell, 0.3 * cell, inside));
    }
    // Une jupe au bord, pour les raccords entre finesses.
    const skirt: number[] = [];
    const edge: number[] = [];
    for (let a = 0; a < tile; a++) edge.push(a);
    for (let b = 0; b < tile; b++) edge.push(b * row + tile);
    for (let a = tile; a > 0; a--) edge.push(tile * row + a);
    for (let b = tile; b > 0; b--) edge.push(b * row);
    for (const v of edge) skirt.push(soup.lower(v, cell * 0.6));
    const indices: number[][] = [];
    for (let jump = 1; jump <= 8; jump *= 2) {
      const idx: number[] = [];
      for (let b = 0; b < tile; b += jump) for (let a = 0; a < tile; a += jump) {
        const v00 = b * row + a, v10 = v00 + jump, v01 = v00 + jump * row, v11 = v01 + jump;
        const hide = Math.min(under[v00], under[v10], under[v01], under[v11]);
        if (hide > 2.4 * cell) continue;
        if (((a + b) / jump) % 2 === 0) idx.push(v00, v10, v11, v00, v11, v01);
        else idx.push(v00, v10, v01, v10, v11, v01);
      }
      for (let k = 0; k < edge.length; k += jump) {
        const a = edge[k], b = edge[(k + jump) % edge.length], c = skirt[k], d = skirt[(k + jump) % edge.length];
        if (Math.min(under[a], under[b]) > 2.4 * cell) continue;
        idx.push(a, c, b, b, c, d);
      }
      indices.push(idx);
    }
    if (indices[0].length === 0) continue;
    tiles.push(new LodTile(soup.attributes(), indices, material));
    yield;
  }
  return tiles;
}

/** Les tuiles du terrain, d'un coup. */
export const terrainTiles = (...a: Parameters<typeof terrainSteps>): LodTile[] => atOnce(terrainSteps(...a));
/** Les mêmes, en rendant la main à la page entre deux tuiles. */
export const terrainTilesLater = (...a: Parameters<typeof terrainSteps>): Promise<LodTile[]> => sliced(terrainSteps(...a));

export interface FarStyle {
  /** La hauteur du pays au loin, et ses matières. */
  height: (x: number, y: number) => number;
  ground: (x: number, y: number, z: number, slope: number, out: Float32Array) => void;
  /** Assombrit (une forêt, au loin). */
  ao?: (x: number, y: number, z: number, slope: number) => number;
  radius: number;
  rings: number;
  around: number;
}

/** Le pays au-delà de la carte : un anneau qui part de son bord et monte jusqu'à l'horizon. */
export function farLand(ground: Ground, box: { x0: number; x1: number; y0: number; y1: number }, style: FarStyle, material: THREE.Material): THREE.Mesh {
  const soup = new GroundSoup();
  const cx = 0.5 * (box.x0 + box.x1), cy = 0.5 * (box.y0 + box.y1), hx = 0.5 * (box.x1 - box.x0), hy = 0.5 * (box.y1 - box.y0);
  const { around, rings } = style;
  const P: number[] = [];
  for (let r = 0; r <= rings; r++) for (let k = 0; k < around; k++) {
    const t = (2 * Math.PI * k) / around;
    const ux = Math.cos(t), uy = Math.sin(t);
    const edge = Math.min(hx / Math.max(1e-6, Math.abs(ux)), hy / Math.max(1e-6, Math.abs(uy)));
    const f = r / rings;
    const radius = edge + (style.radius - edge) * Math.pow(f, 2.1);
    const x = cx + ux * radius, y = cy + uy * radius;
    const inner = ground.height(clamp(x, box.x0 + 0.5, box.x1 - 0.5), clamp(y, box.y0 + 0.5, box.y1 - 0.5));
    const mixT = smooth(0, 0.32, f);
    P.push(x, y, (r === 0 ? -1.2 : 0) + inner + (style.height(x, y) - inner) * mixT);
  }
  const weights = new Float32Array(8);
  for (let r = 0; r <= rings; r++) for (let k = 0; k < around; k++) {
    const at = (rr: number, kk: number): number => 3 * (clamp(rr, 0, rings) * around + ((kk + around) % around));
    const i = at(r, k), a = at(r + 1, k), b = at(r - 1, k), c = at(r, k + 1), d = at(r, k - 1);
    const ux = P[a] - P[b], uy = P[a + 1] - P[b + 1], uz = P[a + 2] - P[b + 2], vx = P[c] - P[d], vy = P[c + 1] - P[d + 1], vz = P[c + 2] - P[d + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    if (nz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const slope = Math.hypot(nx, ny) / Math.max(0.05, nz);
    style.ground(P[i], P[i + 1], P[i + 2], slope, weights);
    soup.vertex(P[i], P[i + 1], P[i + 2], [nx / l, ny / l, nz / l], weights, 0, 0, 60, 0, 0, style.ao?.(P[i], P[i + 1], P[i + 2], slope) ?? 1);
  }
  const idx: number[] = [];
  for (let r = 0; r < rings; r++) for (let k = 0; k < around; k++) {
    const a = r * around + k, b = r * around + ((k + 1) % around), c = a + around, d = b + around;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(soup.attributes())) g.setAttribute(k, a);
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 6;
  return mesh;
}

/** Une bande finement maillée posée sur le sol (une piste d'épreuve) : du relief que les tuiles du terrain sont trop larges pour montrer. */
export function fineStrip(ground: Ground, box: { x0: number; x1: number; y0: number; y1: number }, du: number, dv: number, look: Look, material: THREE.Material, edge = 0): LodTile {
  const nx = Math.ceil((box.x1 - box.x0) / du);
  // En travers : des pas serrés sur `edge` à chaque bord (où le relief s'efface), puis le pas voulu.
  const vs: number[] = [];
  if (edge > 0) for (let k = 0; k < 8; k++) vs.push(box.y0 + (edge * k) / 8);
  const inner = Math.max(1, Math.round((box.y1 - box.y0 - 2 * edge) / dv));
  for (let k = 0; k <= inner; k++) vs.push(box.y0 + edge + ((box.y1 - box.y0 - 2 * edge) * k) / inner);
  if (edge > 0) for (let k = 1; k <= 8; k++) vs.push(box.y1 - edge + (edge * k) / 8);
  const ny = vs.length - 1;
  const soup = new GroundSoup();
  const weights = new Float32Array(8);
  weights[lookIndex(look)] = 1;
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const x = box.x0 + ((box.x1 - box.x0) * i) / nx, y = vs[j];
    ground.sample(x, y, sample);
    soup.vertex(x, y, sample.height, sample.normal, weights, 0, 0, 60, 0);
  }
  const indices: number[][] = [];
  const row = nx + 1;
  for (const jump of [1, 4]) {
    const idx: number[] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i + jump <= nx; i += jump) {
      const a = j * row + i, b = a + jump, c = a + row, d = c + jump;
      idx.push(a, b, d, a, d, c);
    }
    indices.push(idx);
  }
  const t = new LodTile(soup.attributes(), indices, material);
  return t;
}
