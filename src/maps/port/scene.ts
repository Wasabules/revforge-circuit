// Le décor du Port Mauve : le crépuscule, le ciel encore rose à l'ouest, les projecteurs du quai déjà allumés.
import * as THREE from 'three';
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapSceneOptions } from '../types.ts';
import { Streets } from '../kit/blocks.ts';
import type { Lot } from '../kit/lots.ts';
import { Rng, fbm, hash2, smooth } from '../kit/num.ts';
import { breathe } from '../scene/base.ts';
import { Decor, paint } from '../scene/decor.ts';
import { FacadeLayer, lotStyle, type FacadeLot } from '../scene/facades.ts';
import { bakeLamps, type Glow } from '../scene/lamps.ts';
import { NightScene } from '../scene/night.ts';
import { ParkedLayer, parkedModels, parkedShade } from '../scene/parked.ts';
import { propLayer } from '../scene/props.ts';
import { FenceLayer, concreteWall } from '../scene/roadside.ts';
import { Sky } from '../scene/sky.ts';
import { lampPost, lorry } from '../scene/street.ts';
import { URBAN, carUniforms, markTiles, urbanMaterial, urbanTiles, type Mark } from '../scene/urban.ts';
import { waterLayer } from '../scene/water.ts';
import { CladdingLayer } from './cladding.ts';
import { ContainerLayer, type Container } from './containers.ts';
import { SLAB, type PortMap } from './map.ts';
import { AISLE, BOX, CIRCLE, CRANES, CRANE_HALF, DOCK, HANGAR, JUMPS, LORRIES, PUDDLES, QUAY, RAILS, ROWS, STACKS, footprint } from './plan.ts';

const COLORS = [0x7a2f26, 0x1f4a6a, 0x2f5a3a, 0xa8641f, 0x8a8578, 0x44506a, 0x6a2a4a, 0x9a8a3a, 0x274044, 0x5a3a2a, 0xb0aca0, 0x3a2f5a];
const LINES = ['ORMEAU', 'TRANSVALE', 'NORDEAU', 'KAPELLA', 'LIGNE BISE', 'MARNAVE'];
const f = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : v.toFixed(4));

