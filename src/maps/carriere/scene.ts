// Le décor de la Carrière : une fin d'après-midi d'été, le soleil chaud sur les fronts de calcaire, la poussière qui ne retombe pas.
import * as THREE from 'three';
import type { GroundName } from '#revforge';
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapSceneOptions, Trail } from '../types.ts';
import { areaDistance } from '../kit/areas.ts';
import { clamp, fbm, hash2, noise2, smooth, spline } from '../kit/num.ts';
import { clearance } from '../kit/scatter.ts';
import { BaseScene, breathe } from '../scene/base.ts';
import { flag } from '../scene/buildings.ts';
import { crackTexture } from '../scene/cracks.ts';
import { Decor, paint } from '../scene/decor.ts';
import { DriftLayer } from '../scene/drift.ts';
import { withUniforms } from '../scene/extra.ts';
import { CELL } from '../scene/foliage.ts';
import { GrassLayer } from '../scene/grass.ts';
import { groundMaterial, lookIndex } from '../scene/groundMaterial.ts';
import { GroundSoup, LodTile, farLand, ribbonExtent, ribbonTilesLater, terrainTilesLater } from '../scene/groundMesh.ts';
import { propLayer } from '../scene/props.ts';
import { SIGN, board } from '../scene/roadside.ts';
import { fitLod } from '../scene/lod.ts';
import { ScrubLayer } from '../scene/scrub.ts';
import { bakeShade } from '../scene/shade.ts';
import { Sky } from '../scene/sky.ts';
import { cabin, conveyor, digger, drill, dumper, hopper, loader, merlon, sawn, screen, shed, stone } from './decor.ts';
import { CliffLayer } from './faces.ts';
import { CIRCLE, FLOOR, MUD, PILES, PIT, benches, outward, wild, type CarriereMap } from './map.ts';

/** Les allées et venues des engins, d'un tas à l'autre : des points, reliés en courbe (m). */
const PATHS: readonly (readonly (readonly [number, number])[])[] = [
  [[-146, -156], [-134, -122], [-120, -74], [-118, -24], [-104, 4]],
  [[-146, -156], [-96, -148], [-20, -152], [56, -144], [112, -160]],
  [[112, -160], [134, -118], [122, -72], [102, -26], [94, 12]],
  [[94, 12], [52, -44], [6, -66], [-34, -18], [-60, 18]],
  [[-60, 18], [-20, 22], [26, 24]],
  [[-118, -74], [-60, -78], [10, -74], [70, -92], [124, -100]],
];
const FLOOR_BOX = { x0: FLOOR.x0 - 10, x1: FLOOR.x1 + 10, y0: FLOOR.south - 10, y1: FLOOR.y1 + 10 };
/**
 * Ce qui se lit sur le fond, cuit une fois : R, la terre tassée (des dizaines de passages, chacun à sa place : une bande striée, pas deux traits) ; V,
 * l'argile des cuvettes ; B, le gravier et les déblais ; A, la poussière, claire ou sombre.
 */
