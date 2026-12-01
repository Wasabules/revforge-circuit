// Le décor de Ville-Basse : une nuit claire après l'averse. La lune est basse et douce ; la lumière est celle des rues.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapSceneOptions } from '../types.ts';
import type { Lamp } from '../kit/lights.ts';
import type { Lot } from '../kit/lots.ts';
import { Rng, fbm, hash2 } from '../kit/num.ts';
import { breathe } from '../scene/base.ts';
import { church, house, MOUNTAIN } from '../scene/buildings.ts';
import { Decor, paint } from '../scene/decor.ts';
import { FacadeLayer, facadeDetails, lotStyle, trade, type FacadeLot } from '../scene/facades.ts';
import { bakeLamps, type Glow } from '../scene/lamps.ts';
import { LawnLayer, type LawnPiece } from '../scene/lawn.ts';
import { NightScene } from '../scene/night.ts';
import { ParkedLayer, parkedModels, parkedShade } from '../scene/parked.ts';
import { PlantLayer } from '../scene/plants.ts';
import { propLayer } from '../scene/props.ts';
import { concreteWall } from '../scene/roadside.ts';
import { Sky } from '../scene/sky.ts';
import { bandstand, bench, bollard, busShelter, cafe, digger, forgeWheel, fountain, kiosk, lampPost, lorry, parterre, planter, posterColumn, roadworkFence, signalLamps, trafficLight } from '../scene/street.ts';
import { URBAN, carUniforms, markTiles, urbanMaterial, urbanTiles, type UrbanKind } from '../scene/urban.ts';
import { waterLayer } from '../scene/water.ts';
import type { VilleMap } from './map.ts';
import { villeMarks } from './marks.ts';
import { BED, BRIDGE, CAFE_BOXES, CANAL, CITY, COBBLED, TABLES, TUNNEL } from './plan.ts';

const ADS = [0x4a7488, 0x86566a, 0xa8894e, 0x5a7a62, 0x6a6290, 0x9a5f4e];

