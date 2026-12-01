// Le sol d'une ville : la chaussée, ses caniveaux, ses bordures et ses trottoirs, maillés d'après les îlots ; et la peinture, posée dessus. Une seule
// matière, mouillée : l'enrobé luit, l'eau reste dans les creux et les caniveaux, et l'un comme l'autre reflètent ce que montre le miroir (mirror.ts).
import * as THREE from 'three';
import type { GroundSample } from '../types.ts';
import type { Block, Streets } from '../kit/blocks.ts';
import { CURB_FACE, DROP_FADE } from '../kit/blocks.ts';
import { clamp } from '../kit/num.ts';
import { SKY_AMBIENT, type AmbientUniforms, type GroundMaterial } from './groundMaterial.ts';
import { LodTile } from './groundMesh.ts';
import { LAMP_GLSL, type LampUniforms } from './lamps.ts';
import { PARKED_GLSL, type ParkedShade } from './parked.ts';
import { detailTexture, noiseTexture } from './textures.ts';

/** Les matières, par leur numéro. */
export const URBAN = { asphalt: 0, cobble: 1, slab: 2, granite: 3, grass: 4, paver: 5, concrete: 6 } as const;
export type UrbanKind = (typeof URBAN)[keyof typeof URBAN];

const sample: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'asphalt', grip: 1 };
type GroundFn = (x: number, y: number, out: GroundSample) => GroundSample;

/** Les sommets d'une tuile : place, normale, et [matière, distance à la bordure, occlusion, réserve]. */
class Soup {
  private pos = new Float32Array(3 * 1024);
  private nor = new Int16Array(4 * 1024);
  private mat = new Uint8Array(4 * 1024);
  count = 0;
  vertex(x: number, y: number, z: number, n: readonly number[], kind: number, edge: number, ao: number): number {
    const at = this.count++, o = 3 * at, q = 4 * at;
    if (o >= this.pos.length) {
      const p = new Float32Array(2 * this.pos.length), m = new Int16Array(2 * this.nor.length), k = new Uint8Array(2 * this.mat.length);
      p.set(this.pos);
      m.set(this.nor);
      k.set(this.mat);
      this.pos = p;
      this.nor = m;
      this.mat = k;
    }
    this.pos[o] = x;
    this.pos[o + 1] = y;
    this.pos[o + 2] = z;
    this.nor[q] = 32767 * n[0];
    this.nor[q + 1] = 32767 * n[1];
    this.nor[q + 2] = 32767 * n[2];
    this.mat[q] = kind;
    this.mat[q + 1] = edge > 4 ? 252 : edge * 63;
    this.mat[q + 2] = ao > 1 ? 255 : ao * 255;
    return at;
  }
  attributes(): Record<string, THREE.BufferAttribute> {
    const n = this.count;
    return {
      position: new THREE.BufferAttribute(this.pos.slice(0, 3 * n), 3),
      normal: new THREE.BufferAttribute(this.nor.slice(0, 4 * n), 4, true),
      aUrban: new THREE.BufferAttribute(this.mat.slice(0, 4 * n), 4),
    };
  }
}

export interface UrbanMesh {
  tile: number;
  /** La maille de la chaussée, au milieu des rues (m). */
  cell: number;
  /** Où la chaussée se maille plus fin : des boîtes, et leur maille. */
  fine: readonly { x0: number; x1: number; y0: number; y1: number; cell: number }[];
  /** La matière de la chaussée ; l'occlusion d'un point. */
  road: (x: number, y: number) => UrbanKind;
  ao?: (x: number, y: number) => number;
  /** Jusqu'où le trottoir s'étend derrière la bordure (m). */
  walk: (b: Block) => number;
  walkKind: (b: Block) => UrbanKind;
  box: { x0: number; x1: number; y0: number; y1: number };
  /** Ce qui ne se dessine pas : le dedans d'un îlot bâti, l'eau. */
  skip?: (x: number, y: number) => boolean;
}

/** Les rangées de chaussée d'un contour : jusqu'au milieu d'une rue ; au-delà de `CORE`, une grille. */
const ROAD_ROWS = [0, 0.45, 1, 1.7, 2.42, 5.15], DENSE_ROWS = [0, 0.16, 0.3, 0.44, 0.6, 0.74, 1.2, 1.8, 2.42, 3.3, 4.2, 5.15];
const CORE = 5.005;

