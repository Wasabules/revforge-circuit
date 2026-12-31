// Le décor du Bac à sable : une plaine de sable en plein soleil, des pistes d'enrobé peintes de couleurs vives, des ballons captifs au-dessus de chaque coin
// pour savoir de loin où l'on va, des mésas à l'horizon.
import type { GroundName } from '#revforge';
import type { V3 } from '../../cars/kit/vec.ts';
import { newSample } from '../kit/build.ts';
import { areaDistance, areasGlsl } from '../kit/areas.ts';
import { fbm, hash2, smooth } from '../kit/num.ts';
import type { GroundSample, MapSceneOptions, Trail } from '../types.ts';
import { BaseScene, breathe } from '../scene/base.ts';
import { flag, grandstand } from '../scene/buildings.ts';
import { Decor, paint } from '../scene/decor.ts';
import { CELL } from '../scene/foliage.ts';
import { GRASS_KINDS, GrassLayer } from '../scene/grass.ts';
import { groundMaterial, lookIndex } from '../scene/groundMaterial.ts';
import { farLand, ribbonExtent, ribbonTilesLater, terrainTilesLater } from '../scene/groundMesh.ts';
import { fitLod } from '../scene/lod.ts';
import { PlantLayer } from '../scene/plants.ts';
import { propLayer } from '../scene/props.ts';
import { FenceLayer, tyreWall } from '../scene/roadside.ts';
import { Sky } from '../scene/sky.ts';
import { arch, balloon, bowlTiles, groundText, marker, rampSides, rampTile, sign } from './build.ts';
import { dunes, paved, type BacMap } from './map.ts';
import { GATES, SLALOM_LINE } from './objects.ts';
import { AREA, AREAS, AVENUE, BANDS, BAND_LIST, BOX, CORE, DUNES, DUNE_TILES, GOAL, LANES, LINE, LOOP, PAD, PITCH, RAMPS, TRACK, bandY } from './plan.ts';
import { ARCHES, MARKERS, SIGNS, TONES } from './signs.ts';

const f = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(+v.toFixed(5)));
/** Une couleur sRVB, en linéaire, pour le nuanceur. */
const vec = (hex: number): string => `vec3(${[16, 8, 0].map((k) => (((hex >> k) & 255) / 255) ** 2.2).map((v) => v.toFixed(4)).join(', ')})`;

/** Ce que lèvent les roues : le sable vole clair, la neige blanche, la glace à peine ; les bandes de gravier et d'herbe gardent ce que le jeu en fait. */
class BacScene extends BaseScene {
  constructor(sky: Sky, options: MapSceneOptions, private readonly map: BacMap) {
    super(sky, options);
  }
  private readonly under: GroundSample = newSample();
  private readonly sand: Trail = { dust: [0.84, 0.68, 0.45], chip: [0.62, 0.47, 0.28], track: [0.4, 0.29, 0.16], puff: 1.6, mark: 0.85 };
  private readonly snow: Trail = { dust: [0.86, 0.89, 0.93], chip: [0.82, 0.86, 0.9], track: [0.52, 0.59, 0.68], puff: 1.1, mark: 0.9 };
  private readonly ice: Trail = { dust: [0.86, 0.9, 0.94], chip: [0.72, 0.8, 0.86], track: [0.6, 0.68, 0.74], puff: 0.16, mark: 0.4 };
  trail(x: number, y: number, surface: GroundName): Trail | null {
    const s = this.map.ground(x, y, this.under);
    if (s.ice) return this.ice;
    if (s.snow) return this.snow;
    return surface === 'gravel' && paved(x, y) > 0 ? this.sand : null;
  }
}

