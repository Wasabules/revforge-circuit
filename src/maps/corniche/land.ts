// La terre dessinée. Le sol est une seule hauteur, taillée au pas de 4 m : de près, une falaise y serait un talus lisse. De part et d'autre de la
// route, des « flancs » la remplacent : un maillage qui suit la pente, serré près de la route, où la roche avance et recule par bancs et par
// blocs. Au-delà, des tuiles de terrain. Dans les tunnels, la terre dessinée est le relief d'origine (le dessus) ; sous les ponts, le fond.
import * as THREE from 'three';
import type { GroundSample } from '../types.ts';
import { clamp, fbm, hash2, mix, noise2, ridged, smooth } from '../kit/num.ts';
import type { Road } from '../kit/road.ts';
import type { Layer } from '../scene/base.ts';
import { toLight, touches, type CascadeSize, type LightAxes, type Spot } from '../scene/cascades.ts';
import { casterMaterial } from '../scene/decor.ts';
import { lookIndex } from '../scene/groundMaterial.ts';
import { GroundSoup, LodTile } from '../scene/groundMesh.ts';
import type { ShadowSource } from '../scene/sunShadows.ts';
import { WORKS } from './layout.ts';
import { VAULTS, type CornicheMap } from './map.ts';
import { BOX } from './relief.ts';

const G = lookIndex('grass'), M = lookIndex('meadow'), D = lookIndex('dirt'), R = lookIndex('rock'), S = lookIndex('gravel');

/** Le pendage : la hauteur dans les bancs, qui penchent et ondulent. Le nuanceur a la même pente. */
export const DIP = [0.085 * 0.8, -0.085 * 0.6] as const;
/** Les bancs de la roche, en un point : ce qu'elle avance (m), et sa teinte (0 sombre, 1 claire). */
export function strata(x: number, y: number, z: number): [number, number] {
  const zt = z + DIP[0] * x + DIP[1] * y + 5 * noise2(x / 95, y / 95, 501);
  // Des gros bancs, qui font les gradins, et dans chacun des lits plus minces.
  const Q = zt / 6.3 + 0.8 * noise2(zt / 23, 7.7, 506), I = Math.floor(Q), F = Q - I;
  const q = zt / 1.9 + 0.6 * noise2(zt / 8, 3.1, 502), i = Math.floor(q), f = q - i;
  // Les blocs : des joints verticaux, décalés d'un banc à l'autre.
  const size = 4 + 6 * hash2(I, 3, 503);
  const u = (0.83 * x + 0.56 * y) / size + 9 * hash2(I, 5, 503), v = (-0.56 * x + 0.83 * y) / size + 9 * hash2(I, 6, 503);
  const fu = u - Math.floor(u), fv = v - Math.floor(v);
  const block = hash2(Math.floor(u) * 37 + I, Math.floor(v), 504) - 0.5;
  const gap = smooth(0.1, 0, Math.min(fu, 1 - fu)) + smooth(0.1, 0, Math.min(fv, 1 - fv));
  const bed = smooth(0.16, 0, F) + 0.35 * smooth(0.2, 0, f);
  const ledge = hash2(I, 1, 503) - 0.5, thin = hash2(i, 1, 507) - 0.5;
  const rough = fbm(x / 5 + z / 4, y / 5 - z / 6, 2, 505);
  // Un banc penche vers l'avant en montant : son pied est en retrait sous le précédent.
  const d = 1.5 * ledge + 1.25 * block + 0.5 * thin + 0.55 * (F - 0.5) + 0.5 * rough - 0.7 * bed - 0.75 * Math.min(1, gap);
  return [d, clamp(0.56 + 0.45 * (hash2(I, 2, 503) - 0.5) + 0.22 * (hash2(i, 4, 507) - 0.5) + 0.3 * block + 0.16 * rough - 0.42 * bed - 0.42 * Math.min(1, gap), 0, 1)];
}

/** De quoi la terre est faite, à cette hauteur et cette pente. */
let streets: { x: number; y: number; r: number } | null = null;
/** Le village : autour de ce point, le sol est de terre battue et de pierre. */
export const setStreets = (s: typeof streets): void => {
  streets = s;
};
export function cover(x: number, y: number, z: number, slope: number, out: Float32Array): void {
  out.fill(0);
  const n = fbm(x / 33, y / 33, 3, 77), fine = noise2(x / 6.5, y / 6.5, 78);
  const rock = Math.max(smooth(0.72, 1.04, slope + 0.26 * n + 0.1 * fine), smooth(3.4, 1.2, z + 1.2 * n), 0.85 * smooth(0.34, 0.5, n + 0.25 * fine) * smooth(0.25, 0.6, slope));
  const scree = (1 - rock) * smooth(0.5, 0.85, slope) * smooth(-0.05, 0.3, n + 0.3 * fine);
  const rest = 1 - rock - scree;
  const bare = smooth(0.1, 0.5, fbm(x / 17 + 7, y / 17, 2, 79)) * 0.6;
  const green = clamp(0.62 + 0.9 * fbm(x / 70 + 3, y / 70, 2, 80) - 0.25 * smooth(0.3, 0.8, slope), 0, 1);
  const town = streets ? smooth(streets.r, streets.r * 0.55, Math.hypot(x - streets.x, y - streets.y) + 14 * n) * 0.85 * (1 - rock) : 0;
  out[R] = rock;
  out[S] = scree * 0.6;
  out[D] = rest * bare + scree * 0.4;
  out[G] = rest * (1 - bare) * green;
  out[M] = rest * (1 - bare) * (1 - green);
  if (town > 0.01) {
    for (const i of [D, G, M, S]) out[i] *= 1 - town;
    out[S] += town * 0.75;
    out[D] += town * 0.25;
  }
}
/** L'occlusion et la teinte des bancs : mouillée au ras de l'eau, plus sombre aux joints. */
export function tone(x: number, y: number, z: number, slope: number, strength = 1): number {
  const wet = 0.42 * smooth(0.9, -0.3, z + 0.5 * noise2(x / 9, y / 9, 81));
  const k = smooth(0.7, 1.1, slope);
  return (1 - wet) * (k > 0 ? mix(0.96, 0.86 + strength * (0.5 * strata(x, y, z)[1] - 0.26), k) : 0.96 + 0.06 * noise2(x / 24, y / 24, 82));
}

const CELL = 4, TILE = 64;

/** Où la terre dessinée n'est pas le sol : le pas de 4 m, par nœud. */
class Mask {
  readonly nx = Math.round((BOX.x1 - BOX.x0) / CELL) + 1;
  readonly ny = Math.round((BOX.y1 - BOX.y0) / CELL) + 1;
  /** De combien on est sous un flanc ou une route (m) ; négatif dehors. */
  readonly inside = new Float32Array(this.nx * this.ny).fill(-99);
  /** 1 : au-dessus d'un tunnel ; 2 : sous un pont ; 3 : devant la bouche d'un tunnel. */
  readonly kind = new Uint8Array(this.nx * this.ny);
  node(x: number, y: number): number {
    const i = Math.round((x - BOX.x0) / CELL), j = Math.round((y - BOX.y0) / CELL);
    return i < 0 || j < 0 || i >= this.nx || j >= this.ny ? -1 : j * this.nx + i;
  }
}

interface Flank {
  road: Road;
  side: 1 | -1;
  /** Par station de 2,5 m : l'abscisse, jusqu'où (m). */
  s: Float64Array;
  reach: Float64Array;
}
const STEP = 2.5, COLUMNS = 25, SPAN = 64;
/** La longueur d'une tuile le long d'une route (m), et celle où tombe une abscisse. */
export const ALONG = 160;
export const partOf = (road: Road, s: number): number => {
  const count = Math.max(1, Math.round(road.length / ALONG));
  return clamp(Math.floor((s / road.length) * count), 0, count - 1);
};

