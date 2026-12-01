// L'herbe, sans WebGL : chaque touffe a sa place et sa distance de naissance, rien ne naît visible, la couverture ne fait pas de marche, le semis suit une
// voiture à 70 m/s sans à-coup, un saut de caméra trouve tout en place, et la teinte du sol se déroule sous l'œil.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mapEntry } from '../src/maps/index.ts';
import type { GroundSample } from '../src/maps/types.ts';
import { CELL } from '../src/maps/scene/foliage.ts';
import {
  BORN_FROM, GRASS_KINDS, GROWN_AT, GrassLayer, GrassPlan, LEVELS, birthOf, chunkDistance, grassGrowth, grassLevels, grassSpread, sowChunk, type GrassOptions, type InView,
} from '../src/maps/scene/grass.ts';
import { GRASS_SLOT, LAWN, grassAtlas } from '../src/maps/scene/grassAtlas.ts';
import { BLOCK, TintWindow, type Patch } from '../src/maps/scene/groundTint.ts';

const sizes = [{ radius: 46, chunk: 8 }, { radius: 34, chunk: 6 }, { radius: 62, chunk: 8 }, { radius: 27, chunk: 6 }];
const uniforms = { uTime: { value: 0 }, uWind: { value: 1 }, uSunDir: { value: new THREE.Vector3(0, 0, 1) }, uSunTone: { value: new THREE.Color(1, 1, 1) }, uSkyUp: { value: new THREE.Color() }, uSkyDown: { value: new THREE.Color() }, uSkyRim: { value: new THREE.Color() } };
const options = (o: Partial<GrassOptions> = {}): GrassOptions => ({ radius: 46, chunk: 8, perChunk: 150, kinds: GRASS_KINDS, tint: 0xd8e2b6, uniforms, pick: (_x, _y, _s, r) => ({ kind: r < 0.3 ? 1 : 0, scale: 0.5 + 0.5 * r }), ...o });
/** Un sol tout en herbe, en pente douce. */
const meadow = { sample: (x: number, y: number, out: GroundSample): GroundSample => {
  out.height = 0.05 * x;
  out.normal[0] = -0.05;
  out.normal[1] = 0;
  out.normal[2] = Math.sqrt(1 - 0.0025);
  out.surface = x > -1e9 && Math.abs(y) < 4 ? 'asphalt' : 'grass';
  return out;
} };
const slot = (c: number): number => grassAtlas().slot(c);
const STRIDE = 8;
const sowOne = (k: number, i: number, j: number, o = options()): Float32Array => {
  const out = new Float32Array(STRIDE * o.perChunk);
  sowChunk(meadow, o, slot, grassLevels(o)[k], k, i, j, out, 0, { z0: 0, z1: 0 });
  return out;
};

