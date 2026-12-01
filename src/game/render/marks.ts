// Les marques au sol : une bande par roue, dans un anneau de petits quadrilatères.
//
// Sur le bitume, la gomme ne noircit pas la route parce que le pneu glisse, mais selon ce qu'il y frotte : l'énergie dissipée au contact, par
// mètre carré de route balayée. Un pneu en dérive ordinaire, ou tenu à la limite par l'ABS, n'y laisse rien ou presque (les traces d'un freinage
// avec ABS sont d'ordinaire à peine visibles, et brèves) ; une roue bloquée frotte dix fois plus, une roue qui patine sur place cent fois.
// Mesuré dans ce jeu, en kJ/m² : 0,3 en courbe à 0,55 g ; 1 à 0,8 g ; 1,6 sous l'ABS ; 3 à la limite ; 6 en sous-virage franc ; 17 sous une roue
// avant bloquée ; 20 à 130 sous une roue qui patine au départ.
import * as THREE from 'three';
import { clamp } from '../physics/linear.ts';
import { MAX_CARS } from '../sim/protocol.ts';

/** Sous cette énergie frottée (J/m²), la gomme ne marque pas. */
export const RUBBER_FROM = 3000;
/** L'énergie en plus (J/m²) qui dépose les deux tiers de ce qu'un passage peut déposer. */
export const RUBBER_SCALE = 13000;
/** Ce qu'un seul passage peut cacher de la route, au plus. */
export const RUBBER_DARKEST = 0.62;
/** Au-delà, la route n'en prend pas plus. */
const RUBBER_FULL = 60000;

/** L'opacité de la gomme que dépose, en un passage, cette énergie frottée par mètre carré de route (J/m²). */
export const rubberOpacity = (joulesPerM2: number): number => (joulesPerM2 <= RUBBER_FROM ? 0 : RUBBER_DARKEST * (1 - Math.exp(-(joulesPerM2 - RUBBER_FROM) / RUBBER_SCALE)));

/** La puissance frottée au contact (W) : les forces du pneu et ses vitesses de glissement, dans ses axes. Sous un mètre par seconde, la gomme
    s'use sans chauffer assez pour fondre sur la route : une manœuvre ne marque pas. */
export function rubbingPower(fx: number, fy: number, slipX: number, slipY: number): number {
  return (Math.abs(fx * slipX) + Math.abs(fy * slipY)) * clamp((Math.hypot(slipX, slipY) - 0.6) / 1.4, 0, 1);
}

/** La largeur de la bande (m) que laisse une aire de contact qui avance à cet angle de son cap (cosinus, sinus). */
export const sweptWidth = (width: number, length: number, cos: number, sin: number): number => width * Math.abs(cos) + length * Math.abs(sin);

/** La longueur de l'aire de contact (m) : sa charge sur sa largeur, à la pression d'un pneu. */
export const contactLength = (loadN: number, width: number): number => clamp(loadN / (200000 * width), 0.05, 0.22);

const QUADS = 6000;
/** Un morceau de bande (m), et la distance sur laquelle la marque naît ou s'éteint : celle d'une aire de contact ou deux. */
const STEP = { rubber: 0.18, loose: 0.3 };
const BLUR = 0.3;
/** L'énergie réduite sous laquelle rien ne se voit, épaule la plus chargée et gravillon le plus haut compris. */
const FAINT = { rubber: (0.5 * RUBBER_FROM) / RUBBER_SCALE, loose: 0.02 };

/** Ce que fait une roue pendant une image. */
export interface Rub {
  /** Au bitume, la gomme ; sur un sol meuble, une trace de passage. */
  loose: boolean;
  /** Bitume : l'énergie frottée pendant l'image (J). Sol meuble : l'opacité de la trace. */
  amount: number;
  /** La part de la charge passée sur une épaule (−1 à 1), positive à droite de la roue. */
  lean: number;
  width: number;
  length: number;
  /** Ce que la roue a pu parcourir pendant l'image (m) : au-delà, on l'a remise en place. */
  reach: number;
}