/** Jusqu'où un flanc peut aller : ni au-delà de l'axe médian, ni sur une autre route ; côté mer, jusque sous l'eau. */
function reaches(map: CornicheMap, k: 0 | 1, side: 1 | -1, s: Float64Array): Float64Array {
  const roads = [map.main, map.cape];
  const road = roads[k];
  const pts = roads.map((r) => {
    const n = Math.floor(r.length / 5);
    const a = new Float64Array(2 * n);
    for (let i = 0; i < n; i++) {
      const p = r.point(i * 5);
      a[2 * i] = p[0];
      a[2 * i + 1] = p[1];
    }
    return a;
  });
  const out = new Float64Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const [x, y] = road.point(s[i]);
    const h = road.heading(s[i]);
    const nx = -Math.sin(h) * side, ny = Math.cos(h) * side;
    const w = road.widths(s[i], side);
    let m = 200;
    pts.forEach((a, q) => {
      for (let j = 0; j < a.length; j += 2) {
        const dx = a[j] - x, dy = a[j + 1] - y;
        if (dx > 300 || dx < -300 || dy > 300 || dy < -300) continue;
        const t = dx * nx + dy * ny;
        if (t <= 0.5) continue;
        const d2 = dx * dx + dy * dy;
        if (d2 > 16 && (q !== k || Math.abs(j * 2.5 - s[i]) > 8) && d2 < 2 * t * m) m = d2 / (2 * t);
      }
    });
    let want = 58;
    if (side < 0) {
      // La mer : jusqu'à un mètre sous l'eau.
      for (want = 24; want < 104; want += 4) if (map.relief.terrain.height(x + nx * want, y + ny * want) < -1.1) break;
    }
    out[i] = Math.max(w.platform + 2.5, Math.min(want, 0.86 * m));
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < out.length; i++) out[i] = Math.min(out[i], out[i - 1] + 0.7 * STEP);
    for (let i = out.length - 2; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] + 0.7 * STEP);
  }
  return out;
}

const isTunnel = (a: number, b: number): boolean => VAULTS.some((v) => v.name === 'tunnel' && a > v.s0 - 1 && b < v.s1 + 1);

/** Les tronçons à l'air libre d'une route. */
function openSpans(map: CornicheMap, k: 0 | 1, side: 1 | -1): [number, number][] {
  const r = k === 0 ? map.main : map.cape;
  const out: [number, number][] = [];
  // L'ancienne route part de l'axe de la nouvelle : son flanc n'existe, côté mer, qu'une fois sortie.
  const lead = side < 0 ? 34 : 96;
  let at = k === 0 ? 0 : lead;
  for (const [a, b] of map.free[k]) {
    // Il continue un peu derrière la tête d'un tunnel, qui le cache.
    const more = isTunnel(a, b) ? -7 : 1;
    out.push([at, a - more]);
    at = b + more;
  }
  out.push([at, k === 0 ? r.length : r.length - lead]);
  return out;
}

/** Où une tuile passe à la finesse suivante (m, de l'œil à son bord), et où ses sommets y sont déjà allés, en douceur : avant ce passage. */
export const STEPS: readonly number[] = [420, 1100, 2300];
/** Les mêmes, plus près, en qualité basse ; le nuanceur a la même part. */
export const NEARER = 0.55;
export const stepsAt = (k: number): readonly number[] => STEPS.map((v) => v * k);
const MORPH: readonly (readonly [number, number])[] = [[275, 362], [820, 1035]];
export const MORPH_SCALE = 16;

/**
 * La roche, dans la matière du sol : des bancs couchés, coupés de joints. Leur relief penche la normale (vers le haut, vers le côté), leur teinte change
 * d'un lit à l'autre ; sur une paroi, toutes les matières se projettent sur elle au lieu de couler. `glsl`, `areas` : les crochets de la matière.
 */
export const ROCK = {
  glsl: /* glsl */ `
float gRock = 0.0, gBed = 0.0, gJoint = 0.0, gWall = 0.0, gBounce = 0.0;
vec3 gRockTone = vec3(1.0);
`,
  /** `simple` : ni joints ni lits minces. */
  areas: (simple: boolean): string => /* glsl */ `
  bool wall = max(an.x, an.y) > 0.62 * an.z;
  // Le long d'un flanc, l'abscisse de sa route : elle ne saute pas quand la paroi tourne. Ailleurs, l'axe le plus proche.
  float along = s != 0.0 && e > 20.0 ? s : an.x > an.y ? gp.y : gp.x;
  if (wall && e > 20.0) {
    uv = vec2(along, vGround.z) / 2.4;
    uv2 = R * vec2(along, vGround.z) / 4.4 + 0.37;
    gx = dFdx(vec2(along, vGround.z));
  }
  if (e > 20.0 && wMat[3] + wMat[4] + wMat[5] > 0.35) {
    // La garrigue : des touffes sombres sur l'herbe sèche et la terre.
    float tuft = ${simple ? 'texture2D(uNoise, gp / 10.3).g' : 'texture2D(uNoise, gp / 10.3).g * 0.58 + texture2D(uNoise, gp.yx / 27.0 + 0.4).r * 0.42'};
    float scrub = smoothstep(0.43, 0.62, tuft + 0.16 * (n1.b - 0.5)) * smoothstep(3.2, 1.2, texel) + 0.46 * smoothstep(1.2, 3.2, texel);
    float bare = wMat[3] + wMat[5], soil = wMat[4];
    wMat[4] = min(1.0, soil * (0.3 + 0.7 * scrub) + 0.55 * bare * scrub);
    float rest = max(0.0, bare + soil - wMat[4]), k = bare > 0.01 ? rest / bare : 0.0;
    if (bare > 0.01) { wMat[3] *= k; wMat[5] *= k; } else wMat[5] += rest;
  }
  if (wMat[6] > 0.04) {
    float zt = vGround.z + dot(gp, vec2(${DIP[0].toFixed(4)}, ${DIP[1].toFixed(4)})) + 15.0 * (n3.r - 0.5) + 5.5 * (n2.r - 0.5);
    // Combien de mètres fait un pixel sur la paroi : un lit plus mince que deux pixels n'est plus dessiné.
    float px = max(texel, length(vec2(dFdx(vGround.z), dFdy(vGround.z))));
    float lod = log2(px * 256.0 / 13.0);
    float fine = 1.0 - smoothstep(0.16, 0.5, px), broad = 1.0 - smoothstep(0.9, 2.6, px);
    // Chaque lit change le long de la paroi (la seconde coordonnée) : ni courbe de niveau, ni motif qui revient.
    float lean = along / 290.0 + vGround.z / 173.0;
    float b0 = textureLod(uNoise, vec2(zt / 17.0, lean), lod).r, b1 = textureLod(uNoise, vec2((zt + 0.3) / 17.0, lean), lod).r;
    float c0 = textureLod(uNoise, vec2(zt / 61.0, 0.57 + along / 730.0), lod - 2.2).g, c1 = textureLod(uNoise, vec2((zt + 1.6) / 61.0, 0.57 + along / 730.0), lod - 2.2).g;
    // Les bancs s'interrompent : des pans massifs, d'autres finement lités.
    float lit = ${simple ? '1.0' : 'smoothstep(0.36, 0.6, textureLod(uNoise, vec2(along / 88.0, zt / 37.0 + 0.2), lod - 2.6).b * 0.45 + n2.b * 0.55)'};
    float j0 = 0.6, j1 = 0.6;
${simple ? '' : `    // Les joints verticaux changent de banc en banc.
    float bank = floor(zt / 2.7 + 3.0 * (c0 - 0.5));
    j0 = textureLod(uNoise, vec2(along / 13.0, bank * 0.37), lod).g;
    j1 = textureLod(uNoise, vec2((along + 0.35) / 13.0, bank * 0.37), lod).g;
`}    float close = 1.0 - smoothstep(0.25, 1.2, texel);
    // De près, des lits minces, qui changent peu à peu le long de la paroi.
    float thin = 0.0, thinTone = 0.5;
    if (${simple ? 'false' : 'close > 0.0'}) {
      float at2 = along / 46.0 + 0.11 * (n1.r - 0.5);
      float f0 = textureLod(uNoise, vec2(zt / 4.7, at2), lod + 1.4).b, f1 = textureLod(uNoise, vec2((zt + 0.07) / 4.7, at2), lod + 1.4).b;
      thin = (f0 - f1) * 4.2 * close * fine;
      thinTone = mix(0.5, f0, close * fine);
    }
    gRock = wMat[6];
    gBed = clamp((b0 - b1) * 12.0 * fine * (0.25 + 0.75 * lit) + (c0 - c1) * 7.0 * broad + thin * (0.4 + 0.6 * lit), -0.9, 0.9);
    gJoint = clamp((j0 - j1) * 3.6 * fine, -0.4, 0.4);
    float fissure = (1.0 - smoothstep(0.0, 0.02, abs(j0 - 0.5))) * 0.3 * close * fine;
    gRockTone = mix(vec3(1.0), vec3(1.05, 0.87, 0.69), smoothstep(0.5, 0.68, c0 + 0.16 * (n2.g - 0.5)) * mix(0.55, 1.0, broad)) * (1.0 + 0.42 * (b0 - 0.5) * fine * (0.3 + 0.7 * lit) + 0.3 * (c0 - 0.5) * broad) * (0.8 + 0.4 * thinTone) * (1.0 - fissure);
    if (wall) {
      rock = vec2(along * 0.4, zt * 0.7);
      gWall = 1.0;
    }
  }`,
  /** Ce que la matière de three en fait. Et dans les sommets : le passage en douceur à la finesse suivante (voir `morphs`). */
  shade: (k: number) => (s: THREE.WebGLProgramParametersWithUniforms): void => {
    s.vertexShader = s.vertexShader
      .replace('void main() {', 'attribute vec4 aMorph;\nattribute vec4 aMorphN;\nvoid main() {')
      .replace('#include <beginnormal_vertex>', `float morphK = 0.0;
if (aMorphN.w < 0.75) {
  float away = distance(position, vec3(cameraPosition.x, -cameraPosition.z, cameraPosition.y));
  morphK = aMorphN.w < 0.4 ? smoothstep(${(k * MORPH[0][0]).toFixed(1)}, ${(k * MORPH[0][1]).toFixed(1)}, away) : smoothstep(${(k * MORPH[1][0]).toFixed(1)}, ${(k * MORPH[1][1]).toFixed(1)}, away);
}
vec3 objectNormal = mix(normal, aMorphN.xyz, morphK);`)
      .replace('#include <project_vertex>', `transformed += aMorph.xyz * ${MORPH_SCALE.toFixed(1)} * morphK;
vGround = transformed;
vUp = objectNormal;
vExtra.y += aMorph.w * morphK;
#include <project_vertex>`);
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', `// Ce qu'un mur clair renvoie au sol.
totalEmissiveRadiance += diffuseColor.rgb * gBounce * vec3(1.0, 0.93, 0.82);
if (gRock > 0.0) {
  vec3 rockUp = normalize(cross(vEx, vEy));
  vec3 rockSide = normalize(cross(rockUp, normal) + 1e-4);
  // Sur une paroi, le grain de la matière se penche dans son plan à elle.
  if (gWall > 0.0) normal = normalize(normal + 1.1 * (rockSide * gSlope.x + rockUp * gSlope.y));
  vec3 rockFlat = normal;
  normal = normalize(normal + gRock * (gBed * rockUp + gJoint * rockSide));
#if NUM_DIR_LIGHTS > 0
  // Une face à l'ombre y reste : ses bancs ne reprennent pas le soleil.
  vec3 rockSun = directionalLights[0].direction;
  normal = normalize(normal - rockSun * max(0.0, dot(normal, rockSun)) * smoothstep(0.12, -0.02, dot(rockFlat, rockSun)));
#endif
  diffuseColor.rgb *= mix(vec3(1.0), gRockTone, gRock);
}
#include <lights_fragment_begin>`);
  },
};

