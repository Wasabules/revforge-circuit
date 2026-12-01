// Les façades d'une ville : des immeubles en prismes, dont les fenêtres, vitrines, volets et bandeaux se calculent au point regardé (en retrait dans le
// mur, filtrés au pixel), et dont les corniches, balcons, stores, enseignes et lucarnes sont des formes. Une fenêtre sur quatre est allumée.
import * as THREE from 'three';
import { inward, type Lot } from '../kit/lots.ts';
import { Rng, clamp } from '../kit/num.ts';
import type { Layer } from './base.ts';
import { toLight, touches, type CascadeSize, type LightAxes, type Spot } from './cascades.ts';
import { Decor, casterMaterial, paint } from './decor.ts';
import { SKY_AMBIENT, type AmbientUniforms } from './groundMaterial.ts';
import { LAMP_GLSL, type LampUniforms } from './lamps.ts';
import { noiseTexture } from './textures.ts';

/** Comment un immeuble est fait : tiré de sa graine et de son quartier. */
export interface LotStyle {
  /** Le rez-de-chaussée, l'étage (m) ; la travée ; la fenêtre : largeur, hauteur, allège. */
  gh: number;
  fh: number;
  bay: number;
  ww: number;
  wh: number;
  sill: number;
  /** La hauteur de la corniche. */
  height: number;
  wall: number;
  trim: number;
  /** 0 enduit, 1 pierre, 2 brique, 3 béton et verre. */
  skin: 0 | 1 | 2 | 3;
  shutters: number;
  roof: 'flat' | 'mansard' | 'gable';
  roofColor: number;
  /** 0 : pas de boutique ; 1 : ouverte ; 2 : rideau baissé. */
  shop: 0 | 1 | 2;
  shopColor: number;
  band: number;
  trade: Trade;
  sign: string;
  blade: boolean;
  awning: number | null;
  balconies: readonly number[];
  lit: number;
}

const WALLS: Record<string, readonly number[]> = {
  boulevard: [0xcdbf9f, 0xd6c9ab, 0xc3b391, 0xcabda6, 0xb9ac92],
  centre: [0xc4b698, 0xb5a488, 0xcac2b2, 0xa69c8e, 0xbfac96, 0x9da09a, 0xab907c],
  old: [0xb3a087, 0xa39078, 0xbfb29c, 0x988e82, 0x9c7c6a, 0xb8a892, 0x8d897f],
  works: [0x80594a, 0x765245, 0x8c6e5d, 0x8d8c88, 0x757a7d],
  quay: [0x8d6a58, 0xb0a08a, 0x83604f, 0xa39988, 0x796a60],
};
const ROOFS = { zinc: [0x6d7680, 0x77808a, 0x626b74], tile: [0x7a4330, 0x8a4b33, 0x6f4a3a], flat: [0x55565a, 0x605f5c] };
const SHOPS = [0xffc98a, 0xffe2b8, 0xfff0d8, 0xcfe4ff, 0xffb36b, 0xffd7a0, 0xe6f0ff];
const BANDS = [0x1f3a2e, 0x2b2330, 0x5a1f1c, 0x1f2f4a, 0x27282b, 0x6a4a1e, 0x0f4a4a, 0x3b1f3d, 0xe6dfcf];
/** Ce qu'on voit derrière la vitre : des rayons, des habits, un bar, des machines, des niches éclairées, des étals. */
const TRADE = { shelves: 0, clothes: 1, bar: 2, laundry: 3, niches: 4, stalls: 5 } as const;
type Trade = keyof typeof TRADE;
/** Des enseignes inventées, par métier. */
const SIGNS: Readonly<Record<Trade, readonly string[]>> = {
  shelves: ['AU CORDIER', 'LIBRAIRIE VAUDRY', 'TABAC', 'PHARMACIE', 'DISQUES ORAGE', 'SERRURIER', 'THE ET COMPAGNIE', 'PAPETERIE'],
  clothes: ['MERCERIE', 'ATELIER NORME', 'CHEZ AMELINE', 'LES TANNEURS', 'CHAPELLERIE', 'DRAPS ET LIN'],
  bar: ['LE FANAL', 'CAFE DES BRUMES', 'LE PETIT BAC', 'LA VANNE', 'BRASSERIE KORN', 'LE VERRE BLEU', 'PIZZA MONTE', 'NOUILLES HAN', 'BAR LE SILLAGE'],
  laundry: ['PRESSING EOLE', 'LAVERIE 24', 'NET ET SEC'],
  niches: ['OSTREL', 'OPTIQUE LUNAIRE', 'CINEMA LE PHARE', 'HOTEL DU BASSIN', 'ECLIPSE', 'RADIO VERNE', 'HORLOGES BEC'],
  stalls: ['PAIN ET SEL', 'MARCHE COUVERT', 'FLEURS ROYER', 'PRIMEUR DU PONT', 'CAVE DU QUAI'],
};
const TRADES: readonly Trade[] = ['shelves', 'shelves', 'clothes', 'clothes', 'bar', 'bar', 'bar', 'laundry', 'niches', 'niches', 'stalls', 'stalls'];

/** Un autre métier, une autre enseigne que les boutiques d'à côté. `recent` : les dernières. */
export function trade(q: LotStyle, lot: Lot, recent: { trade: Trade; sign: string }[]): LotStyle {
  const r = new Rng(lot.seed ^ 0x3c3c);
  let best = { trade: q.trade, sign: q.sign };
  for (let k = 0; k < 24; k++) {
    const t = r.pick(TRADES), sign = r.pick(SIGNS[t]);
    best = { trade: t, sign };
    if (!recent.slice(-2).some((o) => o.trade === t) && !recent.some((o) => o.sign === sign)) break;
  }
  recent.push(best);
  if (recent.length > 12) recent.shift();
  return { ...q, ...best };
}

export function lotStyle(l: Lot): LotStyle {
  const r = new Rng(l.seed);
  const d = l.district;
  const by = <T>(o: Record<string, T>): T => o[d] ?? o.centre;
  const skin = by({ boulevard: 1, centre: r.next() < 0.72 ? 0 : 1, old: r.next() < 0.7 ? 0 : 2, works: r.next() < 0.65 ? 2 : 3, quay: r.next() < 0.5 ? 2 : 0 }) as LotStyle['skin'];
  const gh = by({ boulevard: 4.7, centre: r.range(3.9, 4.3), old: r.range(3.2, 3.6), works: r.range(4.4, 5), quay: r.range(3.9, 4.5) });
  const fh = by({ boulevard: 3.25, centre: r.range(2.9, 3.15), old: r.range(2.65, 2.85), works: r.range(3.3, 3.7), quay: r.range(2.9, 3.2) });
  const bay = by({ boulevard: r.range(1.9, 2.3), centre: r.range(2.2, 2.8), old: r.range(2, 2.7), works: r.range(2.9, 3.8), quay: r.range(2.2, 3) });
  const ww = by({ boulevard: 1.12, centre: r.range(1, 1.2), old: r.range(0.82, 1), works: bay * 0.72, quay: r.range(1, 1.3) });
  const wh = by({ boulevard: 2.25, centre: r.range(1.55, 1.9), old: r.range(1.25, 1.45), works: 2.1, quay: r.range(1.5, 1.9) });
  const sill = by({ boulevard: 0.5, centre: 0.75, old: 0.85, works: 0.85, quay: 0.75 });
  const shopShare = by({ boulevard: 0.86, centre: 0.55, old: 0.4, works: 0.3, quay: 0.4 });
  const open = by({ boulevard: 0.62, centre: 0.45, old: 0.5, works: 0.35, quay: 0.5 });
  const shop = (r.next() < shopShare && l.length > 5.5 ? (r.next() < open ? 1 : 2) : 0) as LotStyle['shop'];
  const roofKind = by<readonly LotStyle['roof'][]>({ boulevard: ['mansard', 'mansard', 'flat'], centre: ['gable', 'mansard', 'flat'], old: ['gable', 'gable', 'mansard'], works: ['flat'], quay: ['gable', 'mansard', 'flat'] });
  let roof = roofKind[r.int(roofKind.length)];
  if (l.corner && roof === 'gable') roof = 'mansard';
  const wall = r.pick(WALLS[d] ?? WALLS.centre);
  const floors = l.floors;
  const balconies: number[] = [];
  if (d === 'boulevard') {
    balconies.push(1);
    if (floors >= 5) balconies.push(floors - 1);
  } else if (d === 'centre' && r.next() < 0.35) for (let f = 0; f < floors; f++) balconies.push(f);
  else if (d === 'quay' && r.next() < 0.3) balconies.push(0, 2);
  return {
    gh, fh, bay, ww, wh, sill, height: gh + floors * fh + 0.45, wall, trim: skin === 2 ? 0x9d9183 : 0xd8d0be, skin,
    shutters: skin === 0 && r.next() < 0.65 ? r.pick([0x44586a, 0x586b4c, 0x6d3a33, 0x7c786e, 0x3d4a50]) : 0,
    roof, roofColor: r.pick(roof === 'flat' ? ROOFS.flat : roof === 'gable' ? ROOFS.tile : r.next() < 0.75 ? ROOFS.zinc : ROOFS.tile),
    shop, shopColor: r.pick(SHOPS), band: r.pick(BANDS), ...((): { trade: Trade; sign: string } => {
      const t = r.pick(TRADES);
      return { trade: t, sign: r.pick(SIGNS[t]) };
    })(), blade: r.next() < 0.4, awning: shop === 1 && r.next() < 0.35 ? r.pick([0x7d2a24, 0x23452f, 0x2a3a5a, 0xb9a06a]) : null,
    balconies, lit: r.range(0.16, 0.46),
  };
}