export async function villeScene(map: VilleMap, options: MapSceneOptions): Promise<NightScene> {
  const q = options.quality;
  const stock = parkedModels();
  const sky = new Sky({
    azimuth: 128, elevation: 38, sun: 0xa9c0ea, sunPower: 0.16, glow: 0x9aa6c0, glowPower: 0.06,
    zenith: 0x0d1018, mid: 0x1d1e25, horizon: 0x453d3b, bounce: 0x1c1d22,
    clouds: { cover: 0.42, soft: 0.2, light: 0x37343a, dark: 0x15161d, scale: 1.1, alpha: 0.75, high: 0.12 },
    ambient: 1.35, fog: { color: 0x211f25, density: 0.0021 }, exposure: 1.4, disc: 0.05, soft: 0.3, cloudSpeed: 0.0025,
  }, options.shadows ?? q);
  const ground = map.groundModel;
  const terrain = ground.terrain;
  const z = (x: number, y: number): number => ground.height(x, y);

  // ── Les immeubles ──
  const lots: FacadeLot[] = [];
  const spill: Lamp[] = [];
  const recent: Parameters<typeof trade>[2] = [];
  const add = (lot: Lot, far = false): void => {
    const m = lot.front[Math.floor(lot.front.length / 2)];
    let low = 1e9, sum = 0;
    for (const p of lot.front) {
      const h = far ? terrain.height(p[0], p[1]) : terrain.height(p[0], p[1]) + 0.09;
      low = Math.min(low, h);
      sum += h;
    }
    const base = lotStyle(lot), style = base.shop ? trade(base, lot, recent) : base;
    const f = { lot, style, z: sum / lot.front.length, low };
    lots.push(f);
    if (far || style.shop !== 1) return;
    // Une vitrine ouverte éclaire son trottoir.
    const a = lot.front[0], b = lot.front[1], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 4) return;
    const nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l;
    for (let k = 0; k < Math.max(1, Math.round(l / 5)); k++) {
      const t = (k + 0.5) / Math.max(1, Math.round(l / 5));
      const x = a[0] + (b[0] - a[0]) * t + nx * 0.9, y = a[1] + (b[1] - a[1]) * t + ny * 0.9, g = terrain.height(x, y);
      spill.push({ kind: 'spill', at: [x, y, g], heading: 0, head: [x, y, g + 1.9], color: style.shopColor, power: 0.5, reach: 9, hidden: true });
    }
    void m;
  };
  for (const f of map.fronts) for (const l of f.lots) add(l);
  // L'autre rive du canal, et la ville au loin : les mêmes immeubles, hors d'atteinte.
  const far: FacadeLot[] = [];
  const rng = new Rng(5);
  const row = (x: number, y: number, ux: number, uy: number, length: number, district: string, floors: readonly [number, number], lift: number): void => {
    for (let t = 0; t < length; ) {
      const w = Math.min(length - t, rng.range(11, 19));
      if (w < 5) break;
      const a: [number, number] = [x + ux * t, y + uy * t], b: [number, number] = [a[0] + ux * w, a[1] + uy * w], d = 12;
      const lot: Lot = { front: [a, b], back: [[a[0] - uy * d, a[1] + ux * d], [b[0] - uy * d, b[1] + ux * d]], length: w, district, floors: floors[0] + rng.int(floors[1] - floors[0] + 1), seed: Math.floor(rng.next() * 1e9), corner: false, prev: 0, next: 0 };
      const style = lotStyle(lot);
      far.push({ lot, style: { ...style, shop: style.shop === 1 && rng.next() < 0.5 ? 0 : style.shop, lit: style.lit * 1.1 }, z: lift, low: lift - 3, far: true });
      t += w;
    }
  };
  // Les fronts tournés vers la ville : l'îlot à gauche.
  row(CANAL.x0 - 3, -100, 0, 1, 780, 'quay', [3, 5], 1.2);
  row(CANAL.x0 - 60, -60, 0, 1, 700, 'boulevard', [6, 8], 1.4);
  for (let k = 0; k < 4; k++) {
    row(1010 + 70 * k, 720, 0, -1, 900, k % 2 ? 'works' : 'boulevard', [5 + k, 8 + k], 6 + 2 * k);
    row(980, -150 - 70 * k, -1, 0, 1100, k % 2 ? 'boulevard' : 'works', [5 + k, 7 + k], -1);
    row(-100, 730 + 75 * k, 1, 0, 1100, k % 2 ? 'works' : 'boulevard', [4 + k, 7 + k], 8 + 3 * k);
  }
  // Au bout des impasses.
  row(338, -78, -1, 0, 16, 'centre', [3, 4], z(330, -60));
  row(648, -78, -1, 0, 16, 'centre', [3, 4], z(640, -60));
  row(848, -78, -1, 0, 16, 'old', [3, 3], z(840, -60));
  row(916, 149, 0, -1, 17, 'old', [3, 3], z(900, 140));
  row(916, 294, 0, -1, 17, 'old', [2, 3], z(900, 285));
  row(472, 652, 1, 0, 16, 'centre', [3, 4], z(480, 630));
  await breathe();

  // ── Les lumières ──
  const allLamps = [...map.lamps, ...spill];
  const built = (x: number, y: number): boolean => {
    const d = map.streets.distance(x, y);
    if (d > -3.2 || map.streets.block < 0) return false;
    const b = map.streets.blocks[map.streets.block];
    return b.kind === 'built' || (b.kind === 'quay' && x > CANAL.x1 + 1);
  };
  const lamps = bakeLamps(allLamps, CITY, 1, (x, y) => terrain.height(x, y), built, {
    pale: 0.72, tight: 0.7, moon: { toward: sky.direction, color: new THREE.Color().setHex(sky.style.sun, THREE.SRGBColorSpace).multiplyScalar(sky.style.sunPower * 1.5), height: 16 },
  });
  const glows: Glow[] = [], mirrored: Glow[] = [];
  for (const l of map.lamps) {
    const big = l.kind === 'ceiling' ? 0.7 : l.kind === 'lantern' ? 1.2 : 1.7;
    glows.push({ x: l.head[0], y: l.head[1], z: l.head[2], color: l.color, size: big * (0.7 + 0.5 * l.power), power: l.kind === 'ceiling' ? 0.35 : 0.5 * l.power + 0.12 });
    mirrored.push({ x: l.head[0], y: l.head[1], z: l.head[2], color: l.color, size: 0.62, power: 13 * (0.4 + 0.6 * l.power) });
  }
  const d = new Decor(192);
  const glow = (x: number, y: number, h: number, color: number, size: number, power: number): void => {
    glows.push({ x, y, z: h, color, size, power });
  };
  const SIGNALS = [0xff2a18, 0xff9a1a, 0x2aff8a] as const;
  for (const s of map.signals) {
    const at: V3 = [s.x, s.y, s.z];
    trafficLight(d, at, s.heading);
    signalLamps(at, s.heading).forEach((p, k) => {
      const g = { x: p[0], y: p[1], z: p[2], color: SIGNALS[k], size: 0.7, power: 1.5, phase: s.phase, slot: k as 0 | 1 | 2 };
      glows.push(g);
      mirrored.push({ ...g, size: 0.5, power: 7 });
    });
  }
  for (const l of map.lamps) lampPost(d, l);

  // ── Le mobilier ──
  map.spots.forEach((s, k) => {
    const at: V3 = [s.x, s.y, s.z], lift = (x: number, y: number): number => z(s.x + x, s.y + y) - s.z;
    switch (s.kind) {
      case 'bollard': bollard(d, at); break;
      case 'bench': bench(d, at, s.heading); break;
      case 'shelter': {
        const ad = ADS[k % ADS.length];
        busShelter(d, at, s.heading, ad);
        const c = Math.cos(s.heading), n = Math.sin(s.heading);
        mirrored.push({ x: s.x + c * 1.9, y: s.y + n * 1.9, z: s.z + 1.2, color: ad, size: 1.4, power: 1.2 });
        glows.push({ x: s.x + c * 1.9, y: s.y + n * 1.9, z: s.z + 1.3, color: ad, size: 1.8, power: 0.12 });
        break;
      }
      case 'kiosk': kiosk(d, at, 'PRESSE'); break;
      case 'column': posterColumn(d, at, [ADS[k % 6], ADS[(k + 2) % 6], ADS[(k + 3) % 6], ADS[(k + 5) % 6]]); break;
      case 'planter': planter(d, at, s.heading); break;
      case 'fountain': fountain(d, at); break;
      case 'bandstand': bandstand(d, at, s.heading); break;
      case 'cafe': cafe(d, at, s.heading, 'CHEZ LOUISON', CAFE_BOXES, lift); break;
      case 'parterre': parterre(d, at, s.heading, BED.half, BED.r0, BED.r1, lift); break;
      case 'statue': forgeWheel(d, at); break;
      case 'digger': digger(d, at, s.heading); break;
      case 'barrier': roadworkFence(d, at, s.heading, 18); break;
      default: break;
    }
  });
  lorry(d, [905, 137.8, z(898, 138)], 0.05, 0xc9c4b4, 0x2f4a6a);
  for (const f of lots) facadeDetails(d, f, glow);
  await breathe();
  // Les murs bas : parapets, barrières d'impasse.
  for (const w of map.walls) if (w.kind === 'concrete' && w.height < 2) concreteWall(d, w, { body: paint(w.thickness > 0.4 ? 0x8f8d86 : 0x7d776c, 0.9) });
  tunnel(d, terrain);
  bridge(d, terrain);
  hill(d, terrain);

  const cars = carUniforms();
  const scene = new NightScene(sky, options, { lamps, glows, mirrored, fog: 0.0016, plane: (x, y) => terrain.height(x, y), cars });
  const mirror = scene.mirror!.uniforms;
  const facades = new FacadeLayer([...lots, ...far], { ambient: sky.ambient, lamps, fog: 0.0021, cell: 192, coarse: q === 'low' });
  if (q !== 'low') scene.mirror!.group.add(facades.mirror);
  scene.add(facades);
  scene.addLit(d.build({ far: 900, near: q === 'low' ? 55 : q === 'high' ? 130 : 85 }));
  await breathe();

  // ── Le sol ──
  const cobbled = (x: number, y: number): UrbanKind => (Math.abs(x - COBBLED.x) < 6 && y > COBBLED.y0 && y < COBBLED.y1 ? URBAN.cobble : Math.abs(x - COBBLED.x) < 6 && y > 440 ? URBAN.cobble : URBAN.asphalt);
  const inTunnel = (x: number, y: number): boolean => x > TUNNEL.x0 && x < TUNNEL.x1 && Math.abs(y - TUNNEL.y) < 7;
  const material = urbanMaterial({ ambient: sky.ambient, lamps, mirror, cars, parked: parkedShade(map.cars, CITY), wet: 1, puddles: 0, quality: q });
  const tiles = urbanTiles(map.streets, map.ground, {
    tile: 144, cell: 2,
    fine: [...TABLES.map((t) => {
      const hx = t.ex ? t.length / 2 + 0.6 : t.half, hy = t.ex ? t.half : t.length / 2 + 0.6;
      return { x0: t.x - hx, x1: t.x + hx, y0: t.y - hy, y1: t.y + hy, cell: 0.25 };
    }), { x0: COBBLED.x - 6, x1: COBBLED.x + 6, y0: COBBLED.y0, y1: COBBLED.y1, cell: 0.6 }],
    road: cobbled,
    walk: (b) => (b.kind === 'median' ? 1.6 : b.kind === 'island' ? b.walk : b.kind === 'plaza' ? 0.6 : b.kind === 'park' ? b.walk : b.name.endsWith('1') || b.name.startsWith('S') || b.name === 'OW' ? 5.4 : 3.4),
    walkKind: (b) => (b.kind === 'median' ? URBAN.grass : b.kind === 'plaza' ? URBAN.paver : b.kind === 'island' ? URBAN.granite : URBAN.slab),
    ao: (x, y) => (inTunnel(x, y) ? 0.5 : 1),
    box: CITY,
    skip: (x, y) => x < CITY.x0 + 24 || x > CITY.x1 - 8 || y < CITY.y0 + 24 || y > CITY.y1 - 24,
  }, material.ground);
  scene.addGround({ material: material.ground, terrain: material.ground, fine: material.ground, dispose: () => material.dispose() }, [], tiles);
  const p0 = map.routes[0].line[0], p1 = map.routes[0].line[1];
  for (const m of markTiles(villeMarks(map.streets, { x: p0[0], y: p0[1], heading: Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) }), map.ground, 256, material.paint)) scene.add({ object: m });
  scene.add(courtyards(terrain));
  scene.add(waterLayer({
    pools: [{ x0: CANAL.x0, x1: CANAL.x1, y0: -160, y1: 720, z: BRIDGE.water }, { x0: CANAL.x1, x1: BRIDGE.x1, y0: BRIDGE.y0, y1: BRIDGE.y1, z: BRIDGE.water }],
    ambient: sky.ambient, mirror, deep: 0x10181c, fog: sky.style.fog,
  }));
  await breathe();
  if (map.plants.length) scene.addLit(new PlantLayer(map.plants, { near: q === 'low' ? 14 : q === 'high' ? 48 : 24, middle: q === 'low' ? 36 : q === 'high' ? 120 : 58, far: 420, sun: sky.direction, sunColor: 0x8aa0c8, translucency: 0.04, ambient: sky.ambient, wind: 0.4, tints: { ash: 0x8f8a6a, young: 0x96906c, oak: 0x8a8868, birch: 0x9a9670, bush: 0x7a7c5c } }), 0.5);
  // L'herbe du terre-plein, en tronçons de huit mètres.
  const lawn: LawnPiece[] = [];
  for (const b of map.streets.blocks) if (b.kind === 'median') {
    const xs = b.points.map((p) => p[0]), a = Math.min(...xs) + 1.2, e = Math.max(...xs) - 1.2 - 8;
    for (let k = 0; k <= Math.floor((e - a) / 8); k++) lawn.push({ x: a + (8 * k * (e - a)) / Math.max(8, 8 * Math.floor((e - a) / 8)), y: 0, z: z(a + 8 * k, 0) - 0.01 });
  }
  scene.addLit(new LawnLayer(lawn, { length: 8, half: 1.12, tufts: q === 'low' ? 160 : q === 'high' ? 900 : 480, reach: q === 'low' ? 18 : q === 'high' ? 48 : 34 }));
  await stock.plain;
  scene.add(new ParkedLayer(map.cars, stock, { lamps, quality: q }));
  const props = propLayer(map.props);
  scene.addLit(props);
  scene.setProps(props.set);
  return scene;
}