export async function portScene(map: PortMap, options: MapSceneOptions): Promise<NightScene> {
  const q = options.quality;
  const stock = parkedModels();
  const sky = new Sky({
    azimuth: 196, elevation: 10, sun: 0xffa890, sunPower: 1.1, glow: 0xff8a6a, glowPower: 0.5,
    zenith: 0x35345e, mid: 0x7a658f, horizon: 0xe6a69e, bounce: 0x453c42,
    clouds: { cover: 0.46, soft: 0.16, light: 0xe8a0a4, dark: 0x4a3f66, scale: 1.2, alpha: 0.9, high: 0.35 },
    ambient: 1.05, fog: { color: 0x8f7590, density: 0.00115 }, exposure: 1.12, disc: 0.2, soft: 0.3, cloudSpeed: 0.003,
  }, options.shadows ?? q);
  const ground = map.groundModel;

  // ── Les conteneurs ──
  const boxes: Container[] = [];
  const names: { x: number; y: number; z: number; heading: number; text: string }[] = [];
  for (const s of STACKS) {
    const rng = new Rng(s.seed);
    for (let k = 0; k < s.count; k++) {
      const top = s.wide === 1 ? 1 + rng.int(3) : 2 + rng.int(3);
      for (let j = 0; j < s.wide; j++) for (let t = 0; t < Math.max(1, top - (j && rng.next() < 0.4 ? 1 : 0)); t++) {
        const along = k * BOX.pitch + BOX.l / 2 + 0.06 * (rng.next() - 0.5), across = (j - (s.wide - 1) / 2) * (BOX.w + 0.08) + 0.05 * (rng.next() - 0.5);
        const x = s.heading === 0 ? s.x + along : s.x - across, y = s.heading === 0 ? s.y + across : s.y + along;
        const heading = (s.heading === 0 ? 0 : Math.PI / 2) + (rng.next() < 0.5 ? Math.PI : 0);
        boxes.push({ x, y, z: t * (BOX.h + 0.02), heading, color: rng.pick(COLORS) });
        // Un nom d'armement, sur les flancs que l'on longe.
        if (rng.next() < 0.22) {
          const side = j === 0 ? -1 : 1, text = rng.pick(LINES);
          const off = BOX.w / 2 + 0.02;
          if (s.wide === 2 || t === 0) names.push(s.heading === 0 ? { x, y: y + side * off, z: t * (BOX.h + 0.02) + 0.8, heading: side < 0 ? 0 : Math.PI, text } : { x: x - side * off, y, z: t * (BOX.h + 0.02) + 0.8, heading: side < 0 ? Math.PI / 2 : -Math.PI / 2, text });
        }
      }
    }
  }
  // Ceux du cargo.
  const ship = { x0: -158, x1: -6, y: -22, half: 13, deck: 6.2 };
  const cargo = new Rng(91);
  for (let x = ship.x0 + 38; x < ship.x1 - 26; x += BOX.pitch) for (let j = -4; j <= 4; j++) {
    const top = 2 + cargo.int(3);
    for (let t = 0; t < top; t++) boxes.push({ x, y: ship.y + j * (BOX.w + 0.12), z: ship.deck + 0.4 + t * (BOX.h + 0.02), heading: 0, color: cargo.pick(COLORS) });
  }

  const d = new Decor(128);
  for (const n of names) {
    d.frame([n.x, n.y, n.z], n.heading);
    d.fine = true;
    d.text(n.text, 0, 0, 0, 0.95, paint(0xcfcabd, 0.7), { align: 'center', weight: 0.2 });
    d.fine = false;
  }
  d.world();

  // ── Les lumières ──
  const solid = (x: number, y: number): boolean => STACKS.some((s) => {
    const e = footprint(s);
    return Math.abs(x - e.x) < e.hx && Math.abs(y - e.y) < e.hy;
  }) || (Math.abs(Math.abs(y - HANGAR.y) - HANGAR.half) < 0.5 && x > HANGAR.x0 && x < HANGAR.x1);
  const lamps = bakeLamps(map.lamps, DOCK, 0.8, () => 0, solid, { pale: 0.25, moon: { toward: sky.direction, color: new THREE.Color().setHex(sky.style.sun, THREE.SRGBColorSpace).multiplyScalar(sky.style.sunPower), height: 7 } });
  const glows: Glow[] = [], mirrored: Glow[] = [];
  const glow = (x: number, y: number, z: number, color: number, size: number, power: number, wet = 0): void => {
    glows.push({ x, y, z, color, size, power });
    if (wet > 0) mirrored.push({ x, y, z, color, size: Math.min(0.9, size), power: wet });
  };
  for (const l of map.lamps) {
    if (l.kind === 'flood') {
      lampPost(d, l);
      glow(l.head[0], l.head[1], l.head[2], l.color, 4.2, 0.5, 22);
    } else if (l.kind === 'ceiling') {
      lampPost(d, l);
      glow(l.head[0], l.head[1], l.head[2] - 0.1, l.color, 0.9, 0.22, 5);
    } else {
      // Les lampes basses : un hublot au flanc d'une pile, un projecteur sous un portique.
      const c = l.head;
      d.frame([c[0], c[1], c[2]], 0);
      d.box(-0.14, -0.1, -0.1, 0.14, 0.14, 0.1, paint(0x2a2d30, 0.5, 0.3), '');
      d.box(-0.11, -0.08, -0.14, 0.11, 0.1, -0.1, paint(l.color, 0.5, 0, 1), 'Z');
      d.world();
      glow(c[0], c[1], c[2] - 0.1, l.color, 1.3, 0.4, 8);
    }
  }
  CRANES.forEach((x, k) => crane(d, x, k, glow));
  cargoShip(d, ship, glow);
  const sheets = new CladdingLayer();
  hangar(d, sheets);
  await breathe();

  // ── Le bord, les clôtures, l'accastillage ──
  const muret = map.walls[0];
  concreteWall(d, muret, { body: paint(0x9a958c, 0.9), stripe: paint(0xb9942a, 0.7) });
  const fence = new FenceLayer();
  const fw = map.walls[1].points;
  fence.add(fw, 0, 2.5);
  fence.posts(d, fw, 0, 2.6, 4);
  scene_edge(d);
  for (const p of map.posts) {
    if (p.radius > 0.3 && p.radius < 0.34) {
      // Les bollards d'amarrage.
      d.frame(p.at);
      d.cylinder(0, 0, -0.1, 0.5, 0.26, 0.22, 10, paint(0x2c2f31, 0.5, 0.4), { top: null });
      d.cylinder(0, 0, 0.5, 0.72, 0.36, 0.3, 10, paint(0x2c2f31, 0.5, 0.4));
      d.world();
    }
  }
  // La borne.
  d.frame([CIRCLE.x, CIRCLE.y, 0]);
  for (let k = 0; k < 5; k++) d.cylinder(0, 0, 0.26 * k, 0.26 * (k + 1), 0.55, 0.55, 16, paint(k % 2 ? 0xd8d4c8 : 0xb03a2c, 0.6), { top: k === 4 ? undefined : null });
  d.world();
  // Les tremplins : leurs flancs à chevrons, leur lèvre.
  for (const j of JUMPS) for (const side of [1, -1] as const) for (let u = 0; u < j.up + j.flat + j.down - 0.5; u += 1) {
    const at = (a: number, v: number): V3 => {
      const x = j.x + j.ex * a - j.ey * v * side, y = j.y + j.ey * a + j.ex * v * side;
      return [x, y, ground.height(x, y) + 0.012];
    };
    if (Math.floor(u) % 2) continue;
    const a = at(u, j.half - 0.28), b = at(u + 1, j.half - 0.28), c = at(u + 1, j.half), e = at(u, j.half);
    d.face(side > 0 ? [a, b, c, e] : [e, c, b, a], paint(0xc79a24, 0.6));
  }
  for (const [x, y, h, body, cab] of LORRIES) lorry(d, [x, y, 0], h, body, cab);
  // Les entrepôts autour du port.
  for (const [x, y, h, l, w, e, c] of [[-170, 248, 0, 92, 30, 9, 0], [-58, 252, 0, 78, 34, 11, 1], [70, 250, 0, 110, 32, 9.5, 2], [188, 254, 0, 70, 36, 12, 0], [280, 150, 1, 120, 34, 10, 1], [282, 20, 1, 90, 30, 9, 2], [-282, 160, 1, 110, 32, 10, 2], [-286, 40, 1, 84, 30, 8.5, 0], [-120, 306, 0, 120, 40, 14, 1], [60, 312, 0, 130, 40, 13, 2], [350, 90, 1, 180, 44, 15, 0], [-356, 100, 1, 190, 44, 14, 1]] as const) shed(d, sheets, x, y, h * (Math.PI / 2), l, w, e, c);
  // Le lointain : l'autre rive, ses grues, ses cheminées.
  const rng = new Rng(17);
  for (let k = 0; k < 9; k++) {
    const x = -700 + 170 * k + rng.range(-40, 40), y = -620 - 120 * hash2(k, 3), h = rng.range(44, 62), dark = paint(0x2c2838, 0.9);
    d.frame([x, y, -2], 0.2 * (hash2(k, 4) - 0.5));
    for (const u of [-9, 9]) for (const v of [-8, 8]) d.bar([u, v, 0], [u * 0.8, v * 0.7, h * 0.6], 1.4, dark);
    d.bar([0, -34, h * 0.62], [0, 30, h * 0.62], 2.6, dark);
    d.bar([0, 2, h * 0.6], [0, 4, h], 1.6, dark);
    d.bar([0, 4, h], [0, -32, h * 0.63], 0.8, dark);
    d.world();
    glow(x, y + 4, h, 0xff3020, 5, 0.8);
  }
  for (const [x, h] of BANK_LAMPS) glow(x, -502, h, 0xffc48a, 4.5, 0.75, 9);
  for (let k = 0; k < 5; k++) {
    const x = -420 + 210 * k, y = 560 + 60 * hash2(k, 8), h = 40 + 30 * hash2(k, 9);
    d.cylinder(x, y, 0, h, 3.2, 2.2, 10, paint(0x4a4450, 0.9));
    glow(x, y, h + 1, 0xff3020, 4, 0.7);
  }
  for (let k = 0; k < 7; k++) d.cylinder(250 + 26 * (k % 4), 300 + 30 * Math.floor(k / 4), 0, 26, 11, 11, 20, paint(0x8a8088, 0.85), { top: paint(0x6a6470, 0.85) });
  await breathe();

  const cars = carUniforms();
  const scene = new NightScene(sky, options, { lamps, glows, mirrored, fog: 0.0007, plane: () => 0, cars, streets: false });
  const mirror = scene.mirror!.uniforms;
  const far: FacadeLot[] = [];
  const ink = new THREE.Color(0x2b2430), tone = new THREE.Color();
  const row = (x: number, y: number, ux: number, uy: number, length: number, districts: readonly string[], floors: readonly [number, number], lift: number, gap: number): void => {
    for (let t = 0; t < length; ) {
      const w = rng.range(9, 24), depth = 12, back = rng.range(-7, 7);
      const a: [number, number] = [x + ux * t - uy * back, y + uy * t + ux * back], b: [number, number] = [a[0] + ux * w, a[1] + uy * w];
      const lot: Lot = { front: [a, b], back: [[a[0] - uy * depth, a[1] + ux * depth], [b[0] - uy * depth, b[1] + ux * depth]], length: w, district: rng.pick(districts), floors: floors[0] + rng.int(floors[1] - floors[0] + 1), seed: Math.floor(rng.next() * 1e9), corner: false, prev: 0, next: 0 };
      const style = lotStyle(lot);
      // À contre-jour : des murs éteints, des toits qui se découpent, quelques fenêtres.
      const wall = tone.setHex(style.wall).lerp(ink, rng.range(0.62, 0.8)).getHex(), roofColor = tone.setHex(style.roofColor).lerp(ink, 0.6).getHex();
      far.push({ lot, style: { ...style, wall, roofColor, shop: 0, shutters: 0, lit: style.lit * 0.8 }, z: lift, low: lift - 6, far: true });
      t += w + (rng.next() < 0.3 ? gap * rng.next() : 0);
    }
  };
  // L'autre rive du bassin, et la ville derrière les entrepôts, dans la brume.
  row(760, -565, -1, 0, 1600, ['quay', 'old', 'works'], [1, 4], 0, 50);
  row(860, -640, -1, 0, 1800, ['old', 'centre', 'quay'], [3, 6], 5, 50);
  row(900, -740, -1, 0, 1900, ['centre', 'boulevard'], [4, 9], 12, 120);
  row(-520, 470, 1, 0, 1100, ['centre', 'old'], [2, 5], 0, 60);
  row(-620, 560, 1, 0, 1300, ['boulevard', 'centre'], [4, 8], 4, 90);
  row(620, 480, 0, -1, 800, ['centre', 'old', 'works'], [2, 6], 0, 60);
  row(-600, -100, 0, 1, 700, ['centre', 'old', 'works'], [2, 6], 0, 60);
  const shore = new CladdingLayer(4000);
  farBank(d, shore);
  scene.addLit(shore.finish());
  const facades = new FacadeLayer(far, { ambient: sky.ambient, lamps, fog: 0.00115, cell: 420, coarse: q === 'low' });
  if (q !== 'low') scene.mirror!.group.add(facades.mirror);
  scene.add(facades);
  const crates = new ContainerLayer(boxes, sky.ambient);
  scene.addLit(crates);
  scene.addLit(sheets.finish());
  if (q !== 'low') scene.mirror!.group.add(crates.twin, reflections(map, ship));
  const dome = sky.root.getObjectByName('ciel') as THREE.Mesh;
  const under = new THREE.Mesh(dome.geometry, dome.material);
  under.frustumCulled = false;
  under.renderOrder = 60;
  scene.mirror!.group.add(under);
  // Le ciel du miroir suit l'œil.
  scene.add({ update: (eye) => void under.position.set(eye.x, eye.y, -eye.z) });
  scene.addLit(d.build({ far: 1900, near: q === 'low' ? 60 : q === 'high' ? 140 : 95 }));
  scene.add({ object: fence.finish().object, dispose: () => fence.dispose() });

  // ── Le sol ──
  const streets = new Streets([], { drops: [], reliefs: [], box: DOCK, grips: { asphalt: 1, walk: 1, park: 1 } });
  const material = urbanMaterial({
    ambient: sky.ambient, lamps, mirror, cars, parked: parkedShade(map.cars, DOCK), wet: 0.2, puddles: -0.06, quality: q,
    tones: { concrete: [0x84828a, 0x9f9c9e] },
    glsl: `
uniform float uDockTime;
float puddleIn(vec2 p) {
  float best = 9.0;
${PUDDLES.map(([x, y, a, b, h]) => `  { vec2 e = p - vec2(${f(x)}, ${f(y)}); if (dot(e, e) < ${f((Math.max(a, b) * 1.3) ** 2)}) { vec2 r = vec2(dot(e, vec2(${f(Math.cos(h))}, ${f(Math.sin(h))})), dot(e, vec2(${f(-Math.sin(h))}, ${f(Math.cos(h))}))) / vec2(${f(a)}, ${f(b)}); best = min(best, length(r) - 1.0); } }`).join('\n')}
  return best;
}`.replace('uniform float uDockTime;\n', ''),
    extra: `
  if (kind == 6) {
    // Les joints des dalles, chacune sa teinte.
    vec2 w = gp / ${f(SLAB.size)};
    float tone = cellHash(floor(w + 0.5));
    float joint = max(lineAt(w.x, 0.0042), lineAt(w.y, 0.0042));
    c *= (0.9 + 0.2 * mix(tone, 0.5, smoothstep(0.1, 0.5, max(fwidth(w.x), fwidth(w.y))))) * (1.0 - 0.55 * joint);
    // Des taches d'huile, des traces de gomme autour de la borne et dans les couloirs.
    c *= 1.0 - 0.4 * smoothstep(0.66, 0.8, n2.g * 0.6 + n1.b * 0.4);
    float ring = length(gp - vec2(${f(CIRCLE.x)}, ${f(CIRCLE.y)}));
    float streak = texture2D(uNoise, vec2(atan(gp.y - ${f(CIRCLE.y)}, gp.x - ${f(CIRCLE.x)}) * 0.9, ring / 5.0)).a;
    c *= 1.0 - 0.5 * smoothstep(0.42, 0.72, streak) * exp(-pow((ring - ${f(CIRCLE.r)}) / 3.2, 2.0));
    float lane = texture2D(uNoise, vec2(gp.x / 61.0, gp.y / 3.1)).a;
    c *= 1.0 - 0.34 * smoothstep(0.5, 0.75, lane) * exp(-pow((gp.y - 19.0) / 4.0, 2.0));
    // Le cercle peint, les rails, les lignes des couloirs.
    float pnt = bar(ring - 6.0, 0.1) + bar(ring - 24.0, 0.1) * step(0.5, fract(atan(gp.y - ${f(CIRCLE.y)}, gp.x - ${f(CIRCLE.x)}) * 7.64));
    c = mix(c, vec3(0.52, 0.5, 0.47) * (0.7 + 0.6 * n1.r), clamp(pnt, 0.0, 1.0) * (0.75 - 0.4 * smoothstep(0.4, 0.7, n1.b)));
    float steel = 0.0, groove = 0.0;
    ${RAILS.map((y) => `steel = max(steel, bar(gp.y - ${f(y)}, 0.045)); groove = max(groove, bar(abs(gp.y - ${f(y)}) - 0.075, 0.022));`).join('\n    ')}
    c = mix(c, vec3(0.2, 0.19, 0.19), steel);
    c *= 1.0 - 0.7 * groove;
    // Les flaques, à leur place exacte, le bord mangé par le grain du béton.
    float pd = puddleIn(gp) + 0.1 * (n1.r - 0.5) + 0.05 * (n2.b - 0.5);
    pud = max(pud, smoothstep(0.03, -0.05, pd));
    wet = max(wet, 0.62 * smoothstep(0.3, 0.0, pd));
    rough = mix(0.85, 0.5, smoothstep(0.2, 0.0, pd));
    rough = mix(rough, 0.2, steel);
    // Un tremplin est plus sombre, antidérapant.
    float up = smoothstep(0.02, 0.1, vGround.z);
    c *= 1.0 - 0.3 * up;
    pud *= 1.0 - up;
  }`,
  });
  const tiles = urbanTiles(streets, map.ground, {
    tile: 128, cell: 8,
    fine: JUMPS.map((j) => {
      const l = j.up + j.flat + j.down, w = j.half + j.side + 0.3;
      const xs = [j.x - Math.abs(j.ey) * w, j.x + Math.abs(j.ey) * w, j.x + j.ex * l], ys = [j.y - Math.abs(j.ex) * w, j.y + Math.abs(j.ex) * w, j.y + j.ey * l];
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys), cell: 0.25 };
    }),
    road: () => URBAN.concrete, walk: () => 0, walkKind: () => URBAN.concrete,
    ao: (x, y) => (x > HANGAR.x0 && x < HANGAR.x1 && Math.abs(y - HANGAR.y) < HANGAR.half ? 0.5 : 1),
    box: { x0: DOCK.x0, x1: DOCK.x1, y0: 0, y1: DOCK.y1 },
  }, material.ground);
  scene.addGround({ material: material.ground, terrain: material.ground, fine: material.ground, dispose: () => material.dispose() }, [], tiles);
  for (const m of markTiles(portMarks(map), map.ground, 256, material.paint)) scene.add({ object: m });
  scene.add(farGround(sky.style.fog.density));
  scene.add(waterLayer({ pools: [{ x0: -1400, x1: 1400, y0: -900, y1: 0.2, z: QUAY.water }], ambient: sky.ambient, mirror, deep: 0x2a2640, fog: sky.style.fog, waves: 1.25 }));
  await stock.plain;
  scene.add(new ParkedLayer(map.cars, stock, { lamps, quality: q }));
  const props = propLayer(map.props);
  scene.addLit(props);
  scene.setProps(props.set);
  return scene;
}

