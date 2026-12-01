// Le décor du Centre d'essais : midi clair, l'anneau relevé, une forêt autour, des ateliers.
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapSceneOptions } from '../types.ts';
import { areasGlsl } from '../kit/areas.ts';
import { fbm, smooth } from '../kit/num.ts';
import type { Look } from '../kit/road.ts';
import { BaseScene, breathe } from '../scene/base.ts';
import { controlTower, flag, truck } from '../scene/buildings.ts';
import { Decor, paint } from '../scene/decor.ts';
import { GRASS_KINDS, GrassLayer } from '../scene/grass.ts';
import { groundMaterial, lookIndex } from '../scene/groundMaterial.ts';
import { farLand, fineStrip, ribbonExtent, ribbonTiles, terrainTiles, type LodTile } from '../scene/groundMesh.ts';
import { PlantLayer } from '../scene/plants.ts';
import { propLayer } from '../scene/props.ts';
import { FenceLayer, SIGN, board, rail } from '../scene/roadside.ts';
import { bakeShade, type ShadeBlock } from '../scene/shade.ts';
import { Sky } from '../scene/sky.ts';
import { clearance } from '../kit/scatter.ts';
import { AREAS, COBBLES, GROUNDS_BOX, HUMPS, HUMPS_X, LANES, RAMPS, RING, WASHBOARD, paved, type EssaisMap } from './map.ts';

/** La finesse de chaque piste : pas le long, pas en travers, matière. */
export const STRIPS: readonly (readonly [number, number, Look])[] = [[0.15, 0.15, 'concrete'], [0.0875, 1.2, 'concrete'], [0.35, 0.3, 'asphalt'], [0.15, 2, 'asphalt']];

