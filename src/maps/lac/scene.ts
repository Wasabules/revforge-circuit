// Le décor du Lac de Givre : un matin de grand froid, le soleil bas au bout de la ligne droite, la glace noire, les sapins chargés de neige.
import * as THREE from 'three';
import type { GroundName } from '#revforge';
import type { V3 } from '../../cars/kit/vec.ts';
import type { GroundSample, MapSceneOptions, Trail } from '../types.ts';
import { areaDistance } from '../kit/areas.ts';
import type { Ground } from '../kit/ground.ts';
import { clamp, fbm, hash2, noise2, ridged, smooth } from '../kit/num.ts';
import { clearance } from '../kit/scatter.ts';
import { BaseScene, breathe } from '../scene/base.ts';
import { flag, tent, truck } from '../scene/buildings.ts';
import { Decor, paint } from '../scene/decor.ts';
import { DriftLayer } from '../scene/drift.ts';
import { withUniforms } from '../scene/extra.ts';
import { CELL } from '../scene/foliage.ts';
import { GrassLayer } from '../scene/grass.ts';
import { groundMaterial, lookIndex } from '../scene/groundMaterial.ts';
import { farLand, ribbonExtent, ribbonTiles, terrainTiles } from '../scene/groundMesh.ts';
import { PlantLayer } from '../scene/plants.ts';
import { propLayer } from '../scene/props.ts';
import { SIGN, board } from '../scene/roadside.ts';
import { RockLayer } from '../scene/rocks.ts';
import { bakeShade } from '../scene/shade.ts';
import { Sky } from '../scene/sky.ts';
import { snowOnPlants } from '../scene/snowyTrees.ts';
import { SNOW, arch, baleWall, boat, drifted, fishing, hut, pier, sled, stake } from './decor.ts';
import { iceAt, lakeAt, lakeGlsl } from './ice.ts';
import { crackTexture } from '../scene/cracks.ts';
import { maskTexture, snowTexture } from './snowTexture.ts';
import { BERM, ICE_CELL, ICE_NX, ICE_NY, LAC, LINKS, RING, SHEETS, land, type LacMap } from './map.ts';

/** L'épaisseur de poudreuse dessinée en plus du sol de la physique (m) : hors de la piste, les roues s'y enfoncent. Après `sample` au même point. */
function powderHere(g: Ground, x: number, y: number): number {
  let free = smooth(0.1, 1.4, areaDistance(LINKS, x, y)), heap = 0;
  if (g.lastRoad >= 0) {
    const r = g.roads[g.lastRoad];
    r.height(x, y, g.last[0]);
    const e = r.f[7] - r.f[8];
    free = Math.min(free, smooth(0.1, 1.5, e));
    if (e > 0 && e < BERM && r.f[10] > 0.02) heap = Math.sin((Math.PI * e) / BERM) * Math.min(1, r.f[10] / 0.2);
  }
  if (free <= 0) return 0;
  const bare = iceAt(x, y, SHEETS);
  const soft = 0.09 + 0.05 * noise2(x / 4.1, y / 4.1, 801);
  const lumps = heap > 0 ? heap * (0.1 + 0.11 * noise2(x / 0.83, y / 0.83, 802) + 0.08 * noise2(x / 2.3, y / 2.3, 803)) : 0;
  return free * Math.max(0, soft * (1 - (1 - heap) * bare) + lumps);
}

/** Le même sol, sous sa poudreuse : ce que le maillage dessine. */
export function underSnow(map: LacMap): Ground {
  const g = map.groundModel;
  const drawn = Object.create(g) as Ground;
  const probe: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 };
  const depth = (x: number, y: number): number => {
    g.sample(x, y, probe);
    return powderHere(g, x, y);
  };
  drawn.sample = (x: number, y: number, s: GroundSample): GroundSample => {
    g.sample(x, y, s);
    const near = g.lastRoad >= 0, h = powderHere(g, x, y);
    s.height += h;
    if (h > 0 && near) {
      const e = 0.12;
      const gx = (depth(x + e, y) - h) / e - s.normal[0] / s.normal[2], gy = (depth(x, y + e) - h) / e - s.normal[1] / s.normal[2];
      const l = 1 / Math.sqrt(1 + gx * gx + gy * gy);
      s.normal[0] = -gx * l;
      s.normal[1] = -gy * l;
      s.normal[2] = l;
    }
    return s;
  };
  return drawn;
}