/** Les lignes du quai : bords des couloirs, places, flèches, départs. */
function portMarks(map: PortMap): Mark[] {
  const out: Mark[] = [];
  for (const y of ROWS) for (const s of [-1, 1]) for (const [a, b] of [[AISLE - 81, AISLE - 5], [AISLE + 5, AISLE + 81]] as const) for (let x = a; x < b; x += 19) out.push({ x: x + 9.5, y: y + s * 3, heading: 0, length: 18.4, width: 0.12, yellow: true });
  for (let x = -230; x < 150; x += 8) out.push({ x: x + 4, y: 4.2, heading: 0, length: 8, width: 0.16, yellow: true });
  for (let k = 0; k < 9; k++) out.push({ x: -232 + 7.2 * k, y: 203, heading: Math.PI / 2, length: 8, width: 0.12 });
  for (const [x, y, h] of [[100, 63.25, 0], [100, 92.25, Math.PI], [AISLE, 99.5, Math.PI / 2], [HANGAR.x0 - 10, HANGAR.y, 0], [HANGAR.x1 + 14, HANGAR.y, 0], [60, 19, 0], [-60, 106.75, Math.PI]] as const) {
    out.push({ x: x - 1.1 * Math.cos(h), y: y - 1.1 * Math.sin(h), heading: h, length: 2.6, width: 0.2 }, { x: x + 1 * Math.cos(h), y: y + 1 * Math.sin(h), heading: h, length: 1.6, width: 0.8, tip: true });
  }
  const check = (r: (typeof map.routes)[number], gate: number, half: number): void => {
    const a = r.line[gate], b = r.line[(gate + 1) % r.line.length], h = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(h), n = Math.sin(h);
    for (let i = 0; i < 2; i++) for (let k = 0; k < 2 * half; k++) if ((i + k) % 2 === 0) {
      const u = 0.5 * (i - 0.5), v = -half / 2 + 0.25 + 0.5 * k - 0 * half;
      out.push({ x: a[0] + c * u - n * v, y: a[1] + n * u + c * v, heading: h, length: 0.5, width: 0.5 });
    }
  };
  const [g, fast] = map.routes;
  check(g, g.gates[0], 8);
  check(g, g.gates[g.gates.length - 1], 8);
  check(fast, fast.gates[0], 10);
  return out;
}