export interface LandStyle {
  /** La part des distances où l'on change de finesse. */
  near?: number;
  material: THREE.Material;
  flank: THREE.Material;
  breathe: () => Promise<void>;
}

export class LandLayer implements Layer, ShadowSource {
  readonly object = new THREE.Group();
  readonly tiles: { tile: LodTile; steps: readonly number[] }[] = [];
  private readonly casters: { mesh: THREE.Mesh; x: number; y: number; z: number; r: number }[] = [];
  private readonly casterMaterial = casterMaterial();
  private readonly spot: Spot = { u: 0, v: 0, w: 0 };
  readonly mask = new Mask();
  triangles = 0;
  /** De quoi accrocher des plantes aux parois : des rebords, là où la roche avance. */
  readonly perches: { x: number; y: number; z: number; seed: number }[] = [];
  /** Les tuiles qui longent une route (ruban, flancs), à réunir : par route et par tronçon. */
  private readonly pending = new Map<string, LodTile[]>();

  /** Une tuile qui longe une route, à réunir avec celles du même tronçon : un seul dessin. */
  along(road: number, part: number, tile: LodTile): void {
    const k = `${road},${part}`;
    const list = this.pending.get(k);
    if (list) list.push(tile);
    else this.pending.set(k, [tile]);
  }
  merge(steps: readonly number[]): void {
    for (const list of this.pending.values()) this.add(list.length > 1 ? mergeTiles(list) : list[0], steps);
    this.pending.clear();
  }

  /** Les quartiers : des tuiles voisines, et leur dernière finesse réunie en un seul dessin, pour quand elles sont toutes loin. */
  private readonly clusters: { mesh: THREE.Mesh; tiles: { tile: LodTile; steps: readonly number[] }[]; shown: boolean }[] = [];

  add(tile: LodTile, steps: readonly number[]): void {
    this.tiles.push({ tile, steps });
    this.object.add(tile.mesh);
    this.triangles += tile.triangles[0];
  }
  update(eye: THREE.Vector3): void {
    for (const { tile, steps } of this.tiles) tile.select(Math.max(0, tile.center.distanceTo(eye) - tile.radius * 0.75), steps);
    for (const c of this.clusters) {
      // Les tuiles sont toutes à leur dernière finesse : le quartier est exactement la même chose, en un dessin. Rien ne change à l'œil.
      let near = Infinity;
      for (const { tile, steps } of c.tiles) near = Math.min(near, tile.center.distanceTo(eye) - tile.radius * 0.75 - (steps[tile.triangles.length - 2] ?? 0));
      const shown = near > 0;
      if (shown === c.shown) continue;
      c.shown = shown;
      c.mesh.visible = shown;
      for (const { tile } of c.tiles) tile.mesh.visible = !shown;
    }
  }
  /**
   * Où est la terre dessinée à la verticale de ces points, finesse par finesse : `from[w]` dit à partir de quelle distance se montre `tops[w]`, jusqu'à
   * `reach` m (la première est la finesse entière). -1e9 : rien. Là où un flanc passe au-dessus du terrain enfoncé, c'est lui qui compte.
   * À appeler avant `gather`.
   */
  seats(points: readonly { x: number; y: number }[], reach: number): { from: number[]; tops: Float32Array[] } {
    const n = points.length, bin = 16;
    const nx = Math.ceil((BOX.x1 - BOX.x0) / bin), ny = Math.ceil((BOX.y1 - BOX.y0) / bin);
    const cellOf = (x: number, y: number): number => clamp(Math.floor((y - BOX.y0) / bin), 0, ny - 1) * nx + clamp(Math.floor((x - BOX.x0) / bin), 0, nx - 1);
    const start = new Int32Array(nx * ny + 1), order = new Int32Array(n);
    for (const p of points) start[cellOf(p.x, p.y) + 1]++;
    for (let c = 0; c < nx * ny; c++) start[c + 1] += start[c];
    const fill = start.slice();
    points.forEach((p, i) => (order[fill[cellOf(p.x, p.y)]++] = i));
    // Les passages de toutes les tuiles coupent la distance en intervalles ; dans chacun, chaque tuile a une finesse.
    const cuts = [...new Set(this.tiles.flatMap((t) => [...t.steps]))].filter((v) => v < reach).sort((a, b) => a - b);
    const bands = [0, ...cuts.map((v) => v + 1)];
    const tops = bands.map(() => new Float32Array(n).fill(-1e9));
    const hit: number[] = [], hitZ: number[] = [];
    for (const { tile, steps } of this.tiles) {
      const levels = levelsOf(tile);
      const c = tile.center, r = tile.radius;
      if (c.x + r < BOX.x0 || c.x - r > BOX.x1 || c.y + r < BOX.y0 || c.y - r > BOX.y1) continue;
      levels.forEach((g, l) => {
        const used = bands.map((d) => Math.min(levels.length - 1, steps.filter((v) => d > v).length) === l);
        if (!used.some((u) => u)) return;
        const P = g.getAttribute('position').array, idx = g.index!.array;
        hit.length = hitZ.length = 0;
        for (let k = 0; k < idx.length; k += 3) {
          const a = 3 * idx[k], b = 3 * idx[k + 1], e = 3 * idx[k + 2];
          const x0 = Math.min(P[a], P[b], P[e]), x1 = Math.max(P[a], P[b], P[e]), y0 = Math.min(P[a + 1], P[b + 1], P[e + 1]), y1 = Math.max(P[a + 1], P[b + 1], P[e + 1]);
          const i0 = Math.max(0, Math.floor((x0 - BOX.x0) / bin)), i1 = Math.min(nx - 1, Math.floor((x1 - BOX.x0) / bin)), j0 = Math.max(0, Math.floor((y0 - BOX.y0) / bin)), j1 = Math.min(ny - 1, Math.floor((y1 - BOX.y0) / bin));
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (let q = start[j * nx + i]; q < start[j * nx + i + 1]; q++) {
            const o = order[q], x = points[o].x, y = points[o].y;
            if (x < x0 || x > x1 || y < y0 || y > y1) continue;
            const d = (P[b + 1] - P[e + 1]) * (P[a] - P[e]) + (P[e] - P[b]) * (P[a + 1] - P[e + 1]);
            if (d < 1e-9 && d > -1e-9) continue;
            const u = ((P[b + 1] - P[e + 1]) * (x - P[e]) + (P[e] - P[b]) * (y - P[e + 1])) / d, v = ((P[e + 1] - P[a + 1]) * (x - P[e]) + (P[a] - P[e]) * (y - P[e + 1])) / d;
            if (u < -1e-5 || v < -1e-5 || u + v > 1.00001) continue;
            hit.push(o);
            hitZ.push(u * P[a + 2] + v * P[b + 2] + (1 - u - v) * P[e + 2]);
          }
        }
        used.forEach((u, w) => {
          if (u) for (let k = 0; k < hit.length; k++) if (hitZ[k] > tops[w][hit[k]]) tops[w][hit[k]] = hitZ[k];
        });
      });
    }
    return { from: bands, tops };
  }