/** Les tuiles du sol. */
export function urbanTiles(streets: Streets, ground: GroundFn, o: UrbanMesh, material: THREE.Material): LodTile[] {
  const tiles = new Map<string, { soup: Soup; near: number[]; far: number[] }>();
  const tile = (x: number, y: number): { soup: Soup; near: number[]; far: number[] } => {
    const k = `${Math.floor(x / o.tile)},${Math.floor(y / o.tile)}`;
    let t = tiles.get(k);
    if (!t) tiles.set(k, (t = { soup: new Soup(), near: [], far: [] }));
    return t;
  };
  // Des pavés, on ne dessine que les affaissements : la normale d'une pierre, prise à un sommet, ferait onduler l'eau.
  const smooth: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'asphalt', grip: 1 };
  const broad = (x: number, y: number): readonly number[] => {
    const e = clamp(0.8 * (streets.distance(x, y) - 0.03), 0.02, 0.7), l = ground(x - e, y, smooth).height, r = ground(x + e, y, smooth).height, d = ground(x, y - e, smooth).height, u = ground(x, y + e, smooth).height;
    const gx = (r - l) / (2 * e), gy = (u - d) / (2 * e), k = 1 / Math.sqrt(1 + gx * gx + gy * gy);
    return [-gx * k * 0.5, -gy * k * 0.5, k];
  };
  /** La hauteur d'un sommet : sur des pavés, la moyenne des pierres alentour. */
  const height = (x: number, y: number, kind: number): number => {
    let sum = ground(x, y, smooth).height;
    if (kind !== URBAN.cobble) return sum;
    // Sans passer la bordure.
    const r = clamp(0.8 * (streets.distance(x, y) - 0.03), 0, 0.26);
    for (let k = 0; k < 8; k++) sum += ground(x + r * Math.cos((k * Math.PI) / 4), y + r * Math.sin((k * Math.PI) / 4), smooth).height;
    return sum / 9;
  };
  const put = (s: Soup, x: number, y: number, kind: number, edge: number): number => {
    ground(x, y, sample);
    return s.vertex(x, y, height(x, y, kind), kind === URBAN.cobble ? broad(x, y) : sample.normal, kind, edge, o.ao?.(x, y) ?? 1);
  };

  // ── Les contours : la chaussée du bord, la bordure, le trottoir ──
  for (const b of streets.blocks) {
    const { outline } = b;
    const walk = o.walk(b), kind = o.walkKind(b);
    // Des abscisses plus serrées là où la bordure s'abaisse, ou la chaussée bouge.
    const st: number[] = [], tight: number[] = [];
    const bx = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
    for (const p of b.points) {
      bx.x0 = Math.min(bx.x0, p[0] - 6);
      bx.x1 = Math.max(bx.x1, p[0] + 6);
      bx.y0 = Math.min(bx.y0, p[1] - 6);
      bx.y1 = Math.max(bx.y1, p[1] + 6);
    }
    const drops = streets.drops.filter((d) => d.x > bx.x0 - d.reach && d.x < bx.x1 + d.reach && d.y > bx.y0 - d.reach && d.y < bx.y1 + d.reach);
    const fine = o.fine.filter((f) => f.x1 > bx.x0 && f.x0 < bx.x1 && f.y1 > bx.y0 && f.y0 < bx.y1);
    const busyAt = (x: number, y: number): number => (fine.some((f) => x > f.x0 - 1.5 && x < f.x1 + 1.5 && y > f.y0 - 1.5 && y < f.y1 + 1.5) ? 2
      : drops.some((d) => Math.abs((x - d.x) * d.ex + (y - d.y) * d.ey) < d.half + DROP_FADE + 0.5 && Math.abs(-(x - d.x) * d.ey + (y - d.y) * d.ex) < d.reach + 1) ? 1 : 0);
    for (const p of outline.pieces) {
      if (p.kind === 'arc') {
        const n = Math.max(2, Math.ceil(p.length / Math.min(0.6, 0.12 * p.r + 0.2)));
        for (let i = 0; i < n; i++) {
          const s = p.s0 + (p.length * i) / n, q = outline.at(s);
          st.push(s);
          tight.push(fine.some((f) => q.x > f.x0 - 2 && q.x < f.x1 + 2 && q.y > f.y0 - 2 && q.y < f.y1 + 2) ? 2 : 0);
        }
        continue;
      }
      let s = p.s0;
      while (s < p.s0 + p.length - 1e-6) {
        st.push(s);
        const q = outline.at(s + 1e-9);
        const busy = busyAt(q.x, q.y);
        tight.push(busy);
        if (busy === 2) s += fine.every((f) => f.cell >= 0.5 || q.x < f.x0 - 1.5 || q.x > f.x1 + 1.5 || q.y < f.y0 - 1.5 || q.y > f.y1 + 1.5) ? 0.62 : 0.26;
        else if (busy) s += 0.42;
        else {
          // Un grand pas n'entre pas d'un coup dans ce qui en demande de petits.
          const e = outline.at(Math.min(s + 3, p.s0 + p.length - 1e-6)), m = outline.at(Math.min(s + 1.5, p.s0 + p.length - 1e-6));
          s += busyAt(e.x, e.y) || busyAt(m.x, m.y) ? 0.7 : 3;
        }
      }
    }
    st.push(outline.length);
    const maxIn = (s: number): number => {
      const p = outline.pieces.find((q) => s >= q.s0 - 1e-9 && s < q.s0 + q.length - 1e-9) ?? outline.pieces[outline.pieces.length - 1];
      return p.kind === 'arc' && p.turn > 0 ? Math.max(0.3, p.r - 0.15) : 1e9;
    };
    const inner = [0.28, 0.75, 1.5, walk].filter((v) => v <= walk + 1e-9);
    if (inner[inner.length - 1] < walk) inner.push(walk);
    // Chaque groupe de rangées : sa matière, ses écarts (positifs vers la rue) ; plus serrées là où quelque chose bouge.
    const layout = (dense: number): { kind: number; d: number[]; face?: boolean }[] => [
      { kind: -1, d: [...(dense === 2 ? DENSE_ROWS : ROAD_ROWS)].reverse() },
      { kind: URBAN.granite, d: [0, -CURB_FACE], face: true },
      { kind: URBAN.granite, d: [-CURB_FACE, -0.28] },
      { kind, d: (dense === 1 ? inner : [0.28, walk]).map((v) => -v) },
    ];
    const layouts = [layout(0), layout(1), layout(2)];
    let last: { t: ReturnType<typeof tile>; rows: number[][]; groups: ReturnType<typeof layout> } | null = null;
    // Une rue étroite s'arrête en son milieu : l'autre bord fait le reste.
    const reach = (s: number): number => {
      const far = (d: number): boolean => {
        const q = outline.at(s, d);
        return streets.distance(q.x, q.y) >= d - 0.04;
      };
      if (far(5.15)) return 5.15;
      let lo = 1.6, hi = 5.15;
      for (let k = 0; k < 5; k++) {
        const m = 0.5 * (lo + hi);
        if (far(m)) lo = m;
        else hi = m;
      }
      // Un peu au-delà du milieu : les deux bords se recouvrent, rien ne bâille à l'entrée d'un carrefour.
      return Math.min(5.15, hi + 0.6);
    };
    const row = (t: ReturnType<typeof tile>, s: number, groups: ReturnType<typeof layout>): number[][] => {
      const lim = maxIn(s), open = reach(s);
      return groups.map((g) => g.d.map((d0) => {
        const d = d0 > open ? open : d0;
        const at = outline.at(s, Math.max(d, -lim));
        if (g.face) {
          const q = outline.at(s, d === 0 ? 0.002 : -CURB_FACE - 0.002);
          ground(q.x, q.y, sample);
          return t.soup.vertex(at.x, at.y, sample.height, [at.nx, at.ny, 0.15], URBAN.granite, 0, (d === 0 ? 0.75 : 1) * (o.ao?.(at.x, at.y) ?? 1));
        }
        // Le dessus de la bordure commence juste derrière sa face ; la chaussée s'arrête juste devant.
        const e = d === 0 ? 0.002 : d === -CURB_FACE ? -CURB_FACE - 0.002 : d;
        const q = e === d ? at : outline.at(s, e);
        ground(q.x, q.y, sample);
        const road = g.kind < 0 ? o.road(at.x, at.y) : g.kind, h = road === URBAN.cobble && d > 0.1 ? height(q.x, q.y, road) : sample.height, normal = road === URBAN.cobble && d > 0.1 ? broad(q.x, q.y) : sample.normal;
        return t.soup.vertex(at.x, at.y, h, normal, road, g.kind < 0 ? Math.max(0, d) : 0, (g.kind < 0 && d < 0.4 ? 0.8 : 1) * (o.ao?.(at.x, at.y) ?? 1));
      }));
    };
    tight.push(tight[0]);
    for (let i = 0; i + 1 < st.length; i++) {
      const m = outline.at((st[i] + st[i + 1]) / 2);
      if (o.skip?.(m.x, m.y)) {
        last = null;
        continue;
      }
      const t = tile(m.x, m.y);
      const groups: ReturnType<typeof layout> = layouts[tight[i]];
      const a: number[][] = last && last.t === t && last.groups === groups ? last.rows : row(t, st[i], groups);
      const c = row(t, st[i + 1], groups);
      groups.forEach((g, k) => {
        for (let r = 0; r + 1 < g.d.length; r++) {
          const p0 = a[k][r], p1 = a[k][r + 1], q0 = c[k][r], q1 = c[k][r + 1];
          t.near.push(p0, q0, p1, p1, q0, q1);
          // De loin : moins de rangées de chaussée.
          if (k > 0 || r % 2 === 0) {
            const e1 = k > 0 ? r + 1 : Math.min(g.d.length - 1, r + 2);
            t.far.push(p0, q0, a[k][e1], a[k][e1], q0, c[k][e1]);
          }
        }
      });
      last = { t, rows: c, groups };
    }
  }

  // ── Le milieu : une grille, coupée à l'écart voulu des contours ; et le dedans des îlots qu'on voit ──
  const dist = (x: number, y: number): number => clamp(streets.distance(x, y), -6, 6);
  const interior = (b: Block): boolean => b.kind === 'plaza' || b.kind === 'park' || b.kind === 'island' || b.kind === 'median';
  const nx = Math.ceil((o.box.x1 - o.box.x0) / o.cell), ny = Math.ceil((o.box.y1 - o.box.y0) / o.cell);
  const emit = (x0: number, y0: number, size: number): void => {
    const P = [[x0, y0], [x0 + size, y0], [x0 + size, y0 + size], [x0, y0 + size]];
    const D = P.map(([x, y]) => dist(x, y));
    const mx = x0 + size / 2, my = y0 + size / 2, Dm = dist(mx, my);
    const cut = (kind: number, level: (v: number) => number): void => {
      const L = D.map(level), m = level(Dm);
      if (Math.max(...L, m) <= 0 || o.skip?.(mx, my)) return;
      const t = tile(mx, my);
      // Le polygone coupé par la ligne de niveau.
      const clip = (P0: number[][], L0: number[]): void => {
        const poly: number[][] = [], n = P0.length;
        for (let k = 0; k < n; k++) {
          const a = L0[k], c = L0[(k + 1) % n], p = P0[k], q = P0[(k + 1) % n];
          if (a >= 0) poly.push(p);
          if (a * c < 0) {
            const f = a / (a - c);
            poly.push([p[0] + f * (q[0] - p[0]), p[1] + f * (q[1] - p[1])]);
          }
        }
        if (poly.length < 3) return;
        const v = poly.map(([x, y]) => put(t.soup, x, y, kind, 4));
        for (let k = 1; k + 1 < v.length; k++) {
          t.near.push(v[0], v[k], v[k + 1]);
          t.far.push(v[0], v[k], v[k + 1]);
        }
      };
      // Une crête passe au milieu (le milieu d'une rue qui s'ouvre) : quatre triangles la gardent.
      if (m > Math.max(...L) && Math.min(...L) < 0) for (let k = 0; k < 4; k++) clip([P[k], P[(k + 1) % 4], [mx, my]], [L[k], L[(k + 1) % 4], m]);
      else clip(P, L);
    };
    if (Math.max(...D, Dm) > CORE) cut(o.road(x0 + size / 2, y0 + size / 2), (v) => v - CORE);
    const low = D.indexOf(Math.min(...D));
    if (D[low] < 0) {
      streets.find(P[low][0], P[low][1]);
      const b = streets.blocks[streets.block];
      if (b && interior(b)) cut(b.kind === 'plaza' ? URBAN.paver : URBAN.grass, (v) => -v - (o.walk(b) - 0.12));
    }
  };
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const x = o.box.x0 + i * o.cell, y = o.box.y0 + j * o.cell;
    // Loin au milieu d'un îlot bâti : rien.
    streets.find(x + o.cell / 2, y + o.cell / 2);
    const inside = streets.block >= 0 && streets.d < 3 && interior(streets.blocks[streets.block]);
    if (streets.d < CORE - 1.5 * o.cell && !inside) continue;
    const f = o.fine.find((q) => x + o.cell > q.x0 && x < q.x1 && y + o.cell > q.y0 && y < q.y1);
    // À la lisière des bandes, un carré peut n'avoir que son milieu au-delà : il se découpe.
    const c = o.cell, at = streets.d;
    const edge = at > CORE - 1.6 && (at < CORE + 0.5 || Math.min(dist(x, y), dist(x + c, y), dist(x, y + c), dist(x + c, y + c)) < CORE) ? 4 : 1;
    const k = f ? Math.max(edge, Math.round(o.cell / f.cell)) : edge;
    for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) emit(x + (a * o.cell) / k, y + (b * o.cell) / k, o.cell / k);
  }
  return [...tiles.values()].map((t) => new LodTile(t.soup.attributes(), [t.near, t.far], material));
}

