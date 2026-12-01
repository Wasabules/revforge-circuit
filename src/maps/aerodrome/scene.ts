// Le décor de l'Aérodrome de Basse-Lande : un ciel gris clair, une lumière douce, la lande à perte de vue.
import type { V3 } from '../../cars/kit/vec.ts';
import type { MapSceneOptions } from '../types.ts';
import { areaDistance, areasGlsl, textGlsl } from '../kit/areas.ts';
import { strokes } from '../kit/glyphs.ts';
import { Rng, fbm, hash2, smooth } from '../kit/num.ts';
import { BaseScene, breathe } from '../scene/base.ts';
import { controlTower, flag, hangar, house, lightPlane, tent, truck, type HouseStyle } from '../scene/buildings.ts';
import { Decor, paint } from '../scene/decor.ts';
import { CELL } from '../scene/foliage.ts';
import { GrassLayer } from '../scene/grass.ts';
import { groundMaterial, lookIndex } from '../scene/groundMaterial.ts';
import { farLand, terrainTiles } from '../scene/groundMesh.ts';
import { PlantLayer } from '../scene/plants.ts';
import { propLayer } from '../scene/props.ts';
import { FenceLayer, SIGN, board } from '../scene/roadside.ts';
import { bakeShade, type ShadeBlock } from '../scene/shade.ts';
import { Sky } from '../scene/sky.ts';
import { AREAS, BUILDINGS, DRAG, FIELD, PAVED, SKIDPAD, type AerodromeMap } from './map.ts';

const BRICK: HouseStyle = { walls: [0x9a6a52, 0xa5755c, 0xb9b2a4], roofs: [0x5d5f61, 0x6b4d42], shutters: [0x4f5a5f, 0x3c4a42] };