describe('une touffe', () => {
  it('a toujours la même place, la même taille et la même naissance, quoi qu’on ait semé entre-temps', () => {
    const a = sowOne(0, 12, -7), b = sowOne(1, 3, 4);
    for (let k = 0; k < 40; k++) sowOne(k % LEVELS, k - 20, 3 * k);
    expect(sowOne(0, 12, -7)).toEqual(a);
    expect(sowOne(1, 3, 4)).toEqual(b);
    // Deux cases voisines, et deux semis, ne se répètent pas.
    expect(sowOne(0, 13, -7)).not.toEqual(a);
    expect(a[0] - 96).not.toBeCloseTo(sowOne(0, 13, -7)[0] - 104, 2);
  });
  it('ne pousse que sur l’herbe, dans sa case, à la hauteur du sol', () => {
    const o = options();
    grassLevels(o).forEach((l, k) => {
      let n = 0;
      for (const [i, j] of [[0, 0], [-3, 5], [7, -1], [2, 0]]) {
        const a = sowOne(k, i, j);
        for (let q = 0; q < o.perChunk; q++) {
          const at = STRIDE * q;
          if (a[at + 3] === 0) continue;
          n++;
          expect(a[at]).toBeGreaterThanOrEqual(i * l.chunk - 1e-3);
          expect(a[at]).toBeLessThanOrEqual((i + 1) * l.chunk + 1e-3);
          expect(a[at + 1]).toBeGreaterThanOrEqual(j * l.chunk - 1e-3);
          expect(Math.abs(a[at + 1])).toBeGreaterThanOrEqual(4);
          expect(a[at + 2]).toBeCloseTo(0.05 * a[at], 3);
        }
      }
      expect(n).toBeGreaterThan(200);
    });
  });
  it('se répartit sans trou ni paquet, à toute densité', () => {
    const o = options(), l = grassLevels(o)[0];
    // Les plus lointaines d'abord : le quart de plus longue portée doit, lui aussi, couvrir toute la case.
    const a = sowOne(0, 4, 9, options({ pick: () => ({ kind: 0, scale: 1 }) }));
    for (const share of [1, 0.25]) {
      const n = Math.floor(o.perChunk * share), cells = 4, count = new Int32Array(cells * cells);
      for (let q = 0; q < n; q++) count[Math.min(cells - 1, Math.floor(((a[8 * q] - 4 * l.chunk) / l.chunk) * cells)) * cells + Math.min(cells - 1, Math.floor(((a[8 * q + 1] - 9 * l.chunk) / l.chunk) * cells))]++;
      const mean = n / count.length;
      for (const c of count) {
        expect(c).toBeGreaterThan(0.3 * mean);
        expect(c).toBeLessThan(2 * mean);
      }
    }
  });
});

describe('la naissance', () => {
  it('se fait à taille nulle, sans pente, et finit bien avant l’œil', () => {
    for (const [born, height] of [[12, 0.1], [40, 0.3], [130, 0.6]]) {
      expect(grassGrowth(born, born)).toBe(0);
      expect(grassGrowth(born * 1.2, born)).toBe(0);
      // Un mètre après sa naissance, il n'a pas un millimètre par mètre de distance : moins d'un pixel et demi.
      expect((height * grassGrowth(born - 1, born)) / (born - 1)).toBeLessThan(0.001);
      expect(grassGrowth(GROWN_AT * born, born)).toBe(1);
      let last = 0;
      for (let d = born; d > 0.3 * born; d -= born / 200) {
        const g = grassGrowth(d, born);
        expect(g).toBeGreaterThanOrEqual(last);
        expect(g - last).toBeLessThan(0.02);
        last = g;
      }
    }
  });
  it('n’a pas de front : dans aucune bande de distance ne naît plus d’une petite part des touffes', () => {
    for (const o of sizes) {
      const n = 150, births: number[] = [];
      for (const l of grassLevels(o)) for (let k = 0; k < n; k++) births.push(birthOf(l.reach, k, n, 0.1 + 0.6 * ((k * 0.618) % 1)));
      births.sort((a, b) => a - b);
      for (const d of births) {
        const inside = births.filter((b) => b >= d && b < 1.08 * d).length / births.length;
        expect(inside).toBeLessThan(0.14);
      }
      // Et elle porte à plus de deux fois le rayon de référence.
      expect(births[births.length - 1]).toBeGreaterThan(2.4 * o.radius);
    }
  });
  it('ne dépasse jamais la portée de son semis', () => {
    for (const reach of [20, 69, 138]) for (let k = 0; k < 150; k++) for (const h of [0.02, 0.1, 0.4, 2]) {
      const b = birthOf(reach, k, 150, h);
      expect(b).toBeLessThanOrEqual(reach);
      expect(b).toBeGreaterThan(0.4 * BORN_FROM * reach);
    }
  });
});