  /** Range les tuiles par quartiers de `size` m. */
  gather(size: number): void {
    const groups = new Map<string, { tile: LodTile; steps: readonly number[] }[]>();
    for (const t of this.tiles) {
      const k = `${(t.tile.mesh.material as THREE.Material).id},${Math.floor(t.tile.center.x / size)},${Math.floor(t.tile.center.y / size)}`;
      const list = groups.get(k);
      if (list) list.push(t);
      else groups.set(k, [t]);
    }
    for (const tiles of groups.values()) {
      // Une tuile qui garde ses mailles fines (la bouche d'un tunnel) ne passe pas par là.
      const light = tiles.filter((t) => t.tile.triangles.length > 1 || t.tile.triangles[0] < 400);
      if (light.length < 2) continue;
      const mesh = new THREE.Mesh(compact(light.map((t) => t.tile)), light[0].tile.mesh.material);
      mesh.matrixAutoUpdate = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 5;
      mesh.visible = false;
      mesh.name = 'quartier';
      this.object.add(mesh);
      this.clusters.push({ mesh, tiles: light, shown: false });
    }
  }
  cast(attributes: Record<string, THREE.BufferAttribute>, index: number[], tile: LodTile): void {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', attributes.position);
    g.setIndex(new THREE.BufferAttribute(attributes.position.count > 65535 ? Uint32Array.from(index) : Uint16Array.from(index), 1));
    g.boundingSphere = new THREE.Sphere(tile.center, tile.radius);
    const mesh = new THREE.Mesh(g, this.casterMaterial);
    mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
    mesh.matrixWorld.makeRotationX(-Math.PI / 2);
    mesh.name = 'ombre_falaise';
    mesh.userData.weight = index.length / 3;
    this.casters.push({ mesh, x: tile.center.x, y: tile.center.y, z: tile.center.z, r: tile.radius });
  }
  collect(_k: number, size: CascadeSize, box: Readonly<Spot>, axes: LightAxes, out: THREE.Mesh[]): void {
    for (const c of this.casters) {
      toLight(axes, c.x, c.y, c.z, this.spot);
      if (touches(size, box, this.spot.u, this.spot.v, c.r)) out.push(c.mesh);
    }
  }
  dispose(): void {
    for (const { tile } of this.tiles) tile.dispose();
    for (const c of this.clusters) c.mesh.geometry.dispose();
    for (const c of this.casters) c.mesh.geometry.dispose();
    this.casterMaterial.dispose();
  }
}

/** Ce que devient chaque sommet à la finesse suivante : par finesse, son déplacement et son ombre, sa normale. `null` : un sommet qui ne bouge pas. */
type Morph = { move: Int16Array; normal: Int8Array };
const morphOf = new WeakMap<LodTile, Morph[]>();

/**
 * Les cibles d'une tuile en grille. `rows` × `cols` sommets, la finesse l au pas 2^l ; `diagonal(r, c, pas)` : la maille est coupée de son premier à son
 * dernier coin (sinon de l'autre côté). `extra` : des sommets de plus, chacun recopiant celui d'indice donné.
 */
function morphs(attributes: Record<string, THREE.BufferAttribute>, rows: number, cols: number, levels: number, diagonal: (r: number, c: number, step: number) => boolean, extra: readonly number[] = []): Morph[] {
  const P = attributes.position.array, N = attributes.normal.array, E = attributes.aExtra.array, count = attributes.position.count;
  const out: Morph[] = [];
  const t = new Float64Array(7);
  const add = (o: number, w: number): void => {
    for (let k = 0; k < 3; k++) {
      t[k] += w * P[3 * o + k];
      t[3 + k] += w * N[4 * o + k];
    }
    t[6] += w * E[4 * o + 1];
  };
  for (let l = 0; l + 1 < levels && l < 2; l++) {
    const J = 1 << l, K = 2 * J;
    const move = new Int16Array(4 * count), normal = new Int8Array(4 * count);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const o = r * cols + c;
      const tag = l === 0 ? 32 : 64;
      if ((r % J && r !== rows - 1) || c % J) {
        normal[4 * o + 3] = 127;
        continue;
      }
      const r0 = Math.min(r - (r % K), rows - 1), r1 = Math.min(rows - 1, r0 + K), c0 = c - (c % K), c1 = Math.min(cols - 1, c0 + K);
      const u = r1 > r0 ? (r - r0) / (r1 - r0) : 0, v = c1 > c0 ? (c - c0) / (c1 - c0) : 0;
      const a = r0 * cols + c0, b = r0 * cols + c1, p = r1 * cols + c0, q = r1 * cols + c1;
      t.fill(0);
      if (diagonal(r0, c0, K)) {
        // a–q
        if (u >= v) { add(a, 1 - u); add(p, u - v); add(q, v); } else { add(a, 1 - v); add(b, v - u); add(q, u); }
      } else if (u + v <= 1) { add(a, 1 - u - v); add(p, u); add(b, v); } else { add(q, u + v - 1); add(b, 1 - u); add(p, 1 - v); }
      for (let k = 0; k < 3; k++) {
        move[4 * o + k] = Math.round((32767 * clamp(t[k] - P[3 * o + k], -MORPH_SCALE, MORPH_SCALE)) / MORPH_SCALE);
        normal[4 * o + k] = Math.round((127 * t[3 + k]) / 32767);
      }
      move[4 * o + 3] = Math.round((32767 * clamp(t[6] - E[4 * o + 1], -255, 255)) / 255);
      normal[4 * o + 3] = tag;
    }
    extra.forEach((from, i) => {
      const o = rows * cols + i;
      move.copyWithin(4 * o, 4 * from, 4 * from + 4);
      normal.copyWithin(4 * o, 4 * from, 4 * from + 4);
    });
    out.push({ move, normal });
  }
  return out;
}

/** Donne ses cibles à une tuile. */
function morphing(tile: LodTile, m: Morph[]): LodTile {
  morphOf.set(tile, m);
  const levels = levelsOf(tile);
  m.forEach((t, l) => {
    levels[l].setAttribute('aMorph', new THREE.BufferAttribute(t.move, 4, true));
    levels[l].setAttribute('aMorphN', new THREE.BufferAttribute(t.normal, 4, true));
  });
  return tile;
}
const levelsOf = (t: LodTile): THREE.BufferGeometry[] => (t as unknown as { levels: THREE.BufferGeometry[] }).levels;