// ── Le maillage ──

/** Les sommets des façades d'une case. */
class FacadeSoup {
  pos: number[] = [];
  nor: number[] = [];
  /** u, v, longueur, hauteur de la corniche. */
  a: number[] = [];
  /** Travée, étage, rez-de-chaussée, graine. */
  b: number[] = [];
  /** Fenêtre : largeur, hauteur, allège ; boutique + 4 × revêtement. */
  c: number[] = [];
  /** Le mur, et la part de fenêtres allumées ; la boutique ; le bandeau ; les volets. */
  wall: number[] = [];
  shop: number[] = [];
  band: number[] = [];
  shutter: number[] = [];
  idx: number[] = [];
}

export interface FacadeLot {
  lot: Lot;
  style: LotStyle;
  /** La hauteur du pied de l'immeuble (le trottoir, au milieu), et le point le plus bas du sol devant lui. */
  z: number;
  low: number;
  /** Une silhouette au loin. */
  far?: boolean;
}

const rgb = new THREE.Color();
const put = (out: number[], hex: number, a: number): void => {
  rgb.setHex(hex, THREE.SRGBColorSpace);
  out.push(Math.round(255 * Math.sqrt(rgb.r)), Math.round(255 * Math.sqrt(rgb.g)), Math.round(255 * Math.sqrt(rgb.b)), Math.round(255 * clamp(a, 0, 1)));
};

/** La sorte d'une surface : une façade ; un pignon nu ; un toit de zinc, de tuiles, de gravier. */
const FACE = { front: 0, blank: 1, zinc: 2, tile: 3, gravel: 4 } as const;

export class FacadeLayer implements Layer {
  readonly object = new THREE.Group();
  /** Les mêmes murs, pour le miroir. */
  readonly mirror = new THREE.Group();
  readonly triangles: number;
  private readonly material: THREE.MeshLambertMaterial;
  private readonly mirrorMaterial: THREE.ShaderMaterial;
  private readonly veil: THREE.Mesh;
  private readonly caster = casterMaterial();
  private readonly casters: { mesh: THREE.Mesh; x: number; y: number; z: number; r: number }[] = [];
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };

  constructor(lots: readonly FacadeLot[], o: { ambient: AmbientUniforms; lamps: LampUniforms; cell?: number; fog: number; coarse?: boolean }) {
    const cell = o.cell ?? 128;
    const bins = new Map<string, FacadeSoup>();
    for (const f of lots) {
      const m = f.lot.front[Math.floor(f.lot.front.length / 2)];
      const k = `${Math.floor(m[0] / cell)},${Math.floor(m[1] / cell)}`;
      let s = bins.get(k);
      if (!s) bins.set(k, (s = new FacadeSoup()));
      raise(s, f);
    }
    // D'abord la profondeur des murs, d'un seul tenant : ce qu'un immeuble cache ne se calcule pas.
    const solid = new FacadeSoup();
    for (const f of lots) if (!f.far) raise(solid, f);
    const veil = new THREE.BufferGeometry();
    veil.setAttribute('position', new THREE.BufferAttribute(new Float32Array(solid.pos), 3));
    veil.setIndex(solid.idx);
    const first = new THREE.Mesh(veil, new THREE.MeshBasicMaterial({ colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }));
    first.matrixAutoUpdate = false;
    first.frustumCulled = false;
    first.renderOrder = -5;
    first.name = 'voile';
    this.object.add(first);
    this.veil = first;
    this.material = facadeMaterial(o);
    this.mirrorMaterial = mirrorMaterial(o);
    let triangles = 0;
    for (const [k, s] of bins) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(s.pos), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(s.nor), 4, true));
      g.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(s.a), 4));
      g.setAttribute('aB', new THREE.BufferAttribute(new Float32Array(s.b), 4));
      g.setAttribute('aC', new THREE.BufferAttribute(new Float32Array(s.c), 4));
      g.setAttribute('aWall', new THREE.BufferAttribute(new Uint8Array(s.wall), 4, true));
      g.setAttribute('aShop', new THREE.BufferAttribute(new Uint8Array(s.shop), 4, true));
      g.setAttribute('aBand', new THREE.BufferAttribute(new Uint8Array(s.band), 4, true));
      g.setAttribute('aShutter', new THREE.BufferAttribute(new Uint8Array(s.shutter), 4, true));
      g.setIndex(s.idx);
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.material);
      mesh.matrixAutoUpdate = false;
      mesh.name = `facades_${k}`;
      this.object.add(mesh);
      const twin = new THREE.Mesh(g, this.mirrorMaterial);
      twin.matrixAutoUpdate = false;
      this.mirror.add(twin);
      const c = new THREE.Mesh(g, this.caster);
      c.matrixAutoUpdate = c.matrixWorldAutoUpdate = false;
      c.matrixWorld.makeRotationX(-Math.PI / 2);
      c.userData.weight = s.idx.length / 3;
      const b = g.boundingSphere!;
      this.casters.push({ mesh: c, x: b.center.x, y: b.center.y, z: b.center.z, r: b.radius });
      triangles += s.idx.length / 3;
    }
    this.triangles = triangles;
  }
  collect(_k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void {
    for (const c of this.casters) {
      toLight(axes, c.x, c.y, c.z, this.spot);
      if (touches(size, box, this.spot.u, this.spot.v, c.r)) out.push(c.mesh);
    }
  }
  dispose(): void {
    (this.veil.material as THREE.Material).dispose();
    this.material.dispose();
    this.mirrorMaterial.dispose();
    this.caster.dispose();
  }
}

