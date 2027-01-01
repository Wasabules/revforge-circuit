// Le décor de la Grande Droite : une fin d'après-midi sur une plaine de prés et de champs, le soleil dans le dos, des montagnes au bout de la piste.
import type { V3 } from '../../cars/kit/vec.ts';
import { areasGlsl } from '../kit/areas.ts';
import { fbm, smooth } from '../kit/num.ts';
import { Fields } from '../kit/scatter.ts';
import { groundText } from '../bac/build.ts';
import { BaseScene, breathe } from '../scene/base.ts';
import { controlTower, flag, grandstand, hangar, tent, truck } from '../scene/buildings.ts';
import { Decor, paint } from '../scene/decor.ts';
import { deepen } from '../scene/deep.ts';
import { GRASS_KINDS, GrassLayer } from '../scene/grass.ts';
import { groundMaterial, lookIndex } from '../scene/groundMaterial.ts';
import { terrainTilesLater } from '../scene/groundMesh.ts';
import { PlantLayer } from '../scene/plants.ts';
import { propLayer } from '../scene/props.ts';
import { bakeShade, type ShadeBlock } from '../scene/shade.ts';
import { Sky } from '../scene/sky.ts';
import type { MapSceneOptions } from '../types.ts';
import { bale, brakeBoard, edgePosts, gantry, milestone, turbines } from './build.ts';
import { horizon } from './horizon.ts';
import { BUILDINGS, paved, spine, type RecordMap } from './map.ts';
import { AREAS, BOARDS, BOARDS_Y, BRAKING, FIELD, GANTRIES, LENGTH, LINE, LOOP, NEAR_Y, PADDOCK, ZONE } from './plan.ts';

const f = (v: number): string => (Number.isInteger(v) ? `${v}.0` : String(+v.toFixed(5)));
/** Une couleur sRVB, en linéaire, pour le nuanceur. */
const vec = (hex: number): string => `vec3(${[16, 8, 0].map((k) => (((hex >> k) & 255) / 255) ** 2.2).map((v) => v.toFixed(4)).join(', ')})`;

