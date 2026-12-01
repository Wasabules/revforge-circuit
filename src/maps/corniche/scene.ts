// Le décor de la Corniche : une fin de matinée d'été, le soleil haut au-dessus de la mer.
import type { Scene, WebGLRenderer } from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapSceneOptions } from '../types.ts';
import { Rng, hash2, noise2, smooth } from '../kit/num.ts';
import { clearance } from '../kit/scatter.ts';
import { BaseScene, breathe } from '../scene/base.ts';
import { Decor } from '../scene/decor.ts';
import { CELL } from '../scene/foliage.ts';
import { GrassLayer } from '../scene/grass.ts';
import { deepen } from '../scene/deep.ts';
import { groundMaterial, lookIndex } from '../scene/groundMaterial.ts';
import { ribbonTilesLater, type RibbonExtent } from '../scene/groundMesh.ts';
import { PlantLayer } from '../scene/plants.ts';
import { propLayer } from '../scene/props.ts';
import { rail } from '../scene/roadside.ts';
import { RockLayer } from '../scene/rocks.ts';
import { bakeShade } from '../scene/shade.ts';
import { SeaLayer, bakeSeaFloor } from '../scene/sea.ts';
import { Sky } from '../scene/sky.ts';
import { SailLayer, isles, lighthouse, roadside } from './details.ts';
import { ShrubLayer, type Shrub } from './flora.ts';
import { ALONG, NEARER, ROCK, stepsAt as landSteps, backCountry, brow, buildLand, setStreets } from './land.ts';
import { HUMPS, WORKS } from './layout.ts';
import { BOX, PATCHES, PATCH_STEP, VAULTS, VIADUCT_JOINTS, type CornicheMap } from './map.ts';
import { across, stepAt } from './ribbons.ts';
import { archBridge, buried, daylight, gallery, masonry, parapet, tunnel, viaduct } from './works.ts';
import { seatPlants, seatSmall } from './seats.ts';
import { shadeLand } from './shadows.ts';
import { village } from './village.ts';

/** Jusqu'où se voient les arbres (m). */
const PLANTS_FAR = 2500;
/** L'abscisse de l'ancienne route dans le nuanceur : décalée, pour ne pas se confondre avec celle de la nouvelle. */
const OLD = 20000;

class CornicheScene extends BaseScene {
  private under = 0;
  constructor(sky: Sky, options: MapSceneOptions, private readonly map: CornicheMap) {
    super(sky, options);
  }
  /** Sous terre, le ciel ne se reflète plus, et l'œil s'ouvre un peu : en douceur, le long de la route, jamais d'un coup. */
  override light(scene: Scene, renderer: WebGLRenderer, focus: V3): void {
    super.light(scene, renderer, focus);
    let t = 0;
    for (const b of this.map.groundModel.branches(focus[0], focus[1])) if (b.road === 0) t = Math.max(t, buried(b.u * this.map.main.ds));
    this.under = t;
    scene.environmentIntensity = this.sky.style.ambient * (1 - 0.68 * t);
    renderer.toneMappingExposure = this.sky.style.exposure * (1 + 0.3 * t);
  }
  get buried(): number {
    return this.under;
  }
}