describe('la couverture', () => {
  it('change continûment avec la distance, et vaut quelque chose jusqu’à cent mètres', () => {
    for (const o of sizes) {
      const n = 150, eye = 1.9;
      // Ce que cachent du sol, vues au ras, les touffes de 0,25 m sur 0,45 m : combien de fois chaque point est couvert.
      const cover = (r: number): number => {
        let sum = 0;
        for (const l of grassLevels(o)) for (let k = 0; k < n; k++) {
          const g = grassGrowth(r, birthOf(l.reach, k, n, 0.25));
          sum += (1 / (l.chunk * l.chunk)) * 0.45 * g * grassSpread(r) * ((0.25 * g * r) / eye);
        }
        return sum;
      };
      let last = cover(4);
      for (let r = 4; r < 2 * o.radius; r *= 1.03) {
        const c = cover(r);
        expect(Math.abs(c - last)).toBeLessThan(0.12);
        last = c;
      }
      expect(cover(0.5 * o.radius)).toBeGreaterThan(0.35);
      expect(cover(1.4 * o.radius)).toBeGreaterThan(0.1);
      expect(cover(3.2 * o.radius)).toBe(0);
    }
  });
});

/** Un œil qui avance, et ce qu'il voit : un coin de ±45°, les sphères qui y touchent. */
const wedge = (x: number, y: number, heading: number, half: number): InView => (cx, cy, _z, r) => {
  const dx = cx - x, dy = cy - y, d = Math.hypot(dx, dy);
  if (d < r) return true;
  let a = Math.atan2(dy, dx) - heading;
  a = Math.atan2(Math.sin(a), Math.cos(a));
  return Math.abs(a) < half + Math.asin(Math.min(1, r / d));
};
interface Run {
  plan: GrassPlan;
  step: (x: number, y: number, heading: number) => void;
  /** De combien chaque case semée en vue était déjà à portée (m). */
  late: number[];
}
/** `cost` : ce que coûte une case (ms simulées). */
function runner(o: { radius: number; chunk: number }, cost = 0.6): Run {
  let now = 0;
  const run: Run = { late: [], plan: null!, step: () => undefined };
  let eye = [0, 0], seen: InView = () => false;
  const plan: GrassPlan = new GrassPlan(o, (k, i, j, row) => {
    now += cost;
    const l = plan.levels[k];
    plan.count[row] = 1;
    plan.middle.set([(i + 0.5) * l.chunk, (j + 0.5) * l.chunk, 0, 0.71 * l.chunk + 1], 4 * row);
    // Ce qui se sème hors du champ ne se voit pas naître.
    if (seen((i + 0.5) * l.chunk, (j + 0.5) * l.chunk, 0, 0.71 * l.chunk)) run.late.push(l.reach - chunkDistance(i, j, l.chunk, eye[0], eye[1]));
  }, () => 0, () => now);
  run.plan = plan;
  run.step = (x, y, heading) => {
    eye = [x, y];
    seen = wedge(x, y, heading, 0.79);
    run.late.length = 0;
    plan.step(x, y, 1.9, wedge(x, y, heading, 0.79), wedge(x, y, heading, 1.1));
  };
  return run;
}
/** Les cases à portée et en vue qui manquent. */
const holes = (p: GrassPlan, x: number, y: number, seen: InView): number => {
  let n = 0;
  p.levels.forEach((l, k) => {
    for (let j = Math.floor((y - l.reach) / l.chunk); j <= Math.floor((y + l.reach) / l.chunk); j++) for (let i = Math.floor((x - l.reach) / l.chunk); i <= Math.floor((x + l.reach) / l.chunk); i++) {
      if (chunkDistance(i, j, l.chunk, x, y) < l.reach && seen((i + 0.5) * l.chunk, (j + 0.5) * l.chunk, 0, 0.71 * l.chunk) && !p.has(k, i, j)) n++;
    }
  });
  return n;
};