export async function recordScene(map: RecordMap, options: MapSceneOptions): Promise<BaseScene> {
  const q = options.quality;
  const sky = new Sky({
    azimuth: -118, elevation: 28, sun: 0xffe3bd, sunPower: 3.5, glow: 0xffdcae, glowPower: 0.5,
    zenith: 0x2a62a8, mid: 0x82add6, horizon: 0xe3dccd, bounce: 0x8a8462,
    clouds: { cover: 0.55, soft: 0.13, light: 0xfff6ea, dark: 0xa9adba, scale: 1.05, alpha: 1, high: 0.45 },
    ambient: 0.92, fog: { color: 0xcfd3d6, density: 0.000105 }, exposure: 0.98,
  }, options.shadows ?? q);
  const scene = new BaseScene(sky, options), ground = map.groundModel;
  const at = (x: number, y: number): V3 => [x, y, ground.height(x, y)];

  // ── Ce qui est debout ──
  const d = new Decor(500), blocks: ShadeBlock[] = [];
  for (const g of GANTRIES) gantry(d, ground, g);
  for (const s of BOARDS) for (const side of [-1, 1]) milestone(d, LINE.x0 + s, side * BOARDS_Y, 0);
  for (const way of [1, -1] as const) for (const m of BRAKING) for (const side of [-1, 1]) brakeBoard(d, way * (LINE.x1 - m) - way * 0.5, side * (LINE.half + 4.4), 0, way, m);
  edgePosts(d, ground);
  for (const b of map.bales) bale(d, b.x, b.y, ground.height(b.x, b.y), b.heading);
  const cream = 0xf4efe0;
  let number = 1;
  for (const b of BUILDINGS) {
    const p = at(b.x, b.y);
    if (b.kind === 'stand') grandstand(d, p, b.heading, { l: b.l, rows: 9, roof: true, seed: b.seed, fill: 0.62, seat: [0x1f5f9a, 0xc4262b, 0x12806a][b.seed % 3], accent: [0x1f5f9a, 0xc4262b, 0x12806a][b.seed % 3] });
    else if (b.kind === 'hangar') hangar(d, p, b.heading, { l: b.l, w: b.w, h: b.h, color: [0x7f8b93, 0x8d8c80][b.seed % 2], roof: [0x9aa4a9, 0x9c968a][b.seed % 2], open: 0.55, number: String(number++) });
    else if (b.kind === 'tower') controlTower(d, p, b.heading, { l: b.l, w: b.w, h: b.h, accent: 0x1d3f7a });
    else if (b.kind === 'tent') tent(d, p, b.heading, b.l, [cream, 0x1f5f9a, cream, 0xc4262b][b.seed % 4]);
    else truck(d, p, b.heading, [0xe9e7e0, 0x1d3f7a, 0xc4262b][b.seed % 3], [0x2b2f34, 0xe9e7e0, 0xd8d6cf][b.seed % 3]);
    if (b.h > 5) blocks.push({ x: b.x, y: b.y, heading: b.heading, l: b.l, w: b.w, h: 0.8 * b.h });
  }
  for (let k = 0; k < 6; k++) {
    flag(d, at(PADDOCK.x - 45 + 18 * k, -76), 0.5, 8.5, [[0x1d3f7a, cream], [0xc4262b, cream], [0x12806a, cream]][k % 3]);
    flag(d, at(1186 + 24 * k, 64), 0.5, 8.5, [[0x12806a, cream], [0xf2b61f, cream]][k % 2]);
  }

  // ── Ce qui est peint au sol ──
  const white = paint(0xe6e3d8, 0.8);
  for (const way of [1, -1] as const) {
    const heading = way > 0 ? 0 : Math.PI, side = -way * 5.6, put = (text: string, s: number, h: number): void => groundText(d, text, way * (LINE.x0 + s), side, heading, h, white, 3.2);
    put('DÉPART', 22, 1.15);
    for (let s = 500; s < LENGTH; s += 500) if (s !== ZONE.from && s !== ZONE.to) put(String(s), s + 14, 2.1);
    put('CHRONO', ZONE.from + 22, 1.15);
    put('FREINEZ', ZONE.to + 22, 1);
  }
  scene.add(d.build({ far: 2600, near: q === 'low' ? 110 : 220 }));
  scene.add(turbines(ground));
  await breathe();

  // ── Le sol : l'herbe rase du dégagement, puis des prés et des champs ──
  const G = lookIndex('grass'), M = lookIndex('meadow'), D = lookIndex('dirt');
  const fields = new Fields(11, 2310, 1350);
  const cover = (x: number, y: number, _z: number, _slope: number, out: Float32Array): void => {
    out.fill(0);
    const c = spine(x, y), a = fields.at(x, y), v = fields.value[a.id], n = fbm(x / 120, y / 120, 3, 1351);
    const mown = smooth(120, 62, c), tilled = (v > 0.83 ? 0.9 : 0) * smooth(0, 9, a.edge);
    const ripe = v < 0.3 ? 0.08 : v < 0.62 ? 0.94 : 0.45 + 0.7 * n;
    out[D] = tilled * (1 - mown);
    const rest = 1 - out[D], dry = (1 - mown) * Math.max(0, Math.min(1, ripe * smooth(-2, 9, a.edge))) + mown * (0.12 + 0.3 * smooth(-0.1, 0.4, n));
    out[M] = rest * dry;
    out[G] = rest - out[M];
  };
  const shade = bakeShade(FIELD, 4, map.plants, sky.direction, blocks);
  const material = groundMaterial({
    ambient: sky.ambient,
    palette: {
      // « concrete » est ici la neige des sommets : aucune aire n'est en béton.
      asphalt: [0x4d4f53, 0x616367, 0.88], concrete: [0xd5dbe4, 0xf1f3f6, 0.85], gravel: [0x86807a, 0xa8a196, 0.95], dirt: [0x84694a, 0x9f8360, 0.97],
      grass: [0x4c6a30, 0x69833e, 0.97], meadow: [0xa39350, 0xc7b36c, 0.97], rock: [0x57545a, 0x847e7c, 0.94], kerb: [0x8a8a86, 0x8a8a86, 0.7],
    },
    wear: 0.1, shade, shadeBox: FIELD,
    glsl: areasGlsl(AREAS), areas: areasCode(), paint: PAINT,
  });
  // La carte est plus longue que ce que le ciel laisse voir : la profondeur du sol se resserre devant lui.
  for (const m of [material.material, material.terrain, material.fine]) deepen(m, 'droite');
  const band = (y0: number, y1: number, cell: number) => terrainTilesLater(ground, [], { x0: FIELD.x0, x1: FIELD.x1, y0, y1 }, { ground: cover, cell, tile: 32 }, material.terrain);
  scene.addGround(material, [...(await band(-NEAR_Y, NEAR_Y, 8)), ...(await band(FIELD.y0, -NEAR_Y, 16)), ...(await band(NEAR_Y, FIELD.y1, 16))], []);
  scene.add({ object: await horizon({ ground, material: material.terrain, plain: cover, around: q === 'low' ? 256 : 640, rings: q === 'low' ? 54 : 96, breathe }) });

  // ── Ce qui pousse ──
  const leaf = new PlantLayer(map.plants, { near: q === 'low' ? 20 : q === 'high' ? 60 : 36, middle: q === 'low' ? 60 : q === 'high' ? 160 : 100, far: 2200, sun: sky.direction, sunColor: 0xffe7c4, ambient: sky.ambient, tints: { bush: 0xe4dca8 } });
  scene.add(leaf);
  scene.add(new GrassLayer(ground, {
    radius: q === 'high' ? 56 : q === 'low' ? 30 : 42, chunk: 8, perChunk: q === 'high' ? 170 : q === 'low' ? 60 : 130, tint: 0xe6dcaa, uniforms: leaf.uniforms, sparse: q === 'low',
    kinds: GRASS_KINDS.slice(0, 2),
    pick: (x, y, _s, r) => {
      const c = paved(x, y);
      if (c < 0.6) return null;
      // Tondue au bord, folle au-delà.
      if (c < 45) return r < 0.6 ? { kind: 0, scale: 0.35 + 0.5 * r } : null;
      return r < 0.45 ? { kind: 1, scale: 0.5 + 0.6 * r } : { kind: 0, scale: 0.7 + 0.4 * r };
    },
  }));
  const props = propLayer(map.props);
  scene.add(props);
  scene.setProps(props.set);
  return scene;
}