const f = (v: number): string => v.toFixed(2);
/** Les marques au sol : l'axe, les rives, les ralentisseurs ; la chaussée refaite et ses rustines, les joints du viaduc. */
const PAINT = (map: CornicheMap): string => /* glsl */ `
float paint(float s, float d, float e) {
  if (e > 0.0) return 0.0;
  if (s > ${f(OLD - 100)}) return bar(e + 0.2, 0.05) * dash(s / 6.5, 0.46) * step(${f(OLD + 92)}, s) * step(s, ${f(OLD + map.cape.length - 92)}) * 0.6;
  float p = bar(e + 0.24, 0.065);
  // La fourche et la jonction : la rive de droite s'ouvre, en pointillé.
  float open_ = d < 0.0 ? inside(s, ${f(map.leave + 40)}, ${f(map.leave + 104)}) + inside(s, ${f(map.join - 104)}, ${f(map.join - 40)}) : 0.0;
  p *= 1.0 - open_ * (1.0 - dash(s / 3.0, 0.5));
  // L'axe : discontinu, continu dans les calanques, au village et sous terre.
  float tight = max(max(inside(s, 960.0, 1500.0), inside(s, ${f(WORKS.gallery[0] - 60)}, ${f(WORKS.gallery[1] + 30)})), max(max(inside(s, 3270.0, 4230.0), inside(s, 5190.0, 5700.0)), max(inside(s, ${f(WORKS.tunnel[0] - 70)}, ${f(WORKS.tunnel[1] + 40)}), inside(s, 7850.0, 8420.0))));
  p = max(p, bar(d, 0.06) * mix(dash(s / 13.0, 0.23), 1.0, tight));
  // Les dents des ralentisseurs.
  for (int k = 0; k < 2; k++) {
    float at = k == 0 ? ${f(HUMPS[0])} : ${f(HUMPS[1])};
    float u = abs(s - at);
    if (u < 2.6) p = max(p, (1.0 - smoothstep(0.42 - fwidth(d), 0.42, abs(fract(d / 1.0) - 0.5) * (2.6 - 0.4) / max(2.6 - u, 0.05) * 0.5)) * inside(u, 0.9, 2.5) * step(e, -0.3));
  }
  return p;
}
vec3 paintTone(float s, float d, float e) { return vec3(0.80, 0.79, 0.75); }
`;
const PATCH_GLSL = /* glsl */ `
const vec4 PATCH[${PATCHES.length}] = vec4[${PATCHES.length}](${PATCHES.map((q) => `vec4(${q.map(f).join(', ')})`).join(', ')});
`;
const AREAS = (map: CornicheMap): string => /* glsl */ `
  // La galerie : son mur et sa voûte, clairs, éclairent la chaussée que le soleil n'atteint pas.
  if (s < ${f(OLD - 100)}) gBounce = 0.24 * smoothstep(${f(WORKS.gallery[0] - 2)}, ${f(WORKS.gallery[0] + 12)}, s) * (1.0 - smoothstep(${f(WORKS.gallery[1] - 12)}, ${f(WORKS.gallery[1] + 2)}, s)) * (1.0 - smoothstep(4.0, 7.5, abs(d)));
  if (e < 0.0 && s < ${f(OLD - 100)}) {
    if (s > ${f(WORKS.patched[0])} && s < ${f(WORKS.patched[1])}) {
      // Les rustines : un enrobé plus noir, au bord net ; les joints, des coutures de bitume.
      vec4 q = PATCH[clamp(int((s - ${f(WORKS.patched[0])}) / ${f(PATCH_STEP)}), 0, ${PATCHES.length - 1})];
      rubber = max(rubber, 0.5 * inside(s, q.x, q.y) * inside(d, q.z, q.w));
      rubber = max(rubber, 0.3 * inside(s, q.x - 0.07, q.y + 0.07) * inside(d, q.z - 0.07, q.w + 0.07));
      float j = (s - ${f(WORKS.patched[0] + 8)}) / ${f(PATCH_STEP * 0.98)};
      rubber = max(rubber, 0.9 * bar((fract(j + 0.5) - 0.5) * ${f(PATCH_STEP * 0.98)} + 0.06 * (n1.r - 0.5), 0.05));
    } else if (s > ${f(WORKS.viaduct[0])} && s < ${f(WORKS.viaduct[1])}) {
      float j = (s - ${f(VIADUCT_JOINTS[0])}) / ${f(VIADUCT_JOINTS[1] - VIADUCT_JOINTS[0])};
      rubber = max(rubber, bar((fract(j + 0.5) - 0.5) * ${f(VIADUCT_JOINTS[1] - VIADUCT_JOINTS[0])} - 0.25, 0.3));
    } else if (s > ${f(WORKS.tired[0])} && s < ${f(WORKS.tired[1])}) {
      // Des reprises de bitume dans les fissures, au hasard.
      float seam = abs(texture2D(uNoise, vec2(s / 31.0, d / 17.0)).g - 0.5);
      rubber = max(rubber, 0.75 * (1.0 - smoothstep(0.004, 0.011 + 2.0 * texel / 31.0, seam)) * smoothstep(0.5, 0.6, n2.r));
    }
  }
`;

/** La garrigue de près : semée le long des deux routes, là où la pente la porte. */
function shrubs(map: CornicheMap): Shrub[] {
  const out: Shrub[] = [];
  const rng = new Rng(331);
  const { terrain } = map.relief, ground = map.groundModel;
  for (const road of [map.main, map.cape]) for (let s = 8; s < road.length - 8; s += 1.1) {
    const side = rng.next() < 0.5 ? 1 : -1, w = road.widths(s, side);
    const o = side * (w.platform + 0.5 + 34 * rng.next() ** 1.6);
    const [x, y] = road.point(s, o);
    terrain.at(x, y);
    const z = terrain.f[0], slope = Math.hypot(terrain.f[1], terrain.f[2]);
    const u = rng.next(), v = rng.next(), yaw = 6.283 * rng.next();
    if (z < 2 || slope > 0.85 || clearance(ground, x, y) < 0.45) continue;
    if (map.blocks.some((b) => Math.hypot(b.x - x, b.y - y) < 0.62 * b.l + 1)) continue;
    const patch = noise2(x / 26, y / 26, 333), t = noise2(x / 60, y / 60, 334);
    if (u > 0.5 + 0.5 * patch) continue;
    const kind = v < 0.1 + 0.16 * smooth(0, 0.4, t) ? 0 : v < 0.42 ? 1 : v < 0.93 - 0.05 * smooth(0, 0.4, t) ? 2 : 3;
    out.push({ x, y, z: ground.height(x, y), kind, size: kind === 0 ? 0.6 + 0.8 * hash2(out.length, 1, 337) : 0.5 + 0.9 * hash2(out.length, 2, 337), yaw });
  }
  return out;
}