describe('le semis', () => {
  it('tient à 70 m/s, en ligne et en virage : rien ne manque devant l’œil, rien ne naît à portée, l’effort s’étale', () => {
    for (const o of sizes.slice(0, 3)) {
      const r = runner(o);
      let x = 3, y = -5, h = 0.3;
      for (let f = 0; f < 60; f++) r.step(x, y, h);
      let most = 0, total = 0;
      for (let f = 0; f < 900; f++) {
        // Tout droit, puis un long virage à 1 g.
        if (f > 400) h += 9.81 / 70 / 60;
        x += (Math.cos(h) * 70) / 60;
        y += (Math.sin(h) * 70) / 60;
        r.step(x, y, h);
        expect(holes(r.plan, x, y, wedge(x, y, h, 0.79))).toBe(0);
        // En ligne, une case se sème avant que sa touffe la plus proche ne puisse lever ; en virage, au plus tard quand elle entre dans le champ.
        if (f <= 400) for (const d of r.late) expect(d).toBeLessThan(0);
        most = Math.max(most, r.plan.sown);
        total += r.plan.sown;
      }
      expect(most).toBeLessThanOrEqual(12);
      expect(total / 900).toBeLessThan(6);
    }
  });
  it('trouve le proche en place après un saut de caméra, le lointain trois images plus tard, sans jamais arrêter l’image', () => {
    const r = runner(sizes[0]);
    for (let f = 0; f < 60; f++) r.step(f, 0, 0);
    expect(r.plan.sown).toBeLessThan(5);
    const near = (x: number, y: number, h: number): InView => { const w = wedge(x, y, h, 0.79); return (cx, cy, z, q) => Math.hypot(cx - x, cy - y) < 22 && w(cx, cy, z, q); };
    r.step(900, 400, 2.2);
    expect(holes(r.plan, 900, 400, near(900, 400, 2.2))).toBe(0);
    expect(r.plan.sown).toBeLessThan(36);
    for (let f = 0; f < 3; f++) r.step(900, 400, 2.2);
    expect(holes(r.plan, 900, 400, wedge(900, 400, 2.2, 0.79))).toBe(0);
    // Le regard qui tourne trouve aussi ce qu'il découvre.
    for (let f = 1; f < 40; f++) {
      const h = 2.2 + 0.05 * f;
      r.step(900, 400, h);
      expect(holes(r.plan, 900, 400, wedge(900, 400, h, 0.79))).toBe(0);
      expect(r.plan.sown).toBeLessThan(12);
    }
    for (let f = 0; f < 60; f++) r.step(900, 400, 4.2);
    expect(r.plan.waiting).toBe(0);
    expect(holes(r.plan, 900, 400, () => true)).toBe(0);
  });
  it('dessine les cases en vue, de la plus proche à la plus lointaine, sans en répéter', () => {
    const r = runner(sizes[0]);
    for (let f = 0; f < 200; f++) r.step(0.4 * f, 12, 0.1);
    const n = r.plan.shown, rows = Array.from(r.plan.visible.subarray(0, n));
    expect(n).toBeGreaterThan(40);
    expect(new Set(rows).size).toBe(n);
    const d = rows.map((row) => Math.hypot(r.plan.middle[4 * row] - 0.4 * 199, r.plan.middle[4 * row + 1] - 12));
    for (let k = 1; k < n; k++) expect(d[k]).toBeGreaterThanOrEqual(d[k - 1] - 0.5);
  });
  it('a une place pour chaque case qu’il garde, où que soit l’œil', () => {
    for (const o of sizes) for (const l of grassLevels(o)) for (let q = 0; q < 200; q++) {
      const x = 0.37 * q * l.chunk, span = Math.floor((x + l.ahead) / l.chunk) - Math.floor((x - l.ahead) / l.chunk) + 1;
      expect(span).toBeLessThanOrEqual(l.n);
    }
  });
});

describe('la couche, sur de vraies cartes', () => {
  it('ne pose aucune touffe hors de l’herbe, et garde ses tampons d’une image à l’autre', async () => {
    for (const id of ['circuit', 'foret'] as const) {
      const map = await mapEntry(id).load();
      const ground = (map as unknown as { groundModel: ConstructorParameters<typeof GrassLayer>[0] }).groundModel;
      const layer = new GrassLayer(ground, options({ perChunk: 60 }));
      const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.12, 4500), eye = new THREE.Vector3();
      const data = (layer as unknown as { data: Float32Array }).data;
      const line = map.routes[0].line;
      const at: GroundSample = { height: 0, normal: [0, 0, 1], surface: 'grass', grip: 1 };
      for (let k = 0; k < 30; k++) {
        const p = line[40 + k], q = line[41 + k];
        eye.set(p[0], p[1], p[2] + 1.9);
        camera.position.set(eye.x, eye.z, -eye.y);
        camera.lookAt(q[0], q[2] + 1.8, -q[1]);
        camera.updateMatrixWorld();
        layer.update(eye, camera);
      }
      expect((layer as unknown as { data: Float32Array }).data).toBe(data);
      let n = 0;
      for (let o = 0; o < data.length; o += STRIDE) {
        if (data[o + 3] === 0) continue;
        n++;
        if (n % 7) continue;
        map.ground(data[o], data[o + 1], at);
        expect(at.surface).toBe('grass');
        expect(Math.abs(at.height - data[o + 2])).toBeLessThan(0.02);
      }
      expect(n).toBeGreaterThan(2000);
      layer.dispose();
    }
  }, 60_000);
});