export async function bacScene(map: BacMap, options: MapSceneOptions): Promise<BaseScene> {
  const q = options.quality;
  const sky = new Sky({
    azimuth: -128, elevation: 37, sun: 0xfff1d8, sunPower: 3.7, glow: 0xffe9c4, glowPower: 0.4,
    zenith: 0x1f62b4, mid: 0x74b0e2, horizon: 0xe6e4d6, bounce: 0xa8957a,
    clouds: { cover: 0.56, soft: 0.1, light: 0xffffff, dark: 0xb9bcc6, scale: 1.2, alpha: 1, high: 0.3 },
    ambient: 0.9, fog: { color: 0xe2ddcd, density: 0.00026 }, exposure: 0.98,
  }, options.shadows ?? q);
  const scene = new BacScene(sky, options, map);
  const ground = map.groundModel;
  const at = (x: number, y: number): V3 => [x, y, ground.height(x, y)];

  // ── Ce qui est debout ──
  const d = new Decor(240);
  // Chaque mur de pneus montre sa face au terrain.
  for (const w of map.walls) if (w.kind === 'tyres') {
    let turn = 0;
    for (let i = 0; i + 1 < w.points.length; i++) {
      const [ax, ay] = w.points[i], [bx, by] = w.points[i + 1];
      turn += (bx - ax) * (PITCH.y - ay) - (by - ay) * (PITCH.x - ax);
    }
    tyreWall(d, w, turn > 0 ? 1 : -1);
  }
  for (const r of map.ramps) rampSides(d, r);
  for (const a of ARCHES) arch(d, ground, a);
  for (const s of SIGNS) sign(d, ground, s);
  for (const m of MARKERS) marker(d, m);
  goals(d);
  // Les ballons captifs, un par coin de la carte.
  const cream = 0xf4efe0;
  for (const [x, y, z, r, tones] of [
    [-62, 134, 52, 10, [TONES.place, cream]], [-300, 128, 46, 9, [TONES.slalom, cream]], [262, 160, 44, 9, [TONES.ball, cream]], [150, -140, 62, 11, [TONES.giant, 0xf2b61f]],
    [-250, -56, 40, 8, [TONES.jumps, cream]], [-180, -280, 50, 10, [TONES.grip, cream]], [170, -262, 46, 9, [TONES.pad, 0xf2b61f]], [1850, 96, 60, 14, [TONES.giant, cream]],
    [-1800, 92, 52, 12, [TONES.track, cream]], [-392, 372, 58, 11, [TONES.track, 0xe0483a]], [560, 150, 48, 10, [TONES.track, cream]],
  ] as const) balloon(d, x, y, z, r, tones, ground.height(x, y));
  for (const s of map.stands) {
    grandstand(d, [s.x, s.y, 0], s.heading, { l: s.l, rows: s.rows, roof: true, seed: s.seed, fill: 0.7, seat: s.seat, accent: s.seat });
  }
  // Des drapeaux : la ligne de départ, le bout des sauts, le belvédère.
  const [sx] = map.track.point(0, 0);
  for (const [k, tone] of [TONES.place, TONES.slalom, TONES.jumps, TONES.grip, TONES.pad].entries()) {
    flag(d, at(sx - 8 + 4 * k, 21.4), 0.5, 7.5, [tone, cream]);
    flag(d, at(-548, LANES.big - 10 + 5 * k), 0.4, 6.5, [tone, cream]);
  }

  // ── Ce qui est peint au sol ──
  const white = paint(0xe9e6da, 0.8), yellow = paint(0xe9b52a, 0.8);
  d.fine = false;
  for (let k = 1; k < 34; k++) if (k !== 17) {
    const big = k % 5 === 0;
    groundText(d, String(100 * k), LINE.x0 + 100 * k + (big ? 16 : 9), -9, 0, big ? 5.4 : 3, white, 2.2);
  }
  BAND_LIST.forEach((b) => {
    const c = b.id === 'snow' || b.id === 'ice' ? paint(0x2a5f8c, 0.8) : white;
    groundText(d, b.fr, BANDS.x1 + 13, bandY(b.id), Math.PI, 1.5, white, 1.5);
    for (const x of [BANDS.x1 - 60, BANDS.x1 - 190]) groundText(d, b.fr, x, bandY(b.id), Math.PI, b.fr.length > 9 ? 1.25 : 2.2, c, 2);
  });
  groundText(d, 'DÉPART', sx - 22, TRACK.y, 0, 2.6, yellow, 2, 0.03);
  groundText(d, '< SLALOM', -128, 40, Math.PI / 2, 2.4, yellow);
  groundText(d, 'BALLON >', 128, 40, Math.PI / 2, 2.4, yellow);
  groundText(d, 'LE MUR', 0, 138, Math.PI / 2, 4.5, white);
  groundText(d, 'DOMINOS >', 98, 158, 0, 1.6, yellow);
  for (const r of RAMPS) if (r.id !== 'mur') {
    const c = Math.cos(r.heading), n = Math.sin(r.heading), arrows = r.id === 'geant' ? 5 : 3;
    for (let k = 0; k < arrows; k++) groundText(d, '>', r.x - c * (34 + 14 * k), r.y - n * (34 + 14 * k), r.heading + Math.PI / 2, 5, paint(r.tone, 0.8), 0.7);
  }
  scene.add(d.build({ far: 2600, near: q === 'low' ? 110 : 220 }));
  const nets = new FenceLayer();
  for (const side of [-1, 1]) {
    const x0 = PITCH.x + side * PITCH.hx, x1 = x0 + side * GOAL.depth;
    nets.add([[x0, PITCH.y - GOAL.half, 0], [x1, PITCH.y - GOAL.half, 0], [x1, PITCH.y + GOAL.half, 0], [x0, PITCH.y + GOAL.half, 0]], 1.3, 3.4);
  }
  scene.add({ object: nets.finish().object, dispose: () => nets.dispose() });
  await breathe();

  // ── Le sol ──
  const D = lookIndex('dirt'), M = lookIndex('meadow'), R = lookIndex('rock');
  const cover = (x: number, y: number, z: number, slope: number, out: Float32Array): void => {
    out.fill(0);
    const wild = smooth(0.05, 0.4, fbm(x / 110, y / 110, 3, 1220)) * smooth(10, 60, Math.min(paved(x, y), 200)) * (1 - smooth(0.12, 0.3, slope));
    out[R] = smooth(0.75, 1.1, slope);
    out[M] = 0.85 * wild * (1 - out[R]);
    out[D] = 1 - out[M] - out[R];
    void z;
  };
  const material = groundMaterial({
    ambient: sky.ambient,
    palette: {
      asphalt: [0x56585c, 0x6b6d70, 0.88], concrete: [0x9a968c, 0xb3aea2, 0.88], gravel: [0x86807a, 0xa8a196, 0.95], dirt: [0xcaa873, 0xe2c896, 0.97],
      grass: [0x4f7a35, 0x6f9446, 0.97], meadow: [0xa3935a, 0xc4b478, 0.97], rock: [0xa8704e, 0xcf9a72, 0.92], kerb: [0x8a8a86, 0x8a8a86, 0.7],
    },
    wear: 0.12, kerb: [0xc4262b, 0xf0ede2],
    glsl: `${areasGlsl(AREAS)}\nfloat gZone, gEdge;`,
    areas: areasCode(), paint: paintCode(map),
  });
  const extents = [ribbonExtent(ground, 0, 3)];
  const ribbons = await ribbonTilesLater(map.plain, 0, extents[0], { ground: cover, gum: (s) => (s > 280 ? 0.4 : 0) }, material.material);
  // Le creux des dunes est un peu plus sombre que leurs crêtes : en plein soleil, on ne les verrait pas venir.
  const ao = (x: number, y: number): number => {
    const h = dunes(x, y);
    return h > 0 ? 1 - 0.34 * smooth(0, 0.5, h / DUNES.height) * (1 - smooth(0.35, 0.95, h / DUNES.height)) - 0.1 * (1 - smooth(0, 0.6, h / DUNES.height)) : 1;
  };
  const style = (cell: number, tile: number) => ({ ground: cover, cell, tile, ao });
  const waves = await terrainTilesLater(map.plain, extents, DUNE_TILES, style(2, 64), material.terrain);
  fitLod(waves, (x, y) => map.plain.terrain.height(x, y), 2, 0.7);
  const tiles = [
    ...waves,
    ...(await terrainTilesLater(map.plain, extents, { x0: DUNE_TILES.x0, x1: DUNE_TILES.x1, y0: BOX.y0, y1: DUNE_TILES.y0 }, style(4, 64), material.terrain)),
    ...(await terrainTilesLater(map.plain, extents, { x0: DUNE_TILES.x0, x1: DUNE_TILES.x1, y0: DUNE_TILES.y1, y1: BOX.y1 }, style(4, 64), material.terrain)),
    ...(await terrainTilesLater(map.plain, extents, { x0: CORE.x0, x1: DUNE_TILES.x0, y0: BOX.y0, y1: BOX.y1 }, style(4, 64), material.terrain)),
    ...(await terrainTilesLater(map.plain, extents, { x0: DUNE_TILES.x1, x1: CORE.x1, y0: BOX.y0, y1: BOX.y1 }, style(4, 64), material.terrain)),
    ...(await terrainTilesLater(map.plain, extents, { x0: BOX.x0, x1: CORE.x0, y0: BOX.y0, y1: BOX.y1 }, style(8, 32), material.terrain)),
    ...(await terrainTilesLater(map.plain, extents, { x0: CORE.x1, x1: BOX.x1, y0: BOX.y0, y1: BOX.y1 }, style(8, 32), material.terrain)),
  ];
  await breathe();
  const reliefs = [...map.ramps.map((r, k) => rampTile(ground, r, k, material.fine)), ...bowlTiles(ground, map.bowl, map.ramps.length, material.fine)];
  scene.addGround(material, tiles, [...ribbons, ...reliefs], farLand(map.plain, BOX, {
    height: (x, y) => {
      const e = Math.hypot(Math.max(0, Math.abs(x) - BOX.x1), Math.max(0, Math.abs(y) - BOX.y1));
      // Des mésas : un bruit mis en terrasses, à pic au bord, plat au sommet.
      const n = fbm(x / 1500 + 3.1, y / 1500, 4, 1230), mesa = smooth(0.1, 0.17, n) * 130 + smooth(0.24, 0.3, n) * 110 + smooth(0.36, 0.41, n) * 80;
      return 5 * fbm(x / 420, y / 420, 3, 1231) + smooth(420, 1500, e) * mesa * (0.75 + 0.5 * fbm(x / 600, y / 600, 2, 1232));
    },
    ground: (x, y, z, slope, out) => {
      cover(x, y, z, slope * 2.2, out);
    },
    radius: 9500, rings: 64, around: 420,
  }, material.terrain));
  await breathe();

  // ── Ce qui pousse ──
  const leaf = new PlantLayer(map.plants, { near: q === 'low' ? 24 : q === 'high' ? 66 : 40, middle: q === 'low' ? 60 : q === 'high' ? 160 : 100, far: 1500, sun: sky.direction, sunColor: 0xffeecb, ambient: sky.ambient, tints: { bush: 0xd8cfa0 } });
  scene.add(leaf);
  const s = newSample();
  scene.add(new GrassLayer(map.plain, {
    radius: q === 'high' ? 56 : q === 'low' ? 30 : 40, chunk: 8, perChunk: q === 'high' ? 130 : q === 'low' ? 50 : 90, tint: 0xf0dca4, uniforms: leaf.uniforms, sparse: q !== 'high',
    kinds: [...GRASS_KINDS.slice(0, 2), { cell: CELL.dead, width: 0.5, height: 0.42 }],
    pick: (x, y, _s, r) => {
      if (areaDistance(AREAS[AREA.grass], x, y) < -0.4) return { kind: r < 0.8 ? 0 : 1, scale: 0.35 + 0.4 * r };
      const n = fbm(x / 110, y / 110, 3, 1220);
      if (n < 0 || r > 0.5 * smooth(0, 0.45, n) || paved(x, y) < 6) return null;
      map.plain.sample(x, y, s);
      return Math.abs(ground.height(x, y) - s.height) > 0.01 ? null : { kind: 2, scale: 0.6 + 0.6 * hash2(Math.floor(x * 5), Math.floor(y * 5), 3) };
    },
  }));
  const props = propLayer(map.props);
  scene.add(props);
  scene.setProps(props.set);
  return scene;
}