/** Monte un immeuble : ses murs, ses pignons, son toit. */
function raise(s: FacadeSoup, f: FacadeLot): void {
  const { lot, style: q, z, low } = f;
  const seed = (lot.seed % 9973) / 9973;
  const quad = (p: readonly (readonly number[])[], uv: readonly (readonly [number, number])[], face: number): void => {
    const base = s.pos.length / 3;
    const [a, b] = p, d = p[p.length - 1];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    p.forEach((c, i) => {
      s.pos.push(c[0], c[1], c[2]);
      s.nor.push(...n.map((k) => Math.round((127 * k) / l)), 0);
      s.a.push(uv[i][0], uv[i][1], lot.length, q.height);
      s.b.push(q.bay, q.fh, q.gh, seed);
      s.c.push(face === FACE.front ? q.ww : 0, q.wh, q.sill, q.shop + 4 * q.skin + 16 * face);
      put(s.wall, face > 1 ? q.roofColor : q.wall, q.lit);
      put(s.shop, q.shopColor, 1);
      put(s.band, q.band, TRADE[q.trade] / 8);
      put(s.shutter, q.shutters || q.wall, q.shutters ? 1 : 0);
    });
    for (let i = 1; i + 1 < p.length; i++) s.idx.push(base, base + i, base + i + 1);
  };
  const { front, back } = lot;
  const n = front.length;
  const top = z + q.height + (q.roof === 'flat' ? 0.7 : 0);
  const P = (p: readonly number[], h: number): number[] => [p[0], p[1], h];
  let u = 0;
  for (let i = 0; i + 1 < n; i++) {
    const a = front[i], b = front[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    quad([P(a, low - 0.6), P(b, low - 0.6), P(b, top), P(a, top)], [[u, low - 0.6 - z], [u + l, low - 0.6 - z], [u + l, top - z], [u, top - z]], FACE.front);
    u += l;
  }
  // Les pignons et l'arrière : nus.
  const wall = (a: readonly number[], b: readonly number[], h: number): void => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    quad([P(a, low - 0.6), P(b, low - 0.6), P(b, h), P(a, h)], [[0, low - z], [l, low - z], [l, h - z], [0, h - z]], FACE.blank);
  };
  wall(back[0], front[0], top);
  wall(front[n - 1], back[n - 1], top);
  for (let i = n - 1; i > 0; i--) wall(back[i], back[i - 1], top);
  // Le toit.
  if (q.roof === 'flat') {
    const h = z + q.height + 0.1;
    for (let i = 0; i + 1 < n; i++) quad([P(front[i], h), P(front[i + 1], h), P(back[i + 1], h), P(back[i], h)], [[0, 0], [4, 0], [4, 9], [0, 9]], FACE.gravel);
    return;
  }
  const e = z + q.height;
  if (q.roof === 'mansard') {
    const mid = inward(front, 1.15), h = e + 2.5;
    const far = inward(front, Math.min(8, Math.hypot(back[0][0] - front[0][0], back[0][1] - front[0][1]) - 1.2));
    let t = 0;
    for (let i = 0; i + 1 < n; i++) {
      const l = Math.hypot(front[i + 1][0] - front[i][0], front[i + 1][1] - front[i][1]);
      quad([P(front[i], e), P(front[i + 1], e), P(mid[i + 1], h), P(mid[i], h)], [[t, 0], [t + l, 0], [t + l, 2.8], [t, 2.8]], q.roofColor > 0x690000 && q.roofColor < 0x900000 && (q.roofColor & 0xff) < 0x50 ? FACE.tile : FACE.zinc);
      quad([P(mid[i], h), P(mid[i + 1], h), P(far[i + 1], h + 0.7), P(far[i], h + 0.7)], [[t, 0], [t + l, 0], [t + l, 7], [t, 7]], FACE.zinc);
      quad([P(far[i], h + 0.7), P(far[i + 1], h + 0.7), P(back[i + 1], e), P(back[i], e)], [[t, 0], [t + l, 0], [t + l, 3], [t, 3]], FACE.zinc);
      t += l;
    }
    for (const [k, flip] of [[0, true], [n - 1, false]] as const) {
      const g = [P(front[k], e), P(back[k], e), P(far[k], h + 0.7), P(mid[k], h)];
      quad(flip ? [...g].reverse() : g, [[0, 0], [8, 0], [7, 3], [1, 2.5]], FACE.blank);
    }
    return;
  }
  // Deux pentes, le faîte à mi-profondeur, l'égout un peu débordant.
  const ridge = front.map((p, i) => [(p[0] + back[i][0]) / 2, (p[1] + back[i][1]) / 2]);
  const depth = Math.hypot(back[0][0] - front[0][0], back[0][1] - front[0][1]);
  const h = e + depth * 0.36;
  for (let i = 0; i + 1 < n; i++) {
    const l = Math.hypot(front[i + 1][0] - front[i][0], front[i + 1][1] - front[i][1]), w = depth * 0.62;
    const over = (p: readonly number[], r: readonly number[]): number[] => [p[0] + (p[0] - r[0]) * 0.07, p[1] + (p[1] - r[1]) * 0.07];
    quad([P(over(front[i], ridge[i]), e - 0.2), P(over(front[i + 1], ridge[i + 1]), e - 0.2), P(ridge[i + 1], h), P(ridge[i], h)], [[0, 0], [l, 0], [l, w], [0, w]], FACE.tile);
    quad([P(over(back[i + 1], ridge[i + 1]), e - 0.2), P(over(back[i], ridge[i]), e - 0.2), P(ridge[i], h), P(ridge[i + 1], h)], [[0, 0], [l, 0], [l, w], [0, w]], FACE.tile);
  }
  quad([P(back[0], e), P(front[0], e), P(ridge[0], h)], [[0, 0], [depth, 0], [depth / 2, 4]], FACE.blank);
  quad([P(front[n - 1], e), P(back[n - 1], e), P(ridge[n - 1], h)], [[0, 0], [depth, 0], [depth / 2, 4]], FACE.blank);
}

// ── La matière ──