// ── La peinture ──

/** Une marque : un rectangle posé au sol, dans la direction `heading` ; `tip` : un triangle, la pointe devant. */
export interface Mark {
  x: number;
  y: number;
  heading: number;
  length: number;
  width: number;
  tip?: boolean;
  /** Jaune plutôt que blanche. */
  yellow?: boolean;
}

/** Toute la peinture d'une ville, par tuiles. */
export function markTiles(marks: readonly Mark[], ground: GroundFn, tile: number, material: THREE.Material): THREE.Mesh[] {
  const bins = new Map<string, Mark[]>();
  for (const m of marks) {
    const k = `${Math.floor(m.x / tile)},${Math.floor(m.y / tile)}`;
    const b = bins.get(k);
    if (b) b.push(m);
    else bins.set(k, [m]);
  }
  return [...bins.values()].map((list) => {
    const pos: number[] = [], nor: number[] = [], mat: number[] = [], mark: number[] = [], idx: number[] = [];
    for (const m of list) {
      const c = Math.cos(m.heading), s = Math.sin(m.heading);
      const hu = m.length / 2, hv = m.width / 2, pad = 0.14;
      const n = Math.max(1, Math.ceil((m.length + 2 * pad) / 1.6));
      const base = pos.length / 3;
      for (let i = 0; i <= n; i++) for (const v of [-hv - pad, hv + pad]) {
        const u = -hu - pad + ((2 * hu + 2 * pad) * i) / n;
        const x = m.x + c * u - s * v, y = m.y + s * u + c * v;
        ground(x, y, sample);
        pos.push(x, y, sample.height + 0.004);
        nor.push(...sample.normal.map((q) => Math.round(32767 * q)), 0);
        mat.push(0, 255, 255, m.yellow ? 255 : 0);
        mark.push(u, v, hu, m.tip ? -hv : hv);
      }
      for (let i = 0; i < n; i++) {
        const a = base + 2 * i;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int16Array(nor), 4, true));
    g.setAttribute('aUrban', new THREE.BufferAttribute(new Uint8Array(mat), 4));
    g.setAttribute('aMark', new THREE.BufferAttribute(new Float32Array(mark), 4));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = 8;
    mesh.name = 'peinture';
    return mesh;
  });
}