function floorTexture(): THREE.DataTexture {
  const cell = 0.5, nx = Math.round((FLOOR_BOX.x1 - FLOOR_BOX.x0) / cell), ny = Math.round((FLOOR_BOX.y1 - FLOOR_BOX.y0) / cell);
  const worn = new Float32Array(nx * ny);
  const splat = (x: number, y: number, r: number, a: number): void => {
    const u = (x - FLOOR_BOX.x0) / cell - 0.5, v = (y - FLOOR_BOX.y0) / cell - 0.5, k = Math.ceil((2 * r) / cell);
    for (let j = Math.max(0, Math.round(v) - k); j <= Math.min(ny - 1, Math.round(v) + k); j++) for (let i = Math.max(0, Math.round(u) - k); i <= Math.min(nx - 1, Math.round(u) + k); i++) {
      const d2 = ((i - u) ** 2 + (j - v) ** 2) * cell * cell;
      const o = j * nx + i;
      worn[o] += (1 - worn[o]) * a * Math.exp(-d2 / (r * r));
    }
  };
  PATHS.forEach((path, n) => {
    const xs = spline(path.map((p, i) => [i, p[0]])), ys = spline(path.map((p, i) => [i, p[1]]));
    const length = path.slice(1).reduce((l, p, i) => l + Math.hypot(p[0] - path[i][0], p[1] - path[i][1]), 0), steps = Math.round(length / 0.5);
    for (let pass = 0; pass < 13; pass++) {
      const spread = 5.2 * (hash2(pass, n, 983) + hash2(pass, n, 984) - 1);
      for (let k = 0; k <= steps; k++) {
        const t = (k / steps) * (path.length - 1), x = xs(t), y = ys(t), dx = xs(t + 0.01) - xs(t - 0.01), dy = ys(t + 0.01) - ys(t - 0.01), l = Math.hypot(dx, dy) || 1;
        const off = spread + 1.5 * noise2(k / 55 + 9 * pass, n, 985), fade = Math.min(1, smooth(0, 14, 0.5 * k) * smooth(0, 14, 0.5 * (steps - k)));
        for (const side of [-1.1, 1.1]) splat(x - (dy / l) * (off + side), y + (dx / l) * (off + side), 0.5, 0.17 * fade * (0.55 + 0.9 * hash2(Math.floor(k / 9), pass, 986)));
      }
    }
  });
  const d = new Uint8Array(4 * nx * ny);
  for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const x = FLOOR_BOX.x0 + (i + 0.5) * cell, y = FLOOR_BOX.y0 + (j + 0.5) * cell;
    const ring = Math.hypot(x - CIRCLE.x, y - CIRCLE.y), w = Math.max(worn[j * nx + i], 0.8 * smooth(4.2, 1, Math.abs(ring - 15)) * (0.55 + 0.45 * noise2(x / 3, y / 3, 987)));
    const inside = smooth(FLOOR.south, FLOOR.south + 14, y), f = outward(x, y);
    let pile = 0;
    for (const p of PILES) pile = Math.max(pile, smooth(p.r + 7, p.r, Math.hypot(x - p.x, y - p.y)));
    const grain = smooth(0.05, 0.28, fbm(x / 26 + 4, y / 26, 3, 988)) * 0.9 + 0.8 * pile + 0.7 * smooth(-13, -5, f) * smooth(-0.2, 0.3, noise2(x / 9, y / 9, 989));
    const tone = 0.52 + 0.62 * fbm(x / 70, y / 70, 3, 990) + 0.3 * fbm(x / 19, y / 19, 3, 997) - 0.2 * smooth(0.15, 0.4, noise2(x / 31 + 7, y / 31, 998));
    const o = 4 * (j * nx + i);
    d[o] = Math.round(255 * clamp(w, 0, 1) * inside);
    d[o + 1] = Math.round(255 * smooth(1.6, -1.6, areaDistance(MUD, x, y) + 1.5 * noise2(x / 5.5, y / 5.5, 994) + 0.8 * noise2(x / 1.9, y / 1.9, 995)));
    d[o + 2] = Math.round(255 * clamp(grain, 0, 1));
    d[o + 3] = Math.round(255 * clamp(tone, 0, 1));
  }
  const t = new THREE.DataTexture(d, nx, ny, THREE.RGBAFormat);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 6;
  t.needsUpdate = true;
  return t;
}

export class CarriereScene extends BaseScene {
  // Le calcaire broyé : une poussière claire, lourde, qui reste en l'air.
  private readonly dirt: Trail = { dust: [0.8, 0.68, 0.52], chip: [0.5, 0.45, 0.37], track: [0.27, 0.215, 0.145], puff: 2.4, mark: 0.85 };
  private readonly scree: Trail = { dust: [0.74, 0.66, 0.53], chip: [0.6, 0.54, 0.45], track: [0.34, 0.28, 0.2], puff: 1.6, mark: 1.2 };
  private readonly grass: Trail = { dust: [0.55, 0.47, 0.3], chip: [0.34, 0.28, 0.13], track: [0.2, 0.16, 0.09], puff: 0.9, mark: 1 };
  trail(_x: number, _y: number, surface: GroundName): Trail {
    return surface === 'grass' ? this.grass : surface === 'gravelTrap' ? this.scree : this.dirt;
  }
}