/** La dernière finesse de plusieurs tuiles, avec les seuls sommets qu'elle lit. */
function compact(tiles: readonly LodTile[]): THREE.BufferGeometry {
  const last = tiles.map((t) => {
    const l = levelsOf(t);
    return l[l.length - 1];
  });
  const maps = last.map((g) => {
    const used = new Int32Array(g.getAttribute('position').count).fill(-1);
    const a = g.index!.array;
    let n = 0;
    const order: number[] = [];
    for (let k = 0; k < a.length; k++) if (used[a[k]] < 0) {
      used[a[k]] = n++;
      order.push(a[k]);
    }
    return { used, order };
  });
  const total = maps.reduce((sum, m) => sum + m.order.length, 0);
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(last[0].attributes)) {
    const first = last[0].getAttribute(name) as THREE.BufferAttribute, w = first.itemSize;
    const array = new (first.array.constructor as new (n: number) => THREE.TypedArray)(total * w);
    let at = 0;
    last.forEach((g, i) => {
      const src = (g.getAttribute(name) as THREE.BufferAttribute).array;
      for (const v of maps[i].order) for (let k = 0; k < w; k++) array[at++] = src[v * w + k];
    });
    out.setAttribute(name, new THREE.BufferAttribute(array, w, first.normalized));
  }
  const idx: number[] = [];
  let base = 0;
  last.forEach((g, i) => {
    const a = g.index!.array;
    for (let k = 0; k < a.length; k++) idx.push(maps[i].used[a[k]] + base);
    base += maps[i].order.length;
  });
  out.setIndex(new THREE.BufferAttribute(total > 65535 ? Uint32Array.from(idx) : Uint16Array.from(idx), 1));
  out.computeBoundingSphere();
  return out;
}

/** Plusieurs tuiles de même matière en une seule, finesse par finesse. */
function mergeTiles(list: readonly LodTile[]): LodTile {
  const parts = list.map(levelsOf);
  const levels = Math.max(...parts.map((p) => p.length));
  const attributes: Record<string, THREE.BufferAttribute> = {};
  const counts = parts.map((p) => p[0].getAttribute('position').count), total = counts.reduce((a, b) => a + b, 0);
  for (const name of Object.keys(parts[0][0].attributes)) {
    if (name === 'aMorph' || name === 'aMorphN') continue;
    const first = parts[0][0].getAttribute(name) as THREE.BufferAttribute;
    const array = new (first.array.constructor as new (n: number) => THREE.TypedArray)(total * first.itemSize);
    let at = 0;
    for (const p of parts) {
      const a = p[0].getAttribute(name) as THREE.BufferAttribute;
      array.set(a.array, at);
      at += a.array.length;
    }
    attributes[name] = new THREE.BufferAttribute(array, first.itemSize, first.normalized);
  }
  const indices: number[][] = [];
  for (let l = 0; l < levels; l++) {
    const idx: number[] = [];
    let base = 0;
    parts.forEach((p, i) => {
      const a = p[Math.min(l, p.length - 1)].index!.array;
      for (let k = 0; k < a.length; k++) idx.push(a[k] + base);
      base += counts[i];
    });
    indices.push(idx);
  }
  const merged = new LodTile(attributes, indices, list[0].mesh.material as THREE.Material);
  const own = list.map((t) => morphOf.get(t));
  const most = Math.max(...own.map((m) => m?.length ?? 0));
  return morphing(merged, Array.from({ length: most }, (_, l) => {
    const move = new Int16Array(4 * total), normal = new Int8Array(4 * total).fill(127);
    let at = 0;
    own.forEach((m, i) => {
      if (m?.[l]) {
        move.set(m[l].move, at);
        normal.set(m[l].normal, at);
      }
      at += 4 * counts[i];
    });
    return { move, normal };
  }));
}

const sample: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 };

/** Les flancs, puis les tuiles, d'abord les plus proches de la route. */
export async function buildLand(map: CornicheMap, style: LandStyle): Promise<LandLayer> {
  const layer = new LandLayer();
  const { mask } = layer;
  const roads = [map.main, map.cape];
  const flanks: Flank[] = [];
  for (const k of [0, 1] as const) for (const side of [1, -1] as const) for (const [s0, s1] of openSpans(map, k, side)) {
    const n = Math.max(1, Math.ceil((s1 - s0) / STEP));
    const s = Float64Array.from({ length: n + 1 }, (_, i) => s0 + ((s1 - s0) * i) / n);
    flanks.push({ road: roads[k], side, s, reach: reaches(map, k, side, s) });
  }
  await style.breathe();
  // Ce que couvrent flancs et routes, au pas du terrain.
  for (const f of flanks) {
    const last = f.s.length - 1;
    for (let i = 0; i <= last; i++) {
      const h = f.road.heading(f.s[i]), [x, y] = f.road.point(f.s[i]);
      const nx = -Math.sin(h) * f.side, ny = Math.cos(h) * f.side;
      // Aux bouts ouverts d'une route, on laisse venir le terrain.
      const end = Math.min(f.s[i] - f.s[0], f.s[last] - f.s[i]) - 1 + 8 * +(f.road === map.main && Math.min(Math.abs(f.s[i] - WORKS.tunnel[0]), Math.abs(f.s[i] - WORKS.tunnel[1])) < 30);
      for (let a = 0; a <= f.reach[i] + 4; a += 2) {
        const q = mask.node(x + nx * a, y + ny * a);
        if (q < 0) continue;
        const v = Math.min(f.reach[i] - a, end);
        if (v > mask.inside[q]) mask.inside[q] = v;
      }
    }
  }
  // Sous les rubans, partout à l'air libre : le terrain s'enfonce.
  roads.forEach((r, k) => {
    for (let s = 0; s <= r.length; s += 1.5) {
      if (map.free[k].some(([a, b]) => s > a - 1 && s < b + 1)) continue;
      const h = r.heading(s), [x, y] = r.point(s);
      for (const side of [1, -1] as const) {
        const reach = r.widths(s, side).platform + 0.5;
        for (let a = 0; a <= reach; a += 1.5) {
          const q = mask.node(x - Math.sin(h) * side * a, y + Math.cos(h) * side * a);
          const v = Math.min(reach - a, k === 0 ? 99 : 3 + Math.min(s, r.length - s));
          if (q >= 0 && v > mask.inside[q]) mask.inside[q] = v;
        }
      }
    }
  });
  map.free[0].forEach(([a, b]) => {
    const tunnel = isTunnel(a, b);
    for (let s = a - 12; s <= b + 12; s += 1.5) {
      const [x, y] = map.main.point(s), h = map.main.heading(s);
      const within = s >= a && s <= b;
      for (let d = -13; d <= 13; d += 1.5) {
        const q = mask.node(x - Math.sin(h) * d, y + Math.cos(h) * d);
        if (q < 0) continue;
        if (within) mask.kind[q] = tunnel ? 1 : 2;
        else if (tunnel && mask.kind[q] === 0 && Math.abs(d) < 9.5) mask.kind[q] = 3;
      }
    }
  });
  flanks.forEach((f) => flankTiles(map, f, f.road === map.main ? 0 : 1, layer, style.flank));
  await style.breathe();
  await terrain(map, layer, style);
  return layer;
}

const weights = new Float32Array(8);
const UP = [0, 0, 1];