/** Les lampadaires de l'autre rive : où, à quelle hauteur. */
const BANK_LAMPS: readonly (readonly [number, number])[] = Array.from({ length: 34 }, (_, k) => [-860 + 52 * k, 8 + 2 * hash2(k, 4)] as const);

/** La rive d'en face : son quai et ses lampadaires, des entrepôts à pignons, des silos, un château d'eau, un clocher, des arbres. */
function farBank(d: Decor, sheets: CladdingLayer): void {
  const stone = paint(0x3d3740, 0.95), dark = paint(0x2a2630, 0.9), silo = paint(0x57505c, 0.85), tree = [paint(0x24232a, 0.95), paint(0x2b2a2c, 0.95), paint(0x211f28, 0.95)];
  d.face([[900, -500, -4], [-900, -500, -4], [-900, -500, 1.4], [900, -500, 1.4]], stone);
  d.face([[900, -500, 1.4], [-900, -500, 1.4], [-900, -540, 1.4], [900, -540, 1.4]], dark);
  for (const [x, h] of BANK_LAMPS) d.bar([x, -503, 1.4], [x, -503, h], 0.35, dark, 4);
  // Les entrepôts, en file, chacun son pignon.
  const rng = new Rng(29);
  for (let x = -840; x < 840; ) {
    const l = rng.range(34, 82), w = rng.range(20, 30), h = rng.range(6, 11), gable = rng.next() < 0.4, rise = w * rng.range(0.14, 0.24);
    const tint = rng.pick([0x40363c, 0x4a3a38, 0x3a3a44, 0x4a464a]), roof = rng.pick([0x332d36, 0x3a3034, 0x2c2c36]), lit = rng.range(0.15, 0.6);
    const y = -530 - w / 2 - rng.range(0, 6);
    sheets.frame(x + l / 2, y, 0);
    if (gable) {
      // Le faîte vers l'eau : une suite de pignons.
      const n = Math.max(1, Math.round(l / 17)), b = l / n;
      for (let k = 0; k < n; k++) {
        const x0 = l / 2 - b * k, x1 = x0 - b, m = (x0 + x1) / 2, r = b * 0.32;
        sheets.face([[x0, w / 2, -4], [x1, w / 2, -4], [x1, w / 2, h], [m, w / 2, h + r], [x0, w / 2, h]], { tint, kind: 'wall', plinth: 2, band: [h - 4, h - 1.8], lit, warm: true, seed: rng.next() });
        sheets.face([[x0, w / 2 + 0.6, h], [x0, -w / 2, h], [m, -w / 2, h + r], [m, w / 2 + 0.6, h + r]], { tint: roof, kind: 'roof' });
        sheets.face([[x1, -w / 2, h], [x1, w / 2 + 0.6, h], [m, w / 2 + 0.6, h + r], [m, -w / 2, h + r]], { tint: roof, kind: 'roof' });
      }
    } else {
      sheets.face([[l / 2, w / 2, -4], [-l / 2, w / 2, -4], [-l / 2, w / 2, h], [l / 2, w / 2, h]], { tint, kind: 'wall', plinth: 2, band: [h - 3.4, h - 1.4], lit, warm: true, seed: rng.next() });
      sheets.face([[l / 2 + 0.6, w / 2 + 0.6, h - 0.2], [-l / 2 - 0.6, w / 2 + 0.6, h - 0.2], [-l / 2 - 0.6, 0, h + rise], [l / 2 + 0.6, 0, h + rise]], { tint: roof, kind: 'roof', band: [0, 1], lit, warm: true });
      for (const s of [1, -1]) sheets.face([[(s * l) / 2, (-s * w) / 2, -4], [(s * l) / 2, (s * w) / 2, -4], [(s * l) / 2, (s * w) / 2, h], [(s * l) / 2, 0, h + rise], [(s * l) / 2, (-s * w) / 2, h]], { tint, kind: 'wall', plinth: 2, seed: rng.next() });
    }
    x += l + rng.range(3, 26);
  }
  // Des silos à grain et leur galerie.
  for (const [x, n] of [[-330, 6], [410, 4]] as const) {
    for (let k = 0; k < n; k++) d.cylinder(x + 11.5 * k, -572, -2, 34, 5.6, 5.6, 14, silo);
    d.box(x - 5, -575, 34, x + 11.5 * (n - 1) + 5, -568, 38.5, silo, 'z');
    d.box(x - 16, -578, -2, x - 6.5, -566, 47, silo, 'z');
    for (let k = 0; k < 8; k++) d.face([[x - 8, -565.9, 6 + 4.8 * k], [x - 9.4, -565.9, 6 + 4.8 * k], [x - 9.4, -565.9, 7.6 + 4.8 * k], [x - 8, -565.9, 7.6 + 4.8 * k]], paint(0xffd09a, 0.6, 0, k % 3 ? 0.02 : 0.4));
  }
  // Le château d'eau, le clocher.
  d.cylinder(120, -690, 0, 34, 3, 2.6, 14, silo);
  d.cylinder(120, -690, 34, 40, 4, 10, 16, silo, { top: null });
  d.cylinder(120, -690, 40, 48, 10, 10, 16, silo);
  d.box(-96, -684, 0, -86, -674, 38, dark, 'z');
  d.cylinder(-91, -679, 38, 62, 6.6, 0.1, 8, dark);
  // Des arbres, en paquets, entre les toits et sur le coteau.
  for (let k = 0; k < 150; k++) {
    const x = -860 + 1720 * hash2(k, 71), y = -552 - 250 * hash2(k, 72) ** 1.4, r = 4 + 4.5 * hash2(k, 73), z = y < -600 ? 2 + (-600 - y) * 0.06 : -1, c = tree[k % 3];
    d.cylinder(x, y, z, z + 0.9 * r, 0.35 * r, r, 7, c, { top: null });
    d.cylinder(x, y, z + 0.9 * r, z + 1.7 * r, r, 0.72 * r, 7, c, { top: null });
    d.cylinder(x, y, z + 1.7 * r, z + 2.2 * r, 0.72 * r, 0.1, 7, c);
  }
}