export class LacScene extends BaseScene {
  constructor(sky: Sky, options: MapSceneOptions, private readonly map: LacMap) {
    super(sky, options);
  }
  private readonly under: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 };
  // La glace se raie à peine, la neige tassée se creuse, la poudreuse vole.
  private readonly ice: Trail = { dust: [0.86, 0.9, 0.94], chip: [0.72, 0.8, 0.86], track: [0.6, 0.68, 0.74], puff: 0.16, mark: 0.4 };
  private readonly packed: Trail = { dust: [0.86, 0.89, 0.93], chip: [0.82, 0.86, 0.9], track: [0.52, 0.59, 0.68], puff: 0.7, mark: 0.75 };
  private readonly loose: Trail = { dust: [0.88, 0.91, 0.95], chip: [0.86, 0.89, 0.93], track: [0.46, 0.54, 0.65], puff: 1.8, mark: 1.5 };
  skin(x: number, y: number): number {
    this.map.groundModel.sample(x, y, this.under);
    return powderHere(this.map.groundModel, x, y);
  }
  trail(x: number, y: number, surface: GroundName): Trail {
    if (surface !== 'gravel') return this.loose;
    return this.map.ground(x, y, this.under).grip * 0.7 < 0.2 ? this.ice : this.packed;
  }
}