/** Les cadres des deux buts. */
function goals(d: Decor): void {
  const white = paint(0xf4f2ea, 0.5), g = GOAL.half;
  for (const side of [-1, 1]) {
    const x0 = PITCH.x + side * PITCH.hx, x1 = x0 + side * GOAL.depth, y = PITCH.y, z = 3.4;
    d.world();
    for (const v of [-g, g]) {
      d.bar([x0, y + v, 1.2], [x0, y + v, z], 0.18, white, 8);
      d.bar([x1, y + v, 1.2], [x1, y + v, z], 0.12, white);
      d.bar([x0, y + v, z], [x1, y + v, z], 0.12, white);
    }
    d.bar([x0, y - g, z], [x0, y + g, z], 0.18, white, 8);
    d.bar([x1, y - g, z], [x1, y + g, z], 0.12, white);
    d.frame([x0, y, 0], side < 0 ? Math.PI / 2 : -Math.PI / 2);
    d.box(-3.4, -0.1, z + 0.1, 3.4, 0.1, z + 1.7, paint(TONES.ball, 0.6), '');
    d.text('BUT', -1.7, -0.115, z + 0.4, 1, white, { align: 'center' });
    d.text('GOAL', 1.6, -0.115, z + 0.45, 0.8, white, { align: 'center' });
  }
  d.world();
}