/** La terre au-delà du quai, plate et sombre, jusqu'à l'horizon ; l'autre rive. */
function farGround(_fog: number): { object: THREE.Mesh; dispose(): void } {
  const pos: number[] = [], idx: number[] = [];
  const quad = (x0: number, y0: number, x1: number, y1: number, z: number): void => {
    const b = pos.length / 3;
    pos.push(x0, y0, z, x1, y0, z, x1, y1, z, x0, y1, z);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  quad(-2600, 0, 2600, 3000, -0.35);
  quad(-2600, -3000, 2600, -500, -2.2);
  // Des collines, en bandes : elles ferment l'horizon.
  const n = 96;
  for (const [r, h, y0] of [[2300, 90, 60], [1700, 46, 20]] as const) {
    const base = pos.length / 3;
    for (let k = 0; k <= n; k++) {
      const a = (2 * Math.PI * k) / n, x = r * Math.cos(a), y = r * Math.sin(a);
      const z = y0 * 0.3 + h * (0.35 + 0.75 * (0.5 + 0.5 * fbm(x / 600, y / 600, 3, 12))) * (0.4 + 0.6 * smooth(-0.9, 0.2, Math.sin(a) + 0.4));
      pos.push(x, y, -6, x * 1.02, y * 1.02, z);
    }
    for (let k = 0; k < n; k++) {
      const a = base + 2 * k;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshLambertMaterial({ color: 0x3a3440, side: THREE.DoubleSide });
  const object = new THREE.Mesh(g, m);
  object.matrixAutoUpdate = false;
  object.renderOrder = 7;
  object.name = 'terre';
  return { object, dispose: () => m.dispose() };
}

/** Le front du quai, vu de l'eau : des caissons de béton, des pneus, des échelles. */
function scene_edge(d: Decor): void {
  const c = paint(0x7a756e, 0.95), k2 = paint(0x3d3b3a, 0.95), rubber = paint(0x141415, 0.9);
  for (let x = -256; x < 256; x += 16) {
    d.face([[x, 0, -7], [x + 16, 0, -7], [x + 16, 0, 0], [x, 0, 0]], c);
    d.face([[x, -0.03, -7], [x + 16, -0.03, -7], [x + 16, -0.03, -2.3], [x, -0.03, -2.3]], k2);
    d.fine = true;
    for (let j = 0; j < 2; j++) d.bar([x + 5 + 6 * j, -0.2, -1.2], [x + 5 + 6 * j, -0.55, -1.2], 1.3, rubber, 10);
    d.fine = false;
  }
}

/** Ce que reflètent les flaques et le bassin, en boîtes unies : les portiques, le cargo, le hangar, les entrepôts proches. */
function reflections(map: PortMap, s: { x0: number; x1: number; y: number; half: number; deck: number }): THREE.Mesh {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const c = new THREE.Color();
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, hex: number): void => {
    const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), b = pos.length / 3, p = g.getAttribute('position');
    c.setHex(hex, THREE.SRGBColorSpace).multiplyScalar(0.3);
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i) + (x0 + x1) / 2, p.getY(i) + (y0 + y1) / 2, p.getZ(i) + (z0 + z1) / 2);
      col.push(c.r, c.g, c.b);
    }
    for (const i of g.getIndex()!.array as Uint16Array) idx.push(b + i);
    g.dispose();
  };
  CRANES.forEach((x, k) => {
    const hex = [0x2f5a8a, 0x8a3a2a, 0x2f5a8a][k];
    for (const dx of [-CRANE_HALF, CRANE_HALF]) {
      for (const y of RAILS) box(x + dx - 0.6, y - 0.55, 0, x + dx + 0.6, y + 0.55, 31, hex);
      box(x + dx - 0.5, RAILS[0], 13.4, x + dx + 0.5, RAILS[1], 14.8, hex);
      box(x + dx - 0.5, RAILS[0] - 1, 31, x + dx + 0.5, RAILS[1] + 1, 32.4, hex);
    }
    for (const y of RAILS) box(x - CRANE_HALF, y - 0.5, 13.6, x + CRANE_HALF, y + 0.5, 14.6, hex);
    for (const dx of [-2.2, 2.2]) box(x + dx - 0.5, k === 2 ? RAILS[0] : -35, 32, x + dx + 0.5, RAILS[1] + 18, 33.6, hex);
  });
  box(s.x0, s.y - s.half, -4, s.x1 - 24, s.y + s.half, s.deck + 1, 0x1f2f4a);
  box(s.x1 - 24, s.y - s.half * 0.55, -4, s.x1 - 4, s.y + s.half * 0.55, s.deck + 2, 0x1f2f4a);
  box(s.x0 + 9, s.y - 11, s.deck, s.x0 + 23, s.y + 11, s.deck + 18, 0xd6d2c8);
  box(HANGAR.x0, HANGAR.y - HANGAR.half, 0, HANGAR.x1, HANGAR.y - HANGAR.half + 0.4, HANGAR.height, 0x5d6a72);
  box(HANGAR.x0, HANGAR.y + HANGAR.half - 0.4, 0, HANGAR.x1, HANGAR.y + HANGAR.half, HANGAR.height, 0x5d6a72);
  box(HANGAR.x0, HANGAR.y - HANGAR.half, HANGAR.height, HANGAR.x1, HANGAR.y + HANGAR.half, HANGAR.height + 2, 0x565a60);
  for (const [x, y, hx, hy, h] of [[-170, 248, 46, 15, 11], [-58, 252, 39, 17, 13], [70, 250, 55, 16, 11], [188, 254, 35, 18, 14], [280, 150, 17, 60, 12], [282, 20, 15, 45, 11], [-282, 160, 16, 55, 12], [-286, 40, 15, 42, 10]] as const) box(x - hx, y - hy, 0, x + hx, y + hy, h, 0x5a5560);
  for (const p of map.posts) if (p.height > 15) box(p.at[0] - 0.2, p.at[1] - 0.2, 0, p.at[0] + 0.2, p.at[1] + 0.2, p.height, 0x3a3d42);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, toneMapped: false }));
  m.frustumCulled = false;
  return m;
}

type GlowFn = (x: number, y: number, z: number, color: number, size: number, power: number, wet?: number) => void;

/** Un portique de quai : quatre jambes sur ses rails, sa flèche au-dessus de l'eau. */
function crane(d: Decor, x: number, k: number, glow: GlowFn): void {
  const blue = paint([0x2f5a8a, 0x8a3a2a, 0x2f5a8a][k], 0.5, 0.2), dark = paint(0x24282c, 0.6, 0.3), steel = paint(0x8f9498, 0.5, 0.3);
  const [y0, y1] = RAILS, H = 31;
  for (const dx of [-CRANE_HALF, CRANE_HALF]) {
    for (const y of [y0, y1]) {
      d.box(x + dx - 0.6, y - 0.55, 0.9, x + dx + 0.6, y + 0.55, H, blue, 'z');
      d.box(x + dx - 1.5, y - 0.5, 0.05, x + dx + 1.5, y + 0.5, 0.95, dark, 'z');
      d.fine = true;
      for (const w of [-1, 0, 1]) d.bar([x + dx + w, y - 0.18, 0.3], [x + dx + w, y + 0.18, 0.3], 0.6, dark, 8);
      d.fine = false;
    }
    d.box(x + dx - 0.5, y0, 13.4, x + dx + 0.5, y1, 14.8, blue, '');
    d.bar([x + dx, y0, 14.8], [x + dx, y1, H - 2], 0.55, blue);
    d.box(x + dx - 0.5, y0 - 1, H, x + dx + 0.5, y1 + 1, H + 1.4, blue, '');
  }
  for (const y of [y0, y1]) {
    d.box(x - CRANE_HALF, y - 0.5, 13.6, x + CRANE_HALF, y + 0.5, 14.6, blue, '');
    d.box(x - CRANE_HALF, y - 0.5, H, x + CRANE_HALF, y + 0.5, H + 1.4, blue, '');
  }
  // La flèche : deux poutres, l'une levée quand la grue attend.
  const lift = k === 2 ? 0.75 : 0;
  const tip = (t: number): number[] => [y0 - t * Math.cos(lift), H + 1.6 + t * Math.sin(lift)];
  for (const dx of [-2.2, 2.2]) {
    d.box(x + dx - 0.4, y0, H + 1.2, x + dx + 0.4, y1 + 18, H + 2.6, blue, '');
    const [ty, tz] = tip(44);
    d.bar([x + dx, y0, H + 1.9], [x + dx, ty, tz + 0.3], 1.1, blue);
    d.bar([x + dx, y0 + 3, H + 2], [x, y0 + 1, H + 17], 0.7, blue);
    d.bar([x, y0 + 1, H + 17], [x + dx, y1 + 14, H + 2.4], 0.3, steel);
    const [my, mz] = tip(38);
    d.bar([x, y0 + 1, H + 17], [x + dx, my, mz + 0.9], 0.25, steel);
    d.fine = true;
    for (let t = 3; t < 44; t += 4.2) {
      const [ay, az] = tip(t);
      if (dx < 0) d.bar([x - 2.2, ay, az + 0.3], [x + 2.2, ay, az + 0.3], 0.25, blue);
    }
    d.fine = false;
  }
  d.box(x - 2.8, y1 + 4, H + 2.6, x + 2.8, y1 + 14, H + 6.6, paint(0xc9c6bd, 0.7), 'z');
  // La cabine, le spreader et ses câbles.
  if (!lift) {
    const cy = -14 + 6 * k;
    d.box(x - 1.2, cy - 1.2, H - 2.6, x + 1.2, cy + 1.2, H, paint(0xd8d4c8, 0.6), '');
    d.face([[x - 1.1, cy - 1.22, H - 2.2], [x + 1.1, cy - 1.22, H - 2.2], [x + 1.1, cy - 1.22, H - 0.6], [x - 1.1, cy - 1.22, H - 0.6]], paint(0xffd9a0, 0.5, 0, 0.3));
    for (const dx of [-1, 1]) d.bar([x + dx, cy - 4, H + 1], [x + dx, cy - 4, 19], 0.07, dark);
    d.box(x - 6, cy - 5.2, 18.4, x + 6, cy - 2.8, 19, paint(0xc79a24, 0.6), '');
    glow(x, cy - 1.5, H - 1.4, 0xffd9a0, 1.6, 0.3);
  }
  d.frame([x, y1 + 0.6, 12], Math.PI);
  d.text(`QUAI ${k + 1}`, 0, 0, 0, 1.3, paint(0xe6e2d6, 0.7), { align: 'center' });
  d.world();
  glow(x, y0 + 1, H + 17.4, 0xff3020, 2.4, 1.1, 8);
  const [ty, tz] = tip(44);
  glow(x, ty, tz + 1, 0xff3020, 1.8, 0.9, 8);
  for (const dx of [-5, 5]) glow(x + dx, y0 - 1, H - 0.4, 0xffe6c4, 2.6, 0.5, 14);
}