/** Les deux aires, et la gomme : aux départs, dans les voies, et là où l'on freine. */
function areasCode(): string {
  const asphalt = lookIndex('asphalt');
  return `
  // Au loin, le grain du sol s'élargit, sans quoi son motif se répète sur les montagnes ; et la neige, la roche, les prés se découpent plus fin que leurs mailles.
  if (e > 50.0) {
    float far = smoothstep(700.0, 2400.0, length(vec2(max(0.0, abs(gp.x) - ${f(LINE.x1)}), gp.y)));
    vec4 m1 = texture2D(uNoise, gp / 2370.0 + 0.1), m2 = texture2D(uNoise, gp / 613.0 + 0.7);
    n1 = mix(n1, m2, far); n2 = mix(n2, m1, far);
    float q = 1.3 * (m1.g - 0.5) + 0.9 * (m2.r - 0.5);
    float snow = wMat[1], rock = wMat[6] / max(1e-3, 1.0 - snow), rest = max(1e-3, (1.0 - snow) * (1.0 - rock));
    float snow2 = mix(snow, smoothstep(0.38, 0.62, snow + 5.0 * q * snow * (1.0 - snow)), far), rock2 = mix(rock, smoothstep(0.36, 0.64, rock + 5.0 * q * rock * (1.0 - rock)), far);
    for (int i = 0; i < 8; i++) wMat[i] *= (1.0 - snow2) * (1.0 - rock2) / rest;
    wMat[6] = rock2 * (1.0 - snow2); wMat[1] = snow2;
  }
  {
    float D0 = area0(gp), D1 = area1(gp), D = min(D0, D1), A = clamp(0.5 - D / max(1.2 * texel, 1e-3), 0.0, 1.0);
    if (A > 0.0) {
      for (int i = 0; i < 8; i++) wMat[i] = mix(wMat[i], i == ${asphalt} ? 1.0 : 0.0, A);
      e = D; s = gp.x; d = gp.y; line = 1e3;
      float x = abs(gp.x), y = abs(gp.y);
      if (D0 < 0.0 && x < ${f(LINE.x1)}) {
        float lane = y - ${f(LINE.lane)}, ruts = exp(-pow((abs(lane) - 0.82) / 0.3, 2.0));
        float grain = smoothstep(0.35, 0.75, texture2D(uNoise, vec2(gp.x / 53.0, gp.y / 2.1)).a);
        // Chaque bout sert aux départs d'un sens et aux freinages de l'autre.
        float launch = smoothstep(${f(LINE.x1 - 160)}, ${f(LINE.x1 - 20)}, x), brake = smoothstep(${f(LINE.x1 - 1300)}, ${f(LINE.x1 - 700)}, x);
        rubber += ruts * (0.16 + 0.75 * launch + 0.4 * brake * grain);
      } else if (D0 < 0.0) {
        float r = length(vec2(x - ${f(LOOP.x)}, gp.y));
        rubber += 0.4 * exp(-pow((r - ${f(LOOP.r - 1)}) / 2.4, 2.0)) * smoothstep(0.35, 0.7, texture2D(uNoise, vec2(atan(gp.y, x - ${f(LOOP.x)}) * 4.0, r / 2.3)).a);
      }
    }
  }`;
}

