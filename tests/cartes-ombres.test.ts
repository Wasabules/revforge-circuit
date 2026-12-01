// Les ombres et les passages de finesse, sans WebGL : les axes et les boîtes, le calage, ce qui se redessine et quand, les listes, les fondus.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FADE, Follower, LEVELS, between, cascadeSizes, covers, fadeOf, fromLight, lightAxes, slice, snap, toLight, touches, wanted, type CascadeSize, type Spot } from '../src/maps/scene/cascades.ts';
import { band, grown, kept, relay } from '../src/maps/scene/fade.ts';
import { Rng } from '../src/maps/kit/num.ts';
import { SPECIES } from '../src/maps/scene/foliage.ts';
import { PlantLayer, inBox, plantBands, type Plant } from '../src/maps/scene/plants.ts';
import { partState } from '../src/maps/scene/decor.ts';
import { SUN, installSunChunks } from '../src/maps/scene/sunChunks.ts';
import { sunDirection } from '../src/maps/scene/sky.ts';
import { propLayer } from '../src/maps/scene/props.ts';
import { chunkDistance } from '../src/maps/scene/grass.ts';
import type { V3 } from '../src/cars/kit/vec.ts';

const SUNS: V3[] = [[-58, 31], [206, 21], [222, 44], [-112, 50], [38, 24]].map(([azimuth, elevation]) => sunDirection({ azimuth, elevation } as Parameters<typeof sunDirection>[0]));
const spot = (u: number, v: number, w = 0): Spot => ({ u, v, w });