interface Band {
  on: boolean;
  loose: boolean;
  /** Le dernier point posé, et la direction qui y menait. */
  x: number;
  y: number;
  z: number;
  ux: number;
  uz: number;
  /** Les bords de ce point, s'ils sont déjà posés. */
  edge: boolean;
  left: [number, number, number];
  right: [number, number, number];
  normal: [number, number, number];
  deposit: number;
  lean: number;
  slant: number;
  roll: number;
  phaseLeft: number;
  phaseRight: number;
  /** Depuis ce point : l'énergie, et l'énergie penchée. */
  sum: number;
  leaning: number;
}

const VERTEX_HEAD = `
attribute vec4 aBand; // côté (1 à gauche, −1 à droite), dépôt, épaule, phase (m)
attribute vec4 aTone; // couleur, 1 pour de la gomme
attribute float aSlant; // part de la marche en travers
uniform float uNext;
varying vec4 vBand;
varying vec4 vTone;
varying float vSlant;
varying float vFresh;
varying vec2 vAt;
`;
const VERTEX_BODY = `
  vBand = aBand;
  vTone = aTone;
  vSlant = aSlant;
  vAt = position.xz;
  // Les plus vieilles marques de l'anneau s'effacent avant d'être reprises.
  vFresh = smoothstep(0.0, 0.06, mod(float(gl_VertexID / 4) - uNext + 0.5, ${QUADS.toFixed(1)}) / ${QUADS.toFixed(1)});
`;
const FRAGMENT_HEAD = `
varying vec4 vBand;
varying vec4 vTone;
varying float vSlant;
varying float vFresh;
varying vec2 vAt;
float markHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float markNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(markHash(i), markHash(i + vec2(1.0, 0.0)), f.x), mix(markHash(i + vec2(0.0, 1.0)), markHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float markOpacity() {
  float u = vBand.x, au = abs(u);
  float texel = max(length(dFdx(vAt)), length(dFdy(vAt)));
  // Le grain de la route : un détail plus fin que le pixel rend sa moyenne.
  float stone = mix(0.5, markNoise(mod(vAt, 512.0) * 130.0), smoothstep(0.009, 0.003, texel));
  float lump = mix(0.5, markNoise(mod(vAt, 512.0) * 21.0), smoothstep(0.05, 0.018, texel));
  float patchy = mix(0.5, markNoise(mod(vAt, 512.0) * 2.3), smoothstep(0.4, 0.15, texel));
  // Le bord : fondu, et jamais plus net qu'un pixel.
  float soft = clamp(max(0.16, 1.5 * fwidth(u)), 0.0, 1.0);
  float edge = 1.0 - smoothstep(1.0 - soft, 1.0, au + 0.08 * (lump - 0.5));
  if (vTone.w < 0.5) return vBand.y * edge * (0.25 + 0.7 * lump + 0.8 * patchy);
  // Les sillons du pneu, quand il avance droit ; les stries de ses pavés, quand il marche en travers.
  float fine = smoothstep(0.028, 0.010, texel);
  float groove = max(1.0 - smoothstep(0.0, 0.075, abs(au - 0.24)), 1.0 - smoothstep(0.0, 0.075, abs(au - 0.64)));
  float ribs = 1.0 - 0.5 * fine * groove * (1.0 - smoothstep(0.05, 0.3, vSlant));
  float stria = mix(1.0, 0.62 + 0.76 * smoothstep(0.2, 0.8, 0.5 + 0.5 * sin(vBand.w * 6.2832 / 0.036)), fine * smoothstep(0.06, 0.35, vSlant));
  float e = vBand.y * (1.0 - vBand.z * u) * ribs * stria * (0.55 + 0.5 * stone + 0.4 * lump) * (0.85 + 0.3 * patchy);
  return ${RUBBER_DARKEST.toFixed(3)} * (1.0 - exp(-max(e - ${(RUBBER_FROM / RUBBER_SCALE).toFixed(4)}, 0.0))) * edge;
}
`;