const VERTEX_HEAD = /* glsl */ `
attribute vec4 aA;
attribute vec4 aB;
attribute vec4 aC;
attribute vec4 aWall;
attribute vec4 aShop;
attribute vec4 aBand;
attribute vec4 aShutter;
varying vec4 vA;
varying vec4 vB;
varying vec4 vC;
varying vec4 vWall;
varying vec3 vShop;
varying vec4 vBand;
varying vec4 vShutter;
varying vec3 vP;
varying vec3 vN;`;
const VERTEX_BODY = /* glsl */ `
vA = aA;
vB = aB;
vC = aC;
vWall = vec4(aWall.rgb * aWall.rgb, aWall.a);
vShop = aShop.rgb * aShop.rgb;
vBand = vec4(aBand.rgb * aBand.rgb, aBand.a);
vShutter = vec4(aShutter.rgb * aShutter.rgb, aShutter.a);
vP = position;
vN = normal;`;
/** `facade(...)` : la couleur du mur, ce qu'il émet, sa part de verre. */
const FACADE_GLSL = /* glsl */ `
uniform sampler2D uNoise;
varying vec4 vA;
varying vec4 vB;
varying vec4 vC;
varying vec4 vWall;
varying vec3 vShop;
varying vec4 vBand;
varying vec4 vShutter;
varying vec3 vP;
varying vec3 vN;
float fHash(vec2 c) { vec3 p = fract(vec3(c.xyx) * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
// La part d'un pixel dans |x| < h ; i est l'inverse de sa largeur.
float cover(float x, float h, float i) { return clamp((h - abs(x)) * i + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h * i); }
float lines(float x, float h) {
  float w = max(fwidth(x), 1e-5), f = abs(fract(x + 0.5) - 0.5);
  return mix(clamp((h - f) / w + 0.5, 0.0, 1.0) * min(1.0, 2.0 * h / w), 2.0 * h, smoothstep(0.3, 0.7, w));
}
float shape(vec2 p, vec2 c, vec2 h, float i) { return cover(p.x - c.x, h.x, i) * cover(p.y - c.y, h.y, i); }
// Une matière de marchandise : sourde, par familles.
vec3 ware(float h) { return mix(vec3(0.30, 0.27, 0.23) * (0.45 + 0.9 * fract(h * 3.3)), 0.06 + 0.42 * vec3(fract(h * 7.3), fract(h * 13.7) * 0.8, fract(h * 23.1) * 0.8), 0.45); }
// Des rayons : des montants, des planches, des familles d'objets de même taille ; au-delà, la planche vide.
vec3 shelves(vec2 p, vec3 wall, float seed, float i, float detail) {
  float unit = floor(p.x / 1.24);
  if (p.y > 2.25) return wall;
  float row = floor(p.y / 0.41), y = p.y - row * 0.41, run = floor(p.x / 0.46 + 0.31 * row), h = fHash(vec2(run, row + 5.0) + seed), w = 0.07 + 0.08 * fract(h * 5.1);
  float tall = 0.14 + 0.2 * fract(h * 9.7), edge = lines(p.x / w, 0.07);
  float full = step(0.14, h) * cover(y - 0.5 * tall - 0.02, 0.5 * tall, i);
  vec3 c = mix(wall * 0.5, ware(h) * (1.0 - 0.5 * edge) * (0.8 + 0.3 * step(0.5 * tall, y)), full * detail);
  c = mix(c, wall * 0.8, cover(y - 0.0, 0.018, i));
  return mix(c, wall * 0.62, cover(p.x - (unit + 0.5) * 1.24 - 0.62, 0.025, i) + cover(p.x - (unit + 0.5) * 1.24 + 0.62, 0.025, i));
}
// Ce qu'une boutique montre : sol, plafond éclairé, côtés, fond ; et devant le fond, ce qui s'y tient. p : le point de la vitre ; lean : le regard par mètre de profondeur.
vec3 shopInside(vec2 p, vec2 lean, float half_, float hi, float seed, float kind, float px) {
  float deep = 3.0 + 2.2 * fHash(vec2(seed, 31.0)), top = hi + 0.32, side = half_ + 0.35;
  float tf = lean.y < -0.001 ? (p.y - 0.06) / -lean.y : 99.0, tc = lean.y > 0.001 ? (top - p.y) / lean.y : 99.0;
  float ts = abs(lean.x) > 0.001 ? (lean.x > 0.0 ? side - p.x : side + p.x) / abs(lean.x) : 99.0;
  float t = min(min(deep, ts), min(tf, tc)), i = 1.0 / (px * (1.0 + 0.12 * t)), detail = 1.0 - smoothstep(0.022, 0.07, px);
  vec2 r = p + lean * t;
  vec3 wall = mix(vec3(0.62, 0.58, 0.5), mix(vec3(0.42, 0.3, 0.2), vec3(0.3, 0.36, 0.36), step(0.5, fract(seed * 3.7))), 0.75 * step(0.45, fract(seed * 1.9)));
  if (kind > 2.5 && kind < 4.5) wall = vec3(0.7, 0.7, 0.68);
  float power = 0.62 * (0.7 + 0.5 * fract(seed * 5.3)), dim = power * (1.0 - 0.09 * t);
  vec3 c;
  if (t == tc) {
    // Le plafond : des pavés lumineux, ou des rails de lampes.
    vec2 q = vec2(r.x / 1.5, t / 1.35);
    float on = fract(seed * 2.3) > 0.5 ? cover(fract(q.x) - 0.5, 0.3, i * 1.5) * cover(fract(q.y) - 0.5, 0.12, i * 1.35) : cover(fract(q.x * 1.7) - 0.5, 0.07, i * 0.9) * cover(fract(q.y) - 0.5, 0.07, i * 1.35);
    return vShop * (0.16 * dim + 1.7 * on);
  }
  if (t == tf) {
    vec2 q = kind > 1.5 && kind < 2.5 ? vec2(r.x / 0.14, t / 1.1) : vec2(r.x, t) / 0.4;
    float check = mod(floor(q.x) + floor(q.y), 2.0);
    c = mix(vec3(0.2, 0.17, 0.14), vec3(0.34, 0.32, 0.29), kind > 1.5 && kind < 2.5 ? 0.4 * fHash(floor(q)) : 0.35 + 0.35 * check * step(0.5, fract(seed * 7.1)));
    c *= 1.0 - 0.3 * detail * max(lines(q.x, 0.02), lines(q.y, 0.02));
  } else if (t == ts) {
    vec2 q = vec2(t, r.y);
    c = kind < 0.5 ? shelves(q + 30.0 * step(0.0, lean.x), wall, seed + 4.0, i, detail) : wall * (0.8 + 0.2 * smoothstep(0.0, 2.4, r.y));
    dim *= 0.85;
  } else {
    // Le fond.
    c = wall * (0.75 + 0.25 * smoothstep(0.2, 2.6, r.y));
    if (kind < 0.5) c = shelves(r + 40.0, wall, seed, i, detail);
    else if (kind < 1.5) {
      // Deux rails d'habits, pendus par longueurs.
      for (int k = 0; k < 2; k++) {
        float rail = k == 0 ? 2.05 : 1.02, u = r.x + 40.0, seg = floor(u / 1.9), on = step(0.3, fHash(vec2(seg, seed + float(k)))) * cover(u - (seg + 0.5) * 1.9, 0.82, i);
        float n = floor(u / 0.085), h = fHash(vec2(floor(n / 5.0), seed + 3.0 + float(k))), drop = 0.55 + 0.3 * fract(h * 6.1);
        float cloth = on * step(0.1, h) * cover(r.y - rail + 0.06 + 0.5 * drop, 0.5 * drop, i);
        c = mix(c, ware(h) * (0.65 + 0.5 * fHash(vec2(n, 2.0))) * (1.0 - 0.35 * detail * lines(u / 0.085, 0.12)), cloth * max(detail, 0.35));
        c = mix(c, vec3(0.35), on * cover(r.y - rail, 0.014, i));
      }
    } else if (kind < 2.5) {
      // Les bouteilles du bar, devant un miroir éclairé.
      float back = cover(r.x, 0.72 * half_, i) * cover(r.y - 1.75, 0.62, i);
      c = mix(c, vec3(0.55, 0.46, 0.34), back);
      float row = floor((r.y - 1.13) / 0.42), y = r.y - 1.13 - row * 0.42, n = floor(r.x / 0.085), h = fHash(vec2(n, row) + seed), tall = 0.2 + 0.12 * h;
      float w = mix(0.03, 0.012, smoothstep(0.55, 0.75, y / tall));
      float bottle = step(0.2, h) * cover(r.x - (n + 0.5) * 0.085, w, i) * cover(y - 0.5 * tall, 0.5 * tall, i);
      c = mix(c, mix(vec3(0.05, 0.12, 0.06), vec3(0.3, 0.14, 0.04), fract(h * 8.3)), back * bottle * detail);
      c = mix(c, vec3(0.16, 0.1, 0.06), back * cover(y, 0.02, i));
    } else if (kind < 3.5) {
      // Deux rangs de machines, leurs hublots.
      vec2 q = vec2(r.x / 0.74, (r.y - 0.1) / 0.9), cellAt = floor(q), f = (q - cellAt - 0.5) * vec2(0.74, 0.9);
      float on = step(0.0, cellAt.y) * step(cellAt.y, 1.0) * step(abs((cellAt.x + 0.5) * 0.74), half_);
      float d = length(f - vec2(0.0, -0.06)), body = cover(f.x, 0.345, i) * cover(f.y, 0.43, i);
      vec3 m = mix(vec3(0.5, 0.52, 0.54), vec3(0.2), cover(d - 0.22, 0.03, i));
      m = mix(m, vec3(0.05, 0.06, 0.08), clamp((0.19 - d) * i + 0.5, 0.0, 1.0));
      m = mix(m, vec3(0.28, 0.3, 0.33), cover(f.y - 0.33, 0.06, i));
      c = mix(c, mix(vec3(0.12), m, body), on);
    } else if (kind < 4.5) {
      // Des niches éclairées, un objet dans chacune.
      vec2 q = vec2(r.x / 1.05, (r.y - 0.75) / 0.62), cellAt = floor(q), f = (q - cellAt - 0.5) * vec2(1.05, 0.62);
      float on = step(0.0, cellAt.y) * step(cellAt.y, 1.0), hole = on * cover(f.x, 0.42, i) * cover(f.y, 0.23, i), h = fHash(cellAt + seed);
      vec3 n = vec3(1.0, 0.96, 0.9) * (0.7 + 0.7 * smoothstep(-0.2, 0.25, f.y));
      float w = 0.06 + 0.16 * h, l = 0.06 + 0.1 * fract(h * 7.0);
      n = mix(n, ware(h) * 0.6, step(0.25, h) * shape(f, vec2(0.0, l - 0.23), vec2(w, l), i));
      c = mix(c, n, hole);
    } else {
      // Au-dessus des étals, une ardoise et deux planches.
      c = mix(c, shelves(r + 50.0, wall, seed + 2.0, i, detail), step(1.1, r.y));
    }
    if (kind > 1.5 && fract(seed * 4.1) > 0.4) c = mix(c, vec3(0.05, 0.055, 0.05) + 0.25 * detail * lines(r.y / 0.09, 0.1) * step(0.35, fHash(vec2(floor(r.x / 0.13), floor(r.y / 0.09)))), shape(r, vec2(0.45 * half_ * (fract(seed * 6.7) - 0.5), 2.55), vec2(0.8, 0.24), i));
  }
  c *= dim;
  vec3 lamp = vec3(0.0);
  // ── Ce qui se tient devant, du fond vers la vitre ──
  float d1 = 0.62 * deep, d2 = 0.75;
  if (d1 < t) {
    vec2 q = p + lean * d1;
    float seg = floor(q.x / 2.7), f = q.x - (seg + 0.5) * 2.7, has = step(0.35, fHash(vec2(seg, seed + 12.0)));
    if (kind < 0.5) {
      // Une gondole.
      float on = has * cover(f, 1.0, i) * cover(q.y - 0.7, 0.7, i);
      c = mix(c, shelves(q + 60.0, vec3(0.5), seed + 6.0, i, detail) * power * 0.75, on);
    } else if (kind < 1.5) {
      // Une table de linge plié.
      float on = has * shape(vec2(f, q.y), vec2(0.0, 0.74), vec2(0.75, 0.035), i) + has * cover(abs(f) - 0.66, 0.03, i) * cover(q.y - 0.37, 0.37, i);
      float n = floor(f / 0.34), h = fHash(vec2(n, seg) + seed), pile = has * step(abs(f), 0.68) * cover(f - (n + 0.5) * 0.34, 0.13, i) * cover(q.y - 0.78 - 0.1 * h, 0.1 * h + 0.02, i);
      c = mix(c, vec3(0.22, 0.17, 0.12) * power, clamp(on, 0.0, 1.0));
      c = mix(c, ware(h) * (1.0 - 0.4 * detail * lines(q.y / 0.045, 0.14)) * power, pile);
    } else if (kind < 2.5) {
      // Le comptoir, ses lambris ; des suspensions.
      float on = cover(q.x, 0.7 * half_, i) * cover(q.y - 0.54, 0.54, i);
      c = mix(c, vec3(0.2, 0.12, 0.07) * (1.0 - 0.35 * detail * lines(q.x / 0.3, 0.05)) * power, on);
      c = mix(c, vec3(0.42, 0.36, 0.28) * power, cover(q.x, 0.72 * half_, i) * cover(q.y - 1.1, 0.03, i));
    } else if (kind < 3.5) {
      float on = has * (shape(vec2(f, q.y), vec2(0.0, 0.45), vec2(0.95, 0.03), i) + cover(abs(f) - 0.85, 0.025, i) * cover(q.y - 0.22, 0.22, i));
      c = mix(c, vec3(0.25, 0.2, 0.15) * power, clamp(on, 0.0, 1.0));
    } else if (kind < 4.5) {
      float on = has * cover(f, 0.95, i) * cover(q.y - 0.46, 0.46, i), glass_ = has * cover(f, 0.95, i) * cover(q.y - 1.02, 0.1, i);
      c = mix(c, vec3(0.48, 0.46, 0.43) * power * (0.55 + 0.45 * smoothstep(0.0, 0.9, q.y)), on);
      c = mix(c, c * 0.7 + 0.3 * power, glass_);
    }
  }
  if (d2 < t) {
    vec2 q = p + lean * d2;
    float seg = floor(q.x / 1.55), f = q.x - (seg + 0.5) * 1.55, h = fHash(vec2(seg, seed + 21.0)), has = step(0.5, h);
    if (kind > 0.5 && kind < 1.5) {
      // Un buste de couture sur son pied.
      float y = q.y, w = y > 1.42 ? mix(0.2, 0.055, smoothstep(1.42, 1.5, y)) : mix(0.17, mix(0.125, 0.2, smoothstep(1.16, 1.36, y)), smoothstep(0.82, 1.1, y));
      float bust = has * cover(f, w, i) * cover(y - 1.19, 0.37, i), pole = has * (cover(f, 0.014, i) * cover(y - 0.42, 0.42, i) + cover(f, 0.17, i) * cover(y - 0.03, 0.03, i));
      vec3 dress = mix(vec3(0.55, 0.5, 0.42), ware(fract(h * 31.0)), step(0.25, fract(h * 17.0)) * step(y, 1.44));
      c = mix(c, vec3(0.1) * power, clamp(pole, 0.0, 1.0));
      c = mix(c, dress * power * (0.55 + 0.45 * (1.0 - smoothstep(0.2, 1.0, abs(f) / w))), bust);
    } else if (kind > 1.5 && kind < 2.5) {
      // Une table, deux chaises, une suspension.
      float table = has * (shape(vec2(f, q.y), vec2(0.0, 0.74), vec2(0.36, 0.018), i) + cover(f, 0.02, i) * cover(q.y - 0.37, 0.37, i) + cover(f, 0.2, i) * cover(q.y - 0.02, 0.02, i));
      float a = abs(f) - 0.56, chair = has * (cover(a, 0.16, i) * cover(q.y - 0.45, 0.016, i) + cover(a - 0.15, 0.016, i) * cover(q.y - 0.45, 0.43, i) + cover(a + 0.14, 0.014, i) * cover(q.y - 0.22, 0.22, i) + cover(a - 0.1, 0.06, i) * cover(q.y - 0.8, 0.05, i));
      c = mix(c, vec3(0.09, 0.06, 0.04) * power, clamp(table + chair, 0.0, 1.0));
      float y = q.y - 1.98, shade = cover(f, 0.16 - 0.5 * y, i) * cover(y, 0.09, i) * has, cord = has * cover(f, 0.006, i) * step(2.07, q.y);
      c = mix(c, vec3(0.04), clamp(shade + cord, 0.0, 1.0));
      lamp += vShop * has * (1.6 * cover(f, 0.15, i) * cover(y + 0.1, 0.02, i) + 0.16 * exp(-9.0 * length(vec2(f, y + 0.2))));
    } else if (kind > 4.5) {
      // Un étal en pente : des cagettes, chacune sa couleur.
      float n = floor(q.x / 0.46), row = floor((q.y - 0.45) / 0.2), g = fHash(vec2(n, row) + seed + 2.0);
      float on = cover(q.y - 0.75, 0.3, i) * step(0.12, g);
      vec2 b = vec2(fract(q.x / 0.46) * 0.46 / 0.085, (q.y - 0.45) / 0.07);
      b.x += 0.5 * mod(floor(b.y), 2.0);
      float round_ = 1.0 - detail * 0.55 * smoothstep(0.1, 0.5, length(fract(b) - 0.5));
      vec3 pile = mix(vec3(0.2, 0.17, 0.11), 0.04 + 0.36 * vec3(fract(g * 7.1), fract(g * 11.9) * 0.85, fract(g * 5.3) * 0.4), 0.7);
      c = mix(c, pile * round_ * power, on);
      c = mix(c, vec3(0.26, 0.17, 0.09) * power, max(cover(fract((q.y - 0.45) / 0.2 + 0.5) - 0.5, 0.1, i * 0.2) * cover(q.y - 0.75, 0.31, i), cover(q.y - 0.22, 0.23, i) * (0.5 + 0.3 * lines(q.x / 0.12, 0.1))));
    } else if (kind > 3.5 || kind < 0.5) {
      // Une estrade, quelques boîtes ou livres dressés contre la vitre.
      float n = floor(q.x / 0.3), g = fHash(vec2(n, seed + 33.0)), l = 0.1 + 0.16 * fract(g * 5.0);
      float on = step(0.45, g) * shape(vec2(q.x - (n + 0.5) * 0.3, q.y), vec2(0.0, 0.52 + l), vec2(0.06 + 0.06 * fract(g * 9.0), l), i);
      c = mix(c, ware(g) * power * (0.75 + 0.4 * step(0.52 + l, q.y)), on);
      c = mix(c, wall * 0.5 * power, cover(q.y - 0.5, 0.022, i));
    }
  }
  return vShop * c + lamp;
}
void facade(out vec3 c, out vec3 emit, out float glass) {
  float u = vA.x, v = vA.y, len = vA.z, top = vA.w;
  float code = floor(vC.w + 0.5), face = floor(code / 16.0), skin = floor(mod(code, 16.0) / 4.0), shop = mod(code, 4.0);
  vec2 q = vec2(u, v);
  vec2 fw = max(fwidth(q), vec2(1e-4)), iw = 1.0 / fw;
  // COARSE : au bas niveau, le détail s'efface plus tôt.
  float px = max(fw.x, fw.y), pd = px * COARSE;
  emit = vec3(0.0);
  glass = 0.0;
  vec2 at = vec2(vP.x + vP.y, vP.z);
  vec4 n1 = texture2D(uNoise, at / 11.0);
  float grime = 0.78 + 0.22 * smoothstep(0.25, 0.7, n1.b * 0.4 + n1.g * 0.6);
  if (face > 1.5) {
    // Un toit.
    c = vWall.rgb * (0.75 + 0.5 * n1.r);
    if (face < 2.5) c *= 1.0 - 0.35 * lines(u / 0.62, 0.035);
    else if (face < 3.5) c *= 1.0 - 0.4 * lines(v / 0.3, 0.1) - 0.14 * lines(u / 0.24 + 0.5 * mod(floor(v / 0.3), 2.0), 0.08);
    c *= grime;
    return;
  }
  // Le mur.
  vec3 wall = vWall.rgb * (0.82 + 0.36 * n1.g) * grime;
  float bottom = smoothstep(1.1, 0.0, v);
  wall *= 1.0 - 0.3 * bottom * (0.5 + n1.a);
  if (pd > 0.07) {
    // Loin, ni briques ni joints.
  } else if (skin > 1.5 && skin < 2.5) {
    vec2 b = vec2(u / 0.23, v / 0.075);
    b.x += 0.5 * mod(floor(b.y), 2.0);
    float far = smoothstep(0.35, 0.9, max(fwidth(b.x), fwidth(b.y)));
    float joint = max(lines(b.x, 0.03), lines(b.y, 0.07));
    wall *= mix(0.8 + 0.45 * fHash(floor(b)), 1.02, far);
    wall = mix(wall, vec3(0.32, 0.30, 0.27), 0.55 * joint);
  } else if (skin > 0.5 && skin < 1.5) {
    vec2 b = vec2(u / 1.15, v / 0.42);
    b.x += 0.5 * mod(floor(b.y), 2.0);
    wall *= 1.0 - 0.28 * max(lines(b.x, 0.012), lines(b.y, 0.03));
  } else if (skin > 2.5) wall *= 1.0 - 0.3 * max(lines(u / 1.5, 0.01), lines(v / vB.y, 0.012));
  c = wall;
  if (face > 0.5) return;
  float bay = vB.x, fh = vB.y, gh = vB.z, seed = vB.w * 91.7;
  float count = max(1.0, floor(len / bay + 0.2)), bw = len / count;
  float dist = length(cameraPosition - vec3(vP.x, vP.z, -vP.y));
  // Le regard dans le repère du mur : où tombe, en retrait, ce que l'on voit au travers.
  vec3 eye = vec3(cameraPosition.x, -cameraPosition.z, cameraPosition.y) - vP;
  vec2 lean = -vec2(dot(eye.xy, vec2(-vN.y, vN.x)), eye.z) / max(dot(eye, vN), 0.08);
  lean = clamp(lean, -4.0, 4.0);
  if (px > 0.55 && v > gh) {
    // Loin, une fenêtre est plus petite que le pixel : sa moyenne suffit.
    float share = step(v, top - 0.1) * (vC.x * vC.y) / (bw * fh);
    c = mix(c, vec3(0.03), share);
    float flick = smoothstep(1.6, 0.6, px) * (fHash(floor(vec2(u / bw, (v - gh) / fh)) + seed) - 0.5);
    emit += vec3(0.8, 0.56, 0.32) * vWall.a * 0.42 * share * (1.0 + 1.6 * flick);
  } else if (v > gh) {
    // ── Un étage ──
    float level = floor((v - gh) / fh), y = v - gh - level * fh, i = floor(u / bw), x = u - (i + 0.5) * bw;
    float far = smoothstep(0.3, 0.75, px / min(bw, fh));
    float on = step(gh + (level + 1.0) * fh, top - 0.1);
    float ww = vC.x, wh = vC.y, sill = vC.z, mid = sill + 0.5 * wh;
    float h = fHash(vec2(i + 3.0, level) + seed), h2 = fHash(vec2(i, level + 7.0) + seed * 1.7);
    float shut = vShutter.a * step(0.82, h2);
    float lit = (1.0 - shut) * step(h, vWall.a);
    // Le détail fin (chambranles, croisées, rideaux, lames) s'efface avant d'être plus petit que le pixel ; plus loin, il ne se calcule pas.
    float fineK = 1.0 - smoothstep(0.03, 0.055, pd);
    if (vShutter.a > 0.5) {
      float s = cover(abs(x) - 0.5 * ww - 0.04 - 0.24 * ww, 0.24 * ww, iw.x) * cover(y - mid, 0.5 * wh, iw.y) * on * (1.0 - far);
      c = mix(c, vShutter.rgb * 0.85, s);
    }
    float open = cover(x, 0.5 * ww, iw.x) * cover(y - mid, 0.5 * wh, iw.y) * on;
    open = mix(open, on * (ww * wh) / (bw * fh), far);
    // En retrait de 18 cm : le tableau, puis la vitre.
    vec2 p = vec2(x, y - mid) + lean * 0.18;
    float inner = cover(p.x, 0.5 * ww, iw.x) * cover(p.y, 0.5 * wh, iw.y);
    vec3 jamb = c * (p.y > 0.5 * wh ? 0.35 : 0.62);
    vec3 pane = vec3(0.012, 0.015, 0.02);
    vec3 tone = h2 < 0.68 ? vec3(1.0, 0.66, 0.34) : h2 < 0.86 ? vec3(1.0, 0.82, 0.58) : vec3(0.55, 0.72, 1.0);
    float strength = 0.35 + 0.75 * fHash(vec2(level, i) + seed * 2.3);
    vec3 e = shut > 0.5 ? vec3(0.0) : tone * lit * strength * 0.58;
    if (shut > 0.5) pane = vShutter.rgb * 0.8;
    float frame = 0.16;
    vec3 wood = vec3(0.4, 0.38, 0.34) * (skin > 1.5 ? 0.35 : 1.0);
    if (fineK > 0.0) {
      // Le chambranle, l'appui, les lames des volets.
      float trim = cover(x, 0.5 * ww + 0.14, iw.x) * cover(y - mid, 0.5 * wh + 0.17, iw.y) * on * fineK;
      if (skin < 2.5) c = mix(c, vec3(0.62, 0.58, 0.5) * grime * (0.85 + 0.3 * n1.r), 0.75 * trim * (1.0 - step(0.5 * ww + 0.02, abs(x)) * vShutter.a));
      c *= 1.0 - 0.35 * fineK * cover(x, 0.5 * ww + 0.1, iw.x) * cover(y - sill + 0.32, 0.12, iw.y) * on;
      if (vShutter.a > 0.5) c *= 1.0 - 0.3 * fineK * step(0.5 * ww, abs(x)) * step(abs(x), 0.98 * ww) * step(abs(y - mid), 0.5 * wh) * lines(y / 0.09, 0.3);
      frame = mix(frame, max(max(cover(abs(p.x) - 0.5 * ww, 0.07, iw.x), cover(abs(p.y) - 0.5 * wh, 0.07, iw.y)), max(cover(p.x, 0.035, iw.x), cover(p.y - 0.14 * wh, 0.03, iw.y))), fineK);
      if (e.r > 0.0) {
        // La pièce : des rideaux aux bords, un plafond plus clair, des ombres.
        vec2 r = vec2(x, y - mid) + lean * 1.1;
        float curtain = smoothstep(0.24, 0.3, abs(p.x) / ww + 0.12 * (fHash(vec2(i, level) + seed * 3.1) - 0.5));
        float room = 0.55 + 0.35 * smoothstep(-0.6, 0.9, r.y) + 0.35 * (texture2D(uNoise, r * 0.21 + h * 7.0).r - 0.5);
        e *= mix(1.0, mix(room, 0.5, curtain) / 0.58, fineK);
      }
    }
    e = mix(e, vec3(0.8, 0.56, 0.32) * vWall.a * 0.42, far);
    vec3 shown = mix(pane, wood, frame * (1.0 - far));
    c = mix(c, mix(jamb, shown, max(inner, far)), open);
    emit += e * open * max(inner, far) * (1.0 - 0.9 * frame * (1.0 - far));
    glass = open * max(inner, far) * (1.0 - frame) * (1.0 - shut);
    // Les bandeaux d'étage.
    float course = cover(y - 0.06, 0.07, iw.y) * (skin > 0.5 && skin < 1.5 ? 1.0 : 0.35);
    c = mix(c, c * 1.25, course);
  } else {
    // ── Le rez-de-chaussée ──
    float course = cover(v - gh + 0.06, 0.1, iw.y);
    if (shop > 0.5 && len > 5.0) {
      float lo = 0.42, hi = gh - 1.15, x = u - 0.5 * len, half_ = 0.5 * len - 0.45;
      float panes = max(1.0, floor((2.0 * half_) / 2.1)), pw = 2.0 * half_ / panes;
      float k = floor((x + half_) / pw), px2 = x + half_ - (k + 0.5) * pw;
      float far = smoothstep(0.3, 0.8, px / 2.0);
      float front = cover(x, half_, iw.x) * cover(v - 0.5 * (lo + hi), 0.5 * (hi - lo), iw.y);
      vec3 casing = vBand.rgb * 0.55 * (0.8 + 0.4 * n1.r);
      c = mix(c, casing, cover(x, half_ + 0.2, iw.x) * cover(v - 0.5 * (gh - 0.2), 0.5 * (gh - 0.2), iw.y));
      // L'enseigne.
      float band = cover(x, half_ + 0.1, iw.x) * cover(v - gh + 0.62, 0.36, iw.y);
      c = mix(c, vBand.rgb, band);
      vec2 p = vec2(px2, v) + lean * 0.12;
      float mull = max(cover(abs(p.x) - 0.5 * pw, 0.05, iw.x), cover(abs(v - 0.5 * (lo + hi)) - 0.5 * (hi - lo), 0.06, iw.y)) * (1.0 - far);
      if (shop < 1.5) {
        // Ouverte : on voit la pièce, en perspective.
        vec3 shown = vShop * 0.34;
        float near_ = 1.0 - smoothstep(0.05, 0.085, pd);
        if (near_ > 0.0) shown = mix(shown, shopInside(vec2(x, v), lean, half_, hi, seed, floor(vBand.a * 8.0 + 0.5), pd), near_);
        // Une affiche, une feuille d'horaires, collées à la vitre.
        float note = fHash(vec2(k, seed + 8.0));
        vec2 s_ = vec2(px2 - 0.3 * pw * (fHash(vec2(k, seed + 9.0)) - 0.5), v - 1.35);
        if (note > 0.72) {
          vec2 size = note > 0.9 ? vec2(0.3, 0.42) : vec2(0.11, 0.16);
          float paper = cover(s_.x, size.x, iw.x) * cover(s_.y, size.y, iw.y);
          vec3 ink = note > 0.9 ? mix(vec3(0.3, 0.26, 0.2), vBand.rgb, step(0.05, s_.y + 0.2 * s_.x)) * (1.0 - 0.5 * cover(s_.y + 0.2, 0.05, iw.y)) : vec3(0.5) * (1.0 - 0.4 * lines(s_.y / 0.045, 0.2));
          shown = mix(shown, vShop * ink * 0.2, paper);
        }
        emit += shown * front * (1.0 - mull) * 1.25;
        c = mix(c, vec3(0.02), front * (1.0 - mull));
        glass = front * (1.0 - mull);
        emit += vBand.rgb * band * 0.5 + vShop * band * 0.05;
      } else {
        // Un rideau de fer.
        float slat = 0.75 + 0.25 * lines(v / 0.11, 0.25);
        c = mix(c, vec3(0.24, 0.25, 0.26) * slat * (0.8 + 0.5 * n1.r) * (0.75 + 0.25 * step(0.5, fHash(vec2(k, seed)))), front * (1.0 - mull));
      }
    } else {
      // Une porte, des fenêtres à barreaux.
      float i = floor(u / bw), x = u - (i + 0.5) * bw, door = step(abs(i - floor(fHash(vec2(seed, 4.0)) * count)), 0.1);
      float ww = min(vC.x, 1.1), lo = mix(1.05, 0.0, door), hi = mix(min(gh - 0.8, 2.6), 2.5, door), mid = 0.5 * (lo + hi);
      float far = smoothstep(0.3, 0.75, px / bw);
      float open = mix(cover(x, 0.5 * ww, iw.x) * cover(v - mid, 0.5 * (hi - lo), iw.y), 0.3, far);
      vec2 p = vec2(x, v - mid) + lean * 0.2;
      float inner = cover(p.x, 0.5 * ww, iw.x) * cover(p.y, 0.5 * (hi - lo), iw.y);
      float h = fHash(vec2(i, 21.0) + seed), lit = step(h, 0.6 * vWall.a) * (1.0 - door);
      vec3 pane = mix(vec3(0.014, 0.016, 0.02), vShutter.rgb * 0.4 + 0.02, door);
      float bars = (1.0 - door) * lines(p.x / 0.14, 0.07) * (1.0 - far);
      float panels = door * max(cover(abs(p.x) - 0.22 * ww, 0.02, iw.x), cover(abs(p.y) - 0.3, 0.02, iw.y)) * (1.0 - far);
      c = mix(c, c * 1.2, 0.6 * cover(x, 0.5 * ww + 0.13, iw.x) * cover(v - mid, 0.5 * (hi - lo) + 0.13, iw.y) * (1.0 - far));
      c = mix(c, mix(c * 0.5, pane * (1.0 - 0.6 * panels), max(inner, far)), open);
      emit += vec3(0.9, 0.6, 0.32) * 0.45 * lit * open * inner * (1.0 - bars) * (1.0 - far);
      c = mix(c, vec3(0.01), bars * open);
      glass = open * inner * (1.0 - door) * (1.0 - bars);
      // Une imposte allumée, au-dessus de la porte.
      emit += door * vec3(1.0, 0.74, 0.42) * 0.5 * cover(x, 0.4 * ww, iw.x) * cover(v - 2.72, 0.12, iw.y) * step(0.5, fHash(vec2(seed, 2.0)));
    }
    c = mix(c, vec3(0.5, 0.47, 0.41) * grime, 0.8 * course);
  }
  // La corniche.
  c = mix(c, vec3(0.55, 0.52, 0.45) * grime, 0.7 * cover(v - top + 0.2, 0.22, iw.y) * step(skin, 2.5));
}
`;

