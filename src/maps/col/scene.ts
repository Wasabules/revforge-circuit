// Le décor du Col des Aiguières : une fin d'après-midi, le soleil bas sur le versant sud, la forêt, la falaise, l'alpage.
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapSceneOptions } from '../types.ts';
import { Rng, fbm, hash2, ridged, smooth } from '../kit/num.ts';
import { clearance } from '../kit/scatter.ts';
import { BaseScene } from '../scene/base.ts';
import { MOUNTAIN, church, flag, house } from '../scene/buildings.ts';
import { Decor, paint } from '../scene/decor.ts';
import { CELL } from '../scene/foliage.ts';
import { GrassLayer } from '../scene/grass.ts';
import { groundMaterial, lookIndex } from '../scene/groundMaterial.ts';
import { farLand, ribbonExtent, ribbonTiles, terrainTiles } from '../scene/groundMesh.ts';
import { PlantLayer } from '../scene/plants.ts';
import { propLayer } from '../scene/props.ts';
import { SIGN, board, rail, stoneWall } from '../scene/roadside.ts';
import { RockLayer } from '../scene/rocks.ts';
import { bakeShade, type ShadeBlock } from '../scene/shade.ts';
import { Sky } from '../scene/sky.ts';
import { COL, mountain, type ColMap } from './map.ts';