// ── La matière ──

export interface MirrorUniforms {
  /** Le miroir net, le miroir étiré en hauteur, et la matrice du monde à ses coordonnées. */
  uMirror: { value: THREE.Texture | null };
  uMirrorLong: { value: THREE.Texture | null };
  uMirrorMatrix: { value: THREE.Matrix4 };
  /** 1 : il y a un miroir. */
  uMirrorOn: { value: number };
  [name: string]: THREE.IUniform;
}
export const noMirror = (): MirrorUniforms => ({ uMirror: { value: null }, uMirrorLong: { value: null }, uMirrorMatrix: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 } });

/** Les voitures les plus proches : leur place (x, y), leur cap (cosinus, sinus) ; loin, elles ne pèsent rien. */
export interface CarUniforms {
  uCars: { value: THREE.Vector4[] };
  [name: string]: THREE.IUniform;
}
export const CAR_SHADES = 4;
export const carUniforms = (): CarUniforms => ({ uCars: { value: Array.from({ length: CAR_SHADES }, () => new THREE.Vector4(1e6, 1e6, 1, 0)) } });

export interface UrbanStyle {
  cars: CarUniforms;
  /** Les voitures garées, qui assombrissent le sol sous elles. */
  parked?: ParkedShade;
  ambient: AmbientUniforms;
  lamps: LampUniforms;
  mirror: MirrorUniforms;
  /** 0 : sec ; 1 : trempé. */
  wet: number;
  /** Les flaques : de plus en plus étendues. */
  puddles: number;
  quality: 'low' | 'medium' | 'high';
  /** Du GLSL exécuté avant la lumière : lit `gp`, `kind` ; change `c` (couleur), `wet`, `pud`, `rough`, `slope`. Et ses fonctions. */
  glsl?: string;
  extra?: string;
  tones?: Partial<Record<keyof typeof URBAN, readonly [number, number]>>;
}

