// L'herbe autour de l'œil. Trois semis emboîtés, de plus en plus rares et de plus en plus longs à porter : chaque touffe a sa propre distance de naissance,
// et toute la moitié de cette distance pour lever. Elle sort de terre à la couleur, à la lumière et à l'ombre du point d'où elle sort (groundTint.ts), et
// ne s'en écarte qu'en approchant : rien ne dit où le semis commence. Elle s'éclaire par sommet, comme le sol, dont elle suit la normale.
//
// Chaque semis est fait de cases ; une case est une ligne d'une texture, que le nuanceur de sommets lit, et un appel de dessin les dessine toutes : les
// cases en vue, de la plus proche à la plus lointaine. Rien ne se recalcule sur place, rien ne s'alloue d'une image à l'autre.
import * as THREE from 'three';
import type { GroundSample } from '../types.ts';
import type { Ground } from '../kit/ground.ts';
import { clamp, hash2, smooth } from '../kit/num.ts';
import type { Layer, Stage } from './base.ts';
import { CELL } from './foliage.ts';
import { GRASS_CUT, GRASS_GRID, GRASS_MARGIN, LAWN, grassAtlas } from './grassAtlas.ts';
import { GLOW } from './groundMaterial.ts';
import { BLOCK, GroundTint, PIXELS, TALLEST } from './groundTint.ts';
import type { LeafUniforms } from './plants.ts';
import { SUN, SUN_VERTEX_PARS } from './sunChunks.ts';

export interface GrassKind {
  cell: number;
  /** Largeur et hauteur d'une touffe (m). */
  width: number;
  height: number;
}

export interface GrassOptions {
  /** Le rayon de référence (m), le côté d'une case du premier semis, les touffes par case. L'herbe porte à trois fois ce rayon. */
  radius: number;
  chunk: number;
  perChunk: number;
  kinds: readonly GrassKind[];
  /** Ce qui pousse ici : la sorte et sa taille ; null : rien. `r` : un nombre propre à la touffe. */
  pick: (x: number, y: number, surface: string, r: number, slope: number) => { kind: number; scale: number } | null;
  uniforms: LeafUniforms;
  /** La teinte d'ensemble de ce qui n'a pas la couleur du sol (fougères, bruyère). */
  tint: number;
  /** Combien de semis (3) : le dernier porte à `radius` × 0,75 × 2^(semis − 1). */
  levels?: number;
  /** La hauteur du tapis ras qui couvre le sol d'herbe au pied de l'œil (m) : 0,1 ; 0, aucun. */
  lawn?: number;
  /** Le tapis sans ses touffes les plus serrées : le bas niveau. */
  sparse?: boolean;
}

// ── Les règles, sans WebGL ──

/** Les semis : leur portée double, leur case grandit de tant ; chacun a d'autant moins de touffes au mètre carré que le précédent. */
export const LEVELS = 3;
const WIDER = 1.7;
/** Le premier semis porte à cette part du rayon de référence. */
export const FIRST = 0.75;
/** La part de sa distance de naissance où une touffe a fini de lever. */
export const GROWN_AT = 0.5;
/** Une touffe naît entre cette part de la portée de son semis et toute la portée. */
export const BORN_FROM = 0.5;
/** Une case se sème avant d'être à portée (part de la portée, et mètres) : de quoi les étaler. */
const AHEAD = 0.1, AHEAD_M = 3;
/** Une case à moins de tant de la portée se sème dans l'image même, si elle est en vue. */
const URGENT_M = 1.2;
/** Le temps que les semis prennent à une image (ms), quand il en manque hors du champ, et au plus, après un saut de caméra : rien n'arrête l'image. */
const BUDGET_MS = 0.9, HURRY_MS = 2.5, JUMP_MS = 20;

/** Ce qui reste de la hauteur d'une touffe née à `born`, vue de `distance`. La même règle que le nuanceur. */
export function grassGrowth(distance: number, born: number): number {
  const t = clamp((1 - distance / born) / (1 - GROWN_AT), 0, 1);
  return t * t * (3 - 2 * t);
}
/** Ce qu'une touffe s'élargit en s'éloignant, au plus : plus rares, elles couvrent autant. La même règle que le nuanceur. */
const SPREAD = 1.5;
export const grassSpread = (distance: number): number => 1 + (SPREAD - 1) * clamp((distance - 12) / 70, 0, 1);

/** La distance de naissance de la k-ième touffe d'une case, sur n ; `height` : sa taille (m). Les plus petites naissent plus près. */
export const birthOf = (reach: number, k: number, n: number, height: number): number => reach * (1 - (1 - BORN_FROM) * ((k + 0.5) / n)) * (0.5 + 0.5 * smooth(0.06, 0.3, height));

export interface GrassLevel {
  chunk: number;
  reach: number;
  /** Semée jusque-là. */
  ahead: number;
  /** Cases par côté de la fenêtre qui se déroule. */
  n: number;
  /** La première ligne de ce semis. */
  row: number;
}
export function grassLevels(o: { radius: number; chunk: number; levels?: number }): GrassLevel[] {
  const out: GrassLevel[] = [];
  let row = 0;
  for (let k = 0; k < (o.levels ?? LEVELS); k++) {
    const chunk = o.chunk * WIDER ** k, reach = o.radius * FIRST * 2 ** k, ahead = reach * (1 + AHEAD) + AHEAD_M;
    const n = Math.ceil((2 * ahead) / chunk) + 1;
    out.push({ chunk, reach, ahead, n, row });
    row += n * n;
  }
  return out;
}