/**
 * Les matières des aires. `gZone` : l'aire où l'on est (−1 : aucune ; à partir de 100 : un relief) ; `gEdge` : la distance à son bord, négative dedans.
 * `e`, lui, reste à peine négatif : au-delà de −0,3, le matériau dessine les bandes rugueuses des bords de route.
 */
function areasCode(): string {
  const parts = AREAS.map((a, k) => {
    const xs = a.shapes.flatMap((s) => (s.kind === 'rect' ? [s.x - s.hx, s.x + s.hx] : [s.x - s.r, s.x + s.r])), ys = a.shapes.flatMap((s) => (s.kind === 'rect' ? [s.y - s.hy, s.y + s.hy] : [s.y - s.r, s.y + s.r]));
    const m = 4 + (a.fillet ?? 0) / 2, loose = a.look !== 'asphalt';
    return `
    if (gp.x > ${f(Math.min(...xs) - m)} && gp.x < ${f(Math.max(...xs) + m)} && gp.y > ${f(Math.min(...ys) - m)} && gp.y < ${f(Math.max(...ys) + m)}) {
      float D = area${k}(gp), A = clamp(0.5 - D / max(1.2 * texel, 1e-3), 0.0, 1.0);
      if (A > 0.0) {
        for (int i = 0; i < 8; i++) wMat[i] = mix(wMat[i], i == ${lookIndex(a.look)} ? 1.0 : 0.0, A);
        ${loose && a.look !== 'concrete' ? 'e = 60.0;' : `if (D < gEdge || gZone >= ${AREA.dry}.0) gEdge = D; e = -0.2; s = gp.x; d = gp.y; line = 1e3;`}
        ${k === AREA.trap ? `wMat[${lookIndex('gravel')}] = 0.5 * A; wMat[${lookIndex('dirt')}] = max(wMat[${lookIndex('dirt')}], 0.5 * A);` : ''}
        gZone = ${k}.0;
        ${a.wet ? 'wet = max(wet, A * (0.65 + 0.35 * smoothstep(0.35, 0.6, n1.r)));' : ''}
      }
    }`;
  }).join('');
  return `
  gZone = -1.0;
  gEdge = e;
  if (vRoad.w > 999.5) gZone = 100.0 + floor(vRoad.w - 999.5);
  else {${parts}
  }
  // La gomme : au rond, le long des cercles ; sur la ligne droite, là où l'on démarre et où l'on freine.
  if (gZone == ${AREA.south}.0) {
    float r = length(gp - vec2(${f(PAD.x)}, ${f(PAD.y)}));
    rubber += 0.75 * smoothstep(0.42, 0.75, texture2D(uNoise, vec2(r / 2.1, atan(gp.y - ${f(PAD.y)}, gp.x - ${f(PAD.x)}) * 0.6)).a) * smoothstep(58.0, 50.0, r) * smoothstep(9.0, 16.0, r);
  } else if (gZone >= 0.0 && gZone < 3.0) {
    float ends = smoothstep(1050.0, 1500.0, abs(gp.x));
    rubber += 0.6 * ends * smoothstep(0.45, 0.72, texture2D(uNoise, vec2(gp.x / 41.0, gp.y / 2.3)).a) * smoothstep(14.0, 8.0, abs(gp.y));
  }`;
}