export class Marks {
  readonly mesh: THREE.Mesh;
  /** La hauteur du sol, pour que la bande l'épouse ; sinon elle est à plat sous la roue. */
  ground: ((x: number, z: number) => number) | null = null;
  private readonly position = new Float32Array(12 * QUADS);
  private readonly normal = new Float32Array(12 * QUADS);
  private readonly band = new Float32Array(16 * QUADS);
  private readonly tone = new Float32Array(16 * QUADS);
  private readonly slant = new Float32Array(4 * QUADS);
  private readonly next = { value: 0 };
  private laid = 0;
  private dirty = 0;
  private readonly bands: Band[] = [];
  private readonly attributes: { attribute: THREE.BufferAttribute; size: number }[] = [];

  constructor() {
    const g = new THREE.BufferGeometry();
    const add = (name: string, array: Float32Array, n: number): void => {
      const attribute = new THREE.BufferAttribute(array, n).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, attribute);
      this.attributes.push({ attribute, size: 4 * n });
    };
    add('position', this.position, 3);
    add('normal', this.normal, 3);
    add('aBand', this.band, 4);
    add('aTone', this.tone, 4);
    add('aSlant', this.slant, 1);
    const index = new Uint32Array(6 * QUADS);
    for (let k = 0; k < QUADS; k++) index.set([4 * k, 4 * k + 1, 4 * k + 2, 4 * k + 1, 4 * k + 3, 4 * k + 2], 6 * k);
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.setDrawRange(0, 0);
    const m = new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
    m.onBeforeCompile = (s) => {
      s.uniforms.uNext = this.next;
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX_BODY}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${FRAGMENT_HEAD}`).replace('#include <color_fragment>', `
        diffuseColor = vec4(vTone.rgb, markOpacity() * vFresh);
        if (diffuseColor.a < 0.004) discard;`);
    };
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.receiveShadow = true;
    for (let k = 0; k < 4 * MAX_CARS; k++) {
      this.bands.push({ on: false, loose: false, x: 0, y: 0, z: 0, ux: 0, uz: 0, edge: false, left: [0, 0, 0], right: [0, 0, 0], normal: [0, 1, 0], deposit: 0, lean: 0, slant: 0, roll: 0, phaseLeft: 0, phaseRight: 0, sum: 0, leaning: 0 });
    }
  }

  /** Les quadrilatères posés depuis le départ. */
  get count(): number {
    return this.laid;
  }

  /** La roue `id` ne touche plus : sa bande s'arrête là. */
  lift(id: number): void {
    this.bands[id].on = false;
  }

  /** La roue `id` touche en (x, y, z), axes de three.js, et (fx, fz) est son cap. */
  lay(id: number, x: number, y: number, z: number, fx: number, fz: number, rub: Rub, r: number, g: number, b: number): void {
    const s = this.bands[id];
    const dx = x - s.x, dz = z - s.z, gap = Math.hypot(dx, dz);
    if (!s.on || gap > rub.reach + STEP.loose || s.loose !== rub.loose) {
      // Une roue qui se pose, une voiture remise en place, un autre sol : une autre bande.
      s.on = true;
      s.loose = rub.loose;
      s.x = x;
      s.y = y;
      s.z = z;
      s.edge = false;
      s.ux = s.uz = 0;
      s.deposit = s.sum = s.leaning = s.roll = 0;
      return;
    }
    s.sum += rub.loose ? 0 : rub.amount;
    s.leaning += rub.loose ? 0 : rub.amount * rub.lean;
    if (gap < (rub.loose ? STEP.loose : STEP.rubber)) return;
    const ux = dx / gap, uz = dz / gap;
    const cos = ux * fx + uz * fz, sin = Math.sqrt(Math.max(0, 1 - cos * cos));
    const width = sweptWidth(rub.width, rub.length, cos, sin);
    // Une bande ne se plie pas sur elle-même : un demi-tour en commence une autre, qui naît à son tour.
    if (ux * s.ux + uz * s.uz < 0.5) {
      s.edge = false;
      s.deposit = 0;
    }
    const before = s.deposit;
    const now = rub.loose ? rub.amount : Math.min(s.sum / (gap * width), RUBBER_FULL) / RUBBER_SCALE;
    const deposit = before + (now - before) * (1 - Math.exp(-gap / BLUR));
    // L'épaule chargée, vue de la marche : elle passe de l'autre côté en marche arrière, et ne compte plus en travers.
    const lean = s.sum > 0 ? (cos * s.leaning) / s.sum : 0;
    const faint = rub.loose ? FAINT.loose : FAINT.rubber;
    if (before > faint || deposit > faint) {
      if (!s.edge) {
        s.lean = lean;
        s.slant = sin;
        this.put(s, s.x, s.y, s.z, ux, uz, fx, fz, width);
      }
      const k = this.next.value;
      this.next.value = (k + 1) % QUADS;
      this.laid++;
      this.dirty = Math.min(this.dirty + 1, QUADS);
      this.write(k, 0, s, before, r, g, b);
      s.roll += gap * cos;
      s.lean = lean;
      s.slant = sin;
      this.put(s, x, y, z, ux, uz, fx, fz, width);
      this.write(k, 2, s, deposit, r, g, b);
      s.edge = true;
    } else {
      s.roll += gap * cos;
      s.edge = false;
    }
    s.x = x;
    s.y = y;
    s.z = z;
    s.ux = ux;
    s.uz = uz;
    s.deposit = deposit;
    s.sum = s.leaning = 0;
  }

  /** Les deux bords d'un point de la bande, sur le sol. */
  private put(s: Band, x: number, y: number, z: number, ux: number, uz: number, fx: number, fz: number, width: number): void {
    const h = 0.5 * width, ox = uz * h, oz = -ux * h;
    const at = this.ground;
    const yl = at ? at(x + ox, z + oz) : y, yr = at ? at(x - ox, z - oz) : y;
    s.left[0] = x + ox;
    s.left[1] = yl + 0.012;
    s.left[2] = z + oz;
    s.right[0] = x - ox;
    s.right[1] = yr + 0.012;
    s.right[2] = z - oz;
    const ahead = at ? (at(x + 0.4 * ux, z + 0.4 * uz) - at(x - 0.4 * ux, z - 0.4 * uz)) / 0.8 : 0, across = (yl - yr) / Math.max(width, 0.02);
    // La normale : le long × en travers.
    const nx = -ahead * ux - across * uz, nz = -ahead * uz + across * ux, l = Math.sqrt(nx * nx + 1 + nz * nz);
    s.normal[0] = nx / l;
    s.normal[1] = 1 / l;
    s.normal[2] = nz / l;
    const phase = ox * fx + oz * fz;
    s.phaseLeft = s.roll + phase;
    s.phaseRight = s.roll - phase;
  }

  private write(k: number, at: 0 | 2, s: Band, deposit: number, r: number, g: number, b: number): void {
    for (let v = 0; v < 2; v++) {
      const i = 4 * k + at + v, p = v === 0 ? s.left : s.right;
      this.position.set(p, 3 * i);
      this.normal.set(s.normal, 3 * i);
      this.band[4 * i] = v === 0 ? 1 : -1;
      this.band[4 * i + 1] = deposit;
      this.band[4 * i + 2] = s.lean;
      this.band[4 * i + 3] = v === 0 ? s.phaseLeft : s.phaseRight;
      this.tone[4 * i] = r;
      this.tone[4 * i + 1] = g;
      this.tone[4 * i + 2] = b;
      this.tone[4 * i + 3] = s.loose ? 0 : 1;
      this.slant[i] = s.slant;
    }
  }

  flush(): void {
    if (this.dirty === 0) return;
    const from = this.next.value - this.dirty;
    for (const { attribute, size } of this.attributes) {
      attribute.clearUpdateRanges();
      if (from < 0) {
        attribute.addUpdateRange((from + QUADS) * size, -from * size);
        if (this.next.value > 0) attribute.addUpdateRange(0, this.next.value * size);
      } else attribute.addUpdateRange(from * size, this.dirty * size);
      attribute.needsUpdate = true;
    }
    this.dirty = 0;
    this.mesh.geometry.setDrawRange(0, 6 * Math.min(this.laid, QUADS));
  }

  clear(): void {
    this.next.value = 0;
    this.laid = this.dirty = 0;
    this.mesh.geometry.setDrawRange(0, 0);
    for (const b of this.bands) b.on = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