/** La distance de l'œil au point le plus proche d'une case. */
export const chunkDistance = (i: number, j: number, chunk: number, x: number, y: number): number => Math.hypot(Math.max(0, i * chunk - x, x - (i + 1) * chunk), Math.max(0, j * chunk - y, y - (j + 1) * chunk));

/** Les nombres d'une touffe : deux texels. x, y, z, naissance ; puis trois paquets de trois octets. */
const STRIDE = 8;
const byte = (v: number): number => Math.round(255 * clamp(v, 0, 1));
/** Les tailles tiennent sur un octet : au plus tant de mètres. */
export const MAX_WIDTH = 2.55, MAX_HEIGHT = 2.55;

/** Sème une case : écrit `n` touffes dans `out` à partir de `at`. Déterministe. Rend le nombre de touffes, et les hauteurs extrêmes dans `span`. */
export function sowChunk(ground: Pick<Ground, 'sample'>, o: GrassOptions, slot: (cell: number) => number, level: GrassLevel, k: number, ci: number, cj: number, out: Float32Array, at: number, span: { z0: number; z1: number }): number {
  const n = o.perChunk, c = level.chunk;
  const sx = hash2(ci, cj, 21 + 7 * k), sy = hash2(ci, cj, 22 + 7 * k);
  let used = 0;
  span.z0 = 1e9;
  span.z1 = -1e9;
  for (let q = 0; q < n; q++) {
    // Une suite bien répartie, propre à la case, puis brouillée : à toute densité, ni trou ni paquet.
    const x = (ci + frac(sx + q * 0.7548776662 + (0.7 / Math.sqrt(n)) * (hash2(ci * 7 + q, cj, 11 + k) - 0.5))) * c;
    const y = (cj + frac(sy + q * 0.569840291 + (0.7 / Math.sqrt(n)) * (hash2(ci, cj * 7 + q, 12 + k) - 0.5))) * c;
    ground.sample(x, y, SAMPLE);
    if (SAMPLE.surface !== 'grass') continue;
    const r = hash2(ci + q * 13, cj - q, 13 + k);
    const nx = SAMPLE.normal[0], ny = SAMPLE.normal[1], nz = SAMPLE.normal[2], z = SAMPLE.height;
    const p = o.pick(x, y, SAMPLE.surface, r, Math.sqrt(1 - nz * nz) / nz);
    if (!p) continue;
    const kind = o.kinds[p.kind];
    const height = Math.min(MAX_HEIGHT, kind.height * p.scale * (0.8 + 0.4 * r)), width = Math.min(MAX_WIDTH, 1.35 * kind.width * p.scale);
    const a = at + STRIDE * used++;
    out[a] = x;
    out[a + 1] = y;
    out[a + 2] = z;
    out[a + 3] = birthOf(level.reach, q, n, height);
    out[a + 4] = byte(hash2(q, ci ^ cj, 14)) + 256 * byte(width / MAX_WIDTH) + 65536 * byte(height / MAX_HEIGHT);
    out[a + 5] = byte(0.5 + 0.5 * nx) + 256 * byte(0.5 + 0.5 * ny) + 65536 * slot(kind.cell);
    out[a + 6] = byte(hash2(q, ci + cj, 15)) + 256 * byte(hash2(q, ci - cj, 16));
    out[a + 7] = 0;
    span.z0 = Math.min(span.z0, z);
    span.z1 = Math.max(span.z1, z + height);
  }
  out.fill(0, at + STRIDE * used, at + STRIDE * n);
  return used;
}
const SAMPLE: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 };
const frac = (v: number): number => v - Math.floor(v);

/** Ce que l'œil regarde, pour choisir les cases : une sphère est-elle (presque) en vue ? */
export type InView = (x: number, y: number, z: number, radius: number) => boolean;

/** Quelles cases sont semées, lesquelles semer, lesquelles dessiner. Sans WebGL. */
export class GrassPlan {
  readonly levels: GrassLevel[];
  readonly rows: number;
  private readonly keyI: Int32Array;
  private readonly keyJ: Int32Array;
  /** Par ligne : le milieu et le rayon de la case semée. */
  readonly middle: Float32Array;
  readonly count: Int16Array;
  private readonly queueRow: Int32Array;
  private readonly queueHaste: Float32Array;
  private readonly queueI: Int32Array;
  private readonly queueJ: Int32Array;
  /** Les lignes à dessiner, de la plus proche à la plus lointaine, et leur distance. */
  readonly visible: Float32Array;
  private readonly depth: Float32Array;
  shown = 0;
  /** Ce qu'a semé le dernier pas, en cases ; ce qui reste à semer. */
  sown = 0;
  waiting = 0;

