// Le décor du Circuit du Grand Pré : une belle matinée, le soleil bas au-dessus de la ligne droite, un pays d'herbages et de haies.
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapSceneOptions } from '../types.ts';
import { Rng, clamp, fbm, plateau, smooth, spline, type Knot } from '../kit/num.ts';
import { clearance } from '../kit/scatter.ts';
import { BaseScene } from '../scene/base.ts';
import { barn, church, flag, footbridge, grandstand, house, pitBuilding, tent, truck, windmill, VILLAGE } from '../scene/buildings.ts';
import { Decor, paint } from '../scene/decor.ts';
import { GRASS_KINDS, GrassLayer } from '../scene/grass.ts';
import { groundMaterial, lookIndex } from '../scene/groundMaterial.ts';
import { farLand, ribbonExtent, ribbonTiles, terrainTiles } from '../scene/groundMesh.ts';
import { PlantLayer } from '../scene/plants.ts';
import { propLayer } from '../scene/props.ts';
import { FenceLayer, SIGN, board, concreteWall, rail, tyreWall } from '../scene/roadside.ts';
import { bakeShade, type ShadeBlock } from '../scene/shade.ts';
import { Sky } from '../scene/sky.ts';
import { CIRCUIT, type CircuitMap } from './map.ts';

const RED = 0xa8332b, NAVY = 0x22406b, CREAM = 0xefe9d8;