function facadeMaterial(o: { ambient: AmbientUniforms; lamps: LampUniforms; coarse?: boolean }): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, o.ambient, o.lamps, { uNoise: { value: noiseTexture() } });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform vec3 uSkyUp;
uniform vec3 uSkyDown;
uniform vec3 uSkyRim;
#define COARSE ${o.coarse ? '3.0' : '1.0'}
${LAMP_GLSL}
${FACADE_GLSL}
vec3 gEmit;
float gGlass;`)
      .replace('#include <map_fragment>', `{
  vec3 c;
  facade(c, gEmit, gGlass);
  diffuseColor.rgb = c * (1.0 - 0.16 * smoothstep(2.0, 0.0, vA.y));
}`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gEmit;')
      .replace('#include <lights_fragment_maps>', SKY_AMBIENT)
      .replace('#include <envmap_fragment>', '')
      .replace('#include <aomap_fragment>', `{
  // La lune n'atteint que le haut d'une rue : sans lire d'ombre, on le sait à la hauteur.
  reflectedLight.directDiffuse *= smoothstep(4.0, 15.0, vA.y);
  vec3 falls = lampLight(vP, normalize(vN));
  reflectedLight.indirectDiffuse += falls * diffuseColor.rgb * RECIPROCAL_PI;
  // Les vitres éteintes renvoient le ciel, et la lueur de la rue d'en face.
  vec3 V = normalize(vViewPosition);
  float ndv = max(dot(normal, V), 0.04), fres = 0.04 + 0.96 * pow(1.0 - ndv, 5.0);
  if (gGlass > 0.02) reflectedLight.indirectDiffuse += gGlass * fres * (uSkyRim * 1.2 + 0.05 * falls * smoothstep(14.0, 2.0, vA.y));
}`);
  };
  m.customProgramCacheKey = () => `revforge-facade${o.coarse ? '-bas' : ''}`;
  return m;
}

/** Pour le miroir : le mur et ses lueurs, sans lumière de scène. */
function mirrorMaterial(o: { ambient: AmbientUniforms; lamps: LampUniforms; fog: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...o.ambient, ...o.lamps, uNoise: { value: noiseTexture() }, uFog: { value: o.fog } },
    toneMapped: false,
    vertexShader: `${VERTEX_HEAD}\nvoid main() {\n${VERTEX_BODY}\ngl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}`,
    fragmentShader: `#define COARSE 1.0