/** Le vent, au sol : son cap (rad). */
const WIND = 0.593;
/** Le dessin de la neige et de la glace : tout passe par `paint`, sur la couche lisse du sol. Peu de lectures : le relief est cuit (snowTexture.ts). */
function snowGlsl(fine: boolean): { glsl: string; areas: string; paint: string } {
  const w = `vec2(${Math.cos(WIND).toFixed(4)}, ${Math.sin(WIND).toFixed(4)})`;
  return {
    glsl: `
uniform sampler2D uIce;
uniform sampler2D uSnowMap;
uniform sampler2D uMask;
uniform vec4 uMaskBox;
uniform float uBlow;
// En qualité basse, ni le grain de près ni la glace en profondeur.
const float FINE = ${fine ? '1.0' : '0.0'};
float polishAt(float gum, float d) { return gum * exp(-(d / 1.9) * (d / 1.9)); }
float gIce, gPol, gOn, gEdge, gTexel, gShore, gWet, gAlong, gAcross;
vec2 downWind(vec2 p) { return vec2(dot(p, ${w}), dot(p, vec2(-${w}.y, ${w}.x))); }
vec3 snowTone(vec2 p) {
  float near = FINE * smoothstep(0.09, 0.02, gTexel);
  vec2 w = downWind(p);
  vec3 c;
  float shade = 0.0;
  if (gOn < 0.99) {
    // Hors de la piste : les rides du vent, et sur le bourrelet les mottes.
    vec4 a = texture2D(uSnowMap, w / 13.0);
    float berm = gEdge > 0.0 ? smoothstep(0.1, 0.7, gEdge) * smoothstep(${(BERM + 0.6).toFixed(2)}, ${(BERM - 0.4).toFixed(2)}, gEdge) : 0.0;
    vec2 fine = near > 0.0 ? texture2D(uSnowMap, mat2(0.8, 0.6, -0.6, 0.8) * w / mix(5.3, 2.7, berm)).rg - 0.5 : vec2(0.0);
    shade = mix(1.15 * (a.r - 0.5) + 0.5 * (a.g - 0.5) + near * 0.35 * fine.x, 0.9 * (a.g - 0.5) + near * 1.1 * fine.y, berm);
    c = mix(vec3(0.80, 0.85, 0.915), vec3(0.905, 0.915, 0.925), a.a) * (1.0 + 0.05 * berm);
  } else c = vec3(0.86, 0.885, 0.92);
  if (gOn > 0.01) {
    // La lame et les pneus : des traînées le long de la piste, des stries de dameuse par endroits.
    float s = gAlong, d = gAcross;
    vec4 t = texture2D(uSnowMap, vec2(s / 29.0, d / 5.4));
    float worn = clamp(gPol * 1.15, 0.0, 1.0), streak = t.b, on = 0.0;
    if (near > 0.0) {
      vec4 u = texture2D(uSnowMap, vec2(s / 4.1, d / 2.6) + 0.4);
      on += near * (0.14 * (u.b - 0.5) + 0.3 * (u.g - 0.5));
      float comb = sin(d * 52.0 + 0.6 * sin(s / 17.0)) * smoothstep(0.034, 0.012, fwidth(d));
      on += 0.075 * comb * smoothstep(0.35, 0.75, 0.5 + 0.5 * sin(s / 83.0 + 1.0) + 0.5 * gShore) * (1.0 - 0.8 * worn);
    }
    on += 0.2 * (streak - 0.5) + 0.3 * (t.g - 0.5);
    shade = mix(shade, on, gOn);
    c = mix(c, vec3(0.83, 0.865, 0.90), gOn * (0.35 + 0.65 * worn));
    c = mix(c, vec3(0.66, 0.715, 0.765), gOn * worn * (0.28 + 0.5 * streak));
  }
  return c * clamp(1.0 + shade, 0.55, 1.35);
}
vec3 iceTone(vec2 p) {
  vec3 eye = vec3(cameraPosition.x, -cameraPosition.z, cameraPosition.y);
  vec3 v = vGround - eye;
  float si = clamp(length(v.xy) / length(v), 0.0, 0.9999);
  // Ce qu'on voit dessous est décalé de la profondeur, par la réfraction (1,31).
  vec2 under = normalize(v.xy + 1e-5) * si / sqrt(1.716 - si * si);
  float close = FINE * smoothstep(0.2, 0.03, gTexel);
  vec2 q = p / 10.0, q2 = mat2(0.8, 0.6, -0.6, 0.8) * p / 4.3;
  vec4 top = texture2D(uIce, q), other = texture2D(uIce, q2 * 0.37 + 0.2);
  vec3 c = mix(vec3(0.012, 0.030, 0.040), vec3(0.035, 0.085, 0.100), smoothstep(0.25, 0.8, other.a));
  float deep = 0.35 * top.r;
  if (close > 0.0) {
    // Les fentes descendent : la même, plus bas et plus pâle ; puis les bulles, prises en colonnes.
    vec4 mid = texture2D(uIce, q2 + under * 0.05);
    deep = mix(deep, 0.5 * texture2D(uIce, q + under * 0.016).r + 0.34 * texture2D(uIce, q + under * 0.04).r + 0.3 * mid.r, close);
    float swarm = smoothstep(0.4, 0.7, top.a);
    if (swarm > 0.0) {
      vec2 b = p / 2.1;
      c += close * swarm * vec3(0.30, 0.36, 0.38) * (0.75 * texture2D(uIce, b + under * 0.03).b + 0.5 * texture2D(uIce, b * 0.83 + 0.4 + under * 0.11).b);
    }
    c += close * vec3(0.36, 0.43, 0.46) * mid.g * 0.5;
  }
  c += vec3(0.28, 0.40, 0.44) * deep;
  c = mix(c, vec3(0.62, 0.70, 0.74), 0.75 * top.r * mix(0.6, 1.0, close));
  // Le givre en voiles, et la poudre qui file au ras de la glace.
  float frost = smoothstep(0.5, 0.86, other.a) * 0.55;
  vec2 w = downWind(p);
  float snake = texture2D(uNoise, vec2(w.x / 47.0 - uBlow * 0.1, w.y / 15.0 + 0.1 * sin(w.x / 13.0 - uBlow * 0.9))).a;
  frost = max(frost, 0.42 * smoothstep(0.52, 0.9, snake) * smoothstep(0.35, 0.65, top.a));
  return mix(c, vec3(0.74, 0.80, 0.85), frost);
}
`,
    areas: `
wMat[1] += wMat[7] + wMat[0];
wMat[7] = 0.0;
wMat[0] = 0.0;
gTexel = texel;
gAlong = s;
gAcross = d;
gEdge = vRoad.z < 30.0 ? vRoad.z : -9.0;
gOn = vRoad.z < 30.0 ? smoothstep(0.25, -0.25, vRoad.z) : 0.0;
{
  vec4 mask = texture2D(uMask, (gp - uMaskBox.xy) * uMaskBox.zw);
  float field = mask.r;
  gShore = mask.g;
  // Hors de la piste, le bourrelet couvre la glace.
  if (gEdge > 0.0) field *= max(smoothstep(0.3, 0.0, gEdge), smoothstep(${BERM.toFixed(2)}, ${(BERM + 1).toFixed(2)}, gEdge));
  gPol = gOn > 0.0 ? gOn * polishAt(vExtra.x, d - line) : 0.0;
  float patchy = smoothstep(0.34, 0.72, gPol * 0.8 + 0.5 * (n1.b - 0.5) + 0.35 * (n1.g - 0.5));
  gIce = max(smoothstep(0.12, 0.8, field + 0.3 * (n1.g - 0.5) * smoothstep(0.0, 0.3, field)), 0.8 * patchy * gOn);
  gWet = gIce * 0.94;
}
wet = gWet;
e = 0.0;
`,
    paint: `
float paint(float s, float d, float e) { return 1.0; }
vec3 paintTone(float s, float d, float e) {
  vec2 p = vGround.xy;
  vec3 c = gIce < 0.98 ? snowTone(p) : vec3(0.0);
  if (gIce > 0.02) c = mix(c, iceTone(p), gIce);
  return c / (1.0 - 0.42 * gWet);
}
`,
  };
}