/** La peinture : `paint`, sa part ; `paintTone`, sa couleur. Les deux se lisent au même point, l'une après l'autre. */
function paintCode(map: BacMap): string {
  const n = RAMPS.length;
  const [sx] = map.track.point(0, 0);
  const lips = RAMPS.map((r) => {
    const i = r.knots.findIndex((k, j) => j + 1 < r.knots.length && r.knots[j + 1][0] - k[0] < 0.2);
    return i < 0 ? -100 : r.knots[i][0];
  });
  const list = (name: string, v: readonly string[], type: string): string => `const ${type} ${name}[${v.length}] = ${type}[${v.length}](${v.join(', ')});`;
  // Les cibles peintes sous ce qu'on renverse : centre, rayon.
  const targets = [[0, 88, 9], [-30, 86.5, 8], [30, 86.5, 8], [60, 84, 6], [86, 84, 6], [115, 84, 6], [420, LANES.big, 7], [264, LANES.middle, 7], [-356, LANES.middle, 6]];
  return `
${list('RTONE', RAMPS.map((r) => vec(r.tone)), 'vec3')}
${list('RLIP', lips.map(f), 'float')}
${list('RHALF', RAMPS.map((r) => f(r.half)), 'float')}
${list('TARGET', targets.map((t) => `vec3(${t.map(f).join(', ')})`), 'vec3')}
${list('GATE', GATES.map((g) => `vec3(${f(g.x)}, ${f(g.y)}, ${f(g.width)})`), 'vec3')}
vec3 gTone;
const vec3 WHITE = vec3(0.80, 0.79, 0.74), YELLOW = vec3(0.80, 0.46, 0.035), RED = ${vec(0xc4262b)}, INK = vec3(0.05, 0.055, 0.06);
/** Pose une couleur par-dessus : la part, puis la teinte. */
void coat(inout float p, float a, vec3 tone) { if (a > 0.0) { gTone = p > 0.0 ? mix(gTone, tone, a) : tone; p = max(p, a); } }
float paint(float s, float d, float e) {
  vec2 g = vGround.xy;
  float p = 0.0;
  gTone = WHITE;
  if (gZone >= 100.0) {
    int k = int(gZone - 99.5);
    if (k >= ${n}) {
      // La cuvette : des anneaux clairs de plus en plus serrés, la crête en damier.
      float a = vRoad.y;
      coat(p, 0.8 * inside(s, 70.0, 78.0) * step(0.5, dash(a * 14.0, 0.5)), RED);
      coat(p, 0.85 * inside(s, 70.0, 78.0) * (1.0 - step(0.5, dash(a * 14.0, 0.5))), WHITE);
      for (int i = 0; i < 4; i++) coat(p, bar(s - (44.0 + 7.0 * float(i)), 0.14) * dash(a * 24.0, i == 3 ? 1.0 : 0.55), i == 3 ? WHITE : YELLOW);
      return p;
    }
    float h = RHALF[k], lip = RLIP[k];
    float up = k == ${RAMPS.findIndex((r) => r.id === 'mur')} ? step(0.5, dash(d / 9.0, 0.5)) : dash((s + abs(d) * 0.7) / 5.0, 0.5);
    coat(p, 0.9, mix(RTONE[k], mix(RTONE[k], WHITE, 0.55), up));
    if (lip < 0.0 || s > lip + 0.5) { if (k != ${RAMPS.findIndex((r) => r.id === 'mur')}) { p = 0.0; coat(p, 0.88, mix(RTONE[k] * 0.55, RTONE[k] * 0.9, dash(s / 6.0, 0.5))); } }
    coat(p, 0.95 * inside(s, lip - 1.6, lip + 0.1), mix(YELLOW, INK, step(0.5, dash(d / 1.6, 0.5))));
    coat(p, inside(abs(d), h - 0.4, h + 1.0), WHITE);
    return p;
  }
  if (gZone < 0.0) {
    // Le circuit, hors des aires.
    coat(p, bar(gEdge + 0.28, 0.09), WHITE);
    if (gEdge < 0.1) coat(p, bar(d, 0.07) * dash(s / 12.0, 0.33), WHITE);
    return p;
  }
  if (gZone < 2.5) {
    // La ligne droite et ses deux bouts.
    float mid = step(abs(g.x), ${f(LINE.x1)});
    float hot = step(${f(LINE.x1 - 500)}, abs(g.x)) * mid;
    coat(p, bar(abs(g.y) - ${f(LINE.half - 0.9)}, 0.45) * hot * step(-1.6, gEdge), mix(WHITE, RED, step(0.5, dash(g.x / 20.0, 0.5))));
    coat(p, bar(gEdge + 0.35, 0.13) * (1.0 - hot * step(abs(g.y), 17.1)), WHITE);
    float cross100 = abs(fract((g.x + ${f(-LINE.x0)}) / 100.0 + 0.5) - 0.5) * 100.0, cross500 = abs(fract((g.x + ${f(-LINE.x0)}) / 500.0 + 0.5) - 0.5) * 500.0;
    coat(p, bar(cross100, 0.3) * step(12.0, abs(g.y)) * step(abs(g.y), 16.4) * step(abs(g.x), 1650.0), WHITE);
    coat(p, max(bar(cross500 - 1.2, 0.5), bar(cross500 + 1.2, 0.5)) * step(abs(g.x), 1650.0) * step(abs(g.y), 16.0), WHITE);
    // Au milieu : la voie du circuit, bordée de jaune ; ailleurs, l'axe.
    float lap = step(-478.0, g.x) * step(g.x, 262.0);
    coat(p, bar(g.y, 0.12) * dash(g.x / 18.0, 0.4) * (1.0 - lap) * mid, WHITE);
    coat(p, (bar(g.y - ${f(TRACK.y - TRACK.half)}, 0.14) + bar(g.y - ${f(TRACK.y + TRACK.half)}, 0.14)) * lap * dash(g.x / 6.0, 0.6), YELLOW);
    // Le départ : un damier.
    vec2 c = vec2(g.x - ${f(sx)}, g.y - ${f(TRACK.y)});
    if (c.x > 0.0 && c.x < 3.25 && abs(c.y) < 6.5) { vec2 w = floor(c / 0.8125); coat(p, 0.95, mod(w.x + w.y, 2.0) < 0.5 ? WHITE : INK); }
    // Les flèches du demi-tour.
    float r = length(g - vec2(${f(LOOP.x)}, 0.0));
    if (g.x < ${f(LINE.x0 + 20)}) coat(p, bar(r - 34.0, 0.16) * dash(atan(g.y, g.x - ${f(LOOP.x)}) * 12.0, 0.5), YELLOW);
    return p;
  }
  if (gZone < 3.5) {
    vec2 b = abs(g - vec2(${f(PITCH.x)}, ${f(PITCH.y)}));
    if (b.x < ${f(PITCH.hx + GOAL.depth)} && b.y < ${f(PITCH.hy)}) {
      // Le terrain de ballon : peint en vert d'eau, ses lignes.
      float lines = max(bar(length(b) - 9.0, 0.16), bar(b.x, 0.16));
      lines = max(lines, bar(max(b.x - ${f(PITCH.hx - 1)}, b.y - ${f(PITCH.hy - 1)}), 0.16));
      lines = max(lines, bar(max(${f(PITCH.hx - 13)} - b.x, b.y - 14.0), 0.16) * step(b.x, ${f(PITCH.hx - 0.8)}));
      coat(p, 0.8, mix(vec3(0.03, 0.22, 0.21), vec3(0.045, 0.29, 0.27), dash(g.x / 16.0, 0.5)));
      coat(p, lines, WHITE);
      return p;
    }
    coat(p, bar(gEdge + 0.4, 0.12), WHITE);
    if (abs(g.x) < ${f(AVENUE.half)} && g.y < 60.0) coat(p, bar(g.x, 0.1) * dash(g.y / 9.0, 0.4), YELLOW);
    if (g.x < -152.0) {
      // Le slalom : la trace à suivre, d'un côté puis de l'autre de chaque plot ; les portes : une bande qui les relie, un trait entre leurs quilles.
      float u = (${f(SLALOM_LINE.x0)} - g.x) / ${f(SLALOM_LINE.step)};
      if (u > -1.0 && u < ${f(SLALOM_LINE.n)}) {
        float way = 3.3 * cos(3.14159265 * u);
        coat(p, bar(g.y - ${f(SLALOM_LINE.y)} - way, 0.13) * dash(g.x / 3.0, 0.55), YELLOW);
      }
      for (int i = 0; i < ${GATES.length}; i++) coat(p, bar(g.x - GATE[i].x, 0.25) * step(abs(g.y - GATE[i].y), 0.5 * GATE[i].z), i == ${GATES.length - 1} ? RED : YELLOW);
    }
    if (g.y > 150.0) {
      coat(p, 0.7 * step(abs(gEdge + 1.5), 0.9), ${vec(TONES.place)});
      coat(p, bar(gEdge + 0.4, 0.12), WHITE);
    }
  } else if (gZone < 4.5) {
    // Les couloirs de sauts.
    coat(p, bar(gEdge + 0.4, 0.12), WHITE);
    float y = abs(g.y - ${f(LANES.small)}) < 9.0 ? g.y - ${f(LANES.small)} : abs(g.y - ${f(LANES.middle)}) < 9.0 ? g.y - ${f(LANES.middle)} : g.y - ${f(LANES.big)};
    coat(p, bar(y, 0.09) * dash(g.x / 10.0, 0.4), WHITE);
  } else if (gZone < 5.5) {
    coat(p, bar(gEdge + 0.4, 0.12), WHITE);
    vec2 c = g - vec2(${f(PAD.x)}, ${f(PAD.y)});
    float r = length(c);
    if (r < 60.0) {
      coat(p, 0.8 * step(r, 5.0), ${vec(TONES.pad)});
${PAD.rings.map((r, i) => `      coat(p, bar(r - ${f(r)}, 0.16)${i % 2 ? ' * dash(atan(c.y, c.x) * ' + f(Math.round(r * 1.2)) + ' / 6.2831853, 0.55)' : ''}, ${i % 2 ? 'YELLOW' : 'WHITE'});`).join('\n')}
      coat(p, max(bar(c.x, 0.1), bar(c.y, 0.1)) * step(8.0, r) * step(r, 55.0) * 0.8, WHITE);
    } else if (abs(g.x) < ${f(AVENUE.half)}) coat(p, bar(g.x, 0.1) * dash(g.y / 9.0, 0.4), YELLOW);
  } else if (gZone > ${f(AREA.snow - 0.5)}) {
    // La neige, la glace : leur couleur, damée par bandes ou veinée.
    bool ice = gZone > ${f(AREA.ice - 0.5)};
    float n = texture2D(uNoise, g / (ice ? 7.0 : 3.1)).b, m = texture2D(uNoise, g / 23.0).g;
    vec3 c = ice ? mix(vec3(0.30, 0.47, 0.58), vec3(0.55, 0.70, 0.78), smoothstep(0.35, 0.7, 0.6 * n + 0.4 * m)) : mix(vec3(0.66, 0.70, 0.75), vec3(0.86, 0.88, 0.90), smoothstep(0.25, 0.7, n));
    if (ice) c = mix(c, vec3(0.78, 0.86, 0.90), 0.6 * smoothstep(0.02, 0.0, abs(texture2D(uNoise, g / 11.0).r - texture2D(uNoise, g / 13.0 + 0.4).g)));
    coat(p, 1.0, c);
  } else {
    // L'enrobé sec ou mouillé : ses bords, son axe.
    coat(p, bar(gEdge + 0.4, 0.12), WHITE);
    coat(p, bar(fract((g.y - ${f(BANDS.top)}) / ${f(BANDS.step)}) * ${f(BANDS.step)} - ${f(BANDS.step / 2)}, 0.09) * dash(g.x / 10.0, 0.4), WHITE);
  }
  for (int i = 0; i < ${targets.length}; i++) {
    float r = length(g - TARGET[i].xy) / TARGET[i].z;
    if (r < 1.05) coat(p, 0.85 * step(r, 1.0), mod(floor(r * 4.0), 2.0) < 0.5 ? RED : WHITE);
  }
  return p;
}
vec3 paintTone(float s, float d, float e) { return gTone; }
`;
}