  constructor(o: { radius: number; chunk: number; levels?: number }, private readonly sow: (level: number, i: number, j: number, row: number) => void, private readonly heightAt: (x: number, y: number) => number, private readonly clock: () => number = () => performance.now()) {
    this.levels = grassLevels(o);
    const last = this.levels[this.levels.length - 1];
    this.rows = last.row + last.n * last.n;
    this.keyI = new Int32Array(this.rows).fill(0x7fffffff);
    this.keyJ = new Int32Array(this.rows);
    this.middle = new Float32Array(4 * this.rows);
    this.count = new Int16Array(this.rows);
    this.queueRow = new Int32Array(this.rows);
    this.queueHaste = new Float32Array(this.rows);
    this.queueI = new Int32Array(this.rows);
    this.queueJ = new Int32Array(this.rows);
    this.visible = new Float32Array(this.rows);
    this.depth = new Float32Array(this.rows);
  }

  private rowOf(l: GrassLevel, i: number, j: number): number {
    return l.row + (((j % l.n) + l.n) % l.n) * l.n + (((i % l.n) + l.n) % l.n);
  }
  /** Une case semée. */
  has(level: number, i: number, j: number): boolean {
    const row = this.rowOf(this.levels[level], i, j);
    return this.keyI[row] === i && this.keyJ[row] === j;
  }

  /** L'œil est en (x, y), `eyeZ` au-dessus : sème ce qu'il faut, puis range ce qui se voit. `wide` : en vue, le regard pouvant tourner ; `inView` : en vue. */
  step(x: number, y: number, eyeZ: number, inView: InView, wide: InView): void {
    const start = this.clock();
    let queued = 0, late = 0, urgent = 0;
    this.sown = 0;
    for (let k = 0; k < this.levels.length; k++) {
      const l = this.levels[k], c = l.chunk;
      const i0 = Math.floor((x - l.ahead) / c), i1 = Math.floor((x + l.ahead) / c), j0 = Math.floor((y - l.ahead) / c), j1 = Math.floor((y + l.ahead) / c);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const row = this.rowOf(l, i, j);
        if (this.keyI[row] === i && this.keyJ[row] === j) continue;
        const slack = chunkDistance(i, j, c, x, y) - l.reach;
        if (slack > l.ahead - l.reach) continue;
        let haste = slack / l.reach;
        if (slack < URGENT_M) {
          const cx = (i + 0.5) * c, cy = (j + 0.5) * c, z = this.heightAt(cx, cy), r = c + 2;
          // Ce qui est à portée et en vue passe d'abord, du plus près au plus loin ; puis ce qu'un coup d'œil montrerait.
          if (inView(cx, cy, z, r)) {
            haste = slack + l.reach - 1e5;
            urgent++;
          } else {
            late++;
            if (wide(cx, cy, z, r)) haste -= 10;
          }
        }
        this.queueRow[queued] = row;
        this.queueHaste[queued] = haste;
        this.queueI[queued] = i;
        this.queueJ[queued++] = j;
      }
    }
    // En vue, tout de suite, à moins d'un saut de caméra où tout manque ; le reste s'étale, du plus pressé au moins pressé.
    const budget = late ? HURRY_MS : BUDGET_MS;
    let left = queued;
    for (let n = 0; left > 0; n++) {
      const spent = this.clock() - start;
      if (n > 0 && spent >= (n < urgent ? JUMP_MS : budget)) break;
      let best = -1;
      for (let q = 0; q < queued; q++) if (this.queueRow[q] >= 0 && (best < 0 || this.queueHaste[q] < this.queueHaste[best])) best = q;
      const row = this.queueRow[best];
      let k = this.levels.length - 1;
      while (this.levels[k].row > row) k--;
      this.fill(k, this.queueI[best], this.queueJ[best], row);
      this.queueRow[best] = -1;
      left--;
    }
    this.waiting = left;
    this.list(x, y, eyeZ, inView);
  }

  private fill(k: number, i: number, j: number, row: number): void {
    this.keyI[row] = i;
    this.keyJ[row] = j;
    this.sow(k, i, j, row);
    this.sown++;
  }

  private list(x: number, y: number, eyeZ: number, inView: InView): void {
    let n = 0;
    const { middle, visible, depth } = this;
    for (let k = 0; k < this.levels.length; k++) {
      const l = this.levels[k];
      for (let row = l.row; row < l.row + l.n * l.n; row++) {
        if (this.count[row] === 0 || this.keyI[row] === 0x7fffffff) continue;
        const d = chunkDistance(this.keyI[row], this.keyJ[row], l.chunk, x, y);
        if (d >= l.reach) continue;
        const o = 4 * row;
        if (!inView(middle[o], middle[o + 1], middle[o + 2], middle[o + 3])) continue;
        const dx = middle[o] - x, dy = middle[o + 1] - y, dz = middle[o + 2] - eyeZ, far = dx * dx + dy * dy + dz * dz;
        let q = n++;
        for (; q > 0 && depth[q - 1] > far; q--) {
          depth[q] = depth[q - 1];
          visible[q] = visible[q - 1];
        }
        depth[q] = far;
        visible[q] = row;
      }
    }
    this.shown = n;
  }
}

// ── Le dessin ──