export function colScene(map: ColMap, options: MapSceneOptions): BaseScene {
  const q = options.quality;
  const sky = new Sky({
    azimuth: 206, elevation: 21, sun: 0xffd0a0, sunPower: 4.1, glow: 0xffb46c, glowPower: 0.62,
    zenith: 0x2c5d9c, mid: 0x92acc0, horizon: 0xecd6b6, bounce: 0x7d7160,
    clouds: { cover: 0.5, soft: 0.2, light: 0xfff0dc, dark: 0xa0a6b4, scale: 1.1, alpha: 0.85, high: 0.45 },
    ambient: 0.95, fog: { color: 0xd6c9ba, density: 0.00021 }, exposure: 1.12, shadow: { size: 120, map: q === 'low' ? 1024 : q === 'high' ? 4096 : 2048 }, cloudSpeed: 0.003,
  }, true);
  const scene = new BaseScene(sky, options);
  const { road, hairpins, zones } = map;
  const L = road.length;
  const ground = map.groundModel;
  const place = (s: number, d: number): V3 => {
    const p = road.point(s, d);
    return [p[0], p[1], ground.height(p[0], p[1])];
  };
  const at = (x: number, y: number): V3 => [x, y, ground.height(x, y)];

  const d = new Decor(240);
  const blocks: ShadeBlock[] = [];
  map.walls.forEach((w, i) => {
    if (w.kind === 'concrete') stoneWall(d, w, i * 13);
    else if (w.kind === 'rail') rail(d, w, { side: map.guards[i].side > 0 ? -1 : 1, rows: 1, z0: 0.42, post: 4 });
  });
  // Les chevrons au dos des lacets, leur numéro et l'altitude.
  hairpins.forEach((h, i) => {
    const out = -h.side as 1 | -1;
    const n = 3;
    for (let k = 0; k < n; k++) {
      const s = h.s0 + 4 + ((h.mid - h.s0) * 1.2 * k) / (n - 1);
      const p = place(s, out * (road.widths(s, out).half + 2));
      // Face à ceux qui montent : le panneau regarde l'entrée du virage.
      const look = road.heading(h.s0 - 4) + (k - 1) * -h.side * 0.35;
      board(d, p, look, { w: 1.5, h: 0.75, z: 0.75, face: SIGN.white, draw: (b) => {
        for (let c = 0; c < 2; c++) {
          const x = -0.36 + c * 0.62, f = h.side > 0 ? -1 : 1;
          for (const [y0, y1, z0, z1] of [[-0.16, 0.16, 0.82, 1.125], [0.16, -0.16, 1.125, 1.43]]) {
            d.face([[x + f * y0 - 0.13, -0.012, z0], [x + f * y0 + 0.13, -0.012, z0], [x + f * y1 + 0.13, -0.012, z1], [x + f * y1 - 0.13, -0.012, z1]], SIGN.red);
          }
          void b;
        }
      } });
    }
    const s = h.s0 - 18, side = h.side;
    const p = place(s, side * (road.widths(s, side).half + 1.7));
    board(d, p, road.heading(s), { w: 1.1, h: 0.8, z: 0.7, face: paint(0x5a3f2a, 0.9), back: paint(0x4a3524, 0.9), draw: (b) => {
      b.text(`LACET ${i + 1}`, 0, -0.01, 1.14, 0.16, paint(0xece3cc, 0.8), { align: 'center' });
      b.text(`${Math.round(1286 + p[2])} M`, 0, -0.01, 0.82, 0.2, paint(0xece3cc, 0.8), { align: 'center' });
    } });
  });
  // Les bornes, tous les kilomètres, et les jalons à neige dans l'alpage.
  for (let k = 1; k * 1000 < L; k++) {
    const p = place(k * 1000, -(road.widths(k * 1000, -1).half + 1.3));
    d.frame(p, road.heading(k * 1000));
    d.box(-0.14, -0.2, -0.2, 0.14, 0.2, 0.55, paint(0xe8e5da, 0.85), 'z');
    d.box(-0.145, -0.205, 0.42, 0.145, 0.205, 0.66, paint(0xd9b43a, 0.8), 'z');
    d.world();
  }
  for (let s = zones.alp + 40; s < L - 40; s += 22) for (const side of [1, -1] as const) {
    if (hairpins.some((h) => s > h.s0 - 10 && s < h.s1 + 10)) continue;
    const p = place(s, side * (road.widths(s, side).half + 1.35));
    d.frame(p);
    d.fine = true;
    const c = [paint(0xb3382c, 0.7), paint(0xe9e6dc, 0.7)];
    for (let k = 0; k < 5; k++) d.cylinder(0, 0, -0.2 + k * 0.42, 0.22 + k * 0.42, 0.045, 0.045, 5, c[k % 2], { top: k === 4 ? undefined : null });
    d.fine = false;
  }
  d.world();
  // Le départ : un hameau, son église ; des chalets d'alpage ; le refuge et le panneau du col.
  {
    const v = new Rng(12);
    const p0 = road.point(20, 0);
    church(d, at(p0[0] + 36, p0[1] + 46), 0.4, MOUNTAIN);
    let n = 0;
    for (let k = 0; k < 40 && n < 13; k++) {
      const x = p0[0] + v.range(-70, 210), y = p0[1] + v.range(-70, 84);
      if (clearance(ground, x, y) < 7.5 || Math.hypot(x - p0[0] - 36, y - p0[1] - 46) < 26) continue;
      if (blocks.some((b) => Math.hypot(b.x - x, b.y - y) < 18)) continue;
      const a = v.range(-0.4, 0.4) + (v.next() < 0.5 ? 0 : 1.57);
      house(d, at(x, y), a, { l: v.range(9, 14), w: v.range(7, 9), h: v.pick([3.4, 5.6]), style: MOUNTAIN, seed: k + 2, sink: 3 });
      blocks.push({ x, y, heading: a, l: 11, w: 8, h: 7 });
      n++;
    }
    for (const [s, off] of [[zones.alp + 260, 46], [zones.alp + 420, -54], [zones.alp + 640, 60], [zones.alp + 900, -44], [L - 520, 70]] as const) {
      const p = place(s, off);
      if (clearance(ground, p[0], p[1]) < 10) continue;
      house(d, p, v.range(0, 3.1), { l: v.range(8, 12), w: 6.5, h: 2.9, style: MOUNTAIN, seed: Math.round(s), sink: 3.5 });
      blocks.push({ x: p[0], y: p[1], heading: 0, l: 10, w: 7, h: 5 });
    }
    const r = place(L - 70, 26);
    house(d, r, road.heading(L - 70) + 0.1, { l: 20, w: 10, h: 5.8, style: MOUNTAIN, seed: 5, sink: 3 });
    blocks.push({ x: r[0], y: r[1], heading: road.heading(L - 70), l: 20, w: 10, h: 9 });
    flag(d, place(L - 92, 14), 2.6, 7, [0x22406b, 0xeceae2, 0xa8332b]);
    const c = place(L - 96, -7.6);
    board(d, c, road.heading(L - 96), { w: 4.2, h: 1.5, z: 0.8, face: paint(0x5a3f2a, 0.9), back: paint(0x4a3524, 0.9), draw: (b) => {
      b.text('COL DES AIGUIÈRES', 0, -0.01, 1.6, 0.32, paint(0xf0e8d2, 0.8), { align: 'center' });
      b.text(`ALTITUDE ${Math.round(1286 + c[2])} M`, 0, -0.01, 1.02, 0.28, paint(0xf0e8d2, 0.8), { align: 'center' });
    } });
    const s0 = place(58, -6);
    board(d, s0, road.heading(58), { w: 3.4, h: 1.3, z: 0.9, face: SIGN.white, draw: (b) => {
      b.text('COL DES AIGUIÈRES', 0, -0.01, 1.66, 0.25, SIGN.black, { align: 'center' });
      b.text('OUVERT', 0, -0.01, 1.12, 0.28, paint(0x2d6a3f, 0.6), { align: 'center' });
    } });
  }
  // Un troupeau, à l'estive.
  {
    const v = new Rng(41);
    const c = place(zones.alp + 520, 62);
    for (let k = 0; k < 34; k++) {
      const x = c[0] + v.gauss() * 26, y = c[1] + v.gauss() * 18;
      if (clearance(ground, x, y) < 8) continue;
      d.frame(at(x, y), v.next() * 6.283);
      d.fine = true;
      const wool = paint(v.pick([0xe4ded0, 0xd8d0be, 0xece7dc]), 0.95);
      d.cylinder(0, 0, 0.32, 0.5, 0.2, 0.31, 7, wool, { top: null });
      d.cylinder(0, 0, 0.5, 0.78, 0.31, 0.2, 7, wool);
      d.cylinder(0.26, 0, 0.36, 0.72, 0.2, 0.16, 6, wool);
      d.box(0.38, -0.09, 0.5, 0.62, 0.09, 0.74, paint(0x3b342c, 0.9), '');
      for (const lx of [-0.14, 0.3]) for (const ly of [-0.11, 0.11]) d.box(lx - 0.03, ly - 0.03, 0, lx + 0.03, ly + 0.03, 0.36, paint(0x3b342c, 0.9), 'z');
      d.fine = false;
    }
    d.world();
  }
  scene.add(d.build({ far: 1000, near: q === 'low' ? 80 : 150, shadows: q !== 'low' }));

  // ── Le sol ──
  const G = lookIndex('grass'), M = lookIndex('meadow'), D = lookIndex('dirt'), R = lookIndex('rock'), SNOW = lookIndex('concrete'), S = lookIndex('gravel');
  const cover = (x: number, y: number, z: number, slope: number, out: Float32Array): void => {
    out.fill(0);
    const n = fbm(x / 38, y / 38, 3, 77), big = fbm(x / 130, y / 130, 3, 181);
    const rock = smooth(0.7, 1.02, slope + 0.22 * n + 0.1 * smooth(300, 520, z));
    const tree = smooth(395, 255, z + 70 * big) * (1 - 0.75 * smooth(0.12, 0.4, fbm(x / 85 + 5, y / 85, 2, 182)));
    const litter = tree * smooth(6, 60, z) * (0.75 + 0.25 * n);
    const alp = smooth(230, 400, z + 40 * n);
    const scree = smooth(0.42, 0.7, slope) * smooth(330, 470, z) * smooth(-0.1, 0.3, n);
    const snow = smooth(640, 760, z + 60 * n) * smooth(1.25, 0.8, slope);
    out[R] = rock * (1 - snow);
    out[SNOW] = snow;
    const rest = (1 - rock) * (1 - snow);
    out[S] = rest * scree;
    out[D] = rest * (1 - scree) * litter;
    const left = rest * (1 - scree) * (1 - litter);
    out[M] = left * (0.2 + 0.8 * alp);
    out[G] = left * (0.8 - 0.8 * alp);
  };
  const shade = bakeShade(COL, 2.5, map.plants, sky.direction, blocks);
  const material = groundMaterial({
    ambient: sky.ambient,
    palette: {
      asphalt: [0x56534f, 0x6e6a63, 0.9], concrete: [0xdfe4ea, 0xf3f5f7, 0.7], gravel: [0x8f877a, 0xa79e8f, 0.95], dirt: [0x565036, 0x726543, 0.97],
      grass: [0x566a34, 0x75803f, 0.97], meadow: [0x7a7d46, 0x9a9159, 0.97], rock: [0x7b756c, 0xa29b8f, 0.93], kerb: [0x8a8a86, 0x8a8a86, 0.7],
    },
    wear: 1, shade, shadeBox: COL,
    paint: `
float paint(float s, float d, float e) {
  if (e > 0.0) return 0.0;
  float p = bar(e + 0.22, 0.05) * dash(s / 5.0, 0.6);
  p = max(p, bar(d, 0.05) * dash(s / 13.0, 0.23));
  return p * 0.85;
}
vec3 paintTone(float s, float d, float e) { return vec3(0.74, 0.73, 0.68); }
`,
  });
  const extent = ribbonExtent(ground, 0, 7);
  scene.addGround(
    material,
    terrainTiles(ground, [extent], COL, { ground: cover, cell: 4, tile: 64 }, material.terrain),
    ribbonTiles(ground, 0, extent, { ground: cover, tile: 120, gum: (s) => (hairpins.some((h) => s > h.s0 - 30 && s < h.s1 + 14) ? 0.5 : 0.14) }, material.material),
    farLand(ground, COL, {
      height: (x, y) => {
        const r = Math.hypot(x - 160, y - 640);
        const t = smooth(1000, 2600, r);
        return mountain(Math.max(COL.x0, Math.min(COL.x1, x)), Math.max(COL.y0, Math.min(COL.y1, y))) * (1 - t) * 0.9 + t * (40 + 820 * ridged(x / 1900 + 1.7, y / 1900 + 0.3, 5, 301) + 260 * fbm(x / 3600, y / 3600, 2, 302)) + 0.35 * t * (y > 1200 ? 160 : 0);
      },
      ground: (x, y, z, slope, out) => {
        cover(x, y, z * 0.9, slope, out);
        // La forêt du lointain : pas d'arbres, une teinte de sous-bois verte et sombre.
        out[G] += 0.8 * out[D];
        out[D] *= 0.2;
        const snow = smooth(520, 760, z + 120 * fbm(x / 300, y / 300, 3, 78)) * smooth(1.5, 0.75, slope);
        for (let i = 0; i < 8; i++) out[i] *= 1 - snow;
        out[SNOW] += snow;
      },
      ao: (x, y, z, slope) => 1 - 0.42 * smooth(330, 250, z * 0.9 + 70 * fbm(x / 130, y / 130, 2, 181)) * smooth(10, 60, z) * smooth(1.2, 0.8, slope),
      radius: 11000, rings: 64, around: 300,
    }, material.terrain),
  );

  const leaf = new PlantLayer(map.plants, { near: q === 'low' ? 20 : q === 'high' ? 60 : 34, middle: q === 'low' ? 50 : q === 'high' ? 140 : 88, far: 1500, sun: sky.direction, sunColor: 0xffc590, shadows: q !== 'low', ambient: sky.ambient, tints: { larch: 0xf2e0b4 } });
  scene.add(leaf);
  scene.add(new RockLayer(map.rocks, { color: 0x938b7f, reach: q === 'low' ? 120 : 280, shadows: q !== 'low' }));
  if (q !== 'low') {
    scene.add(new GrassLayer(ground, {
      radius: q === 'high' ? 56 : 40, chunk: 8, perChunk: q === 'high' ? 200 : 130, tint: 0xd9d8b0, uniforms: leaf.uniforms,
      kinds: [
        { cell: CELL.grass, width: 0.55, height: 0.36 },
        { cell: CELL.tall, width: 0.6, height: 0.6 },
        { cell: CELL.flowers, width: 0.5, height: 0.42 },
        { cell: CELL.fern, width: 1, height: 0.62 },
        { cell: CELL.heather, width: 0.7, height: 0.36 },
      ],
      pick: (x, y, _s, r, slope) => {
        if (slope > 0.9) return null;
        const z = ground.terrain.height(x, y);
        const forest = smooth(330, 220, z) * smooth(8, 40, z);
        if (r < 0.35 * forest) return { kind: 3, scale: 0.55 + 0.9 * hash2(Math.floor(x * 7), Math.floor(y * 7), 3) };
        if (forest > 0.5 && r < 0.62) return null;
        if (r > 0.93) return { kind: z > 240 ? 4 : 2, scale: 0.8 };
        return r < 0.6 ? { kind: 0, scale: 0.5 + 0.6 * r } : { kind: 1, scale: 0.5 + 0.4 * r };
      },
    }));
  }
  const props = propLayer(map.props);
  scene.add(props);
  scene.setProps(props.set);
  return scene;
}