export async function aerodromeScene(map: AerodromeMap, options: MapSceneOptions): Promise<BaseScene> {
  const q = options.quality;
  const sky = new Sky({
    azimuth: 222, elevation: 44, sun: 0xfff6e8, sunPower: 1.55, glow: 0xfff3e0, glowPower: 0.3,
    zenith: 0xa9b7c4, mid: 0xc3ccd3, horizon: 0xdfe2e2, bounce: 0x7b7a6c,
    clouds: { cover: 0.36, soft: 0.34, light: 0xf2f4f5, dark: 0xb4bcc4, scale: 0.85, alpha: 0.9, high: 0.2 },
    ambient: 1.2, fog: { color: 0xd3d8da, density: 0.00062 }, exposure: 0.98, disc: 0, shadow: { size: 110, map: q === 'low' ? 1024 : q === 'high' ? 4096 : 2048, radius: 5 }, cloudSpeed: 0.006,
  }, q !== 'low');
  const scene = new BaseScene(sky, options);
  const ground = map.groundModel;
  const at = (x: number, y: number): V3 => [x, y, ground.height(x, y)];

  const d = new Decor(260);
  const blocks: ShadeBlock[] = [];
  let number = 1;
  BUILDINGS.forEach((b, i) => {
    const p = at(b.x, b.y);
    if (b.kind !== 'plane') blocks.push({ x: b.x, y: b.y, heading: b.heading, l: b.l, w: b.w, h: b.h * 0.8 });
    if (b.kind === 'hangar') hangar(d, p, b.heading, { l: b.l, w: b.w, h: b.h, color: [0x7f8b84, 0x8a8f8c, 0x77838a, 0x9a8f7c, 0x8d8c80][i % 5], roof: [0x8e9794, 0x969a98, 0x878f93, 0x9c968a, 0x949389][i % 5], open: 0.55, number: String(number++) });
    else if (b.kind === 'tower') controlTower(d, p, b.heading, { l: b.l, w: b.w, h: b.h, accent: 0xb5392c });
    else if (b.kind === 'block') house(d, p, b.heading + Math.PI / 2, { l: b.w, w: b.l, h: b.h, style: BRICK, seed: 4 });
    else if (b.kind === 'container') {
      d.frame(p, b.heading);
      const c = paint([0x8f3b2e, 0x2f5a7a, 0x46604a][i % 3], 0.65, 0.2);
      d.box(-b.l / 2, -b.w / 2, 0.1, b.l / 2, b.w / 2, b.h, c, '');
      d.fine = true;
      for (let x = -b.l / 2 + 0.3; x < b.l / 2; x += 0.3) for (const s of [-1, 1]) {
        const y = s * (b.w / 2 + 0.01);
        const f = [[x, y, 0.2], [x + 0.14, y, 0.2], [x + 0.14, y, b.h - 0.1], [x, y, b.h - 0.1]];
        d.face(s < 0 ? f : [...f].reverse(), paint([0x7a3126, 0x284e6b, 0x3b5240][i % 3], 0.7, 0.2));
      }
      d.fine = false;
      d.world();
    } else if (b.kind === 'plane') lightPlane(d, p, b.heading, 0xe9e8e3, [0xb5392c, 0x2f5a86, 0x2f6a4c][i % 3]);
  });
  // La manche à air, les mâts, les véhicules.
  {
    d.frame(at(120, 120), 0.5);
    const n = 8;
    d.bar([0, 0, -0.5], [0, 0, 7], 0.14, paint(0xe4e4e0, 0.5, 0.2), 6);
    for (let k = 0; k < 5; k++) {
      const r0 = 0.5 - 0.07 * k, r1 = 0.43 - 0.07 * k, x0 = 0.2 + 0.75 * k, x1 = x0 + 0.75, z0 = 6.7 - 0.06 * k * k, z1 = 6.7 - 0.06 * (k + 1) ** 2;
      for (let i = 0; i < n; i++) {
        const t0 = (2 * Math.PI * i) / n, t1 = (2 * Math.PI * (i + 1)) / n;
        d.face([[x0, r0 * Math.cos(t0), z0 + r0 * Math.sin(t0)], [x0, r0 * Math.cos(t1), z0 + r0 * Math.sin(t1)], [x1, r1 * Math.cos(t1), z1 + r1 * Math.sin(t1)], [x1, r1 * Math.cos(t0), z1 + r1 * Math.sin(t0)]], paint(k % 2 ? 0xe8e6de : 0xc8452f, 0.85), { double: true });
      }
    }
    d.world();
    flag(d, at(452, 352), 2.2, 9, [0x22406b, 0xeceae2, 0xa8332b]);
    for (let k = 0; k < 7; k++) tent(d, at(-34 + k * 7.5, 176), 0, 6, [0xefece3, 0xb5392c, 0xefece3, 0x2f5a86][k % 4]);
    for (let k = 0; k < 5; k++) truck(d, at(-44 + 2 * k, 196 + k * 7), 0.03 * k, [0xe9e7e0, 0x3a3d40, 0x2f5a86, 0xb5392c, 0xd9b24a][k], [0x2b2f34, 0xe9e7e0, 0xd8d6cf][k % 3]);
    truck(d, at(392, 336), 0.2, 0xc0392b, 0xd8d6cf);
    truck(d, at(508, 214), 1.6, 0xe9e7e0, 0x3a4a5a);
  }
  // Le départ arrêté : l'arbre de feux, les panneaux, les bottes de protection du poste.
  {
    const p = at(DRAG.x + 6, -9);
    d.frame(p, 0);
    d.box(-0.25, -0.35, 0, 0.25, 0.35, 0.25, paint(0x3c4043, 0.7), 'z');
    d.box(-0.07, -0.07, 0.25, 0.07, 0.07, 2.4, paint(0x2a2c2e, 0.6), '');
    const lamp = [0xf2efe0, 0xf2efe0, 0xe0a030, 0xe0a030, 0xe0a030, 0x2f9a4c, 0xc8352a];
    lamp.forEach((c, k) => {
      for (const y of [-0.22, 0.22]) d.box(-0.1, y - 0.1, 2.2 - 0.25 * k, 0.02, y + 0.1, 2.4 - 0.25 * k, paint(c, 0.35, 0, 0.05), '');
    });
    d.world();
    for (const k of [100, 200, 300, 400]) {
      const s = at(DRAG.x + k, -27);
      board(d, s, 0, { w: 2.4, h: 1.3, z: 0.6, face: SIGN.white, draw: (b) => b.text(`${k} M`, 0, -0.01, 1, 0.55, SIGN.black, { align: 'center' }) });
    }
    const f = at(DRAG.x + 400, 0);
    d.frame(f, 0);
    for (const y of [-21, 3]) d.bar([0, y, -0.4], [0, y, 5.4], 0.22, paint(0xc6c9cb, 0.5, 0.2));
    d.box(-0.12, -21, 4.4, 0.12, 3, 5.4, paint(0x22406b, 0.6), '');
    const c = d.toWorld([-0.14, -9, 4.66]);
    d.frame(c, -Math.PI / 2);
    d.text('400 M DÉPART ARRÊTÉ'.replace('Ê', 'E'), 0, -0.01, 0, 0.5, paint(0xefe9d8, 0.5), { align: 'center' });
    d.world();
  }
  // Les panneaux des aires.
  for (const [x, y, h, t, u] of [[-628, 250, Math.PI / 2, 'PLATEAU', 'R 30 M'], [-236, 226, Math.PI / 2, 'GLISSE', 'ARROSÉE'], [462, 25, 0, 'SLALOM', '18 M'], [396, -26, 0, 'SLALOM', '30 M']] as const) {
    board(d, at(x, y), h, { w: 2.2, h: 1.3, z: 0.7, face: SIGN.yellow, draw: (b) => {
      b.text(t, 0, -0.01, 1.45, 0.34, SIGN.black, { align: 'center' });
      b.text(u, 0, -0.01, 0.88, 0.34, SIGN.black, { align: 'center' });
    } });
  }
  // Les feux de bord de piste, les balises de seuil.
  d.fine = true;
  for (let x = -1080; x <= 1080; x += 60) for (const y of [-24, 24]) {
    d.frame(at(x, y));
    d.cylinder(0, 0, 0, 0.16, 0.07, 0.07, 6, paint(0xc9b23a, 0.6));
    d.cylinder(0, 0, 0.16, 0.34, 0.09, 0.05, 6, paint(0xdfe6ea, 0.1));
  }
  d.fine = false;
  d.world();
  const fence = new FenceLayer();
  const wall = map.walls[map.walls.length - 1];
  const loop: V3[] = [...wall.points, wall.points[0]];
  fence.add(loop, 0, 2.1);
  fence.posts(d, loop, 0, 2.2, 6);
  scene.add({ object: fence.finish().object, dispose: () => fence.dispose() });
  scene.add(d.build({ far: 1700, near: q === 'low' ? 110 : 230, shadows: q !== 'low' }));

  await breathe();

  // ── Le sol ──
  const G = lookIndex('grass'), M = lookIndex('meadow'), D = lookIndex('dirt'), H = lookIndex('rock');
  const paved = (x: number, y: number): number => Math.min(...AREAS.map((a) => areaDistance(a, x, y)));
  const cover = (x: number, y: number, _z: number, _s: number, out: Float32Array): void => {
    out.fill(0);
    const c = paved(x, y);
    const mown = smooth(26, 8, c) * (Math.abs(x) < 1190 ? 1 : 0);
    const n = fbm(x / 90, y / 90, 3, 311), w = fbm(x / 210 + 2, y / 210, 3, 302);
    const heather = (1 - mown) * smooth(0.02, 0.3, n + 0.4 * w) * 0.9;
    const sand = (1 - mown) * smooth(0.36, 0.5, -n) * 0.8;
    const dry = smooth(-0.25, 0.3, fbm(x / 60, y / 60, 2, 312));
    out[H] = heather;
    out[D] = sand * (1 - heather);
    const rest = (1 - heather) * (1 - out[D]);
    out[M] = rest * (0.35 + 0.65 * dry) * (1 - 0.5 * mown);
    out[G] = rest - out[M];
  };
  const shade = bakeShade(FIELD, 3, map.plants, sky.direction, blocks);
  const look = (k: number): number => lookIndex(AREAS[k].look);
  const areaLines = AREAS.map((a, k) => `
  {
    float D = area${k}(gp);
    float A = clamp(0.5 - D / max(fwidth(D), 1e-3), 0.0, 1.0);
    for (int i = 0; i < 8; i++) wMat[i] = mix(wMat[i], i == ${look(k)} ? 1.0 : 0.0, A);
    ${k === 0 ? 'e = min(e, D); s = gp.x; d = gp.y; line = 1e3;' : 'e = min(e, D);'}
    ${a.wet ? 'wet = max(wet, A * (0.55 + 0.45 * smoothstep(0.4, 0.62, n2.g)));' : ''}
  }`).join('\n');
  const tint = (hex: number): string => {
    const c = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((v) => ((v / 255) ** 2.2).toFixed(3));
    return `vec3(${c.join(', ')})`;
  };
  const material = groundMaterial({
    ambient: sky.ambient,
    palette: {
      asphalt: [0x565759, 0x6f6f70, 0.86], concrete: [0x73716b, 0x8a8780, 0.74], gravel: [0xb09a74, 0xcbb78e, 0.95], dirt: [0xa3906c, 0xbba984, 0.97],
      grass: [0x66703f, 0x7f8550, 0.97], meadow: [0x86814f, 0xa39a68, 0.97], rock: [0x6c5f52, 0x82705f, 0.97], kerb: [0x8a8a86, 0x8a8a86, 0.7],
    },
    wear: 0.8, damp: 0.16, shade, shadeBox: FIELD,
    glsl: `${areasGlsl(AREAS)}
${textGlsl('text09', strokes('09', 12, 2.2), { x: -1038, y: 0, heading: 0, weight: 1.1 })}
${textGlsl('text27', strokes('27', 12, 2.2), { x: 1038, y: 0, heading: Math.PI, weight: 1.1 }).replace(/float seg[^\n]*\n/, '')}
float pad(vec2 p, vec2 c) { return length(p - c); }`,
    areas: `${areaLines}
  {
    // Les joints des dalles, aux endroits mêmes où la physique change de dalle ; l'huile et la rouille sur le tarmac.
    vec2 sl = gp.x > 0.0 ? vec2(gp.x - 860.0, gp.y + 22.5) : vec2(gp.x + 1100.0, gp.y + 22.5);
    float joint = 0.0;
    if (abs(gp.y) < 22.5 && abs(gp.x) > 860.0 && abs(gp.x) < 1100.0) joint = max(bar(fract(sl.x / 7.5 + 0.5) * 7.5 - 3.75, 0.02), bar(fract(sl.y / 7.5 + 0.5) * 7.5 - 3.75, 0.02));
    vec2 ap = gp - vec2(-80.0, 165.0);
    if (ap.x > 0.0 && ap.x < 555.0 && ap.y > 0.0 && ap.y < 175.0) {
      joint = max(bar(fract(ap.x / 5.0 + 0.5) * 5.0 - 2.5, 0.018), bar(fract(ap.y / 5.0 + 0.5) * 5.0 - 2.5, 0.018));
      vec2 cell = floor(ap / 5.0);
      float tone = fract(sin(dot(cell, vec2(12.99, 78.23))) * 43758.5);
      rubber += 0.2 * tone;
      rubber += 0.5 * smoothstep(0.68, 0.8, n1.g) * smoothstep(0.5, 0.7, n2.r);
    }
    rubber += 0.9 * joint;
  }
  {
    // La gomme : aux touchers, au départ arrêté, sur le plateau, dans l'aire de glisse.
    float fineN = texture2D(uNoise, vec2(gp.x / 23.0, gp.y / 2.1)).a;
    float touch = smoothstep(1000.0, 860.0, abs(gp.x)) * smoothstep(620.0, 740.0, abs(gp.x)) * exp(-pow(gp.y / 5.5, 2.0));
    rubber += 0.8 * touch * smoothstep(0.3, 0.75, fineN);
    for (int k = 0; k < 2; k++) {
      float ly = k == 0 ? ${DRAG.lanes[0].toFixed(1)} : ${DRAG.lanes[1].toFixed(1)};
      float along = smoothstep(${(DRAG.x - 8).toFixed(1)}, ${(DRAG.x - 2).toFixed(1)}, gp.x) * (1.0 - smoothstep(${(DRAG.x + 14).toFixed(1)}, ${(DRAG.x + 95).toFixed(1)}, gp.x));
      rubber += along * (exp(-pow((gp.y - ly - 0.78) / 0.19, 2.0)) + exp(-pow((gp.y - ly + 0.78) / 0.19, 2.0)));
    }
    float rr = length(gp - vec2(${SKIDPAD.x.toFixed(1)}, ${SKIDPAD.y.toFixed(1)}));
    float ang = atan(gp.y - ${SKIDPAD.y.toFixed(1)}, gp.x - ${SKIDPAD.x.toFixed(1)});
    rubber += 0.7 * exp(-pow((rr - 30.6) / 1.5, 2.0)) * smoothstep(0.3, 0.7, texture2D(uNoise, vec2(ang * 3.0, rr / 2.3)).a);
    for (int k = 0; k < 2; k++) {
      vec2 c = vec2(k == 0 ? -298.0 : -202.0, 310.0);
      float r2 = length(gp - c), a2 = atan(gp.y - c.y, gp.x - c.x);
      rubber += 0.75 * exp(-pow((r2 - 11.0) / 4.5, 2.0)) * smoothstep(0.42, 0.7, texture2D(uNoise, vec2(a2 * 2.2, r2 / 3.1)).a);
    }
  }`,
    paint: `
float paint(float s, float d, float e) {
  vec2 g = vGround.xy;
  vec2 a = abs(g);
  float p = 0.0;
  if (a.y < 22.5 && a.x < 1100.0) {
    p = bar(a.y - 21.2, 0.45);
    p = max(p, bar(g.y, 0.23) * dash((g.x + 15.0) / 50.0, 0.6) * step(a.x, 985.0));
    p = max(p, inside(a.x, 1052.0, 1082.0) * inside(a.y, 2.7, 20.7) * dash((a.y - 2.7) / 3.6, 0.5));
    p = max(p, inside(a.x, 690.0, 735.0) * inside(a.y, 6.5, 12.5));
    p = max(p, inside(a.x, 852.0, 874.0) * inside(a.y, 6.0, 12.6) * dash((a.y - 6.0) / 2.3, 0.7));
    p = max(p, max(text09(g), text27(g)));
    // Le 400 m : ses deux couloirs, une ligne tous les cent mètres, l'arrivée en damier.
    float x = g.x - ${DRAG.x.toFixed(1)};
    if (g.y < 0.6 && x > -30.0 && x < 430.0) {
      p *= step(0.0, g.y - 0.2) + step(g.y, -18.6);
      float lane = inside(g.y, -18.3, 0.2);
      p = max(p, inside(x, -24.0, 402.0) * max(bar(g.y + 9.0, 0.07), max(bar(g.y + 18.3, 0.07), bar(g.y - 0.2, 0.07))));
      p = max(p, lane * max(bar(x, 0.15), bar(x + 1.0, 0.06)));
      for (int k = 1; k < 4; k++) p = max(p, lane * bar(x - 100.0 * float(k), 0.12));
      p = max(p, lane * inside(x, 399.0, 401.4) * abs(dash(x / 1.6, 0.5) - dash(g.y / 1.6, 0.5)));
    }
  } else if (g.y > 22.5 && g.y < 157.0) {
    p = bar(g.y - 150.0, 0.14) * step(a.x, 1000.0);
    float c = min(min(abs(g.x + 1000.0), abs(g.x - 1000.0)), min(abs(g.x + 380.0), abs(g.x - 360.0)));
    p = max(p, bar(c, 0.14) * step(g.y, 150.0));
    // Les points d'arrêt.
    p = max(p, step(c, 8.0) * max(bar(g.y - 52.0, 0.15), bar(g.y - 53.0, 0.15) * dash(g.x / 1.8, 0.5)));
  } else if (g.y > 157.0) {
    float rr = pad(g, vec2(${SKIDPAD.x.toFixed(1)}, ${SKIDPAD.y.toFixed(1)}));
    if (rr < 70.0) {
      p = max(bar(rr - 30.0, 0.07), bar(rr - 60.0, 0.06));
      p = max(p, bar(rr - 26.0, 0.05) * dash(atan(g.y - ${SKIDPAD.y.toFixed(1)}, g.x - ${SKIDPAD.x.toFixed(1)}) * 9.5, 0.4));
      p = max(p, step(rr, 2.0) * max(bar(g.x - ${SKIDPAD.x.toFixed(1)}, 0.05), bar(g.y - ${SKIDPAD.y.toFixed(1)}, 0.05)));
    } else if (g.x > -364.0 && g.x < -136.0 && g.y > 236.0) {
      p = max(bar(pad(g, vec2(-298.0, 310.0)) - 22.0, 0.07), bar(pad(g, vec2(-202.0, 310.0)) - 22.0, 0.07));
    } else if (g.x > -90.0 && g.x < 490.0) {
      p = bar(g.y - 252.0, 0.16) * inside(g.x, -70.0, 470.0);
      p = max(p, bar(g.y - 318.0, 0.12) * inside(g.x, -20.0, 400.0) * dash(g.x / 4.0, 0.5));
      for (int k = 0; k < 3; k++) p = max(p, bar(g.x - 30.0 - 74.0 * float(k), 0.16) * inside(g.y, 252.0, 350.0));
    }
  }
  return p;
}
vec3 paintTone(float s, float d, float e) {
  vec2 g = vGround.xy;
  bool white = g.y < 22.5 || length(g - vec2(${SKIDPAD.x.toFixed(1)}, ${SKIDPAD.y.toFixed(1)})) < 70.0 || (g.x < -130.0 && g.y > 236.0);
  return white ? vec3(0.74, 0.74, 0.72) : ${tint(0xd0a338)};
}
`,
  });
  void PAVED;
  await breathe();
  scene.addGround(
    material,
    terrainTiles(ground, [], FIELD, { ground: cover, cell: 8, tile: 32 }, material.material),
    [],
    farLand(ground, FIELD, { height: (x, y) => { const r = Math.hypot(x, y - 100); return 3 + 12 * fbm(x / 800, y / 800, 3, 91) + smooth(1800, 5200, r) * 70 * (0.4 + 0.7 * fbm(x / 1900 + 4, y / 1900, 3, 17)); }, ground: (x, y, z, sl, out) => {
      cover(x, y, z, sl, out);
      const wood = smooth(0.0, 0.16, fbm(x / 420 + 2, y / 420, 3, 302) + 0.16 * smooth(1800, 4500, Math.hypot(x, y)));
      for (let i = 0; i < 8; i++) out[i] *= 1 - wood;
      out[G] += wood;
    }, ao: (x, y) => 1 - 0.45 * smooth(0.0, 0.16, fbm(x / 420 + 2, y / 420, 3, 302) + 0.16 * smooth(1800, 4500, Math.hypot(x, y))), radius: 7500, rings: 34, around: 240 }, material.terrain),
  );

  await breathe();
  const leaf = new PlantLayer(map.plants, { near: q === 'low' ? 20 : q === 'high' ? 60 : 36, middle: q === 'low' ? 60 : q === 'high' ? 160 : 100, far: 2000, sun: sky.direction, sunColor: 0xffffff, translucency: 0.5, shadows: q !== 'low', ambient: sky.ambient, tints: { bush: 0xe9e0a8 } });
  scene.add(leaf);
  if (q !== 'low') {
    scene.add(new GrassLayer(ground, {
      radius: q === 'high' ? 60 : 44, chunk: 8, perChunk: q === 'high' ? 220 : 140, tint: 0xdedbb8, uniforms: leaf.uniforms,
      kinds: [
        { cell: CELL.grass, width: 0.5, height: 0.28 },
        { cell: CELL.tall, width: 0.6, height: 0.62 },
        { cell: CELL.heather, width: 0.75, height: 0.42 },
        { cell: CELL.dead, width: 0.5, height: 0.4 },
      ],
      pick: (x, y, _s, r) => {
        const c = paved(x, y);
        if (c < 1) return null;
        if (c < 14) return r < 0.5 ? { kind: 0, scale: 0.4 + 0.5 * r } : null;
        const n = fbm(x / 90, y / 90, 3, 311) + 0.4 * fbm(x / 210 + 2, y / 210, 3, 302);
        if (n > 0.12) return r < 0.75 ? { kind: 2, scale: 0.6 + 0.5 * hash2(Math.floor(x * 5), Math.floor(y * 5), 1) } : { kind: 3, scale: 0.8 };
        return r < 0.4 ? { kind: 1, scale: 0.5 + 0.6 * r } : r < 0.75 ? { kind: 0, scale: 0.6 + 0.4 * r } : { kind: 3, scale: 0.8 };
      },
    }));
  }
  const props = propLayer(map.props);
  scene.add(props);
  scene.setProps(props.set);
  void Rng;
  return scene;
}