/** Ce que toute l'herbe partage : la teinte du sol, sa lumière, les cases de l'atlas. */
const SWARD = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
precision highp sampler2D;
uniform sampler2D uTint;
uniform float uTintSpan;
uniform sampler2D uShade;
uniform vec4 uShadeBox;
uniform vec3 uSkyUp;
uniform vec3 uSkyDown;
uniform float uTime;
uniform float uWind;
#if NUM_DIR_LIGHTS > 0
struct DirectionalLight { vec3 direction; vec3 color; };
uniform DirectionalLight directionalLights[ NUM_DIR_LIGHTS ];
#endif
#if NUM_SPOT_LIGHTS > 0
struct SpotLight { vec3 position; vec3 direction; vec3 color; float distance; float decay; float coneCos; float penumbraCos; };
uniform SpotLight spotLights[ NUM_SPOT_LIGHTS ];
#endif
uniform vec3 ambientLightColor;
#include <shadowmap_pars_vertex>
${SUN_VERTEX_PARS}
varying vec2 vUvAt;
varying vec3 vAlbedo;
varying vec3 vLight;
varying float vVary;
// L'œil dans le repère de la carte : le groupe n'est que tourné.
vec3 eyeAt() { return vec3(cameraPosition.x, -cameraPosition.z, cameraPosition.y); }
// Ni née, ni en vue : rien à calculer.
void nothing() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vUvAt = vec2(0.0);
  vAlbedo = vLight = vec3(0.0);
  vVary = 0.0;
#ifdef USE_FOG
  vFogDepth = 0.0;