/** La peinture : `paint`, sa part ; `paintTone`, sa couleur. Les deux se lisent au même point, l'une après l'autre. */
const PAINT = `
vec3 gTone;
const vec3 WHITE = vec3(0.78, 0.77, 0.72), YELLOW = vec3(0.80, 0.46, 0.035), RED = ${vec(0xc4262b)}, BLUE = ${vec(0x1f6fb0)}, INK = vec3(0.05, 0.055, 0.06);
/** Pose une couleur par-dessus : la part, puis la teinte. */
void coat(inout float p, float a, vec3 tone) { if (a > 0.0) { gTone = p > 0.0 ? mix(gTone, tone, a) : tone; p = max(p, a); } }
/** Un damier de trois rangs, d'un mètre dix, à partir de x = 0 : sa part, puis sa couleur. */
vec4 checks(float x, float y) {
  return vec4(mix(WHITE, INK, abs(inside(x, 1.1, 2.2) - dash(y / 2.2, 0.5))), inside(x, 0.0, 3.3) * step(abs(y), 9.35));
}
float paint(float s, float d, float e) {
  vec2 g = vGround.xy;
  float p = 0.0, x = abs(g.x), y = abs(g.y);
  gTone = WHITE;
  if (e > 0.5) return 0.0;
  if (x < ${f(LINE.x1)} && y < ${f(LINE.half + 0.5)}) {
    float zone = inside(x, ${f(LINE.x0 + ZONE.from)}, ${f(LINE.x0 + ZONE.to)}), last = smoothstep(${f(LINE.x1 - 1000.5)}, ${f(LINE.x1 - 999.5)}, x);
    // Les bords : un trait, et des carreaux de couleur dans la zone et là où l'on freine.
    coat(p, bar(y - 9.9, 0.5) * zone, mix(BLUE, WHITE, dash(g.x / 20.0, 0.5)));
    coat(p, bar(y - 9.9, 0.5) * last, mix(RED, WHITE, dash(g.x / 20.0, 0.5)));
    coat(p, bar(y - 10.7, 0.13), WHITE);
    // L'axe : des tirets, et un double trait jaune dans la zone.
    coat(p, bar(g.y, 0.14) * dash(g.x / 25.0, 0.4) * (1.0 - zone), WHITE);
    coat(p, bar(y - 0.28, 0.1) * zone, YELLOW);
    // Un trait au bord tous les 100 m, toute la largeur tous les 500.
    float c1 = abs(fract(g.x / 100.0 + 0.5) - 0.5) * 100.0, c5 = abs(fract(g.x / 500.0 + 0.5) - 0.5) * 500.0;
    float gate = step(abs(x - ${f(LINE.x0 + ZONE.from)}), 20.0) + step(abs(x - ${f(LINE.x0 + ZONE.to)}), 20.0) + step(${f(LINE.x1 - 50)}, x);
    coat(p, bar(c1, 0.3) * inside(y, 7.2, 9.3) * (1.0 - gate), WHITE);
    coat(p, bar(c5 - 1.1, 0.35) * step(y, 9.3) * (1.0 - gate), WHITE);
    vec4 flag = checks(x - ${f(LINE.x0 + ZONE.from)}, g.y), flag2 = checks(x - ${f(LINE.x0 + ZONE.to)}, g.y), flag3 = checks(${f(LINE.x1)} - x, g.y);
    coat(p, flag.a, flag.rgb);
    coat(p, flag2.a, flag2.rgb);
    coat(p, flag3.a, flag3.rgb);
    return p;
  }
  coat(p, bar(e + 0.35, 0.13), WHITE);
  if (x > ${f(LINE.x1)}) {
    // La boucle : son axe, et des chevrons dans le sens où on la prend.
    vec2 c = vec2(x - ${f(LOOP.x)}, g.y * sign(g.x));
    float r = length(c) - ${f(LOOP.r)}, a = atan(c.y, c.x) * ${f(LOOP.r)};
    coat(p, bar(r, 0.13) * dash(a / 9.0, 0.4) * step(-62.0, c.x), YELLOW);
    coat(p, bar(r + 7.0, 0.5) * step(-62.0, c.x), mix(RED, WHITE, dash((a + abs(r + 7.0)) / 4.0, 0.5)));
  } else if (g.y < -60.0) {
    // L'aire du départ : des places.
    coat(p, bar(abs(fract((g.x - ${f(PADDOCK.x)}) / 5.0) - 0.5) * 5.0, 0.06) * inside(g.y, ${f(PADDOCK.y - 27)}, ${f(PADDOCK.y - 17)}) * step(abs(g.x - ${f(PADDOCK.x)}), 60.0), WHITE);
  }
  return p;
}
vec3 paintTone(float s, float d, float e) { return gTone; }
`;
