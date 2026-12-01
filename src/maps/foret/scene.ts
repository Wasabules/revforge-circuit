// Le décor de la Spéciale de la Héronnière : un matin de brume, une forêt serrée, la piste de gravier.
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapSceneOptions } from '../types.ts';
import { fbm, hash2, smooth } from '../kit/num.ts';
import { clearance } from '../kit/scatter.ts';
import { BaseScene, breathe } from '../scene/base.ts';
import { tent, truck } from '../scene/buildings.ts';
import { Decor, paint } from '../scene/decor.ts';
import { CELL } from '../scene/foliage.ts';
import { GrassLayer } from '../scene/grass.ts';
import { groundMaterial, lookIndex } from '../scene/groundMaterial.ts';
import { farLand, ribbonExtent, ribbonTilesLater, terrainTilesLater } from '../scene/groundMesh.ts';
import { PlantLayer } from '../scene/plants.ts';
import { propLayer } from '../scene/props.ts';
import { SIGN, board } from '../scene/roadside.ts';
import { RockLayer } from '../scene/rocks.ts';
import { bakeShade } from '../scene/shade.ts';
import { Sky } from '../scene/sky.ts';
import { FOREST, hills, type ForetMap } from './map.ts';

export async function foretScene(map: ForetMap, options: MapSceneOptions): Promise<BaseScene> {
  const q = options.quality;
  const sky = new Sky({
    azimuth: 38, elevation: 24, sun: 0xffedcf, sunPower: 2.1, glow: 0xffe9c8, glowPower: 0.95,
    zenith: 0x9fb0ba, mid: 0xc0cac9, horizon: 0xd6dad2, bounce: 0x6a6b58,
    clouds: { cover: 0.42, soft: 0.4, light: 0xe9ebe6, dark: 0xb9c2c2, scale: 0.8, alpha: 0.45, high: 0.15 },
    ambient: 1.0, fog: { color: 0xcbd1cb, density: 0.0064 }, exposure: 1.02, disc: 0.25, soft: 0.18, cloudSpeed: 0.002,
  }, options.shadows ?? q);
  const scene = new BaseScene(sky, options);
  const { road } = map;
  const L = road.length;
  const ground = map.groundModel;
  const place = (s: number, d: number): V3 => {
    const p = road.point(s, d);
    return [p[0], p[1], ground.height(p[0], p[1])];
  };

  const d = new Decor(200);
  // Les grumes.
  for (const g of map.logs) {
    d.frame([g.x, g.y, ground.height(g.x, g.y)], g.heading);
    const bark = [paint(0x6b543e, 0.95), paint(0x5d4936, 0.95), paint(0x776049, 0.95)], cut = paint(0xc9a878, 0.9);
    let k = 0;
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4 - row; i++, k++) {
      const y = -0.78 + 0.52 * i + 0.26 * row, z = 0.26 + 0.45 * row, r = 0.24 + 0.03 * hash2(k, row, 5);
      const half = g.l / 2 - 0.4 * hash2(k, 3, 6);
      const n = 8;
      const ring = (x: number): number[][] => Array.from({ length: n }, (_, j) => [x, y + r * Math.cos((2 * Math.PI * j) / n), z + r * Math.sin((2 * Math.PI * j) / n)]);
      const a = ring(-half), b = ring(half);
      for (let j = 0; j < n; j++) {
        const m = (j + 1) % n;
        const N = (t: number): number[] => [0, Math.cos((2 * Math.PI * t) / n), Math.sin((2 * Math.PI * t) / n)];
        d.face([a[m], a[j], b[j], b[m]].reverse(), bark[k % 3], { normals: [N(m), N(j), N(j), N(m)].reverse() });
      }
      d.face(b, cut);
      d.face([...a].reverse(), cut);
    }
    d.world();
  }
  // Le départ et l'arrivée, les panneaux du gué et des sauts, les flèches.
  const YEL = paint(0xe6b93a, 0.6), RED = paint(0xb5261f, 0.6), INK = SIGN.black;
  const gate = (s: number, text: string, c: typeof YEL): void => {
    const p = place(s, 0);
    d.frame(p, road.heading(s));
    for (const y of [-4.2, 4.2]) d.bar([0, y, -0.5], [0, y, 4.4], 0.22, paint(0xd9dadb, 0.5, 0.2));
    d.box(-0.1, -4.2, 3.6, 0.1, 4.2, 4.5, c, '');
    const at = d.toWorld([-0.12, 0, 3.8]);
    d.frame(at, road.heading(s) - Math.PI / 2);
    d.text(text, 0, -0.01, 0, 0.52, c === YEL ? INK : paint(0xefe9d8, 0.6), { align: 'center' });
    d.world();
  };
  gate(54, 'DÉPART', YEL);
  gate(L - 124, 'ARRIVÉE', RED);
  const small = (s: number, text: string, w = 1.2): void => {
    const side = s % 2 < 1 ? 1 : -1;
    const p = place(s, side * (road.widths(s, side).half + 1.5));
    board(d, p, road.heading(s), { w, h: 0.55, z: 0.7, face: YEL, draw: (b) => b.text(text, 0, -0.01, 0.84, 0.24, INK, { align: 'center' }) });
  };
  small(map.ford - 70, 'GUÉ', 0.9);
  for (const j of map.jumps) small(j.s - 80, j.name.toUpperCase().replace('É', 'É'), 2.1);
  for (let k = 1; k * 1000 < L; k++) small(k * 1000, `${k} KM`, 1);
  for (const t of road.align.turns) {
    if (t.radius > 40) continue;
    const side = (t.angle > 0 ? -1 : 1) as 1 | -1;
    const s = t.s0 + 0.35 * (t.s1 - t.s0);
    const p = place(s, side * (road.widths(s, side).half + 1.9));
    const f = t.angle > 0 ? -1 : 1;
    board(d, p, road.heading(t.s0 - 6), { w: 1.3, h: 0.7, z: 0.55, face: SIGN.white, draw: () => {
      for (let c = 0; c < 2; c++) {
        const x = -0.3 + c * 0.55;
        for (const [y0, y1, z0, z1] of [[-0.15, 0.15, 0.6, 0.9], [0.15, -0.15, 0.9, 1.2]]) d.face([[x + f * y0 - 0.11, -0.012, z0], [x + f * y0 + 0.11, -0.012, z0], [x + f * y1 + 0.11, -0.012, z1], [x + f * y1 - 0.11, -0.012, z1]], SIGN.red);
      }
    } });
  }
  // La rubalise des spectateurs, aux épingles : des piquets et une bande.
  for (const t of road.align.turns.filter((x) => x.name)) {
    const side = (t.angle > 0 ? -1 : 1) as 1 | -1;
    d.fine = true;
    let prev: V3 | null = null;
    for (let s = t.s0 - 6; s < t.s1 + 14; s += 3.2) {
      const p = place(s, side * (road.widths(s, side).platform + 3.2));
      d.frame(p);
      d.bar([0, 0, -0.3], [0, 0, 1.15], 0.06, paint(0x7a5c3c, 0.9));
      d.world();
      if (prev) {
        const n = 6;
        for (let k = 0; k < n; k++) {
          const A = [0, 1].map((e) => { const u = (k + e) / n; return [prev![0] + (p[0] - prev![0]) * u, prev![1] + (p[1] - prev![1]) * u, prev![2] + (p[2] - prev![2]) * u + 1 - 0.12 * Math.sin(Math.PI * u)]; });
          d.face([[A[0][0], A[0][1], A[0][2]], [A[1][0], A[1][1], A[1][2]], [A[1][0], A[1][1], A[1][2] + 0.08], [A[0][0], A[0][1], A[0][2] + 0.08]], k % 2 ? paint(0xe9e6dc, 0.7) : RED, { double: true });
        }
      }
      prev = p;
    }
    d.fine = false;
  }
  // Le parc, au départ : une tente, un camion.
  for (const [off, k] of [[13, 0], [20, 1]] as const) {
    const p = place(18, off);
    tent(d, p, 0.2, 5, [0xefece3, 0xb5392c][k]);
  }
  truck(d, place(16, -14), road.heading(16) + 0.1, 0xe9e7e0, 0x1f5a7a);
  scene.add(d.build({ far: 420, near: q === 'low' ? 70 : 130 }));

  await breathe();

  // ── Le sol ──
  const G = lookIndex('grass'), M = lookIndex('meadow'), D = lookIndex('dirt'), S = lookIndex('gravel'), R = lookIndex('rock');
  const [fx, fy] = road.point(map.ford), fh = road.heading(map.ford);
  const cover = (x: number, y: number, _z: number, slope: number, out: Float32Array): void => {
    out.fill(0);
    const kind = fbm(x / 170, y / 170, 2, 632), gap = fbm(x / 60 + 4, y / 60, 2, 633), n = fbm(x / 19, y / 19, 3, 641);
    const u = (x - fx) * Math.cos(fh) + (y - fy) * Math.sin(fh), v = -(x - fx) * Math.sin(fh) + (y - fy) * Math.cos(fh);
    const creek = Math.exp(-(((u + 6 * Math.sin(v / 28)) / 4.5) ** 2)) * smooth(130, 80, Math.abs(v));
    const bed = smooth(0.35, 0.6, creek + 0.2 * n);
    const open = smooth(0.2, 0.4, gap);
    // Sous les fougères, la litière ne se voit guère : de loin non plus.
    const needles = (kind > 0 ? 0.85 : 0.5) * (1 - open) * (0.65 + 0.5 * n) * (1 - 0.6 * smooth(-0.04, 0.16, fbm(x / 22, y / 22, 2, 642)));
    const moss = smooth(0.05, 0.35, n - 0.1 * kind);
    out[R] = 0.35 * bed + 0.9 * smooth(0.9, 1.2, slope);
    out[S] = bed * 0.65;
    const rest = Math.max(0, 1 - out[R] - out[S]);
    out[D] = rest * Math.min(1, needles) * (1 - 0.6 * moss);
    const left = rest - out[D];
    out[M] = left * (0.25 + 0.5 * open);
    out[G] = left - out[M];
  };
  const shade = bakeShade(FOREST, 2, map.plants, sky.direction, []);
  const material = groundMaterial({
    ambient: sky.ambient,
    palette: {
      asphalt: [0x56534f, 0x6e6a63, 0.9], concrete: [0x8d8b84, 0xa5a29a, 0.85], gravel: [0x9a8b74, 0xb3a488, 0.95], dirt: [0x5a4630, 0x7a6040, 0.97],
      grass: [0x4a6331, 0x6a7f3f, 0.97], meadow: [0x6d7540, 0x8d8a52, 0.97], rock: [0x77746c, 0x959086, 0.93], kerb: [0x8a8a86, 0x8a8a86, 0.7],
    },
    shade, shadeBox: FOREST, paint: 'float paint(float s, float d, float e) { return 0.0; }\nvec3 paintTone(float s, float d, float e) { return vec3(0.8); }',
  });
  const extent = ribbonExtent(ground, 0, 5);
  await breathe();
  scene.addGround(
    material,
    await terrainTilesLater(ground, [extent], FOREST, { ground: cover, cell: 4, tile: 64 }, material.terrain),
    await ribbonTilesLater(ground, 0, extent, { ground: cover, tile: 90, step: 1 }, material.material),
    farLand(ground, FOREST, { height: (x, y) => hills(Math.max(FOREST.x0, Math.min(FOREST.x1, x)), Math.max(FOREST.y0, Math.min(FOREST.y1, y))) + 40, ground: cover, radius: 3200, rings: 12, around: 96 }, material.terrain),
  );
  await breathe();
  const leaf = new PlantLayer(map.plants, { near: q === 'low' ? 18 : q === 'high' ? 46 : 28, middle: q === 'low' ? 44 : q === 'high' ? 120 : 72, far: q === 'low' ? 300 : 430, sun: sky.direction, sunColor: 0xffe6bc, translucency: 0.8, ambient: sky.ambient, wind: 0.6 });
  scene.add(leaf);
  scene.add(new RockLayer(map.rocks, { color: 0x8b887f, reach: q === 'low' ? 90 : 170 }));
  scene.add(new GrassLayer(ground, {
    radius: q === 'high' ? 46 : q === 'low' ? 27 : 34, chunk: 6, perChunk: q === 'high' ? 115 : q === 'low' ? 45 : 90, tint: 0xc8d0a6, uniforms: leaf.uniforms, sparse: q === 'low',
    kinds: [
      { cell: CELL.grass, width: 0.55, height: 0.34 },
      { cell: CELL.tall, width: 0.6, height: 0.6 },
      { cell: CELL.fern, width: 1.05, height: 0.7 },
      { cell: CELL.dead, width: 0.5, height: 0.36 },
      { cell: CELL.flowers, width: 0.5, height: 0.4 },
    ],
    pick: (x, y, _s, r, slope) => {
      if (slope > 0.9) return null;
      const c = clearance(ground, x, y);
      const gap = fbm(x / 60 + 4, y / 60, 2, 633);
      // L'herbe au bord de la piste, les fougères sous les arbres.
      if (c < 1.2) return r < 0.6 ? { kind: 0, scale: 0.45 + 0.5 * r } : r < 0.8 ? { kind: 1, scale: 0.5 } : null;
      if (gap > 0.3) return r < 0.5 ? { kind: 1, scale: 0.6 + 0.5 * r } : r < 0.9 ? { kind: 0, scale: 0.8 } : { kind: 4, scale: 0.8 };
      const fern = fbm(x / 22, y / 22, 2, 642);
      if (fern > 0.02 && r < 0.6) return { kind: 2, scale: 0.6 + 0.7 * hash2(Math.floor(x * 5), Math.floor(y * 5), 1) };
      return r > 0.86 ? { kind: 3, scale: 0.8 } : r > 0.7 ? { kind: 0, scale: 0.7 } : null;
    },
  }));
  const props = propLayer(map.props);
  scene.add(props);
  scene.setProps(props.set);
  return scene;
}