function flankTiles(map: CornicheMap, f: Flank, road0: 0 | 1, layer: LandLayer, material: THREE.Material): void {
  const { road, side, s, reach } = f;
  const { natural, terrain } = map.relief;
  const ground = map.groundModel;
  const count = Math.max(1, Math.round((s.length - 1) / SPAN));
  const FINE = 0.8;
  // Près de l'autre route, c'est le terrain taillé par les deux qui compte ; sur elle, rien.
  const other = road0 === 0 ? map.cape : map.main;
  const near2: number[] = [];
  const from = road0 === 0 ? 0 : map.leave - 60, to = road0 === 0 ? other.length : map.join + 60;
  for (let u = from; u < to; u += 3) {
    const q = other.point(u), z = other.widths(u, 1).platform;
    near2.push(q[0], q[1], z);
  }
  const toOther = (x: number, y: number): number => {
    let best = 1e9;
    for (let k = 0; k < near2.length; k += 3) {
      const dx = near2[k] - x, dy = near2[k + 1] - y;
      if (dx > 60 || dx < -60 || dy > 60 || dy < -60) continue;
      best = Math.min(best, Math.sqrt(dx * dx + dy * dy) - near2[k + 2]);
    }
    return best;
  };
  const junction = (u: number): boolean => (road0 === 0 ? (u > map.leave - 30 && u < map.leave + 380) || (u > map.join - 380 && u < map.join + 30) : u < 420 || u > road.length - 420);
  const pa = new Float64Array(256), pz = new Float64Array(256), pl = new Float64Array(256);
  for (let t = 0; t < count; t++) {
    const i0 = Math.round(((s.length - 1) * t) / count), i1 = Math.round(((s.length - 1) * (t + 1)) / count);
    // Une rangée de plus à chaque bout, pour les normales.
    const rows = i1 - i0 + 3;
    const X = new Float64Array(rows * COLUMNS), Y = new Float64Array(rows * COLUMNS), Z = new Float64Array(rows * COLUMNS), A = new Float64Array(rows * COLUMNS);
    const steep = new Float32Array(rows * COLUMNS), shade = new Float32Array(rows * COLUMNS), gone = new Uint8Array(rows * COLUMNS);
    for (let r = 0; r < rows; r++) {
      const i = clamp(i0 + r - 1, 0, s.length - 1);
      const [x0, y0] = road.point(s[i]), h = road.heading(s[i]);
      const nx = -Math.sin(h) * side, ny = Math.cos(h) * side;
      const w = road.widths(s[i], side);
      const a0 = w.platform + 0.35, R0 = reach[i], both = junction(s[i]);
      const foot = ground.height(x0 + nx * a0, y0 + ny * a0);
      // Le profil : au plus près de la route, la paroi taillée ou le remblai ; plus loin, le terrain.
      let n = 0, len = 0;
      const cutAt = w.platform + 0.85;
      const px = x0 + nx * cutAt, py = y0 + ny * cutAt;
      const cut = 2.4 + 1.7 * smooth(-0.3, 0.4, noise2(px / 120, py / 120, 351)), fill = 2.0 + 1.4 * smooth(-0.3, 0.4, noise2(px / 140, py / 140, 352));
      for (let a = a0; n < 255; a += a < a0 + 14 ? FINE : 2 * FINE) {
        const at = Math.min(a, R0);
        const x = x0 + nx * at, y = y0 + ny * at;
        const e = Math.max(0, at - cutAt);
        const zn = natural.height(x, y);
        const hi = foot + cut * e, lo = foot - fill * e;
        let z = zn > hi ? hi : zn < lo ? lo : zn;
        // Le raccord : à la plateforme, puis au terrain.
        z = mix(foot, z, smooth(a0, cutAt + 0.5, at));
        // Là où la pente laisse rouler, c'est le sol lui-même : seule une paroi s'en écarte.
        terrain.at(x, y);
        const zt = terrain.f[0], soft = smooth(1.05, 0.62, Math.sqrt(terrain.f[1] * terrain.f[1] + terrain.f[2] * terrain.f[2]));
        if (soft > 0) z = mix(z, at < w.platform + 5.5 ? ground.height(x, y) : zt, soft);
        if (at > R0 - 16) z = mix(z, zt, smooth(R0 - 16, R0 - 3, at));
        if (both) z = mix(ground.height(x, y) - 0.03, z, smooth(16, 44, toOther(x, y)));
        pa[n] = at;
        pz[n] = z;
        len += n ? Math.hypot(at - pa[n - 1], z - pz[n - 1]) : 0;
        pl[n++] = len;
        if (at >= R0) break;
      }
      let q = 0;
      for (let c = 0; c < COLUMNS; c++) {
        const L = len * Math.pow(c / (COLUMNS - 1), 1.45);
        while (q < n - 2 && pl[q + 1] < L) q++;
        const t2 = pl[q + 1] > pl[q] ? clamp((L - pl[q]) / (pl[q + 1] - pl[q]), 0, 1) : 0;
        const a = mix(pa[q], pa[q + 1], t2), o = r * COLUMNS + c;
        X[o] = x0 + nx * a;
        Y[o] = y0 + ny * a;
        if (both && toOther(X[o], Y[o]) < 0.6) gone[o] = 1;
        Z[o] = mix(pz[q], pz[q + 1], t2);
        A[o] = a;
        const run = Math.max(0.05, pa[Math.min(n - 1, q + 2)] - pa[Math.max(0, q - 1)]);
        steep[o] = Math.abs(pz[Math.min(n - 1, q + 2)] - pz[Math.max(0, q - 1)]) / run;
      }
    }
    // La roche avance et recule le long de la normale ; rien aux deux bords du flanc.
    for (let r = 0; r < rows; r++) {
      const i = clamp(i0 + r - 1, 0, s.length - 1);
      const ends = Math.min(1, Math.min(i, s.length - 1 - i) / 3);
      for (let c = 0; c < COLUMNS; c++) {
        const o = r * COLUMNS + c;
        shade[o] = 1;
        const k = smooth(0.55, 1.15, steep[o]);
        if (k < 0.02) continue;
        const c0 = r * COLUMNS + Math.max(0, c - 1), c1 = r * COLUMNS + Math.min(COLUMNS - 1, c + 1);
        // La normale du profil, dans le plan de la coupe.
        const da = A[c1] - A[c0], dz = Z[c1] - Z[c0], l = Math.hypot(da, dz) || 1;
        const na = -dz / l, nz = da / l;
        const [d, light] = strata(X[o], Y[o], Z[o]);
        const gully = 1.1 * noise2(s[i] / 9.5, Z[o] / 30, 511) + 1.6 * noise2(s[i] / 27, Z[o] / 60, 512);
        const edge = smooth(0, 3.5, A[o] - A[r * COLUMNS]) * smooth(reach[i] - 1, reach[i] - 9, A[o]) * ends;
        // Jamais vers la route : près d'elle, la roche ne fait que reculer.
        const near = smooth(6, 1.5, A[o] - A[r * COLUMNS] + 0.3 * (Z[o] - Z[r * COLUMNS]));
        let push = k * edge * (d + gully * 0.8);
        if (push > 0) push *= 1 - 0.75 * near;
        const h = road.heading(s[i]);
        X[o] += -Math.sin(h) * side * na * push;
        Y[o] += Math.cos(h) * side * na * push;
        Z[o] += nz * push * 0.6;
        shade[o] = mix(1, 0.5 + 0.62 * light, k);
        if (push > 0.35 && c > 3 && hash2(Math.round(X[o] * 10), Math.round(Y[o] * 10), 521) < 0.075 && Z[o] > 4) layer.perches.push({ x: X[o], y: Y[o], z: Z[o], seed: hash2(Math.round(X[o] * 10), Math.round(Z[o] * 10), 522) });
      }
    }
    const soup = new GroundSoup();
    const n3 = [0, 0, 0];
    for (let r = 1; r < rows - 1; r++) for (let c = 0; c < COLUMNS; c++) {
      const o = r * COLUMNS + c;
      const a = o - COLUMNS, b = o + COLUMNS, l = r * COLUMNS + Math.max(0, c - 1), m = r * COLUMNS + Math.min(COLUMNS - 1, c + 1);
      const ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a], vx = X[m] - X[l], vy = Y[m] - Y[l], vz = Z[m] - Z[l];
      n3[0] = side * (uy * vz - uz * vy);
      n3[1] = side * (uz * vx - ux * vz);
      n3[2] = side * (ux * vy - uy * vx);
      const len = Math.hypot(n3[0], n3[1], n3[2]) || 1;
      for (let k = 0; k < 3; k++) n3[k] /= len;
      if (n3[2] < 0.02) n3[2] = 0.02;
      const slope = Math.min(6, Math.hypot(n3[0], n3[1]) / Math.max(0.05, n3[2]));
      cover(X[o], Y[o], Z[o], slope, weights);
      // Des éboulis et de la poussière au pied, contre la plateforme.
      const near = smooth(1.7, 0.3, A[o] - A[r * COLUMNS] + 1.1 * Math.max(0, Z[o] - Z[r * COLUMNS]) + 0.7 * noise2(X[o] / 4, Y[o] / 4, 83));
      if (near > 0) {
        for (let k = 0; k < 8; k++) weights[k] *= 1 - near;
        weights[S] += 0.55 * near;
        weights[D] += 0.45 * near;
      }
      const wet = 0.42 * smooth(0.9, -0.3, Z[o]);
      soup.vertex(X[o], Y[o], Z[o], n3, weights, s[clamp(i0 + r - 1, 0, s.length - 1)] + 1, 0, 60, 0, 0, shade[o] * (1 - wet) * (0.9 + 0.1 * smooth(0, 2, A[o] - A[r * COLUMNS])));
    }
    const R = rows - 2;
    // Au bout d'un flanc (un pont, un tunnel), une jupe : ce qu'on verrait entre lui et le terrain.
    const hems: { row: number; first: number }[] = [];
    const extra: number[] = [];
    for (const row of [...(i0 === 0 ? [0] : []), ...(i1 === s.length - 1 ? [R - 1] : [])]) {
      hems.push({ row, first: R * COLUMNS + extra.length });
      for (let c = 0; c < COLUMNS; c++) extra.push(soup.lower(row * COLUMNS + c, 9) && row * COLUMNS + c);
    }
    const indices: number[][] = [];
    for (const jump of [1, 2, 4]) {
      const idx: number[] = [];
      for (const { row, first } of hems) for (let c = 0; c + jump < COLUMNS; c += jump) {
        const a = row * COLUMNS + c, b = a + jump, p = first + c, q = p + jump;
        idx.push(a, p, b, b, p, q, a, b, p, b, q, p);
      }
      for (let r = 0; r + 1 < R; r += jump) {
        const e = Math.min(R - 1, r + jump);
        for (let c = 0; c + jump < COLUMNS; c += jump) {
          const a = r * COLUMNS + c, b = a + jump, p = e * COLUMNS + c, q = p + jump;
          if (gone[a + COLUMNS] + gone[b + COLUMNS] + gone[p + COLUMNS] + gone[q + COLUMNS] > 0) continue;
          // Sous l'eau, rien à voir.
          if (Z[a + COLUMNS] < -2.2 && Z[b + COLUMNS] < -2.2 && Z[p + COLUMNS] < -2.2 && Z[q + COLUMNS] < -2.2) continue;
          if (side > 0) idx.push(a, p, b, b, p, q);
          else idx.push(a, b, p, b, q, p);
        }
      }
      indices.push(idx);
    }
    if (!indices[0].length) continue;
    const attributes = soup.attributes();
    const tile = morphing(new LodTile(attributes, indices, material), morphs(attributes, R, COLUMNS, 3, () => false, extra));
    layer.along(road0, partOf(road, 0.5 * (s[i0] + s[i1])), tile);
    layer.cast(attributes, indices[1], tile);
  }
}