/** Le cargo : sa coque, son château, ses mâts. */
function cargoShip(d: Decor, s: { x0: number; x1: number; y: number; half: number; deck: number }, glow: GlowFn): void {
  const hull = paint(0x1f2f4a, 0.6, 0.1), boot = paint(0x7a2a22, 0.7), white = paint(0xd6d2c8, 0.7), dark = paint(0x2a2c30, 0.8);
  const n = 22;
  const st = Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, x = s.x0 + (s.x1 - s.x0) * t;
    // La poupe ronde, l'étrave fine.
    const w = s.half * Math.min(1, 0.72 + 2.2 * t) * (1 - Math.max(0, (t - 0.8) / 0.2) ** 2.1);
    return { x: x + (t > 0.97 ? 0 : 0), w: Math.max(0.15, w), low: Math.max(0.1, w * (t > 0.86 ? 0.55 : 0.96)), deck: s.deck + 2.2 * Math.max(0, (t - 0.82) / 0.18) ** 1.5 };
  });
  const zw = -3.6, zb = -1.6;
  for (let i = 0; i < n; i++) {
    const a = st[i], b = st[i + 1];
    for (const sd of [1, -1]) {
      const q = (a0: number, z0: number, a1: number, z1: number, b0: number, b1: number, c: typeof hull): void => {
        const p = [[a.x, s.y + sd * a0, z0], [b.x, s.y + sd * b0, z0], [b.x, s.y + sd * b1, z1 === 99 ? b.deck : z1], [a.x, s.y + sd * a1, z1 === 99 ? a.deck : z1]];
        d.face(sd < 0 ? p : [...p].reverse(), c);
      };
      q(a.low, zw, a.low + (a.w - a.low) * 0.2, zb, b.low, b.low + (b.w - b.low) * 0.2, boot);
      q(a.low + (a.w - a.low) * 0.2, zb, a.w, 99, b.low + (b.w - b.low) * 0.2, b.w, hull);
      // Le pavois.
      const p = [[a.x, s.y + sd * a.w, a.deck], [b.x, s.y + sd * b.w, b.deck], [b.x, s.y + sd * b.w, b.deck + 1], [a.x, s.y + sd * a.w, a.deck + 1]];
      d.face(p, paint(0xc9c6bd, 0.7), { double: true });
    }
    d.face([[a.x, s.y - a.w, a.deck], [b.x, s.y - b.w, b.deck], [b.x, s.y + b.w, b.deck], [a.x, s.y + a.w, a.deck]], paint(0x5a3a34, 0.85));
  }
  const a0 = st[0];
  d.face([[a0.x, s.y + a0.low, zw], [a0.x, s.y - a0.low, zw], [a0.x, s.y - a0.w, a0.deck], [a0.x, s.y + a0.w, a0.deck]], hull);
  // Le château.
  const cx = s.x0 + 9;
  for (let k = 0; k < 6; k++) {
    const z0 = s.deck + 3 * k, e = 0.4 * k;
    d.box(cx, s.y - 11 + e, z0, cx + 15 - 0.8 * k, s.y + 11 - e, z0 + 2.9, white, 'z');
    const lit = k === 5;
    for (const y of [s.y + 11.02 - e, s.y - 11.02 + e]) for (let u = 1.2; u < 13 - 0.8 * k; u += 2.1) {
      const on = lit || hash2(k * 31 + Math.round(u * 10), y > s.y ? 1 : 2) > 0.4;
      const f0 = [[cx + u, y, z0 + 1.2], [cx + u + 0.9, y, z0 + 1.2], [cx + u + 0.9, y, z0 + 2], [cx + u, y, z0 + 2]];
      d.face(y > s.y ? [...f0].reverse() : f0, on ? paint(0xffd49a, 0.5, 0, 0.3) : paint(0x14181d, 0.2));
    }
    for (let v = -8.5; v < 9; v += 2.3) {
      const xx = cx + 15.02 - 0.8 * k;
      d.face([[xx, s.y + v, z0 + 1.2], [xx, s.y + v + 1.2, z0 + 1.2], [xx, s.y + v + 1.2, z0 + 2.1], [xx, s.y + v, z0 + 2.1]], lit || hash2(k, Math.round(v * 10)) > 0.35 ? paint(0xffd49a, 0.5, 0, 0.3) : paint(0x14181d, 0.2));
    }
  }
  d.box(cx - 3, s.y - 14, s.deck + 15, cx + 9, s.y + 14, s.deck + 15.4, white, '');
  d.cylinder(cx + 1, s.y, s.deck + 18, s.deck + 26, 2.6, 2.2, 14, paint(0x7a2f26, 0.6), { top: paint(0x111214) });
  d.bar([cx + 9, s.y, s.deck + 18], [cx + 9, s.y, s.deck + 30], 0.4, white);
  for (const x of [s.x0 + 70, s.x1 - 20]) d.bar([x, s.y, s.deck], [x, s.y, s.deck + 17], 0.6, white);
  d.frame([s.x1 - 22, s.y + s.half + 0.06, 2.6], Math.PI);
  d.text('MERIDIENNE', 0, -0.4, 0, 1.9, paint(0xd6d2c8, 0.7), { align: 'center' });
  d.frame([s.x0 - 0.1, s.y, 2], -Math.PI / 2);
  d.text('MERIDIENNE', 0, -0.4, 0, 1.2, paint(0xd6d2c8, 0.7), { align: 'center' });
  d.world();
  // Les aussières.
  for (const [x0, x1] of [[s.x0 + 4, s.x0 - 22], [s.x0 + 20, s.x0 + 40], [s.x1 - 14, s.x1 + 14], [s.x1 - 30, s.x1 - 52]] as const) for (let k = 0; k < 6; k++) {
    const p = (t: number): number[] => [x0 + (x1 - x0) * t, -9.4 + 11.4 * t, s.deck + 0.8 - (s.deck + 0.2) * t - 1.1 * Math.sin(Math.PI * t)];
    d.bar(p(k / 6), p((k + 1) / 6), 0.1, dark);
  }
  glow(cx + 9, s.y, s.deck + 30.4, 0xffffff, 2.2, 0.8, 10);
  for (const x of [s.x0 + 70, s.x1 - 20]) glow(x, s.y, s.deck + 17, 0xffe2b0, 3, 0.7, 14);
  for (let k = 0; k < 4; k++) glow(cx + 15, s.y - 9 + 6 * k, s.deck + 14.4, 0xffe2b0, 1.6, 0.4, 6);
}