/** L'ombre du relief, ajoutée à l'ombre cuite : chaque point regarde vers le soleil. */
function terrainShade(t: THREE.DataTexture, box: typeof PIT, cell: number, height: (x: number, y: number) => number, sun: V3): void {
  const { width: nx, height: ny } = t.image as { width: number; height: number };
  const data = t.image.data as Uint8Array;
  const H = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = height(box.x0 + (i + 0.5) * cell, box.y0 + (j + 0.5) * cell);
  const l = Math.hypot(sun[0], sun[1]), ux = sun[0] / l, uy = sun[1] / l, rise = (sun[2] / l) * cell;
  for (let j = 2; j < ny - 2; j++) for (let i = 2; i < nx - 2; i++) {
    const z = H[j * nx + i] + 0.4;
    let lit = 1;
    for (let k = 1; k < 64; k++) {
      const a = Math.round(i + ux * k), b = Math.round(j + uy * k);
      if (a < 0 || b < 0 || a >= nx || b >= ny) break;
      lit = Math.min(lit, 0.5 + (z + rise * k - H[b * nx + a]) / (0.6 + 0.08 * k * cell));
      if (lit <= 0) break;
    }
    const o = j * nx + i;
    data[o] = Math.round(data[o] * clamp(lit, 0, 1));
  }
  t.needsUpdate = true;
}

/** À quelle distance passe la piste (m, à quelques mètres près). */
function roadDistance(map: CarriereMap, x: number, y: number): number {
  const al = map.road.align;
  let d = Infinity;
  for (let k = 0; k < al.n; k += 8) d = Math.min(d, (al.x[k] - x) ** 2 + (al.y[k] - y) ** 2);
  return Math.sqrt(d);
}

/** La tôle ondulée, maillée fin : par tronçons, posés sur le vrai sol de la piste. */
function rippleTiles(map: CarriereMap, material: THREE.Material): LodTile[] {
  const { road, groundModel: ground } = map;
  const weights = new Float32Array(8);
  weights[lookIndex('gravel')] = 1;
  const s0 = { height: 0, normal: [0, 0, 1] as V3, surface: 'gravel' as GroundName, grip: 1 };
  const out: LodTile[] = [];
  for (const [a, b] of map.ripples) for (let from = a; from < b - 0.5; from += 14) {
    const to = Math.min(b, from + 14), n = Math.max(2, 2 * Math.round((to - from) / 0.185));
    const soup = new GroundSoup(), cols = 15;
    for (let i = 0; i <= n; i++) {
      const s = from + ((to - from) * i) / n;
      const l = road.widths(s, 1).half, r = road.widths(s, -1).half;
      for (let k = 0; k < cols; k++) {
        const d = -(r - 0.05) + ((l + r - 0.1) * k) / (cols - 1);
        const [x, y] = road.point(s, d);
        ground.sample(x, y, s0);
        soup.vertex(x, y, s0.height + 0.004, s0.normal, weights, s, d, Math.abs(d) - (d >= 0 ? l : r), 0);
      }
    }
    const levels = [1, 2].map((jump) => {
      const idx: number[] = [];
      for (let i = 0; i + jump <= n; i += jump) for (let k = 0; k + 1 < cols; k++) {
        const p = i * cols + k, q = p + jump * cols;
        idx.push(p, q, p + 1, p + 1, q, q + 1);
      }
      return idx;
    });
    out.push(new LodTile(soup.attributes(), levels, material));
  }
  return out;
}