/** Les tuiles : au pas de 4 m près des routes, de 16 m ailleurs. */
async function terrain(map: CornicheMap, layer: LandLayer, style: LandStyle): Promise<void> {
  const { mask } = layer;
  const ground = map.groundModel, land = map.relief.terrain;
  const size = CELL * TILE;
  const tx = Math.ceil((BOX.x1 - BOX.x0) / size), ty = Math.ceil((BOX.y1 - BOX.y0) / size);
  const fine = new Uint8Array(tx * ty);
  for (const r of [map.main, map.cape]) for (let s = 0; s < r.length; s += 30) {
    const [x, y] = r.point(s);
    for (let j = 0; j < ty; j++) for (let i = 0; i < tx; i++) {
      const dx = Math.max(0, BOX.x0 + i * size - x, x - BOX.x0 - (i + 1) * size), dy = Math.max(0, BOX.y0 + j * size - y, y - BOX.y0 - (j + 1) * size);
      if (dx * dx + dy * dy < 120 * 120) fine[j * tx + i] = 1;
    }
  }
  const make = (x0: number, y0: number, cell: number, cells: number, hidden: (x: number, y: number) => boolean, steps: readonly number[], levels: number, skirt: number): void => {
    const row = cells + 1;
    const soup = new GroundSoup();
    const under = new Float32Array(row * row), zs = new Float32Array(row * row);
    let low = 1e9, high = -1e9, mouth = false;
    for (let b = 0; b < row; b++) for (let a = 0; a < row; a++) {
      const x = x0 + a * cell, y = y0 + b * cell, o = b * row + a;
      const q = mask.node(x, y);
      const k = q < 0 ? 0 : mask.kind[q];
      const inside = q < 0 ? -99 : mask.inside[q];
      let nx: number, ny: number, nz: number, z: number;
      const deep = inside < -2 ? land.height(x, y) : 0;
      if (deep < -4) {
        // Le fond : il ne se voit pas.
        under[o] = inside;
        zs[o] = deep;
        low = Math.min(low, deep);
        high = Math.max(high, deep);
        weights.fill(0);
        weights[R] = 1;
        soup.vertex(x, y, deep, UP, weights, 0, 0, 60, 0);
        continue;
      }
      if (k === 1 || k === 2 || inside < -2) {
        land.at(x, y);
        z = land.f[0];
        const l = 1 / Math.sqrt(1 + land.f[1] * land.f[1] + land.f[2] * land.f[2]);
        nx = -land.f[1] * l;
        ny = -land.f[2] * l;
        nz = l;
      } else {
        ground.sample(x, y, sample);
        z = sample.height;
        [nx, ny, nz] = sample.normal;
      }
      const slope = Math.sqrt(Math.max(0, 1 - nz * nz)) / nz;
      const sink = (inside > 0.8 ? 0.05 : 0) + (0.9 + 1.8 * Math.min(2.5, slope)) * smooth(0.35 * CELL, 1.5 * CELL, inside);
      under[o] = inside;
      zs[o] = z;
      if (k === 3) mouth = true;
      low = Math.min(low, z);
      high = Math.max(high, z);
      cover(x, y, z, slope, weights);
      soup.vertex(x, y, z - sink, [nx, ny, nz], weights, 0, 0, 60, 0, 0, tone(x, y, z, slope, cell === CELL ? 0.55 : 0.25), cell === CELL ? smooth(-0.6 * cell, 0.3 * cell, inside) : 0);
    }
    if (high < -1.5) return;
    const edge: number[] = [];
    for (let a = 0; a < cells; a++) edge.push(a);
    for (let b = 0; b < cells; b++) edge.push(b * row + cells);
    for (let a = cells; a > 0; a--) edge.push(cells * row + a);
    for (let b = cells; b > 0; b--) edge.push(b * row);
    const skirts = edge.map((v) => soup.lower(v, skirt));
    // Au bord d'un trou (là où passe le pas fin), les grandes mailles ont aussi leur jupe : sans elle, on voit le ciel entre deux finesses.
    const hang = new Map<number, number>();
    const hung = (v: number): number => {
      let o = hang.get(v);
      if (o === undefined) hang.set(v, (o = soup.lower(v, skirt)));
      return o;
    };
    const indices: number[][] = [];
    // Une tuile qui a la bouche d'un tunnel garde ses mailles fines : plus larges, elles la boucheraient.
    for (let l = 0, jump = 1; l < (mouth ? 1 : levels); l++, jump *= 2) {
      const idx: number[] = [];
      const tri = (a: number, b: number, c: number): void => {
        if (zs[a] < -2 && zs[b] < -2 && zs[c] < -2) return;
        idx.push(a, b, c);
      };
      for (let b = 0; b < cells; b += jump) for (let a = 0; a < cells; a += jump) {
        const v00 = b * row + a, v10 = v00 + jump, v01 = v00 + jump * row, v11 = v01 + jump;
        if (Math.min(under[v00], under[v10], under[v01], under[v11]) > 1.7 * CELL) continue;
        if (hidden(x0 + (a + 0.5 * jump) * cell, y0 + (b + 0.5 * jump) * cell)) continue;
        if (((a + b) / jump) % 2 === 0) {
          tri(v00, v10, v11);
          tri(v00, v11, v01);
        } else {
          tri(v00, v10, v01);
          tri(v10, v11, v01);
        }
        if (cell === CELL) continue;
        const gap = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < cells && j < cells && hidden(x0 + (i + 0.5 * jump) * cell, y0 + (j + 0.5 * jump) * cell);
        for (const [i, j, p, q] of [[a, b - jump, v00, v10], [a + jump, b, v10, v11], [a, b + jump, v11, v01], [a - jump, b, v01, v00]] as const) if (gap(i, j) && !(zs[p] < -2 && zs[q] < -2)) idx.push(p, hung(p), q, q, hung(p), hung(q));
      }
      for (let k = 0; k < edge.length; k += jump) {
        const a = edge[k], b = edge[(k + jump) % edge.length];
        if (Math.min(under[a], under[b]) > 1.7 * CELL || (zs[a] < -2 && zs[b] < -2)) continue;
        idx.push(a, skirts[k], b, b, skirts[k], skirts[(k + jump) % edge.length]);
      }
      indices.push(idx);
    }
    if (!indices[0].length) return;
    const attributes = soup.attributes();
    layer.add(morphing(new LodTile(attributes, indices, style.material), morphs(attributes, row, row, cell === CELL ? indices.length : 1, (b, a, jump) => ((a + b) / jump) % 2 === 0, edge)), steps);
  };
  let done = 0;
  for (let j = 0; j < ty; j++) for (let i = 0; i < tx; i++) {
    if (!fine[j * tx + i]) continue;
    make(BOX.x0 + i * size, BOX.y0 + j * size, CELL, TILE, () => false, stepsAt(style.near ?? 1), 4, 8);
    if (++done % 12 === 0) await style.breathe();
  }
  // Le reste de la carte, par carrés d'un kilomètre ; troués là où le pas fin est passé.
  const wide = 16, n = 64, big = wide * n;
  const isFine = (x: number, y: number): boolean => {
    const i = Math.floor((x - BOX.x0) / size), j = Math.floor((y - BOX.y0) / size);
    return i >= 0 && j >= 0 && i < tx && j < ty && fine[j * tx + i] === 1;
  };
  for (let y = BOX.y0; y < BOX.y1; y += big) for (let x = BOX.x0; x < BOX.x1; x += big) {
    make(x, y, wide, n, isFine, [1500], 2, 36);
    await style.breathe();
  }
}