/** Le fond des cours, et le pays sous la ville : un sol sombre, un peu plus bas. */
function courtyards(terrain: { height(x: number, y: number): number }): { object: THREE.Mesh; dispose(): void } {
  const step = 48, x0 = CITY.x0 - 1200, x1 = CITY.x1 + 1200, y0 = CITY.y0 - 1200, y1 = CITY.y1 + 1200;
  const nx = Math.ceil((x1 - x0) / step), ny = Math.ceil((y1 - y0) / step);
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + i * step, y = y0 + j * step;
    const water = x < 48 && x > CANAL.x0 - 40;
    pos.push(x, y, Math.min(terrain.height(x, y), 60) - 0.5 - (water ? 6 : 0));
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i;
    idx.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshLambertMaterial({ color: 0x16171a });
  const object = new THREE.Mesh(g, m);
  object.matrixAutoUpdate = false;
  object.renderOrder = 7;
  return { object, dispose: () => m.dispose() };
}

/** Le tunnel : ses piédroits carrelés, sa voûte, ses deux têtes. */
function tunnel(d: Decor, terrain: { height(x: number, y: number): number }): void {
  const { x0, x1, y, half, walk, height, hill: top } = TUNNEL;
  const w = half + walk, spring = 3;
  const tiles = paint(0xb9b4a6, 0.35), band = paint(0x2f4f4a, 0.4), vault = paint(0x8f897d, 0.9), stone = paint(0x7f786b, 0.95);
  const n = 10;
  const arch = Array.from({ length: n + 1 }, (_, k) => {
    const a = (Math.PI * k) / n;
    return [w * Math.cos(a), spring + (height - spring) * Math.sin(a)] as const;
  });
  const step = 9;
  for (let x = x0; x < x1 - 0.1; x += step) {
    const e = Math.min(x1, x + step), g0 = terrain.height(x, y), g1 = terrain.height(e, y);
    for (const s of [1, -1] as const) {
      const yy = y + s * w;
      const strip = (a: number, b: number, c: typeof tiles): void => {
        const f = [[x, yy, g0 + a], [e, yy, g1 + a], [e, yy, g1 + b], [x, yy, g0 + b]];
        d.face(s > 0 ? f : [f[1], f[0], f[3], f[2]], c);
      };
      strip(-0.3, 0.9, stone);
      strip(0.9, 1.05, band);
      strip(1.05, spring, tiles);
    }
    for (let k = 0; k < n; k++) {
      const a = arch[k], b = arch[k + 1];
      const na = [0, -Math.cos((Math.PI * k) / n), -Math.sin((Math.PI * k) / n)], nb = [0, -Math.cos((Math.PI * (k + 1)) / n), -Math.sin((Math.PI * (k + 1)) / n)];
      d.face([[x, y + a[0], g0 + a[1]], [e, y + a[0], g1 + a[1]], [e, y + b[0], g1 + b[1]], [x, y + b[0], g0 + b[1]]], vault, { normals: [na, na, nb, nb] });
    }
  }
  // Les anneaux de la voûte, le chemin de câbles, les issues, les plots réfléchissants.
  const rib = paint(0x6a655b, 0.95), cable = paint(0x3a3d40, 0.6, 0.3);
  for (let x = x0 + 6, j = 0; x < x1; x += 12, j++) {
    const g = terrain.height(x, y);
    for (let k = 0; k < n; k++) {
      const a = arch[k], b = arch[k + 1], f = 0.97;
      d.face([[x - 0.35, y + a[0] * f, g + spring + (a[1] - spring) * f], [x + 0.35, y + a[0] * f, g + spring + (a[1] - spring) * f], [x + 0.35, y + b[0] * f, g + spring + (b[1] - spring) * f], [x - 0.35, y + b[0] * f, g + spring + (b[1] - spring) * f]], rib);
    }
    for (const s of [1, -1]) {
      d.box(x - 0.35, y + s * w - 0.18, g, x + 0.35, y + s * w + 0.18, g + spring, rib, 'zZ');
      d.fine = true;
      for (const u of [2, 6]) d.box(x + u - 0.06, y + s * (w - 0.05) - 0.05, g + 0.75, x + u + 0.06, y + s * (w - 0.05) + 0.05, g + 0.85, paint(0xd8882a, 0.3, 0, 0.12), '');
      d.fine = false;
    }
    if (j % 4 === 2) {
      // Une issue de secours, son pictogramme.
      const yy = y + w - 0.03;
      d.face([[x + 4, yy, g + 0.1], [x + 5.3, yy, g + 0.1], [x + 5.3, yy, g + 2.3], [x + 4, yy, g + 2.3]], paint(0x2c5a3a, 0.6));
      d.box(x + 4.1, yy - 0.12, g + 2.45, x + 5.2, yy, g + 2.85, paint(0x3ad07a, 0.5, 0, 0.35), 'Y');
    }
  }
  for (let x = x0; x < x1 - 0.1; x += step) {
    const e = Math.min(x1, x + step), g0 = terrain.height(x, y), g1 = terrain.height(e, y);
    d.bar([x, y - w + 0.25, g0 + 3.02], [e, y - w + 0.25, g1 + 3.02], 0.22, cable);
    d.bar([x, y + w - 0.2, g0 + 3.1], [e, y + w - 0.2, g1 + 3.1], 0.09, cable);
  }
  // Les têtes : un mur percé de l'arc, son bandeau, son couronnement.
  for (const [x, dir] of [[x0, -1], [x1, 1]] as const) {
    const g = terrain.height(x, y), z1 = g + top;
    const F = (pts: number[][]): void => d.face(dir > 0 ? pts : [...pts].reverse(), stone);
    const xx = x + dir * 0.02;
    // Vu de +x : y croissant va vers la gauche... les points sont donnés vus de +x.
    for (const s of [1, -1] as const) {
      const a = y + s * w, b = y + s * 19;
      const q = [[xx, a, g - 1], [xx, b, g - 1], [xx, b, z1], [xx, a, z1]];
      F(s > 0 ? q : [q[1], q[0], q[3], q[2]]);
    }
    for (let k = 0; k < n; k++) {
      const a = arch[k], b = arch[k + 1];
      F([[xx, y + b[0], g + b[1]], [xx, y + a[0], g + a[1]], [xx, y + a[0], z1], [xx, y + b[0], z1]]);
      // Les voussoirs.
      const o = 1.1, c = paint(k % 2 ? 0x9a9284 : 0x8a8274, 0.95);
      const v = (p: readonly [number, number], m: number): number[] => {
        const dx = p[0] / w, dz = (p[1] - spring) / (height - spring), l = Math.hypot(dx, dz) || 1;
        return [x + dir * 0.16, y + p[0] + (dx / l) * m, g + p[1] + (dz / l) * m];
      };
      const q = [v(b, 0), v(a, 0), v(a, o), v(b, o)];
      d.face(dir > 0 ? q : [...q].reverse(), c);
      d.face([v(a, 0), v(b, 0), [x - dir * 0.4, v(b, 0)[1], v(b, 0)[2]], [x - dir * 0.4, v(a, 0)[1], v(a, 0)[2]]], c, { double: true });
    }
    d.frame([x, y, z1], dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    d.box(-19.2, -0.45, -0.4, 19.2, 0.5, 0.25, paint(0x9a9284, 0.95), '');
    for (let k = -4; k <= 4; k++) d.box(k * 4.6 - 0.35, -0.4, 0.2, k * 4.6 + 0.35, 0.4, 1.25, paint(0x8a8274, 0.95), 'z');
    d.box(-19, -0.12, 1, 19, 0.12, 1.12, paint(0x1c2023, 0.5, 0.4), '');
    d.text('SOUS LA BUTTE', 0, -0.5, -2.4, 0.62, paint(0xcfc6b2, 0.8), { align: 'center' });
    d.world();
  }
}

/** La butte : son plateau, ses flancs, quelques maisons et une église au-dessus. */
function hill(d: Decor, terrain: { height(x: number, y: number): number }): void {
  const { x0, x1, hill: top } = TUNNEL;
  const ys = 480, yn = 668;
  const h = (x: number): number => Math.max(terrain.height(x0, TUNNEL.y), terrain.height(x, TUNNEL.y)) + top;
  const grass = paint(0x2f3a24, 0.95), stone = paint(0x6f695f, 0.95);
  const n = 12;
  for (let k = 0; k < n; k++) {
    const a = x0 + ((x1 - x0) * k) / n, b = x0 + ((x1 - x0) * (k + 1)) / n;
    d.face([[a, ys, h(a)], [b, ys, h(b)], [b, yn, h(b)], [a, yn, h(a)]], grass);
    d.face([[a, ys, -2], [b, ys, -2], [b, ys, h(b)], [a, ys, h(a)]], stone);
  }
  for (const [x, s] of [[x0, -1], [x1, 1]] as const) for (const [ya, yb] of [[ys, TUNNEL.y - 19], [TUNNEL.y + 19, yn]] as const) {
    const q = [[x, ya, -2], [x, yb, -2], [x, yb, h(x)], [x, ya, h(x)]];
    d.face(s > 0 ? q : [q[1], q[0], q[3], q[2]], stone);
  }
  const rng = new Rng(41);
  for (let k = 0; k < 14; k++) {
    const x = x0 + 12 + rng.next() * (x1 - x0 - 24), y = k % 2 ? rng.range(598, 650) : rng.range(496, 550);
    if (Math.hypot(x - 180, y - 620) < 26) continue;
    house(d, [x, y, h(x)], rng.int(4) * 0.4 + (k % 2 ? 0 : Math.PI / 2), { l: rng.range(9, 13), w: 8, h: rng.range(5, 7.5), style: MOUNTAIN, seed: 300 + k });
  }
  church(d, [180, 620, h(180)], -0.3, MOUNTAIN);
  d.tier = 'all';
  // Le bois de la butte, en silhouettes.
  for (let k = 0; k < 60; k++) {
    const x = x0 + 6 + hash2(k, 1) * (x1 - x0 - 12), y = k % 2 ? 586 + 70 * hash2(k, 2) : 488 + 66 * hash2(k, 3);
    const s = 0.7 + 0.6 * hash2(k, 4), z = h(x);
    const c = paint([0x1f2a1a, 0x24301d, 0x2a3620][k % 3], 0.98);
    d.cylinder(x, y, z, z + 1.8 * s, 0.2, 0.16, 5, paint(0x2a2118, 0.95), { top: null });
    d.cylinder(x, y, z + 1.4 * s, z + 3.4 * s, 1.1 * s, 2 * s, 7, c, { top: null });
    d.cylinder(x, y, z + 3.4 * s, z + 5.6 * s, 2 * s, 1.5 * s, 7, c, { top: null });
    d.cylinder(x, y, z + 5.6 * s, z + 7 * s, 1.5 * s, 0.3 * s, 7, c);
  }
}

/** Le pont du bassin, les quais de pierre du canal et leurs anneaux. */
function bridge(d: Decor, terrain: { height(x: number, y: number): number }): void {
  const stone = paint(0x6d675c, 0.95), dark = paint(0x4a463f, 0.95);
  const x = CANAL.x1;
  for (let y = -120; y < 700; y += 10) {
    const z0 = terrain.height(-8, y), z1 = terrain.height(-8, y + 10);
    const inBridge = y + 10 > BRIDGE.y0 && y < BRIDGE.y1;
    const b = inBridge ? Math.min(z0, z1) - 1 : -5;
    d.face([[x, y + 10, b], [x, y, b], [x, y, z0 + 0.1], [x, y + 10, z1 + 0.1]], stone);
    if (!inBridge) d.face([[x - 0.03, y + 10, -2.9], [x - 0.03, y, -2.9], [x - 0.03, y, -2], [x - 0.03, y + 10, -2]], dark);
  }
  // Le tablier vu du bassin, et ses voûtains.
  const { y0, y1, x1: bx } = BRIDGE;
  const face = (px: number, out: 1 | -1): void => {
    const n = 12;
    for (let k = 0; k < n; k++) {
      const a = y0 + ((y1 - y0) * k) / n, b = y0 + ((y1 - y0) * (k + 1)) / n;
      const arc = (y: number): number => {
        const t = (2 * (y - y0)) / (y1 - y0) - 1;
        return -2.4 + 3.4 * Math.sqrt(Math.max(0, 1 - t * t));
      };
      const q = [[px, a, arc(a)], [px, b, arc(b)], [px, b, terrain.height(0, b) + 0.1], [px, a, terrain.height(0, a) + 0.1]];
      d.face(out > 0 ? q : [q[1], q[0], q[3], q[2]], stone);
      if (out > 0) d.face([[x, a, arc(a)], [px, a, arc(a)], [px, b, arc(b)], [x, b, arc(b)]], dark, { double: true });
    }
  };
  face(BRIDGE.x0 - 1.3, 1);
  face(x, -1);
  // Les quais du bassin.
  const wall = (ax: number, ay: number, bxx: number, by: number): void => {
    const za = terrain.height(ax, ay), zb = terrain.height(bxx, by);
    d.face([[ax, ay, -5], [bxx, by, -5], [bxx, by, zb], [ax, ay, za]], stone, { double: true });
  };
  for (let k = 0; k < 8; k++) {
    const a = 8 + ((bx - 8) * k) / 8, b = 8 + ((bx - 8) * (k + 1)) / 8;
    wall(a, y0, b, y0);
    wall(a, y1, b, y1);
  }
  wall(bx, y0, bx, y1);
  // Une péniche amarrée, une lampe à sa poupe.
  d.frame([-22, 262, BRIDGE.water], Math.PI / 2);
  const hull = paint(0x1d2a30, 0.6, 0.2), wood = paint(0x5c4530, 0.8);
  d.box(-17, -2.6, -0.5, 15, 2.6, 1.1, hull, 'zZ');
  d.face([[15, -2.6, -0.5], [19, 0, -0.3], [19, 0, 1.6], [15, -2.6, 1.1]], hull);
  d.face([[19, 0, -0.3], [15, 2.6, -0.5], [15, 2.6, 1.1], [19, 0, 1.6]], hull);
  d.face([[-17, -2.5, 1.02], [15, -2.5, 1.02], [15, 2.5, 1.02], [-17, 2.5, 1.02]], wood);
  d.face([[15, -2.5, 1.02], [19, 0, 1.5], [15, 2.5, 1.02]], wood);
  d.box(-14, -1.9, 1, 4, 1.9, 1.7, paint(0x7c2f24, 0.7), 'z');
  d.box(-13.6, -1.6, 1.7, -8, 1.6, 3.5, paint(0xb9b2a0, 0.7), 'z');
  for (const s of [-1, 1]) for (const px of [-12.8, -10.6]) {
    const q = [[px, s * 1.61, 2.3], [px + 1.4, s * 1.61, 2.3], [px + 1.4, s * 1.61, 3.1], [px, s * 1.61, 3.1]];
    d.face(s < 0 ? q : [...q].reverse(), paint(0xffc078, 0.6, 0, 0.2));
  }
  d.world();
  void fbm;
}