export async function carriereScene(map: CarriereMap, options: MapSceneOptions): Promise<BaseScene> {
  const q = options.quality;
  const sky = new Sky({
    azimuth: 216, elevation: 17, sun: 0xffd9ac, sunPower: 4.3, glow: 0xffbe7c, glowPower: 0.6,
    zenith: 0x2f69a8, mid: 0x8fb4cc, horizon: 0xeedfc4, bounce: 0xaba28e,
    clouds: { cover: 0.58, soft: 0.18, light: 0xfff0d6, dark: 0xb3aaa6, scale: 1, alpha: 0.75, high: 0.4 },
    ambient: 1.02, fog: { color: 0xe4d4b6, density: 0.00062 }, exposure: 1.0, cloudSpeed: 0.003, soft: 0.12,
  }, options.shadows ?? q);
  const scene = new CarriereScene(sky, options);
  const { road, flat } = map;
  const L = road.length;
  const at = (x: number, y: number): V3 => [x, y, flat.height(x, y)];
  const place = (s: number, d: number): V3 => {
    const p = road.point(((s % L) + L) % L, d);
    return [p[0], p[1], flat.height(p[0], p[1])];
  };

  // ── Le bâti ──
  const d = new Decor(150);
  map.merlons.forEach((w, k) => merlon(d, w, 211 * k));
  for (const b of map.blocks) sawn(d, at(b.x, b.y), b.heading, b.l, b.w, b.h, b.seed);
  for (const m of map.machines) {
    const p = at(m.x, m.y);
    if (m.kind === 'dumper') dumper(d, p, m.heading);
    else if (m.kind === 'loader') loader(d, p, m.heading);
    else if (m.kind === 'digger') digger(d, p, m.heading);
    else if (m.kind === 'drill') drill(d, p, m.heading);
    else if (m.kind === 'hopper') hopper(d, p, m.heading);
    else if (m.kind === 'screen') screen(d, p, m.heading);
    else if (m.kind === 'shed') shed(d, p, m.heading, m.l, m.w, m.h);
    else cabin(d, p, m.heading, m.l, m.w, m.h);
  }
  conveyor(d, map.belt.from, map.belt.to, (x, y) => flat.height(x, y));
  // L'éboulis : les grosses pierres se voient de loin, les petites de près.
  map.rocks.forEach((r, k) => {
    d.fine = r.size < 0.42;
    stone(d, [r.x, r.y, r.z], r.size, r.yaw, k);
  });
  d.fine = false;
  d.world();
  // Des pierres aux pieds des tas, sur le fond, au bord de la piste.
  d.fine = true;
  for (let k = 0; k < 2600; k++) {
    const x = FLOOR.x0 + hash2(k, 1, 981) * (FLOOR.x1 - FLOOR.x0), y = FLOOR.south + hash2(k, 2, 981) * (FLOOR.y1 - FLOOR.south);
    if (clearance(flat, x, y) < 0.4 || outward(x, y) > -4 || hash2(k, 3, 981) > 0.35 + 0.65 * smooth(0.05, 0.4, noise2(x / 23, y / 23, 982))) continue;
    stone(d, at(x, y), 0.06 + 0.3 * hash2(k, 4, 981) ** 4, 6.3 * hash2(k, 5, 981), k);
  }
  d.fine = false;
  d.world();
  // Le départ, les noms, les flèches.
  const YEL = paint(0xe6b93a, 0.6), INK = SIGN.black, CREAM = paint(0xf1e8d2, 0.7), RED = paint(0xb0402a, 0.65);
  {
    const p = place(4, 0);
    d.frame(p, road.heading(4));
    for (const y of [-8.3, 8.3]) {
      d.bar([0, y, -0.4], [0, y, 5.4], 0.24, paint(0x6b655c, 0.7, 0.3));
      d.bar([-0.9, y, -0.2], [0, y, 3.4], 0.12, paint(0x6b655c, 0.7, 0.3));
    }
    d.box(-0.1, -8.5, 4.4, 0.1, 8.5, 5.5, RED, '');
    for (const s of [1, -1]) {
      d.frame(p, road.heading(4));
      const t = d.toWorld([-0.12 * s, 0, 4.64]);
      d.frame(t, road.heading(4) + (s > 0 ? -Math.PI / 2 : Math.PI / 2));
      d.text('LA CARRIÈRE', 0, 0, 0, 0.6, CREAM, { align: 'center' });
    }
    d.world();
    for (const s of [14, 24, 34]) flag(d, place(s, -11), 0.5, 5, [0xb0402a, 0xf1e8d2, 0xb0402a]);
  }
  const small = (s: number, text: string): void => {
    const side = -1;
    const m = ((s % L) + L) % L;
    const p = place(m, side * (road.widths(m, side).half + 1.1));
    board(d, p, road.heading(m), { w: 0.55 + 0.2 * text.length, h: 0.55, z: 1.1, face: YEL, draw: (b) => b.text(text, 0, -0.01, 1.25, 0.24, INK, { align: 'center' }) });
  };
  for (const [name, t] of Object.entries(map.turn)) if (!name.includes(',') && name !== 'La Cuvette') small(t.s0 - 24, name.toUpperCase());
  for (const j of map.jumps) small(j.s - 70, j.name.toUpperCase());
  for (const t of road.align.turns) {
    if (t.radius > 36) continue;
    const out = (t.angle > 0 ? -1 : 1) as 1 | -1, f = t.angle > 0 ? -1 : 1;
    const s = t.s0 + 0.45 * (t.s1 - t.s0);
    const p = place(s, out * (road.widths(s, out).half + 0.8));
    board(d, p, road.heading(t.s0 - 5), { w: 1.4, h: 0.7, z: 1.15, face: SIGN.white, draw: () => {
      for (let c = 0; c < 2; c++) {
        const x = -0.32 + c * 0.58;
        for (const [y0, y1, z0, z1] of [[-0.15, 0.15, 1.2, 1.5], [0.15, -0.15, 1.5, 1.8]]) d.face([[x + f * y0 - 0.12, -0.012, z0], [x + f * y0 + 0.12, -0.012, z0], [x + f * y1 + 0.12, -0.012, z1], [x + f * y1 - 0.12, -0.012, z1]], SIGN.red);
      }
    } });
  }
  scene.add(d.build({ far: 700, near: q === 'low' ? 60 : 110 }));

  await breathe();

  // ── Le sol ──
  const G = lookIndex('grass'), M = lookIndex('meadow'), D = lookIndex('dirt'), S = lookIndex('gravel'), R = lookIndex('rock');
  const cover = (x: number, y: number, _z: number, slope: number, out: Float32Array): void => {
    out.fill(0);
    const n = fbm(x / 27, y / 27, 3, 991), big = fbm(x / 80, y / 80, 2, 992);
    // Les fronts ont leur maillage ; un remblai, lui, est de terre et de débris, jusqu'à son talus.
    const rock = smooth(1.7, 2.3, slope + 0.3 * n);
    const w = wild(x, y) ? smooth(-0.35, 0.25, n + 0.5 * big + 0.1) : 0;
    const coarse = smooth(0.12, 0.45, n) * 0.4 + smooth(0.2, 0.5, slope) * 0.5;
    out[R] = rock;
    const rest = 1 - rock;
    out[M] = rest * w * 0.75;
    out[G] = rest * w * 0.25;
    const bare = rest * (1 - w);
    out[S] = bare * Math.min(1, coarse);
    out[D] = bare - out[S];
  };
  const shade = bakeShade(PIT, 2.5, [], sky.direction, map.machines);
  terrainShade(shade, PIT, 2.5, (x, y) => flat.terrain.height(x, y), sky.direction);
  const sun = sky.direction;
  const cracks = crackTexture(256), floor = floorTexture();
  const material = withUniforms(groundMaterial({
    ambient: sky.ambient,
    palette: {
      asphalt: [0x8d7f66, 0xa7997e, 0.93], concrete: [0xb3a58a, 0xcfc3aa, 0.9], gravel: [0x98917f, 0xc3bba8, 0.95], dirt: [0xa6987c, 0xdcd2bc, 0.97],
      grass: [0x7c7850, 0x9b9266, 0.97], meadow: [0xa59670, 0xc6b88e, 0.97], rock: [0xbab1a0, 0xe9e2d4, 0.93], kerb: [0x8a8a86, 0x8a8a86, 0.7],
    },
    shade, shadeBox: PIT,
    glsl: `
uniform sampler2D uCracks;
uniform sampler2D uFloor;
uniform vec4 uFloorBox;
float gMud, gRock;`,
    areas: `
float loose = texture2D(uNoise, vec2(s / 41.0, d / 3.1)).a;
vec4 floorMask = texture2D(uFloor, (gp - uFloorBox.xy) * uFloorBox.zw);
if (vRoad.z < 1.0) {
  // La piste : deux traces de terre tassée, le gravier rejeté entre elles et aux bords.
  float tr = exp(-pow((abs(d) - 0.78) / 0.42, 2.0));
  float g = wMat[2] * clamp(0.1 + 0.7 * (1.0 - tr) * smoothstep(0.42, 0.66, loose + 0.25 * (n1.g - 0.5)), 0.0, 1.0);
  float hard = (wMat[2] - g) * 0.75 * tr * smoothstep(0.2, 0.6, loose + 0.3 * n1.r);
  wMat[0] += hard;
  wMat[3] += wMat[2] - g - hard;
  wMat[2] = g;
}
if (floorMask.a > 0.0 && wMat[6] < 0.5) {
  // Le fond : les bandes de roulage, le gravier, la poussière. (wet : une terre plus sombre.)
  float bare = wMat[3] + wMat[2], off = smoothstep(-0.4, 1.6, vRoad.z);
  float hard = floorMask.r * (0.75 + 0.5 * (n1.r - 0.5)) * off;
  float grain = clamp(floorMask.b * (0.55 + 0.9 * smoothstep(0.4, 0.62, n1.g)), 0.0, 1.0) * (1.0 - hard) * off;
  wMat[0] += bare * hard;
  wMat[2] = mix(wMat[2], bare * grain, off);
  wMat[3] = max(bare - bare * hard * 1.0 - wMat[2], 0.0);
  wet = max(wet, (0.52 * smoothstep(0.66, 0.24, floorMask.a + 0.26 * (n2.r - 0.5)) + 0.22 * hard) * smoothstep(0.5, 1.0, bare) * off);
}
{
  // Le calcaire : des bancs, des coulures, plutôt que la pierre de toutes les cartes.
  gRock = wMat[6];
  if (gRock > 0.05) {
    wMat[6] = 0.0;
    wMat[1] += gRock;
    e = 0.0;
  }
}
{
  // La cuvette : l'argile séchée, du bord vers le milieu.
  gMud = smoothstep(0.32, 0.62, floorMask.g + 0.5 * (n1.g - 0.5) * smoothstep(0.02, 0.2, floorMask.g));
  if (gMud > 0.0) {
    for (int k = 0; k < 8; k++) wMat[k] *= 1.0 - gMud;
    wMat[1] += gMud;
    e = 0.0;
  }
}`,
    paint: `
float paint(float s, float d, float e) { return max(gMud, gRock) > 0.02 ? 1.0 : 0.0; }
vec3 paintTone(float s, float d, float e) {
  vec3 c;
  if (gMud > gRock) {
    vec2 p = vGround.xy;
    // Des plaques : leurs bords se relèvent, clairs, et bâillent, sombres.
    vec4 a = texture2D(uCracks, p / 1.5), b = texture2D(uCracks, p / 0.7 + 0.3);
    float gap = clamp(a.r * 1.1 + 0.5 * b.g + 0.35 * b.r, 0.0, 1.0);
    c = mix(vec3(0.36, 0.30, 0.22), vec3(0.54, 0.47, 0.36), a.a);
    return c * (1.0 - 0.72 * smoothstep(0.25, 0.8, gap)) * (1.0 + 0.16 * smoothstep(0.02, 0.2, gap));
  }
  // La paroi, dans son plan : le long, et en hauteur (les bancs penchent un peu).
  vec3 an = abs(vUp);
  bool along = an.x > an.y;
  float h = along ? vGround.y : vGround.x, z = vGround.z - 0.014 * vGround.x + 0.006 * vGround.y;
  vec2 q = vec2(h, z);
  // Les bancs : des laminations fines, une teinte par banc, de grands pans plus ou moins patinés.
  float bed = texture2D(uNoise, vec2(h / 160.0, z / 7.3)).g, fine = texture2D(uNoise, vec2(h / 23.0, z / 0.9 + 0.2)).r;
  float old = texture2D(uNoise, q / 61.0 + 0.3).r;
  c = mix(vec3(0.545, 0.49, 0.405), vec3(0.775, 0.725, 0.64), clamp(0.5 + 1.0 * (bed - 0.5) + 1.2 * (fine - 0.5), 0.0, 1.0));
  c *= mix(vec3(0.86, 0.85, 0.845), vec3(1.03), smoothstep(0.35, 0.62, old));
  // Le grain et les éclats, éclairés par le vrai soleil : la normale du détail, dans le plan de la paroi. Deux relevés du bruit, décalés, font la pente
  // d'une cassure plus large ; les éclats y sont en crêtes.
  vec4 chip = texture(uDetail, vec3(q / 2.7, 3.0)), grit = texture(uDetail, vec3(mat2(0.8, 0.6, -0.6, 0.8) * q / 0.74, 3.0));
  vec2 toward = along ? vec2(${sun[1].toFixed(4)}, ${sun[2].toFixed(4)}) : vec2(${sun[0].toFixed(4)}, ${sun[2].toFixed(4)});
  vec2 b0 = q / vec2(9.0, 6.4) + 0.013 * chip.ba, b1 = b0 + normalize(toward) * vec2(0.011, 0.0155);
  float r0 = texture2D(uNoise, b0).g, r1 = texture2D(uNoise, b1).g;
  float hackle = abs(r0 - 0.5) - abs(r1 - 0.5);
  vec2 sl = (chip.ba - 0.5) * 1.5 + (grit.ba - 0.5) * 1.3;
  float shade = 1.0 + 1.15 * dot(sl, toward) + 0.55 * (chip.r - 0.5) + 0.75 * (grit.r - 0.5) + 1.8 * hackle + 0.22 * smoothstep(0.56, 0.5, abs(r0 - 0.5) + 0.5) * (grit.g - 0.75);
  // À l'ombre aussi, une facette se distingue de sa voisine : le ciel est plus clair du côté du couchant.
  shade *= 1.0 + 0.34 * dot(vUp.xy, vec2(${(sun[0] / Math.hypot(sun[0], sun[1])).toFixed(4)}, ${(sun[1] / Math.hypot(sun[0], sun[1])).toFixed(4)})) + 0.5 * (vUp.z - 0.12);
  return c * clamp(shade, 0.42, 1.5);
}`,
  }), { uCracks: { value: cracks }, uFloor: { value: floor }, uFloorBox: { value: new THREE.Vector4(FLOOR_BOX.x0, FLOOR_BOX.y0, 1 / (FLOOR_BOX.x1 - FLOOR_BOX.x0), 1 / (FLOOR_BOX.y1 - FLOOR_BOX.y0)) } });
  const extent = ribbonExtent(flat, 0, 4);
  await breathe();
  const ribbons = await ribbonTilesLater(flat, 0, extent, { ground: cover, tile: 63, step: 1 }, material.material);
  const terrain = await terrainTilesLater(flat, [extent], PIT, { ground: cover, cell: 2, tile: 64 }, material.terrain);
  fitLod(terrain, (x, y) => flat.terrain.height(x, y), 2, 0.62);
  scene.addGround(
    material,
    terrain,
    [...ribbons, ...rippleTiles(map, material.fine)],
    farLand(flat, PIT, {
      height: (x, y) => {
        const r = Math.hypot(x, y);
        const t = smooth(420, 1500, r);
        return benches(clamp(x, PIT.x0, PIT.x1), clamp(y, PIT.y0, PIT.y1)) * (1 - t) + t * (34 + 46 * fbm(x / 520 + 1.3, y / 520, 4, 993)) + smooth(1400, 5200, r) * (170 * (0.35 + fbm(x / 1700 + 4, y / 1700, 4, 994)));
      },
      ground: (x, y, z, slope, out) => {
        cover(x, y, z, slope * 0.8, out);
        // La garrigue au loin : herbe sèche et taches de bois.
        const far = smooth(440, 600, Math.hypot(x, y)), wood = smooth(-0.02, 0.2, fbm(x / 260, y / 260, 4, 995)) * 0.8;
        const rock = 0.8 * smooth(0.4, 0.75, slope + 0.2 * fbm(x / 120, y / 120, 3, 996));
        for (let i = 0; i < 8; i++) out[i] *= 1 - far;
        out[R] += far * rock;
        out[G] += far * (1 - rock) * wood;
        out[M] += far * (1 - rock) * (1 - wood) * 0.85;
        out[D] += far * (1 - rock) * (1 - wood) * 0.15;
      },
      ao: (x, y) => 1 - 0.5 * smooth(440, 600, Math.hypot(x, y)) * smooth(-0.02, 0.2, fbm(x / 260, y / 260, 4, 995)),
      radius: 7500, rings: 40, around: 240,
    }, material.terrain),
  );
  await breathe();
  const cliffs = new CliffLayer(flat, map.faces, map.merlons, material.material, sky.direction, (x, y) => roadDistance(map, x, y));
  scene.add(cliffs);
  await breathe();
  const leaf = new ScrubLayer(map.scrubs, { sun: sky.direction, sunColor: 0xffd29a, ambient: sky.ambient, tints: [0xb9ad7c, 0xd8c48c, 0xa29c6c], reach: q === 'low' ? 200 : 300 });
  scene.add(leaf);
  if (q !== 'low') {
    scene.add(new GrassLayer(map.groundModel, {
      radius: q === 'high' ? 56 : 42, chunk: 8, perChunk: q === 'high' ? 130 : 72, tint: 0xf2dca6, uniforms: leaf.uniforms, sparse: q !== 'high',
      kinds: [{ cell: CELL.dead, width: 0.5, height: 0.4 }, { cell: CELL.tall, width: 0.5, height: 0.55 }, { cell: CELL.heather, width: 0.6, height: 0.34 }],
      pick: (x, y, _s, r, slope) => {
        if (slope > 0.7) return null;
        const n = fbm(x / 27, y / 27, 3, 991) + 0.5 * fbm(x / 80, y / 80, 2, 992) + 0.1;
        if (r > 0.25 + 0.7 * smooth(-0.35, 0.3, n)) return null;
        return r < 0.4 ? { kind: 0, scale: 0.6 + r } : r < 0.75 ? { kind: 1, scale: 0.5 + 0.5 * hash2(Math.floor(x * 5), Math.floor(y * 5), 2) } : { kind: 2, scale: 0.8 };
      },
    }));
    const glsl = `vec2 driftAt(vec2 p) { vec2 a = smoothstep(vec2(${FLOOR.x0.toFixed(1)}, ${FLOOR.south.toFixed(1)}), vec2(${(FLOOR.x0 + 40).toFixed(1)}, ${(FLOOR.south + 40).toFixed(1)}), p) * smoothstep(vec2(${FLOOR.x1.toFixed(1)}, ${FLOOR.y1.toFixed(1)}), vec2(${(FLOOR.x1 - 40).toFixed(1)}, ${(FLOOR.y1 - 40).toFixed(1)}), p); return vec2(0.0, a.x * a.y); }`;
    const common = { wind: [3.4, 1.7] as const, sun: sky.direction, color: 0xdccaa6, shine: 0.6, glsl };
    scene.add(new DriftLayer({ ...common, count: q === 'high' ? 90 : 56, reach: 90, alpha: 0.3, size: [15, 2.6], rise: 1.1, near: 14 }));
    scene.add(new DriftLayer({ ...common, wind: [1.6, 0.8], count: q === 'high' ? 44 : 28, reach: 260, alpha: 0.24, size: [64, 15], rise: 7, near: 50 }));
  }
  scene.add({ dispose: () => [cracks, floor].forEach((t) => t.dispose()) });
  const props = propLayer(map.props);
  scene.add(props);
  scene.setProps(props.set);
  return scene;
}