export async function lacScene(map: LacMap, options: MapSceneOptions): Promise<BaseScene> {
  const q = options.quality;
  const sky = new Sky({
    azimuth: -24, elevation: 12.5, sun: 0xffd9ae, sunPower: 3.6, glow: 0xffc890, glowPower: 0.55,
    zenith: 0x3a73b2, mid: 0x8fb8dc, horizon: 0xdbe4ec, bounce: 0xb4c4d4,
    clouds: { cover: 0.6, soft: 0.2, light: 0xfff3e4, dark: 0xaebccb, scale: 0.9, alpha: 0.7, high: 0.5 },
    ambient: 0.86, fog: { color: 0xcfdcea, density: 0.00046 }, exposure: 0.9, cloudSpeed: 0.003, soft: 0.12,
  }, options.shadows ?? q);
  const scene = new LacScene(sky, options, map);
  const { road, groundModel: ground } = map;
  const L = road.length;
  const at = (x: number, y: number): V3 => [x, y, ground.height(x, y)];
  const place = (s: number, d: number): V3 => {
    const p = road.point(((s % L) + L) % L, d);
    return [p[0], p[1], ground.height(p[0], p[1])];
  };

  // ── Le bâti ──
  const d = new Decor(180);
  for (const h of map.huts) {
    hut(d, at(h.x, h.y), h.heading, h);
    const c = Math.cos(h.heading), s = Math.sin(h.heading);
    if (clearance(ground, h.x + 4 * s, h.y - 4 * c) > 4.5) fishing(d, at(h.x + 4 * s, h.y - 4 * c), h.seed);
    if (h.seed % 3 === 0 && clearance(ground, h.x - 2.6 * s, h.y + 2.6 * c) > 2) sled(d, at(h.x - 2.6 * s, h.y + 2.6 * c), h.heading + 0.5, h.seed);
  }
  for (const b of map.boats) boat(d, at(b.x, b.y), b.heading, b.l, b.seed);
  map.bales.forEach((w, i) => baleWall(d, w, i * 37));
  for (const t of map.tents) {
    const p = at(t.x, t.y);
    if (t.kind === 'tent') tent(d, p, t.heading, 5, [0xe9ecef, 0x24506e, 0xc4502e][t.seed % 3]);
    else if (t.kind === 'truck') truck(d, p, t.heading, 0xe6e9ec, 0x24506e);
    else hut(d, p, t.heading, t);
    if (t.kind !== 'cabin') {
      d.frame(p, t.heading);
      if (t.kind === 'truck') drifted(d, t.l / 2, t.w / 2, t.seed, 0.24, 0.7);
      d.world();
    }
  }
  arch(d, place(4, 0), road.heading(4), 8.9, 'LAC DE GIVRE');
  pier(d, at(-214, 152), -1.35, 18, 2.2);
  for (const [s, side] of [[16, 1], [26, 1], [36, 1], [46, 1]] as const) flag(d, place(s, side * 12.4), road.heading(s) + 1.3, 5, [0x24506e, 0xe9edf0, 0x24506e]);
  // Les jalons au dos des bourrelets.
  for (let s = 6, k = 0; s < L; s += 17, k++) for (const side of [1, -1] as const) {
    const p = place(s, side * (road.widths(s, side).half + BERM + 0.5));
    if (areaDistance(LINKS, p[0], p[1]) < 2) continue;
    stake(d, p, 0.2 * hash2(k, side, 9), k * 2 + side);
  }
  for (let k = 0; k < 18; k++) {
    const t = (2 * Math.PI * k) / 18, r = RING.r + RING.half + BERM + 0.5;
    const p = at(RING.x + r * Math.cos(t), RING.y + r * Math.sin(t));
    if (areaDistance(LINKS, p[0], p[1]) > 2) stake(d, p, 0.16, k);
  }
  // Les noms des virages, les bornes, les flèches.
  const YEL = paint(0xe6b93a, 0.6), BLUE = paint(0x1f3f57, 0.7), CREAM = paint(0xeef2f4, 0.7);
  for (const t of road.align.turns) {
    const side = (t.angle > 0 ? 1 : -1) as 1 | -1;
    const s = t.s0 - 22;
    const p = place(s, side * (road.widths(((s % L) + L) % L, side).half + BERM + 1.1));
    if (t.name !== 'La Boucle' && areaDistance(LINKS, p[0], p[1]) > 2) board(d, p, road.heading(((s % L) + L) % L), { w: 0.5 + 0.21 * t.name.length, h: 0.62, z: 0.85, face: BLUE, back: paint(0x2b3a44, 0.8), draw: (b) => b.text(t.name.toUpperCase(), 0, -0.01, 1.0, 0.26, CREAM, { align: 'center' }) });
    if (t.radius > 64) continue;
    const out = -side as 1 | -1;
    for (const u of [0.3, 0.55]) {
      const m = t.s0 + u * (t.s1 - t.s0);
      const b = place(m, out * (road.widths(m, out).half + BERM + 2.1));
      if (areaDistance(LINKS, b[0], b[1]) < 3) continue;
      const f = t.angle > 0 ? -1 : 1;
      board(d, b, road.heading(t.s0 - 4) + (u - 0.3) * 0.8 * side, { w: 1.5, h: 0.75, z: 0.8, face: YEL, draw: () => {
        for (let c = 0; c < 2; c++) {
          const x = -0.34 + c * 0.62;
          for (const [y0, y1, z0, z1] of [[-0.16, 0.16, 0.87, 1.175], [0.16, -0.16, 1.175, 1.48]]) d.face([[x + f * y0 - 0.13, -0.012, z0], [x + f * y0 + 0.13, -0.012, z0], [x + f * y1 + 0.13, -0.012, z1], [x + f * y1 - 0.13, -0.012, z1]], SIGN.black);
        }
      } });
    }
  }
  {
    const p = at(RING.x, RING.y);
    board(d, p, 0.2, { w: 4.4, h: 1, z: 1.3, face: BLUE, back: paint(0x2b3a44, 0.8), draw: (b) => b.text('CERCLE DE GLISSE', 0, -0.01, 1.62, 0.36, CREAM, { align: 'center' }) });
    // La congère de l'îlot.
    d.frame(p);
    d.cylinder(0, 0, -0.2, 0.55, 5, 1.2, 14, SNOW);
    d.world();
  }
  scene.add(d.build({ far: 560, near: q === 'low' ? 70 : 120 }));

  await breathe();

  // ── Le sol ──
  const C = lookIndex('concrete'), R = lookIndex('rock'), D = lookIndex('dirt');
  const cover = (x: number, y: number, _z: number, slope: number, out: Float32Array): void => {
    out.fill(0);
    const rock = smooth(0.85, 1.25, slope + 0.25 * fbm(x / 31, y / 31, 3, 811));
    out[R] = rock;
    out[C] = 1 - rock;
  };
  const shade = bakeShade(LAC, 2.5, map.plants, sky.direction, map.huts);
  await breathe();
  const ice = crackTexture(), snow = snowTexture(sky.direction, WIND), mask = maskTexture(map), blow = { value: 0 };
  await breathe();
  const material = withUniforms(groundMaterial({
    ambient: sky.ambient,
    palette: {
      asphalt: [0xe6ebf0, 0xf2f4f6, 0.85], concrete: [0xe2e9f0, 0xf3f5f7, 0.82], gravel: [0xe4eaf0, 0xf2f4f6, 0.9], dirt: [0x2f3b3a, 0x4a5856, 0.95],
      grass: [0xdfe6ee, 0xeef2f5, 0.9], meadow: [0xdfe6ee, 0xeef2f5, 0.9], rock: [0x565d66, 0x868e97, 0.93], kerb: [0xe6ebf0, 0xf2f4f6, 0.85],
    },
    shade, shadeBox: LAC, ...snowGlsl(q !== 'low'),
  }), { uIce: { value: ice }, uSnowMap: { value: snow }, uMask: { value: mask }, uMaskBox: { value: new THREE.Vector4(LAC.x0, LAC.y0, 1 / (ICE_CELL * ICE_NX), 1 / (ICE_CELL * ICE_NY)) }, uBlow: blow });
  const drawn = underSnow(map);
  const main = ribbonExtent(ground, 0, 6), round = ribbonExtent(ground, 1, 5);
  await breathe();
  const gumAt = (s: number): number => map.gum[road.node(s)], lineAt = (s: number): number => map.line[road.node(s)];
  scene.addGround(
    material,
    terrainTiles(drawn, [main, round], LAC, { ground: cover, cell: 4, tile: 32 }, material.terrain),
    [
      ...ribbonTiles(drawn, 0, main, { ground: cover, tile: 84, step: 1, line: lineAt, gum: gumAt }, material.material),
      ...ribbonTiles(drawn, 1, round, { ground: cover, tile: 104, step: 1.4, line: () => 0, gum: () => 0.6 }, material.material),
    ],
    farLand(ground, LAC, {
      height: (x, y) => {
        const r = Math.hypot(x, y - 40);
        const t = smooth(900, 3000, r);
        // Une trouée à l'est, où le soleil se lève ; les montagnes tout autour.
        const gap = smooth(0.15, 0.75, Math.abs(Math.atan2(Math.sin(Math.atan2(y, x) + 0.42), Math.cos(Math.atan2(y, x) + 0.42))));
        const peaks = 90 + 820 * ridged(x / 1750 + 0.7, y / 1750 + 2.3, 6, 821, 0.56) + 200 * fbm(x / 3100, y / 3100, 2, 822);
        return land(clamp(x, LAC.x0, LAC.x1), clamp(y, LAC.y0, LAC.y1)) * (1 - t) + 24 * smooth(700, 1100, r) * (1 + fbm(x / 400, y / 400, 3, 823)) + t * peaks * (0.2 + 0.8 * gap);
      },
      ground: (x, y, z, slope, out) => {
        cover(x, y, z, slope, out);
        const crag = 0.92 * smooth(0.5, 0.85, slope + 0.5 * fbm(x / 260, y / 260, 4, 824)) * smooth(90, 240, z);
        // La forêt du bas des pentes : pas d'arbres, une teinte de sapins enneigés.
        const wood = 0.72 * smooth(330, 170, z + 90 * fbm(x / 260, y / 260, 3, 825)) * smooth(-0.14, 0.12, fbm(x / 190, y / 190, 4, 826)) * smooth(1.3, 0.8, slope) * smooth(-30, -60, lakeAt(x, y));
        out[R] = crag;
        out[D] = (1 - crag) * wood;
        out[C] = (1 - crag) * (1 - wood);
      },
      radius: 9000, rings: 70, around: 330,
    }, material.terrain),
  );
  await breathe();
  const leaf = snowOnPlants(new PlantLayer(map.plants, { near: q === 'low' ? 18 : q === 'high' ? 52 : 32, middle: q === 'low' ? 46 : q === 'high' ? 130 : 80, far: q === 'low' ? 700 : 900, sun: sky.direction, sunColor: 0xffe2bf, translucency: 0.5, ambient: sky.ambient, wind: 0.5 }), { color: 0xeef3f7, amount: 0.92, grain: q !== 'low' });
  scene.add(leaf);
  scene.add(new RockLayer(map.rocks, { color: 0xa9adb2, reach: q === 'low' ? 90 : 170 }));
  scene.add(new RockLayer(q === 'low' ? map.clods.filter((_, i) => i % 3 === 0) : map.clods, { color: 0xffffff, reach: q === 'low' ? 60 : 110 }));
  if (q !== 'low') {
    // Les roseaux gelés de la rive, des herbes mortes qui percent.
    scene.add(new GrassLayer(ground, {
      radius: q === 'high' ? 60 : 44, chunk: 8, perChunk: q === 'high' ? 110 : 70, tint: 0xffc092, uniforms: leaf.uniforms,
      kinds: [{ cell: CELL.reed, width: 0.8, height: 1.2 }, { cell: CELL.dead, width: 0.5, height: 0.42 }],
      pick: (x, y, _s, r) => {
        const l = lakeAt(x, y);
        if (l > 9 || l < -60) return null;
        const bed = smooth(0.06, 0.3, noise2(x / 19, y / 19, 831)) * smooth(9, 4, l) * smooth(-7, -1, l);
        if (r < bed) return { kind: 0, scale: 0.7 + 0.6 * hash2(Math.floor(x * 7), Math.floor(y * 7), 3) };
        return l < -3 && r > 0.95 ? { kind: 1, scale: 0.7 } : null;
      },
    }));
    const common = { wind: [4.6, 3.1] as const, sun: sky.direction, glsl: `${lakeGlsl()}\nvec2 driftAt(vec2 p) { return vec2(0.0, smoothstep(0.0, 30.0, lakeAt(p))); }` };
    scene.add(new DriftLayer({ ...common, count: q === 'high' ? 190 : 120, reach: 62, color: 0xeef3f7, alpha: 0.3, size: [8, 0.8], rise: 0.35, shine: 0.6 }));
    // La brume du lac : des nappes larges, plus loin.
    scene.add(new DriftLayer({ ...common, wind: [0.9, 0.5], count: q === 'high' ? 60 : 40, reach: 330, color: 0xe6e6e6, alpha: 0.16, size: [86, 5], rise: 2.4, shine: 0.9, near: 40 }));
  }
  scene.add({ update: (_e, _c, seconds) => void (blow.value = seconds), dispose: () => [ice, snow, mask].forEach((t) => t.dispose()) });
  const props = propLayer(map.props);
  scene.add(props);
  scene.setProps(props.set);
  return scene;
}