uniform vec3 uSkyUp;
uniform float uFog;
${LAMP_GLSL}
${FACADE_GLSL}
void main() {
  vec3 c, e;
  float g;
  facade(c, e, g);
  vec3 n = normalize(vN);
  c = c * (lampLight(vP, n) * 0.3183 + uSkyUp) + e;
  float d = length(cameraPosition - vec3(vP.x, vP.z, -vP.y)) * uFog;
  float k = exp(-d * d);
  gl_FragColor = vec4(c * k, k);
}`,
  });
}

// ── Les formes ajoutées ──

/** Corniches, balcons, stores, enseignes, lucarnes, cheminées d'un immeuble. Rend ce qui brille : les enseignes (place, couleur, taille). */
export function facadeDetails(d: Decor, f: FacadeLot, glow: (x: number, y: number, z: number, color: number, size: number, power: number) => void): void {
  const { lot, style: q, z } = f;
  const { front } = lot;
  const r = new Rng(lot.seed ^ 0x5a5a);
  const trim = paint(q.trim, 0.85), iron = paint(0x16181a, 0.5, 0.4);
  let u = 0;
  const runs: { x: number; y: number; h: number; l: number; u: number }[] = [];
  for (let i = 0; i + 1 < front.length; i++) {
    const a = front[i], b = front[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    runs.push({ x: a[0], y: a[1], h: Math.atan2(b[1] - a[1], b[0] - a[0]), l, u });
    u += l;
  }
  for (const s of runs) {
    // x le long de la façade ; −y vers la rue.
    d.frame([s.x, s.y, z], s.h);
    if (q.skin < 3) {
      d.box(-0.05, -0.34, q.height - 0.28, s.l + 0.05, 0, q.height, trim, 'Yz');
      d.box(0, -0.2, q.height - 0.46, s.l, 0, q.height - 0.28, trim, 'xXYZ');
      d.box(0, -0.16, q.gh - 0.14, s.l, 0, q.gh + 0.02, trim, 'xXY');
    }
    if (s.l < 3) continue;
    const count = Math.max(1, Math.floor(lot.length / q.bay + 0.2)), bw = lot.length / count;
    for (const fl of q.balconies) {
      if (fl >= lot.floors) continue;
      const zb = q.gh + fl * q.fh + q.sill - 0.12;
      const whole = lot.district === 'boulevard';
      const spans: [number, number][] = [];
      if (whole) spans.push([0.3, s.l - 0.3]);
      else for (let i = 0; i < count; i++) {
        const c = (i + 0.5) * bw - s.u;
        if (c > 1 && c < s.l - 1) spans.push([c - q.ww / 2 - 0.3, c + q.ww / 2 + 0.3]);
      }
      const dep = whole ? 0.75 : 0.55;
      for (const [x0, x1] of spans) {
        d.box(x0, -dep, zb - 0.14, x1, 0, zb, trim, 'xXY');
        d.fine = true;
        d.box(x0, -dep, zb - 0.14, x1, 0, zb, trim, 'yYzZ');
        d.box(x0, -dep, zb + 0.94, x1, -dep + 0.05, zb + 1, iron, '');
        for (let x = x0 + 0.04; x < x1; x += 0.22) d.face([[x, -dep + 0.01, zb], [x + 0.03, -dep + 0.01, zb], [x + 0.03, -dep + 0.01, zb + 0.95], [x, -dep + 0.01, zb + 0.95]], iron);
        for (const x of [x0, x1 - 0.03]) {
          d.box(x, -dep, zb + 0.94, x + 0.03, 0, zb + 1, iron, 'Y');
          for (let y = -dep + 0.2; y < -0.05; y += 0.22) d.face([[x + 0.015, y, zb], [x + 0.015, y + 0.025, zb], [x + 0.015, y + 0.025, zb + 0.95], [x + 0.015, y, zb + 0.95]], iron, { double: true });
        }
        d.fine = false;
      }
    }
    if (q.shop > 0 && lot.length > 5 && s.l > 4.5 && s.u < lot.length * 0.6) {
      const mid = s.l / 2;
      if (q.awning !== null) {
        const y = -1.35, z0 = q.gh - 1.02, w = s.l / 2 - 0.5;
        const n = Math.max(2, Math.round((2 * w) / 0.5));
        // La toile, et de près ses bandes claires, posées dessus.
        const cloth = (x0: number, x1: number, col: ReturnType<typeof paint>, o: number, double: boolean): void => {
          d.face([[x0, y - o, z0 - 0.62 + o], [x1, y - o, z0 - 0.62 + o], [x1, -0.02, z0 + o], [x0, -0.02, z0 + o]], col, { double });
          d.face([[x0, y - o, z0 - 0.84], [x1, y - o, z0 - 0.84], [x1, y - o, z0 - 0.62 + o], [x0, y - o, z0 - 0.62 + o]], col, { double });
        };
        cloth(mid - w, mid + w, paint(q.awning, 0.9), 0, true);
        d.fine = true;
        for (let k = 0; k < n; k += 2) {
          const x0 = mid - w + (2 * w * k) / n, x1 = mid - w + (2 * w * (k + 1)) / n;
          cloth(x0, x1, paint(0xcfc7b4, 0.9), 0.012, false);
        }
        d.fine = false;
      }
      // L'enseigne : des lettres sur le bandeau, éclairées si c'est ouvert.
      const h = Math.min(0.42, (s.l - 1.6) / (q.sign.length * 0.62));
      const bright = q.band > 0x999999;
      d.fine = true;
      d.text(q.sign, mid, -0.09, q.gh - 0.62 - h / 2, h, paint(bright ? 0x22242a : q.shop === 1 ? q.shopColor : 0xb9b09a, 0.6, 0, q.shop === 1 && !bright ? 0.32 : 0), { align: 'center' });
      d.fine = false;
      if (q.shop === 1) {
        const c = Math.cos(s.h), n = Math.sin(s.h);
        glow(s.x + c * mid + n * 0.25, s.y + n * mid - c * 0.25, z + q.gh - 0.62, q.shopColor, Math.min(2.4, s.l * 0.22), 0.16);
        if (q.blade) {
          // Une enseigne en drapeau.
          const x = s.l * 0.14, zc = q.gh + 0.9;
          d.box(x - 0.06, -1.1, zc, x + 0.06, -0.25, zc + 0.85, paint(0x15171a, 0.5), '');
          const lit = paint(q.shopColor, 0.5, 0, 0.42);
          d.box(x - 0.075, -1.04, zc + 0.06, x + 0.075, -0.31, zc + 0.79, lit, 'yYzZ');
          d.bar([x, 0, zc + 0.95], [x, -1.1, zc + 0.95], 0.04, iron);
          glow(s.x + c * x + n * 0.68, s.y + n * x - c * 0.68, z + zc + 0.42, q.shopColor, 1.5, 0.3);
        }
      }
    }
    // Les lucarnes d'un comble, les cheminées, la descente d'eau.
    if (q.roof === 'mansard') {
      for (let i = 0; i < count; i++) {
        const c = (i + 0.5) * bw - s.u;
        if (c < 0.9 || c > s.l - 0.9 || (count > 4 && i % 2)) continue;
        d.box(c - 0.62, 0.12, q.height + 0.25, c + 0.62, 1.2, q.height + 1.95, trim, 'zY');
        d.face([[c - 0.78, -0.05, q.height + 1.9], [c + 0.78, -0.05, q.height + 1.9], [c + 0.78, 1.5, q.height + 2.2], [c - 0.78, 1.5, q.height + 2.2]], paint(0x5f676f, 0.6, 0.3));
        const on = r.next() < q.lit;
        d.face([[c - 0.42, 0.1, q.height + 0.45], [c + 0.42, 0.1, q.height + 0.45], [c + 0.42, 0.1, q.height + 1.75], [c - 0.42, 0.1, q.height + 1.75]], on ? paint(0xffb870, 0.6, 0, 0.16) : paint(0x14181d, 0.15, 0.1));
      }
    }
    if (s.u === 0) {
      d.fine = true;
      d.bar([0.12, -0.12, 0.1], [0.12, -0.12, q.height - 0.4], 0.11, paint(0x4e5357, 0.6, 0.3), 5);
      d.fine = false;
    }
    if (s.u === 0 && q.roof !== 'flat') {
      const y = 3.5 + r.range(0, 2), h = q.height + (q.roof === 'mansard' ? 2.6 : 2.2);
      d.box(0.1, y, h - 1.4, 0.75, y + 1.5, h + 1.5, paint(0x8a6350, 0.9), 'z');
      for (let k = 0; k < 3; k++) d.cylinder(0.42, y + 0.3 + 0.45 * k, h + 1.5, h + 1.95, 0.12, 0.1, 5, paint(0x9a5b40, 0.9));
    }
  }
  d.world();
}