/** Un entrepôt : un long volume bardé, un toit bas, des portes, des bouches éclairées. */
function shed(d: Decor, sheets: CladdingLayer, x: number, y: number, heading: number, l: number, w: number, h: number, kind: number): void {
  const tint = [0x6d7478, 0x7d6459, 0x56646c][kind], roof = [0x50545a, 0x5a4d4a, 0x474d54][kind], door = [0x34566a, 0x6a4032, 0x444a50][kind];
  const steel = paint(0x3c4144, 0.6, 0.3), rise = w * 0.13, o = 0.7, seed = hash2(Math.round(x), Math.round(y));
  sheets.frame(x, y, heading);
  d.frame([x, y, 0], heading);
  const band = [h - 2.3, h - 1.0] as const;
  for (const s of [-1, 1]) {
    const Y = (s * w) / 2, at = (u: number, e: number, z: number): number[] => [s < 0 ? u : -u, Y + s * e, z];
    sheets.face([at(-l / 2, 0, -0.4), at(l / 2, 0, -0.4), at(l / 2, 0, h), at(-l / 2, 0, h)], { tint, kind: 'wall', plinth: 1.3, band: [band[0] + 0.4, band[1] + 0.4], lit: 0.3, warm: true, seed: seed + 0.3 * s });
    sheets.face([at(-l / 2 - o, o, h - (rise * 2 * o) / w), at(l / 2 + o, o, h - (rise * 2 * o) / w), at(l / 2 + o, -w / 2, h + rise), at(-l / 2 - o, -w / 2, h + rise)], { tint: roof, kind: 'roof', band: [0, 1], lit: 0.35, warm: true, seed });
    // Le pignon.
    const E = (v: number, z: number): number[] => [(s * l) / 2, s > 0 ? v : -v, z];
    sheets.face([E(-w / 2, -0.4), E(w / 2, -0.4), E(w / 2, h), E(0, h + rise), E(-w / 2, h)], { tint, kind: 'wall', plinth: 1.3, seed: seed + 0.5 });
    sheets.face([[(s * l) / 2 + s * 0.06, s > 0 ? -3 : 3, 0], [(s * l) / 2 + s * 0.06, s > 0 ? 3 : -3, 0], [(s * l) / 2 + s * 0.06, s > 0 ? 3 : -3, 5.2], [(s * l) / 2 + s * 0.06, s > 0 ? -3 : 3, 5.2]], { tint: door, kind: 'sliding', seed });
    // La gouttière, les descentes.
    d.bar([-l / 2 - o, Y + s * (o + 0.08), h - 0.22], [l / 2 + o, Y + s * (o + 0.08), h - 0.22], 0.18, steel, 5);
    for (let u = -l / 2 + 1; u < l / 2; u += 13) {
      d.bar([u, Y + s * 0.14, 0], [u, Y + s * 0.14, h - 0.9], 0.13, steel, 5);
      d.fine = true;
      d.bar([u, Y + s * 0.14, h - 0.9], [u, Y + s * (o + 0.06), h - 0.3], 0.12, steel, 5);
      d.fine = false;
    }
    for (let k = 0, u = -l / 2 + 6; u < l / 2 - 6; u += 11, k++) {
      // Un quai de chargement : la porte, son cadre, son butoir, sa lampe, son numéro.
      const on = hash2(Math.round(x + k), Math.round(y), s) > 0.5, f = [at(s < 0 ? u : -u - 4.2, 0.05, 0), at(s < 0 ? u + 4.2 : -u, 0.05, 0), at(s < 0 ? u + 4.2 : -u, 0.05, 4.4), at(s < 0 ? u : -u - 4.2, 0.05, 4.4)];
      sheets.face(f, { tint: door, kind: 'sectional', lit: on ? 1 : 0, warm: true, seed: seed + 0.07 * k });
      for (const v of [u - 0.13, u + 4.2]) d.box(v, Y + s * 0.08 - 0.08, 0, v + 0.13, Y + s * 0.08 + 0.08, 4.55, steel, 'z');
      d.box(u - 0.13, Y + s * 0.08 - 0.08, 4.4, u + 4.33, Y + s * 0.08 + 0.08, 4.55, steel, '');
      d.fine = true;
      for (const v of [u - 0.35, u + 4.4]) d.cylinder(v, Y + s * 0.5, 0, 1, 0.1, 0.1, 8, paint(0xb08a22, 0.6));
      d.box(u + 1.8, Y + s * 0.2 - 0.2, 4.75, u + 2.4, Y + s * 0.2 + 0.2, 4.9, paint(0x2a2d30, 0.5), '');
      d.fine = false;
      d.box(u + 1.85, Y + s * 0.2 - 0.16, 4.7, u + 2.35, Y + s * 0.2 + 0.16, 4.75, paint(0xffe2b0, 0.5, 0, on ? 0.9 : 0.03), '');
      d.frame([x, y, 0], heading + (s < 0 ? 0 : Math.PI));
      d.fine = true;
      d.text(String(k + 1), (s < 0 ? u : -u - 4.2) + 2.1, -w / 2 - 0.1, 5.05, 0.5, paint(0xbdb8ab, 0.7), { align: 'center' });
      d.fine = false;
      d.frame([x, y, 0], heading);
    }
  }
  // Le faîtage, des aérateurs.
  d.bar([-l / 2 - o, 0, h + rise + 0.04], [l / 2 + o, 0, h + rise + 0.04], 0.3, steel, 5);
  for (let u = -l / 2 + 9; u < l / 2; u += 18) {
    d.cylinder(u, 0, h + rise - 0.1, h + rise + 0.5, 0.35, 0.35, 8, steel);
    d.cylinder(u, 0, h + rise + 0.5, h + rise + 0.85, 0.55, 0.4, 8, steel);
  }
  d.world();
}