export function circuitScene(map: CircuitMap, options: MapSceneOptions): BaseScene {
  const q = options.quality;
  const sky = new Sky({
    azimuth: -58, elevation: 31, sun: 0xffecd0, sunPower: 3.5, glow: 0xffdcae, glowPower: 0.5,
    zenith: 0x1f5ea8, mid: 0x7fb2de, horizon: 0xdbe6ea, bounce: 0x676a5a,
    clouds: { cover: 0.53, soft: 0.1, light: 0xffffff, dark: 0xa9b7c8, scale: 1.7, alpha: 0.96, high: 0.3 },
    ambient: 0.8, fog: { color: 0xcfe0e8, density: 0.00036 }, exposure: 1.02, shadow: { size: 120, map: q === 'low' ? 1024 : q === 'high' ? 4096 : 2048 },
  }, true);
  const scene = new BaseScene(sky, options);
  const { road, length: L, marks } = map;
  const ground = map.groundModel;
  const T = marks.turn;
  const z = (x: number, y: number): number => ground.height(x, y);
  const at = (x: number, y: number): V3 => [x, y, z(x, y)];
  const place = (s: number, d: number): V3 => {
    const p = road.point(((s % L) + L) % L, d);
    return [p[0], p[1], z(p[0], p[1])];
  };
  const head = (s: number): number => road.heading(((s % L) + L) % L);

  // ── Le bâti ──
  const d = new Decor();
  const fence = new FenceLayer();
  const blocks: ShadeBlock[] = [];
  for (const w of map.walls) {
    const mid = w.points[w.points.length >> 1];
    const next = w.points[(w.points.length >> 1) + 1] ?? w.points[w.points.length - 1];
    const heading = Math.atan2(next[1] - mid[1], next[0] - mid[0]);
    const b = ground.branches(mid[0], mid[1])[0];
    // Le côté de la piste, vu du mur.
    const c = road.point(b ? b.u * road.ds : 0);
    const side: 1 | -1 = -Math.sin(heading) * (c[0] - mid[0]) + Math.cos(heading) * (c[1] - mid[1]) > 0 ? 1 : -1;
    if (w.kind === 'rail') {
      rail(d, w, { side, rows: 2, z0: 0.22, post: 2 });
      if (w === map.walls[1]) {
        fence.add(w.points, 1, 3.6, -side * 0.4);
        fence.posts(d, w.points, 0, 3.6, 4, -side * 0.4);
      }
    } else if (w.kind === 'concrete') {
      concreteWall(d, w, { body: paint(0xe4e2da, 0.8), stripe: paint(RED, 0.6) });
      fence.add(w.points, 1.05, 2.6);
      fence.posts(d, w.points, 0.6, 2.6, 4);
    } else if (w.kind === 'tyres') tyreWall(d, w, side);
  }
  // Les stands et la tour.
  const pitS = L - 10;
  const pitAt = place(pitS, -24.5);
  pitBuilding(d, pitAt, head(pitS) + Math.PI, { l: 132, w: 10, accent: RED, name: 'GRAND PRÉ' });
  blocks.push({ x: pitAt[0], y: pitAt[1] - 5, heading: 0, l: 132, w: 10, h: 8 });
  // Les tribunes.
  for (const [s, l, rows, roof, seat] of [[L - 6, 112, 15, true, NAVY], [L + 108, 60, 10, false, 0x7a8288], [L - 120, 64, 10, false, 0x7a8288]] as const) {
    const p = place(s, 20);
    grandstand(d, p, head(s), { l, rows, roof, seed: Math.round(s), seat, accent: RED, fill: 0.62 });
    blocks.push({ x: p[0], y: p[1] + 7, heading: head(s), l, w: 13, h: roof ? 11 : 6 });
  }
  {
    const p = place(T.Lavoir.mid + 6, 58);
    grandstand(d, p, head(T.Lavoir.mid + 6), { l: 46, rows: 9, roof: false, seed: 5, seat: NAVY, accent: RED, fill: 0.55 });
    const p2 = place(T.Moulin.mid, 56);
    grandstand(d, p2, head(T.Moulin.mid), { l: 34, rows: 7, roof: false, seed: 9, seat: NAVY, accent: RED, fill: 0.5 });
  }
  // Le portique du départ.
  {
    const p = place(0, 0);
    d.frame(p, head(0));
    const steel = paint(0xc6c9cb, 0.45, 0.25);
    for (const y of [-9.4, 9.4]) for (const x of [-0.5, 0.5]) d.bar([x, y, -0.5], [x, y, 7.4], 0.26, steel);
    for (const x of [-0.5, 0.5]) for (const h of [6, 7.4]) d.bar([x, -9.4, h], [x, 9.4, h], 0.18, steel);
    for (let k = 0; k < 12; k++) {
      const y0 = -9.4 + (18.8 * k) / 12, y1 = y0 + 18.8 / 12;
      for (const x of [-0.5, 0.5]) d.bar([x, y0, k % 2 ? 6 : 7.4], [x, y1, k % 2 ? 7.4 : 6], 0.1, steel);
    }
    d.box(-0.62, -7.4, 5.7, -0.5, 7.4, 7.5, paint(RED, 0.55), '');
    d.box(0.5, -7.4, 5.7, 0.62, 7.4, 7.5, paint(NAVY, 0.55), '');
    for (let k = 0; k < 5; k++) {
      const y = -3.2 + 1.6 * k;
      d.box(-0.9, y - 0.45, 4.4, -0.6, y + 0.45, 5.6, paint(0x17181a, 0.6), '');
      for (const h of [4.72, 5.28]) {
        const ring = Array.from({ length: 12 }, (_, i) => [-0.91, y - 0.22 * Math.cos((i * Math.PI) / 6), h + 0.22 * Math.sin((i * Math.PI) / 6)]);
        d.face(ring.reverse(), h < 5 ? paint(0x3a0d0b, 0.35) : paint(0x3a0d0b, 0.35));
      }
    }
    const c = d.toWorld([-0.63, 0, 6.05]);
    d.frame(c, head(0) - Math.PI / 2);
    d.text('GRAND PRÉ', 0, -0.01, 0, 1.05, paint(CREAM, 0.5), { align: 'center' });
    d.world();
  }
  // La passerelle du Pont, et une autre après l'Épingle.
  {
    const s = 0.5 * (T.Pont.s1 + T['Peupliers 1'].s0);
    footbridge(d, place(s, 0), head(s), { y0: -13, y1: 13, z: 5.6, name: 'LE PONT', color: NAVY, text: CREAM });
    const s2 = T.Moulin.s1 + 150;
    footbridge(d, place(s2, 0), head(s2), { y0: -13, y1: 13, z: 5.6, name: 'REVFORGE', color: RED, text: CREAM });
  }
  // Les panneaux de freinage, du côté extérieur.
  for (const [name, marks2] of [['Lavoir', [200, 150, 100, 50]], ['Moulin', [150, 100, 50]], ['Dévers', [100, 50]], ['Fontaine', [100, 50]], ['Ruchers', [100, 50]], ['Grand Pré', [50]]] as const) {
    const t = T[name];
    for (const m of marks2) {
      const s = t.s0 - m + 8;
      const p = place(s, -t.side * (name === 'Lavoir' ? 8.6 : 8.4));
      board(d, p, head(s), { w: 0.95, h: 1.25, z: 0.5, face: SIGN.white, draw: (k) => k.text(String(m), 0, -0.008, 0.95, 0.42, SIGN.black, { align: 'center' }) });
    }
  }
  // Les postes de commissaires : une cabane, un panneau à damier, un drapeau.
  const rng = new Rng(8);
  for (const name of Object.keys(T)) {
    const t = T[name];
    const s = t.s0 - 14;
    const side = -t.side;
    const w = road.widths(((s % L) + L) % L, side as 1 | -1);
    const p = place(s, side * (w.platform + 6));
    d.frame(p, head(s));
    d.box(-1.4, -1.2, -0.6, 1.4, 1.2, 0.5, paint(0x9d9a92, 0.9), 'z');
    d.box(-1.2, -1, 0.5, 1.2, 1, 2.7, paint(0xe5e1d4, 0.8), 'z');
    d.box(-1.5, -1.3, 2.7, 1.5, 1.3, 2.85, paint(RED, 0.7), '');
    d.face([[-1.21, 0.6, 1.4], [-1.21, -0.6, 1.4], [-1.21, -0.6, 2.2], [-1.21, 0.6, 2.2]], paint(0x27303a, 0.2));
    d.world();
    flag(d, place(s + 3, side * (w.platform + 6)), head(s) + 0.6 + rng.next(), 4.6, [0xe8c33a]);
  }
  // Les panneaux publicitaires : le nom du circuit, de la couleur.
  const words = ['GRAND PRÉ', 'REVFORGE', 'LE LAVOIR', 'GRAND PRÉ', 'LES PEUPLIERS', 'REVFORGE', 'LA BUTTE'];
  const colors = [[RED, CREAM], [NAVY, CREAM], [0xe3b23c, 0x24262a], [0x2f6a4c, CREAM]];
  const hoard = (s: number, off: number, k: number): void => {
    const p = place(s, off);
    const [bg, fg] = colors[k % colors.length];
    const h = head(s) + (off > 0 ? 0 : Math.PI);
    d.frame(p, h);
    d.fine = false;
    d.box(-3.4, 0, 0.1, 3.4, 0.12, 1.1, paint(bg, 0.6), 'z');
    d.fine = true;
    d.text(words[k % words.length], 0, -0.012, 0.36, 0.5, paint(fg, 0.55), { align: 'center' });
    d.fine = false;
    d.world();
  };
  for (let k = 0; k < 18; k++) hoard(L + 70 + k * 7.4 + (k > 8 ? 60 : 0), 14.2, k);
  for (let k = 0; k < 9; k++) hoard(T['Grand Pré'].s1 + 60 + k * 7.4, 14.2, k + 2);
  for (let k = 0; k < 6; k++) hoard(T.Butte.s1 + 130 + k * 22, -13, k);
  for (let k = 0; k < 5; k++) hoard(T.Bascule.s1 + 70 + k * 20, 13.5, k + 1);
  // Le paddock.
  for (let i = 0; i < 9; i++) truck(d, place(L - 70 + i * 17, -51 - (i % 2) * 2), Math.PI / 2 + 0.02 * (i % 3), [0xe9e7e0, RED, NAVY, 0x3a3d40, 0xd9b24a][i % 5], [0x2b2f34, 0xe9e7e0, 0xc8473a][i % 3]);
  for (let i = 0; i < 10; i++) tent(d, place(L - 74 + i * 15, -39.5 - (i % 2)), 0, 5, [0xf0ede4, 0xf0ede4, RED, 0xf0ede4, NAVY][i % 5]);
  for (let i = 0; i < 7; i++) flag(d, place(L - 60 + i * 20, 46), 0.4, 11, [[RED, CREAM], [NAVY, CREAM], [0xe3b23c, 0x2f6a4c]][i % 3]);
  // Les repères du pays : le moulin de l'Épingle, la grange, le lavoir, les ruches, le village et son clocher.
  windmill(d, at(34, -512), -0.5);
  blocks.push({ x: 34, y: -512, heading: 0, l: 8, w: 8, h: 11 });
  barn(d, at(300, -108), 0.2);
  barn(d, at(266, -92), 1.75, { l: 14, w: 9, h: 4 });
  blocks.push({ x: 300, y: -108, heading: 0.2, l: 24, w: 12, h: 7 });
  {
    d.frame(at(540, 64), 0.3);
    const stone = paint(0xb3a68c, 0.95);
    d.box(-7, -4, -1, 7, -3.6, 0.8, stone, 'z');
    d.box(-7, 3.6, -1, 7, 4, 2.8, stone, 'z');
    d.box(-5, -2.2, -0.2, 5, 2.2, 0.35, paint(0x3f6470, 0.08), 'z');
    for (const x of [-6.5, -2.2, 2.2, 6.5]) d.bar([x, -3.6, 0], [x, -3.6, 2.8], 0.26, paint(0x6b4f36, 0.9));
    d.gable(-7.4, -4.4, 7.4, 4.4, 2.8, 2.6, paint(0x8a4b33, 0.88), paint(0x6b4f36, 0.9), 0.3);
    d.world();
  }
  for (let i = 0; i < 12; i++) {
    const p = at(-432 + (i % 6) * 3.2, -262 - Math.floor(i / 6) * 4.5);
    d.frame(p, 0.4 + 0.1 * (i % 3));
    d.box(-0.3, -0.3, 0.25, 0.3, 0.3, 1.1, paint([0xe4d7a8, 0x9fb7c4, 0xd8a24a, 0xc8d0bd][i % 4], 0.85), 'z');
    d.box(-0.36, -0.36, 1.1, 0.36, 0.36, 1.18, paint(0xb9bcbd, 0.5, 0.4), '');
  }
  d.world();
  {
    const v = new Rng(77);
    church(d, at(-40, 214), 0.5, VILLAGE);
    for (let i = 0; i < 26; i++) {
      const a = i * 2.39, r = 26 + 7.5 * Math.sqrt(i) * 2.4;
      const x = -40 + Math.cos(a) * r * 1.6, y = 214 + Math.sin(a) * r * 0.55;
      if (y < 150 || y > 282) continue;
      house(d, at(x, y), a + v.range(-0.3, 0.3), { l: v.range(9, 15), w: v.range(7, 9), h: v.pick([3.2, 5.8, 5.8]), style: VILLAGE, seed: i + 3 });
      blocks.push({ x, y, heading: a, l: 11, w: 8, h: 7 });
    }
  }
  scene.add({ object: fence.finish().object, dispose: () => fence.dispose() });
  scene.add(d.build({ far: 1300, near: q === 'low' ? 90 : 190, shadows: q !== 'low' }));

  // ── Le sol ──
  const G = lookIndex('grass'), M = lookIndex('meadow'), D = lookIndex('dirt');
  const inside = (x: number, y: number): boolean => x > -420 && x < 660 && y > -710 && y < 128;
  const cover = (x: number, y: number, _z: number, slope: number, out: Float32Array): void => {
    out.fill(0);
    let wild = smooth(-0.1, 0.35, fbm(x / 120, y / 120, 2, 77));
    if (!inside(x, y)) {
      // Les champs : prés, chaumes, quelques labours.
      const f = map.fields.at(x, y);
      const v = map.fields.value[f.id];
      wild = v < 0.3 ? 0.1 : v < 0.62 ? 0.75 : 1;
      if (v > 0.86) out[D] = smooth(1.5, 4, f.edge) * 0.8;
    }
    out[D] = Math.max(out[D], 0.6 * smooth(0.5, 0.9, slope));
    out[G] = (1 - out[D]) * (1 - wild);
    out[M] = (1 - out[D]) * wild;
  };
  // Au loin, des bois sombres sur les coteaux.
  const R = lookIndex('rock');
  const horizon = (x: number, y: number, z0: number, slope: number, out: Float32Array): void => {
    cover(x, y, z0, slope, out);
    const wood = smooth(0.02, 0.1, fbm(x / 520 + 3, y / 520, 3, 401) + 0.22 * smooth(1500, 4200, Math.hypot(x, y)) - 0.08) * smooth(700, 1000, Math.hypot(x - 120, y + 310));
    for (let i = 0; i < 8; i++) out[i] *= 1 - wood;
    out[R] += wood;
  };
  const shade = bakeShade(CIRCUIT, 2, map.plants, sky.direction, blocks);
  const material = groundMaterial({
    ambient: sky.ambient,
    palette: {
      asphalt: [0x565553, 0x6b6966, 0.9], concrete: [0x8d8b84, 0xa5a29a, 0.85], gravel: [0xb09a74, 0xcbb78e, 0.95], dirt: [0x6f5b42, 0x8d785a, 0.97],
      grass: [0x57713a, 0x808f4e, 0.97], meadow: [0x6f7f40, 0xa39c5e, 0.97], rock: [0x3f5230, 0x53663a, 0.97], kerb: [0x8a8a86, 0x8a8a86, 0.7],
    },
    mow: 0.13, wear: 0.25, kerb: [RED, 0xe8e5da], shade, shadeBox: CIRCUIT,
    paint: `
float wrapS(float s) { return s > ${(L / 2).toFixed(2)} ? s - ${L.toFixed(3)} : s; }
float paint(float s, float d, float e) {
  float q = wrapS(s);
  float p = bar(e + 0.35, 0.07);
  if (e < 0.0) {
    // La ligne, son damier, les places de la grille.
    float on = step(e, -0.35);
    if (abs(q) < 3.0) p = max(p, on * inside(q, 0.0, 0.9) * (abs(dash(q / 0.9, 0.5) - dash(d / 0.9, 0.5))));
    if (q > -62.0 && q < -8.0) {
      float k = floor((-q - 9.6) / 8.0);
      float front = -9.6 - 8.0 * k;
      float side = mod(k, 2.0) < 0.5 ? 2.2 : -2.2;
      if (k >= 0.0 && k < 6.0) {
        float a = abs(d - side);
        p = max(p, inside(a, -2.0, 1.25) * bar(q - front, 0.07));
        p = max(p, bar(a - 1.25, 0.06) * inside(q, front - 0.7, front + 0.07));
      }
    }
  } else if (d < -8.0) {
    // La voie des stands.
    float on = inside(q, ${(marks.pit.from + 80 - L).toFixed(1)}, 188.0);
    p = max(0.0, on * bar(d + 16.4, 0.07));
    p = max(p, on * step(d, -16.4) * step(-22.4, d) * bar(fract(q / 6.0) * 6.0 - 3.0, 0.06) * 0.9);
  }
  return p;
}
vec3 paintTone(float s, float d, float e) { return vec3(0.80, 0.79, 0.75); }
`,
  });
  // La trajectoire, et la gomme : au freinage surtout.
  const line: Knot[] = [], gumKnots: Knot[] = [];
  for (const t of Object.values(T)) {
    line.push([t.s0 - 12, -t.side * 3.4], [t.mid, t.side * 4.1], [t.s1 + 14, -t.side * 3.2]);
    const hard = clamp((95 - t.radius) / 60, 0.1, 1);
    gumKnots.push([t.s0 - 60 - 60 * hard, 0.12], [t.s0 - 8, 0.35 + 0.65 * hard], [t.mid, 0.35 + 0.4 * hard], [t.s1 + 20, 0.3 + 0.2 * hard]);
  }
  const lineOf = spline(line, L), gumOf = spline(gumKnots, L);
  const extent = ribbonExtent(ground, 0, 3);
  const tileCells = 64;
  scene.addGround(
    material,
    terrainTiles(ground, [extent], CIRCUIT, { ground: cover, cell: 4, tile: tileCells }, material.terrain),
    ribbonTiles(ground, 0, extent, { ground: cover, line: (s) => clamp(lineOf(s), -4.4, 4.4), gum: (s) => clamp(gumOf(s) + 0.5 * plateau(((s + L / 2) % L) - L / 2, -50, 20, 20), 0.08, 1) }, material.material),
    farLand(ground, CIRCUIT, { height: (x, y) => { const r = Math.hypot(x - 120, y + 310); return 6 + 26 * fbm(x / 700, y / 700, 4, 91) + smooth(900, 2600, r) * 95 * (0.45 + 0.75 * fbm(x / 1100 + 4, y / 1100, 3, 17)) + smooth(2600, 6500, r) * 170 * (0.5 + 0.8 * fbm(x / 2100 + 1, y / 2100, 3, 23)); }, ground: horizon, radius: 7500, rings: 40, around: 280 }, material.terrain),
  );

  // ── Les arbres, l'herbe, les objets ──
  const leaf = new PlantLayer(map.plants, { near: q === 'low' ? 24 : q === 'high' ? 70 : 42, middle: q === 'low' ? 60 : q === 'high' ? 170 : 110, far: 2200, sun: sky.direction, sunColor: 0xffecc8, shadows: q !== 'low', ambient: sky.ambient });
  scene.add(leaf);
  if (q !== 'low') {
    scene.add(new GrassLayer(ground, {
      radius: q === 'high' ? 62 : 46, chunk: 8, perChunk: q === 'high' ? 230 : 150, kinds: GRASS_KINDS, tint: 0xd8e2b6,
      uniforms: leaf.uniforms,
      pick: (x, y, _s, r) => {
        const c = clearance(ground, x, y);
        // Tondu au bord de la piste ; haut et fleuri plus loin.
        if (c < 1.5) return null;
        const wild = smooth(-0.15, 0.4, fbm(x / 46, y / 46, 2, 5)) * smooth(1.5, 7, c);
        if (r < 0.12 + 0.4 * wild) return { kind: 1, scale: 0.4 + 0.45 * wild + 0.4 * r };
        return r > 0.965 ? { kind: 2, scale: 0.7 } : { kind: 0, scale: 0.5 + 0.5 * r };
      },
    }));
  }
  const props = propLayer(map.props);
  scene.add(props);
  scene.setProps(props.set);
  return scene;
}