describe('la teinte du sol', () => {
  it('couvre toujours ce qui pousse, par rectangles qui ne passent pas un bord de l’image, sans rien repeindre', () => {
    for (const reach of [60, 142, 200]) {
      const w = new TintWindow(reach), n = w.count, out: Patch[] = [];
      const mod = (v: number): number => ((v % n) + n) % n;
      let x = -40, y = 1000, most = 0, painted = 0;
      for (let f = 0; f < 1500; f++) {
        x += 1.17 * Math.cos(f / 300);
        y -= 1.17 * Math.sin(f / 300);
        w.missing(x, y, out);
        for (const p of out) {
          expect(p.i1 - p.i0).toBe(mod(p.i1) - mod(p.i0));
          expect(p.j1 - p.j0).toBe(mod(p.j1) - mod(p.j0));
          painted += (p.i1 - p.i0 + 1) * (p.j1 - p.j0 + 1);
        }
        if (f) most = Math.max(most, out.length);
        for (const [dx, dy] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach], [0.7 * reach, -0.7 * reach]]) expect(w.has(Math.floor((x + dx) / BLOCK), Math.floor((y + dy) / BLOCK))).toBe(true);
      }
      // Une rangée, une colonne, coupées au plus une fois chacune par le bord de l'image.
      expect(most).toBeLessThanOrEqual(5);
      expect(painted).toBeLessThan(1500 * 1.17 * ((2 * (2 * reach + BLOCK)) / BLOCK ** 2) + n * n);
    }
  });
  it('se repeint toute après un saut, en peu de rectangles', () => {
    const w = new TintWindow(142), out: Patch[] = [];
    w.missing(0, 0, out);
    expect(out.length).toBeLessThanOrEqual(4);
    expect(w.missing(0, 0, out).length).toBe(0);
    expect(w.missing(5000, -300, out).length).toBeLessThanOrEqual(4);
  });
});

describe('l’atlas des touffes', () => {
  it('ne fait que varier autour de la couleur du sol : en moyenne, il la laisse', () => {
    const a = grassAtlas(), { data, width } = a.texture.image as { data: Uint8Array; width: number };
    for (const cell of [...GRASS_SLOT, LAWN, CELL.bush]) {
      const k = a.slot(cell), ox = (k % 4) * 256, oy = Math.floor(k / 4) * 128;
      let lum = 0, hue = 0, full = 0, all = 0;
      for (let y = 0; y < 128; y++) for (let x = 0; x < 256; x++) {
        const o = 4 * ((oy + y) * width + ox + x);
        all++;
        if (data[o + 3] < 200 || data[o + 2] > 60) continue;
        full++;
        lum += data[o] / 127.5;
        hue += data[o + 1] / 127.5 - 1;
      }
      expect(full / all).toBeGreaterThan(0.12);
      expect(full / all).toBeLessThan(0.9);
      expect(lum / full).toBeGreaterThan(0.93);
      expect(lum / full).toBeLessThan(1.07);
      expect(Math.abs(hue / full)).toBeLessThan(0.06);
    }
    // Les niveaux réduits s'arrêtent avant que deux cases ne se mêlent.
    expect((a.texture.mipmaps as unknown[]).length).toBeLessThanOrEqual(5);
  });
});