export async function cornicheScene(map: CornicheMap, options: MapSceneOptions): Promise<BaseScene> {
  const q = options.quality;
  const sky = new Sky({
    azimuth: -60, elevation: 47, sun: 0xfff1d8, sunPower: 4.0, glow: 0xffe9c8, glowPower: 0.32,
    zenith: 0x1c5fae, mid: 0x6fa9da, horizon: 0xc9dde6, bounce: 0x9a9788,
    clouds: { cover: 0.6, soft: 0.13, light: 0xffffff, dark: 0xb9c6d4, scale: 1.3, alpha: 0.85, high: 0.35 },
    ambient: 1.18, fog: { color: 0xb6d0e2, density: 0.00019 }, exposure: 0.97, cloudSpeed: 0.0025,
  }, options.shadows ?? q);
  const scene = new CornicheScene(sky, options, map);
  const { main, cape } = map;
  const ground = map.groundModel;

  // ── Le bâti ──
  const d = new Decor(640);
  map.guards.forEach((g, i) => {
    const w = g.wall;
    if (g.kind === 'parapet') parapet(d, w);
    else if (g.kind === 'rail') rail(d, w, { side: g.side > 0 ? -1 : 1, rows: 1, z0: 0.42, post: 4 });
    else if (g.kind !== 'tunnel') masonry(d, w, i * 13, { dry: g.kind === 'dry' });
  });
  viaduct(d, map);
  archBridge(d, map);
  tunnel(d, map);
  gallery(d, map);
  village(d, map);
  roadside(d, map);
  lighthouse(d);
  scene.add(d.build({ far: 2500, near: q === 'low' ? 80 : 150 }));
  await breathe();

  // ── La terre ──
  const shade = bakeShade(BOX, 5, map.plants, sky.direction, map.blocks);
  shadeLand(shade, map, BOX, 5, sky.direction);
  const material = groundMaterial({
    ambient: sky.ambient,
    palette: {
      asphalt: [0x5f5d5a, 0x767370, 0.9], concrete: [0xb3aa9a, 0xc6beae, 0.85], gravel: [0xb5a78f, 0xcfc2aa, 0.95], dirt: [0x8f7b60, 0xab9576, 0.97],
      grass: [0x424d2a, 0x5d6535, 0.97], meadow: [0x8a7d50, 0xa89a69, 0.97], rock: [0xb0a08a, 0xd6c9b2, 0.93], kerb: [0x8a8a86, 0x8a8a86, 0.7],
    },
    wear: 0.45, shade, shadeBox: BOX, glsl: ROCK.glsl + PATCH_GLSL, areas: ROCK.areas(q === 'low') + AREAS(map), paint: PAINT(map),
  });
  const near = q === 'low' ? NEARER : 1;
  for (const m of [material.material, material.terrain, material.fine]) deepen(m, `corniche-${near}`, ROCK.shade(near));
  scene.addGround(material, [], []);
  const town = main.point(5390, 8);
  setStreets({ x: town[0], y: town[1], r: 120 });
  const land = await buildLand(map, { near, material: material.terrain, flank: material.material, breathe });
  scene.add(land);
  scene.add({ object: backCountry(map, material.terrain) });
  await breathe();
  // Le bord de la plateforme : de la terre et des cailloux, pas l'herbe du versant.
  const DIRT = lookIndex('dirt'), GRAVEL = lookIndex('gravel');
  const edge = (_x: number, _y: number, _z: number, _slope: number, out: Float32Array): void => {
    out.fill(0);
    out[DIRT] = 0.6;
    out[GRAVEL] = 0.4;
  };
  const extentOf = (k: 0 | 1): RibbonExtent => {
    const r = k === 0 ? main : cape;
    return { left: Float32Array.from({ length: r.n }, (_, i) => r.widths(i * r.ds, 1).platform + 0.55), right: Float32Array.from({ length: r.n }, (_, i) => r.widths(i * r.ds, -1).platform + 0.55) };
  };
  const dim = VAULTS.map((v) => {
    const b = { x0: 1e9, x1: -1e9, y0: 1e9, y1: -1e9 };
    for (let s = v.s0; s <= v.s1; s += 10) {
      const p = main.point(s);
      b.x0 = Math.min(b.x0, p[0] - 16);
      b.x1 = Math.max(b.x1, p[0] + 16);
      b.y0 = Math.min(b.y0, p[1] - 16);
      b.y1 = Math.max(b.y1, p[1] + 16);
    }
    return b;
  });
  const day = (x: number, y: number): number => {
    if (!dim.some((b) => x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1)) return 1;
    for (const b of ground.branches(x, y)) if (b.road === 0) return daylight(b.u * main.ds, b.d);
    return 1;
  };
  (await ribbonTilesLater(ground, 0, extentOf(0), { ground: edge, tile: ALONG, gum: () => 0.16, step: stepAt, across, ao: day }, material.material)).forEach((t, k) => land.along(0, k, t));
  // Là où les deux routes se recouvrent : la chaussée de la nouvelle l'emporte, puis celle de l'ancienne, puis les accotements.
  const onMain = (x: number, y: number): boolean => {
    const at = ground.branches(x, y), a = at.find((b) => b.road === 0), o = at.find((b) => b.road === 1);
    return !!a && (Math.abs(a.d) < a.half + 0.02 || (Math.abs(a.d) < a.platform + 0.5 && !!o && Math.abs(o.d) > o.half - 0.02));
  };
  for (const t of await ribbonTilesLater(ground, 1, extentOf(1), { ground: edge, tile: ALONG, gum: () => 0.1, skip: onMain }, material.fine)) {
    const a = t.mesh.geometry.getAttribute('aRoad');
    for (let i = 0; i < a.count; i++) a.setX(i, a.getX(i) + OLD);
    land.add(t, [160, 420]);
  }
  land.merge(landSteps(near));
  for (const t of isles(material.terrain)) land.add(t, [1500]);
  land.add(brow(map, WORKS.tunnel[0], 1, 12.8, material.material), []);
  land.add(brow(map, WORKS.tunnel[1], -1, 12.8, material.material), []);
  // Tout ce qui pousse se pose sur la terre dessinée, rubans compris.
  const guarded = new Set(map.posts.map((p) => `${p.at[0]},${p.at[1]}`));
  const plants = seatPlants(map.plants, land, PLANTS_FAR, (p) => guarded.has(`${p.x},${p.y}`));
  const rocks = seatSmall(map.rocks, land);
  land.gather(1100);
  setStreets(null);
  await breathe();

  // ── La mer ──
  const floor = bakeSeaFloor(BOX, 8, (x, y) => map.relief.terrain.height(x, y));
  scene.add(new SeaLayer({ sky: sky.style, sun: sky.direction, floor, deep: 0x0a3a57, clear: 0x3fb8ad, simple: q === 'low' }));

  // ── Le couvert ──
  const leaf = new PlantLayer(plants, { near: q === 'low' ? 20 : q === 'high' ? 60 : 36, middle: q === 'low' ? 52 : q === 'high' ? 140 : 92, far: PLANTS_FAR, sun: sky.direction, sunColor: 0xffeccc, ambient: sky.ambient });
  scene.add(leaf);
  scene.add(new RockLayer(rocks, { color: 0xb5a58c, reach: q === 'low' ? 120 : 300 }));
  if (q !== 'low') {
    const list = seatSmall(shrubs(map), land);
    for (const p of land.perches) list.push({ x: p.x, y: p.y, z: p.z, kind: p.seed < 0.3 ? 1 : 2, size: 0.5 + 1.1 * ((p.seed * 7.3) % 1), yaw: 40 * p.seed });
    scene.add(new ShrubLayer(list, q === 'high' ? 130 : 95));
    scene.add(new GrassLayer(ground, {
      radius: q === 'high' ? 52 : 38, chunk: 8, perChunk: q === 'high' ? 130 : 85, tint: 0xe2d6a6, uniforms: leaf.uniforms,
      kinds: [
        { cell: CELL.dead, width: 0.6, height: 0.42 },
        { cell: CELL.tall, width: 0.6, height: 0.62 },
        { cell: CELL.heather, width: 0.75, height: 0.4 },
        { cell: CELL.flowers, width: 0.5, height: 0.42 },
      ],
      pick: (x, y, _s, r, slope) => {
        if (slope > 0.7) return null;
        const n = noise2(x / 14, y / 14, 341);
        if (r > 0.62 + 0.4 * n) return null;
        if (r < 0.3) return { kind: 0, scale: 0.6 + 1.2 * r };
        if (r < 0.42) return { kind: 2, scale: 0.7 + r };
        return r > 0.6 && n > 0.1 ? { kind: 3, scale: 0.8 } : { kind: 1, scale: 0.5 + 0.7 * r };
      },
    }));
  }
  scene.add(new SailLayer(14));
  const props = propLayer(map.props);
  scene.add(props);
  scene.setProps(props.set);
  return scene;
}