/** Au-dessus d'une tête de tunnel : le rocher, du haut du mur jusqu'à la colline. */
export function brow(map: CornicheMap, s0: number, dir: 1 | -1, high: number, material: THREE.Material): LodTile {
  const soup = new GroundSoup();
  const nx = 13, nd = 31, half = 25;
  const X = new Float64Array(nx * nd), Y = new Float64Array(nx * nd), Z = new Float64Array(nx * nd);
  const road = map.main.point(s0)[2];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nd; j++) {
    const u = -0.2 + i * 1.6, d = -half + (2 * half * j) / (nd - 1), o = i * nd + j;
    const [x, y] = map.main.point(s0 + dir * u, d);
    const t = map.relief.terrain.height(x, y);
    const [lean] = strata(x, y, road + high + 2 * u);
    X[o] = x;
    Y[o] = y;
    Z[o] = Math.min(t - 0.3, road + high - 0.2 + u * (2.1 + 0.5 * lean) + 0.4 * Math.max(0, Math.abs(d) - 13));
  }
  const n = [0, 0, 0];
  for (let i = 0; i < nx; i++) for (let j = 0; j < nd; j++) {
    const o = i * nd + j, a = Math.max(0, i - 1) * nd + j, b = Math.min(nx - 1, i + 1) * nd + j, c = i * nd + Math.max(0, j - 1), e = i * nd + Math.min(nd - 1, j + 1);
    const ux = X[b] - X[a], uy = Y[b] - Y[a], uz = Z[b] - Z[a], vx = X[e] - X[c], vy = Y[e] - Y[c], vz = Z[e] - Z[c];
    n[0] = dir * (uy * vz - uz * vy);
    n[1] = dir * (uz * vx - ux * vz);
    n[2] = dir * (ux * vy - uy * vx);
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    for (let k = 0; k < 3; k++) n[k] /= l;
    const slope = Math.hypot(n[0], n[1]) / Math.max(0.05, n[2]);
    cover(X[o], Y[o], Z[o], slope, weights);
    soup.vertex(X[o], Y[o], Z[o], n, weights, 0, 0, 60, 0, 0, tone(X[o], Y[o], Z[o], slope));
  }
  const idx: number[] = [];
  for (let i = 0; i + 1 < nx; i++) for (let j = 0; j + 1 < nd; j++) {
    const a = i * nd + j, b = a + 1, c = a + nd, d = c + 1;
    if (dir > 0) idx.push(a, c, b, b, c, d);
    else idx.push(a, b, c, b, d, c);
  }
  return new LodTile(soup.attributes(), [idx], material);
}

/** L'arrière-pays : un anneau qui part du bord de la carte, la côte qui se prolonge, des montagnes ; la mer le couvre ailleurs. */
export function backCountry(map: CornicheMap, material: THREE.Material): THREE.Mesh {
  const coast = map.shore;
  const line: (readonly [number, number])[] = [coast[0], coast[1], coast[2], ...coast.filter((_, i) => i % 6 === 3), ...coast.slice(-5)];
  const inlandAt = (x: number, y: number): number => {
    let best = 1e18, inland = 0, lean = 0;
    for (let k = 0; k + 1 < line.length; k++) {
      const [ax, ay] = line[k], ex = line[k + 1][0] - ax, ey = line[k + 1][1] - ay;
      const t = clamp(((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey), 0, 1);
      const dx = x - ax - t * ex, dy = y - ay - t * ey, d = dx * dx + dy * dy;
      const cross = ex * (y - ay) - ey * (x - ax), off = Math.abs(cross) / Math.hypot(ex, ey);
      // À égalité (un sommet de la côte), le segment que le point regarde le plus en face dit de quel côté il est.
      if (d < best - 1e-6 || (d < best + 1e-6 && off > lean)) {
        best = Math.min(best, d);
        lean = off;
        // Passé le bout du trait, la côte continue tout droit : sans quoi la terre s'arrêterait net sur la ligne qui le prolonge.
        const past = (k === 0 && t === 0) || (k === line.length - 2 && t === 1);
        inland = past ? cross / Math.hypot(ex, ey) : Math.sign(cross || 1) * Math.sqrt(d);
      }
    }
    return inland;
  };
  const height = (x: number, y: number): number => {
    const d = inlandAt(x, y);
    if (d < 0) return -24;
    const up = 300 * (1 - Math.exp(-d / 520)) + smooth(900, 5200, d) * 420;
    // À l'horizon, il descend sous la mer au lieu de s'arrêter net.
    const last = smooth(11800, 7200, Math.hypot(x - 880, y + 400));
    return (up * (0.55 + 0.75 * ridged(x / 1500 + 2.3, y / 1500, 4, 601)) + 40 * fbm(x / 500, y / 500, 2, 602) * smooth(80, 500, d) - 14 * smooth(140, 0, d) + 30) * last - 30;
  };
  const rings = 44, around = 240, cx = 0.5 * (BOX.x0 + BOX.x1), cy = 0.5 * (BOX.y0 + BOX.y1), hx = 0.5 * (BOX.x1 - BOX.x0), hy = 0.5 * (BOX.y1 - BOX.y0);
  const P = new Float64Array(3 * (rings + 1) * around);
  for (let r = 0; r <= rings; r++) for (let k = 0; k < around; k++) {
    const a = (2 * Math.PI * k) / around, ux = Math.cos(a), uy = Math.sin(a);
    const edge = Math.min(hx / Math.max(1e-6, Math.abs(ux)), hy / Math.max(1e-6, Math.abs(uy)));
    const f = r / rings, radius = edge + (13000 - edge) * Math.pow(f, 2.2);
    const x = cx + ux * radius, y = cy + uy * radius;
    const inner = map.relief.terrain.height(clamp(x, BOX.x0 + 1, BOX.x1 - 1), clamp(y, BOX.y0 + 1, BOX.y1 - 1));
    const t = smooth(0, 0.34, f);
    P.set([x, y, (r === 0 ? -1.5 : 0) + inner + (height(x, y) - inner) * t], 3 * (r * around + k));
  }
  const soup = new GroundSoup();
  for (let r = 0; r <= rings; r++) for (let k = 0; k < around; k++) {
    const at = (rr: number, kk: number): number => 3 * (clamp(rr, 0, rings) * around + ((kk + around) % around));
    const i = at(r, k), a = at(r + 1, k), b = at(r - 1, k), c = at(r, k + 1), d = at(r, k - 1);
    const ux = P[a] - P[b], uy = P[a + 1] - P[b + 1], uz = P[a + 2] - P[b + 2], vx = P[c] - P[d], vy = P[c + 1] - P[d + 1], vz = P[c + 2] - P[d + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = (nz < 0 ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
    nx *= l;
    ny *= l;
    nz *= l;
    const slope = Math.hypot(nx, ny) / Math.max(0.05, nz);
    cover(P[i], P[i + 1], Math.max(8, P[i + 2]), slope * 1.5, weights);
    soup.vertex(P[i], P[i + 1], P[i + 2], [nx, ny, nz], weights, 0, 0, 60, 0, 0, 0.9);
  }
  // Une jupe au bord intérieur, sous les dernières mailles de la carte : sans elle, on verrait le ciel entre les deux.
  const hem = Array.from({ length: around }, (_, k) => soup.lower(k, 45));
  const idx: number[] = [];
  for (let k = 0; k < around; k++) {
    const b = (k + 1) % around;
    idx.push(k, b, hem[b], k, hem[b], hem[k]);
  }
  for (let r = 0; r < rings; r++) for (let k = 0; k < around; k++) {
    const a = r * around + k, b = r * around + ((k + 1) % around), c = a + around, d = b + around;
    if (P[3 * a + 2] < -6 && P[3 * b + 2] < -6 && P[3 * c + 2] < -6 && P[3 * d + 2] < -6) continue;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(soup.attributes())) g.setAttribute(k, a);
  g.setIndex(idx);
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 6;
  mesh.name = 'arriere_pays';
  return mesh;
}