const TONES: Record<keyof typeof URBAN, readonly [number, number]> = {
  asphalt: [0x303134, 0x434448], cobble: [0x4f4b47, 0x746d64], slab: [0x6f6d69, 0x85827b], granite: [0x85827d, 0x9a968f], grass: [0x151b11, 0x2d3320], paver: [0x6d655b, 0x867c6e], concrete: [0x77756f, 0x8d8a83],
};

/** Un enrobé sombre renvoie les phares bien mieux qu'une surface mate ne le ferait au ras du sol : la loi de Lambert, relevée ; un béton clair, non. */
const grazing = THREE.ShaderChunk.lights_lambert_pars_fragment.replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );', 'float dotNL = mix( 2.2, 0.8, smoothstep( 0.02, 0.12, material.diffuseColor.g ) ) * pow( saturate( dot( geometryNormal, directLight.direction ) ), 0.68 );');
if (!grazing.includes('mix( 2.2')) throw new Error('three a changé : lights_lambert_pars_fragment');

/** La lune est cuite avec les réverbères : le sol ne lit ni sa lumière ni ses ombres. Les phares, eux, l'éclairent. */
const noMoon = ((): string => {
  const c = THREE.ShaderChunk.lights_fragment_begin, at = c.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  if (at < 0) throw new Error('three a changé : lights_fragment_begin');
  return `${c.slice(0, at)}#if 0${c.slice(at + '#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'.length)}`;
})();