export async function essaisScene(map: EssaisMap, options: MapSceneOptions): Promise<BaseScene> {
  const q = options.quality;
  const sky = new Sky({
    azimuth: -112, elevation: 50, sun: 0xfff6e6, sunPower: 3.6, glow: 0xfff0d8, glowPower: 0.35,
    zenith: 0x1a5cae, mid: 0x78b0e2, horizon: 0xd4e4ee, bounce: 0x74756a,
    clouds: { cover: 0.5, soft: 0.1, light: 0xffffff, dark: 0xa7b5c6, scale: 1.35, alpha: 1, high: 0.25 },
    ambient: 0.85, fog: { color: 0xcbdde9, density: 0.00034 }, exposure: 1, shadow: { size: 120, map: q === 'low' ? 1024 : q === 'high' ? 4096 : 2048 },
  }, q !== 'low');
  const scene = new BaseScene(sky, options);
  const ground = map.groundModel;
  const at = (x: number, y: number): V3 => [x, y, ground.height(x, y)];
  const { ring } = map;

  const d = new Decor(220);
  const blocks: ShadeBlock[] = [];
  const fence = new FenceLayer();
  map.walls.forEach((w, i) => {
    if (w.kind === 'rail') rail(d, w, { side: i < 2 ? 1 : w.points[0][1] > ((RAMPS[Math.floor((i - 2) / 2)]?.y) ?? 0) ? -1 : 1, rows: i < 2 ? 2 : 1, z0: i < 2 ? 0.35 : 0.42, post: i < 2 ? 2 : 2 });
    if (w.kind === 'fence') {
      const loop: V3[] = [...w.points, w.points[0]];
      fence.add(loop, 0, 2.1);
      fence.posts(d, loop, 0, 2.2, 6);
    }
  });
  const white = paint(0xe2e1db, 0.8), grey = paint(0x8a9094, 0.65, 0.1), glass = paint(0x2a3640, 0.12, 0.2), accent = paint(0x1f5a7a, 0.6);
  for (const b of map.buildings) {
    const p = at(b.x, b.y);
    blocks.push({ x: b.x, y: b.y, heading: b.heading, l: b.l, w: b.w, h: b.h });
    if (b.kind === 'tower') {
      controlTower(d, p, b.heading + Math.PI / 2, { l: b.l, w: b.w, h: b.h, accent: 0x1f5a7a });
      continue;
    }
    d.frame(p, b.heading);
    const hl = b.l / 2, hw = b.w / 2;
    d.box(-hl, -hw, -1.5, hl, hw, b.h, b.kind === 'workshop' ? grey : white, 'z', paint(0x9a9ea0, 0.85));
    d.face([[-hl - 0.02, -hw - 0.02, b.h - 0.9], [hl, -hw - 0.02, b.h - 0.9], [hl, -hw - 0.02, b.h], [-hl, -hw - 0.02, b.h]], accent);
    if (b.kind === 'workshop') {
      for (let k = 0; k < 8; k++) {
        const x = -hl + 4 + k * 7.6;
        d.face([[x, hw + 0.03, 0], [x, hw + 0.03, 0], [x, hw + 0.03, 4.6], [x, hw + 0.03, 4.6]], grey);
        d.face([[x, -hw - 0.04, 0], [x + 5.6, -hw - 0.04, 0], [x + 5.6, -hw - 0.04, 4.8], [x, -hw - 0.04, 4.8]], paint(k % 3 === 1 ? 0x2e3438 : 0xc7cbcc, 0.6));
        d.fine = true;
        for (let z = 0.6; z < 4.8; z += 0.6) d.face([[x, -hw - 0.05, z], [x + 5.6, -hw - 0.05, z], [x + 5.6, -hw - 0.05, z + 0.05], [x, -hw - 0.05, z + 0.05]], paint(0x777d80, 0.7));
        d.fine = false;
      }
    } else {
      for (const z of [1, 4.4]) {
        d.face([[-hl + 1, -hw - 0.04, z], [hl - 1, -hw - 0.04, z], [hl - 1, -hw - 0.04, z + 2.1], [-hl + 1, -hw - 0.04, z + 2.1]], glass);
        for (let x = -hl + 1; x <= hl - 1; x += 2.2) d.box(x - 0.05, -hw - 0.1, z, x + 0.05, -hw, z + 2.1, white, 'Yz');
      }
    }
    d.world();
  }
  // Les panneaux de chaque piste, à ses bouts.
  const sign = (x: number, y: number, heading: number, lines: readonly string[]): void => {
    board(d, at(x, y), heading, { w: 2.5, h: 0.2 + 0.5 * lines.length, z: 0.8, face: SIGN.blue, draw: (b) => lines.forEach((t, i) => b.text(t, 0, -0.01, 0.8 + 0.2 + 0.5 * (lines.length - 1 - i), 0.28, SIGN.white, { align: 'center' })) });
  };
  sign(-222, LANES.comfort + 5.4, 0, ['PAVÉS', '210 M']);
  sign(WASHBOARD.x0 - 6, LANES.comfort + 5.4, 0, ['TOLE ONDULÉE', '24 MM']);
  sign(156, LANES.twist - 5.6, Math.PI, ['DOS D ANE']);
  sign(-22, LANES.twist - 5.6, Math.PI, ['BOSSES', 'DÉPHASÉES']);
  sign(-64, LANES.iso - 20, 0, ['ISO 3888-2']);
  sign(160, LANES.split - 8, Math.PI, ['DEMI-MOUILLÉE']);
  RAMPS.forEach((r, i) => sign(i % 2 ? 60 : -60, r.y + (i % 2 ? 5 : -5), i % 2 ? Math.PI : 0, [`RAMPE ${Math.round(r.grade * 100)} %`]));
  for (const [s, t] of [[ring.align.turns[0].s0 - 90, 'VIRAGE EST'], [ring.align.turns[1].s0 - 90, 'VIRAGE OUEST']] as const) {
    const p = ring.point(s, -(RING.half + 2.6));
    board(d, [p[0], p[1], ground.height(p[0], p[1])], ring.heading(s), { w: 2.8, h: 0.9, z: 0.9, face: SIGN.white, draw: (b) => b.text(t, 0, -0.01, 1.16, 0.34, SIGN.black, { align: 'center' }) });
  }
  // Les lampadaires de l'anneau, les mâts, les camions.
  for (let s = 30; s < ring.length; s += 74) {
    const p = ring.point(s, RING.half + 5);
    d.frame([p[0], p[1], ground.height(p[0], p[1])], ring.heading(s));
    d.bar([0, 0, -0.4], [0, 0, 9.5], 0.14, grey, 6);
    d.bar([0, 0, 9.4], [0, -2.4, 9.7], 0.1, grey);
    d.box(-0.18, -2.9, 9.6, 0.18, -2.1, 9.75, paint(0x3a3f43, 0.5), '');
  }
  d.world();
  for (let k = 0; k < 4; k++) flag(d, at(-74 + 5 * k, 226), 0.5, 9, [[0x1f5a7a, 0xeceae2], [0xe3b23c, 0x2f6a4c]][k % 2]);
  truck(d, at(96, 222), 0.1, 0xe9e7e0, 0x1f5a7a);
  truck(d, at(84, 232), 0.1, 0x3a3d40, 0xe9e7e0);
  // Les rampes d'arrosage, le long de la demi-chaussée.
  d.fine = true;
  for (let x = -170; x <= 150; x += 8) {
    d.frame(at(x, LANES.split + 6.3));
    d.bar([0, 0, 0.12], [8, 0, 0.12], 0.07, paint(0x5d7f94, 0.5, 0.2));
    d.cylinder(0, 0, 0, 0.34, 0.05, 0.04, 6, paint(0xb0b6b9, 0.4, 0.4));
  }
  d.fine = false;
  d.world();
  scene.add({ object: fence.finish().object, dispose: () => fence.dispose() });
  scene.add(d.build({ far: 1400, near: q === 'low' ? 100 : 200, shadows: q !== 'low' }));

  await breathe();

  // ── Le sol ──
  const G = lookIndex('grass'), M = lookIndex('meadow'), D = lookIndex('dirt');
  const inner = (x: number, y: number): number => Math.hypot(Math.max(0, Math.abs(x) - RING.straight - 60), y) - RING.radius - 30;
  const cover = (x: number, y: number, _z: number, slope: number, out: Float32Array): void => {
    out.fill(0);
    const wild = smooth(-0.2, 0.35, fbm(x / 90, y / 90, 2, 77)) * (0.35 + 0.65 * smooth(6, 50, inner(x, y)));
    const wood = smooth(0.15, 0.35, fbm(x / 190 + 2, y / 190, 3, 502) + 0.62 * smooth(44, 130, inner(x, y)) * (y > 0 ? 0.2 + 0.8 * smooth(130, 300, Math.abs(x) + 70 * fbm(x / 70, y / 70, 2, 507) + 0.35 * (y - 300)) : 1)) * smooth(20, 40, inner(x, y));
    out[D] = Math.max(0.7 * wood, inner(x, y) > 0 ? 0.5 * smooth(0.6, 0.95, slope) : 0);
    out[M] = (1 - out[D]) * wild;
    out[G] = (1 - out[D]) * (1 - wild);
  };
  const shade = bakeShade(GROUNDS_BOX, 2, map.plants, sky.direction, blocks);
  const areaLines = AREAS.map((a, k) => `
  {
    float D = area${k}(gp);
    float A = clamp(0.5 - D / max(fwidth(D), 1e-3), 0.0, 1.0);
    // L'anneau et les rampes passent devant les aires.
    if (vRoad.z < 0.02) A = 0.0;
    for (int i = 0; i < 8; i++) wMat[i] = mix(wMat[i], i == ${lookIndex(a.look)} ? 1.0 : 0.0, A);
    if (A > 0.0) { e = min(e, D); ${k === 0 ? 's = gp.x; d = gp.y; line = 1e3;' : ''} }
    ${a.wet ? 'wet = max(wet, A * (0.7 + 0.3 * smoothstep(0.35, 0.6, n1.r)));' : ''}
  }`).join('\n');
  const material = groundMaterial({
    ambient: sky.ambient,
    palette: {
      asphalt: [0x525355, 0x686867, 0.9], concrete: [0x7d7971, 0x969187, 0.86], gravel: [0xb09a74, 0xcbb78e, 0.95], dirt: [0x5b4d38, 0x776549, 0.97],
      grass: [0x516836, 0x708149, 0.97], meadow: [0x737c46, 0x96925c, 0.97], rock: [0x77736b, 0x98938a, 0.92], kerb: [0x8a8a86, 0x8a8a86, 0.7],
    },
    wear: 0.3, shade, shadeBox: GROUNDS_BOX,
    glsl: areasGlsl(AREAS),
    areas: `${areaLines}
  {
    // Les pavés : des pierres en quinconce, chacune sa teinte.
    vec2 c = gp - vec2(${COBBLES.x0.toFixed(1)}, ${(LANES.comfort - 2.6).toFixed(2)});
    if (c.x > 0.0 && c.x < ${(COBBLES.x1 - COBBLES.x0).toFixed(1)} && c.y > 0.0 && c.y < 5.2) {
      vec2 sz = vec2(0.2, 0.14);
      float row = floor(c.x / sz.x);
      vec2 w = vec2(c.x / sz.x, c.y / sz.y + 0.5 * mod(row, 2.0));
      float fw = max(fwidth(w.x), fwidth(w.y));
      vec2 fr = abs(fract(w) - 0.5);
      float joint = smoothstep(0.38, 0.5, max(fr.x, fr.y)) * smoothstep(0.9, 0.3, fw);
      float tone = fract(sin(dot(floor(w), vec2(12.99, 78.23))) * 43758.5);
      rubber += 0.75 * joint + 0.45 * tone * smoothstep(1.2, 0.3, fw) + 0.2 * smoothstep(0.3, 1.2, fw);
    }
    // La gomme de l'évitement, et des freinages de la demi-chaussée.
    float fineN = texture2D(uNoise, vec2(gp.x / 19.0, gp.y / 1.6)).a;
    rubber += 0.55 * smoothstep(0.45, 0.75, fineN) * exp(-pow((gp.y - ${LANES.iso.toFixed(1)} - 1.2) / 4.0, 2.0)) * smoothstep(-40.0, 0.0, gp.x) * smoothstep(90.0, 40.0, gp.x);
  }`,
    paint: `
float paint(float s, float d, float e) {
  vec2 g = vGround.xy;
  float p = 0.0;
  if (vRoad.z < 0.02) {
    p = bar(e + 0.3, 0.07);
    p = max(p, bar(d, 0.06) * dash(s / 13.0, 0.25));
    return p;
  }
  p = bar(e + 0.25, 0.06) * step(abs(g.x), 236.0);
  p = max(p, bar(g.y - ${LANES.split.toFixed(1)}, 0.08) * inside(g.x, -172.0, 152.0));
  if (abs(g.y - ${LANES.iso.toFixed(1)}) < 18.0) p = max(p, bar(g.x + 62.0, 0.12) * step(abs(g.y - ${LANES.iso.toFixed(1)}), 5.0));
  for (int k = 0; k < ${HUMPS.length}; k++) {
    float u = g.x - ${HUMPS_X.toFixed(1)} - (k == 0 ? ${HUMPS[0].u.toFixed(1)} : k == 1 ? ${HUMPS[1].u.toFixed(1)} : ${HUMPS[2].u.toFixed(1)});
    float len = k == 0 ? ${HUMPS[0].length.toFixed(1)} : k == 1 ? ${HUMPS[1].length.toFixed(1)} : ${HUMPS[2].length.toFixed(1)};
    float y = g.y - ${LANES.twist.toFixed(1)};
    // Les triangles blancs des rampes.
    if (abs(y) < 3.2) {
      float f = abs(fract(y / 1.1) - 0.5);
      p = max(p, step(0.0, u) * step(u, 1.2) * step(f, 0.5 * u / 1.2) + step(len - 1.2, u) * step(u, len) * step(f, 0.5 * (len - u) / 1.2));
    }
  }
  return p;
}
vec3 paintTone(float s, float d, float e) { return vec3(0.78, 0.78, 0.75); }
`,
  });
  const extents = ground.roads.map((_, i) => ribbonExtent(ground, i, 3));
  const ribbons: LodTile[] = [];
  ground.roads.forEach((_, i) => ribbons.push(...ribbonTiles(ground, i, extents[i], { ground: cover, gum: () => (i === 0 ? 0.12 : 0.3), line: i === 0 ? () => -2.6 : undefined }, material.material)));
  const strips = map.lanes.map((l, i) => fineStrip(ground, l.box, ...STRIPS[i], material.fine, l.spec.fade));
  await breathe();
  scene.addGround(
    material,
    terrainTiles(ground, extents, GROUNDS_BOX, { ground: cover, cell: 4, tile: 64 }, material.terrain),
    [...ribbons, ...strips],
    farLand(ground, GROUNDS_BOX, {
      height: (x, y) => { const r = Math.hypot(x, y); return 12 + 22 * fbm(x / 700, y / 700, 4, 91) + smooth(900, 3200, r) * 110 * (0.4 + 0.8 * fbm(x / 1300 + 4, y / 1300, 3, 17)); },
      ground: (x, y, z, sl, out) => { cover(x, y, z, sl, out); out[G] += 0.8 * out[D]; out[D] *= 0.2; },
      ao: (x, y) => 1 - 0.45 * smooth(0.15, 0.35, fbm(x / 190 + 2, y / 190, 3, 502) + 0.5),
      radius: 7000, rings: 36, around: 240,
    }, material.terrain),
  );
  await breathe();
  const leaf = new PlantLayer(map.plants, { near: q === 'low' ? 24 : q === 'high' ? 70 : 42, middle: q === 'low' ? 60 : q === 'high' ? 170 : 105, far: 1700, sun: sky.direction, sunColor: 0xfff4dc, shadows: q !== 'low', ambient: sky.ambient });
  scene.add(leaf);
  if (q !== 'low') {
    scene.add(new GrassLayer(ground, {
      radius: q === 'high' ? 60 : 42, chunk: 8, perChunk: q === 'high' ? 200 : 130, kinds: GRASS_KINDS, tint: 0xd8e0b4, uniforms: leaf.uniforms,
      pick: (x, y, _s, r) => {
        if (paved(x, y) < 1.5 || clearance(ground, x, y) < 1) return null;
        const wild = smooth(-0.1, 0.4, fbm(x / 46, y / 46, 2, 5));
        if (inner(x, y) < 20) return r < 0.35 ? { kind: 0, scale: 0.35 + 0.4 * r } : null;
        return r < 0.2 + 0.4 * wild ? { kind: 1, scale: 0.5 + 0.5 * r } : { kind: 0, scale: 0.5 + 0.5 * r };
      },
    }));
  }
  const props = propLayer(map.props);
  scene.add(props);
  scene.setProps(props.set);
  return scene;
}