#endif
}
bool outOfView(vec3 root) {
  vec4 c = projectionMatrix * (modelViewMatrix * vec4(root, 1.0));
  return abs(c.x) > c.w + 2.0 * projectionMatrix[0][0] || c.w < -2.0;
}
vec2 gustAt(vec3 root, float phase) {
  return vec2(0.14, 0.07) * (sin(uTime * 1.1 + root.x * 0.06 + root.y * 0.05) * 0.5 + sin(uTime * 2.3 + root.x * 0.21) * 0.25 + 0.3 * sin(uTime * 3.7 + phase + root.y * 0.3));
}
/** La place d'un coin dans sa case de l'atlas : side de −1 à 1, top de 0 à 1. */
vec2 cellAt(float slot, float side, float top) {
  vec2 cell = vec2(mod(slot, ${GRASS_GRID[0].toFixed(1)}), floor(slot / ${GRASS_GRID[0].toFixed(1)}));
  return (cell + mix(vec2(${GRASS_MARGIN[0].toFixed(5)}, ${GRASS_MARGIN[1].toFixed(5)}), vec2(${(1 - GRASS_MARGIN[0]).toFixed(5)}, ${(1 - GRASS_MARGIN[1]).toFixed(5)}), vec2(0.5 + 0.5 * side, 1.0 - top))) / vec2(${GRASS_GRID[0].toFixed(1)}, ${GRASS_GRID[1].toFixed(1)});
}
/** La lumière que reçoit le sol en ce point, de normale n : la même que la sienne (groundMaterial.ts). */
vec3 lightAt(vec2 root, vec3 n, vec3 p, vec4 mvPosition) {
  vec3 nV = normalize(normalMatrix * n), upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float baked = textureLod(uShade, (root - uShadeBox.xy) * uShadeBox.zw, 0.0).r;
  vec3 light = (mix(uSkyDown, uSkyUp, dot(nV, upV) * 0.5 + 0.5) + ambientLightColor * RECIPROCAL_PI) * mix(1.0, 0.55 + 0.45 * baked, 0.85);
#if NUM_DIR_LIGHTS > 0
  {
    vec3 L = directionalLights[0].direction;
    float lit = 1.0;
  #ifdef SUN_CASCADES
    vec4 worldPosition = modelMatrix * vec4(p, 1.0);
    gSunCoord = (directionalShadowMatrix[0] * (worldPosition + vec4(transformDirectionByInverseViewMatrix(nV, viewMatrix) * directionalLightShadows[0].shadowNormalBias, 0.0))).xyz;
    lit = sunShadow();
    lit *= mix(1.0, baked, gSunOut);
  #else
    lit = baked;
  #endif
    float through = clamp(0.5 - 0.5 * dot(normalize(-mvPosition.xyz), L), 0.0, 1.0);
    light += directionalLights[0].color * RECIPROCAL_PI * lit * (max(dot(nV, L), 0.0) + GLOW * through * through * through);
  }
#endif
#if NUM_SPOT_LIGHTS > 0
  #pragma unroll_loop_start
  for (int i = 0; i < NUM_SPOT_LIGHTS; i ++) {
    {
      vec3 l = spotLights[i].position - mvPosition.xyz;
      float d = length(l);
      l /= d;
      float cone = smoothstep(spotLights[i].coneCos, spotLights[i].penumbraCos, dot(l, spotLights[i].direction));
      float fall = 1.0 / max(pow(d, spotLights[i].decay), 0.01);
      if (spotLights[i].distance > 0.0) { float q = d / spotLights[i].distance; fall *= pow2(saturate(1.0 - q * q * q * q)); }
      light += spotLights[i].color * (cone * fall * (0.06 + 0.94 * max(dot(nV, l), 0.0)) * RECIPROCAL_PI);
    }
  }
  #pragma unroll_loop_end
#endif
  return light;
}
`;

const VERTEX = /* glsl */ `
${SWARD}
attribute vec3 aCorner; // la touffe dans sa case, le côté (−1, 1), le panneau (0, 1)
attribute float aTop;
attribute float aRow;
uniform sampler2D uTufts;
uniform vec4 uOwn[ OWN ];
uniform vec3 uTone;
vec3 bytes(float v) { float b = floor(v / 65536.0), r = v - 65536.0 * b, g = floor(r / 256.0); return vec3(r - 256.0 * g, g, b); }
void main() {
  int at = 2 * int(aCorner.x + 0.5), row = int(aRow + 0.5);
  vec4 place = texelFetch(uTufts, ivec2(at, row), 0);
  float away = distance(eyeAt(), place.xyz);
  float t = clamp((1.0 - away / max(place.w, 1e-3)) / ${(1 - GROWN_AT).toFixed(3)}, 0.0, 1.0);
  float grow = t * t * (3.0 - 2.0 * t);
  if (grow <= 0.0 || outOfView(place.xyz)) { nothing(); return; }
  vec4 rest = texelFetch(uTufts, ivec2(at + 1, row), 0);
  vec3 a = bytes(rest.x), b = bytes(rest.y), c = bytes(rest.z);
  float top = aTop, side = aCorner.y, spread = 1.0 + ${(SPREAD - 1).toFixed(3)} * clamp((away - 12.0) / 70.0, 0.0, 1.0);
  float yaw = a.x * ${((2 * Math.PI) / 255).toFixed(6)} + aCorner.z * 1.62;
  float width = a.y * ${(MAX_WIDTH / 255).toFixed(6)} * spread * grow, height = a.z * ${(MAX_HEIGHT / 255).toFixed(6)} * grow;
  vec3 n = vec3(b.xy * ${(2 / 255).toFixed(6)} - 1.0, 0.0);
  n.z = sqrt(max(0.05, 1.0 - dot(n.xy, n.xy)));
  vec3 along = vec3(cos(yaw), sin(yaw), 0.0);
  along = normalize(along - n * dot(along, n));
  vec3 up = normalize(vec3(n.xy * 0.5, 1.0));
  vec3 p = place.xyz + along * side * 0.5 * width * (1.0 + 0.1 * top) + up * (height * top - 0.02);
  p.xy += top * height * uWind * gustAt(place.xyz, c.x * 0.1);
  // Sa case de l'atlas, retournée une fois sur deux.
  float slot = b.z;
  vUvAt = cellAt(slot, c.y > 127.0 ? -side : side, top);
  // ── La couleur : celle du sol au pied ; en grandissant, la sienne, plus ou moins.
  vec4 tint = textureLod(uTint, place.xy / uTintSpan, 0.0);
  // Sur la terre ou la litière, une herbe un peu plus terne.
  vec3 ground = tint.rgb * tint.rgb * mix(vec3(0.9, 0.74, 0.76), vec3(1.0), smoothstep(0.1, 0.7, tint.a));
  vec4 own = uOwn[ int(slot + 0.5) ];
  // Au loin, quelques pixels par touffe : des écarts plus doux, qui ne scintillent pas.
  float soft = mix(1.0, 0.45, smoothstep(20.0, 80.0, away));
  vec3 adult = mix(own.rgb * uTone, ground, own.a) * (1.0 + soft * (c.x / 255.0 - 0.5) * 0.24) * (1.0 + soft * (c.y / 255.0 - 0.5) * vec3(0.16, 0.0, -0.16));
  vAlbedo = mix(ground, adult, smoothstep(0.0, 0.85, grow) * (0.3 + 0.7 * top));
  vVary = smoothstep(0.0, 0.7, grow) * soft;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  vLight = lightAt(place.xy, n, p, mvPosition);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

/**
 * Le tapis : des touffes rases, une par case de tant de mètres, par pavés de tant de cases, toutes calculées par la carte graphique. Lui aussi en semis
 * emboîtés : portée et case doublent.
 */
export const LAWN_CELL = 0.36, LAWN_SIDE = 16, LAWN_REACH = 20, LAWN_LEVELS = 3;
/** La part de sa distance de naissance où une touffe du tapis a fini de lever. */
const LAWN_GROWN = 0.6;

const LAWN_VERTEX = /* glsl */ `
${SWARD}
attribute vec2 aCell;
attribute vec2 aCorner; // le côté (−1, 1), le haut (0, 1)
attribute vec3 aBlock; // sa place, en pavés, et l'échelle de son semis
uniform sampler2D uHeight;
uniform float uLawnHeight;
uvec2 scramble(uvec2 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  v.x += v.y * 1664525u; v.y += v.x * 1664525u;
  v ^= v >> 16u;
  return v;
}
float heightAt(ivec2 q) {
  // Le reste d'un entier négatif n'est pas défini : en nombres à virgule.
  vec2 size = vec2(textureSize(uHeight, 0));
  q = ivec2(mod(vec2(q) + 0.5, size));
  return ${TALLEST.toFixed(1)} - ${(2 * TALLEST).toFixed(1)} * texelFetch(uHeight, q, 0).r;
}
void main() {
  ivec2 cell = ivec2(aBlock.xy) * ${LAWN_SIDE} + ivec2(aCell);
  float scale = aBlock.z;
  uvec2 h1 = scramble(uvec2(cell) + uint(scale) * 977u), h2 = scramble(h1 + 71u);
  vec4 r = vec4(vec2(h1 & 0xffffu), vec2(h2 & 0xffffu)) / 65535.0;
  vec2 root = (vec2(cell) + 0.5 + 0.9 * (r.xy - 0.5)) * ${LAWN_CELL.toFixed(3)} * scale;
  vec3 eye = eyeAt();
  float born = ${LAWN_REACH.toFixed(1)} * scale * (0.5 + 0.5 * r.z);
  // À plat d'abord : la hauteur du sol ne se lit que pour ce qui est à portée.
  if (distance(eye.xy, root) >= born) { nothing(); return; }
  vec4 tint = textureLod(uTint, root / uTintSpan, 0.0);
  vec2 texel = root * ${(PIXELS / BLOCK).toFixed(1)} - 0.5;
  ivec2 q = ivec2(floor(texel));
  vec2 f = texel - vec2(q);
  vec4 z = vec4(heightAt(q), heightAt(q + ivec2(1, 0)), heightAt(q + ivec2(0, 1)), heightAt(q + ivec2(1, 1)));
  vec3 place = vec3(root, mix(mix(z.x, z.y, f.x), mix(z.z, z.w, f.x), f.y));
  float t = clamp((1.0 - distance(eye, place) / born) / ${(1 - LAWN_GROWN).toFixed(3)}, 0.0, 1.0);
  float grow = t * t * (3.0 - 2.0 * t) * smoothstep(0.55, 0.85, tint.a);
  if (grow <= 0.0 || outOfView(place)) { nothing(); return; }
  vec3 n = normalize(vec3(-vec2(mix(z.y - z.x, z.w - z.z, f.y), mix(z.z - z.x, z.w - z.y, f.x)) * ${(PIXELS / BLOCK).toFixed(1)}, 1.0));
  float side = aCorner.x, top = aCorner.y, yaw = r.w * 6.2832;
  vec3 along = vec3(cos(yaw), sin(yaw), 0.0);
  along = normalize(along - n * dot(along, n));
  float height = uLawnHeight * (0.6 + 0.8 * fract(r.x * 7.0 + r.z)) * grow;
  vec3 p = place + along * side * 0.36 * (0.8 + 0.4 * r.y) * grow + normalize(vec3(n.xy * 0.5, 1.0)) * (height * top - 0.012);
  p.xy += top * height * uWind * gustAt(place, r.w * 25.0);
  vUvAt = cellAt(LAWN_SLOT, r.y > 0.5 ? -side : side, top * 0.97);
  vAlbedo = tint.rgb * tint.rgb * mix(1.0, (0.86 + 0.28 * r.w), grow * top) * (1.0 + grow * top * (r.x - 0.5) * vec3(0.16, 0.0, -0.16));
  vVary = smoothstep(0.0, 0.7, grow) * mix(1.0, 0.45, smoothstep(20.0, 80.0, distance(eye, place)));
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  vLight = lightAt(root, n, p, mvPosition);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform sampler2D uAtlas;
varying vec2 vUvAt;
varying vec3 vAlbedo;
varying vec3 vLight;
varying float vVary;
void main() {
  vec4 t = texture2D(uAtlas, vUvAt);
#ifdef ALPHA_TO_COVERAGE
  float a = smoothstep(${GRASS_CUT.toFixed(2)}, ${GRASS_CUT.toFixed(2)} + fwidth(t.a), t.a);
  if (a == 0.0) discard;
#else
  float a = 1.0;
  if (t.a < ${GRASS_CUT.toFixed(2)}) discard;
#endif
  float hue = 2.0 * t.g - 1.0;
  vec3 c = vAlbedo * mix(vec3(1.0), 2.0 * t.r * vec3(1.0 + 0.3 * hue, 1.0 + 0.04 * hue, 1.0 - 0.35 * hue), vVary);
  // Les pétales : blancs, jaunes ou roses.
  vec3 petal = t.b > 0.87 ? vec3(0.42, 0.16, 0.27) : t.b > 0.62 ? vec3(0.72, 0.5, 0.06) : vec3(0.72, 0.7, 0.62);
  c = mix(c, petal, smoothstep(0.25, 0.4, t.b) * vVary);
  gl_FragColor = vec4(c * vLight, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export class GrassLayer implements Layer {
  readonly object = new THREE.Group();
  readonly plan: GrassPlan;
  private readonly tufts: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly lawn: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly data: Float32Array;
  private readonly texture: THREE.DataTexture;
  private readonly rowAttribute: THREE.InstancedBufferAttribute;
  private readonly blocks: THREE.InstancedBufferAttribute;
  private readonly rowRange = { start: 0, count: 0 };
  private readonly blockRange = { start: 0, count: 0 };
  private readonly blanks = [[92, 111, 62, 255], [255, 255, 255, 255]].map((c) => new THREE.DataTexture(new Uint8Array(c), 1, 1));
  private readonly span = { z0: 0, z1: 0 };
  private readonly frustum = new THREE.Frustum();
  private readonly wide = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private readonly uniforms: Record<string, THREE.IUniform>;
  private readonly reach: number;
  private tint: GroundTint | null = null;
  private stage: Stage | null = null;

  constructor(private readonly ground: Ground, private readonly o: GrassOptions) {
    const atlas = grassAtlas();
    const n = o.perChunk;
    this.plan = new GrassPlan(o, (k, i, j, row) => this.fill(k, i, j, row), (x, y) => ground.terrain.height(x, y));
    this.reach = this.plan.levels[this.plan.levels.length - 1].reach;
    const width = 2 * n;
    this.data = new Float32Array(4 * width * this.plan.rows);
    const t = (this.texture = new THREE.DataTexture(this.data, width, this.plan.rows, THREE.RGBAFormat, THREE.FloatType));
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    // Tant que le sol n'est pas là : un vert moyen, au soleil.
    const [green, white] = this.blanks;
    green.needsUpdate = white.needsUpdate = true;
    const tone = new THREE.Color().setHex(o.tint, THREE.SRGBColorSpace);
    this.uniforms = {
      uSunMaps: { value: SUN },
      uTufts: { value: t }, uAtlas: { value: atlas.texture }, uOwn: { value: atlas.own }, uTone: { value: tone },
      uTint: { value: green }, uTintSpan: { value: 1 }, uHeight: { value: white }, uLawnHeight: { value: o.lawn ?? 0.1 },
      uShade: { value: white }, uShadeBox: { value: new THREE.Vector4(0, 0, 1, 1) },
      uSkyUp: o.uniforms.uSkyUp, uSkyDown: o.uniforms.uSkyDown, uTime: o.uniforms.uTime, uWind: o.uniforms.uWind,
    };
    // Une case : `n` touffes de deux panneaux croisés.
    const g = new THREE.InstancedBufferGeometry();
    const corner = new Int16Array(3 * 8 * n), top = new Uint8Array(8 * n);
    for (let k = 0; k < n; k++) for (let v = 0; v < 8; v++) {
      corner.set([k, CORNERS[v % 4][0], v >> 2], 3 * (8 * k + v));
      top[8 * k + v] = CORNERS[v % 4][1];
    }
    g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 3));
    g.setAttribute('aTop', new THREE.BufferAttribute(top, 1));
    g.setIndex(panels(2 * n));
    this.rowAttribute = new THREE.InstancedBufferAttribute(this.plan.visible, 1);
    this.rowAttribute.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aRow', this.rowAttribute);
    this.tufts = this.mesh(g, VERTEX, atlas.own.length);
    // Un pavé du tapis : de même, une touffe par case.
    const l = new THREE.InstancedBufferGeometry(), m = LAWN_SIDE * LAWN_SIDE;
    const cell = new Uint8Array(2 * 4 * m), edge = new Int8Array(2 * 4 * m);
    for (let k = 0; k < m; k++) for (let v = 0; v < 4; v++) {
      cell.set([k % LAWN_SIDE, Math.floor(k / LAWN_SIDE)], 2 * (4 * k + v));
      edge.set(CORNERS[v], 2 * (4 * k + v));
    }
    l.setAttribute('aCell', new THREE.BufferAttribute(cell, 2));
    l.setAttribute('aCorner', new THREE.BufferAttribute(edge, 2));
    l.setIndex(panels(m));
    const most = (Math.ceil((2 * LAWN_REACH) / (LAWN_CELL * LAWN_SIDE)) + 1) ** 2;
    this.blocks = new THREE.InstancedBufferAttribute(new Float32Array(3 * LAWN_LEVELS * most), 3);
    this.blocks.setUsage(THREE.DynamicDrawUsage);
    l.setAttribute('aBlock', this.blocks);
    this.lawn = this.mesh(l, LAWN_VERTEX, atlas.own.length);
    this.object.add(this.tufts, this.lawn);
  }

  private mesh(g: THREE.InstancedBufferGeometry, vertexShader: string, own: number): THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial> {
    g.instanceCount = 0;
    const uniforms = { ...THREE.UniformsUtils.merge([THREE.UniformsLib.lights, THREE.UniformsLib.fog]), ...this.uniforms };
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader: FRAGMENT, defines: { OWN: own, GLOW, LAWN_SLOT: grassAtlas().slot(LAWN).toFixed(1) }, lights: true, fog: true, side: THREE.DoubleSide });
    material.alphaToCoverage = true;
    material.name = 'herbe';
    const m = new THREE.Mesh(g, material);
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = true;
    m.name = 'herbe';
    return m;
  }

  update(eye: THREE.Vector3, camera: THREE.PerspectiveCamera, _seconds = 0, stage?: Stage): void {
    if (stage && stage !== this.stage) this.attach(stage);
    this.tint?.update(stage!.renderer, eye.x, eye.y);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // Le même regard, plus large : ce qu'il peut tourner le temps que les cases de côté se sèment.
    const e = this.matrix.copy(camera.projectionMatrix).elements;
    e[0] *= 0.5;
    e[5] *= 0.5;
    this.wide.setFromProjectionMatrix(this.matrix.multiply(camera.matrixWorldInverse));
    this.plan.step(eye.x, eye.y, eye.z, this.inView, this.inWide);
    show(this.tufts, this.rowAttribute, this.rowRange, this.plan.shown);
    this.spreadLawn(eye);
  }

  /** Les pavés du tapis en vue, autour de l'œil. */
  private spreadLawn(eye: THREE.Vector3): void {
    let n = 0;
    // Sans la hauteur du sol, pas de tapis ; haut en l'air, aucun n'est à portée.
    if (this.tint && (this.o.lawn ?? 0.1) > 0) {
      const a = this.blocks.array as Float32Array, z = this.ground.height(eye.x, eye.y);
      for (let k = this.o.sparse ? 1 : 0, scale = 2 ** k; k < LAWN_LEVELS; k++, scale *= 2) {
        const block = LAWN_CELL * LAWN_SIDE * scale, reach = LAWN_REACH * scale, r = 0.71 * block + 0.8;
        const i0 = Math.floor((eye.x - reach) / block), i1 = Math.floor((eye.x + reach) / block), j0 = Math.floor((eye.y - reach) / block), j1 = Math.floor((eye.y + reach) / block);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const d = chunkDistance(i, j, block, eye.x, eye.y);
          // La pente du sol autour de l'œil : au plus un pour un.
          if (d >= reach || eye.z - z - d > reach || !this.inView((i + 0.5) * block, (j + 0.5) * block, z, r + 0.7 * d)) continue;
          a[3 * n] = i;
          a[3 * n + 1] = j;
          a[3 * n++ + 2] = scale;
        }
      }
    }
    show(this.lawn, this.blocks, this.blockRange, n);
  }
  private readonly inView = (x: number, y: number, z: number, r: number): boolean => this.seen(this.frustum, x, y, z, r);
  private readonly inWide = (x: number, y: number, z: number, r: number): boolean => this.seen(this.wide, x, y, z, r);
  private seen(f: THREE.Frustum, x: number, y: number, z: number, r: number): boolean {
    this.sphere.center.set(x, z, -y);
    this.sphere.radius = r;
    return f.intersectsSphere(this.sphere);
  }

  /** Le décor est là : la teinte de son sol, son ombre cuite. */
  private attach(stage: Stage): void {
    this.stage = stage;
    this.tint?.dispose();
    this.tint = null;
    if (!stage.ground || !stage.tiles.length) return;
    this.tint = new GroundTint(this.reach + 4, stage.tiles, stage.ground.tint);
    const u = this.uniforms, s = stage.ground.shade;
    u.uTint.value = this.tint.target.texture;
    u.uTintSpan.value = this.tint.span;
    u.uHeight.value = this.tint.target.depthTexture;
    u.uShade.value = s.uShade.value;
    u.uShadeBox.value = s.uShadeBox.value;
  }

  private fill(k: number, i: number, j: number, row: number): void {
    const { o, plan, span } = this, n = o.perChunk, l = plan.levels[k], at = STRIDE * n * row;
    const used = sowChunk(this.ground, o, grassAtlas().slot, l, k, i, j, this.data, at, span);
    plan.count[row] = used;
    const q = 4 * row, h = used ? 0.5 * (span.z1 - span.z0) : 0;
    plan.middle[q] = (i + 0.5) * l.chunk;
    plan.middle[q + 1] = (j + 0.5) * l.chunk;
    plan.middle[q + 2] = used ? 0.5 * (span.z0 + span.z1) : 0;
    plan.middle[q + 3] = Math.hypot(0.71 * l.chunk + 1, h + 0.5);
    if (!used) return;
    this.texture.addUpdateRange(at, STRIDE * n);
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.tint?.dispose();
    for (const t of [this.texture, ...this.blanks]) t.dispose();
    for (const m of [this.tufts, this.lawn]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}

/** Les coins d'un panneau : le côté, le haut. */
const CORNERS = [[-1, 0], [1, 0], [1, 1], [-1, 1]] as const;
/** Les triangles de n panneaux. */
function panels(n: number): THREE.BufferAttribute {
  const index = 4 * n > 65535 ? new Uint32Array(6 * n) : new Uint16Array(6 * n);
  for (let k = 0; k < n; k++) index.set([4 * k, 4 * k + 1, 4 * k + 2, 4 * k, 4 * k + 2, 4 * k + 3], 6 * k);
  return new THREE.BufferAttribute(index, 1);
}
/** Dessine les `n` premières cases. Le même intervalle à chaque image : rien ne s'alloue. */
function show(m: THREE.Mesh<THREE.InstancedBufferGeometry>, a: THREE.InstancedBufferAttribute, range: { start: number; count: number }, n: number): void {
  m.geometry.instanceCount = n;
  m.visible = n > 0;
  range.start = 0;
  range.count = n * a.itemSize;
  a.updateRanges.length = 0;
  a.updateRanges.push(range);
  a.needsUpdate = true;
}

/** Les sortes d'herbe courantes. */
export const GRASS_KINDS: readonly GrassKind[] = [
  { cell: CELL.grass, width: 0.55, height: 0.34 },
  { cell: CELL.tall, width: 0.7, height: 0.75 },
  { cell: CELL.flowers, width: 0.55, height: 0.5 },
];