/** La caméra d'ombre que three placerait sur cette boîte, et sa matrice : celle de WebGLShadowMap. */
function shadowMatrix(sun: V3, c: CascadeSize, box: Spot): THREE.Matrix4 {
  const a = lightAxes(sun), p = fromLight(a, box);
  const cam = new THREE.OrthographicCamera(-c.hu, c.hu, c.hv, -c.hv, 0, 2 * c.depth);
  const world = (q: V3): THREE.Vector3 => new THREE.Vector3(q[0], q[2], -q[1]);
  cam.position.copy(world([p[0] + sun[0] * c.depth, p[1] + sun[1] * c.depth, p[2] + sun[2] * c.depth]));
  cam.lookAt(world(p));
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return new THREE.Matrix4().makeTranslation(0.5, 0.5, 0.5).scale(new THREE.Vector3(0.5, 0.5, 0.5)).multiply(new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
}
const at = (m: THREE.Matrix4, p: V3): THREE.Vector3 => new THREE.Vector3(p[0], p[2], -p[1]).applyMatrix4(m);

describe('les axes de la lumière', () => {
  it('sont orthonormés, u horizontal, et se défont', () => {
    for (const sun of SUNS) {
      const a = lightAxes(sun), d = (p: V3, q: V3): number => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
      for (const p of [a.u, a.v, a.w]) expect(d(p, p)).toBeCloseTo(1, 9);
      expect(d(a.u, a.v)).toBeCloseTo(0, 9);
      expect(d(a.u, a.w)).toBeCloseTo(0, 9);
      expect(a.u[2]).toBe(0);
      expect(a.v[2]).toBeGreaterThan(0);
      const s = toLight(a, 12.5, -340, 27, spot(0, 0));
      const p = fromLight(a, s);
      [12.5, -340, 27].forEach((v, i) => expect(p[i]).toBeCloseTo(v, 9));
    }
  });
  it('sont ceux de la caméra d’ombre de three : un point tombe où la boîte le dit', () => {
    for (const sun of SUNS) for (const c of cascadeSizes('medium', sun[2], 0.0004, 0.14)) {
      const box = spot(310, -120, 40), m = shadowMatrix(sun, c!, box), a = lightAxes(sun);
      const p: V3 = [...fromLight(a, spot(310 + 0.3 * c!.hu, -120 - 0.6 * c!.hv, 40 + 0.2 * c!.depth))];
      const q = at(m, p);
      expect(q.x).toBeCloseTo(0.5 + 0.15, 6);
      expect(q.y).toBeCloseTo(0.5 - 0.3, 6);
      expect(q.z).toBeCloseTo(0.5 - 0.1, 6);
    }
  });
});

describe('les cascades d’un niveau', () => {
  it('s’emboîtent : chacune lit plus loin que la précédente, dans une boîte qui la déborde', () => {
    for (const level of ['low', 'medium', 'high'] as const) for (const sun of SUNS) {
      const all = cascadeSizes(level, sun[2], 0.0004, 0.14).filter((c): c is CascadeSize => c !== null);
      expect(all.length).toBe(level === 'low' ? 2 : 3);
      all.forEach((c, k) => {
        expect(c.hu - c.ru).toBeGreaterThan(5);
        expect(c.hv - c.rv).toBeGreaterThan(5);
        expect(Number.isInteger(c.n) && Number.isInteger(c.m)).toBe(true);
        // Le nuanceur a une seule proportion pour les trois cartes.
        expect(c.m / c.n).toBe(all[0].m / all[0].n);
        if (k) expect(c.ru).toBeGreaterThan(all[k - 1].ru * 2);
        // Les pixels d'une carte ne sont jamais beaucoup plus longs dans un sens que dans l'autre.
        const ratio = c.hu / c.n / (c.hv / c.m);
        expect(ratio).toBeGreaterThan(0.6);
        expect(ratio).toBeLessThan(1.7);
      });
    }
  });
  it('coûtent de plus en plus, et la brume arrête la dernière', () => {
    const area = (level: 'low' | 'medium' | 'high'): number => cascadeSizes(level, 0.5, 0.0004, 0.14).reduce((s, c) => s + (c ? c.n * c.m : 0), 0);
    expect(area('low')).toBeLessThan(0.45 * area('medium'));
    expect(area('medium')).toBeLessThan(0.6 * area('high'));
    expect(cascadeSizes('high', 0.4, 0.0064, 0.18)[2]!.ru).toBeLessThan(200);
    expect(cascadeSizes('high', 0.4, 0.0004, 0.18)[2]!.ru).toBe(LEVELS.high.far[0]);
  });
  it('un ciel voilé prend une carte plus grossière : sa pénombre est large', () => {
    expect(cascadeSizes('medium', 0.7, 0.0006, 0.28)[0]!.n).toBeLessThan(cascadeSizes('medium', 0.7, 0.0006, 0.14)[0]!.n);
  });
});

describe('le calage', () => {
  it('deux boîtes calées ont leurs pixels aux mêmes endroits du monde', () => {
    const c = cascadeSizes('medium', 0.5, 0.0004, 0.14)[1]!;
    const tu = (2 * c.hu) / c.n, tv = (2 * c.hv) / c.m;
    const a = snap(c, spot(103.377, -58.91)), b = snap(c, spot(119.0041, -71.3));
    expect(Math.abs((b.u - a.u) / tu - Math.round((b.u - a.u) / tu))).toBeLessThan(1e-9);
    expect(Math.abs((b.v - a.v) / tv - Math.round((b.v - a.v) / tv))).toBeLessThan(1e-9);
    expect(Math.abs(a.u - 103.377)).toBeLessThanOrEqual(tu / 2 + 1e-9);
  });
  it('un même point a la même place dans son pixel d’une boîte à la suivante', () => {
    const c = cascadeSizes('medium', SUNS[0][2], 0.0004, 0.14)[0]!, p: V3 = [40.1, -12.7, 3];
    const x = (box: Spot): number => at(shadowMatrix(SUNS[0], c, box), p).x * c.n;
    const s = toLight(lightAxes(SUNS[0]), ...p, spot(0, 0));
    const a = x(snap(c, spot(s.u + 3.3, s.v))), b = x(snap(c, spot(s.u - 2.9, s.v)));
    expect(Math.abs(a - b - Math.round(a - b))).toBeLessThan(1e-4);
    expect(Math.abs(a - b)).toBeGreaterThan(50);
  });
});

describe('ce qu’on lit d’une cascade', () => {
  it('est devant l’œil, et garde la voiture où l’ombre est entière', () => {
    for (const sun of SUNS) {
      const a = lightAxes(sun);
      for (const c of cascadeSizes('medium', sun[2], 0.0004, 0.14)) for (let k = 0; k < 24; k++) {
        const h = (k * Math.PI) / 12, far = k % 3 === 0 ? 120 : 6;
        const focus: V3 = [200, -80, 12], look: V3 = [Math.cos(h), Math.sin(h), -0.1], eye: V3 = [200 - far * look[0], -80 - far * look[1], 14];
        const w = wanted(a, c!, eye, look, focus, spot(0, 0)), f = toLight(a, ...focus, spot(0, 0));
        const x = ((f.u - w.u) / c!.ru) ** 2, y = ((f.v - w.v) / c!.rv) ** 2;
        // La part du rayon, comme le nuanceur : avant le début du fondu.
        expect(Math.sqrt(x * x + y * y)).toBeLessThanOrEqual(FADE[0] + 0.05);
      }
    }
  });
  it('un regard plongeant ne l’emporte pas devant', () => {
    const a = lightAxes(SUNS[0]), c = cascadeSizes('medium', 0.5, 0.0004, 0.14)[2]!, focus: V3 = [0, 0, 0];
    const w = wanted(a, c, [0, 0, 300], [0.001, 0, -1], focus, spot(0, 0));
    expect(Math.hypot(w.u, w.v)).toBeLessThan(1);
  });
});

describe('le suivi', () => {
  const c = cascadeSizes('medium', 0.5, 0.0004, 0.14)[0]!;
  /** Roule tout droit à v m/s, une carte se finissant en `lag` images ; rend le nombre de cartes refaites et d'urgences. */
  const drive = (v: number, lag: number, seconds = 20): { starts: number; urgent: number; worst: number } => {
    const f = new Follower(c), dt = 1 / 60;
    let starts = 0, urgent = 0, worst = 0, wait = 0;
    for (let i = 0; i < seconds * 60; i++) {
      const want = spot(i * dt * v, 0.3 * i * dt * v);
      const s = f.step(want, dt);
      if (s === 'start') {
        starts++;
        wait = lag;
      }
      if (s === 'now') {
        urgent++;
        f.done();
      } else if (s !== 'rest' && --wait <= 0) f.done();
      expect(covers(c, f.front!, want)).toBe(true);
      worst = Math.max(worst, Math.abs(want.u - f.front!.u));
    }
    return { starts, urgent, worst };
  };
  it('ce qu’on lit tient toujours dans la boîte, à toute vitesse', () => {
    for (const v of [0, 3, 14, 40, 70]) {
      const { urgent } = drive(v, 2);
      // La première carte seulement : ensuite, la suivante est prête à temps.
      expect(urgent).toBe(1);
    }
  });
  it('à l’arrêt, rien ne se refait ; en roulant, une carte tous les quelques mètres', () => {
    expect(drive(0, 3).starts).toBe(0);
    const slow = drive(10, 3), metres = 10 * 20;
    expect(slow.starts).toBeGreaterThan(15);
    expect(metres / slow.starts).toBeGreaterThan(4);
  });
  it('un balancement de quelques centimètres ne refait rien', () => {
    const f = new Follower(c);
    f.step(spot(0, 0), 0.016);
    f.done();
    for (let i = 0; i < 300; i++) expect(f.step(spot(0.4 * Math.sin(i * 0.7), 0.4 * Math.cos(i * 0.9)), 0.016)).toBe('rest');
  });
  it('une téléportation redessine tout de suite, et n’est pas prise pour une vitesse', () => {
    const f = new Follower(c);
    f.step(spot(0, 0), 0.016);
    f.done();
    expect(f.step(spot(900, 40), 0.016)).toBe('now');
    expect(Math.abs(f.next!.u - 900)).toBeLessThan(0.1);
    f.done();
    expect(f.step(spot(900, 40), 0.016)).toBe('rest');
  });
  it('une boîte en préparation qui ne convient plus est abandonnée', () => {
    const f = new Follower(c);
    f.step(spot(0, 0), 0.016);
    f.done();
    expect(f.step(spot(4, 0), 0.016)).toBe('start');
    const old = f.next;
    f.step(spot(-4.5, 0), 0.016);
    expect(f.next).not.toBe(old);
    expect(covers(c, f.next!, spot(-4.5, 0))).toBe(true);
  });
});

describe('d’une cascade à l’autre, dans le nuanceur', () => {
  it('l’échelle et le décalage mènent aux mêmes coordonnées que la matrice de l’autre', () => {
    for (const sun of SUNS) {
      const [a, b, l] = cascadeSizes('high', sun[2], 0.0004, 0.14) as CascadeSize[];
      const pa = spot(100, 30, 12), p: V3 = [...fromLight(lightAxes(sun), spot(131, 22, 60))];
      for (const [c, pc] of [[b, spot(120.5, 44, 9)], [l, spot(-60, 100, 80)]] as const) {
        const [s, o] = between(a, pa, c, pc, false), q = at(shadowMatrix(sun, a, pa), p), want = at(shadowMatrix(sun, c, pc), p);
        expect(q.x * s[0] + o[0]).toBeCloseTo(want.x, 8);
        expect(q.y * s[1] + o[1]).toBeCloseTo(want.y, 8);
        expect(q.z * s[2] + o[2]).toBeCloseTo(want.z, 8);
        // Profondeur inversée : 1 − z partout.
        const [r, t] = between(a, pa, c, pc, true);
        expect((1 - q.z) * r[2] + t[2]).toBeCloseTo(1 - want.z, 8);
      }
    }
  });
  it('la bande de fondu suit ce qu’on lit, pas la boîte', () => {
    const c = cascadeSizes('medium', 0.5, 0.0004, 0.14)[1]!;
    const reach = (box: Spot, want: Spot, u: number): number => {
      const f = fadeOf(c, box, want), x = 0.5 + (u - box.u) / (2 * c.hu);
      return (x - f[0]) * f[2];
    };
    // La même place du monde, à la même part du rayon, que la boîte soit ici ou là.
    expect(reach(spot(0, 0), spot(5, 0), 60)).toBeCloseTo(reach(spot(11, 0), spot(5, 0), 60), 9);
    expect(reach(spot(0, 0), spot(5, 0), 5 + c.ru)).toBeCloseTo(1, 9);
  });
  it('les morceaux de three se remplacent, sans toucher à une scène à une seule ombre', () => {
    installSunChunks();
    installSunChunks();
    const { shadowmap_pars_fragment: pars, lights_fragment_begin: begin, shadowmap_vertex: vertex } = THREE.ShaderChunk;
    expect(pars.split('float sunShadow()').length).toBe(2);
    expect(pars).toContain('#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1 && defined( SHADOWMAP_TYPE_PCF )');
    // L'ancien chemin est toujours là, pour les autres scènes.
    expect(begin).toContain('getShadow( directionalShadowMap[ i ]');
    expect(vertex).toContain('vDirectionalShadowCoord[ i ] = directionalShadowMatrix[ i ] * shadowWorldPosition;');
    // Chaque matière éclairée désigne le même tableau, même après la copie que three fait de ses uniformes.
    for (const name of ['lambert', 'standard', 'physical'] as const) expect(THREE.UniformsUtils.clone(THREE.ShaderLib[name].uniforms).uSunMaps.value).toBe(SUN);
  });
});

describe('les listes d’ombre', () => {
  const c = cascadeSizes('medium', SUNS[1][2], 0.0002, 0.14)[0]!, a = lightAxes(SUNS[1]);
  const places = (trees: V3[]): { u: Float32Array; v: Float32Array; r: Float32Array } => {
    const s = trees.map((t) => toLight(a, t[0], t[1], t[2] + 8, spot(0, 0)));
    return { u: Float32Array.from(s, (p) => p.u), v: Float32Array.from(s, (p) => p.v), r: Float32Array.from(s, () => 10) };
  };
  it('un arbre hors de la boîte au sol, mais dont l’ombre y tombe, y est', () => {
    // Le long du soleil, un arbre de 16 m jette son ombre à 40 m sous un soleil à 21°.
    const far = Math.cos((206 * Math.PI) / 180), side = Math.sin((206 * Math.PI) / 180);
    const list: number[] = [];
    inBox(places([[40 * far, 40 * side, 0], [0, 0, 0], [0, 400, 0]]), [0, 1, 2], c, toLight(a, 0, 0, 0, spot(0, 0)), (k) => list.push(k));
    expect(list).toEqual([0, 1]);
  });
  it('ne dépend pas de l’œil, et rend des rangs dans la liste de l’essence', () => {
    const list: number[] = [];
    inBox(places([[900, 0, 0], [3, 0, 0], [5, 2, 0]]), [2, 0, 1], c, spot(0, 0), (k) => list.push(k));
    expect(list).toEqual([0, 2]);
  });
  it('une boîte touche un disque qui la mord', () => {
    expect(touches(c, spot(0, 0), c.hu + 9, 0, 10)).toBe(true);
    expect(touches(c, spot(0, 0), c.hu + 11, 0, 10)).toBe(false);
    expect(touches(c, spot(0, 0), 0, -c.hv - 11, 10)).toBe(false);
  });
  it('les tranches tiennent leur budget, avancent toujours et n’oublient rien', () => {
    const cost = [5, 90, 10, 10, 10, 200, 1], seen: number[] = [];
    let from = 0, turns = 0;
    while (from < cost.length) {
      const end = slice(cost.length, from, 30, (i) => cost[i]);
      expect(end).toBeGreaterThan(from);
      const sum = cost.slice(from, end).reduce((x, y) => x + y, 0);
      expect(sum <= 30 || end === from + 1).toBe(true);
      for (let i = from; i < end; i++) seen.push(i);
      from = end;
      turns++;
    }
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(turns).toBe(5);
  });
});

describe('les passages de finesse', () => {
  it('deux bandes complémentaires se partagent tous les pixels, sans trou ni double', () => {
    const near = band(null, [30, 40]), far = band([30, 40], [90, 100]);
    for (let d = 0; d < 88; d += 0.37) {
      const a = kept(near, d), b = kept(far, d);
      expect(a[0]).toBe(0);
      expect(b[0]).toBeCloseTo(a[1], 12);
      expect(b[1]).toBe(1);
    }
    expect(kept(far, 120)[1]).toBe(0);
  });
  it('un arbre a toujours au moins une finesse entière', () => {
    const { comes, goes } = relay(30, 40), from = band(null, goes), to = band(comes, [90, 100]);
    // En moyenne sur ses panneaux : l'une des deux garde sa ramure à un dixième près.
    const mean = (b: THREE.Vector4, d: number): number => Array.from({ length: 21 }, (_, i) => grown(kept(b, d), i / 20)).reduce((x, y) => x + y, 0) / 21;
    for (let d = 20; d < 60; d += 0.1) expect(Math.max(mean(from, d), mean(to, d))).toBeGreaterThan(0.9);
    // Le tronc (tour 0) : l'un est entier tant que l'autre ne l'est pas.
    for (let d = 20; d < 60; d += 0.1) expect(Math.max(grown(kept(from, d), 0), grown(kept(to, d), 0))).toBe(1);
    expect(grown(kept(from, 41), 0)).toBe(0);
    expect(grown(kept(to, 29), 0.2)).toBe(0);
  });
  it('un panneau varie sans à-coup avec la distance', () => {
    const b = band(null, relay(30, 40).goes);
    for (const phase of [0, 0.5, 1]) for (let d = 28; d < 42; d += 0.05) expect(Math.abs(grown(kept(b, d), phase) - grown(kept(b, d + 0.05), phase))).toBeLessThan(0.03);
  });
  it('les bandes d’une plantation se suivent, et l’éclairage a rejoint celui de l’image avant qu’elle ne paraisse', () => {
    for (const o of [{ near: 42, middle: 110, far: 2200 }, { near: 18, middle: 44, far: 300 }, { near: 28, middle: 72, far: 430 }, { near: 70, middle: 170, far: 2200 }]) {
      const b = plantBands(o);
      expect(b.near[1]).toBeLessThan(b.middle[0]);
      expect(b.middle[1]).toBeLessThan(b.far[0]);
      for (const x of [b.receive, b.flatten]) {
        expect(x[0]).toBeLessThan(x[1]);
        expect(x[1]).toBeLessThanOrEqual(b.middle[0]);
      }
    }
  });
  it('une case du bâti est cachée, entière ou en fondu selon ce que sa sphère peut atteindre', () => {
    const b = band([100, 140], [1000, 1100]);
    expect(partState(b, 50, 40)).toBe('out');
    expect(partState(b, 80, 40)).toBe('fading');
    expect(partState(b, 300, 40)).toBe('solid');
    expect(partState(b, 1020, 40)).toBe('fading');
    expect(partState(b, 1200, 40)).toBe('out');
    const near = band(null, [100, 140]);
    expect(partState(near, 10, 40)).toBe('solid');
    expect(partState(near, 110, 5)).toBe('fading');
  });
});

describe('les objets renversables dans la deuxième cascade', () => {
  const props = [0, 1, 2].map((k) => ({ kind: 'cone' as const, pose: { position: [10 * k, 0, 0] as V3, heading: 0 } }));
  const size = cascadeSizes('medium', 0.5, 0.0004, 0.14)[1]!, axes = lightAxes(SUNS[0]);
  const loose = (l: ReturnType<typeof propLayer>): [number, boolean][] => {
    const out: [number, boolean][] = [];
    l.loose((p, fresh) => out.push([p[0], fresh]));
    return out;
  };
  it('en place, leur ombre est avec celle du décor ; un tassement n’y change rien', () => {
    const l = propLayer(props), out: THREE.Mesh[] = [];
    l.set(1, [10.01, 0, -0.02], [1, 0, 0, 0]);
    expect(loose(l)).toEqual([]);
    l.collect(1, size, toLight(axes, 10, 0, 0, spot(0, 0)), axes, out);
    expect(out.length).toBe(1);
    out.length = 0;
    for (const k of [0, 2]) l.collect(k, size, toLight(axes, 10, 0, 0, spot(0, 0)), axes, out);
    l.collect(1, size, toLight(axes, 900, 900, 0, spot(0, 0)), axes, out);
    expect(out.length).toBe(0);
  });
  it('renversé, il quitte le décor une fois, et se suit', () => {
    const l = propLayer(props), out: THREE.Mesh[] = [];
    l.set(2, [21, 0.5, 0.3], [0.9, 0.1, 0.3, 0]);
    expect(loose(l)).toEqual([[21, true]]);
    l.set(2, [25, 0.5, 0.1], [0.9, 0.1, 0.3, 0]);
    expect(loose(l)).toEqual([[25, false]]);
    l.collect(1, size, toLight(axes, 10, 0, 0, spot(0, 0)), axes, out);
    const m = new THREE.Matrix4();
    (out[0] as THREE.InstancedMesh).getMatrixAt(2, m);
    expect(m.determinant()).toBe(0);
    (out[0] as THREE.InstancedMesh).getMatrixAt(1, m);
    expect(m.determinant()).toBeCloseTo(1, 9);
  });
  it('une carte qui n’est plus vraie se refait sans urgence, une seule fois', () => {
    const f = new Follower(size);
    f.step(spot(0, 0), 0.016);
    f.done();
    expect(f.step(spot(0, 0), 0.016)).toBe('rest');
    f.refresh();
    expect(f.step(spot(0, 0), 0.016)).toBe('start');
    expect(f.front).not.toBeNull();
    f.done();
    expect(f.step(spot(0, 0), 0.016)).toBe('rest');
  });
});

describe('l’herbe', () => {
  it('une case se sème avant que son point le plus proche ne soit à portée', () => {
    expect(chunkDistance(0, 0, 8, 4, 4)).toBe(0);
    expect(chunkDistance(1, 0, 8, 4, 4)).toBe(4);
    expect(chunkDistance(-2, 0, 8, 4, 4)).toBe(12);
    expect(chunkDistance(1, 1, 8, 4, 4)).toBeCloseTo(Math.hypot(4, 4), 12);
  });
});

describe('les listes d’arbres', () => {
  const rng = new Rng(7), tint: Plant['species'][] = ['oak', 'bush'];
  const plants: Plant[] = Array.from({ length: 9000 }, (_, i) => ({ x: rng.range(-420, 420), y: rng.range(-420, 420), z: rng.range(-2, 6), species: tint[i % 2], scale: rng.range(0.8, 1.2), yaw: rng.next() * 6, tint: rng.next() }));
  const options = { near: 42, middle: 110, far: 400, sun: SUNS[0], sunColor: 0xffffff, ambient: { uSkyUp: { value: new THREE.Color() }, uSkyDown: { value: new THREE.Color() }, uSkyRim: { value: new THREE.Color() } } };
  const layer = new PlantLayer(plants, options), bands = plantBands(options);
  const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 4000);
  const eye = new THREE.Vector3();
  const look = (x: number, y: number, yaw: number, fov = 58): void => {
    camera.position.set(x, 2, -y);
    camera.up.set(0, 1, 0);
    camera.lookAt(x + Math.cos(yaw), 1.95, -(y + Math.sin(yaw)));
    camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    eye.set(x, y, 2);
    layer.update(eye, camera, 0);
  };
  const listed = (name: RegExp): Set<string> => {
    const out = new Set<string>();
    layer.object.traverse((o) => {
      if (!(o instanceof THREE.InstancedMesh) || !name.test(o.name)) return;
      const a = o.instanceMatrix.array;
      for (let k = 0; k < o.count; k++) out.add(`${a[16 * k + 12].toFixed(2)},${a[16 * k + 13].toFixed(2)}`);
    });
    return out;
  };
  /** Les arbres dont un bout est dans le champ et qu'une bande dessine, mais que sa liste n'a pas. */
  const missing = (): number => {
    const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const lists = [listed(/_0$/), listed(/_1$/), listed(/loin/)];
    const { near, middle, far } = bands;
    let count = 0;
    for (const p of plants) {
      const d = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z), key = `${Math.fround(p.x).toFixed(2)},${Math.fround(p.y).toFixed(2)}`;
      const h = SPECIES[p.species].height * p.scale;
      if (!view.intersectsSphere(new THREE.Sphere(new THREE.Vector3(p.x, p.z + 0.5 * h, -p.y), Math.hypot(0.5 * h, 1.1 * SPECIES[p.species].crown[0] * p.scale)))) continue;
      const wants = [d < near[1], d > near[0] && d < middle[1], d > middle[0] && d < far[1]];
      wants.forEach((w, k) => {
        if (w && !lists[k].has(key)) count++;
      });
    }
    return count;
  };
  it('tiennent entre deux rangements : aucun arbre à dessiner n’y manque, en avançant, en tournant, en changeant de champ', () => {
    let x = -60, y = 12, yaw = 0.2, seen = 0;
    const turn = new Rng(3);
    for (let i = 0; i < 420; i++) {
      // Trois allures : en avançant, en reculant, sur place ; des pas juste sous ce qui refait les listes, puis de vrais demi-tours.
      const go = i % 3 === 0 ? 1.1 : i % 3 === 1 ? -0.9 : 0;
      x += go * Math.cos(yaw);
      y += go * Math.sin(yaw);
      yaw += turn.range(-1, 1) * 0.031 + (i % 60 > 50 ? 0.4 : 0);
      look(x, y, yaw, 58 + (i % 80 > 40 ? 0.19 * (i % 3) : 0) + 6 * Math.floor(i / 100));
      expect(missing(), `image ${i}`).toBe(0);
      seen += listed(/_1$/).size;
    }
    // L'essai regarde bien quelque chose.
    expect(seen / 420).toBeGreaterThan(20);
  });
  it('suivent un champ qui s’ouvre sur place', () => {
    look(0, 0, 1, 34);
    expect(missing()).toBe(0);
    look(0, 0, 1, 76);
    expect(missing()).toBe(0);
  });
  it('ne rangent pas tout : ce qui est derrière l’œil n’y est pas', () => {
    look(0, 0, 0);
    expect(listed(/_1$/).size).toBeLessThan(0.5 * plants.filter((p) => Math.hypot(p.x, p.y) < 112 && Math.hypot(p.x, p.y) > 36).length);
  });
  it('l’ombre, elle, ne dépend pas du regard', () => {
    const size = cascadeSizes('medium', SUNS[0][2], 0.0004, 0.14), axes = lightAxes(SUNS[0]), box = toLight(axes, 0, 0, 0, spot(0, 0));
    const count = (k: number): number => {
      const out: THREE.Mesh[] = [];
      layer.collect(k, size[k]!, box, axes, out);
      return out.reduce((n, m) => n + (m instanceof THREE.InstancedMesh ? m.count : (m.geometry as THREE.InstancedBufferGeometry).instanceCount), 0);
    };
    const all = [0, 1, 2].map((k) => {
      look(0, 0, 0);
      const a = count(k);
      look(0, 0, 3.1);
      expect(count(k)).toBe(a);
      return a;
    });
    // De près, les arbres du coin ; au loin, toutes les pages que la boîte touche.
    expect(all[0]).toBeGreaterThan(2);
    expect(all[1]).toBeGreaterThan(all[0] * 3);
    expect(all[2]).toBeGreaterThan(all[1] * 3);
  });
});