/** Le hangar : des portiques d'acier, un bardage, un toit à deux pentes, des lampes. */
function hangar(d: Decor, sheets: CladdingLayer): void {
  const { x0, x1, y, half, height } = HANGAR;
  const tint = 0x6d7a80, inner = 0x8a9296, steel = paint(0x7d4a3c, 0.55, 0.25), dark = paint(0x33383b, 0.6, 0.3), frameC = paint(0x24282b, 0.55, 0.3);
  const rise = 2.8, band = [height - 2.5, height - 1.0] as const;
  sheets.frame(0, 0, 0);
  for (const s of [1, -1]) {
    const w = y + s * half, o = w + s * 0.2, i = w - s * 0.2;
    const out = s < 0 ? [[x0, o, 0], [x1, o, 0], [x1, o, height], [x0, o, height]] : [[x1, o, 0], [x0, o, 0], [x0, o, height], [x1, o, height]];
    const inn = s < 0 ? [[x1, i, 0], [x0, i, 0], [x0, i, height], [x1, i, height]] : [[x0, i, 0], [x1, i, 0], [x1, i, height], [x0, i, height]];
    sheets.face(out, { tint, kind: 'wall', plinth: 1.1, band, lit: 0.9, seed: 0.2 + 0.1 * s });
    sheets.face(inn, { tint: inner, kind: 'inner', plinth: 1.1, band, seed: 0.6 + 0.1 * s });
    const e0 = [x0 - 0.6, w + s * 0.7, height - 0.15], e1 = [x1 + 0.6, w + s * 0.7, height - 0.15], r0 = [x0 - 0.6, y, height + rise], r1 = [x1 + 0.6, y, height + rise];
    sheets.face(s < 0 ? [e0, e1, r1, r0] : [e1, e0, r0, r1], { tint: 0x5a5f65, kind: 'roof', band: [0, 1], lit: 1, seed: 0.4 });
    sheets.face(s < 0 ? [e1, e0, r0, r1] : [e0, e1, r1, r0], { tint: 0x70767b, kind: 'ceiling', band: [0, 1], seed: 0.8 });
    // La gouttière, les descentes, une porte de service sous sa lampe, une échelle à crinoline, un coffret.
    d.bar([x0 - 0.6, w + s * 0.8, height - 0.28], [x1 + 0.6, w + s * 0.8, height - 0.28], 0.2, dark, 6);
    for (let x = x0 + 0.7; x < x1 + 0.1; x += 15.6) {
      d.bar([x, w + s * 0.36, 0], [x, w + s * 0.36, height - 0.9], 0.15, dark, 6);
      d.bar([x, w + s * 0.36, height - 0.9], [x, w + s * 0.78, height - 0.36], 0.14, dark, 6);
    }
    const px = x0 + 26;
    d.box(px - 0.6, w + s * 0.24 - 0.06, 0, px + 0.6, w + s * 0.24 + 0.06, 2.25, frameC, 'z');
    d.box(px - 0.5, w + s * 0.3 - 0.04, 0, px + 0.5, w + s * 0.3 + 0.04, 2.15, paint(0x39606a, 0.5, 0.1), 'z');
    d.box(px - 0.18, w + s * 0.34 - 0.02, 1.35, px + 0.18, w + s * 0.34 + 0.02, 1.85, paint(0xcfe0ff, 0.2, 0, 0.12), '');
    d.box(px - 0.25, w + s * 0.5 - 0.22, 2.55, px + 0.25, w + s * 0.5 + 0.22, 2.65, dark, '');
    d.box(px - 0.2, w + s * 0.5 - 0.16, 2.5, px + 0.2, w + s * 0.5 + 0.16, 2.55, paint(0xffe6c0, 0.5, 0, 1), '');
    d.fine = true;
    for (const v of [-0.25, 0.25]) d.bar([px + 7 + v, w + s * 0.42, 0.4], [px + 7 + v, w + s * 0.42, height + 0.6], 0.05, paint(0xa8822a, 0.6));
    for (let z = 0.6; z < height + 0.5; z += 0.3) d.bar([px + 6.75, w + s * 0.42, z], [px + 7.25, w + s * 0.42, z], 0.03, paint(0xa8822a, 0.6), 3);
    d.box(px - 4, w + s * 0.35 - 0.14, 0.9, px - 3.1, w + s * 0.35 + 0.14, 2.1, paint(0x5d6668, 0.55, 0.2), '');
    for (const [a, b, z] of [[-3.55, -3.55, 2.1], [-3.2, -3.2, 2.1]] as const) d.bar([px + a, w + s * 0.32, z], [px + b, w + s * 0.32, height - 2.7], 0.06, dark, 5);
    d.fine = false;
  }
  for (const [x, dir] of [[x0, -1], [x1, 1]] as const) {
    const X = x + dir * 0.2, I = x - dir * 0.1;
    // Vu de dehors, v va de gauche à droite.
    const P = (xx: number, v: number, z: number, face: number): number[] => [xx, y + face * dir * v, z];
    const both = (q: readonly (readonly [number, number])[], plinth: number): void => {
      sheets.face(q.map(([v, z]) => P(X, v, z, 1)), { tint, kind: 'wall', plinth, seed: 0.3, u0: 20 + q[0][0] });
      sheets.face(q.map(([v, z]) => P(I, v, z, -1)), { tint: inner, kind: 'inner', plinth, seed: 0.7, u0: 20 + q[0][0] });
    };
    both([[-half, 0], [-7.2, 0], [-7.2, height], [-half, height]], 1.1);
    both([[7.2, 0], [half, 0], [half, height], [7.2, height]], 1.1);
    both([[-7.2, 6.3], [7.2, 6.3], [7.2, height], [-7.2, height]], 0);
    both([[-half, height], [half, height], [0, height + rise]], 0);
    // Les rives, les cornières, la lisse qui coupe le pignon.
    for (const s of [1, -1]) {
      d.bar([X + dir * 0.45, y + s * (half + 0.72), height - 0.2], [X + dir * 0.45, y, height + rise - 0.02], 0.22, dark, 4);
      d.box(X - 0.06, y + s * (half + 0.1) - 0.14, 0, X + 0.1, y + s * (half + 0.1) + 0.14, height - 0.1, dark, 'z');
      d.box(X - 0.04, y + s * 7.2 - (s > 0 ? 0.02 : 4.8 - 0.02), height - 0.1, X + 0.08, y + s * 7.2 + (s > 0 ? 4.8 - 0.02 : 0.02), height + 0.08, dark, '');
    }
    d.box(X - 0.04, y - 7.2, height - 0.1, X + 0.08, y + 7.2, height + 0.08, dark, '');
    // Le vantail levé, replié sous le linteau : sa tranche, ses rails, son enrouleur.
    d.box(x - 0.2, y - 7.2, 6.02, x + 0.25, y + 7.2, 6.3, frameC, '');
    sheets.face([P(X + dir * 0.03, -7.1, 5.55, 1), P(X + dir * 0.03, 7.1, 5.55, 1), P(X + dir * 0.03, 7.1, 6.1, 1), P(X + dir * 0.03, -7.1, 6.1, 1)], { tint: 0x3c5a66, kind: 'sectional', seed: 0.5 });
    sheets.face([P(I - dir * 0.03, -7.1, 5.55, -1), P(I - dir * 0.03, 7.1, 5.55, -1), P(I - dir * 0.03, 7.1, 6.1, -1), P(I - dir * 0.03, -7.1, 6.1, -1)], { tint: 0x3c5a66, kind: 'sectional', seed: 0.5 });
    // L'encadrement, à bandes ; un butoir de béton de chaque côté.
    for (const s of [1, -1]) {
      for (let k = 0; k < 10; k++) d.box(x - 0.35, y + s * 7.2 - (s > 0 ? 0 : 0.3), 0.63 * k, x + 0.35, y + s * 7.2 + (s > 0 ? 0.3 : 0), 0.63 * (k + 1), paint(k % 2 ? 0xa8822a : 0x1c1d1f, 0.6), '');
      // Les projecteurs du pignon, une porte de service, un extincteur sous auvent.
      const v = y + s * 9.6;
      d.box(X - 0.02, v - 0.55, 0, X + dir * 0.12, v + 0.55, 2.2, frameC, 'z');
      d.box(X + dir * 0.1 - 0.03, v - 0.46, 0, X + dir * 0.1 + 0.05, v + 0.46, 2.1, paint(0x39606a, 0.5, 0.1), 'z');
      d.box(X + dir * 0.5 - 0.22, v - 0.25, 3.0, X + dir * 0.5 + 0.22, v + 0.25, 3.1, dark, '');
      d.box(X + dir * 0.5 - 0.16, v - 0.2, 2.95, X + dir * 0.5 + 0.16, v + 0.2, 3.0, paint(0xffe6c0, 0.5, 0, 1), '');
      d.bar([X, v, 3.05], [X + dir * 0.5, v, 3.05], 0.07, dark);
      const sign = [[X + dir * 0.04, v - 0.75, 3.6], [X + dir * 0.04, v + 0.75, 3.6], [X + dir * 0.04, v + 0.75, 4.35], [X + dir * 0.04, v - 0.75, 4.35]];
      d.face(dir > 0 ? sign : [...sign].reverse(), paint(s > 0 ? 0xb9942a : 0x2c5a7a, 0.6));
      d.frame([X + dir * 0.06, v, 3.82], dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      d.fine = true;
      d.text(s > 0 ? '6 M' : '10 KM/H', 0, -0.01, 0, 0.3, paint(s > 0 ? 0x16181a : 0xe0dccf, 0.6), { align: 'center' });
      d.fine = false;
      d.world();
    }
    d.frame([X + dir * 0.06, y, 6.95], dir > 0 ? Math.PI / 2 : -Math.PI / 2);
    d.text('HANGAR 7', 0, -0.02, 0, 0.8, paint(0xcfc9ba, 0.75), { align: 'center' });
    d.world();
    // Un évent grillagé au pignon.
    for (let k = 0; k < 7; k++) d.box(X - 0.02, y - 1.1, 8.95 + 0.14 * k, X + dir * 0.1, y + 1.1, 9.02 + 0.14 * k, dark, '');
  }
  for (let x = x0 + 0.5; x <= x1; x += 10.5) {
    for (const s of [1, -1]) {
      d.box(x - 0.34, y + s * (half - 0.5) - 0.34, 0, x + 0.34, y + s * (half - 0.5) + 0.34, 0.5, paint(0x8a8880, 0.9), 'z');
      d.box(x - 0.2, y + s * (half - 0.55) - 0.2, 0, x + 0.2, y + s * (half - 0.55) + 0.2, height, steel, 'zZ');
      d.bar([x, y + s * (half - 0.4), height - 0.2], [x, y, height + rise - 0.3], 0.35, steel);
    }
    d.bar([x, y - half + 0.4, height - 0.4], [x, y + half - 0.4, height - 0.4], 0.2, steel);
    for (const t of [-0.5, 0.5]) d.bar([x, y + t * half, height - 0.4], [x, y + t * half * 0.5, height + rise * 0.62], 0.14, steel);
  }
}