export function urbanMaterial(o: UrbanStyle): { ground: THREE.MeshLambertMaterial; paint: THREE.MeshLambertMaterial; base: GroundMaterial; dispose(): void } {
  const lin = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
  const tones = (Object.keys(URBAN) as (keyof typeof URBAN)[]).flatMap((k) => (o.tones?.[k] ?? TONES[k]).map(lin));
  const uniforms: Record<string, THREE.IUniform> = {
    uDetail: { value: detailTexture() }, uNoise: { value: noiseTexture() }, uTone: { value: tones }, uWet: { value: o.wet }, uPuddle: { value: o.puddles },
    ...o.ambient, ...o.lamps, ...o.mirror, ...o.cars, ...o.parked,
  };
  const taps = o.quality === 'low' ? 1 : o.quality === 'high' ? 5 : 3;
  const make = (paint: boolean): THREE.MeshLambertMaterial => {
    const m = new THREE.MeshLambertMaterial(paint ? { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -10 } : {});
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>
attribute vec4 aUrban;
${paint ? 'attribute vec4 aMark;\nvarying vec4 vMark;' : ''}
varying vec3 vGround;
varying vec4 vUrban;
varying vec3 vEx;
varying vec3 vEy;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
vGround = position;
vUrban = vec4(aUrban.x, aUrban.y / 63.0, aUrban.zw / 255.0);
${paint ? 'vMark = aMark;' : ''}
vEx = normalMatrix * vec3(1.0, 0.0, 0.0);
vEy = normalMatrix * vec3(0.0, 1.0, 0.0);`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
precision highp sampler2DArray;
uniform sampler2DArray uDetail;
uniform sampler2D uNoise;
uniform vec3 uTone[14];
uniform float uWet;
uniform float uPuddle;
uniform vec3 uSkyUp;
uniform vec3 uSkyDown;
uniform vec3 uSkyRim;
uniform sampler2D uMirror;
uniform sampler2D uMirrorLong;
uniform mat4 uMirrorMatrix;
uniform float uMirrorOn;
varying vec3 vGround;
varying vec4 vUrban;
varying vec3 vEx;
varying vec3 vEy;
${paint ? 'varying vec4 vMark;' : ''}
${LAMP_GLSL}
uniform vec4 uCars[${CAR_SHADES}];
/** Ce qu'une voiture laisse passer des réverbères sous elle : son ombre, sans bord. */
${o.parked ? PARKED_GLSL : ''}
float underCars(vec2 p) {
  float k = 1.0;
  for (int i = 0; i < ${CAR_SHADES}; i++) {
    vec2 d = p - uCars[i].xy;
    if (dot(d, d) > 16.0) continue;
    vec2 q = abs(vec2(dot(d, uCars[i].zw), dot(d, vec2(-uCars[i].w, uCars[i].z)))) - vec2(1.95, 0.72);
    float e = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    k *= mix(0.16, 1.0, smoothstep(-0.45, 0.75, e));
  }
  return k;
}
float gPud, gWet, gRough;
vec2 gSlope;
float bar(float x, float h) {
  float w = max(fwidth(x), 1e-5);
  return clamp((h - abs(x)) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w);
}
float lineAt(float x, float h) {
  // Des traits à x entier, filtrés : au loin, leur part moyenne.
  float w = max(fwidth(x), 1e-5), f = abs(fract(x + 0.5) - 0.5);
  return mix(clamp((h - f) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w), 2.0 * h, smoothstep(0.3, 0.7, w));
}
vec4 layerAt(int l, vec2 uv, vec2 uv2, float blend) {
  vec4 a = texture(uDetail, vec3(uv, float(l)));
  return blend <= 0.0 ? a : mix(a, texture(uDetail, vec3(uv2, float(l))), blend);
}
float cellHash(vec2 c) { vec3 p = fract(vec3(c.xyx) * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
${o.glsl ?? ''}`)
        .replace('#include <map_fragment>', `
{
  vec2 gp = vGround.xy;
  float texel = max(length(dFdx(gp)), length(dFdy(gp)));
  vec4 n1 = texture2D(uNoise, gp / 19.0), n2 = texture2D(uNoise, gp / 83.0 + 0.21);
  float blend = texel > ${o.quality === 'low' ? '0.02' : '0.1'} ? 0.0 : max(0.001, smoothstep(0.38, 0.62, n1.g * 0.6 + n2.b * 0.4));
  const mat2 R = mat2(0.8, 0.6, -0.6, 0.8);
  vec2 uv = gp / 2.4, uv2 = R * gp / 4.4 + 0.37;
  int kind = int(vUrban.x + 0.5);
  float e = vUrban.y, wet = uWet, pud = 0.0, rough = 0.55;
  vec3 c;
  vec2 slope = vec2(0.0);
  // L'eau : dans les caniveaux, et dans de grandes taches de chaussée.
  float low = n2.r * 0.52 + n1.r * 0.3 + n2.b * 0.18 + 0.3 * smoothstep(1.5, 0.05, e);
  if (kind == 0) {
    vec4 t = layerAt(0, uv, uv2, blend);
    c = mix(uTone[0], uTone[1], clamp(0.5 + 1.0 * (n2.r - 0.5) + 0.6 * (n1.r - 0.5), 0.0, 1.0)) * (0.5 + t.r);
    // Des fissures.
    if (texel < 0.04) {
      float crackN = texture2D(uNoise, gp / 3.1).b - texture2D(uNoise, gp / 5.3 + 0.5).g;
      c *= 1.0 - 0.45 * smoothstep(0.55, 0.8, n2.b + 0.1) * clamp(1.0 - abs(crackN) * 34.0, 0.0, 1.0) * smoothstep(0.04, 0.01, texel);
    }
    slope = (t.ba - 0.5) * 1.1;
    pud = smoothstep(0.635, 0.69, low + 0.05 * (t.g - 0.5) + uPuddle);
  } else if (kind == 1) {
    // Des pavés en rangs, chacun sa teinte ; l'eau reste dans les joints.
    vec2 sz = vec2(0.14, 0.2);
    float row = floor(gp.y / 0.2);
    vec2 w = vec2(gp.x / 0.14 + 0.5 * mod(row, 2.0), gp.y / 0.2);
    float fw = max(fwidth(w.x), fwidth(w.y)), far = smoothstep(0.35, 0.9, fw);
    vec2 f = fract(w) - 0.5;
    float tone = mix(cellHash(floor(w)), 0.5, far);
    float joint = (1.0 - far) * smoothstep(0.34, 0.47, max(abs(f.x), abs(f.y)));
    vec4 t = layerAt(1, uv * 1.7, uv2, 0.0);
    c = mix(uTone[2], uTone[3], clamp(0.35 + 0.9 * (tone - 0.5) + 0.8 * (n1.r - 0.4), 0.0, 1.0)) * (0.55 + 0.9 * t.r) * (1.0 - 0.62 * joint);
    slope = (1.0 - far) * (f * f * f * 5.0 * vec2(1.0, 0.8) + 0.28 * (vec2(cellHash(floor(w) + 3.1), cellHash(floor(w) + 7.7)) - 0.5)) * -1.0 + (t.ba - 0.5) * 0.5;
    pud = max(0.75 * joint, smoothstep(0.68, 0.74, low + uPuddle));
    rough = 0.4;
  } else if (kind == 2) {
    // Des dalles de trottoir.
    vec2 w = gp / vec2(0.9, 0.6);
    w.x += 0.5 * mod(floor(w.y), 2.0);
    float far = smoothstep(0.3, 0.8, max(fwidth(w.x), fwidth(w.y)));
    float joint = max(lineAt(w.x, 0.011), lineAt(w.y, 0.016));
    vec4 t = layerAt(1, uv, uv2, blend);
    c = mix(uTone[4], uTone[5], clamp(0.5 + (n1.r - 0.5) + 0.5 * (mix(cellHash(floor(w)), 0.5, far) - 0.5), 0.0, 1.0)) * (0.5 + t.r) * (1.0 - 0.45 * joint);
    c *= 1.0 - 0.25 * smoothstep(0.55, 0.8, n1.a * 0.5 + n2.g * 0.5);
    slope = (t.ba - 0.5) * 0.7;
    pud = 0.85 * smoothstep(0.68, 0.74, low + uPuddle);
  } else if (kind == 3) {
    vec4 t = layerAt(1, uv * 1.3, uv2, 0.0);
    float s = gp.x + gp.y;
    c = mix(uTone[6], uTone[7], n1.g) * (0.5 + t.r) * (1.0 - 0.3 * lineAt(s, 0.012)) * (0.8 + 0.2 * smoothstep(0.35, 0.6, n1.a));
    rough = 0.42;
  } else if (kind == 4) {
    vec4 t = layerAt(4, uv, uv2, blend);
    // Des touffes plus hautes, des ronds jaunis, la terre nue par places.
    c = mix(uTone[8], uTone[9], clamp(0.5 + 1.3 * (n2.r - 0.5) + 0.9 * (n1.r - 0.5), 0.0, 1.0)) * (0.35 + 1.2 * t.r);
    c = mix(c, vec3(0.055, 0.045, 0.022) * (0.5 + t.r), 0.7 * smoothstep(0.5, 0.68, n1.b * 0.6 + n2.g * 0.4));
    c = mix(c, vec3(0.028, 0.022, 0.016) * (0.5 + t.r), 0.85 * smoothstep(0.56, 0.7, n1.a * 0.7 + n2.b * 0.3));
    slope = (t.ba - 0.5) * 1.2;
    wet = 0.0;
    rough = 0.9;
  } else if (kind == 5) {
    // La place : des bandes de pavés sciés, un motif de rues croisées.
    vec2 w = gp / 0.3;
    float far = smoothstep(0.3, 0.8, max(fwidth(w.x), fwidth(w.y)));
    float joint = max(lineAt(w.x, 0.02), lineAt(w.y, 0.02));
    float band = max(lineAt(gp.x / 8.0, 0.04), lineAt(gp.y / 8.0, 0.04));
    vec4 t = layerAt(1, uv, uv2, 0.0);
    c = mix(uTone[10], uTone[11], clamp(0.45 + 0.8 * (n1.r - 0.5) + 0.7 * (mix(cellHash(floor(w)), 0.5, far) - 0.5), 0.0, 1.0)) * (0.55 + 0.9 * t.r) * (1.0 - 0.4 * joint);
    c = mix(c, uTone[7] * (0.5 + t.r), 0.7 * band);
    slope = (t.ba - 0.5) * 0.6;
    pud = smoothstep(0.665, 0.72, low + uPuddle);
    rough = 0.75;
  } else {
    vec4 t = layerAt(1, uv, uv2, blend);
    c = mix(uTone[12], uTone[13], clamp(0.5 + 1.1 * (n2.r - 0.5) + 0.5 * (n1.g - 0.5), 0.0, 1.0)) * (0.5 + t.r);
    slope = (t.ba - 0.5) * 0.6;
    pud = smoothstep(0.63, 0.69, low + uPuddle);
  }
  float alpha = 1.0;
${paint ? `
  {
    // Une marque : sa part du pixel, son usure.
    vec2 w = max(fwidth(vMark.xy), vec2(1e-5));
    float hv = abs(vMark.w), hu = vMark.z;
    if (vMark.w < 0.0) hv *= clamp(0.5 - vMark.x / (2.0 * hu), 0.0, 1.0);
    vec2 k = clamp((vec2(hu, hv) - abs(vMark.xy)) / w + 0.5, 0.0, 1.0);
    alpha = k.x * k.y * min(1.0, 2.0 * abs(vMark.w) / w.y) * min(1.0, 2.0 * hu / w.x);
    vec4 t = layerAt(0, uv, uv2, 0.0);
    float worn = smoothstep(0.42, 0.78, n1.b * 0.5 + 0.5 * texture2D(uNoise, gp / 2.7).a + 0.25 * (t.g - 0.5));
    alpha *= 0.94 - 0.62 * worn;
    c = mix(vec3(0.56, 0.56, 0.54), vec3(0.62, 0.43, 0.08), vUrban.w) * (0.75 + 0.5 * t.r);
    rough = 0.4;
    if (alpha < 0.01) discard;
  }` : ''}
  ${o.extra ?? ''}
  pud *= step(0.001, wet);
  // Mouillé : plus sombre, plus lisse.
  c *= 1.0 - wet * (0.42 + 0.14 * pud);
  diffuseColor = vec4(c * (0.35 + 0.65 * vUrban.z), alpha);
  gPud = pud;
  gWet = wet;
  gRough = rough;
  gSlope = slope * (1.0 - 0.94 * pud) * (1.0 - 0.25 * wet);
}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
vec3 flatN = normal;
normal = normalize(normal + normalize(vEx) * gSlope.x + normalize(vEy) * gSlope.y);`)
        .replace('#include <lights_lambert_pars_fragment>', grazing)
        .replace('#include <lights_fragment_begin>', noMoon)
        .replace('#include <lights_fragment_maps>', SKY_AMBIENT)
        .replace('#include <envmap_fragment>', '')
        .replace('#include <aomap_fragment>', `{
  float under = underCars(vGround.xy)${o.parked ? ' * underParked(vGround.xy)' : ''};
  reflectedLight.indirectDiffuse *= vUrban.z * under;
  vec3 wn = inverseTransformDirection(normal, viewMatrix);
  vec3 falls = lampLight(vGround, vec3(wn.x, -wn.z, wn.y));
  reflectedLight.indirectDiffuse += falls * diffuseColor.rgb * RECIPROCAL_PI * (0.4 + 0.6 * vUrban.z) * under;
  // ── Ce que l'eau renvoie ──
  vec3 V = normalize(vViewPosition);
  // Un relief fin, vu au ras du sol, ne dit que la direction : on l'adoucit.
  float flatter = mix(0.17, 0.05, gPud);
  vec3 rn = normalize(mix(flatN, normal, flatter));
  float ndv = max(dot(rn, V), 0.03);
  float rim = pow(1.0 - ndv, 5.0), fres = 0.022 + 0.978 * rim;
  // Une flaque est un miroir ; un film sur un sol rugueux s'y perd au ras.
  float film = gWet * (1.0 - gRough * 0.6);
  float gain = mix(film * (0.03 + 0.85 * rim * (1.0 - 0.55 * rim)), fres, gPud);
  vec3 rv = inverseTransformDirection(reflect(-V, rn), viewMatrix);
  float up = clamp(rv.y, 0.0, 1.0);
  // Sous une voûte (occlusion forte), pas de ciel : la voûte éclairée.
  vec3 sky = mix(uSkyRim, uSkyUp * 0.8, smoothstep(0.0, 0.5, up));
  sky = mix(sky, falls * 0.035, smoothstep(0.75, 0.6, vUrban.z));
  vec3 seen = sky;
  if (uMirrorOn > 0.5) {
    vec4 q = uMirrorMatrix * vec4(vGround.x + rv.x * 20.0, vGround.z + rv.y * 20.0, -vGround.y + rv.z * 20.0, 1.0);
    vec2 uv = q.xy / q.w;
    // Les bords du miroir : sur les côtés, vers le haut du ciel (le bas de l'image), et sous l'horizon.
    float inside = q.w > 0.0 ? smoothstep(-0.06, 0.02, uv.x) * smoothstep(1.06, 0.98, uv.x) * smoothstep(-0.35, 0.0, uv.y) * smoothstep(1.3, 1.0, uv.y) : 0.0;
    if (inside > 0.0) {
      // Net dans une flaque ; étiré en hauteur sur un enrobé mouillé.
      vec4 sharp = texture2D(uMirror, uv), wide = vec4(0.0);
      float total = 0.0;
      for (int k = 0; k < ${taps}; k++) {
        float o = (float(k) - ${(0.5 * (taps - 1)).toFixed(1)}) * ${(0.44 / taps).toFixed(4)};
        float w = exp(-o * o * 34.0);
        wide += w * texture2D(uMirrorLong, uv + vec2(0.0, o));
        total += w;
      }
      wide *= 2.6 / total;
      wide.a = min(wide.a / 2.6, 1.0);
      vec4 m = mix(wide, sharp, gPud * gPud) * inside;
      seen = sky * (1.0 - m.a) + m.rgb;
    }
  }
  // Ce qui se reflète ne se diffuse pas.
  reflectedLight.indirectDiffuse *= 1.0 - gain;
  reflectedLight.indirectDiffuse += seen * gain * (0.3 + 0.7 * under);
}`);
    };
    m.customProgramCacheKey = () => `revforge-urbain${paint ? '-peinture' : ''}${o.quality}${o.parked ? '-garees' : ''}${o.glsl ?? ''}${o.extra ?? ''}`;
    return m;
  };
  const ground = make(false), paint = make(true);
  const dispose = (): void => {
    ground.dispose();
    paint.dispose();
    o.lamps.uLampMap.value.dispose();
  };
  // Pour le squelette du décor : un sol d'une seule matière. Rien n'y pousse (GrassLayer) : ni teinte à peindre, ni ombre cuite à lire.
  const none = { uShade: { value: null }, uShadeBox: { value: null } };
  return { ground, paint, dispose, base: { material: ground, terrain: ground, fine: ground, tint: ground, shade: none, dispose } };
}
